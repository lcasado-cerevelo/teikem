// Lote 226 (P4 del pedido de vendedores) — reglas puras del PEDIDO en la app del personal: los cuatro pasos (cliente, productos, entrega, autorización), el
// carrito, el resumen que calcula el servidor, la validación de cada paso antes de guardar el borrador, el cuerpo de cada paso, el alta mínima del cliente nuevo,
// qué pasó al enviar y, propio del teléfono, «Mis pedidos» y la reautenticación con la huella.
//
// DEUDA (anotada en docs/lote226-decisiones.md): la parte común es COPIA de web-app/src/features/sales/wizard/wizardRules.ts y de las funciones de
// web-app/src/features/sales/salesRules.ts que usa (parseNumber, decimalsOf, isCreditTerm, prefillPayment, paymentChanged, paymentError). No se movió a
// shared/ porque la web la estaba tocando otra parte a la vez; scripts/test-sales-order.mjs repite los casos de wizardRules.test.ts para que no se separen.
// Si cambia una regla, cambia en los dos lados (o se extrae a shared/sales/, como shared/kemi).
// Sin React ni red: se prueban con node (npm run test:sales). El servidor repite todas estas reglas: aquí solo se evita mandar lo que sabemos que va a fallar.

// ---------------------------------------------------------------- números y forma de pago (copia de salesRules.ts)

/** «2,5» o «2.5» → 2.5. Vacío o no numérico → null. */
export function parseNumber(text: string): number | null {
  const clean = text.trim().replace(',', '.');
  if (clean === '' || !/^\d+(\.\d+)?$/.test(clean)) return null;
  return Number(clean);
}

export function decimalsOf(n: number): number {
  const s = String(n);
  const i = s.indexOf('.');
  return i === -1 ? 0 : s.length - i - 1;
}

export const PAYMENT_METHODS = ['COD_CHECK', 'COD_CASH', 'COD_ACH', 'CREDIT', 'CONSIGNMENT'] as const;

/** ¿El término es de crédito? NET15, NET30… o PK_BY_REP («cobra el representante»). Espejo de `SalesPaymentRules.IsCreditTerm`. */
export function isCreditTerm(term: string | null | undefined): boolean {
  const t = (term ?? '').trim().toUpperCase();
  return t === 'PK_BY_REP' || /^NET\d+$/.test(t);
}

/** Forma y término que se prellenan con el término de pago del cliente (espejo de `SalesPaymentRules.Prefill`). */
export function prefillPayment(clientTerm: string | null | undefined): { method: string; term: string } {
  const t = (clientTerm ?? '').trim().toUpperCase();
  switch (t) {
    case 'CHEQUE': return { method: 'COD_CHECK', term: '' };
    case 'CASH': return { method: 'COD_CASH', term: '' };
    case 'ACH': return { method: 'COD_ACH', term: '' };
    case 'CONSIGNMENT': return { method: 'CONSIGNMENT', term: '' };
    default: return isCreditTerm(t) ? { method: 'CREDIT', term: t } : { method: '', term: '' };
  }
}

/** ¿La forma de pago cambió respecto a la del cliente? (espejo de `SalesPaymentRules.IsChange`: lo que paga el cliente «COD» con cheque, efectivo o ACH no cuenta). */
export function paymentChanged(clientTerm: string | null | undefined, method: string, term: string): boolean {
  if (method === '' && term === '') return false;
  const p = prefillPayment(clientTerm);
  if (method.toUpperCase() === p.method && term.toUpperCase() === p.term) return false;
  if ((clientTerm ?? '').trim().toUpperCase() === 'COD' && ['COD_CHECK', 'COD_CASH', 'COD_ACH'].includes(method) && term === '') return false;
  return true;
}

export type PaymentErrorKey = 'creditNeedsTerm' | 'termOnlyWithCredit' | 'consignmentNeedsMethod';

/** Forma, término y consignación juntos (espejo de las reglas del servidor). */
export function paymentError(method: string, term: string, isConsignment: boolean): PaymentErrorKey | null {
  if (method === 'CREDIT' && term === '') return 'creditNeedsTerm';
  if (term !== '' && method !== 'CREDIT') return 'termOnlyWithCredit';
  if (isConsignment && method !== 'CONSIGNMENT') return 'consignmentNeedsMethod';
  return null;
}

// ---------------------------------------------------------------- el estado del pedido (copia de wizardRules.ts)

export type WizardStep = 'CLIENT' | 'PRODUCTS' | 'DELIVERY' | 'AUTHORIZATION';
export const WIZARD_STEPS: readonly WizardStep[] = ['CLIENT', 'PRODUCTS', 'DELIVERY', 'AUTHORIZATION'];
export const NOTES_MAX = 500;
export const AUTHORIZED_BY_MAX = 150;

/** Formas de pago del cliente nuevo (códigos del catálogo PaymentTerm, en el orden del formulario de los vendedores). */
export const CLIENT_PAYMENT_TERMS = ['CHEQUE', 'CASH', 'ACH', 'NET15', 'NET20', 'NET30', 'NET45', 'PK_BY_REP', 'CONSIGNMENT'] as const;

/** Una pieza de un kit (cantidad por kit escrita a mano). En la app no se ajustan: viajan las del catálogo. */
export interface KitPiece {
  productPublicId: string;
  sku: string;
  name: string;
  quantity: string;
}

/** Lo que el catálogo del pedido dice de un producto (subconjunto de SalesCatalogItemDto). */
export interface CatalogItem {
  productPublicId?: string;
  sku?: string | null;
  name?: string | null;
  isKit?: boolean;
  kitAdjustable?: boolean;
  isPromotion?: boolean;
  price?: number | null;
  priceSource?: string | null;
  imagePublicId?: string | null;
  /** 2026-12-15 (requerimiento 6): unidades base por paquete y si se vende SOLO por paquete (la cantidad va en múltiplos de packQty). */
  packQty?: number | null;
  sellByPack?: boolean;
  /** 2026-12-30: unidades del paquete de VENTA de la regla que va con el precio resuelto para el cliente (null = se vende suelto). Un servidor de antes no lo trae. */
  salePackQty?: number | null;
  /**
   * 2026-12-30 (precio por paquete en la oferta): si la oferta que dio el precio trae paquete con precio, `packPrice` = el precio TOTAL de un paquete de `packQty`
   * unidades (null = no hay) y `packOnly` = solo se vende por paquete (entonces `sellByPack` y `salePackQty` ya lo dicen).
   */
  packPrice?: number | null;
  packOnly?: boolean;
  /** 2026-12-15 (requerimiento 7): el vendedor puede bajar el precio de la línea hasta `minPrice` (combinación producto + cliente con ajuste permitido). */
  priceAdjustable?: boolean;
  minPrice?: number | null;
}

export interface CartLine {
  productPublicId: string;
  sku: string;
  name: string;
  /** Precio resuelto por el servidor para el cliente (null = sin precio: no se puede pedir). */
  price: number | null;
  priceSource: string;
  isKit: boolean;
  kitAdjustable: boolean;
  isPromotion: boolean;
  imagePublicId: string | null;
  /** Texto de la casilla de cantidad, tal cual se escribió. */
  quantity: string;
  /** Piezas ajustadas al pedir (kit ajustable); null = las del catálogo o las ya guardadas. */
  components: KitPiece[] | null;
  /** 2026-12-15 (requerimiento 6): el paquete de un producto que se vende SOLO por paquete (null o ausente = de a uno). Lo pone el catálogo. */
  packQty?: number | null;
  /**
   * 2026-12-30 (precio por paquete en la oferta): el paquete con precio de la oferta que dio el precio de la línea — `offerPackQty` unidades por `offerPackPrice`
   * (el total del paquete). Ausentes o null = sin precio por paquete. Con «suelto o por paquete» `packQty` no viene (cualquier cantidad); con «solo por paquete»
   * `packQty` trae las mismas unidades. Lo pone el catálogo (o la orden guardada).
   */
  offerPackQty?: number | null;
  offerPackPrice?: number | null;
  /** 2026-12-15 (requerimiento 7): precio AJUSTADO escrito por el vendedor (solo en la combinación con ajuste permitido); viaja como unitPrice. `price` sigue siendo el de lista. */
  typedPrice?: string;
  /** El mínimo de la combinación producto + cliente y si se puede ajustar. Lo pone el catálogo. */
  minPrice?: number | null;
  priceAdjustable?: boolean;
  /**
   * 2026-12-15 (requerimiento 9): con «Confirmar parcial», cuánto de la cantidad queda POR CONFIRMAR (texto; ausente = nada). Solo existe con el modo encendido
   * (apagarlo lo borra), así que el pedido guardado en el teléfono lleva la marca tal cual.
   */
  pending?: string;
}

