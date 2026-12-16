import { useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft,
  CalendarClock,
  Check,
  CloudOff,
  History,
  LoaderCircle,
  Plus,
  SkipForward,
  Trash2,
  TriangleAlert,
  Undo2,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Button } from '../../components/ui/button'
import { buttonVariants } from '../../components/ui/button-variants'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../components/ui/card'
import { FieldError, Input, Textarea } from '../../components/ui/input'
import { useAuth } from '../auth/auth-context'
import { friendlySupabaseError } from '../../lib/errors'
import { cn } from '../../lib/utils'
import { useOnlineStatus } from '../../hooks/useOnlineStatus'
import {
  formatPrescription,
  formatPrescriptionDetails,
} from '../plans/plans-format'
import {
  saveSessionSnapshot,
  type LastPerformanceSet,
  type SessionDetail,
  type SessionExerciseDetail,
  type SessionSetDetail,
} from './sessions-api'
import {
  activeSessionQueryKey,
  historyQueryKey,
  lastCompletedQueryKey,
  sessionDetailQueryKey,
  usePendingMutationsCount,
  useSessionDetail,
} from './sessions-hooks'
import {
  formatClock,
  formatDecimal,
  formatDurationShort,
  isRetroactiveSession,
  neutralStartedAtIso,
  parseDecimalInput,
  parseIntegerInput,
  toggleExerciseSets,
  sessionProgress,
  sessionVolume,
} from './session-utils'
import { useRestTimer } from './rest-timer-context'
import { persistMutation, type PersistStatus } from './sync'

type SaveState = 'saving' | PersistStatus

function useElapsedSeconds(startedAt: string, finishedAt: string | null) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (finishedAt) return
    const interval = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(interval)
  }, [finishedAt])
  const end = finishedAt ? new Date(finishedAt).getTime() : now
  return Math.max(0, Math.floor((end - new Date(startedAt).getTime()) / 1000))
}

function formatLocalDate(localDate: string): string {
  const [year, month, day] = localDate.split('-').map(Number)
  if (!year || !month || !day) return localDate
  return new Intl.DateTimeFormat('pt-BR', {
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
  }).format(new Date(year, month - 1, day))
}

function lastPerformanceSummary(
  exercise: SessionExerciseDetail,
): string | null {
  const last = exercise.lastPerformance
  if (!last || last.sets.length === 0) return null
  const parts = last.sets.map((set) => {
    if (set.durationSeconds !== null && set.reps === null) {
      return `${set.durationSeconds}s`
    }
    const load = set.loadKg !== null ? `${formatDecimal(set.loadKg)} kg` : null
    const reps = set.reps !== null ? `${set.reps}` : null
    return [load, reps].filter(Boolean).join(' × ')
  })
  const date = formatLocalDate(last.localDate)
  return `Última vez (${date}): ${parts.join(', ')}`
}

function findLastSet(
  exercise: SessionExerciseDetail,
  set: SessionSetDetail,
): LastPerformanceSet | null {
  return (
    exercise.lastPerformance?.sets.find(
      (candidate) =>
        candidate.setNumber === set.setNumber && candidate.side === set.side,
    ) ?? null
  )
}

interface SetValues {
  loadKg: number | null
  reps: number | null
  durationSeconds: number | null
  rir: number | null
}

