import { createContext, useContext } from 'react'

export interface RestTimerState {
  sessionId: string
  workoutLabel: string
  endsAt: number
  totalSeconds: number
  /** Já vibrou o padrão forte de "acabou" (não repetir a cada reload). */
  doneVibrated: boolean
}

export interface RestTimerContextValue {
  timer: RestTimerState | null
  startRestTimer: (input: {
    sessionId: string
    workoutLabel: string
    seconds: number
  }) => void
  cancelRestTimer: () => void
  clearRestTimerForSession: (sessionId: string) => void
}

export const RestTimerContext = createContext<RestTimerContextValue | null>(
  null,
)

export function useRestTimer(): RestTimerContextValue {
  const context = useContext(RestTimerContext)
  if (!context) throw new Error('useRestTimer fora do RestTimerProvider')
  return context
}
