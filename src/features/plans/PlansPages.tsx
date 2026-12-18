import {
  Archive,
  ArrowLeft,
  CalendarClock,
  ClipboardList,
  FileUp,
  Pencil,
  Plus,
  LoaderCircle,
  TriangleAlert,
} from 'lucide-react'
import { useRef, useState } from 'react'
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
import { FieldError, Textarea } from '../../components/ui/input'
import { friendlySupabaseError } from '../../lib/errors'
import { PendingProposalsCard } from '../ai-integration/ProposalPages'
import { ExportPlanButton } from '../export/ExportPlanButton'
import { StartWorkoutButton } from '../sessions/StartWorkoutButton'
import { cn } from '../../lib/utils'
import { examplePlan } from './example-plan'
import { examplePlanMarkdown } from './example-plan-markdown'
import { parsePlanImportText, type ParsePlanImportResult } from './import-plan'
import { parsePlanMarkdown } from './plan-markdown'
import type { PlanDetailExercise } from './plans-api'
import {
  formatDate,
  formatPrescription,
  formatPrescriptionDetails,
} from './plans-format'
import {
  useArchivePlan,
  useImportPlan,
  usePlanDetail,
  usePlans,
} from './plans-hooks'

export function PageHeader({
  title,
  description,
  action,
}: {
  title: string
  description?: string
  action?: React.ReactNode
}) {
  return (
    <header className="flex items-start justify-between gap-3">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
        {description && (
          <p className="text-sm text-muted-foreground">{description}</p>
        )}
      </div>
      {action}
    </header>
  )
}

export function ErrorCard({
  error,
  onRetry,
}: {
  error: unknown
  onRetry?: () => void
}) {
  return (
    <Card className="border-destructive/50">
      <CardHeader className="flex-row items-start gap-3 space-y-0">
        <TriangleAlert className="mt-0.5 size-5 shrink-0 text-destructive" />
        <div className="flex flex-col items-start gap-2">
          <div className="flex flex-col gap-1.5">
            <CardTitle>Não deu para carregar</CardTitle>
            <CardDescription>{friendlySupabaseError(error)}</CardDescription>
          </div>
          {onRetry && (
            <Button variant="outline" size="sm" onClick={onRetry}>
              Tentar de novo
            </Button>
          )}
        </div>
      </CardHeader>
    </Card>
  )
}

export function LoadingCard({ label }: { label: string }) {
  return (
    <Card>
      <CardContent className="flex items-center gap-2 pt-5 text-sm text-muted-foreground">
        <LoaderCircle className="size-4 animate-spin" />
        {label}
      </CardContent>
    </Card>
  )
}

