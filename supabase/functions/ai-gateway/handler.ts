/**
 * Gateway de integração com IA (Fase 1: leitura; Fase 2: propostas
 * de ficha com aprovação no app; Fase 3: registro de atividade e
 * medidas com marcação de origem) — lógica pura.
 *
 * Este módulo não conhece Deno nem rede: recebe uma requisição já
 * normalizada e um chamador de RPC injetado. O `index.ts` adapta o
 * `Request` da Edge Function e o fetch ao PostgREST; os testes
 * injetam uma RPC mockada. Assim o roteamento REST/MCP, a
 * autenticação por token e o mapeamento de erros são testáveis sem
 * Supabase.
 *
 * Segurança:
 * - O token em claro (`het_...`) só existe no header da requisição.
 *   Aqui ele vira SHA-256 (hex) e é o hash que vai para as RPCs —
 *   o banco nunca vê o token, e nada aqui loga o token.
 * - Quem valida token/escopo/rate limit e força o `user_id` é o
 *   Postgres (RPCs `ai_*`, migration 0008). O gateway não aceita
 *   `user_id` do cliente em nenhuma rota.
 * - Sem CORS permissivo: agentes não são browser. OPTIONS recebe
 *   405 e nenhuma resposta leva `Access-Control-Allow-Origin`.
 * - Corpo limitado a 64 KiB; tentativas de autenticação que falham
 *   têm um freio em memória por token/cliente além do rate limit
 *   por token no banco (que só enxerga tokens conhecidos).
 */

export interface GatewayRequest {
  method: string
  /** Caminho com query string, ex.: `/mcp` ou `/v1/sessions?limit=5`. */
  path: string
  /** Headers com chaves em minúsculas. */
  headers: Record<string, string | undefined>
  body?: string
  /** Chave do cliente para o freio de falhas de auth (IP, se houver). */
  clientKey?: string
}

export interface GatewayResponse {
  status: number
  headers: Record<string, string>
  body: string
}

/** Chama uma RPC do Postgres e devolve o jsonb; lança em erro. */
export type RpcCaller = (
  fn: string,
  params: Record<string, unknown>,
) => Promise<unknown>

const MAX_BODY_BYTES = 64 * 1024
const TOKEN_PATTERN = /^het_[A-Za-z0-9_-]{20,}$/
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/

const SUPPORTED_PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05']

interface ToolDefinition {
  name: string
  description: string
  rpc: string
  /** Escopo exigido no banco e registrado na auditoria de rejeição. */
  scope: 'read' | 'propose' | 'write_logs'
  inputSchema: Record<string, unknown>
  /** Converte argumentos validados nos parâmetros da RPC. */
  toParams: (args: Record<string, unknown>) => Record<string, unknown>
}

function optionalString(
  args: Record<string, unknown>,
  key: string,
): string | null {
  const value = args[key]
  if (value === undefined || value === null || value === '') return null
  if (typeof value !== 'string') {
    throw new GatewayError(
      'HET_VALIDATION',
      `O parâmetro "${key}" deve ser texto.`,
    )
  }
  return value
}

function optionalDate(
  args: Record<string, unknown>,
  key: string,
): string | null {
  const value = optionalString(args, key)
  if (value !== null && !DATE_PATTERN.test(value)) {
    throw new GatewayError(
      'HET_VALIDATION',
      `O parâmetro "${key}" deve ser uma data YYYY-MM-DD.`,
    )
  }
  return value
}

function optionalUuid(
  args: Record<string, unknown>,
  key: string,
): string | null {
  const value = optionalString(args, key)
  if (value !== null && !UUID_PATTERN.test(value)) {
    throw new GatewayError(
      'HET_VALIDATION',
      `O parâmetro "${key}" deve ser um UUID.`,
    )
  }
  return value
}

function requiredUuid(args: Record<string, unknown>, key: string): string {
  const value = optionalUuid(args, key)
  if (value === null) {
    throw new GatewayError(
      'HET_VALIDATION',
      `O parâmetro "${key}" é obrigatório.`,
    )
  }
  return value
}

function optionalInt(
  args: Record<string, unknown>,
  key: string,
): number | null {
  const value = args[key]
  if (value === undefined || value === null || value === '') return null
  const parsed =
    typeof value === 'number'
      ? value
      : typeof value === 'string'
        ? Number(value)
        : Number.NaN
  if (!Number.isInteger(parsed)) {
    throw new GatewayError(
      'HET_VALIDATION',
      `O parâmetro "${key}" deve ser um número inteiro.`,
    )
  }
  return parsed
}

