import {
  CalendarClock,
  ClipboardList,
  Dumbbell,
  History,
  Ruler,
  TrendingUp,
  TriangleAlert,
  Wifi,
  WifiOff,
} from 'lucide-react'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../components/ui/card'
import { useOnlineStatus } from '../hooks/useOnlineStatus'
import { isSupabaseConfigured } from '../lib/supabase'
import { cn } from '../lib/utils'

const upcomingFeatures = [
  {
    icon: ClipboardList,
    title: 'Fichas de treino',
    description:
      'Treinos A, B, C, D com séries, faixa de reps, descanso e alternativas. Importação em JSON/Markdown.',
  },
  {
    icon: Dumbbell,
    title: 'Sessão do dia',
    description:
      'Iniciar o treino a partir da ficha e registrar carga, reps e RIR série a série, mesmo offline.',
  },
  {
    icon: History,
    title: 'Histórico',
    description:
      'O que foi feito em cada dia, sem depender de planilha paralela.',
  },
  {
    icon: TrendingUp,
    title: 'Evolução por exercício',
    description:
      'Última carga e gráfico de progressão para decidir o próximo passo.',
  },
  {
    icon: Ruler,
    title: 'Peso e medidas',
    description:
      'Acompanhamento corporal simples, com gráfico ao longo do tempo.',
  },
  {
    icon: CalendarClock,
    title: 'Atividades avulsas',
    description: 'Corrida, bike e outras atividades fora da musculação.',
  },
]

export function HomePage() {
  const online = useOnlineStatus()

  return (
    <main className="mx-auto flex min-h-svh w-full max-w-xl flex-col gap-6 px-4 py-8">
      <header className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <img src="/icon.svg" alt="" className="size-11 rounded-xl" />
            <h1 className="text-2xl font-bold tracking-tight">HojeEuTreinei</h1>
          </div>
          <span
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full border border-border px-2.5 py-1 text-xs font-medium',
              online ? 'text-primary' : 'text-muted-foreground',
            )}
            role="status"
          >
            {online ? (
              <Wifi className="size-3.5" />
            ) : (
              <WifiOff className="size-3.5" />
            )}
            {online ? 'Online' : 'Offline'}
          </span>
        </div>
        <p className="text-sm text-muted-foreground">
          Registro pessoal de treinos: fichas, sessões, histórico e evolução —
          direto do celular, na academia.
        </p>
      </header>

      {!isSupabaseConfigured && (
        <Card className="border-destructive/50">
          <CardHeader className="flex-row items-start gap-3 space-y-0">
            <TriangleAlert className="mt-0.5 size-5 shrink-0 text-destructive" />
            <div className="flex flex-col gap-1.5">
              <CardTitle>Supabase não configurado</CardTitle>
              <CardDescription>
                Copie <code className="text-foreground">.env.example</code> para{' '}
                <code className="text-foreground">.env.local</code> e preencha{' '}
                <code className="text-foreground">VITE_SUPABASE_URL</code> e{' '}
                <code className="text-foreground">VITE_SUPABASE_ANON_KEY</code>.
                Sem isso, login e sincronização ficam desligados.
              </CardDescription>
            </div>
          </CardHeader>
        </Card>
      )}

      <section className="flex flex-col gap-3" aria-label="O que vem no MVP">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          O que vem no MVP
        </h2>
        {upcomingFeatures.map((feature) => (
          <Card key={feature.title}>
            <CardHeader className="flex-row items-start gap-3 space-y-0">
              <feature.icon className="mt-0.5 size-5 shrink-0 text-primary" />
              <div className="flex flex-col gap-1.5">
                <CardTitle>{feature.title}</CardTitle>
                <CardDescription>{feature.description}</CardDescription>
              </div>
            </CardHeader>
          </Card>
        ))}
        <Card>
          <CardContent className="pt-5 text-sm text-muted-foreground">
            Esqueleto em construção: esta tela é o ponto de partida. As
            funcionalidades acima entram nas próximas etapas, uma de cada vez.
          </CardContent>
        </Card>
      </section>
    </main>
  )
}
