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
import { RestAlertSettings } from '../sessions/RestAlertSettings'

/**
 * Tela de configurações: reúne os ajustes do app num lugar só.
 * Novas configurações entram como seções/cards aqui, em vez de
 * poluir a home — que fica focada no treino do dia.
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
