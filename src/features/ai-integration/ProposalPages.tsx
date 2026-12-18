import { ArrowLeft, Bot, Check, LoaderCircle, Sparkles, X } from 'lucide-react'
import { useState } from 'react'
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
import { friendlySupabaseError } from '../../lib/errors'
import { cn } from '../../lib/utils'
import { buildPlanImportExport } from '../export/plan-export'
import { usePlanDetail } from '../plans/plans-hooks'
import { formatDate } from '../plans/plans-format'
import { formatDateTime } from './ai-integration-utils'
import {
  diffProposal,
  formatProposalExercise,
  type ProposalExerciseChange,
  type ProposalWorkoutChange,
} from './proposal-diff'
import {
  PROPOSAL_STATUS_LABELS,
  useApprovePlanProposal,
  usePlanProposal,
  usePlanProposals,
  useRejectPlanProposal,
  type PlanProposalSummary,
} from './proposals-api'

/**
 * Card de propostas pendentes (Home, Fichas e Ajustes — decisão do
 * Ivan) e tela de revisão com diff. Aprovar materializa a proposta
 * no banco (nova versão da ficha alvo ou ficha nova); recusar não
 * toca em nada. O agente nunca aprova a própria proposta.
 */

export function PendingProposalsCard() {
  const proposalsQuery = usePlanProposals()
  const pending = (proposalsQuery.data ?? []).filter(
    (proposal) => proposal.status === 'pending',
  )
  if (pending.length === 0) return null

  return (
    <section aria-label="Propostas de ficha aguardando decisão">
      <Card className="border-primary/60">
        <CardHeader className="flex-row items-start gap-3 space-y-0">
          <Sparkles className="mt-0.5 size-5 shrink-0 text-primary" />
          <div className="flex flex-col gap-1.5">
            <CardTitle>
              {pending.length === 1
                ? 'Proposta de ficha aguardando você'
                : `${pending.length} propostas de ficha aguardando você`}
            </CardTitle>
            <CardDescription>
              Um agente de IA propôs; nada muda até você aprovar.
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          {pending.map((proposal) => (
            <ProposalListItem key={proposal.id} proposal={proposal} />
          ))}
        </CardContent>
      </Card>
    </section>
  )
}

export function ProposalListItem({
  proposal,
}: {
  proposal: PlanProposalSummary
}) {
  return (
    <Link
      to={`/propostas/${proposal.id}`}
      className="flex min-h-11 flex-col gap-0.5 rounded-md border border-input px-3 py-2 transition-colors hover:bg-accent"
    >
      <span className="text-sm font-medium">{proposal.title}</span>
      <span className="text-xs text-muted-foreground">
        {proposal.target_plan_name
          ? `Nova versão de “${proposal.target_plan_name}”`
          : 'Ficha nova'}{' '}
        · proposto por {proposal.proposed_by} ·{' '}
        {formatDate(proposal.created_at)} ·{' '}
        {PROPOSAL_STATUS_LABELS[proposal.status]}
      </span>
      {proposal.summary && (
        <span className="text-xs text-muted-foreground">
          {proposal.summary}
        </span>
      )}
    </Link>
  )
}

const EXERCISE_KIND_LABELS: Record<ProposalExerciseChange['kind'], string> = {
  added: 'novo',
  removed: 'removido',
  changed: 'alterado',
  unchanged: '',
}

function ExerciseChangeRow({ exercise }: { exercise: ProposalExerciseChange }) {
  const label = EXERCISE_KIND_LABELS[exercise.kind]
  return (
    <li
      className={cn(
        'flex flex-col gap-0.5 rounded-md px-2 py-1.5 text-sm',
        exercise.kind === 'added' && 'bg-emerald-500/10',
        exercise.kind === 'removed' && 'bg-destructive/10 opacity-80',
        exercise.kind === 'changed' && 'bg-amber-500/10',
      )}
    >
      <span className="flex flex-wrap items-baseline gap-x-2">
        <span
          className={cn(
            'font-medium',
            exercise.kind === 'removed' && 'line-through',
          )}
        >
          {exercise.name}
        </span>
        {label && (
          <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {label}
          </span>
        )}
      </span>
      <span className="text-xs text-muted-foreground">
        {exercise.previousPrescription
          ? `${exercise.previousPrescription} → ${exercise.prescription}`
          : exercise.prescription}
      </span>
      {exercise.details.map((detail) => (
        <span key={detail} className="text-xs text-muted-foreground">
          {detail}
        </span>
      ))}
    </li>
  )
}

