import { Navigate, Route, Routes } from 'react-router-dom'
import { LoginPage, SignupPage } from '../features/auth/AuthPages'
import { ProtectedRoute, PublicOnlyRoute } from '../features/auth/RouteGuards'
import {
  ImportPlanPage,
  PlanDetailPage,
  PlansPage,
} from '../features/plans/PlansPages'
import { AppLayout } from './AppLayout'
import { HomePage } from './HomePage'
import { Providers } from './providers'

export function App() {
  return (
    <Providers>
      <Routes>
        <Route element={<PublicOnlyRoute />}>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/cadastro" element={<SignupPage />} />
        </Route>

        <Route element={<ProtectedRoute />}>
          <Route element={<AppLayout />}>
            <Route path="/" element={<HomePage />} />
            <Route path="/fichas" element={<PlansPage />} />
            <Route path="/fichas/importar" element={<ImportPlanPage />} />
            <Route path="/fichas/:id" element={<PlanDetailPage />} />
            {/* Próximas etapas: /sessao, /historico, /medidas... */}
          </Route>
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Providers>
  )
}
