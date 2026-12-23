// 2026-12-23 — «Sugerencias de ofertas» (`/money/offer-suggestions`, sales.pricelist + módulo SALES_ORDERS). Se llega con el botón de «Precios y ofertas» y con el enlace
// de «Análisis de ventas». Tres pestañas (`?tab=`): Sugerencias (una fila por producto con sus motivos, su departamento y el precio sugerido; se escogen y se crea la
// oferta EN BORRADOR), Descartadas (restaurar) y Criterios (los números de la compañía). El sistema sugiere con reglas y una persona decide: nada se publica solo.
import { useMemo, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { applyProblemDetails } from '../../kernel/api/problem'
import { useFormat } from '../../kernel/format'
import { useT } from '../../kernel/i18n'
import {
  categoryTree, Chip, DataTable, EmptyState, Filters, FilterScope, IconClock, IconGear, IconPercent, IconXCircle, matchesQ, Panel, QBox, SelectFilter, Tabs, type DataColumn, type RowAction,
} from '../../kernel/ui'
import { OfferEditorModal } from '../warehouse/OfferEditorModal'
import { CreateOfferDialog } from './CreateOfferDialog'
import { CriteriaTab } from './CriteriaTab'
import { DismissDialog } from './DismissDialog'
import { DismissedTab } from './DismissedTab'
import { useOfferSuggestions, type OfferSuggestionDto, type OfferSuggestionFlopDto } from './offerSuggestionsApi'
import { countByType, inCategory, NO_CATEGORY, reasonText, SUGGESTION_TYPES } from './offerSuggestionsRules'
import './offerSuggestions.css'

const P = 'offerSuggestions'
const TABS = ['list', 'dismissed', 'criteria'] as const
type Tab = (typeof TABS)[number]
const NO_ROWS: OfferSuggestionDto[] = []
const REASONS_SHOWN = 2
// el color sigue el escalón solo en los motivos que apuran; en los demás (margen alto, pareja, temporada…) un rojo alarmaría sin razón
const TONE = ['neutral', 'neutral', 'warn', 'fail'] as const
const URGENT = new Set(['EXPIRING', 'NO_MOVEMENT', 'OVERSTOCK', 'SALES_DROP', 'LAPSED_BUYERS', 'INACTIVE_CLIENTS'])

/** Los motivos de una fila: los dos de más peso y «Ver N más» para el resto (así la fila no crece sola). */
function ReasonsCell({ row }: { row: OfferSuggestionDto }) {
  const t = useT()
  const f = useFormat()
  const [open, setOpen] = useState(false)
  const reasons = row.reasons ?? []
  const shown = open ? reasons : reasons.slice(0, REASONS_SHOWN)
  return (
    <div className="osg-reasons">
      <ul>
        {shown.map((r) => (
          <li key={r.type}>
            <Chip tone={URGENT.has(r.type ?? '') ? (TONE[r.severity ?? 1] ?? 'neutral') : 'neutral'}>{t(`${P}.type.${r.type}`)}</Chip>
            <span>{reasonText(t, f, r)}</span>
          </li>
        ))}
      </ul>
      {reasons.length > REASONS_SHOWN && (
        <button type="button" className="osg-more" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? t(`${P}.less`) : t(`${P}.more`, { n: reasons.length - REASONS_SHOWN })}
        </button>
      )}
    </div>
  )
}

