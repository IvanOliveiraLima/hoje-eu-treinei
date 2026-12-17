import {
  addDaysToLocalDate,
  formatDecimal,
  isValidLocalDate,
  parseDecimalInput,
} from '../sessions/session-utils'

/**
 * Atividades avulsas (fora da musculação): tipos sugeridos, parse de
 * duração/distância, resumo da semana e a linha do tempo do Histórico
 * (sessões de musculação + atividades misturadas por data).
 *
 * A tabela é `activity_logs` (migration 0001): tipo em texto livre,
 * duração em segundos, distância em metros. Atividade não interfere
 * na rotação A/B/C/D nem no "último treino" de musculação.
 */

export const ACTIVITY_PRESETS = [
  'Corrida',
  'Caminhada',
  'Ciclismo',
  'Just Dance',
  'Futebol',
  'Natação',
  'Dança',
] as const

export type ActivityIntensity = 'leve' | 'moderada' | 'forte'

export const ACTIVITY_INTENSITIES: {
  value: ActivityIntensity
  label: string
}[] = [
  { value: 'leve', label: 'Leve' },
  { value: 'moderada', label: 'Moderada' },
  { value: 'forte', label: 'Forte' },
]

export interface ActivityLog {
  id: string
  activityType: string
  localDate: string
  durationSeconds: number | null
  distanceMeters: number | null
  intensity: ActivityIntensity | null
  notes: string | null
  createdAt: string
}

export function intensityLabel(intensity: ActivityIntensity): string {
  return (
    ACTIVITY_INTENSITIES.find((item) => item.value === intensity)?.label ??
    intensity
  )
}

/**
 * Duração digitada -> segundos. Aceita os jeitos naturais no celular:
 * "45" e "45min" (minutos), "1h30", "1h30min", "1h" e "1:30".
 * Vazio/inválido/zero/acima de 24h -> null.
 */
export function parseDurationInput(text: string): number | null {
  const normalized = text.trim().toLowerCase().replace(/\s+/g, '')
  if (normalized === '') return null

  let totalMinutes: number | null = null
  const clock = /^(\d{1,2}):(\d{2})$/.exec(normalized)
  const hoursMinutes = /^(\d{1,2})h(?:(\d{1,2})(?:min)?)?$/.exec(normalized)
  const minutesOnly = /^(\d{1,4})(?:min)?$/.exec(normalized)

  if (clock) {
    const [, hours, minutes] = clock.map(Number)
    if (minutes > 59) return null
    totalMinutes = hours * 60 + minutes
  } else if (hoursMinutes) {
    const hours = Number(hoursMinutes[1])
    const minutes = hoursMinutes[2] ? Number(hoursMinutes[2]) : 0
    if (minutes > 59) return null
    totalMinutes = hours * 60 + minutes
  } else if (minutesOnly) {
    totalMinutes = Number(minutesOnly[1])
  }

  if (totalMinutes === null || totalMinutes <= 0 || totalMinutes > 24 * 60) {
    return null
  }
  return totalMinutes * 60
}

/** Segundos -> texto para preencher o campo ao editar: 5400 -> "1h30". */
export function durationInputValue(durationSeconds: number | null): string {
  if (durationSeconds === null) return ''
  const totalMinutes = Math.round(durationSeconds / 60)
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  if (hours === 0) return String(minutes)
  return minutes === 0
    ? `${hours}h`
    : `${hours}h${String(minutes).padStart(2, '0')}`
}

/** Distância digitada em km (vírgula aceita) -> metros. */
export function parseDistanceKmInput(text: string): number | null {
  const km = parseDecimalInput(text)
  if (km === null || km <= 0) return null
  return Math.round(km * 1000)
}

/** 5200 -> "5,2 km"; 800 -> "800 m". */
export function formatDistance(distanceMeters: number): string {
  if (distanceMeters < 1000) return `${Math.round(distanceMeters)} m`
  return `${formatDecimal(Math.round(distanceMeters / 10) / 100)} km`
}

export interface ActivityFormInput {
  /** Tipo escolhido: um preset, "Outro" ou null (nada escolhido). */
  selectedType: string | null
  customType: string
  localDate: string
  todayLocalDate: string
  durationText: string
  distanceText: string
  notes: string
}

export interface ActivityFormErrors {
  type?: string
  localDate?: string
  duration?: string
  distance?: string
  notes?: string
}

export interface ValidatedActivity {
  activityType: string
  localDate: string
  durationSeconds: number
  distanceMeters: number | null
  notes: string | null
}

/**
 * Valida o formulário de atividade. Devolve os erros por campo e,
 * quando está tudo certo, os valores prontos para salvar.
 */
