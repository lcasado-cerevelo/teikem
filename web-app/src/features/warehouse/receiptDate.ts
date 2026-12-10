// Lote 269 — fecha del DOCUMENTO del recibo (pantalla). Espejo de `ReceiptDateRules` (src/Teikem.Domain/Wms/ReceiptDateRules.cs) para avisar ANTES de
// enviar con el mismo mensaje que daría el servidor; el servidor sigue siendo el árbitro (la regla de la corrida de compras viva y la de las tandas
// solo las sabe él). Días 'YYYY-MM-DD' de la compañía (tenantToday); en la web el día de captura es siempre hoy (la tolerancia sin señal es del aparato).
// Sin React: se prueba sola (receiptDate.test.ts copia los vectores de tests/Teikem.Tests/ReceiptDateRulesTests.cs).

/** Tope duro hacia atrás (días), aunque se tenga el permiso (`ReceiptDateRules.HardLimitDays`). */
export const RECEIPT_DATE_HARD_LIMIT_DAYS = 365
/** Límite por omisión de la compañía (`Tenant.ReceiptBackdateDays`). */
export const RECEIPT_BACKDATE_DEFAULT_DAYS = 7
/** Rango admitido del ajuste (CHECK CK_Tenant_ReceiptBackdateDays). */
export const RECEIPT_BACKDATE_MIN_DAYS = 0
export const RECEIPT_BACKDATE_MAX_DAYS = 365
/** Permiso que deja pasar el límite de la compañía. */
export const RECEIVE_BACKDATE_PERM = 'warehouse.receive_backdate'

/** Suma días a un día 'YYYY-MM-DD' (calendario, sin zona). */
export function shiftIsoDay(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  const t = Date.UTC(y, (m ?? 1) - 1, d ?? 1) + days * 86_400_000
  return new Date(t).toISOString().slice(0, 10)
}

/** Días del ajuste normalizados (sin dato o inválido → 7; negativo → 0). */
export function backdateDaysOf(value: number | null | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : RECEIPT_BACKDATE_DEFAULT_DAYS
}

/** Primer día permitido sin el permiso: día de captura − N (`EarliestAllowed`). */
export function earliestAllowed(captureDay: string, backdateDays: number): string {
  return shiftIsoDay(captureDay, -Math.max(0, backdateDays))
}

/** Primer día que se puede elegir en el calendario: con el permiso, el tope de 365; sin él, el límite de la compañía. */
export function minReceiptDate(today: string, backdateDays: number, canBackdate: boolean): string {
  return canBackdate ? shiftIsoDay(today, -RECEIPT_DATE_HARD_LIMIT_DAYS) : earliestAllowed(today, backdateDays)
}

export type ReceiptDateIssue =
  | { code: 'future'; status: 400; today: string }
  | { code: 'tooOld'; status: 400 }
  | { code: 'beyondLimit'; status: 422; days: number; earliest: string }

/**
 * Reglas 1 a 3 de `ReceiptDateRules.Validate`, en el mismo orden: futura (400), más de 365 días (400) y antes de «captura − N» sin el permiso (422).
 * null = la fecha pasa (lo demás lo decide el servidor). Fecha vacía → null (el campo no es obligatorio: vacío = hoy).
 */
export function receiptDateIssue(date: string | null | undefined, today: string, backdateDays: number, canBackdate: boolean, captureDay: string = today): ReceiptDateIssue | null {
  if (!date) return null
  if (date > today) return { code: 'future', status: 400, today }
  if (date < shiftIsoDay(today, -RECEIPT_DATE_HARD_LIMIT_DAYS)) return { code: 'tooOld', status: 400 }
  const days = Math.max(0, backdateDays)
  const earliest = earliestAllowed(captureDay, days)
  if (!canBackdate && date < earliest) return { code: 'beyondLimit', status: 422, days, earliest }
  return null
}

/** Clave i18n y parámetros del mensaje exacto del servidor para un problema (`docDate.receipt.errors.*`). */
export function receiptDateIssueMessage(issue: ReceiptDateIssue): { key: string; params: Record<string, string | number> } {
  switch (issue.code) {
    case 'future':
      return { key: 'docDate.receipt.errors.future', params: { today: issue.today } }
    case 'tooOld':
      return { key: 'docDate.receipt.errors.tooOld', params: {} }
    default:
      return { key: 'docDate.receipt.errors.beyondLimit', params: { days: issue.days, date: issue.earliest } }
  }
}

