// 2026-12-23 (pedido de Luis) — el SHOPPER (la circular) de una oferta, en su ficha:
//  · los datos de la oferta que solo salen ahí: titular y letras pequeñas del pie de cada página (varias líneas; al crear se proponen las de la compañía);
//  · los tres textos libres de cada renglón (texto de precio, letras pequeñas y dato especial): se imprimen tal como se escriben;
//  · la ventana «Shopper»: diseño, idioma, por departamento o corrido, qué departamentos, la vista previa del PDF y las descargas en PDF, Excel y CSV.
import { useEffect, useMemo, useRef, useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useCan } from '../../kernel/access'
import { applyProblemDetails } from '../../kernel/api/problem'
import { useLang, useT } from '../../kernel/i18n'
import { Chip, Modal, Spinner, toast } from '../../kernel/ui'
import { IconEdit } from '../../kernel/ui/actionIcons'
import { fetchOfferFlyer, saveOfferFlyer, useOfferActions, useOfferFlyerSettings, type OfferDto, type OfferItemDto } from './offerApi'
import {
  FLYER_FINE_PRINT_MAX,
  FLYER_LAYOUTS,
  FLYER_TITLE_MAX,
  flyerDepartments,
  flyerQuery,
  ITEM_FINE_PRINT_MAX,
  ITEM_HIGHLIGHT_MAX,
  ITEM_PRICE_TEXT_MAX,
  type FlyerFormat,
  type FlyerLayout,
} from './offerFlyerRules'
import type { OfferDraft } from './offerRules'
import { renderPdfPages } from './flyerPdf'
import './offerFlyer.css'

const F = 'offerFlyer'

function problemText(e: unknown): string {
  const p = applyProblemDetails(e)
  const fields = Object.values(p.errors ?? {}).flat()
  return [p.title, ...fields.filter((m) => m !== p.title)].join(' ')
}

/** Titular y letras pequeñas de la oferta. `draft.finePrint` null = sin tocar: al crear se ven (y se guardan) las de la compañía. */
export function OfferFlyerFields({ draft, isNew, readOnly, onChange }: { draft: OfferDraft; isNew: boolean; readOnly: boolean; onChange: (d: OfferDraft) => void }) {
  const t = useT()
  const canEdit = useCan('sales.pricelist')
  const { data: settings } = useOfferFlyerSettings(canEdit)
  const [company, setCompany] = useState(false)
  return (
    <section className="of-section" aria-labelledby="ofl-title">
      <h3 id="ofl-title">{t(`${F}.section`)}</h3>
      <p className="help">{t(`${F}.sectionHelp`)}</p>
      <div className="f">
        <label htmlFor="ofl-headline">{t(`${F}.headline`)}</label>
        <input id="ofl-headline" value={draft.flyerTitle} maxLength={FLYER_TITLE_MAX} disabled={readOnly} placeholder={draft.name || undefined} onChange={(e) => onChange({ ...draft, flyerTitle: e.target.value })} />
      </div>
      <div className="f">
        <label htmlFor="ofl-fine">{t(`${F}.finePrint`)}</label>
        <textarea
          id="ofl-fine"
          className="ofl-text"
          rows={3}
          value={draft.finePrint ?? (isNew ? (settings?.finePrintDefault ?? '') : '')}
          maxLength={FLYER_FINE_PRINT_MAX}
          disabled={readOnly}
          onChange={(e) => onChange({ ...draft, finePrint: e.target.value })}
        />
        {canEdit && !readOnly && (
          <button type="button" className="btn sm" onClick={() => setCompany(true)}>
            {t(`${F}.companyButton`)}
          </button>
        )}
      </div>
      {company && <CompanyFinePrintModal current={settings?.finePrintDefault ?? ''} onClose={() => setCompany(false)} />}
    </section>
  )
}

/** Las letras pequeñas con las que empieza cada oferta nueva (las que ya existen no cambian). */
function CompanyFinePrintModal({ current, onClose }: { current: string; onClose: () => void }) {
  const t = useT()
  const { saveFlyerSettings } = useOfferActions()
  const [text, setText] = useState(current)
  const [error, setError] = useState<string | null>(null)
  const save = async () => {
    setError(null)
    try {
      await saveFlyerSettings.mutateAsync(text)
      toast.success(t(`${F}.companySaved`))
      onClose()
    } catch (e) {
      setError(problemText(e))
    }
  }
  return (
    <Modal
      open
      title={t(`${F}.companyTitle`)}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="button" className="btn flow" disabled={saveFlyerSettings.isPending} onClick={() => void save()}>
            {t(`${F}.save`)}
          </button>
        </>
      }
    >
      <div className="f">
        <label htmlFor="ofl-company">{t(`${F}.finePrint`)}</label>
        <textarea id="ofl-company" className="ofl-text" rows={6} maxLength={FLYER_FINE_PRINT_MAX} value={text} onChange={(e) => setText(e.target.value)} />
      </div>
      <p className="help">{t(`${F}.companyHelp`)}</p>
      {error && (
        <p role="alert" className="err ferr">
          {error}
        </p>
      )}
    </Modal>
  )
}

