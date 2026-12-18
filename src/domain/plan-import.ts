import { z } from 'zod'

/**
 * Formato de importação de ficha em JSON.
 *
 * É o contrato entre quem gera a ficha (você à mão, um agente de IA, um
 * arquivo exportado) e o app: o payload é validado com Zod antes de
 * qualquer escrita no banco, e a importação em si é transacional.
 * A importação em Markdown converte para este mesmo formato antes de
 * validar (src/features/plans/plan-markdown.ts).
 */

const exercisePrescriptionSchema = z
  .object({
    /** Nome do exercício; resolvido contra o catálogo na importação. */
    exercise: z.string().trim().min(1),
    /** Alternativas aceitas, ex.: ["Agachamento no Smith", "Leg press"]. */
    alternatives: z.array(z.string().trim().min(1)).default([]),
    /** Mesmo groupKey em exercícios seguidos = supersérie. */
    groupKey: z.string().trim().min(1).nullable().default(null),
    sets: z.number().int().min(1).max(20),
    repsMin: z.number().int().min(1).max(200).nullable().default(null),
    repsMax: z.number().int().min(1).max(200).nullable().default(null),
    /** Para exercícios por tempo (ex.: prancha 30–45s). */
    durationSeconds: z.number().int().min(1).max(3600).nullable().default(null),
    restSeconds: z.number().int().min(0).max(1800).nullable().default(null),
    targetRir: z.number().min(0).max(10).nullable().default(null),
    notes: z.string().trim().max(500).nullable().default(null),
  })
  .refine(
    (e) => e.repsMin !== null || e.durationSeconds !== null,
    'Informe repsMin ou durationSeconds para cada exercício.',
  )
  .refine(
    (e) => e.repsMin === null || e.repsMax === null || e.repsMax >= e.repsMin,
    'repsMax precisa ser maior ou igual a repsMin.',
  )

const workoutSchema = z.object({
  code: z.string().trim().min(1).max(10),
  name: z.string().trim().min(1).max(120),
  focus: z.string().trim().max(120).nullable().default(null),
  notes: z.string().trim().max(500).nullable().default(null),
  exercises: z.array(exercisePrescriptionSchema).min(1),
})

export const planImportSchema = z.object({
  /** Versão do formato, para evoluir sem quebrar arquivos antigos. */
  formatVersion: z.literal(1),
  name: z.string().trim().min(1).max(120),
  goal: z.string().trim().max(200).nullable().default(null),
  notes: z.string().trim().max(1000).nullable().default(null),
  workouts: z.array(workoutSchema).min(1),
})

export type PlanImport = z.infer<typeof planImportSchema>
export type PlanImportWorkout = z.infer<typeof workoutSchema>
export type PlanImportExercise = z.infer<typeof exercisePrescriptionSchema>
