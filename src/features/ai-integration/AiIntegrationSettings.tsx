import {
  Bot,
  Check,
  Copy,
  KeyRound,
  LoaderCircle,
  ShieldBan,
  TriangleAlert,
} from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { Button } from '../../components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../components/ui/card'
import { Input } from '../../components/ui/input'
import { friendlySupabaseError } from '../../lib/errors'
import { supabase, supabaseUrl } from '../../lib/supabase'
import {
  SCOPE_OPTIONS,
  auditStatusLabel,
  connectionInstructions,
  formatDateTime,
  gatewayUrls,
  isTokenActive,
  scopeLabel,
  selectedScopes,
  type ApiTokenSummary,
} from './ai-integration-utils'
import { ProposalListItem } from './ProposalPages'
import { usePlanProposals } from './proposals-api'

/**
 * Seção "Integração com IA" das Configurações (leitura, propostas
 * de ficha com aprovação no app e registro de atividade/medida
 * marcado com a origem).
 *
 * O usuário cria tokens pessoais (um por agente), copia as
 * instruções de conexão MCP/REST e revoga quando quiser. O token
 * em claro aparece uma única vez, logo após a criação — depois só
 * o prefixo identifica o token, e o banco guarda só o hash.
 * Gestão toda via RPCs (create/list/revoke/list_my_api_audit_log,
 * migration 0008); o front nunca lê token_hash.
 */

interface CreatedToken {
  name: string
  token: string
  token_prefix: string
}

interface AuditEntry {
  id: string
  token_name: string
  /** Nulo quando o token já foi limpo (revogado há +30 dias). */
  token_prefix: string | null
  tool: string
  scope: string
  status: string
  created_at: string
}

async function rpcJson<T>(fn: string, params?: Record<string, unknown>) {
  if (!supabase) throw new Error('Supabase não configurado.')
  const { data, error } = await supabase.rpc(fn, params)
  if (error) throw error
  return data as T
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

/**
 * Botão de copiar com feedback no próprio botão: vira "Copiado ✓"
 * por ~2s (pedido do Ivan — o aviso longe do botão passava
 * despercebido). Se a cópia falhar, mostra o erro no botão e avisa
 * para copiar manualmente. O texto do feedback também vai num
 * aria-live para leitor de tela.
 */
function CopyButton({
  label,
  copiedLabel,
  text,
  variant = 'secondary',
  onCopyError,
}: {
  label: string
  copiedLabel: string
  text: string
  variant?: 'secondary' | 'outline'
  onCopyError: () => void
}) {
  const [feedback, setFeedback] = useState<'copied' | 'error' | null>(null)
  const timer = useRef<number | null>(null)

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current)
    },
    [],
  )

  async function onClick() {
    const copied = await copyText(text)
    setFeedback(copied ? 'copied' : 'error')
    if (!copied) onCopyError()
    if (timer.current !== null) window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setFeedback(null), 2000)
  }

  return (
    <>
      <Button
        type="button"
        variant={variant}
        className="min-h-11"
        onClick={() => void onClick()}
      >
        {feedback === 'copied' ? (
          <>
            <Check /> {copiedLabel}
          </>
        ) : feedback === 'error' ? (
          <>
            <TriangleAlert /> Não consegui copiar
          </>
        ) : (
          <>
            <Copy /> {label}
          </>
        )}
      </Button>
      <span aria-live="polite" className="sr-only">
        {feedback === 'copied'
          ? copiedLabel
          : feedback === 'error'
            ? 'Não consegui copiar automaticamente. Selecione o texto e copie manualmente.'
            : ''}
      </span>
    </>
  )
}

