// Lote 223 (P3 del pedido de vendedores) — reglas puras del PEDIDO GUIADO: los cuatro pasos (cliente, productos, entrega, autorización), el carrito, el resumen
// de totales que devuelve el servidor (subtotal, IVU, envío con su porqué y total), la validación de cada paso antes de guardar el borrador, el cuerpo que se
// manda en cada paso (POST/PATCH con `step`) y el alta mínima del cliente nuevo. Sin React ni navegador: la app móvil (P4) puede copiarlas tal cual.
// El servidor repite todas estas reglas (SalesDraftStepRules, SalesPaymentRules, ClientProspectRules): aquí solo se evita mandar lo que sabemos que va a fallar.
import { piecesToRequest } from '../kitSubstitution'
import { agreedPack, lineMath, pricedPackOf, type LineMath, type OfferPack } from '../packDiscountRules'
import { keepPaymentNote, paymentNoteIssue, type PaymentNoteIssue } from '../paymentChoice'
import { decimalsOf, paymentChanged, paymentError, parseNumber, prefillPayment, type KitPiece, type PaymentErrorKey } from '../salesRules'

export type WizardStep = 'CLIENT' | 'PRODUCTS' | 'DELIVERY' | 'AUTHORIZATION'
export const WIZARD_STEPS: readonly WizardStep[] = ['CLIENT', 'PRODUCTS', 'DELIVERY', 'AUTHORIZATION']
export const NOTES_MAX = 500
export const AUTHORIZED_BY_MAX = 150

/** Formas de pago del cliente nuevo (códigos del catálogo PaymentTerm, en el orden del formulario de los vendedores). */
export const CLIENT_PAYMENT_TERMS = ['CHEQUE', 'CASH', 'ACH', 'NET15', 'NET20', 'NET30', 'NET45', 'PK_BY_REP', 'CONSIGNMENT'] as const

/** Lo que el catálogo del pedido dice de un producto (subconjunto de SalesCatalogItemDto). */
export interface CatalogItem {
  productPublicId?: string
  sku?: string | null
  name?: string | null
  isKit?: boolean
  kitAdjustable?: boolean
  isPromotion?: boolean
  price?: number | null
  priceSource?: string | null
  imagePublicId?: string | null
  /**
   * 2026-12-15 (requerimiento 6): si se vende SOLO por paquete (la cantidad va en múltiplos). 2026-12-30: la regla sale de donde sale el PRECIO para ese cliente y su
   * cantidad es `salePackQty` (null = suelto); `packQty` sin la regla es el empaque de despacho (solo ayuda).
   */
  packQty?: number | null
  sellByPack?: boolean
  salePackQty?: number | null
  /** 2026-12-30 (parte 3): el precio TOTAL del paquete de la oferta que ganó (de `packQty` unidades); null = la oferta no tiene precio por paquete. `packOnly` = de N en N. */
  packPrice?: number | null
  packOnly?: boolean
  /** 2026-12-15 (requerimiento 7): el vendedor puede bajar el precio de la línea hasta `minPrice` (combinación producto + cliente con ajuste permitido). */
  priceAdjustable?: boolean
  minPrice?: number | null
}

export interface CartLine {
  productPublicId: string
  sku: string
  name: string
  /** Precio resuelto por el servidor para el cliente (null = sin precio: no se puede pedir). */
  price: number | null
  /** Precio escrito a mano en un producto sin precio (solo con `sales.price`); viaja como unitPrice. */
  typedPrice?: string
  priceSource: string
  isKit: boolean
  kitAdjustable: boolean
  isPromotion: boolean
  imagePublicId: string | null
  /** Texto de la casilla de cantidad, tal cual se escribió. */
  quantity: string
  /** Piezas ajustadas (kit ajustable) o sustituidas (Lote 230) al pedir; null = las del catálogo o las ya guardadas. */
  components: KitPiece[] | null
  /** 2026-12-15 (requerimiento 6): el paquete de un producto que se vende SOLO por paquete (null o ausente = de a uno). Lo pone el catálogo al agregarlo o cambiarlo. */
  packQty?: number | null
  /** 2026-12-15 (requerimiento 7): el mínimo de la combinación producto + cliente y si el vendedor puede ajustar (bajar) el precio sin `sales.price`. Lo pone el catálogo. */
  minPrice?: number | null
  priceAdjustable?: boolean
  /** 2026-12-15 (requerimiento 9): con «Confirmar parcial», cuánto de la cantidad queda POR CONFIRMAR (texto tal cual; '' o ausente = nada). */
  pending?: string
  /** 2026-12-30 (parte 3): el paquete con precio de la oferta de HOY (catálogo o `linePrices`) y la copia que la línea ya tenía guardada (`cartLinePack` escoge). */
  offerPack?: OfferPack
  keptPack?: OfferPack
}

export type DeliveryChoice = 'DELIVERY' | 'PICKUP'

/** 2026-12-15 (requerimiento 11): por qué medio se recibió el pedido (catálogo SalesOrderMedium). En la web no hay valor por omisión ('' = sin indicar). */
export const ORDER_MEDIUMS = ['IN_PERSON', 'PHONE', 'MESSAGE', 'EMAIL', 'OTHER'] as const
export type OrderMedium = (typeof ORDER_MEDIUMS)[number]

/** Tocar un medio: lo escoge; tocar el que ya está escogido lo quita (el campo es opcional). */
export function toggleOrderMedium(current: string, picked: string): string {
  return current === picked ? '' : picked
}

export interface WizardState {
  /** Borrador ya guardado (null = todavía no se ha guardado el primer paso). */
  orderPublicId: string | null
  number: string | null
  clientPublicId: string | null
  /** «Código · Nombre» del cliente escogido (para mostrarlo sin esperar la ficha). */
  clientLabel: string
  /** Almacén escogido a mano (Lote 235): null = el principal de la compañía (la pantalla lo muestra ya escogido cuando hay varios; el servidor también lo toma). */
  warehousePublicId: string | null
  isUrgent: boolean
  notes: string
  paymentMethod: string
  paymentTerm: string
  /** Lote 260: motivo de una forma de pago más flexible que la del cliente (solo con `sales.payment.loosen`; '' = no hace falta). */
  paymentChangeNote: string
  isConsignment: boolean
  cart: CartLine[]
  deliveryMode: DeliveryChoice
  consigneePublicId: string | null
  requiredDate: string
  authorizedByName: string
  /** 2026-12-15: medio del pedido (IN_PERSON, PHONE, MESSAGE, EMAIL, OTHER; '' = sin indicar). */
  orderMedium: string
  /**
   * 2026-12-15 (requerimiento 9): «Confirmar parcial» encendido. Es la EXCEPCIÓN: por omisión (apagado o ausente) la orden se confirma completa y no viaja nada por
   * confirmar.
   */
  partial?: boolean
}

