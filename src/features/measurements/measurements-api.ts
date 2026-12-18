import { supabase } from '../../lib/supabase'
import type {
  BodyMeasurement,
  MeasurementType,
  MeasurementUnit,
} from './measurement-utils'

/**
 * Acesso a dados de peso e medidas. Um registro por tipo e data:
 * salvar na mesma data atualiza o registro existente em vez de
 * duplicar (tratado aqui no cliente; a migration 0004 adiciona o
 * índice único que garante isso também no banco). O RLS garante que
 * só vêm linhas do dono.
 */

function client() {
  if (!supabase) throw new Error('Supabase não configurado.')
  return supabase
}

interface MeasurementRow {
  id: string
  measurement_type: MeasurementType
  source: 'manual' | 'agent'
  source_token_name: string | null
  value: number | string
  unit: MeasurementUnit
  local_date: string
  notes: string | null
}

const COLUMNS =
  'id, measurement_type, source, source_token_name, value, unit, local_date, notes'

function toMeasurement(row: MeasurementRow): BodyMeasurement {
  return {
    id: row.id,
    type: row.measurement_type,
    source: row.source ?? 'manual',
    sourceTokenName: row.source_token_name ?? null,
    value: Number(row.value),
    unit: row.unit,
    localDate: row.local_date,
    notes: row.notes,
  }
}

export async function fetchMeasurements(): Promise<BodyMeasurement[]> {
  const db = client()
  const { data, error } = await db
    .from('body_measurements')
    .select(COLUMNS)
    .order('local_date', { ascending: true })
    .returns<MeasurementRow[]>()
  if (error) throw error
  return (data ?? []).map(toMeasurement)
}

export interface MeasurementEntry {
  type: MeasurementType
  value: number
  unit: MeasurementUnit
  notes?: string | null
}

/**
 * Salva os valores de uma data: atualiza os tipos que já existem
 * naquela data e insere os novos. Campos vazios nem chegam aqui —
 * apagar um valor é pela exclusão no histórico.
 */
export async function saveMeasurements(
  userId: string,
  localDate: string,
  entries: MeasurementEntry[],
): Promise<void> {
  const db = client()
  const { data: existing, error: fetchError } = await db
    .from('body_measurements')
    .select('id, measurement_type')
    .eq('local_date', localDate)
    .returns<{ id: string; measurement_type: MeasurementType }[]>()
  if (fetchError) throw fetchError

  const existingByType = new Map(
    (existing ?? []).map((row) => [row.measurement_type, row.id]),
  )

  for (const entry of entries) {
    const existingId = existingByType.get(entry.type)
    if (existingId) {
      const { error } = await db
        .from('body_measurements')
        .update({
          value: entry.value,
          unit: entry.unit,
          // Salvar pela tela é registro manual, mesmo sobre um valor
          // que o agente tinha lançado: a origem passa a ser manual.
          source: 'manual',
          source_token_id: null,
          source_token_name: null,
          ...(entry.notes !== undefined ? { notes: entry.notes } : {}),
        })
        .eq('id', existingId)
      if (error) throw error
    } else {
      const { error } = await db.from('body_measurements').insert({
        user_id: userId,
        measurement_type: entry.type,
        value: entry.value,
        unit: entry.unit,
        local_date: localDate,
        notes: entry.notes ?? null,
      })
      if (error) throw error
    }
  }
}

export async function deleteMeasurement(id: string): Promise<void> {
  const db = client()
  const { error } = await db.from('body_measurements').delete().eq('id', id)
  if (error) throw error
}
