import type {
  SessionExerciseStatus,
  SessionStatus,
  SetSide,
  SetType,
} from '../../domain/types'
import { db } from '../../lib/db'
import { supabase } from '../../lib/supabase'
import { diffSessionMutations, mergeSessionDetail } from './session-merge'
import {
  enqueueMutation,
  flushPendingMutations,
  listPendingMutations,
} from './sync'
import {
  compareSessionChronology,
  deviceTimezone,
  localDateInTimezone,
  neutralStartedAtIso,
  sessionVolume,
} from './session-utils'

/**
 * Acesso a dados das sessões. Consultas em etapas tipadas (como em
 * plans-api); o RLS garante que só vêm linhas do dono. Edições da sessão
 * ativa passam por sync.ts (grava ou enfileira offline).
 */

export interface SessionSetDetail {
  id: string
  setNumber: number
  setType: SetType
  side: SetSide
  reps: number | null
  loadKg: number | null
  rir: number | null
  durationSeconds: number | null
  isCompleted: boolean
  completedAt: string | null
  notes: string | null
  /** Última edição conhecida (servidor ou aparelho), para o merge. */
  updatedAt?: string
}

export interface LastPerformanceSet {
  setNumber: number
  side: SetSide
  loadKg: number | null
  reps: number | null
  durationSeconds: number | null
  rir: number | null
}

export interface LastPerformance {
  localDate: string
  sets: LastPerformanceSet[]
}

export interface SessionExerciseDetail {
  id: string
  exerciseId: string | null
  exerciseName: string
  position: number
  groupKey: string | null
  status: SessionExerciseStatus
  targetSets: number | null
  targetRepsMin: number | null
  targetRepsMax: number | null
  targetDurationSeconds: number | null
  restSeconds: number | null
  targetRir: number | null
  notes: string | null
  alternatives: string[]
  lastPerformance: LastPerformance | null
  updatedAt?: string
  sets: SessionSetDetail[]
}

export interface SessionDetail {
  id: string
  userId: string
  planVersionId: string | null
  planWorkoutId: string | null
  workoutCode: string | null
  workoutName: string
  localDate: string
  timezone: string
  status: SessionStatus
  startedAt: string
  finishedAt: string | null
  perceivedEffort: number | null
  notes: string | null
  createdAt: string
  updatedAt?: string
  exercises: SessionExerciseDetail[]
}

export interface SessionSummary {
  id: string
  workoutCode: string | null
  workoutName: string
  localDate: string
  status: SessionStatus
  startedAt: string
  finishedAt: string | null
  perceivedEffort: number | null
  createdAt: string
  planWorkoutId: string | null
  volumeKg: number
  completedSets: number
}

function client() {
  if (!supabase) throw new Error('Supabase não configurado.')
  return supabase
}

const SESSION_COLUMNS =
  'id, user_id, plan_version_id, plan_workout_id, workout_code, workout_name, local_date, timezone, status, started_at, finished_at, perceived_effort, notes, created_at, updated_at'

interface SessionRow {
  id: string
  user_id: string
  plan_version_id: string | null
  plan_workout_id: string | null
  workout_code: string | null
  workout_name: string
  local_date: string
  timezone: string
  status: SessionStatus
  started_at: string
  finished_at: string | null
  perceived_effort: number | null
  notes: string | null
  created_at: string
  updated_at: string
}

interface SessionExerciseRow {
  id: string
  exercise_id: string | null
  exercise_name: string
  position: number
  group_key: string | null
  status: SessionExerciseStatus
  target_sets: number | null
  target_reps_min: number | null
  target_reps_max: number | null
  target_duration_seconds: number | null
  rest_seconds: number | null
  target_rir: number | null
  notes: string | null
  updated_at: string
}

interface SessionSetRow {
  id: string
  session_exercise_id: string
  set_number: number
  set_type: SetType
  side: SetSide
  reps: number | null
  load_kg: number | null
  rir: number | null
  duration_seconds: number | null
  is_completed: boolean
  completed_at: string | null
  notes: string | null
  updated_at: string
}

