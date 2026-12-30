// Lote 223 (P3) — paso 2 del pedido guiado: los PRODUCTOS. Pestañas por marca (las del catálogo: solo marcas con productos activos; los sin marca al final);
// arriba de cada marca sus ofertas vigentes como tarjetas con foto, precio y + / −; debajo la lista completa de la marca (SKU, nombre, precio de la lista del
// cliente o la general) con su casilla de cantidad: teclear una cantidad agrega la línea. El carrito (`CartBar`) va fijo abajo; tocarlo muestra las líneas para
// corregir o quitar, y un kit muestra sus piezas (`KitLineBlock`). El vendedor no teclea precios.
// Lote 229: las tarjetas de oferta dicen de qué oferta salen y hasta cuándo valen («sin fecha de fin» si no tienen); un precio de oferta lleva el chip «Oferta»;
// los avisos del servidor (dos ofertas a la vez, oferta más cara que la lista general) salen discretos junto al precio y en el carrito; un kit de oferta solo
// sale como tarjeta.
// Lote 235: cada renglón (lista, tarjeta de oferta y carrito) dice «Disponible: N» en el almacén de la orden, marca en rojo lo que quedaría en backorder si se
// pide de más (no bloquea) y, si otro almacén tiene, la nota «Hay disponible en …» (`StockInfo`).
// 2026-12-30: un producto que se vende solo por paquete PARA ESE CLIENTE lleva dos casillas amarradas, «Paquetes» y «Unidades», y + / − de a paquete (`PackQtyFields`).
// Lote 236: el kit de oferta (tarjeta y carrito) dice «Se pueden armar: N» con su desglose por pieza; si en el carrito se cambió una pieza, el desglose usa la real.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useCan } from '../../../kernel/access'
import { applyProblemDetails } from '../../../kernel/api/problem'
import { useFormat } from '../../../kernel/format'
import { useT } from '../../../kernel/i18n'
import { Chip, EmptyState, matchesQ, QBox, Spinner, Tabs, ZoomPhoto } from '../../../kernel/ui'
import { useStoredFileUrl } from '../../orders/api'
import { StoredImage, useProductPhotosEnabled } from '../../warehouse/StoredImage'
import { KitLineBlock } from '../KitLineBlock'
import { LinePackMath, PackOfferHint } from '../PackDiscountParts'
import { packSaves, pricedPackOf } from '../packDiscountRules'
import { PackError, PackQtyFields } from '../PackQtyFields'
import type { SalesOrderDto } from '../salesApi'
import { parseNumber } from '../salesRules'
import { StockInfo } from '../StockInfo'
import { orderKitPieces, type KitPieceInput, type StockInput } from '../stockRules'
import { CartLinePriceInfo, PriceNoticeList } from './PriceNotices'
import { itemNotices } from './priceSource'
import { usePriceNoticeText } from '../priceText'
import { useSalesCatalog, type SalesCatalogBrandDto, type SalesCatalogItemDto } from './wizardApi'
import {
  canAdjustPrice,
  cartLineAmount,
  cartLinePack,
  cartPendingAmount,
  cartPendingSummary,
  cartQuantity,
  cartSavings,
  cartSummary,
  effectivePrice,
  isAdjustedPrice,
  isManualPrice,
  lineConfirmed,
  linePending,
  packOf,
  pendingIssue,
  priceAboveListIssue,
  priceFloorIssue,
  removeFromCart,
  setCartPending,
  setCartPieces,
  setCartPrice,
  setCartQuantity,
  stepCartQuantity,
  withPartial,
  type CartLine,
  type WizardState,
} from './wizardRules'

const NO_BRAND = '__none__'
const ALL_BRANDS = '__all__'
const brandKey = (b: SalesCatalogBrandDto) => b.brand ?? NO_BRAND

export interface ProductsStepProps {
  state: WizardState
  onChange: (next: (s: WizardState) => WizardState) => void
  /** Lote 235: lo disponible por producto y almacén (GET /sales-orders/stock) y el almacén de la orden. Sin ellos no se pinta el disponible. */
  stock?: StockInput | null
  warehouseId?: string | null
}

