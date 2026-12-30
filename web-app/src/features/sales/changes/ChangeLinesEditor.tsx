// Lote 249 — paso «Líneas» de la modificación: por cada línea de la orden, su posición (lo recolectado, lo empacado, lo que ya salió y lo facturado), el MÍNIMO al que
// se puede bajar y, si algo la bloquea, el motivo EXACTO; cantidad, precio (sales.price, con el de lista al lado) e IVU manual (sales.tax, con motivo); agregar y quitar.
import { useCan } from '../../../kernel/access'
import { useFormat } from '../../../kernel/format'
import { useLang, useT } from '../../../kernel/i18n'
import { Chip } from '../../../kernel/ui'
import { ProductPicker } from '../../warehouse/pickers'
import { LinePackMath, PackOfferHint } from '../PackDiscountParts'
import { agreedPack, pricedPackOf, type OfferPack } from '../packDiscountRules'
import { PackError, PackQtyFields } from '../PackQtyFields'
import { parseNumber } from '../salesRules'
import type { SalesOrderDto } from '../salesApi'
import { isLineLocked, lineError, minQuantity, serverText, type AddedLine, type ChangeDraft, type LineEdit } from './changeRules'
import type { EditOptionsDto } from './changesApi'
import './changes.css'

let nextAddedKey = 1

/** Lo que hace falta del catálogo del pedido para la cuenta de una línea. */
export interface PricedItem {
  price?: number | null
  packQty?: number | null
  packPrice?: number | null
}

/** El precio que se va a cobrar por un producto que se agrega: el escrito o el de hoy para el cliente (el del catálogo; si no está, el de la ficha). */
function addedPrice(line: AddedLine, item: PricedItem | null): number | null {
  return line.price.trim() === '' ? item?.price ?? line.listPrice : parseNumber(line.price)
}

/** 2026-12-30 (parte 3): bajo un producto que se agrega (también en la orden de adición), el paquete con precio de su oferta y la cuenta. */
export function AddedPackMath({ line, item, packOnly }: { line: AddedLine; item: PricedItem | null; packOnly: boolean }) {
  const price = addedPrice(line, item)
  const pack = agreedPack(price, item ? { price: item.price ?? null, pack: pricedPackOf(item.price, item) } : null, null)
  return (
    <>
      <PackOfferHint pack={pack} packOnly={packOnly} />
      <LinePackMath quantity={parseNumber(line.quantity)} unitPrice={price} pack={pack} />
    </>
  )
}

/**
 * El paquete con precio de una línea de la orden con lo que se está escribiendo (espejo del servidor): si el precio no cambia, la copia que ya lleva (aunque la oferta haya
 * terminado); si cambia al precio de hoy, el de hoy; con cualquier otro precio, ninguno.
 */
function editedPack(pos: { unitPrice?: number; packQty?: number | null; packPrice?: number | null }, price: number | null, item: PricedItem | null): OfferPack | null {
  if (price === null || price === pos.unitPrice) return pricedPackOf(pos.unitPrice, pos)
  return agreedPack(price, item ? { price: item.price ?? null, pack: pricedPackOf(item.price, item) } : null, null)
}

/** La cantidad de un producto que se agrega (también en la orden de adición): «Paquetes» y «Unidades» si se vende solo por paquete; si no, una casilla. */
export function AddedQty({ id, line, pack, onQuantity }: { id: string; line: AddedLine; pack: number | null; onQuantity: (quantity: string) => void }) {
  const t = useT()
  if (pack) return <PackQtyFields fill sku={line.sku} name={line.name || line.sku} pack={pack} quantity={line.quantity} onSet={onQuantity} />
  return (
    <>
      <label htmlFor={id}>{t('salesChanges.line.qty')}</label>
      <input id={id} inputMode="decimal" value={line.quantity} onChange={(ev) => onQuantity(ev.target.value)} />
    </>
  )
}