function SetRow({
  exercise,
  set,
  readOnly,
  saveState,
  onValuesChange,
  onCommit,
  onToggleComplete,
  onRemove,
}: {
  exercise: SessionExerciseDetail
  set: SessionSetDetail
  readOnly: boolean
  saveState: SaveState | undefined
  onValuesChange: (setId: string, values: SetValues) => void
  onCommit: (set: SessionSetDetail, values: SetValues) => void
  onToggleComplete: (set: SessionSetDetail, values: SetValues) => void
  onRemove: ((set: SessionSetDetail) => void) | null
}) {
  const last = findLastSet(exercise, set)
  const isDuration =
    exercise.targetDurationSeconds !== null && exercise.targetRepsMin === null
  const [loadText, setLoadText] = useState(() =>
    formatDecimal(set.loadKg ?? last?.loadKg ?? null),
  )
  const [repsText, setRepsText] = useState(() => {
    const value = set.reps ?? last?.reps ?? null
    return value === null ? '' : String(value)
  })
  const [durationText, setDurationText] = useState(() => {
    const value =
      set.durationSeconds ??
      last?.durationSeconds ??
      exercise.targetDurationSeconds
    return value === null ? '' : String(value)
  })
  const [rirText, setRirText] = useState(() =>
    formatDecimal(set.rir ?? last?.rir ?? null),
  )

  function currentValues(
    override?: Partial<Record<string, string>>,
  ): SetValues {
    const load = override?.loadText ?? loadText
    const reps = override?.repsText ?? repsText
    const duration = override?.durationText ?? durationText
    const rir = override?.rirText ?? rirText
    return {
      loadKg: isDuration ? null : parseDecimalInput(load),
      reps: isDuration ? null : parseIntegerInput(reps),
      durationSeconds: isDuration ? parseIntegerInput(duration) : null,
      rir: parseDecimalInput(rir),
    }
  }

  function emitChange(override?: Partial<Record<string, string>>) {
    onValuesChange(set.id, currentValues(override))
  }

  // Mudança vinda de fora (marcar exercício como feito preenche reps,
  // merge com o snapshot etc.) reflete nos campos sem apagar o que
  // está sendo digitado: só sincroniza quando o valor gravado muda.
  const lastPropValuesRef = useRef({
    loadKg: set.loadKg,
    reps: set.reps,
    durationSeconds: set.durationSeconds,
    rir: set.rir,
  })
  useEffect(() => {
    const previous = lastPropValuesRef.current
    if (set.loadKg !== previous.loadKg) {
      setLoadText(formatDecimal(set.loadKg))
    }
    if (set.reps !== previous.reps) {
      setRepsText(set.reps === null ? '' : String(set.reps))
    }
    if (set.durationSeconds !== previous.durationSeconds) {
      setDurationText(
        set.durationSeconds === null ? '' : String(set.durationSeconds),
      )
    }
    if (set.rir !== previous.rir) {
      setRirText(formatDecimal(set.rir))
    }
    lastPropValuesRef.current = {
      loadKg: set.loadKg,
      reps: set.reps,
      durationSeconds: set.durationSeconds,
      rir: set.rir,
    }
  }, [set.loadKg, set.reps, set.durationSeconds, set.rir])

  const sideLabel =
    set.side === 'left' ? 'Esq.' : set.side === 'right' ? 'Dir.' : null

  const inputClass =
    'h-12 min-w-0 flex-1 px-2 text-center text-lg font-semibold'

  return (
    <li
      className={cn(
        'flex items-center gap-2 rounded-lg border border-border p-2',
        set.isCompleted && 'border-primary/60 bg-primary/5',
      )}
    >
      <div className="flex w-10 shrink-0 flex-col items-center">
        <span className="text-sm font-bold">{set.setNumber}</span>
        {sideLabel && (
          <span className="text-[11px] text-muted-foreground">{sideLabel}</span>
        )}
        {saveState === 'saving' && (
          <LoaderCircle className="mt-1 size-3.5 animate-spin text-muted-foreground" />
        )}
        {saveState === 'saved' && (
          <Check className="mt-1 size-3.5 text-primary" aria-label="Salvo" />
        )}
        {saveState === 'pending' && (
          <CloudOff
            className="mt-1 size-3.5 text-muted-foreground"
            aria-label="Pendente de sincronização"
          />
        )}
      </div>

      {!isDuration && (
        <label className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="text-center text-[11px] font-medium text-muted-foreground">
            kg
          </span>
          <Input
            className={inputClass}
            inputMode="decimal"
            placeholder="0"
            value={loadText}
            disabled={readOnly}
            aria-label={`Carga da série ${set.setNumber} em kg`}
            onChange={(event) => {
              setLoadText(event.target.value)
              emitChange({ loadText: event.target.value })
            }}
            onBlur={() => {
              emitChange()
              onCommit(set, currentValues())
            }}
          />
        </label>
      )}

      <label className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="text-center text-[11px] font-medium text-muted-foreground">
          {isDuration ? 'segundos' : 'reps'}
        </span>
        {isDuration ? (
          <Input
            className={inputClass}
            inputMode="numeric"
            placeholder="0"
            value={durationText}
            disabled={readOnly}
            aria-label={`Duração da série ${set.setNumber} em segundos`}
            onChange={(event) => {
              setDurationText(event.target.value)
              emitChange({ durationText: event.target.value })
            }}
            onBlur={() => {
              emitChange()
              onCommit(set, currentValues())
            }}
          />
        ) : (
          <Input
            className={inputClass}
            inputMode="numeric"
            placeholder="0"
            value={repsText}
            disabled={readOnly}
            aria-label={`Repetições da série ${set.setNumber}`}
            onChange={(event) => {
              setRepsText(event.target.value)
              emitChange({ repsText: event.target.value })
            }}
            onBlur={() => {
              emitChange()
              onCommit(set, currentValues())
            }}
          />
        )}
      </label>

      <label className="flex w-16 shrink-0 flex-col gap-1">
        <span className="text-center text-[11px] font-medium text-muted-foreground">
          RIR
        </span>
        <Input
          className={cn(inputClass, 'w-full flex-none')}
          inputMode="decimal"
          placeholder="–"
          value={rirText}
          disabled={readOnly}
          aria-label={`RIR da série ${set.setNumber}`}
          onChange={(event) => {
            setRirText(event.target.value)
            emitChange({ rirText: event.target.value })
          }}
          onBlur={() => {
            emitChange()
            onCommit(set, currentValues())
          }}
        />
      </label>

      {!readOnly && (
        <button
          type="button"
          onClick={() => {
            emitChange()
            onToggleComplete(set, currentValues())
          }}
          aria-pressed={set.isCompleted}
          aria-label={
            set.isCompleted
              ? `Desmarcar série ${set.setNumber}`
              : `Concluir série ${set.setNumber}`
          }
          className={cn(
            'mt-4 flex size-12 shrink-0 items-center justify-center rounded-full border-2 transition-colors',
            set.isCompleted
              ? 'border-primary bg-primary text-primary-foreground'
              : 'border-border text-muted-foreground hover:border-primary/60',
          )}
        >
          <Check className="size-6" />
        </button>
      )}

      {!readOnly && onRemove && (
        <button
          type="button"
          onClick={() => onRemove(set)}
          aria-label={`Remover série extra ${set.setNumber}`}
          className="mt-4 flex size-9 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:text-destructive"
        >
          <Trash2 className="size-4" />
        </button>
      )}
    </li>
  )
}

