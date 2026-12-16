import {
  CalendarClock,
  ClipboardList,
  Dumbbell,
  FileUp,
  History,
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
import { cn } from '../lib/utils'

const upcomingFeatures = [
  {
    icon: Dumbbell,
    title: 'Sessão do dia',
    description:
      'Iniciar o treino a partir da ficha e registrar carga, reps e RIR série a série, mesmo offline.',
  },
  {
    icon: History,
    title: 'Histórico',
    description: 'O que foi feito em cada dia, sem planilha paralela.',
  },
  {
    icon: TrendingUp,
    title: 'Evolução por exercício',
    description: 'Última carga e gráfico de progressão.',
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

export function HomePage() {
  const { user } = useAuth()
  const displayName =
    typeof user?.user_metadata?.display_name === 'string'
      ? user.user_metadata.display_name
      : null
  const greetingName = displayName ?? user?.email?.split('@')[0] ?? null

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold tracking-tight">
          {greetingName ? `Olá, ${greetingName}` : 'Olá'} 👋
        </h1>
        <p className="text-sm text-muted-foreground">
          Hoje é dia de treinar? Suas fichas já estão aqui.
        </p>
      </header>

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
          </CardContent>
        </Card>
      </section>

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
