// Lote 258 — reglas puras de la autorización de ventas con vencido: cuenta atrás, estado de la autorización de la orden (pendiente / rechazada / caducada…), lo que
// puede hacer quien mira una fila («Requiere un tope mayor»), la consulta de la cola, el 422 del tope, montos y fechas de la promesa (fecha Y monto obligatorios), el
// tope de una persona, las horas de caducidad, las facturas más viejas y lo que el Lote 258 agrega al 422 overdue_blocked y a la vista de disponibilidad.
import { describe, expect, it } from 'vitest'
import { overdueBlockFromCheck, overdueBlockOf } from '../overdue/overdueRules'
import {
  amountIssue,
  authStatusKey,
  exceedsLimit,
  expiryHoursValid,
  expirySortValue,
  limitExceededOf,
  maxPromiseDate,
  oldestInvoices,
  orderAuthKind,
  parseAmount,
  promiseDateIssue,
  promiseIssues,
  promiseRequest,
  queueQuery,
  requiredNoteIssue,
  rowAbility,
  timeLeft,
  timeLeftParts,
} from './salesAuthRules'

const NOW = Date.parse('2026-12-08T12:00:00Z')

describe('cuenta atrás «Vence en…»', () => {
  it('días y horas, horas y minutos, minutos y caducada (a la hora exacta ya cuenta)', () => {
    expect(timeLeft('2026-12-10T15:30:00', NOW)).toEqual({ expired: false, days: 2, hours: 3, minutes: 30 })
    expect(timeLeftParts(timeLeft('2026-12-10T15:30:00', NOW)!)).toEqual({ key: 'days', values: { d: 2, h: 3 } })
    expect(timeLeftParts(timeLeft('2026-12-08T17:20:00', NOW)!)).toEqual({ key: 'hours', values: { h: 5, m: 20 } })
    expect(timeLeftParts(timeLeft('2026-12-08T12:00:30', NOW)!)).toEqual({ key: 'minutes', values: { m: 1 } })
    expect(timeLeft('2026-12-08T12:00:00', NOW)).toEqual({ expired: true, days: 0, hours: 0, minutes: 0 })
    expect(timeLeftParts(timeLeft('2026-12-07T00:00:00', NOW)!).key).toBe('expired')
    expect(timeLeft(null, NOW)).toBeNull()
  })

  it('la marca del API sin zona se lee como UTC', () => {
    expect(timeLeft('2026-12-08T13:00:00', NOW)).toMatchObject({ hours: 1, minutes: 0 })
    expect(timeLeft('2026-12-08T13:00:00Z', NOW)).toMatchObject({ hours: 1, minutes: 0 })
  })

  it('orden por «Vence en»: las decididas al final', () => {
    expect(expirySortValue({ status: 'PENDING', expiresAtUtc: '2026-12-08T13:00:00' }, NOW)).toBe(3_600_000)
    expect(expirySortValue({ status: 'APPROVED', expiresAtUtc: '2026-12-08T13:00:00' }, NOW)).toBe(Number.MAX_SAFE_INTEGER)
  })
})

describe('autorización de la orden', () => {
  it('pendiente (por la marca o por el estado), rechazada, caducada, autorizada, retirada o nada', () => {
    expect(orderAuthKind({ awaitingAuthorization: true })).toBe('pending')
    expect(orderAuthKind({ authorization: { status: 'PENDING' } })).toBe('pending')
    expect(orderAuthKind({ authorization: { status: 'REJECTED', decisionNote: 'Que pague primero' } })).toBe('rejected')
    expect(orderAuthKind({ authorization: { status: 'EXPIRED' } })).toBe('expired')
    expect(orderAuthKind({ authorization: { status: 'APPROVED' } })).toBe('approved')
    expect(orderAuthKind({ authorization: { status: 'WITHDRAWN' } })).toBe('withdrawn')
    expect(orderAuthKind({})).toBe('none')
    expect(orderAuthKind(null)).toBe('none')
    expect(authStatusKey('rejected')).toBe('REJECTED')
    expect(authStatusKey('OTRO')).toBeNull()
  })
})

