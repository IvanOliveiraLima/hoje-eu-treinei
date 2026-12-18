import type { PlanImport } from '../../domain/plan-import'
import type { PlanStatus } from '../../domain/types'
import { supabase } from '../../lib/supabase'

/**
 * Acesso a dados das fichas. Consultas em etapas (em vez de embeds
 * aninhados do PostgREST) porque workout_plans e plan_versions se
 * referenciam mutuamente, o que torna o embed ambíguo. O RLS garante
 * que só vêm linhas do dono.
 */

export interface PlanListItem {
  id: string
  name: string
  goal: string | null
  status: PlanStatus
  currentVersionNumber: number | null
  workoutCount: number
  createdAt: string
}

export interface PlanDetailExercise {
  id: string
  exerciseName: string
  isUnilateral: boolean
  position: number
  groupKey: string | null
  targetSets: number
  targetRepsMin: number | null
  targetRepsMax: number | null
  targetDurationSeconds: number | null
  restSeconds: number | null
  targetRir: number | null
  notes: string | null
  alternatives: string[]
}

export interface PlanDetailWorkout {
  id: string
  code: string
  name: string
  focus: string | null
  notes: string | null
  exercises: PlanDetailExercise[]
}

export interface PlanDetail {
  id: string
  name: string
  goal: string | null
  status: PlanStatus
  currentVersionNumber: number | null
  versionNotes: string | null
  createdAt: string
  workouts: PlanDetailWorkout[]
}

function client() {
  if (!supabase) throw new Error('Supabase não configurado.')
  return supabase
}

interface PlanRow {
  id: string
  name: string
  goal: string | null
  status: PlanStatus
  current_version_id: string | null
  created_at: string
}

export async function fetchPlans(): Promise<PlanListItem[]> {
  const db = client()
  const { data: plans, error } = await db
    .from('workout_plans')
    .select('id, name, goal, status, current_version_id, created_at')
    .eq('status', 'active')
    .order('created_at', { ascending: false })
    .returns<PlanRow[]>()
  if (error) throw error
  if (plans.length === 0) return []

  const versionIds = plans
    .map((plan) => plan.current_version_id)
    .filter((id): id is string => id !== null)

  const versionNumberById = new Map<string, number>()
  const workoutCountByVersion = new Map<string, number>()
  if (versionIds.length > 0) {
    const { data: versions, error: versionsError } = await db
      .from('plan_versions')
      .select('id, version_number')
      .in('id', versionIds)
      .returns<{ id: string; version_number: number }[]>()
    if (versionsError) throw versionsError
    for (const version of versions) {
      versionNumberById.set(version.id, version.version_number)
    }

    const { data: workouts, error: workoutsError } = await db
      .from('plan_workouts')
      .select('id, plan_version_id')
      .in('plan_version_id', versionIds)
      .returns<{ id: string; plan_version_id: string }[]>()
    if (workoutsError) throw workoutsError
    for (const workout of workouts) {
      workoutCountByVersion.set(
        workout.plan_version_id,
        (workoutCountByVersion.get(workout.plan_version_id) ?? 0) + 1,
      )
    }
  }

  return plans.map((plan) => ({
    id: plan.id,
    name: plan.name,
    goal: plan.goal,
    status: plan.status,
    currentVersionNumber: plan.current_version_id
      ? (versionNumberById.get(plan.current_version_id) ?? null)
      : null,
    workoutCount: plan.current_version_id
      ? (workoutCountByVersion.get(plan.current_version_id) ?? 0)
      : 0,
    createdAt: plan.created_at,
  }))
}

interface WorkoutRow {
  id: string
  code: string
  name: string
  focus: string | null
  notes: string | null
  position: number
}

interface PrescriptionRow {
  id: string
  plan_workout_id: string
  exercise_id: string
  position: number
  group_key: string | null
  target_sets: number
  target_reps_min: number | null
  target_reps_max: number | null
  target_duration_seconds: number | null
  rest_seconds: number | null
  target_rir: number | null
  notes: string | null
}

export async function fetchPlanDetail(
  planId: string,
): Promise<PlanDetail | null> {
  const db = client()
  const { data: plan, error } = await db
    .from('workout_plans')
    .select('id, name, goal, status, current_version_id, created_at')
    .eq('id', planId)
    .maybeSingle<PlanRow>()
  if (error) throw error
  if (!plan) return null

  let versionNumber: number | null = null
  let versionNotes: string | null = null
  let workouts: PlanDetailWorkout[] = []

  if (plan.current_version_id) {
    const { data: version, error: versionError } = await db
      .from('plan_versions')
      .select('id, version_number, notes')
      .eq('id', plan.current_version_id)
      .maybeSingle<{
        id: string
        version_number: number
        notes: string | null
      }>()
    if (versionError) throw versionError
    versionNumber = version?.version_number ?? null
    versionNotes = version?.notes ?? null

    const { data: workoutRows, error: workoutsError } = await db
      .from('plan_workouts')
      .select('id, code, name, focus, notes, position')
      .eq('plan_version_id', plan.current_version_id)
      .order('position', { ascending: true })
      .returns<WorkoutRow[]>()
    if (workoutsError) throw workoutsError

    workouts = await attachExercises(workoutRows)
  }

  return {
    id: plan.id,
    name: plan.name,
    goal: plan.goal,
    status: plan.status,
    currentVersionNumber: versionNumber,
    versionNotes,
    createdAt: plan.created_at,
    workouts,
  }
}

