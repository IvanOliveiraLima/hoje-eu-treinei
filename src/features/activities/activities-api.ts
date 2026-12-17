import { supabase } from '../../lib/supabase'
import type { ActivityIntensity, ActivityLog } from './activity-utils'

/**
 * Acesso a dados das atividades avulsas (`activity_logs`, migration
 * 0001 — sem migration nova). O RLS garante que só vêm linhas do dono.
 */

function client() {
  if (!supabase) throw new Error('Supabase não configurado.')
  return supabase
}

interface ActivityRow {
  id: string
  activity_type: string
  local_date: string
  duration_seconds: number | null
  distance_meters: number | string | null
  intensity: ActivityIntensity | null
  notes: string | null
  created_at: string
}

const COLUMNS =
  'id, activity_type, local_date, duration_seconds, distance_meters, intensity, notes, created_at'

function toActivity(row: ActivityRow): ActivityLog {
  return {
    id: row.id,
    activityType: row.activity_type,
    localDate: row.local_date,
    durationSeconds: row.duration_seconds,
    distanceMeters:
      row.distance_meters === null ? null : Number(row.distance_meters),
    intensity: row.intensity,
    notes: row.notes,
    createdAt: row.created_at,
  }
}

export async function fetchActivities(): Promise<ActivityLog[]> {
  const db = client()
  const { data, error } = await db
    .from('activity_logs')
    .select(COLUMNS)
    .order('local_date', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(200)
    .returns<ActivityRow[]>()
  if (error) throw error
  return (data ?? []).map(toActivity)
}

export async function fetchActivity(id: string): Promise<ActivityLog | null> {
  const db = client()
  const { data, error } = await db
    .from('activity_logs')
    .select(COLUMNS)
    .eq('id', id)
    .maybeSingle()
    .returns<ActivityRow | null>()
  if (error) throw error
  return data ? toActivity(data) : null
}

export interface ActivityInput {
  activityType: string
  localDate: string
  durationSeconds: number
  distanceMeters: number | null
  intensity: ActivityIntensity | null
  notes: string | null
}

function toRow(input: ActivityInput) {
  return {
    activity_type: input.activityType,
    local_date: input.localDate,
    duration_seconds: input.durationSeconds,
    distance_meters: input.distanceMeters,
    intensity: input.intensity,
    notes: input.notes,
  }
}

export async function createActivity(
  userId: string,
  input: ActivityInput,
): Promise<void> {
  const db = client()
  const { error } = await db
    .from('activity_logs')
    .insert({ user_id: userId, ...toRow(input) })
  if (error) throw error
}

export async function updateActivity(
  id: string,
  input: ActivityInput,
): Promise<void> {
  const db = client()
  const { error } = await db
    .from('activity_logs')
    .update(toRow(input))
    .eq('id', id)
  if (error) throw error
}

export async function deleteActivity(id: string): Promise<void> {
  const db = client()
  const { error } = await db.from('activity_logs').delete().eq('id', id)
  if (error) throw error
}