export function emptyWizard(): WizardState {
  return {
    orderPublicId: null,
    number: null,
    clientPublicId: null,
    clientLabel: '',
    warehousePublicId: null,
    isUrgent: false,
    notes: '',
    paymentMethod: '',
    paymentTerm: '',
    paymentChangeNote: '',
    isConsignment: false,
    cart: [],
    deliveryMode: 'DELIVERY',
    consigneePublicId: null,
    requiredDate: '',
    authorizedByName: '',
    orderMedium: '',
  }
}

// ---------------------------------------------------------------- cliente y forma de pago

/** Escoger (o cambiar) el cliente: el consignatario del cliente anterior ya no vale; la forma de pago se prellena después, con su ficha. */
export function withClient(s: WizardState, publicId: string | null, label: string): WizardState {
  if (publicId === s.clientPublicId) return { ...s, clientLabel: label || s.clientLabel }
  return { ...s, clientPublicId: publicId, clientLabel: label, consigneePublicId: null }
}

/** Forma de pago prellenada con el término del cliente (espejo de `SalesPaymentRules.Prefill`); el cliente de consignación nace con la casilla marcada. */
export function withClientPayment(s: WizardState, clientTerm: string | null | undefined): WizardState {
  const p = prefillPayment(clientTerm)
  return { ...s, paymentMethod: p.method, paymentTerm: p.term, paymentChangeNote: '', isConsignment: (clientTerm ?? '').trim().toUpperCase() === 'CONSIGNMENT' }
}

/** Cambiar la forma de pago: el término solo sobrevive con crédito y la consignación solo con su forma (decisión 3 del lote 222). */
export function withPaymentMethod(s: WizardState, method: string): WizardState {
  return { ...s, paymentMethod: method, paymentTerm: method === 'CREDIT' ? s.paymentTerm : '', isConsignment: method === 'CONSIGNMENT' ? s.isConsignment : false }
}

/** Lote 260: tras cambiar la forma o el término, el motivo solo sobrevive si sigue haciendo falta (volver a una forma permitida lo limpia). */
export function withPaymentNote(s: WizardState, needed: boolean): WizardState {
  const note = keepPaymentNote(s.paymentChangeNote, needed)
  return note === s.paymentChangeNote ? s : { ...s, paymentChangeNote: note }
}

/** ¿La forma de pago del pedido cambió respecto a la del cliente? (la marca que ve la oficina). */
export function isPaymentChanged(s: WizardState, clientTerm: string | null | undefined): boolean {
  return paymentChanged(clientTerm, s.paymentMethod, s.paymentTerm)
}

// ---------------------------------------------------------------- venta por paquete (2026-12-15, requerimiento 6; espejo de SalesPackRules)

/** El paquete que obliga a pedir en múltiplos: solo si se vende SOLO por paquete a ese precio (`salePackQty`; si no viene, `packQty`); si no, null (de a uno). */
export function packOf(item: Pick<CatalogItem, 'packQty' | 'sellByPack' | 'salePackQty'> | null | undefined): number | null {
  if (item?.sellByPack !== true) return null
  const pack = item.salePackQty ?? item.packQty
  return typeof pack === 'number' && pack > 0 ? pack : null
}

const milli = (n: number) => Math.round(n * 1000)

/** ¿La cantidad es múltiplo del paquete? Con 3 decimales, como el servidor; sin paquete, siempre sí. */
export function isPackMultiple(quantity: number, pack: number | null | undefined): boolean {
  if (!pack || pack <= 0) return true
  const p = milli(pack)
  return p <= 0 || milli(quantity) % p === 0
}

/** Los ejemplos del aviso: n, 2n y 3n (a 3 decimales). */
export function packExamples(pack: number): [number, number, number] {
  return [1, 2, 3].map((k) => milli(pack * k) / 1000) as [number, number, number]
}

/** El problema de paquete de una cantidad escrita: null si vale o si todavía no es un número válido (eso lo señala la cantidad); si no, el paquete. */
export function packIssue(quantityText: string, pack: number | null | undefined): number | null {
  if (!pack) return null
  const q = parseNumber(quantityText)
  if (q === null || q <= 0) return null
  return isPackMultiple(q, pack) ? null : pack
}

/** El + / −: el siguiente múltiplo del paquete hacia arriba o hacia abajo desde la cantidad actual (aunque no sea múltiplo); nunca menos de 0. Sin paquete, de uno en uno. */
export function packStep(current: number, pack: number | null | undefined, delta: number): number {
  const p = pack && pack > 0 ? pack : 1
  const k = current / p
  const next = (delta > 0 ? Math.floor(k + 1e-9) + delta : Math.ceil(k - 1e-9) + delta) * p
  return next < 0 ? 0 : milli(next) / 1000
}

/** Casilla «Paquetes»: cuántos paquetes son esas unidades; '' si no hay cantidad, no es un número o no es múltiplo (el aviso lo dice). */
export function unitsToPacks(units: string, pack: number): string {
  const q = parseNumber(units)
  return q === null || !(pack > 0) || !isPackMultiple(q, pack) ? '' : String(milli(q) / milli(pack))
}

/** Lo escrito en «Paquetes» (solo enteros), en unidades: 2 paquetes de 6 = 12. */
export function packsToUnits(packs: string, pack: number): string {
  const digits = packs.replace(/\D/g, '')
  return digits === '' ? '' : String((Number(digits) * milli(pack)) / 1000)
}

// ---------------------------------------------------------------- carrito

