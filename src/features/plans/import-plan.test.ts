import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { planImportSchema } from '../../domain/plan-import'
import { examplePlan } from './example-plan'
import { parsePlanImportText, summarizePlanImport } from './import-plan'
import { formatPrescription, formatPrescriptionDetails } from './plans-format'

describe('parsePlanImportText', () => {
  it('aceita o exemplo e resume a prévia', () => {
    const result = parsePlanImportText(JSON.stringify(examplePlan))
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.summary).toMatchObject({
        name: 'Upper / Lower exemplo',
        workoutCount: 2,
        exerciseCount: 8,
        totalSets: 21,
      })
      expect(result.summary.workouts.map((w) => w.code)).toEqual(['A', 'B'])
    }
  })

  it('rejeita texto vazio e JSON quebrado com mensagem amigável', () => {
    expect(parsePlanImportText('   ')).toMatchObject({ ok: false })
    const broken = parsePlanImportText('{ "formatVersion": 1,')
    expect(broken.ok).toBe(false)
    if (!broken.ok) expect(broken.errors[0]).toContain('JSON válido')
  })

  it('aponta o caminho legível do erro de validação', () => {
    const payload = structuredClone(examplePlan) as unknown as {
      workouts: { exercises: Record<string, unknown>[] }[]
    }
    payload.workouts[0].exercises[1].sets = 0
    const result = parsePlanImportText(JSON.stringify(payload))
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.errors.join('\n')).toContain(
        'Treino 1 › exercício 2 › séries',
      )
    }
  })

  it('rejeita códigos de treino repetidos', () => {
    const payload = structuredClone(examplePlan)
    payload.workouts[1].code = 'a'
    const result = parsePlanImportText(JSON.stringify(payload))
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.errors[0]).toContain('repetidos')
  })
})

describe('examplePlan', () => {
  it('é válido no schema e idêntico ao docs/examples/plano-exemplo.json', () => {
    expect(planImportSchema.safeParse(examplePlan).success).toBe(true)
    const fromDocs: unknown = JSON.parse(
      readFileSync('docs/examples/plano-exemplo.json', 'utf8'),
    )
    expect(fromDocs).toEqual(JSON.parse(JSON.stringify(examplePlan)))
  })

  it('summarizePlanImport conta treinos, exercícios e séries', () => {
    expect(summarizePlanImport(examplePlan).totalSets).toBe(21)
  })
})

describe('formatPrescription', () => {
  const base = {
    targetSets: 3,
    targetRepsMin: 6,
    targetRepsMax: 10,
    targetDurationSeconds: null,
    restSeconds: 120,
    targetRir: 2,
  }

  it('formata faixa de reps, tempo e detalhes', () => {
    expect(formatPrescription(base)).toBe('3 × 6–10 reps')
    expect(
      formatPrescription({
        ...base,
        targetSets: 2,
        targetRepsMin: null,
        targetRepsMax: null,
        targetDurationSeconds: 45,
      }),
    ).toBe('2 × 45s')
    expect(formatPrescriptionDetails(base)).toBe('descanso 2 min · RIR 2')
    expect(
      formatPrescriptionDetails({ ...base, restSeconds: 90, targetRir: null }),
    ).toBe('descanso 90s')
  })
})