describe('la cola', () => {
  it('lo que puede hacer quien mira: autorizar, «Requiere un tope mayor», suya o ya decidida', () => {
    expect(rowAbility({ status: 'PENDING', canAuthorize: true })).toBe('can')
    expect(rowAbility({ status: 'PENDING', canAuthorize: false, requiresHigherLimit: true })).toBe('higherLimit')
    expect(rowAbility({ status: 'PENDING', canAuthorize: false, isMine: true })).toBe('mine')
    expect(rowAbility({ status: 'PENDING' })).toBe('none')
    expect(rowAbility({ status: 'APPROVED', canAuthorize: true })).toBe('decided')
  })

  it('consulta: pendientes por omisión, todas sin estado, el vendedor siempre las suyas', () => {
    expect(queueQuery({ status: 'PENDING', mine: false, q: '' }, true)).toEqual({ status: 'PENDING', mine: undefined, q: undefined })
    expect(queueQuery({ status: 'ALL', mine: true, q: ' OV-1 ' }, true)).toEqual({ status: undefined, mine: true, q: 'OV-1' })
    expect(queueQuery({ status: 'PENDING', mine: false, q: '' }, false)).toEqual({ status: 'PENDING', mine: true, q: undefined })
  })

  it('422 del tope con el mensaje tal cual; otros errores no', () => {
    const msg = 'El total de la orden (812.50) pasa de su tope de autorización (500.00). Pídale a alguien con un tope mayor.'
    expect(limitExceededOf({ code: 'overdue_authorization_limit_exceeded', title: msg, errors: { kind: ['ORDER'], amount: ['812.50'], limit: ['500.00'] } })).toEqual({ kind: 'ORDER', amount: 812.5, limit: 500, message: msg })
    expect(limitExceededOf({ code: 'overdue_authorization_limit_exceeded', title: 'm', errors: { kind: ['PROMISE'], amount: ['900.00'], limit: ['500.00'] } })?.kind).toBe('PROMISE')
    expect(limitExceededOf({ code: 'overdue_blocked', title: 'x', errors: {} })).toBeNull()
    expect(exceedsLimit(501, 500)).toBe(true)
    expect(exceedsLimit(500, 500)).toBe(false)
    expect(exceedsLimit(1_000_000, null)).toBe(false)
  })
})

