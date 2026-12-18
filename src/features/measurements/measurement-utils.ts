import {
  addDaysToLocalDate,
  formatDecimal,
  parseDecimalInput,
} from '../sessions/session-utils'

/**
 * Peso e medidas corporais: tipos, formatação e funções puras de
 * série/variação/média móvel. Um registro por tipo e data (o cliente
 * atualiza o existente em vez de duplicar; a migration 0004 garante
 * isso no banco com índice único).
 *
 * Membros (braço, coxa, panturrilha) têm lado direito/esquerdo como
 * tipos próprios (`arm_right`/`arm_left` etc., migration 0005), para
 * acompanhar a proporção entre os lados. Os tipos antigos sem lado
 * (`arm`, `thigh`, `calf`) continuam aceitos para registros legados:
 * aparecem como "(sem lado)" e nunca ganham um lado inventado.
 */

export type MeasurementType =
  | 'weight'
  | 'body_fat'
  | 'arm'
  | 'arm_right'
  | 'arm_left'
  | 'chest'
  | 'waist'
  | 'hip'
  | 'thigh'
  | 'thigh_right'
  | 'thigh_left'
  | 'calf'
  | 'calf_right'
  | 'calf_left'
  | 'neck'

export type MeasurementUnit = 'kg' | 'cm' | '%'

export interface MeasurementTypeMeta {
  type: MeasurementType
  label: string
  unit: MeasurementUnit
  /** Faixa plausível para barrar erro de digitação (ex.: 700 kg). */
  min: number
  max: number
  placeholder: string
  /** Tipo antigo sem lado: só exibição/edição de registro legado. */
  legacy?: boolean
}

export const MEASUREMENT_TYPES: MeasurementTypeMeta[] = [
  {
    type: 'weight',
    label: 'Peso',
    unit: 'kg',
    min: 20,
    max: 400,
    placeholder: 'Ex.: 72,5',
  },
  {
    type: 'arm_right',
    label: 'Braço direito',
    unit: 'cm',
    min: 10,
    max: 80,
    placeholder: 'Ex.: 32',
  },
  {
    type: 'arm_left',
    label: 'Braço esquerdo',
    unit: 'cm',
    min: 10,
    max: 80,
    placeholder: 'Ex.: 31,5',
  },
  {
    type: 'arm',
    label: 'Braço (sem lado)',
    unit: 'cm',
    min: 10,
    max: 80,
    placeholder: 'Ex.: 32',
    legacy: true,
  },
  {
    type: 'chest',
    label: 'Peito',
    unit: 'cm',
    min: 40,
    max: 200,
    placeholder: 'Ex.: 92',
  },
  {
    type: 'waist',
    label: 'Cintura',
    unit: 'cm',
    min: 30,
    max: 250,
    placeholder: 'Ex.: 78',
  },
  {
    type: 'hip',
    label: 'Quadril',
    unit: 'cm',
    min: 40,
    max: 250,
    placeholder: 'Ex.: 95',
  },
  {
    type: 'thigh_right',
    label: 'Coxa direita',
    unit: 'cm',
    min: 20,
    max: 120,
    placeholder: 'Ex.: 55',
  },
  {
    type: 'thigh_left',
    label: 'Coxa esquerda',
    unit: 'cm',
    min: 20,
    max: 120,
    placeholder: 'Ex.: 54,5',
  },
  {
    type: 'thigh',
    label: 'Coxa (sem lado)',
    unit: 'cm',
    min: 20,
    max: 120,
    placeholder: 'Ex.: 55',
    legacy: true,
  },
  {
    type: 'calf_right',
    label: 'Panturrilha direita',
    unit: 'cm',
    min: 15,
    max: 80,
    placeholder: 'Ex.: 36',
  },
  {
    type: 'calf_left',
    label: 'Panturrilha esquerda',
    unit: 'cm',
    min: 15,
    max: 80,
    placeholder: 'Ex.: 35,5',
  },
  {
    type: 'calf',
    label: 'Panturrilha (sem lado)',
    unit: 'cm',
    min: 15,
    max: 80,
    placeholder: 'Ex.: 36',
    legacy: true,
  },
  {
    type: 'neck',
    label: 'Pescoço',
    unit: 'cm',
    min: 20,
    max: 80,
    placeholder: 'Ex.: 38',
  },
  {
    type: 'body_fat',
    label: 'Gordura corporal',
    unit: '%',
    min: 2,
    max: 70,
    placeholder: 'Ex.: 15',
  },
]

