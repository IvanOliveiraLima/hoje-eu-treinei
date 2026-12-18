import { Navigate, Route, Routes } from 'react-router-dom'
import { LoginPage, SignupPage } from '../features/auth/AuthPages'
import { ProtectedRoute, PublicOnlyRoute } from '../features/auth/RouteGuards'
import { EditPlanPage, NewPlanPage } from '../features/plans/PlanFormPage'
import {
  ImportPlanPage,
  PlanDetailPage,
  PlansPage,
} from '../features/plans/PlansPages'
import {
  EvolutionPage,
  ExerciseEvolutionPage,
} from '../features/evolution/EvolutionPages'
import { NewActivityPage } from '../features/activities/ActivityFormPage'
import { ProposalReviewPage } from '../features/ai-integration/ProposalPages'
import { HistoryPage } from '../features/history/HistoryPage'
import { MeasurementsPage } from '../features/measurements/MeasurementsPage'
import { SettingsPage } from '../features/settings/SettingsPage'
import { RetroactiveWorkoutPage } from '../features/sessions/RetroactiveWorkoutPage'
import { SessionPage } from '../features/sessions/SessionPage'
import { AppLayout } from './AppLayout'
import { HomePage } from './HomePage'
import { Providers } from './providers'
import { UpdatePrompt } from './UpdatePrompt'

export function App() {
  return (
    <Providers>
      <UpdatePrompt />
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
            <Route path="/fichas/nova" element={<NewPlanPage />} />
            <Route path="/fichas/:id" element={<PlanDetailPage />} />
            <Route path="/fichas/:id/editar" element={<EditPlanPage />} />
            <Route path="/sessao/:id" element={<SessionPage />} />
            <Route
              path="/treino-anterior"
              element={<RetroactiveWorkoutPage />}
            />
            <Route path="/historico" element={<HistoryPage />} />
            <Route path="/historico/:id" element={<SessionPage />} />
            <Route path="/evolucao" element={<EvolutionPage />} />
            <Route
              path="/evolucao/:exerciseId"
              element={<ExerciseEvolutionPage />}
            />
            <Route path="/medidas" element={<MeasurementsPage />} />
            <Route path="/atividades/nova" element={<NewActivityPage />} />
            {/* Atividade não é editável; link antigo cai no Histórico. */}
            <Route
              path="/atividades/:id/editar"
              element={<Navigate to="/historico" replace />}
            />
            <Route path="/propostas/:id" element={<ProposalReviewPage />} />
            <Route path="/configuracoes" element={<SettingsPage />} />
          </Route>
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Providers>
  )
}