/** Los textos del renglón en la tabla (lo que hay escrito) y el botón para cambiarlos. */
export function ItemTextsCell({ item, editable, onEdit }: { item: OfferItemDto; editable: boolean; onEdit: (item: OfferItemDto) => void }) {
  const t = useT()
  const any = Boolean(item.priceText || item.finePrint || item.highlight)
  return (
    <div className="ofl-cell">
      {any && (
        <div className="ofl-written">
          {(item.priceText || item.highlight) && (
            <span className="ofl-line">
              {item.priceText && <b>{item.priceText}</b>}
              {item.highlight && <Chip tone="cod">{item.highlight}</Chip>}
            </span>
          )}
          {item.finePrint && <span className="ofl-fine-text">{item.finePrint}</span>}
        </div>
      )}
      {editable ? (
        <button type="button" className="btn sm" title={any ? t(`${F}.editTexts`) : undefined} aria-label={t(`${F}.textsOf`, { sku: item.sku ?? '' })} onClick={() => onEdit(item)}>
          {any ? <IconEdit /> : t(`${F}.addTexts`)}
        </button>
      ) : (
        !any && '—'
      )}
    </div>
  )
}

/** Los tres textos libres de un renglón: opcionales, sin cálculos ni propuestas; se imprimen tal cual. */
export function ItemTextsModal({ offerId, item, onClose }: { offerId: string; item: OfferItemDto; onClose: () => void }) {
  const t = useT()
  const { setItemTexts } = useOfferActions()
  const [priceText, setPriceText] = useState(item.priceText ?? '')
  const [finePrint, setFinePrint] = useState(item.finePrint ?? '')
  const [highlight, setHighlight] = useState(item.highlight ?? '')
  const [error, setError] = useState<string | null>(null)
  const save = async () => {
    setError(null)
    try {
      await setItemTexts.mutateAsync({ publicId: offerId, itemId: item.id ?? 0, priceText, finePrint, highlight })
      toast.success(t(`${F}.textsSaved`))
      onClose()
    } catch (e) {
      setError(problemText(e))
    }
  }
  return (
    <Modal
      open
      title={t(`${F}.textsTitle`, { name: item.productName ?? item.sku ?? '' })}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="button" className="btn flow" disabled={setItemTexts.isPending} onClick={() => void save()}>
            {t(`${F}.save`)}
          </button>
        </>
      }
    >
      <p className="help">{t(`${F}.textsHelp`)}</p>
      <div className="f">
        <label htmlFor="ofl-i-price">{t(`${F}.priceText`)}</label>
        <input id="ofl-i-price" value={priceText} maxLength={ITEM_PRICE_TEXT_MAX} onChange={(e) => setPriceText(e.target.value)} />
      </div>
      <div className="f">
        <label htmlFor="ofl-i-fine">{t(`${F}.itemFinePrint`)}</label>
        <textarea id="ofl-i-fine" className="ofl-text" rows={4} value={finePrint} maxLength={ITEM_FINE_PRINT_MAX} onChange={(e) => setFinePrint(e.target.value)} />
      </div>
      <div className="f">
        <label htmlFor="ofl-i-high">{t(`${F}.highlight`)}</label>
        <input id="ofl-i-high" value={highlight} maxLength={ITEM_HIGHLIGHT_MAX} onChange={(e) => setHighlight(e.target.value)} />
      </div>
      {error && (
        <p role="alert" className="err ferr">
          {error}
        </p>
      )}
    </Modal>
  )
}

/** Las páginas del PDF, dibujadas al ancho disponible. Mientras llega la nueva se ven las de antes. */
function FlyerPages({ pdf }: { pdf: Blob }) {
  const t = useT()
  const box = useRef<HTMLDivElement>(null)
  const [failed, setFailed] = useState<Blob | null>(null) // el PDF que no se pudo dibujar
  useEffect(() => {
    let cancelled = false
    renderPdfPages(
      pdf,
      (canvas, page, total) => {
        canvas.setAttribute('role', 'img')
        canvas.setAttribute('aria-label', t(`${F}.pageOf`, { page: String(page), total: String(total) }))
        if (page === 1) box.current?.replaceChildren(canvas)
        else box.current?.append(canvas)
      },
      () => cancelled,
    ).catch(() => {
      if (!cancelled) setFailed(pdf)
    })
    return () => {
      cancelled = true
    }
  }, [pdf, t])
  return (
    <>
      {failed === pdf && <p className="help">{t(`${F}.previewFailed`)}</p>}
      <div ref={box} className="ofl-pages" tabIndex={0} role="group" aria-label={t(`${F}.preview`)} />
    </>
  )
}

