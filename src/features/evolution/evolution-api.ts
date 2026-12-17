import type { SetSide } from '../../domain/types'
import { supabase } from '../../lib/supabase'
import {
  buildExerciseEvolutions,
  type EvolutionSet,
  type ExerciseEvolution,
  type ExerciseOccurrence,
} from './evolution-utils'

/**
 * Dados da evolução por exercício: só sessões concluídas e séries
 * concluídas de trabalho (aquecimento fora). Consultas em etapas
 * tipadas com paginação — o histórico pessoal pode passar do limite
 * padrão de 1000 linhas do PostgREST com o tempo. O RLS garante que
 * só vêm linhas do dono. Sem migration: as tabelas de sessão já têm
 * tudo (exercise_id, snapshot de nome, lado, carga/reps/tempo).
 */

function client() {
  if (!supabase) throw new Error('Supabase não configurado.')
  return supabase
}

const PAGE_SIZE = 1000
const CHUNK_SIZE = 100

function chunks<T>(items: T[], size: number): T[][] {
  const result: T[][] = []
  for (let index = 0; index < items.length; index += size) {
    result.push(items.slice(index, index + size))
  }
  return result
}

interface CompletedSessionRow {
  id: string
  local_date: string
  started_at: string
  workout_code: string | null
  workout_name: string
}

interface SessionExerciseRow {
  id: string
  session_id: string
  exercise_id: string
  exercise_name: string
}

interface SessionSetRow {
  session_exercise_id: string
  set_number: number
  side: SetSide
  reps: number | null
  load_kg: number | null
  rir: number | null
  duration_seconds: number | null
}

async function fetchCompletedSessions(): Promise<CompletedSessionRow[]> {
  const db = client()
  const sessions: CompletedSessionRow[] = []
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await db
      .from('workout_sessions')
      .select('id, local_date, started_at, workout_code, workout_name')
      .eq('status', 'completed')
      .order('local_date', { ascending: true })
      .order('started_at', { ascending: true })
      .order('id', { ascending: true })
      .range(from, from + PAGE_SIZE - 1)
      .returns<CompletedSessionRow[]>()
    if (error) throw error
    sessions.push(...(data ?? []))
    if (!data || data.length < PAGE_SIZE) break
  }
  return sessions
}

async function fetchSessionExercises(
  sessionIds: string[],
): Promise<SessionExerciseRow[]> {
  const db = client()
  const exercises: SessionExerciseRow[] = []
  for (const chunk of chunks(sessionIds, CHUNK_SIZE)) {
    for (let from = 0; ; from += PAGE_SIZE) {
      const { data, error } = await db
        .from('session_exercises')
        .select('id, session_id, exercise_id, exercise_name')
        .in('session_id', chunk)
        .not('exercise_id', 'is', null)
        .order('id', { ascending: true })
        .range(from, from + PAGE_SIZE - 1)
        .returns<SessionExerciseRow[]>()
      if (error) throw error
      exercises.push(...(data ?? []))
      if (!data || data.length < PAGE_SIZE) break
    }
  }
  return exercises
}

async function fetchCompletedSets(
  sessionExerciseIds: string[],
): Promise<SessionSetRow[]> {
  const db = client()
  const sets: SessionSetRow[] = []
  for (const chunk of chunks(sessionExerciseIds, CHUNK_SIZE)) {
    for (let from = 0; ; from += PAGE_SIZE) {
      const { data, error } = await db
        .from('session_sets')
        .select(
          'session_exercise_id, set_number, side, reps, load_kg, rir, duration_seconds',
        )
        .in('session_exercise_id', chunk)
        .eq('is_completed', true)
        .eq('set_type', 'working')
        .order('id', { ascending: true })
        .range(from, from + PAGE_SIZE - 1)
        .returns<SessionSetRow[]>()
      if (error) throw error
      sets.push(...(data ?? []))
      if (!data || data.length < PAGE_SIZE) break
    }
  }
  return sets
}

export async function fetchExerciseEvolutions(): Promise<ExerciseEvolution[]> {
  const sessions = await fetchCompletedSessions()
  if (sessions.length === 0) return []

  const sessionById = new Map(sessions.map((session) => [session.id, session]))
  const exercises = await fetchSessionExercises(sessions.map((s) => s.id))
  if (exercises.length === 0) return []

  const sets = await fetchCompletedSets(exercises.map((e) => e.id))
  const setsByExercise = new Map<string, EvolutionSet[]>()
  for (const row of sets) {
    const list = setsByExercise.get(row.session_exercise_id) ?? []
    list.push({
      setNumber: row.set_number,
      side: row.side,
      loadKg: row.load_kg === null ? null : Number(row.load_kg),
      reps: row.reps,
      rir: row.rir === null ? null : Number(row.rir),
      durationSeconds: row.duration_seconds,
    })
    setsByExercise.set(row.session_exercise_id, list)
  }

  const occurrences: ExerciseOccurrence[] = []
  for (const exercise of exercises) {
    const session = sessionById.get(exercise.session_id)
    const exerciseSets = setsByExercise.get(exercise.id) ?? []
    if (!session || exerciseSets.length === 0) continue
    occurrences.push({
      exerciseId: exercise.exercise_id,
      exerciseName: exercise.exercise_name,
      sessionId: session.id,
      localDate: session.local_date,
      startedAt: session.started_at,
      workoutCode: session.workout_code,
      workoutName: session.workout_name,
      sets: exerciseSets,
    })
  }

  return buildExerciseEvolutions(occurrences)
}
