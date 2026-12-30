// Lote 221 (P1) — editor de una lista de precios: datos (nombre, vigencia, a quién aplica), renglones producto/kit → precio con foto opcional, clientes escogidos y
// publicar / volver a borrador / desactivar. Un renglón se agrega con producto y precio; todo cambio lo valida el servidor (cruces de vigencia → 409 con los SKU).
// 2026-12-30: cada renglón lleva su regla «Se vende solo por paquete» con su cantidad; al agregar un producto se propone la de su ficha.
// Editar exige sales.pricelist; con solo sales.view todo queda de lectura.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useCan } from '../../kernel/access'
import { applyProblemDetails } from '../../kernel/api/problem'
import { useFormat } from '../../kernel/format'
import { useT } from '../../kernel/i18n'
import { Link } from 'react-router-dom'
import { Chip, ClientPicker, ConfirmDialog, DataTable, DateField, EmptyState, Modal, Spinner, toast, type DataColumn } from '../../kernel/ui'
import { ChainPicker } from '../chains/ChainPicker'
import { dedicatedListName } from '../sales/priceText'
import { listWarningText } from '../specialPrices/priceWarnings'
import { SalePackFields } from '../specialPrices/SalePackFields'
import { NO_SALE_PACK, salePackBody, salePackOf, salePackProblem, salePackServerError, type SalePackDraft } from '../specialPrices/salePackRules'
import { usePriceList, usePriceListActions, type PriceListDto, type PriceListItemDto, type PriceListWarningDto } from './priceListApi'
import {
  EMPTY_LIST_DRAFT,
  isDedicated,
  specialOwnerLink,
  listDraftError,
  parsePrice,
  publishBlocker,
  stateKey,
  stateTone,
  toListRequest,
  type PriceListDraft,
} from './priceListRules'
import { ProductPicker } from './pickers'
import { StoredImage, useProductPhotosEnabled } from './StoredImage'