describe('promesa de pago, tope y caducidad', () => {
  it('montos: separador de la compañía, miles y hasta dos decimales', () => {
    expect(parseAmount('1,250.50')).toBe(1250.5)
    expect(parseAmount('$300')).toBe(300)
    expect(parseAmount('1.250,50', ',')).toBe(1250.5)
    expect(parseAmount('10.555')).toBeNull()
    expect(parseAmount('abc')).toBeNull()
    expect(parseAmount('')).toBeNull()
    expect(amountIssue('')).toBe('amountRequired')
    expect(amountIssue('0')).toBe('amountInvalid')
    expect(amountIssue('100000000.01')).toBe('amountInvalid')
    expect(amountIssue('100000000')).toBeNull()
  })

  it('fecha: obligatoria, hoy o después y hasta 365 días', () => {
    expect(promiseDateIssue('', '2026-12-08')).toBe('dateRequired')
    expect(promiseDateIssue('2026-12-07', '2026-12-08')).toBe('datePast')
    expect(promiseDateIssue('2026-12-08', '2026-12-08')).toBeNull()
    expect(promiseDateIssue(maxPromiseDate('2026-12-08'), '2026-12-08')).toBeNull()
    expect(maxPromiseDate('2026-12-08')).toBe('2027-12-08')
    expect(promiseDateIssue('2027-12-09', '2026-12-08')).toBe('dateTooFar')
  })

  it('la promesa exige fecha Y monto; el cuerpo lleva el monto como número', () => {
    expect(promiseIssues({ validUntil: '', maxAmount: '', note: '' }, '2026-12-08')).toEqual({ validUntil: 'dateRequired', maxAmount: 'amountRequired' })
    expect(promiseIssues({ validUntil: '2026-12-31', maxAmount: '', note: '' }, '2026-12-08')).toEqual({ maxAmount: 'amountRequired' })
    expect(promiseIssues({ validUntil: '2026-12-31', maxAmount: '400', note: 'x'.repeat(501) }, '2026-12-08')).toEqual({ note: 'noteTooLong' })
    expect(promiseIssues({ validUntil: '2026-12-31', maxAmount: '400', note: '' }, '2026-12-08')).toEqual({})
    expect(promiseRequest({ validUntil: '2026-12-31', maxAmount: '1,200.00', note: '  paga el viernes ' })).toEqual({ validUntil: '2026-12-31', maxAmount: 1200, note: 'paga el viernes' })
    expect(promiseRequest({ validUntil: '2026-12-31', maxAmount: '400', note: ' ' }).note).toBeUndefined()
  })

  it('horas de caducidad 1–720 y motivo del rechazo obligatorio', () => {
    expect(expiryHoursValid('48')).toBe(true)
    expect(expiryHoursValid('0')).toBe(false)
    expect(expiryHoursValid('721')).toBe(false)
    expect(expiryHoursValid('2.5')).toBe(false)
    expect(requiredNoteIssue('  ')).toBe('noteRequired')
    expect(requiredNoteIssue('x'.repeat(501))).toBe('noteTooLong')
    expect(requiredNoteIssue('Que pague primero')).toBeNull()
  })

  it('facturas más viejas: solo vencidas con saldo, la más vieja primero', () => {
    const rows = [
      { docNumber: 'A', daysOverdue: 15, openBalance: 45 },
      { docNumber: 'B', daysOverdue: 90, openBalance: 300 },
      { docNumber: 'C', daysOverdue: 0, openBalance: 80 },
      { docNumber: 'D', daysOverdue: 90, openBalance: 500 },
    ]
    expect(oldestInvoices(rows, 2).map((r) => r.docNumber)).toEqual(['D', 'B'])
    expect(oldestInvoices(rows).map((r) => r.docNumber)).toEqual(['D', 'B', 'A'])
    expect(oldestInvoices(undefined)).toEqual([])
  })
})

describe('lo que el Lote 258 agrega al bloqueo', () => {
  it('422 overdue_blocked: si se puede pedir, la solicitud pendiente y la promesa que no alcanza', () => {
    expect(
      overdueBlockOf({
        code: 'overdue_blocked',
        title: 'm',
        errors: { overdue: ['330.00'], oldestDays: ['75'], canRequestAuthorization: ['true'], activeAuthorization: ['p1'], activeAuthorizationValidUntil: ['2026-12-20'], activeAuthorizationRemaining: ['40.00'] },
      }),
    ).toEqual({ overdue: 330, oldestDays: 75, message: 'm', canRequestAuthorization: true, promise: { publicId: 'p1', validUntil: '2026-12-20', remaining: 40 } })
    expect(overdueBlockOf({ code: 'overdue_blocked', title: 'm', errors: { overdue: ['330.00'], oldestDays: ['75'], canRequestAuthorization: ['false'], pendingRequestId: ['r1'] } })).toEqual({
      overdue: 330,
      oldestDays: 75,
      message: 'm',
      canRequestAuthorization: false,
      pendingRequestId: 'r1',
    })
  })

  it('disponibilidad: canRequestAuthorization, la solicitud pendiente y la promesa', () => {
    expect(overdueBlockFromCheck({ decision: 'BLOCK', overdue: 330, oldestDays: 75, message: 'm', canRequestAuthorization: true })).toEqual({ overdue: 330, oldestDays: 75, message: 'm', canRequestAuthorization: true })
    expect(overdueBlockFromCheck({ decision: 'BLOCK', overdue: 330, canRequestAuthorization: false, pendingRequestId: 'r1', authorizationPublicId: 'p1' })).toMatchObject({ pendingRequestId: 'r1', promise: { publicId: 'p1' } })
    // una promesa que cubre la orden la deja en WARN cubierta: no bloquea
    expect(overdueBlockFromCheck({ decision: 'WARN', coveredByAuthorization: true })).toBeNull()
  })
})