function lineOf(item: CatalogItem, quantity: string): CartLine {
  return {
    productPublicId: item.productPublicId ?? '',
    sku: item.sku ?? '',
    name: item.name ?? '',
    price: item.price ?? null,
    priceSource: item.priceSource ?? 'NONE',
    isKit: item.isKit === true,
    kitAdjustable: item.kitAdjustable === true,
    isPromotion: item.isPromotion === true,
    imagePublicId: item.imagePublicId ?? null,
    quantity,
    components: null,
    // solo si se vende por paquete (las líneas de siempre no cambian de forma)
    ...(packOf(item) !== null ? { packQty: packOf(item) } : {}),
    ...floorOf(item),
    ...offerPackPart(item),
  }
}

/** Parte 3: el paquete con precio del catálogo, solo si lo trae (las líneas de siempre no cambian de forma). */
function offerPackPart(item: CatalogItem): Pick<CartLine, 'offerPack'> {
  const pack = pricedPackOf(item.price, item)
  return pack ? { offerPack: pack } : {}
}

const samePack = (a: OfferPack | null | undefined, b: OfferPack | null | undefined) => a === b || (!!a && !!b && a.unitPrice === b.unitPrice && a.qty === b.qty && a.price === b.price)

/** La línea con el paquete con precio de hoy; la copia guardada deja de valer si hoy ese mismo precio lleva otra regla (como `PackPriceRules.OfferPackFor`). */
function withOfferPack(l: CartLine, item: CatalogItem): CartLine {
  const { offerPack } = offerPackPart(item)
  const stale = l.keptPack !== undefined && item.price === l.keptPack.unitPrice && !samePack(l.keptPack, offerPack)
  if (samePack(l.offerPack, offerPack) && !stale) return l
  const { offerPack: _o, keptPack, ...rest } = l
  return { ...rest, ...(offerPack ? { offerPack } : {}), ...(keptPack && !stale ? { keptPack } : {}) }
}

/** El paquete con precio que lleva la línea al precio que se le cobra (null = ninguno: también con un precio escrito a mano). */
export function cartLinePack(l: CartLine): OfferPack | null {
  return agreedPack(effectivePrice(l), l.offerPack ? { price: l.offerPack.unitPrice, pack: l.offerPack } : null, l.keptPack ?? null)
}

/** La cuenta del renglón del carrito: importe, descuento por paquete, paquetes completos y neto. Con «Confirmar parcial», solo de lo confirmado. */
export function cartLineMath(l: CartLine, partial = false): LineMath {
  return lineMath(partial ? lineConfirmed(l, true) : parseNumber(l.quantity), effectivePrice(l), cartLinePack(l))
}

/** Requerimiento 7: el mínimo y el ajuste del catálogo, solo si el producto los trae (las líneas de siempre no cambian de forma). */
function floorOf(item: CatalogItem): Pick<CartLine, 'minPrice' | 'priceAdjustable'> {
  return item.minPrice != null ? { minPrice: item.minPrice, priceAdjustable: item.priceAdjustable === true } : {}
}

/** La línea con el mínimo al día según el catálogo (una línea de un borrador retomado no lo traía; un mínimo que ya no está se quita). */
function withFloor(l: CartLine, item: CatalogItem): CartLine {
  if (item.minPrice != null) return { ...l, ...floorOf(item) }
  if (l.minPrice == null && l.priceAdjustable === undefined) return l
  const { minPrice: _m, priceAdjustable: _a, ...rest } = l
  return rest
}

/** La cantidad nueva de una línea que ya está, con el paquete al día según el catálogo (una línea de un borrador retomado no lo traía). */
function withQuantity(l: CartLine, item: CatalogItem, text: string): CartLine {
  const pack = packOf(item)
  const next = pack !== null || l.packQty != null ? { ...l, quantity: text, packQty: pack } : { ...l, quantity: text }
  return withOfferPack(withFloor(next, item), item)
}

/**
 * 2026-12-30: el carrito al día con el catálogo del cliente (al cambiar de cliente o al retomar un borrador): la regla de paquete sale de donde sale el precio, así que
 * cambia con él; van juntos el precio, su origen, el paquete y el mínimo. La cantidad escrita no se toca (si deja de ser múltiplo, el paso lo señala). Una línea ya guardada
 * con su precio (`ORDER`) conserva el precio; un producto que el catálogo no trae se queda igual. Sin cambios devuelve el mismo arreglo.
 */
export function syncCart(cart: CartLine[], itemOf: (productPublicId: string) => CatalogItem | null): CartLine[] {
  let changed = false
  const next = cart.map((l) => {
    const item = itemOf(l.productPublicId)
    if (!item) return l
    let line = withOfferPack(withPack(l, packOf(item)), item)
    if (l.priceSource !== 'ORDER') {
      const price = item.price ?? null
      const priceSource = item.priceSource ?? 'NONE'
      if (price !== l.price || priceSource !== l.priceSource) line = { ...line, price, priceSource }
      if ((item.minPrice ?? null) !== (l.minPrice ?? null)) line = withFloor(line, item)
    }
    if (line !== l) changed = true
    return line
  })
  return changed ? next : cart
}

/** La línea con ese paquete (sin él, las líneas de siempre no cambian de forma). */
function withPack(l: CartLine, pack: number | null): CartLine {
  return (l.packQty ?? null) === pack ? l : { ...l, packQty: pack }
}

/** Texto de la cantidad de un producto en el carrito ('' = no está). */
export function cartQuantity(cart: readonly CartLine[], productPublicId: string | undefined): string {
  return cart.find((l) => l.productPublicId === productPublicId)?.quantity ?? ''
}

/**
 * Teclear una cantidad: vacía o cero quita la línea; cualquier otro texto la agrega o la actualiza tal cual (un texto inválido se queda para que la persona lo
 * corrija: la validación del paso lo señala). Una línea nueva va al final.
 */
export function setCartQuantity(cart: readonly CartLine[], item: CatalogItem, text: string): CartLine[] {
  const id = item.productPublicId ?? ''
  const trimmed = text.trim()
  const q = parseNumber(trimmed)
  if (trimmed === '' || q === 0) return cart.filter((l) => l.productPublicId !== id)
  // el paquete se refresca con el catálogo (una línea de un borrador retomado no lo traía)
  if (cart.some((l) => l.productPublicId === id)) return cart.map((l) => (l.productPublicId === id ? withQuantity(l, item, text) : l))
  return [...cart, lineOf(item, text)]
}

