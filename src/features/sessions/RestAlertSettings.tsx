import {
  Bell,
  BellOff,
  MoonStar,
  Vibrate,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '../../components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../components/ui/card'
import {
  REST_DONE_VIBRATION,
  playRestDoneBeep,
  requestRestNotificationPermission,
  restNotificationPermission,
  setRestSoundEnabled,
  unlockRestAlertAudio,
  useRestSoundEnabled,
  vibrateWithResult,
  type RestNotificationPermission,
  type VibrateResult,
} from './rest-alerts'

/**
 * Card de diagnóstico/ajuste dos avisos de descanso, exibido na
 * tela de Configurações (/configuracoes).
 *
 * A vibração da página não tem prompt de permissão: quando ela não
 * acontece, o "Testar vibração" mostra se o navegador aceitou a
 * chamada, e o aviso por notificação (permissão separada, pedida só
 * a partir do toque) é o caminho que vibra com o app minimizado.
 */
export function RestAlertSettings() {
  const soundEnabled = useRestSoundEnabled()
  const [vibrateResult, setVibrateResult] = useState<VibrateResult | null>(null)
  const [permission, setPermission] = useState<RestNotificationPermission>(() =>
    restNotificationPermission(),
  )

  // Se o usuário destravar a notificação nas configurações e voltar,
  // o card reflete o novo estado sem precisar recarregar.
  useEffect(() => {
    const refresh = () => setPermission(restNotificationPermission())
    const onVisibility = () => {
      if (document.visibilityState === 'visible') refresh()
    }
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('focus', refresh)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('focus', refresh)
    }
  }, [])

  const testVibration = () => {
    setVibrateResult(vibrateWithResult(REST_DONE_VIBRATION))
  }

  const toggleSound = () => {
    const next = !soundEnabled
    setRestSoundEnabled(next)
    if (next) {
      unlockRestAlertAudio()
      playRestDoneBeep()
    }
  }

  const enableNotifications = async () => {
    setPermission(await requestRestNotificationPermission())
  }

  return (
    <section aria-label="Avisos de descanso">
      <Card>
        <CardHeader className="flex-row items-start gap-3 space-y-0">
          <Vibrate className="mt-0.5 size-5 shrink-0 text-primary" />
          <div className="flex flex-col gap-1.5">
            <CardTitle>Avisos de descanso</CardTitle>
            <CardDescription>
              Ao fim da pausa o app vibra, apita e destaca o contador. A
              vibração não tem tela de permissão: se ela não acontecer, teste
              aqui para saber se o navegador está bloqueando.
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              className="min-h-11"
              onClick={testVibration}
            >
              <Vibrate />
              Testar vibração
            </Button>
            <Button
              variant="outline"
              className="min-h-11"
              aria-pressed={soundEnabled}
              onClick={toggleSound}
            >
              {soundEnabled ? <Volume2 /> : <VolumeX />}
              Som do descanso: {soundEnabled ? 'ligado' : 'desligado'}
            </Button>
            {permission !== 'granted' && permission !== 'unsupported' && (
              <Button className="min-h-11" onClick={enableNotifications}>
                <Bell />
                Ativar aviso de descanso
              </Button>
            )}
          </div>

          {vibrateResult && (
            <p role="status" className="text-sm text-muted-foreground">
              {!vibrateResult.supported
                ? 'Este aparelho/navegador não suporta vibração pela página (no iPhone ela não existe). Ficam o som, o destaque visual e a notificação.'
                : vibrateResult.accepted
                  ? 'O navegador aceitou o comando de vibrar. Se você não sentiu nada, confira se a vibração do aparelho está ligada (modo silencioso / economia de bateria podem desligar) e se o site não está com a vibração bloqueada nas configurações do site no Chrome.'
                  : 'O navegador recusou o comando de vibrar. Isso costuma ser bloqueio de vibração do site nas configurações do Chrome ou do aparelho. O aviso por notificação, abaixo, é o caminho alternativo.'}
            </p>
          )}

          {permission === 'granted' && (
            <p role="status" className="text-sm text-muted-foreground">
              <Bell className="mr-1 inline size-4 align-text-bottom" />
              Aviso por notificação ativado: ao zerar o descanso, uma
              notificação vibra mesmo com o app minimizado.
            </p>
          )}
          {permission === 'default' && (
            <p className="text-sm text-muted-foreground">
              Ativando o aviso, o fim do descanso também chega como notificação
              — é o que vibra mesmo com o app minimizado ou a tela apagada. Só
              pedimos a permissão quando você tocar no botão.
            </p>
          )}
          {permission === 'denied' && (
            <p role="status" className="text-sm text-muted-foreground">
              <BellOff className="mr-1 inline size-4 align-text-bottom" />A
              notificação está bloqueada e o app não consegue reabrir o pedido.
              Para destravar: no Chrome, toque no cadeado ao lado do endereço →
              Configurações do site → Notificações → Permitir. No app instalado,
              abra as configurações do Android → Apps → HojeEuTreinei (ou
              Chrome) → Notificações → permitir. Depois volte aqui: o card
              atualiza sozinho.
            </p>
          )}
          {permission === 'unsupported' && (
            <p className="text-sm text-muted-foreground">
              Este navegador não suporta notificações para o app. Ficam a
              vibração da página, o som e o destaque visual.
            </p>
          )}

          <p className="text-sm text-muted-foreground">
            <MoonStar className="mr-1 inline size-4 align-text-bottom" />
            Celular no modo silencioso ou Não perturbe? O Android pode suprimir
            a vibração e o som do aviso — e nenhum site consegue contornar isso.
            Durante o treino, use o modo vibração ou crie uma exceção para o
            HojeEuTreinei (ou o Chrome) nas configurações do Não perturbe do
            aparelho.
          </p>
        </CardContent>
      </Card>
    </section>
  )
}
