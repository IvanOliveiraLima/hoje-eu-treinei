import { Navigate, Route, Routes } from 'react-router-dom'
import { HomePage } from './HomePage'
import { Providers } from './providers'

export function App() {
  return (
    <Providers>
      <Routes>
        <Route path="/" element={<HomePage />} />
        {/* Rotas do MVP entram aqui: /login, /fichas, /sessao, /historico... */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Providers>
  )
}
