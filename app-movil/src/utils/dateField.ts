// Reglas puras del campo de fecha con calendario (DateField). Las fechas viajan como texto AAAA-MM-DD (lo que pide el servidor) y se leen en la HORA LOCAL
// del teléfono: «hoy» es el día del calendario del usuario, no el de UTC. Pruebas: npm run test:datefield.

const pad = (n: number) => String(n).padStart(2, '0');

/** Date → «AAAA-MM-DD» con el día local. */
export function toIsoDate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Hoy (día local) como «AAAA-MM-DD». */
export function todayIso(now: Date = new Date()): string {
  return toIsoDate(now);
}

/** «AAAA-MM-DD» de un día que existe → Date a medianoche local; cualquier otra cosa → null. */
export function fromIsoDate(text: string | null | undefined): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((text ?? '').trim());
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(y, mo - 1, d);
  return date.getFullYear() === y && date.getMonth() === mo - 1 && date.getDate() === d ? date : null;
}

/** Lo escrito a mano, ordenado como AAAA-MM-DD: solo números, con los guiones puestos solos («20261120» → «2026-11-20»); máximo 8 dígitos. */
export function formatTypedDate(text: string): string {
  const digits = (text ?? '').replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 4) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 4)}-${digits.slice(4)}`;
  return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6)}`;
}

/** El día en que abre el calendario: la fecha escrita si es válida y no es anterior al mínimo; si no, el mínimo (o hoy si no hay mínimo). */
export function pickerStart(value: string, min: string | null | undefined, now: Date = new Date()): Date {
  const floor = fromIsoDate(min ?? '') ?? fromIsoDate(todayIso(now))!;
  const v = fromIsoDate(value);
  return v && v.getTime() >= floor.getTime() ? v : floor;
}

/** Lo escogido en el calendario → «AAAA-MM-DD», nunca antes del mínimo (el selector ya lo impide; esto lo asegura en todas las plataformas). */
export function pickedValue(date: Date, min: string | null | undefined): string {
  const v = toIsoDate(date);
  return min && fromIsoDate(min) && v < min ? min : v;
}

/** ¿La fecha escrita es anterior al mínimo? (vacía o mal escrita → false: eso lo dice la validación de formato). */
export function isBeforeMin(value: string, min: string | null | undefined): boolean {
  const v = fromIsoDate(value);
  return !!v && !!min && !!fromIsoDate(min) && toIsoDate(v) < min;
}

/** «Quitar fecha»: el campo queda vacío (la fecha es opcional). */
export function clearedDate(): string {
  return '';
}