function mapSet(row: SessionSetRow): SessionSetDetail {
  return {
    id: row.id,
    setNumber: row.set_number,
    setType: row.set_type,
    side: row.side,
    reps: row.reps,
    loadKg: row.load_kg === null ? null : Number(row.load_kg),
    rir: row.rir === null ? null : Number(row.rir),
    durationSeconds: row.duration_seconds,
    isCompleted: row.is_completed,
    completedAt: row.completed_at,
    notes: row.notes,
    updatedAt: row.updated_at,
  }
}

/** Sessão em andamento mais recente, se houver. */
export async function fetchActiveSession(): Promise<SessionSummary | null> {
  const summaries = await fetchSessionSummaries(['in_progress'], 1)
  return summaries[0] ?? null
}

export async function fetchHistory(): Promise<SessionSummary[]> {
  // Só concluídas: sessão cancelada é ruído (apagada após 7 dias),
  // mas é ruído de engano/teste e não aparece no Histórico.
  return fetchSessionSummaries(['completed'], 50)
}

export async function fetchLastCompletedSession(): Promise<SessionSummary | null> {
  const summaries = await fetchSessionSummaries(['completed'], 1)
  return summaries[0] ?? null
}

async function fetchSessionSummaries(
  statuses: SessionStatus[],
  limit: number,
): Promise<SessionSummary[]> {
  const dbClient = client()
  const { data: sessions, error } = await dbClient
    .from('workout_sessions')
    .select(SESSION_COLUMNS)
    .in('status', statuses)
    // Ordena pela data do treino, não pela de criação: sessão
    // retroativa de ontem fica atrás da de hoje no histórico, na
    // rotação e no "último treino".
    .order('local_date', { ascending: false })
    .order('started_at', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(limit)
    .returns<SessionRow[]>()
  if (error) throw error
  if (sessions.length === 0) return []

  const { data: exercises, error: exercisesError } = await dbClient
    .from('session_exercises')
    .select('id, session_id')
    .in(
      'session_id',
      sessions.map((s) => s.id),
    )
    .returns<{ id: string; session_id: string }[]>()
  if (exercisesError) throw exercisesError

  const sessionByExercise = new Map(exercises.map((e) => [e.id, e.session_id]))
  const volumeBySession = new Map<string, number>()
  const completedBySession = new Map<string, number>()

  if (exercises.length > 0) {
    const { data: sets, error: setsError } = await dbClient
      .from('session_sets')
      .select('session_exercise_id, load_kg, reps, is_completed')
      .in(
        'session_exercise_id',
        exercises.map((e) => e.id),
      )
      .returns<
        {
          session_exercise_id: string
          load_kg: number | null
          reps: number | null
          is_completed: boolean
        }[]
      >()
    if (setsError) throw setsError

    const setsBySession = new Map<string, SessionSetDetail[]>()
    for (const set of sets) {
      const sessionId = sessionByExercise.get(set.session_exercise_id)
      if (!sessionId) continue
      const list = setsBySession.get(sessionId) ?? []
      list.push({
        id: '',
        setNumber: 0,
        setType: 'working',
        side: 'both',
        reps: set.reps,
        loadKg: set.load_kg === null ? null : Number(set.load_kg),
        rir: null,
        durationSeconds: null,
        isCompleted: set.is_completed,
        completedAt: null,
        notes: null,
      })
      setsBySession.set(sessionId, list)
      if (set.is_completed) {
        completedBySession.set(
          sessionId,
          (completedBySession.get(sessionId) ?? 0) + 1,
        )
      }
    }
    for (const [sessionId, list] of setsBySession) {
      volumeBySession.set(sessionId, sessionVolume(list))
    }
  }

  return sessions.map((session) => ({
    id: session.id,
    workoutCode: session.workout_code,
    workoutName: session.workout_name,
    localDate: session.local_date,
    status: session.status,
    startedAt: session.started_at,
    finishedAt: session.finished_at,
    perceivedEffort: session.perceived_effort,
    createdAt: session.created_at,
    planWorkoutId: session.plan_workout_id,
    volumeKg: volumeBySession.get(session.id) ?? 0,
    completedSets: completedBySession.get(session.id) ?? 0,
  }))
}

/**
 * Inicia a sessão copiando o treino da ficha (RPC transacional).
 * Exige internet nesta etapa. O UUID nasce no cliente: repetir a
 * chamada com o mesmo id devolve a sessão existente.
 *
 * Com `localDate` no passado é um registro retroativo: a RPC já
 * aceita a data, e em seguida ajustamos o started_at para o meio-dia
 * daquele dia (a RPC grava "agora"), para duração e histórico não
 * distorcerem. Se o ajuste falhar, a finalização retroativa corrige
 * started_at/finished_at de novo.
 */
export async function startSession(
  planWorkoutId: string,
  localDate?: string,
): Promise<string> {
  const dbClient = client()
  const sessionId = crypto.randomUUID()
  const timezone = deviceTimezone()
  const today = localDateInTimezone(new Date(), timezone)
  const sessionLocalDate = localDate ?? today
  const { data, error } = await dbClient.rpc('start_workout_session', {
    p_plan_workout_id: planWorkoutId,
    p_session_id: sessionId,
    p_local_date: sessionLocalDate,
    p_timezone: timezone,
  })
  if (error) throw error
  const createdSessionId = data as string
  if (sessionLocalDate < today) {
    await dbClient
      .from('workout_sessions')
      .update({ started_at: neutralStartedAtIso(sessionLocalDate) })
      .eq('id', createdSessionId)
    // Erro aqui não bloqueia: a tela da sessão reconhece o retroativo
    // por local_date < data de criação e a finalização realinha os
    // horários.
  }
  return createdSessionId
}

export async function fetchSessionDetail(
  sessionId: string,
): Promise<SessionDetail | null> {
  const dbClient = client()
  const { data: session, error } = await dbClient
    .from('workout_sessions')
    .select(SESSION_COLUMNS)
    .eq('id', sessionId)
    .maybeSingle<SessionRow>()
  if (error) throw error
  if (!session) return null

  const { data: exerciseRows, error: exercisesError } = await dbClient
    .from('session_exercises')
    .select(
      'id, exercise_id, exercise_name, position, group_key, status, target_sets, target_reps_min, target_reps_max, target_duration_seconds, rest_seconds, target_rir, notes, updated_at',
    )
    .eq('session_id', sessionId)
    .order('position', { ascending: true })
    .returns<SessionExerciseRow[]>()
  if (exercisesError) throw exercisesError

  const setsByExercise = new Map<string, SessionSetDetail[]>()
  if (exerciseRows.length > 0) {
    const { data: setRows, error: setsError } = await dbClient
      .from('session_sets')
      .select(
        'id, session_exercise_id, set_number, set_type, side, reps, load_kg, rir, duration_seconds, is_completed, completed_at, notes, updated_at',
      )
      .in(
        'session_exercise_id',
        exerciseRows.map((e) => e.id),
      )
      .order('set_number', { ascending: true })
      .returns<SessionSetRow[]>()
    if (setsError) throw setsError
    for (const row of setRows) {
      const list = setsByExercise.get(row.session_exercise_id) ?? []
      list.push(mapSet(row))
      setsByExercise.set(row.session_exercise_id, list)
    }
    for (const list of setsByExercise.values()) {
      list.sort(
        (a, b) =>
          a.setNumber - b.setNumber || sideOrder(a.side) - sideOrder(b.side),
      )
    }
  }

  const alternativesByPosition = await fetchAlternativesByPosition(session)
  const lastByExerciseId = await fetchLastPerformances(session, exerciseRows)

  return {
    id: session.id,
    userId: session.user_id,
    planVersionId: session.plan_version_id,
    planWorkoutId: session.plan_workout_id,
    workoutCode: session.workout_code,
    workoutName: session.workout_name,
    localDate: session.local_date,
    timezone: session.timezone,
    status: session.status,
    startedAt: session.started_at,
    finishedAt: session.finished_at,
    perceivedEffort: session.perceived_effort,
    notes: session.notes,
    createdAt: session.created_at,
    updatedAt: session.updated_at,
    exercises: exerciseRows.map((row) => ({
      id: row.id,
      exerciseId: row.exercise_id,
      exerciseName: row.exercise_name,
      position: row.position,
      groupKey: row.group_key,
      status: row.status,
      targetSets: row.target_sets,
      targetRepsMin: row.target_reps_min,
      targetRepsMax: row.target_reps_max,
      targetDurationSeconds: row.target_duration_seconds,
      restSeconds: row.rest_seconds,
      targetRir: row.target_rir === null ? null : Number(row.target_rir),
      notes: row.notes,
      updatedAt: row.updated_at,
      alternatives: alternativesByPosition.get(row.position) ?? [],
      lastPerformance: row.exercise_id
        ? (lastByExerciseId.get(row.exercise_id) ?? null)
        : null,
      sets: setsByExercise.get(row.id) ?? [],
    })),
  }
}

function sideOrder(side: SetSide): number {
  return side === 'left' ? 0 : side === 'right' ? 1 : 0
}

/**
 * Alternativas não são copiadas para a sessão; buscamos na prescrição
 * de origem, casando pela posição. Se a ficha mudou depois, a lista é
 * a da versão de origem da sessão (plan_workout_id é dela).
 */
async function fetchAlternativesByPosition(
  session: SessionRow,
): Promise<Map<number, string[]>> {
  const result = new Map<number, string[]>()
  if (!session.plan_workout_id) return result
  const dbClient = client()

  const { data: prescriptions, error } = await dbClient
    .from('plan_workout_exercises')
    .select('id, position')
    .eq('plan_workout_id', session.plan_workout_id)
    .returns<{ id: string; position: number }[]>()
  if (error || prescriptions.length === 0) return result

  const { data: alternatives, error: alternativesError } = await dbClient
    .from('plan_workout_exercise_alternatives')
    .select('plan_workout_exercise_id, exercise_id, position')
    .in(
      'plan_workout_exercise_id',
      prescriptions.map((p) => p.id),
    )
    .order('position', { ascending: true })
    .returns<
      {
        plan_workout_exercise_id: string
        exercise_id: string
        position: number
      }[]
    >()
  if (alternativesError || alternatives.length === 0) return result

  const { data: exercises, error: exercisesError } = await dbClient
    .from('exercises')
    .select('id, name')
    .in('id', [...new Set(alternatives.map((a) => a.exercise_id))])
    .returns<{ id: string; name: string }[]>()
  if (exercisesError) return result

  const nameById = new Map(exercises.map((e) => [e.id, e.name]))
  const positionByPrescription = new Map(
    prescriptions.map((p) => [p.id, p.position]),
  )
  for (const alternative of alternatives) {
    const position = positionByPrescription.get(
      alternative.plan_workout_exercise_id,
    )
    const name = nameById.get(alternative.exercise_id)
    if (position === undefined || !name) continue
    const list = result.get(position) ?? []
    list.push(name)
    result.set(position, list)
  }
  return result
}

/**
 * Última performance de cada exercício: a sessão concluída mais recente
 * (antes desta) em que ele apareceu, com as séries concluídas.
 */
async function fetchLastPerformances(
  session: SessionRow,
  exerciseRows: SessionExerciseRow[],
): Promise<Map<string, LastPerformance>> {
  const result = new Map<string, LastPerformance>()
  const exerciseIds = [
    ...new Set(
      exerciseRows
        .map((row) => row.exercise_id)
        .filter((id): id is string => id !== null),
    ),
  ]
  if (exerciseIds.length === 0) return result
  const dbClient = client()

  const { data: pastExercises, error } = await dbClient
    .from('session_exercises')
    .select('id, session_id, exercise_id')
    .in('exercise_id', exerciseIds)
    .neq('session_id', session.id)
    .returns<{ id: string; session_id: string; exercise_id: string }[]>()
  if (error || pastExercises.length === 0) return result

  const { data: completedSessions, error: sessionsError } = await dbClient
    .from('workout_sessions')
    .select('id, local_date, started_at')
    .in('id', [...new Set(pastExercises.map((e) => e.session_id))])
    .eq('status', 'completed')
    .returns<{ id: string; local_date: string; started_at: string }[]>()
  if (sessionsError || completedSessions.length === 0) return result

  // "Última vez" é cronológica pela data do treino: uma sessão
  // retroativa de ontem conta como última performance de hoje, e uma
  // sessão de hoje não entra como referência ao registrar ontem.
  const current = {
    localDate: session.local_date,
    startedAt: session.started_at,
  }
  const pastSessions = completedSessions
    .filter(
      (candidate) =>
        compareSessionChronology(
          { localDate: candidate.local_date, startedAt: candidate.started_at },
          current,
        ) < 0,
    )
    .sort((a, b) =>
      compareSessionChronology(
        { localDate: b.local_date, startedAt: b.started_at },
        { localDate: a.local_date, startedAt: a.started_at },
      ),
    )
  if (pastSessions.length === 0) return result

  const sessionRank = new Map(pastSessions.map((s, index) => [s.id, index]))
  const localDateBySession = new Map(
    pastSessions.map((s) => [s.id, s.local_date]),
  )

  // Para cada exercício, a ocorrência na sessão concluída mais recente.
  const bestByExerciseId = new Map<
    string,
    { sessionExerciseId: string; sessionId: string }
  >()
  for (const past of pastExercises) {
    const rank = sessionRank.get(past.session_id)
    if (rank === undefined) continue
    const current = bestByExerciseId.get(past.exercise_id)
    if (!current || rank < (sessionRank.get(current.sessionId) ?? Infinity)) {
      bestByExerciseId.set(past.exercise_id, {
        sessionExerciseId: past.id,
        sessionId: past.session_id,
      })
    }
  }
  if (bestByExerciseId.size === 0) return result

  const { data: setRows, error: setsError } = await dbClient
    .from('session_sets')
    .select(
      'session_exercise_id, set_number, side, load_kg, reps, duration_seconds, rir, is_completed',
    )
    .in(
      'session_exercise_id',
      [...bestByExerciseId.values()].map((b) => b.sessionExerciseId),
    )
    .eq('is_completed', true)
    .order('set_number', { ascending: true })
    .returns<
      {
        session_exercise_id: string
        set_number: number
        side: SetSide
        load_kg: number | null
        reps: number | null
        duration_seconds: number | null
        rir: number | null
        is_completed: boolean
      }[]
    >()
  if (setsError) return result

  const setsBySessionExercise = new Map<string, LastPerformanceSet[]>()
  for (const row of setRows) {
    const list = setsBySessionExercise.get(row.session_exercise_id) ?? []
    list.push({
      setNumber: row.set_number,
      side: row.side,
      loadKg: row.load_kg === null ? null : Number(row.load_kg),
      reps: row.reps,
      durationSeconds: row.duration_seconds,
      rir: row.rir === null ? null : Number(row.rir),
    })
    setsBySessionExercise.set(row.session_exercise_id, list)
  }

  for (const [exerciseId, best] of bestByExerciseId) {
    const sets = setsBySessionExercise.get(best.sessionExerciseId) ?? []
    if (sets.length === 0) continue
    result.set(exerciseId, {
      localDate: localDateBySession.get(best.sessionId) ?? '',
      sets,
    })
  }
  return result
}

/**
 * Cópia local da sessão: IndexedDB + espelho síncrono no localStorage.
 * O espelho existe porque a escrita no IndexedDB é assíncrona — se o
 * Android matar o PWA logo após um toque, a edição precisa já estar
 * gravada. localStorage.setItem é síncrono e a sessão é pequena.
 */
const SNAPSHOT_KEY_PREFIX = 'hoje-eu-treinei:session-snapshot:'

interface SnapshotEnvelope {
  updatedAt: number
  detail: SessionDetail
}

function saveSnapshotMirror(detail: SessionDetail): void {
  try {
    const envelope: SnapshotEnvelope = { updatedAt: Date.now(), detail }
    window.localStorage.setItem(
      SNAPSHOT_KEY_PREFIX + detail.id,
      JSON.stringify(envelope),
    )
  } catch {
    // Espelho é best-effort (quota/modo privado); o IndexedDB continua.
  }
}

function loadSnapshotMirror(sessionId: string): SnapshotEnvelope | null {
  try {
    const raw = window.localStorage.getItem(SNAPSHOT_KEY_PREFIX + sessionId)
    if (!raw) return null
    const parsed = JSON.parse(raw) as SnapshotEnvelope
    return parsed?.detail?.id === sessionId ? parsed : null
  } catch {
    return null
  }
}

/** Guarda a cópia local da sessão para reabrir offline. */
export async function saveSessionSnapshot(
  detail: SessionDetail,
): Promise<void> {
  // Primeiro o espelho síncrono: mesmo que o app morra no próximo
  // instante, a edição já está no aparelho.
  saveSnapshotMirror(detail)
  try {
    await db.sessionSnapshots.put({
      sessionId: detail.id,
      userId: detail.userId,
      data: detail,
      updatedAt: Date.now(),
    })
  } catch {
    // Cache é best-effort; falhar aqui não pode travar o treino.
  }
}

export async function loadSessionSnapshot(
  sessionId: string,
): Promise<SessionDetail | null> {
  const mirror = loadSnapshotMirror(sessionId)
  try {
    const snapshot = await db.sessionSnapshots.get(sessionId)
    const fromDb = snapshot
      ? {
          updatedAt: snapshot.updatedAt,
          detail: snapshot.data as SessionDetail,
        }
      : null
    if (mirror && fromDb) {
      return mirror.updatedAt >= fromDb.updatedAt
        ? mirror.detail
        : fromDb.detail
    }
    return mirror?.detail ?? fromDb?.detail ?? null
  } catch {
    return mirror?.detail ?? null
  }
}

/**
 * Detalhe mesclado servidor × aparelho. A resposta do servidor NUNCA
 * sobrescreve o que foi preenchido no dispositivo: o snapshot local é
 * mesclado por cima (session-merge.ts), as diferenças voltam para a
 * fila de sincronização e o snapshot guardado é o resultado mesclado.
 * Sem internet, vale a cópia local.
 */
export async function fetchSessionDetailWithCache(
  sessionId: string,
): Promise<{ detail: SessionDetail | null; fromCache: boolean }> {
  const local = await loadSessionSnapshot(sessionId)
  try {
    const server = await fetchSessionDetail(sessionId)
    if (!server) return { detail: local, fromCache: local !== null }
    const pending = await listPendingMutations()
    const merged = mergeSessionDetail(server, local, pending)
    await saveSessionSnapshot(merged)
    // Rede de segurança: edição que ficou só no snapshot (app morto
    // antes de enfileirar) volta para a fila e tenta subir agora.
    const diffs = diffSessionMutations(server, merged)
    for (const diff of diffs) {
      await enqueueMutation(diff)
    }
    if (diffs.length > 0 && navigator.onLine) {
      void flushPendingMutations()
    }
    return { detail: merged, fromCache: false }
  } catch (error) {
    if (local) return { detail: local, fromCache: true }
    throw error
  }
}
