// Lote 260 — reglas puras de la FORMA DE PAGO de una orden frente a la del perfil del cliente. El catálogo del pedido (`GET /sales-orders/catalog?clientPublicId=`)
// trae la lista corta (`allowedPaymentOptions`: iguales o más estrictas que la del cliente), la completa (`paymentOptions`, con `isLooser`) y si quien pregunta puede
// aflojar (`canLoosenPayment`, permiso `sales.payment.loosen`). Aquí se decide qué se muestra en los selects de forma y término, si el campo queda de solo lectura,
// cuándo hace falta el MOTIVO (`paymentChangeNote`, hasta 300) y cuándo se limpia. Sin React: lo usan el asistente, la ventana de la orden y «Modificar la orden».
// El servidor repite la regla (SalesPaymentLoosenRules): aquí solo se evita mandar lo que va a fallar. La forma YA GUARDADA en la orden no se revisa si no cambia
// (decisión 4 del lote 260): se sigue viendo aunque sea más flexible y no pide motivo.

/** Hasta cuántos caracteres admite el motivo (espejo de `SalesPaymentLoosenRules.MaxNoteLength`). */
export const PAYMENT_NOTE_MAX = 300

/** Una forma de pago escogible: forma (SalesPaymentMethod) y, con crédito, su término (PaymentTerm). */
export interface PaymentOption {
  method: string
  methodLabel: string
  term: string
  termLabel: string
  /** Es la que se prellena con el perfil del cliente. */
  isPrefill: boolean
  /** Es más flexible que la del perfil del cliente (exige el permiso y un motivo). */
  isLooser: boolean
  /** Es la que ya tiene la orden guardada (no está en la lista del catálogo pero se sigue viendo). */
  isStored?: boolean
}

/** Lo que el catálogo del pedido dice de la forma de pago (subconjunto de SalesCatalogDto; todo opcional). */
export interface PaymentCatalogInput {
  clientPublicId?: string | null
  clientPaymentTerm?: string | null
  clientPaymentTermLabel?: string | null
  allowedPaymentOptions?: readonly PaymentOptionInput[] | null
  paymentOptions?: readonly PaymentOptionInput[] | null
  canLoosenPayment?: boolean
}

export interface PaymentOptionInput {
  method?: string | null
  methodLabel?: string | null
  term?: string | null
  termLabel?: string | null
  isPrefill?: boolean
  isLooser?: boolean
}

/** La forma que ya tiene la orden guardada (con sus etiquetas si se conocen). */
export interface StoredPayment {
  method: string
  term: string
  methodLabel?: string | null
  termLabel?: string | null
}

export interface PaymentPolicy {
  /** Puede escoger una forma más flexible que la del cliente (con motivo). */
  canLoosen: boolean
  /** Lo que se muestra: la lista corta sin el permiso, todas con él (más la guardada si no está), de más estricta a más flexible. */
  options: PaymentOption[]
  /** Etiqueta del término del cliente (null = el cliente no tiene término: cuenta como contra entrega). */
  clientTermLabel: string | null
  /** Sin el permiso y con una sola forma posible: el campo es de solo lectura. */
  readOnly: boolean
}

const norm = (s: string | null | undefined) => (s ?? '').trim().toUpperCase()

/** ¿Dos formas son la misma? (forma y término, sin distinguir mayúsculas; espejo de `SalesPaymentLoosenRules.Same`). */
export function samePayment(m1: string | null | undefined, t1: string | null | undefined, m2: string | null | undefined, t2: string | null | undefined): boolean {
  return norm(m1) === norm(m2) && norm(t1) === norm(t2)
}

function toOption(o: PaymentOptionInput): PaymentOption {
  const method = norm(o.method)
  const term = norm(o.term)
  return { method, methodLabel: o.methodLabel || method, term, termLabel: o.termLabel || term, isPrefill: o.isPrefill === true, isLooser: o.isLooser === true }
}

/**
 * La regla de la forma de pago para el cliente escogido. null = no hay cliente o el catálogo no trae formas (servidor viejo, sin acceso, cargando): la pantalla
 * se comporta como siempre (todas las formas del catálogo de valores, sin motivo). `stored` = la forma que ya tiene la orden guardada para ESE cliente.
 */
export function paymentPolicy(catalog: PaymentCatalogInput | null | undefined, stored?: StoredPayment | null): PaymentPolicy | null {
  const all = (catalog?.paymentOptions ?? []).map(toOption)
  if (!catalog || all.length === 0) return null
  const canLoosen = catalog.canLoosenPayment === true
  const allowed = catalog.allowedPaymentOptions ? catalog.allowedPaymentOptions.map(toOption) : all.filter((o) => !o.isLooser)
  const options = canLoosen ? all : allowed
  if (stored && norm(stored.method) !== '' && !options.some((o) => samePayment(o.method, o.term, stored.method, stored.term))) {
    const known = all.find((o) => samePayment(o.method, o.term, stored.method, stored.term))
    const extra: PaymentOption = known
      ? { ...known, isStored: true }
      : { method: norm(stored.method), methodLabel: stored.methodLabel || norm(stored.method), term: norm(stored.term), termLabel: stored.termLabel || norm(stored.term), isPrefill: false, isLooser: false, isStored: true }
    options.push(extra)
  }
  return { canLoosen, options, clientTermLabel: catalog.clientPaymentTermLabel ?? null, readOnly: !canLoosen && options.length <= 1 }
}