/** Error del ajuste de la compañía (0 a 365, entero) o null (`BackdateDaysError`). */
export function backdateDaysError(days: number | null | undefined): 'range' | null {
  if (days == null || !Number.isInteger(days) || days < RECEIPT_BACKDATE_MIN_DAYS || days > RECEIPT_BACKDATE_MAX_DAYS) return 'range'
  return null
}

/** Lo que el formulario manda de la fecha al crear: hoy (o vacío) = nada (el recibo se fecha el día en que se confirme); otra fecha = esa. */
export function receiptDateForCreate(value: string, today: string): string | null {
  return value && value !== today ? value : null
}

/**
 * Lo que el PATCH del encabezado manda de la fecha: solo si cambió. Volver a hoy (o vaciar) en un recibo que tenía otra fecha = `clearReceivedDate`
 * (vuelve a «el día en que se confirme», que hoy es lo mismo); con tandas la fecha ya no se toca (el servidor da 422).
 */
export function receiptDatePatch(value: string, current: string | null | undefined, today: string, locked: boolean): { receivedDate?: string; clearReceivedDate?: boolean } {
  if (locked) return {}
  const wanted = value && value !== today ? value : null
  const had = current ?? null
  if (wanted === had) return {}
  if (wanted === null) return had && had !== today ? { clearReceivedDate: true } : {}
  return { receivedDate: wanted }
}

/** Datos de fecha del encabezado (`ReceiptListItemDto`) que pinta la pantalla. */
export interface ReceiptDateInfo {
  receivedDate?: string | null
  receivedAtUtc?: string | null
  confirmedAtUtc?: string | null
  isBackdated?: boolean | null
  isOpen?: boolean | null
}

/** La fecha del documento: la elegida o, en un recibo confirmado antes del lote, el día de su confirmación (`localDay` = día local de un instante). null = abierto sin fecha. */
export function documentDateOf(h: ReceiptDateInfo, localDay: (v: unknown) => string | null): string | null {
  return h.receivedDate ?? (h.receivedAtUtc ? localDay(h.receivedAtUtc) : null)
}

/** «Con fecha anterior»: lo dice el servidor (`isBackdated`); un recibo abierto con una fecha anterior a hoy también la lleva (aún sin registrar). */
export function isBackdatedReceipt(h: ReceiptDateInfo, today: string): boolean {
  if (h.isBackdated === true) return true
  return h.isOpen === true && Boolean(h.receivedDate) && (h.receivedDate as string) < today
}

/** ¿Se muestra «Registrado el»? Solo si el recibo se confirmó y el día del registro difiere del de la fecha del documento. */
export function showRecordedAt(h: ReceiptDateInfo, localDay: (v: unknown) => string | null): boolean {
  if (!h.confirmedAtUtc) return false
  const doc = documentDateOf(h, localDay)
  return h.isBackdated === true || (doc !== null && localDay(h.confirmedAtUtc) !== doc)
}

/** ¿El recibo ya tiene la fecha fija (tandas confirmadas)? */
export function receiptDateLocked(batchCount: number | null | undefined): boolean {
  return (batchCount ?? 0) > 0
}

// -------------------------------------------------------------------------------------------- orden de compra

/** Fecha de la orden futura (`PurchaseOrderRules.OrderDateIsFuture`). */
export function orderDateIsFuture(date: string | null | undefined, today: string): boolean {
  return Boolean(date) && (date as string) > today
}

/** La fecha esperada no puede quedar antes de la de la orden (con los valores resultantes). */
export function expectedBeforeOrder(expected: string | null | undefined, order: string | null | undefined): boolean {
  return Boolean(expected) && Boolean(order) && (expected as string) < (order as string)
}

/** Cambios de fechas del PATCH de la orden de compra: solo lo que cambió; vaciar la esperada que había = `clearExpectedDate`. */
export function purchaseOrderDatesPatch(
  values: { orderDate: string; expectedDate: string },
  current: { orderDate?: string | null; expectedDate?: string | null },
  canChangeOrderDate: boolean,
): { orderDate?: string; expectedDate?: string; clearExpectedDate?: boolean } {
  const out: { orderDate?: string; expectedDate?: string; clearExpectedDate?: boolean } = {}
  if (canChangeOrderDate && values.orderDate && values.orderDate !== (current.orderDate ?? '')) out.orderDate = values.orderDate
  const had = current.expectedDate ?? ''
  if (values.expectedDate !== had) {
    if (values.expectedDate) out.expectedDate = values.expectedDate
    else if (had) out.clearExpectedDate = true
  }
  return out
}
