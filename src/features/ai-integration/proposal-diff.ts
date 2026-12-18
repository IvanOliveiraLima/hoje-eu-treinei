import type {
  PlanImport,
  PlanImportExercise,
  PlanImportWorkout,
} from '../../domain/plan-import'
import {
  formatPrescription,
  formatPrescriptionDetails,
} from '../plans/plans-format'

/**
 * Diff legível entre a versão atual de uma ficha e o payload de uma
 * proposta de IA. Função pura: a tela de revisão só renderiza o
 * resultado. O casamento é por código da divisão (A/B/C…) e, dentro
 * dela, pelo nome do exercício normalizado (sem acento/caixa), com
 * duplicados casando por ordem de ocorrência. Reordenar exercícios
 * sem mudar a prescrição aparece como "ordem alterada", não como
 * remoção + inclusão.
 */

export type ProposalExerciseChangeKind =
  'added' | 'removed' | 'changed' | 'unchanged'

export interface ProposalExerciseChange {
  kind: ProposalExerciseChangeKind
  /** Nome como aparece na proposta (ou na atual, se removido). */
  name: string
  /** Prescrição formatada da proposta (ou da atual, se removido). */
  prescription: string
  /** Prescrição formatada anterior, só quando mudou. */
  previousPrescription?: string
  /** Detalhes legíveis do que mudou (descanso, RIR, alternativas…). */
  details: string[]
}

export type ProposalWorkoutChangeKind =
  'added' | 'removed' | 'changed' | 'unchanged'

export interface ProposalWorkoutChange {
  kind: ProposalWorkoutChangeKind
  code: string
  name: string
  previousName?: string
  focus?: string | null
  previousFocus?: string | null
  exercises: ProposalExerciseChange[]
  /** Mesmos exercícios, ordem diferente. */
  orderChanged: boolean
}

export interface ProposalDiff {
  /** Mudanças de nome/objetivo/notas da ficha, em texto. */
  planChanges: string[]
  workouts: ProposalWorkoutChange[]
  /** Resumo curto, ex.: "1 divisão nova · 2 exercícios alterados". */
  summary: string
  hasChanges: boolean
}

function normalize(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
}

function clean(value: string | null | undefined): string | null {
  const trimmed = value?.trim()
  return trimmed ? trimmed : null
}

export function formatProposalExercise(exercise: PlanImportExercise): string {
  const prescription = {
    targetSets: exercise.sets,
    targetRepsMin: exercise.repsMin ?? null,
    targetRepsMax: exercise.repsMax ?? null,
    targetDurationSeconds: exercise.durationSeconds ?? null,
    restSeconds: exercise.restSeconds ?? null,
    targetRir: exercise.targetRir ?? null,
  }
  const base = formatPrescription(prescription)
  const details = formatPrescriptionDetails(prescription)
  return details ? `${base} · ${details}` : base
}

function sameAlternatives(a: string[], b: string[]): boolean {
  const left = a.map(normalize)
  const right = b.map(normalize)
  return (
    left.length === right.length &&
    left.every((value, index) => value === right[index])
  )
}

function exerciseDetails(
  previous: PlanImportExercise,
  next: PlanImportExercise,
): string[] {
  const details: string[] = []
  if (!sameAlternatives(previous.alternatives, next.alternatives)) {
    details.push(
      next.alternatives.length > 0
        ? `alternativas: ${next.alternatives.join(', ')}`
        : 'alternativas removidas',
    )
  }
  const previousGroup = clean(previous.groupKey)
  const nextGroup = clean(next.groupKey)
  if (normalize(previousGroup ?? '') !== normalize(nextGroup ?? '')) {
    details.push(nextGroup ? 'entrou em supersérie' : 'saiu da supersérie')
  }
  if (clean(previous.notes) !== clean(next.notes)) {
    details.push(
      clean(next.notes)
        ? `observação: ${clean(next.notes)}`
        : 'observação removida',
    )
  }
  return details
}

function exerciseChanged(
  previous: PlanImportExercise,
  next: PlanImportExercise,
): boolean {
  return (
    formatProposalExercise(previous) !== formatProposalExercise(next) ||
    exerciseDetails(previous, next).length > 0
  )
}

function diffExercises(
  previous: PlanImportExercise[],
  next: PlanImportExercise[],
): { exercises: ProposalExerciseChange[]; orderChanged: boolean } {
  const previousByName = new Map<string, PlanImportExercise[]>()
  for (const exercise of previous) {
    const key = normalize(exercise.exercise)
    previousByName.set(key, [...(previousByName.get(key) ?? []), exercise])
  }

  const matchedPrevious = new Set<PlanImportExercise>()
  const exercises: ProposalExerciseChange[] = []
  const matchedOrder: number[] = []

  for (const exercise of next) {
    const candidates = previousByName.get(normalize(exercise.exercise)) ?? []
    const match = candidates.find(
      (candidate) => !matchedPrevious.has(candidate),
    )
    if (!match) {
      exercises.push({
        kind: 'added',
        name: exercise.exercise,
        prescription: formatProposalExercise(exercise),
        details: [],
      })
      continue
    }
    matchedPrevious.add(match)
    matchedOrder.push(previous.indexOf(match))
    if (exerciseChanged(match, exercise)) {
      const previousPrescription = formatProposalExercise(match)
      const prescription = formatProposalExercise(exercise)
      exercises.push({
        kind: 'changed',
        name: exercise.exercise,
        prescription,
        previousPrescription:
          previousPrescription === prescription
            ? undefined
            : previousPrescription,
        details: exerciseDetails(match, exercise),
      })
    } else {
      exercises.push({
        kind: 'unchanged',
        name: exercise.exercise,
        prescription: formatProposalExercise(exercise),
        details: [],
      })
    }
  }

  for (const exercise of previous) {
    if (!matchedPrevious.has(exercise)) {
      exercises.push({
        kind: 'removed',
        name: exercise.exercise,
        prescription: formatProposalExercise(exercise),
        details: [],
      })
    }
  }

  const orderChanged = matchedOrder.some(
    (position, index) => index > 0 && position < matchedOrder[index - 1],
  )
  return { exercises, orderChanged }
}

