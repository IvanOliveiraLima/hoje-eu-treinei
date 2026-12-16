import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  REST_DONE_VIBRATION,
  isRestSoundEnabled,
  setRestSoundEnabled,
  vibrateWithResult,
} from './rest-alerts'

afterEach(() => {
  vi.restoreAllMocks()
  // @ts-expect-error limpando o stub entre testes
  delete navigator.vibrate
})

describe('vibrateWithResult', () => {
  it('reporta não suportado quando navigator.vibrate não existe (iOS)', () => {
    expect(vibrateWithResult(REST_DONE_VIBRATION)).toEqual({
      supported: false,
      accepted: null,
    })
  })

  it('devolve o retorno da chamada para o diagnóstico', () => {
    const vibrate = vi.fn(() => false)
    Object.defineProperty(navigator, 'vibrate', {
      value: vibrate,
      configurable: true,
    })
    expect(vibrateWithResult(REST_DONE_VIBRATION)).toEqual({
      supported: true,
      accepted: false,
    })
    expect(vibrate).toHaveBeenCalledWith(REST_DONE_VIBRATION)
  })
})

describe('preferência de som do descanso', () => {
  it('persiste liga/desliga no localStorage', () => {
    setRestSoundEnabled(false)
    expect(isRestSoundEnabled()).toBe(false)
    expect(window.localStorage.getItem('hoje-eu-treinei:rest-sound')).toBe(
      'off',
    )
    setRestSoundEnabled(true)
    expect(isRestSoundEnabled()).toBe(true)
    expect(window.localStorage.getItem('hoje-eu-treinei:rest-sound')).toBe('on')
  })
})
