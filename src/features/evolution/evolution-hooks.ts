import { useQuery } from '@tanstack/react-query'
import { useAuth } from '../auth/auth-context'
import {
  fetchActivePlanStructures,
  fetchExerciseEvolutions,
} from './evolution-api'

export const exerciseEvolutionsQueryKey = (userId: string | undefined) =>
  ['exercise-evolutions', userId] as const

export function useExerciseEvolutions() {
  const { user } = useAuth()
  return useQuery({
    queryKey: exerciseEvolutionsQueryKey(user?.id),
    queryFn: fetchExerciseEvolutions,
    enabled: user !== null,
  })
}

/** Fichas ativas (versão atual) para agrupar a lista da Evolução. */
export function useActivePlanStructures() {
  const { user } = useAuth()
  return useQuery({
    queryKey: ['evolution-plan-structures', user?.id] as const,
    queryFn: fetchActivePlanStructures,
    enabled: user !== null,
  })
}
