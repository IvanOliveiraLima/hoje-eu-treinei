import { describe, expect, it } from 'vitest'
import {
  formatMeasurementDelta,
  formatMeasurementValue,
  groupMeasurementsByDate,
  measurementMeta,
  movingAverage7,
  parseMeasurementInput,
  seriesForType,
  summarizeSeries,
  validateMeasurementValue,
  type BodyMeasurement,
} from './measurement-utils'

function measurement(
  partial: Partial<BodyMeasurement> & Pick<BodyMeasurement, 'localDate'>,
): BodyMeasurement {
  return {
    id: `${partial.type ?? 'weight'}-${partial.localDate}`,
    type: 'weight',
    value: 64,
    unit: 'kg',
    notes: null,
    ...partial,
  }
}

describe('parseMeasurementInput', () => {
  it('aceita vírgula e ponto', () => {
    expect(parseMeasurementInput('64,5')).toBe(64.5)
    expect(parseMeasurementInput('64.5')).toBe(64.5)
    expect(parseMeasurementInput(' 32 ')).toBe(32)
  })

  it('vazio, inválido ou zero viram null', () => {
    expect(parseMeasurementInput('')).toBeNull()
    expect(parseMeasurementInput('abc')).toBeNull()
    expect(parseMeasurementInput('0')).toBeNull()
  })
})

describe('validateMeasurementValue', () => {
  it('campo vazio é válido (opcional)', () => {
    expect(validateMeasurementValue(measurementMeta('weight'), '')).toBeNull()
  })

  it('barra valor fora da faixa plausível', () => {
    expect(validateMeasurementValue(measurementMeta('weight'), '700')).toMatch(
      /fora da faixa/,
    )
    expect(validateMeasurementValue(measurementMeta('arm'), '32')).toBeNull()
  })
})

describe('formatação', () => {
  it('valor com unidade e vírgula', () => {
    expect(formatMeasurementValue(64.5, 'kg')).toBe('64,5 kg')
    expect(formatMeasurementValue(15, '%')).toBe('15%')
  })

  it('variação com sinal', () => {
    expect(formatMeasurementDelta(0.8, 'kg')).toBe('+0,8 kg')
    expect(formatMeasurementDelta(-1.2, 'cm')).toBe('-1,2 cm')
    expect(formatMeasurementDelta(0, 'kg')).toBe('0 kg')
  })
})

describe('seriesForType + movingAverage7', () => {
  const measurements = [
    measurement({ localDate: '2026-12-17', value: 65 }),
    measurement({ localDate: '2026-12-10', value: 64 }),
    measurement({ localDate: '2026-12-14', value: 64.5 }),
    measurement({
      localDate: '2026-12-17',
      type: 'arm',
      value: 32,
      unit: 'cm',
    }),
  ]

  it('filtra o tipo e ordena por data', () => {
    expect(seriesForType(measurements, 'weight')).toEqual([
      { localDate: '2026-12-10', value: 64 },
      { localDate: '2026-12-14', value: 64.5 },
      { localDate: '2026-12-17', value: 65 },
    ])
  })

  it('média móvel só a partir do 3º registro, janela de 7 dias', () => {
    const points = seriesForType(measurements, 'weight')
    // 17/12: janela 11–17/12 inclui 14 e 17 -> (64,5+65)/2
    expect(movingAverage7(points)).toEqual([null, null, 64.75])
  })
})

describe('summarizeSeries', () => {
  it('variação vs. anterior e desde o primeiro (série curta)', () => {
    const summary = summarizeSeries([
      { localDate: '2026-12-10', value: 64 },
      { localDate: '2026-12-17', value: 65 },
    ])
    expect(summary?.latest.value).toBe(65)
    expect(summary?.deltaPrevious).toBe(1)
    expect(summary?.deltaReference).toBe(1)
    expect(summary?.referenceLabel).toBe('desde o primeiro registro')
  })

  it('usa registro de ~30 dias atrás quando existe', () => {
    const summary = summarizeSeries([
      { localDate: '2026-11-01', value: 62 },
      { localDate: '2026-11-16', value: 63 },
      { localDate: '2026-12-10', value: 64.5 },
      { localDate: '2026-12-17', value: 65 },
    ])
    // alvo 17/11 -> mais próximo é 16/11 (63)
    expect(summary?.deltaReference).toBe(2)
    expect(summary?.referenceLabel).toBe('vs. ~30 dias atrás')
    expect(summary?.deltaPrevious).toBe(0.5)
  })

  it('série vazia ou unitária', () => {
    expect(summarizeSeries([])).toBeNull()
    const summary = summarizeSeries([{ localDate: '2026-12-17', value: 65 }])
    expect(summary?.deltaPrevious).toBeNull()
    expect(summary?.deltaReference).toBeNull()
  })
})

describe('groupMeasurementsByDate', () => {
  it('agrupa por data, recente primeiro, tipos na ordem definida', () => {
    const groups = groupMeasurementsByDate([
      measurement({ localDate: '2026-12-10', value: 64 }),
      measurement({
        localDate: '2026-12-17',
        type: 'waist',
        value: 78,
        unit: 'cm',
      }),
      measurement({ localDate: '2026-12-17', value: 65 }),
    ])
    expect(groups.map((group) => group.localDate)).toEqual([
      '2026-12-17',
      '2026-12-10',
    ])
    expect(groups[0].measurements.map((item) => item.type)).toEqual([
      'weight',
      'waist',
    ])
  })
})
