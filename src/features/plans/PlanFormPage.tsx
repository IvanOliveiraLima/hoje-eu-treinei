import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Copy,
  LoaderCircle,
  Plus,
  Save,
  Trash2,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import {
  FormProvider,
  useFieldArray,
  useForm,
  useFormContext,
  useWatch,
  type Path,
} from 'react-hook-form'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Button } from '../../components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../components/ui/card'
import { FieldError, Input, Textarea } from '../../components/ui/input'
import { friendlySupabaseError } from '../../lib/errors'
import { cn } from '../../lib/utils'
import {
  defaultExercise,
  defaultWorkout,
  emptyPlanForm,
  formToPlanImport,
  nextWorkoutCode,
  planDetailToForm,
  type PlanFormValues,
} from './plan-form'
import { ErrorCard, LoadingCard, PageHeader } from './PlansPages'
import { useExerciseCatalog, usePlanDetail, useSavePlan } from './plans-hooks'

const CATALOG_LIST_ID = 'exercise-catalog-suggestions'

type FieldErrors = Record<string, string>

interface FormUiContext {
  errors: FieldErrors
  clearError: (path: string) => void
  catalogNames: Set<string>
}

// Contexto simples via props para erros/catalogo; o estado do
// formulário em si vem do React Hook Form (FormProvider).

type RegisterFn = ReturnType<typeof useForm<PlanFormValues>>['register']

function fieldProps(register: RegisterFn, path: string, ui: FormUiContext) {
  return {
    id: `field-${path}`,
    'aria-invalid': ui.errors[path] ? true : undefined,
    ...register(path as Path<PlanFormValues>, {
      onChange: () => ui.clearError(path),
    }),
  }
}

function LabeledField({
  label,
  path,
  ui,
  className,
  children,
}: {
  label: string
  path: string
  ui: FormUiContext
  className?: string
  children: React.ReactNode
}) {
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <label htmlFor={`field-${path}`} className="text-sm font-medium">
        {label}
      </label>
      {children}
      <FieldError message={ui.errors[path]} />
    </div>
  )
}

function IconAction({
  label,
  onClick,
  disabled,
  destructive,
  children,
}: {
  label: string
  onClick: () => void
  disabled?: boolean
  destructive?: boolean
  children: React.ReactNode
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className={cn('h-11 w-11 shrink-0', destructive && 'text-destructive')}
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
    >
      {children}
    </Button>
  )
}

