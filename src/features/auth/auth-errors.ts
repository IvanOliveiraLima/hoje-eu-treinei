/**
 * Traduz os erros mais comuns do Supabase Auth para pt-BR amigável.
 * Erros desconhecidos caem numa mensagem genérica (sem vazar detalhe
 * interno), mas a mensagem original vai para o console em dev.
 */
export function friendlyAuthError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error ?? '')

  if (/invalid login credentials/i.test(message)) {
    return 'E-mail ou senha incorretos. Confira e tente de novo.'
  }
  if (/email not confirmed/i.test(message)) {
    return 'Seu e-mail ainda não foi confirmado. Abra o link que enviamos para a sua caixa de entrada.'
  }
  if (/user already registered|already been registered/i.test(message)) {
    return 'Já existe uma conta com esse e-mail. Tente entrar em vez de cadastrar.'
  }
  if (/password should be at least/i.test(message)) {
    return 'A senha é curta demais. Use pelo menos 6 caracteres.'
  }
  if (/unable to validate email|invalid email/i.test(message)) {
    return 'Esse e-mail não parece válido. Confira a digitação.'
  }
  if (/rate limit|too many requests/i.test(message)) {
    return 'Muitas tentativas em pouco tempo. Aguarde um minuto e tente de novo.'
  }
  if (/failed to fetch|network/i.test(message)) {
    return 'Sem conexão com o servidor. Verifique sua internet e tente de novo.'
  }

  if (import.meta.env.DEV && message) {
    console.warn('[auth] erro não mapeado:', message)
  }
  return 'Algo deu errado. Tente de novo em instantes.'
}
