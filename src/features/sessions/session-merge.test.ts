import { describe, expect, it } from 'vitest'
import type { PendingMutation } from '../../lib/db'
import type {
  SessionDetail,
  SessionExerciseDetail,
  SessionSetDetail,
} from './sessions-api'
import { diffSessionMutations, mergeSessionDetail } from './session-merge'

function makeSet(overrides: Partial<SessionSetDetail> = {}): SessionSetDetail {
  return {
    id: 'set-1',
    setNumber: 1,
    setType: 'working',
    side: 'both',
    reps: null,
    loadKg: null,
    rir: null,
    durationSeconds: null,
    isCompleted: false,
    completedAt: null,
    notes: null,
    updatedAt: '2026-12-16T20:00:00.000Z',
    ...overrides,
  }
}

function makeExercise(
  overrides: Partial<SessionExerciseDetail> = {},
): SessionExerciseDetail {
  return {
    id: 'exercise-1',
    exerciseId: 'catalog-1',
    exerciseName: 'Supino reto com halteres',
    position: 0,
    groupKey: null,
    status: 'pending',
    targetSets: 3,
    targetRepsMin: 6,
    targetRepsMax: 10,
    targetDurationSeconds: null,
    restSeconds: 120,
    targetRir: 2,
    notes: null,
    alternatives: [],
    lastPerformance: null,
    updatedAt: '2026-12-16T20:00:00.000Z',
    sets: [makeSet()],
    ...overrides,
  }
}

function makeDetail(overrides: Partial<SessionDetail> = {}): SessionDetail {
  return {
    id: 'session-1',
    userId: 'user-1',
    planVersionId: 'version-1',
    planWorkoutId: 'workout-a',
    workoutCode: 'A',
    workoutName: 'Superior',
    localDate: '2026-12-16',
    timezone: 'America/Fortaleza',
    status: 'in_progress',
    startedAt: '2026-12-16T20:00:00.000Z',
    finishedAt: null,
    perceivedEffort: null,
    notes: null,
    createdAt: '2026-12-16T20:00:00.000Z',
    updatedAt: '2026-12-16T20:00:00.000Z',
    exercises: [makeExercise()],
    ...overrides,
  }
}

function pending(overrides: Partial<PendingMutation> = {}): PendingMutation {
  return {
    id: 'mutation-1',
    entity: 'session_sets',
    entityId: 'set-1',
    operation: 'update',
    payload: {},
    createdAt: 1,
    attempts: 0,
    lastError: null,
    ...overrides,
  }
}