export type DeliveryChoice = 'DELIVERY' | 'PICKUP';

/** 2026-12-15 (requerimiento 11): por qué medio se recibió el pedido (catálogo SalesOrderMedium). En el teléfono, por omisión «Visita presencial». */
export const ORDER_MEDIUMS = ['IN_PERSON', 'PHONE', 'MESSAGE', 'EMAIL', 'OTHER'] as const;
export type OrderMedium = (typeof ORDER_MEDIUMS)[number];
export const DEFAULT_ORDER_MEDIUM: OrderMedium = 'IN_PERSON';

/** Tocar un medio: lo escoge; tocar el que ya está escogido lo quita (el campo es opcional). */
export function toggleOrderMedium(current: string | null | undefined, picked: string): string {
  return (current ?? '') === picked ? '' : picked;
}

export interface WizardState {
  /** Borrador ya guardado (null = todavía no se ha guardado el primer paso). */
  orderPublicId: string | null;
  number: string | null;
  clientPublicId: string | null;
  /** «Código · Nombre» del cliente escogido (para mostrarlo sin esperar la ficha). */
  clientLabel: string;
  /** Almacén: solo si la compañía tiene más de uno (el servidor lo pide con 400 en `warehousePublicId`). */
  warehousePublicId: string | null;
  isUrgent: boolean;
  notes: string;
  paymentMethod: string;
  paymentTerm: string;
  isConsignment: boolean;
  cart: CartLine[];
  deliveryMode: DeliveryChoice;
  consigneePublicId: string | null;
  requiredDate: string;
  authorizedByName: string;
  /** 2026-12-15: medio del pedido (IN_PERSON por omisión; '' = sin indicar). Opcional en el tipo: los pedidos guardados en el teléfono antes no lo traen. */
  orderMedium?: string;
  /** 2026-12-15 (requerimiento 9): «Confirmar parcial» encendido (la excepción; ausente = la orden se confirma completa). */
  partial?: boolean;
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
    isConsignment: false,
    cart: [],
    deliveryMode: 'DELIVERY',
    consigneePublicId: null,
    requiredDate: '',
    authorizedByName: '',
    orderMedium: DEFAULT_ORDER_MEDIUM,
  };
}

/** Escoger (o cambiar) el cliente: el consignatario del cliente anterior ya no vale; la forma de pago se prellena después, con su ficha. */
export function withClient(s: WizardState, publicId: string | null, label: string): WizardState {
  if (publicId === s.clientPublicId) return { ...s, clientLabel: label || s.clientLabel };
  return { ...s, clientPublicId: publicId, clientLabel: label, consigneePublicId: null };
}

/** Forma de pago prellenada con el término del cliente (espejo de `SalesPaymentRules.Prefill`); el cliente de consignación nace con la casilla marcada. */
export function withClientPayment(s: WizardState, clientTerm: string | null | undefined): WizardState {
  const p = prefillPayment(clientTerm);
  return { ...s, paymentMethod: p.method, paymentTerm: p.term, isConsignment: (clientTerm ?? '').trim().toUpperCase() === 'CONSIGNMENT' };
}

/** Cambiar la forma de pago: el término solo sobrevive con crédito y la consignación solo con su forma (decisión 3 del lote 222). */
export function withPaymentMethod(s: WizardState, method: string): WizardState {
  return { ...s, paymentMethod: method, paymentTerm: method === 'CREDIT' ? s.paymentTerm : '', isConsignment: method === 'CONSIGNMENT' ? s.isConsignment : false };
}

/** ¿La forma de pago del pedido cambió respecto a la del cliente? (la marca que ve la oficina). */
export function isPaymentChanged(s: WizardState, clientTerm: string | null | undefined): boolean {
  return paymentChanged(clientTerm, s.paymentMethod, s.paymentTerm);
}

// ---------------------------------------------------------------- venta por paquete (2026-12-15, requerimiento 6; copia de wizardRules.ts y espejo de SalesPackRules)

/**
 * El paquete que obliga a pedir en múltiplos: solo si el producto se vende SOLO por paquete PARA ESE CLIENTE (la regla va con el precio resuelto, 2026-12-30);
 * si no, null (de a uno). Las unidades son las del paquete de venta (`salePackQty`); si no vienen (servidor o descarga de antes), las de `packQty`.
 * Sin `sellByPack`, `packQty` es solo el empaque de despacho: no obliga a nada.
 */
export function packOf(item: Pick<CatalogItem, 'packQty' | 'sellByPack' | 'salePackQty'> | null | undefined): number | null {
  if (item?.sellByPack !== true) return null;
  if (typeof item.salePackQty === 'number' && item.salePackQty > 0) return item.salePackQty;
  return typeof item.packQty === 'number' && item.packQty > 0 ? item.packQty : null;
}

const milli = (n: number) => Math.round(n * 1000);

/** ¿La cantidad es múltiplo del paquete? Con 3 decimales, como el servidor; sin paquete, siempre sí. */
export function isPackMultiple(quantity: number, pack: number | null | undefined): boolean {
  if (!pack || pack <= 0) return true;
  const p = milli(pack);
  return p <= 0 || milli(quantity) % p === 0;
}

/** Los ejemplos del aviso: n, 2n y 3n (a 3 decimales). */
export function packExamples(pack: number): [number, number, number] {
  return [1, 2, 3].map((k) => milli(pack * k) / 1000) as [number, number, number];
}

/** El problema de paquete de una cantidad escrita: null si vale o si todavía no es un número válido (eso lo señala la cantidad); si no, el paquete. */
export function packIssue(quantityText: string, pack: number | null | undefined): number | null {
  if (!pack) return null;
  const q = parseNumber(quantityText);
  if (q === null || q <= 0) return null;
  return isPackMultiple(q, pack) ? null : pack;
}

/** El + / −: el siguiente múltiplo del paquete hacia arriba o hacia abajo desde la cantidad actual (aunque no sea múltiplo); nunca menos de 0. Sin paquete, de uno en uno. */
export function packStep(current: number, pack: number | null | undefined, delta: number): number {
  const p = pack && pack > 0 ? pack : 1;
  const k = current / p;
  const next = (delta > 0 ? Math.floor(k + 1e-9) + delta : Math.ceil(k - 1e-9) + delta) * p;
  return next < 0 ? 0 : milli(next) / 1000;
}

/** Un número para el aviso del paquete: hasta 3 decimales, sin ceros de más (6 → «6», 0.5 → «0.5»). */
export function packNumber(n: number): string {
  return String(milli(n) / 1000);
}

// ---------------------------------------------------------------- Paquetes ⇄ Unidades (2026-12-30, venta por paquete en los precios; casos V14 a V16)
// Con regla de paquete la cantidad se escribe en dos casillas amarradas. La que manda y la que viaja es siempre UNIDADES (el texto de la línea); «Paquetes» se
// calcula de ella. Sin regla hay una sola casilla, como siempre.

/** Lo que muestra «Paquetes» para las unidades escritas: unidades ÷ paquete; vacío si no hay unidades válidas o no son múltiplo (ahí sale el aviso de múltiplos). */
export function packsFromUnits(unitsText: string, pack: number | null | undefined): string {
  if (!pack || pack <= 0) return '';
  const u = parseNumber(unitsText ?? '');
  if (u === null || u <= 0 || !isPackMultiple(u, pack)) return '';
  return String(Math.round(milli(u) / milli(pack)));
}

