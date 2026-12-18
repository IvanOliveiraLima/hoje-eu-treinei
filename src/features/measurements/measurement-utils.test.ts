import { describe, expect, it } from 'vitest'
import {
  FORM_MEASUREMENT_TYPES,
  formatMeasurementDelta,
  formatMeasurementValue,
  groupMeasurementsByDate,
  measurementMeta,
  mergeChartSeries,
  metricGroup,
  movingAverage7,
  parseMeasurementInput,
  seriesForType,
  sideDifference,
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
    source: 'manual',
    sourceTokenName: null,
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
    expect(
      validateMeasurementValue(measurementMeta('arm_right'), '32'),
    ).toBeNull()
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

describe('lados direito/esquerdo', () => {
  it('formulário tem os lados e não os tipos legados sem lado', () => {
    const formTypes = FORM_MEASUREMENT_TYPES.map((meta) => meta.type)
    expect(formTypes).toContain('arm_right')
    expect(formTypes).toContain('arm_left')
    expect(formTypes).toContain('thigh_right')
    expect(formTypes).toContain('calf_left')
    expect(formTypes).not.toContain('arm')
    expect(formTypes).not.toContain('thigh')
    expect(formTypes).not.toContain('calf')
  })

  it('rótulos dos lados e do legado', () => {
    expect(measurementMeta('arm_right').label).toBe('Braço direito')
    expect(measurementMeta('calf_left').label).toBe('Panturrilha esquerda')
    expect(measurementMeta('arm').label).toBe('Braço (sem lado)')
    expect(measurementMeta('arm').legacy).toBe(true)
  })

  it('grupo do membro reúne direito, esquerdo e sem lado', () => {
    const group = metricGroup('arm')
    expect(group.sided).toBe(true)
    expect(group.series.map((item) => item.type)).toEqual([
      'arm_right',
      'arm_left',
      'arm',
    ])
  })

  it('diferença entre lados usa o registro mais recente de cada um', () => {
    const measurements = [
      measurement({
        localDate: '2026-12-10',
        type: 'arm_right',
        value: 31,
        unit: 'cm',
      }),
      measurement({
        localDate: '2026-12-17',
        type: 'arm_right',
        value: 32,
        unit: 'cm',
      }),
      measurement({
        localDate: '2026-12-17',
        type: 'arm_left',
        value: 31.5,
        unit: 'cm',
      }),
      measurement({
        localDate: '2026-12-01',
        type: 'arm',
        value: 30,
        unit: 'cm',
      }),
    ]
    const sides = sideDifference(measurements, metricGroup('arm'))
    expect(sides.right?.value).toBe(32)
    expect(sides.left?.value).toBe(31.5)
    expect(sides.difference).toBe(0.5)
  })

  it('um lado só: diferença fica null', () => {
    const sides = sideDifference(
      [
        measurement({
          localDate: '2026-12-17',
          type: 'thigh_left',
          value: 54,
          unit: 'cm',
        }),
      ],
      metricGroup('thigh'),
    )
    expect(sides.right).toBeNull()
    expect(sides.left?.value).toBe(54)
    expect(sides.difference).toBeNull()
  })

  it('mergeChartSeries une as datas dos dois lados', () => {
    const rows = mergeChartSeries([
      {
        label: 'Direito',
        points: [
          { localDate: '2026-12-10', value: 31 },
          { localDate: '2026-12-17', value: 32 },
        ],
      },
      { label: 'Esquerdo', points: [{ localDate: '2026-12-17', value: 31.5 }] },
    ])
    expect(rows).toEqual([
      { localDate: '2026-12-10', values: [31, null] },
      { localDate: '2026-12-17', values: [32, 31.5] },
    ])
  })

  it('histórico ordena direito, esquerdo e sem lado no mesmo dia', () => {
    const groups = groupMeasurementsByDate([
      measurement({
        localDate: '2026-12-17',
        type: 'arm',
        value: 30,
        unit: 'cm',
      }),
      measurement({
        localDate: '2026-12-17',
        type: 'arm_left',
        value: 31.5,
        unit: 'cm',
      }),
      measurement({
        localDate: '2026-12-17',
        type: 'arm_right',
        value: 32,
        unit: 'cm',
      }),
    ])
    expect(groups[0].measurements.map((item) => item.type)).toEqual([
      'arm_right',
      'arm_left',
      'arm',
    ])
  })
})
