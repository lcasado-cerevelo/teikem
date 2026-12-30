import { describe, expect, it } from 'vitest'
import { captureError, isPartialReason, periodEditable, periodError, showsTaxReason, taxScopeBody, type CaptureDraft, type PeriodDraft } from './taxRules'

const capture: CaptureDraft = { clientPublicId: 'c1', existingDocument: false, type: 'IVU_EXEMPTION_STATE', hasFile: true, number: '77', from: '2026-01-01', to: '2026-12-31', scope: 'COMPONENTS', components: ['STATE'] }

describe('captura única de la exención', () => {
  it('pide cliente, componentes, tipo, archivo, número y fechas', () => {
    expect(captureError({ ...capture, clientPublicId: null })).toBe('client')
    expect(captureError({ ...capture, components: [] })).toBe('components')
    expect(captureError({ ...capture, type: '' })).toBe('type')
    expect(captureError({ ...capture, hasFile: false })).toBe('file')
    expect(captureError({ ...capture, number: ' ' })).toBe('number')
    expect(captureError({ ...capture, from: '' })).toBe('from')
    expect(captureError({ ...capture, to: '' })).toBe('to')
    expect(captureError({ ...capture, to: '2025-01-01' })).toBe('dates')
    expect(captureError(capture)).toBeNull()
  })
  it('con un documento ya subido solo importan el cliente y el alcance', () => {
    expect(captureError({ ...capture, existingDocument: true, type: '', hasFile: false, number: '', from: '', to: '' })).toBeNull()
  })
})

describe('período por temporada', () => {
  const period: PeriodDraft = { name: 'Huracán', reason: 'Orden 2026-12', from: '2026-09-01', to: '2026-09-30', taxScope: 'ALL', components: [], scope: 'SELECTED', productPublicIds: ['p1'], categoryIds: [] }
  it('revisa nombre, motivo, fechas y selección', () => {
    expect(periodError({ ...period, name: '' })).toBe('name')
    expect(periodError({ ...period, reason: '' })).toBe('reason')
    expect(periodError({ ...period, to: '2026-08-01' })).toBe('dates')
    expect(periodError({ ...period, productPublicIds: [] })).toBe('selection')
    expect(periodError({ ...period, scope: 'ALL', productPublicIds: [] })).toBeNull()
    expect(periodError(period)).toBeNull()
  })
  it('qué se exime: con «solo estos componentes» hace falta al menos uno, y con «todo el IVU» no se mandan', () => {
    expect(periodError({ ...period, taxScope: 'COMPONENTS' })).toBe('components')
    expect(periodError({ ...period, taxScope: 'COMPONENTS', components: ['STATE'] })).toBeNull()
    expect(taxScopeBody({ taxScope: 'COMPONENTS', components: ['STATE', 'CITY'] })).toEqual({ taxScope: 'COMPONENTS', componentCodes: ['CITY', 'STATE'] })
    expect(taxScopeBody({ taxScope: 'ALL', components: ['STATE'] })).toEqual({ taxScope: 'ALL', componentCodes: [] })
  })
  it('motivos: cuáles cobran una parte y cuáles se etiquetan en el renglón', () => {
    expect(['TAXABLE', 'EXEMPT_CLIENT_PARTIAL', 'EXEMPT_PRODUCT_PERIOD', 'EXEMPT_PRODUCT_PERIOD_PARTIAL', null].map(isPartialReason)).toEqual([false, true, false, true, false])
    expect(['TAXABLE', 'EXEMPT_CLIENT_PARTIAL', 'EXEMPT_PRODUCT_PERIOD', 'EXEMPT_PRODUCT_PERIOD_PARTIAL', null].map(showsTaxReason)).toEqual([false, true, true, true, false])
  })
  it('lo editable depende del estado', () => {
    expect(periodEditable('SCHEDULED')).toBe('ALL')
    expect(periodEditable('ACTIVE')).toBe('END_DATE')
    expect(periodEditable('ENDED')).toBe('NONE')
    expect(periodEditable('INACTIVE')).toBe('NONE')
  })
})
