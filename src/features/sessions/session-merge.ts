import type { PendingMutation } from '../../lib/db'
import type {
  SessionDetail,
  SessionExerciseDetail,
  SessionSetDetail,
} from './sessions-api'
import type { MutationInput } from './sync'

/**
 * Reconciliação servidor × aparelho para a sessão ativa.
 *
 * O relato que motivou isto: marcar séries como feitas, minimizar o
 * PWA, voltar e encontrar exercício desmarcado. Causas possíveis no
 * código anterior: edição só entrava na fila depois da falha de rede
 * (se o Android matasse o app no meio do envio, sumia), o flush podia
 * apagar uma edição feita durante o envio, e a busca no servidor
 * sobrescrevia o snapshot local com uma resposta desatualizada.
 *
 * A regra agora é simples: **o que está preenchido no dispositivo
 * nunca é apagado por uma resposta do servidor**. O merge abaixo
 * combina os dois lados registro a registro preferindo a edição local
 * mais recente (e, na dúvida, o valor preenchido), aplica por cima as
 * mutações ainda pendentes na fila e devolve também as diferenças
 * para reenfileirar — assim, mesmo que uma edição tenha ficado só no
 * snapshot, ela volta para a fila e sobe para o servidor.
 */

function isNewer(a: string | undefined, b: string | undefined): boolean {
  if (!a) return false
  if (!b) return true
  return a > b
}

function mergeSet(
  server: SessionSetDetail,
  local: SessionSetDetail,
): SessionSetDetail {
  // Servidor comprovadamente mais novo (outro aparelho editou depois
  // da última edição local conhecida): vale o servidor.
  if (isNewer(server.updatedAt, local.updatedAt)) return server
  return {
    ...server,
    // Campos editáveis: o local vence; campo local vazio não apaga um
    // valor preenchido que já estava no servidor.
    loadKg: local.loadKg ?? server.loadKg,
    reps: local.reps ?? server.reps,
    durationSeconds: local.durationSeconds ?? server.durationSeconds,
    rir: local.rir ?? server.rir,
    notes: local.notes ?? server.notes,
    // Concluída em qualquer lado continua concluída. Desmarcar de
    // propósito passa pela fila (payload pendente aplicado depois,
    // por cima deste merge) ou já chegou ao servidor com updated_at
    // mais novo.
    isCompleted: local.isCompleted || server.isCompleted,
    completedAt: local.isCompleted
      ? (local.completedAt ?? server.completedAt)
      : server.completedAt,
    updatedAt: local.updatedAt ?? server.updatedAt,
  }
}

function mergeExercise(
  server: SessionExerciseDetail,
  local: SessionExerciseDetail,
  deletedSetIds: Set<string>,
): SessionExerciseDetail {
  const serverNewer = isNewer(server.updatedAt, local.updatedAt)
  const localSets = new Map(local.sets.map((set) => [set.id, set]))
  const mergedSets: SessionSetDetail[] = []
  for (const serverSet of server.sets) {
    if (deletedSetIds.has(serverSet.id)) continue
    const localSet = localSets.get(serverSet.id)
    mergedSets.push(localSet ? mergeSet(serverSet, localSet) : serverSet)
    localSets.delete(serverSet.id)
  }
  // Séries que só existem no aparelho (extra criada offline etc.).
  for (const localSet of localSets.values()) {
    if (!deletedSetIds.has(localSet.id)) mergedSets.push(localSet)
  }
  mergedSets.sort(
    (a, b) => a.setNumber - b.setNumber || a.side.localeCompare(b.side),
  )

  return {
    ...server,
    // Alternativas/última performance vêm frescas do servidor quando
    // existirem; senão, as do snapshot.
    alternatives:
      server.alternatives.length > 0 ? server.alternatives : local.alternatives,
    lastPerformance: server.lastPerformance ?? local.lastPerformance,
    status: serverNewer ? server.status : local.status,
    notes: serverNewer ? server.notes : (local.notes ?? server.notes),
    updatedAt: serverNewer ? server.updatedAt : local.updatedAt,
    sets: mergedSets,
  }
}

