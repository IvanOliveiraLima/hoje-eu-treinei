import { describe, expect, it } from 'vitest'
import {
  formatClock,
  formatDecimal,
  formatDurationShort,
  localDateInTimezone,
  nextWorkoutCode,
  parseDecimalInput,
  parseIntegerInput,
  restRemainingSeconds,
  sessionProgress,
  sessionVolume,
} from './session-utils'

describe('parseDecimalInput', () => {
  it('aceita vírgula e ponto decimal', () => {
    expect(parseDecimalInput('12,5')).toBe(12.5)
    expect(parseDecimalInput('12.5')).toBe(12.5)
    expect(parseDecimalInput(' 20 ')).toBe(20)
    expect(parseDecimalInput('0')).toBe(0)
  })

  it('vazio, texto e negativo viram null', () => {
    expect(parseDecimalInput('')).toBeNull()
    expect(parseDecimalInput('abc')).toBeNull()
    expect(parseDecimalInput('-5')).toBeNull()
  })
})

describe('parseIntegerInput e formatDecimal', () => {
  it('trunca para inteiro', () => {
    expect(parseIntegerInput('10')).toBe(10)
    expect(parseIntegerInput('10,9')).toBe(10)
    expect(parseIntegerInput('')).toBeNull()
  })

  it('formata com vírgula', () => {
    expect(formatDecimal(12.5)).toBe('12,5')
    expect(formatDecimal(12)).toBe('12')
    expect(formatDecimal(null)).toBe('')
  })
})

describe('sessionVolume', () => {
  it('soma kg × reps só de séries concluídas com carga e reps', () => {
    expect(
      sessionVolume([
        { loadKg: 20, reps: 10, isCompleted: true },
        { loadKg: 22.5, reps: 8, isCompleted: true },
        { loadKg: 30, reps: 5, isCompleted: false },
        { loadKg: null, reps: 12, isCompleted: true },
        { loadKg: 10, reps: null, isCompleted: true },
      ]),
    ).toBe(380)
  })

  it('sem séries, volume zero', () => {
    expect(sessionVolume([])).toBe(0)
  })
})

describe('sessionProgress', () => {
  it('ignora exercícios pulados no total', () => {
    expect(
      sessionProgress([
        {
          status: 'pending',
          sets: [{ isCompleted: true }, { isCompleted: false }],
        },
        { status: 'skipped', sets: [{ isCompleted: false }] },
        { status: 'done', sets: [{ isCompleted: true }] },
      ]),
    ).toEqual({ done: 2, total: 3 })
  })
})

describe('nextWorkoutCode', () => {
  it('segue a rotação e volta ao início', () => {
    expect(nextWorkoutCode(['A', 'B', 'C', 'D'], 'A')).toBe('B')
    expect(nextWorkoutCode(['A', 'B', 'C', 'D'], 'D')).toBe('A')
  })

  it('sem último ou código estranho, começa do primeiro', () => {
    expect(nextWorkoutCode(['A', 'B'], null)).toBe('A')
    expect(nextWorkoutCode(['A', 'B'], 'Casa')).toBe('A')
    expect(nextWorkoutCode([], 'A')).toBeNull()
  })
})

describe('timer e relógio', () => {
  it('restante nunca é negativo e arredonda para cima', () => {
    expect(restRemainingSeconds(10_000, 4_200)).toBe(6)
    expect(restRemainingSeconds(10_000, 10_000)).toBe(0)
    expect(restRemainingSeconds(10_000, 12_000)).toBe(0)
  })

  it('formata mm:ss e h:mm:ss', () => {
    expect(formatClock(754)).toBe('12:34')
    expect(formatClock(3725)).toBe('1:02:05')
    expect(formatClock(0)).toBe('0:00')
  })

  it('duração curta legível', () => {
    expect(formatDurationShort(45)).toBe('45s')
    expect(formatDurationShort(754)).toBe('13 min')
    expect(formatDurationShort(3725)).toBe('1h02')
  })
})

describe('localDateInTimezone', () => {
  it('usa o fuso informado, não o do servidor', () => {
    // 2026-12-16T02:30Z ainda é dia 15 em Fortaleza (UTC-3).
    const date = new Date('2026-12-16T02:30:00Z')
    expect(localDateInTimezone(date, 'America/Fortaleza')).toBe('2026-12-15')
    expect(localDateInTimezone(date, 'UTC')).toBe('2026-12-16')
  })
})
