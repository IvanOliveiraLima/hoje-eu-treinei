import { planImportSchema, type PlanImport } from '../../domain/plan-import'
import type { PlanDetail } from './plans-api'

/**
 * Estado do formulário manual de ficha (criar/editar) e conversão para
 * o mesmo payload da importação JSON (formatVersion 1). Campos
 * numéricos ficam como texto no formulário para permitir vazio e
 * digitação parcial sem brigar com o usuário; a conversão valida tudo
 * e devolve erros por caminho (ex.: "workouts.0.exercises.1.sets"),
 * que a tela mostra junto de cada campo.
 */

export type PrescriptionMode = 'reps' | 'duration'

export interface PlanFormExercise {
  exercise: string
  /** Alternativas separadas por vírgula, como digitado. */
  alternativesText: string
  /** Supersérie: agrupar com o exercício anterior. */
  supersetWithPrevious: boolean
  mode: PrescriptionMode
  sets: string
  repsMin: string
  repsMax: string
  durationSeconds: string
  restSeconds: string
  targetRir: string
  notes: string
}

export interface PlanFormWorkout {
  code: string
  name: string
  focus: string
  notes: string
  exercises: PlanFormExercise[]
}

export interface PlanFormValues {
  name: string
  goal: string
  notes: string
  workouts: PlanFormWorkout[]
}

export function defaultExercise(): PlanFormExercise {
  return {
    exercise: '',
    alternativesText: '',
    supersetWithPrevious: false,
    mode: 'reps',
    sets: '3',
    repsMin: '8',
    repsMax: '12',
    durationSeconds: '',
    restSeconds: '90',
    targetRir: '',
    notes: '',
  }
}

export function defaultWorkout(code: string): PlanFormWorkout {
  return {
    code,
    name: '',
    focus: '',
    notes: '',
    exercises: [defaultExercise()],
  }
}

export function emptyPlanForm(): PlanFormValues {
  return { name: '', goal: '', notes: '', workouts: [defaultWorkout('A')] }
}

/** Próxima letra livre para código de treino (A, B, C...). */
export function nextWorkoutCode(existingCodes: string[]): string {
  const used = new Set(existingCodes.map((code) => code.trim().toUpperCase()))
  for (let i = 0; i < 26; i++) {
    const letter = String.fromCharCode(65 + i)
    if (!used.has(letter)) return letter
  }
  let suffix = 2
  while (used.has(`A${suffix}`)) suffix++
  return `A${suffix}`
}

/** "Smith, Leg press , Smith" -> ["Smith", "Leg press"] (sem repetir). */
export function parseAlternatives(text: string, exerciseName = ''): string[] {
  const seen = new Set<string>()
  const ownName = exerciseName.trim().toLowerCase()
  const result: string[] = []
  for (const part of text.split(',')) {
    const name = part.trim()
    const key = name.toLowerCase()
    if (!name || key === ownName || seen.has(key)) continue
    seen.add(key)
    result.push(name)
  }
  return result
}

/**
 * groupKey de cada exercício a partir do "supersérie com o anterior":
 * exercícios seguidos marcados formam um grupo só, com a mesma chave.
 * O primeiro exercício nunca entra em grupo (não tem anterior).
 */
export function computeGroupKeys(
  exercises: Pick<PlanFormExercise, 'supersetWithPrevious'>[],
): (string | null)[] {
  const keys: (string | null)[] = exercises.map(() => null)
  let groupStart: number | null = null
  for (let i = 1; i < exercises.length; i++) {
    if (!exercises[i].supersetWithPrevious) {
      groupStart = null
      continue
    }
    if (groupStart === null) groupStart = i - 1
    const key = `super-${groupStart + 1}`
    keys[groupStart] = key
    keys[i] = key
  }
  return keys
}

function numberToField(value: number | null): string {
  return value === null ? '' : String(value).replace('.', ',')
}