/** Aplica o payload de uma mutação pendente sobre o detalhe mesclado. */
function applyPendingPayload(
  detail: SessionDetail,
  pending: PendingMutation[],
): SessionDetail {
  let next = detail
  for (const mutation of pending) {
    const payload = mutation.payload
    if (mutation.entity === 'session_sets') {
      if (mutation.operation === 'delete') continue // já filtrado no merge
      next = {
        ...next,
        exercises: next.exercises.map((exercise) => ({
          ...exercise,
          sets: exercise.sets.map((set) =>
            set.id === mutation.entityId
              ? {
                  ...set,
                  loadKg:
                    'load_kg' in payload
                      ? (payload.load_kg as number | null)
                      : set.loadKg,
                  reps:
                    'reps' in payload
                      ? (payload.reps as number | null)
                      : set.reps,
                  durationSeconds:
                    'duration_seconds' in payload
                      ? (payload.duration_seconds as number | null)
                      : set.durationSeconds,
                  rir:
                    'rir' in payload ? (payload.rir as number | null) : set.rir,
                  isCompleted:
                    'is_completed' in payload
                      ? Boolean(payload.is_completed)
                      : set.isCompleted,
                  completedAt:
                    'completed_at' in payload
                      ? (payload.completed_at as string | null)
                      : set.completedAt,
                }
              : set,
          ),
        })),
      }
    } else if (mutation.entity === 'session_exercises') {
      next = {
        ...next,
        exercises: next.exercises.map((exercise) =>
          exercise.id === mutation.entityId
            ? {
                ...exercise,
                status:
                  'status' in payload
                    ? (payload.status as SessionExerciseDetail['status'])
                    : exercise.status,
                notes:
                  'notes' in payload
                    ? (payload.notes as string | null)
                    : exercise.notes,
              }
            : exercise,
        ),
      }
    } else if (
      mutation.entity === 'workout_sessions' &&
      mutation.entityId === next.id
    ) {
      next = {
        ...next,
        status:
          'status' in payload
            ? (payload.status as SessionDetail['status'])
            : next.status,
        startedAt:
          'started_at' in payload
            ? (payload.started_at as string)
            : next.startedAt,
        finishedAt:
          'finished_at' in payload
            ? (payload.finished_at as string | null)
            : next.finishedAt,
        perceivedEffort:
          'perceived_effort' in payload
            ? (payload.perceived_effort as number | null)
            : next.perceivedEffort,
        notes:
          'notes' in payload ? (payload.notes as string | null) : next.notes,
      }
    }
  }
  return next
}

/**
 * Mescla a resposta do servidor com o snapshot do aparelho. Sem
 * snapshot (ou de outra sessão), devolve o servidor como veio.
 */
export function mergeSessionDetail(
  server: SessionDetail,
  local: SessionDetail | null,
  pending: PendingMutation[] = [],
): SessionDetail {
  if (!local || local.id !== server.id) return server

  const deletedSetIds = new Set(
    pending
      .filter(
        (mutation) =>
          mutation.entity === 'session_sets' && mutation.operation === 'delete',
      )
      .map((mutation) => mutation.entityId),
  )

  const localExercises = new Map(
    local.exercises.map((exercise) => [exercise.id, exercise]),
  )
  const exercises: SessionExerciseDetail[] = []
  for (const serverExercise of server.exercises) {
    const localExercise = localExercises.get(serverExercise.id)
    exercises.push(
      localExercise
        ? mergeExercise(serverExercise, localExercise, deletedSetIds)
        : serverExercise,
    )
    localExercises.delete(serverExercise.id)
  }
  for (const localExercise of localExercises.values()) {
    exercises.push({
      ...localExercise,
      sets: localExercise.sets.filter((set) => !deletedSetIds.has(set.id)),
    })
  }
  exercises.sort((a, b) => a.position - b.position)

  // Sessão encerrada em qualquer lado não volta a "em andamento" por
  // causa de uma resposta velha; o encerramento local (ainda não
  // sincronizado) vence o "em andamento" do servidor.
  const localTerminal = local.status !== 'in_progress'
  const serverTerminal = server.status !== 'in_progress'
  const sessionFields =
    localTerminal || isNewer(local.updatedAt, server.updatedAt)
      ? local
      : serverTerminal
        ? server
        : local

  const merged: SessionDetail = {
    ...server,
    status: sessionFields.status,
    startedAt: sessionFields.startedAt,
    finishedAt: sessionFields.finishedAt,
    perceivedEffort: sessionFields.perceivedEffort,
    notes: sessionFields.notes ?? server.notes,
    updatedAt: local.updatedAt ?? server.updatedAt,
    exercises,
  }
  return applyPendingPayload(merged, pending)
}