function WorkoutChangeSection({ workout }: { workout: ProposalWorkoutChange }) {
  const kindLabel =
    workout.kind === 'added'
      ? 'divisão nova'
      : workout.kind === 'removed'
        ? 'divisão removida'
        : workout.kind === 'changed'
          ? 'alterada'
          : ''
  return (
    <div className="flex flex-col gap-1">
      <h3 className="flex flex-wrap items-baseline gap-x-2 text-sm font-semibold">
        <span>
          {workout.code} · {workout.name}
        </span>
        {kindLabel && (
          <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {kindLabel}
          </span>
        )}
      </h3>
      {workout.previousName && (
        <p className="text-xs text-muted-foreground">
          Antes: “{workout.previousName}”
        </p>
      )}
      {workout.focus && (
        <p className="text-xs text-muted-foreground">Foco: {workout.focus}</p>
      )}
      {workout.orderChanged && (
        <p className="text-xs text-muted-foreground">
          Ordem dos exercícios alterada.
        </p>
      )}
      <ul className="flex flex-col">
        {workout.exercises.map((exercise, index) => (
          <ExerciseChangeRow
            key={`${exercise.name}-${exercise.kind}-${index}`}
            exercise={exercise}
          />
        ))}
      </ul>
    </div>
  )
}

export function ProposalReviewPage() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const proposalQuery = usePlanProposal(id)
  const proposal = proposalQuery.data
  const targetPlanQuery = usePlanDetail(proposal?.target_plan_id ?? '')
  const approve = useApprovePlanProposal()
  const reject = useRejectPlanProposal()
  const [confirming, setConfirming] = useState<'approve' | 'reject' | null>(
    null,
  )
  const [actionError, setActionError] = useState<string | null>(null)

  if (proposalQuery.isLoading) {
    return (
      <Card>
        <CardContent className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
          <LoaderCircle className="size-4 animate-spin" />
          Carregando proposta…
        </CardContent>
      </Card>
    )
  }
  if (proposalQuery.error || !proposal) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Proposta não encontrada</CardTitle>
          <CardDescription>
            {proposalQuery.error
              ? friendlySupabaseError(proposalQuery.error)
              : 'Ela pode ter sido removida.'}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Link to="/fichas" className={buttonVariants()}>
            <ArrowLeft /> Voltar às fichas
          </Link>
        </CardContent>
      </Card>
    )
  }

  const isPending = proposal.status === 'pending'
  const targetPlan = targetPlanQuery.data
  const diff =
    proposal.target_plan_id && targetPlan
      ? diffProposal(buildPlanImportExport(targetPlan), proposal.payload)
      : null
  const busy = approve.isPending || reject.isPending

  async function handleApprove() {
    setActionError(null)
    try {
      const result = await approve.mutateAsync(proposal!.id)
      navigate(`/fichas/${result.resulting_plan_id}`)
    } catch (error) {
      setConfirming(null)
      setActionError(friendlySupabaseError(error))
    }
  }

  async function handleReject() {
    setActionError(null)
    try {
      await reject.mutateAsync(proposal!.id)
      navigate('/fichas')
    } catch (error) {
      setConfirming(null)
      setActionError(friendlySupabaseError(error))
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-col gap-1">
        <Link
          to="/fichas"
          className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" /> Fichas
        </Link>
        <h1 className="text-2xl font-bold tracking-tight">{proposal.title}</h1>
        <p className="flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
          <Bot className="size-4" />
          Proposto por {proposal.proposed_by}
          {proposal.token_prefix ? ` (${proposal.token_prefix}…)` : ''} em{' '}
          {formatDateTime(proposal.created_at)} ·{' '}
          {PROPOSAL_STATUS_LABELS[proposal.status]}
          {isPending && ` · expira em ${formatDate(proposal.expires_at)}`}
        </p>
        <p className="text-sm text-muted-foreground">
          {proposal.target_plan_id
            ? `Nova versão da ficha “${proposal.target_plan_name ?? proposal.payload.name}”${
                targetPlan?.currentVersionNumber
                  ? ` (atual: v${targetPlan.currentVersionNumber})`
                  : ''
              }. Aprovar não altera treinos já registrados.`
            : 'Ficha nova: aprovar cria a ficha na sua lista.'}
        </p>
      </header>

      {(proposal.summary || proposal.rationale) && (
        <Card>
          <CardHeader>
            <CardTitle>Resumo do agente</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-2 text-sm">
            {proposal.summary && <p>{proposal.summary}</p>}
            {proposal.rationale && (
              <p className="text-muted-foreground">{proposal.rationale}</p>
            )}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>
            {diff ? 'O que muda' : `Ficha proposta: ${proposal.payload.name}`}
          </CardTitle>
          <CardDescription>
            {diff
              ? diff.summary
              : [
                  proposal.payload.goal,
                  proposal.payload.notes,
                  `${proposal.payload.workouts.length} ${
                    proposal.payload.workouts.length === 1
                      ? 'divisão'
                      : 'divisões'
                  }`,
                ]
                  .filter(Boolean)
                  .join(' · ')}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          {proposal.target_plan_id && targetPlanQuery.isLoading && (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <LoaderCircle className="size-4 animate-spin" />
              Comparando com a versão atual…
            </p>
          )}
          {proposal.target_plan_id && targetPlanQuery.error && (
            <p className="text-sm text-destructive">
              Não deu para carregar a ficha alvo para comparar:{' '}
              {friendlySupabaseError(targetPlanQuery.error)}
            </p>
          )}
          {diff && diff.planChanges.length > 0 && (
            <ul className="flex flex-col gap-1 text-sm">
              {diff.planChanges.map((change) => (
                <li key={change}>{change}</li>
              ))}
            </ul>
          )}
          {diff
            ? diff.workouts.map((workout) => (
                <WorkoutChangeSection
                  key={`${workout.code}-${workout.kind}`}
                  workout={workout}
                />
              ))
            : proposal.payload.workouts.map((workout) => (
                <div key={workout.code} className="flex flex-col gap-1">
                  <h3 className="text-sm font-semibold">
                    {workout.code} · {workout.name}
                  </h3>
                  {workout.focus && (
                    <p className="text-xs text-muted-foreground">
                      Foco: {workout.focus}
                    </p>
                  )}
                  <ul className="flex flex-col">
                    {workout.exercises.map((exercise, index) => (
                      <ExerciseChangeRow
                        key={`${exercise.exercise}-${index}`}
                        exercise={{
                          kind: 'added',
                          name: exercise.exercise,
                          prescription: formatProposalExercise(exercise),
                          details: [
                            ...(exercise.alternatives.length > 0
                              ? [
                                  `alternativas: ${exercise.alternatives.join(', ')}`,
                                ]
                              : []),
                            ...(exercise.notes
                              ? [`observação: ${exercise.notes}`]
                              : []),
                          ],
                        }}
                      />
                    ))}
                  </ul>
                </div>
              ))}
        </CardContent>
      </Card>

      {actionError && (
        <p role="alert" className="text-sm text-destructive">
          {actionError}
        </p>
      )}

      {isPending ? (
        confirming === null ? (
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button
              size="lg"
              className="min-h-12 flex-1"
              disabled={busy}
              onClick={() => setConfirming('approve')}
            >
              <Check /> Aprovar proposta
            </Button>
            <Button
              size="lg"
              variant="outline"
              className="min-h-12 flex-1"
              disabled={busy}
              onClick={() => setConfirming('reject')}
            >
              <X /> Recusar
            </Button>
          </div>
        ) : (
          <Card className="border-primary/60">
            <CardHeader>
              <CardTitle>
                {confirming === 'approve'
                  ? 'Aprovar esta proposta?'
                  : 'Recusar esta proposta?'}
              </CardTitle>
              <CardDescription>
                {confirming === 'approve'
                  ? proposal.target_plan_id
                    ? 'A ficha ganha uma nova versão com esta prescrição. Treinos já registrados não mudam.'
                    : 'A ficha nova entra na sua lista de fichas.'
                  : 'Nada muda nas suas fichas. O agente pode propor de novo depois.'}
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-2 sm:flex-row">
              <Button
                size="lg"
                variant={confirming === 'approve' ? 'default' : 'destructive'}
                className="min-h-12 flex-1"
                disabled={busy}
                onClick={() =>
                  void (confirming === 'approve'
                    ? handleApprove()
                    : handleReject())
                }
              >
                {busy && <LoaderCircle className="animate-spin" />}
                {confirming === 'approve' ? 'Sim, aprovar' : 'Sim, recusar'}
              </Button>
              <Button
                size="lg"
                variant="outline"
                className="min-h-12 flex-1"
                disabled={busy}
                onClick={() => setConfirming(null)}
              >
                Voltar
              </Button>
            </CardContent>
          </Card>
        )
      ) : (
        <Card>
          <CardContent className="flex flex-col gap-3 py-6 text-sm">
            <p>
              Esta proposta está {PROPOSAL_STATUS_LABELS[proposal.status]}
              {proposal.decided_at
                ? ` desde ${formatDateTime(proposal.decided_at)}`
                : ''}
              .
              {proposal.status === 'approved' &&
              proposal.resulting_version_number
                ? ` Virou a versão v${proposal.resulting_version_number} da ficha.`
                : ''}
            </p>
            {proposal.resulting_plan_id && (
              <Link
                to={`/fichas/${proposal.resulting_plan_id}`}
                className={buttonVariants()}
              >
                Abrir a ficha
              </Link>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  )
}
