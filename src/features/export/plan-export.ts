import type { PlanImport } from '../../domain/plan-import'

/**
 * Exportação de uma ficha específica: converte a versão atual da
 * ficha para o formato de importação existente (formatVersion 1,
 * mesmo schema de `plan-import`), para poder reimportar no próprio
 * app ou compartilhar com outra pessoa. Diferente do backup
 * completo, aqui não vão ids nem histórico — é só a prescrição.
 *
 * A entrada é estrutural (o detalhe da ficha já carregado na tela
 * satisfaz este formato), então exportar não busca nada de novo e
 * funciona igual para ficha ativa ou arquivada (só leitura).
 */

export interface PlanExportExerciseSource {
  exerciseName: string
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

export interface PlanExportWorkoutSource {
  code: string
  name: string
  focus: string | null
  notes: string | null
  exercises: PlanExportExerciseSource[]
}

export interface PlanExportSource {
  name: string
  goal: string | null
  /** Notas da versão atual da ficha. */
  versionNotes: string | null
  workouts: PlanExportWorkoutSource[]
}

/** Texto opcional vazio/só espaços vira null, como na importação. */
function optionalText(value: string | null): string | null {
  const trimmed = value?.trim()
  return trimmed ? trimmed : null
}

export function buildPlanImportExport(plan: PlanExportSource): PlanImport {
  return {
    formatVersion: 1,
    name: plan.name.trim(),
    goal: optionalText(plan.goal),
    notes: optionalText(plan.versionNotes),
    workouts: plan.workouts.map((workout) => ({
      code: workout.code.trim(),
      name: workout.name.trim(),
      focus: optionalText(workout.focus),
      notes: optionalText(workout.notes),
      exercises: [...workout.exercises]
        .sort((a, b) => a.position - b.position)
        .map((exercise) => ({
          exercise: exercise.exerciseName.trim(),
          alternatives: exercise.alternatives
            .map((name) => name.trim())
            .filter(Boolean),
          groupKey: optionalText(exercise.groupKey),
          sets: exercise.targetSets,
          repsMin: exercise.targetRepsMin,
          repsMax: exercise.targetRepsMax,
          durationSeconds: exercise.targetDurationSeconds,
          restSeconds: exercise.restSeconds,
          targetRir: exercise.targetRir,
          notes: optionalText(exercise.notes),
        })),
    })),
  }
}

/** "Hipertrofia A/B — readaptação!" -> "hipertrofia-a-b-readaptacao" */
export function slugifyPlanName(name: string): string {
  const slug = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '')
  return slug || 'ficha'
}

/** `localDate` em YYYY-MM-DD (data local do aparelho). */
export function planExportFileName(
  planName: string,
  localDate: string,
): string {
  return `hoje-eu-treinei-ficha-${slugifyPlanName(planName)}-${localDate}.json`
}
