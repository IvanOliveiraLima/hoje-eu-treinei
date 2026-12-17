import {
  ArrowLeft,
  LoaderCircle,
  Minus,
  Search,
  TriangleAlert,
  TrendingDown,
  TrendingUp,
  Trophy,
} from 'lucide-react'
import { Suspense, lazy, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Button } from '../../components/ui/button'
import { buttonVariants } from '../../components/ui/button-variants'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../components/ui/card'
import { Input } from '../../components/ui/input'
import { friendlySupabaseError } from '../../lib/errors'
import { cn } from '../../lib/utils'
import { formatMeasurementDate } from '../measurements/measurement-utils'
import { useExerciseEvolutions } from './evolution-hooks'
import {
  formatMetricDelta,
  formatMetricValue,
  formatSet,
  lastSessionSummary,
  metricsForMode,
  normalizeSearch,
  personalRecord,
  seriesForMetric,
  seriesVariations,
  workoutLabel,
  type EvolutionMetricKey,
  type ExerciseEvolution,
} from './evolution-utils'

// Recharts é pesado: só carrega quando o detalhe do exercício abre.
const EvolutionChart = lazy(() => import('./EvolutionChart'))

function LoadingCard({ text }: { text: string }) {
  return (
    <Card>
      <CardContent className="flex items-center gap-2 pt-5 text-sm text-muted-foreground">
        <LoaderCircle className="size-4 animate-spin" />
        {text}
      </CardContent>
    </Card>
  )
}

function ErrorCard({
  error,
  onRetry,
}: {
  error: unknown
  onRetry: () => void
}) {
  return (
    <Card className="border-destructive/50">
      <CardHeader className="flex-row items-start gap-3 space-y-0">
        <TriangleAlert className="mt-0.5 size-5 shrink-0 text-destructive" />
        <div className="flex flex-col items-start gap-2">
          <div className="flex flex-col gap-1.5">
            <CardTitle>Não deu para carregar</CardTitle>
            <CardDescription>{friendlySupabaseError(error)}</CardDescription>
          </div>
          <Button variant="outline" size="sm" onClick={onRetry}>
            Tentar de novo
          </Button>
        </div>
      </CardHeader>
    </Card>
  )
}

export function EvolutionPage() {
  const { data: exercises, isLoading, error, refetch } = useExerciseEvolutions()
  const [search, setSearch] = useState('')

  const filtered = useMemo(() => {
    const term = normalizeSearch(search)
    if (!term) return exercises ?? []
    return (exercises ?? []).filter((exercise) =>
      normalizeSearch(exercise.name).includes(term),
    )
  }, [exercises, search])

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold tracking-tight">Evolução</h1>
        <p className="text-sm text-muted-foreground">
          Carga, volume e recordes de cada exercício ao longo das sessões
          concluídas.
        </p>
      </header>

      {isLoading && <LoadingCard text="Carregando a evolução…" />}
      {error && <ErrorCard error={error} onRetry={() => void refetch()} />}

      {exercises && exercises.length === 0 && (
        <Card>
          <CardHeader className="flex-row items-start gap-3 space-y-0">
            <TrendingUp className="mt-0.5 size-5 shrink-0 text-primary" />
            <div className="flex flex-col gap-1.5">
              <CardTitle>Nenhum exercício registrado ainda</CardTitle>
              <CardDescription>
                Finalize um treino com séries marcadas e os exercícios dele
                aparecem aqui, prontos para acompanhar a progressão.
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <Link to="/fichas" className={buttonVariants()}>
              Ver minhas fichas
            </Link>
          </CardContent>
        </Card>
      )}

      {exercises && exercises.length > 0 && (
        <>
          <label className="relative block">
            <span className="sr-only">Buscar exercício</span>
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Input
              type="search"
              placeholder="Buscar exercício…"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              className="pl-9"
            />
          </label>

          {filtered.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Nenhum exercício com “{search.trim()}” nas sessões concluídas.
            </p>
          ) : (
            <ul className="flex flex-col gap-3">
              {filtered.map((exercise) => {
                const last = exercise.sessions[exercise.sessions.length - 1]
                return (
                  <li key={exercise.exerciseId}>
                    <Link
                      to={`/evolucao/${exercise.exerciseId}`}
                      className="block rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <Card className="transition-colors hover:border-primary/60">
                        <CardHeader>
                          <div className="flex items-start justify-between gap-3">
                            <CardTitle className="text-base">
                              {exercise.name}
                            </CardTitle>
                            <span className="shrink-0 rounded-full border border-border px-2 py-0.5 text-xs font-medium text-muted-foreground">
                              {exercise.sessions.length === 1
                                ? '1 sessão'
                                : `${exercise.sessions.length} sessões`}
                            </span>
                          </div>
                          <CardDescription>
                            Última vez:{' '}
                            {formatMeasurementDate(last.localDate, 'weekday')} ·{' '}
                            {lastSessionSummary(exercise)}
                          </CardDescription>
                        </CardHeader>
                      </Card>
                    </Link>
                  </li>
                )
              })}
            </ul>
          )}
        </>
      )}
    </div>
  )
}

