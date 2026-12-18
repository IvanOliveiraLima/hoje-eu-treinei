import { describe, expect, it } from 'vitest'
import { planImportSchema } from '../../domain/plan-import'
import {
  buildPlanImportExport,
  planExportFileName,
  slugifyPlanName,
  type PlanExportSource,
} from './plan-export'

/**
 * Ficha de exemplo com tudo que precisa sobreviver à ida e volta:
 * alternativas, supersérie (groupKey), exercício por tempo, RIR com
 * decimal, notas em todos os níveis e exercícios fora de ordem.
 */
const plan: PlanExportSource = {
  name: 'Hipertrofia A/B — readaptação',
  goal: 'Ganhar massa muscular',
  versionNotes: 'Semanas 1–2 com menos séries.',
  workouts: [
    {
      code: 'A',
      name: 'Superiores',
      focus: 'Peito, costas e braços',
      notes: null,
      exercises: [
        {
          exerciseName: 'Rosca direta',
          position: 2,
          groupKey: 'bracos',
          targetSets: 2,
          targetRepsMin: 10,
          targetRepsMax: 15,
          targetDurationSeconds: null,
          restSeconds: 60,
          targetRir: 1.5,
          notes: 'Sem balançar o tronco',
          alternatives: ['Rosca no cabo'],
        },
        {
          exerciseName: 'Supino com halteres',
          position: 0,
          groupKey: null,
          targetSets: 3,
          targetRepsMin: 8,
          targetRepsMax: 12,
          targetDurationSeconds: null,
          restSeconds: 90,
          targetRir: 2,
          notes: null,
          alternatives: ['Supino com barra', 'Supino na máquina'],
        },
        {
          exerciseName: 'Tríceps na polia',
          position: 1,
          groupKey: 'bracos',
          targetSets: 2,
          targetRepsMin: 10,
          targetRepsMax: 15,
          targetDurationSeconds: null,
          restSeconds: null,
          targetRir: null,
          notes: null,
          alternatives: [],
        },
      ],
    },
    {
      code: 'B',
      name: 'Inferiores',
      focus: null,
      notes: 'Caprichar no aquecimento',
      exercises: [
        {
          exerciseName: 'Prancha',
          position: 0,
          groupKey: null,
          targetSets: 3,
          targetRepsMin: null,
          targetRepsMax: null,
          targetDurationSeconds: 45,
          restSeconds: 60,
          targetRir: null,
          notes: null,
          alternatives: [],
        },
      ],
    },
  ],
}

describe('buildPlanImportExport', () => {
  it('gera JSON que passa no schema de importação (ida e volta)', () => {
    const exported = buildPlanImportExport(plan)
    const roundTripped = planImportSchema.parse(
      JSON.parse(JSON.stringify(exported)),
    )
    expect(roundTripped).toEqual(exported)
  })

  it('preserva nome, objetivo, notas, divisões e prescrições', () => {
    const exported = buildPlanImportExport(plan)
    expect(exported.formatVersion).toBe(1)
    expect(exported.name).toBe('Hipertrofia A/B — readaptação')
    expect(exported.goal).toBe('Ganhar massa muscular')
    expect(exported.notes).toBe('Semanas 1–2 com menos séries.')
    expect(exported.workouts.map((w) => w.code)).toEqual(['A', 'B'])
    expect(exported.workouts[0]).toMatchObject({
      name: 'Superiores',
      focus: 'Peito, costas e braços',
      notes: null,
    })
    expect(exported.workouts[1].notes).toBe('Caprichar no aquecimento')
  })

  it('ordena exercícios pela posição e preserva alternativas e supersérie', () => {
    const [a] = buildPlanImportExport(plan).workouts
    expect(a.exercises.map((e) => e.exercise)).toEqual([
      'Supino com halteres',
      'Tríceps na polia',
      'Rosca direta',
    ])
    expect(a.exercises[0].alternatives).toEqual([
      'Supino com barra',
      'Supino na máquina',
    ])
    // Supersérie: mesmo groupKey nos dois exercícios seguidos.
    expect(a.exercises[1].groupKey).toBe('bracos')
    expect(a.exercises[2].groupKey).toBe('bracos')
    expect(a.exercises[0].groupKey).toBeNull()
  })

  it('preserva tempo, descanso e RIR com decimal', () => {
    const exported = buildPlanImportExport(plan)
    expect(exported.workouts[1].exercises[0]).toMatchObject({
      exercise: 'Prancha',
      sets: 3,
      repsMin: null,
      durationSeconds: 45,
      restSeconds: 60,
    })
    expect(exported.workouts[0].exercises[2]).toMatchObject({
      targetRir: 1.5,
      notes: 'Sem balançar o tronco',
    })
  })

  it('texto opcional vazio vira null', () => {
    const exported = buildPlanImportExport({
      name: '  Ficha  ',
      goal: '   ',
      versionNotes: '',
      workouts: [
        {
          code: 'A',
          name: 'Treino A',
          focus: '',
          notes: null,
          exercises: [
            {
              exerciseName: 'Agachamento',
              position: 0,
              groupKey: ' ',
              targetSets: 3,
              targetRepsMin: 8,
              targetRepsMax: null,
              targetDurationSeconds: null,
              restSeconds: null,
              targetRir: null,
              notes: ' ',
              alternatives: ['  ', 'Leg press'],
            },
          ],
        },
      ],
    })
    expect(exported.name).toBe('Ficha')
    expect(exported.goal).toBeNull()
    expect(exported.notes).toBeNull()
    expect(exported.workouts[0].focus).toBeNull()
    expect(exported.workouts[0].exercises[0]).toMatchObject({
      groupKey: null,
      notes: null,
      alternatives: ['Leg press'],
    })
    expect(() => planImportSchema.parse(exported)).not.toThrow()
  })
})

describe('nome do arquivo da ficha', () => {
  it('slug sem acento nem símbolo, com data', () => {
    expect(slugifyPlanName('Hipertrofia A/B — readaptação!')).toBe(
      'hipertrofia-a-b-readaptacao',
    )
    expect(planExportFileName('Hipertrofia A/B', '2026-12-18')).toBe(
      'hoje-eu-treinei-ficha-hipertrofia-a-b-2026-12-18.json',
    )
  })

  it('nome só de símbolos cai para "ficha"', () => {
    expect(slugifyPlanName('💪💪')).toBe('ficha')
    expect(planExportFileName('💪', '2026-12-18')).toBe(
      'hoje-eu-treinei-ficha-ficha-2026-12-18.json',
    )
  })
})
