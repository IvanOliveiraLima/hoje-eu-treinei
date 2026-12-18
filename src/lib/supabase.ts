import { createClient, type SupabaseClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

/**
 * Cliente Supabase, ou `null` quando as variáveis de ambiente não estão
 * configuradas (ex.: rodando o esqueleto sem backend). Quem usa deve
 * tratar o caso nulo — a tela inicial avisa quando não está configurado.
 *
 * A anon key é pública por design; a proteção real é o Row Level
 * Security no Postgres. A service_role key nunca entra no front-end.
 */
export const supabase: SupabaseClient | null =
  url && anonKey ? createClient(url, anonKey) : null

export const isSupabaseConfigured = supabase !== null

/** URL pública do projeto (para montar URLs de Edge Functions). */
export const supabaseUrl: string | null = url ?? null
