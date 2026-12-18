import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '../auth/auth-context'
import {
  createActivity,
  deleteActivity,
  fetchActivities,
  type ActivityInput,
} from './activities-api'

export const activitiesQueryKey = (userId: string | undefined) =>
  ['activities', userId] as const

export function useActivities() {
  const { user } = useAuth()
  return useQuery({
    queryKey: activitiesQueryKey(user?.id),
    queryFn: fetchActivities,
    enabled: user !== null,
  })
}

/**
 * Atividade feita se mantém íntegra: só cria e exclui, sem edição.
 * Errou no registro, exclui e registra de novo.
 */
export function useCreateActivity() {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: ActivityInput) => {
      if (!user) throw new Error('Usuário não autenticado.')
      return createActivity(user.id, input)
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: activitiesQueryKey(user?.id),
      })
    },
  })
}

export function useDeleteActivity() {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => deleteActivity(id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: activitiesQueryKey(user?.id),
      })
    },
  })
}