/** Botones + / − de una oferta: suma o resta enteros (de a paquete si se vende solo por paquete, requerimiento 6); a cero sale del carrito. */
export function stepCartQuantity(cart: readonly CartLine[], item: CatalogItem, delta: number): CartLine[] {
  const current = parseNumber(cartQuantity(cart, item.productPublicId)) ?? 0
  const next = packStep(current, packOf(item), delta)
  return setCartQuantity(cart, item, next === 0 ? '' : String(next))
}

export function removeFromCart(cart: readonly CartLine[], productPublicId: string): CartLine[] {
  return cart.filter((l) => l.productPublicId !== productPublicId)
}

export function setCartPieces(cart: readonly CartLine[], productPublicId: string, components: KitPiece[] | null): CartLine[] {
  return cart.map((l) => (l.productPublicId === productPublicId ? { ...l, components } : l))
}

/**
 * Lo que se cobra por una línea, ya con su descuento por paquete (el NETO: cantidad × precio a 4 decimales, como el servidor, menos el descuento); sin precio o sin
 * cantidad válida = 0. Con «Confirmar parcial» (requerimiento 9), solo de lo CONFIRMADO (lo por confirmar no suma al total).
 */
export function cartLineAmount(l: CartLine, partial = false): number {
  return cartLineMath(l, partial).net
}

/**
 * Lo por confirmar de una línea en dinero: lo que subiría su neto al confirmarlo (espejo de `SalesPendingConfirmRules.PendingAmount`: 5 confirmadas y 1 pendiente completan
 * un paquete). Sin precio por paquete, cantidad × precio.
 */
export function cartPendingAmount(l: CartLine, partial: boolean): number {
  const pending = Math.min(linePending(l, partial), parseNumber(l.quantity) ?? 0)
  const price = effectivePrice(l)
  if (pending <= 0 || price === null) return 0
  const confirmed = lineConfirmed(l, true)
  const pack = cartLinePack(l)
  return Math.max(0, Math.round((lineMath(Math.round((confirmed + pending) * 1000) / 1000, price, pack).net - lineMath(confirmed, price, pack).net) * 10_000) / 10_000)
}

/** El ahorro por paquete de todo el carrito (ya restado del subtotal de `cartSummary`). */
export function cartSavings(cart: readonly CartLine[], partial = false): number {
  return Math.round(cart.reduce((acc, l) => acc + cartLineMath(l, partial).discount, 0) * 100) / 100
}

// ---------------------------------------------------------------- pedidos parciales (2026-12-15, requerimiento 9; espejo de SalesPendingConfirmRules)

/** Lo por confirmar de una línea: 0 sin «Confirmar parcial» o sin un número válido mayor que cero. */
export function linePending(l: Pick<CartLine, 'pending'>, partial: boolean): number {
  if (!partial) return 0
  const p = parseNumber(l.pending ?? '')
  return p !== null && p > 0 ? p : 0
}

/** Lo confirmado de una línea: la cantidad menos lo por confirmar (nunca negativo; sin cantidad válida = 0). */
export function lineConfirmed(l: Pick<CartLine, 'quantity' | 'pending'>, partial: boolean): number {
  const q = parseNumber(l.quantity) ?? 0
  return Math.max(0, Math.round((q - linePending(l, partial)) * 1000) / 1000)
}

/** Escribe (o borra) lo por confirmar de una línea del carrito. */
export function setCartPending(cart: readonly CartLine[], productPublicId: string, text: string): CartLine[] {
  return cart.map((l) => (l.productPublicId === productPublicId ? { ...l, pending: text } : l))
}

/** Encender o apagar «Confirmar parcial»: al apagarlo se borra lo por confirmar de todas las líneas (la orden vuelve a ir completa). */
export function withPartial(s: WizardState, on: boolean): WizardState {
  if (on) return { ...s, partial: true }
  return { ...s, partial: false, cart: s.cart.map(({ pending: _p, ...rest }) => rest) }
}

export type PendingIssue = 'pendingAbove' | 'pendingDecimals' | 'pendingPack' | 'pendingKit'

/** El problema de lo por confirmar de una línea (null = vale o no hay). Se revisa como el servidor: ≥ 0, ≤ cantidad, 3 decimales, múltiplo del paquete, kit entero. */
export function pendingIssue(l: CartLine, partial: boolean): PendingIssue | null {
  if (!partial) return null
  const text = (l.pending ?? '').trim()
  if (text === '') return null
  const p = parseNumber(text)
  if (p === null || p < 0) return 'pendingAbove'
  if (p === 0) return null
  if (decimalsOf(p) > 3) return 'pendingDecimals'
  const q = parseNumber(l.quantity)
  if (q !== null && p > q) return 'pendingAbove'
  if (l.isKit && !Number.isInteger(p)) return 'pendingKit'
  if (!isPackMultiple(p, l.packQty)) return 'pendingPack'
  return null
}

/** Lo por confirmar del carrito: cuántas líneas llevan algo, cuántas unidades y cuánto dinero (sin impuesto). */
export function cartPendingSummary(cart: readonly CartLine[], partial: boolean): { lines: number; units: number; amount: number } {
  let lines = 0
  let units = 0
  let amount = 0
  for (const l of cart) {
    const p = Math.min(linePending(l, partial), parseNumber(l.quantity) ?? 0)
    if (p <= 0) continue
    lines++
    units += p
    amount += cartPendingAmount(l, partial)
  }
  return { lines, units: Math.round(units * 1000) / 1000, amount: Math.round(amount * 100) / 100 }
}

/**
 * El precio de la línea: el que escribió quien tiene `sales.price` (Lote 249, E-01: también en un producto CON precio de lista; el de lista queda al lado) o, si no
 * escribió ninguno, el del servidor.
 */
export function effectivePrice(l: CartLine): number | null {
  const typed = parseNumber(l.typedPrice ?? '')
  if (typed !== null && typed >= 0) return typed
  return l.price
}

/** Lote 249 (E-01): ¿hay un precio escrito a mano en la línea? */
export function hasTypedPrice(l: CartLine): boolean {
  const typed = parseNumber(l.typedPrice ?? '')
  return typed !== null && typed >= 0
}

/** Lote 249 (E-01): ¿el precio escrito es distinto del de lista del producto? (marca «precio manual»). */
export function isManualPrice(l: CartLine, listPrice: number | null | undefined): boolean {
  return hasTypedPrice(l) && effectivePrice(l) !== (listPrice ?? null)
}

