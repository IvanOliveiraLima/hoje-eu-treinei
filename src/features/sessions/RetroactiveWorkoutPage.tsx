import { ArrowLeft, CalendarClock, LoaderCircle, Play } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Button } from '../../components/ui/button'
import { buttonVariants } from '../../components/ui/button-variants'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../components/ui/card'
import { FieldError, Input } from '../../components/ui/input'
import { friendlySupabaseError } from '../../lib/errors'
import { cn } from '../../lib/utils'
import { usePlanDetail, usePlans } from '../plans/plans-hooks'
import {
  addDaysToLocalDate,
  deviceTimezone,
  localDateInTimezone,
  validateRetroactiveDate,
} from './session-utils'
import { fetchActiveSession, type SessionSummary } from './sessions-api'
import { useStartSession } from './sessions-hooks'

const selectClass =
  'h-12 w-full rounded-md border border-input bg-background px-3 text-base text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50'

/**
 * Registrar um treino de um dia passado: escolhe ficha, treino e data
 * e cria a sessão já com aquela data — o preenchimento das séries é a
 * tela de sessão normal, em modo retroativo.
 */
export function RetroactiveWorkoutPage() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const { data: plans, isLoading: plansLoading } = usePlans()
  const start = useStartSession()

  const today = localDateInTimezone(new Date(), deviceTimezone())
  const [planId, setPlanId] = useState(searchParams.get('planId') ?? '')
  const [workoutId, setWorkoutId] = useState('')
  const [date, setDate] = useState(() => addDaysToLocalDate(today, -1))
  const [error, setError] = useState<string | null>(null)
  const [activeExisting, setActiveExisting] = useState<SessionSummary | null>(
    null,
  )

  // Sem ficha escolhida (ou a do link não existe mais), usa a primeira.
  const effectivePlanId = plans?.some((plan) => plan.id === planId)
    ? planId
    : (plans?.[0]?.id ?? '')
  const { data: plan, isLoading: planLoading } = usePlanDetail(effectivePlanId)
  const workouts = plan?.workouts ?? []
  const effectiveWorkoutId = workouts.some((w) => w.id === workoutId)
    ? workoutId
    : (workouts[0]?.id ?? '')

  const dateError = validateRetroactiveDate(date, today)

  async function onConfirm() {
    setError(null)
    setActiveExisting(null)
    if (dateError || !effectiveWorkoutId) return
    try {
      const active = await fetchActiveSession()
      if (active) {
        setActiveExisting(active)
        return
      }
      const sessionId = await start.mutateAsync({
        planWorkoutId: effectiveWorkoutId,
        localDate: date,
      })
      navigate(`/sessao/${sessionId}`)
    } catch (err) {
      const active = await fetchActiveSession().catch(() => null)
      if (active) {
        setActiveExisting(active)
      } else {
        setError(
          navigator.onLine
            ? friendlySupabaseError(err)
            : 'Registrar um treino anterior precisa de internet nesta etapa. Conecte-se e tente de novo.',
        )
      }
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <Link
        to="/"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" />
        Voltar ao início
      </Link>

      <header className="flex flex-col gap-1">
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
          <CalendarClock className="size-6 text-primary" />
          Registrar treino anterior
        </h1>
        <p className="text-sm text-muted-foreground">
          Treinou e não conseguiu registrar na hora? Escolha o treino e o dia —
          depois é só preencher as séries como de costume.
        </p>
      </header>

      {plansLoading && (
        <Card>
          <CardContent className="flex items-center gap-2 pt-5 text-sm text-muted-foreground">
            <LoaderCircle className="size-4 animate-spin" />
            Carregando suas fichas…
          </CardContent>
        </Card>
      )}

      {plans && plans.length === 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Nenhuma ficha ativa</CardTitle>
            <CardDescription>
              Para registrar um treino anterior, primeiro importe uma ficha.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Link to="/fichas/importar" className={buttonVariants()}>
              Importar ficha
            </Link>
          </CardContent>
        </Card>
      )}

      {plans && plans.length > 0 && (
        <Card>
          <CardContent className="flex flex-col gap-5 pt-5">
            {plans.length > 1 && (
              <label className="flex flex-col gap-1.5">
                <span className="text-sm font-medium">Ficha</span>
                <select
                  className={selectClass}
                  value={effectivePlanId}
                  onChange={(event) => {
                    setPlanId(event.target.value)
                    setWorkoutId('')
                  }}
                >
                  {plans.map((candidate) => (
                    <option key={candidate.id} value={candidate.id}>
                      {candidate.name}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <fieldset className="flex flex-col gap-1.5">
              <legend className="pb-1.5 text-sm font-medium">
                Qual treino foi?
              </legend>
              {planLoading && (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <LoaderCircle className="size-4 animate-spin" />
                  Carregando os treinos…
                </p>
              )}
              <div className="flex flex-col gap-2">
                {workouts.map((workout) => {
                  const selected = workout.id === effectiveWorkoutId
                  return (
                    <button
                      key={workout.id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setWorkoutId(workout.id)}
                      className={cn(
                        'flex min-h-12 items-center gap-3 rounded-lg border p-3 text-left transition-colors',
                        selected
                          ? 'border-primary bg-primary/5'
                          : 'border-border hover:border-primary/50',
                      )}
                    >
                      <span
                        className={cn(
                          'flex size-9 shrink-0 items-center justify-center rounded-full text-sm font-bold',
                          selected
                            ? 'bg-primary text-primary-foreground'
                            : 'bg-secondary text-muted-foreground',
                        )}
                      >
                        {workout.code}
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate font-semibold">
                          {workout.name}
                        </span>
                        {workout.focus && (
                          <span className="block truncate text-sm text-muted-foreground">
                            {workout.focus}
                          </span>
                        )}
                      </span>
                    </button>
                  )
                })}
              </div>
            </fieldset>

            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-medium">Data do treino</span>
              <Input
                type="date"
                className="h-12 text-base"
                value={date}
                max={today}
                onChange={(event) => setDate(event.target.value)}
                aria-invalid={dateError !== null}
              />
              <FieldError message={dateError ?? undefined} />
            </label>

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
                  . Continue ele ou finalize/cancele antes de registrar outro.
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

            <Button
              size="lg"
              className="min-h-12 w-full text-base"
              disabled={
                start.isPending ||
                planLoading ||
                !effectiveWorkoutId ||
                dateError !== null
              }
              onClick={() => void onConfirm()}
            >
              {start.isPending ? (
                <LoaderCircle className="animate-spin" />
              ) : (
                <Play />
              )}
              Registrar e preencher as séries
            </Button>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