/** Las unidades de los paquetes escritos: paquetes × paquete (a 3 decimales). Solo paquetes ENTEROS; vacío, cero o cualquier otra cosa = sin unidades (''). */
export function unitsFromPacks(packsText: string, pack: number | null | undefined): string {
  if (!pack || pack <= 0) return '';
  const clean = (packsText ?? '').trim();
  if (!/^\d+$/.test(clean)) return '';
  const k = Number(clean);
  return k <= 0 ? '' : String((k * milli(pack)) / 1000);
}

/** Lo que se deja escribir en «Paquetes»: solo dígitos (los paquetes van enteros). */
export function cleanPacksText(text: string): string {
  return (text ?? '').replace(/\D/g, '');
}

// ---------------------------------------------------------------- precio por paquete en la oferta (2026-12-30, parte 3; espejo de PackPriceRules del servidor)
//
// La oferta puede traer, además del precio por unidad, un PAQUETE CON PRECIO: N unidades por un total (unidad a $2.00, 3 por $5.00). El renglón es UNO solo, al
// precio por unidad, y el ahorro va como DESCUENTO en dinero del renglón completo: cada paquete completo ahorra (N × precio por unidad − precio del paquete) y lo
// que sobra va a precio suelto. Neto = importe − descuento; el impuesto va sobre el neto. La cuenta se hace con enteros (milésimas de unidad y diezmilésimas de
// dólar) para dar al centavo lo mismo que el servidor, con y sin conexión (caso O25). Copias idénticas en offlineSalesRules.ts y ownOrderRules.ts (esos archivos
// no pueden importar funciones de aquí): scripts/test-sales-order.mjs comprueba que las tres den lo mismo.

/** Un paquete con precio: `qty` unidades por `price` (el precio TOTAL del paquete, no por unidad). */
export interface OfferPack {
  qty: number;
  price: number;
}

/** Las dos partes de un paquete como un solo dato; null si falta alguna o las unidades no son mayores que 0. */
export function offerPack(qty: number | null | undefined, price: number | null | undefined): OfferPack | null {
  return typeof qty === 'number' && qty > 0 && typeof price === 'number' && price >= 0 ? { qty, price } : null;
}

/** El paquete con precio de un producto del catálogo (el de la oferta que dio su precio); null = no tiene. Con `packPrice`, `packQty` son las unidades de ESE paquete. */
export function offerPackOf(item: Pick<CatalogItem, 'packQty' | 'packPrice'> | null | undefined): OfferPack | null {
  return offerPack(item?.packQty, item?.packPrice);
}

/** División entera con redondeo «mitad lejos de cero» (para no negativos), como `decimal.Round(…, AwayFromZero)`. */
const roundDiv = (n: number, d: number) => Math.floor((n + d / 2) / d);

/** Paquetes COMPLETOS que hay en la cantidad (las dos a 3 decimales); lo demás, también la fracción, va suelto. */
export function fullPacks(quantity: number, packQty: number | null | undefined): number {
  if (!packQty || packQty <= 0 || !(quantity > 0)) return 0;
  const n = milli(packQty);
  return n <= 0 ? 0 : Math.floor(milli(quantity) / n);
}

/** Lo que ahorra CADA paquete completo, en diezmillonésimas de dólar (entero); 0 si el paquete no cuesta menos que sus unidades sueltas (al centavo o a 4 decimales). */
function packSaving7(unitPrice: number, pack: OfferPack): number {
  const loose = milli(pack.qty) * Math.round(unitPrice * 10_000);   // unidades × precio, exacto
  const price = Math.round(pack.price * 10_000) * 1000;
  const noSaving = price >= Math.min(roundDiv(loose, 100_000) * 100_000, roundDiv(loose, 1000) * 1000);
  return noSaving ? 0 : loose - price;
}

/** Lo que ahorra un paquete completo, en dólares (0 si no rebaja): para «sin descuento serían $6.00». */
export function packSaving(unitPrice: number | null | undefined, pack: OfferPack | null | undefined): number {
  return pack && typeof unitPrice === 'number' ? packSaving7(unitPrice, pack) / 10_000_000 : 0;
}

/**
 * El DESCUENTO POR PAQUETE del renglón completo, a centavos (mitad lejos de cero), igual que el servidor: `paquetes completos × (N × precio por unidad − precio
 * del paquete)`; 0 sin paquete, sin cantidad o si el paquete no rebaja. Unidad $2.00 y 3 por $5.00: 1, 2, 3, 6, 7 → $0, $0, $1.00, $2.00, $2.00.
 */
export function packDiscount(quantity: number | null | undefined, unitPrice: number | null | undefined, pack: OfferPack | null | undefined): number {
  if (!pack || typeof quantity !== 'number' || typeof unitPrice !== 'number') return 0;
  const packs = fullPacks(quantity, pack.qty);
  if (packs <= 0) return 0;
  const saving = packSaving7(unitPrice, pack);
  if (saving <= 0) return 0;
  // paquetes × ahorro, a centavos: la parte de centavos enteros va aparte para no perder exactitud con cantidades grandes
  const whole = Math.floor(saving / 100_000);
  return (packs * whole + roundDiv(packs * (saving - whole * 100_000), 100_000)) / 100;
}

/** Importe de un renglón: cantidad × precio, a 4 decimales como el servidor. */
export function lineAmountOf(quantity: number, unitPrice: number): number {
  return Math.round(quantity * unitPrice * 10_000) / 10_000;
}

/** El NETO de un renglón: importe − descuento por paquete. Es lo que suma el subtotal y sobre lo que va el impuesto. */
export function packNet(quantity: number, unitPrice: number, pack: OfferPack | null | undefined): number {
  return Math.round((lineAmountOf(quantity, unitPrice) - packDiscount(quantity, unitPrice, pack)) * 10_000) / 10_000;
}

/**
 * El paquete con precio que APLICA a una línea del carrito: el de la oferta, salvo que el vendedor haya escrito otro precio (precio a mano = sin descuento por
 * paquete, caso O16). Un precio escrito igual al de lista no es un ajuste: conserva el paquete, como en el servidor.
 */
export function lineOfferPack(l: Pick<CartLine, 'offerPackQty' | 'offerPackPrice' | 'typedPrice' | 'price'>): OfferPack | null {
  return isAdjustedPrice(l) ? null : offerPack(l.offerPackQty, l.offerPackPrice);
}

/** «3 por $5.00»: las dos partes del texto del paquete de una oferta. */
export function packOfferText(pack: OfferPack): { n: string; price: string } {
  return { n: packNumber(pack.qty), price: money(pack.price) };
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
    ...offerPackPart(item),
    ...floorOf(item),
  };
}

/** Parte 3: el paquete con precio de la oferta, solo si el producto lo trae (las líneas de siempre no cambian de forma). */
function offerPackPart(item: CatalogItem): Pick<CartLine, 'offerPackQty' | 'offerPackPrice'> {
  const pack = offerPackOf(item);
  return pack ? { offerPackQty: pack.qty, offerPackPrice: pack.price } : {};
}

/**
 * La línea con el paquete de la oferta al día según el catálogo. Solo si el precio de la línea es el del catálogo (una línea de un borrador retomado conserva el
 * precio y el paquete con que se guardó hasta que el servidor la vuelva a calcular al guardar).
 */
function withOfferPack(l: CartLine, item: CatalogItem): CartLine {
  if ((item.price ?? null) !== l.price) return l;
  const pack = offerPackOf(item);
  if (pack) return { ...l, offerPackQty: pack.qty, offerPackPrice: pack.price };
  if (l.offerPackQty == null && l.offerPackPrice == null) return l;
  const { offerPackQty: _q, offerPackPrice: _p, ...rest } = l;
  return rest;
}

