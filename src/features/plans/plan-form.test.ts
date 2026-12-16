import { describe, expect, it } from 'vitest'
import type { PlanDetail } from './plans-api'
import {
  computeGroupKeys,
  defaultExercise,
  emptyPlanForm,
  formToPlanImport,
  nextWorkoutCode,
  parseAlternatives,
  planDetailToForm,
  type PlanFormValues,
} from './plan-form'

function validForm(): PlanFormValues {
  const form = emptyPlanForm()
  form.name = 'Hipertrofia A/B'
  form.goal = 'Ganhar massa'
  form.workouts[0].name = 'Superior'
  form.workouts[0].focus = 'Peito e costas'
  form.workouts[0].exercises[0].exercise = 'Supino reto com barra'
  form.workouts[0].exercises[0].alternativesText =
    'Supino com halteres, Supino no Smith, Supino com halteres'
  form.workouts[0].exercises[0].targetRir = '2'
  return form
}

describe('formToPlanImport', () => {
  it('converte o formulário no payload da importação', () => {
    const result = formToPlanImport(validForm())
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.data.formatVersion).toBe(1)
    expect(result.data.name).toBe('Hipertrofia A/B')
    expect(result.data.goal).toBe('Ganhar massa')
    const exercise = result.data.workouts[0].exercises[0]
    expect(exercise.sets).toBe(3)
    expect(exercise.repsMin).toBe(8)
    expect(exercise.repsMax).toBe(12)
    expect(exercise.restSeconds).toBe(90)
    expect(exercise.targetRir).toBe(2)
    expect(exercise.alternatives).toEqual([
      'Supino com halteres',
      'Supino no Smith',
    ])
    expect(exercise.groupKey).toBeNull()
  })

  it('aceita exercício por tempo e RIR com vírgula', () => {
    const form = validForm()
    const exercise = form.workouts[0].exercises[0]
    exercise.mode = 'duration'
    exercise.durationSeconds = '45'
    exercise.targetRir = '1,5'
    const result = formToPlanImport(form)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const converted = result.data.workouts[0].exercises[0]
    expect(converted.durationSeconds).toBe(45)
    expect(converted.repsMin).toBeNull()
    expect(converted.targetRir).toBe(1.5)
  })

  it('aponta erros por campo sem perder o restante', () => {
    const form = validForm()
    form.name = ' '
    form.workouts[0].exercises[0].exercise = ''
    form.workouts[0].exercises[0].sets = '0'
    form.workouts[0].exercises[0].repsMin = '12'
    form.workouts[0].exercises[0].repsMax = '8'
    const result = formToPlanImport(form)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.errors.name).toBeTruthy()
    expect(result.errors['workouts.0.exercises.0.exercise']).toBeTruthy()
    expect(result.errors['workouts.0.exercises.0.sets']).toBeTruthy()
    expect(result.errors['workouts.0.exercises.0.repsMax']).toContain(
      'maiores ou iguais',
    )
  })

  it('detecta códigos de treino repetidos nos dois treinos', () => {
    const form = validForm()
    form.workouts.push({
      code: 'a',
      name: 'Inferior',
      focus: '',
      notes: '',
      exercises: [{ ...defaultExercise(), exercise: 'Agachamento livre' }],
    })
    const result = formToPlanImport(form)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.errors['workouts.0.code']).toContain('repetido')
    expect(result.errors['workouts.1.code']).toContain('repetido')
  })

  it('gera groupKey de supersérie para exercícios seguidos', () => {
    const form = validForm()
    form.workouts[0].exercises.push(
      {
        ...defaultExercise(),
        exercise: 'Rosca direta',
        supersetWithPrevious: true,
      },
      {
        ...defaultExercise(),
        exercise: 'Tríceps na polia',
        supersetWithPrevious: true,
      },
      { ...defaultExercise(), exercise: 'Elevação lateral' },
    )
    const result = formToPlanImport(form)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const keys = result.data.workouts[0].exercises.map((e) => e.groupKey)
    expect(keys[0]).not.toBeNull()
    expect(keys[0]).toBe(keys[1])
    expect(keys[1]).toBe(keys[2])
    expect(keys[3]).toBeNull()
  })
})

describe('computeGroupKeys', () => {
  it('ignora supersérie marcada no primeiro exercício', () => {
    expect(
      computeGroupKeys([
        { supersetWithPrevious: true },
        { supersetWithPrevious: false },
      ]),
    ).toEqual([null, null])
  })

  it('separa grupos distintos', () => {
    const keys = computeGroupKeys([
      { supersetWithPrevious: false },
      { supersetWithPrevious: true },
      { supersetWithPrevious: false },
      { supersetWithPrevious: true },
    ])
    expect(keys[0]).toBe(keys[1])
    expect(keys[2]).toBe(keys[3])
    expect(keys[0]).not.toBe(keys[2])
  })
})

describe('parseAlternatives', () => {
  it('remove vazios, repetidos e o próprio exercício', () => {
    expect(
      parseAlternatives(
        ' Leg press ,, leg PRESS, Agachamento livre ',
        'Agachamento livre',
      ),
    ).toEqual(['Leg press'])
  })
})

describe('nextWorkoutCode', () => {
  it('devolve a próxima letra livre', () => {
    expect(nextWorkoutCode([])).toBe('A')
    expect(nextWorkoutCode(['A', 'C'])).toBe('B')
    expect(nextWorkoutCode(['a', 'B'])).toBe('C')
  })
})

describe('planDetailToForm', () => {
  it('pré-preenche a edição e faz round-trip da prescrição', () => {
    const detail: PlanDetail = {
      id: 'plan-1',
      name: 'Ficha atual',
      goal: 'Força',
      status: 'active',
      currentVersionNumber: 2,
      versionNotes: 'Readaptação',
      createdAt: '2026-12-16T12:00:00Z',
      workouts: [
        {
          id: 'workout-1',
          code: 'A',
          name: 'Superior',
          focus: null,
          notes: null,
          exercises: [
            {
              id: 'ex-1',
              exerciseName: 'Supino reto com barra',
              isUnilateral: false,
              position: 0,
              groupKey: 'super-1',
              targetSets: 4,
              targetRepsMin: 6,
              targetRepsMax: 8,
              targetDurationSeconds: null,
              restSeconds: 120,
              targetRir: 1.5,
              notes: null,
              alternatives: ['Supino com halteres'],
            },
            {
              id: 'ex-2',
              exerciseName: 'Prancha',
              isUnilateral: false,
              position: 1,
              groupKey: 'super-1',
              targetSets: 3,
              targetRepsMin: null,
              targetRepsMax: null,
              targetDurationSeconds: 40,
              restSeconds: 60,
              targetRir: null,
              notes: 'Quadril alinhado',
              alternatives: [],
            },
          ],
        },
      ],
    }

    const form = planDetailToForm(detail)
    expect(form.notes).toBe('Readaptação')
    expect(form.workouts[0].exercises[0].targetRir).toBe('1,5')
    expect(form.workouts[0].exercises[1].mode).toBe('duration')
    expect(form.workouts[0].exercises[1].supersetWithPrevious).toBe(true)

    const result = formToPlanImport(form)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const [first, second] = result.data.workouts[0].exercises
    expect(first.groupKey).toBe(second.groupKey)
    expect(first.alternatives).toEqual(['Supino com halteres'])
    expect(second.durationSeconds).toBe(40)
    expect(second.notes).toBe('Quadril alinhado')
  })
})
