import {
  CalendarClock,
  ClipboardList,
  Dumbbell,
  FileUp,
  History,
  Play,
  Ruler,
  TrendingUp,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import { buttonVariants } from '../components/ui/button-variants'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../components/ui/card'
import { useAuth } from '../features/auth/auth-context'
import { usePlanDetail, usePlans } from '../features/plans/plans-hooks'
import { RestAlertSettings } from '../features/sessions/RestAlertSettings'
import { StartWorkoutButton } from '../features/sessions/StartWorkoutButton'
import {
  formatDecimal,
  nextWorkoutCode,
} from '../features/sessions/session-utils'
import {
  useActiveSession,
  useLastCompletedSession,
} from '../features/sessions/sessions-hooks'
import { cn } from '../lib/utils'

const upcomingFeatures = [
  {
    icon: TrendingUp,
    title: 'Evolução por exercício',
    description:
      'A última carga já aparece na sessão; o gráfico de progressão vem depois.',
  },
  {
    icon: Ruler,
    title: 'Peso e medidas',
    description: 'Acompanhamento corporal simples, com gráfico.',
  },
  {
    icon: CalendarClock,
    title: 'Atividades avulsas',
    description: 'Corrida, bike e outras atividades fora da musculação.',
  },
]

function formatLocalDate(localDate: string): string {
  const [year, month, day] = localDate.split('-').map(Number)
  if (!year || !month || !day) return localDate
  return new Intl.DateTimeFormat('pt-BR', {
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
  }).format(new Date(year, month - 1, day))
}

export function HomePage() {
  const { user } = useAuth()
  const displayName =
    typeof user?.user_metadata?.display_name === 'string'
      ? user.user_metadata.display_name
      : null
  const greetingName = displayName ?? user?.email?.split('@')[0] ?? null

  const { data: activeSession } = useActiveSession()
  const { data: lastCompleted } = useLastCompletedSession()
  const { data: plans } = usePlans()
  const firstPlanId = plans?.[0]?.id ?? ''
  const { data: firstPlan } = usePlanDetail(firstPlanId)

  const workouts = firstPlan?.workouts ?? []
  const nextCode = nextWorkoutCode(
    workouts.map((workout) => workout.code),
    lastCompleted?.workoutCode ?? null,
  )
  const nextWorkout =
    workouts.find((workout) => workout.code === nextCode) ?? null

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold tracking-tight">
          {greetingName ? `Olá, ${greetingName}` : 'Olá'} 👋
        </h1>
        <p className="text-sm text-muted-foreground">Hoje é dia de treinar?</p>
      </header>

      {activeSession ? (
        <section aria-label="Treino em andamento">
          <Card className="border-primary/60">
            <CardHeader className="flex-row items-start gap-3 space-y-0">
              <Dumbbell className="mt-0.5 size-5 shrink-0 text-primary" />
              <div className="flex flex-col gap-1.5">
                <CardTitle>Treino em andamento</CardTitle>
                <CardDescription>
                  {activeSession.workoutCode
                    ? `${activeSession.workoutCode} — `
                    : ''}
                  {activeSession.workoutName} ·{' '}
                  {formatLocalDate(activeSession.localDate)} ·{' '}
                  {activeSession.completedSets} séries concluídas
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent>
              <Link
                to={`/sessao/${activeSession.id}`}
                className={cn(
                  buttonVariants({ size: 'lg' }),
                  'min-h-12 w-full',
                )}
              >
                <Play />
                Continuar treino
              </Link>
            </CardContent>
          </Card>
        </section>
      ) : nextWorkout ? (
        <section aria-label="Próximo treino">
          <Card className="border-primary/60">
            <CardHeader className="flex-row items-start gap-3 space-y-0">
              <Dumbbell className="mt-0.5 size-5 shrink-0 text-primary" />
              <div className="flex flex-col gap-1.5">
                <CardTitle>
                  Próximo treino: {nextWorkout.code} — {nextWorkout.name}
                </CardTitle>
                <CardDescription>
                  {[
                    firstPlan?.name,
                    nextWorkout.focus,
                    lastCompleted
                      ? `último foi ${lastCompleted.workoutCode ?? ''} em ${formatLocalDate(lastCompleted.localDate)}`
                      : 'primeiro treino da ficha',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent>
              <StartWorkoutButton
                planWorkoutId={nextWorkout.id}
                label={`Iniciar treino ${nextWorkout.code}`}
                className="min-h-12 w-full text-base"
              />
            </CardContent>
          </Card>
        </section>
      ) : null}

      {lastCompleted && (
        <section aria-label="Último treino">
          <Card>
            <CardHeader className="flex-row items-start gap-3 space-y-0">
              <History className="mt-0.5 size-5 shrink-0 text-primary" />
              <div className="flex flex-col gap-1.5">
                <CardTitle>Último treino feito</CardTitle>
                <CardDescription>
                  {lastCompleted.workoutCode
                    ? `${lastCompleted.workoutCode} — `
                    : ''}
                  {lastCompleted.workoutName} ·{' '}
                  {formatLocalDate(lastCompleted.localDate)}
                  {lastCompleted.volumeKg > 0
                    ? ` · volume ${formatDecimal(Math.round(lastCompleted.volumeKg))} kg`
                    : ''}
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent>
              <Link
                to={`/historico/${lastCompleted.id}`}
                className={buttonVariants({ variant: 'secondary' })}
              >
                Ver detalhe
              </Link>
            </CardContent>
          </Card>
        </section>
      )}

      <section aria-label="Atalhos">
        <Card>
          <CardHeader className="flex-row items-start gap-3 space-y-0">
            <ClipboardList className="mt-0.5 size-5 shrink-0 text-primary" />
            <div className="flex flex-col gap-1.5">
              <CardTitle>Minhas fichas</CardTitle>
              <CardDescription>
                Veja suas fichas ativas, os treinos e a prescrição de cada
                exercício.
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            <Link to="/fichas" className={buttonVariants()}>
              Ver fichas
            </Link>
            <Link
              to="/fichas/importar"
              className={cn(buttonVariants({ variant: 'secondary' }))}
            >
              <FileUp />
              Importar ficha
            </Link>
            <Link
              to="/historico"
              className={cn(buttonVariants({ variant: 'outline' }))}
            >
              <History />
              Histórico
            </Link>
            <Link
              to="/treino-anterior"
              className={cn(buttonVariants({ variant: 'outline' }))}
            >
              <CalendarClock />
              Registrar treino anterior
            </Link>
          </CardContent>
        </Card>
      </section>

      <RestAlertSettings />

      <section className="flex flex-col gap-3" aria-label="O que vem depois">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          O que vem depois
        </h2>
        {upcomingFeatures.map((feature) => (
          <Card key={feature.title} className="opacity-80">
            <CardHeader className="flex-row items-start gap-3 space-y-0">
              <feature.icon className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
              <div className="flex flex-col gap-1.5">
                <CardTitle>
                  {feature.title}{' '}
                  <span className="text-xs font-medium text-muted-foreground">
                    (em breve)
                  </span>
                </CardTitle>
                <CardDescription>{feature.description}</CardDescription>
              </div>
            </CardHeader>
          </Card>
        ))}
      </section>
    </div>
  )
}