export function AiIntegrationSettings() {
  const [name, setName] = useState('')
  const [withPropose, setWithPropose] = useState(false)
  const [withWriteLogs, setWithWriteLogs] = useState(false)
  const [creating, setCreating] = useState(false)
  const [created, setCreated] = useState<CreatedToken | null>(null)
  const [revokingId, setRevokingId] = useState<string | null>(null)
  const [status, setStatus] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  const urls = gatewayUrls(supabaseUrl)

  const tokensQuery = useQuery({
    queryKey: ['ai-integration', 'tokens'],
    queryFn: () => rpcJson<ApiTokenSummary[]>('list_api_tokens'),
  })
  const auditQuery = useQuery({
    queryKey: ['ai-integration', 'audit'],
    queryFn: () =>
      rpcJson<AuditEntry[]>('list_my_api_audit_log', { p_limit: 10 }),
  })
  const proposalsQuery = usePlanProposals()
  const proposals = proposalsQuery.data ?? []
  const recentDecided = proposals
    .filter((proposal) => proposal.status !== 'pending')
    .slice(0, 5)
  const tokens = Array.isArray(tokensQuery.data) ? tokensQuery.data : []
  const audit = Array.isArray(auditQuery.data) ? auditQuery.data : []
  const loading = tokensQuery.isLoading
  const error =
    actionError ??
    (tokensQuery.error ? friendlySupabaseError(tokensQuery.error) : null)

  async function load() {
    await Promise.all([tokensQuery.refetch(), auditQuery.refetch()])
  }

  async function onCreate() {
    if (creating) return
    const trimmed = name.trim()
    if (!trimmed) {
      setActionError('Dê um nome ao token, ex.: o nome do agente que vai usar.')
      return
    }
    setCreating(true)
    setActionError(null)
    setStatus(null)
    try {
      const result = await rpcJson<CreatedToken>('create_api_token', {
        p_name: trimmed,
        p_scopes: selectedScopes({
          propose: withPropose,
          writeLogs: withWriteLogs,
        }),
      })
      setCreated(result)
      setName('')
      await load()
    } catch (caught) {
      setActionError(friendlySupabaseError(caught))
    } finally {
      setCreating(false)
    }
  }

  async function onRevoke(token: ApiTokenSummary) {
    if (revokingId) return
    const confirmed = window.confirm(
      `Revogar o token "${token.name}" (${token.token_prefix}…)? ` +
        'O agente que usa esse token perde o acesso imediatamente. ' +
        'Isso não apaga nenhum dado seu.',
    )
    if (!confirmed) return
    setRevokingId(token.id)
    setActionError(null)
    setStatus(null)
    try {
      await rpcJson('revoke_api_token', { p_token_id: token.id })
      if (created?.token_prefix === token.token_prefix) setCreated(null)
      setStatus(`Token "${token.name}" revogado.`)
      await load()
    } catch (caught) {
      setActionError(friendlySupabaseError(caught))
    } finally {
      setRevokingId(null)
    }
  }

  function onCopyError() {
    setStatus(
      'Não consegui copiar automaticamente — selecione o texto e copie manualmente.',
    )
  }

  return (
    <section aria-label="Integração com IA">
      <Card>
        <CardHeader className="flex-row items-start gap-3 space-y-0">
          <Bot className="mt-0.5 size-5 shrink-0 text-primary" />
          <div className="flex flex-col gap-1.5">
            <CardTitle>Integração com IA</CardTitle>
            <CardDescription>
              Gere um token para o seu agente de IA ler seus treinos (fichas,
              sessões, evolução, medidas e o resumo da semana) via MCP ou REST
              e, se você marcar, propor ficha nova ou nova versão para você
              aprovar aqui no app e registrar atividade avulsa e medida corporal
              em seu nome, marcados com o selo “via agente”. Um token por
              agente, sem expiração — revogue quando quiser. O agente nunca
              altera ficha nem apaga nada direto: proposta só vira ficha com a
              sua aprovação, e registro dele você exclui quando quiser. Token
              antigo sem um escopo não ganha esse escopo; para propor ou
              registrar, gere um token novo com a caixa marcada.
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          {/* Criar token */}
          <div className="flex flex-col gap-3">
            <label htmlFor="ai-token-name" className="text-sm font-medium">
              Novo token
            </label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                id="ai-token-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Nome do agente, ex.: Muse"
                maxLength={80}
                disabled={creating}
              />
              <Button
                type="button"
                className="min-h-11 shrink-0"
                disabled={creating}
                onClick={() => void onCreate()}
              >
                {creating ? (
                  <LoaderCircle className="animate-spin" />
                ) : (
                  <KeyRound />
                )}
                {creating ? 'Gerando…' : 'Gerar token'}
              </Button>
            </div>
            <ul className="flex flex-col gap-2">
              {SCOPE_OPTIONS.map((option) => (
                <li key={option.scope} className="flex items-start gap-2">
                  <input
                    type="checkbox"
                    className="mt-1 size-4 shrink-0"
                    checked={
                      option.scope === 'read' ||
                      (option.scope === 'propose' && withPropose) ||
                      (option.scope === 'write_logs' && withWriteLogs)
                    }
                    disabled={!option.available || option.scope === 'read'}
                    onChange={(event) => {
                      if (option.scope === 'propose') {
                        setWithPropose(event.target.checked)
                      } else if (option.scope === 'write_logs') {
                        setWithWriteLogs(event.target.checked)
                      }
                    }}
                    aria-label={`Escopo ${option.label}`}
                  />
                  <span className="text-sm">
                    <span className="font-medium">{option.label}</span>
                    <span className="text-muted-foreground">
                      {' '}
                      — {option.description}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </div>

          {/* Token recém-criado: aparece uma única vez */}
          {created && (
            <div className="flex flex-col gap-3 rounded-md border border-primary/40 bg-primary/5 p-3">
              <p className="text-sm font-medium">
                Token “{created.name}” criado. Copie agora: ele não aparece de
                novo e deve ser guardado como senha.
              </p>
              <code className="break-all rounded bg-background px-2 py-1.5 text-sm">
                {created.token}
              </code>
              <div className="flex flex-wrap gap-2">
                <CopyButton
                  label="Copiar token"
                  copiedLabel="Token copiado ✓"
                  text={created.token}
                  onCopyError={onCopyError}
                />
                {urls && (
                  <CopyButton
                    label="Copiar instruções de conexão"
                    copiedLabel="Instruções copiadas ✓"
                    text={connectionInstructions(urls, created.token)}
                    onCopyError={onCopyError}
                  />
                )}
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11"
                  onClick={() => setCreated(null)}
                >
                  Já guardei
                </Button>
              </div>
            </div>
          )}

          {/* Propostas de ficha */}
          {(proposals.length > 0 || proposalsQuery.isLoading) && (
            <div className="flex flex-col gap-2">
              <h3 className="text-sm font-medium">Propostas de ficha</h3>
              {proposalsQuery.isLoading ? (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <LoaderCircle className="size-4 animate-spin" /> Carregando…
                </p>
              ) : (
                <>
                  {proposals
                    .filter((proposal) => proposal.status === 'pending')
                    .map((proposal) => (
                      <ProposalListItem key={proposal.id} proposal={proposal} />
                    ))}
                  {recentDecided.map((proposal) => (
                    <ProposalListItem key={proposal.id} proposal={proposal} />
                  ))}
                </>
              )}
            </div>
          )}

          {/* Tokens existentes */}
          <div className="flex flex-col gap-2">
            <h3 className="text-sm font-medium">Seus tokens</h3>
            {loading ? (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <LoaderCircle className="size-4 animate-spin" /> Carregando…
              </p>
            ) : tokens.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Nenhum token ainda. Gere o primeiro acima para conectar seu
                agente.
              </p>
            ) : (
              <ul className="flex flex-col gap-2">
                {tokens.map((token) => {
                  const active = isTokenActive(token)
                  return (
                    <li
                      key={token.id}
                      className="flex flex-col gap-1 rounded-md border p-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium">{token.name}</span>
                        <span
                          className={
                            active
                              ? 'text-xs font-medium text-primary'
                              : 'text-xs font-medium text-destructive'
                          }
                        >
                          {token.revoked_at
                            ? 'revogado'
                            : active
                              ? 'ativo'
                              : 'expirado'}
                        </span>
                      </div>
                      <p className="text-sm text-muted-foreground">
                        <code>{token.token_prefix}…</code> ·{' '}
                        {token.scopes.map(scopeLabel).join(', ')} · criado em{' '}
                        {formatDateTime(token.created_at)} · último uso:{' '}
                        {formatDateTime(token.last_used_at)}
                      </p>
                      {active && (
                        <Button
                          type="button"
                          variant="outline"
                          className="min-h-11 self-start"
                          disabled={revokingId !== null}
                          onClick={() => void onRevoke(token)}
                        >
                          {revokingId === token.id ? (
                            <LoaderCircle className="animate-spin" />
                          ) : (
                            <ShieldBan />
                          )}
                          Revogar
                        </Button>
                      )}
                    </li>
                  )
                })}
              </ul>
            )}
          </div>

          <p className="text-xs text-muted-foreground">
            Chamadas do agente ficam registradas por 90 dias; tokens revogados
            são removidos após 30 dias (propostas e registros feitos por eles
            permanecem).
          </p>

          {/* Instruções de conexão (sem token real) */}
          {urls && (
            <div className="flex flex-col gap-2">
              <h3 className="text-sm font-medium">Como conectar</h3>
              <p className="text-sm text-muted-foreground">
                Endpoint MCP:{' '}
                <code className="break-all text-foreground">{urls.mcpUrl}</code>
                <br />
                REST:{' '}
                <code className="break-all text-foreground">
                  {urls.restBaseUrl}
                </code>
                <br />
                Autenticação:{' '}
                <code className="text-foreground">
                  Authorization: Bearer het_SEU_TOKEN
                </code>
              </p>
              <div className="flex">
                <CopyButton
                  label="Copiar instruções (sem o token)"
                  copiedLabel="Instruções copiadas ✓"
                  text={connectionInstructions(urls)}
                  variant="outline"
                  onCopyError={onCopyError}
                />
              </div>
            </div>
          )}

          {/* Últimas chamadas */}
          {audit.length > 0 && (
            <div className="flex flex-col gap-2">
              <h3 className="text-sm font-medium">
                Últimas chamadas do agente
              </h3>
              <ul className="flex flex-col gap-1 text-sm text-muted-foreground">
                {audit.map((entry) => (
                  <li key={entry.id}>
                    {formatDateTime(entry.created_at)} · {entry.token_name}{' '}
                    chamou <code className="text-foreground">{entry.tool}</code>{' '}
                    — {auditStatusLabel(entry.status)}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div aria-live="polite" className="flex flex-col gap-1">
            {status && (
              <p className="text-sm text-muted-foreground">{status}</p>
            )}
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
          </div>
        </CardContent>
      </Card>
    </section>
  )
}
