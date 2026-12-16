import Dexie, { type EntityTable } from 'dexie'

/**
 * Banco local (IndexedDB) para o offline mínimo do MVP.
 *
 * `pendingMutations` é a fila de alterações feitas sem internet: cada
 * mutação guarda a entidade, o id (UUID gerado no cliente) e o payload,
 * para ser enviada ao Supabase quando a conexão voltar, sem duplicar
 * registros. `sessionSnapshots` guarda a última cópia conhecida de cada
 * sessão para reabrir sem internet.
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
  /** Última edição fundida nesta linha (detecta edição durante o flush). */
  updatedAt?: number
  attempts: number
  lastError: string | null
}

export interface SessionSnapshot {
  sessionId: string
  userId: string
  /** SessionDetail serializado, como a tela consome. */
  data: unknown
  updatedAt: number
}

export class HojeEuTreineiDb extends Dexie {
  pendingMutations!: EntityTable<PendingMutation, 'id'>
  sessionSnapshots!: EntityTable<SessionSnapshot, 'sessionId'>

  constructor() {
    super('hoje-eu-treinei')
    this.version(1).stores({
      pendingMutations: 'id, entity, entityId, createdAt',
    })
    this.version(2).stores({
      pendingMutations: 'id, entity, entityId, createdAt',
      sessionSnapshots: 'sessionId, userId, updatedAt',
    })
  }
}

export const db = new HojeEuTreineiDb()
