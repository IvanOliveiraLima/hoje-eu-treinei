import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '../auth/auth-context'
import {
  deleteMeasurement,
  fetchMeasurements,
  saveMeasurements,
  type MeasurementEntry,
} from './measurements-api'

export const measurementsQueryKey = (userId: string | undefined) =>
  ['measurements', userId] as const

export function useMeasurements() {
  const { user } = useAuth()
  return useQuery({
    queryKey: measurementsQueryKey(user?.id),
    queryFn: fetchMeasurements,
    enabled: user !== null,
  })
}

export function useSaveMeasurements() {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({
      localDate,
      entries,
    }: {
      localDate: string
      entries: MeasurementEntry[]
    }) => {
      if (!user) throw new Error('Usuário não autenticado.')
      return saveMeasurements(user.id, localDate, entries)
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: measurementsQueryKey(user?.id),
      })
    },
  })
}

export function useDeleteMeasurement() {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => deleteMeasurement(id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: measurementsQueryKey(user?.id),
      })
    },
  })
}