function DeltaBadge({
  delta,
  unit,
}: {
  delta: number
  unit: 'kg' | 's' | 'reps'
}) {
  const Icon = delta > 0 ? TrendingUp : delta < 0 ? TrendingDown : Minus
  return (
    <span className="inline-flex items-center gap-1 font-medium text-foreground">
      <Icon className="size-4 text-muted-foreground" aria-hidden />
      {formatMetricDelta(delta, unit)}
    </span>
  )
}

function ExerciseDetail({ exercise }: { exercise: ExerciseEvolution }) {
  const metrics = metricsForMode(exercise.mode)
  const [metricKey, setMetricKey] = useState<EvolutionMetricKey>(metrics[0].key)
  const metric = metrics.find((item) => item.key === metricKey) ?? metrics[0]
  const series = seriesForMetric(exercise, metric.key)
  const variations = seriesVariations(series)
  const record = personalRecord(exercise)
  const distinctSessions = new Set(
    series.flatMap((item) => item.points.map((point) => point.sessionId)),
  ).size
  const recentSessions = [...exercise.sessions].reverse()

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-2">
        <Link
          to="/evolucao"
          className="inline-flex min-h-10 items-center gap-1.5 self-start text-sm font-medium text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" aria-hidden />
          Evolução
        </Link>
        <h1 className="text-2xl font-bold tracking-tight">{exercise.name}</h1>
        <p className="text-sm text-muted-foreground">
          {exercise.sessions.length === 1
            ? '1 sessão concluída'
            : `${exercise.sessions.length} sessões concluídas`}
          {exercise.isUnilateral ? ' · unilateral (direito × esquerdo)' : ''}
        </p>
      </header>

      <section aria-label="Resumo">
        <Card>
          <CardHeader className="flex-col items-start gap-3 space-y-0">
            <div className="flex flex-col gap-1.5">
              <CardTitle>Progressão</CardTitle>
              <CardDescription>
                Um ponto por sessão concluída, na data do treino.
              </CardDescription>
            </div>
            <div
              className="flex flex-wrap gap-2"
              role="group"
              aria-label="Métrica do gráfico"
            >
              {metrics.map((item) => (
                <Button
                  key={item.key}
                  size="sm"
                  variant={metric.key === item.key ? 'default' : 'outline'}
                  className="min-h-10"
                  aria-pressed={metric.key === item.key}
                  onClick={() => setMetricKey(item.key)}
                >
                  {item.label}
                </Button>
              ))}
            </div>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
              {record && (
                <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                  <Trophy className="size-4 text-primary" aria-hidden />
                  Recorde{' '}
                  <strong className="text-base text-foreground">
                    {record.detail}
                  </strong>{' '}
                  em {formatMeasurementDate(record.localDate, 'weekday')}
                </span>
              )}
              {variations.map((variation) => (
                <span
                  key={variation.label}
                  className="inline-flex flex-wrap items-center gap-x-2 gap-y-1 text-muted-foreground"
                >
                  {exercise.isUnilateral && (
                    <span className="font-medium text-foreground">
                      {variation.label}:
                    </span>
                  )}
                  <span>
                    última{' '}
                    <strong className="text-base text-foreground">
                      {formatMetricValue(variation.latest.value, metric.unit)}
                    </strong>{' '}
                    (
                    {formatMeasurementDate(
                      variation.latest.localDate,
                      'weekday',
                    )}
                    )
                  </span>
                  {variation.deltaFromPrevious !== null && (
                    <span className="inline-flex items-center gap-1.5">
                      <DeltaBadge
                        delta={variation.deltaFromPrevious}
                        unit={metric.unit}
                      />
                      vs. anterior
                    </span>
                  )}
                  {variation.deltaFromFirst !== null && (
                    <span className="inline-flex items-center gap-1.5">
                      <DeltaBadge
                        delta={variation.deltaFromFirst}
                        unit={metric.unit}
                      />
                      desde a primeira
                    </span>
                  )}
                </span>
              ))}
            </div>

            {series.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Nenhuma sessão com dado para {metric.label.toLowerCase()}
                ainda.
              </p>
            ) : distinctSessions === 1 ? (
              <p className="text-sm text-muted-foreground">
                Uma sessão por enquanto — a curva aparece com a segunda.
              </p>
            ) : (
              <Suspense
                fallback={
                  <p className="text-sm text-muted-foreground">
                    Carregando gráfico…
                  </p>
                }
              >
                <EvolutionChart series={series} metric={metric} />
              </Suspense>
            )}
            {metric.hint && (
              <p className="text-xs text-muted-foreground">{metric.hint}</p>
            )}
          </CardContent>
        </Card>
      </section>

      <section
        aria-label="Sessões com este exercício"
        className="flex flex-col gap-3"
      >
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          Sessões
        </h2>
        {recentSessions.map((session) => (
          <Card key={session.sessionId}>
            <CardHeader className="flex-row items-center justify-between gap-3 space-y-0">
              <div className="flex min-w-0 flex-col gap-1">
                <CardTitle className="text-base">
                  {formatMeasurementDate(session.localDate, 'weekday')}
                </CardTitle>
                <CardDescription>{workoutLabel(session)}</CardDescription>
              </div>
              <Link
                to={`/historico/${session.sessionId}`}
                className={cn(
                  buttonVariants({ variant: 'outline', size: 'sm' }),
                  'min-h-10 shrink-0',
                )}
              >
                Ver sessão
              </Link>
            </CardHeader>
            <CardContent>
              <ul className="flex flex-col gap-1.5 text-sm">
                {session.sets.map((set, index) => (
                  <li
                    key={`${set.setNumber}-${set.side}-${index}`}
                    className="flex items-baseline justify-between gap-3"
                  >
                    <span className="text-muted-foreground">
                      Série {set.setNumber}
                      {set.side === 'right'
                        ? ' · direito'
                        : set.side === 'left'
                          ? ' · esquerdo'
                          : ''}
                    </span>
                    <strong>{formatSet(set)}</strong>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        ))}
      </section>
    </div>
  )
}

export function ExerciseEvolutionPage() {
  const { exerciseId } = useParams()
  const { data: exercises, isLoading, error, refetch } = useExerciseEvolutions()
  const exercise = exercises?.find((item) => item.exerciseId === exerciseId)

  if (isLoading) return <LoadingCard text="Carregando a evolução…" />
  if (error) return <ErrorCard error={error} onRetry={() => void refetch()} />
  if (!exercise) {
    return (
      <div className="flex flex-col gap-5">
        <Card>
          <CardHeader className="flex-row items-start gap-3 space-y-0">
            <TrendingUp className="mt-0.5 size-5 shrink-0 text-primary" />
            <div className="flex flex-col gap-1.5">
              <CardTitle>Exercício sem registro ainda</CardTitle>
              <CardDescription>
                Este exercício ainda não tem séries concluídas em sessões
                finalizadas. Quando tiver, a evolução aparece aqui.
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <Link to="/evolucao" className={buttonVariants()}>
              Ver todos os exercícios
            </Link>
          </CardContent>
        </Card>
      </div>
    )
  }
  return <ExerciseDetail exercise={exercise} />
}