function optionalText(
  args: Record<string, unknown>,
  key: string,
  maxLength: number,
): string | null {
  const value = optionalString(args, key)
  if (value !== null && value.trim().length > maxLength) {
    throw new GatewayError(
      'HET_VALIDATION',
      `O parâmetro "${key}" passa de ${maxLength} caracteres.`,
    )
  }
  return value?.trim() ? value.trim() : null
}

function requiredString(
  args: Record<string, unknown>,
  key: string,
  maxLength: number,
): string {
  const value = optionalText(args, key, maxLength)
  if (value === null) {
    throw new GatewayError(
      'HET_VALIDATION',
      `O parâmetro "${key}" é obrigatório.`,
    )
  }
  return value
}

function optionalNumber(
  args: Record<string, unknown>,
  key: string,
): number | null {
  const value = args[key]
  if (value === undefined || value === null || value === '') return null
  const parsed =
    typeof value === 'number'
      ? value
      : typeof value === 'string'
        ? Number(value.replace(',', '.'))
        : Number.NaN
  if (!Number.isFinite(parsed)) {
    throw new GatewayError(
      'HET_VALIDATION',
      `O parâmetro "${key}" deve ser um número.`,
    )
  }
  return parsed
}

function requiredInt(args: Record<string, unknown>, key: string): number {
  const value = optionalInt(args, key)
  if (value === null) {
    throw new GatewayError(
      'HET_VALIDATION',
      `O parâmetro "${key}" é obrigatório.`,
    )
  }
  return value
}

/**
 * Lista de medidas do log_measurements: só confere a forma (lista de
 * objetos); tipo, faixa plausível e unidade quem valida é o banco,
 * que conhece as regras do app.
 */
function requiredMeasurements(
  args: Record<string, unknown>,
): Record<string, unknown>[] {
  const value = args.measurements
  if (
    !Array.isArray(value) ||
    value.length < 1 ||
    value.length > 20 ||
    value.some(
      (item) =>
        typeof item !== 'object' || item === null || Array.isArray(item),
    )
  ) {
    throw new GatewayError(
      'HET_VALIDATION',
      'O parâmetro "measurements" é obrigatório e deve ser uma lista de 1 a 20 itens {type, value, unit?, notes?}.',
    )
  }
  return value as Record<string, unknown>[]
}

function requiredPlanPayload(
  args: Record<string, unknown>,
): Record<string, unknown> {
  const value = args.payload
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new GatewayError(
      'HET_VALIDATION',
      'O parâmetro "payload" é obrigatório e deve ser o objeto da ficha no formato de importação (formatVersion 1). Markdown não é aceito no gateway: converta para o JSON do formato ou peça ao usuário para colar o Markdown em Fichas → Importar.',
    )
  }
  return value as Record<string, unknown>
}

const dateProperty = { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }
const uuidProperty = { type: 'string', format: 'uuid' }
const limitProperty = { type: 'integer', minimum: 1, maximum: 100 }
const offsetProperty = { type: 'integer', minimum: 0 }

function objectSchema(
  properties: Record<string, unknown>,
  required: string[] = [],
): Record<string, unknown> {
  return {
    type: 'object',
    properties,
    ...(required.length > 0 ? { required } : {}),
    additionalProperties: false,
  }
}

