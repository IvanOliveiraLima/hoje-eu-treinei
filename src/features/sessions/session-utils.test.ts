import { describe, expect, it } from 'vitest'
import {
  addDaysToLocalDate,
  compareSessionChronology,
  formatClock,
  formatDecimal,
  formatDurationShort,
  isRetroactiveSession,
  isValidLocalDate,
  localDateInTimezone,
  neutralStartedAtIso,
  nextWorkoutCode,
  parseDecimalInput,
  parseIntegerInput,
  restRemainingSeconds,
  restVibrationThresholdsCrossed,
  toggleExerciseSets,
  sessionProgress,
  validateRetroactiveDate,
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

describe('registro retroativo: datas', () => {
  it('valida formato e data real', () => {
    expect(isValidLocalDate('2026-12-15')).toBe(true)
    expect(isValidLocalDate('2026-02-30')).toBe(false)
    expect(isValidLocalDate('15/12/2026')).toBe(false)
    expect(isValidLocalDate('')).toBe(false)
  })

  it('soma e subtrai dias virando o mês', () => {
    expect(addDaysToLocalDate('2026-12-16', -1)).toBe('2026-12-15')
    expect(addDaysToLocalDate('2026-03-01', -1)).toBe('2026-02-28')
    expect(addDaysToLocalDate('2026-12-31', 1)).toBe('2027-01-01')
  })

  it('aceita ontem e hoje, recusa futuro e vazio', () => {
    const today = '2026-12-16'
    expect(validateRetroactiveDate('2026-12-15', today)).toBeNull()
    expect(validateRetroactiveDate('2026-12-16', today)).toBeNull()
    expect(validateRetroactiveDate('2026-12-17', today)).toMatch(/futuro/)
    expect(validateRetroactiveDate('', today)).toMatch(/Escolha/)
    expect(validateRetroactiveDate('2026-13-01', today)).toMatch(/inválida/)
  })

  it('horário neutro é o meio-dia local do dia do treino', () => {
    const iso = neutralStartedAtIso('2026-12-15')
    expect(localDateInTimezone(new Date(iso), 'America/Fortaleza')).toBe(
      '2026-12-15',
    )
    expect(new Date(iso).getHours()).toBe(12)
  })
})

describe('isRetroactiveSession', () => {
  it('treino de ontem registrado hoje é retroativo', () => {
    expect(
      isRetroactiveSession({
        localDate: '2026-12-15',
        createdAt: '2026-12-16T15:00:00Z',
        timezone: 'America/Fortaleza',
      }),
    ).toBe(true)
  })

  it('sessão normal de hoje não é retroativa', () => {
    expect(
      isRetroactiveSession({
        localDate: '2026-12-16',
        createdAt: '2026-12-16T15:00:00Z',
        timezone: 'America/Fortaleza',
      }),
    ).toBe(false)
  })

  it('sessão iniciada ontem e ainda aberta hoje não é retroativa', () => {
    expect(
      isRetroactiveSession({
        localDate: '2026-12-15',
        // 23h de ontem em Fortaleza = 02h UTC de hoje.
        createdAt: '2026-12-16T02:00:00Z',
        timezone: 'America/Fortaleza',
      }),
    ).toBe(false)
  })
})

describe('compareSessionChronology', () => {
  const yesterdayRetroactive = {
    localDate: '2026-12-15',
    startedAt: '2026-12-15T15:00:00Z',
  }
  const todaySession = {
    localDate: '2026-12-16',
    startedAt: '2026-12-16T13:00:00Z',
  }

  it('retroativa de ontem vem antes da de hoje, mesmo registrada depois', () => {
    expect(
      compareSessionChronology(yesterdayRetroactive, todaySession),
    ).toBeLessThan(0)
    expect(
      compareSessionChronology(todaySession, yesterdayRetroactive),
    ).toBeGreaterThan(0)
  })

  it('no mesmo dia, desempata pelo horário de início', () => {
    expect(
      compareSessionChronology(
        { localDate: '2026-12-16', startedAt: '2026-12-16T10:00:00Z' },
        { localDate: '2026-12-16', startedAt: '2026-12-16T13:00:00Z' },
      ),
    ).toBeLessThan(0)
    expect(compareSessionChronology(todaySession, todaySession)).toBe(0)
  })

  it('ordenação do histórico/rotação: último é o de data mais recente', () => {
    const sessions = [yesterdayRetroactive, todaySession]
    const sortedDesc = [...sessions].sort((a, b) =>
      compareSessionChronology(b, a),
    )
    expect(sortedDesc[0]).toBe(todaySession)
    // Só com a retroativa, ela é a última e a rotação segue dela.
    const onlyRetroactive = [yesterdayRetroactive].sort((a, b) =>
      compareSessionChronology(b, a),
    )
    expect(onlyRetroactive[0].localDate).toBe('2026-12-15')
    expect(nextWorkoutCode(['A', 'B', 'C', 'D'], 'A')).toBe('B')
  })
})

describe('restVibrationThresholdsCrossed', () => {
  it('cruza 3, 2, 1 e 0 um a um na contagem normal', () => {
    expect(restVibrationThresholdsCrossed(4, 3)).toEqual([3])
    expect(restVibrationThresholdsCrossed(3, 2)).toEqual([2])
    expect(restVibrationThresholdsCrossed(2, 1)).toEqual([1])
    expect(restVibrationThresholdsCrossed(1, 0)).toEqual([0])
    expect(restVibrationThresholdsCrossed(30, 29)).toEqual([])
  })

  it('voltar do background cruzando vários limiares de uma vez', () => {
    // App minimizado: o relógio pula de 45s restantes direto para 0.
    expect(restVibrationThresholdsCrossed(45, 0)).toEqual([3, 2, 1, 0])
    expect(restVibrationThresholdsCrossed(5, 2)).toEqual([3, 2])
  })
})

describe('toggleExerciseSets — marcar exercício como feito', () => {
  const exercise = {
    targetRepsMin: 6,
    targetRepsMax: 10,
    targetDurationSeconds: null,
    targetRir: 2,
    lastPerformance: {
      sets: [
        {
          setNumber: 1,
          side: 'both',
          loadKg: 20,
          reps: 9,
          durationSeconds: null,
          rir: 2,
        },
      ],
    },
    sets: [
      {
        setNumber: 1,
        side: 'both',
        loadKg: null,
        reps: null,
        durationSeconds: null,
        rir: null,
        isCompleted: false,
        completedAt: null,
      },
      {
        setNumber: 2,
        side: 'both',
        loadKg: 22.5,
        reps: 7,
        durationSeconds: null,
        rir: 1,
        isCompleted: false,
        completedAt: null,
      },
    ],
  }

  it('marca todas, preenche vazios e mantém o digitado', () => {
    const sets = toggleExerciseSets(exercise, true, '2026-12-16T20:10:00.000Z')
    expect(sets.every((set) => set.isCompleted)).toBe(true)
    // Série 1 vazia: vem da última performance.
    expect(sets[0]).toMatchObject({ loadKg: 20, reps: 9, rir: 2 })
    // Série 2 digitada: intacta.
    expect(sets[1]).toMatchObject({ loadKg: 22.5, reps: 7, rir: 1 })
    expect(sets[0].completedAt).toBe('2026-12-16T20:10:00.000Z')
  })

  it('sem última performance, reps vem do topo da faixa alvo', () => {
    const sets = toggleExerciseSets(
      { ...exercise, lastPerformance: null },
      true,
      '2026-12-16T20:10:00.000Z',
    )
    expect(sets[0].reps).toBe(10)
    expect(sets[0].loadKg).toBeNull()
  })

  it('desmarcar tira o check sem apagar cargas digitadas', () => {
    const done = toggleExerciseSets(exercise, true, '2026-12-16T20:10:00.000Z')
    const undone = toggleExerciseSets(
      { ...exercise, sets: done },
      false,
      '2026-12-16T20:10:00.000Z',
    )
    expect(undone.every((set) => !set.isCompleted)).toBe(true)
    expect(undone[1]).toMatchObject({ loadKg: 22.5, reps: 7 })
    expect(undone[0].completedAt).toBeNull()
  })

  it('exercício por tempo preenche a duração alvo', () => {
    const sets = toggleExerciseSets(
      {
        targetRepsMin: null,
        targetRepsMax: null,
        targetDurationSeconds: 45,
        targetRir: null,
        lastPerformance: null,
        sets: [
          {
            setNumber: 1,
            side: 'both',
            loadKg: null,
            reps: null,
            durationSeconds: null,
            rir: null,
            isCompleted: false,
            completedAt: null,
          },
        ],
      },
      true,
      '2026-12-16T20:10:00.000Z',
    )
    expect(sets[0].durationSeconds).toBe(45)
    expect(sets[0].isCompleted).toBe(true)
  })
})
