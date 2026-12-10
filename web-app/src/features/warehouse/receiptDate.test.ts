// Lote 269 — vectores de tests/Teikem.Tests/ReceiptDateRulesTests.cs (mismo orden de reglas y mismos mensajes, en es y en el inglés del servidor
// src/Teikem.Infrastructure/Localization/en/fecha-del-documento.json).
import { describe, expect, it } from 'vitest'
import { translate } from '../../kernel/i18n'
import {
  backdateDaysError,
  backdateDaysOf,
  documentDateOf,
  earliestAllowed,
  expectedBeforeOrder,
  isBackdatedReceipt,
  minReceiptDate,
  orderDateIsFuture,
  purchaseOrderDatesPatch,
  receiptDateForCreate,
  receiptDateIssue,
  receiptDateIssueMessage,
  receiptDateLocked,
  receiptDatePatch,
  shiftIsoDay,
  showRecordedAt,
} from './receiptDate'

const TODAY = '2026-12-10'
const day = (n: number) => shiftIsoDay(TODAY, n)
const msg = (lang: 'es' | 'en', issue: NonNullable<ReturnType<typeof receiptDateIssue>>) => {
  const m = receiptDateIssueMessage(issue)
  return translate(lang, m.key, m.params)
}
// día local de un instante del API en Puerto Rico (UTC−4) para las pruebas de la ficha
const prDay = (v: unknown) => (typeof v === 'string' ? (v.length === 10 ? v : new Date(new Date(`${v}Z`).getTime() - 4 * 3600_000).toISOString().slice(0, 10)) : null)

describe('receiptDateIssue (ReceiptDateRules.Validate)', () => {
  it('futura → 400 con hoy en el mensaje', () => {
    const e = receiptDateIssue(day(1), TODAY, 7, true)
    expect(e).toMatchObject({ code: 'future', status: 400 })
    expect(msg('es', e!)).toBe('La fecha de recepción no puede ser posterior a hoy (2026-12-10).')
    expect(msg('en', e!)).toBe('The receipt date cannot be later than today (2026-12-10).')
  })

  it('más de 365 días → 400 aunque se tenga el permiso', () => {
    expect(receiptDateIssue(day(-365), TODAY, 7, true)).toBeNull()
    const e = receiptDateIssue(day(-366), TODAY, 7, true)
    expect(e).toEqual({ code: 'tooOld', status: 400 })
    expect(msg('es', e!)).toBe('La fecha de recepción no puede ser de hace más de 365 días.')
    expect(msg('en', e!)).toBe('The receipt date cannot be more than 365 days ago.')
  })

  it('antes del límite de la compañía → 422 sin el permiso y pasa con él', () => {
    expect(receiptDateIssue(day(-7), TODAY, 7, false)).toBeNull()
    const e = receiptDateIssue(day(-8), TODAY, 7, false)
    expect(e).toMatchObject({ code: 'beyondLimit', status: 422, days: 7, earliest: '2026-12-03' })
    expect(msg('es', e!)).toBe(
      'La compañía permite registrar recibos de hasta 7 días atrás (desde el 2026-12-03). Para una fecha anterior, pídaselo a quien tenga el permiso «Recibir con fecha anterior al límite».',
    )
    expect(msg('en', e!)).toBe(
      'The company allows recording receipts up to 7 days back (from 2026-12-03). For an earlier date, ask someone with the "Receive with a date before the limit" permission.',
    )
    expect(receiptDateIssue(day(-8), TODAY, 7, true)).toBeNull()
    // N = 0: solo hoy
    expect(receiptDateIssue(day(-1), TODAY, 0, false)?.status).toBe(422)
    expect(receiptDateIssue(TODAY, TODAY, 0, false)).toBeNull()
  })

  it('el límite se mide desde el día de captura y la futura sigue contra hoy', () => {
    expect(receiptDateIssue(day(-9), TODAY, 7, false, day(-2))).toBeNull()
    expect(receiptDateIssue(day(1), TODAY, 7, false, day(-2))?.status).toBe(400)
  })

  it('vacía = hoy (no hay problema)', () => {
    expect(receiptDateIssue('', TODAY, 0, false)).toBeNull()
    expect(receiptDateIssue(null, TODAY, 0, false)).toBeNull()
  })
})

describe('límites del calendario y ajuste', () => {
  it('primer día permitido', () => {
    expect(earliestAllowed(TODAY, 7)).toBe('2026-12-03')
    expect(earliestAllowed(TODAY, -3)).toBe(TODAY)
    expect(minReceiptDate(TODAY, 7, false)).toBe('2026-12-03')
    expect(minReceiptDate(TODAY, 7, true)).toBe('2025-12-10')
    expect(shiftIsoDay('2026-03-01', -1)).toBe('2026-02-28')
  })

  it('días del ajuste (BackdateDaysError: 0 a 365)', () => {
    expect(backdateDaysOf(undefined)).toBe(7)
    expect(backdateDaysOf(-2)).toBe(0)
    expect(backdateDaysError(0)).toBeNull()
    expect(backdateDaysError(365)).toBeNull()
    expect(backdateDaysError(-1)).toBe('range')
    expect(backdateDaysError(366)).toBe('range')
    expect(backdateDaysError(2.5)).toBe('range')
    expect(backdateDaysError(null)).toBe('range')
    expect(translate('es', 'docDate.settings.range')).toBe('Los días hacia atrás para registrar recibos deben estar entre 0 y 365.')
    expect(translate('en', 'docDate.settings.range')).toBe('The days back for recording receipts must be between 0 and 365.')
  })

  it('mensaje de las tandas (regla 5)', () => {
    expect(translate('es', 'docDate.receipt.errors.batchesFixed')).toBe('El recibo ya tiene tandas confirmadas: la fecha de recepción ya no se puede cambiar.')
    expect(translate('en', 'docDate.receipt.errors.batchesFixed')).toBe('The receipt already has confirmed batches: the receipt date can no longer be changed.')
    expect(receiptDateLocked(0)).toBe(false)
    expect(receiptDateLocked(2)).toBe(true)
  })
})

