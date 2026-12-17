import { describe, expect, it } from 'vitest'
import {
  buildExerciseEvolutions,
  estimatedOneRepMax,
  filterGroupedEvolutions,
  formatMetricDelta,
  formatSet,
  groupEvolutionsByPlan,
  lastSessionSummary,
  metricValue,
  metricsForMode,
  normalizeSearch,
  personalRecord,
  seriesForMetric,
  seriesVariations,
  type EvolutionSet,
  type ExerciseOccurrence,
  type PlanStructure,
} from './evolution-utils'

const set = (partial: Partial<EvolutionSet>): EvolutionSet => ({
  setNumber: 1,
  side: 'both',
  loadKg: null,
  reps: null,
  rir: null,
  durationSeconds: null,
  ...partial,
})

const occurrence = (
  partial: Partial<ExerciseOccurrence>,
): ExerciseOccurrence => ({
  exerciseId: 'ex-1',
  exerciseName: 'Supino reto',
  sessionId: 's-1',
  localDate: '2026-12-10',
  startedAt: '2026-12-10T21:00:00.000Z',
  workoutCode: 'A',
  workoutName: 'Superior',
  sets: [set({ loadKg: 40, reps: 10 })],
  ...partial,
})

describe('buildExerciseEvolutions', () => {
  it('ordena sessões pela data do treino, com retroativa no ponto certo', () => {
    const [exercise] = buildExerciseEvolutions([
      occurrence({
        sessionId: 'hoje',
        localDate: '2026-12-17',
        startedAt: '2026-12-17T21:00:00.000Z',
        exerciseName: 'Supino reto com barra',
        sets: [set({ loadKg: 45, reps: 8 })],
      }),
      // Retroativa registrada depois, mas treinada antes.
      occurrence({
        sessionId: 'retroativa',
        localDate: '2026-12-15',
        startedAt: '2026-12-15T15:00:00.000Z',
        sets: [set({ loadKg: 42.5, reps: 9 })],
      }),
      occurrence({ sessionId: 'primeira' }),
    ])

    expect(exercise.sessions.map((session) => session.sessionId)).toEqual([
      'primeira',
      'retroativa',
      'hoje',
    ])
    // Título é o snapshot mais recente.
    expect(exercise.name).toBe('Supino reto com barra')
    expect(exercise.mode).toBe('loaded')
  })

  it('junta o mesmo exercício duas vezes na mesma sessão num ponto só', () => {
    const [exercise] = buildExerciseEvolutions([
      occurrence({ sets: [set({ setNumber: 1, loadKg: 40, reps: 10 })] }),
      occurrence({ sets: [set({ setNumber: 2, loadKg: 40, reps: 8 })] }),
    ])
    expect(exercise.sessions).toHaveLength(1)
    expect(exercise.sessions[0].sets).toHaveLength(2)
  })

  it('cada exercise_id tem a própria evolução e ocorrência vazia fica fora', () => {
    const exercises = buildExerciseEvolutions([
      occurrence({}),
      occurrence({
        exerciseId: 'ex-2',
        exerciseName: 'Supino com halteres',
        localDate: '2026-12-16',
        startedAt: '2026-12-16T21:00:00.000Z',
      }),
      occurrence({ exerciseId: 'ex-3', sets: [] }),
    ])
    expect(exercises.map((exercise) => exercise.exerciseId)).toEqual([
      'ex-2',
      'ex-1',
    ])
  })

  it('detecta modo por tempo e por reps sem carga', () => {
    const [plank] = buildExerciseEvolutions([
      occurrence({
        exerciseName: 'Prancha',
        sets: [set({ durationSeconds: 45 })],
      }),
    ])
    const [pushUp] = buildExerciseEvolutions([
      occurrence({
        exerciseName: 'Flexão',
        sets: [set({ loadKg: 0, reps: 15 })],
      }),
    ])
    expect(plank.mode).toBe('duration')
    expect(metricsForMode(plank.mode).map((metric) => metric.key)).toEqual([
      'maxDuration',
      'totalDuration',
    ])
    expect(pushUp.mode).toBe('reps')
    expect(metricsForMode(pushUp.mode)[0].key).toBe('maxReps')
  })
})