/** Escribe (o borra) el precio de un producto en el carrito; con el renglón del catálogo (`item`) deja además el mínimo al día (requerimiento 7). */
export function setCartPrice(cart: readonly CartLine[], productPublicId: string, text: string, item?: CatalogItem): CartLine[] {
  return cart.map((l) => (l.productPublicId === productPublicId ? (item ? withFloor({ ...l, typedPrice: text }, item) : { ...l, typedPrice: text }) : l))
}

// ---------------------------------------------------------------- ajuste del vendedor y precio mínimo (2026-12-15, requerimiento 7; espejo de SalesPriceFloorRules)

/** ¿Se puede ajustar el precio de un producto sin `sales.price`? Solo con un mínimo que no pase del precio de lista (lo dice el servidor en `priceAdjustable`). */
export function canAdjustPrice(item: Pick<CatalogItem, 'priceAdjustable' | 'minPrice' | 'price'> | null | undefined): boolean {
  return item?.priceAdjustable === true && item.minPrice != null && item.price != null && item.minPrice <= item.price
}

/** El mínimo que incumple el precio escrito (null = sin precio escrito, igual al de lista, sin mínimo o no menor que él). Bloquea avanzar y someter. */
export function priceFloorIssue(l: Pick<CartLine, 'typedPrice' | 'price' | 'minPrice'>): number | null {
  const typed = parseNumber(l.typedPrice ?? '')
  if (typed === null || typed < 0 || l.minPrice == null) return null
  if (typed === l.price) return null
  return typed < l.minPrice ? l.minPrice : null
}

/** Sin `sales.price`, el ajuste solo BAJA: el precio escrito no puede pasar del de lista (el servidor lo rechaza con 403). */
export function priceAboveListIssue(l: Pick<CartLine, 'typedPrice' | 'price'>): number | null {
  const typed = parseNumber(l.typedPrice ?? '')
  return typed !== null && l.price !== null && typed > l.price ? l.price : null
}

/** ¿La línea lleva un precio AJUSTADO (escrito y distinto del de lista en una combinación con mínimo)? Para el chip «Precio ajustado». */
export function isAdjustedPrice(l: Pick<CartLine, 'typedPrice' | 'price' | 'minPrice'>): boolean {
  const typed = parseNumber(l.typedPrice ?? '')
  return l.minPrice != null && typed !== null && typed >= 0 && typed !== l.price
}

/** Lo que dice la barra del carrito: líneas, unidades y subtotal (neto de los descuentos por paquete, sin IVU ni envío: esos los calcula el servidor). Con «Confirmar parcial», el subtotal es de lo confirmado. */
export function cartSummary(cart: readonly CartLine[], partial = false): { lines: number; units: number; subtotal: number } {
  const units = cart.reduce((acc, l) => acc + (parseNumber(l.quantity) ?? 0), 0)
  const subtotal = Math.round(cart.reduce((acc, l) => acc + cartLineAmount(l, partial), 0) * 100) / 100
  return { lines: cart.length, units: Math.round(units * 1000) / 1000, subtotal }
}

/** Las líneas para el servidor: producto, cantidad y (solo kits ajustados) sus piezas. El precio solo viaja si NO sale de una lista o si quien tiene `sales.price` lo escribió (Lote 249, E-01). */
export function cartToLines(cart: readonly CartLine[], partial = false) {
  return cart.map((l) => {
    // requerimiento 9: lo por confirmar solo viaja con «Confirmar parcial» y si es mayor que cero (por omisión la línea va completa)
    const pending = linePending(l, partial)
    // unitPrice solo si el precio NO sale de una lista: producto sin precio (escrito por quien tiene sales.price) o línea ya guardada en la orden
    // (tras guardar, el precio queda en la línea y hay que seguir mandándolo, si no el servidor lo vuelve a resolver y no lo encuentra); si no, el servidor lo resuelve
    const typed = l.priceSource === 'NONE' || l.priceSource === 'ORDER' || hasTypedPrice(l) ? effectivePrice(l) : null
    return {
      productPublicId: l.productPublicId,
      quantity: parseNumber(l.quantity) ?? undefined,
      ...(typed !== null ? { unitPrice: typed } : {}),
      // Lote 230: piezas ajustadas o sustituidas: todas, la sustituta con la original en substitutesProductPublicId
      components: l.isKit && l.components ? piecesToRequest(l.components) : undefined,
      ...(pending > 0 ? { pendingQuantity: pending } : {}),
    }
  })
}

/**
 * Tras guardar, el precio de cada línea es el que dejó el servidor (lista del cliente, general o producto) y, 2026-12-30, su regla de paquete la de `linePrices` (si vino).
 */
export function withServerPrices(
  cart: readonly CartLine[],
  lines: readonly { productPublicId?: string; unitPrice?: number; packQty?: number | null; packPrice?: number | null }[] | null | undefined,
  linePrices?: readonly { productPublicId?: string; resolvedPrice?: number | null; sellByPack?: boolean; salePackQty?: number | null; packQty?: number | null; packPrice?: number | null }[] | null,
): CartLine[] {
  if (!lines) return [...cart]
  return cart.map((l) => {
    const saved = lines.find((x) => x.productPublicId === l.productPublicId)
    const rule = linePrices?.find((x) => x.productPublicId === l.productPublicId)
    let line = typeof rule?.sellByPack === 'boolean' ? withPack(l, packOf(rule)) : l
    // parte 3: el paquete con precio de hoy (`linePrices`) y la copia que quedó en la línea
    if (rule?.resolvedPrice != null) line = withOfferPack(line, { price: rule.resolvedPrice, packQty: rule.packQty, packPrice: rule.packPrice })
    const copy = pricedPackOf(saved?.unitPrice, saved)
    if (copy) line = { ...line, keptPack: copy }
    else if (saved && line.keptPack) {
      const { keptPack: _k, ...rest } = line
      line = rest
    }
    return saved && typeof saved.unitPrice === 'number' ? { ...line, price: saved.unitPrice } : line
  })
}

// ---------------------------------------------------------------- validación por paso

export type WizardErrorKey =
  | PaymentErrorKey
  | PaymentNoteIssue
  | 'client'
  | 'warehouse'
  | 'notes'
  | 'cartEmpty'
  | 'quantity'
  | 'quantityDecimals'
  | 'kitWhole'
  | 'kitPiece'
  | 'packMultiple'
  | 'noPrice'
  | 'priceBelowMin'
  | 'priceAboveList'
  | PendingIssue
  | 'nothingConfirmed'
  | 'consignee'
  | 'authorizedByMax'
  | 'authorizedByRequired'
  | 'signatureRequired'