function ExerciseEditor({
  workoutIndex,
  exerciseIndex,
  totalExercises,
  ui,
  onMove,
  onDuplicate,
  onRemove,
}: {
  workoutIndex: number
  exerciseIndex: number
  totalExercises: number
  ui: FormUiContext
  onMove: (from: number, to: number) => void
  onDuplicate: (index: number) => void
  onRemove: (index: number) => void
}) {
  const { control, setValue, register } = useFormContext<PlanFormValues>()
  const base = `workouts.${workoutIndex}.exercises.${exerciseIndex}`
  const mode = useWatch({
    control,
    name: `${base}.mode` as Path<PlanFormValues>,
  }) as PlanFormValues['workouts'][number]['exercises'][number]['mode']
  const exerciseName = useWatch({
    control,
    name: `${base}.exercise` as Path<PlanFormValues>,
  }) as string
  const isNewExercise =
    exerciseName.trim().length > 0 &&
    !ui.catalogNames.has(exerciseName.trim().toLowerCase())

  const nameProps = fieldProps(register, `${base}.exercise`, ui)
  const alternativesProps = fieldProps(register, `${base}.alternativesText`, ui)
  const setsProps = fieldProps(register, `${base}.sets`, ui)
  const repsMinProps = fieldProps(register, `${base}.repsMin`, ui)
  const repsMaxProps = fieldProps(register, `${base}.repsMax`, ui)
  const durationProps = fieldProps(register, `${base}.durationSeconds`, ui)
  const restProps = fieldProps(register, `${base}.restSeconds`, ui)
  const rirProps = fieldProps(register, `${base}.targetRir`, ui)
  const notesProps = fieldProps(register, `${base}.notes`, ui)
  const supersetProps = fieldProps(register, `${base}.supersetWithPrevious`, ui)

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-border p-3">
      <div className="flex items-center justify-between gap-1">
        <p className="text-sm font-semibold">Exercício {exerciseIndex + 1}</p>
        <div className="flex">
          <IconAction
            label="Mover exercício para cima"
            onClick={() => onMove(exerciseIndex, exerciseIndex - 1)}
            disabled={exerciseIndex === 0}
          >
            <ArrowUp />
          </IconAction>
          <IconAction
            label="Mover exercício para baixo"
            onClick={() => onMove(exerciseIndex, exerciseIndex + 1)}
            disabled={exerciseIndex === totalExercises - 1}
          >
            <ArrowDown />
          </IconAction>
          <IconAction
            label="Duplicar exercício"
            onClick={() => onDuplicate(exerciseIndex)}
          >
            <Copy />
          </IconAction>
          <IconAction
            label="Remover exercício"
            onClick={() => onRemove(exerciseIndex)}
            disabled={totalExercises === 1}
            destructive
          >
            <Trash2 />
          </IconAction>
        </div>
      </div>

      <LabeledField label="Nome do exercício" path={`${base}.exercise`} ui={ui}>
        <Input
          {...nameProps}
          list={CATALOG_LIST_ID}
          placeholder="Ex.: Supino reto com barra"
          autoComplete="off"
        />
        {isNewExercise && (
          <p className="text-xs text-muted-foreground">
            Novo no catálogo: será criado como exercício personalizado seu.
          </p>
        )}
      </LabeledField>

      <div className="grid grid-cols-3 gap-2">
        <LabeledField label="Séries" path={`${base}.sets`} ui={ui}>
          <Input {...setsProps} inputMode="numeric" pattern="[0-9]*" />
        </LabeledField>
        <LabeledField label="Descanso (s)" path={`${base}.restSeconds`} ui={ui}>
          <Input {...restProps} inputMode="numeric" pattern="[0-9]*" />
        </LabeledField>
        <LabeledField label="RIR alvo" path={`${base}.targetRir`} ui={ui}>
          <Input {...rirProps} inputMode="decimal" placeholder="Opcional" />
        </LabeledField>
      </div>

      <div className="flex flex-col gap-1.5">
        <span className="text-sm font-medium">Prescrição</span>
        <div
          className="grid grid-cols-2 gap-2"
          role="group"
          aria-label="Tipo de prescrição"
        >
          <Button
            type="button"
            variant={mode === 'reps' ? 'default' : 'outline'}
            aria-pressed={mode === 'reps'}
            onClick={() =>
              setValue(`${base}.mode` as Path<PlanFormValues>, 'reps', {
                shouldDirty: true,
              })
            }
          >
            Repetições
          </Button>
          <Button
            type="button"
            variant={mode === 'duration' ? 'default' : 'outline'}
            aria-pressed={mode === 'duration'}
            onClick={() =>
              setValue(`${base}.mode` as Path<PlanFormValues>, 'duration', {
                shouldDirty: true,
              })
            }
          >
            Tempo
          </Button>
        </div>
      </div>

      {mode === 'reps' ? (
        <div className="grid grid-cols-2 gap-2">
          <LabeledField label="Reps mínimas" path={`${base}.repsMin`} ui={ui}>
            <Input {...repsMinProps} inputMode="numeric" pattern="[0-9]*" />
          </LabeledField>
          <LabeledField label="Reps máximas" path={`${base}.repsMax`} ui={ui}>
            <Input {...repsMaxProps} inputMode="numeric" pattern="[0-9]*" />
          </LabeledField>
        </div>
      ) : (
        <LabeledField
          label="Duração (segundos)"
          path={`${base}.durationSeconds`}
          ui={ui}
        >
          <Input {...durationProps} inputMode="numeric" pattern="[0-9]*" />
        </LabeledField>
      )}

      <LabeledField
        label="Alternativas (separadas por vírgula)"
        path={`${base}.alternativesText`}
        ui={ui}
      >
        <Input
          {...alternativesProps}
          placeholder="Ex.: Supino com halteres, Supino no Smith"
          autoComplete="off"
        />
      </LabeledField>

      {exerciseIndex > 0 && (
        <label className="flex min-h-11 items-center gap-3 text-sm font-medium">
          <input
            {...supersetProps}
            type="checkbox"
            className="size-5 shrink-0 accent-primary"
          />
          Supersérie com o exercício anterior
        </label>
      )}

      <LabeledField label="Observações" path={`${base}.notes`} ui={ui}>
        <Input {...notesProps} placeholder="Opcional" />
      </LabeledField>
    </div>
  )
}