describe('metricValue', () => {
  const sets = [
    set({ setNumber: 1, loadKg: 40, reps: 10 }),
    set({ setNumber: 2, loadKg: 45, reps: 6 }),
    set({ setNumber: 3, loadKg: null, reps: 12 }),
  ]

  it('carga máxima, volume e 1RM estimado da melhor série', () => {
    expect(metricValue(sets, 'maxLoad')).toBe(45)
    expect(metricValue(sets, 'volume')).toBe(40 * 10 + 45 * 6)
    // Epley: 40×(1+10/30)=53,33 vence 45×(1+6/30)=54? 54 > 53,33.
    expect(metricValue(sets, 'estimatedOneRepMax')).toBe(54)
    expect(estimatedOneRepMax(60, 1)).toBe(62)
    expect(estimatedOneRepMax(null, 10)).toBeNull()
    expect(estimatedOneRepMax(40, null)).toBeNull()
  })

  it('tempo e reps: máximo e total, null sem dado', () => {
    const timed = [
      set({ setNumber: 1, durationSeconds: 45 }),
      set({ setNumber: 2, durationSeconds: 40 }),
    ]
    expect(metricValue(timed, 'maxDuration')).toBe(45)
    expect(metricValue(timed, 'totalDuration')).toBe(85)
    expect(metricValue(timed, 'maxLoad')).toBeNull()

    const bodyweight = [
      set({ setNumber: 1, reps: 15 }),
      set({ setNumber: 2, reps: 12 }),
    ]
    expect(metricValue(bodyweight, 'maxReps')).toBe(15)
    expect(metricValue(bodyweight, 'totalReps')).toBe(27)
    expect(metricValue(bodyweight, 'volume')).toBeNull()
  })
})

describe('seriesForMetric', () => {
  it('unilateral vira linhas direito × esquerdo', () => {
    const [exercise] = buildExerciseEvolutions([
      occurrence({
        exerciseName: 'Rosca unilateral',
        sets: [
          set({ setNumber: 1, side: 'right', loadKg: 14, reps: 10 }),
          set({ setNumber: 1, side: 'left', loadKg: 12, reps: 10 }),
        ],
      }),
      occurrence({
        exerciseName: 'Rosca unilateral',
        sessionId: 's-2',
        localDate: '2026-12-17',
        startedAt: '2026-12-17T21:00:00.000Z',
        sets: [
          set({ setNumber: 1, side: 'right', loadKg: 16, reps: 8 }),
          set({ setNumber: 1, side: 'left', loadKg: 14, reps: 8 }),
        ],
      }),
    ])
    expect(exercise.isUnilateral).toBe(true)

    const series = seriesForMetric(exercise, 'maxLoad')
    expect(series.map((item) => item.label)).toEqual(['Direito', 'Esquerdo'])
    expect(series[0].points.map((point) => point.value)).toEqual([14, 16])
    expect(series[1].points.map((point) => point.value)).toEqual([12, 14])

    const variations = seriesVariations(series)
    expect(variations[0].deltaFromFirst).toBe(2)
    expect(variations[0].deltaFromPrevious).toBe(2)
  })

  it('sessão sem valor da métrica fica fora da série', () => {
    const [exercise] = buildExerciseEvolutions([
      occurrence({ sets: [set({ loadKg: 40, reps: null })] }),
      occurrence({
        sessionId: 's-2',
        localDate: '2026-12-17',
        startedAt: '2026-12-17T21:00:00.000Z',
        sets: [set({ loadKg: 45, reps: 8 })],
      }),
    ])
    const volume = seriesForMetric(exercise, 'volume')
    expect(volume).toHaveLength(1)
    expect(volume[0].points).toHaveLength(1)
    expect(volume[0].points[0].value).toBe(360)
  })
})

describe('personalRecord e resumo da lista', () => {
  it('recorde é a maior carga, na primeira data em que foi alcançada', () => {
    const [exercise] = buildExerciseEvolutions([
      occurrence({ sets: [set({ loadKg: 40, reps: 10 })] }),
      occurrence({
        sessionId: 's-2',
        localDate: '2026-12-14',
        startedAt: '2026-12-14T21:00:00.000Z',
        sets: [set({ loadKg: 50, reps: 5 })],
      }),
      occurrence({
        sessionId: 's-3',
        localDate: '2026-12-17',
        startedAt: '2026-12-17T21:00:00.000Z',
        sets: [set({ loadKg: 50, reps: 6 })],
      }),
    ])
    const record = personalRecord(exercise)
    expect(record?.value).toBe(50)
    expect(record?.localDate).toBe('2026-12-14')
    expect(record?.detail).toBe('50 kg × 5')
    expect(lastSessionSummary(exercise)).toBe('50 kg · 1 série')
  })

  it('formata série, variação e busca sem acento', () => {
    expect(formatSet(set({ loadKg: 42.5, reps: 8, rir: 2 }))).toBe(
      '42,5 kg × 8 · RIR 2',
    )
    expect(formatSet(set({ durationSeconds: 75 }))).toBe('1 min')
    expect(formatMetricDelta(2.5, 'kg')).toBe('+2,5 kg')
    expect(formatMetricDelta(-30, 's')).toBe('-30s')
    expect(normalizeSearch('  Agachamento Búlgaro ')).toBe(
      'agachamento bulgaro',
    )
  })
})