/** Tipos do formulário de registro (sem os legados sem lado). */
export const FORM_MEASUREMENT_TYPES = MEASUREMENT_TYPES.filter(
  (meta) => !meta.legacy,
)

/**
 * Métricas do gráfico/resumo. Membro é uma métrica só, com as séries
 * direita, esquerda e (se houver registro antigo) sem lado — é a
 * comparação de proporção entre os lados no mesmo gráfico.
 */
export type MeasurementMetricKey =
  | 'weight'
  | 'arm'
  | 'chest'
  | 'waist'
  | 'hip'
  | 'thigh'
  | 'calf'
  | 'neck'
  | 'body_fat'

export interface MetricSeriesMeta {
  type: MeasurementType
  /** Rótulo da série no gráfico: "Direito", "Esquerdo", "Sem lado". */
  label: string
}

export interface MetricGroup {
  key: MeasurementMetricKey
  label: string
  unit: MeasurementUnit
  series: MetricSeriesMeta[]
  /** Membro com direito/esquerdo (resumo mostra a diferença). */
  sided: boolean
}

export const METRIC_GROUPS: MetricGroup[] = [
  {
    key: 'weight',
    label: 'Peso',
    unit: 'kg',
    series: [{ type: 'weight', label: 'Peso' }],
    sided: false,
  },
  {
    key: 'arm',
    label: 'Braço',
    unit: 'cm',
    series: [
      { type: 'arm_right', label: 'Direito' },
      { type: 'arm_left', label: 'Esquerdo' },
      { type: 'arm', label: 'Sem lado' },
    ],
    sided: true,
  },
  {
    key: 'chest',
    label: 'Peito',
    unit: 'cm',
    series: [{ type: 'chest', label: 'Peito' }],
    sided: false,
  },
  {
    key: 'waist',
    label: 'Cintura',
    unit: 'cm',
    series: [{ type: 'waist', label: 'Cintura' }],
    sided: false,
  },
  {
    key: 'hip',
    label: 'Quadril',
    unit: 'cm',
    series: [{ type: 'hip', label: 'Quadril' }],
    sided: false,
  },
  {
    key: 'thigh',
    label: 'Coxa',
    unit: 'cm',
    series: [
      { type: 'thigh_right', label: 'Direita' },
      { type: 'thigh_left', label: 'Esquerda' },
      { type: 'thigh', label: 'Sem lado' },
    ],
    sided: true,
  },
  {
    key: 'calf',
    label: 'Panturrilha',
    unit: 'cm',
    series: [
      { type: 'calf_right', label: 'Direita' },
      { type: 'calf_left', label: 'Esquerda' },
      { type: 'calf', label: 'Sem lado' },
    ],
    sided: true,
  },
  {
    key: 'neck',
    label: 'Pescoço',
    unit: 'cm',
    series: [{ type: 'neck', label: 'Pescoço' }],
    sided: false,
  },
  {
    key: 'body_fat',
    label: 'Gordura corporal',
    unit: '%',
    series: [{ type: 'body_fat', label: 'Gordura corporal' }],
    sided: false,
  },
]

export const metricGroup = (key: MeasurementMetricKey): MetricGroup =>
  METRIC_GROUPS.find((group) => group.key === key) ?? METRIC_GROUPS[0]

export const measurementMeta = (type: MeasurementType): MeasurementTypeMeta =>
  MEASUREMENT_TYPES.find((meta) => meta.type === type) ?? MEASUREMENT_TYPES[0]

export interface BodyMeasurement {
  id: string
  type: MeasurementType
  /** Origem do registro: manual (app) ou agent (IA, write_logs). */
  source: 'manual' | 'agent'
  /** Nome do agente que registrou, quando source é 'agent'. */
  sourceTokenName: string | null
  value: number
  unit: MeasurementUnit
  localDate: string
  notes: string | null
}

