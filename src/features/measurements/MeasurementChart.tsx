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
  movingAverage7,
  type MeasurementPoint,
  type MeasurementUnit,
} from './measurement-utils'

/**
 * Gráfico de uma métrica (Recharts). Carregado com React.lazy pela
 * página para não inflar o bundle inicial do app.
 */

interface ChartRow {
  localDate: string
  label: string
  value: number
  average: number | null
}

function ChartTooltip({
  active,
  payload,
  unit,
  showAverage,
}: {
  active?: boolean
  payload?: { payload: ChartRow }[]
  unit: MeasurementUnit
  showAverage: boolean
}) {
  if (!active || !payload?.length) return null
  const row = payload[0].payload
  return (
    <div className="rounded-md border border-border bg-card px-3 py-2 text-sm shadow-lg">
      <p className="font-medium">{formatMeasurementDate(row.localDate)}</p>
      <p className="text-muted-foreground">
        {formatMeasurementValue(row.value, unit)}
        {showAverage && row.average !== null
          ? ` · média 7 dias ${formatMeasurementValue(row.average, unit)}`
          : ''}
      </p>
    </div>
  )
}

export default function MeasurementChart({
  points,
  unit,
  showMovingAverage,
  goal,
}: {
  points: MeasurementPoint[]
  unit: MeasurementUnit
  showMovingAverage: boolean
  goal: number | null
}) {
  const averages = showMovingAverage
    ? movingAverage7(points)
    : points.map(() => null)
  const data: ChartRow[] = points.map((point, index) => ({
    localDate: point.localDate,
    label: formatMeasurementDate(point.localDate, 'short'),
    value: point.value,
    average: averages[index],
  }))
  const hasAverage = data.some((row) => row.average !== null)

  // Domínio Y com respiro em volta dos dados (e da meta, se houver):
  // começar do zero achataria a curva de peso/medidas.
  const values = data.map((row) => row.value)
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
              content={<ChartTooltip unit={unit} showAverage={hasAverage} />}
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
            <Line
              type="monotone"
              dataKey="value"
              name="Valor"
              stroke="var(--primary)"
              strokeWidth={2.5}
              dot={{ r: 3.5, fill: 'var(--primary)', strokeWidth: 0 }}
              activeDot={{ r: 5 }}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
      {hasAverage && (
        <p className="text-xs text-muted-foreground">
          Linha tracejada: média móvel de 7 dias, para enxergar a tendência sem
          o ruído do dia a dia.
        </p>
      )}
    </div>
  )
}