export function SessionExerciseCard({
  exercise,
  inSuperset,
  readOnly,
  saveStates,
  onValuesChange,
  onCommitSet,
  onToggleSet,
  onToggleSkip,
  onToggleExerciseDone,
  onNotesCommit,
  onAddSet,
  onRemoveSet,
}: {
  exercise: SessionExerciseDetail
  inSuperset: boolean
  readOnly: boolean
  saveStates: Record<string, SaveState>
  onValuesChange: (setId: string, values: SetValues) => void
  onCommitSet: (set: SessionSetDetail, values: SetValues) => void
  onToggleSet: (
    exercise: SessionExerciseDetail,
    set: SessionSetDetail,
    values: SetValues,
  ) => void
  onToggleSkip: (exercise: SessionExerciseDetail) => void
  onToggleExerciseDone: (exercise: SessionExerciseDetail) => void
  onNotesCommit: (exercise: SessionExerciseDetail, notes: string) => void
  onAddSet: (exercise: SessionExerciseDetail) => void
  onRemoveSet: (exercise: SessionExerciseDetail, set: SessionSetDetail) => void
}) {
  const [notes, setNotes] = useState(exercise.notes ?? '')
  const skipped = exercise.status === 'skipped'
  const allSetsDone =
    exercise.sets.length > 0 && exercise.sets.every((set) => set.isCompleted)
  const details = formatPrescriptionDetails({
    targetSets: exercise.targetSets ?? exercise.sets.length,
    targetRepsMin: exercise.targetRepsMin,
    targetRepsMax: exercise.targetRepsMax,
    targetDurationSeconds: exercise.targetDurationSeconds,
    restSeconds: exercise.restSeconds,
    targetRir: exercise.targetRir,
  })
  const lastSummary = lastPerformanceSummary(exercise)

  return (
    <Card className={cn(skipped && 'opacity-60')}>
      <CardHeader className="gap-1.5">
        <div className="flex items-start justify-between gap-3">
          <CardTitle
            className={cn(
              'text-base',
              inSuperset && 'border-l-2 border-primary/60 pl-2.5',
            )}
          >
            {exercise.exerciseName}
            {skipped && (
              <span className="ml-2 text-xs font-medium text-muted-foreground">
                (pulado)
              </span>
            )}
          </CardTitle>
          {!readOnly && !skipped && (
            <button
              type="button"
              onClick={() => onToggleExerciseDone(exercise)}
              aria-pressed={allSetsDone}
              aria-label={
                allSetsDone
                  ? `Desmarcar exercício ${exercise.exerciseName}`
                  : `Marcar exercício ${exercise.exerciseName} como feito`
              }
              title={
                allSetsDone
                  ? 'Desmarcar exercício'
                  : 'Marcar exercício como feito (todas as séries)'
              }
              className={cn(
                'flex size-11 shrink-0 items-center justify-center rounded-full border-2 transition-colors',
                allSetsDone
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-border text-muted-foreground hover:border-primary/60',
              )}
            >
              <Check className="size-5" />
            </button>
          )}
          <span className="shrink-0 text-sm font-semibold text-primary">
            {formatPrescription({
              targetSets: exercise.targetSets ?? exercise.sets.length,
              targetRepsMin: exercise.targetRepsMin,
              targetRepsMax: exercise.targetRepsMax,
              targetDurationSeconds: exercise.targetDurationSeconds,
              restSeconds: exercise.restSeconds,
              targetRir: exercise.targetRir,
            })}
          </span>
        </div>
        {details && (
          <CardDescription>
            {details}
            {inSuperset ? ' · supersérie' : ''}
          </CardDescription>
        )}
        {exercise.alternatives.length > 0 && (
          <p className="text-sm text-muted-foreground">
            Alternativas: {exercise.alternatives.join(', ')}
          </p>
        )}
        {lastSummary && (
          <p className="text-sm text-muted-foreground">{lastSummary}</p>
        )}
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {!skipped && (
          <ul className="flex flex-col gap-2">
            {exercise.sets.map((set) => (
              <SetRow
                key={set.id}
                exercise={exercise}
                set={set}
                readOnly={readOnly}
                saveState={saveStates[set.id]}
                onValuesChange={onValuesChange}
                onCommit={onCommitSet}
                onToggleComplete={(target, values) =>
                  onToggleSet(exercise, target, values)
                }
                onRemove={
                  !set.isCompleted &&
                  exercise.targetSets !== null &&
                  set.setNumber > exercise.targetSets
                    ? (target) => onRemoveSet(exercise, target)
                    : null
                }
              />
            ))}
          </ul>
        )}

        {!readOnly && (
          <div className="flex flex-wrap gap-2">
            {!skipped && (
              <Button
                variant={allSetsDone ? 'secondary' : 'outline'}
                size="sm"
                className="min-h-10"
                aria-pressed={allSetsDone}
                onClick={() => onToggleExerciseDone(exercise)}
              >
                <Check />
                {allSetsDone
                  ? 'Desmarcar exercício'
                  : 'Marcar exercício como feito'}
              </Button>
            )}
            {!skipped && (
              <Button
                variant="outline"
                size="sm"
                className="min-h-10"
                onClick={() => onAddSet(exercise)}
              >
                <Plus />
                Série extra
              </Button>
            )}
            <Button
              variant="ghost"
              size="sm"
              className="min-h-10"
              onClick={() => onToggleSkip(exercise)}
            >
              {skipped ? <Undo2 /> : <SkipForward />}
              {skipped ? 'Desfazer pular' : 'Pular exercício'}
            </Button>
          </div>
        )}

        {readOnly ? (
          exercise.notes && (
            <p className="text-sm text-muted-foreground">{exercise.notes}</p>
          )
        ) : (
          <Textarea
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            onBlur={() => {
              if (notes.trim() !== (exercise.notes ?? '')) {
                onNotesCommit(exercise, notes.trim())
              }
            }}
            placeholder="Observação do exercício (opcional)"
            aria-label={`Observação de ${exercise.exerciseName}`}
            className="min-h-11 py-2.5 text-sm"
            rows={1}
          />
        )}
      </CardContent>
    </Card>
  )
}