function PriceText({ item }: { item: SalesCatalogItemDto }) {
  const t = useT()
  const f = useFormat()
  if (item.price == null) return <span className="wz-noprice">{t('salesWizard.products.noPrice')}</span>
  return <span className="mono">{f.money(item.price)}</span>
}

/**
 * Cuadrito con la foto del producto, ya resuelta por el catálogo (Lote 229: la del renglón de la oferta o la lista → la del producto → la de la primera pieza
 * con foto si es un kit). Lote 240: se amplía con un CLIC (no al pasar el mouse); si la compañía no maneja fotos no se pinta nada, ni el recuadro vacío.
 */
function ProductThumb({ item }: { item: SalesCatalogItemDto }) {
  const enabled = useProductPhotosEnabled()
  const url = useStoredFileUrl(enabled ? item.imagePublicId : null).data
  if (!enabled) return null
  if (!item.imagePublicId || !url) return <span className="wz-thumb blank" aria-hidden="true" />
  return (
    <span className="wz-thumb">
      <ZoomPhoto src={url} alt={item.name ?? item.sku ?? ''} />
    </span>
  )
}

/** 2026-12-15 (requerimiento 6): «Paquete de N» en chico (solo si se vende solo por paquete). */
function PackHint({ pack }: { pack: number | null }) {
  const t = useT()
  const f = useFormat()
  if (!pack) return null
  return <span className="help wz-pack">{t('salesWizard.products.packOf', { n: f.number(pack) })}</span>
}

/** 2026-12-30 (parte 3): cómo se vende el producto: «Paquete de 3 por $5.00» si la oferta que ganó tiene precio por paquete; si no, «Paquete de N» cuando es solo por paquete. */
function SaleHint({ item }: { item: SalesCatalogItemDto }) {
  const priced = pricedPackOf(item.price, item)
  return packSaves(priced) ? <PackOfferHint pack={priced} packOnly={item.packOnly} /> : <PackHint pack={packOf(item)} />
}

/** La cuenta del renglón que ya está en el carrito (solo con precio por paquete). */
function CartPackMath({ line, partial = false }: { line: CartLine | undefined; partial?: boolean }) {
  if (!line) return null
  return <LinePackMath quantity={partial ? lineConfirmed(line, true) : parseNumber(line.quantity)} unitPrice={effectivePrice(line)} pack={cartLinePack(line)} />
}

/**
 * 2026-12-15 (requerimiento 7): bajo el precio editable de una combinación producto + cliente con mínimo, «Mínimo: $X» y, en rojo, el error si el precio escrito
 * baja del mínimo (o, sin `sales.price`, si sube del de lista: el ajuste solo baja). Ambos bloquean avanzar y someter.
 */
function PriceFloorError({ sku, line, canPrice }: { sku: string; line: CartLine | undefined; canPrice: boolean }) {
  const t = useT()
  const f = useFormat()
  if (!line || line.minPrice == null) return null
  const below = priceFloorIssue(line)
  const above = canPrice ? null : priceAboveListIssue(line)
  if (below === null && above === null) return null
  return (
    <p className="ferr wz-floor-err" role="alert">
      {below !== null ? t('salesWizard.products.belowMin', { sku, min: f.money(below) }) : t('salesWizard.products.aboveList', { sku, price: f.money(above ?? 0) })}
    </p>
  )
}

/** Solo dígitos y un punto decimal (hasta 4 decimales, como el precio del servidor). */
function decimalText(text: string): string {
  const t = text.replace(/[^\d.]/g, '')
  const [int = '', ...rest] = t.split('.')
  return rest.length === 0 ? int : `${int}.${rest.join('').slice(0, 4)}`
}

