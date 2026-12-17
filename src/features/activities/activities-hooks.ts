import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '../auth/auth-context'
import {
  createActivity,
  deleteActivity,
  fetchActivities,
  fetchActivity,
  updateActivity,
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

export function useActivity(activityId: string) {
  const { user } = useAuth()
  return useQuery({
    queryKey: [...activitiesQueryKey(user?.id), activityId],
    queryFn: () => fetchActivity(activityId),
    enabled: user !== null && activityId.length > 0,
  })
}

export function useSaveActivity() {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({
      activityId,
      input,
    }: {
      activityId: string | null
      input: ActivityInput
    }) => {
      if (!user) throw new Error('Usuário não autenticado.')
      return activityId
        ? updateActivity(activityId, input)
        : createActivity(user.id, input)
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