export interface StepContext {
  /** El cliente exige la firma de quien autoriza el pedido. */
  requiresSignature: boolean
  /** Hay una firma dibujada (o ya subida) para el pedido. */
  hasSignature: boolean
  /** La compañía tiene más de un almacén: hay que escoger de cuál sale el pedido. */
  needsWarehouse?: boolean
  /** Lote 260: la forma escogida es más flexible que la del cliente (y distinta de la guardada): el motivo es obligatorio. */
  paymentNoteNeeded?: boolean
  /** 2026-12-15 (requerimiento 7): quien pide tiene `sales.price` (sin él, un precio ajustado no puede pasar del de lista). undefined = no se revisa. */
  canPrice?: boolean
}

/** Primer problema del paso (la clave se traduce en `salesWizard.errors.*`) o null. */
export function stepError(step: WizardStep, s: WizardState, ctx: StepContext = { requiresSignature: false, hasSignature: false }): WizardErrorKey | null {
  switch (step) {
    case 'CLIENT':
      if (!s.clientPublicId) return 'client'
      if (ctx.needsWarehouse && !s.warehousePublicId) return 'warehouse'
      if (s.notes.length > NOTES_MAX) return 'notes'
      return paymentError(s.paymentMethod, s.paymentTerm, s.isConsignment) ?? paymentNoteIssue(s.paymentChangeNote, ctx.paymentNoteNeeded === true)
    case 'PRODUCTS':
      if (s.cart.length === 0) return 'cartEmpty'
      for (const l of s.cart) {
        const q = parseNumber(l.quantity)
        if (q === null || q <= 0) return 'quantity'
        if (decimalsOf(q) > 3) return 'quantityDecimals'
        if (l.isKit && !Number.isInteger(q)) return 'kitWhole'
        if (l.isKit && l.components?.some((c) => { const n = parseNumber(c.quantity); return n === null || n <= 0 })) return 'kitPiece'
        if (!isPackMultiple(q, l.packQty)) return 'packMultiple'   // 2026-12-15 (requerimiento 6): bloquea avanzar y someter
        if (effectivePrice(l) === null) return 'noPrice'
        if (priceFloorIssue(l) !== null) return 'priceBelowMin'   // requerimiento 7: bloquea avanzar y someter
        if (ctx.canPrice === false && l.minPrice != null && priceAboveListIssue(l) !== null) return 'priceAboveList'
        const pi = pendingIssue(l, s.partial === true)   // requerimiento 9
        if (pi) return pi
      }
      // requerimiento 9: con todo por confirmar no hay nada que procesar (el servidor responde lo mismo al enviar)
      if (s.partial === true && s.cart.every((l) => lineConfirmed(l, true) <= 0)) return 'nothingConfirmed'
      return null
    case 'DELIVERY':
      if (s.deliveryMode === 'DELIVERY' && !s.consigneePublicId) return 'consignee'
      if (s.isConsignment && s.paymentMethod !== 'CONSIGNMENT') return 'consignmentNeedsMethod'
      return null
    case 'AUTHORIZATION':
      if (s.authorizedByName.length > AUTHORIZED_BY_MAX) return 'authorizedByMax'
      if (ctx.requiresSignature && s.authorizedByName.trim() === '') return 'authorizedByRequired'
      if (ctx.requiresSignature && !ctx.hasSignature) return 'signatureRequired'
      return null
  }
}

/** Antes de enviar: el primer paso que tenga un problema (para volver ahí) o null. */
export function firstInvalidStep(s: WizardState, ctx: StepContext): { step: WizardStep; error: WizardErrorKey } | null {
  for (const step of WIZARD_STEPS) {
    const error = stepError(step, s, ctx)
    if (error) return { step, error }
  }
  return null
}

export function stepIndex(step: WizardStep): number {
  return WIZARD_STEPS.indexOf(step)
}

// ---------------------------------------------------------------- cuerpo de cada paso

/**
 * El cuerpo del POST (borrador nuevo) o del PATCH (borrador que ya existe) de un paso. En un PATCH, lo ausente no cambia y '' borra; al crear, la forma de pago vacía
 * deja que el servidor la prellene con la del cliente. CLIENT no manda productos al actualizar (los del carrito ya están guardados); desde PRODUCTS van siempre.
 * La entrega se manda desde PRODUCTS (para que el resumen ya traiga el envío); recogido quita el consignatario.
 */
export function stepRequest(step: WizardStep, s: WizardState) {
  const update = s.orderPublicId !== null
  const fromProducts = step !== 'CLIENT'
  const fromDelivery = step === 'DELIVERY' || step === 'AUTHORIZATION'
  return {
    step,
    clientPublicId: s.clientPublicId ?? undefined,
    warehousePublicId: s.warehousePublicId ?? undefined,
    isUrgent: s.isUrgent,
    notes: s.notes,
    paymentMethod: update ? s.paymentMethod : s.paymentMethod || undefined,
    paymentTerm: update ? s.paymentTerm : s.paymentTerm || undefined,
    isConsignment: s.isConsignment,
    // Lote 260: el motivo solo viaja si hay uno (se limpia cuando la forma deja de ser más flexible); el servidor lo ignora si la forma no afloja
    paymentChangeNote: s.paymentChangeNote.trim() || undefined,
    lines: fromProducts ? cartToLines(s.cart, s.partial === true) : update ? undefined : [],
    deliveryMode: fromProducts ? s.deliveryMode : undefined,
    consigneePublicId: fromProducts && s.deliveryMode === 'DELIVERY' ? s.consigneePublicId ?? undefined : undefined,
    clearConsignee: fromProducts && s.deliveryMode === 'PICKUP' && update ? true : undefined,
    requiredDate: fromDelivery && s.requiredDate ? s.requiredDate : undefined,
    clearRequiredDate: fromDelivery && !s.requiredDate && update ? true : undefined,
    authorizedByName: step === 'AUTHORIZATION' ? s.authorizedByName.trim() : undefined,
    // 2026-12-15: el medio del pedido viaja en cada paso como la forma de pago (en un PATCH, '' lo quita; al crear, vacío = sin medio)
    orderMedium: update ? s.orderMedium : s.orderMedium || undefined,
  }
}