/** Lista de precios abierta: `publicId` null = nueva (al guardar pasa a la lista creada para agregar renglones). */
export function PriceListEditorModal({ publicId: initialId, onClose }: { publicId: string | null; onClose: () => void }) {
  const t = useT()
  const f = useFormat()
  const canEdit = useCan('sales.pricelist')
  const [publicId, setPublicId] = useState<string | null>(initialId)
  const { data: list, isLoading } = usePriceList(publicId)
  const actions = usePriceListActions()
  const [draft, setDraft] = useState<PriceListDraft>(() => EMPTY_LIST_DRAFT(f.today()))
  const [error, setError] = useState<string | null>(null)
  const [deactivating, setDeactivating] = useState(false)

  useEffect(() => {
    if (list) setDraft({ name: list.name ?? '', validFrom: list.validFrom, validTo: list.validTo ?? '', appliesToAll: list.appliesToAll, notes: list.notes ?? '' })
  }, [list])

  const busy = Object.values(actions).some((m) => m.isPending)
  const editable = canEdit && list?.isActive !== false
  // Lote 247: una lista dedicada de «Precios especiales» no cambia nombre, fechas ni público desde aquí (el servidor da 422 DedicatedLocked)
  const dedicated = list ? isDedicated(list) : false
  const dataLocked = dedicated || (!editable && !!publicId)

  const run: Run = async (fn, okKey, onPackError) => {
    setError(null)
    try {
      await fn()
      if (okKey) toast.success(t(okKey))
      return true
    } catch (e) {
      const p = applyProblemDetails(e)
      const packMessage = onPackError ? salePackServerError(p.errors) : null
      if (onPackError && packMessage) {
        onPackError(packMessage)
        return false
      }
      const fields = Object.values(p.errors ?? {}).flat()
      setError([p.title, ...fields.filter((m) => m !== p.title)].join(' '))
      return false
    }
  }

  const saveData = async () => {
    const problem = listDraftError(draft)
    if (problem) return setError(t(`warehouse.products.prices.err.${problem}`))
    await run(async () => {
      if (publicId) await actions.update.mutateAsync({ publicId, body: toListRequest(draft) })
      else setPublicId((await actions.create.mutateAsync(toListRequest(draft))).publicId)
    }, 'warehouse.products.prices.saved')
  }

  const listName = list ? dedicatedListName(t, f, list) : ''
  const title = listName || t('warehouse.products.prices.newTitle')
  return (
    <Modal open size="xl" title={title} onClose={onClose} dismissible={!busy} footer={<button type="button" className="btn" onClick={onClose}>{t('common.close')}</button>}>
      <div className="pb">
        {publicId && isLoading ? (
          <Spinner block />
        ) : (
          <>
            {list && (
              <div className="pl-chips">
                <Chip tone={stateTone(list.state)}>{t(`warehouse.products.prices.state.${stateKey(list.state)}`)}</Chip>
                {dedicated ? (
                  <Chip tone="cod">{t('warehouse.products.prices.special.chip', { name: list.specialOwnerName ?? '' })}</Chip>
                ) : (
                  <Chip tone="neutral">{list.appliesToAll ? t('warehouse.products.prices.appliesAll') : t('warehouse.products.prices.appliesSome', { count: (list.clients?.length ?? 0) + (list.chains?.length ?? 0) })}</Chip>
                )}
                {!list.isActive && <Chip tone="fail">{t('warehouse.products.prices.inactive')}</Chip>}
              </div>
            )}
            {list && <PriceListWarnings warnings={list.warnings} />}
            {dedicated && list && <DedicatedNote list={list} />}
            <div className="r2">
              <div className="f">
                <label htmlFor="pl-name">{t('warehouse.products.prices.name')}</label>
                <input id="pl-name" value={dedicated ? listName : draft.name} maxLength={120} disabled={dataLocked} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
              </div>
              <div className="f">
                <label htmlFor="pl-notes">{t('warehouse.products.prices.notes')}</label>
                <input id="pl-notes" value={draft.notes} maxLength={500} disabled={dataLocked} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} />
              </div>
            </div>
            <div className="r2">
              <div className="f">
                <label htmlFor="pl-from">{t('warehouse.products.prices.from')}</label>
                <DateField id="pl-from" value={draft.validFrom} readOnly={dataLocked} onChange={(v) => setDraft({ ...draft, validFrom: v })} />
              </div>
              <div className="f">
                <label htmlFor="pl-to">{t('warehouse.products.prices.to')}</label>
                <DateField id="pl-to" value={draft.validTo} readOnly={dataLocked} onChange={(v) => setDraft({ ...draft, validTo: v })} />
              </div>
            </div>
            <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input type="checkbox" checked={draft.appliesToAll} disabled={dataLocked} onChange={(e) => setDraft({ ...draft, appliesToAll: e.target.checked })} />
              {t('warehouse.products.prices.appliesAllToggle')}
            </label>
            {(editable || !publicId) && canEdit && !dedicated && (
              <p>
                <button type="button" className="btn flow" disabled={busy} onClick={() => void saveData()}>
                  {busy ? t('common.loading') : publicId ? t('warehouse.products.prices.saveData') : t('warehouse.products.prices.create')}
                </button>
              </p>
            )}
            {error && (
              <p role="alert" className="err">
                {error}
              </p>
            )}
            {list && publicId && (
              <>
                {!dedicated && <ClientsSection listId={publicId} appliesToAll={list.appliesToAll} clients={list.clients ?? []} editable={editable} onRun={run} />}
                {!dedicated && <ChainsSection listId={publicId} appliesToAll={list.appliesToAll} chains={list.chains ?? []} editable={editable} onRun={run} />}
                <ItemsSection listId={publicId} items={list.items ?? []} editable={editable} onRun={run} onFail={setError} />
                {canEdit && (
                  <div className="pl-bar">
                    {list.isActive !== false && !list.isPublished && (
                      <button
                        type="button"
                        className="btn flow"
                        disabled={busy}
                        onClick={() => {
                          const blocker = publishBlocker(list.items?.length ?? 0, list.appliesToAll, (list.clients?.length ?? 0) + (list.chains?.length ?? 0))
                          if (blocker) return setError(t(`warehouse.products.prices.err.${blocker}`))
                          void run(() => actions.publish.mutateAsync(publicId), 'warehouse.products.prices.published')
                        }}
                      >
                        {t('warehouse.products.prices.publish')}
                      </button>
                    )}
                    {list.isActive !== false && list.isPublished && (
                      <button type="button" className="btn" disabled={busy} onClick={() => void run(() => actions.unpublish.mutateAsync(publicId), 'warehouse.products.prices.unpublished')}>
                        {t('warehouse.products.prices.unpublish')}
                      </button>
                    )}
                    {list.isActive !== false ? (
                      <button type="button" className="btn danger" disabled={busy} onClick={() => setDeactivating(true)}>
                        {t('warehouse.products.prices.deactivate')}
                      </button>
                    ) : (
                      <button type="button" className="btn" disabled={busy} onClick={() => void run(() => actions.reactivate.mutateAsync(publicId), 'warehouse.products.prices.reactivated')}>
                        {t('warehouse.products.prices.reactivate')}
                      </button>
                    )}
                  </div>
                )}
                <ConfirmDialog
                  open={deactivating}
                  title={t('warehouse.products.prices.deactivateTitle', { name: listName })}
                  message={t('warehouse.products.prices.deactivateBody')}
                  confirmLabel={t('warehouse.products.prices.deactivate')}
                  tone="danger"
                  onConfirm={async () => {
                    await actions.deactivate.mutateAsync(publicId)
                    toast.success(t('warehouse.products.prices.deactivated'))
                    setDeactivating(false)
                  }}
                  onClose={() => setDeactivating(false)}
                />
              </>
            )}
          </>
        )}
      </div>
    </Modal>
  )
}

