// Lote 260 — reglas puras de la forma de pago frente a la del perfil del cliente: qué se muestra según el permiso y las opciones del catálogo, solo lectura con una
// sola opción, la forma ya guardada que no se revisa, cuándo hace falta el motivo y cuándo se limpia, y los errores del servidor por campo.
import { describe, expect, it } from 'vitest'
import {
  isLooserChoice,
  isShownMethod,
  isShownTerm,
  keepPaymentNote,
  methodChoices,
  needsPaymentNote,
  optionText,
  PAYMENT_NOTE_MAX,
  paymentNoteForRequest,
  paymentNoteIssue,
  paymentPolicy,
  paymentServerErrors,
  samePayment,
  termChoices,
  type PaymentCatalogInput,
} from './paymentChoice'
import { net30Catalog } from './paymentTestApi'

const opt = (method: string, methodLabel: string, term: string | null, termLabel: string | null, isLooser = false, isPrefill = false) => ({ method, methodLabel, term, termLabel, isLooser, isPrefill })
const net30 = (canLoosen: boolean): PaymentCatalogInput => net30Catalog(canLoosen)

describe('paymentPolicy — qué se muestra', () => {
  it('sin cliente o sin opciones en el catálogo no hay regla (la pantalla se comporta como siempre)', () => {
    expect(paymentPolicy(undefined)).toBeNull()
    expect(paymentPolicy(null)).toBeNull()
    expect(paymentPolicy({ clientPublicId: 'c-1' })).toBeNull()
    expect(paymentPolicy({ clientPublicId: 'c-1', paymentOptions: [], allowedPaymentOptions: [] })).toBeNull()
  })

  it('sin el permiso: solo la lista corta del cliente NET30 (cheque, efectivo, ACH y crédito 15/20/30), nada de 45/60/representante/consignación', () => {
    const p = paymentPolicy(net30(false))!
    expect(p.canLoosen).toBe(false)
    expect(p.readOnly).toBe(false)
    expect(p.clientTermLabel).toBe('Neto 30')
    expect(methodChoices(p).map((m) => m.code)).toEqual(['COD_CHECK', 'COD_CASH', 'COD_ACH', 'CREDIT'])
    expect(termChoices(p, 'CREDIT').map((t) => t.code)).toEqual(['NET15', 'NET20', 'NET30'])
    expect(termChoices(p, 'CREDIT').some((t) => t.isLooser)).toBe(false)
    expect(p.options.find((o) => o.isPrefill)).toMatchObject({ method: 'CREDIT', term: 'NET30' })
  })

  it('con el permiso: todas, y las más flexibles marcadas (una forma solo si todas sus opciones lo son)', () => {
    const p = paymentPolicy(net30(true))!
    expect(p.canLoosen).toBe(true)
    expect(methodChoices(p)).toEqual([
      { code: 'COD_CHECK', label: 'Contra entrega con cheque', isLooser: false, isStored: false },
      { code: 'COD_CASH', label: 'Contra entrega en efectivo', isLooser: false, isStored: false },
      { code: 'COD_ACH', label: 'Contra entrega por ACH', isLooser: false, isStored: false },
      { code: 'CREDIT', label: 'Crédito', isLooser: false, isStored: false },
      { code: 'CONSIGNMENT', label: 'Consignación', isLooser: true, isStored: false },
    ])
    expect(termChoices(p, 'CREDIT').filter((t) => t.isLooser).map((t) => t.code)).toEqual(['NET45', 'NET60', 'PK_BY_REP'])
  })

  it('si el servidor no manda la lista corta, se saca de la completa (las que no aflojan)', () => {
    const p = paymentPolicy({ ...net30(false), allowedPaymentOptions: null })!
    expect(termChoices(p, 'CREDIT').map((t) => t.code)).toEqual(['NET15', 'NET20', 'NET30'])
  })

  it('una sola opción sin el permiso = solo lectura con su texto; con el permiso nunca es de solo lectura', () => {
    const one = { clientPaymentTerm: 'CASH', clientPaymentTermLabel: 'Efectivo', paymentOptions: [opt('COD_CASH', 'Contra entrega en efectivo', null, null, false, true), opt('CREDIT', 'Crédito', 'NET30', 'Neto 30', true)], canLoosenPayment: false }
    const p = paymentPolicy(one)!
    expect(p.readOnly).toBe(true)
    expect(optionText(p.options[0])).toBe('Contra entrega en efectivo')
    expect(paymentPolicy({ ...one, canLoosenPayment: true })!.readOnly).toBe(false)
    expect(optionText(p.options[0])).not.toContain('·')
    expect(optionText({ method: 'CREDIT', methodLabel: 'Crédito', term: 'NET30', termLabel: 'Neto 30', isLooser: false, isPrefill: false })).toBe('Crédito · Neto 30')
  })

  it('la forma ya guardada en la orden se sigue viendo aunque no esté en la lista corta (y sin repetirse si ya está)', () => {
    const p = paymentPolicy(net30(false), { method: 'CREDIT', term: 'NET60' })!
    const stored = termChoices(p, 'CREDIT').find((t) => t.code === 'NET60')
    expect(stored).toMatchObject({ label: 'Neto 60', isLooser: true, isStored: true })
    expect(paymentPolicy(net30(false), { method: 'CREDIT', term: 'NET30' })!.options).toHaveLength(6)
    // una forma que el catálogo ya no tiene: con las etiquetas de la orden
    const gone = paymentPolicy(net30(false), { method: 'CREDIT', term: 'NET90', methodLabel: 'Crédito', termLabel: 'Neto 90' })!
    expect(termChoices(gone, 'CREDIT').at(-1)).toMatchObject({ code: 'NET90', label: 'Neto 90', isStored: true })
    // sin forma guardada no se agrega nada
    expect(paymentPolicy(net30(false), { method: '', term: '' })!.options).toHaveLength(6)
  })

  it('el cliente sin término: la etiqueta queda en null (la pantalla dice «sin término de pago»)', () => {
    expect(paymentPolicy({ ...net30(false), clientPaymentTerm: null, clientPaymentTermLabel: null })!.clientTermLabel).toBeNull()
  })

  it('isShownMethod / isShownTerm: lo vacío siempre se muestra; un valor fuera de la lista no', () => {
    const p = paymentPolicy(net30(false))!
    expect(isShownMethod(p, '')).toBe(true)
    expect(isShownMethod(p, 'CREDIT')).toBe(true)
    expect(isShownMethod(p, 'CONSIGNMENT')).toBe(false)
    expect(isShownTerm(p, 'CREDIT', 'NET30')).toBe(true)
    expect(isShownTerm(p, 'CREDIT', 'NET45')).toBe(false)
    expect(isShownTerm(p, 'CREDIT', '')).toBe(true)
  })
})