function SuggestionsTab() {
  const t = useT()
  const f = useFormat()
  const query = useOfferSuggestions()
  const data = query.data
  const [q, setQ] = useState('')
  const [type, setType] = useState('')
  const [category, setCategory] = useState('')
  const [brand, setBrand] = useState('')
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set())
  const [creating, setCreating] = useState(false)
  const [dismissing, setDismissing] = useState<OfferSuggestionDto[] | null>(null)
  const [offerId, setOfferId] = useState<string | null>(null)

  const all = data?.items ?? NO_ROWS
  const categories = useMemo(() => data?.categories ?? [], [data])
  const categoryOptions = useMemo(
    () => [
      ...categoryTree(categories).map(({ category: c, level }) => ({ value: String(c.id), label: level === 0 ? (c.name ?? '') : (c.path ?? '') })),
      ...(all.some((r) => r.categoryId == null) ? [{ value: NO_CATEGORY, label: t(`${P}.noCategory`) }] : []),
    ],
    [categories, all, t],
  )
  const brandOptions = useMemo(
    () => [...new Set(all.map((r) => r.brand).filter((b): b is string => !!b))].sort((a, b) => a.localeCompare(b)).map((b) => ({ value: b, label: b })),
    [all],
  )
  // todo menos el tipo: los números de los botones de tipo dicen lo que quedaría al escogerlo
  const base = useMemo(
    () => all.filter((r) => inCategory(r, category, categories) && (brand === '' || r.brand === brand) && matchesQ(q, r.sku, r.name, r.brand, r.categoryPath)),
    [all, category, categories, brand, q],
  )
  const counts = useMemo(() => countByType(base), [base])
  const rows = useMemo(() => (type === '' ? base : base.filter((r) => r.reasons?.some((x) => x.type === type))), [base, type])
  const selected = useMemo(() => all.filter((r) => chosen.has(r.productPublicId ?? '')), [all, chosen])
  const usable = useMemo(() => rows.filter((r) => r.suggestedPrice != null), [rows])

  const toggle = (id: string) =>
    setChosen((prev) => {
      const next = new Set(prev)
      if (!next.delete(id)) next.add(id)
      return next
    })

  const columns = useMemo<DataColumn<OfferSuggestionDto>[]>(() => {
    const qty = (n: number | null | undefined) => f.number(n ?? 0, { maximumFractionDigits: 1 })
    const pct = (n: number | null | undefined) => (n == null ? '—' : `${f.number(n, { maximumFractionDigits: 1 })} %`)
    const money = (n: number | null | undefined) => (n == null ? '—' : f.money(n, { unitPrice: n < 1 }))
    const reasons = (r: OfferSuggestionDto) => (r.reasons ?? []).map((x) => `${t(`${P}.type.${x.type}`)}: ${reasonText(t, f, x)}`).join(' · ')
    return [
      {
        id: 'product', header: t(`${P}.col.product`), card: 'title', sortValue: (r) => r.name, exportValue: (r) => r.name,
        cell: (r) => {
          const id = r.productPublicId ?? ''
          return (
            <label className="osg-product">
              <input type="checkbox" checked={chosen.has(id)} disabled={r.suggestedPrice == null} onChange={() => toggle(id)} aria-label={t(`${P}.choose`, { name: r.name ?? '' })}
                title={r.suggestedPrice == null ? t(`${P}.blocker.${r.blocker}`) : undefined} />
              <span>
                <b>{r.name}</b>
                <span className="osg-sub">{[r.sku, r.brand].filter(Boolean).join(' · ')}</span>
                {(r.otherOffers ?? []).map((o) => (
                  <span key={o.publicId} className="osg-sub">{t(`${P}.otherOffer.${o.state === 'SCHEDULED' ? 'SCHEDULED' : 'DRAFT'}`, { name: o.name ?? '' })}</span>
                ))}
              </span>
            </label>
          )
        },
      },
      { id: 'department', header: t(`${P}.col.department`), sortValue: (r) => r.department ?? t(`${P}.noCategory`), cell: (r) => r.department ?? <span className="osg-sub">{t(`${P}.noCategory`)}</span>, exportValue: (r) => r.department ?? t(`${P}.noCategory`) },
      { id: 'category', header: t(`${P}.col.category`), sortValue: (r) => r.categoryPath, cell: (r) => (r.categoryPath ? <span className="osg-path">{r.categoryPath}</span> : '—'), exportValue: (r) => r.categoryPath ?? '' },
      {
        id: 'reasons', header: t(`${P}.col.reasons`), cell: (r) => <ReasonsCell row={r} />, exportValue: reasons,
        sortValue: (r) => (r.severity ?? 0) * 100 + (r.reasons?.length ?? 0),
      },
      { id: 'stock', header: t(`${P}.col.stock`), align: 'end', sortValue: (r) => r.stock, cell: (r) => qty(r.stock) },
      { id: 'expiry', header: t(`${P}.col.expiry`), sortValue: (r) => r.nearestExpiry, cell: (r) => (r.nearestExpiry ? f.date(r.nearestExpiry) : '—') },
      { id: 'units30', header: t(`${P}.col.units30`), align: 'end', sortValue: (r) => r.units30, cell: (r) => qty(r.units30) },
      { id: 'units90', header: t(`${P}.col.units90`), align: 'end', sortValue: (r) => r.units90, cell: (r) => qty(r.units90) },
      {
        id: 'price', header: t(`${P}.col.price`), align: 'end', sortValue: (r) => r.currentPrice,
        cell: (r) => (<span className="osg-price">{money(r.currentPrice)}<span className="osg-sub">{t(`${P}.costLine`, { cost: money(r.cost) })}</span><span className="osg-sub">{t(`${P}.marginLine`, { margin: pct(r.currentMarginPercent) })}</span></span>),
      },
      {
        id: 'suggested', header: t(`${P}.col.suggested`), align: 'end', sortValue: (r) => r.suggestedPrice,
        cell: (r) =>
          r.suggestedPrice == null ? (
            <span className="osg-blocked">{t(`${P}.blocker.${r.blocker}`)}</span>
          ) : (
            <span className="osg-price">
              <b>{money(r.suggestedPrice)}</b>
              <span className="osg-sub">−{pct(r.discountPercent)}</span>
              <span className="osg-sub">{t(`${P}.marginLine`, { margin: pct(r.suggestedMarginPercent) })}</span>
              {r.limitedByFloor && <span className="osg-sub">{t(`${P}.limited`)}</span>}
              {r.targeted && <span className="osg-sub">{t(`${P}.targeted`, { n: r.clientPublicIds?.length ?? 0 })}</span>}
            </span>
          ),
      },
    ]
  }, [t, f, chosen])

  // el archivo lleva cada dato en su columna (en pantalla van juntos para que quepan)
  const exportColumns = useMemo<DataColumn<OfferSuggestionDto>[]>(() => {
    const by = new Map(columns.map((c) => [c.id, c]))
    const plain = (id: string, value: (r: OfferSuggestionDto) => string | number | null | undefined, end = true): DataColumn<OfferSuggestionDto> =>
      ({ id, header: t(`${P}.col.${id}`), cell: () => null, exportValue: value, align: end ? 'end' : undefined })
    return [
      plain('sku', (r) => r.sku, false), by.get('product')!, plain('brand', (r) => r.brand, false), by.get('department')!, by.get('category')!, by.get('reasons')!, plain('stock', (r) => r.stock),
      by.get('expiry')!, plain('units30', (r) => r.units30), plain('units90', (r) => r.units90), plain('price', (r) => r.currentPrice), plain('cost', (r) => r.cost), plain('margin', (r) => r.currentMarginPercent),
      plain('suggested', (r) => r.suggestedPrice), plain('discount', (r) => r.discountPercent), plain('newMargin', (r) => r.suggestedMarginPercent),
      plain('note', (r) => (r.blocker ? t(`${P}.blocker.${r.blocker}`) : r.targeted ? t(`${P}.targeted`, { n: r.clientPublicIds?.length ?? 0 }) : ''), false),
    ]
  }, [columns, t])

  const rowActions = useMemo<RowAction<OfferSuggestionDto>[]>(() => [{ key: 'dismiss', label: t(`${P}.dismiss.one`), icon: <IconXCircle />, onClick: (r) => setDismissing([r]) }], [t])

  const hints = [
    (data?.inOfferCount ?? 0) > 0 ? t(`${P}.inOffer`, { n: data?.inOfferCount ?? 0 }) : null,
    (data?.truncatedTypes ?? []).length > 0 ? t(`${P}.truncated`, { n: data?.maxPerType ?? 0, types: (data?.truncatedTypes ?? []).map((x) => t(`${P}.type.${x}`)).join(', ') }) : null,
  ].filter(Boolean)

  return (
    <FilterScope>
      <Filters
        onClear={() => {
          setCategory('')
          setBrand('')
          setType('')
          setQ('')
        }}
      >
        <SelectFilter label={t(`${P}.filter.category`)} value={category} onChange={setCategory} options={categoryOptions} />
        <SelectFilter label={t(`${P}.filter.brand`)} value={brand} onChange={setBrand} options={brandOptions} />
      </Filters>
      <div className="osg-types" role="group" aria-label={t(`${P}.filter.type`)}>
        <button type="button" aria-pressed={type === ''} onClick={() => setType('')}>
          {t(`${P}.filter.allTypes`)} <b>{f.number(base.length)}</b>
        </button>
        {SUGGESTION_TYPES.filter((k) => counts[k] || k === type).map((k) => (
          <button key={k} type="button" aria-pressed={type === k} title={t(`${P}.typeHelp.${k}`)} onClick={() => setType(type === k ? '' : k)}>
            {t(`${P}.type.${k}`)} <b>{f.number(counts[k] ?? 0)}</b>
          </button>
        ))}
      </div>
      <Panel flush icon={<IconPercent />} title={t(`${P}.panel`)} badge={data ? rows.length : undefined}>
        <div className="qrow">
          <QBox value={q} onChange={setQ} placeholder={t(`${P}.search`)} />
        </div>
        <div className="osg-bar" role="group" aria-label={t(`${P}.bar.label`)}>
          <span className="osg-count" aria-live="polite">{selected.length === 0 ? t(`${P}.bar.none`) : t(`${P}.bar.chosen`, { n: selected.length })}</span>
          <button type="button" className="btn flow sm" disabled={selected.length === 0} onClick={() => setCreating(true)}>{t(`${P}.bar.create`)}</button>
          <button type="button" className="btn sm" disabled={selected.length === 0} onClick={() => setDismissing(selected)}>{t(`${P}.bar.dismiss`)}</button>
          {usable.length > 0 && usable.some((r) => !chosen.has(r.productPublicId ?? '')) && (
            <button type="button" className="btn sm" onClick={() => setChosen(new Set([...chosen, ...usable.map((r) => r.productPublicId ?? '')]))}>{t(`${P}.bar.all`, { n: usable.length })}</button>
          )}
          {selected.length > 0 && <button type="button" className="btn sm" onClick={() => setChosen(new Set())}>{t(`${P}.bar.clear`)}</button>}
        </div>
        {query.isError ? (
          <p className="pb ferr" role="alert">{applyProblemDetails(query.error).title}</p>
        ) : (
          <div className="osg-table">
            <DataTable label={t(`${P}.panel`)} columns={columns} exportColumns={exportColumns} rows={rows} rowKey={(r) => r.productPublicId ?? ''} loading={query.isPending} rowActions={rowActions}
              rowClassName={(r) => (chosen.has(r.productPublicId ?? '') ? 'osg-on' : undefined)} dense
              empty={<EmptyState title={t(all.length === 0 ? `${P}.empty.title` : `${P}.empty.filtered`)} body={t(all.length === 0 ? `${P}.empty.body` : `${P}.empty.filteredBody`)} />} />
          </div>
        )}
        <div className="osg-foot">
          {hints.map((h) => <p key={h}>{h}</p>)}
          {data?.windowFrom && <p>{t(`${P}.how`, { date: f.date(data.windowFrom) })}</p>}
        </div>
      </Panel>
      <FlopsPanel flops={data?.notWorthRepeating ?? []} />
      {creating && data && (
        <CreateOfferDialog rows={selected} all={all} list={data} onAdd={toggle} onRemove={toggle} onClose={() => setCreating(false)}
          onCreated={(id) => {
            setCreating(false)
            setChosen(new Set())
            setOfferId(id)
          }} />
      )}
      {dismissing && (
        <DismissDialog rows={dismissing} onClose={() => setDismissing(null)}
          onDone={(ids) => {
            setChosen(new Set([...chosen].filter((id) => !ids.includes(id))))
            setDismissing(null)
          }} />
      )}
      {offerId && <OfferEditorModal publicId={offerId} onClose={() => setOfferId(null)} />}
    </FilterScope>
  )
}

