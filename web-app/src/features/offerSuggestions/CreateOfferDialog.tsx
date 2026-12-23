// «Crear oferta en borrador»: nombre propuesto (con el departamento si es uno solo), vigencia, público y el precio de cada renglón antes de crear. El servidor vuelve a
// revisar cada precio (entre el piso y el de hoy) y deja la oferta EN BORRADOR; al crearla se abre su ficha, donde se le ponen fotos, clientes y se publica.
import { useMemo, useState } from 'react'
import { applyProblemDetails } from '../../kernel/api/problem'
import { useFormat } from '../../kernel/format'
import { useT } from '../../kernel/i18n'
import { DateField, IconTrash, Modal, toast } from '../../kernel/ui'
import { parsePrice } from '../warehouse/priceListRules'
import { useSuggestionActions, useSuggestionSettings, type OfferSuggestionDto, type OfferSuggestionListDto } from './offerSuggestionsApi'
import { addDays, marginOf, missingPartners, priceIssue, proposedName, suggestedAudience } from './offerSuggestionsRules'

const P = 'offerSuggestions.create'

interface Props {
  rows: OfferSuggestionDto[]
  all: readonly OfferSuggestionDto[]
  list: OfferSuggestionListDto
  onAdd: (productId: string) => void
  onRemove: (productId: string) => void
  onClose: () => void
  onCreated: (offerId: string) => void
}

