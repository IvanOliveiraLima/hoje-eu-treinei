/**
 * Mensagem amigável em pt-BR para erros do Supabase/PostgREST/RPC.
 * As exceções das nossas RPCs já nascem em pt-BR e passam direto;
 * o resto vira uma mensagem genérica sem detalhe interno.
 */
export function friendlySupabaseError(error: unknown): string {
  const message =
    error instanceof Error
      ? error.message
      : typeof error === 'object' && error !== null && 'message' in error
        ? String((error as { message: unknown }).message)
        : ''

  // Exceções das RPCs do projeto (import_workout_plan etc.) já são pt-BR.
  if (
    /não autenticado|precisa de|não suportada|repetidos|não encontrado|vazio|arquivada|inválido/i.test(
      message,
    )
  ) {
    return message
  }
  if (/jwt|token.*expired|session/i.test(message)) {
    return 'Sua sessão expirou. Faça login de novo.'
  }
  if (/failed to fetch|network/i.test(message)) {
    return 'Sem conexão com o servidor. Verifique sua internet e tente de novo.'
  }
  if (/row-level security|permission denied/i.test(message)) {
    return 'Você não tem permissão para acessar isso.'
  }

  if (import.meta.env.DEV && message) {
    console.warn('[supabase] erro não mapeado:', message)
  }
  return 'Algo deu errado ao falar com o servidor. Tente de novo em instantes.'
}
