import { describe, expect, it } from 'vitest'
import {
  addressLine,
  buildCreateRequest,
  buildNumberingRequest,
  buildPointRequest,
  buildProfileRequest,
  createClientSchema,
  effectivePattern,
  emptyCreateValues,
  isValidEmail,
  localPreview,
  numberingValuesOf,
  patternIssue,
  profileValuesOf,
  resolvePattern,
  sortContactPoints,
  sortContacts,
  type ClientContact,
  type ClientDetail,
  type ContactPoint,
} from './clientRules'

const messages = {
  nameRequired: 'nombre',
  nameMax: 'nombreMax',
  codeMax: 'codigoMax',
  legalNameMax: 'razonMax',
  taxIdMax: 'fiscalMax',
  creditLimitNumber: 'numero',
  creditLimitMin: 'negativo',
  startRequired: 'inicio',
  titleMax: 'tituloMax',
}

describe('patrones de numeración (espejo de NumberFormat)', () => {
  it('valida como el servidor', () => {
    expect(patternIssue('AX-#####')).toBeNull()
    expect(patternIssue('@@-###/2026_A.1')).toBeNull()
    expect(patternIssue('')).toEqual({ code: 'required' })
    expect(patternIssue('   ')).toEqual({ code: 'required' })
    expect(patternIssue(null)).toEqual({ code: 'required' })
    expect(patternIssue('#'.repeat(41))).toEqual({ code: 'tooLong' })
    expect(patternIssue('#'.repeat(40))).toBeNull()
    expect(patternIssue('AX-')).toEqual({ code: 'noDigit' })
    expect(patternIssue('AX #')).toEqual({ code: 'badChar', ch: ' ' })
    expect(patternIssue('ÁX-#')).toEqual({ code: 'badChar', ch: 'Á' })
    // Lote 252: las llaves de los comodines pasan; qué comodín vale lo juzga el servidor (mensaje exacto)
    expect(patternIssue('AX-{yyyy}-{consignee}-###')).toBeNull()
    expect(patternIssue('AX-{client}-###')).toBeNull()
  })

  it('resuelve el consecutivo: relleno con ceros, sobrantes antes del primer #, @ = letra', () => {
    expect(resolvePattern('AX-#####', 1)).toBe('AX-00001')
    expect(resolvePattern('AX-#####', 12345)).toBe('AX-12345')
    expect(resolvePattern('AX-##', 12345)).toBe('AX-12345')
    expect(resolvePattern('@@-###', 7)).toBe('AA-007')
    expect(resolvePattern('#-#', 123)).toBe('12-3')
  })

  it('patrón vacío = el de la compañía (fábrica: ORD- y FCL- para la factura del cliente)', () => {
    expect(effectivePattern('order', '')).toBe('ORD-#####')
    expect(effectivePattern('invoice', null)).toBe('FCL-#####')
    expect(effectivePattern('invoice', null, 'FX-{yyyy}-###')).toBe('FX-{yyyy}-###')
    expect(effectivePattern('package', ' PX-## ')).toBe('PX-##')
    expect(localPreview('order', '')).toBe('ORD-00001')
    expect(localPreview('order', 'AX-####')).toBe('AX-0001')
    expect(localPreview('order', 'AX-')).toBeNull()
    expect(localPreview('order', 'AX-{yyyy}-###')).toBeNull()   // con comodines lo dibuja el servidor
  })

  it('arma el request de numeración: «Teikem asigna» = clientAssigns* false; vacío se manda como ""', () => {
    const detail = {
      numberSettings: { clientAssignsOrderNumber: true, clientAssignsInvoiceNumber: false, orderNumberFormat: 'AX-#####', invoiceNumberFormat: null, packageNumberFormat: null },
    } as ClientDetail
    const values = numberingValuesOf(detail)
    expect(values).toMatchObject({ orderAssigner: 'client', invoiceAssigner: 'teikem', orderNumberFormat: 'AX-#####', invoiceNumberFormat: '' })
    expect(buildNumberingRequest({ ...values, orderAssigner: 'teikem', invoiceAssigner: 'client', packageNumberFormat: ' PQ-### ' })).toEqual({
      clientAssignsOrderNumber: false,
      clientAssignsInvoiceNumber: true,
      orderNumberFormat: 'AX-#####',
      invoiceNumberFormat: '',
      packageNumberFormat: 'PQ-###',
    })
  })
})

describe('alta de cliente', () => {
  const ok = { ...emptyCreateValues('2026-10-10'), name: ' Acme ' }

  it('valores iniciales: contrato inicial encendido, desde hoy, «Contrato marco»', () => {
    expect(emptyCreateValues('2026-10-10')).toMatchObject({ createContract: true, contract: { startDate: '2026-10-10', title: 'Contrato marco' } })
  })

  it('valida nombre, longitudes, límite de crédito y fecha del contrato', () => {
    const schema = createClientSchema(messages)
    expect(schema.safeParse(ok).success).toBe(true)
    const bad = schema.safeParse({ ...ok, name: ' ', code: 'x'.repeat(31), creditLimit: -1 })
    expect(bad.success).toBe(false)
    const msgs = (bad.error?.issues ?? []).map((i) => i.message)
    expect(msgs).toEqual(expect.arrayContaining(['nombre', 'codigoMax', 'negativo']))
    const noDate = schema.safeParse({ ...ok, contract: { startDate: '', title: '' } })
    expect(noDate.error?.issues.map((i) => i.path.join('.'))).toContain('contract.startDate')
    // sin contrato no se exige la fecha
    expect(schema.safeParse({ ...ok, createContract: false, contract: { startDate: '', title: '' } }).success).toBe(true)
  })

  it('arma el request: vacíos como null y contrato solo si está encendido', () => {
    expect(buildCreateRequest({ ...ok, code: ' ', paymentTerm: 'NET30', creditLimit: 500 })).toEqual({
      name: 'Acme',
      code: null,
      legalName: null,
      taxId: null,
      paymentTerm: 'NET30',
      currency: null,
      creditLimit: 500,
      contract: { startDate: '2026-10-10', title: 'Contrato marco' },
    })
    const none = buildCreateRequest({ ...ok, createContract: false, contract: { startDate: '2026-10-10', title: '' } })
    expect(none.contract).toBeUndefined()
    expect(buildCreateRequest({ ...ok, contract: { startDate: '2026-10-10', title: '  ' } }).contract?.title).toBeNull()
  })
})