/** Pré-preenche o formulário com a versão atual da ficha (edição). */
export function planDetailToForm(plan: PlanDetail): PlanFormValues {
  return {
    name: plan.name,
    goal: plan.goal ?? '',
    notes: plan.versionNotes ?? '',
    workouts:
      plan.workouts.length > 0
        ? plan.workouts.map((workout) => ({
            code: workout.code,
            name: workout.name,
            focus: workout.focus ?? '',
            notes: workout.notes ?? '',
            exercises: workout.exercises.map((exercise, index) => ({
              exercise: exercise.exerciseName,
              alternativesText: exercise.alternatives.join(', '),
              supersetWithPrevious:
                index > 0 &&
                exercise.groupKey !== null &&
                exercise.groupKey === workout.exercises[index - 1].groupKey,
              mode:
                exercise.targetRepsMin === null &&
                exercise.targetDurationSeconds !== null
                  ? 'duration'
                  : 'reps',
              sets: String(exercise.targetSets),
              repsMin: numberToField(exercise.targetRepsMin),
              repsMax: numberToField(exercise.targetRepsMax),
              durationSeconds: numberToField(exercise.targetDurationSeconds),
              restSeconds: numberToField(exercise.restSeconds),
              targetRir: numberToField(exercise.targetRir),
              notes: exercise.notes ?? '',
            })),
          }))
        : [defaultWorkout('A')],
  }
}

export type PlanFormConversion =
  { ok: true; data: PlanImport } | { ok: false; errors: Record<string, string> }

function parseIntegerField(
  raw: string,
  label: string,
  min: number,
  max: number,
  errors: Record<string, string>,
  path: string,
  required: boolean,
): number | null {
  const text = raw.trim()
  if (!text) {
    if (required) errors[path] = `Informe ${label}.`
    return null
  }
  const value = Number(text.replace(',', '.'))
  if (!Number.isInteger(value) || value < min || value > max) {
    errors[path] =
      min === max
        ? `${label} precisa ser ${min}.`
        : `${label} precisa ser um número inteiro entre ${min} e ${max}.`
    return null
  }
  return value
}

function parseRirField(
  raw: string,
  errors: Record<string, string>,
  path: string,
): number | null {
  const text = raw.trim()
  if (!text) return null
  const value = Number(text.replace(',', '.'))
  if (!Number.isFinite(value) || value < 0 || value > 10) {
    errors[path] = 'RIR alvo precisa ser um número entre 0 e 10.'
    return null
  }
  return value
}

function optionalText(raw: string): string | null {
  const text = raw.trim()
  return text ? text : null
}

/**
 * Converte o formulário no payload da ficha, validando campo a campo.
 * O resultado ainda passa pelo planImportSchema como garantia final do
 * contrato compartilhado com a importação.
 */