/** «Shopper»: se escoge cómo sale, se ve antes de bajarlo y se baja en PDF, Excel o CSV. `unsaved` = hay datos de la oferta sin guardar (el shopper sale de lo guardado). */
export function OfferFlyerModal({ offer, unsaved, onClose }: { offer: OfferDto; unsaved: boolean; onClose: () => void }) {
  const t = useT()
  const uiLang = useLang()
  const publicId = offer.publicId ?? ''
  const departments = useMemo(() => flyerDepartments(offer.items ?? []), [offer.items])
  const [layout, setLayout] = useState<FlyerLayout>('grid3')
  const [lang, setLang] = useState<'es' | 'en'>(uiLang)
  const [grouped, setGrouped] = useState(true)
  const [excluded, setExcluded] = useState<number[]>([])
  const [busy, setBusy] = useState<FlyerFormat | null>(null)
  const query = flyerQuery({ layout, lang, grouped, excluded }, departments)

  const preview = useQuery({
    queryKey: ['/api/v1/offers', 'flyer', publicId, query],
    queryFn: () => fetchOfferFlyer(publicId, { ...query, format: 'pdf' }),
    enabled: query !== null,
    placeholderData: keepPreviousData,
    staleTime: 0,
    gcTime: 0, // la oferta pudo cambiar: cada vez que se abre se vuelve a pedir
    retry: false,
    meta: { handleAccessDenied: false },
  })

  const download = async (format: FlyerFormat) => {
    if (!query) return
    setBusy(format)
    try {
      saveOfferFlyer(await fetchOfferFlyer(publicId, { ...query, format }), format)
    } catch (e) {
      toast.error(problemText(e))
    } finally {
      setBusy(null)
    }
  }

  return (
    <Modal
      open
      size="xl"
      title={t(`${F}.title`, { name: offer.name ?? '' })}
      onClose={onClose}
      footer={
        <div className="ofl-foot">
          <button type="button" className="btn" onClick={onClose}>
            {t('common.close')}
          </button>
          {(['csv', 'xlsx', 'pdf'] as const).map((format) => (
            <button key={format} type="button" className={format === 'pdf' ? 'btn flow' : 'btn'} disabled={busy !== null || query === null} aria-busy={busy === format || undefined} onClick={() => void download(format)}>
              {t(`${F}.download.${format}`)}
            </button>
          ))}
        </div>
      }
    >
      <div className="ofl-modal">
        <div className="ofl-options">
          {unsaved && <p className="ofl-unsaved">{t(`${F}.unsaved`)}</p>}
          <div className="f">
            <label htmlFor="ofl-layout">{t(`${F}.layout`)}</label>
            <select id="ofl-layout" value={layout} onChange={(e) => setLayout(e.target.value as FlyerLayout)}>
              {FLYER_LAYOUTS.map((l) => (
                <option key={l} value={l}>
                  {t(`${F}.layouts.${l}`)}
                </option>
              ))}
            </select>
          </div>
          <div className="f">
            <label htmlFor="ofl-lang">{t(`${F}.lang`)}</label>
            <select id="ofl-lang" value={lang} onChange={(e) => setLang(e.target.value as 'es' | 'en')}>
              <option value="es">{t(`${F}.langs.es`)}</option>
              <option value="en">{t(`${F}.langs.en`)}</option>
            </select>
          </div>
          <label className="ofl-check">
            <input type="checkbox" checked={grouped} onChange={(e) => setGrouped(e.target.checked)} />
            <span>{t(`${F}.grouped`)}</span>
          </label>
          {departments.length > 1 && (
            <fieldset className="ofl-departments">
              <legend>{t(`${F}.departments`)}</legend>
              {departments.map((d) => (
                <label key={d.id} className="ofl-check">
                  <input
                    type="checkbox"
                    checked={!excluded.includes(d.id)}
                    onChange={(e) => setExcluded(e.target.checked ? excluded.filter((x) => x !== d.id) : [...excluded, d.id])}
                  />
                  <span>{`${d.name ?? t(`${F}.noDepartment`)} (${d.count})`}</span>
                </label>
              ))}
            </fieldset>
          )}
        </div>
        <section className="ofl-preview" aria-label={t(`${F}.preview`)} aria-busy={preview.isFetching}>
          {query === null ? (
            <p className="help">{t(`${F}.noneChosen`)}</p>
          ) : preview.isError ? (
            <p role="alert" className="err ferr">
              {problemText(preview.error)}
            </p>
          ) : preview.data ? (
            <FlyerPages pdf={preview.data.blob} />
          ) : (
            <Spinner block />
          )}
        </section>
      </div>
    </Modal>
  )
}