export function CreateOfferDialog({ rows, all, list, onAdd, onRemove, onClose, onCreated }: Props) {
  const t = useT()
  const f = useFormat()
  const settings = useSuggestionSettings()
  const { createOffer } = useSuggestionActions()
  const today = list.today ?? f.today()
  const [from, setFrom] = useState(today)
  const [typedTo, setTo] = useState<string | null>(null)   // null = hoy + los días del criterio
  const [typedName, setName] = useState<string | null>(null)   // null = el propuesto (cambia con las fechas y lo escogido)
  const [typedMode, setMode] = useState<'ALL' | 'INCLUDE' | null>(null)
  const [prices, setPrices] = useState<Record<string, string>>({})
  const [notes, setNotes] = useState(() => t(`${P}.notesDefault`, { date: f.date(today) }))
  const [tried, setTried] = useState(false)
  const [error, setError] = useState<string[] | null>(null)

  const audience = useMemo(() => suggestedAudience(rows), [rows])
  const partners = useMemo(() => missingPartners(rows, all), [rows, all])
  const to = typedTo ?? addDays(from || today, (settings.data?.offerDays ?? 14) - 1)
  const name = typedName ?? proposedName(t, f, rows, from).slice(0, 120)
  const mode = typedMode === 'INCLUDE' && audience.clientIds.length === 0 ? 'ALL' : (typedMode ?? audience.mode)
  const clientNames = useMemo(() => {
    const byId = new Map((list.clients ?? []).map((c) => [c.clientPublicId, c.name ?? '']))
    return audience.clientIds.map((id) => byId.get(id) ?? '').filter(Boolean)
  }, [list.clients, audience])
  const money = (n: number | null | undefined) => (n == null ? '—' : f.money(n, { unitPrice: n < 1 }))
  const textOf = (r: OfferSuggestionDto) => prices[r.productPublicId ?? ''] ?? String(r.suggestedPrice ?? '')
  const issueOf = (r: OfferSuggestionDto) => {
    const issue = priceIssue(parsePrice(textOf(r)), r)
    return issue && t(`${P}.price.${issue}`, { floor: money(r.floorPrice), current: money(r.currentPrice) })
  }
  const nameError = name.trim() === '' ? t(`${P}.nameRequired`) : null
  const dateError = !from ? t(`${P}.fromRequired`) : to && to < from ? t(`${P}.toBeforeFrom`) : null
  const busy = createOffer.isPending

  const save = async () => {
    setTried(true)
    setError(null)
    if (nameError || dateError || rows.length === 0 || rows.some((r) => issueOf(r))) return
    try {
      const offer = await createOffer.mutateAsync({
        name: name.trim(), validFrom: from, validTo: to || null, audienceMode: mode, clientPublicIds: mode === 'INCLUDE' ? audience.clientIds : null, notes: notes.trim() || null,
        items: rows.map((r) => ({ productPublicId: r.productPublicId, price: parsePrice(textOf(r)) })),
      })
      toast.success(t(`${P}.created`, { name: offer.name ?? '' }))
      onCreated(offer.publicId ?? '')
    } catch (e) {
      const problem = applyProblemDetails(e)
      const details = [...new Set(Object.values(problem.errors).flat())]
      setError(details.length > 0 ? details : [problem.title])
    }
  }

  return (
    <Modal
      open
      size="lg"
      title={t(`${P}.title`)}
      onClose={onClose}
      dismissible={!busy}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose} disabled={busy}>{t('common.cancel')}</button>
          <button type="button" className="btn flow" onClick={() => void save()} disabled={busy || rows.length === 0}>{busy ? t('common.loading') : t(`${P}.save`)}</button>
        </>
      }
    >
      {error && <div className="form-alert" role="alert">{error.map((m) => <div key={m}>{m}</div>)}</div>}
      <p className="osg-note">{t(`${P}.intro`)}</p>
      <div className="f">
        <label htmlFor="osg-name">{t(`${P}.name`)}<span className="req" aria-hidden="true">*</span></label>
        <input id="osg-name" type="text" maxLength={120} value={name} onChange={(e) => setName(e.target.value)} aria-invalid={tried && !!nameError} />
        {tried && nameError && <p className="ferr" role="alert">{nameError}</p>}
      </div>
      <div className="r2">
        <div className="f">
          <label htmlFor="osg-from">{t(`${P}.from`)}<span className="req" aria-hidden="true">*</span></label>
          <DateField id="osg-from" value={from} onChange={setFrom} />
        </div>
        <div className="f">
          <label htmlFor="osg-to">{t(`${P}.to`)}</label>
          <DateField id="osg-to" value={to} onChange={setTo} min={from} />
        </div>
      </div>
      {tried && dateError && <p className="ferr" role="alert">{dateError}</p>}
      {audience.clientIds.length > 0 && (
        <fieldset className="osg-group osg-audience">
          <legend>{t(`${P}.audience`)}</legend>
          <label><input type="radio" name="osg-mode" checked={mode === 'ALL'} onChange={() => setMode('ALL')} /> <span>{t(`${P}.audienceAll`)}</span></label>
          <label><input type="radio" name="osg-mode" checked={mode === 'INCLUDE'} onChange={() => setMode('INCLUDE')} /> <span>{t(`${P}.audienceSome`, { n: audience.clientIds.length })}</span></label>
          <p className="osg-sub">{clientNames.slice(0, 6).join(', ')}{clientNames.length > 6 ? ` ${t(`${P}.andMore`, { n: clientNames.length - 6 })}` : ''}</p>
          {audience.mixed && <p className="osg-sub">{t(`${P}.mixed`)}</p>}
        </fieldset>
      )}
      {partners.map(({ row, partner }) => (
        <div key={partner.productPublicId} className="osg-partner">
          <span>{t(`${P}.partner`, { a: row.name ?? '', b: partner.name ?? '' })}</span>
          <button type="button" className="btn sm" onClick={() => onAdd(partner.productPublicId ?? '')}>{t(`${P}.addPartner`)}</button>
        </div>
      ))}
      <ul className="osg-lines" aria-label={t(`${P}.lines`)}>
        {rows.map((r) => {
          const id = r.productPublicId ?? ''
          const issue = issueOf(r)
          const margin = marginOf(parsePrice(textOf(r)), r.cost)
          return (
            <li key={id}>
              <div className="osg-line-name">
                <b>{r.name}</b>
                <span className="osg-sub">{t(`${P}.lineInfo`, { sku: r.sku ?? '', price: money(r.currentPrice), floor: money(r.floorPrice) })}</span>
              </div>
              <div className="osg-line-price">
                <input type="text" inputMode="decimal" value={textOf(r)} aria-label={t(`${P}.priceOf`, { name: r.name ?? '' })} aria-invalid={!!issue} disabled={busy}
                  onChange={(e) => setPrices((p) => ({ ...p, [id]: e.target.value }))} />
                <span className="osg-sub">{t(`${P}.margin`, { margin: margin == null ? '—' : `${f.number(margin, { maximumFractionDigits: 1 })} %` })}</span>
              </div>
              <button type="button" className="rowbtn" aria-label={t(`${P}.remove`, { name: r.name ?? '' })} title={t(`${P}.remove`, { name: r.name ?? '' })} disabled={busy} onClick={() => onRemove(id)}>
                <IconTrash />
              </button>
              {issue && <p className="ferr" role="alert">{issue}</p>}
            </li>
          )
        })}
      </ul>
      {rows.length === 0 && <p className="osg-note">{t(`${P}.noLines`)}</p>}
      <div className="f">
        <label htmlFor="osg-notes">{t(`${P}.notes`)}</label>
        <textarea id="osg-notes" rows={2} maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </div>
    </Modal>
  )
}