/** Requerimiento 7: el mínimo y el ajuste del catálogo, solo si el producto los trae (las líneas de siempre no cambian de forma). */
function floorOf(item: CatalogItem): Pick<CartLine, 'minPrice' | 'priceAdjustable'> {
  return item.minPrice != null ? { minPrice: item.minPrice, priceAdjustable: item.priceAdjustable === true } : {};
}

/** La línea con el mínimo al día según el catálogo; si el catálogo ya no lo trae, se quitan el mínimo y el precio ajustado. */
function withFloor(l: CartLine, item: CatalogItem): CartLine {
  if (item.minPrice != null) return { ...l, ...floorOf(item) };
  if (l.minPrice == null && l.priceAdjustable === undefined) return l;
  const { minPrice: _m, priceAdjustable: _a, typedPrice: _t, ...rest } = l;
  return rest;
}

/** La cantidad nueva de una línea que ya está, con el paquete al día según el catálogo (una línea de un borrador retomado no lo traía). */
function withQuantity(l: CartLine, item: CatalogItem, text: string): CartLine {
  const pack = packOf(item);
  const next = pack !== null || l.packQty != null ? { ...l, quantity: text, packQty: pack } : { ...l, quantity: text };
  return withFloor(withOfferPack(next, item), item);
}

/** Texto de la cantidad de un producto en el carrito ('' = no está). */
export function cartQuantity(cart: readonly CartLine[], productPublicId: string | undefined): string {
  return cart.find((l) => l.productPublicId === productPublicId)?.quantity ?? '';
}

/** Teclear una cantidad: vacía o cero quita la línea; cualquier otro texto la agrega o la actualiza tal cual (la validación del paso señala lo inválido). */
export function setCartQuantity(cart: readonly CartLine[], item: CatalogItem, text: string): CartLine[] {
  const id = item.productPublicId ?? '';
  const trimmed = text.trim();
  const q = parseNumber(trimmed);
  if (trimmed === '' || q === 0) return cart.filter((l) => l.productPublicId !== id);
  if (cart.some((l) => l.productPublicId === id)) return cart.map((l) => (l.productPublicId === id ? withQuantity(l, item, text) : l));
  return [...cart, lineOf(item, text)];
}

/** Botones + / −: suman o restan enteros (de a paquete si se vende solo por paquete, requerimiento 6); a cero sale del carrito. */
export function stepCartQuantity(cart: readonly CartLine[], item: CatalogItem, delta: number): CartLine[] {
  const current = parseNumber(cartQuantity(cart, item.productPublicId)) ?? 0;
  const next = packStep(current, packOf(item), delta);
  return setCartQuantity(cart, item, next === 0 ? '' : String(next));
}

export function removeFromCart(cart: readonly CartLine[], productPublicId: string): CartLine[] {
  return cart.filter((l) => l.productPublicId !== productPublicId);
}

/** Piezas de un kit ajustado (la app no las ajusta todavía; se conserva para que las reglas sigan iguales a las de la web). */
export function setCartPieces(cart: readonly CartLine[], productPublicId: string, components: KitPiece[] | null): CartLine[] {
  return cart.map((l) => (l.productPublicId === productPublicId ? { ...l, components } : l));
}

/** Importe de una línea (cantidad × precio, a 4 decimales como el servidor); sin precio o sin cantidad válida = 0. Con precio ajustado, el ajustado. Solo lo CONFIRMADO (requerimiento 9). */
export function cartLineAmount(l: CartLine): number {
  const q = parseNumber(l.quantity) === null ? null : lineConfirmed(l);
  const price = effectivePrice(l);
  return q === null || price === null ? 0 : Math.round(q * price * 10_000) / 10_000;
}

/** Parte 3: el descuento por paquete de una línea del carrito (sobre lo CONFIRMADO, como el importe); 0 sin paquete con precio, sin precio o con precio a mano. */
export function cartLineDiscount(l: CartLine): number {
  const pack = lineOfferPack(l);
  if (!pack || parseNumber(l.quantity) === null) return 0;
  return packDiscount(lineConfirmed(l), effectivePrice(l), pack);
}

/** Parte 3: el NETO de una línea del carrito (importe − descuento por paquete): lo que suma el subtotal. */
export function cartLineNet(l: CartLine): number {
  return Math.round((cartLineAmount(l) - cartLineDiscount(l)) * 10_000) / 10_000;
}

/** Parte 3: paquetes completos de la oferta que entran en lo confirmado de la línea (0 sin paquete con precio o con precio a mano). */
export function cartLinePacks(l: CartLine): number {
  const pack = lineOfferPack(l);
  return pack && parseNumber(l.quantity) !== null ? fullPacks(lineConfirmed(l), pack.qty) : 0;
}

// ---------------------------------------------------------------- pedidos parciales (2026-12-15, requerimiento 9; copia de wizardRules.ts, espejo de SalesPendingConfirmRules)

/** Lo por confirmar de una línea (0 si no hay o no es un número mayor que cero). */
export function linePending(l: Pick<CartLine, 'pending'>): number {
  const p = parseNumber(l.pending ?? '');
  return p !== null && p > 0 ? p : 0;
}

/** Lo confirmado de una línea: la cantidad menos lo por confirmar (nunca negativo). */
export function lineConfirmed(l: Pick<CartLine, 'quantity' | 'pending'>): number {
  const q = parseNumber(l.quantity) ?? 0;
  return Math.max(0, Math.round((q - linePending(l)) * 1000) / 1000);
}

export function setCartPending(cart: readonly CartLine[], productPublicId: string, text: string): CartLine[] {
  return cart.map((l) => (l.productPublicId === productPublicId ? { ...l, pending: text } : l));
}

/** Encender o apagar «Confirmar parcial»: al apagarlo se borra lo por confirmar de todas las líneas (la orden vuelve a ir completa). */
export function withPartial(s: WizardState, on: boolean): WizardState {
  if (on) return { ...s, partial: true };
  return { ...s, partial: false, cart: s.cart.map(({ pending: _p, ...rest }) => rest) };
}

export type PendingIssue = 'pendingAbove' | 'pendingDecimals' | 'pendingPack' | 'pendingKit';

/** El problema de lo por confirmar de una línea (null = vale o no hay): ≥ 0, ≤ cantidad, 3 decimales, múltiplo del paquete, kit entero. */
export function pendingIssue(l: CartLine): PendingIssue | null {
  const text = (l.pending ?? '').trim();
  if (text === '') return null;
  const p = parseNumber(text);
  if (p === null || p < 0) return 'pendingAbove';
  if (p === 0) return null;
  if (decimalsOf(p) > 3) return 'pendingDecimals';
  const q = parseNumber(l.quantity);
  if (q !== null && p > q) return 'pendingAbove';
  if (l.isKit && !Number.isInteger(p)) return 'pendingKit';
  if (!isPackMultiple(p, l.packQty)) return 'pendingPack';
  return null;
}

/** Lo por confirmar del carrito: líneas, unidades y dinero (sin impuesto). */
export function cartPendingSummary(cart: readonly CartLine[]): { lines: number; units: number; amount: number } {
  let lines = 0;
  let units = 0;
  let amount = 0;
  for (const l of cart) {
    const p = Math.min(linePending(l), parseNumber(l.quantity) ?? 0);
    if (p <= 0) continue;
    lines++;
    units += p;
    const price = effectivePrice(l);
    if (price !== null) amount += p * price;
  }
  return { lines, units: Math.round(units * 1000) / 1000, amount: Math.round(amount * 100) / 100 };
}

// ---------------------------------------------------------------- ajuste del vendedor y precio mínimo (2026-12-15, requerimiento 7; copia de wizardRules.ts, espejo de SalesPriceFloorRules)

/** El precio que se cobra en la línea: el ajustado (si se escribió uno válido) o el de lista. */
export function effectivePrice(l: Pick<CartLine, 'typedPrice' | 'price'>): number | null {
  const typed = parseNumber(l.typedPrice ?? '');
  return typed !== null && typed >= 0 ? typed : l.price;
}

