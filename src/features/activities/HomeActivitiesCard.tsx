import { Activity, Plus } from 'lucide-react'
import { Link } from 'react-router-dom'
import { buttonVariants } from '../../components/ui/button-variants'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../components/ui/card'
import { formatMeasurementDate } from '../measurements/measurement-utils'
import {
  formatDurationShort,
  localDateInTimezone,
} from '../sessions/session-utils'
import { summarizeCurrentWeek } from './activity-utils'
import { useActivities } from './activities-hooks'

/**
 * Atalho na home: resumo das atividades avulsas da semana e a última
 * atividade (rotulada como tal — não é o "último treino" de
 * musculação e não mexe na rotação A/B/C/D).
 */
export function HomeActivitiesCard() {
  const { data: activities } = useActivities()
  const all = activities ?? []
  const today = localDateInTimezone(new Date())
  const week = summarizeCurrentWeek(all, today)
  const last = all[0] ?? null

  return (
    <section aria-label="Atividades avulsas">
      <Card>
        <CardHeader className="flex-row items-start gap-3 space-y-0">
          <Activity className="mt-0.5 size-5 shrink-0 text-primary" />
          <div className="flex flex-col gap-1.5">
            <CardTitle>Atividades avulsas</CardTitle>
            <CardDescription>
              {week.count > 0 ? (
                <>
                  Esta semana:{' '}
                  <strong className="text-foreground">
                    {week.count} {week.count === 1 ? 'atividade' : 'atividades'}
                    {week.totalSeconds > 0
                      ? ` · ${formatDurationShort(week.totalSeconds)}`
                      : ''}
                  </strong>
                  {last && (
                    <>
                      {' · '}última atividade: {last.activityType} em{' '}
                      {formatMeasurementDate(last.localDate, 'weekday')}
                    </>
                  )}
                </>
              ) : last ? (
                <>
                  Nenhuma atividade esta semana · última atividade:{' '}
                  {last.activityType} em{' '}
                  {formatMeasurementDate(last.localDate, 'weekday')}
                </>
              ) : (
                'Corrida, Just Dance, bike… registre o que você faz fora da musculação.'
              )}
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          <Link
            to="/atividades/nova"
            className={buttonVariants({ variant: 'secondary' })}
          >
            <Plus />
            Registrar atividade
          </Link>
        </CardContent>
      </Card>
    </section>
  )
}