async function attachExercises(
  workoutRows: WorkoutRow[],
): Promise<PlanDetailWorkout[]> {
  const db = client()
  if (workoutRows.length === 0) return []

  const { data: prescriptions, error } = await db
    .from('plan_workout_exercises')
    .select(
      'id, plan_workout_id, exercise_id, position, group_key, target_sets, target_reps_min, target_reps_max, target_duration_seconds, rest_seconds, target_rir, notes',
    )
    .in(
      'plan_workout_id',
      workoutRows.map((w) => w.id),
    )
    .order('position', { ascending: true })
    .returns<PrescriptionRow[]>()
  if (error) throw error

  const { data: alternatives, error: alternativesError } = await db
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
  if (alternativesError) throw alternativesError

  const exerciseIds = [
    ...new Set([
      ...prescriptions.map((p) => p.exercise_id),
      ...alternatives.map((a) => a.exercise_id),
    ]),
  ]
  const exerciseById = new Map<
    string,
    { name: string; isUnilateral: boolean }
  >()
  if (exerciseIds.length > 0) {
    const { data: exercises, error: exercisesError } = await db
      .from('exercises')
      .select('id, name, is_unilateral')
      .in('id', exerciseIds)
      .returns<{ id: string; name: string; is_unilateral: boolean }[]>()
    if (exercisesError) throw exercisesError
    for (const exercise of exercises) {
      exerciseById.set(exercise.id, {
        name: exercise.name,
        isUnilateral: exercise.is_unilateral,
      })
    }
  }

  const alternativesByPrescription = new Map<string, string[]>()
  for (const alternative of alternatives) {
    const name = exerciseById.get(alternative.exercise_id)?.name
    if (!name) continue
    const list =
      alternativesByPrescription.get(alternative.plan_workout_exercise_id) ?? []
    list.push(name)
    alternativesByPrescription.set(alternative.plan_workout_exercise_id, list)
  }

  return workoutRows.map((workout) => ({
    id: workout.id,
    code: workout.code,
    name: workout.name,
    focus: workout.focus,
    notes: workout.notes,
    exercises: prescriptions
      .filter((p) => p.plan_workout_id === workout.id)
      .map((p) => ({
        id: p.id,
        exerciseName: exerciseById.get(p.exercise_id)?.name ?? 'Exercício',
        isUnilateral: exerciseById.get(p.exercise_id)?.isUnilateral ?? false,
        position: p.position,
        groupKey: p.group_key,
        targetSets: p.target_sets,
        targetRepsMin: p.target_reps_min,
        targetRepsMax: p.target_reps_max,
        targetDurationSeconds: p.target_duration_seconds,
        restSeconds: p.rest_seconds,
        targetRir: p.target_rir === null ? null : Number(p.target_rir),
        notes: p.notes,
        alternatives: alternativesByPrescription.get(p.id) ?? [],
      })),
  }))
}

/** Importa via RPC transacional e devolve o id da ficha criada. */
export type PlanImportSource = 'import_json' | 'import_markdown'

export async function importPlan(
  plan: PlanImport,
  source: PlanImportSource = 'import_json',
): Promise<string> {
  const db = client()
  // p_source só vai no Markdown (migration 0007); a chamada JSON segue
  // idêntica à de antes, sem depender da migration nova.
  const args =
    source === 'import_markdown'
      ? { p_payload: plan, p_source: source }
      : { p_payload: plan }
  const { data, error } = await db.rpc('import_workout_plan', args)
  if (error) throw error
  return data as string
}

/**
 * Salva ficha manual via RPC transacional: sem planId cria a ficha;
 * com planId cria uma nova versão dela (sessões passadas intactas).
 * Devolve o id da ficha.
 */
export async function savePlan(
  plan: PlanImport,
  planId?: string,
): Promise<string> {
  const db = client()
  const { data, error } = await db.rpc('save_workout_plan', {
    p_payload: plan,
    p_plan_id: planId ?? null,
  })
  if (error) throw error
  return data as string
}

export interface ExerciseCatalogItem {
  name: string
  isUnilateral: boolean
  isCustom: boolean
}

/**
 * Catálogo para sugestões no formulário manual: exercícios do sistema
 * + personalizados do usuário (o RLS já limita ao que ele pode ver).
 */
export async function fetchExerciseCatalog(): Promise<ExerciseCatalogItem[]> {
  const db = client()
  const { data, error } = await db
    .from('exercises')
    .select('name, is_unilateral, user_id')
    .is('archived_at', null)
    .order('name', { ascending: true })
    .returns<
      { name: string; is_unilateral: boolean; user_id: string | null }[]
    >()
  if (error) throw error
  return data.map((exercise) => ({
    name: exercise.name,
    isUnilateral: exercise.is_unilateral,
    isCustom: exercise.user_id !== null,
  }))
}

export async function archivePlan(planId: string): Promise<void> {
  const db = client()
  const { error } = await db
    .from('workout_plans')
    .update({ status: 'archived' })
    .eq('id', planId)
  if (error) throw error
}
