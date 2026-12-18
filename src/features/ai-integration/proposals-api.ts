import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { planImportSchema, type PlanImport } from '../../domain/plan-import'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../auth/auth-context'
import { planDetailQueryKey, plansQueryKey } from '../plans/plans-hooks'

/**
 * Propostas de ficha criadas por agentes de IA (Fase 2, migration
 * 0009). Leitura e decisão só via RPCs do usuário logado; o agente
 * cria pelo gateway e nunca aprova a própria proposta.
 */

export type ProposalStatus = 'pending' | 'approved' | 'rejected' | 'expired'

export interface PlanProposalSummary {
  id: string
  title: string
  summary: string | null
  rationale: string | null
  status: ProposalStatus
  target_plan_id: string | null
  target_plan_name: string | null
  proposed_by: string
  /** Nulo quando o token já foi limpo (revogado há +30 dias). */
  token_prefix: string | null
  created_at: string
  expires_at: string
  decided_at: string | null
  resulting_plan_id: string | null
  resulting_version_number: number | null
}

export interface PlanProposalDetail extends PlanProposalSummary {
  payload: PlanImport
  target_plan_status: string | null
  resulting_version_id: string | null
}

export interface ApproveProposalResult {
  id: string
  status: 'approved'
  resulting_plan_id: string
  resulting_version_id: string
  resulting_version_number: number
}

async function rpcJson<T>(fn: string, params?: Record<string, unknown>) {
  if (!supabase) throw new Error('Supabase não configurado.')
  const { data, error } = await supabase.rpc(fn, params)
  if (error) throw error
  return data as T
}

export async function fetchPlanProposals(): Promise<PlanProposalSummary[]> {
  const data = await rpcJson<PlanProposalSummary[]>('list_my_plan_proposals', {
    p_limit: 20,
  })
  return Array.isArray(data) ? data : []
}

export async function fetchPlanProposal(
  proposalId: string,
): Promise<PlanProposalDetail> {
  const data = await rpcJson<PlanProposalDetail & { payload: unknown }>(
    'get_my_plan_proposal',
    { p_proposal_id: proposalId },
  )
  // O payload foi validado no banco ao nascer; aqui o schema do
  // front normaliza defaults para o diff e para a exibição.
  return { ...data, payload: planImportSchema.parse(data.payload) }
}

export function approvePlanProposal(
  proposalId: string,
): Promise<ApproveProposalResult> {
  return rpcJson<ApproveProposalResult>('approve_plan_proposal', {
    p_proposal_id: proposalId,
  })
}

export function rejectPlanProposal(
  proposalId: string,
): Promise<{ id: string; status: 'rejected' }> {
  return rpcJson('reject_plan_proposal', { p_proposal_id: proposalId })
}

export const proposalsQueryKey = (userId: string | undefined) =>
  ['plan-proposals', userId] as const
export const proposalQueryKey = (
  userId: string | undefined,
  proposalId: string,
) => ['plan-proposals', userId, proposalId] as const

export function usePlanProposals() {
  const { user } = useAuth()
  return useQuery({
    queryKey: proposalsQueryKey(user?.id),
    queryFn: fetchPlanProposals,
    enabled: user !== null,
  })
}

export function usePlanProposal(proposalId: string) {
  const { user } = useAuth()
  return useQuery({
    queryKey: proposalQueryKey(user?.id, proposalId),
    queryFn: () => fetchPlanProposal(proposalId),
    enabled: user !== null && proposalId.length > 0,
  })
}

export function useApprovePlanProposal() {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: approvePlanProposal,
    onSuccess: async (result) => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: proposalsQueryKey(user?.id),
        }),
        queryClient.invalidateQueries({
          queryKey: plansQueryKey(user?.id),
        }),
        queryClient.invalidateQueries({
          queryKey: planDetailQueryKey(user?.id, result.resulting_plan_id),
        }),
        queryClient.invalidateQueries({
          queryKey: ['exercise-catalog', user?.id],
        }),
      ])
    },
  })
}

export function useRejectPlanProposal() {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: rejectPlanProposal,
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: proposalsQueryKey(user?.id),
      })
    },
  })
}

export const PROPOSAL_STATUS_LABELS: Record<ProposalStatus, string> = {
  pending: 'aguardando sua decisão',
  approved: 'aprovada',
  rejected: 'recusada',
  expired: 'expirada',
}
