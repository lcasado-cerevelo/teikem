// Reglas PURAS del calendario del campo de fecha (CalendarModal, regla del dueño de FECHAS 2026-12-11): la cuadrícula de un mes, moverse de mes y si un día
// cae dentro de los límites. Fechas en «AAAA-MM-DD» (día de calendario, sin zona). Sin dependencias nativas: el calendario se dibuja con vistas de React Native,
// así no hace falta un módulo nativo nuevo (ni un APK nuevo por eso). Mismas reglas que web-app/src/kernel/format/dateInput.ts (monthGrid/shiftMonth/inRange).

const pad = (n: number) => String(n).padStart(2, '0')

/** «AAAA-MM-DD» de un año, mes (0–11) y día. */
export const isoOf = (year: number, month: number, day: number) => `${String(year).padStart(4, '0')}-${pad(month + 1)}-${pad(day)}`

/** ¿Es un día que existe («2026-02-30» no)? */
export function isIsoDay(v: string | null | undefined): v is string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((v ?? '').trim())
  if (!m) return false
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3])
}

/** Hoy (día local del teléfono o del navegador). */
export const todayIso = (now: Date = new Date()) => isoOf(now.getFullYear(), now.getMonth(), now.getDate())

/** Mes que abre el calendario: el de la fecha escrita si es válida; si no, el de hoy. */
export function viewOf(value: string | null | undefined, now: Date = new Date()): { year: number; month: number } {
  if (isIsoDay(value)) return { year: Number(value.slice(0, 4)), month: Number(value.slice(5, 7)) - 1 }
  return { year: now.getFullYear(), month: now.getMonth() }
}

/** Mes movido `delta` meses. */
export function shiftMonth(year: number, month: number, delta: number): { year: number; month: number } {
  const total = year * 12 + month + delta
  return { year: Math.floor(total / 12), month: ((total % 12) + 12) % 12 }
}

/** Semanas del mes (7 casillas cada una; `null` = casilla vacía antes del día 1 o después del último). `weekStart` 0 = domingo. */
export function monthGrid(year: number, month: number, weekStart = 0): (string | null)[][] {
  const first = new Date(Date.UTC(year, month, 1)).getUTCDay()
  const days = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
  const lead = (first - weekStart + 7) % 7
  const cells: (string | null)[] = Array.from({ length: lead }, () => null)
  for (let d = 1; d <= days; d++) cells.push(isoOf(year, month, d))
  while (cells.length % 7 !== 0) cells.push(null)
  const weeks: (string | null)[][] = []
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7))
  return weeks
}

/** ¿El día cae entre `min` y `max` (incluidos; vacío = sin límite)? */
export function inRange(iso: string, min?: string | null, max?: string | null): boolean {
  if (min && isIsoDay(min) && iso < min) return false
  if (max && isIsoDay(max) && iso > max) return false
  return true
}

/** Lo escrito a mano: solo números, y los guiones se ponen solos (AAAA-MM-DD, máximo 8 dígitos). */
export function typedDate(text: string): string {
  const d = text.replace(/\D/g, '').slice(0, 8)
  if (d.length <= 4) return d
  if (d.length <= 6) return `${d.slice(0, 4)}-${d.slice(4)}`
  return `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}`
}
