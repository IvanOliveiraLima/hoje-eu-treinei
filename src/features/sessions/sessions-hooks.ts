import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { useAuth } from '../auth/auth-context'
import {
  fetchActiveSession,
  fetchHistory,
  fetchLastCompletedSession,
  fetchSessionDetailWithCache,
  startSession,
} from './sessions-api'
import { countPendingMutations, onPendingChanged } from './sync'

export const activeSessionQueryKey = (userId: string | undefined) =>
  ['sessions', userId, 'active'] as const
export const historyQueryKey = (userId: string | undefined) =>
  ['sessions', userId, 'history'] as const
export const lastCompletedQueryKey = (userId: string | undefined) =>
  ['sessions', userId, 'last-completed'] as const
export const sessionDetailQueryKey = (
  userId: string | undefined,
  sessionId: string,
) => ['sessions', userId, 'detail', sessionId] as const

export function useActiveSession() {
  const { user } = useAuth()
  return useQuery({
    queryKey: activeSessionQueryKey(user?.id),
    queryFn: fetchActiveSession,
    enabled: user !== null,
  })
}

export function useHistory() {
  const { user } = useAuth()
  return useQuery({
    queryKey: historyQueryKey(user?.id),
    queryFn: fetchHistory,
    enabled: user !== null,
  })
}

export function useLastCompletedSession() {
  const { user } = useAuth()
  return useQuery({
    queryKey: lastCompletedQueryKey(user?.id),
    queryFn: fetchLastCompletedSession,
    enabled: user !== null,
  })
}

export function useSessionDetail(sessionId: string) {
  const { user } = useAuth()
  return useQuery({
    queryKey: sessionDetailQueryKey(user?.id, sessionId),
    queryFn: () => fetchSessionDetailWithCache(sessionId),
    enabled: user !== null && sessionId.length > 0,
    // A tela da sessão gerencia o estado localmente depois de carregar.
    // Nada de refetch automático por foco/reconexão no meio do treino:
    // voltar de outro app não pode recarregar por cima do que está
    // preenchido no aparelho. Ao remontar, busca de novo — mas a
    // queryFn mescla o snapshot local por cima do servidor
    // (session-merge.ts), então o preenchido nunca se apaga.
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    refetchOnMount: 'always',
  })
}

export function useStartSession() {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: { planWorkoutId: string; localDate?: string }) =>
      startSession(input.planWorkoutId, input.localDate),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: activeSessionQueryKey(user?.id),
      })
    },
  })
}

/** Quantidade de edições aguardando sincronização. */
export function usePendingMutationsCount(): number {
  const [count, setCount] = useState(0)

  useEffect(() => {
    let active = true
    const refresh = () => {
      void countPendingMutations().then((value) => {
        if (active) setCount(value)
      })
    }
    refresh()
    const unsubscribe = onPendingChanged(refresh)
    const interval = window.setInterval(refresh, 10_000)
    return () => {
      active = false
      unsubscribe()
      window.clearInterval(interval)
    }
  }, [])

  return count
}
