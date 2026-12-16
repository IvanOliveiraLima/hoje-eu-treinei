import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { PlanImport } from '../../domain/plan-import'
import { useAuth } from '../auth/auth-context'
import {
  archivePlan,
  fetchPlanDetail,
  fetchPlans,
  importPlan,
} from './plans-api'

export const plansQueryKey = (userId: string | undefined) =>
  ['plans', userId] as const
export const planDetailQueryKey = (
  userId: string | undefined,
  planId: string,
) => ['plans', userId, planId] as const

export function usePlans() {
  const { user } = useAuth()
  return useQuery({
    queryKey: plansQueryKey(user?.id),
    queryFn: fetchPlans,
    enabled: user !== null,
  })
}

export function usePlanDetail(planId: string) {
  const { user } = useAuth()
  return useQuery({
    queryKey: planDetailQueryKey(user?.id, planId),
    queryFn: () => fetchPlanDetail(planId),
    enabled: user !== null && planId.length > 0,
  })
}

export function useImportPlan() {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (plan: PlanImport) => importPlan(plan),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: plansQueryKey(user?.id),
      })
    },
  })
}

export function useArchivePlan() {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (planId: string) => archivePlan(planId),
    onSuccess: async (_data, planId) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: plansQueryKey(user?.id) }),
        queryClient.invalidateQueries({
          queryKey: planDetailQueryKey(user?.id, planId),
        }),
      ])
    },
  })
}
