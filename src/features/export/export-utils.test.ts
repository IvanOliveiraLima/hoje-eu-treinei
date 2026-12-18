import { describe, expect, it } from 'vitest'
import {
  buildActivitiesCsv,
  buildBackup,
  buildCsv,
  buildMeasurementsCsv,
  buildWorkoutsCsv,
  escapeCsvCell,
  exportFileName,
  formatCsvNumber,
  formatExportSummary,
  summarizeExport,
  type ExportData,
} from './export-utils'

const emptyData: ExportData = {
  profile: null,
  exercises: [],
  plans: [],
  planVersions: [],
  planWorkouts: [],
  prescriptions: [],
  alternatives: [],
  sessions: [],
  sessionExercises: [],
  sessionSets: [],
  activities: [],
  measurements: [],
  importBatches: [],
}

const data: ExportData = {
  ...emptyData,
  profile: {
    id: 'user-1',
    display_name: 'Ivan',
    timezone: 'America/Fortaleza',
    created_at: '2026-12-16T00:00:00.000Z',
    updated_at: '2026-12-16T00:00:00.000Z',
  },
  exercises: [
    {
      id: 'ex-system',
      user_id: null,
      name: 'Supino reto',
      muscle_group: 'Peito',
      equipment: 'Barra',
      load_type: 'external',
      is_unilateral: false,
      notes: null,
      archived_at: null,
      created_at: '2026-12-16T00:00:00.000Z',
      updated_at: '2026-12-16T00:00:00.000Z',
    },
    {
      id: 'ex-custom',
      user_id: 'user-1',
      name: 'Supino com halteres',
      muscle_group: null,
      equipment: null,
      load_type: 'external',
      is_unilateral: false,
      notes: null,
      archived_at: null,
      created_at: '2026-12-16T00:00:00.000Z',
      updated_at: '2026-12-16T00:00:00.000Z',
    },
  ],
  plans: [
    {
      id: 'plan-1',
      name: 'Hipertrofia',
      goal: 'Ganhar massa',
      status: 'active',
      current_version_id: 'version-1',
      created_at: '2026-12-16T00:00:00.000Z',
      updated_at: '2026-12-16T00:00:00.000Z',
    },
  ],
  planVersions: [
    {
      id: 'version-1',
      plan_id: 'plan-1',
      version_number: 1,
      source: 'manual',
      notes: null,
      created_at: '2026-12-16T00:00:00.000Z',
    },
  ],
  planWorkouts: [
    {
      id: 'workout-a',
      plan_version_id: 'version-1',
      code: 'A',
      name: 'Superiores',
      focus: 'Peito e costas',
      position: 0,
      notes: null,
      created_at: '2026-12-16T00:00:00.000Z',
      updated_at: '2026-12-16T00:00:00.000Z',
    },
  ],
  prescriptions: [
    {
      id: 'prescription-1',
      plan_workout_id: 'workout-a',
      exercise_id: 'ex-system',
      position: 0,
      group_key: null,
      target_sets: 3,
      target_reps_min: 8,
      target_reps_max: 12,
      target_duration_seconds: null,
      rest_seconds: 90,
      target_rir: 2,
      notes: null,
      created_at: '2026-12-16T00:00:00.000Z',
      updated_at: '2026-12-16T00:00:00.000Z',
    },
  ],
  alternatives: [
    {
      id: 'alternative-1',
      plan_workout_exercise_id: 'prescription-1',
      exercise_id: 'ex-custom',
      position: 0,
    },
  ],
  sessions: [
    {
      id: 'session-1',
      plan_version_id: 'version-1',
      plan_workout_id: 'workout-a',
      workout_code: 'A',
      workout_name: 'Superiores',
      local_date: '2026-12-17',
      timezone: 'America/Fortaleza',
      status: 'completed',
      started_at: '2026-12-17T21:00:00.000Z',
      finished_at: '2026-12-17T22:00:00.000Z',
      perceived_effort: 7,
      notes: 'Treino "bom"; pesado',
      created_at: '2026-12-17T21:00:00.000Z',
      updated_at: '2026-12-17T22:00:00.000Z',
    },
    {
      id: 'session-2',
      plan_version_id: 'version-1',
      plan_workout_id: 'workout-a',
      workout_code: 'A',
      workout_name: 'Superiores',
      local_date: '2026-12-16',
      timezone: 'America/Fortaleza',
      status: 'cancelled',
      started_at: '2026-12-16T21:00:00.000Z',
      finished_at: '2026-12-16T21:05:00.000Z',
      perceived_effort: null,
      notes: null,
      created_at: '2026-12-16T21:00:00.000Z',
      updated_at: '2026-12-16T21:05:00.000Z',
    },
  ],
  sessionExercises: [
    {
      id: 'session-exercise-1',
      session_id: 'session-1',
      exercise_id: 'ex-system',
      exercise_name: 'Supino reto',
      position: 0,
      group_key: null,
      status: 'done',
      target_sets: 3,
      target_reps_min: 8,
      target_reps_max: 12,
      target_duration_seconds: null,
      rest_seconds: 90,
      target_rir: 2,
      notes: null,
      created_at: '2026-12-17T21:00:00.000Z',
      updated_at: '2026-12-17T22:00:00.000Z',
    },
  ],
  sessionSets: [
    {
      id: 'set-1',
      session_exercise_id: 'session-exercise-1',
      set_number: 1,
      set_type: 'working',
      side: 'both',
      reps: 10,
      load_kg: 42.5,
      rir: 2,
      duration_seconds: null,
      is_completed: true,
      completed_at: '2026-12-17T21:10:00.000Z',
      notes: null,
      created_at: '2026-12-17T21:00:00.000Z',
      updated_at: '2026-12-17T21:10:00.000Z',
    },
  ],
  measurements: [
    {
      id: 'measurement-1',
      measurement_type: 'weight',
      value: 64.8,
      unit: 'kg',
      local_date: '2026-12-17',
      measured_at: '2026-12-17T11:00:00.000Z',
      notes: null,
      created_at: '2026-12-17T11:00:00.000Z',
    },
    {
      id: 'measurement-2',
      measurement_type: 'arm_right',
      value: 32.5,
      unit: 'cm',
      local_date: '2026-12-17',
      measured_at: '2026-12-17T23:00:00.000Z',
      notes: 'Em casa',
      created_at: '2026-12-17T23:00:00.000Z',
    },
  ],
  activities: [
    {
      id: 'activity-1',
      activity_type: 'Just Dance',
      local_date: '2026-12-17',
      started_at: null,
      duration_seconds: 5400,
      distance_meters: null,
      intensity: 'moderada',
      notes: 'Com a galera',
      created_at: '2026-12-17T23:30:00.000Z',
      updated_at: '2026-12-17T23:30:00.000Z',
    },
    {
      id: 'activity-2',
      activity_type: 'Corrida',
      local_date: '2026-12-18',
      started_at: null,
      duration_seconds: 1800,
      distance_meters: 5200,
      intensity: 'forte',
      notes: null,
      created_at: '2026-12-18T11:00:00.000Z',
      updated_at: '2026-12-18T11:00:00.000Z',
    },
  ],
}