export const TOOLS: ToolDefinition[] = [
  {
    name: 'get_profile_summary',
    description:
      'Resumo do usuário: nome, timezone, ficha ativa, último treino concluído, peso atual e totais. Comece por aqui.',
    rpc: 'ai_profile_summary',
    scope: 'read',
    inputSchema: objectSchema({}),
    toParams: () => ({}),
  },
  {
    name: 'list_plans',
    description:
      'Lista as fichas de treino (ativas e arquivadas) com versão atual e divisões, sem a prescrição completa.',
    rpc: 'ai_list_plans',
    scope: 'read',
    inputSchema: objectSchema({
      status: { type: 'string', enum: ['active', 'archived'] },
    }),
    toParams: (args) => ({ p_status: optionalString(args, 'status') }),
  },
  {
    name: 'get_plan',
    description:
      'Uma ficha na versão atual, com divisões, exercícios prescritos, séries/reps/descanso/RIR e alternativas.',
    rpc: 'ai_get_plan',
    scope: 'read',
    inputSchema: objectSchema({ plan_id: uuidProperty }, ['plan_id']),
    toParams: (args) => ({ p_plan_id: requiredUuid(args, 'plan_id') }),
  },
  {
    name: 'list_sessions',
    description:
      'Sessões de treino com filtros de data (YYYY-MM-DD) e status; resumo por sessão, sem as séries. Padrão: só concluídas, 20 por página.',
    rpc: 'ai_list_sessions',
    scope: 'read',
    inputSchema: objectSchema({
      from: dateProperty,
      to: dateProperty,
      status: {
        type: 'string',
        enum: ['completed', 'in_progress', 'cancelled', 'all'],
      },
      limit: limitProperty,
      offset: offsetProperty,
    }),
    toParams: (args) => ({
      p_from: optionalDate(args, 'from'),
      p_to: optionalDate(args, 'to'),
      p_status: optionalString(args, 'status') ?? 'completed',
      p_limit: optionalInt(args, 'limit') ?? 20,
      p_offset: optionalInt(args, 'offset') ?? 0,
    }),
  },
  {
    name: 'get_session',
    description: 'Uma sessão com exercícios e séries registradas.',
    rpc: 'ai_get_session',
    scope: 'read',
    inputSchema: objectSchema({ session_id: uuidProperty }, ['session_id']),
    toParams: (args) => ({
      p_session_id: requiredUuid(args, 'session_id'),
    }),
  },
  {
    name: 'exercise_evolution',
    description:
      'Evolução de um exercício (por nome ou id): pontos recentes por sessão concluída (carga máxima, volume, 1RM estimado) e recordes do histórico.',
    rpc: 'ai_exercise_evolution',
    scope: 'read',
    inputSchema: objectSchema({
      exercise: { type: 'string' },
      exercise_id: uuidProperty,
      limit: limitProperty,
    }),
    toParams: (args) => ({
      p_exercise: optionalString(args, 'exercise'),
      p_exercise_id: optionalUuid(args, 'exercise_id'),
      p_limit: optionalInt(args, 'limit') ?? 20,
    }),
  },
  {
    name: 'list_measurements',
    description:
      'Medidas corporais por tipo (weight, arm_right, waist...) e período, mais recentes primeiro.',
    rpc: 'ai_list_measurements',
    scope: 'read',
    inputSchema: objectSchema({
      type: { type: 'string' },
      from: dateProperty,
      to: dateProperty,
      limit: { type: 'integer', minimum: 1, maximum: 200 },
      offset: offsetProperty,
    }),
    toParams: (args) => ({
      p_type: optionalString(args, 'type'),
      p_from: optionalDate(args, 'from'),
      p_to: optionalDate(args, 'to'),
      p_limit: optionalInt(args, 'limit') ?? 50,
      p_offset: optionalInt(args, 'offset') ?? 0,
    }),
  },
  {
    name: 'list_activities',
    description:
      'Atividades avulsas (corrida, Just Dance, ciclismo...) por período.',
    rpc: 'ai_list_activities',
    scope: 'read',
    inputSchema: objectSchema({
      from: dateProperty,
      to: dateProperty,
      limit: limitProperty,
      offset: offsetProperty,
    }),
    toParams: (args) => ({
      p_from: optionalDate(args, 'from'),
      p_to: optionalDate(args, 'to'),
      p_limit: optionalInt(args, 'limit') ?? 20,
      p_offset: optionalInt(args, 'offset') ?? 0,
    }),
  },
  {
    name: 'weekly_summary',
    description:
      'Resumo da semana (segunda a domingo) vs. semana anterior: treinos concluídos, volume, atividades e peso. Ideal para check-in semanal. week_start opcional (qualquer data da semana desejada).',
    rpc: 'ai_weekly_summary',
    scope: 'read',
    inputSchema: objectSchema({ week_start: dateProperty }),
    toParams: (args) => ({
      p_week_start: optionalDate(args, 'week_start'),
    }),
  },
  {
    name: 'propose_plan',
    description:
      'Propõe uma ficha nova ou uma nova versão de uma ficha existente (target_plan_id) para o usuário aprovar no app. Não altera nada direto: a proposta nasce pendente e aparece em card na Home e em Fichas. payload é a ficha inteira no formato de importação JSON (formatVersion 1: name, goal, notes, workouts[{code,name,focus,notes,exercises[{exercise,alternatives,groupKey,sets,repsMin,repsMax,durationSeconds,restSeconds,targetRir,notes}]}]). Markdown não é aceito aqui. Exige escopo propose. Máximo de 5 propostas pendentes por usuário; expiram em 30 dias.',
    rpc: 'ai_propose_plan',
    scope: 'propose',
    inputSchema: objectSchema(
      {
        payload: {
          type: 'object',
          description:
            'Ficha completa no formato de importação formatVersion 1.',
          additionalProperties: true,
        },
        title: { type: 'string', maxLength: 120 },
        summary: { type: 'string', maxLength: 500 },
        rationale: { type: 'string', maxLength: 2000 },
        target_plan_id: uuidProperty,
      },
      ['payload'],
    ),
    toParams: (args) => ({
      p_payload: requiredPlanPayload(args),
      p_title: optionalText(args, 'title', 120),
      p_summary: optionalText(args, 'summary', 500),
      p_rationale: optionalText(args, 'rationale', 2000),
      p_target_plan_id: optionalUuid(args, 'target_plan_id'),
    }),
  },
  {
    name: 'list_my_proposals',
    description:
      'Propostas de ficha do usuário e seus status (pending/approved/rejected/expired), para saber o desfecho do que você propôs. Exige escopo propose.',
    rpc: 'ai_list_my_proposals',
    scope: 'propose',
    inputSchema: objectSchema({
      limit: { type: 'integer', minimum: 1, maximum: 50 },
    }),
    toParams: (args) => ({
      p_limit: optionalInt(args, 'limit') ?? 20,
    }),
  },
  {
    name: 'log_activity',
    description:
      'Registra uma atividade avulsa (corrida, Just Dance, ciclismo...) em nome do usuário, marcada como vinda do agente. Exige escopo write_logs. type: Corrida, Caminhada, Ciclismo, Just Dance, Futebol, Natação, Dança ou "Outro" com custom_type. date opcional (YYYY-MM-DD, padrão hoje no timezone do perfil, nunca futura). duration_seconds obrigatório (1 a 86400). distance_meters e intensity (leve/moderada/forte) opcionais. Envie client_request_id (ex.: um UUID por registro) para retentar sem duplicar: repetir o mesmo id devolve o registro original. O usuário pode excluir no Histórico; você não apaga nem edita registros.',
    rpc: 'ai_log_activity',
    scope: 'write_logs',
    inputSchema: objectSchema(
      {
        type: { type: 'string', maxLength: 60 },
        custom_type: { type: 'string', maxLength: 60 },
        date: dateProperty,
        duration_seconds: { type: 'integer', minimum: 1, maximum: 86400 },
        distance_meters: { type: 'number', exclusiveMinimum: 0 },
        intensity: { type: 'string', enum: ['leve', 'moderada', 'forte'] },
        notes: { type: 'string', maxLength: 500 },
        client_request_id: { type: 'string', maxLength: 128 },
      },
      ['type', 'duration_seconds'],
    ),
    toParams: (args) => ({
      p_type: requiredString(args, 'type', 60),
      p_custom_type: optionalText(args, 'custom_type', 60),
      p_local_date: optionalDate(args, 'date'),
      p_duration_seconds: requiredInt(args, 'duration_seconds'),
      p_distance_meters: optionalNumber(args, 'distance_meters'),
      p_intensity: optionalString(args, 'intensity'),
      p_notes: optionalText(args, 'notes', 500),
      p_client_request_id: optionalText(args, 'client_request_id', 128),
    }),
  },
  {
    name: 'log_measurements',
    description:
      'Registra medidas corporais em nome do usuário, marcadas como vindas do agente. Exige escopo write_logs. measurements: lista de {type, value, unit?, notes?} com type em weight (kg), arm_right/arm_left, chest, waist, hip, thigh_right/thigh_left, calf_right/calf_left, neck (cm) ou body_fat (%); membro sempre por lado. date opcional (YYYY-MM-DD, padrão hoje, nunca futura). Um registro por tipo e data: registrar de novo na mesma data atualiza e a resposta traz previous (valor substituído) — avise o usuário quando replaced=true. Envie client_request_id para retentar sem duplicar.',
    rpc: 'ai_log_measurements',
    scope: 'write_logs',
    inputSchema: objectSchema(
      {
        date: dateProperty,
        measurements: {
          type: 'array',
          minItems: 1,
          maxItems: 20,
          items: objectSchema(
            {
              type: {
                type: 'string',
                enum: [
                  'weight',
                  'arm_right',
                  'arm_left',
                  'chest',
                  'waist',
                  'hip',
                  'thigh_right',
                  'thigh_left',
                  'calf_right',
                  'calf_left',
                  'neck',
                  'body_fat',
                ],
              },
              value: { type: 'number', exclusiveMinimum: 0 },
              unit: { type: 'string', enum: ['kg', 'cm', '%'] },
              notes: { type: 'string', maxLength: 500 },
            },
            ['type', 'value'],
          ),
        },
        client_request_id: { type: 'string', maxLength: 128 },
      },
      ['measurements'],
    ),
    toParams: (args) => ({
      p_local_date: optionalDate(args, 'date'),
      p_measurements: requiredMeasurements(args),
      p_client_request_id: optionalText(args, 'client_request_id', 128),
    }),
  },
]