function wholeWorkout(
  workout: PlanImportWorkout,
  kind: 'added' | 'removed',
): ProposalWorkoutChange {
  return {
    kind,
    code: workout.code,
    name: workout.name,
    focus: clean(workout.focus),
    exercises: workout.exercises.map((exercise) => ({
      kind,
      name: exercise.exercise,
      prescription: formatProposalExercise(exercise),
      details: [],
    })),
    orderChanged: false,
  }
}

function diffWorkout(
  previous: PlanImportWorkout,
  next: PlanImportWorkout,
): ProposalWorkoutChange {
  const { exercises, orderChanged } = diffExercises(
    previous.exercises,
    next.exercises,
  )
  const nameChanged = normalize(previous.name) !== normalize(next.name)
  const focusChanged = clean(previous.focus) !== clean(next.focus)
  const notesChanged = clean(previous.notes) !== clean(next.notes)
  const exercisesChanged = exercises.some(
    (exercise) => exercise.kind !== 'unchanged',
  )
  return {
    kind:
      nameChanged ||
      focusChanged ||
      notesChanged ||
      exercisesChanged ||
      orderChanged
        ? 'changed'
        : 'unchanged',
    code: next.code,
    name: next.name,
    previousName: nameChanged ? previous.name : undefined,
    focus: clean(next.focus),
    previousFocus: focusChanged ? clean(previous.focus) : undefined,
    exercises,
    orderChanged,
  }
}

function countLabel(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`
}

export function diffProposal(
  current: PlanImport,
  proposed: PlanImport,
): ProposalDiff {
  const planChanges: string[] = []
  if (normalize(current.name) !== normalize(proposed.name)) {
    planChanges.push(`Nome: “${current.name}” → “${proposed.name}”`)
  }
  if (clean(current.goal) !== clean(proposed.goal)) {
    planChanges.push(
      clean(proposed.goal)
        ? `Objetivo: ${clean(proposed.goal)}`
        : 'Objetivo removido',
    )
  }
  if (clean(current.notes) !== clean(proposed.notes)) {
    planChanges.push(
      clean(proposed.notes)
        ? `Notas da ficha: ${clean(proposed.notes)}`
        : 'Notas da ficha removidas',
    )
  }

  const currentByCode = new Map(
    current.workouts.map((workout) => [normalize(workout.code), workout]),
  )
  const matchedCodes = new Set<string>()
  const workouts: ProposalWorkoutChange[] = []

  for (const workout of proposed.workouts) {
    const key = normalize(workout.code)
    const previous = currentByCode.get(key)
    if (!previous || matchedCodes.has(key)) {
      workouts.push(wholeWorkout(workout, 'added'))
      continue
    }
    matchedCodes.add(key)
    workouts.push(diffWorkout(previous, workout))
  }
  for (const workout of current.workouts) {
    if (!matchedCodes.has(normalize(workout.code))) {
      workouts.push(wholeWorkout(workout, 'removed'))
    }
  }

  const addedWorkouts = workouts.filter((w) => w.kind === 'added').length
  const removedWorkouts = workouts.filter((w) => w.kind === 'removed').length
  const changedExercises = workouts
    .filter((w) => w.kind === 'changed')
    .flatMap((w) => w.exercises)
  const added = changedExercises.filter((e) => e.kind === 'added').length
  const removed = changedExercises.filter((e) => e.kind === 'removed').length
  const changed = changedExercises.filter((e) => e.kind === 'changed').length
  const orderOnly = workouts.some(
    (w) =>
      w.orderChanged &&
      w.exercises.every((e) => e.kind === 'unchanged') &&
      !w.previousName &&
      w.previousFocus === undefined,
  )

  const parts: string[] = []
  if (planChanges.length > 0) parts.push('dados da ficha alterados')
  if (addedWorkouts > 0)
    parts.push(countLabel(addedWorkouts, 'divisão nova', 'divisões novas'))
  if (removedWorkouts > 0)
    parts.push(
      countLabel(removedWorkouts, 'divisão removida', 'divisões removidas'),
    )
  if (added > 0)
    parts.push(countLabel(added, 'exercício novo', 'exercícios novos'))
  if (removed > 0)
    parts.push(
      countLabel(removed, 'exercício removido', 'exercícios removidos'),
    )
  if (changed > 0)
    parts.push(
      countLabel(changed, 'exercício alterado', 'exercícios alterados'),
    )
  if (orderOnly) parts.push('ordem dos exercícios alterada')

  const hasChanges = parts.length > 0
  return {
    planChanges,
    workouts,
    summary: hasChanges
      ? parts.join(' · ')
      : 'Sem diferenças para a versão atual.',
    hasChanges,
  }
}
