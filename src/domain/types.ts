/**
 * Tipos do domínio, espelhando o modelo de dados aprovado
 * (ver docs/DATA_MODEL.md e supabase/migrations/0001_initial_schema.sql).
 *
 * Convenções:
 * - IDs são UUIDs gerados no cliente (offline-first, sem duplicar na sync).
 * - Unidades fixas: carga em kg, medidas em cm, tempo em segundos,
 *   distância em metros. Conversão, se um dia precisar, é só na tela.
 * - Ficha é prescrição; sessão é o que aconteceu. A sessão guarda
 *   snapshots para editar a ficha nunca reescrever o histórico.
 */

export type LoadType =
  | 'external' // carga externa (barra, halter, máquina, cabo)
  | 'bodyweight' // só peso corporal
  | 'bodyweight_plus' // peso corporal + carga extra
  | 'assisted' // peso corporal com assistência
  | 'duration' // por tempo (ex.: prancha)

export type PlanStatus = 'active' | 'archived'
export type PlanVersionSource =
  'manual' | 'import_json' | 'import_markdown' | 'ai'
export type SessionStatus = 'in_progress' | 'completed' | 'cancelled'
export type SessionExerciseStatus =
  'pending' | 'done' | 'skipped' | 'substituted'
export type SetType = 'warmup' | 'working'
export type SetSide = 'both' | 'left' | 'right'
export type MeasurementType =
  | 'weight'
  | 'body_fat'
  | 'waist'
  | 'chest'
  | 'arm'
  | 'thigh'
  | 'calf'
  | 'hip'
  | 'neck'
export type ImportStatus = 'pending' | 'completed' | 'failed'

export interface Profile {
  id: string
  displayName: string | null
  timezone: string
  createdAt: string
  updatedAt: string
}

export interface Exercise {
  id: string
  /** `null` = exercício do sistema, legível por qualquer usuário logado. */
  userId: string | null
  name: string
  muscleGroup: string | null
  equipment: string | null
  loadType: LoadType
  isUnilateral: boolean
  notes: string | null
  archivedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface WorkoutPlan {
  id: string
  userId: string
  name: string
  goal: string | null
  status: PlanStatus
  currentVersionId: string | null
  createdAt: string
  updatedAt: string
}

export interface PlanVersion {
  id: string
  userId: string
  planId: string
  versionNumber: number
  source: PlanVersionSource
  notes: string | null
  createdAt: string
}

export interface PlanWorkout {
  id: string
  userId: string
  planVersionId: string
  /** Código curto do treino na ficha: "A", "B", "C", "D", "Casa"... */
  code: string
  name: string
  focus: string | null
  position: number
  notes: string | null
}

export interface PlanWorkoutExercise {
  id: string
  userId: string
  planWorkoutId: string
  exerciseId: string
  position: number
  /** Mesmo groupKey = supersérie. `null` = exercício isolado. */
  groupKey: string | null
  targetSets: number
  targetRepsMin: number | null
  targetRepsMax: number | null
  /** Alternativa às reps para exercícios por tempo (ex.: prancha). */
  targetDurationSeconds: number | null
  restSeconds: number | null
  targetRir: number | null
  notes: string | null
  /** IDs de exercícios alternativos aceitos para esta prescrição. */
  alternativeExerciseIds: string[]
}

export interface WorkoutSession {
  id: string
  userId: string
  planVersionId: string | null
  planWorkoutId: string | null
  /** Snapshots: o histórico não muda se a ficha for editada depois. */
  workoutCode: string | null
  workoutName: string
  /** Data no fuso do usuário (YYYY-MM-DD), para o histórico por dia. */
  localDate: string
  timezone: string
  status: SessionStatus
  startedAt: string
  finishedAt: string | null
  perceivedEffort: number | null
  notes: string | null
  createdAt: string
  updatedAt: string
}

export interface SessionExercise {
  id: string
  userId: string
  sessionId: string
  exerciseId: string | null
  /** Snapshot do nome no momento da sessão. */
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
}

export interface SessionSet {
  id: string
  userId: string
  sessionExerciseId: string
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
}

export interface ActivityLog {
  id: string
  userId: string
  activityType: string
  /** Origem: manual (app) ou agent (IA, write_logs). */
  source: 'manual' | 'agent'
  sourceTokenId: string | null
  sourceTokenName: string | null
  localDate: string
  startedAt: string | null
  durationSeconds: number | null
  distanceMeters: number | null
  intensity: string | null
  notes: string | null
  createdAt: string
  updatedAt: string
}

export interface BodyMeasurement {
  id: string
  userId: string
  measurementType: MeasurementType
  /** Origem: manual (app) ou agent (IA, write_logs). */
  source: 'manual' | 'agent'
  sourceTokenId: string | null
  sourceTokenName: string | null
  /** kg para peso, cm para circunferências, % para gordura corporal. */
  value: number
  unit: 'kg' | 'cm' | '%'
  localDate: string
  measuredAt: string
  notes: string | null
  createdAt: string
}

export interface ImportBatch {
  id: string
  userId: string
  source: PlanVersionSource
  status: ImportStatus
  payload: unknown
  errorMessage: string | null
  planVersionId: string | null
  createdAt: string
}
