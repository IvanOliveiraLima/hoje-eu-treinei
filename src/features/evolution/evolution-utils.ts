import type { SetSide } from '../../domain/types'
import {
  compareSessionChronology,
  formatDecimal,
  formatDurationShort,
} from '../sessions/session-utils'

/**
 * Evolução por exercício: agregação pura das séries concluídas de
 * sessões concluídas. Cada `exercise_id` tem a própria evolução
 * (alternativa/substituto não mistura com o exercício original) e o
 * título é o snapshot de nome mais recente.
 *
 * A ordenação é cronológica pela data do treino (`local_date` +
 * `started_at`), então uma sessão retroativa entra no ponto certo da
 * curva, não no fim. Aquecimento e série não marcada nem chegam aqui:
 * a API filtra `set_type = 'working'` e `is_completed = true`.
 */

export interface EvolutionSet {
  setNumber: number
  side: SetSide
  loadKg: number | null
  reps: number | null
  rir: number | null
  durationSeconds: number | null
}

export interface EvolutionSession {
  sessionId: string
  localDate: string
  startedAt: string
  workoutCode: string | null
  workoutName: string
  sets: EvolutionSet[]
}

/** Uma ocorrência do exercício numa sessão (antes de agrupar). */
export interface ExerciseOccurrence {
  exerciseId: string
  exerciseName: string
  sessionId: string
  localDate: string
  startedAt: string
  workoutCode: string | null
  workoutName: string
  sets: EvolutionSet[]
}

/**
 * Como o exercício é medido, pelo que foi registrado:
 * - `loaded`: tem carga externa registrada (> 0 kg);
 * - `duration`: sem carga, com tempo (prancha e afins);
 * - `reps`: sem carga nem tempo (peso do corpo).
 */
export type ExerciseMode = 'loaded' | 'duration' | 'reps'

export interface ExerciseEvolution {
  exerciseId: string
  /** Snapshot de nome da ocorrência mais recente. */
  name: string
  mode: ExerciseMode
  /** Alguma série concluída com lado direito/esquerdo. */
  isUnilateral: boolean
  /** Sessões em ordem cronológica (data do treino). */
  sessions: EvolutionSession[]
}

function sideOrder(side: SetSide): number {
  return side === 'right' ? 0 : side === 'left' ? 1 : 2
}

function sortSets(sets: EvolutionSet[]): EvolutionSet[] {
  return [...sets].sort(
    (a, b) =>
      a.setNumber - b.setNumber || sideOrder(a.side) - sideOrder(b.side),
  )
}

export function detectExerciseMode(sessions: EvolutionSession[]): ExerciseMode {
  const sets = sessions.flatMap((session) => session.sets)
  if (sets.some((set) => set.loadKg !== null && set.loadKg > 0)) {
    return 'loaded'
  }
  if (sets.some((set) => set.durationSeconds !== null)) return 'duration'
  return 'reps'
}

/**
 * Agrupa as ocorrências por exercício e por sessão (o mesmo exercício
 * duas vezes na mesma sessão vira um ponto só, com todas as séries).
 * Exercícios ordenados pela sessão mais recente, depois pelo nome.
 */
