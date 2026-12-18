import { describe, expect, it } from 'vitest'
import {
  createGatewayHandler,
  type GatewayRequest,
  type RpcCaller,
} from '../../../supabase/functions/ai-gateway/handler'

const TOKEN = `het_${'a'.repeat(43)}`
const PLAN_ID = '11111111-1111-4111-8111-111111111111'

interface RpcCall {
  fn: string
  params: Record<string, unknown>
}

function setup(
  behavior: (fn: string, params: Record<string, unknown>) => unknown = () => ({
    ok: true,
  }),
) {
  const calls: RpcCall[] = []
  const rpc: RpcCaller = async (fn, params) => {
    calls.push({ fn, params })
    return behavior(fn, params)
  }
  return { handle: createGatewayHandler(rpc), calls }
}

function request(
  partial: Partial<GatewayRequest> & { path: string },
): GatewayRequest {
  return {
    method: 'GET',
    headers: { authorization: `Bearer ${TOKEN}` },
    ...partial,
  }
}

function mcp(body: unknown, headers?: Record<string, string>) {
  return request({
    method: 'POST',
    path: '/functions/v1/ai-gateway/mcp',
    headers: headers ?? { authorization: `Bearer ${TOKEN}` },
    body: JSON.stringify(body),
  })
}

describe('gateway REST', () => {
  it('health responde sem autenticação e sem dados', async () => {
    const { handle, calls } = setup()
    const response = await handle(request({ path: '/health', headers: {} }))
    expect(response.status).toBe(200)
    expect(JSON.parse(response.body)).toEqual({
      ok: true,
      service: 'ai-gateway',
    })
    expect(calls).toHaveLength(0)
  })

  it('weekly-summary chama a RPC com o hash, nunca o token', async () => {
    const { handle, calls } = setup(() => ({ current_week: {} }))
    const response = await handle(
      request({ path: '/functions/v1/ai-gateway/v1/weekly-summary' }),
    )
    expect(response.status).toBe(200)
    expect(calls).toHaveLength(1)
    expect(calls[0].fn).toBe('ai_weekly_summary')
    expect(calls[0].params.p_token_hash).toMatch(/^[0-9a-f]{64}$/)
    expect(calls[0].params.p_token_hash).not.toContain(TOKEN)
    expect(JSON.stringify(calls)).not.toContain(TOKEN)
  })

  it('sem token ou com token malformado: 401 sem tocar no banco', async () => {
    const { handle, calls } = setup()
    for (const headers of [{}, { authorization: 'Bearer abc' }]) {
      const response = await handle(
        request({ path: '/v1/weekly-summary', headers }),
      )
      expect(response.status).toBe(401)
      expect(JSON.parse(response.body).error.code).toBe('HET_UNAUTHORIZED')
    }
    expect(calls).toHaveLength(0)
  })

  it('mapeia query string e id da rota para os parâmetros da RPC', async () => {
    const { handle, calls } = setup()
    await handle(
      request({
        path: '/v1/sessions?from=2026-12-01&status=all&limit=5&offset=10',
      }),
    )
    expect(calls[0]).toMatchObject({
      fn: 'ai_list_sessions',
      params: {
        p_from: '2026-12-01',
        p_to: null,
        p_status: 'all',
        p_limit: 5,
        p_offset: 10,
      },
    })

    await handle(
      request({ path: '/v1/exercises/evolution?name=Supino%20reto' }),
    )
    expect(calls[1]).toMatchObject({
      fn: 'ai_exercise_evolution',
      params: { p_exercise: 'Supino reto' },
    })

    await handle(request({ path: `/v1/plans/${PLAN_ID}` }))
    expect(calls[2]).toMatchObject({
      fn: 'ai_get_plan',
      params: { p_plan_id: PLAN_ID },
    })
  })

  it('rota desconhecida é 404 e POST em rota REST é 405', async () => {
    const { handle } = setup()
    expect((await handle(request({ path: '/v1/nada' }))).status).toBe(404)
    expect(
      (await handle(request({ method: 'POST', path: '/v1/plans' }))).status,
    ).toBe(405)
  })

  it('parâmetro inválido é 400 e registra a rejeição na auditoria', async () => {
    const { handle, calls } = setup()
    const response = await handle(
      request({ path: '/v1/sessions?from=01-12-2026' }),
    )
    expect(response.status).toBe(400)
    expect(JSON.parse(response.body).error.code).toBe('HET_VALIDATION')
    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatchObject({
      fn: 'ai_record_rejected',
      params: { p_tool: 'list_sessions', p_status: 'error' },
    })
  })

  it('erros da RPC viram HTTP pelo prefixo e são auditados', async () => {
    const cases: Array<[string, number, string]> = [
      ['HET_UNAUTHORIZED: token revogado.', 401, 'denied'],
      ['HET_FORBIDDEN_SCOPE: sem escopo.', 403, 'denied'],
      ['HET_RATE_LIMITED: limite atingido.', 429, 'rate_limited'],
      ['HET_NOT_FOUND: ficha não encontrada.', 404, 'error'],
    ]
    for (const [message, status, auditStatus] of cases) {
      const { handle, calls } = setup((fn) => {
        if (fn === 'ai_record_rejected') return true
        throw new Error(message)
      })
      const response = await handle(request({ path: '/v1/plans' }))
      expect(response.status).toBe(status)
      expect(calls.at(-1)).toMatchObject({
        fn: 'ai_record_rejected',
        params: { p_tool: 'list_plans', p_status: auditStatus },
      })
    }
  })

  it('erro interno não vaza detalhe do banco', async () => {
    const { handle } = setup(() => {
      throw new Error('relation "segredo" does not exist')
    })
    const response = await handle(request({ path: '/v1/plans' }))
    expect(response.status).toBe(500)
    expect(response.body).not.toContain('segredo')
  })
})