/** Avisos del servidor sobre la lista (SPECIAL_ABOVE_GENERAL, OWN_ABOVE_GENERAL): informan, no bloquean. */
function PriceListWarnings({ warnings }: { warnings: PriceListWarningDto[] | null | undefined }) {
  const t = useT()
  const f = useFormat()
  if (!warnings?.length) return null
  return (
    <section className="of-warns" role="status" aria-label={t('warehouse.products.prices.special.warningsTitle')}>
      <b>{t('warehouse.products.prices.special.warningsTitle')}</b>
      <ul>
        {warnings.map((w, i) => (
          <li key={`${w.code}-${w.productPublicId}-${i}`}>{listWarningText(t, f, w)}</li>
        ))}
      </ul>
    </section>
  )
}

/** Nota de una lista dedicada: se cambia desde «Precios especiales» de la ficha de su dueño. */
function DedicatedNote({ list }: { list: PriceListDto }) {
  const t = useT()
  const link = specialOwnerLink(list)
  return (
    <p className="note" role="note">
      {t('warehouse.products.prices.special.note', { name: list.specialOwnerName ?? '' })}{' '}
      {link && <Link to={link}>{t('warehouse.products.prices.special.openOwner')}</Link>}
    </p>
  )
}

/** `onPackError`: recibe el 400 de la regla de paquete para mostrarlo en su campo (los demás errores van arriba). */
type Run = (fn: () => Promise<unknown>, okKey?: string, onPackError?: (message: string) => void) => Promise<boolean>

function ClientsSection({ listId, appliesToAll, clients, editable, onRun }: { listId: string; appliesToAll: boolean; clients: { clientPublicId?: string; code?: string | null; name?: string | null }[]; editable: boolean; onRun: Run }) {
  const t = useT()
  const actions = usePriceListActions()
  if (appliesToAll) return <p className="note">{t('warehouse.products.prices.allClientsNote')}</p>
  return (
    <div style={{ marginTop: 12 }}>
      <b>{t('warehouse.products.prices.clients')}</b>
      <div className="pl-chips">
        {clients.length === 0 && <span>{t('warehouse.products.prices.noClients')}</span>}
        {clients.map((c) => c.clientPublicId && (
          <Chip key={c.clientPublicId} tone="neutral">
            {[c.code, c.name].filter(Boolean).join(' · ')}
            {editable && (
              <button
                type="button"
                className="btn sm"
                aria-label={t('warehouse.products.prices.removeClient', { name: c.name ?? c.code ?? '' })}
                onClick={() => void onRun(() => actions.removeClient.mutateAsync({ publicId: listId, clientPublicId: c.clientPublicId ?? '' }))}
              >
                ×
              </button>
            )}
          </Chip>
        ))}
      </div>
      {editable && (
        <div className="f" style={{ maxWidth: 420 }}>
          <label htmlFor="pl-client">{t('warehouse.products.prices.addClient')}</label>
          <ClientPicker
            id="pl-client"
            value={null}
            onChange={(id) => {
              if (id) void onRun(() => actions.addClients.mutateAsync({ publicId: listId, clientPublicIds: [id] }))
            }}
          />
        </div>
      )}
    </div>
  )
}

