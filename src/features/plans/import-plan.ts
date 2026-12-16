import { planImportSchema, type PlanImport } from '../../domain/plan-import'

export interface PlanImportSummary {
  name: string
  goal: string | null
  workoutCount: number
  exerciseCount: number
  totalSets: number
  workouts: { code: string; name: string; exerciseCount: number }[]
}

export type ParsePlanImportResult =
  | { ok: true; data: PlanImport; summary: PlanImportSummary }
  | { ok: false; errors: string[] }

export function summarizePlanImport(plan: PlanImport): PlanImportSummary {
  const workouts = plan.workouts.map((workout) => ({
    code: workout.code,
    name: workout.name,
    exerciseCount: workout.exercises.length,
  }))
  return {
    name: plan.name,
    goal: plan.goal,
    workoutCount: plan.workouts.length,
    exerciseCount: workouts.reduce((sum, w) => sum + w.exerciseCount, 0),
    totalSets: plan.workouts.reduce(
      (sum, workout) =>
        sum + workout.exercises.reduce((acc, e) => acc + e.sets, 0),
      0,
    ),
    workouts,
  }
}

const FIELD_LABELS: Record<string, string> = {
  formatVersion: 'formatVersion',
  name: 'nome da ficha',
  goal: 'objetivo',
  notes: 'observações',
  workouts: 'treinos',
  code: 'código do treino',
  focus: 'foco',
  exercises: 'exercícios',
  exercise: 'nome do exercício',
  alternatives: 'alternativas',
  groupKey: 'groupKey',
  sets: 'séries',
  repsMin: 'repsMin',
  repsMax: 'repsMax',
  durationSeconds: 'durationSeconds',
  restSeconds: 'restSeconds',
  targetRir: 'targetRir',
}

/** Converte o caminho do Zod (workouts.0.exercises.1.sets) em texto legível. */
function readablePath(path: readonly PropertyKey[]): string {
  if (path.length === 0) return 'Ficha'
  const parts: string[] = []
  for (let i = 0; i < path.length; i++) {
    const segment = path[i]
    if (segment === 'workouts' && typeof path[i + 1] === 'number') {
      parts.push(`Treino ${Number(path[i + 1]) + 1}`)
      i++
    } else if (segment === 'exercises' && typeof path[i + 1] === 'number') {
      parts.push(`exercício ${Number(path[i + 1]) + 1}`)
      i++
    } else if (typeof segment === 'number') {
      parts.push(`item ${segment + 1}`)
    } else {
      parts.push(FIELD_LABELS[String(segment)] ?? String(segment))
    }
  }
  return parts.join(' › ')
}

/**
 * Faz o parse do texto colado/enviado e valida contra o contrato de
 * importação. Erros voltam em pt-BR, um por linha, com o caminho legível.
 */
export function parsePlanImportText(text: string): ParsePlanImportResult {
  const trimmed = text.trim()
  if (!trimmed) {
    return {
      ok: false,
      errors: ['Cole o JSON da ficha ou envie um arquivo .json.'],
    }
  }

  let raw: unknown
  try {
    raw = JSON.parse(trimmed)
  } catch {
    return {
      ok: false,
      errors: [
        'Isso não é um JSON válido. Confira vírgulas, aspas e chaves — ou use o botão "Usar exemplo" como ponto de partida.',
      ],
    }
  }

  const result = planImportSchema.safeParse(raw)
  if (!result.success) {
    const errors = result.error.issues.map(
      (issue) => `${readablePath(issue.path)}: ${issue.message}`,
    )
    return { ok: false, errors: [...new Set(errors)] }
  }

  const codes = result.data.workouts.map((w) => w.code.trim().toUpperCase())
  if (new Set(codes).size !== codes.length) {
    return {
      ok: false,
      errors: ['Há códigos de treino repetidos (ex.: dois treinos "A").'],
    }
  }

  return {
    ok: true,
    data: result.data,
    summary: summarizePlanImport(result.data),
  }
}