describe('gateway MCP', () => {
  it('initialize negocia a versão e anuncia as ferramentas', async () => {
    const { handle } = setup()
    const response = await handle(
      mcp({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2025-06-18' },
      }),
    )
    expect(response.status).toBe(200)
    const payload = JSON.parse(response.body)
    expect(payload.result.protocolVersion).toBe('2025-06-18')
    expect(payload.result.serverInfo.name).toBe('hoje-eu-treinei')
  })

  it('tools/list lista as ferramentas de leitura e proposta com schema', async () => {
    const { handle } = setup()
    const response = await handle(
      mcp({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    )
    const semToken = await handle(
      mcp({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, {}),
    )
    expect(semToken.status).toBe(401)
    const tools = JSON.parse(response.body).result.tools as Array<{
      name: string
      inputSchema: unknown
    }>
    expect(tools.map((tool) => tool.name)).toEqual([
      'get_profile_summary',
      'list_plans',
      'get_plan',
      'list_sessions',
      'get_session',
      'exercise_evolution',
      'list_measurements',
      'list_activities',
      'weekly_summary',
      'propose_plan',
      'list_my_proposals',
    ])
    expect(tools[0].inputSchema).toMatchObject({ type: 'object' })
  })

  it('notificação é aceita com 202 e sem corpo', async () => {
    const { handle } = setup()
    const response = await handle(
      mcp({ jsonrpc: '2.0', method: 'notifications/initialized' }, {}),
    )
    expect(response.status).toBe(202)
    expect(response.body).toBe('')
  })

  it('tools/call devolve conteúdo texto + structuredContent', async () => {
    const { handle, calls } = setup(() => ({ sessions_completed: 3 }))
    const response = await handle(
      mcp({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'weekly_summary', arguments: {} },
      }),
    )
    expect(response.status).toBe(200)
    const result = JSON.parse(response.body).result
    expect(result.isError).toBe(false)
    expect(result.structuredContent).toEqual({ sessions_completed: 3 })
    expect(JSON.parse(result.content[0].text)).toEqual({
      sessions_completed: 3,
    })
    expect(calls[0].fn).toBe('ai_weekly_summary')
  })

  it('tools/call sem token é 401; ferramenta desconhecida é erro JSON-RPC', async () => {
    const { handle } = setup()
    const unauthorized = await handle(
      mcp(
        {
          jsonrpc: '2.0',
          id: 3,
          method: 'tools/call',
          params: { name: 'weekly_summary', arguments: {} },
        },
        {},
      ),
    )
    expect(unauthorized.status).toBe(401)

    const unknown = await handle(
      mcp({
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: { name: 'apagar_tudo', arguments: {} },
      }),
    )
    expect(JSON.parse(unknown.body).error.code).toBe(-32602)
  })

  it('erro de ferramenta (não encontrado) volta como isError, sem derrubar o transporte', async () => {
    const { handle } = setup((fn) => {
      if (fn === 'ai_record_rejected') return true
      throw new Error('HET_NOT_FOUND: ficha não encontrada.')
    })
    const response = await handle(
      mcp({
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: { name: 'get_plan', arguments: { plan_id: PLAN_ID } },
      }),
    )
    expect(response.status).toBe(200)
    const result = JSON.parse(response.body).result
    expect(result.isError).toBe(true)
    expect(JSON.parse(result.content[0].text).error.code).toBe('HET_NOT_FOUND')
  })

  it('escopo insuficiente no MCP é HTTP 403', async () => {
    const { handle } = setup((fn) => {
      if (fn === 'ai_record_rejected') return true
      throw new Error('HET_FORBIDDEN_SCOPE: sem escopo de leitura.')
    })
    const response = await handle(
      mcp({
        jsonrpc: '2.0',
        id: 6,
        method: 'tools/call',
        params: { name: 'list_plans', arguments: {} },
      }),
    )
    expect(response.status).toBe(403)
    expect(JSON.parse(response.body).error.data.code).toBe(
      'HET_FORBIDDEN_SCOPE',
    )
  })

  it('GET no /mcp é 405 (sem stream SSE) e JSON inválido é parse error', async () => {
    const { handle } = setup()
    expect((await handle(request({ path: '/mcp' }))).status).toBe(405)
    const invalid = await handle(
      request({ method: 'POST', path: '/mcp', body: '{oops' }),
    )
    expect(invalid.status).toBe(400)
    expect(JSON.parse(invalid.body).error.code).toBe(-32700)
  })
})

describe('gateway propostas (Fase 2)', () => {
  const payload = {
    formatVersion: 1,
    name: 'Hipertrofia v2',
    workouts: [
      {
        code: 'A',
        name: 'Superiores',
        exercises: [
          { exercise: 'Supino reto', sets: 4, repsMin: 8, repsMax: 12 },
        ],
      },
    ],
  }

  it('MCP propose_plan chama ai_propose_plan com payload e alvo', async () => {
    const { handle, calls } = setup(() => ({ id: 'prop-1', status: 'pending' }))
    const response = await handle(
      mcp({
        jsonrpc: '2.0',
        id: 7,
        method: 'tools/call',
        params: {
          name: 'propose_plan',
          arguments: {
            payload,
            title: 'Nova versão',
            summary: 'Mais volume de braço',
            rationale: 'Evolução estagnada',
            target_plan_id: PLAN_ID,
          },
        },
      }),
    )
    expect(response.status).toBe(200)
    expect(JSON.parse(response.body).result.isError).toBe(false)
    expect(calls[0]).toMatchObject({
      fn: 'ai_propose_plan',
      params: {
        p_payload: payload,
        p_title: 'Nova versão',
        p_target_plan_id: PLAN_ID,
      },
    })
    expect(JSON.stringify(calls)).not.toContain(TOKEN)
  })

  it('MCP propose_plan sem payload é erro de ferramenta auditado com escopo propose', async () => {
    const { handle, calls } = setup()
    const response = await handle(
      mcp({
        jsonrpc: '2.0',
        id: 8,
        method: 'tools/call',
        params: { name: 'propose_plan', arguments: { title: 'x' } },
      }),
    )
    const result = JSON.parse(response.body).result
    expect(result.isError).toBe(true)
    expect(JSON.parse(result.content[0].text).error.code).toBe('HET_VALIDATION')
    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatchObject({
      fn: 'ai_record_rejected',
      params: { p_tool: 'propose_plan', p_scope: 'propose' },
    })
  })

  it('REST POST /v1/proposals cria com 201 e GET lista', async () => {
    const { handle, calls } = setup(() => ({ id: 'prop-1', status: 'pending' }))
    const created = await handle(
      request({
        method: 'POST',
        path: '/v1/proposals',
        body: JSON.stringify({ payload, title: 'Nova versão' }),
      }),
    )
    expect(created.status).toBe(201)
    expect(calls[0]).toMatchObject({
      fn: 'ai_propose_plan',
      params: { p_payload: payload, p_target_plan_id: null },
    })

    const listed = await handle(request({ path: '/v1/proposals?limit=5' }))
    expect(listed.status).toBe(200)
    expect(calls[1]).toMatchObject({
      fn: 'ai_list_my_proposals',
      params: { p_limit: 5 },
    })
  })

  it('REST POST /v1/proposals com corpo inválido é 400 auditado', async () => {
    const { handle, calls } = setup()
    const response = await handle(
      request({ method: 'POST', path: '/v1/proposals', body: '{oops' }),
    )
    expect(response.status).toBe(400)
    expect(JSON.parse(response.body).error.code).toBe('HET_VALIDATION')
    expect(calls[0]).toMatchObject({
      fn: 'ai_record_rejected',
      params: { p_tool: 'propose_plan', p_scope: 'propose' },
    })
    expect(
      (await handle(request({ method: 'DELETE', path: '/v1/proposals' })))
        .status,
    ).toBe(405)
  })

  it('token sem escopo propose recebe 403 no REST e no MCP', async () => {
    const behavior = (fn: string) => {
      if (fn === 'ai_record_rejected') return true
      throw new Error('HET_FORBIDDEN_SCOPE: sem escopo propose.')
    }
    const rest = setup(behavior)
    const restResponse = await rest.handle(
      request({
        method: 'POST',
        path: '/v1/proposals',
        body: JSON.stringify({ payload }),
      }),
    )
    expect(restResponse.status).toBe(403)
    expect(rest.calls.at(-1)).toMatchObject({
      fn: 'ai_record_rejected',
      params: { p_scope: 'propose', p_status: 'denied' },
    })

    const mcpSetup = setup(behavior)
    const mcpResponse = await mcpSetup.handle(
      mcp({
        jsonrpc: '2.0',
        id: 9,
        method: 'tools/call',
        params: { name: 'list_my_proposals', arguments: {} },
      }),
    )
    expect(mcpResponse.status).toBe(403)
  })
})
