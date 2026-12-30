// Lote 261 — reglas puras de la política de confirmación del envío: el modo, cómo quedó confirmada la orden y el aviso de la política para la red preferida.
import { describe, expect, it } from 'vitest'
import { normalizeSubmitMode, submittedWithAuthOf, trustedNetworkNotice } from './submitAuthRules'

describe('normalizeSubmitMode', () => {
  it('los tres modos tal cual (sin importar mayúsculas); vacío o desconocido = ALWAYS, como el servidor', () => {
    expect(['ALWAYS', 'window', ' Trusted_Network '].map(normalizeSubmitMode)).toEqual(['ALWAYS', 'WINDOW', 'TRUSTED_NETWORK'])
    expect([null, undefined, '', 'PIN'].map(normalizeSubmitMode)).toEqual(['ALWAYS', 'ALWAYS', 'ALWAYS', 'ALWAYS'])
  })
})

describe('submittedWithAuthOf', () => {
  it('PASSWORD, BIOMETRIC, SESSION y DEVICE_KEY (la firma del teléfono); sin dato o desconocido no se pinta', () => {
    expect(['PASSWORD', 'biometric', 'SESSION', ' device_key '].map(submittedWithAuthOf)).toEqual(['PASSWORD', 'BIOMETRIC', 'SESSION', 'DEVICE_KEY'])
    expect([null, undefined, '', 'PIN'].map(submittedWithAuthOf)).toEqual([null, null, null, null])
  })
})

describe('trustedNetworkNotice', () => {
  it('solo con TRUSTED_NETWORK: función apagada en el servidor y/o sin IPs preferidas activas (null = no se sabe, sin aviso)', () => {
    expect(trustedNetworkNotice('ALWAYS', false, 0)).toEqual({ featureOff: false, noNetworks: false })
    expect(trustedNetworkNotice('WINDOW', false, 0)).toEqual({ featureOff: false, noNetworks: false })
    expect(trustedNetworkNotice('TRUSTED_NETWORK', false, 2)).toEqual({ featureOff: true, noNetworks: false })
    expect(trustedNetworkNotice('TRUSTED_NETWORK', true, 0)).toEqual({ featureOff: false, noNetworks: true })
    expect(trustedNetworkNotice('TRUSTED_NETWORK', undefined, null)).toEqual({ featureOff: false, noNetworks: false })
    expect(trustedNetworkNotice('TRUSTED_NETWORK', false, 0)).toEqual({ featureOff: true, noNetworks: true })
  })
})
