import Dexie, { type EntityTable } from 'dexie'

/**
 * Banco local (IndexedDB) para o offline mínimo do MVP.
 *
 * `pending_mutations` é a fila de alterações feitas sem internet: cada
 * mutação guarda a entidade, o id (UUID gerado no cliente) e o payload,
 * para ser enviada ao Supabase quando a conexão voltar, sem duplicar
 * registros. O cache de fichas/sessão ativa entra nas próximas etapas.
 */
export interface PendingMutation {
  /** UUID gerado no cliente. */
  id: string
  entity:
    | 'workout_sessions'
    | 'session_exercises'
    | 'session_sets'
    | 'activity_logs'
    | 'body_measurements'
  entityId: string
  operation: 'upsert' | 'update' | 'delete'
  payload: Record<string, unknown>
  createdAt: number
  attempts: number
  lastError: string | null
}

export class HojeEuTreineiDb extends Dexie {
  pendingMutations!: EntityTable<PendingMutation, 'id'>

  constructor() {
    super('hoje-eu-treinei')
    this.version(1).stores({
      pendingMutations: 'id, entity, entityId, createdAt',
    })
  }
}

export const db = new HojeEuTreineiDb()
