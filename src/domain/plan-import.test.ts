import { describe, expect, it } from 'vitest'
import { planImportSchema } from './plan-import'

const validPayload = {
  formatVersion: 1,
  name: 'Ficha exemplo',
  goal: 'Hipertrofia',
  workouts: [
    {
      code: 'A',
      name: 'Superior',
      exercises: [
        {
          exercise: 'Supino reto com barra',
          sets: 3,
          repsMin: 6,
          repsMax: 10,
          restSeconds: 120,
          targetRir: 2,
        },
        {
          exercise: 'Prancha',
          sets: 2,
          durationSeconds: 45,
        },
      ],
    },
  ],
}

describe('planImportSchema', () => {
  it('aceita uma ficha válida e aplica os padrões', () => {
    const result = planImportSchema.safeParse(validPayload)
    expect(result.success).toBe(true)
    if (result.success) {
      const first = result.data.workouts[0].exercises[0]
      expect(first.alternatives).toEqual([])
      expect(first.groupKey).toBeNull()
    }
  })

  it('rejeita exercício sem reps nem duração', () => {
    const payload = structuredClone(validPayload)
    const exercise = payload.workouts[0].exercises[0] as Record<string, unknown>
    delete exercise.repsMin
    delete exercise.repsMax
    expect(planImportSchema.safeParse(payload).success).toBe(false)
  })

  it('rejeita repsMax menor que repsMin', () => {
    const payload = structuredClone(validPayload)
    payload.workouts[0].exercises[0].repsMax = 4
    expect(planImportSchema.safeParse(payload).success).toBe(false)
  })

  it('rejeita ficha sem treinos e versão de formato desconhecida', () => {
    expect(
      planImportSchema.safeParse({ ...validPayload, workouts: [] }).success,
    ).toBe(false)
    expect(
      planImportSchema.safeParse({ ...validPayload, formatVersion: 2 }).success,
    ).toBe(false)
  })
})
