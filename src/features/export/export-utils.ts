import {
  intensityLabel,
  type ActivityIntensity,
} from '../activities/activity-utils'
import { MEASUREMENT_TYPES } from '../measurements/measurement-utils'

/**
 * Exportação de dados: montagem do backup JSON e dos CSVs.
 *
 * O JSON é o backup íntegro e restaurável no futuro: ids preservados,
 * fichas com todas as versões/divisões/prescrições/alternativas,
 * sessões (inclusive canceladas) com exercícios e séries, medidas,
 * atividades, exercícios do catálogo visível e perfil. O formato está
 * documentado em docs/EXPORT.md; a restauração ainda não existe.
 *
 * Os CSVs são para planilha (Excel pt-BR): separador ";", BOM UTF-8,
 * decimal com vírgula e cabeçalhos em português.
 */

// ---------------------------------------------------------------------
// Linhas cruas das tabelas (como vêm do Supabase, números já convertidos)
// ---------------------------------------------------------------------

export interface ProfileRow {
  id: string
  display_name: string | null
  timezone: string
  created_at: string
  updated_at: string
}

export interface ExerciseRow {
  id: string
  user_id: string | null
  name: string
  muscle_group: string | null
  equipment: string | null
  load_type: string
  is_unilateral: boolean
  notes: string | null
  archived_at: string | null
  created_at: string
  updated_at: string
}

export interface WorkoutPlanRow {
  id: string
  name: string
  goal: string | null
  status: string
  current_version_id: string | null
  created_at: string
  updated_at: string
}

export interface PlanVersionRow {
  id: string
  plan_id: string
  version_number: number
  source: string
  notes: string | null
  created_at: string
}

export interface PlanWorkoutRow {
  id: string
  plan_version_id: string
  code: string
  name: string
  focus: string | null
  position: number
  notes: string | null
  created_at: string
  updated_at: string
}

export interface PlanWorkoutExerciseRow {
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
  created_at: string
  updated_at: string
}

export interface PlanAlternativeRow {
  id: string
  plan_workout_exercise_id: string
  exercise_id: string
  position: number
}

export interface WorkoutSessionRow {
  id: string
  plan_version_id: string | null
  plan_workout_id: string | null
  workout_code: string | null
  workout_name: string
  local_date: string
  timezone: string
  status: string
  started_at: string
  finished_at: string | null
  perceived_effort: number | null
  notes: string | null
  created_at: string
  updated_at: string
}

export interface SessionExerciseRow {
  id: string
  session_id: string
  exercise_id: string | null
  exercise_name: string
  position: number
  group_key: string | null
  status: string
  target_sets: number | null
  target_reps_min: number | null
  target_reps_max: number | null
  target_duration_seconds: number | null
  rest_seconds: number | null
  target_rir: number | null
  notes: string | null
  created_at: string
  updated_at: string
}

export interface SessionSetRow {
  id: string
  session_exercise_id: string
  set_number: number
  set_type: string
  side: string
  reps: number | null
  load_kg: number | null
  rir: number | null
  duration_seconds: number | null
  is_completed: boolean
  completed_at: string | null
  notes: string | null
  created_at: string
  updated_at: string
}

export interface ActivityRow {
  id: string
  activity_type: string
  /** Origem (migration 0010): manual ou agent. */
  source?: string
  source_token_name?: string | null
  local_date: string
  started_at: string | null
  duration_seconds: number | null
  distance_meters: number | null
  intensity: string | null
  notes: string | null
  created_at: string
  updated_at: string
}

export interface MeasurementRow {
  id: string
  measurement_type: string
  /** Origem (migration 0010): manual ou agent. */
  source?: string
  source_token_name?: string | null
  value: number
  unit: string
  local_date: string
  measured_at: string
  notes: string | null
  created_at: string
}

export interface ImportBatchRow {
  id: string
  source: string
  status: string
  payload: unknown
  error_message: string | null
  plan_version_id: string | null
  created_at: string
}