describe('groupEvolutionsByPlan', () => {
  const plans: PlanStructure[] = [
    {
      id: 'ficha-1',
      name: 'Hipertrofia A/B/C/D',
      workouts: [
        {
          id: 'w-b',
          code: 'B',
          name: 'Inferiores',
          focus: 'Pernas e core',
          position: 2,
          exercises: [
            { exerciseId: 'ex-agachamento', name: 'Agachamento', position: 1 },
            // Mesmo exercício também prescrito na divisão A.
            { exerciseId: 'ex-supino', name: 'Supino reto', position: 2 },
          ],
        },
        {
          id: 'w-a',
          code: 'A',
          name: 'Superiores',
          focus: 'Empurrar e puxar',
          position: 1,
          exercises: [
            { exerciseId: 'ex-rosca', name: 'Rosca direta', position: 2 },
            { exerciseId: 'ex-supino', name: 'Supino reto', position: 1 },
            // Duplicado na mesma divisão: uma linha só.
            { exerciseId: 'ex-supino', name: 'Supino reto', position: 3 },
          ],
        },
      ],
    },
  ]

  const evolutions = buildExerciseEvolutions([
    occurrence({ exerciseId: 'ex-supino' }),
    occurrence({
      exerciseId: 'ex-antigo',
      exerciseName: 'Crucifixo máquina',
      sessionId: 's-2',
      localDate: '2026-12-16',
      startedAt: '2026-12-16T21:00:00.000Z',
    }),
  ])

  it('agrupa ficha → divisão → exercícios na ordem da prescrição', () => {
    const grouped = groupEvolutionsByPlan(plans, evolutions)

    expect(grouped.plans).toHaveLength(1)
    // Divisões ordenadas pela posição, não pela ordem de entrada.
    expect(grouped.plans[0].workouts.map((w) => w.label)).toEqual([
      'A · Superiores',
      'B · Inferiores',
    ])
    const [a, b] = grouped.plans[0].workouts
    expect(a.exercises.map((e) => e.exerciseId)).toEqual([
      'ex-supino',
      'ex-rosca',
    ])
    // Exercício em duas divisões aparece nas duas, mesmo detalhe.
    expect(b.exercises.map((e) => e.exerciseId)).toEqual([
      'ex-agachamento',
      'ex-supino',
    ])
    expect(a.exercises[0].evolution?.exerciseId).toBe('ex-supino')
    expect(b.exercises[1].evolution).toBe(a.exercises[0].evolution)
  })

  it('prescrito sem registro entra com evolution null; histórico fora da ficha vai para outside', () => {
    const grouped = groupEvolutionsByPlan(plans, evolutions)
    const [a, b] = grouped.plans[0].workouts
    expect(a.exercises[1].evolution).toBeNull()
    expect(b.exercises[0].evolution).toBeNull()
    expect(grouped.outside.map((e) => e.exerciseId)).toEqual(['ex-antigo'])
  })

  it('sem ficha nenhuma, tudo com histórico cai em outside', () => {
    const grouped = groupEvolutionsByPlan([], evolutions)
    expect(grouped.plans).toEqual([])
    expect(grouped.outside.map((e) => e.exerciseId)).toEqual([
      'ex-antigo',
      'ex-supino',
    ])
  })

  it('busca filtra exercícios, esconde grupos vazios e casa ficha/divisão', () => {
    const grouped = groupEvolutionsByPlan(plans, evolutions)

    const byExercise = filterGroupedEvolutions(grouped, 'rosca')
    expect(byExercise.plans[0].workouts).toHaveLength(1)
    expect(byExercise.plans[0].workouts[0].exercises).toHaveLength(1)
    expect(byExercise.outside).toEqual([])

    // Nome da ficha mantém o grupo inteiro, sem registro inclusive.
    const byPlan = filterGroupedEvolutions(grouped, 'hipertrofia')
    expect(byPlan.plans[0].workouts).toHaveLength(2)
    expect(byPlan.outside).toEqual([])

    // Foco da divisão também casa e mantém a divisão inteira.
    const byFocus = filterGroupedEvolutions(grouped, 'pernas')
    expect(byFocus.plans[0].workouts.map((w) => w.code)).toEqual(['B'])
    expect(byFocus.plans[0].workouts[0].exercises).toHaveLength(2)

    // Busca também alcança quem está fora das fichas.
    const outside = filterGroupedEvolutions(grouped, 'crucifixo')
    expect(outside.plans).toEqual([])
    expect(outside.outside).toHaveLength(1)

    expect(filterGroupedEvolutions(grouped, '  ')).toBe(grouped)
  })
})
