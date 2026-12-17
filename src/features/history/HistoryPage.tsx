import {
  Dumbbell,
  History,
  LoaderCircle,
  Pencil,
  Plus,
  Trash2,
  TrendingUp,
  TriangleAlert,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import { Button } from '../../components/ui/button'
import { buttonVariants } from '../../components/ui/button-variants'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../components/ui/card'
import { friendlySupabaseError } from '../../lib/errors'
import { cn } from '../../lib/utils'
import { ActivityIcon } from '../activities/ActivityIcon'
import {
  formatDistance,
  groupTimelineByDate,
  intensityLabel,
  mergeTimeline,
  type ActivityLog,
} from '../activities/activity-utils'
import {
  useActivities,
  useDeleteActivity,
} from '../activities/activities-hooks'
import { formatMeasurementDate } from '../measurements/measurement-utils'
import type { SessionSummary } from '../sessions/sessions-api'
import { useHistory } from '../sessions/sessions-hooks'
import { formatDecimal, formatDurationShort } from '../sessions/session-utils'

function SessionCard({ session }: { session: SessionSummary }) {
  const durationSeconds =
    session.finishedAt !== null
      ? Math.max(
          0,
          Math.floor(
            (new Date(session.finishedAt).getTime() -
              new Date(session.startedAt).getTime()) /
              1000,
          ),
        )
      : null
  const cancelled = session.status === 'cancelled'
  return (
    <Link
      to={`/historico/${session.id}`}
      className="block rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Card
        className={cn(
          'transition-colors hover:border-primary/60',
          cancelled && 'opacity-70',
        )}
      >
        <CardHeader>
          <div className="flex items-start gap-3">
            <Dumbbell
              className="mt-0.5 size-5 shrink-0 text-primary"
              aria-hidden
            />
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <div className="flex items-start justify-between gap-3">
                <CardTitle>
                  {session.workoutCode ? `${session.workoutCode} — ` : ''}
                  {session.workoutName}
                </CardTitle>
                <span
                  className={cn(
                    'shrink-0 rounded-full border px-2 py-0.5 text-xs font-medium',
                    cancelled
                      ? 'border-border text-muted-foreground'
                      : 'border-primary/50 text-primary',
                  )}
                >
                  {cancelled ? 'cancelado' : 'concluído'}
                </span>
              </div>
              <CardDescription>
                {[
                  durationSeconds !== null
                    ? formatDurationShort(durationSeconds)
                    : null,
                  session.completedSets > 0
                    ? `${session.completedSets} séries`
                    : null,
                  session.volumeKg > 0
                    ? `volume ${formatDecimal(Math.round(session.volumeKg))} kg`
                    : null,
                  session.perceivedEffort !== null
                    ? `esforço ${session.perceivedEffort}/10`
                    : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </CardDescription>
            </div>
          </div>
        </CardHeader>
      </Card>
    </Link>
  )
}

function ActivityCard({ activity }: { activity: ActivityLog }) {
  const deleteActivity = useDeleteActivity()

  async function onDelete() {
    const confirmed = window.confirm(
      `Excluir a atividade "${activity.activityType}" de ${formatMeasurementDate(activity.localDate)}?`,
    )
    if (!confirmed) return
    try {
      await deleteActivity.mutateAsync(activity.id)
    } catch (deleteError) {
      window.alert(friendlySupabaseError(deleteError))
    }
  }

  return (
    <Card className="border-dashed">
      <CardHeader>
        <div className="flex items-start gap-3">
          <ActivityIcon
            activityType={activity.activityType}
            className="mt-0.5 size-5 shrink-0 text-amber-500"
          />
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <div className="flex items-start justify-between gap-3">
              <CardTitle>{activity.activityType}</CardTitle>
              <span className="shrink-0 rounded-full border border-amber-500/50 px-2 py-0.5 text-xs font-medium text-amber-600 dark:text-amber-400">
                atividade
              </span>
            </div>
            <CardDescription>
              {[
                activity.durationSeconds !== null
                  ? formatDurationShort(activity.durationSeconds)
                  : null,
                activity.distanceMeters !== null
                  ? formatDistance(activity.distanceMeters)
                  : null,
                activity.intensity !== null
                  ? `intensidade ${intensityLabel(activity.intensity).toLowerCase()}`
                  : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </CardDescription>
            {activity.notes && (
              <p className="text-sm text-muted-foreground">{activity.notes}</p>
            )}
            <div className="flex flex-wrap gap-2 pt-1">
              <Link
                to={`/atividades/${activity.id}/editar`}
                className={cn(
                  buttonVariants({ variant: 'outline', size: 'sm' }),
                  'min-h-11',
                )}
              >
                <Pencil />
                Editar
              </Link>
              <Button
                variant="ghost"
                size="sm"
                className="min-h-11 text-destructive hover:text-destructive"
                disabled={deleteActivity.isPending}
                onClick={() => void onDelete()}
              >
                <Trash2 />
                Excluir
              </Button>
            </div>
          </div>
        </div>
      </CardHeader>
    </Card>
  )
}

export function HistoryPage() {
  const {
    data: sessions,
    isLoading: sessionsLoading,
    error: sessionsError,
    refetch: refetchSessions,
  } = useHistory()
  const {
    data: activities,
    isLoading: activitiesLoading,
    error: activitiesError,
    refetch: refetchActivities,
  } = useActivities()

  const isLoading = sessionsLoading || activitiesLoading
  const error = sessionsError ?? activitiesError
  const groups = groupTimelineByDate(
    mergeTimeline(sessions ?? [], activities ?? []),
  )
  const isEmpty = !isLoading && !error && groups.length === 0

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-bold tracking-tight">Histórico</h1>
          <p className="text-sm text-muted-foreground">
            Seu diário de treinos e atividades, do mais recente ao mais antigo.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            to="/atividades/nova"
            className={cn(buttonVariants(), 'min-h-11')}
          >
            <Plus />
            Registrar atividade
          </Link>
          <Link
            to="/evolucao"
            className={cn(buttonVariants({ variant: 'outline' }), 'min-h-11')}
          >
            <TrendingUp />
            Evolução por exercício
          </Link>
        </div>
      </header>

      {isLoading && (
        <Card>
          <CardContent className="flex items-center gap-2 pt-5 text-sm text-muted-foreground">
            <LoaderCircle className="size-4 animate-spin" />
            Carregando o histórico…
          </CardContent>
        </Card>
      )}

      {error && (
        <Card className="border-destructive/50">
          <CardHeader className="flex-row items-start gap-3 space-y-0">
            <TriangleAlert className="mt-0.5 size-5 shrink-0 text-destructive" />
            <div className="flex flex-col items-start gap-2">
              <div className="flex flex-col gap-1.5">
                <CardTitle>Não deu para carregar</CardTitle>
                <CardDescription>
                  {friendlySupabaseError(error)}
                </CardDescription>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  void refetchSessions()
                  void refetchActivities()
                }}
              >
                Tentar de novo
              </Button>
            </div>
          </CardHeader>
        </Card>
      )}

      {isEmpty && (
        <Card>
          <CardHeader className="flex-row items-start gap-3 space-y-0">
            <History className="mt-0.5 size-5 shrink-0 text-primary" />
            <div className="flex flex-col gap-1.5">
              <CardTitle>Nenhum registro ainda</CardTitle>
              <CardDescription>
                Quando você finalizar o primeiro treino — ou registrar uma
                atividade — ele aparece aqui, sem planilha paralela.
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            <Link to="/fichas" className={buttonVariants()}>
              Ver minhas fichas
            </Link>
            <Link
              to="/atividades/nova"
              className={buttonVariants({ variant: 'secondary' })}
            >
              <Plus />
              Registrar atividade
            </Link>
          </CardContent>
        </Card>
      )}

      {groups.map((group) => (
        <section
          key={group.localDate}
          aria-label={formatMeasurementDate(group.localDate)}
          className="flex flex-col gap-3"
        >
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
            {formatMeasurementDate(group.localDate, 'weekday')} ·{' '}
            {formatMeasurementDate(group.localDate)}
          </h2>
          {group.entries.map((entry) =>
            entry.kind === 'session' ? (
              <SessionCard key={entry.session.id} session={entry.session} />
            ) : (
              <ActivityCard key={entry.activity.id} activity={entry.activity} />
            ),
          )}
        </section>
      ))}
    </div>
  )
}
