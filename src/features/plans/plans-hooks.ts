import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { PlanImport } from '../../domain/plan-import'
import { useAuth } from '../auth/auth-context'
import {
  archivePlan,
  fetchExerciseCatalog,
  fetchPlanDetail,
  fetchPlans,
  importPlan,
  type PlanImportSource,
  savePlan,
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
    mutationFn: (input: { plan: PlanImport; source: PlanImportSource }) =>
      importPlan(input.plan, input.source),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: plansQueryKey(user?.id),
      })
    },
  })
}

export function useSavePlan() {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ plan, planId }: { plan: PlanImport; planId?: string }) =>
      savePlan(plan, planId),
    onSuccess: async (savedPlanId) => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: plansQueryKey(user?.id),
        }),
        queryClient.invalidateQueries({
          queryKey: planDetailQueryKey(user?.id, savedPlanId),
        }),
        // Exercícios novos podem ter entrado no catálogo.
        queryClient.invalidateQueries({
          queryKey: ['exercise-catalog', user?.id],
        }),
      ])
    },
  })
}

export function useExerciseCatalog() {
  const { user } = useAuth()
  return useQuery({
    queryKey: ['exercise-catalog', user?.id],
    queryFn: fetchExerciseCatalog,
    enabled: user !== null,
    staleTime: 5 * 60 * 1000,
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