describe('lo que se manda', () => {
  it('alta: hoy no se manda (el día en que se confirme); otra fecha sí', () => {
    expect(receiptDateForCreate(TODAY, TODAY)).toBeNull()
    expect(receiptDateForCreate('', TODAY)).toBeNull()
    expect(receiptDateForCreate(day(-1), TODAY)).toBe(day(-1))
  })

  it('PATCH: solo lo que cambió; volver a hoy quita la fecha; con tandas nada', () => {
    expect(receiptDatePatch(TODAY, null, TODAY, false)).toEqual({})
    expect(receiptDatePatch(day(-1), null, TODAY, false)).toEqual({ receivedDate: day(-1) })
    expect(receiptDatePatch(day(-1), day(-1), TODAY, false)).toEqual({})
    expect(receiptDatePatch(day(-2), day(-1), TODAY, false)).toEqual({ receivedDate: day(-2) })
    expect(receiptDatePatch(TODAY, day(-1), TODAY, false)).toEqual({ clearReceivedDate: true })
    expect(receiptDatePatch('', day(-1), TODAY, false)).toEqual({ clearReceivedDate: true })
    expect(receiptDatePatch(day(-3), day(-1), TODAY, true)).toEqual({})
  })
})

describe('ficha y lista', () => {
  it('fecha del documento: la elegida o el día de la confirmación', () => {
    expect(documentDateOf({ receivedDate: '2026-12-09' }, prDay)).toBe('2026-12-09')
    expect(documentDateOf({ receivedAtUtc: '2026-12-10T03:59:59' }, prDay)).toBe('2026-12-09')
    expect(documentDateOf({ isOpen: true }, prDay)).toBeNull()
  })

  it('«Con fecha anterior» y «Registrado el»', () => {
    expect(isBackdatedReceipt({ isBackdated: true }, TODAY)).toBe(true)
    expect(isBackdatedReceipt({ isOpen: true, receivedDate: day(-1) }, TODAY)).toBe(true)
    expect(isBackdatedReceipt({ isOpen: true, receivedDate: TODAY }, TODAY)).toBe(false)
    expect(isBackdatedReceipt({ isOpen: false, receivedDate: day(-1), isBackdated: false }, TODAY)).toBe(false)
    expect(showRecordedAt({ receivedDate: '2026-12-09', receivedAtUtc: '2026-12-10T03:59:59', confirmedAtUtc: '2026-12-10T15:00:00', isBackdated: true }, prDay)).toBe(true)
    expect(showRecordedAt({ receivedDate: '2026-12-10', receivedAtUtc: '2026-12-10T15:00:00', confirmedAtUtc: '2026-12-10T15:00:00', isBackdated: false }, prDay)).toBe(false)
    expect(showRecordedAt({ receivedDate: '2026-12-09', isOpen: true }, prDay)).toBe(false)
  })
})

describe('orden de compra', () => {
  it('fecha futura y esperada antes de la orden', () => {
    expect(orderDateIsFuture(day(1), TODAY)).toBe(true)
    expect(orderDateIsFuture(TODAY, TODAY)).toBe(false)
    expect(expectedBeforeOrder(day(-2), day(-1))).toBe(true)
    expect(expectedBeforeOrder('', day(-1))).toBe(false)
    expect(translate('es', 'docDate.purchaseOrder.errors.future')).toBe('La fecha de la orden no puede ser posterior a hoy.')
    expect(translate('en', 'docDate.purchaseOrder.errors.future')).toBe('The order date cannot be later than today.')
    expect(translate('es', 'docDate.purchaseOrder.errors.expectedBefore')).toBe('La fecha esperada no puede ser anterior a la fecha de la orden.')
    expect(translate('en', 'docDate.purchaseOrder.errors.expectedBefore')).toBe('The expected date cannot be earlier than the order date.')
  })

  it('PATCH de fechas: solo lo que cambió y vaciar la esperada = clearExpectedDate', () => {
    const cur = { orderDate: '2026-12-01', expectedDate: '2026-12-15' }
    expect(purchaseOrderDatesPatch({ orderDate: '2026-12-01', expectedDate: '2026-12-15' }, cur, true)).toEqual({})
    expect(purchaseOrderDatesPatch({ orderDate: '2026-11-30', expectedDate: '2026-12-15' }, cur, true)).toEqual({ orderDate: '2026-11-30' })
    expect(purchaseOrderDatesPatch({ orderDate: '2026-11-30', expectedDate: '' }, cur, false)).toEqual({ clearExpectedDate: true })
    expect(purchaseOrderDatesPatch({ orderDate: '2026-12-01', expectedDate: '2026-12-20' }, cur, true)).toEqual({ expectedDate: '2026-12-20' })
    expect(purchaseOrderDatesPatch({ orderDate: '2026-12-01', expectedDate: '' }, { orderDate: '2026-12-01', expectedDate: null }, true)).toEqual({})
  })
})