function WorkoutEditor({
  workoutIndex,
  totalWorkouts,
  ui,
  onMove,
  onDuplicate,
  onRemove,
}: {
  workoutIndex: number
  totalWorkouts: number
  ui: FormUiContext
  onMove: (from: number, to: number) => void
  onDuplicate: (index: number) => void
  onRemove: (index: number) => void
}) {
  const { control, getValues, register } = useFormContext<PlanFormValues>()
  const exercises = useFieldArray({
    control,
    name: `workouts.${workoutIndex}.exercises` as 'workouts.0.exercises',
  })
  const base = `workouts.${workoutIndex}`

  const codeProps = fieldProps(register, `${base}.code`, ui)
  const nameProps = fieldProps(register, `${base}.name`, ui)
  const focusProps = fieldProps(register, `${base}.focus`, ui)
  const notesProps = fieldProps(register, `${base}.notes`, ui)

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between gap-1">
          <CardTitle>Treino {workoutIndex + 1}</CardTitle>
          <div className="flex">
            <IconAction
              label="Mover treino para cima"
              onClick={() => onMove(workoutIndex, workoutIndex - 1)}
              disabled={workoutIndex === 0}
            >
              <ArrowUp />
            </IconAction>
            <IconAction
              label="Mover treino para baixo"
              onClick={() => onMove(workoutIndex, workoutIndex + 1)}
              disabled={workoutIndex === totalWorkouts - 1}
            >
              <ArrowDown />
            </IconAction>
            <IconAction
              label="Duplicar treino"
              onClick={() => onDuplicate(workoutIndex)}
            >
              <Copy />
            </IconAction>
            <IconAction
              label="Remover treino"
              onClick={() => onRemove(workoutIndex)}
              disabled={totalWorkouts === 1}
              destructive
            >
              <Trash2 />
            </IconAction>
          </div>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex gap-2">
          <LabeledField
            label="Código"
            path={`${base}.code`}
            ui={ui}
            className="w-24 shrink-0"
          >
            <Input {...codeProps} placeholder="A" autoComplete="off" />
          </LabeledField>
          <LabeledField
            label="Nome do treino"
            path={`${base}.name`}
            ui={ui}
            className="flex-1"
          >
            <Input {...nameProps} placeholder="Ex.: Superior" />
          </LabeledField>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <LabeledField label="Foco" path={`${base}.focus`} ui={ui}>
            <Input {...focusProps} placeholder="Ex.: Peito e costas" />
          </LabeledField>
          <LabeledField
            label="Observações do treino"
            path={`${base}.notes`}
            ui={ui}
          >
            <Input {...notesProps} placeholder="Opcional" />
          </LabeledField>
        </div>

        <FieldError message={ui.errors[`${base}.exercises`]} />

        <div className="flex flex-col gap-3">
          {exercises.fields.map((field, exerciseIndex) => (
            <ExerciseEditor
              key={field.id}
              workoutIndex={workoutIndex}
              exerciseIndex={exerciseIndex}
              totalExercises={exercises.fields.length}
              ui={ui}
              onMove={(from, to) => exercises.move(from, to)}
              onDuplicate={(index) =>
                exercises.insert(
                  index + 1,
                  structuredClone(
                    getValues(
                      `workouts.${workoutIndex}.exercises.${index}` as Path<PlanFormValues>,
                    ) as PlanFormValues['workouts'][number]['exercises'][number],
                  ),
                )
              }
              onRemove={(index) => exercises.remove(index)}
            />
          ))}
        </div>

        <Button
          type="button"
          variant="outline"
          className="min-h-11"
          onClick={() => exercises.append(defaultExercise())}
        >
          <Plus />
          Adicionar exercício
        </Button>
      </CardContent>
    </Card>
  )
}