const TOOL_BY_NAME = new Map(TOOLS.map((tool) => [tool.name, tool]))

type ErrorCode =
  | 'HET_UNAUTHORIZED'
  | 'HET_FORBIDDEN_SCOPE'
  | 'HET_RATE_LIMITED'
  | 'HET_NOT_FOUND'
  | 'HET_VALIDATION'
  | 'HET_INTERNAL'

const ERROR_HTTP_STATUS: Record<ErrorCode, number> = {
  HET_UNAUTHORIZED: 401,
  HET_FORBIDDEN_SCOPE: 403,
  HET_RATE_LIMITED: 429,
  HET_NOT_FOUND: 404,
  HET_VALIDATION: 400,
  HET_INTERNAL: 500,
}

export class GatewayError extends Error {
  readonly code: ErrorCode

  constructor(code: ErrorCode, message: string) {
    super(message)
    this.code = code
  }
}

function errorFromRpc(caught: unknown): GatewayError {
  const message =
    caught instanceof Error
      ? caught.message
      : typeof caught === 'object' && caught !== null && 'message' in caught
        ? String((caught as { message: unknown }).message)
        : ''
  const match = message.match(
    /^(HET_UNAUTHORIZED|HET_FORBIDDEN_SCOPE|HET_RATE_LIMITED|HET_NOT_FOUND|HET_VALIDATION):\s*(.*)$/,
  )
  if (match) {
    return new GatewayError(match[1] as ErrorCode, match[2] || message)
  }
  // Erro interno: não vaza detalhe do banco para o agente.
  return new GatewayError(
    'HET_INTERNAL',
    'Erro interno ao consultar os dados. Tente de novo em instantes.',
  )
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(text),
  )
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
}

