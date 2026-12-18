import { planImportSchema } from '../../domain/plan-import'
import { summarizePlanImport, type ParsePlanImportResult } from './import-plan'

/**
 * Importação de ficha em Markdown: formato humano e tolerante, pensado
 * para colar de uma conversa com IA ou escrever à mão. Converte para o
 * mesmo payload formatVersion 1 da importação JSON e valida no mesmo
 * schema — o banco nem sabe a diferença, só a origem registrada.
 *
 * Formato (detalhes e defaults em docs/IMPORT.md):
 *
 *   # Nome da ficha
 *   Objetivo: hipertrofia
 *   Notas: readaptação nas 2 primeiras semanas
 *
 *   ## A - Superiores
 *   Foco: peito, costas e braços
 *   - Supino reto | 4x8-12 | descanso 90s | RIR 2 | alt: Supino com halteres
 *   + Rosca direta | 3x12 | descanso 60s   (+ = supersérie com o anterior)
 *   - Prancha | 3x45s | descanso 60s       (tempo)
 *
 * Erros voltam em pt-BR com o número da linha, vários de uma vez;
 * com qualquer erro, nada é importado.
 */

const DEFAULT_SETS = 3
const DEFAULT_REPS_MIN = 8
const DEFAULT_REPS_MAX = 12
const DEFAULT_REST_SECONDS = 90

interface ExerciseDraft {
  exercise: string
  alternatives: string[]
  groupKey: string | null
  sets: number
  repsMin: number | null
  repsMax: number | null
  durationSeconds: number | null
  restSeconds: number | null
  targetRir: number | null
  notes: string | null
}

interface WorkoutDraft {
  code: string | null
  name: string
  focus: string | null
  notes: string | null
  exercises: ExerciseDraft[]
  line: number
}

/** Remove negrito/itálico/código inline do Markdown. */
function stripInline(text: string): string {
  return text
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*/g, '')
    .trim()
}

function normalizeLabel(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
}

/** "90s", "90 seg", "1min", "1,5 min" → segundos; null se não for tempo. */
function parseDurationSeconds(text: string): number | null {
  const match = text
    .trim()
    .match(/^(\d+(?:[.,]\d+)?)\s*(s|seg|segs|segundos?|min|minutos?)$/i)
  if (!match) return null
  const value = Number(match[1].replace(',', '.'))
  const seconds = /^min/i.test(match[2]) ? value * 60 : value
  return Math.round(seconds)
}

