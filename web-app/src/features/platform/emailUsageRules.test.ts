import { describe, expect, it } from 'vitest'
import { barWidth, CONFIG_ACCOUNT, isValidAccountKey, isValidBrevoVariable, knownAccounts, thisMonthUtc, usageTone } from './emailUsageRules'

describe('emailUsageRules', () => {
  it('acepta solo nombres Brevo__ con letras, números y guion bajo (hasta 60)', () => {
    for (const ok of ['Brevo__ApiKey', 'Brevo__ApiKey_Compania2', 'Brevo__' + 'A'.repeat(60)]) expect(isValidBrevoVariable(ok)).toBe(true)
    for (const bad of ['Brevo__', 'ConnectionStrings__Default', 'PATH', 'Brevo__../x', 'Brevo__Api Key', 'brevo__x', 'Brevo__ApiKey\n', 'Brevo__' + 'A'.repeat(61), ''])
      expect(isValidBrevoVariable(bad)).toBe(false)
    expect(isValidAccountKey(CONFIG_ACCOUNT)).toBe(true)
    expect(isValidAccountKey('Brevo:Otra')).toBe(false)
  })

  it('pinta verde, ámbar al 80 % y rojo al 100 %, neutro apagado', () => {
    expect([usageTone(0), usageTone(79.9), usageTone(80), usageTone(99), usageTone(100), usageTone(150), usageTone(150, false)]).toEqual([
      'deliv', 'deliv', 'warn', 'warn', 'fail', 'fail', 'neutral',
    ])
  })

  it('el rango por omisión es el mes completo en UTC (como «Este mes»)', () => {
    expect(thisMonthUtc(new Date('2026-12-18T04:30:00Z'))).toEqual({ from: '2026-12-01', to: '2026-12-31' })
    expect(thisMonthUtc(new Date('2028-02-10T12:00:00Z'))).toEqual({ from: '2028-02-01', to: '2028-02-29' })
  })

  it('la barra no pasa de 100 ni baja de 0', () => {
    expect([barWidth(-5), barWidth(0), barWidth(42.5), barWidth(100), barWidth(433), barWidth(Number.NaN)]).toEqual([0, 0, 42.5, 100, 100, 0])
  })

  it('las cuentas conocidas van sin repetir y Brevo:ApiKey primero', () => {
    const accounts = {
      globalVariable: 'Brevo__ApiKey',
      fallbackAccount: CONFIG_ACCOUNT,
      tenants: [
        { tenantPublicId: 'a', tenantName: 'A', tenantIsActive: true, variable: 'Brevo__ApiKey_B', effectiveAccount: 'Brevo__ApiKey_B' },
        { tenantPublicId: 'b', tenantName: 'B', tenantIsActive: true, variable: null, effectiveAccount: 'Brevo__ApiKey' },
        { tenantPublicId: 'c', tenantName: 'C', tenantIsActive: true, variable: 'Brevo__ApiKey', effectiveAccount: 'Brevo__ApiKey' },
      ],
    }
    expect(knownAccounts(accounts)).toEqual([CONFIG_ACCOUNT, 'Brevo__ApiKey', 'Brevo__ApiKey_B'])
    expect(knownAccounts(undefined)).toEqual([CONFIG_ACCOUNT])
  })
})
