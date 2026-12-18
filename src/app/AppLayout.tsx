import {
  ClipboardList,
  History,
  Home,
  LogOut,
  Ruler,
  Settings,
  Wifi,
  WifiOff,
} from 'lucide-react'
import { useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom'
import { Button } from '../components/ui/button'
import { buttonVariants } from '../components/ui/button-variants'
import { useAuth } from '../features/auth/auth-context'
import { RestTimerProvider } from '../features/sessions/rest-timer'
import { flushPendingMutations } from '../features/sessions/sync'
import { useOnlineStatus } from '../hooks/useOnlineStatus'
import { cn } from '../lib/utils'

// Medidas é tela de uso frequente e fica na barra inferior; Ajustes
// (engrenagem) sobe para a barra superior, entre o selo online/offline
// e o botão de sair — pedido do Ivan em 2026-12-18.
const navItems = [
  { to: '/', label: 'Início', icon: Home, end: true },
  { to: '/fichas', label: 'Fichas', icon: ClipboardList, end: false },
  { to: '/historico', label: 'Histórico', icon: History, end: false },
  { to: '/medidas', label: 'Medidas', icon: Ruler, end: false },
]

export function AppLayout() {
  const { user, signOut } = useAuth()
  const online = useOnlineStatus()
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  // Sincroniza edições offline ao abrir o app e quando a conexão volta.
  useEffect(() => {
    let active = true
    const sync = () => {
      void flushPendingMutations().then((sent) => {
        if (active && sent > 0) {
          // Não invalida o detalhe da sessão: a tela ativa é a fonte da
          // verdade e um refetch por cima poderia apagar o que foi
          // preenchido no aparelho. Histórico/home/ativa atualizam.
          void queryClient.invalidateQueries({
            queryKey: ['sessions'],
            predicate: (query) => query.queryKey[2] !== 'detail',
          })
        }
      })
    }
    sync()
    window.addEventListener('online', sync)
    return () => {
      active = false
      window.removeEventListener('online', sync)
    }
  }, [queryClient])

  async function onSignOut() {
    try {
      await signOut()
    } finally {
      navigate('/login', { replace: true })
    }
  }

  return (
    <RestTimerProvider>
      <div className="mx-auto flex min-h-svh w-full max-w-xl flex-col">
        <header className="sticky top-0 z-10 border-b border-border bg-background/95 backdrop-blur">
          <div className="flex items-center justify-between gap-3 px-4 py-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <img
                src="/icon.svg"
                alt=""
                className="size-9 shrink-0 rounded-lg"
              />
              <div className="min-w-0">
                <p className="truncate font-bold tracking-tight">
                  HojeEuTreinei
                </p>
                {user?.email && (
                  <p className="truncate text-xs text-muted-foreground">
                    {user.email}
                  </p>
                )}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <span
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full border border-border px-2.5 py-1 text-xs font-medium',
                  online ? 'text-primary' : 'text-muted-foreground',
                )}
                role="status"
              >
                {online ? (
                  <Wifi className="size-3.5" />
                ) : (
                  <WifiOff className="size-3.5" />
                )}
                {online ? 'Online' : 'Offline'}
              </span>
              <Link
                to="/configuracoes"
                className={cn(
                  buttonVariants({ variant: 'ghost', size: 'icon' }),
                  'size-11',
                )}
                aria-label="Ajustes"
                title="Ajustes"
              >
                <Settings />
              </Link>
              <Button
                variant="ghost"
                size="icon"
                className="size-11"
                onClick={() => void onSignOut()}
                aria-label="Sair"
                title="Sair"
              >
                <LogOut />
              </Button>
            </div>
          </div>
        </header>

        <main className="flex-1 px-4 py-6 pb-28">
          <Outlet />
        </main>

        <nav
          aria-label="Navegação principal"
          className="fixed inset-x-0 bottom-0 z-10 border-t border-border bg-background/95 backdrop-blur"
        >
          <div className="mx-auto flex w-full max-w-xl">
            {navItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  cn(
                    'flex min-h-14 flex-1 flex-col items-center justify-center gap-1 py-2.5 text-xs font-medium',
                    isActive
                      ? 'text-primary'
                      : 'text-muted-foreground hover:text-foreground',
                  )
                }
              >
                <item.icon className="size-5" />
                {item.label}
              </NavLink>
            ))}
          </div>
        </nav>
      </div>
    </RestTimerProvider>
  )
}
