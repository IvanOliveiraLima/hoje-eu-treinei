import { CheckCircle2, RefreshCw, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useRegisterSW } from 'virtual:pwa-register/react'
import { Button } from '../components/ui/button'

const UPDATE_CHECK_INTERVAL_MS = 60 * 60 * 1000 // 1 hora

/**
 * Aviso de nova versão do PWA. Com registerType 'prompt', o service
 * worker novo fica esperando: nada recarrega sozinho (importante no
 * meio de um treino) e a atualização só entra quando o usuário toca
 * em "Atualizar". "Depois" fecha o aviso nesta sessão do app; na
 * próxima abertura, se a versão nova continuar esperando, ele volta.
 *
 * A checagem por versão nova roda a cada hora e sempre que o app
 * volta a ficar visível (ex.: reabrir o PWA no celular).
 */
export function UpdatePrompt() {
  const registrationRef = useRef<ServiceWorkerRegistration | undefined>(
    undefined,
  )
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    offlineReady: [offlineReady, setOfflineReady],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_swUrl, registration) {
      registrationRef.current = registration
    },
  })
  const [dismissed, setDismissed] = useState(false)
  const [updating, setUpdating] = useState(false)

  // Se uma nova versão aparecer depois de o aviso ter sido fechado
  // (needRefresh volta a true), mostra o aviso de novo.
  const previousNeedRefresh = useRef(needRefresh)
  useEffect(() => {
    if (needRefresh && !previousNeedRefresh.current) setDismissed(false)
    previousNeedRefresh.current = needRefresh
  }, [needRefresh])

  useEffect(() => {
    const checkForUpdate = () => {
      void registrationRef.current?.update().catch(() => {
        // Sem internet a checagem falha em silêncio; tenta na próxima.
      })
    }
    const interval = window.setInterval(
      checkForUpdate,
      UPDATE_CHECK_INTERVAL_MS,
    )
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') checkForUpdate()
    }
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => {
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [])

  // "Pronto para usar offline" é só um aceno: some sozinho.
  useEffect(() => {
    if (!offlineReady) return
    const timeout = window.setTimeout(() => setOfflineReady(false), 4000)
    return () => window.clearTimeout(timeout)
  }, [offlineReady, setOfflineReady])

  async function onUpdate() {
    setUpdating(true)
    try {
      await updateServiceWorker(true)
    } catch {
      setUpdating(false)
    }
  }

  if (needRefresh && !dismissed) {
    return (
      <div
        role="alert"
        className="fixed inset-x-4 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-30 mx-auto flex max-w-xl items-center gap-3 rounded-xl border border-primary/60 bg-card p-3 shadow-lg"
      >
        <RefreshCw className="size-5 shrink-0 text-primary" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">Nova versão disponível</p>
          <p className="text-sm text-muted-foreground">
            Atualize quando estiver pronto — nada é perdido.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <Button
            size="sm"
            className="min-h-10"
            disabled={updating}
            onClick={() => void onUpdate()}
          >
            {updating ? 'Atualizando…' : 'Atualizar'}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="min-h-10"
            disabled={updating}
            onClick={() => {
              setDismissed(true)
              setNeedRefresh(false)
            }}
          >
            Depois
          </Button>
        </div>
      </div>
    )
  }

  if (offlineReady) {
    return (
      <div
        role="status"
        className="fixed inset-x-4 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-30 mx-auto flex max-w-xl items-center gap-2.5 rounded-xl border border-border bg-card p-3 text-sm shadow-lg"
      >
        <CheckCircle2 className="size-5 shrink-0 text-primary" />
        <p className="min-w-0 flex-1">Pronto para usar offline.</p>
        <button
          type="button"
          aria-label="Fechar aviso"
          className="flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:text-foreground"
          onClick={() => setOfflineReady(false)}
        >
          <X className="size-4" />
        </button>
      </div>
    )
  }

  return null
}
