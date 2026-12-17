import { Minus, Ruler, TrendingDown, TrendingUp } from 'lucide-react'
import { Link } from 'react-router-dom'
import { buttonVariants } from '../../components/ui/button-variants'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../components/ui/card'
import {
  formatMeasurementDate,
  formatMeasurementDelta,
  formatMeasurementValue,
  seriesForType,
  summarizeSeries,
} from './measurement-utils'
import { useMeasurements } from './measurements-hooks'

/** Atalho na home: último peso e variação recente, ou convite a registrar. */
export function HomeMeasurementsCard() {
  const { data: measurements } = useMeasurements()
  const summary = summarizeSeries(seriesForType(measurements ?? [], 'weight'))

  const delta = summary?.deltaReference ?? summary?.deltaPrevious ?? null
  const DeltaIcon =
    delta === null || delta === 0
      ? Minus
      : delta > 0
        ? TrendingUp
        : TrendingDown

  return (
    <section aria-label="Peso e medidas">
      <Card>
        <CardHeader className="flex-row items-start gap-3 space-y-0">
          <Ruler className="mt-0.5 size-5 shrink-0 text-primary" />
          <div className="flex flex-col gap-1.5">
            <CardTitle>Peso e medidas</CardTitle>
            <CardDescription>
              {summary ? (
                <>
                  Último peso{' '}
                  <strong className="text-foreground">
                    {formatMeasurementValue(summary.latest.value, 'kg')}
                  </strong>{' '}
                  em{' '}
                  {formatMeasurementDate(summary.latest.localDate, 'weekday')}
                  {delta !== null && (
                    <>
                      {' · '}
                      <DeltaIcon
                        className="inline size-4 align-text-bottom"
                        aria-hidden
                      />{' '}
                      {formatMeasurementDelta(delta, 'kg')}{' '}
                      {summary.referenceLabel ?? 'vs. anterior'}
                    </>
                  )}
                </>
              ) : (
                'Registre suas medidas de hoje para começar a curva.'
              )}
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          <Link
            to="/medidas"
            className={buttonVariants({ variant: 'secondary' })}
          >
            {summary ? 'Ver evolução' : 'Registrar medidas'}
          </Link>
        </CardContent>
      </Card>
    </section>
  )
}