function PlanForm({
  initialValues,
  planId,
  currentVersionNumber,
}: {
  initialValues: PlanFormValues
  planId?: string
  currentVersionNumber?: number | null
}) {
  const navigate = useNavigate()
  const savePlan = useSavePlan()
  const catalog = useExerciseCatalog()
  const [errors, setErrors] = useState<FieldErrors>({})
  const [submitError, setSubmitError] = useState<string | null>(null)

  const form = useForm<PlanFormValues>({ defaultValues: initialValues })
  const {
    control,
    getValues,
    reset,
    formState: { isDirty },
  } = form
  const workouts = useFieldArray({ control, name: 'workouts' })

  const ui: FormUiContext = useMemo(
    () => ({
      errors,
      clearError: (path) =>
        setErrors((current) => {
          if (!current[path]) return current
          const next = { ...current }
          delete next[path]
          return next
        }),
      catalogNames: new Set(
        (catalog.data ?? []).map((item) => item.name.toLowerCase()),
      ),
    }),
    [errors, catalog.data],
  )

  useEffect(() => {
    if (!isDirty) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [isDirty])

  const backTarget = planId ? `/fichas/${planId}` : '/fichas'

  function onBack() {
    if (
      isDirty &&
      !window.confirm(
        'Você tem alterações não salvas. Sair mesmo assim e perder o que digitou?',
      )
    ) {
      return
    }
    navigate(backTarget)
  }

  async function onSubmit() {
    setSubmitError(null)
    const conversion = formToPlanImport(getValues())
    if (!conversion.ok) {
      setErrors(conversion.errors)
      const firstPath = Object.keys(conversion.errors)[0]
      requestAnimationFrame(() => {
        document
          .getElementById(`field-${firstPath}`)
          ?.scrollIntoView({ behavior: 'smooth', block: 'center' })
        document.getElementById(`field-${firstPath}`)?.focus()
      })
      return
    }
    setErrors({})
    try {
      const savedPlanId = await savePlan.mutateAsync({
        plan: conversion.data,
        planId,
      })
      reset(getValues())
      navigate(`/fichas/${savedPlanId}`, { replace: true })
    } catch (error) {
      // Mantém tudo que foi digitado: só mostra o erro e deixa tentar de novo.
      setSubmitError(friendlySupabaseError(error))
    }
  }

  const nameProps = fieldProps(form.register, 'name', ui)
  const goalProps = fieldProps(form.register, 'goal', ui)
  const notesProps = fieldProps(form.register, 'notes', ui)

  return (
    <FormProvider {...form}>
      <form
        className="flex flex-col gap-5"
        noValidate
        onSubmit={(event) => {
          event.preventDefault()
          void onSubmit()
        }}
      >
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 self-start text-sm font-medium text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" />
          {planId ? 'Voltar à ficha' : 'Voltar às fichas'}
        </button>

        <PageHeader
          title={planId ? 'Editar ficha' : 'Nova ficha'}
          description={
            planId
              ? `Salvar cria a versão ${currentVersionNumber ? `v${currentVersionNumber + 1}` : 'nova'} da ficha. Sessões já registradas não mudam.`
              : 'Monte a ficha treino a treino. Exercícios fora do catálogo são criados como personalizados seus.'
          }
        />

        <datalist id={CATALOG_LIST_ID}>
          {(catalog.data ?? []).map((item) => (
            <option key={item.name} value={item.name} />
          ))}
        </datalist>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle>Sobre a ficha</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <LabeledField label="Nome da ficha" path="name" ui={ui}>
              <Input {...nameProps} placeholder="Ex.: Hipertrofia A/B/C/D" />
            </LabeledField>
            <LabeledField label="Objetivo" path="goal" ui={ui}>
              <Input {...goalProps} placeholder="Ex.: Ganhar massa muscular" />
            </LabeledField>
            <LabeledField label="Observações" path="notes" ui={ui}>
              <Textarea
                {...notesProps}
                placeholder="Ex.: Semanas 1–2 em readaptação, RIR 3"
                className="min-h-20"
              />
            </LabeledField>
          </CardContent>
        </Card>

        <FieldError message={errors.workouts} />

        {workouts.fields.map((field, workoutIndex) => (
          <WorkoutEditor
            key={field.id}
            workoutIndex={workoutIndex}
            totalWorkouts={workouts.fields.length}
            ui={ui}
            onMove={(from, to) => workouts.move(from, to)}
            onDuplicate={(index) => {
              const copy = structuredClone(getValues(`workouts.${index}`))
              copy.code = nextWorkoutCode(
                getValues('workouts').map((workout) => workout.code),
              )
              workouts.insert(index + 1, copy)
            }}
            onRemove={(index) => {
              const workout = getValues(`workouts.${index}`)
              const hasContent =
                workout.name.trim() ||
                workout.exercises.some((e) => e.exercise.trim())
              if (
                hasContent &&
                !window.confirm(
                  `Remover o treino ${workout.code || index + 1} e seus exercícios?`,
                )
              ) {
                return
              }
              workouts.remove(index)
            }}
          />
        ))}

        <Button
          type="button"
          variant="secondary"
          className="min-h-11"
          onClick={() =>
            workouts.append(
              defaultWorkout(
                nextWorkoutCode(
                  getValues('workouts').map((workout) => workout.code),
                ),
              ),
            )
          }
        >
          <Plus />
          Adicionar treino
        </Button>

        <FieldError message={errors.form} />
        <FieldError message={submitError ?? undefined} />

        <div className="sticky bottom-20 z-10 flex gap-2 rounded-lg border border-border bg-background/95 p-2 shadow-lg backdrop-blur">
          <Button
            type="button"
            variant="outline"
            className="min-h-11 flex-1"
            onClick={onBack}
            disabled={savePlan.isPending}
          >
            Cancelar
          </Button>
          <Button
            type="submit"
            className="min-h-11 flex-[2]"
            disabled={savePlan.isPending}
          >
            {savePlan.isPending ? (
              <LoaderCircle className="animate-spin" />
            ) : (
              <Save />
            )}
            {savePlan.isPending
              ? 'Salvando…'
              : planId
                ? 'Salvar nova versão'
                : 'Criar ficha'}
          </Button>
        </div>
      </form>
    </FormProvider>
  )
}

export function NewPlanPage() {
  return <PlanForm initialValues={emptyPlanForm()} />
}

export function EditPlanPage() {
  const { id = '' } = useParams()
  const { data: plan, isLoading, error, refetch } = usePlanDetail(id)

  return (
    <div className="flex flex-col gap-5">
      {isLoading && <LoadingCard label="Carregando a ficha…" />}
      {error && <ErrorCard error={error} onRetry={() => void refetch()} />}

      {plan === null && !isLoading && (
        <>
          <Link
            to="/fichas"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="size-4" />
            Voltar às fichas
          </Link>
          <Card>
            <CardHeader>
              <CardTitle>Ficha não encontrada</CardTitle>
              <CardDescription>
                Ela pode ter sido arquivada ou o link está incorreto.
              </CardDescription>
            </CardHeader>
          </Card>
        </>
      )}

      {plan && plan.status === 'archived' && (
        <>
          <Link
            to={`/fichas/${plan.id}`}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="size-4" />
            Voltar à ficha
          </Link>
          <Card>
            <CardHeader>
              <CardTitle>Ficha arquivada</CardTitle>
              <CardDescription>
                Fichas arquivadas não podem ser editadas. Crie uma ficha nova ou
                importe uma para continuar treinando com ela.
              </CardDescription>
            </CardHeader>
          </Card>
        </>
      )}

      {plan && plan.status === 'active' && (
        <PlanForm
          key={`${plan.id}-v${plan.currentVersionNumber ?? 0}`}
          initialValues={planDetailToForm(plan)}
          planId={plan.id}
          currentVersionNumber={plan.currentVersionNumber}
        />
      )}
    </div>
  )
}
