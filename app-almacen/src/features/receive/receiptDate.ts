// Lote 269 — fecha de recepción en la pistola (docs/lote269-diseno.md §4). Se elige al EMPEZAR el recibo (hoy por omisión) entre los días que la compañía
// permite: hoy y hasta `receiptBackdateDays` días atrás (lo trae el registro y el latido del aparato); con el permiso `warehouse.receive_backdate` (si `/me`
// lo trae), hasta 365. No se inventa nada: sin saber los permisos se ofrece solo el límite de la compañía y el servidor decide (su rechazo queda en la cola
// con el mensaje exacto). La fecha viaja en `receivedDate` de cada recibo y cada parte, junto con `capturedAtUtc` (cuándo se capturó en el aparato), así
// lo capturado sin señal ayer y subido hoy queda con la fecha de ayer.
import { getKv, setKv } from '../../kernel/db/kv'

export const RECEIVE_BACKDATE_PERM = 'warehouse.receive_backdate'
export const RECEIPT_DATE_HARD_LIMIT_DAYS = 365
export const RECEIPT_BACKDATE_DEFAULT_DAYS = 7
/** Clave kv (base de la compañía) de la fecha elegida para el recibo en curso. */
export const RECEIVE_DATE_KV = 'receiveReceivedDate'

/** Suma días a un día 'YYYY-MM-DD' (calendario, sin zona). */
export function shiftIsoDay(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y, (m ?? 1) - 1, d ?? 1) + days * 86_400_000).toISOString().slice(0, 10)
}

/** Días del ajuste normalizados (sin dato o inválido → 7; negativo → 0; tope 365). */
export function backdateDaysOf(value: number | null | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return RECEIPT_BACKDATE_DEFAULT_DAYS
  return Math.min(RECEIPT_DATE_HARD_LIMIT_DAYS, Math.max(0, Math.trunc(value)))
}

/** ¿Quien está dentro puede pasar el límite? Solo si `/me` trajo el permiso (null = no se sabe → no). */
export function canBackdateFrom(permissions: readonly string[] | null): boolean {
  return permissions?.includes(RECEIVE_BACKDATE_PERM) ?? false
}

/** Cuántos días atrás se ofrecen: el límite de la compañía o, con el permiso, el tope de 365. */
export function offeredDays(backdateDays: number, canBackdate: boolean): number {
  return canBackdate ? RECEIPT_DATE_HARD_LIMIT_DAYS : backdateDaysOf(backdateDays)
}

/** Días que se pueden elegir, del más reciente (hoy) al más antiguo. */
export function receiptDateOptions(today: string, backdateDays: number, canBackdate: boolean): string[] {
  const n = offeredDays(backdateDays, canBackdate)
  return Array.from({ length: n + 1 }, (_, i) => shiftIsoDay(today, -i))
}

/** Una fecha elegida que ya no se puede usar (de otro día, futura o fuera de lo que se ofrece) vuelve a hoy. */
export function normalizeReceiptDate(chosen: string | null | undefined, today: string, backdateDays: number, canBackdate: boolean): string {
  if (!chosen || !/^\d{4}-\d{2}-\d{2}$/.test(chosen) || chosen > today) return today
  const oldest = shiftIsoDay(today, -offeredDays(backdateDays, canBackdate))
  return chosen < oldest ? today : chosen
}

/** Cuántos días atrás es una fecha (0 = hoy). */
export function daysBack(date: string, today: string): number {
  const ms = (iso: string) => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)))
  return Math.round((ms(today) - ms(date)) / 86_400_000)
}

/** Lo que llevan el recibo y la parte (`ReceiptCreateRequest`/`ReceiptPartRequest`): la fecha elegida (o la de hoy de la captura) y el instante de la captura. */
export interface ReceiptDateStamp {
  receivedDate: string
  capturedAtUtc: string
}

export function receiptDateStamp(chosen: string | null | undefined, today: string, now: Date = new Date()): ReceiptDateStamp {
  return { receivedDate: chosen || today, capturedAtUtc: now.toISOString() }
}

// ------------------------------------------------------------------ guardado (sobrevive a cerrar la app con el recibo abierto)

interface Stored {
  date: string
  /** Día (de la compañía) en que se eligió: si se abre la pantalla otro día sin recibo abierto, vuelve a hoy. */
  chosenOn: string
}

export function getChosenReceiptDate(): Stored | null {
  try {
    const raw = getKv(RECEIVE_DATE_KV)
    const v = raw ? (JSON.parse(raw) as Partial<Stored>) : null
    return v && typeof v.date === 'string' && typeof v.chosenOn === 'string' ? { date: v.date, chosenOn: v.chosenOn } : null
  } catch {
    return null
  }
}

export function setChosenReceiptDate(date: string | null, today: string): void {
  setKv(RECEIVE_DATE_KV, date ? JSON.stringify({ date, chosenOn: today }) : null)
}