function OfferCard({ item, line, quantity, onStep, onSet, stock, warehouseId, pieces }: { item: SalesCatalogItemDto; line: CartLine | undefined; quantity: string; onStep: (delta: number) => void; onSet: (text: string) => void; stock?: StockInput | null; warehouseId?: string | null; pieces?: readonly KitPieceInput[] | null }) {
  const t = useT()
  const noticeText = usePriceNoticeText()
  const f = useFormat()
  const name = item.name ?? item.sku ?? ''
  const canSell = item.price != null
  const pack = packOf(item)
  return (
    <li className={`wz-offer${quantity ? ' on' : ''}`}>
      <StoredImage publicId={item.imagePublicId} alt={t('salesWizard.products.offerPhoto', { name })} className="wz-offer-img" emptyClassName="wz-offer-img empty" />
      <div className="wz-offer-body">
        <Chip tone="cod">{t('salesWizard.products.offer')}</Chip>
        <b>{name}</b>
        <span className="help">{item.sku}</span>
        <SaleHint item={item} />
        {/* Lote 229: la oferta de donde sale (nombre y «válida hasta …» o «sin fecha de fin») */}
        {item.offerName && <span className="wz-offer-when">{item.offerName}</span>}
        {item.offerPublicId && (
          <span className={`wz-offer-when${item.offerValidTo ? '' : ' open'}`}>
            {item.offerValidTo ? t('salesWizard.products.validUntil', { date: f.date(item.offerValidTo) }) : t('salesWizard.products.noEndDate')}
          </span>
        )}
        <span className="wz-price-wrap">
          <PriceText item={item} />
          {item.offerPrice != null && item.price != null && item.priceSource !== 'OFFER' && item.offerPrice !== item.price && (
            <span className="help">{t('salesWizard.products.negotiatedWins', { offer: f.money(item.offerPrice) })}</span>
          )}
          <PriceNoticeList notices={itemNotices(item, noticeText)} label={t('salesWizard.products.notices', { sku: item.sku ?? '' })} />
        </span>
        <StockInfo stock={stock} warehousePublicId={warehouseId} productPublicId={item.productPublicId} quantity={quantity} pieces={pieces} />
        <PackError className="wz-pack-err" sku={item.sku ?? ''} pack={pack} quantity={quantity} />
        <CartPackMath line={line} />
      </div>
      {pack ? (
        <PackQtyFields sku={item.sku ?? ''} name={name} pack={pack} quantity={quantity} disabled={!canSell} onSet={onSet} />
      ) : (
        <div className="wz-stepper">
          <button type="button" className="btn sm" aria-label={t('salesWizard.products.less', { name })} disabled={!canSell || !quantity} onClick={() => onStep(-1)}>−</button>
          <input aria-label={t('salesWizard.products.qtyOf', { sku: item.sku ?? '' })} inputMode="decimal" className="wz-qty" value={quantity} disabled={!canSell} onChange={(e) => onSet(e.target.value)} />
          <button type="button" className="btn sm" aria-label={t('salesWizard.products.more', { name })} disabled={!canSell} onClick={() => onStep(1)}>+</button>
        </div>
      )}
    </li>
  )
}