describe('nomes de arquivo', () => {
  it('usa a data local no nome', () => {
    expect(exportFileName('backup', '2026-12-18')).toBe(
      'hoje-eu-treinei-backup-2026-12-18.json',
    )
    expect(exportFileName('treinos', '2026-12-18')).toBe(
      'hoje-eu-treinei-treinos-2026-12-18.csv',
    )
    expect(exportFileName('medidas', '2026-12-18')).toBe(
      'hoje-eu-treinei-medidas-2026-12-18.csv',
    )
    expect(exportFileName('atividades', '2026-12-18')).toBe(
      'hoje-eu-treinei-atividades-2026-12-18.csv',
    )
  })
})

describe('buildBackup', () => {
  it('aninha ficha → versão → divisão → prescrição → alternativa', () => {
    const backup = buildBackup(data, '2026-12-18T11:30:00.000Z')
    expect(backup.formatVersion).toBe(1)
    expect(backup.exportedAt).toBe('2026-12-18T11:30:00.000Z')
    expect(backup.profile?.displayName).toBe('Ivan')

    const prescription = backup.plans[0].versions[0].workouts[0].exercises[0]
    expect(prescription.exerciseName).toBe('Supino reto')
    expect(prescription.targetRir).toBe(2)
    expect(prescription.alternatives[0].exerciseName).toBe(
      'Supino com halteres',
    )
    expect(backup.plans[0].currentVersionId).toBe('version-1')
  })

  it('inclui sessão cancelada e séries com números como números', () => {
    const backup = buildBackup(data, '2026-12-18T11:30:00.000Z')
    expect(backup.sessions.map((s) => s.status)).toEqual([
      'cancelled',
      'completed',
    ])
    const set = backup.sessions[1].exercises[0].sets[0]
    expect(set.loadKg).toBe(42.5)
    expect(typeof set.loadKg).toBe('number')
    expect(backup.exercises.find((e) => e.id === 'ex-system')?.isSystem).toBe(
      true,
    )
    expect(backup.measurements).toHaveLength(2)
    expect(backup.activities).toHaveLength(2)
  })

  it('resumo conta o que foi exportado', () => {
    expect(summarizeExport(data)).toEqual({
      plans: 1,
      sessions: 2,
      sets: 1,
      measurements: 2,
      activities: 2,
    })
    expect(formatExportSummary(summarizeExport(data))).toBe(
      '1 ficha, 2 sessões, 1 série, 2 medidas e 2 atividades',
    )
  })
})