/** ¿Hay un precio escrito (ajustado) en la línea? */
export function hasTypedPrice(l: Pick<CartLine, 'typedPrice'>): boolean {
  const typed = parseNumber(l.typedPrice ?? '');
  return typed !== null && typed >= 0;
}

/** ¿El vendedor puede ajustar el precio de este producto? Solo con ajuste permitido y un mínimo que no pase del precio de lista. */
export function canAdjustPrice(item: Pick<CatalogItem, 'priceAdjustable' | 'minPrice' | 'price'> | null | undefined): boolean {
  return item?.priceAdjustable === true && item.minPrice != null && item.price != null && item.minPrice <= item.price;
}

/** El mínimo que incumple el precio escrito (null = sin precio escrito, igual al de lista, sin mínimo o no menor que él). Bloquea avanzar y enviar. */
export function priceFloorIssue(l: Pick<CartLine, 'typedPrice' | 'price' | 'minPrice'>): number | null {
  const typed = parseNumber(l.typedPrice ?? '');
  if (typed === null || typed < 0 || l.minPrice == null || typed === l.price) return null;
  return typed < l.minPrice ? l.minPrice : null;
}

/** El ajuste solo BAJA: el precio escrito no puede pasar del de lista (en el teléfono nadie escribe precios con `sales.price`). */
export function priceAboveListIssue(l: Pick<CartLine, 'typedPrice' | 'price'>): number | null {
  const typed = parseNumber(l.typedPrice ?? '');
  return typed !== null && l.price !== null && typed > l.price ? l.price : null;
}

/** ¿La línea lleva un precio AJUSTADO (escrito y distinto del de lista)? Para «Precio ajustado». */
export function isAdjustedPrice(l: Pick<CartLine, 'typedPrice' | 'price'>): boolean {
  const typed = parseNumber(l.typedPrice ?? '');
  return typed !== null && typed >= 0 && typed !== l.price;
}

/** Escribe (o borra) el precio ajustado de un producto del carrito, con el mínimo al día según el catálogo. */
export function setCartPrice(cart: readonly CartLine[], item: CatalogItem, text: string): CartLine[] {
  const id = item.productPublicId ?? '';
  return cart.map((l) => (l.productPublicId === id ? withFloor({ ...l, typedPrice: text }, item) : l));
}

/**
 * Lo que dice la barra del carrito: líneas, unidades y subtotal (sin IVU ni envío: esos los calcula el servidor). Parte 3: el subtotal es el NETO (ya con el
 * descuento por paquete restado) y `discount` es el ahorro por paquete de todo el carrito.
 */
export function cartSummary(cart: readonly CartLine[]): { lines: number; units: number; subtotal: number; discount: number } {
  const units = cart.reduce((acc, l) => acc + (parseNumber(l.quantity) ?? 0), 0);
  const subtotal = Math.round(cart.reduce((acc, l) => acc + cartLineNet(l), 0) * 100) / 100;
  const discount = Math.round(cart.reduce((acc, l) => acc + cartLineDiscount(l), 0) * 100) / 100;
  return { lines: cart.length, units: Math.round(units * 1000) / 1000, subtotal, discount };
}

/**
 * Las líneas para el servidor: producto, cantidad y (solo kits ajustados) sus piezas. El precio NO viaja (lo resuelve el servidor), salvo el AJUSTADO por el
 * vendedor (requerimiento 7: el servidor lo acepta entre el mínimo y el de lista, y lo rechaza con 400 por debajo del mínimo).
 */
export function cartToLines(cart: readonly CartLine[]) {
  return cart.map((l) => ({
    productPublicId: l.productPublicId,
    quantity: parseNumber(l.quantity) ?? undefined,
    ...(hasTypedPrice(l) ? { unitPrice: effectivePrice(l) ?? undefined } : {}),
    components: l.isKit && l.components ? l.components.map((c) => ({ productPublicId: c.productPublicId, quantity: parseNumber(c.quantity) ?? 0 })) : undefined,
    ...(linePending(l) > 0 ? { pendingQuantity: linePending(l) } : {}),   // requerimiento 9
  }));
}

/**
 * Tras guardar, el precio de cada línea es el que dejó el servidor (lista del cliente, general o producto). Una línea con precio ajustado conserva su precio de lista.
 * Parte 3: con el precio viene la copia del paquete de la oferta que el servidor guardó en la línea (`packPrice` con su `packQty`); sin ella, la línea queda sin
 * precio por paquete. Un servidor de antes no manda `packPrice` y la línea no cambia.
 */
export function withServerPrices(
  cart: readonly CartLine[],
  lines: readonly { productPublicId?: string; unitPrice?: number; packQty?: number | null; packPrice?: number | null }[] | null | undefined,
): CartLine[] {
  if (!lines) return [...cart];
  return cart.map((l) => {
    if (hasTypedPrice(l)) return l;
    const saved = lines.find((x) => x.productPublicId === l.productPublicId);
    if (!saved || typeof saved.unitPrice !== 'number') return l;
    const next: CartLine = { ...l, price: saved.unitPrice };
    if (!('packPrice' in saved)) return next;
    const pack = offerPack(saved.packQty, saved.packPrice);
    if (pack) return { ...next, offerPackQty: pack.qty, offerPackPrice: pack.price };
    const { offerPackQty: _q, offerPackPrice: _p, ...rest } = next;
    return rest;
  });
}

// ---------------------------------------------------------------- validación por paso

export type WizardErrorKey =
  | PaymentErrorKey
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
  | 'signatureRequired';

export interface StepContext {
  /** El cliente exige la firma de quien autoriza el pedido. */
  requiresSignature: boolean;
  /** Hay una firma dibujada (o ya subida) para el pedido. */
  hasSignature: boolean;
  /** La compañía tiene más de un almacén: hay que escoger de cuál sale el pedido. */
  needsWarehouse?: boolean;
}

/** Primer problema del paso (la clave se traduce en `SALES_ORDER.ERRORS.*`) o null. */
export function stepError(step: WizardStep, s: WizardState, ctx: StepContext = { requiresSignature: false, hasSignature: false }): WizardErrorKey | null {
  switch (step) {
    case 'CLIENT':
      if (!s.clientPublicId) return 'client';
      if (ctx.needsWarehouse && !s.warehousePublicId) return 'warehouse';
      if (s.notes.length > NOTES_MAX) return 'notes';
      return paymentError(s.paymentMethod, s.paymentTerm, s.isConsignment);
    case 'PRODUCTS':
      if (s.cart.length === 0) return 'cartEmpty';
      for (const l of s.cart) {
        const q = parseNumber(l.quantity);
        if (q === null || q <= 0) return 'quantity';
        if (decimalsOf(q) > 3) return 'quantityDecimals';
        if (l.isKit && !Number.isInteger(q)) return 'kitWhole';
        if (l.isKit && l.components?.some((c) => { const n = parseNumber(c.quantity); return n === null || n <= 0; })) return 'kitPiece';
        if (!isPackMultiple(q, l.packQty)) return 'packMultiple';   // 2026-12-15 (requerimiento 6): bloquea avanzar y enviar
        if (l.price === null) return 'noPrice';
        if (priceFloorIssue(l) !== null) return 'priceBelowMin';   // requerimiento 7: bloquea avanzar y enviar
        if (hasTypedPrice(l) && priceAboveListIssue(l) !== null) return 'priceAboveList';
        const pi = pendingIssue(l);   // requerimiento 9
        if (pi) return pi;
      }
      if (s.cart.every((l) => lineConfirmed(l) <= 0)) return 'nothingConfirmed';
      return null;
    case 'DELIVERY':
      if (s.deliveryMode === 'DELIVERY' && !s.consigneePublicId) return 'consignee';
      if (s.isConsignment && s.paymentMethod !== 'CONSIGNMENT') return 'consignmentNeedsMethod';
      return null;
    case 'AUTHORIZATION':
      if (s.authorizedByName.length > AUTHORIZED_BY_MAX) return 'authorizedByMax';
      if (ctx.requiresSignature && s.authorizedByName.trim() === '') return 'authorizedByRequired';
      if (ctx.requiresSignature && !ctx.hasSignature) return 'signatureRequired';
      return null;
  }
}