export interface PaymentChoiceItem {
  code: string
  label: string
  /** Todas sus formas son más flexibles que la del cliente (se marca en la lista). */
  isLooser: boolean
  /** Solo está porque es la que ya tiene la orden guardada. */
  isStored: boolean
}

/** Las formas (primer select), sin repetir y en el orden de la lista; una forma se marca «más flexible» solo si todas sus opciones lo son. */
export function methodChoices(policy: PaymentPolicy): PaymentChoiceItem[] {
  const out: PaymentChoiceItem[] = []
  for (const o of policy.options) {
    const seen = out.find((x) => x.code === o.method)
    if (seen) {
      seen.isLooser = seen.isLooser && o.isLooser
      seen.isStored = seen.isStored && o.isStored === true
    } else out.push({ code: o.method, label: o.methodLabel, isLooser: o.isLooser, isStored: o.isStored === true })
  }
  return out
}

/** Los términos (segundo select) de una forma: solo crédito tiene término. */
export function termChoices(policy: PaymentPolicy, method: string): PaymentChoiceItem[] {
  return policy.options.filter((o) => o.method === norm(method) && o.term !== '').map((o) => ({ code: o.term, label: o.termLabel, isLooser: o.isLooser, isStored: o.isStored === true }))
}

/** La opción de la lista que corresponde a lo escogido (o undefined). */
export function optionOf(policy: PaymentPolicy, method: string, term: string): PaymentOption | undefined {
  return policy.options.find((o) => samePayment(o.method, o.term, method, term))
}

/** ¿Lo escogido es más flexible que la del cliente? (según la lista del servidor). */
export function isLooserChoice(policy: PaymentPolicy | null, method: string, term: string): boolean {
  if (!policy) return false
  return optionOf(policy, method, term)?.isLooser === true
}

/**
 * ¿Hace falta el motivo? Solo si lo escogido es más flexible que la del cliente Y es distinto de lo que ya tiene guardado la orden (una forma guardada que no
 * cambia no se vuelve a revisar). Sin regla (sin cliente o sin catálogo), nunca.
 */
export function needsPaymentNote(policy: PaymentPolicy | null, method: string, term: string, stored?: StoredPayment | null): boolean {
  if (!isLooserChoice(policy, method, term)) return false
  return !(stored && samePayment(stored.method, stored.term, method, term))
}

/** El motivo que queda tras cambiar la forma: si ya no hace falta, se limpia (volver a una forma permitida borra lo escrito). */
export function keepPaymentNote(note: string, needed: boolean): string {
  return needed ? note : ''
}

export type PaymentNoteIssue = 'paymentNoteRequired' | 'paymentNoteMax'

/** Problema del motivo (la clave se traduce en la pantalla) o null. */
export function paymentNoteIssue(note: string, needed: boolean): PaymentNoteIssue | null {
  const n = note.trim()
  if (needed && n === '') return 'paymentNoteRequired'
  if (n.length > PAYMENT_NOTE_MAX) return 'paymentNoteMax'
  return null
}

/** Lo que viaja en `paymentChangeNote`: el motivo recortado, solo cuando hace falta (undefined = no se manda). */
export function paymentNoteForRequest(note: string, needed: boolean): string | undefined {
  const n = note.trim()
  return needed && n !== '' ? n : undefined
}

/** El texto de una opción para mostrarla de solo lectura: «Crédito · Neto 30». */
export function optionText(o: PaymentOption): string {
  return o.term ? `${o.methodLabel} · ${o.termLabel}` : o.methodLabel
}

/** ¿El valor escogido está entre los que se muestran? (si no, la pantalla lo añade para no perderlo de vista). */
export function isShownMethod(policy: PaymentPolicy, method: string): boolean {
  return norm(method) === '' || policy.options.some((o) => o.method === norm(method))
}

export function isShownTerm(policy: PaymentPolicy, method: string, term: string): boolean {
  return norm(term) === '' || policy.options.some((o) => o.method === norm(method) && o.term === norm(term))
}

/** Errores del servidor por campo de la forma de pago (403 con la explicación en `paymentMethod`, 400 en `paymentChangeNote`). */
export interface PaymentServerErrors {
  paymentMethod?: string
  paymentChangeNote?: string
}

/** Saca de un ProblemDetails ya normalizado (`applyProblemDetails(e).errors`) los mensajes de la forma de pago, tal cual. */
export function paymentServerErrors(errors: Record<string, string[]> | null | undefined): PaymentServerErrors {
  const pick = (k: string) => {
    const hit = Object.entries(errors ?? {}).find(([f]) => f.replace(/^terms\./i, '').toLowerCase() === k.toLowerCase())
    return hit && hit[1].length > 0 ? hit[1].join(' ') : undefined
  }
  const out: PaymentServerErrors = {}
  const m = pick('paymentMethod')
  const n = pick('paymentChangeNote')
  if (m) out.paymentMethod = m
  if (n) out.paymentChangeNote = n
  return out
}