function jsonResponse(status: number, payload: unknown): GatewayResponse {
  return {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
    body: JSON.stringify(payload),
  }
}

function errorResponse(error: GatewayError): GatewayResponse {
  return jsonResponse(ERROR_HTTP_STATUS[error.code], {
    error: { code: error.code, message: error.message },
  })
}

/** Remove o prefixo da Edge Function (/functions/v1/ai-gateway). */
function normalizePath(rawPath: string): string {
  const marker = '/ai-gateway'
  const index = rawPath.indexOf(marker)
  if (index >= 0) {
    const rest = rawPath.slice(index + marker.length)
    return rest === '' ? '/' : rest
  }
  return rawPath
}

interface RestRoute {
  tool: ToolDefinition
  args: Record<string, unknown>
  /** POST (proposals/activities/measurements) lê os argumentos do corpo JSON. */
  fromBody?: boolean
}

/** Rotas com leitura (GET) e escrita do agente (POST) no mesmo caminho. */
const READ_WRITE_ROUTES: Record<string, { get: string; post: string }> = {
  '/v1/proposals': { get: 'list_my_proposals', post: 'propose_plan' },
  '/v1/activities': { get: 'list_activities', post: 'log_activity' },
  '/v1/measurements': { get: 'list_measurements', post: 'log_measurements' },
}

function matchRestRoute(
  method: string,
  pathname: string,
  searchParams: URLSearchParams,
): RestRoute | null {
  const readWrite = READ_WRITE_ROUTES[pathname]
  if (readWrite) {
    if (method === 'GET') {
      const query: Record<string, unknown> = {}
      for (const [key, value] of searchParams) query[key] = value
      return { tool: TOOL_BY_NAME.get(readWrite.get)!, args: query }
    }
    if (method === 'POST') {
      return {
        tool: TOOL_BY_NAME.get(readWrite.post)!,
        args: {},
        fromBody: true,
      }
    }
    return null
  }
  if (method !== 'GET') return null
  const query: Record<string, unknown> = {}
  for (const [key, value] of searchParams) query[key] = value

  const planMatch = pathname.match(/^\/v1\/plans\/([^/]+)$/)
  if (planMatch) {
    return {
      tool: TOOL_BY_NAME.get('get_plan')!,
      args: { plan_id: decodeURIComponent(planMatch[1]) },
    }
  }
  const sessionMatch = pathname.match(/^\/v1\/sessions\/([^/]+)$/)
  if (sessionMatch) {
    return {
      tool: TOOL_BY_NAME.get('get_session')!,
      args: { session_id: decodeURIComponent(sessionMatch[1]) },
    }
  }

  const routes: Record<string, string> = {
    '/v1/profile-summary': 'get_profile_summary',
    '/v1/plans': 'list_plans',
    '/v1/sessions': 'list_sessions',
    '/v1/exercises/evolution': 'exercise_evolution',
    '/v1/weekly-summary': 'weekly_summary',
  }
  const toolName = routes[pathname]
  if (!toolName) return null
  if (toolName === 'exercise_evolution' && !query.exercise && query.name) {
    query.exercise = query.name
  }
  return { tool: TOOL_BY_NAME.get(toolName)!, args: query }
}