describe('perfil', () => {
  const detail = {
    legalName: 'Acme LLC',
    taxId: '66-123',
    creditLimit: 100,
    paymentTerm: 'NET30',
    currency: 'USD',
  } as ClientDetail

  it('PATCH del perfil fiscal: textos tal cual (vacío borra) y ya no manda el punto de recogido (vive en «Direcciones»)', () => {
    const original = profileValuesOf(detail)
    const same = buildProfileRequest(original, original, 'AAA=')
    expect(same).toEqual({ legalName: 'Acme LLC', taxId: '66-123', creditLimit: 100, paymentTerm: 'NET30', currency: 'USD', rowVersion: 'AAA=' })
    const cleared = buildProfileRequest({ ...original, legalName: '' }, original, 'AAA=')
    expect(cleared.legalName).toBe('')
    expect(cleared.clearDefaultPickup).toBeUndefined()
    expect(cleared.defaultPickupLocationPublicId).toBeUndefined()
  })

  it('Lote 48: «Imprimir los labels automáticamente» se lee de la ficha, va antes que la factura y solo viaja si cambió', () => {
    const original = profileValuesOf(detail)
    expect(original.autoPrintLabels).toBe(false)
    expect(profileValuesOf({ ...detail, autoPrintLabels: true } as ClientDetail).autoPrintLabels).toBe(true)
    expect(buildProfileRequest(original, original, 'AAA=').autoPrintLabels).toBeUndefined()
    const on = buildProfileRequest({ ...original, autoPrintLabels: true }, original, 'AAA=')
    expect(on.autoPrintLabels).toBe(true)
    expect(on.autoPrintInvoice).toBeUndefined() // una bandera no arrastra a la otra
  })

  it('Lote 43: «Imprimir la factura automáticamente» se lee de la ficha y solo viaja si cambió', () => {
    const original = profileValuesOf(detail)
    expect(original.autoPrintInvoice).toBe(false)
    expect(profileValuesOf({ ...detail, autoPrintInvoice: true } as ClientDetail).autoPrintInvoice).toBe(true)
    expect(buildProfileRequest(original, original, 'AAA=').autoPrintInvoice).toBeUndefined()
    expect(buildProfileRequest({ ...original, autoPrintInvoice: true }, original, 'AAA=').autoPrintInvoice).toBe(true)
  })

  it('dirección en una línea sin partes vacías', () => {
    expect(addressLine(null)).toBe('')
    expect(addressLine({ line1: 'Calle 1', city: 'San Juan', state: 'PR', postalCode: '00901', countryLabel: 'Puerto Rico' } as never)).toBe('Calle 1 · San Juan, PR 00901 · Puerto Rico')
  })
})

describe('contactos', () => {
  it('ordena las personas: activas, principal primero, luego por nombre', () => {
    const people = [
      { id: 1, fullName: 'Zoe', isPrimary: false, isActive: true },
      { id: 2, fullName: 'Ana', isPrimary: false, isActive: true },
      { id: 3, fullName: 'Mía', isPrimary: true, isActive: true },
      { id: 4, fullName: 'Beto', isPrimary: true, isActive: false },
    ] as ClientContact[]
    expect(sortContacts(people).map((p) => p.id)).toEqual([3, 2, 1, 4])
  })

  it('teléfonos antes que correos, solo activos, principal primero', () => {
    const points = [
      { id: 1, contactType: 'EMAIL', isPrimary: true, isActive: true },
      { id: 2, contactType: 'PHONE', isPrimary: false, isActive: true },
      { id: 3, contactType: 'PHONE', isPrimary: true, isActive: true },
      { id: 4, contactType: 'PHONE', isPrimary: false, isActive: false },
    ] as ContactPoint[]
    expect(sortContactPoints(points).map((p) => p.id)).toEqual([3, 2, 1])
  })

  it('teléfono se guarda con dígitos, correo en minúsculas', () => {
    const digits = (s: string) => s.replace(/\D/g, '')
    const base = { contactType: 'PHONE', value: '(787) 555-1234', extension: ' 12 ', label: '', isPrimary: true }
    expect(buildPointRequest(base, digits)).toEqual({ contactType: 'PHONE', value: '7875551234', countryCallingCode: null, extension: '12', label: null, isPrimary: true })
    // con prefijo: va en su campo, solo dígitos («+593» → "593")
    expect(buildPointRequest({ ...base, countryCallingCode: '+593' }, digits)).toMatchObject({ value: '7875551234', countryCallingCode: '593' })
    expect(buildPointRequest({ ...base, contactType: 'EMAIL', value: ' Ventas@ACME.com ' }, digits).value).toBe('ventas@acme.com')
  })

  it('correo: simple, con punto en el dominio', () => {
    expect(isValidEmail('a@b.co')).toBe(true)
    expect(isValidEmail('a@b')).toBe(false)
    expect(isValidEmail('a b@c.d')).toBe(false)
  })
})
