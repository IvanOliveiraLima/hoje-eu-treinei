/**
 * Funções puras da sessão: parse/formatação de números, volume,
 * progresso, rotação de treinos e timer de descanso.
 */

/** Aceita "12,5", "12.5", " 12 " -> 12.5. Vazio/inválido -> null. */
export function parseDecimalInput(text: string): number | null {
  const normalized = text.trim().replace(',', '.')
  if (normalized === '') return null
  const value = Number(normalized)
  return Number.isFinite(value) && value >= 0 ? value : null
}

/** Inteiro >= 0 a partir do campo; vazio/inválido -> null. */
export function parseIntegerInput(text: string): number | null {
  const value = parseDecimalInput(text)
  return value === null ? null : Math.trunc(value)
}

/** 12.5 -> "12,5"; 12 -> "12". Para preencher campos e exibir carga. */
export function formatDecimal(value: number | null): string {
  if (value === null) return ''
  return Number.isInteger(value)
    ? String(value)
    : value.toLocaleString('pt-BR', { maximumFractionDigits: 2 })
}

export interface VolumeSet {
  loadKg: number | null
  reps: number | null
  isCompleted: boolean
}

/** Volume total (kg × reps) só das séries concluídas com carga e reps. */
export function sessionVolume(sets: VolumeSet[]): number {
  return sets.reduce((total, set) => {
    if (!set.isCompleted || set.loadKg === null || set.reps === null) {
      return total
    }
    return total + set.loadKg * set.reps
  }, 0)
}

export interface ProgressExercise {
  status: string
  sets: { isCompleted: boolean }[]
}

/** Séries concluídas/total, ignorando exercícios pulados. */
export function sessionProgress(exercises: ProgressExercise[]): {
  done: number
  total: number
} {
  let done = 0
  let total = 0
  for (const exercise of exercises) {
    if (exercise.status === 'skipped') continue
    total += exercise.sets.length
    done += exercise.sets.filter((set) => set.isCompleted).length
  }
  return { done, total }
}

/**
 * Próximo treino da rotação: depois do último código feito, volta ao
 * primeiro no fim da lista. Sem último (ou código fora da ficha), o
 * primeiro treino.
 */
export function nextWorkoutCode(
  codes: string[],
  lastCode: string | null,
): string | null {
  if (codes.length === 0) return null
  if (lastCode === null) return codes[0]
  const index = codes.indexOf(lastCode)
  if (index === -1) return codes[0]
  return codes[(index + 1) % codes.length]
}

/** Segundos restantes do descanso, nunca negativo. */
export function restRemainingSeconds(endsAtMs: number, nowMs: number): number {
  return Math.max(0, Math.ceil((endsAtMs - nowMs) / 1000))
}

/** 754 -> "12:34"; 3725 -> "1:02:05". */
export function formatClock(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds))
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const rest = seconds % 60
  const mm = hours > 0 ? String(minutes).padStart(2, '0') : String(minutes)
  const ss = String(rest).padStart(2, '0')
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`
}

/** Duração legível curta: 45 -> "45s", 754 -> "12 min", 3725 -> "1h02". */
export function formatDurationShort(totalSeconds: number): string {
  const seconds = Math.max(0, Math.round(totalSeconds))
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return rest === 0 ? `${hours}h` : `${hours}h${String(rest).padStart(2, '0')}`
}

/** Data local YYYY-MM-DD no fuso informado (padrão: fuso do aparelho). */
export function localDateInTimezone(
  date: Date,
  timezone: string = Intl.DateTimeFormat().resolvedOptions().timeZone,
): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date)
}

export function deviceTimezone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone
}

// ---------------------------------------------------------------------
// Registro retroativo (treino de um dia passado)
// ---------------------------------------------------------------------

/** "2026-12-15" é uma data real no formato YYYY-MM-DD? */
export function isValidLocalDate(text: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text)
  if (!match) return false
  const [, year, month, day] = match.map(Number)
  const date = new Date(year, month - 1, day)
  return (
    date.getFullYear() === year &&
    date.getMonth() === month - 1 &&
    date.getDate() === day
  )
}

/** Soma dias a uma data local YYYY-MM-DD (aceita negativo). */
export function addDaysToLocalDate(localDate: string, days: number): string {
  const [year, month, day] = localDate.split('-').map(Number)
  const date = new Date(year, month - 1, day + days)
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/**
 * Valida a data escolhida para o registro retroativo: precisa ser uma
 * data real e não pode ser futura. Devolve a mensagem de erro ou null.
 */
export function validateRetroactiveDate(
  localDate: string,
  todayLocalDate: string,
): string | null {
  if (!localDate) return 'Escolha a data do treino.'
  if (!isValidLocalDate(localDate)) return 'Data inválida.'
  if (localDate > todayLocalDate) {
    return 'A data não pode ser no futuro.'
  }
  return null
}

/**
 * Horário neutro (meio-dia local) da data do treino, em ISO. Sessão
 * retroativa usa isso como started_at para a duração e o histórico
 * não fingirem que o treino aconteceu "agora".
 */
export function neutralStartedAtIso(localDate: string): string {
  const [year, month, day] = localDate.split('-').map(Number)
  return new Date(year, month - 1, day, 12, 0, 0, 0).toISOString()
}

/**
 * Sessão retroativa: a data do treino é anterior ao dia em que o
 * registro foi criado. (Sessão normal iniciada ontem e ainda aberta
 * hoje não é retroativa: ela foi criada no dia do treino.)
 */
export function isRetroactiveSession(session: {
  localDate: string
  createdAt: string
  timezone: string
}): boolean {
  return (
    session.localDate <
    localDateInTimezone(new Date(session.createdAt), session.timezone)
  )
}

export interface SessionChronology {
  localDate: string
  startedAt: string
}

/**
 * Comparação cronológica de sessões pela data do treino (local_date),
 * não pela data de criação: uma sessão retroativa de ontem vem antes
 * de uma de hoje, mesmo tendo sido registrada depois. Negativo se
 * `a` aconteceu antes de `b`.
 */
export function compareSessionChronology(
  a: SessionChronology,
  b: SessionChronology,
): number {
  if (a.localDate !== b.localDate) return a.localDate < b.localDate ? -1 : 1
  if (a.startedAt !== b.startedAt) return a.startedAt < b.startedAt ? -1 : 1
  return 0
}