export function parsePlanMarkdown(text: string): ParsePlanImportResult {
  const errors: string[] = []
  const fail = (line: number, message: string) =>
    errors.push(`Linha ${line}: ${message}`)

  if (!text.trim()) {
    return {
      ok: false,
      errors: ['Cole o Markdown da ficha ou envie um arquivo .md.'],
    }
  }

  let name: string | null = null
  let goal: string | null = null
  let notes: string | null = null
  const workouts: WorkoutDraft[] = []
  let current: WorkoutDraft | null = null
  let supersetCount = 0

  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/)

  for (let i = 0; i < lines.length; i++) {
    const lineNumber = i + 1
    const raw = lines[i]
    const line = raw.trim()

    if (!line || line.startsWith('```') || line.startsWith('<!--')) continue

    // # Nome da ficha
    const titleMatch = line.match(/^#\s+(.+)$/)
    if (titleMatch) {
      if (name !== null) {
        fail(lineNumber, 'já existe um título "# ..." para a ficha; use só um.')
      } else if (workouts.length > 0) {
        fail(lineNumber, 'o título da ficha ("# Nome") precisa vir no começo.')
      } else {
        name = stripInline(titleMatch[1])
        if (!name) fail(lineNumber, 'o nome da ficha está vazio.')
        if (name.length > 120)
          fail(lineNumber, 'o nome da ficha passa de 120 caracteres.')
      }
      continue
    }

    // ## A - Superiores
    const workoutMatch = line.match(/^#{2,3}\s+(.+)$/)
    if (workoutMatch) {
      const heading = stripInline(workoutMatch[1])
      let code: string | null = null
      let workoutName = heading

      const treinoMatch = heading.match(
        /^treino\s+(\S{1,10})\s*[-—–:]\s*(.+)$/i,
      )
      const codeMatch = heading.match(/^(\S{1,10})\s*[-—–:]\s*(.+)$/)
      const soloMatch = heading.match(/^(\S{1,10})$/)
      if (treinoMatch) {
        code = treinoMatch[1].toUpperCase()
        workoutName = treinoMatch[2].trim()
      } else if (codeMatch) {
        code = codeMatch[1].toUpperCase()
        workoutName = codeMatch[2].trim()
      } else if (soloMatch && soloMatch[1].length <= 3) {
        code = soloMatch[1].toUpperCase()
        workoutName = `Treino ${code}`
      }
      // Sem código: gera A/B/C... no fechamento, pulando os já usados.

      if (!workoutName) {
        fail(lineNumber, 'a divisão está sem nome.')
      }
      if (workoutName.length > 120) {
        fail(lineNumber, 'o nome da divisão passa de 120 caracteres.')
      }
      if (code && workouts.some((w) => w.code === code)) {
        fail(
          lineNumber,
          `código de treino repetido: já existe uma divisão "${code}".`,
        )
      }

      current = {
        code,
        name: workoutName,
        focus: null,
        notes: null,
        exercises: [],
        line: lineNumber,
      }
      workouts.push(current)
      continue
    }

    // Objetivo: / Notas: / Foco: (com ou sem negrito no rótulo)
    const metaMatch = line.match(
      /^(?:\*\*|__)?\s*([^:|]{2,20}?)\s*:?\s*(?:\*\*|__)?:\s*(.+)$/,
    )
    const metaLabel = metaMatch ? normalizeLabel(metaMatch[1]) : null
    if (
      metaMatch &&
      metaLabel &&
      [
        'objetivo',
        'notas',
        'nota',
        'observacoes',
        'observacao',
        'foco',
      ].includes(metaLabel)
    ) {
      const value = stripInline(metaMatch[2])
      if (metaLabel === 'objetivo') {
        if (current) {
          fail(
            lineNumber,
            '"Objetivo:" é da ficha inteira; coloque antes das divisões.',
          )
        } else {
          goal = value
        }
      } else if (metaLabel === 'foco') {
        if (!current) {
          fail(
            lineNumber,
            '"Foco:" precisa ficar dentro de uma divisão ("## ...").',
          )
        } else {
          current.focus = value
        }
      } else if (current) {
        current.notes = value
      } else {
        notes = value
      }
      continue
    }

    // Exercício: item de lista (-, *, + p/ supersérie, ou numerado).
    // Linha solta com "|" dentro de uma divisão também conta (tolerância
    // para texto colado sem marcador).
    const itemMatch =
      line.match(/^([-*+])\s+(.+)$/) ?? line.match(/^\d+[.)]\s+(.+)$/)
    const isSuperset = itemMatch?.[1] === '+'
    const itemText = itemMatch
      ? itemMatch[itemMatch.length - 1]
      : current && line.includes('|')
        ? line
        : null

    if (itemText === null) {
      // Prosa solta (introdução colada de uma conversa, separadores etc.)
      // é ignorada de propósito.
      continue
    }

    if (!current) {
      fail(
        lineNumber,
        'exercício fora de uma divisão; abra uma com "## A - Nome" antes.',
      )
      continue
    }

    const exercise = parseExercise(itemText, lineNumber, fail)
    if (!exercise) continue

    if (isSuperset) {
      const previous = current.exercises[current.exercises.length - 1]
      if (!previous) {
        fail(
          lineNumber,
          'supersérie ("+") sem exercício anterior nesta divisão.',
        )
      } else {
        if (!previous.groupKey) {
          supersetCount += 1
          previous.groupKey = `superserie-${supersetCount}`
        }
        exercise.groupKey = previous.groupKey
      }
    }
    current.exercises.push(exercise)
  }

  if (name === null) {
    errors.unshift(
      'Falta o nome da ficha: comece com uma linha "# Nome da ficha".',
    )
  }
  if (workouts.length === 0) {
    errors.push(
      'Nenhuma divisão encontrada: use "## A - Nome" para cada treino.',
    )
  }
  for (const workout of workouts) {
    if (workout.exercises.length === 0) {
      fail(workout.line, `a divisão "${workout.name}" está sem exercícios.`)
    }
  }

  if (errors.length > 0 || name === null) {
    return { ok: false, errors: [...new Set(errors)] }
  }

  // Códigos automáticos A/B/C... para divisões sem código explícito.
  const usedCodes = new Set(
    workouts.map((w) => w.code).filter((c): c is string => c !== null),
  )
  let nextCode = 0
  for (const workout of workouts) {
    if (workout.code) continue
    let candidate: string
    do {
      candidate =
        nextCode < 26 ? String.fromCharCode(65 + nextCode) : `T${nextCode - 25}`
      nextCode += 1
    } while (usedCodes.has(candidate))
    workout.code = candidate
    usedCodes.add(candidate)
  }

  const payload = {
    formatVersion: 1 as const,
    name,
    goal,
    notes,
    workouts: workouts.map((w) => ({
      code: w.code as string,
      name: w.name,
      focus: w.focus,
      notes: w.notes,
      exercises: w.exercises,
    })),
  }

  // Rede de segurança: o mesmo schema da importação JSON.
  const result = planImportSchema.safeParse(payload)
  if (!result.success) {
    return {
      ok: false,
      errors: result.error.issues.map((issue) => issue.message),
    }
  }

  return {
    ok: true,
    data: result.data,
    summary: summarizePlanImport(result.data),
  }
}

