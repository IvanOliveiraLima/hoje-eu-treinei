import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { examplePlan } from './example-plan'
import { examplePlanMarkdown } from './example-plan-markdown'
import { parsePlanMarkdown } from './plan-markdown'

describe('parsePlanMarkdown', () => {
  it('parseia o exemplo completo e resume a prévia', () => {
    const result = parsePlanMarkdown(examplePlanMarkdown)
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.summary).toMatchObject({
        name: 'Upper / Lower exemplo',
        goal: 'Hipertrofia geral',
        workoutCount: 2,
        exerciseCount: 8,
        totalSets: 21,
      })
      expect(result.data.notes).toContain('Ficha de exemplo')
      expect(result.data.workouts[0].focus).toBe('Empurrar e puxar')
    }
  })

  it('exemplo em Markdown equivale ao examplePlan em JSON', () => {
    const result = parsePlanMarkdown(examplePlanMarkdown)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const normalize = (plan: typeof examplePlan) =>
      JSON.parse(
        JSON.stringify(plan, (key, value: unknown) =>
          key === 'groupKey' && value !== null ? 'superserie' : value,
        ),
      ) as unknown
    expect(normalize(result.data)).toEqual(normalize(examplePlan))
  })

  it('examplePlanMarkdown é idêntico ao docs/examples/plano-exemplo.md', () => {
    const fromDocs = readFileSync('docs/examples/plano-exemplo.md', 'utf8')
    expect(fromDocs.trim()).toBe(examplePlanMarkdown.trim())
  })

  it('aplica defaults quando prescrição e descanso são omitidos', () => {
    const result = parsePlanMarkdown(
      ['# Ficha', '', '## A - Superiores', '- Supino reto'].join('\n'),
    )
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.data.workouts[0].exercises[0]).toMatchObject({
        exercise: 'Supino reto',
        sets: 3,
        repsMin: 8,
        repsMax: 12,
        restSeconds: 90,
        targetRir: null,
        alternatives: [],
      })
    }
  })

  it('supersérie com + agrupa com o anterior, inclusive em cadeia', () => {
    const result = parsePlanMarkdown(
      [
        '# Ficha',
        '## A - Braços',
        '- Rosca direta | 3x12',
        '+ Tríceps na corda | 3x12',
        '+ Elevação lateral | 2x15',
        '- Prancha | 2x45s',
      ].join('\n'),
    )
    expect(result.ok).toBe(true)
    if (result.ok) {
      const exercises = result.data.workouts[0].exercises
      expect(exercises[0].groupKey).not.toBeNull()
      expect(exercises[1].groupKey).toBe(exercises[0].groupKey)
      expect(exercises[2].groupKey).toBe(exercises[0].groupKey)
      expect(exercises[3].groupKey).toBeNull()
    }
  })

  it('tempo em segundos e minutos vira durationSeconds sem reps', () => {
    const result = parsePlanMarkdown(
      [
        '# Ficha',
        '## A - Core',
        '- Prancha | 3x45s | descanso 60s',
        '- Bicicleta ergométrica | 1x10min',
      ].join('\n'),
    )
    expect(result.ok).toBe(true)
    if (result.ok) {
      const [prancha, bike] = result.data.workouts[0].exercises
      expect(prancha).toMatchObject({
        durationSeconds: 45,
        repsMin: null,
        repsMax: null,
        restSeconds: 60,
      })
      expect(bike.durationSeconds).toBe(600)
    }
  })

  it('alternativas, RIR decimal e obs com pipe', () => {
    const result = parsePlanMarkdown(
      [
        '# Ficha',
        '## A - Superiores',
        '- Supino reto | 4x8-12 | RIR 1,5 | alt: Supino com halteres, Supino inclinado | obs: pausar 1s | sem travar',
      ].join('\n'),
    )
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.data.workouts[0].exercises[0]).toMatchObject({
        targetRir: 1.5,
        alternatives: ['Supino com halteres', 'Supino inclinado'],
        notes: 'pausar 1s | sem travar',
      })
    }
  })

  it('gera códigos A/B para divisões sem código, pulando os usados', () => {
    const result = parsePlanMarkdown(
      [
        '# Ficha',
        '## Superiores',
        '- Supino reto | 3x10',
        '## B - Inferiores',
        '- Leg press | 3x10',
        '## Braços',
        '- Rosca direta | 3x12',
      ].join('\n'),
    )
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.data.workouts.map((w) => w.code)).toEqual(['A', 'B', 'C'])
      expect(result.data.workouts.map((w) => w.name)).toEqual([
        'Superiores',
        'Inferiores',
        'Braços',
      ])
    }
  })

  it('tolera variações: negrito, X maiúsculo, seg, Treino A, prosa e cerca de código', () => {
    const result = parsePlanMarkdown(
      [
        'Aqui está sua ficha:',
        '```markdown',
        '# **Ficha da IA**',
        '**Objetivo:** hipertrofia',
        '',
        '## Treino A — Superiores',
        'Foco: peito e costas',
        '- **Supino reto** | 4X8–12 | descanso 90 seg | RIR: 2',
        '* Remada curvada | 4 séries de 10 | pausa 1min',
        '1. Rosca direta | 3x12 | 60s',
        '```',
        'Qualquer dúvida é só falar!',
      ].join('\n'),
    )
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.data.name).toBe('Ficha da IA')
      expect(result.data.goal).toBe('hipertrofia')
      const workout = result.data.workouts[0]
      expect(workout.code).toBe('A')
      expect(workout.exercises[0]).toMatchObject({
        exercise: 'Supino reto',
        sets: 4,
        repsMin: 8,
        repsMax: 12,
        restSeconds: 90,
        targetRir: 2,
      })
      expect(workout.exercises[1]).toMatchObject({
        sets: 4,
        repsMin: 10,
        restSeconds: 60,
      })
      expect(workout.exercises[2]).toMatchObject({
        exercise: 'Rosca direta',
        restSeconds: 60,
      })
    }
  })

  it('erros com número da linha, vários de uma vez', () => {
    const result = parsePlanMarkdown(
      [
        '## A - Superiores', // linha 1: sem título da ficha
        '- Supino reto | quatro séries', // linha 2: trecho não entendido
        '## A - Repetida', // linha 3: código duplicado
        '- Remada | 4x12-8', // linha 4: faixa invertida
        '## C - Vazia', // linha 5: sem exercícios
      ].join('\n'),
    )
    expect(result.ok).toBe(false)
    if (!result.ok) {
      const all = result.errors.join('\n')
      expect(all).toContain('Falta o nome da ficha')
      expect(all).toContain('Linha 2:')
      expect(all).toContain('Linha 3:')
      expect(all).toContain('repetido')
      expect(all).toContain('Linha 4:')
      expect(all).toContain('invertida')
      expect(all).toContain('Linha 5:')
      expect(all).toContain('sem exercícios')
    }
  })

  it('rejeita exercício fora de divisão e supersérie sem anterior', () => {
    const result = parsePlanMarkdown(
      [
        '# Ficha',
        '- Supino reto | 3x10',
        '## A - Superiores',
        '+ Rosca | 3x12',
      ].join('\n'),
    )
    expect(result.ok).toBe(false)
    if (!result.ok) {
      const all = result.errors.join('\n')
      expect(all).toContain('Linha 2:')
      expect(all).toContain('fora de uma divisão')
      expect(all).toContain('Linha 4:')
      expect(all).toContain('sem exercício anterior')
    }
  })

  it('rejeita texto vazio', () => {
    const result = parsePlanMarkdown('   \n  ')
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.errors[0]).toContain('Markdown')
  })
})
