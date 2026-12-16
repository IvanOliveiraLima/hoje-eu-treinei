import { db, type PendingMutation } from '../../lib/db'
import { supabase } from '../../lib/supabase'

/**
 * Sincronização offline da sessão.
 *
 * Toda edição da sessão ativa passa por `persistMutation`: tenta gravar
 * no Supabase na hora; sem internet (ou com erro de rede), entra na fila
 * `pendingMutations` do IndexedDB e é enviada depois, no evento `online`
 * ou ao abrir o app (`flushPendingMutations`).
 *
 * Limites honestos desta etapa:
 * - Iniciar uma sessão exige internet (a cópia ficha -> sessão é uma RPC
 *   transacional no servidor).
 * - Conflito entre aparelhos é "última escrita vence": o payload da fila
 *   sobrescreve os campos que ele carrega.
 * - A fila guarda só o estado final de cada registro: edições repetidas
 *   no mesmo registro são fundidas numa mutação só.
 */

export type MutationEntity = PendingMutation['entity']
export type MutationOperation = PendingMutation['operation']
export type PersistStatus = 'saved' | 'pending'

const PENDING_CHANGED_EVENT = 'hoje-eu-treinei:pending-changed'

function notifyPendingChanged() {
  window.dispatchEvent(new Event(PENDING_CHANGED_EVENT))
}

export function onPendingChanged(listener: () => void): () => void {
  window.addEventListener(PENDING_CHANGED_EVENT, listener)
  return () => window.removeEventListener(PENDING_CHANGED_EVENT, listener)
}

async function applyMutation(mutation: {
  entity: MutationEntity
  entityId: string
  operation: MutationOperation
  payload: Record<string, unknown>
}): Promise<void> {
  if (!supabase) throw new Error('Supabase não configurado.')
  const table = supabase.from(mutation.entity)
  const { error } =
    mutation.operation === 'upsert'
      ? await table.upsert(mutation.payload)
      : mutation.operation === 'delete'
        ? await table.delete().eq('id', mutation.entityId)
        : await table.update(mutation.payload).eq('id', mutation.entityId)
  if (error) throw error
}

async function queueMutation(mutation: {
  entity: MutationEntity
  entityId: string
  operation: MutationOperation
  payload: Record<string, unknown>
}): Promise<void> {
  const existing = await db.pendingMutations
    .where('entityId')
    .equals(mutation.entityId)
    .filter((item) => item.entity === mutation.entity)
    .first()

  if (existing) {
    // Funde com o que já estava na fila: vale o estado final.
    // upsert + update continua upsert (o registro pode nem existir ainda
    // no servidor); delete vence qualquer coisa anterior.
    const operation: MutationOperation =
      mutation.operation === 'delete'
        ? 'delete'
        : existing.operation === 'upsert'
          ? 'upsert'
          : mutation.operation
    await db.pendingMutations.update(existing.id, {
      operation,
      payload:
        operation === 'delete'
          ? {}
          : { ...existing.payload, ...mutation.payload },
      lastError: null,
    })
  } else {
    await db.pendingMutations.add({
      id: crypto.randomUUID(),
      entity: mutation.entity,
      entityId: mutation.entityId,
      operation: mutation.operation,
      payload: mutation.payload,
      createdAt: Date.now(),
      attempts: 0,
      lastError: null,
    })
  }
  notifyPendingChanged()
}

/**
 * Grava agora se houver internet; senão, enfileira. Devolve o status
 * para a tela mostrar "salvo" ou "pendente de sincronização".
 */
export async function persistMutation(mutation: {
  entity: MutationEntity
  entityId: string
  operation: MutationOperation
  payload: Record<string, unknown>
}): Promise<PersistStatus> {
  if (navigator.onLine) {
    try {
      await applyMutation(mutation)
      return 'saved'
    } catch {
      // Cai para a fila: melhor pendente do que perdido.
    }
  }
  await queueMutation(mutation)
  return 'pending'
}

let flushing = false

/** Envia a fila em ordem. Para no primeiro erro e tenta de novo depois. */
export async function flushPendingMutations(): Promise<number> {
  if (flushing || !navigator.onLine || !supabase) return 0
  flushing = true
  let sent = 0
  try {
    const queue = await db.pendingMutations.orderBy('createdAt').toArray()
    for (const mutation of queue) {
      try {
        await applyMutation(mutation)
        await db.pendingMutations.delete(mutation.id)
        sent += 1
      } catch (error) {
        await db.pendingMutations.update(mutation.id, {
          attempts: mutation.attempts + 1,
          lastError:
            error instanceof Error ? error.message : 'Erro ao sincronizar.',
        })
        break
      }
    }
  } finally {
    flushing = false
    if (sent > 0) notifyPendingChanged()
  }
  return sent
}

export async function countPendingMutations(): Promise<number> {
  return db.pendingMutations.count()
}
