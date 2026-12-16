import { LoaderCircle, Play } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Button } from '../../components/ui/button'
import { buttonVariants } from '../../components/ui/button-variants'
import { FieldError } from '../../components/ui/input'
import { friendlySupabaseError } from '../../lib/errors'
import { cn } from '../../lib/utils'
import { fetchActiveSession, type SessionSummary } from './sessions-api'
import { useStartSession } from './sessions-hooks'

/**
 * Botão "Iniciar treino" de um treino da ficha. Se já houver sessão em
 * andamento, avisa e oferece continuar a existente em vez de criar outra.
 */
export function StartWorkoutButton({
  planWorkoutId,
  label = 'Iniciar treino',
  className,
}: {
  planWorkoutId: string
  label?: string
  className?: string
}) {
  const navigate = useNavigate()
  const start = useStartSession()
  const [activeExisting, setActiveExisting] = useState<SessionSummary | null>(
    null,
  )
  const [error, setError] = useState<string | null>(null)

  async function onStart() {
    setError(null)
    setActiveExisting(null)
    try {
      const active = await fetchActiveSession()
      if (active) {
        setActiveExisting(active)
        return
      }
      const sessionId = await start.mutateAsync({ planWorkoutId })
      navigate(`/sessao/${sessionId}`)
    } catch (err) {
      // Pode ter surgido uma sessão ativa no caminho: oferece continuar.
      const active = await fetchActiveSession().catch(() => null)
      if (active) {
        setActiveExisting(active)
      } else {
        setError(
          navigator.onLine
            ? friendlySupabaseError(err)
            : 'Iniciar um treino precisa de internet nesta etapa. Conecte-se e tente de novo.',
        )
      }
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <Button
        onClick={() => void onStart()}
        disabled={start.isPending}
        className={cn('min-h-11', className)}
      >
        {start.isPending ? <LoaderCircle className="animate-spin" /> : <Play />}
        {label}
      </Button>
      {activeExisting && (
        <div
          role="alert"
          className="flex flex-col items-start gap-2 rounded-md border border-border bg-secondary/50 p-3 text-sm"
        >
          <p>
            Você já tem um treino em andamento
            {activeExisting.workoutCode
              ? ` (${activeExisting.workoutCode} — ${activeExisting.workoutName})`
              : ` (${activeExisting.workoutName})`}
            . Continue ele ou finalize/cancele antes de iniciar outro.
          </p>
          <Link
            to={`/sessao/${activeExisting.id}`}
            className={buttonVariants({ size: 'sm' })}
          >
            Continuar treino em andamento
          </Link>
        </div>
      )}
      <FieldError message={error ?? undefined} />
    </div>
  )
}