describe('mergeSessionDetail — o preenchido no aparelho nunca se apaga', () => {
  it('servidor desatualizado não desmarca série concluída no aparelho', () => {
    // Cenário do relato: marcou como feito, minimizou o app, voltou e
    // a resposta do servidor ainda não tinha a marcação.
    const server = makeDetail()
    const local = makeDetail({
      updatedAt: '2026-12-16T20:10:00.000Z',
      exercises: [
        makeExercise({
          status: 'done',
          updatedAt: '2026-12-16T20:10:00.000Z',
          sets: [
            makeSet({
              loadKg: 20,
              reps: 10,
              rir: 2,
              isCompleted: true,
              completedAt: '2026-12-16T20:10:00.000Z',
              updatedAt: '2026-12-16T20:10:00.000Z',
            }),
          ],
        }),
      ],
    })

    const merged = mergeSessionDetail(server, local)
    const set = merged.exercises[0].sets[0]
    expect(set.isCompleted).toBe(true)
    expect(set.loadKg).toBe(20)
    expect(set.reps).toBe(10)
    expect(merged.exercises[0].status).toBe('done')

    // E a diferença volta para a fila, para subir ao servidor.
    const diffs = diffSessionMutations(server, merged)
    expect(diffs).toContainEqual(
      expect.objectContaining({
        entity: 'session_sets',
        entityId: 'set-1',
        operation: 'update',
        payload: expect.objectContaining({ is_completed: true, load_kg: 20 }),
      }),
    )
  })

  it('campo local vazio não apaga valor preenchido no servidor', () => {
    const server = makeDetail({
      exercises: [
        makeExercise({
          sets: [makeSet({ loadKg: 22.5, reps: 8, isCompleted: true })],
        }),
      ],
    })
    const local = makeDetail()
    const merged = mergeSessionDetail(server, local)
    expect(merged.exercises[0].sets[0].loadKg).toBe(22.5)
    expect(merged.exercises[0].sets[0].isCompleted).toBe(true)
  })

  it('desmarcar de propósito (mutação pendente) vence o merge', () => {
    const server = makeDetail({
      exercises: [
        makeExercise({
          sets: [makeSet({ loadKg: 20, reps: 10, isCompleted: true })],
        }),
      ],
    })
    const local = makeDetail({
      exercises: [
        makeExercise({
          sets: [makeSet({ loadKg: 20, reps: 10, isCompleted: false })],
        }),
      ],
    })
    const merged = mergeSessionDetail(server, local, [
      pending({ payload: { is_completed: false, completed_at: null } }),
    ])
    expect(merged.exercises[0].sets[0].isCompleted).toBe(false)
    expect(merged.exercises[0].sets[0].loadKg).toBe(20)
  })

  it('série extra criada offline é mantida e reenfileirada como upsert', () => {
    const server = makeDetail()
    const extra = makeSet({ id: 'set-extra', setNumber: 4, reps: 12 })
    const local = makeDetail({
      exercises: [makeExercise({ sets: [makeSet(), extra] })],
    })
    const merged = mergeSessionDetail(server, local)
    expect(merged.exercises[0].sets.map((set) => set.id)).toEqual([
      'set-1',
      'set-extra',
    ])
    expect(diffSessionMutations(server, merged)).toContainEqual(
      expect.objectContaining({
        entity: 'session_sets',
        entityId: 'set-extra',
        operation: 'upsert',
      }),
    )
  })

  it('série removida offline (delete pendente) não volta do servidor', () => {
    const server = makeDetail()
    const local = makeDetail({ exercises: [makeExercise({ sets: [] })] })
    const merged = mergeSessionDetail(server, local, [
      pending({ operation: 'delete' }),
    ])
    expect(merged.exercises[0].sets).toEqual([])
  })

  it('finalização local não sincronizada não volta a em andamento', () => {
    const server = makeDetail()
    const local = makeDetail({
      status: 'completed',
      finishedAt: '2026-12-16T21:00:00.000Z',
      perceivedEffort: 8,
      updatedAt: '2026-12-16T21:00:00.000Z',
    })
    const merged = mergeSessionDetail(server, local)
    expect(merged.status).toBe('completed')
    expect(merged.finishedAt).toBe('2026-12-16T21:00:00.000Z')
    expect(diffSessionMutations(server, merged)).toContainEqual(
      expect.objectContaining({
        entity: 'workout_sessions',
        payload: expect.objectContaining({ status: 'completed' }),
      }),
    )
  })

  it('servidor comprovadamente mais novo vence (outro aparelho)', () => {
    const server = makeDetail({
      exercises: [
        makeExercise({
          sets: [
            makeSet({
              loadKg: 25,
              reps: 6,
              isCompleted: true,
              updatedAt: '2026-12-16T22:00:00.000Z',
            }),
          ],
        }),
      ],
    })
    const local = makeDetail({
      exercises: [
        makeExercise({
          sets: [
            makeSet({
              loadKg: 20,
              reps: 10,
              isCompleted: true,
              updatedAt: '2026-12-16T20:10:00.000Z',
            }),
          ],
        }),
      ],
    })
    const merged = mergeSessionDetail(server, local)
    expect(merged.exercises[0].sets[0].loadKg).toBe(25)
  })

  it('sem snapshot local, devolve o servidor como veio', () => {
    const server = makeDetail()
    expect(mergeSessionDetail(server, null)).toBe(server)
    expect(mergeSessionDetail(server, makeDetail({ id: 'outra-sessao' }))).toBe(
      server,
    )
  })
})
