import { supabase } from '../../lib/supabase'
import type {
  ActivityRow,
  ExerciseRow,
  ExportData,
  ImportBatchRow,
  MeasurementRow,
  PlanAlternativeRow,
  PlanVersionRow,
  PlanWorkoutExerciseRow,
  PlanWorkoutRow,
  ProfileRow,
  SessionExerciseRow,
  SessionSetRow,
  WorkoutPlanRow,
  WorkoutSessionRow,
} from './export-utils'

/**
 * Busca de todos os dados do usuário para exportação/backup.
 * Todas as tabelas são lidas com paginação (o PostgREST corta em
 * 1000 linhas por padrão) e o RLS garante que só vêm linhas do
 * dono — exercícios do sistema (user_id null) vêm junto porque são
 * legíveis por autenticados e as prescrições apontam para eles.
 */

function client() {
  if (!supabase) throw new Error('Supabase não configurado.')
  return supabase
}

const PAGE_SIZE = 1000

/** Lê a tabela inteira em páginas, ordenando de forma estável. */
async function fetchAllRows<T>(
  table: string,
  columns: string,
  orderBy: string[],
): Promise<T[]> {
  const db = client()
  const rows: T[] = []
  for (let from = 0; ; from += PAGE_SIZE) {
    let query = db.from(table).select(columns)
    for (const column of orderBy) {
      query = query.order(column, { ascending: true })
    }
    const { data, error } = await query
      .range(from, from + PAGE_SIZE - 1)
      .returns<T[]>()
    if (error) throw error
    rows.push(...(data ?? []))
    if (!data || data.length < PAGE_SIZE) break
  }
  return rows
}

/** Colunas numeric podem vir como string do PostgREST: vira número. */
function toNumber(value: number | string | null): number | null {
  return value === null ? null : Number(value)
}

type WithNumeric<T, K extends keyof T> = Omit<T, K> & {
  [P in K]: number | string | null
}

export async function fetchExportData(): Promise<ExportData> {
  const db = client()

  const profilePromise = db
    .from('profiles')
    .select('id, display_name, timezone, created_at, updated_at')
    .maybeSingle()
    .returns<ProfileRow | null>()
    .then(({ data, error }) => {
      if (error) throw error
      return data
    })

  const [
    profile,
    exercises,
    plans,
    planVersions,
    planWorkouts,
    prescriptionsRaw,
    alternatives,
    sessions,
    sessionExercisesRaw,
    sessionSetsRaw,
    activitiesRaw,
    measurementsRaw,
    importBatches,
  ] = await Promise.all([
    profilePromise,
    fetchAllRows<ExerciseRow>(
      'exercises',
      'id, user_id, name, muscle_group, equipment, load_type, is_unilateral, notes, archived_at, created_at, updated_at',
      ['name', 'id'],
    ),
    fetchAllRows<WorkoutPlanRow>(
      'workout_plans',
      'id, name, goal, status, current_version_id, created_at, updated_at',
      ['created_at', 'id'],
    ),
    fetchAllRows<PlanVersionRow>(
      'plan_versions',
      'id, plan_id, version_number, source, notes, created_at',
      ['created_at', 'id'],
    ),
    fetchAllRows<PlanWorkoutRow>(
      'plan_workouts',
      'id, plan_version_id, code, name, focus, position, notes, created_at, updated_at',
      ['created_at', 'id'],
    ),
    fetchAllRows<WithNumeric<PlanWorkoutExerciseRow, 'target_rir'>>(
      'plan_workout_exercises',
      'id, plan_workout_id, exercise_id, position, group_key, target_sets, target_reps_min, target_reps_max, target_duration_seconds, rest_seconds, target_rir, notes, created_at, updated_at',
      ['created_at', 'id'],
    ),
    fetchAllRows<PlanAlternativeRow>(
      'plan_workout_exercise_alternatives',
      'id, plan_workout_exercise_id, exercise_id, position',
      ['plan_workout_exercise_id', 'position'],
    ),
    fetchAllRows<WorkoutSessionRow>(
      'workout_sessions',
      'id, plan_version_id, plan_workout_id, workout_code, workout_name, local_date, timezone, status, started_at, finished_at, perceived_effort, notes, created_at, updated_at',
      ['local_date', 'started_at', 'id'],
    ),
    fetchAllRows<WithNumeric<SessionExerciseRow, 'target_rir'>>(
      'session_exercises',
      'id, session_id, exercise_id, exercise_name, position, group_key, status, target_sets, target_reps_min, target_reps_max, target_duration_seconds, rest_seconds, target_rir, notes, created_at, updated_at',
      ['created_at', 'id'],
    ),
    fetchAllRows<WithNumeric<SessionSetRow, 'load_kg' | 'rir'>>(
      'session_sets',
      'id, session_exercise_id, set_number, set_type, side, reps, load_kg, rir, duration_seconds, is_completed, completed_at, notes, created_at, updated_at',
      ['created_at', 'id'],
    ),
    fetchAllRows<WithNumeric<ActivityRow, 'distance_meters'>>(
      'activity_logs',
      'id, activity_type, source, source_token_name, local_date, started_at, duration_seconds, distance_meters, intensity, notes, created_at, updated_at',
      ['local_date', 'created_at', 'id'],
    ),
    fetchAllRows<Omit<MeasurementRow, 'value'> & { value: number | string }>(
      'body_measurements',
      'id, measurement_type, source, source_token_name, value, unit, local_date, measured_at, notes, created_at',
      ['local_date', 'created_at', 'id'],
    ),
    fetchAllRows<ImportBatchRow>(
      'import_batches',
      'id, source, status, payload, error_message, plan_version_id, created_at',
      ['created_at', 'id'],
    ),
  ])

  return {
    profile,
    exercises,
    plans,
    planVersions,
    planWorkouts,
    prescriptions: prescriptionsRaw.map((row) => ({
      ...row,
      target_rir: toNumber(row.target_rir),
    })),
    alternatives,
    sessions,
    sessionExercises: sessionExercisesRaw.map((row) => ({
      ...row,
      target_rir: toNumber(row.target_rir),
    })),
    sessionSets: sessionSetsRaw.map((row) => ({
      ...row,
      load_kg: toNumber(row.load_kg),
      rir: toNumber(row.rir),
    })),
    activities: activitiesRaw.map((row) => ({
      ...row,
      distance_meters: toNumber(row.distance_meters),
    })),
    measurements: measurementsRaw.map((row) => ({
      ...row,
      value: Number(row.value),
    })),
    importBatches,
  }
}
