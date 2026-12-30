// 2026-12-23 (pedido de Luis) — «Agregar varios productos» a una oferta, sin depender de las sugerencias: se filtra por categoría (con sus subcategorías) y por
// SKU o nombre (`GET /api/v1/products`, solo propios, activos, sin kits de oferta), se marcan los que se quieran, se escribe el precio de oferta de cada uno y se
// agregan todos juntos con un solo `POST /offers/{id}/items`. Escribir un precio marca el producto. Lo marcado no se pierde al cambiar la búsqueda. Los que ya
// están en la oferta y los kits no se ofrecen. 2026-12-30: a cada uno se le puede poner su precio por paquete («Poner paquete»: unidades, precio o %, solo por paquete). Los mensajes del servidor salen tal cual. sales.pricelist (lo garantiza quien lo abre).
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'
import { api, unwrap } from '../../kernel/api/client'
import { applyProblemDetails } from '../../kernel/api/problem'
import { useFormat } from '../../kernel/format'
import { useT } from '../../kernel/i18n'
import { Modal, Spinner, toast } from '../../kernel/ui'
import { useProductCategories, type ProductListItemDto } from './api'
import { useOfferActions, type OfferItemDto } from './offerApi'
import { badPacks, bulkCandidates, missingPrices, setChoicePack, setChoicePrice, toBulkItems, toggleAll, toggleChoice, type BulkChoices } from './offerBulkAdd'
import { OfferPackFields, OfferPackToggle } from './OfferPackFields'
import { useOfferPackCheck, type OfferPackErrors } from './offerPackText'
import { packServerErrors } from './offerPackRules'
import { parsePrice } from './priceListRules'
import './offers.css'

const B = 'warehouse.products.prices.offer.bulk'
/** Tope de productos por búsqueda: si se llega, se pide acotar. */
const TAKE = 200
const NONE: ProductListItemDto[] = []

