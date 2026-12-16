import { Timer, Volume2, VolumeX, X } from 'lucide-react'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Button } from '../../components/ui/button'
import {
  RestTimerContext,
  type RestTimerContextValue,
  type RestTimerState,
} from './rest-timer-context'
import { cn } from '../../lib/utils'
import {
  REST_DONE_VIBRATION,
  REST_TICK_VIBRATION_MS,
  playRestDoneBeep,
  playRestTickBeep,
  setRestSoundEnabled,
  showRestDoneNotification,
  unlockRestAlertAudio,
  useRestSoundEnabled,
  vibrate,
} from './rest-alerts'
import {
  formatClock,
  restRemainingSeconds,
  restVibrationThresholdsCrossed,
} from './session-utils'

/**
 * Timer de descanso global e persistente.
 *
 * Antes ele vivia na tela da sessão: sair da tela (ou o Android
 * pausar os intervalos em background) fazia o contador sumir/atrasar
 * e a vibração não acontecer. Agora:
 * - o estado mora no layout, visível em qualquer tela do app, com
 *   atalho para voltar à sessão;
 * - o que persiste é o instante de término (`endsAt`) no
 *   localStorage: minimizar, trocar de app, recarregar ou fechar e
 *   reabrir o PWA recalcula o restante pelo relógio;
 * - alerta em 3, 2 e 1s e forte ao zerar: vibração, beep (liga/
 *   desliga persistido) e banner pulsante; com a permissão de
 *   notificação concedida, também dispara notificação via service
 *   worker, que vibra mesmo minimizado. Limites honestos: vibração
 *   da página não tem prompt de permissão e o Chrome a bloqueia em
 *   background; se o processo for congelado/morto, nenhum alerta
 *   roda na hora — ao voltar, se o descanso venceu há pouco, alerta
 *   e mostra "descanso concluído". No iOS, navigator.vibrate não
 *   existe: ficam beep, notificação e o aviso visual. Diagnóstico
 *   e ativação da notificação moram em RestAlertSettings (Configurações).
 */

const STORAGE_KEY = 'hoje-eu-treinei:rest-timer'
/** Descanso vencido há mais que isso ao reabrir é descartado em silêncio. */
const DONE_VISIBLE_MS = 10 * 60_000

function loadPersistedTimer(): RestTimerState | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as RestTimerState
    if (
      typeof parsed?.endsAt !== 'number' ||
      typeof parsed?.sessionId !== 'string'
    ) {
      return null
    }
    // Venceu há muito tempo (app fechado por horas): descarta.
    if (Date.now() - parsed.endsAt > DONE_VISIBLE_MS) return null
    return { ...parsed, doneVibrated: Boolean(parsed.doneVibrated) }
  } catch {
    return null
  }
}

function persistTimer(timer: RestTimerState | null) {
  try {
    if (timer) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(timer))
    } else {
      window.localStorage.removeItem(STORAGE_KEY)
    }
  } catch {
    // Sem localStorage o timer continua em memória nesta sessão do app.
  }
}

export function RestTimerProvider({ children }: { children: ReactNode }) {
  const [timer, setTimer] = useState<RestTimerState | null>(() =>
    loadPersistedTimer(),
  )
  const [now, setNow] = useState(() => Date.now())
  const previousRemainingRef = useRef<number | null>(null)
  const doneVibratedRef = useRef(false)

  const updateTimer = useCallback((next: RestTimerState | null) => {
    persistTimer(next)
    setTimer(next)
  }, [])

  const startRestTimer = useCallback(
    (input: { sessionId: string; workoutLabel: string; seconds: number }) => {
      if (input.seconds <= 0) return
      // Chamado a partir do toque que conclui a série: gesto válido
      // para destravar o AudioContext dos beeps de 3/2/1 e do zero.
      unlockRestAlertAudio()
      previousRemainingRef.current = input.seconds
      doneVibratedRef.current = false
      setNow(Date.now())
      updateTimer({
        sessionId: input.sessionId,
        workoutLabel: input.workoutLabel,
        endsAt: Date.now() + input.seconds * 1000,
        totalSeconds: input.seconds,
        doneVibrated: false,
      })
    },
    [updateTimer],
  )

  const cancelRestTimer = useCallback(() => {
    previousRemainingRef.current = null
    updateTimer(null)
  }, [updateTimer])

  const clearRestTimerForSession = useCallback((sessionId: string) => {
    setTimer((current) => {
      if (current?.sessionId !== sessionId) return current
      persistTimer(null)
      previousRemainingRef.current = null
      return null
    })
  }, [])

  // Relógio: tick curto enquanto há timer e recálculo imediato ao
  // voltar para o app (intervalos são estrangulados em background).
  useEffect(() => {
    if (!timer) return
    const tick = () => setNow(Date.now())
    tick()
    const interval = window.setInterval(tick, 250)
    const onVisibility = () => {
      if (document.visibilityState === 'visible') tick()
    }
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('focus', tick)
    return () => {
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('focus', tick)
    }
  }, [timer])

  const remaining = timer ? restRemainingSeconds(timer.endsAt, now) : 0

  // Vibrações: curta em 3/2/1, forte ao zerar. Se o app estava
  // minimizado e o relógio "pulou" direto para o zero (ou já reabriu
  // vencido), vibra o padrão forte uma vez e marca como avisado.
  useEffect(() => {
    if (!timer) {
      previousRemainingRef.current = null
      return
    }
    const previous = previousRemainingRef.current
    previousRemainingRef.current = remaining
    if (remaining === 0) {
      if (!timer.doneVibrated && !doneVibratedRef.current) {
        doneVibratedRef.current = true
        vibrate(REST_DONE_VIBRATION)
        playRestDoneBeep()
        void showRestDoneNotification(timer.sessionId)
        // Persiste o "já avisou" sem setState: recarregar a página com
        // o descanso vencido não vibra de novo.
        persistTimer({ ...timer, doneVibrated: true })
      }
      return
    }
    if (previous === null) return
    const crossed = restVibrationThresholdsCrossed(previous, remaining)
    if (crossed.some((threshold) => threshold > 0)) {
      vibrate(REST_TICK_VIBRATION_MS)
      playRestTickBeep()
    }
  }, [timer, remaining])

  const value = useMemo<RestTimerContextValue>(
    () => ({
      timer,
      startRestTimer,
      cancelRestTimer,
      clearRestTimerForSession,
    }),
    [timer, startRestTimer, cancelRestTimer, clearRestTimerForSession],
  )

  return (
    <RestTimerContext.Provider value={value}>
      {children}
      {timer && (
        <RestTimerBanner
          timer={timer}
          remaining={remaining}
          onCancel={cancelRestTimer}
        />
      )}
    </RestTimerContext.Provider>
  )
}