function ChainsSection({ listId, appliesToAll, chains, editable, onRun }: { listId: string; appliesToAll: boolean; chains: { chainPublicId?: string; name?: string | null; isActive?: boolean }[]; editable: boolean; onRun: Run }) {
  const t = useT()
  const actions = usePriceListActions()
  if (appliesToAll) return null
  return (
    <div style={{ marginTop: 12 }}>
      <b>{t('warehouse.products.prices.chains')}</b>
      <div className="pl-chips">
        {chains.length === 0 && <span>{t('warehouse.products.prices.noChains')}</span>}
        {chains.map((c) => c.chainPublicId && (
          <Chip key={c.chainPublicId} tone={c.isActive === false ? 'warn' : 'cap'}>
            {c.name}
            {editable && (
              <button
                type="button"
                className="btn sm"
                aria-label={t('warehouse.products.prices.removeChain', { name: c.name ?? '' })}
                onClick={() => void onRun(() => actions.removeChain.mutateAsync({ publicId: listId, chainPublicId: c.chainPublicId ?? '' }))}
              >
                ×
              </button>
            )}
          </Chip>
        ))}
      </div>
      {editable && (
        <div style={{ maxWidth: 420 }}>
          <ChainPicker id="pl-chain" label={t('warehouse.products.prices.addChain')} exclude={chains.map((c) => c.chainPublicId ?? '')} onPick={(cid) => void onRun(() => actions.addChains.mutateAsync({ publicId: listId, chainPublicIds: [cid] }))} />
        </div>
      )}
    </div>
  )
}

function PriceCell({ item, listId, editable, onRun }: { item: PriceListItemDto; listId: string; editable: boolean; onRun: Run }) {
  const t = useT()
  const f = useFormat()
  const actions = usePriceListActions()
  const [text, setText] = useState(String(item.price))
  useEffect(() => setText(String(item.price)), [item.price])
  if (!editable) return <span className="mono">{f.money(item.price)}</span>
  const commit = () => {
    const price = parsePrice(text)
    if (price == null) return setText(String(item.price))
    if (price !== item.price) void onRun(() => actions.setItemPrice.mutateAsync({ publicId: listId, itemId: item.id, price }))
  }
  return <input className="pl-price" inputMode="decimal" aria-label={t('warehouse.products.prices.priceOf', { sku: item.sku ?? '' })} value={text} onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
}

/**
 * «Se vende solo por paquete» del renglón: la casilla y su cantidad. Al marcarla se habilita la cantidad y se guarda cuando es válida; al desmarcarla se guarda en
 * seguida (el servidor borra la cantidad).
 */