/** "64,5" -> 64.5; vazio/inválido -> null (campo opcional). */
export function parseMeasurementInput(text: string): number | null {
  const value = parseDecimalInput(text)
  return value !== null && value > 0 ? value : null
}

/** Erro de faixa plausível em pt-BR, ou null se ok/vazio. */
export function validateMeasurementValue(
  meta: MeasurementTypeMeta,
  text: string,
): string | null {
  if (text.trim() === '') return null
  const value = parseMeasurementInput(text)
  if (value === null)
    return `Informe um número válido para ${meta.label.toLowerCase()}.`
  if (value < meta.min || value > meta.max) {
    return `${meta.label} fora da faixa esperada (${meta.min}–${meta.max} ${meta.unit}). Confira o valor.`
  }
  return null
}

/** 64.5 kg -> "64,5 kg"; 15 % -> "15%". */
export function formatMeasurementValue(
  value: number,
  unit: MeasurementUnit,
): string {
  const formatted = formatDecimal(Math.round(value * 100) / 100)
  return unit === '%' ? `${formatted}%` : `${formatted} ${unit}`
}

/** Variação com sinal: +0,8 kg / -1,2 cm / 0 kg. */
export function formatMeasurementDelta(
  delta: number,
  unit: MeasurementUnit,
): string {
  const rounded = Math.round(delta * 100) / 100
  if (rounded === 0) return formatMeasurementValue(0, unit)
  const sign = rounded > 0 ? '+' : '-'
  return `${sign}${formatMeasurementValue(Math.abs(rounded), unit)}`
}

export interface MeasurementPoint {
  localDate: string
  value: number
}

/** Série de um tipo, em ordem cronológica (um ponto por data). */
export function seriesForType(
  measurements: BodyMeasurement[],
  type: MeasurementType,
): MeasurementPoint[] {
  return measurements
    .filter((measurement) => measurement.type === type)
    .map((measurement) => ({
      localDate: measurement.localDate,
      value: measurement.value,
    }))
    .sort((a, b) =>
      a.localDate < b.localDate ? -1 : a.localDate > b.localDate ? 1 : 0,
    )
}

/**
 * Média móvel de 7 dias: para cada ponto, média dos registros nos
 * últimos 7 dias corridos (incluindo o próprio dia). Só aparece a
 * partir do 3º registro da série — antes disso é ruído, não tendência.
 */
export function movingAverage7(points: MeasurementPoint[]): (number | null)[] {
  return points.map((point, index) => {
    if (index < 2) return null
    const windowStart = addDaysToLocalDate(point.localDate, -6)
    const inWindow = points.filter(
      (candidate) =>
        candidate.localDate >= windowStart &&
        candidate.localDate <= point.localDate,
    )
    if (inWindow.length === 0) return null
    const sum = inWindow.reduce(
      (total, candidate) => total + candidate.value,
      0,
    )
    return Math.round((sum / inWindow.length) * 100) / 100
  })
}

export interface MeasurementSummary {
  latest: MeasurementPoint
  /** Variação vs. registro imediatamente anterior. */
  deltaPrevious: number | null
  /**
   * Variação vs. ~30 dias atrás (registro mais próximo de 30 dias
   * antes do último, com pelo menos 20 dias de distância); sem esse
   * registro, vs. primeiro da série. `referenceLabel` diz qual foi.
   */
  deltaReference: number | null
  referenceLabel: string | null
}

export function summarizeSeries(
  points: MeasurementPoint[],
): MeasurementSummary | null {
  if (points.length === 0) return null
  const latest = points[points.length - 1]
  const previous = points.length > 1 ? points[points.length - 2] : null

  let reference: MeasurementPoint | null = null
  let referenceLabel: string | null = null
  const targetDate = addDaysToLocalDate(latest.localDate, -30)
  const older = points.filter(
    (point) => point.localDate <= addDaysToLocalDate(latest.localDate, -20),
  )
  if (older.length > 0) {
    reference = older.reduce((best, point) =>
      Math.abs(daysBetween(point.localDate, targetDate)) <
      Math.abs(daysBetween(best.localDate, targetDate))
        ? point
        : best,
    )
    referenceLabel = 'vs. ~30 dias atrás'
  } else if (points.length > 1) {
    reference = points[0]
    referenceLabel = 'desde o primeiro registro'
  }

  return {
    latest,
    deltaPrevious: previous ? round2(latest.value - previous.value) : null,
    deltaReference: reference ? round2(latest.value - reference.value) : null,
    referenceLabel,
  }
}

