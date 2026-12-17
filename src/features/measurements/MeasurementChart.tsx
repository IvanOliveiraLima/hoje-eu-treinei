import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import {
  formatMeasurementDate,
  formatMeasurementValue,
  mergeChartSeries,
  movingAverage7,
  type ChartSeriesInput,
  type MeasurementUnit,
} from './measurement-utils'

/**
 * Gráfico de uma métrica (Recharts). Carregado com React.lazy pela
 * página para não inflar o bundle inicial do app. Métrica de membro
 * traz as séries direita/esquerda (e "sem lado" legada) no mesmo
 * gráfico, para comparar a proporção entre os lados.
 */

const SERIES_COLORS = [
  'var(--primary)',
  'oklch(0.75 0.15 70)',
  'var(--muted-foreground)',
]

interface ChartRow {
  localDate: string
  label: string
  average: number | null
  [key: string]: string | number | null
}

function ChartTooltip({
  active,
  payload,
  unit,
  seriesLabels,
  showAverage,
}: {
  active?: boolean
  payload?: { payload: ChartRow }[]
  unit: MeasurementUnit
  seriesLabels: string[]
  showAverage: boolean
}) {
  if (!active || !payload?.length) return null
  const row = payload[0].payload
  return (
    <div className="rounded-md border border-border bg-card px-3 py-2 text-sm shadow-lg">
      <p className="font-medium">{formatMeasurementDate(row.localDate)}</p>
      {seriesLabels.map((label, index) => {
        const value = row[`series${index}`]
        if (typeof value !== 'number') return null
        return (
          <p key={label} className="text-muted-foreground">
            {seriesLabels.length > 1 ? `${label}: ` : ''}
            {formatMeasurementValue(value, unit)}
          </p>
        )
      })}
      {showAverage && row.average !== null && (
        <p className="text-muted-foreground">
          Média 7 dias {formatMeasurementValue(row.average, unit)}
        </p>
      )}
    </div>
  )
}

export default function MeasurementChart({
  series,
  unit,
  showMovingAverage,
  goal,
}: {
  series: ChartSeriesInput[]
  unit: MeasurementUnit
  showMovingAverage: boolean
  goal: number | null
}) {
  const averages =
    showMovingAverage && series.length > 0
      ? movingAverage7(series[0].points)
      : []
  const averageByDate = new Map(
    (series[0]?.points ?? []).map((point, index) => [
      point.localDate,
      averages[index] ?? null,
    ]),
  )
  const data: ChartRow[] = mergeChartSeries(series).map((row) => {
    const chartRow: ChartRow = {
      localDate: row.localDate,
      label: formatMeasurementDate(row.localDate, 'short'),
      average: averageByDate.get(row.localDate) ?? null,
    }
    row.values.forEach((value, index) => {
      chartRow[`series${index}`] = value
    })
    return chartRow
  })
  const hasAverage = data.some((row) => row.average !== null)

  // Domínio Y com respiro em volta dos dados (e da meta, se houver):
  // começar do zero achataria a curva de peso/medidas.
  const values = data.flatMap((row) =>
    series
      .map((_, index) => row[`series${index}`])
      .filter((value): value is number => typeof value === 'number'),
  )
  if (goal !== null) values.push(goal)
  const min = Math.min(...values)
  const max = Math.max(...values)
  const pad = Math.max((max - min) * 0.25, unit === 'kg' ? 0.5 : 1)
  const domain: [number, number] = [
    Math.floor((min - pad) * 10) / 10,
    Math.ceil((max + pad) * 10) / 10,
  ]

  return (
    <div className="flex flex-col gap-2">
      <div
        className="h-64 w-full"
        role="img"
        aria-label="Gráfico da métrica selecionada"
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
                  unit={unit}
                  seriesLabels={series.map((item) => item.label)}
                  showAverage={hasAverage}
                />
              }
              cursor={{ stroke: 'var(--border)' }}
            />
            {goal !== null && (
              <ReferenceLine
                y={goal}
                stroke="var(--muted-foreground)"
                strokeDasharray="6 4"
                label={{
                  value: `Meta ${formatMeasurementValue(goal, unit)}`,
                  fill: 'var(--muted-foreground)',
                  fontSize: 12,
                  position: 'insideTopRight',
                }}
              />
            )}
            {hasAverage && (
              <Line
                type="monotone"
                dataKey="average"
                name="Média 7 dias"
                stroke="var(--muted-foreground)"
                strokeWidth={2}
                strokeDasharray="5 4"
                dot={false}
                connectNulls
              />
            )}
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
      {hasAverage && (
        <p className="text-xs text-muted-foreground">
          Linha tracejada: média móvel de 7 dias, para enxergar a tendência sem
          o ruído do dia a dia.
        </p>
      )}
    </div>
  )
}