export function buildExerciseEvolutions(
  occurrences: ExerciseOccurrence[],
): ExerciseEvolution[] {
  const byExercise = new Map<string, ExerciseOccurrence[]>()
  for (const occurrence of occurrences) {
    if (occurrence.sets.length === 0) continue
    const list = byExercise.get(occurrence.exerciseId) ?? []
    list.push(occurrence)
    byExercise.set(occurrence.exerciseId, list)
  }

  const evolutions: ExerciseEvolution[] = []
  for (const [exerciseId, exerciseOccurrences] of byExercise) {
    const bySession = new Map<string, EvolutionSession>()
    for (const occurrence of exerciseOccurrences) {
      const existing = bySession.get(occurrence.sessionId)
      if (existing) {
        existing.sets = sortSets([...existing.sets, ...occurrence.sets])
      } else {
        bySession.set(occurrence.sessionId, {
          sessionId: occurrence.sessionId,
          localDate: occurrence.localDate,
          startedAt: occurrence.startedAt,
          workoutCode: occurrence.workoutCode,
          workoutName: occurrence.workoutName,
          sets: sortSets(occurrence.sets),
        })
      }
    }
    const sessions = [...bySession.values()].sort(
      (a, b) =>
        compareSessionChronology(a, b) ||
        (a.sessionId < b.sessionId ? -1 : a.sessionId > b.sessionId ? 1 : 0),
    )
    const latestOccurrence = [...exerciseOccurrences].sort(
      (a, b) =>
        compareSessionChronology(b, a) ||
        (a.sessionId < b.sessionId ? 1 : a.sessionId > b.sessionId ? -1 : 0),
    )[0]
    evolutions.push({
      exerciseId,
      name: latestOccurrence.exerciseName,
      mode: detectExerciseMode(sessions),
      isUnilateral: sessions.some((session) =>
        session.sets.some((set) => set.side !== 'both'),
      ),
      sessions,
    })
  }

  return evolutions.sort((a, b) => {
    const latestA = a.sessions[a.sessions.length - 1]
    const latestB = b.sessions[b.sessions.length - 1]
    return (
      compareSessionChronology(latestB, latestA) ||
      a.name.localeCompare(b.name, 'pt-BR')
    )
  })
}

// ---------------------------------------------------------------------
// Métricas por sessão
// ---------------------------------------------------------------------

export type EvolutionMetricKey =
  | 'maxLoad'
  | 'volume'
  | 'estimatedOneRepMax'
  | 'maxDuration'
  | 'totalDuration'
  | 'maxReps'
  | 'totalReps'

export interface EvolutionMetric {
  key: EvolutionMetricKey
  label: string
  unit: 'kg' | 's' | 'reps'
  /** Explicação curta exibida sob o seletor (ex.: 1RM é estimativa). */
  hint?: string
}

export function metricsForMode(mode: ExerciseMode): EvolutionMetric[] {
  if (mode === 'loaded') {
    return [
      { key: 'maxLoad', label: 'Carga máxima', unit: 'kg' },
      { key: 'volume', label: 'Volume', unit: 'kg' },
      {
        key: 'estimatedOneRepMax',
        label: '1RM estimado',
        unit: 'kg',
        hint: 'Estimativa pela fórmula de Epley (carga × (1 + reps/30)) da melhor série — não é um teste de 1RM.',
      },
    ]
  }
  if (mode === 'duration') {
    return [
      { key: 'maxDuration', label: 'Maior tempo', unit: 's' },
      { key: 'totalDuration', label: 'Tempo total', unit: 's' },
    ]
  }
  return [
    { key: 'maxReps', label: 'Mais reps numa série', unit: 'reps' },
    { key: 'totalReps', label: 'Reps totais', unit: 'reps' },
  ]
}

/** 1RM estimado (Epley) de uma série; null sem carga/reps válidos. */
export function estimatedOneRepMax(
  loadKg: number | null,
  reps: number | null,
): number | null {
  if (loadKg === null || loadKg <= 0 || reps === null || reps <= 0) {
    return null
  }
  return round2(loadKg * (1 + reps / 30))
}

/**
 * Valor da métrica num conjunto de séries (uma sessão, ou um lado
 * dela). Null quando nenhuma série tem o dado da métrica — o ponto
 * simplesmente não entra no gráfico, sem inventar zero.
 */