export interface ExportData {
  profile: ProfileRow | null
  exercises: ExerciseRow[]
  plans: WorkoutPlanRow[]
  planVersions: PlanVersionRow[]
  planWorkouts: PlanWorkoutRow[]
  prescriptions: PlanWorkoutExerciseRow[]
  alternatives: PlanAlternativeRow[]
  sessions: WorkoutSessionRow[]
  sessionExercises: SessionExerciseRow[]
  sessionSets: SessionSetRow[]
  activities: ActivityRow[]
  measurements: MeasurementRow[]
  importBatches: ImportBatchRow[]
}

export interface ExportSummary {
  plans: number
  sessions: number
  sets: number
  measurements: number
  activities: number
}

export function summarizeExport(data: ExportData): ExportSummary {
  return {
    plans: data.plans.length,
    sessions: data.sessions.length,
    sets: data.sessionSets.length,
    measurements: data.measurements.length,
    activities: data.activities.length,
  }
}

/** "2 fichas, 12 sessões, 340 séries, 8 medidas e 3 atividades" */
export function formatExportSummary(summary: ExportSummary): string {
  const parts = [
    plural(summary.plans, 'ficha', 'fichas'),
    plural(summary.sessions, 'sessão', 'sessões'),
    plural(summary.sets, 'série', 'séries'),
    plural(summary.measurements, 'medida', 'medidas'),
    plural(summary.activities, 'atividade', 'atividades'),
  ]
  return `${parts.slice(0, -1).join(', ')} e ${parts[parts.length - 1]}`
}

function plural(count: number, singular: string, pluralForm: string): string {
  return `${count} ${count === 1 ? singular : pluralForm}`
}

// ---------------------------------------------------------------------
// Nomes de arquivo
// ---------------------------------------------------------------------

export type ExportKind = 'backup' | 'treinos' | 'medidas' | 'atividades'

/** `localDate` em YYYY-MM-DD (data local do aparelho). */
export function exportFileName(kind: ExportKind, localDate: string): string {
  switch (kind) {
    case 'backup':
      return `hoje-eu-treinei-backup-${localDate}.json`
    case 'treinos':
      return `hoje-eu-treinei-treinos-${localDate}.csv`
    case 'medidas':
      return `hoje-eu-treinei-medidas-${localDate}.csv`
    case 'atividades':
      return `hoje-eu-treinei-atividades-${localDate}.csv`
  }
}

// ---------------------------------------------------------------------
// Backup JSON (estruturado e restaurável)
// ---------------------------------------------------------------------

export const BACKUP_FORMAT_VERSION = 1

const byPosition = <T extends { position: number }>(a: T, b: T) =>
  a.position - b.position

const SIDE_ORDER: Record<string, number> = { both: 0, right: 1, left: 2 }

/**
 * Monta o objeto do backup a partir das linhas cruas. Ids são
 * preservados e as relações viram aninhamento (ficha → versões →
 * divisões → prescrições → alternativas; sessão → exercícios →
 * séries), para uma restauração futura não depender de joins.
 * Nomes de exercício vão desnormalizados junto ao id, para o arquivo
 * continuar legível mesmo fora do app.
 */
