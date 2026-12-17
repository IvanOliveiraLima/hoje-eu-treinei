import type { SetSide } from '../../domain/types'
import { supabase } from '../../lib/supabase'
import {
  buildExerciseEvolutions,
  type EvolutionSet,
  type ExerciseEvolution,
  type ExerciseOccurrence,
  type PlanStructure,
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

interface ActivePlanRow {
  id: string
  name: string
  current_version_id: string | null
}

interface PlanWorkoutRow {
  id: string
  plan_version_id: string
  code: string
  name: string
  focus: string | null
  position: number
}

interface PrescriptionRow {
  plan_workout_id: string
  exercise_id: string
  position: number
}

/**
 * Estrutura das fichas ativas (versão atual: divisões e exercícios
 * prescritos, na ordem) para agrupar a lista da Evolução. Só o
 * exercício principal entra — alternativa prescrita não é prescrição
 * do grupo; se foi executada, aparece em "Fora das fichas atuais".
 */
export async function fetchActivePlanStructures(): Promise<PlanStructure[]> {
  const db = client()
  const { data: plans, error } = await db
    .from('workout_plans')
    .select('id, name, current_version_id')
    .eq('status', 'active')
    .order('created_at', { ascending: false })
    .returns<ActivePlanRow[]>()
  if (error) throw error

  const versionIds = plans
    .map((plan) => plan.current_version_id)
    .filter((id): id is string => id !== null)
  if (versionIds.length === 0) return []

  const { data: workouts, error: workoutsError } = await db
    .from('plan_workouts')
    .select('id, plan_version_id, code, name, focus, position')
    .in('plan_version_id', versionIds)
    .order('position', { ascending: true })
    .returns<PlanWorkoutRow[]>()
  if (workoutsError) throw workoutsError
  if (workouts.length === 0) return []

  const prescriptions: PrescriptionRow[] = []
  for (const chunk of chunks(
    workouts.map((workout) => workout.id),
    CHUNK_SIZE,
  )) {
    for (let from = 0; ; from += PAGE_SIZE) {
      const { data, error: prescriptionsError } = await db
        .from('plan_workout_exercises')
        .select('plan_workout_id, exercise_id, position')
        .in('plan_workout_id', chunk)
        .order('position', { ascending: true })
        .range(from, from + PAGE_SIZE - 1)
        .returns<PrescriptionRow[]>()
      if (prescriptionsError) throw prescriptionsError
      prescriptions.push(...(data ?? []))
      if (!data || data.length < PAGE_SIZE) break
    }
  }

  const exerciseIds = [...new Set(prescriptions.map((p) => p.exercise_id))]
  const nameByExerciseId = new Map<string, string>()
  for (const chunk of chunks(exerciseIds, CHUNK_SIZE)) {
    const { data: exercises, error: exercisesError } = await db
      .from('exercises')
      .select('id, name')
      .in('id', chunk)
      .returns<{ id: string; name: string }[]>()
    if (exercisesError) throw exercisesError
    for (const exercise of exercises) {
      nameByExerciseId.set(exercise.id, exercise.name)
    }
  }

  const workoutsByVersion = new Map<string, PlanWorkoutRow[]>()
  for (const workout of workouts) {
    const list = workoutsByVersion.get(workout.plan_version_id) ?? []
    list.push(workout)
    workoutsByVersion.set(workout.plan_version_id, list)
  }
  const prescriptionsByWorkout = new Map<string, PrescriptionRow[]>()
  for (const prescription of prescriptions) {
    const list = prescriptionsByWorkout.get(prescription.plan_workout_id) ?? []
    list.push(prescription)
    prescriptionsByWorkout.set(prescription.plan_workout_id, list)
  }

  return plans.flatMap((plan) => {
    if (!plan.current_version_id) return []
    const planWorkouts = workoutsByVersion.get(plan.current_version_id) ?? []
    if (planWorkouts.length === 0) return []
    return [
      {
        id: plan.id,
        name: plan.name,
        workouts: planWorkouts.map((workout) => ({
          id: workout.id,
          code: workout.code,
          name: workout.name,
          focus: workout.focus,
          position: workout.position,
          exercises: (prescriptionsByWorkout.get(workout.id) ?? []).map(
            (prescription) => ({
              exerciseId: prescription.exercise_id,
              name:
                nameByExerciseId.get(prescription.exercise_id) ?? 'Exercício',
              position: prescription.position,
            }),
          ),
        })),
      },
    ]
  })
}