// ---------------------------------------------------------------- resumen (lo calcula el servidor)

export interface OrderSummaryInput {
  subtotal?: number
  taxAmount?: number
  total?: number
  /** 2026-12-30: el ahorro por paquete de toda la orden (ya restado del subtotal). */
  discountAmount?: number
  /** 2026-12-15 (requerimiento 9): lo por confirmar en dinero (fuera del total). */
  pendingConfirmAmount?: number
  terms?: { shippingCharge?: number; shippingTaxAmount?: number; shippingReason?: string | null; shippingReasonLabel?: string | null } | null
}

export interface OrderSummary {
  /** Neto: ya con los descuentos por paquete. */
  subtotal: number
  /** 2026-12-30: el ahorro por paquete (0 = ninguno). */
  savings: number
  /** IVU de los productos más el del envío (si el envío lleva IVU). */
  tax: number
  shipping: number
  shippingTax: number
  total: number
  /** Código del porqué del envío (COMPANY_RULE, CLIENT_FREE, CLIENT_RULE, AMOUNT, PICKUP) o null si no hay regla de envío. */
  reason: string | null
  reasonLabel: string | null
  /** 2026-12-15 (requerimiento 9): «Por confirmar: $X» (no está en el total; 0 = nada por confirmar). */
  pendingConfirm: number
}

/** Subtotal + IVU + envío = total (el total del servidor ya incluye el envío y su IVU, Lote 222). */
export function orderSummary(dto: OrderSummaryInput | null | undefined): OrderSummary {
  const shipping = dto?.terms?.shippingCharge ?? 0
  const shippingTax = dto?.terms?.shippingTaxAmount ?? 0
  return {
    subtotal: dto?.subtotal ?? 0,
    savings: dto?.discountAmount ?? 0,
    tax: Math.round(((dto?.taxAmount ?? 0) + shippingTax) * 100) / 100,
    shipping,
    shippingTax,
    total: dto?.total ?? 0,
    reason: dto?.terms?.shippingReason ?? null,
    reasonLabel: dto?.terms?.shippingReasonLabel ?? null,
    pendingConfirm: dto?.pendingConfirmAmount ?? 0,
  }
}

// ---------------------------------------------------------------- retomar un borrador

export interface DraftInput {
  publicId?: string
  number?: string
  status?: string
  clientPublicId?: string
  clientName?: string
  warehousePublicId?: string
  consigneePublicId?: string | null
  requiredDate?: string | null
  notes?: string | null
  lines?: readonly { productPublicId?: string; sku?: string; productName?: string; qtyOrdered?: number; unitPrice?: number; isKit?: boolean; qtyPendingConfirm?: number; packQty?: number | null; packPrice?: number | null }[] | null
  terms?: {
    isUrgent?: boolean
    deliveryMode?: string
    deliveryModeSet?: boolean
    paymentMethod?: string | null
    paymentTerm?: string | null
    isConsignment?: boolean
    authorizedByName?: string | null
    orderMedium?: string | null
  } | null
}

/**
 * Estado del asistente desde un borrador guardado (`?order=`). Los precios son los que la orden ya tiene. Requerimiento 9: la cantidad de cada línea es lo confirmado
 * más lo por confirmar, y si alguna línea tiene algo por confirmar, «Confirmar parcial» queda encendido.
 */
export function stateFromDraft(dto: DraftInput): WizardState {
  const partial = (dto.lines ?? []).some((l) => (l.qtyPendingConfirm ?? 0) > 0)
  return {
    ...emptyWizard(),
    orderPublicId: dto.publicId ?? null,
    number: dto.number ?? null,
    clientPublicId: dto.clientPublicId ?? null,
    clientLabel: dto.clientName ?? '',
    warehousePublicId: dto.warehousePublicId ?? null,
    isUrgent: dto.terms?.isUrgent === true,
    notes: dto.notes ?? '',
    paymentMethod: dto.terms?.paymentMethod ?? '',
    paymentTerm: dto.terms?.paymentTerm ?? '',
    isConsignment: dto.terms?.isConsignment === true,
    cart: (dto.lines ?? []).map((l) => ({
      productPublicId: l.productPublicId ?? '',
      sku: l.sku ?? '',
      name: l.productName ?? '',
      price: l.unitPrice ?? null,
      priceSource: 'ORDER',
      isKit: l.isKit === true,
      kitAdjustable: false,
      isPromotion: false,
      imagePublicId: null,
      quantity: l.qtyOrdered == null ? '' : String(Math.round((l.qtyOrdered + (l.qtyPendingConfirm ?? 0)) * 1000) / 1000),
      components: null,
      ...((l.qtyPendingConfirm ?? 0) > 0 ? { pending: String(l.qtyPendingConfirm) } : {}),
      // parte 3: la copia del paquete con que se calculó (la oferta puede haber cambiado o vencido)
      ...(pricedPackOf(l.unitPrice, l) ? { keptPack: pricedPackOf(l.unitPrice, l)! } : {}),
    })),
    deliveryMode: dto.terms?.deliveryMode === 'PICKUP' ? 'PICKUP' : 'DELIVERY',
    consigneePublicId: dto.consigneePublicId ?? null,
    requiredDate: dto.requiredDate ?? '',
    authorizedByName: dto.terms?.authorizedByName ?? '',
    orderMedium: dto.terms?.orderMedium ?? '',
    ...(partial ? { partial: true } : {}),
  }
}

/** Dónde se retoma un borrador: sin productos → Productos; sin entrega decidida → Entrega; si no, Autorización. El paso no se guarda (decisión 1 del lote 223). */
export function resumeStep(dto: DraftInput): WizardStep {
  if (!dto.clientPublicId) return 'CLIENT'
  if ((dto.lines ?? []).length === 0) return 'PRODUCTS'
  if (!dto.terms?.deliveryModeSet) return 'DELIVERY'
  return 'AUTHORIZATION'
}

// ---------------------------------------------------------------- enviar: qué pasó

export type SubmitOutcome = 'shortage' | 'credit' | 'overdue' | 'password' | 'mfa' | 'reauth' | 'other'

