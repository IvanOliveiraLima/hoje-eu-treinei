import { db, type PendingMutation } from '../../lib/db'
import { supabase } from '../../lib/supabase'

/**
 * Sincronização offline da sessão.
 *
 * Regra de ouro: o que foi preenchido no aparelho nunca se perde.
 * Toda edição entra PRIMEIRO na fila `pendingMutations` (IndexedDB) e
 * só depois tenta ir para o Supabase; a linha da fila só sai quando o
 * servidor confirma. Se o Android matar o PWA no meio do envio (ao
 * minimizar/trocar de app), a edição continua na fila e sobe depois.
 *
 * O flush também é cuidadoso com edições feitas durante o envio: se o
 * payload de uma linha mudou enquanto ela era enviada (edição nova no
 * mesmo registro fundida na fila), a linha NÃO é apagada — ela volta
 * para a próxima rodada com o estado mais recente.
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

export interface MutationInput {
  entity: MutationEntity
  entityId: string
  operation: MutationOperation
  payload: Record<string, unknown>
}

const PENDING_CHANGED_EVENT = 'hoje-eu-treinei:pending-changed'

function notifyPendingChanged() {
  window.dispatchEvent(new Event(PENDING_CHANGED_EVENT))
}

export function onPendingChanged(listener: () => void): () => void {
  window.addEventListener(PENDING_CHANGED_EVENT, listener)
  return () => window.removeEventListener(PENDING_CHANGED_EVENT, listener)
}

async function applyMutation(mutation: MutationInput): Promise<void> {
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

/**
 * Coloca a mutação na fila (fundindo com uma existente do mesmo
 * registro) e devolve o id da linha. É a etapa durável: depois dela, a
 * edição sobrevive a fechar/minimizar/matar o app.
 */
export async function enqueueMutation(
  mutation: MutationInput,
): Promise<string> {
  // Transação: toques rápidos no mesmo registro (marcar/desmarcar,
  // marcar exercício inteiro) não podem criar linhas duplicadas.
  return db.transaction('rw', db.pendingMutations, async () => {
    const id = await enqueueMutationInTransaction(mutation)
    notifyPendingChanged()
    return id
  })
}

async function enqueueMutationInTransaction(
  mutation: MutationInput,
): Promise<string> {
  const existing = await db.pendingMutations
    .where('entityId')
    .equals(mutation.entityId)
    .filter((item) => item.entity === mutation.entity)
    .first()

  let id: string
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
      updatedAt: Date.now(),
    })
    id = existing.id
  } else {
    id = crypto.randomUUID()
    await db.pendingMutations.add({
      id,
      entity: mutation.entity,
      entityId: mutation.entityId,
      operation: mutation.operation,
      payload: mutation.payload,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      attempts: 0,
      lastError: null,
    })
  }
  return id
}

/**
 * Enfileira primeiro (durável) e tenta enviar em seguida. Devolve
 * "saved" só se a linha saiu da fila, ou seja, o servidor confirmou
 * exatamente o estado mais recente daquele registro.
 */
export async function persistMutation(
  mutation: MutationInput,
): Promise<PersistStatus> {
  const id = await enqueueMutation(mutation)
  if (!navigator.onLine) return 'pending'
  await flushPendingMutations()
  const stillQueued = await db.pendingMutations.get(id)
  return stillQueued ? 'pending' : 'saved'
}

let flushing = false
let flushAgain = false

/**
 * Envia a fila em ordem. Para no primeiro erro e tenta de novo depois.
 * Edição feita durante o envio não é apagada: se o payload mudou, a
 * linha fica para a rodada seguinte (disparada ao fim desta).
 */
export async function flushPendingMutations(): Promise<number> {
  if (!navigator.onLine || !supabase) return 0
  if (flushing) {
    // Já há um flush rodando: pede outra rodada ao terminar, para as
    // edições que entraram durante o envio também subirem.
    flushAgain = true
    return 0
  }
  flushing = true
  let sent = 0
  try {
    for (;;) {
      const queue = await db.pendingMutations.orderBy('createdAt').toArray()
      let failed = false
      for (const mutation of queue) {
        try {
          await applyMutation(mutation)
        } catch (error) {
          await db.pendingMutations.update(mutation.id, {
            attempts: mutation.attempts + 1,
            lastError:
              error instanceof Error ? error.message : 'Erro ao sincronizar.',
          })
          failed = true
          break
        }
        // Só apaga se ninguém editou o registro durante o envio. Se o
        // payload mudou, a linha fica (com o estado novo) e a próxima
        // rodada envia a versão atual.
        const current = await db.pendingMutations.get(mutation.id)
        if (
          current &&
          current.operation === mutation.operation &&
          JSON.stringify(current.payload) === JSON.stringify(mutation.payload)
        ) {
          await db.pendingMutations.delete(mutation.id)
          sent += 1
        }
      }
      if (failed) break
      // Sem falha: se entrou edição nova durante o envio, roda de novo.
      const remaining = await db.pendingMutations.count()
      if (remaining === 0) break
      if (!flushAgain && remaining === queue.length) break
      flushAgain = false
    }
  } finally {
    flushing = false
    flushAgain = false
    notifyPendingChanged()
  }
  return sent
}

export async function countPendingMutations(): Promise<number> {
  return db.pendingMutations.count()
}

export async function listPendingMutations(): Promise<PendingMutation[]> {
  return db.pendingMutations.orderBy('createdAt').toArray()
}
