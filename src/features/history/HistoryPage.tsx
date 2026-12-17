import { History, LoaderCircle, TrendingUp, TriangleAlert } from 'lucide-react'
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
import { useHistory } from '../sessions/sessions-hooks'
import { formatDecimal, formatDurationShort } from '../sessions/session-utils'

function formatLocalDate(localDate: string): string {
  const [year, month, day] = localDate.split('-').map(Number)
  if (!year || !month || !day) return localDate
  return new Intl.DateTimeFormat('pt-BR', {
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date(year, month - 1, day))
}

export function HistoryPage() {
  const { data: sessions, isLoading, error, refetch } = useHistory()

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-bold tracking-tight">Histórico</h1>
          <p className="text-sm text-muted-foreground">
            Seus treinos concluídos e cancelados, do mais recente ao mais
            antigo.
          </p>
        </div>
        <Link
          to="/evolucao"
          className={cn(
            buttonVariants({ variant: 'outline' }),
            'min-h-11 self-start',
          )}
        >
          <TrendingUp />
          Evolução por exercício
        </Link>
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
                onClick={() => void refetch()}
              >
                Tentar de novo
              </Button>
            </div>
          </CardHeader>
        </Card>
      )}

      {sessions && sessions.length === 0 && (
        <Card>
          <CardHeader className="flex-row items-start gap-3 space-y-0">
            <History className="mt-0.5 size-5 shrink-0 text-primary" />
            <div className="flex flex-col gap-1.5">
              <CardTitle>Nenhum treino ainda</CardTitle>
              <CardDescription>
                Quando você finalizar o primeiro treino, ele aparece aqui — sem
                planilha paralela.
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

      {sessions?.map((session) => {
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
            key={session.id}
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
                    formatLocalDate(session.localDate),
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
              </CardHeader>
            </Card>
          </Link>
        )
      })}
    </div>
  )
}