function PackCell({ item, listId, editable, onRun }: { item: PriceListItemDto; listId: string; editable: boolean; onRun: Run }) {
  const t = useT()
  const f = useFormat()
  const actions = usePriceListActions()
  const { sellByPack, salePackQty } = item
  const saved = useMemo(() => salePackOf({ sellByPack, salePackQty }), [sellByPack, salePackQty])
  const [draft, setDraft] = useState<SalePackDraft>(saved)
  const [error, setError] = useState<string | null>(null)
  const qtyRef = useRef<HTMLInputElement>(null)
  useEffect(() => setDraft(saved), [saved])
  if (!editable) return <span>{saved.on ? t('salePack.packOf', { n: f.number(salePackQty ?? 0, { maximumFractionDigits: 3 }) }) : '—'}</span>
  const errId = `pl-pack-err-${item.id}`
  const save = async (pack: SalePackDraft) => {
    const ok = await onRun(() => actions.setItemPack.mutateAsync({ publicId: listId, itemId: item.id, pack }), undefined, setError)
    if (!ok && !pack.on) setDraft(saved) // no se pudo apagar: la casilla vuelve a decir lo guardado
  }
  const toggle = (on: boolean) => {
    setError(null)
    setDraft({ on, qty: '' })
    if (!on && saved.on) void save(NO_SALE_PACK)
    // la cantidad se habilita en este mismo cambio: se enfoca cuando ya está pintada
    if (on) setTimeout(() => qtyRef.current?.focus(), 0)
  }
  const commit = () => {
    const problem = salePackProblem(draft)
    if (problem) return setError(t(`salePack.err.${problem}`))
    setError(null)
    if (draft.on && (!saved.on || salePackBody(draft).salePackQty !== salePackQty)) void save(draft)
  }
  return (
    <span className="spk-cell">
      <label className="sw">
        <input type="checkbox" role="switch" checked={draft.on} aria-label={t('salePack.sellByPackOf', { sku: item.sku ?? '' })} onChange={(e) => toggle(e.target.checked)} />
        <span className="tk" aria-hidden="true" />
      </label>
      <input
        ref={qtyRef}
        className="pl-price"
        inputMode="decimal"
        aria-label={t('salePack.qtyOf', { sku: item.sku ?? '' })}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errId : undefined}
        value={draft.qty}
        disabled={!draft.on}
        onChange={(e) => setDraft({ on: true, qty: e.target.value })}
        onBlur={(e) => {
          // salir hacia su propia casilla (para apagarla) no es un error de cantidad
          if (!e.currentTarget.parentElement?.contains(e.relatedTarget)) commit()
        }}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      />
      {error && (
        <span id={errId} role="alert" className="ferr">
          {error}
        </span>
      )}
    </span>
  )
}

function PhotoCell({ item, listId, editable, onRun }: { item: PriceListItemDto; listId: string; editable: boolean; onRun: Run }) {
  const t = useT()
  const actions = usePriceListActions()
  const ref = useRef<HTMLInputElement>(null)
  // Lote 229: sin foto propia del renglón se ve la del producto (o la de la primera pieza con foto si es un kit): `effectiveImagePublicId`
  const shown = item.effectiveImagePublicId ?? item.imagePublicId
  return (
    <span className="pl-bar" style={{ margin: 0 }}>
      <StoredImage publicId={shown} alt={t('warehouse.products.prices.photoOf', { sku: item.sku ?? '' })} className="pl-thumb" />
      {!item.imagePublicId && shown && <span className="help">{t('warehouse.products.prices.photoFromProduct')}</span>}
      {editable && (
        <>
          <input
            ref={ref}
            type="file"
            hidden
            accept="image/jpeg,image/png,image/webp,image/gif"
            aria-label={t('warehouse.products.prices.photoFile', { sku: item.sku ?? '' })}
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) void onRun(() => actions.uploadItemImage.mutateAsync({ publicId: listId, itemId: item.id, file }), 'warehouse.products.prices.photoSaved')
            }}
          />
          <button type="button" className="btn sm" onClick={() => ref.current?.click()}>
            {item.imagePublicId ? t('warehouse.products.prices.changePhoto') : t('warehouse.products.prices.addPhoto')}
          </button>
          {item.imagePublicId && (
            <button type="button" className="btn sm" onClick={() => void onRun(() => actions.removeItemImage.mutateAsync({ publicId: listId, itemId: item.id }))}>
              {t('warehouse.products.prices.removePhoto')}
            </button>
          )}
        </>
      )}
    </span>
  )
}