describe('CSV pt-BR', () => {
  it('formata número com vírgula e sem milhar', () => {
    expect(formatCsvNumber(42.5)).toBe('42,5')
    expect(formatCsvNumber(1200)).toBe('1200')
    expect(formatCsvNumber(5.2)).toBe('5,2')
  })

  it('escapa aspas, ponto e vírgula e quebra de linha', () => {
    expect(escapeCsvCell('simples')).toBe('simples')
    expect(escapeCsvCell('a;b')).toBe('"a;b"')
    expect(escapeCsvCell('disse "oi"')).toBe('"disse ""oi"""')
    expect(escapeCsvCell('linha 1\nlinha 2')).toBe('"linha 1\nlinha 2"')
    expect(escapeCsvCell(null)).toBe('')
    expect(escapeCsvCell(true)).toBe('Sim')
  })

  it('buildCsv tem BOM, separador ; e CRLF', () => {
    const csv = buildCsv(['Data', 'Valor'], [['2026-12-18', 64.8]])
    expect(csv.startsWith('\uFEFF')).toBe(true)
    expect(csv).toBe('\uFEFFData;Valor\r\n2026-12-18;64,8\r\n')
  })

  it('CSV de treinos: uma linha por série, com ficha e escape', () => {
    const csv = buildWorkoutsCsv(data)
    const lines = csv.replace('\uFEFF', '').trimEnd().split('\r\n')
    expect(lines).toHaveLength(2)
    expect(lines[0]).toContain('Carga (kg)')
    expect(lines[1]).toContain('2026-12-17;Concluída;Hipertrofia;A;')
    expect(lines[1]).toContain('Supino reto')
    expect(lines[1]).toContain('42,5')
    expect(lines[1]).toContain('"Treino ""bom""; pesado"')
  })

  it('CSV de medidas usa rótulo pt-BR', () => {
    const csv = buildMeasurementsCsv(data)
    expect(csv).toContain('Braço direito;32,5;cm;Em casa')
    expect(csv).toContain('Peso;64,8;kg')
  })

  it('CSV de atividades converte duração e distância', () => {
    const csv = buildActivitiesCsv(data)
    expect(csv).toContain('Just Dance;90;5400;;Moderada;Com a galera')
    expect(csv).toContain('Corrida;30;1800;5,2;Forte')
  })

  it('CSV mostra a origem: manual ou agente que registrou', () => {
    const withAgent = {
      ...data,
      measurements: data.measurements.map((m, index) =>
        index === 0 ? { ...m, source: 'agent', source_token_name: 'Muse' } : m,
      ),
      activities: data.activities.map((a, index) =>
        index === 0 ? { ...a, source: 'agent', source_token_name: null } : a,
      ),
    }
    expect(buildMeasurementsCsv(withAgent)).toContain('agente (Muse)')
    expect(buildMeasurementsCsv(withAgent)).toContain(';manual')
    expect(buildActivitiesCsv(withAgent)).toContain(';agente')
  })

  it('CSV vazio ainda tem cabeçalho', () => {
    const csv = buildMeasurementsCsv(emptyData)
    expect(csv).toBe('\uFEFFData;Medida;Valor;Unidade;Observações;Origem\r\n')
  })
})