function RestTimerBanner({
  timer,
  remaining,
  onCancel,
}: {
  timer: RestTimerState
  remaining: number
  onCancel: () => void
}) {
  const location = useLocation()
  const sessionPath = `/sessao/${timer.sessionId}`
  const onSessionPage = location.pathname === sessionPath
  const done = remaining === 0
  const finalSeconds = !done && remaining <= 3
  const soundEnabled = useRestSoundEnabled()
  const fraction =
    timer.totalSeconds > 0 ? Math.min(1, remaining / timer.totalSeconds) : 0

  return (
    <div
      role="timer"
      aria-label={
        done
          ? 'Descanso concluído'
          : `Descanso: ${remaining} segundos restantes`
      }
      className={cn(
        'fixed inset-x-4 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-40 mx-auto flex max-w-xl items-center gap-3 rounded-xl border p-3 shadow-lg',
        done
          ? 'border-primary bg-primary text-primary-foreground'
          : 'border-border bg-card',
        (done || finalSeconds) && 'rest-alert-pulse',
        finalSeconds && 'border-primary',
      )}
    >
      <Timer className="size-6 shrink-0" />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <p
          className={cn(
            'truncate font-semibold',
            done || finalSeconds ? 'text-base' : 'text-sm',
          )}
        >
          {done
            ? 'Descanso concluído. Bora pra próxima!'
            : `Descanso: ${formatClock(remaining)}`}
          {!onSessionPage && (
            <span
              className={cn(
                'font-normal',
                done ? 'text-primary-foreground/80' : 'text-muted-foreground',
              )}
            >
              {' '}
              · {timer.workoutLabel}
            </span>
          )}
        </p>
        <div
          className={cn(
            'h-1.5 overflow-hidden rounded-full',
            done ? 'bg-primary-foreground/30' : 'bg-secondary',
          )}
        >
          <div
            className={cn(
              'h-full rounded-full transition-[width] duration-300',
              done ? 'bg-primary-foreground' : 'bg-primary',
            )}
            style={{ width: `${fraction * 100}%` }}
          />
        </div>
        {!onSessionPage && (
          <Link
            to={sessionPath}
            className={cn(
              'text-sm font-semibold underline underline-offset-2',
              done ? 'text-primary-foreground' : 'text-primary',
            )}
          >
            Voltar ao treino
          </Link>
        )}
      </div>
      <Button
        variant="ghost"
        size="icon"
        onClick={() => {
          const next = !soundEnabled
          setRestSoundEnabled(next)
          if (next) unlockRestAlertAudio()
        }}
        aria-pressed={soundEnabled}
        aria-label={
          soundEnabled ? 'Desligar som do descanso' : 'Ligar som do descanso'
        }
        title={soundEnabled ? 'Som ligado' : 'Som desligado'}
        className="shrink-0"
      >
        {soundEnabled ? <Volume2 /> : <VolumeX />}
      </Button>
      <Button
        variant={done ? 'secondary' : 'outline'}
        size="sm"
        onClick={onCancel}
        className="shrink-0"
      >
        <X />
        {done ? 'Fechar' : 'Pular'}
      </Button>
    </div>
  )
}