/** Antes de enviar: el primer paso que tenga un problema (para volver ahí) o null. */
export function firstInvalidStep(s: WizardState, ctx: StepContext): { step: WizardStep; error: WizardErrorKey } | null {
  for (const step of WIZARD_STEPS) {
    const error = stepError(step, s, ctx);
    if (error) return { step, error };
  }
  return null;
}

export function stepIndex(step: WizardStep): number {
  return WIZARD_STEPS.indexOf(step);
}

// ---------------------------------------------------------------- cuerpo de cada paso

/**
 * El cuerpo del POST (borrador nuevo) o del PATCH (borrador que ya existe) de un paso. En un PATCH, lo ausente no cambia y '' borra; al crear, la forma de pago vacía
 * deja que el servidor la prellene con la del cliente. CLIENT no manda productos al actualizar; desde PRODUCTS van siempre. La entrega se manda desde PRODUCTS (para
 * que el resumen ya traiga el envío); recogido quita el consignatario.
 */
export function stepRequest(step: WizardStep, s: WizardState) {
  const update = s.orderPublicId !== null;
  const fromProducts = step !== 'CLIENT';
  const fromDelivery = step === 'DELIVERY' || step === 'AUTHORIZATION';
  return {
    step,
    clientPublicId: s.clientPublicId ?? undefined,
    warehousePublicId: s.warehousePublicId ?? undefined,
    isUrgent: s.isUrgent,
    notes: s.notes,
    paymentMethod: update ? s.paymentMethod : s.paymentMethod || undefined,
    paymentTerm: update ? s.paymentTerm : s.paymentTerm || undefined,
    isConsignment: s.isConsignment,
    lines: fromProducts ? cartToLines(s.cart) : update ? undefined : [],
    deliveryMode: fromProducts ? s.deliveryMode : undefined,
    consigneePublicId: fromProducts && s.deliveryMode === 'DELIVERY' ? s.consigneePublicId ?? undefined : undefined,
    clearConsignee: fromProducts && s.deliveryMode === 'PICKUP' && update ? true : undefined,
    requiredDate: fromDelivery && s.requiredDate ? s.requiredDate : undefined,
    clearRequiredDate: fromDelivery && !s.requiredDate && update ? true : undefined,
    authorizedByName: step === 'AUTHORIZATION' ? s.authorizedByName.trim() : undefined,
    // 2026-12-15: el medio del pedido viaja en cada paso como la forma de pago (en un PATCH, '' lo quita; al crear, vacío = sin medio)
    orderMedium: update ? s.orderMedium ?? '' : s.orderMedium || undefined,
  };
}

// ---------------------------------------------------------------- resumen (lo calcula el servidor)

export interface OrderSummaryInput {
  subtotal?: number;
  taxAmount?: number;
  total?: number;
  /** 2026-12-15 (requerimiento 9): lo por confirmar en dinero (fuera del total). */
  pendingConfirmAmount?: number;
  /** 2026-12-30 (parte 3): el descuento por paquete de toda la orden; `subtotal` ya lo trae restado. */
  discountAmount?: number;
  terms?: { shippingCharge?: number; shippingTaxAmount?: number; shippingReason?: string | null; shippingReasonLabel?: string | null } | null;
}

export interface OrderSummary {
  subtotal: number;
  /** IVU de los productos más el del envío (si el envío lleva IVU). */
  tax: number;
  shipping: number;
  shippingTax: number;
  total: number;
  /** Código del porqué del envío (COMPANY_RULE, CLIENT_FREE, CLIENT_RULE, AMOUNT, PICKUP) o null si no hay regla de envío. */
  reason: string | null;
  reasonLabel: string | null;
  /** 2026-12-15 (requerimiento 9): «Por confirmar: $X» (fuera del total). */
  pendingConfirm: number;
  /** 2026-12-30 (parte 3): el ahorro por paquete de la orden (ya restado del subtotal); 0 = no hay. */
  discount: number;
}

/** Subtotal + IVU + envío = total (el total del servidor ya incluye el envío y su IVU, Lote 222). */
export function orderSummary(dto: OrderSummaryInput | null | undefined): OrderSummary {
  const shipping = dto?.terms?.shippingCharge ?? 0;
  const shippingTax = dto?.terms?.shippingTaxAmount ?? 0;
  return {
    subtotal: dto?.subtotal ?? 0,
    tax: Math.round(((dto?.taxAmount ?? 0) + shippingTax) * 100) / 100,
    shipping,
    shippingTax,
    total: dto?.total ?? 0,
    reason: dto?.terms?.shippingReason ?? null,
    reasonLabel: dto?.terms?.shippingReasonLabel ?? null,
    pendingConfirm: dto?.pendingConfirmAmount ?? 0,
    discount: dto?.discountAmount ?? 0,
  };
}

// ---------------------------------------------------------------- retomar un borrador

export interface DraftInput {
  publicId?: string;
  number?: string;
  status?: string;
  clientPublicId?: string;
  clientName?: string;
  warehousePublicId?: string;
  consigneePublicId?: string | null;
  requiredDate?: string | null;
  notes?: string | null;
  lines?: readonly { productPublicId?: string; sku?: string; productName?: string; qtyOrdered?: number; unitPrice?: number; isKit?: boolean; resolvedUnitPrice?: number | null; qtyPendingConfirm?: number; packQty?: number | null; packPrice?: number | null }[] | null;
  terms?: {
    isUrgent?: boolean;
    deliveryMode?: string;
    deliveryModeSet?: boolean;
    paymentMethod?: string | null;
    paymentTerm?: string | null;
    isConsignment?: boolean;
    authorizedByName?: string | null;
    orderMedium?: string | null;
  } | null;
}

/** Estado del pedido desde un borrador guardado (abrirlo desde «Mis pedidos»). Los precios son los que la orden ya tiene. */
export function stateFromDraft(dto: DraftInput): WizardState {
  // requerimiento 9: la cantidad es lo confirmado + lo por confirmar; con algo por confirmar, «Confirmar parcial» queda encendido
  const partial = (dto.lines ?? []).some((l) => (l.qtyPendingConfirm ?? 0) > 0);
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
      // requerimiento 7: una línea con el precio BAJADO respecto al de lista (ajuste del vendedor) vuelve con el de lista y el ajustado escrito, para no perderlo
      ...(l.resolvedUnitPrice != null && l.unitPrice != null && l.unitPrice < l.resolvedUnitPrice
        ? { price: l.resolvedUnitPrice, typedPrice: String(l.unitPrice) }
        : { price: l.unitPrice ?? null }),
      priceSource: 'ORDER',
      isKit: l.isKit === true,
      kitAdjustable: false,
      isPromotion: false,
      imagePublicId: null,
      quantity: l.qtyOrdered == null ? '' : String(Math.round((l.qtyOrdered + (l.qtyPendingConfirm ?? 0)) * 1000) / 1000),
      components: null,
      ...((l.qtyPendingConfirm ?? 0) > 0 ? { pending: String(l.qtyPendingConfirm) } : {}),
      // parte 3: la copia del paquete de la oferta con que el servidor calculó el descuento del renglón
      ...(offerPack(l.packQty, l.packPrice) ? { offerPackQty: l.packQty, offerPackPrice: l.packPrice } : {}),
    })),
    deliveryMode: dto.terms?.deliveryMode === 'PICKUP' ? 'PICKUP' : 'DELIVERY',
    consigneePublicId: dto.consigneePublicId ?? null,
    requiredDate: dto.requiredDate ?? '',
    authorizedByName: dto.terms?.authorizedByName ?? '',
    // un borrador guardado conserva lo que tiene (sin medio = sin medio; el de omisión es solo para un pedido nuevo)
    orderMedium: dto.terms?.orderMedium ?? '',
    ...(partial ? { partial: true } : {}),
  };
}