export function ChangeLinesEditor({ order, opts, draft, onDraft, reopen, salePackOf, itemOf = () => null, allowBackorder, onAllowBackorder }: {
  order: SalesOrderDto
  opts: EditOptionsDto
  draft: ChangeDraft
  onDraft: (next: (d: ChangeDraft) => ChangeDraft) => void
  /** Se va a reabrir el empaque: el mínimo baja a lo que ya salió. */
  reopen: boolean
  /** 2026-12-30: el paquete de venta del producto para el cliente de la orden (null = se vende suelto): «Paquetes» y «Unidades» amarradas. */
  salePackOf: (productPublicId: string | null | undefined) => number | null
  /** 2026-12-30 (parte 3): el renglón del catálogo del cliente: el precio de hoy y el paquete con precio de su oferta (null = no está). */
  itemOf?: (productPublicId: string | null | undefined) => PricedItem | null
  allowBackorder: boolean
  onAllowBackorder: (v: boolean) => void
}) {
  const t = useT()
  const lang = useLang()
  const f = useFormat()
  const canPrice = useCan('sales.price')
  const canTax = useCan('sales.tax')
  const orderLines = order.lines ?? []
  const edit = (lineId: number, patch: Partial<LineEdit>) =>
    onDraft((d) => ({ ...d, edits: { ...d.edits, [lineId]: { ...d.edits[lineId], ...patch } } }))
  const setAdded = (key: number, patch: Partial<AddedLine>) => onDraft((d) => ({ ...d, added: d.added.map((a) => (a.key === key ? { ...a, ...patch } : a)) }))

  return (
    <div className="soc-form">
      <ul className="soc-lines" aria-label={t('salesChanges.lines.title')}>
        {(opts.lines ?? []).map((pos) => {
          const id = pos.lineId ?? 0
          const e = draft.edits[id]
          const orderLine = orderLines.find((l) => l.id === id)
          const locked = isLineLocked(pos)
          const priceLocked = Boolean(pos.priceLockedReason)
          const removed = e?.removed === true
          const pack = salePackOf(pos.productPublicId)
          const err = lineError(pos, e, reopen, pack)
          const listPrice = orderLine?.resolvedUnitPrice ?? null
          const typedPrice = (e?.price ?? '').trim() === '' ? null : parseNumber(e?.price ?? '')
          const priceNow = typedPrice ?? pos.unitPrice ?? null
          const offerPack = editedPack(pos, typedPrice, itemOf(pos.productPublicId))
          const hasTax = pos.hasTaxOverride === true && !e?.clearTax
          const taxOpen = e?.taxPct !== undefined
          return (
            <li key={id} className={`soc-line${removed || pos.isRemoved ? ' removed' : ''}${locked ? ' locked' : ''}`}>
              <div className="soc-line-head">
                <span className="soc-line-name">
                  <b className="mono">{pos.sku}</b> <span className={removed || pos.isRemoved ? 'soc-struck' : undefined}>{pos.name}</span>
                </span>
                <span>
                  {pos.isRemoved && <Chip tone="neutral">{t('salesChanges.line.removed')}</Chip>}
                  {pos.hasTaxOverride && <Chip tone="cod">{t('salesChanges.line.taxManual', { pct: f.number(pos.taxRatePct ?? 0) })}</Chip>}
                </span>
              </div>
              <div className="soc-line-pos">
                <span>{t('salesChanges.line.ordered')} <b>{f.number(pos.qtyOrdered ?? 0)}</b></span>
                <span>{t('salesChanges.line.collected')} <b>{f.number(pos.inCollected ?? 0)}</b></span>
                <span>{t('salesChanges.line.packed')} <b>{f.number(pos.inPacked ?? 0)}</b></span>
                <span>{t('salesChanges.line.out')} <b>{f.number(pos.out ?? 0)}</b></span>
                <span>{t('salesChanges.line.invoiced')} <b>{f.number(pos.invoiced ?? 0)}</b></span>
              </div>
              {locked ? (
                <p className="help" role="note">{serverText(t, lang, pos.lockedReason) || t('salesChanges.line.removedHelp')}</p>
              ) : (
                <>
                  <div className="soc-line-grid">
                    <div className="f">
                      {pack ? (
                        <PackQtyFields fill sku={pos.sku ?? ''} name={pos.name ?? pos.sku ?? ''} pack={pack} quantity={e?.quantity ?? String(pos.qtyOrdered ?? '')} disabled={removed} onSet={(quantity) => edit(id, { quantity })} />
                      ) : (
                        <>
                          <label htmlFor={`soc-qty-${id}`}>{t('salesChanges.line.qty')}</label>
                          <input
                            id={`soc-qty-${id}`}
                            inputMode="decimal"
                            value={e?.quantity ?? String(pos.qtyOrdered ?? '')}
                            disabled={removed}
                            aria-invalid={err === 'quantity' || err === 'belowMin'}
                            onChange={(ev) => edit(id, { quantity: ev.target.value })}
                          />
                        </>
                      )}
                      <p className={err === 'belowMin' || err === 'quantity' ? 'help ferr' : 'help'}>
                        {err === 'quantity' ? t('salesChanges.line.errors.quantity') : t('salesChanges.line.min', { min: f.number(minQuantity(pos, reopen)) })}
                      </p>
                    </div>
                    {canPrice && !priceLocked && (
                      <div className="f">
                        <label htmlFor={`soc-price-${id}`}>{t('salesChanges.line.price')}</label>
                        <input
                          id={`soc-price-${id}`}
                          inputMode="decimal"
                          value={e?.price ?? String(pos.unitPrice ?? '')}
                          disabled={removed}
                          aria-invalid={err === 'price'}
                          onChange={(ev) => edit(id, { price: ev.target.value })}
                        />
                        <p className={err === 'price' ? 'help ferr' : 'soc-listprice'}>
                          {err === 'price' ? t('salesChanges.line.errors.price') : listPrice !== null ? t('salesChanges.line.listPrice', { price: f.money(listPrice) }) : ' '}
                        </p>
                      </div>
                    )}
                    {canTax && !priceLocked && taxOpen && (
                      <>
                        <div className="f">
                          <label htmlFor={`soc-tax-${id}`}>{t('salesChanges.line.taxPct')}</label>
                          <input
                            id={`soc-tax-${id}`}
                            inputMode="decimal"
                            value={e?.taxPct ?? ''}
                            placeholder={hasTax ? String(pos.taxRatePct ?? '') : ''}
                            disabled={removed}
                            aria-invalid={err === 'taxPct'}
                            onChange={(ev) => edit(id, { taxPct: ev.target.value })}
                          />
                          {err === 'taxPct' && <p className="help ferr">{t('salesChanges.line.errors.taxPct')}</p>}
                        </div>
                        <div className="f">
                          <label htmlFor={`soc-taxnote-${id}`}>{t('salesChanges.line.taxNote')}</label>
                          <input id={`soc-taxnote-${id}`} value={e?.taxNote ?? ''} maxLength={250} autoComplete="off" disabled={removed} aria-invalid={err === 'taxNote'} onChange={(ev) => edit(id, { taxNote: ev.target.value })} />
                          {err === 'taxNote' && <p className="help ferr">{t('salesChanges.line.errors.taxNote')}</p>}
                        </div>
                      </>
                    )}
                  </div>
                  {err === 'packMultiple' && <PackError sku={pos.sku ?? ''} pack={pack} quantity={e?.quantity ?? ''} />}
                  {!removed && (
                    <>
                      <PackOfferHint pack={offerPack} packOnly={pack !== null} />
                      <LinePackMath quantity={parseNumber(e?.quantity ?? String(pos.qtyOrdered ?? ''))} unitPrice={priceNow} pack={offerPack} />
                    </>
                  )}
                  {priceLocked && canPrice && <p className="help">{serverText(t, lang, pos.priceLockedReason)}</p>}
                  <div className="soc-line-acts">
                    {canTax && !priceLocked && !removed && (
                      taxOpen ? (
                        <button type="button" className="btn sm" onClick={() => edit(id, { taxPct: undefined, taxNote: undefined })}>{t('salesChanges.line.taxCancel')}</button>
                      ) : e?.clearTax ? (
                        <button type="button" className="btn sm" onClick={() => edit(id, { clearTax: false })}>{t('salesChanges.line.taxClearUndo')}</button>
                      ) : (
                        <>
                          <button type="button" className="btn sm" onClick={() => edit(id, { taxPct: '', taxNote: '' })}>{hasTax ? t('salesChanges.line.taxChange') : t('salesChanges.line.taxSet')}</button>
                          {hasTax && <button type="button" className="btn sm" onClick={() => edit(id, { clearTax: true })}>{t('salesChanges.line.taxClear')}</button>}
                        </>
                      )
                    )}
                    {(pos.out ?? 0) > 0 ? (
                      <span className="help">{t('salesChanges.line.cannotRemove')}</span>
                    ) : (
                      <button type="button" className="btn sm danger" onClick={() => edit(id, { removed: !removed })}>
                        {removed ? t('salesChanges.line.undoRemove') : t('salesChanges.line.remove')}
                      </button>
                    )}
                  </div>
                </>
              )}
            </li>
          )
        })}
      </ul>

      {draft.added.length > 0 && (
        <ul className="soc-lines" aria-label={t('salesChanges.lines.added')}>
          {draft.added.map((added) => {
            // 2026-12-30: el precio de hoy para el cliente (catálogo), no el de la ficha
            const a = { ...added, listPrice: itemOf(added.productPublicId)?.price ?? added.listPrice }
            return (
            <li key={a.key} className="soc-line">
              <div className="soc-line-head">
                <span className="soc-line-name"><Chip tone="deliv">{t('salesChanges.diff.ADDED')}</Chip> <b className="mono">{a.sku}</b> {a.name}</span>
                <button type="button" className="btn sm" aria-label={t('salesChanges.lines.removeAdded', { sku: a.sku })} onClick={() => onDraft((d) => ({ ...d, added: d.added.filter((x) => x.key !== a.key) }))}>✕</button>
              </div>
              <div className="soc-line-grid">
                <div className="f">
                  <AddedQty id={`soc-addqty-${a.key}`} line={a} pack={salePackOf(a.productPublicId)} onQuantity={(quantity) => setAdded(a.key, { quantity })} />
                </div>
                {canPrice && (
                  <div className="f">
                    <label htmlFor={`soc-addprice-${a.key}`}>{t('salesChanges.line.price')}</label>
                    <input id={`soc-addprice-${a.key}`} inputMode="decimal" value={a.price} placeholder={a.listPrice != null ? String(a.listPrice) : t('salesChanges.lines.priceToday')} onChange={(ev) => setAdded(a.key, { price: ev.target.value })} />
                    <p className="soc-listprice">{a.listPrice != null ? t('salesChanges.line.listPrice', { price: f.money(a.listPrice) }) : t('salesChanges.lines.priceTodayHelp')}</p>
                  </div>
                )}
              </div>
              <PackError sku={a.sku} pack={salePackOf(a.productPublicId)} quantity={a.quantity} />
              <AddedPackMath line={a} item={itemOf(a.productPublicId)} packOnly={salePackOf(a.productPublicId) !== null} />
            </li>
            )
          })}
        </ul>
      )}

      <div className="f">
        <label htmlFor="soc-add-product">{t('salesChanges.lines.addProduct')}</label>
        <ProductPicker
          id="soc-add-product"
          ownOnly
          value={null}
          placeholder={t('salesChanges.lines.addPlaceholder')}
          onChange={(productId, p) => {
            if (!productId || !p) return
            onDraft((d) => ({
              ...d,
              added: d.added.some((a) => a.productPublicId === productId)
                ? d.added
                : [...d.added, { key: nextAddedKey++, productPublicId: productId, sku: p.sku ?? '', name: p.name ?? '', listPrice: p.salePrice ?? null, quantity: String(salePackOf(productId) ?? 1), price: '' }],
            }))
          }}
        />
        <p className="help">{t('salesChanges.lines.addHelp')}</p>
      </div>

      <label className="sw">
        <input type="checkbox" role="switch" checked={allowBackorder} onChange={(e) => onAllowBackorder(e.target.checked)} />
        <span className="tk" aria-hidden="true" />
        <span>{t('salesChanges.lines.allowBackorder')}</span>
      </label>
    </div>
  )
}