/** Clasifica el error de «Enviar pedido» (status, code y campos del ProblemDetails). */
export function submitOutcome(err: { status?: number; code?: string; errors?: Record<string, string[]> } | null | undefined): SubmitOutcome {
  if (!err) return 'other'
  // 409 del inventario (insufficient_stock); otro 409 (orden cancelada) no es un faltante
  if (err.code === 'insufficient_stock' || (err.status === 409 && !err.code)) return 'shortage'
  if (err.code === 'credit_exceeded') return 'credit'
  if (err.code === 'overdue_blocked') return 'overdue'   // Lote 257: facturas vencidas del cliente (se autoriza con orders.overdue_override)
  if (err.code === 'aal2_required') return 'reauth'
  const fields = Object.keys(err.errors ?? {}).map((k) => k.replace(/^\$\./, '').toLowerCase())
  if (err.status === 400 && fields.includes('mfacode')) return 'mfa'
  if (err.status === 400 && fields.includes('password')) return 'password'
  return 'other'
}

// ---------------------------------------------------------------- cliente nuevo (alta mínima)

export interface NewClientValues {
  name: string
  legalName: string
  contactName: string
  phone: string
  phoneExtension: string
  phone2: string
  email: string
  merchantRegistration: string
  physicalLine1: string
  physicalLine2: string
  physicalCity: string
  physicalPostalCode: string
  physicalState: string
  physicalCountry: string
  hasPostal: boolean
  postalLine1: string
  postalLine2: string
  postalCity: string
  postalPostalCode: string
  postalState: string
  postalCountry: string
  paymentTerm: string
}

export function emptyNewClient(): NewClientValues {
  return {
    name: '', legalName: '', contactName: '', phone: '', phoneExtension: '', phone2: '', email: '', merchantRegistration: '',
    physicalLine1: '', physicalLine2: '', physicalCity: '', physicalPostalCode: '', physicalState: '', physicalCountry: '',
    hasPostal: false, postalLine1: '', postalLine2: '', postalCity: '', postalPostalCode: '', postalState: '', postalCountry: '',
    paymentTerm: '',
  }
}

export type NewClientErrorKey =
  | 'nameRequired' | 'nameMax' | 'legalNameMax' | 'contactRequired' | 'contactMax' | 'phoneRequired' | 'phoneTenDigits' | 'extensionInvalid'
  | 'emailInvalid' | 'suriMax' | 'addressRequired' | 'cityRequired' | 'postalLineRequired'

const digitsOnly = (v: string) => v.replace(/\D/g, '')
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** Problemas del alta mínima por campo (espejo de `ClientProspectService.CreateBasicAsync` y `ClientProspectRules`; los mensajes exactos son los del servidor). */
export function newClientIssues(v: NewClientValues): Partial<Record<keyof NewClientValues, NewClientErrorKey>> {
  const out: Partial<Record<keyof NewClientValues, NewClientErrorKey>> = {}
  if (v.name.trim() === '') out.name = 'nameRequired'
  else if (v.name.trim().length > 200) out.name = 'nameMax'
  if (v.legalName.trim().length > 250) out.legalName = 'legalNameMax'
  if (v.contactName.trim() === '') out.contactName = 'contactRequired'
  else if (v.contactName.trim().length > 150) out.contactName = 'contactMax'
  const phone = digitsOnly(v.phone)
  if (phone === '') out.phone = 'phoneRequired'
  else if (phone.length !== 10) out.phone = 'phoneTenDigits'
  const ext = v.phoneExtension.trim()
  if (ext !== '' && !/^\d{1,6}$/.test(ext)) out.phoneExtension = 'extensionInvalid'
  const phone2 = digitsOnly(v.phone2)
  if (phone2 !== '' && phone2.length !== 10) out.phone2 = 'phoneTenDigits'
  if (v.email.trim() !== '' && !EMAIL_RE.test(v.email.trim())) out.email = 'emailInvalid'
  if (v.merchantRegistration.trim().length > 50) out.merchantRegistration = 'suriMax'
  if (v.physicalLine1.trim() === '') out.physicalLine1 = 'addressRequired'
  if (v.physicalCity.trim() === '') out.physicalCity = 'cityRequired'
  if (v.hasPostal) {
    if (v.postalLine1.trim() === '') out.postalLine1 = 'postalLineRequired'
    if (v.postalCity.trim() === '') out.postalCity = 'cityRequired'
  }
  return out
}

const opt = (v: string) => (v.trim() === '' ? undefined : v.trim())

/** Cuerpo de POST /clients/basic: teléfonos solo con dígitos, vacíos fuera; la dirección postal solo si se marcó. */
export function toBasicClientRequest(v: NewClientValues) {
  return {
    name: v.name.trim(),
    legalName: opt(v.legalName),
    contactName: v.contactName.trim(),
    phone: digitsOnly(v.phone),
    phoneExtension: opt(v.phoneExtension),
    phone2: digitsOnly(v.phone2) || undefined,
    email: opt(v.email),
    merchantRegistration: opt(v.merchantRegistration),
    physicalAddress: { line1: v.physicalLine1.trim(), line2: opt(v.physicalLine2), city: v.physicalCity.trim(), postalCode: opt(v.physicalPostalCode), state: opt(v.physicalState), country: opt(v.physicalCountry) },
    postalAddress: v.hasPostal
      ? { line1: v.postalLine1.trim(), line2: opt(v.postalLine2), city: v.postalCity.trim(), postalCode: opt(v.postalPostalCode), state: opt(v.postalState), country: opt(v.postalCountry) }
      : undefined,
    paymentTerm: opt(v.paymentTerm),
  }
}

/** Fotos del alta: el registro de comerciante y el certificado de revendedor (tipos del catálogo ClientDocumentType). */
export const CLIENT_DOC_TYPES = ['MERCHANT_REGISTRATION', 'RESELLER_CERTIFICATE'] as const
export type ClientDocType = (typeof CLIENT_DOC_TYPES)[number]

/** Una dirección en una línea: «Calle 1, Apto 2, Bayamón 00961» (lo vacío no se pinta). */
export function addressLine(a: { line1?: string | null; line2?: string | null; city?: string | null; postalCode?: string | null } | null | undefined): string {
  if (!a) return ''
  return [a.line1, a.line2, [a.city, a.postalCode].filter(Boolean).join(' ')].filter((x) => x && String(x).trim() !== '').join(', ')
}