export function OfferAddProductsModal({ offerId, offerItems, onClose }: { offerId: string; offerItems: readonly OfferItemDto[]; onClose: () => void }) {
  const t = useT()
  const f = useFormat()
  const actions = useOfferActions()
  const [categoryId, setCategoryId] = useState<number | null>(null)
  const [text, setText] = useState('')
  const [search, setSearch] = useState('')
  const [chosen, setChosen] = useState<BulkChoices>({})
  const [error, setError] = useState<string | null>(null)
  const [packErrors, setPackErrors] = useState<Record<string, OfferPackErrors>>({}) // por producto
  const checkPack = useOfferPackCheck()
  const { data: categories = [] } = useProductCategories({}, { handleAccessDenied: false })

  useEffect(() => {
    const h = setTimeout(() => setSearch(text.trim()), 250)
    return () => clearTimeout(h)
  }, [text])

  const query = { search: search || undefined, activeOnly: true, ownOnly: true, categoryIds: categoryId ? [categoryId] : undefined, take: TAKE }
  const list = useQuery({
    queryKey: ['/api/v1/products', query],
    queryFn: () => unwrap(api.GET('/api/v1/products', { params: { query } })),
    placeholderData: keepPreviousData,
    meta: { handleAccessDenied: false },
  })
  const found = list.data?.items ?? NONE
  const inOffer = useMemo(() => new Set(offerItems.map((i) => i.productPublicId ?? '')), [offerItems])
  const shown = useMemo(() => bulkCandidates(found, inOffer), [found, inOffer])
  const count = Object.keys(chosen).length
  const allShown = shown.length > 0 && shown.every((p) => chosen[p.publicId ?? ''])
  const busy = actions.addItems.isPending

  /** Los errores de paquete, cada uno en su casilla; arriba se nombran los SKU (el renglón puede no estar en la búsqueda de ahora). */
  const failPacks = (bad: { publicId: string; sku: string; errors: OfferPackErrors }[]) => {
    setPackErrors(Object.fromEntries(bad.map((b) => [b.publicId, b.errors])))
    setError(t('offerPack.err.check', { skus: bad.map((b) => b.sku).join(', ') }))
  }

  const add = async () => {
    setError(null)
    setPackErrors({})
    if (count === 0) return setError(t(`${B}.err.none`))
    const missing = missingPrices(chosen)
    if (missing.length > 0) return setError(t(`${B}.err.price`, { skus: missing.join(', ') }))
    const bad = badPacks(chosen).map((c) => ({ ...c, errors: (c.pack && checkPack(c.pack, parsePrice(c.price))) ?? {} }))
    if (bad.length > 0) return failPacks(bad)
    try {
      await actions.addItems.mutateAsync({ publicId: offerId, items: toBulkItems(chosen) })
      toast.success(t(`${B}.added`, { count }))
      onClose()
    } catch (e) {
      const p = applyProblemDetails(e)
      const rejected = Object.values(chosen)
        .map((c, i) => ({ ...c, errors: packServerErrors(p.errors, i) }))
        .filter((c) => c.pack && (c.errors.packQty || c.errors.packPrice || c.errors.packOnly))
      if (rejected.length > 0) return failPacks(rejected)
      const fields = Object.values(p.errors ?? {}).flat()
      setError([p.title, ...fields.filter((m) => m !== p.title)].join(' '))
    }
  }

  return (
    <Modal
      open
      size="lg"
      title={t(`${B}.title`)}
      onClose={onClose}
      dismissible={!busy}
      footer={
        <>
          <span className="oam-count" aria-live="polite">
            {t(`${B}.chosen`, { count })}
          </span>
          <button type="button" className="btn" disabled={busy} onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="button" className="btn flow" disabled={busy || count === 0} onClick={() => void add()}>
            {busy ? t('common.loading') : t(`${B}.add`, { count })}
          </button>
        </>
      }
    >
      <div className="pb">
        <p className="help">{t(`${B}.help`)}</p>
        <div className="oam-filters">
          <div className="f">
            <label htmlFor="oam-cat">{t('offerFlyer.category')}</label>
            <select id="oam-cat" value={categoryId ?? ''} onChange={(e) => setCategoryId(e.target.value ? Number(e.target.value) : null)}>
              <option value="">{t('offerFlyer.allCategories')}</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.path || c.name}
                </option>
              ))}
            </select>
          </div>
          <div className="f">
            <label htmlFor="oam-q">{t(`${B}.search`)}</label>
            <input id="oam-q" type="search" autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} />
          </div>
        </div>
        {error && (
          <p role="alert" className="err ferr">
            {error}
          </p>
        )}
        {list.isLoading ? (
          <Spinner block />
        ) : list.error ? (
          <p role="alert" className="err ferr">
            {t('errors.generic')}
          </p>
        ) : shown.length === 0 ? (
          <p className="oam-none">{t(`${B}.none`)}</p>
        ) : (
          <>
            <label className="oam-all">
              <input type="checkbox" checked={allShown} onChange={(e) => setChosen((c) => toggleAll(c, shown, e.target.checked))} />
              {t(`${B}.all`, { count: shown.length })}
            </label>
            <ul className="oam-list" aria-label={t(`${B}.listLabel`)}>
              {shown.map((p) => {
                const id = p.publicId ?? ''
                const choice = chosen[id]
                return (
                  <li key={id} className={choice ? 'oam-row on' : 'oam-row'}>
                    <input type="checkbox" aria-label={t(`${B}.pick`, { sku: p.sku ?? '' })} checked={Boolean(choice)} onChange={(e) => setChosen((c) => toggleChoice(c, p, e.target.checked))} />
                    <span className="oam-name">
                      <b>{p.sku}</b> · {p.name}
                      {p.categoryName && <span className="oam-cat">{p.categoryName}</span>}
                    </span>
                    <span className="oam-sale">
                      <span className="oam-sale-label">{t('warehouse.products.prices.salePrice')}</span>
                      <span className="mono">{p.salePrice == null ? '—' : f.money(p.salePrice)}</span>
                    </span>
                    <input
                      className="pl-price"
                      inputMode="decimal"
                      placeholder={t('warehouse.products.prices.offer.offerPrice')}
                      aria-label={t('warehouse.products.prices.offer.priceOf', { sku: p.sku ?? '' })}
                      value={choice?.price ?? ''}
                      onChange={(e) => setChosen((c) => setChoicePrice(c, p, e.target.value))}
                    />
                    <span className="oam-pack">
                      <OfferPackToggle sku={p.sku ?? ''} value={choice?.pack ?? null} onChange={(pack) => setChosen((c) => setChoicePack(c, p, pack))} />
                    </span>
                    {choice?.pack && (
                      <div className="opk-line">
                        <OfferPackFields
                          idPrefix={`oam-${id}`}
                          sku={p.sku ?? ''}
                          value={choice.pack}
                          unitPrice={parsePrice(choice.price)}
                          errors={packErrors[id]}
                          onChange={(pack) => {
                            setChosen((c) => setChoicePack(c, p, pack))
                            setPackErrors(({ [id]: _fixed, ...rest }) => rest)
                            setError(null)
                          }}
                        />
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
            {found.length >= TAKE && <p className="help">{t(`${B}.capped`, { count: TAKE })}</p>}
          </>
        )}
      </div>
    </Modal>
  )
}