export function ProductsStep({ state, onChange, stock, warehouseId }: ProductsStepProps) {
  const t = useT()
  const f = useFormat()
  const noticeText = usePriceNoticeText()
  const catalog = useSalesCatalog(state.clientPublicId)
  const canPrice = useCan('sales.price')
  const brands = useMemo(() => (catalog.data?.brands ?? []).filter((b) => (b.offers ?? []).length + (b.products ?? []).length > 0), [catalog.data])
  // Requerimiento ventas 4: «Todos» es la pestaña por omisión (todas las marcas); escoger una marca filtra
  const [tab, setTab] = useState<string>(ALL_BRANDS)
  const [q, setQ] = useState('')
  // la marca escogida; si ya no está (otro cliente, catálogo nuevo) o es «Todos», undefined = todas las marcas
  const current = tab === ALL_BRANDS ? undefined : brands.find((b) => brandKey(b) === tab)
  // con texto en el buscador se busca en TODAS las marcas (productos y ofertas); sin texto, la lista de la marca escogida
  const searching = q.trim() !== '' || !current
  const products = useMemo(
    // Lote 229: un kit de oferta solo sale como tarjeta (no en la lista de la marca)
    () => (searching ? brands.flatMap((b) => b.products ?? []) : current?.products ?? []).filter((p) => !p.isOfferKit && matchesQ(q, p.sku ?? '', p.name ?? '')),
    [brands, current, q, searching],
  )
  const offers = useMemo(
    () => (searching ? brands.flatMap((b) => b.offers ?? []) : current?.offers ?? []).filter((o) => matchesQ(q, o.sku ?? '', o.name ?? '')),
    [brands, current, q, searching],
  )
  // al entrar al paso el buscador toma el foco
  const searchRef = useRef<HTMLDivElement>(null)
  const ready = catalog.isSuccess && brands.length > 0
  useEffect(() => {
    if (ready) searchRef.current?.querySelector('input')?.focus()
  }, [ready])

  const set = (item: SalesCatalogItemDto, text: string) => onChange((s) => ({ ...s, cart: setCartQuantity(s.cart, item, text) }))
  const step = (item: SalesCatalogItemDto, delta: number) => onChange((s) => ({ ...s, cart: stepCartQuantity(s.cart, item, delta) }))

  return (
    <section className="wz-step" aria-labelledby="wz-step-title">
      <h2 id="wz-step-title">{t('salesWizard.products.title')}</h2>
      {catalog.isError ? (
        <p className="ferr" role="alert">{applyProblemDetails(catalog.error).title}</p>
      ) : catalog.isPending ? (
        <Spinner block />
      ) : brands.length === 0 ? (
        <EmptyState title={t('salesWizard.products.empty')} />
      ) : (
        <>
          <Tabs
            label={t('salesWizard.products.brands')}
            value={current ? brandKey(current) : ALL_BRANDS}
            onChange={(k) => (setTab(k), setQ(''))}
            tabs={[{ key: ALL_BRANDS, label: t('salesWizard.products.allTab') }, ...brands.map((b) => ({ key: brandKey(b), label: b.brand ?? t('salesWizard.products.noBrand') }))]}
          />
          {offers.length > 0 && (
            <>
              <h3 className="wz-sub">{t('salesWizard.products.offers')}</h3>
              <ul className="wz-offers" aria-label={t('salesWizard.products.offersOf', { brand: searching ? t('salesWizard.products.allBrands') : current?.brand ?? t('salesWizard.products.noBrand') })}>
                {offers.map((o) => (
                  <OfferCard key={o.productPublicId} item={o} line={state.cart.find((l) => l.productPublicId === o.productPublicId)} quantity={cartQuantity(state.cart, o.productPublicId)} onStep={(d) => step(o, d)} onSet={(text) => set(o, text)} stock={stock} warehouseId={warehouseId} pieces={state.cart.find((l) => l.productPublicId === o.productPublicId)?.components} />
                ))}
              </ul>
            </>
          )}
          <h3 className="wz-sub">{t('salesWizard.products.all')}</h3>
          <div ref={searchRef}>
            <QBox value={q} onChange={setQ} placeholder={t('salesWizard.products.search')} />
          </div>
          {products.length === 0 ? (
            offers.length > 0 ? null : <p className="help" role="status">{t(searching ? 'salesWizard.products.noMatchAll' : 'salesWizard.products.noProductsInBrand')}</p>
          ) : (
            <ul className="wz-prods" aria-label={t('salesWizard.products.listOf', { brand: searching ? t('salesWizard.products.allBrands') : current?.brand ?? t('salesWizard.products.noBrand') })}>
              {products.map((p) => {
                const qty = cartQuantity(state.cart, p.productPublicId)
                const pack = packOf(p)
                // requerimiento 7: el precio se edita con sales.price o, sin él, en la combinación producto + cliente con ajuste permitido (solo hacia abajo)
                const editablePrice = p.price != null && (canPrice || canAdjustPrice(p))
                const cartLine = state.cart.find((l) => l.productPublicId === p.productPublicId)
                return (
                  <li key={p.productPublicId} className={`wz-prod${qty ? ' on' : ''}`}>
                    <ProductThumb item={p} />
                    <div className="wz-prod-main">
                      <b className="mono">{p.sku}</b>
                      <span>{p.name}</span>
                      <SaleHint item={p} />
                      {p.isKit && <Chip tone="neutral">{t('sales.kit.badge')}</Chip>}
                      <PriceNoticeList notices={itemNotices(p, noticeText)} label={t('salesWizard.products.notices', { sku: p.sku ?? '' })} />
                      <StockInfo stock={stock} warehousePublicId={warehouseId} productPublicId={p.productPublicId} quantity={qty} />
                      {/* requerimiento 7: el mínimo de la combinación, bajo el nombre (no alarga la columna del precio) */}
                      {editablePrice && p.minPrice != null && <span className="help wz-floor-min">{t('salesWizard.products.minPrice', { price: f.money(p.minPrice) })}</span>}
                    </div>
                    {/* 2026-12-30: se vende solo por paquete a este cliente = «Paquetes» y «Unidades» amarradas; si no, la casilla de siempre */}
                    {pack ? (
                      <PackQtyFields sku={p.sku ?? ''} name={p.name ?? p.sku ?? ''} pack={pack} quantity={qty} disabled={p.price == null && !canPrice} onSet={(text) => set(p, text)} />
                    ) : (
                      <input
                        aria-label={t('salesWizard.products.qtyOf', { sku: p.sku ?? '' })}
                        inputMode="numeric"
                        className="wz-qty"
                        placeholder={t('salesWizard.products.qtyPlaceholder')}
                        value={qty}
                        disabled={p.price == null && !canPrice}
                        onChange={(e) => set(p, e.target.value.replace(/\D/g, ''))}
                      />
                    )}
                    {p.price == null && canPrice ? (
                      <label className="wz-money">
                        <span aria-hidden="true">$</span>
                        <input
                          aria-label={t('salesWizard.products.priceOf', { sku: p.sku ?? '' })}
                          inputMode="decimal"
                          className="wz-qty wz-price"
                          placeholder={t('salesWizard.products.pricePlaceholder')}
                          value={state.cart.find((l) => l.productPublicId === p.productPublicId)?.typedPrice ?? ''}
                          disabled={!qty}
                          onChange={(e) => onChange((s) => ({ ...s, cart: setCartPrice(s.cart, p.productPublicId ?? '', decimalText(e.target.value)) }))}
                        />
                      </label>
                    ) : (
                      // Lote 229: si el precio sale de una oferta, se dice con el chip «Oferta» (su nombre al pasar el mouse)
                      <span className="wz-price-wrap">
                        <PriceText item={p} />
                        {p.priceSource === 'OFFER' && (
                          <Chip tone="cod" title={p.offerName ? t('salesWizard.products.priceFromOffer', { name: p.offerName }) : undefined}>
                            {t('salesWizard.products.offerPriceChip')}
                          </Chip>
                        )}
                        {p.priceSource === 'CHAIN_LIST' && <Chip tone="deliv">{t('salesWizard.cart.originChain', { name: p.chainName ?? '' })}</Chip>}
                        {p.priceSource === 'CLIENT_LIST' && <Chip tone="deliv">{t('salesWizard.cart.originClient')}</Chip>}
                        {/* Lote 249 (E-01): quien tiene sales.price también escribe el precio de un producto CON precio de lista; el de lista queda al lado.
                            Requerimiento 7: también el vendedor sin él, en la combinación con ajuste permitido (hasta el mínimo). */}
                        {editablePrice && (
                          <label className="wz-money">
                            <span aria-hidden="true">$</span>
                            <input
                              aria-label={t('salesWizard.products.priceOf', { sku: p.sku ?? '' })}
                              inputMode="decimal"
                              className="wz-qty wz-price"
                              placeholder={t('salesWizard.products.priceOverridePlaceholder')}
                              value={cartLine?.typedPrice ?? ''}
                              disabled={!qty}
                              aria-invalid={cartLine && (priceFloorIssue(cartLine) !== null || (!canPrice && cartLine.minPrice != null && priceAboveListIssue(cartLine) !== null)) ? true : undefined}
                              onChange={(e) => onChange((s) => ({ ...s, cart: setCartPrice(s.cart, p.productPublicId ?? '', decimalText(e.target.value), p) }))}
                            />
                          </label>
                        )}
                        {cartLine && isAdjustedPrice(cartLine) ? (
                          <Chip tone="warn" title={t('salesWizard.products.adjustedPriceHelp', { price: f.money(p.price ?? 0) })}>{t('salesWizard.products.adjustedPrice')}</Chip>
                        ) : cartLine && isManualPrice(cartLine, p.price) ? (
                          <Chip tone="warn" title={t('salesWizard.products.manualPriceHelp', { price: f.money(p.price ?? 0) })}>{t('salesWizard.products.manualPrice')}</Chip>
                        ) : null}
                      </span>
                    )}
                    <PackError className="wz-pack-err" sku={p.sku ?? ''} pack={pack} quantity={qty} />
                    <CartPackMath line={cartLine} />
                    {editablePrice && <PriceFloorError sku={p.sku ?? ''} line={cartLine} canPrice={canPrice} />}
                  </li>
                )
              })}
            </ul>
          )}
        </>
      )}
    </section>
  )
}

