import type { Session, User } from '@supabase/supabase-js'
import { createContext, useContext } from 'react'

export interface SignUpResult {
  /** `true` quando o Supabase exige confirmar o e-mail antes de logar. */
  needsEmailConfirmation: boolean
}

export interface AuthContextValue {
  /** `false` quando faltam as variáveis do Supabase no ambiente. */
  configured: boolean
  /** `true` enquanto a sessão inicial ainda está sendo lida. */
  loading: boolean
  session: Session | null
  user: User | null
  signIn: (email: string, password: string) => Promise<void>
  signUp: (
    email: string,
    password: string,
    displayName?: string,
  ) => Promise<SignUpResult>
  signOut: () => Promise<void>
}

export const AuthContext = createContext<AuthContextValue | null>(null)

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth precisa estar dentro de <AuthProvider>.')
  }
  return context
}