export function createGatewayHandler(rpc: RpcCaller) {
  // Freio de falhas de autenticação em memória (por isolate da Edge
  // Function): o rate limit do banco só enxerga token conhecido;
  // aqui, 30 falhas/min do mesmo hash ou 60/min do mesmo cliente
  // param de bater no banco. É mitigação, não garantia — isolates
  // diferentes têm contadores diferentes.
  const failures = new Map<string, number[]>()

  function tooManyFailures(key: string, limit: number): boolean {
    const now = Date.now()
    const recent = (failures.get(key) ?? []).filter((at) => now - at < 60_000)
    failures.set(key, recent)
    return recent.length >= limit
  }

  function recordFailure(key: string) {
    const now = Date.now()
    const recent = (failures.get(key) ?? []).filter((at) => now - at < 60_000)
    recent.push(now)
    failures.set(key, recent)
    if (failures.size > 1000) failures.clear()
  }

  async function recordRejected(
    tokenHash: string,
    tool: string,
    scope: 'read' | 'propose' | 'write_logs',
    error: GatewayError,
  ) {
    const status =
      error.code === 'HET_FORBIDDEN_SCOPE' || error.code === 'HET_UNAUTHORIZED'
        ? 'denied'
        : error.code === 'HET_RATE_LIMITED'
          ? 'rate_limited'
          : error.code === 'HET_NOT_FOUND' || error.code === 'HET_VALIDATION'
            ? 'error'
            : null
    if (!status) return
    try {
      await rpc('ai_record_rejected', {
        p_token_hash: tokenHash,
        p_tool: tool,
        p_status: status,
        p_scope: scope,
      })
    } catch {
      // Auditoria de rejeição é best-effort: nunca mascara o erro real.
    }
  }

  async function callTool(
    tokenHash: string,
    tool: ToolDefinition,
    args: Record<string, unknown>,
  ): Promise<unknown> {
    let params: Record<string, unknown>
    try {
      params = tool.toParams(args)
    } catch (caught) {
      const error =
        caught instanceof GatewayError ? caught : errorFromRpc(caught)
      await recordRejected(tokenHash, tool.name, tool.scope, error)
      throw error
    }
    try {
      return await rpc(tool.rpc, { p_token_hash: tokenHash, ...params })
    } catch (caught) {
      const error = errorFromRpc(caught)
      await recordRejected(tokenHash, tool.name, tool.scope, error)
      throw error
    }
  }

  async function authenticate(
    request: GatewayRequest,
  ): Promise<{ tokenHash: string } | GatewayResponse> {
    const authorization = request.headers['authorization'] ?? ''
    const match = authorization.match(/^Bearer\s+(.+)$/i)
    const token = match?.[1]?.trim() ?? ''
    const clientKey = request.clientKey ?? 'sem-cliente'
    if (tooManyFailures(`client:${clientKey}`, 60)) {
      return errorResponse(
        new GatewayError(
          'HET_RATE_LIMITED',
          'Muitas tentativas de autenticação que falharam. Aguarde um minuto.',
        ),
      )
    }
    if (!TOKEN_PATTERN.test(token)) {
      recordFailure(`client:${clientKey}`)
      return errorResponse(
        new GatewayError(
          'HET_UNAUTHORIZED',
          'Token ausente ou inválido. Envie o header Authorization: Bearer het_... gerado em Ajustes → Integração com IA.',
        ),
      )
    }
    const tokenHash = await sha256Hex(token)
    if (tooManyFailures(`hash:${tokenHash}`, 30)) {
      return errorResponse(
        new GatewayError(
          'HET_RATE_LIMITED',
          'Muitas tentativas de autenticação que falharam. Aguarde um minuto.',
        ),
      )
    }
    return { tokenHash }
  }

  function noteAuthFailure(
    request: GatewayRequest,
    tokenHash: string,
    error: GatewayError,
  ) {
    if (error.code !== 'HET_UNAUTHORIZED') return
    recordFailure(`hash:${tokenHash}`)
    recordFailure(`client:${request.clientKey ?? 'sem-cliente'}`)
  }

  async function handleRest(
    request: GatewayRequest,
    pathname: string,
    searchParams: URLSearchParams,
  ): Promise<GatewayResponse> {
    const route = matchRestRoute(request.method, pathname, searchParams)
    if (!route) {
      const knownPath =
        pathname in READ_WRITE_ROUTES ||
        matchRestRoute('GET', pathname, searchParams) !== null
      if (knownPath) {
        return jsonResponse(405, {
          error: {
            code: 'HET_VALIDATION',
            message:
              pathname in READ_WRITE_ROUTES
                ? 'Método não suportado nesta rota (use GET ou POST).'
                : 'Método não suportado nesta rota (use GET).',
          },
        })
      }
      return errorResponse(
        new GatewayError('HET_NOT_FOUND', 'Rota não encontrada.'),
      )
    }
    const auth = await authenticate(request)
    if (!('tokenHash' in auth)) return auth
    let args = route.args
    if (route.fromBody) {
      let parsed: unknown
      try {
        parsed = JSON.parse(request.body ?? '')
      } catch {
        const error = new GatewayError(
          'HET_VALIDATION',
          'Corpo da requisição deve ser JSON válido com os parâmetros da ferramenta.',
        )
        await recordRejected(
          auth.tokenHash,
          route.tool.name,
          route.tool.scope,
          error,
        )
        return errorResponse(error)
      }
      if (
        typeof parsed !== 'object' ||
        parsed === null ||
        Array.isArray(parsed)
      ) {
        const error = new GatewayError(
          'HET_VALIDATION',
          'Corpo da requisição deve ser um objeto JSON com os parâmetros da ferramenta.',
        )
        await recordRejected(
          auth.tokenHash,
          route.tool.name,
          route.tool.scope,
          error,
        )
        return errorResponse(error)
      }
      args = parsed as Record<string, unknown>
    }
    try {
      const data = await callTool(auth.tokenHash, route.tool, args)
      return jsonResponse(route.fromBody ? 201 : 200, data)
    } catch (caught) {
      const error =
        caught instanceof GatewayError ? caught : errorFromRpc(caught)
      noteAuthFailure(request, auth.tokenHash, error)
      return errorResponse(error)
    }
  }

  function jsonRpcResult(id: unknown, result: unknown): GatewayResponse {
    return jsonResponse(200, { jsonrpc: '2.0', id, result })
  }

  function jsonRpcError(
    id: unknown,
    code: number,
    message: string,
    status = 200,
    data?: unknown,
  ): GatewayResponse {
    return jsonResponse(status, {
      jsonrpc: '2.0',
      id,
      error: { code, message, ...(data !== undefined ? { data } : {}) },
    })
  }

  async function handleMcp(request: GatewayRequest): Promise<GatewayResponse> {
    if (request.method !== 'POST') {
      // Sem stream SSE: respostas são JSON por requisição
      // (Streamable HTTP stateless). GET/DELETE não têm o que fazer.
      return jsonResponse(405, {
        error: {
          code: 'HET_VALIDATION',
          message: 'Use POST no endpoint MCP.',
        },
      })
    }

    let payload: unknown
    try {
      payload = JSON.parse(request.body ?? '')
    } catch {
      return jsonRpcError(null, -32700, 'JSON inválido.', 400)
    }
    if (
      typeof payload !== 'object' ||
      payload === null ||
      Array.isArray(payload)
    ) {
      return jsonRpcError(null, -32600, 'Requisição JSON-RPC inválida.', 400)
    }

    const message = payload as {
      id?: unknown
      method?: unknown
      params?: Record<string, unknown>
    }
    const id = message.id ?? null
    const method = typeof message.method === 'string' ? message.method : ''
    const params = message.params ?? {}

    // Notificações (sem id) são aceitas sem resposta, como manda o MCP.
    if (message.id === undefined) {
      return { status: 202, headers: {}, body: '' }
    }

    // Token presente e bem-formado em tudo (a validade/escopo quem
    // confirma é a RPC, na chamada da ferramenta).
    const earlyAuth = await authenticate(request)
    if (!('tokenHash' in earlyAuth)) {
      const body = JSON.parse(earlyAuth.body) as {
        error: { code: string; message: string }
      }
      return jsonRpcError(id, -32001, body.error.message, earlyAuth.status, {
        code: body.error.code,
      })
    }

    if (method === 'initialize') {
      const requested =
        typeof params.protocolVersion === 'string' ? params.protocolVersion : ''
      return jsonRpcResult(id, {
        protocolVersion: SUPPORTED_PROTOCOL_VERSIONS.includes(requested)
          ? requested
          : '2025-03-26',
        capabilities: { tools: {} },
        serverInfo: { name: 'hoje-eu-treinei', version: '0.1.0' },
        instructions:
          'Dados de treino do usuário no HojeEuTreinei. Leitura com escopo read; com escopo propose, propose_plan cria uma proposta de ficha para o usuário aprovar no app (nunca altera a ficha direto); com escopo write_logs, log_activity e log_measurements registram atividade e medidas marcados como vindos do agente (use client_request_id para retentar sem duplicar). Comece por get_profile_summary ou weekly_summary. Datas são locais (YYYY-MM-DD) no timezone do perfil.',
      })
    }
    if (method === 'ping') return jsonRpcResult(id, {})
    if (method === 'tools/list') {
      return jsonRpcResult(id, {
        tools: TOOLS.map((tool) => ({
          name: tool.name,
          description: tool.description,
          inputSchema: tool.inputSchema,
        })),
      })
    }
    if (method !== 'tools/call') {
      return jsonRpcError(id, -32601, `Método não suportado: ${method}`)
    }

    const toolName = typeof params.name === 'string' ? params.name : ''
    const tool = TOOL_BY_NAME.get(toolName)
    if (!tool) {
      return jsonRpcError(id, -32602, `Ferramenta desconhecida: ${toolName}`)
    }
    const args =
      typeof params.arguments === 'object' && params.arguments !== null
        ? (params.arguments as Record<string, unknown>)
        : {}

    const auth = await authenticate(request)
    if (!('tokenHash' in auth)) {
      // 401 também no MCP: o cliente precisa saber que é o token.
      const body = JSON.parse(auth.body) as {
        error: { code: string; message: string }
      }
      return jsonRpcError(id, -32001, body.error.message, auth.status, {
        code: body.error.code,
      })
    }

    try {
      const data = await callTool(auth.tokenHash, tool, args)
      return jsonRpcResult(id, {
        content: [{ type: 'text', text: JSON.stringify(data) }],
        structuredContent: data,
        isError: false,
      })
    } catch (caught) {
      const error =
        caught instanceof GatewayError ? caught : errorFromRpc(caught)
      noteAuthFailure(request, auth.tokenHash, error)
      if (
        error.code === 'HET_UNAUTHORIZED' ||
        error.code === 'HET_FORBIDDEN_SCOPE' ||
        error.code === 'HET_RATE_LIMITED'
      ) {
        return jsonRpcError(
          id,
          -32001,
          error.message,
          ERROR_HTTP_STATUS[error.code],
          { code: error.code },
        )
      }
      // Erro da ferramenta (não encontrado, validação): o agente lê
      // e corrige, sem derrubar o transporte.
      return jsonRpcResult(id, {
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              error: { code: error.code, message: error.message },
            }),
          },
        ],
        isError: true,
      })
    }
  }

  return async function handle(
    request: GatewayRequest,
  ): Promise<GatewayResponse> {
    const bodyBytes = new TextEncoder().encode(request.body ?? '').length
    if (bodyBytes > MAX_BODY_BYTES) {
      return errorResponse(
        new GatewayError(
          'HET_VALIDATION',
          'Corpo da requisição grande demais.',
        ),
      )
    }

    let url: URL
    try {
      url = new URL(normalizePath(request.path), 'http://gateway.local')
    } catch {
      return errorResponse(
        new GatewayError('HET_VALIDATION', 'Caminho inválido.'),
      )
    }
    const pathname =
      url.pathname.length > 1 ? url.pathname.replace(/\/+$/, '') : url.pathname

    if (pathname === '/' || pathname === '/health') {
      return jsonResponse(200, { ok: true, service: 'ai-gateway' })
    }
    if (pathname === '/mcp') return handleMcp(request)
    if (pathname.startsWith('/v1/')) {
      return handleRest(request, pathname, url.searchParams)
    }
    return errorResponse(
      new GatewayError('HET_NOT_FOUND', 'Rota não encontrada.'),
    )
  }
}