export function metricValue(
  sets: EvolutionSet[],
  metric: EvolutionMetricKey,
): number | null {
  switch (metric) {
    case 'maxLoad': {
      const loads = sets
        .map((set) => set.loadKg)
        .filter((load): load is number => load !== null && load > 0)
      return loads.length > 0 ? Math.max(...loads) : null
    }
    case 'volume': {
      let total = 0
      let counted = false
      for (const set of sets) {
        if (set.loadKg !== null && set.loadKg > 0 && set.reps !== null) {
          total += set.loadKg * set.reps
          counted = true
        }
      }
      return counted ? round2(total) : null
    }
    case 'estimatedOneRepMax': {
      const estimates = sets
        .map((set) => estimatedOneRepMax(set.loadKg, set.reps))
        .filter((value): value is number => value !== null)
      return estimates.length > 0 ? Math.max(...estimates) : null
    }
    case 'maxDuration': {
      const durations = sets
        .map((set) => set.durationSeconds)
        .filter((value): value is number => value !== null)
      return durations.length > 0 ? Math.max(...durations) : null
    }
    case 'totalDuration': {
      const durations = sets
        .map((set) => set.durationSeconds)
        .filter((value): value is number => value !== null)
      return durations.length > 0
        ? durations.reduce((total, value) => total + value, 0)
        : null
    }
    case 'maxReps': {
      const reps = sets
        .map((set) => set.reps)
        .filter((value): value is number => value !== null)
      return reps.length > 0 ? Math.max(...reps) : null
    }
    case 'totalReps': {
      const reps = sets
        .map((set) => set.reps)
        .filter((value): value is number => value !== null)
      return reps.length > 0
        ? reps.reduce((total, value) => total + value, 0)
        : null
    }
  }
}

export interface EvolutionPoint {
  sessionId: string
  localDate: string
  workoutLabel: string
  value: number
}

export interface EvolutionSeries {
  label: string
  points: EvolutionPoint[]
}

export function workoutLabel(session: {
  workoutCode: string | null
  workoutName: string
}): string {
  return session.workoutCode
    ? `${session.workoutCode} — ${session.workoutName}`
    : session.workoutName
}

const SIDE_LABELS: Record<SetSide, string> = {
  right: 'Direito',
  left: 'Esquerdo',
  both: 'Ambos',
}

/**
 * Séries do gráfico para a métrica: exercício unilateral vira linhas
 * direito × esquerdo (mais "Ambos" se houver série bilateral antiga);
 * bilateral é uma linha só. Sessão sem valor da métrica fica fora.
 */
export function seriesForMetric(
  exercise: ExerciseEvolution,
  metric: EvolutionMetricKey,
): EvolutionSeries[] {
  const sides: SetSide[] = exercise.isUnilateral
    ? (['right', 'left', 'both'] as SetSide[]).filter((side) =>
        exercise.sessions.some((session) =>
          session.sets.some((set) => set.side === side),
        ),
      )
    : ['both']

  return sides
    .map((side) => ({
      label: exercise.isUnilateral ? SIDE_LABELS[side] : 'Valor',
      points: exercise.sessions.flatMap((session) => {
        const sets = exercise.isUnilateral
          ? session.sets.filter((set) => set.side === side)
          : session.sets
        const value = metricValue(sets, metric)
        return value === null
          ? []
          : [
              {
                sessionId: session.sessionId,
                localDate: session.localDate,
                workoutLabel: workoutLabel(session),
                value,
              },
            ]
      }),
    }))
    .filter((series) => series.points.length > 0)
}

// ---------------------------------------------------------------------
// Resumo
// ---------------------------------------------------------------------

export interface PersonalRecord {
  value: number
  unit: 'kg' | 's' | 'reps'
  localDate: string
  sessionId: string
  /** Ex.: "40 kg × 8" na série do recorde de carga. */
  detail: string
}

/**
 * Recorde pessoal: maior carga (ou maior tempo / mais reps numa série)
 * já registrada, com a data em que foi alcançado pela primeira vez.
 */
export function personalRecord(
  exercise: ExerciseEvolution,
): PersonalRecord | null {
  let best: PersonalRecord | null = null
  for (const session of exercise.sessions) {
    for (const set of session.sets) {
      const candidate =
        exercise.mode === 'loaded'
          ? set.loadKg !== null && set.loadKg > 0
            ? {
                value: set.loadKg,
                unit: 'kg' as const,
                detail:
                  set.reps !== null
                    ? `${formatDecimal(set.loadKg)} kg × ${set.reps}`
                    : `${formatDecimal(set.loadKg)} kg`,
              }
            : null
          : exercise.mode === 'duration'
            ? set.durationSeconds !== null
              ? {
                  value: set.durationSeconds,
                  unit: 's' as const,
                  detail: formatDurationShort(set.durationSeconds),
                }
              : null
            : set.reps !== null
              ? {
                  value: set.reps,
                  unit: 'reps' as const,
                  detail: `${set.reps} reps`,
                }
              : null
      if (candidate && (best === null || candidate.value > best.value)) {
        best = {
          ...candidate,
          localDate: session.localDate,
          sessionId: session.sessionId,
        }
      }
    }
  }
  return best
}