/** Dónde se retoma un borrador: sin productos → Productos; sin entrega decidida → Entrega; si no, Autorización. El paso no se guarda (decisión 1 del lote 223). */
export function resumeStep(dto: DraftInput): WizardStep {
  if (!dto.clientPublicId) return 'CLIENT';
  if ((dto.lines ?? []).length === 0) return 'PRODUCTS';
  if (!dto.terms?.deliveryModeSet) return 'DELIVERY';
  return 'AUTHORIZATION';
}

// ---------------------------------------------------------------- enviar: qué pasó

export type SubmitOutcome = 'shortage' | 'credit' | 'overdue' | 'password' | 'mfa' | 'reauth' | 'other';

export interface ApiErrorLike {
  status?: number;
  code?: string;
  title?: string;
  errors?: Record<string, string[]>;
}

/** Clasifica el error de «Enviar pedido» (status, code y campos del ProblemDetails). */
export function submitOutcome(err: ApiErrorLike | null | undefined): SubmitOutcome {
  if (!err) return 'other';
  // 409 del inventario (insufficient_stock); otro 409 (orden cancelada) no es un faltante
  if (err.code === 'insufficient_stock' || (err.status === 409 && !err.code)) return 'shortage';
  if (err.code === 'credit_exceeded') return 'credit';
  if (err.code === 'overdue_blocked') return 'overdue';   // Lote 257: facturas vencidas del cliente (overdueRules.ts)
  if (err.code === 'aal2_required') return 'reauth';
  const fields = Object.keys(err.errors ?? {}).map((k) => k.replace(/^\$\./, '').toLowerCase());
  if (err.status === 400 && fields.includes('mfacode')) return 'mfa';
  if (err.status === 400 && fields.includes('password')) return 'password';
  return 'other';
}

/** El ProblemDetails de un error de axios (o de red) en una forma sencilla: status, code, título y errores por campo. */
export function toApiError(e: unknown): ApiErrorLike & { network: boolean } {
  const res = (e as { response?: { status?: number; data?: unknown } } | null)?.response;
  if (!res) return { network: true };
  const data = (res.data ?? {}) as { title?: unknown; code?: unknown; errors?: unknown; detail?: unknown };
  const errors = data.errors && typeof data.errors === 'object' ? (data.errors as Record<string, string[]>) : undefined;
  const firstFieldMessage = errors ? Object.values(errors).flat().find((m) => typeof m === 'string' && m.trim() !== '') : undefined;
  const title = typeof data.title === 'string' && data.title.trim() ? data.title : typeof data.detail === 'string' ? data.detail : firstFieldMessage;
  return { network: false, status: res.status, code: typeof data.code === 'string' ? data.code : undefined, title, errors };
}

/** El mensaje que se muestra de un error: el del campo si lo hay (más preciso), si no el título; sin respuesta = sin señal (lo traduce la pantalla). */
export function errorMessage(err: ApiErrorLike & { network?: boolean }): string | null {
  // Lote 257: en overdue_blocked los «errores por campo» son datos (monto y días), no mensajes: vale el título
  if (err.code === 'overdue_blocked') return err.title ?? null;
  const field = err.errors ? Object.values(err.errors).flat().find((m) => typeof m === 'string' && m.trim() !== '') : undefined;
  return field ?? err.title ?? null;
}

// ---------------------------------------------------------------- reautenticación al enviar (propio del teléfono)

/** Lote 261: SESSION = sin pedir nada (modo WINDOW de la compañía con la sesión verificada; ver submitAuthRules.ts). */
export type SubmitAuth = { method: 'BIOMETRIC' } | { method: 'SESSION' } | { method: 'PASSWORD'; password: string; mfaCode: string };

/**
 * El cuerpo de POST /sales-orders/{id}/submit. BIOMETRIC: el teléfono ya validó la huella o el rostro (el servidor exige además una verificación reciente de la
 * sesión: si venció responde 403 aal2_required y se pide la contraseña). PASSWORD: la contraseña y, si la cuenta tiene MFA, el código.
 */
export function submitBody(auth: SubmitAuth, opts: { mfa: boolean; allowBackorder?: boolean; overrideCredit?: boolean; overrideOverdue?: boolean }) {
  return {
    authMethod: auth.method,
    password: auth.method === 'PASSWORD' ? auth.password : undefined,
    mfaCode: auth.method === 'PASSWORD' && opts.mfa && auth.mfaCode.trim() ? auth.mfaCode.trim() : undefined,
    allowBackorder: opts.allowBackorder || undefined,
    overrideCredit: opts.overrideCredit || undefined,
    overrideOverdue: opts.overrideOverdue || undefined,   // Lote 257: autorizar el vencido (orders.overdue_override)
  };
}

/** Qué pedir primero al tocar «Enviar pedido»: la huella si el teléfono la tiene; si no, la contraseña. */
export function firstAuthStep(biometricAvailable: boolean): 'BIOMETRIC' | 'PASSWORD' {
  return biometricAvailable ? 'BIOMETRIC' : 'PASSWORD';
}

/**
 * Después de la huella: 'send' (mandar BIOMETRIC) si se identificó; si no (canceló o falló), la contraseña. Tras un 403 aal2_required con BIOMETRIC, la contraseña.
 */
export function afterBiometric(ok: boolean): 'send' | 'password' {
  return ok ? 'send' : 'password';
}

// ---------------------------------------------------------------- firma dibujada

/** El lienzo de la firma devuelve «data:image/png;base64,…»: aquí solo el base64 (vacío = sin firma). */
export function signatureBase64(dataUrl: string | null | undefined): string {
  return (dataUrl ?? '').replace(/^data:image\/\w+;base64,/, '').trim();
}

/** ¿Qué hacer con la firma antes de enviar? Subirla si se dibujó de nuevo, quitarla si se borró la que había, nada si no cambió. */
export function signatureAction(dirty: boolean, drawn: string | null, savedFilePublicId: string | null | undefined): 'upload' | 'remove' | 'none' {
  if (!dirty) return 'none';
  if (signatureBase64(drawn) !== '') return 'upload';
  return savedFilePublicId ? 'remove' : 'none';
}

// ---------------------------------------------------------------- cliente nuevo (alta mínima)

export interface NewClientValues {
  name: string;
  legalName: string;
  contactName: string;
  phone: string;
  phoneExtension: string;
  phone2: string;
  email: string;
  merchantRegistration: string;
  physicalLine1: string;
  physicalLine2: string;
  physicalCity: string;
  physicalPostalCode: string;
  physicalState: string;
  physicalCountry: string;
  hasPostal: boolean;
  postalLine1: string;
  postalLine2: string;
  postalCity: string;
  postalPostalCode: string;
  postalState: string;
  postalCountry: string;
  paymentTerm: string;
}

export function emptyNewClient(): NewClientValues {
  return {
    name: '', legalName: '', contactName: '', phone: '', phoneExtension: '', phone2: '', email: '', merchantRegistration: '',
    physicalLine1: '', physicalLine2: '', physicalCity: '', physicalPostalCode: '', physicalState: '', physicalCountry: '',
    hasPostal: false, postalLine1: '', postalLine2: '', postalCity: '', postalPostalCode: '', postalState: '', postalCountry: '',
    paymentTerm: '',
  };
}

export type NewClientErrorKey =
  | 'nameRequired' | 'nameMax' | 'legalNameMax' | 'contactRequired' | 'contactMax' | 'phoneRequired' | 'phoneTenDigits' | 'extensionInvalid'
  | 'emailInvalid' | 'suriMax' | 'addressRequired' | 'cityRequired' | 'postalLineRequired';