export function buildBackup(data: ExportData, exportedAt: string) {
  const exerciseName = new Map(data.exercises.map((e) => [e.id, e.name]))

  const alternativesByPrescription = groupBy(
    data.alternatives,
    (a) => a.plan_workout_exercise_id,
  )
  const prescriptionsByWorkout = groupBy(
    data.prescriptions,
    (p) => p.plan_workout_id,
  )
  const workoutsByVersion = groupBy(data.planWorkouts, (w) => w.plan_version_id)
  const versionsByPlan = groupBy(data.planVersions, (v) => v.plan_id)
  const setsByExercise = groupBy(data.sessionSets, (s) => s.session_exercise_id)
  const exercisesBySession = groupBy(data.sessionExercises, (e) => e.session_id)

  return {
    app: 'HojeEuTreinei',
    formatVersion: BACKUP_FORMAT_VERSION,
    exportedAt,
    profile: data.profile
      ? {
          id: data.profile.id,
          displayName: data.profile.display_name,
          timezone: data.profile.timezone,
          createdAt: data.profile.created_at,
          updatedAt: data.profile.updated_at,
        }
      : null,
    exercises: [...data.exercises]
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
      .map((e) => ({
        id: e.id,
        name: e.name,
        isSystem: e.user_id === null,
        muscleGroup: e.muscle_group,
        equipment: e.equipment,
        loadType: e.load_type,
        isUnilateral: e.is_unilateral,
        notes: e.notes,
        archivedAt: e.archived_at,
        createdAt: e.created_at,
        updatedAt: e.updated_at,
      })),
    plans: [...data.plans]
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
      .map((plan) => ({
        id: plan.id,
        name: plan.name,
        goal: plan.goal,
        status: plan.status,
        currentVersionId: plan.current_version_id,
        createdAt: plan.created_at,
        updatedAt: plan.updated_at,
        versions: (versionsByPlan.get(plan.id) ?? [])
          .sort((a, b) => a.version_number - b.version_number)
          .map((version) => ({
            id: version.id,
            versionNumber: version.version_number,
            source: version.source,
            notes: version.notes,
            createdAt: version.created_at,
            workouts: (workoutsByVersion.get(version.id) ?? [])
              .sort(byPosition)
              .map((workout) => ({
                id: workout.id,
                code: workout.code,
                name: workout.name,
                focus: workout.focus,
                position: workout.position,
                notes: workout.notes,
                exercises: (prescriptionsByWorkout.get(workout.id) ?? [])
                  .sort(byPosition)
                  .map((p) => ({
                    id: p.id,
                    exerciseId: p.exercise_id,
                    exerciseName: exerciseName.get(p.exercise_id) ?? null,
                    position: p.position,
                    groupKey: p.group_key,
                    targetSets: p.target_sets,
                    targetRepsMin: p.target_reps_min,
                    targetRepsMax: p.target_reps_max,
                    targetDurationSeconds: p.target_duration_seconds,
                    restSeconds: p.rest_seconds,
                    targetRir: p.target_rir,
                    notes: p.notes,
                    alternatives: (alternativesByPrescription.get(p.id) ?? [])
                      .sort(byPosition)
                      .map((a) => ({
                        id: a.id,
                        exerciseId: a.exercise_id,
                        exerciseName: exerciseName.get(a.exercise_id) ?? null,
                        position: a.position,
                      })),
                  })),
              })),
          })),
      })),
    sessions: [...data.sessions]
      .sort(
        (a, b) =>
          a.local_date.localeCompare(b.local_date) ||
          a.started_at.localeCompare(b.started_at),
      )
      .map((session) => ({
        id: session.id,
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
        exercises: (exercisesBySession.get(session.id) ?? [])
          .sort(byPosition)
          .map((exercise) => ({
            id: exercise.id,
            exerciseId: exercise.exercise_id,
            exerciseName: exercise.exercise_name,
            position: exercise.position,
            groupKey: exercise.group_key,
            status: exercise.status,
            targetSets: exercise.target_sets,
            targetRepsMin: exercise.target_reps_min,
            targetRepsMax: exercise.target_reps_max,
            targetDurationSeconds: exercise.target_duration_seconds,
            restSeconds: exercise.rest_seconds,
            targetRir: exercise.target_rir,
            notes: exercise.notes,
            sets: (setsByExercise.get(exercise.id) ?? [])
              .sort(
                (a, b) =>
                  a.set_number - b.set_number ||
                  (SIDE_ORDER[a.side] ?? 9) - (SIDE_ORDER[b.side] ?? 9),
              )
              .map((set) => ({
                id: set.id,
                setNumber: set.set_number,
                setType: set.set_type,
                side: set.side,
                reps: set.reps,
                loadKg: set.load_kg,
                rir: set.rir,
                durationSeconds: set.duration_seconds,
                isCompleted: set.is_completed,
                completedAt: set.completed_at,
                notes: set.notes,
              })),
          })),
      })),
    measurements: [...data.measurements]
      .sort(
        (a, b) =>
          a.local_date.localeCompare(b.local_date) ||
          a.measurement_type.localeCompare(b.measurement_type),
      )
      .map((m) => ({
        id: m.id,
        type: m.measurement_type,
        value: m.value,
        unit: m.unit,
        localDate: m.local_date,
        measuredAt: m.measured_at,
        notes: m.notes,
        createdAt: m.created_at,
      })),
    activities: [...data.activities]
      .sort(
        (a, b) =>
          a.local_date.localeCompare(b.local_date) ||
          a.created_at.localeCompare(b.created_at),
      )
      .map((a) => ({
        id: a.id,
        activityType: a.activity_type,
        localDate: a.local_date,
        startedAt: a.started_at,
        durationSeconds: a.duration_seconds,
        distanceMeters: a.distance_meters,
        intensity: a.intensity,
        notes: a.notes,
        createdAt: a.created_at,
        updatedAt: a.updated_at,
      })),
    importBatches: [...data.importBatches]
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
      .map((b) => ({
        id: b.id,
        source: b.source,
        status: b.status,
        payload: b.payload,
        errorMessage: b.error_message,
        planVersionId: b.plan_version_id,
        createdAt: b.created_at,
      })),
  }
}

