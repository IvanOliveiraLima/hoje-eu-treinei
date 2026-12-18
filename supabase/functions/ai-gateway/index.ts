/**
 * Edge Function `ai-gateway` — casca Deno do gateway de integração
 * com IA (Fase 1: leitura). Toda a lógica vive em `handler.ts`
 * (testável sem rede); aqui só adaptamos Request/Response e o
 * chamador de RPC via PostgREST com a chave de serviço.
 *
 * Autenticação: `verify_jwt = false` (ver supabase/config.toml) —
 * o agente não tem sessão do Supabase Auth, ele apresenta o token
 * pessoal `het_...`, validado nas RPCs `ai_*` (migration 0008).
 * A chave de serviço nunca sai daqui: ela só chama as RPCs do
 * gateway, que forçam o user_id derivado do token.
 */

import { createGatewayHandler, type RpcCaller } from './handler.ts'

declare const Deno: {
  env: { get(name: string): string | undefined }
  serve(handler: (request: Request) => Promise<Response>): void
}

function serviceKey(): string {
  const legacy = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (legacy) return legacy
  // Chaves novas do Supabase: SUPABASE_SECRET_KEYS é um JSON
  // { nome: chave }; a padrão se chama "default".
  const secretKeys = Deno.env.get('SUPABASE_SECRET_KEYS')
  if (secretKeys) {
    try {
      const parsed = JSON.parse(secretKeys) as Record<string, string>
      if (parsed.default) return parsed.default
    } catch {
      // Cai no erro abaixo, sem expor o conteúdo da variável.
    }
  }
  throw new Error('Chave de serviço do Supabase não configurada.')
}

const rpc: RpcCaller = async (fn, params) => {
  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  if (!supabaseUrl) throw new Error('SUPABASE_URL não configurada.')
  const key = serviceKey()

  const headers: Record<string, string> = {
    apikey: key,
    'content-type': 'application/json',
  }
  // Chave legada (JWT) também vai como Bearer; chave secreta nova
  // (sb_secret_...) vai só no header apikey.
  if (key.startsWith('eyJ')) headers.authorization = `Bearer ${key}`

  const response = await fetch(`${supabaseUrl}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
    signal: AbortSignal.timeout(15_000),
  })

  const text = await response.text()
  let payload: unknown
  try {
    payload = text ? JSON.parse(text) : null
  } catch {
    payload = null
  }

  if (!response.ok) {
    const message =
      typeof payload === 'object' &&
      payload !== null &&
      'message' in payload &&
      typeof (payload as { message: unknown }).message === 'string'
        ? (payload as { message: string }).message
        : `RPC ${fn} falhou com HTTP ${response.status}.`
    throw new Error(message)
  }
  return payload
}

const handle = createGatewayHandler(rpc)

Deno.serve(async (request: Request) => {
  const url = new URL(request.url)
  const headers: Record<string, string> = {}
  request.headers.forEach((value, key) => {
    headers[key.toLowerCase()] = value
  })

  const forwardedFor = headers['x-forwarded-for']?.split(',')[0]?.trim()
  const clientKey = headers['cf-connecting-ip'] ?? forwardedFor ?? undefined

  const result = await handle({
    method: request.method,
    path: `${url.pathname}${url.search}`,
    headers,
    body:
      request.method === 'GET' || request.method === 'HEAD'
        ? undefined
        : await request.text(),
    clientKey,
  })

  return new Response(result.body === '' ? null : result.body, {
    status: result.status,
    headers: result.headers,
  })
})