function parseExercise(
  itemText: string,
  lineNumber: number,
  fail: (line: number, message: string) => void,
): ExerciseDraft | null {
  const segments = itemText.split('|').map((s) => s.trim())
  const exerciseName = stripInline(segments[0] ?? '').replace(/:$/, '')
  if (!exerciseName) {
    fail(lineNumber, 'exercício sem nome.')
    return null
  }
  if (exerciseName.length > 120) {
    fail(
      lineNumber,
      `nome de exercício muito longo: "${exerciseName.slice(0, 40)}…".`,
    )
    return null
  }

  const exercise: ExerciseDraft = {
    exercise: exerciseName,
    alternatives: [],
    groupKey: null,
    sets: DEFAULT_SETS,
    repsMin: DEFAULT_REPS_MIN,
    repsMax: DEFAULT_REPS_MAX,
    durationSeconds: null,
    restSeconds: DEFAULT_REST_SECONDS,
    targetRir: null,
    notes: null,
  }

  for (let i = 1; i < segments.length; i++) {
    const segment = stripInline(segments[i])
    if (!segment) continue
    const lower = normalizeLabel(segment)

    // obs: texto (pode conter "|" — junta o resto da linha)
    const obsMatch = segment.match(
      /^(?:obs|nota|notas|observa[cç][aã]o|observa[cç][oõ]es)\s*:\s*(.+)$/i,
    )
    if (obsMatch) {
      exercise.notes = [obsMatch[1], ...segments.slice(i + 1)]
        .join(' | ')
        .trim()
      break
    }

    // alt: A, B
    const altMatch = segment.match(/^alt(?:ernativas?)?\s*:\s*(.+)$/i)
    if (altMatch) {
      exercise.alternatives = altMatch[1]
        .split(/[,;]/)
        .map((a) => stripInline(a))
        .filter(Boolean)
      continue
    }

    // RIR 2 / RIR: 1,5
    const rirMatch = segment.match(/^rir\s*:?\s*(\d+(?:[.,]\d+)?)$/i)
    if (rirMatch) {
      const rir = Number(rirMatch[1].replace(',', '.'))
      if (rir > 10) {
        fail(lineNumber, `RIR fora do intervalo (0 a 10): "${segment}".`)
      } else {
        exercise.targetRir = rir
      }
      continue
    }

    // descanso 90s / pausa: 1min / rest 60s
    const restMatch = segment.match(
      /^(?:descanso|pausa|rest|intervalo)\s*:?\s*(.+)$/i,
    )
    if (restMatch) {
      const seconds = parseDurationSeconds(restMatch[1])
      if (seconds === null || seconds > 1800) {
        fail(
          lineNumber,
          `descanso não entendido: "${segment}" (use ex.: "descanso 90s").`,
        )
      } else {
        exercise.restSeconds = seconds
      }
      continue
    }

    // Prescrição: 4x8-12, 4x10, 3x45s, 3x1min, "4 séries de 8-12"
    const prescriptionMatch =
      segment.match(/^(\d+)\s*[xX×]\s*(.+)$/) ??
      segment.match(/^(\d+)\s*s[ée]ries?\s*(?:de\s*)?(.+)$/i)
    if (prescriptionMatch) {
      const sets = Number(prescriptionMatch[1])
      const target = prescriptionMatch[2].trim()
      if (sets < 1 || sets > 20) {
        fail(
          lineNumber,
          `número de séries fora do intervalo (1 a 20): "${segment}".`,
        )
        continue
      }
      const duration = parseDurationSeconds(target)
      const repsMatch = target.match(
        /^(\d+)\s*(?:[-—–]\s*(\d+))?\s*(?:reps?|repeti[cç][oõ]es)?$/i,
      )
      if (duration !== null) {
        if (duration < 1 || duration > 3600) {
          fail(
            lineNumber,
            `tempo fora do intervalo (1s a 60min): "${segment}".`,
          )
          continue
        }
        exercise.sets = sets
        exercise.durationSeconds = duration
        exercise.repsMin = null
        exercise.repsMax = null
      } else if (repsMatch) {
        const repsMin = Number(repsMatch[1])
        const repsMax = repsMatch[2] ? Number(repsMatch[2]) : repsMin
        if (repsMin < 1 || repsMax > 200) {
          fail(
            lineNumber,
            `repetições fora do intervalo (1 a 200): "${segment}".`,
          )
          continue
        }
        if (repsMax < repsMin) {
          fail(
            lineNumber,
            `faixa de repetições invertida: "${segment}" (o menor vem primeiro).`,
          )
          continue
        }
        exercise.sets = sets
        exercise.repsMin = repsMin
        exercise.repsMax = repsMax
        exercise.durationSeconds = null
      } else {
        fail(
          lineNumber,
          `prescrição não entendida: "${segment}" (use ex.: "4x8-12" ou "3x45s").`,
        )
        continue
      }
      continue
    }

    // Só repetições: "12 reps" (séries ficam no padrão)
    const repsOnlyMatch = segment.match(
      /^(\d+)\s*(?:[-—–]\s*(\d+))?\s*(?:reps?|repeti[cç][oõ]es)$/i,
    )
    if (repsOnlyMatch) {
      const repsMin = Number(repsOnlyMatch[1])
      const repsMax = repsOnlyMatch[2] ? Number(repsOnlyMatch[2]) : repsMin
      if (repsMin < 1 || repsMax > 200 || repsMax < repsMin) {
        fail(lineNumber, `repetições inválidas: "${segment}".`)
        continue
      }
      exercise.repsMin = repsMin
      exercise.repsMax = repsMax
      exercise.durationSeconds = null
      continue
    }

    // Tempo solto ("90s") = descanso, o uso mais comum em ficha colada.
    const bareDuration = parseDurationSeconds(segment)
    if (bareDuration !== null && bareDuration <= 1800) {
      exercise.restSeconds = bareDuration
      continue
    }

    if (lower.startsWith('rir') || lower.startsWith('descanso')) {
      fail(lineNumber, `trecho não entendido: "${segment}".`)
      continue
    }

    fail(
      lineNumber,
      `trecho não entendido: "${segment}" (esperado prescrição "4x8-12", "descanso 90s", "RIR 2", "alt: ..." ou "obs: ...").`,
    )
  }

  // Sem prescrição na linha valem os defaults documentados.
  return exercise
}