function SessionEditor({
  initialDetail,
  fromCache,
}: {
  initialDetail: SessionDetail
  fromCache: boolean
}) {
  const navigate = useNavigate()
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const online = useOnlineStatus()
  const pendingCount = usePendingMutationsCount()

  const [detail, setDetail] = useState<SessionDetail>(initialDetail)
  // Espelho síncrono do estado: handlers sempre partem da versão mais
  // recente, sem uma edição sobrescrever a anterior por closure velha
  // (blur + check no mesmo toque, marcar exercício inteiro etc.).
  const detailRef = useRef<SessionDetail>(initialDetail)
  const { startRestTimer, clearRestTimerForSession } = useRestTimer()
  const [saveStates, setSaveStates] = useState<Record<string, SaveState>>({})
  const [showFinish, setShowFinish] = useState(false)
  const [effort, setEffort] = useState<number | null>(
    initialDetail.perceivedEffort,
  )
  const [sessionNotes, setSessionNotes] = useState(initialDetail.notes ?? '')
  const [durationMinutesText, setDurationMinutesText] = useState('60')
  const [finishedSummary, setFinishedSummary] = useState<{
    durationSeconds: number
    volumeKg: number
    doneExercises: number
    skippedExercises: number
    pending: boolean
  } | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  const elapsed = useElapsedSeconds(detail.startedAt, detail.finishedAt)
  // Registro de um dia passado: sem relógio ao vivo nem timer de
  // descanso, e os horários são realinhados para o dia do treino.
  const retroactive = isRetroactiveSession(detail)

  const progress = useMemo(() => sessionProgress(detail.exercises), [detail])
  const volume = useMemo(
    () => sessionVolume(detail.exercises.flatMap((exercise) => exercise.sets)),
    [detail],
  )

  function updateDetail(next: SessionDetail) {
    const stamped: SessionDetail = {
      ...next,
      updatedAt: new Date().toISOString(),
    }
    detailRef.current = stamped
    setDetail(stamped)
    // Snapshot local imediato (espelho síncrono + IndexedDB) e cache da
    // query alinhado: sair e voltar, ou o app ser morto e reabrir,
    // mostra exatamente o que estava preenchido no aparelho.
    void saveSessionSnapshot(stamped)
    queryClient.setQueryData(sessionDetailQueryKey(user?.id, stamped.id), {
      detail: stamped,
      fromCache: false,
    })
  }

  function patchSet(
    setId: string,
    patch: Partial<SessionSetDetail>,
  ): SessionDetail {
    const current = detailRef.current
    const next: SessionDetail = {
      ...current,
      exercises: current.exercises.map((exercise) => ({
        ...exercise,
        sets: exercise.sets.map((set) =>
          set.id === setId
            ? { ...set, ...patch, updatedAt: new Date().toISOString() }
            : set,
        ),
      })),
    }
    updateDetail(next)
    return next
  }

  async function persistSet(
    set: SessionSetDetail,
    values: SetValues,
    isCompleted: boolean,
  ) {
    setSaveStates((current) => ({ ...current, [set.id]: 'saving' }))
    const status = await persistMutation({
      entity: 'session_sets',
      entityId: set.id,
      operation: 'update',
      payload: {
        load_kg: values.loadKg,
        reps: values.reps,
        duration_seconds: values.durationSeconds,
        rir: values.rir,
        is_completed: isCompleted,
        completed_at: isCompleted
          ? retroactive
            ? neutralStartedAtIso(detail.localDate)
            : new Date().toISOString()
          : null,
      },
    })
    setSaveStates((current) => ({ ...current, [set.id]: status }))
  }

  function onValuesChange(setId: string, values: SetValues) {
    patchSet(setId, values)
  }

  function onCommitSet(set: SessionSetDetail, values: SetValues) {
    patchSet(set.id, values)
    void persistSet(set, values, set.isCompleted)
  }

  function onToggleSet(
    exercise: SessionExerciseDetail,
    set: SessionSetDetail,
    values: SetValues,
  ) {
    const nextCompleted = !set.isCompleted
    patchSet(set.id, {
      ...values,
      isCompleted: nextCompleted,
      completedAt: nextCompleted
        ? retroactive
          ? neutralStartedAtIso(detail.localDate)
          : new Date().toISOString()
        : null,
    })
    void persistSet(set, values, nextCompleted)
    if (
      nextCompleted &&
      !retroactive &&
      exercise.restSeconds &&
      exercise.restSeconds > 0
    ) {
      // Vibração curta no próprio toque: confirma a série e "arma" a
      // vibração no Android, que pode bloquear vibrate sem gesto
      // recente na página quando o descanso zerar.
      try {
        navigator.vibrate?.(15)
      } catch {
        // Sem suporte: segue só o aviso visual.
      }
      startRestTimer({
        sessionId: detailRef.current.id,
        workoutLabel: `${detailRef.current.workoutCode ? `${detailRef.current.workoutCode} — ` : ''}${detailRef.current.workoutName}`,
        seconds: exercise.restSeconds,
      })
    }
  }

  function onToggleSkip(exercise: SessionExerciseDetail) {
    const nextStatus = exercise.status === 'skipped' ? 'pending' : 'skipped'
    updateDetail({
      ...detailRef.current,
      exercises: detailRef.current.exercises.map((candidate) =>
        candidate.id === exercise.id
          ? { ...candidate, status: nextStatus }
          : candidate,
      ),
    })
    void persistMutation({
      entity: 'session_exercises',
      entityId: exercise.id,
      operation: 'update',
      payload: { status: nextStatus },
    })
  }

  /**
   * Marca o exercício inteiro como feito (todas as séries de uma vez)
   * ou desfaz. Preenche reps/duração vazios com a última performance
   * ou o alvo, mantém o que foi digitado e persiste em lote pela
   * mesma fila — útil no retroativo e para quem não marca série a
   * série.
   */
  function onToggleExerciseDone(exercise: SessionExerciseDetail) {
    const current =
      detailRef.current.exercises.find((item) => item.id === exercise.id) ??
      exercise
    const allDone =
      current.sets.length > 0 && current.sets.every((set) => set.isCompleted)
    const completed = !allDone
    const completedAt = retroactive
      ? neutralStartedAtIso(detailRef.current.localDate)
      : new Date().toISOString()
    const nextSets = toggleExerciseSets(current, completed, completedAt).map(
      (set) => ({ ...set, updatedAt: new Date().toISOString() }),
    )
    const nextStatus = completed ? 'done' : 'pending'

    updateDetail({
      ...detailRef.current,
      exercises: detailRef.current.exercises.map((candidate) =>
        candidate.id === exercise.id
          ? {
              ...candidate,
              status: nextStatus,
              updatedAt: new Date().toISOString(),
              sets: nextSets,
            }
          : candidate,
      ),
    })

    for (const set of nextSets) {
      void persistSet(
        set,
        {
          loadKg: set.loadKg,
          reps: set.reps,
          durationSeconds: set.durationSeconds,
          rir: set.rir,
        },
        set.isCompleted,
      )
    }
    void persistMutation({
      entity: 'session_exercises',
      entityId: exercise.id,
      operation: 'update',
      payload: { status: nextStatus },
    })

    if (
      completed &&
      !retroactive &&
      exercise.restSeconds &&
      exercise.restSeconds > 0
    ) {
      try {
        navigator.vibrate?.(15)
      } catch {
        // Sem suporte: segue só o aviso visual.
      }
      startRestTimer({
        sessionId: detailRef.current.id,
        workoutLabel: `${detailRef.current.workoutCode ? `${detailRef.current.workoutCode} — ` : ''}${detailRef.current.workoutName}`,
        seconds: exercise.restSeconds,
      })
    }
  }

  function onNotesCommit(exercise: SessionExerciseDetail, notes: string) {
    updateDetail({
      ...detailRef.current,
      exercises: detailRef.current.exercises.map((candidate) =>
        candidate.id === exercise.id
          ? { ...candidate, notes: notes || null }
          : candidate,
      ),
    })
    void persistMutation({
      entity: 'session_exercises',
      entityId: exercise.id,
      operation: 'update',
      payload: { notes: notes || null },
    })
  }

  function onAddSet(exercise: SessionExerciseDetail) {
    const sides = [...new Set(exercise.sets.map((set) => set.side))]
    const nextNumber =
      Math.max(0, ...exercise.sets.map((set) => set.setNumber)) + 1
    const newSets: SessionSetDetail[] = sides.map((side) => ({
      id: crypto.randomUUID(),
      setNumber: nextNumber,
      setType: 'working',
      side,
      reps: null,
      loadKg: null,
      rir: null,
      durationSeconds: null,
      isCompleted: false,
      completedAt: null,
      notes: null,
    }))
    updateDetail({
      ...detailRef.current,
      exercises: detailRef.current.exercises.map((candidate) =>
        candidate.id === exercise.id
          ? { ...candidate, sets: [...candidate.sets, ...newSets] }
          : candidate,
      ),
    })
    for (const set of newSets) {
      void persistMutation({
        entity: 'session_sets',
        entityId: set.id,
        operation: 'upsert',
        payload: {
          id: set.id,
          user_id: detailRef.current.userId,
          session_exercise_id: exercise.id,
          set_number: set.setNumber,
          set_type: set.setType,
          side: set.side,
          is_completed: false,
        },
      })
    }
  }

  function onRemoveSet(exercise: SessionExerciseDetail, set: SessionSetDetail) {
    if (!detail) return
    updateDetail({
      ...detailRef.current,
      exercises: detailRef.current.exercises.map((candidate) =>
        candidate.id === exercise.id
          ? {
              ...candidate,
              sets: candidate.sets.filter((item) => item.id !== set.id),
            }
          : candidate,
      ),
    })
    void persistMutation({
      entity: 'session_sets',
      entityId: set.id,
      operation: 'delete',
      payload: {},
    })
  }

  async function invalidateSessionQueries() {
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: activeSessionQueryKey(user?.id),
      }),
      queryClient.invalidateQueries({
        queryKey: historyQueryKey(user?.id),
      }),
      queryClient.invalidateQueries({
        queryKey: lastCompletedQueryKey(user?.id),
      }),
      queryClient.invalidateQueries({
        queryKey: sessionDetailQueryKey(user?.id, detail.id),
      }),
    ])
  }

  async function onFinish() {
    setActionError(null)
    // Retroativo: início ao meio-dia do dia do treino e fim pela
    // duração aproximada informada, para o histórico fazer sentido.
    const retroactiveDurationMinutes =
      parseIntegerInput(durationMinutesText) ?? 0
    const startedAt = retroactive
      ? new Date(neutralStartedAtIso(detail.localDate))
      : new Date(detail.startedAt)
    const finishedAt = retroactive
      ? new Date(startedAt.getTime() + retroactiveDurationMinutes * 60_000)
      : new Date()
    // Exercício com série concluída vira "done"; pulado continua pulado.
    const exercises = detail.exercises.map((exercise) => {
      if (exercise.status === 'skipped') return exercise
      const anyCompleted = exercise.sets.some((set) => set.isCompleted)
      return {
        ...exercise,
        status: anyCompleted ? ('done' as const) : exercise.status,
      }
    })
    for (const exercise of exercises) {
      const before = detail.exercises.find((item) => item.id === exercise.id)
      if (before && before.status !== exercise.status) {
        void persistMutation({
          entity: 'session_exercises',
          entityId: exercise.id,
          operation: 'update',
          payload: { status: exercise.status },
        })
      }
    }
    const status = await persistMutation({
      entity: 'workout_sessions',
      entityId: detail.id,
      operation: 'update',
      payload: {
        status: 'completed',
        ...(retroactive ? { started_at: startedAt.toISOString() } : {}),
        finished_at: finishedAt.toISOString(),
        perceived_effort: effort,
        notes: sessionNotes.trim() || null,
      },
    })
    const next: SessionDetail = {
      ...detail,
      exercises,
      status: 'completed',
      startedAt: startedAt.toISOString(),
      finishedAt: finishedAt.toISOString(),
      perceivedEffort: effort,
      notes: sessionNotes.trim() || null,
    }
    updateDetail(next)
    clearRestTimerForSession(detail.id)
    setFinishedSummary({
      durationSeconds: Math.max(
        0,
        Math.floor((finishedAt.getTime() - startedAt.getTime()) / 1000),
      ),
      volumeKg: volume,
      doneExercises: exercises.filter((exercise) => exercise.status === 'done')
        .length,
      skippedExercises: exercises.filter(
        (exercise) => exercise.status === 'skipped',
      ).length,
      pending: status === 'pending',
    })
    await invalidateSessionQueries()
  }

  async function onCancel() {
    const confirmed = window.confirm(
      'Cancelar este treino? Ele fica no histórico como cancelado.',
    )
    if (!confirmed) return
    await persistMutation({
      entity: 'workout_sessions',
      entityId: detail.id,
      operation: 'update',
      payload: {
        status: 'cancelled',
        ...(retroactive
          ? { started_at: neutralStartedAtIso(detail.localDate) }
          : {}),
        finished_at: retroactive
          ? neutralStartedAtIso(detail.localDate)
          : new Date().toISOString(),
      },
    })
    clearRestTimerForSession(detail.id)
    await invalidateSessionQueries()
    navigate('/historico', { replace: true })
  }

  if (finishedSummary) {
    return (
      <div className="flex flex-col gap-5">
        <Card className="border-primary/60">
          <CardHeader className="items-center gap-2 text-center">
            <span className="text-4xl" aria-hidden>
              💪
            </span>
            <CardTitle className="text-2xl">
              {retroactive ? 'Treino registrado' : 'Hoje eu treinei'}
            </CardTitle>
            <CardDescription>
              {detail.workoutCode ? `${detail.workoutCode} — ` : ''}
              {detail.workoutName} · {formatLocalDate(detail.localDate)}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <dl className="grid grid-cols-3 gap-3 text-center">
              <div>
                <dt className="text-xs text-muted-foreground">Duração</dt>
                <dd className="text-lg font-bold">
                  {formatDurationShort(finishedSummary.durationSeconds)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Volume</dt>
                <dd className="text-lg font-bold">
                  {formatDecimal(Math.round(finishedSummary.volumeKg))} kg
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Exercícios</dt>
                <dd className="text-lg font-bold">
                  {finishedSummary.doneExercises}
                  {finishedSummary.skippedExercises > 0
                    ? ` (+${finishedSummary.skippedExercises} pulados)`
                    : ''}
                </dd>
              </div>
            </dl>
            {finishedSummary.pending && (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <CloudOff className="size-4 shrink-0" />
                Finalizado neste aparelho; sincroniza quando a internet voltar.
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <Link to="/historico" className={buttonVariants()}>
                <History />
                Ver histórico
              </Link>
              <Link to="/" className={buttonVariants({ variant: 'secondary' })}>
                Voltar ao início
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    )
  }

  const readOnly = detail.status !== 'in_progress'
  const groupCounts = new Map<string, number>()
  for (const exercise of detail.exercises) {
    if (exercise.groupKey) {
      groupCounts.set(
        exercise.groupKey,
        (groupCounts.get(exercise.groupKey) ?? 0) + 1,
      )
    }
  }

  return (
    <div className="flex flex-col gap-5 pb-24">
      <Link
        to={readOnly ? '/historico' : '/fichas'}
        className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" />
        {readOnly ? 'Voltar ao histórico' : 'Voltar às fichas'}
      </Link>

      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-bold tracking-tight">
          {detail.workoutCode ? `${detail.workoutCode} — ` : ''}
          {detail.workoutName}
        </h1>
        {retroactive && (
          <p className="inline-flex w-fit items-center gap-1.5 rounded-full border border-primary/50 px-2.5 py-1 text-xs font-medium text-primary">
            <CalendarClock className="size-3.5" />
            Registro retroativo — treino de {formatLocalDate(detail.localDate)}
          </p>
        )}
        <p className="text-sm text-muted-foreground">
          {formatLocalDate(detail.localDate)} ·{' '}
          {readOnly
            ? detail.status === 'completed'
              ? 'concluído'
              : 'cancelado'
            : 'em andamento'}
          {retroactive
            ? readOnly && elapsed > 0
              ? ` · ${formatDurationShort(elapsed)}`
              : ''
            : ` · ${formatClock(elapsed)}`}
          {detail.perceivedEffort !== null
            ? ` · esforço ${detail.perceivedEffort}/10`
            : ''}
        </p>
        <div
          className="h-2 overflow-hidden rounded-full bg-secondary"
          role="progressbar"
          aria-valuenow={progress.done}
          aria-valuemax={progress.total}
          aria-label="Progresso do treino"
        >
          <div
            className="h-full rounded-full bg-primary transition-[width]"
            style={{
              width:
                progress.total > 0
                  ? `${(progress.done / progress.total) * 100}%`
                  : '0%',
            }}
          />
        </div>
        <p className="text-sm text-muted-foreground">
          {progress.done} de {progress.total} séries concluídas
          {volume > 0
            ? ` · volume ${formatDecimal(Math.round(volume))} kg`
            : ''}
        </p>
        {(!online || pendingCount > 0 || fromCache) && (
          <p
            role="status"
            className="flex items-center gap-2 rounded-md border border-border bg-secondary/50 p-2.5 text-sm"
          >
            <CloudOff className="size-4 shrink-0" />
            {!online
              ? 'Sem internet: pode treinar, tudo fica salvo neste aparelho e sincroniza depois.'
              : pendingCount > 0
                ? `${pendingCount} ${pendingCount === 1 ? 'alteração aguardando' : 'alterações aguardando'} sincronização…`
                : 'Mostrando a cópia salva neste aparelho.'}
          </p>
        )}
      </header>

      {detail.exercises.map((exercise) => (
        <SessionExerciseCard
          key={exercise.id}
          exercise={exercise}
          inSuperset={
            exercise.groupKey !== null &&
            (groupCounts.get(exercise.groupKey) ?? 0) > 1
          }
          readOnly={readOnly}
          saveStates={saveStates}
          onValuesChange={onValuesChange}
          onCommitSet={onCommitSet}
          onToggleSet={onToggleSet}
          onToggleSkip={onToggleSkip}
          onToggleExerciseDone={onToggleExerciseDone}
          onNotesCommit={onNotesCommit}
          onAddSet={onAddSet}
          onRemoveSet={onRemoveSet}
        />
      ))}

      {readOnly && detail.notes && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Observação da sessão</CardTitle>
            <CardDescription>{detail.notes}</CardDescription>
          </CardHeader>
        </Card>
      )}

      {!readOnly && (
        <section className="flex flex-col gap-3" aria-label="Finalizar treino">
          {!showFinish ? (
            <div className="flex flex-col gap-2">
              <Button
                size="lg"
                className="min-h-12 w-full text-base"
                onClick={() => setShowFinish(true)}
              >
                <Check />
                Finalizar treino
              </Button>
              <Button
                variant="ghost"
                className="min-h-11 self-center text-muted-foreground"
                onClick={() => void onCancel()}
              >
                Cancelar treino
              </Button>
            </div>
          ) : (
            <Card>
              <CardHeader>
                <CardTitle>Finalizar treino</CardTitle>
                <CardDescription>
                  {progress.done} de {progress.total} séries · volume{' '}
                  {formatDecimal(Math.round(volume))} kg
                  {retroactive
                    ? ` · treino de ${formatLocalDate(detail.localDate)}`
                    : ` · ${formatDurationShort(elapsed)}`}
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                <div className="flex flex-col gap-2">
                  <p className="text-sm font-medium">
                    Percepção de esforço (opcional)
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((value) => (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={effort === value}
                        onClick={() =>
                          setEffort(effort === value ? null : value)
                        }
                        className={cn(
                          'flex size-10 items-center justify-center rounded-full border text-sm font-semibold',
                          effort === value
                            ? 'border-primary bg-primary text-primary-foreground'
                            : 'border-border text-muted-foreground',
                        )}
                      >
                        {value}
                      </button>
                    ))}
                  </div>
                </div>
                {retroactive && (
                  <label className="flex flex-col gap-1.5">
                    <span className="text-sm font-medium">
                      Duração aproximada do treino (minutos)
                    </span>
                    <Input
                      className="h-12 max-w-32 text-center text-lg font-semibold"
                      inputMode="numeric"
                      value={durationMinutesText}
                      onChange={(event) =>
                        setDurationMinutesText(event.target.value)
                      }
                      aria-label="Duração aproximada em minutos"
                    />
                  </label>
                )}
                <Textarea
                  value={sessionNotes}
                  onChange={(event) => setSessionNotes(event.target.value)}
                  placeholder="Como foi o treino? (opcional)"
                  aria-label="Observação da sessão"
                  className="min-h-20"
                />
                <FieldError message={actionError ?? undefined} />
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="lg"
                    className="min-h-12 flex-1"
                    onClick={() => void onFinish()}
                  >
                    {retroactive
                      ? 'Confirmar registro 💪'
                      : 'Confirmar: hoje eu treinei 💪'}
                  </Button>
                  <Button
                    variant="outline"
                    size="lg"
                    className="min-h-12"
                    onClick={() => setShowFinish(false)}
                  >
                    Voltar
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}
        </section>
      )}
    </div>
  )
}

export function SessionPage() {
  const { id = '' } = useParams()
  const { data, isLoading, error, refetch } = useSessionDetail(id)

  if (isLoading) {
    return (
      <Card>
        <CardContent className="flex items-center gap-2 pt-5 text-sm text-muted-foreground">
          <LoaderCircle className="size-4 animate-spin" />
          Carregando o treino…
        </CardContent>
      </Card>
    )
  }

  if (error) {
    return (
      <Card className="border-destructive/50">
        <CardHeader className="flex-row items-start gap-3 space-y-0">
          <TriangleAlert className="mt-0.5 size-5 shrink-0 text-destructive" />
          <div className="flex flex-col items-start gap-2">
            <div className="flex flex-col gap-1.5">
              <CardTitle>Não deu para carregar o treino</CardTitle>
              <CardDescription>
                {friendlySupabaseError(error)} Sem internet, a sessão só abre se
                já tiver sido aberta antes neste aparelho.
              </CardDescription>
            </div>
            <Button variant="outline" size="sm" onClick={() => void refetch()}>
              Tentar de novo
            </Button>
          </div>
        </CardHeader>
      </Card>
    )
  }

  if (!data?.detail) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Treino não encontrado</CardTitle>
          <CardDescription>
            O link pode estar incorreto ou a sessão foi removida.
          </CardDescription>
        </CardHeader>
      </Card>
    )
  }

  return (
    <SessionEditor
      key={data.detail.id}
      initialDetail={data.detail}
      fromCache={data.fromCache}
    />
  )
}