function ItemsSection({ listId, items, editable, onRun, onFail }: { listId: string; items: PriceListItemDto[]; editable: boolean; onRun: Run; onFail: (message: string) => void }) {
  const t = useT()
  const f = useFormat()
  const actions = usePriceListActions()
  const [product, setProduct] = useState<string | null>(null)
  const [price, setPrice] = useState('')
  const [pack, setPack] = useState<SalePackDraft>(NO_SALE_PACK)
  const [packFromProduct, setPackFromProduct] = useState(false)
  const [packError, setPackError] = useState<string | null>(null)
  const photos = useProductPhotosEnabled() // Lote 240: sin fotos no hay columna de foto

  const columns = useMemo<DataColumn<PriceListItemDto>[]>(
    () => [
      { id: 'sku', header: t('warehouse.products.prices.sku'), cell: (i) => <b>{i.sku}</b>, sortValue: (i) => i.sku ?? '', card: 'title' },
      {
        id: 'name',
        header: t('warehouse.products.prices.product'),
        cell: (i) => (
          <>
            {i.productName} {i.isKit && <Chip tone="neutral">{t('warehouse.products.kit.chip')}</Chip>}{' '}
            {!i.productIsActive && <Chip tone="fail">{t('warehouse.products.inactive')}</Chip>}
          </>
        ),
        sortValue: (i) => i.productName ?? '',
      },
      { id: 'base', header: t('warehouse.products.prices.salePrice'), cell: (i) => (i.productSalePrice == null ? '—' : f.money(i.productSalePrice)), sortValue: (i) => i.productSalePrice ?? -1, align: 'end' },
      { id: 'price', header: t('warehouse.products.prices.price'), cell: (i) => <PriceCell item={i} listId={listId} editable={editable} onRun={onRun} />, sortValue: (i) => i.price, align: 'end' },
      {
        id: 'pack',
        header: t('salePack.column'),
        cell: (i) => <PackCell item={i} listId={listId} editable={editable} onRun={onRun} />,
        sortValue: (i) => (i.sellByPack ? i.salePackQty ?? 0 : 0),
        exportValue: (i) => (i.sellByPack ? i.salePackQty ?? '' : ''),
      },
      { id: 'photo', header: t('warehouse.products.prices.photo'), cell: (i) => <PhotoCell item={i} listId={listId} editable={editable} onRun={onRun} /> },
      ...(editable
        ? [
            {
              id: 'remove',
              header: '',
              cell: (i: PriceListItemDto) => (
                <button type="button" className="btn sm" aria-label={t('warehouse.products.prices.removeItem', { sku: i.sku ?? '' })} onClick={() => void onRun(() => actions.removeItem.mutateAsync({ publicId: listId, itemId: i.id }))}>
                  ×
                </button>
              ),
            },
          ]
        : []),
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [t, f, listId, editable, onRun],
  )

  const add = async () => {
    const value = parsePrice(price)
    if (!product) return onFail(t('warehouse.products.prices.err.itemProduct'))
    if (value == null) return onFail(t('warehouse.products.prices.err.itemPrice'))
    const packProblem = salePackProblem(pack)
    if (packProblem) return setPackError(t(`salePack.err.${packProblem}`))
    setPackError(null)
    const ok = await onRun(() => actions.addItems.mutateAsync({ publicId: listId, items: [{ productPublicId: product, price: value, ...salePackBody(pack) }] }), 'warehouse.products.prices.itemAdded', setPackError)
    if (ok) {
      setProduct(null)
      setPrice('')
      setPack(NO_SALE_PACK)
      setPackFromProduct(false)
    }
  }

  return (
    <div style={{ marginTop: 12 }}>
      <b>{t('warehouse.products.prices.items')}</b>
      {editable && (
        <div className="pl-add">
          <div className="f">
            <label htmlFor="pl-add-p">{t('warehouse.products.prices.addProduct')}</label>
            <ProductPicker id="pl-add-p" ownOnly value={product} onChange={(id, picked) => {
                setProduct(id)
                // la regla de su ficha se propone; se puede cambiar antes de agregar
                const proposed = salePackOf(picked)
                setPack(proposed)
                setPackFromProduct(proposed.on)
                setPackError(null)
              }} />
          </div>
          <div className="f">
            <label htmlFor="pl-add-price">{t('warehouse.products.prices.price')}</label>
            <input id="pl-add-price" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
          </div>
          <div className="spk-add">
            <SalePackFields idPrefix="pl-add" value={pack} error={packError} fromProduct={packFromProduct} onChange={(v) => {
              setPack(v)
              setPackFromProduct(false)
              setPackError(null)
            }} />
          </div>
          <button type="button" className="btn flow" onClick={() => void add()}>
            {t('warehouse.products.prices.addItem')}
          </button>
        </div>
      )}
      <DataTable label={t('warehouse.products.prices.items')} columns={photos ? columns : columns.filter((c) => c.id !== 'photo')} rows={items} rowKey={(i) => String(i.id)} pageSize={25} empty={<EmptyState title={t('warehouse.products.prices.noItems')} />} />
    </div>
  )
}
