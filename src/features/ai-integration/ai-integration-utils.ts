/**
 * Utilidades puras da seção "Integração com IA" (Ajustes):
 * URLs do gateway, instruções de conexão copiáveis e rótulos.
 * O token em claro só aparece nas instruções geradas logo após a
 * criação; nas instruções gerais vai um placeholder.
 */

export type ApiScope = 'read' | 'propose' | 'write_logs'

export interface ScopeOption {
  scope: ApiScope
  label: string
  description: string
  /** Todos os escopos disponíveis desde a Fase 3. */
  available: boolean
}

export const SCOPE_OPTIONS: ScopeOption[] = [
  {
    scope: 'read',
    label: 'Leitura',
    description:
      'O agente lê fichas, sessões, evolução, medidas, atividades e o resumo da semana.',
    available: true,
  },
  {
    scope: 'propose',
    label: 'Propor ficha',
    description:
      'O agente propõe uma ficha nova ou nova versão para você aprovar no app (card na Home e em Fichas). Inclui a leitura.',
    available: true,
  },
  {
    scope: 'write_logs',
    label: 'Registrar atividade/medida',
    description:
      'O agente registra atividade avulsa e medida corporal em seu nome, marcados como vindos dele (selo “via agente”). Não apaga nem edita histórico. Inclui a leitura.',
    available: true,
  },
]

export function scopeLabel(scope: string): string {
  return SCOPE_OPTIONS.find((option) => option.scope === scope)?.label ?? scope
}

export interface GatewayUrls {
  mcpUrl: string
  restBaseUrl: string
}

/** URLs do gateway a partir da URL pública do projeto Supabase. */
export function gatewayUrls(
  supabaseUrl: string | null | undefined,
): GatewayUrls | null {
  const base = supabaseUrl?.trim().replace(/\/+$/, '')
  if (!base) return null
  const gateway = `${base}/functions/v1/ai-gateway`
  return { mcpUrl: `${gateway}/mcp`, restBaseUrl: `${gateway}/v1` }
}

export const TOKEN_PLACEHOLDER = 'het_SEU_TOKEN'

/**
 * Instruções de conexão prontas para colar na configuração do
 * agente. Com `token` real, só logo após a criação; sem ele, vai o
 * placeholder (o token não pode ser recuperado depois).
 */
export function connectionInstructions(
  urls: GatewayUrls,
  token: string = TOKEN_PLACEHOLDER,
): string {
  return [
    'HojeEuTreinei — integração com IA (leitura; propor ficha com o escopo propose; registrar atividade/medida com o escopo write_logs)',
    '',
    `Endpoint MCP (Streamable HTTP): ${urls.mcpUrl}`,
    `Header de autenticação: Authorization: Bearer ${token}`,
    '',
    'Exemplo de configuração MCP genérica:',
    JSON.stringify(
      {
        mcpServers: {
          'hoje-eu-treinei': {
            url: urls.mcpUrl,
            headers: { Authorization: `Bearer ${token}` },
          },
        },
      },
      null,
      2,
    ),
    '',
    'REST equivalente (ex.: resumo da semana):',
    `curl "${urls.restBaseUrl}/weekly-summary" -H "Authorization: Bearer ${token}"`,
  ].join('\n')
}

export type AuditStatus = 'ok' | 'error' | 'denied' | 'rate_limited'

export function auditStatusLabel(status: string): string {
  switch (status) {
    case 'ok':
      return 'ok'
    case 'error':
      return 'erro'
    case 'denied':
      return 'negado'
    case 'rate_limited':
      return 'limite atingido'
    default:
      return status
  }
}

/** Data/hora curta em pt-BR para listas de tokens e auditoria. */
export function formatDateTime(iso: string | null): string {
  if (!iso) return 'nunca'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '—'
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}

export interface ApiTokenSummary {
  id: string
  name: string
  token_prefix: string
  scopes: string[]
  created_at: string
  last_used_at: string | null
  expires_at: string | null
  revoked_at: string | null
}

export function isTokenActive(
  token: Pick<ApiTokenSummary, 'revoked_at' | 'expires_at'>,
  now: Date = new Date(),
): boolean {
  if (token.revoked_at) return false
  if (token.expires_at && new Date(token.expires_at) <= now) return false
  return true
}

/**
 * Escopos do token a partir das caixas da tela: leitura sempre
 * entra (propor e registrar exigem contexto), na ordem canônica
 * read, propose, write_logs — a mesma que o banco grava.
 */
export function selectedScopes(options: {
  propose: boolean
  writeLogs: boolean
}): ApiScope[] {
  const scopes: ApiScope[] = ['read']
  if (options.propose) scopes.push('propose')
  if (options.writeLogs) scopes.push('write_logs')
  return scopes
}
