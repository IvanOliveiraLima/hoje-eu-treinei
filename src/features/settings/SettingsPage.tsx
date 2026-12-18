import { CircleUserRound, LogOut } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { Button } from '../../components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../components/ui/card'
import { useAuth } from '../auth/auth-context'
import { AiIntegrationSettings } from '../ai-integration/AiIntegrationSettings'
import { ExportSettings } from '../export/ExportSettings'
import { CleanupSettings } from './CleanupSettings'
import { RestAlertSettings } from '../sessions/RestAlertSettings'

/**
 * Tela de configurações (engrenagem na barra superior): reúne os
 * ajustes técnicos do app num lugar só. Peso e medidas saiu daqui
 * e virou item próprio da barra inferior (Medidas).
 */
export function SettingsPage() {
  const { user, signOut } = useAuth()
  const navigate = useNavigate()

  async function onSignOut() {
    try {
      await signOut()
    } finally {
      navigate('/login', { replace: true })
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold tracking-tight">Configurações</h1>
        <p className="text-sm text-muted-foreground">
          Ajustes do app e da sua conta.
        </p>
      </header>

      <RestAlertSettings />

      <ExportSettings />

      <AiIntegrationSettings />

      <CleanupSettings />

      <section aria-label="Conta">
        <Card>
          <CardHeader className="flex-row items-start gap-3 space-y-0">
            <CircleUserRound className="mt-0.5 size-5 shrink-0 text-primary" />
            <div className="flex flex-col gap-1.5">
              <CardTitle>Conta</CardTitle>
              <CardDescription>
                {user?.email
                  ? `Você está conectado como ${user.email}.`
                  : 'Você está conectado.'}
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <Button
              variant="outline"
              className="min-h-11"
              onClick={() => void onSignOut()}
            >
              <LogOut />
              Sair da conta
            </Button>
          </CardContent>
        </Card>
      </section>
    </div>
  )
}