function setPayload(set: SessionSetDetail): Record<string, unknown> {
  return {
    load_kg: set.loadKg,
    reps: set.reps,
    duration_seconds: set.durationSeconds,
    rir: set.rir,
    is_completed: set.isCompleted,
    completed_at: set.completedAt,
  }
}

function sameSet(a: SessionSetDetail, b: SessionSetDetail): boolean {
  return (
    a.loadKg === b.loadKg &&
    a.reps === b.reps &&
    a.durationSeconds === b.durationSeconds &&
    a.rir === b.rir &&
    a.isCompleted === b.isCompleted &&
    a.completedAt === b.completedAt
  )
}

/**
 * Diferenças entre o detalhe mesclado e o servidor, como mutações para
 * reenfileirar. É a rede de segurança: edição que ficou só no snapshot
 * (app morto antes de enfileirar) volta para a fila na próxima abertura.
 */
export function diffSessionMutations(
  server: SessionDetail,
  merged: SessionDetail,
): MutationInput[] {
  const mutations: MutationInput[] = []
  const serverExercises = new Map(
    server.exercises.map((exercise) => [exercise.id, exercise]),
  )

  for (const exercise of merged.exercises) {
    const serverExercise = serverExercises.get(exercise.id)
    if (!serverExercise) continue
    if (
      exercise.status !== serverExercise.status ||
      exercise.notes !== serverExercise.notes
    ) {
      mutations.push({
        entity: 'session_exercises',
        entityId: exercise.id,
        operation: 'update',
        payload: { status: exercise.status, notes: exercise.notes },
      })
    }
    const serverSets = new Map(serverExercise.sets.map((set) => [set.id, set]))
    for (const set of exercise.sets) {
      const serverSet = serverSets.get(set.id)
      if (!serverSet) {
        mutations.push({
          entity: 'session_sets',
          entityId: set.id,
          operation: 'upsert',
          payload: {
            id: set.id,
            user_id: merged.userId,
            session_exercise_id: exercise.id,
            set_number: set.setNumber,
            set_type: set.setType,
            side: set.side,
            ...setPayload(set),
          },
        })
      } else if (!sameSet(set, serverSet)) {
        mutations.push({
          entity: 'session_sets',
          entityId: set.id,
          operation: 'update',
          payload: setPayload(set),
        })
      }
    }
  }

  if (
    merged.status !== server.status ||
    merged.startedAt !== server.startedAt ||
    merged.finishedAt !== server.finishedAt ||
    merged.perceivedEffort !== server.perceivedEffort ||
    merged.notes !== server.notes
  ) {
    mutations.push({
      entity: 'workout_sessions',
      entityId: merged.id,
      operation: 'update',
      payload: {
        status: merged.status,
        started_at: merged.startedAt,
        finished_at: merged.finishedAt,
        perceived_effort: merged.perceivedEffort,
        notes: merged.notes,
      },
    })
  }

  return mutations
}
