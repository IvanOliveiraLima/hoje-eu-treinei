import { describe, expect, it } from 'vitest'
import { planImportSchema, type PlanImport } from '../../domain/plan-import'
import { diffProposal } from './proposal-diff'

function plan(raw: unknown): PlanImport {
  return planImportSchema.parse(raw)
}

const current = plan({
  formatVersion: 1,
  name: 'Hipertrofia',
  goal: 'Ganhar massa',
  workouts: [
    {
      code: 'A',
      name: 'Superiores',
      focus: 'Peito e costas',
      exercises: [
        {
          exercise: 'Supino reto',
          sets: 4,
          repsMin: 8,
          repsMax: 12,
          restSeconds: 90,
          alternatives: ['Supino com halteres'],
        },
        { exercise: 'Remada curvada', sets: 4, repsMin: 10, repsMax: 10 },
        { exercise: 'Rosca direta', sets: 3, repsMin: 12, repsMax: 15 },
      ],
    },
    {
      code: 'B',
      name: 'Inferiores',
      exercises: [
        { exercise: 'Agachamento', sets: 4, repsMin: 8, repsMax: 10 },
      ],
    },
  ],
})

describe('diffProposal', () => {
  it('proposta idêntica não tem mudanças', () => {
    const diff = diffProposal(current, current)
    expect(diff.hasChanges).toBe(false)
    expect(diff.summary).toContain('Sem diferenças')
    expect(diff.workouts.every((w) => w.kind === 'unchanged')).toBe(true)
  })

  it('detecta exercício novo, removido e prescrição alterada', () => {
    const proposed = plan({
      formatVersion: 1,
      name: 'Hipertrofia',
      goal: 'Ganhar massa',
      workouts: [
        {
          code: 'A',
          name: 'Superiores',
          focus: 'Peito e costas',
          exercises: [
            {
              exercise: 'Supino reto',
              sets: 5,
              repsMin: 6,
              repsMax: 10,
              restSeconds: 120,
              alternatives: ['Supino com halteres'],
            },
            {
              exercise: 'Puxada alta',
              sets: 3,
              repsMin: 10,
              repsMax: 12,
            },
            { exercise: 'Rosca direta', sets: 3, repsMin: 12, repsMax: 15 },
          ],
        },
        current.workouts[1],
      ],
    })
    const diff = diffProposal(current, proposed)
    const workoutA = diff.workouts[0]
    expect(workoutA.kind).toBe('changed')
    const byName = new Map(workoutA.exercises.map((e) => [e.name, e]))
    expect(byName.get('Supino reto')?.kind).toBe('changed')
    expect(byName.get('Supino reto')?.previousPrescription).toContain('4 ×')
    expect(byName.get('Supino reto')?.prescription).toContain('5 ×')
    expect(byName.get('Puxada alta')?.kind).toBe('added')
    expect(byName.get('Remada curvada')?.kind).toBe('removed')
    expect(byName.get('Rosca direta')?.kind).toBe('unchanged')
    expect(diff.summary).toContain('1 exercício novo')
    expect(diff.summary).toContain('1 exercício removido')
    expect(diff.summary).toContain('1 exercício alterado')
  })

  it('casa exercício sem acento/caixa e detecta divisão nova e removida', () => {
    const proposed = plan({
      formatVersion: 1,
      name: 'Hipertrofia',
      goal: 'Ganhar massa',
      workouts: [
        {
          code: 'a',
          name: 'Superiores',
          focus: 'Peito e costas',
          exercises: [
            {
              exercise: 'SUPINO RETO',
              sets: 4,
              repsMin: 8,
              repsMax: 12,
              restSeconds: 90,
              alternatives: ['Supino com halteres'],
            },
            { exercise: 'Remada curvada', sets: 4, repsMin: 10, repsMax: 10 },
            { exercise: 'Rosca direta', sets: 3, repsMin: 12, repsMax: 15 },
          ],
        },
        {
          code: 'C',
          name: 'Braços',
          exercises: [
            { exercise: 'Tríceps corda', sets: 3, repsMin: 12, repsMax: 15 },
          ],
        },
      ],
    })
    const diff = diffProposal(current, proposed)
    expect(diff.workouts[0].kind).toBe('unchanged')
    expect(diff.workouts[1]).toMatchObject({ kind: 'added', code: 'C' })
    expect(diff.workouts[1].exercises[0].kind).toBe('added')
    expect(diff.workouts[2]).toMatchObject({ kind: 'removed', code: 'B' })
    expect(diff.summary).toContain('1 divisão nova')
    expect(diff.summary).toContain('1 divisão removida')
  })

  it('mudança só de alternativas/supersérie/observação conta como alterado', () => {
    const proposed = plan({
      formatVersion: 1,
      name: 'Hipertrofia',
      goal: 'Ganhar massa',
      workouts: [
        {
          code: 'A',
          name: 'Superiores',
          focus: 'Peito e costas',
          exercises: [
            {
              exercise: 'Supino reto',
              sets: 4,
              repsMin: 8,
              repsMax: 12,
              restSeconds: 90,
              alternatives: [],
              notes: 'Pausar no peito',
            },
            {
              exercise: 'Remada curvada',
              sets: 4,
              repsMin: 10,
              repsMax: 10,
              groupKey: 'super1',
            },
            { exercise: 'Rosca direta', sets: 3, repsMin: 12, repsMax: 15 },
          ],
        },
        current.workouts[1],
      ],
    })
    const diff = diffProposal(current, proposed)
    const byName = new Map(diff.workouts[0].exercises.map((e) => [e.name, e]))
    expect(byName.get('Supino reto')?.kind).toBe('changed')
    expect(byName.get('Supino reto')?.previousPrescription).toBeUndefined()
    expect(byName.get('Supino reto')?.details.join(' ')).toContain(
      'alternativas removidas',
    )
    expect(byName.get('Remada curvada')?.details).toContain(
      'entrou em supersérie',
    )
  })

  it('reordenar sem mudar prescrição é ordem alterada, não remoção', () => {
    const proposed = plan({
      formatVersion: 1,
      name: 'Hipertrofia',
      goal: 'Ganhar massa',
      workouts: [
        {
          code: 'A',
          name: 'Superiores',
          focus: 'Peito e costas',
          exercises: [
            { exercise: 'Rosca direta', sets: 3, repsMin: 12, repsMax: 15 },
            {
              exercise: 'Supino reto',
              sets: 4,
              repsMin: 8,
              repsMax: 12,
              restSeconds: 90,
              alternatives: ['Supino com halteres'],
            },
            { exercise: 'Remada curvada', sets: 4, repsMin: 10, repsMax: 10 },
          ],
        },
        current.workouts[1],
      ],
    })
    const diff = diffProposal(current, proposed)
    expect(diff.workouts[0].orderChanged).toBe(true)
    expect(
      diff.workouts[0].exercises.every((e) => e.kind === 'unchanged'),
    ).toBe(true)
    expect(diff.summary).toContain('ordem dos exercícios alterada')
  })

  it('nome e objetivo da ficha entram nas mudanças do plano', () => {
    const proposed = plan({
      formatVersion: 1,
      name: 'Hipertrofia v2',
      goal: null,
      workouts: current.workouts,
    })
    const diff = diffProposal(current, proposed)
    expect(diff.planChanges.join(' ')).toContain('Hipertrofia v2')
    expect(diff.planChanges.join(' ')).toContain('Objetivo removido')
    expect(diff.hasChanges).toBe(true)
  })
})
