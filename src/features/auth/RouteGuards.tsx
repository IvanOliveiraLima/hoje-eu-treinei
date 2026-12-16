import { LoaderCircle } from 'lucide-react'
import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { SupabaseNotConfiguredPage } from './AuthPages'
import { useAuth } from './auth-context'

function LoadingScreen() {
  return (
    <main className="flex min-h-svh items-center justify-center gap-2 text-muted-foreground">
      <LoaderCircle className="size-5 animate-spin" />
      <span className="text-sm">Carregando…</span>
    </main>
  )
}

/** Exige sessão: sem login vai para /login; sem Supabase, explica. */
export function ProtectedRoute() {
  const { configured, loading, session } = useAuth()
  const location = useLocation()

  if (!configured) return <SupabaseNotConfiguredPage />
  if (loading) return <LoadingScreen />
  if (!session) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />
  }
  return <Outlet />
}

/** Para /login e /cadastro: quem já está logado vai direto às fichas. */
export function PublicOnlyRoute() {
  const { configured, loading, session } = useAuth()

  if (!configured) return <SupabaseNotConfiguredPage />
  if (loading) return <LoadingScreen />
  if (session) return <Navigate to="/fichas" replace />
  return <Outlet />
}