export function PlansPage() {
  const { data: plans, isLoading, error, refetch } = usePlans()

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Fichas"
        description="Suas fichas ativas e os treinos de cada uma."
        action={
          <div className="flex shrink-0 flex-col gap-2 sm:flex-row">
            <Link to="/fichas/nova" className={buttonVariants()}>
              <Plus />
              Nova ficha
            </Link>
            <Link
              to="/fichas/importar"
              className={buttonVariants({ variant: 'outline' })}
            >
              <FileUp />
              Importar
            </Link>
          </div>
        }
      />

      <PendingProposalsCard />

      {isLoading && <LoadingCard label="Carregando suas fichas…" />}
      {error && <ErrorCard error={error} onRetry={() => void refetch()} />}

      {plans && plans.length === 0 && (
        <Card>
          <CardHeader className="flex-row items-start gap-3 space-y-0">
            <ClipboardList className="mt-0.5 size-5 shrink-0 text-primary" />
            <div className="flex flex-col gap-1.5">
              <CardTitle>Nenhuma ficha ainda</CardTitle>
              <CardDescription>
                Crie sua primeira ficha manualmente ou importe em Markdown ou
                JSON. Tem um exemplo pronto na tela de importação para testar o
                fluxo.
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            <Link to="/fichas/nova" className={buttonVariants()}>
              <Plus />
              Criar ficha manualmente
            </Link>
            <Link
              to="/fichas/importar"
              className={buttonVariants({ variant: 'outline' })}
            >
              <FileUp />
              Importar primeira ficha
            </Link>
          </CardContent>
        </Card>
      )}

      {plans?.map((plan) => (
        <Link
          key={plan.id}
          to={`/fichas/${plan.id}`}
          className="block rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Card className="transition-colors hover:border-primary/60">
            <CardHeader>
              <div className="flex items-start justify-between gap-3">
                <CardTitle>{plan.name}</CardTitle>
                {plan.currentVersionNumber !== null && (
                  <span className="shrink-0 rounded-full border border-border px-2 py-0.5 text-xs font-medium text-muted-foreground">
                    v{plan.currentVersionNumber}
                  </span>
                )}
              </div>
              <CardDescription>
                {[
                  plan.goal,
                  `${plan.workoutCount} ${plan.workoutCount === 1 ? 'treino' : 'treinos'}`,
                  `criada em ${formatDate(plan.createdAt)}`,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </CardDescription>
            </CardHeader>
          </Card>
        </Link>
      ))}
    </div>
  )
}

function ExerciseRow({
  exercise,
  inSuperset,
}: {
  exercise: PlanDetailExercise
  inSuperset: boolean
}) {
  const details = formatPrescriptionDetails(exercise)
  return (
    <li
      className={cn(
        'flex flex-col gap-1 py-3',
        inSuperset && 'border-l-2 border-primary/60 pl-3',
      )}
    >
      <div className="flex items-baseline justify-between gap-3">
        <p className="font-medium">
          {exercise.exerciseName}
          {exercise.isUnilateral && (
            <span className="text-sm font-normal text-muted-foreground">
              {' '}
              (por lado)
            </span>
          )}
        </p>
        <p className="shrink-0 text-sm font-semibold text-primary">
          {formatPrescription(exercise)}
        </p>
      </div>
      {details && <p className="text-sm text-muted-foreground">{details}</p>}
      {exercise.alternatives.length > 0 && (
        <p className="text-sm text-muted-foreground">
          Alternativas: {exercise.alternatives.join(', ')}
        </p>
      )}
      {exercise.notes && (
        <p className="text-sm text-muted-foreground">{exercise.notes}</p>
      )}
    </li>
  )
}

export function PlanDetailPage() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const { data: plan, isLoading, error, refetch } = usePlanDetail(id)
  const archive = useArchivePlan()
  const [archiveError, setArchiveError] = useState<string | null>(null)

  async function onArchive() {
    if (!plan) return
    const confirmed = window.confirm(
      `Arquivar a ficha "${plan.name}"? Ela sai da lista de fichas ativas, mas o histórico é preservado.`,
    )
    if (!confirmed) return
    setArchiveError(null)
    try {
      await archive.mutateAsync(plan.id)
      navigate('/fichas', { replace: true })
    } catch (err) {
      setArchiveError(friendlySupabaseError(err))
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <Link
        to="/fichas"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" />
        Voltar às fichas
      </Link>

      {isLoading && <LoadingCard label="Carregando a ficha…" />}
      {error && <ErrorCard error={error} onRetry={() => void refetch()} />}

      {plan === null && !isLoading && (
        <Card>
          <CardHeader>
            <CardTitle>Ficha não encontrada</CardTitle>
            <CardDescription>
              Ela pode ter sido arquivada ou o link está incorreto.
            </CardDescription>
          </CardHeader>
        </Card>
      )}

      {plan && (
        <>
          <PageHeader
            title={plan.name}
            description={[
              plan.goal,
              plan.currentVersionNumber !== null
                ? `versão ${plan.currentVersionNumber}`
                : null,
              plan.status === 'archived' ? 'arquivada' : null,
              `criada em ${formatDate(plan.createdAt)}`,
            ]
              .filter(Boolean)
              .join(' · ')}
          />
          {plan.versionNotes && (
            <p className="text-sm text-muted-foreground">{plan.versionNotes}</p>
          )}
          <div className="flex flex-wrap items-start gap-2">
            {plan.status === 'active' && (
              <>
                <Link
                  to={`/fichas/${plan.id}/editar`}
                  className={buttonVariants()}
                >
                  <Pencil />
                  Editar ficha
                </Link>
                <Link
                  to={`/treino-anterior?planId=${plan.id}`}
                  className={buttonVariants({ variant: 'outline' })}
                >
                  <CalendarClock />
                  Registrar treino anterior
                </Link>
              </>
            )}
            {/* Exportar é só leitura: funciona também arquivada. */}
            <ExportPlanButton plan={plan} />
          </div>

          {plan.workouts.map((workout) => {
            const groupCounts = new Map<string, number>()
            for (const exercise of workout.exercises) {
              if (exercise.groupKey) {
                groupCounts.set(
                  exercise.groupKey,
                  (groupCounts.get(exercise.groupKey) ?? 0) + 1,
                )
              }
            }
            return (
              <Card key={workout.id}>
                <CardHeader>
                  <CardTitle>
                    {workout.code} — {workout.name}
                  </CardTitle>
                  {(workout.focus || workout.notes) && (
                    <CardDescription>
                      {[workout.focus, workout.notes]
                        .filter(Boolean)
                        .join(' · ')}
                    </CardDescription>
                  )}
                </CardHeader>
                <CardContent className="flex flex-col gap-3">
                  {plan.status === 'active' && (
                    <StartWorkoutButton
                      planWorkoutId={workout.id}
                      label={`Iniciar treino ${workout.code}`}
                      className="w-full sm:w-auto"
                    />
                  )}
                  <ul className="divide-y divide-border">
                    {workout.exercises.map((exercise) => (
                      <ExerciseRow
                        key={exercise.id}
                        exercise={exercise}
                        inSuperset={
                          exercise.groupKey !== null &&
                          (groupCounts.get(exercise.groupKey) ?? 0) > 1
                        }
                      />
                    ))}
                  </ul>
                  {[...groupCounts.values()].some((count) => count > 1) && (
                    <p className="pt-2 text-xs text-muted-foreground">
                      Exercícios com a barra lateral verde formam supersérie: um
                      em seguida do outro, sem descanso entre eles.
                    </p>
                  )}
                </CardContent>
              </Card>
            )
          })}

          {plan.status === 'active' && (
            <div className="flex flex-col gap-2">
              <Button
                variant="outline"
                onClick={() => void onArchive()}
                disabled={archive.isPending}
                className="self-start"
              >
                {archive.isPending ? (
                  <LoaderCircle className="animate-spin" />
                ) : (
                  <Archive />
                )}
                Arquivar ficha
              </Button>
              <FieldError message={archiveError ?? undefined} />
            </div>
          )}
        </>
      )}
    </div>
  )
}

type ImportFormat = 'markdown' | 'json'

export function ImportPlanPage() {
  const navigate = useNavigate()
  const importPlan = useImportPlan()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [format, setFormat] = useState<ImportFormat>('markdown')
  const [texts, setTexts] = useState<Record<ImportFormat, string>>({
    markdown: '',
    json: '',
  })
  const [result, setResult] = useState<ParsePlanImportResult | null>(null)
  const [submitError, setSubmitError] = useState<string | null>(null)

  const text = texts[format]
  const isMarkdown = format === 'markdown'

  function onFormatChange(next: ImportFormat) {
    setFormat(next)
    setResult(null)
    setSubmitError(null)
  }

  function onTextChange(value: string, target: ImportFormat = format) {
    setTexts((prev) => ({ ...prev, [target]: value }))
    setResult(null)
    setSubmitError(null)
  }

  async function onFileChange(file: File | undefined) {
    if (!file) return
    // A extensão manda: .json abre no modo JSON, .md/.txt no Markdown.
    const target: ImportFormat = /\.json$/i.test(file.name)
      ? 'json'
      : 'markdown'
    setFormat(target)
    onTextChange(await file.text(), target)
  }

  function onValidate() {
    setSubmitError(null)
    setResult(isMarkdown ? parsePlanMarkdown(text) : parsePlanImportText(text))
  }

  async function onConfirm() {
    if (!result?.ok) return
    setSubmitError(null)
    try {
      const planId = await importPlan.mutateAsync({
        plan: result.data,
        source: isMarkdown ? 'import_markdown' : 'import_json',
      })
      navigate(`/fichas/${planId}`, { replace: true })
    } catch (error) {
      setSubmitError(friendlySupabaseError(error))
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <Link
        to="/fichas"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" />
        Voltar às fichas
      </Link>

      <PageHeader
        title="Importar ficha"
        description={
          isMarkdown
            ? 'Cole a ficha em Markdown (ex.: de uma conversa com IA) ou envie um arquivo .md. A gente valida e mostra uma prévia antes de gravar.'
            : 'Cole o JSON da ficha ou envie um arquivo .json. A gente valida e mostra uma prévia antes de gravar.'
        }
      />

      <div
        role="tablist"
        aria-label="Formato da importação"
        className="grid grid-cols-2 gap-1 rounded-lg border border-border p-1"
      >
        {(
          [
            { value: 'markdown', label: 'Markdown' },
            { value: 'json', label: 'JSON' },
          ] as const
        ).map((option) => (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={format === option.value}
            onClick={() => onFormatChange(option.value)}
            className={cn(
              'min-h-11 rounded-md text-sm font-medium transition-colors',
              format === option.value
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {option.label}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="secondary"
          onClick={() =>
            onTextChange(
              isMarkdown
                ? examplePlanMarkdown
                : JSON.stringify(examplePlan, null, 2),
            )
          }
        >
          Usar exemplo
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={() => fileInputRef.current?.click()}
        >
          <FileUp />
          {isMarkdown ? 'Enviar arquivo .md' : 'Enviar arquivo .json'}
        </Button>
        <input
          ref={fileInputRef}
          type="file"
          accept=".md,.markdown,.txt,.json,text/markdown,text/plain,application/json"
          className="hidden"
          aria-label="Arquivo da ficha"
          onChange={(event) => void onFileChange(event.target.files?.[0])}
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="plan-import-text" className="text-sm font-medium">
          {isMarkdown ? 'Markdown da ficha' : 'JSON da ficha'}
        </label>
        <Textarea
          id="plan-import-text"
          value={text}
          onChange={(event) => onTextChange(event.target.value)}
          placeholder={
            isMarkdown
              ? '# Nome da ficha\n\n## A - Superiores\n- Supino reto | 4x8-12 | descanso 90s'
              : '{"formatVersion": 1, "name": "Minha ficha", "workouts": [...]}'
          }
          className="min-h-56 font-mono text-sm"
          spellCheck={false}
        />
        {isMarkdown && (
          <p className="text-sm text-muted-foreground">
            Formato: <code># Nome</code>, divisões com <code>## A - Nome</code>{' '}
            e exercícios como{' '}
            <code>- Supino reto | 4x8-12 | descanso 90s | RIR 2</code>. Use{' '}
            <code>+</code> no lugar do <code>-</code> para supersérie com o
            exercício anterior.
          </p>
        )}
      </div>

      {result && !result.ok && (
        <Card className="border-destructive/50">
          <CardHeader>
            <CardTitle>
              {isMarkdown ? 'Confira o Markdown' : 'Confira o JSON'}
            </CardTitle>
            <CardDescription>
              Encontramos {result.errors.length}{' '}
              {result.errors.length === 1 ? 'problema' : 'problemas'}:
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="flex list-disc flex-col gap-1 pl-5 text-sm text-destructive">
              {result.errors.map((message) => (
                <li key={message}>{message}</li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      {result?.ok && (
        <Card className="border-primary/50">
          <CardHeader>
            <CardTitle>Prévia: {result.summary.name}</CardTitle>
            <CardDescription>
              {[
                result.summary.goal,
                `${result.summary.workoutCount} treinos`,
                `${result.summary.exerciseCount} exercícios`,
                `${result.summary.totalSets} séries no total`,
              ]
                .filter(Boolean)
                .join(' · ')}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <ul className="flex flex-col gap-1 text-sm">
              {result.summary.workouts.map((workout) => (
                <li key={workout.code} className="flex justify-between gap-3">
                  <span>
                    <strong>{workout.code}</strong> — {workout.name}
                  </span>
                  <span className="text-muted-foreground">
                    {workout.exerciseCount} exercícios
                  </span>
                </li>
              ))}
            </ul>
            <p className="text-sm text-muted-foreground">
              Exercícios que ainda não existem no catálogo são criados como
              personalizados seus.
            </p>
          </CardContent>
        </Card>
      )}

      <FieldError message={submitError ?? undefined} />

      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="secondary" onClick={onValidate}>
          Validar e pré-visualizar
        </Button>
        <Button
          type="button"
          onClick={() => void onConfirm()}
          disabled={!result?.ok || importPlan.isPending}
        >
          {importPlan.isPending && <LoaderCircle className="animate-spin" />}
          {importPlan.isPending ? 'Importando…' : 'Confirmar importação'}
        </Button>
      </div>
    </div>
  )
}