export function validateActivityForm(input: ActivityFormInput): {
  errors: ActivityFormErrors
  value: ValidatedActivity | null
} {
  const errors: ActivityFormErrors = {}

  const activityType =
    input.selectedType === 'Outro'
      ? input.customType.trim()
      : (input.selectedType ?? '')
  if (!input.selectedType) {
    errors.type = 'Escolha o tipo de atividade.'
  } else if (activityType === '') {
    errors.type = 'Escreva qual foi a atividade.'
  } else if (activityType.length > 60) {
    errors.type = 'Nome muito longo (máximo 60 caracteres).'
  }

  if (!input.localDate || !isValidLocalDate(input.localDate)) {
    errors.localDate = 'Escolha uma data válida.'
  } else if (input.localDate > input.todayLocalDate) {
    errors.localDate = 'A data não pode ser no futuro.'
  }

  const durationSeconds = parseDurationInput(input.durationText)
  if (input.durationText.trim() === '') {
    errors.duration = 'Informe a duração (ex.: 45 ou 1h30).'
  } else if (durationSeconds === null) {
    errors.duration = 'Duração inválida. Use minutos ou o formato 1h30.'
  }

  let distanceMeters: number | null = null
  if (input.distanceText.trim() !== '') {
    distanceMeters = parseDistanceKmInput(input.distanceText)
    if (distanceMeters === null) {
      errors.distance = 'Distância inválida. Use km, ex.: 5,2.'
    } else if (distanceMeters > 1000_000) {
      errors.distance = 'Distância muito grande — confira o valor em km.'
    }
  }

  const notes = input.notes.trim()
  if (notes.length > 500) {
    errors.notes = 'Observação muito longa (máximo 500 caracteres).'
  }

  if (Object.keys(errors).length > 0 || durationSeconds === null) {
    return { errors, value: null }
  }
  return {
    errors,
    value: {
      activityType,
      localDate: input.localDate,
      durationSeconds,
      distanceMeters,
      notes: notes === '' ? null : notes,
    },
  }
}

export interface WeekSummary {
  weekStart: string
  weekEnd: string
  count: number
  totalSeconds: number
  totalDistanceMeters: number
}

/** Resumo da semana atual (segunda a domingo) a partir de hoje. */
export function summarizeCurrentWeek(
  activities: ActivityLog[],
  todayLocalDate: string,
): WeekSummary {
  const [year, month, day] = todayLocalDate.split('-').map(Number)
  const dayOfWeek = new Date(year, month - 1, day).getDay() // 0 = domingo
  const daysSinceMonday = (dayOfWeek + 6) % 7
  const weekStart = addDaysToLocalDate(todayLocalDate, -daysSinceMonday)
  const weekEnd = addDaysToLocalDate(weekStart, 6)

  const inWeek = activities.filter(
    (activity) =>
      activity.localDate >= weekStart && activity.localDate <= weekEnd,
  )
  return {
    weekStart,
    weekEnd,
    count: inWeek.length,
    totalSeconds: inWeek.reduce(
      (sum, activity) => sum + (activity.durationSeconds ?? 0),
      0,
    ),
    totalDistanceMeters: inWeek.reduce(
      (sum, activity) => sum + (activity.distanceMeters ?? 0),
      0,
    ),
  }
}

// --------------------------------------------------------------------
// Linha do tempo do Histórico: musculação + atividades por data
// --------------------------------------------------------------------

export interface TimelineSessionLike {
  id: string
  localDate: string
  startedAt: string
}

export type TimelineEntry<S extends TimelineSessionLike> =
  | { kind: 'session'; localDate: string; sortAt: string; session: S }
  | {
      kind: 'activity'
      localDate: string
      sortAt: string
      activity: ActivityLog
    }

/**
 * Mistura sessões e atividades numa linha do tempo só, da data mais
 * recente para a mais antiga (na mesma data, o registro mais recente
 * primeiro). É o diário: treino de musculação e atividade avulsa no
 * mesmo fluxo, sem um esconder o outro.
 */
export function mergeTimeline<S extends TimelineSessionLike>(
  sessions: S[],
  activities: ActivityLog[],
): TimelineEntry<S>[] {
  const entries: TimelineEntry<S>[] = [
    ...sessions.map((session): TimelineEntry<S> => ({
      kind: 'session',
      localDate: session.localDate,
      sortAt: session.startedAt,
      session,
    })),
    ...activities.map((activity): TimelineEntry<S> => ({
      kind: 'activity',
      localDate: activity.localDate,
      sortAt: activity.createdAt,
      activity,
    })),
  ]
  return entries.sort((a, b) => {
    if (a.localDate !== b.localDate) {
      return a.localDate < b.localDate ? 1 : -1
    }
    return a.sortAt < b.sortAt ? 1 : a.sortAt > b.sortAt ? -1 : 0
  })
}

export interface TimelineDayGroup<S extends TimelineSessionLike> {
  localDate: string
  entries: TimelineEntry<S>[]
}

/** Agrupa a linha do tempo (já ordenada) por data, para os títulos. */
export function groupTimelineByDate<S extends TimelineSessionLike>(
  entries: TimelineEntry<S>[],
): TimelineDayGroup<S>[] {
  const groups: TimelineDayGroup<S>[] = []
  for (const entry of entries) {
    const last = groups[groups.length - 1]
    if (last && last.localDate === entry.localDate) {
      last.entries.push(entry)
    } else {
      groups.push({ localDate: entry.localDate, entries: [entry] })
    }
  }
  return groups
}