export interface SeriesVariation {
  label: string
  latest: EvolutionPoint
  /** Último − primeiro ponto da série (null com um ponto só). */
  deltaFromFirst: number | null
  /** Último − ponto anterior (null com um ponto só). */
  deltaFromPrevious: number | null
}

export function seriesVariations(series: EvolutionSeries[]): SeriesVariation[] {
  return series.map((item) => {
    const latest = item.points[item.points.length - 1]
    const first = item.points[0]
    const previous =
      item.points.length > 1 ? item.points[item.points.length - 2] : null
    return {
      label: item.label,
      latest,
      deltaFromFirst:
        item.points.length > 1 ? round2(latest.value - first.value) : null,
      deltaFromPrevious: previous
        ? round2(latest.value - previous.value)
        : null,
    }
  })
}

// ---------------------------------------------------------------------
// Formatação
// ---------------------------------------------------------------------

export function formatMetricValue(
  value: number,
  unit: 'kg' | 's' | 'reps',
): string {
  if (unit === 's') return formatDurationShort(value)
  if (unit === 'reps') return `${formatDecimal(value)} reps`
  return `${formatDecimal(Math.round(value * 100) / 100)} kg`
}

export function formatMetricDelta(
  delta: number,
  unit: 'kg' | 's' | 'reps',
): string {
  const rounded = Math.round(delta * 100) / 100
  if (rounded === 0) return formatMetricValue(0, unit)
  const sign = rounded > 0 ? '+' : '-'
  return `${sign}${formatMetricValue(Math.abs(rounded), unit)}`
}

/** "40 kg × 10 · 40 kg × 8" / "45s · 40s" / "12 reps · 10 reps". */
export function formatSet(set: EvolutionSet): string {
  const parts: string[] = []
  if (set.loadKg !== null && set.loadKg > 0) {
    parts.push(
      set.reps !== null
        ? `${formatDecimal(set.loadKg)} kg × ${set.reps}`
        : `${formatDecimal(set.loadKg)} kg`,
    )
  } else if (set.durationSeconds !== null) {
    parts.push(formatDurationShort(set.durationSeconds))
  } else if (set.reps !== null) {
    parts.push(`${set.reps} reps`)
  } else {
    parts.push('feita')
  }
  if (set.rir !== null) parts.push(`RIR ${formatDecimal(set.rir)}`)
  return parts.join(' · ')
}

/**
 * Resumo da última sessão para a lista: "40 kg · 3 séries" (carga),
 * "45s · 3 séries" (tempo) ou "12 reps · 3 séries" (peso do corpo).
 */
export function lastSessionSummary(exercise: ExerciseEvolution): string {
  const last = exercise.sessions[exercise.sessions.length - 1]
  const metric =
    exercise.mode === 'loaded'
      ? 'maxLoad'
      : exercise.mode === 'duration'
        ? 'maxDuration'
        : 'maxReps'
  const unit =
    exercise.mode === 'loaded'
      ? 'kg'
      : exercise.mode === 'duration'
        ? 's'
        : 'reps'
  const value = metricValue(last.sets, metric)
  const setsLabel =
    last.sets.length === 1 ? '1 série' : `${last.sets.length} séries`
  return value === null
    ? setsLabel
    : `${formatMetricValue(value, unit)} · ${setsLabel}`
}

/** Busca sem acento/caixa: "supino" acha "Supino", "agachamento" idem. */
export function normalizeSearch(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
}

function round2(value: number): number {
  return Math.round(value * 100) / 100
}