const digitsOnly = (v: string) => v.replace(/\D/g, '');
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Problemas del alta mínima por campo (espejo de `ClientProspectService.CreateBasicAsync` y `ClientProspectRules`; los mensajes exactos son los del servidor). */
export function newClientIssues(v: NewClientValues): Partial<Record<keyof NewClientValues, NewClientErrorKey>> {
  const out: Partial<Record<keyof NewClientValues, NewClientErrorKey>> = {};
  if (v.name.trim() === '') out.name = 'nameRequired';
  else if (v.name.trim().length > 200) out.name = 'nameMax';
  if (v.legalName.trim().length > 250) out.legalName = 'legalNameMax';
  if (v.contactName.trim() === '') out.contactName = 'contactRequired';
  else if (v.contactName.trim().length > 150) out.contactName = 'contactMax';
  const phone = digitsOnly(v.phone);
  if (phone === '') out.phone = 'phoneRequired';
  else if (phone.length !== 10) out.phone = 'phoneTenDigits';
  const ext = v.phoneExtension.trim();
  if (ext !== '' && !/^\d{1,6}$/.test(ext)) out.phoneExtension = 'extensionInvalid';
  const phone2 = digitsOnly(v.phone2);
  if (phone2 !== '' && phone2.length !== 10) out.phone2 = 'phoneTenDigits';
  if (v.email.trim() !== '' && !EMAIL_RE.test(v.email.trim())) out.email = 'emailInvalid';
  if (v.merchantRegistration.trim().length > 50) out.merchantRegistration = 'suriMax';
  if (v.physicalLine1.trim() === '') out.physicalLine1 = 'addressRequired';
  if (v.physicalCity.trim() === '') out.physicalCity = 'cityRequired';
  if (v.hasPostal) {
    if (v.postalLine1.trim() === '') out.postalLine1 = 'postalLineRequired';
    if (v.postalCity.trim() === '') out.postalCity = 'cityRequired';
  }
  return out;
}

const opt = (v: string) => (v.trim() === '' ? undefined : v.trim());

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
  };
}

/** Fotos del alta: el registro de comerciante y el certificado de revendedor (tipos del catálogo ClientDocumentType). */
export const CLIENT_DOC_TYPES = ['MERCHANT_REGISTRATION', 'RESELLER_CERTIFICATE'] as const;
export type ClientDocType = (typeof CLIENT_DOC_TYPES)[number];

/** Una dirección en una línea: «Calle 1, Apto 2, Bayamón 00961» (lo vacío no se pinta). */
export function addressLine(a: { line1?: string | null; line2?: string | null; city?: string | null; postalCode?: string | null } | null | undefined): string {
  if (!a) return '';
  return [a.line1, a.line2, [a.city, a.postalCode].filter(Boolean).join(' ')].filter((x) => x && String(x).trim() !== '').join(', ');
}

// ---------------------------------------------------------------- «Mis pedidos» (propio del teléfono)

/** Filtros de estatus de «Mis pedidos» ('' = todos). Los códigos son los del StatusCode de la orden de venta. */
export const MY_ORDER_STATUSES = ['', 'DRAFT', 'REQUESTED', 'PARTIAL', 'SHIPPED', 'CANCELLED'] as const;
export type MyOrderStatus = (typeof MY_ORDER_STATUSES)[number];

export interface OrderRowLike {
  publicId?: string;
  number?: string;
  status?: string;
  requestedByName?: string | null;
  isUrgent?: boolean;
  awaitingClientApproval?: boolean;
  isConsignment?: boolean;
  deliveryMode?: string | null;
  hasBackorder?: boolean;
  /** 2026-12-15 (requerimiento 9): la orden tiene líneas por confirmar. */
  hasPendingConfirm?: boolean;
}

const norm = (v: string | null | undefined) => (v ?? '').trim().toLocaleLowerCase();

/**
 * ¿La orden es mía? El API no tiene (todavía) el filtro «las que yo capturé»: la lista trae `requestedByName` (quien creó la orden: nombre o, sin nombre, correo),
 * y aquí se compara con el nombre y el correo de la sesión. DEUDA: un filtro del servidor (`mine=true`) lo haría exacto (dos personas con el mismo nombre).
 */
export function isMine(row: OrderRowLike, me: { fullName?: string | null; email?: string | null } | null | undefined): boolean {
  const who = norm(row.requestedByName);
  if (!who || !me) return false;
  return who === norm(me.fullName) || who === norm(me.email);
}

export function myOrders<T extends OrderRowLike>(rows: readonly T[], me: { fullName?: string | null; email?: string | null } | null | undefined): T[] {
  return rows.filter((r) => isMine(r, me));
}

export type OrderBadge = 'URGENT' | 'AWAITING' | 'PENDING_CONFIRM' | 'CONSIGNMENT' | 'PICKUP' | 'BACKORDER';

/** Los distintivos de una orden en «Mis pedidos», en este orden. */
export function orderBadges(row: OrderRowLike): OrderBadge[] {
  const out: OrderBadge[] = [];
  if (row.isUrgent) out.push('URGENT');
  if (row.awaitingClientApproval) out.push('AWAITING');
  if (row.hasPendingConfirm) out.push('PENDING_CONFIRM');   // requerimiento 9
  if (row.isConsignment) out.push('CONSIGNMENT');
  if ((row.deliveryMode ?? '').toUpperCase() === 'PICKUP') out.push('PICKUP');
  if (row.hasBackorder) out.push('BACKORDER');
  return out;
}

// ---------------------------------------------------------------- lo «por confirmar» en «Mis pedidos» (2026-12-15, requerimiento 9)

export interface PendingLineLike {
  id?: number;
  qtyPendingConfirm?: number;
  isRemoved?: boolean;
}

/** Las líneas de la orden con algo por confirmar (sin las quitadas). */
export function pendingLines<T extends PendingLineLike>(lines: readonly T[] | null | undefined): T[] {
  return (lines ?? []).filter((l) => (l.qtyPendingConfirm ?? 0) > 0 && !l.isRemoved);
}

export type PendingQtyIssue = 'QTY_REQUIRED' | 'QTY_DECIMALS' | 'QTY_ABOVE';

/** La cantidad a confirmar o descartar: mayor que cero, 3 decimales y no más de lo que queda por confirmar. */
export function pendingQtyIssue(text: string, pending: number): PendingQtyIssue | null {
  const q = parseNumber(text.trim());
  if (q === null || q <= 0) return 'QTY_REQUIRED';
  if (decimalsOf(q) > 3) return 'QTY_DECIMALS';
  if (q > pending) return 'QTY_ABOVE';
  return null;
}

/** El cuerpo de confirmar: sin cantidad = todo lo que queda; con backorder solo si se pidió. */
export function confirmPendingBody(text: string, pending: number, allowBackorder: boolean): { quantity?: number; allowBackorder?: boolean } {
  const q = parseNumber(text.trim());
  return { ...(q !== null && q !== pending ? { quantity: q } : {}), ...(allowBackorder ? { allowBackorder: true } : {}) };
}

/** La clave del texto de cómo se confirma (ruta del servidor: DRAFT_IN_PLACE | IN_PLACE | ADDITION). */
export function pendingRouteKey(route: string | null | undefined): string {
  if (route === 'DRAFT_IN_PLACE') return 'SALES_PENDING.ROUTE_DRAFT';
  if (route === 'ADDITION') return 'SALES_PENDING.ROUTE_ADDITION';
  return 'SALES_PENDING.ROUTE_IN_PLACE';
}

/** Un borrador se sigue en el pedido (donde se quedó); lo demás solo se mira. */
export function opensWizard(row: OrderRowLike): boolean {
  return (row.status ?? '').toUpperCase() === 'DRAFT';
}

/** Dinero con dos decimales y separador de miles: 1234.5 → «$1,234.50» (igual en es y en, como el resto de la app). */
export function money(n: number | null | undefined): string {
  const v = Math.round((n ?? 0) * 100) / 100;
  const sign = v < 0 ? '-' : '';
  const [int, dec] = Math.abs(v).toFixed(2).split('.');
  return `${sign}$${int.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${dec}`;
}

/** Fecha requerida escrita a mano: vacía o AAAA-MM-DD válida (lo que pide el servidor). */
export function requiredDateValid(text: string): boolean {
  const v = text.trim();
  if (v === '') return true;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}