describe('el motivo de una forma más flexible', () => {
  it('hace falta solo con una forma más flexible que la del cliente y distinta de la guardada', () => {
    const p = paymentPolicy(net30(true))
    expect(isLooserChoice(p, 'CREDIT', 'NET45')).toBe(true)
    expect(needsPaymentNote(p, 'CREDIT', 'NET45')).toBe(true)
    expect(needsPaymentNote(p, 'CONSIGNMENT', '')).toBe(true)
    expect(needsPaymentNote(p, 'credit', 'net60')).toBe(true)
    expect(needsPaymentNote(p, 'CREDIT', 'NET30')).toBe(false)
    expect(needsPaymentNote(p, 'CREDIT', 'NET15')).toBe(false)
    expect(needsPaymentNote(p, 'COD_CASH', '')).toBe(false)
    expect(needsPaymentNote(p, 'CREDIT', '')).toBe(false)
    expect(needsPaymentNote(p, '', '')).toBe(false)
    // la que ya tiene la orden no se vuelve a revisar
    expect(needsPaymentNote(p, 'CREDIT', 'NET45', { method: 'CREDIT', term: 'NET45' })).toBe(false)
    expect(needsPaymentNote(p, 'CREDIT', 'NET60', { method: 'CREDIT', term: 'NET45' })).toBe(true)
    // sin regla, nunca
    expect(needsPaymentNote(null, 'CREDIT', 'NET60')).toBe(false)
  })

  it('al volver a una forma permitida el motivo se limpia; si sigue haciendo falta se conserva', () => {
    expect(keepPaymentNote('Cliente de 10 años', false)).toBe('')
    expect(keepPaymentNote('Cliente de 10 años', true)).toBe('Cliente de 10 años')
  })

  it('obligatorio (vacío o solo espacios) y hasta 300 caracteres', () => {
    expect(PAYMENT_NOTE_MAX).toBe(300)
    expect(paymentNoteIssue('', true)).toBe('paymentNoteRequired')
    expect(paymentNoteIssue('   ', true)).toBe('paymentNoteRequired')
    expect(paymentNoteIssue('', false)).toBeNull()
    expect(paymentNoteIssue('x'.repeat(300), true)).toBeNull()
    expect(paymentNoteIssue(` ${'x'.repeat(300)} `, true)).toBeNull()
    expect(paymentNoteIssue('x'.repeat(301), true)).toBe('paymentNoteMax')
  })

  it('viaja recortado y solo cuando hace falta', () => {
    expect(paymentNoteForRequest('  Paga siempre  ', true)).toBe('Paga siempre')
    expect(paymentNoteForRequest('Paga siempre', false)).toBeUndefined()
    expect(paymentNoteForRequest('   ', true)).toBeUndefined()
  })

  it('samePayment no distingue mayúsculas ni espacios y trata vacío como nada', () => {
    expect(samePayment('credit', ' net30 ', 'CREDIT', 'NET30')).toBe(true)
    expect(samePayment('COD_CASH', null, 'COD_CASH', '')).toBe(true)
    expect(samePayment('COD_CASH', '', 'COD_CHECK', '')).toBe(false)
  })
})

describe('paymentServerErrors — los mensajes del servidor tal cual', () => {
  it('saca la explicación del 403 (paymentMethod) y el 400 del motivo (paymentChangeNote), también con el prefijo terms.', () => {
    expect(paymentServerErrors({ paymentMethod: ['La forma de pago Crédito (45 días) es más flexible que la del cliente (30 días): …'] })).toEqual({
      paymentMethod: 'La forma de pago Crédito (45 días) es más flexible que la del cliente (30 días): …',
    })
    expect(paymentServerErrors({ paymentChangeNote: ['Indique el motivo de la forma de pago más flexible que la del cliente.'] })).toEqual({
      paymentChangeNote: 'Indique el motivo de la forma de pago más flexible que la del cliente.',
    })
    expect(paymentServerErrors({ 'terms.PaymentChangeNote': ['El motivo de la forma de pago puede tener hasta 300 caracteres.'] })).toEqual({
      paymentChangeNote: 'El motivo de la forma de pago puede tener hasta 300 caracteres.',
    })
    expect(paymentServerErrors({ notes: ['otra cosa'] })).toEqual({})
    expect(paymentServerErrors(undefined)).toEqual({})
  })
})