/** Las ofertas ya vencidas que no subieron las ventas: un dato, no una sugerencia. */
function FlopsPanel({ flops }: { flops: OfferSuggestionFlopDto[] }) {
  const t = useT()
  const f = useFormat()
  const columns = useMemo<DataColumn<OfferSuggestionFlopDto>[]>(
    () => [
      { id: 'name', header: t(`${P}.flops.offer`), cell: (o) => <b>{o.name}</b>, sortValue: (o) => o.name, exportValue: (o) => o.name, card: 'title' },
      { id: 'dates', header: t(`${P}.flops.dates`), cell: (o) => `${f.date(o.validFrom ?? '')} – ${f.date(o.validTo ?? '')}`, sortValue: (o) => o.validTo },
      { id: 'units', header: t(`${P}.flops.units`), cell: (o) => f.number(o.units ?? 0), sortValue: (o) => o.units, align: 'end' },
      { id: 'previous', header: t(`${P}.flops.previous`), cell: (o) => f.number(o.previousUnits ?? 0), sortValue: (o) => o.previousUnits, align: 'end' },
    ],
    [t, f],
  )
  if (flops.length === 0) return null
  return (
    <Panel flush icon={<IconClock />} title={t(`${P}.flops.title`)} badge={flops.length}>
      <DataTable label={t(`${P}.flops.title`)} columns={columns} rows={flops} rowKey={(o) => o.offerPublicId ?? ''} pageSize={10} />
      <div className="osg-foot"><p>{t(`${P}.flops.help`)}</p></div>
    </Panel>
  )
}

export default function OfferSuggestionsScreen() {
  const t = useT()
  const [params, setParams] = useSearchParams()
  const raw = params.get('tab')
  const tab: Tab = (TABS as readonly string[]).includes(raw ?? '') ? (raw as Tab) : 'list'
  const change = (next: Tab) => setParams(next === 'list' ? {} : { tab: next }, { replace: true })
  const ICON: Record<Tab, ReactNode> = { list: <IconPercent />, dismissed: <IconClock />, criteria: <IconGear /> }
  return (
    <div className="wrap osg-screen">
      <div className="head">
        <div>
          <h1>{t(`${P}.title`)}</h1>
          <p>{t(`${P}.subtitle`)}</p>
        </div>
        <div className="act">
          <Link className="btn" to="/money/prices">{t(`${P}.toPrices`)}</Link>
        </div>
      </div>
      <Tabs<Tab> label={t(`${P}.tabs.label`)} value={tab} onChange={change} tabs={TABS.map((k) => ({ key: k, label: <>{ICON[k]} {t(`${P}.tabs.${k}`)}</> }))} />
      {tab === 'list' ? <SuggestionsTab /> : tab === 'dismissed' ? <DismissedTab /> : <CriteriaTab />}
    </div>
  )
}