export function formToPlanImport(values: PlanFormValues): PlanFormConversion {
  const errors: Record<string, string> = {}

  if (!values.name.trim()) {
    errors.name = 'Dê um nome para a ficha.'
  } else if (values.name.trim().length > 120) {
    errors.name = 'O nome pode ter no máximo 120 caracteres.'
  }
  if (values.goal.trim().length > 200) {
    errors.goal = 'O objetivo pode ter no máximo 200 caracteres.'
  }
  if (values.notes.trim().length > 1000) {
    errors.notes = 'As observações podem ter no máximo 1000 caracteres.'
  }
  if (values.workouts.length === 0) {
    errors.workouts = 'A ficha precisa de pelo menos um treino.'
  }

  const seenCodes = new Map<string, number>()
  values.workouts.forEach((workout, workoutIndex) => {
    const code = workout.code.trim().toUpperCase()
    if (!code) {
      errors[`workouts.${workoutIndex}.code`] = 'Informe o código (ex.: A).'
    } else if (code.length > 10) {
      errors[`workouts.${workoutIndex}.code`] =
        'O código pode ter no máximo 10 caracteres.'
    } else if (seenCodes.has(code)) {
      errors[`workouts.${workoutIndex}.code`] =
        `Código "${code}" repetido: cada treino precisa de um código único.`
      const first = seenCodes.get(code) as number
      errors[`workouts.${first}.code`] =
        `Código "${code}" repetido: cada treino precisa de um código único.`
    } else {
      seenCodes.set(code, workoutIndex)
    }
  })

  const workouts = values.workouts.map((workout, workoutIndex) => {
    const workoutPath = `workouts.${workoutIndex}`
    if (!workout.name.trim()) {
      errors[`${workoutPath}.name`] = 'Dê um nome para o treino.'
    }
    if (workout.exercises.length === 0) {
      errors[`${workoutPath}.exercises`] =
        'O treino precisa de pelo menos um exercício.'
    }

    const groupKeys = computeGroupKeys(workout.exercises)
    const exercises = workout.exercises.map((exercise, exerciseIndex) => {
      const path = `${workoutPath}.exercises.${exerciseIndex}`
      if (!exercise.exercise.trim()) {
        errors[`${path}.exercise`] = 'Informe o nome do exercício.'
      }

      const sets = parseIntegerField(
        exercise.sets,
        'as séries',
        1,
        20,
        errors,
        `${path}.sets`,
        true,
      )
      const restSeconds = parseIntegerField(
        exercise.restSeconds,
        'o descanso',
        0,
        1800,
        errors,
        `${path}.restSeconds`,
        false,
      )
      const targetRir = parseRirField(
        exercise.targetRir,
        errors,
        `${path}.targetRir`,
      )

      let repsMin: number | null = null
      let repsMax: number | null = null
      let durationSeconds: number | null
      if (exercise.mode === 'duration') {
        durationSeconds = parseIntegerField(
          exercise.durationSeconds,
          'a duração em segundos',
          1,
          3600,
          errors,
          `${path}.durationSeconds`,
          true,
        )
      } else {
        repsMin = parseIntegerField(
          exercise.repsMin,
          'as reps mínimas',
          1,
          200,
          errors,
          `${path}.repsMin`,
          true,
        )
        repsMax = parseIntegerField(
          exercise.repsMax,
          'as reps máximas',
          1,
          200,
          errors,
          `${path}.repsMax`,
          false,
        )
        if (
          repsMin !== null &&
          repsMax !== null &&
          repsMax < repsMin &&
          !errors[`${path}.repsMax`]
        ) {
          errors[`${path}.repsMax`] =
            'As reps máximas precisam ser maiores ou iguais às mínimas.'
        }
        // Prescrição com reps E tempo (vinda de importação) é preservada.
        durationSeconds = parseIntegerField(
          exercise.durationSeconds,
          'a duração em segundos',
          1,
          3600,
          errors,
          `${path}.durationSeconds`,
          false,
        )
      }

      return {
        exercise: exercise.exercise.trim(),
        alternatives: parseAlternatives(
          exercise.alternativesText,
          exercise.exercise,
        ),
        groupKey: groupKeys[exerciseIndex],
        sets: sets ?? 0,
        repsMin,
        repsMax,
        durationSeconds,
        restSeconds,
        targetRir,
        notes: optionalText(exercise.notes),
      }
    })

    return {
      code: workout.code.trim().toUpperCase(),
      name: workout.name.trim(),
      focus: optionalText(workout.focus),
      notes: optionalText(workout.notes),
      exercises,
    }
  })

  if (Object.keys(errors).length > 0) return { ok: false, errors }

  const parsed = planImportSchema.safeParse({
    formatVersion: 1,
    name: values.name.trim(),
    goal: optionalText(values.goal),
    notes: optionalText(values.notes),
    workouts,
  })
  if (!parsed.success) {
    // Não deveria acontecer (a validação acima cobre o contrato), mas
    // se acontecer, devolve algo legível em vez de quebrar a tela.
    return {
      ok: false,
      errors: {
        form: 'Confira os campos da ficha: algo ficou fora do formato esperado.',
      },
    }
  }
  return { ok: true, data: parsed.data }
}
