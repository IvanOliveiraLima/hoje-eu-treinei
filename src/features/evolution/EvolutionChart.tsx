import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { formatMeasurementDate } from '../measurements/measurement-utils'
import {
  formatMetricValue,
  type EvolutionMetric,
  type EvolutionSeries,
} from './evolution-utils'

/**
 * Gráfico de evolução de um exercício (Recharts). Carregado com
 * React.lazy pela página para não inflar o bundle inicial — mesmo
 * padrão do gráfico de medidas. Um ponto por sessão; exercício
 * unilateral traz direito × esquerdo no mesmo gráfico.
 */

const SERIES_COLORS = [
  'var(--primary)',
  'oklch(0.75 0.15 70)',
  'var(--muted-foreground)',
]

interface ChartRow {
  sessionId: string
  localDate: string
  label: string
  workoutLabel: string
  [key: string]: string | number | null
}

function buildRows(series: EvolutionSeries[]): ChartRow[] {
  const rowsBySession = new Map<string, ChartRow>()
  series.forEach((item, seriesIndex) => {
    for (const point of item.points) {
      let row = rowsBySession.get(point.sessionId)
      if (!row) {
        row = {
          sessionId: point.sessionId,
          localDate: point.localDate,
          label: formatMeasurementDate(point.localDate, 'short'),
          workoutLabel: point.workoutLabel,
        }
        rowsBySession.set(point.sessionId, row)
      }
      row[`series${seriesIndex}`] = point.value
    }
  })
  // As séries já vêm em ordem cronológica; a união preserva a ordem
  // de primeira aparição, que é a da data do treino.
  return [...rowsBySession.values()].sort((a, b) =>
    a.localDate < b.localDate ? -1 : a.localDate > b.localDate ? 1 : 0,
  )
}

function ChartTooltip({
  active,
  payload,
  metric,
  seriesLabels,
}: {
  active?: boolean
  payload?: { payload: ChartRow }[]
  metric: EvolutionMetric
  seriesLabels: string[]
}) {
  if (!active || !payload?.length) return null
  const row = payload[0].payload
  return (
    <div className="rounded-md border border-border bg-card px-3 py-2 text-sm shadow-lg">
      <p className="font-medium">
        {formatMeasurementDate(row.localDate)} · {row.workoutLabel}
      </p>
      {seriesLabels.map((label, index) => {
        const value = row[`series${index}`]
        if (typeof value !== 'number') return null
        return (
          <p key={label} className="text-muted-foreground">
            {seriesLabels.length > 1 ? `${label}: ` : `${metric.label}: `}
            {formatMetricValue(value, metric.unit)}
          </p>
        )
      })}
    </div>
  )
}

export default function EvolutionChart({
  series,
  metric,
}: {
  series: EvolutionSeries[]
  metric: EvolutionMetric
}) {
  const data = buildRows(series)
  const values = data.flatMap((row) =>
    series
      .map((_, index) => row[`series${index}`])
      .filter((value): value is number => typeof value === 'number'),
  )
  const min = Math.min(...values)
  const max = Math.max(...values)
  // Domínio com respiro, sem achatar a curva começando do zero —
  // exceto volume/tempo total, onde o zero é referência honesta.
  const pad = Math.max((max - min) * 0.25, metric.unit === 'kg' ? 1 : 2)
  const domain: [number, number] = [
    Math.max(0, Math.floor((min - pad) * 10) / 10),
    Math.ceil((max + pad) * 10) / 10,
  ]

  return (
    <div className="flex flex-col gap-2">
      <div
        className="h-64 w-full"
        role="img"
        aria-label={`Gráfico de ${metric.label.toLowerCase()} por sessão`}
      >
        <ResponsiveContainer width="100%" height="100%">
          <LineChart
            data={data}
            margin={{ top: 8, right: 12, bottom: 0, left: -12 }}
          >
            <CartesianGrid
              stroke="var(--border)"
              strokeDasharray="3 3"
              vertical={false}
            />
            <XAxis
              dataKey="label"
              tick={{ fill: 'var(--muted-foreground)', fontSize: 12 }}
              tickLine={false}
              axisLine={{ stroke: 'var(--border)' }}
              minTickGap={32}
            />
            <YAxis
              domain={domain}
              tick={{ fill: 'var(--muted-foreground)', fontSize: 12 }}
              tickLine={false}
              axisLine={false}
              tickFormatter={(value: number) =>
                value.toLocaleString('pt-BR', { maximumFractionDigits: 1 })
              }
              width={56}
            />
            <Tooltip
              content={
                <ChartTooltip
                  metric={metric}
                  seriesLabels={series.map((item) => item.label)}
                />
              }
              cursor={{ stroke: 'var(--border)' }}
            />
            {series.map((item, index) => (
              <Line
                key={item.label}
                type="monotone"
                dataKey={`series${index}`}
                name={item.label}
                stroke={SERIES_COLORS[index] ?? SERIES_COLORS[0]}
                strokeWidth={2.5}
                strokeDasharray={index === 2 ? '4 4' : undefined}
                dot={{
                  r: 3.5,
                  fill: SERIES_COLORS[index] ?? SERIES_COLORS[0],
                  strokeWidth: 0,
                }}
                activeDot={{ r: 5 }}
                connectNulls
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
      {series.length > 1 && (
        <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {series.map((item, index) => (
            <span key={item.label} className="inline-flex items-center gap-1.5">
              <span
                aria-hidden
                className="inline-block h-1 w-4 rounded-full"
                style={{
                  backgroundColor: SERIES_COLORS[index] ?? SERIES_COLORS[0],
                }}
              />
              {item.label}
            </span>
          ))}
        </p>
      )}
    </div>
  )
}
