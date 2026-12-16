import { useSyncExternalStore } from 'react'

/**
 * Alertas do fim do descanso: vibração, beep e notificação opcional.
 *
 * Fatos da plataforma que moldam este módulo:
 * - `navigator.vibrate` NÃO tem prompt de permissão: não existe API
 *   para "pedir permissão de vibração". O Chrome ignora a chamada
 *   (retorna false) sem interação prévia com a página, bloqueia
 *   vibração de página oculta e o usuário pode bloquear a vibração
 *   do site nas configurações do site. Por isso existe o botão
 *   "Testar vibração": ele separa "o código não chamou" de "o
 *   aparelho/navegador bloqueou" mostrando o retorno da chamada.
 * - Notificação é permissão separada. Com ela concedida,
 *   `registration.showNotification` com `vibrate` é o caminho com
 *   mais chance de vibrar com o app minimizado. Se estiver negada,
 *   o app não consegue reabrir o prompt: só o usuário destrava nas
 *   configurações do navegador/Android.
 * - Som via WebAudio exige gesto do usuário para criar/retomar o
 *   AudioContext; o toque que conclui a série (que inicia o timer)
 *   serve de gesto.
 * - iOS não tem `navigator.vibrate`: restam beep, notificação (PWA
 *   instalado, iOS 16.4+) e o aviso visual.
 */

/** Vibração curta dos 3/2/1s: perceptível com o celular no banco. */
export const REST_TICK_VIBRATION_MS = 180
/** Padrão forte ao zerar (e no teste de vibração). */
export const REST_DONE_VIBRATION: number[] = [400, 150, 400, 150, 700]
/** Confirmação no toque que conclui a série; também "arma" o vibrate. */
export const TAP_CONFIRM_VIBRATION_MS = 40

export interface VibrateResult {
  supported: boolean
  /** Retorno de navigator.vibrate; null quando não suportado/erro. */
  accepted: boolean | null
}

export function vibrateWithResult(pattern: number | number[]): VibrateResult {
  if (typeof navigator === 'undefined' || !('vibrate' in navigator)) {
    return { supported: false, accepted: null }
  }
  try {
    return { supported: true, accepted: navigator.vibrate(pattern) }
  } catch {
    return { supported: true, accepted: null }
  }
}

export function vibrate(pattern: number | number[]): void {
  vibrateWithResult(pattern)
}

/* ------------------------------------------------------------------ */
/* Preferência de som (persistida, compartilhada entre telas)          */
/* ------------------------------------------------------------------ */

const SOUND_STORAGE_KEY = 'hoje-eu-treinei:rest-sound'

function loadSoundPreference(): boolean {
  try {
    // Padrão ligado: o beep é parte do reforço do alerta; quem não
    // quiser desliga no card da home ou no banner do timer.
    return window.localStorage.getItem(SOUND_STORAGE_KEY) !== 'off'
  } catch {
    return true
  }
}

let soundEnabled = loadSoundPreference()
const soundListeners = new Set<() => void>()

export function isRestSoundEnabled(): boolean {
  return soundEnabled
}

export function setRestSoundEnabled(enabled: boolean): void {
  soundEnabled = enabled
  try {
    window.localStorage.setItem(SOUND_STORAGE_KEY, enabled ? 'on' : 'off')
  } catch {
    // Sem localStorage a preferência vale só nesta sessão do app.
  }
  soundListeners.forEach((listener) => listener())
}

export function useRestSoundEnabled(): boolean {
  return useSyncExternalStore(
    (onStoreChange) => {
      soundListeners.add(onStoreChange)
      return () => {
        soundListeners.delete(onStoreChange)
      }
    },
    () => soundEnabled,
    () => true,
  )
}

/* ------------------------------------------------------------------ */
/* Beep via WebAudio                                                   */
/* ------------------------------------------------------------------ */

let audioContext: AudioContext | null = null

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null
  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext
  if (!Ctor) return null
  audioContext ??= new Ctor()
  return audioContext
}

/**
 * Destrava o áudio. Chamar a partir de um gesto do usuário (toque que
 * conclui a série / marca o exercício / inicia o timer).
 */
export function unlockRestAlertAudio(): void {
  const context = getAudioContext()
  if (context && context.state === 'suspended') {
    void context.resume().catch(() => undefined)
  }
}

function beep(frequency: number, startOffset: number, duration: number) {
  const context = getAudioContext()
  if (!context) return
  if (context.state === 'suspended') {
    void context.resume().catch(() => undefined)
  }
  const start = context.currentTime + startOffset
  const oscillator = context.createOscillator()
  const gain = context.createGain()
  oscillator.type = 'sine'
  oscillator.frequency.value = frequency
  // Envelope curto para não estalar; volume moderado (academia).
  gain.gain.setValueAtTime(0.0001, start)
  gain.gain.exponentialRampToValueAtTime(0.25, start + 0.02)
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration)
  oscillator.connect(gain).connect(context.destination)
  oscillator.start(start)
  oscillator.stop(start + duration + 0.05)
}

/** Beep curto dos 3/2/1s. */
export function playRestTickBeep(): void {
  if (!soundEnabled) return
  try {
    beep(880, 0, 0.14)
  } catch {
    // Áudio bloqueado/indisponível: vibração e visual continuam.
  }
}

/** Dois beeps mais agudos ao zerar. */
export function playRestDoneBeep(): void {
  if (!soundEnabled) return
  try {
    beep(880, 0, 0.18)
    beep(1174, 0.22, 0.3)
  } catch {
    // Idem.
  }
}

/* ------------------------------------------------------------------ */
/* Notificação opcional (vibra mesmo minimizado, com permissão)        */
/* ------------------------------------------------------------------ */

export type RestNotificationPermission = NotificationPermission | 'unsupported'

export function restNotificationPermission(): RestNotificationPermission {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported'
  }
  return Notification.permission
}

/**
 * Pede a permissão de notificação. Só chamar a partir de um toque do
 * usuário, nunca automaticamente ao abrir o app. Se já estiver
 * negada, o navegador devolve 'denied' sem mostrar prompt — destravar
 * é nas configurações do navegador/Android.
 */
export async function requestRestNotificationPermission(): Promise<RestNotificationPermission> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported'
  }
  try {
    return await Notification.requestPermission()
  } catch {
    return Notification.permission
  }
}

/**
 * Dispara a notificação de descanso concluído via service worker
 * (generateSW do vite-plugin-pwa basta para showNotification; o
 * clique foca/abre o app pelo comportamento padrão do navegador,
 * sem handler customizado de notificationclick).
 * Silencioso se a permissão não estiver concedida.
 */
export async function showRestDoneNotification(
  sessionId: string,
): Promise<void> {
  if (restNotificationPermission() !== 'granted') return
  if (!('serviceWorker' in navigator)) return
  try {
    const registration = await navigator.serviceWorker.ready
    // `vibrate`/`renotify` existem no Chrome/Android, mas não no
    // lib.dom do TS.
    const options: NotificationOptions & {
      renotify: boolean
      vibrate: number[]
    } = {
      body: 'Bora pra próxima série!',
      tag: 'hoje-eu-treinei-descanso',
      renotify: true,
      vibrate: REST_DONE_VIBRATION,
      data: { url: `/sessao/${sessionId}` },
    }
    await registration.showNotification('Descanso concluído 💪', options)
  } catch {
    // Sem SW ativo (dev) ou bloqueado: os outros alertas já rodaram.
  }
}