/**
 * 2026-12-15 (requerimiento 9): con «Confirmar parcial», bajo cada línea del carrito: cuánto queda POR CONFIRMAR (casilla), lo confirmado y lo por confirmar en
 * dinero; en rojo el problema (más que la cantidad, decimales, paquete, kit entero), que bloquea avanzar y someter.
 */
function PendingControl({ line, onPending }: { line: CartLine; onPending: (text: string) => void }) {
  const t = useT()
  const f = useFormat()
  const issue = pendingIssue(line, true)
  const pending = linePending(line, true)
  const amount = cartPendingAmount(line, true)
  return (
    <div className="wz-pending-row">
      <label className="wz-pending">
        <span>{t('salesWizard.partial.pendingLabel')}</span>
        <input
          aria-label={t('salesWizard.partial.pendingOf', { sku: line.sku })}
          inputMode="decimal"
          className="wz-qty"
          placeholder="0"
          value={line.pending ?? ''}
          aria-invalid={issue ? true : undefined}
          onChange={(e) => onPending(e.target.value.replace(/[^\d.]/g, ''))}
        />
      </label>
      <span className="help">{t('salesWizard.partial.confirmedQty', { n: f.number(lineConfirmed(line, true)) })}</span>
      {pending > 0 && effectivePrice(line) != null && <Chip tone="warn">{t('salesWizard.partial.pendingAmount', { amount: f.money(amount) })}</Chip>}
      {issue && (
        <p className="ferr wz-pending-err" role="alert">
          {t(`salesWizard.errors.${issue}`, { sku: line.sku })}
        </p>
      )}
    </div>
  )
}

