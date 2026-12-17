import { describe, expect, it } from 'vitest'
import {
  durationInputValue,
  formatDistance,
  groupTimelineByDate,
  mergeTimeline,
  parseDistanceKmInput,
  parseDurationInput,
  summarizeCurrentWeek,
  validateActivityForm,
  type ActivityLog,
} from './activity-utils'

function activity(partial: Partial<ActivityLog>): ActivityLog {
  return {
    id: 'a1',
    activityType: 'Corrida',
    localDate: '2026-12-17',
    durationSeconds: 1800,
    distanceMeters: null,
    intensity: null,
    notes: null,
    createdAt: '2026-12-17T12:00:00.000Z',
    ...partial,
  }
}

describe('parseDurationInput', () => {
  it('aceita minutos puros e com sufixo', () => {
    expect(parseDurationInput('45')).toBe(45 * 60)
    expect(parseDurationInput('45min')).toBe(45 * 60)
    expect(parseDurationInput(' 45 min ')).toBe(45 * 60)
    expect(parseDurationInput('90')).toBe(90 * 60)
  })

  it('aceita formatos com horas', () => {
    expect(parseDurationInput('1h30')).toBe(90 * 60)
    expect(parseDurationInput('1h30min')).toBe(90 * 60)
    expect(parseDurationInput('1h')).toBe(60 * 60)
    expect(parseDurationInput('1:30')).toBe(90 * 60)
    expect(parseDurationInput('2h05')).toBe(125 * 60)
  })

  it('rejeita vazio, zero, inválido e acima de 24h', () => {
    expect(parseDurationInput('')).toBeNull()
    expect(parseDurationInput('0')).toBeNull()
    expect(parseDurationInput('abc')).toBeNull()
    expect(parseDurationInput('1h75')).toBeNull()
    expect(parseDurationInput('25h')).toBeNull()
    expect(parseDurationInput('-30')).toBeNull()
  })

  it('durationInputValue volta para o campo ao editar', () => {
    expect(durationInputValue(45 * 60)).toBe('45')
    expect(durationInputValue(90 * 60)).toBe('1h30')
    expect(durationInputValue(60 * 60)).toBe('1h')
    expect(durationInputValue(null)).toBe('')
  })
})

describe('distância', () => {
  it('parse em km com vírgula vira metros', () => {
    expect(parseDistanceKmInput('5,2')).toBe(5200)
    expect(parseDistanceKmInput('10')).toBe(10000)
    expect(parseDistanceKmInput('')).toBeNull()
    expect(parseDistanceKmInput('0')).toBeNull()
    expect(parseDistanceKmInput('abc')).toBeNull()
  })

  it('formata km e metros', () => {
    expect(formatDistance(5200)).toBe('5,2 km')
    expect(formatDistance(10000)).toBe('10 km')
    expect(formatDistance(800)).toBe('800 m')
  })
})

describe('validateActivityForm', () => {
  const base = {
    selectedType: 'Just Dance',
    customType: '',
    localDate: '2026-12-17',
    todayLocalDate: '2026-12-17',
    durationText: '1h30',
    distanceText: '',
    notes: ' com a turma ',
  }

  it('aceita formulário válido e normaliza os valores', () => {
    const { errors, value } = validateActivityForm(base)
    expect(errors).toEqual({})
    expect(value).toEqual({
      activityType: 'Just Dance',
      localDate: '2026-12-17',
      durationSeconds: 5400,
      distanceMeters: null,
      notes: 'com a turma',
    })
  })

  it('tipo Outro usa o texto livre', () => {
    const { value } = validateActivityForm({
      ...base,
      selectedType: 'Outro',
      customType: ' Boxe ',
      distanceText: '5,2',
    })
    expect(value?.activityType).toBe('Boxe')
    expect(value?.distanceMeters).toBe(5200)
  })

  it('aponta erros por campo sem perder o restante', () => {
    const { errors, value } = validateActivityForm({
      ...base,
      selectedType: null,
      localDate: '2026-12-18',
      durationText: '',
      distanceText: 'abc',
    })
    expect(value).toBeNull()
    expect(errors.type).toBeTruthy()
    expect(errors.localDate).toContain('futuro')
    expect(errors.duration).toBeTruthy()
    expect(errors.distance).toBeTruthy()
  })

  it('Outro sem texto e data inválida são barrados', () => {
    const { errors } = validateActivityForm({
      ...base,
      selectedType: 'Outro',
      customType: '  ',
      localDate: '2026-02-30',
    })
    expect(errors.type).toBeTruthy()
    expect(errors.localDate).toBeTruthy()
  })
})

describe('summarizeCurrentWeek', () => {
  it('soma só a semana atual (segunda a domingo)', () => {
    // 2026-12-17 é quinta; semana de 14/12 (seg) a 20/12 (dom).
    const summary = summarizeCurrentWeek(
      [
        activity({ id: 'a', localDate: '2026-12-14', durationSeconds: 1800 }),
        activity({
          id: 'b',
          localDate: '2026-12-17',
          durationSeconds: 3600,
          distanceMeters: 5000,
        }),
        activity({ id: 'c', localDate: '2026-12-13', durationSeconds: 9999 }),
        activity({ id: 'd', localDate: '2026-12-21', durationSeconds: 9999 }),
      ],
      '2026-12-17',
    )
    expect(summary.weekStart).toBe('2026-12-14')
    expect(summary.weekEnd).toBe('2026-12-20')
    expect(summary.count).toBe(2)
    expect(summary.totalSeconds).toBe(5400)
    expect(summary.totalDistanceMeters).toBe(5000)
  })

  it('domingo ainda pertence à semana que começou na segunda', () => {
    const summary = summarizeCurrentWeek([], '2026-12-20')
    expect(summary.weekStart).toBe('2026-12-14')
    expect(summary.count).toBe(0)
  })
})

describe('linha do tempo do histórico', () => {
  const sessions = [
    {
      id: 's1',
      localDate: '2026-12-16',
      startedAt: '2026-12-16T21:00:00.000Z',
    },
    {
      id: 's2',
      localDate: '2026-12-15',
      startedAt: '2026-12-15T15:00:00.000Z',
    },
  ]
  const activities = [
    activity({
      id: 'a1',
      localDate: '2026-12-16',
      createdAt: '2026-12-16T23:00:00.000Z',
    }),
    activity({
      id: 'a2',
      localDate: '2026-12-17',
      createdAt: '2026-12-17T10:00:00.000Z',
    }),
  ]

  it('mistura sessões e atividades por data, recente primeiro', () => {
    const entries = mergeTimeline(sessions, activities)
    expect(
      entries.map((entry) =>
        entry.kind === 'session' ? entry.session.id : entry.activity.id,
      ),
    ).toEqual(['a2', 'a1', 's1', 's2'])
  })

  it('agrupa por data preservando a ordem', () => {
    const groups = groupTimelineByDate(mergeTimeline(sessions, activities))
    expect(groups.map((group) => group.localDate)).toEqual([
      '2026-12-17',
      '2026-12-16',
      '2026-12-15',
    ])
    expect(groups[1].entries).toHaveLength(2)
  })

  it('sem atividades, a linha do tempo é só as sessões', () => {
    const entries = mergeTimeline(sessions, [])
    expect(entries.every((entry) => entry.kind === 'session')).toBe(true)
  })
})