function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>()
  for (const item of items) {
    const k = key(item)
    const list = map.get(k)
    if (list) list.push(item)
    else map.set(k, [item])
  }
  return map
}

// ---------------------------------------------------------------------
// CSV para Excel pt-BR
// ---------------------------------------------------------------------

export type CsvCell = string | number | boolean | null | undefined

/** 12.5 -> "12,5"; 1200 -> "1200" (sem separador de milhar). */
export function formatCsvNumber(value: number): string {
  if (!Number.isFinite(value)) return ''
  const rounded = Number(value.toFixed(4))
  return String(rounded).replace('.', ',')
}

export function escapeCsvCell(cell: CsvCell): string {
  if (cell === null || cell === undefined) return ''
  const text =
    typeof cell === 'number'
      ? formatCsvNumber(cell)
      : typeof cell === 'boolean'
        ? cell
          ? 'Sim'
          : 'Não'
        : cell
  return /[";\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

/** BOM UTF-8 + separador ";" + CRLF: abre direto no Excel pt-BR. */
export function buildCsv(headers: string[], rows: CsvCell[][]): string {
  const lines = [headers, ...rows].map((row) =>
    row.map(escapeCsvCell).join(';'),
  )
  return `\uFEFF${lines.join('\r\n')}\r\n`
}

const SESSION_STATUS_LABEL: Record<string, string> = {
  completed: 'Concluída',
  cancelled: 'Cancelada',
  in_progress: 'Em andamento',
}

const EXERCISE_STATUS_LABEL: Record<string, string> = {
  pending: 'Pendente',
  done: 'Feito',
  skipped: 'Pulado',
  substituted: 'Substituído',
}

const SIDE_LABEL: Record<string, string> = {
  both: 'Ambos',
  right: 'Direito',
  left: 'Esquerdo',
}

/** Uma linha por série registrada (todas as sessões, inclusive canceladas). */
export function buildWorkoutsCsv(data: ExportData): string {
  const planNameByVersion = new Map<string, string>()
  const planName = new Map(data.plans.map((p) => [p.id, p.name]))
  for (const version of data.planVersions) {
    const name = planName.get(version.plan_id)
    if (name) planNameByVersion.set(version.id, name)
  }
  const rows: CsvCell[][] = []
  const sessions = [...data.sessions].sort(
    (a, b) =>
      a.local_date.localeCompare(b.local_date) ||
      a.started_at.localeCompare(b.started_at),
  )
  const exercisesBySession = groupBy(data.sessionExercises, (e) => e.session_id)
  const setsByExercise = groupBy(data.sessionSets, (s) => s.session_exercise_id)

  for (const session of sessions) {
    const exercises = (exercisesBySession.get(session.id) ?? []).sort(
      byPosition,
    )
    for (const exercise of exercises) {
      const sets = (setsByExercise.get(exercise.id) ?? []).sort(
        (a, b) =>
          a.set_number - b.set_number ||
          (SIDE_ORDER[a.side] ?? 9) - (SIDE_ORDER[b.side] ?? 9),
      )
      for (const set of sets) {
        rows.push([
          session.local_date,
          SESSION_STATUS_LABEL[session.status] ?? session.status,
          session.plan_version_id
            ? (planNameByVersion.get(session.plan_version_id) ?? '')
            : '',
          session.workout_code ?? '',
          session.workout_name,
          exercise.exercise_name,
          EXERCISE_STATUS_LABEL[exercise.status] ?? exercise.status,
          set.set_number,
          set.set_type === 'warmup' ? 'Aquecimento' : 'Trabalho',
          SIDE_LABEL[set.side] ?? set.side,
          set.load_kg,
          set.reps,
          set.rir,
          set.duration_seconds,
          set.is_completed,
          set.notes ?? '',
          exercise.notes ?? '',
          session.notes ?? '',
        ])
      }
    }
  }
  // Sessões/exercícios sem séries não geram linha: o CSV é por série.
  return buildCsv(
    [
      'Data',
      'Status da sessão',
      'Ficha',
      'Treino (código)',
      'Treino',
      'Exercício',
      'Status do exercício',
      'Série',
      'Tipo de série',
      'Lado',
      'Carga (kg)',
      'Repetições',
      'RIR',
      'Duração (s)',
      'Concluída',
      'Observações da série',
      'Observações do exercício',
      'Observações da sessão',
    ],
    rows,
  )
}

export function buildMeasurementsCsv(data: ExportData): string {
  const rows = [...data.measurements]
    .sort(
      (a, b) =>
        a.local_date.localeCompare(b.local_date) ||
        a.measurement_type.localeCompare(b.measurement_type),
    )
    .map((m): CsvCell[] => [
      m.local_date,
      measurementLabel(m.measurement_type),
      m.value,
      m.unit,
      m.notes ?? '',
      originLabel(m.source, m.source_token_name),
    ])
  return buildCsv(
    ['Data', 'Medida', 'Valor', 'Unidade', 'Observações', 'Origem'],
    rows,
  )
}

/** Origem legível no CSV: manual ou o agente que registrou. */
function originLabel(
  source: string | undefined,
  sourceTokenName: string | null | undefined,
): string {
  if (source !== 'agent') return 'manual'
  return sourceTokenName ? `agente (${sourceTokenName})` : 'agente'
}

function measurementLabel(type: string): string {
  return MEASUREMENT_TYPES.find((meta) => meta.type === type)?.label ?? type
}

export function buildActivitiesCsv(data: ExportData): string {
  const rows = [...data.activities]
    .sort(
      (a, b) =>
        a.local_date.localeCompare(b.local_date) ||
        a.created_at.localeCompare(b.created_at),
    )
    .map((a): CsvCell[] => [
      a.local_date,
      a.activity_type,
      a.duration_seconds === null ? null : a.duration_seconds / 60,
      a.duration_seconds,
      a.distance_meters === null ? null : a.distance_meters / 1000,
      a.intensity ? intensityLabel(a.intensity as ActivityIntensity) : '',
      a.notes ?? '',
      originLabel(a.source, a.source_token_name),
    ])
  return buildCsv(
    [
      'Data',
      'Atividade',
      'Duração (min)',
      'Duração (s)',
      'Distância (km)',
      'Intensidade',
      'Observações',
      'Origem',
    ],
    rows,
  )
}
