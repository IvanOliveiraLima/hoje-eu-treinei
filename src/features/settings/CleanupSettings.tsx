import { LoaderCircle, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Button } from '../../components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../components/ui/card'
import { friendlySupabaseError } from '../../lib/errors'
import { supabase } from '../../lib/supabase'

/**
 * Limpeza de sessões canceladas: a rotina semanal no banco apaga as
 * canceladas há mais de 7 dias; aqui o usuário dispara a mesma
 * limpeza na hora (RPC cleanup_my_cancelled_sessions, só as dele).
 */

async function cleanupMyCancelledSessions(): Promise<number> {
  if (!supabase) throw new Error('Supabase não configurado.')
  const { data, error } = await supabase.rpc('cleanup_my_cancelled_sessions')
  if (error) throw error
  return typeof data === 'number' ? data : 0
}

export function CleanupSettings() {
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function onCleanup() {
    if (busy) return
    const confirmed = window.confirm(
      'Apagar agora as suas sessões canceladas há mais de 7 dias? ' +
        'Isso não tem volta. Canceladas recentes continuam guardadas ' +
        'até completarem 7 dias.',
    )
    if (!confirmed) return
    setBusy(true)
    setStatus(null)
    setError(null)
    try {
      const deleted = await cleanupMyCancelledSessions()
      setStatus(
        deleted === 0
          ? 'Nenhuma sessão cancelada antiga para apagar — está tudo limpo.'
          : deleted === 1
            ? '1 sessão cancelada antiga foi apagada.'
            : `${deleted} sessões canceladas antigas foram apagadas.`,
      )
    } catch (caught) {
      setError(friendlySupabaseError(caught))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section aria-label="Limpeza de sessões canceladas">
      <Card>
        <CardHeader className="flex-row items-start gap-3 space-y-0">
          <Trash2 className="mt-0.5 size-5 shrink-0 text-primary" />
          <div className="flex flex-col gap-1.5">
            <CardTitle>Sessões canceladas</CardTitle>
            <CardDescription>
              Treino cancelado não entra no histórico e não fica guardado para
              sempre: as sessões canceladas há mais de 7 dias são apagadas
              automaticamente uma vez por semana. Se quiser, limpe as suas
              agora.
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <Button
            type="button"
            variant="outline"
            className="min-h-11 self-start"
            disabled={busy}
            onClick={() => void onCleanup()}
          >
            {busy ? <LoaderCircle className="animate-spin" /> : <Trash2 />}
            {busy ? 'Limpando…' : 'Limpar canceladas agora'}
          </Button>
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