export interface SideDifference {
  right: MeasurementPoint | null
  left: MeasurementPoint | null
  /** |direito − esquerdo| dos registros mais recentes de cada lado. */
  difference: number | null
}

/**
 * Proporção atual de um membro: valor mais recente de cada lado e a
 * diferença entre eles. Cada lado usa seu próprio registro mais
 * recente (medir um lado só continua valendo).
 */
export function sideDifference(
  measurements: BodyMeasurement[],
  group: MetricGroup,
): SideDifference {
  const latestOf = (index: number): MeasurementPoint | null => {
    const seriesMeta = group.series[index]
    if (!seriesMeta) return null
    const points = seriesForType(measurements, seriesMeta.type)
    return points.length > 0 ? points[points.length - 1] : null
  }
  const right = latestOf(0)
  const left = latestOf(1)
  return {
    right,
    left,
    difference:
      right && left ? round2(Math.abs(right.value - left.value)) : null,
  }
}

export interface ChartSeriesInput {
  label: string
  points: MeasurementPoint[]
}

export interface ChartRow {
  localDate: string
  /** Valor por índice da série; null quando não há registro na data. */
  values: (number | null)[]
}

/** Une as séries por data (união das datas, ordem cronológica). */
export function mergeChartSeries(series: ChartSeriesInput[]): ChartRow[] {
  const dates = new Set<string>()
  for (const item of series) {
    for (const point of item.points) dates.add(point.localDate)
  }
  return [...dates]
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .map((localDate) => ({
      localDate,
      values: series.map(
        (item) =>
          item.points.find((point) => point.localDate === localDate)?.value ??
          null,
      ),
    }))
}

function round2(value: number): number {
  return Math.round(value * 100) / 100
}

/** Dias de `from` até `to` (positivo se `to` é depois). */
export function daysBetween(from: string, to: string): number {
  const [fy, fm, fd] = from.split('-').map(Number)
  const [ty, tm, td] = to.split('-').map(Number)
  const fromMs = new Date(fy, fm - 1, fd).getTime()
  const toMs = new Date(ty, tm - 1, td).getTime()
  return Math.round((toMs - fromMs) / 86_400_000)
}

export interface MeasurementDayGroup {
  localDate: string
  measurements: BodyMeasurement[]
}

/** Agrupa por data, mais recente primeiro; dentro do dia, ordem dos tipos. */
export function groupMeasurementsByDate(
  measurements: BodyMeasurement[],
): MeasurementDayGroup[] {
  const byDate = new Map<string, BodyMeasurement[]>()
  for (const measurement of measurements) {
    const list = byDate.get(measurement.localDate) ?? []
    list.push(measurement)
    byDate.set(measurement.localDate, list)
  }
  const order = new Map(
    MEASUREMENT_TYPES.map((meta, index) => [meta.type, index]),
  )
  return [...byDate.entries()]
    .sort(([a], [b]) => (a < b ? 1 : a > b ? -1 : 0))
    .map(([localDate, dayMeasurements]) => ({
      localDate,
      measurements: [...dayMeasurements].sort(
        (a, b) => (order.get(a.type) ?? 99) - (order.get(b.type) ?? 99),
      ),
    }))
}

/** "2026-12-17" -> "17/12/2026"; com weekday: "qui, 17/12". */
export function formatMeasurementDate(
  localDate: string,
  style: 'full' | 'short' | 'weekday' = 'full',
): string {
  const [year, month, day] = localDate.split('-').map(Number)
  if (!year || !month || !day) return localDate
  const date = new Date(year, month - 1, day)
  if (style === 'short') {
    return new Intl.DateTimeFormat('pt-BR', {
      day: '2-digit',
      month: '2-digit',
    }).format(date)
  }
  if (style === 'weekday') {
    return new Intl.DateTimeFormat('pt-BR', {
      weekday: 'short',
      day: '2-digit',
      month: '2-digit',
    }).format(date)
  }
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(date)
}