/** El carrito fijo abajo: conteo y subtotal; abierto, las líneas para corregir la cantidad o quitar, y las piezas de los kits. */
export function CartBar({ state, onChange, saved, stock, warehouseId }: { state: WizardState; onChange: (next: (s: WizardState) => WizardState) => void; saved: SalesOrderDto | null; stock?: StockInput | null; warehouseId?: string | null }) {
  const t = useT()
  const f = useFormat()
  const [open, setOpen] = useState(false)
  const partial = state.partial === true
  const sum = cartSummary(state.cart, partial)
  const pendingSum = cartPendingSummary(state.cart, partial)
  const savings = cartSavings(state.cart, partial)
  const setQty = (l: CartLine, text: string) =>
    onChange((s) => ({ ...s, cart: s.cart.map((x) => (x.productPublicId === l.productPublicId ? { ...x, quantity: text } : x)) }))
  return (
    <div className="wz-cart">
      <button type="button" className="btn block wz-cart-toggle" aria-expanded={open} aria-controls="wz-cart-lines" onClick={() => setOpen((v) => !v)}>
        <span>{t('salesWizard.cart.summary', { lines: sum.lines, units: f.number(sum.units) })}</span>
        <span className="pkd-cartsum">
          {savings > 0 && <span>{t('packDiscount.savesChip', { amount: f.money(savings) })}</span>}
          <b className="mono">{f.money(sum.subtotal)}</b>
        </span>
        {pendingSum.lines > 0 && <Chip tone="warn">{t('salesWizard.partial.barPending', { amount: f.money(pendingSum.amount) })}</Chip>}
        <span className="help">{open ? t('salesWizard.cart.hide') : t('salesWizard.cart.show')}</span>
      </button>
      {open && (
        <div id="wz-cart-lines" className="wz-cart-lines" role="region" aria-label={t('salesWizard.cart.title')}>
          {/* requerimiento 9: la excepción, apagada por omisión (la orden se confirma completa) */}
          {state.cart.length > 0 && (
            <div className="wz-partial">
              <label className="wz-partial-toggle">
                <input type="checkbox" role="switch" checked={partial} onChange={(e) => onChange((s) => withPartial(s, e.target.checked))} />
                <span>{t('salesWizard.partial.toggle')}</span>
              </label>
              <span className="help">{t(partial ? 'salesWizard.partial.helpOn' : 'salesWizard.partial.helpOff')}</span>
            </div>
          )}
          {state.cart.length === 0 ? (
            <p className="help">{t('salesWizard.cart.empty')}</p>
          ) : (
            <ul>
              {state.cart.map((l) => (
                <li key={l.productPublicId} className="wz-cart-line">
                  <div className="wz-prod-main">
                    <b className="mono">{l.sku}</b>
                    <span>{l.name}</span>
                    {packSaves(cartLinePack(l)) ? <PackOfferHint pack={cartLinePack(l)} packOnly={!!l.packQty} /> : <PackHint pack={l.packQty ?? null} />}
                  </div>
                  {l.packQty ? (
                    <PackQtyFields sku={l.sku} name={l.name || l.sku} pack={l.packQty} quantity={l.quantity} keepOne onSet={(text) => setQty(l, text)} />
                  ) : (
                    <input aria-label={t('salesWizard.products.qtyOf', { sku: l.sku })} inputMode="decimal" className="wz-qty" value={l.quantity} onChange={(e) => setQty(l, e.target.value)} />
                  )}
                  <span className="mono wz-amount">{l.price == null ? '—' : f.money(cartLineAmount(l, partial))}</span>
                  <button type="button" className="btn sm" onClick={() => onChange((s) => ({ ...s, cart: removeFromCart(s.cart, l.productPublicId) }))} aria-label={t('salesWizard.cart.removeOf', { sku: l.sku })}>
                    {t('salesWizard.cart.remove')}
                  </button>
                  <CartPackMath line={l} partial={partial} />
                  {partial && <PendingControl line={l} onPending={(text) => onChange((s) => ({ ...s, cart: setCartPending(s.cart, l.productPublicId, text) }))} />}
                  <PackError className="wz-pack-err" sku={l.sku} pack={l.packQty ?? null} quantity={l.quantity} />
                  <StockInfo stock={stock} warehousePublicId={warehouseId} productPublicId={l.productPublicId} quantity={partial ? String(lineConfirmed(l, true)) : l.quantity} pieces={orderKitPieces(l.components, saved?.lines?.find((x) => x.productPublicId === l.productPublicId))} />
                  <CartLinePriceInfo productPublicId={l.productPublicId} sku={l.sku} clientPublicId={state.clientPublicId} saved={saved} />
                  {l.isKit && (
                    <KitLineBlock
                      line={{ key: 0, productPublicId: l.productPublicId, sku: l.sku, name: l.name, listPrice: l.price, quantity: l.quantity, price: '', isKit: true, components: l.components }}
                      saved={saved?.lines?.find((x) => x.productPublicId === l.productPublicId)}
                      onPieces={(pieces) => onChange((s) => ({ ...s, cart: setCartPieces(s.cart, l.productPublicId, pieces) }))}
                    />
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
