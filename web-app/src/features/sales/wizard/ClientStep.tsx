// Lote 223 (P3) — paso 1 del pedido guiado: el CLIENTE (buscador por número o nombre, o «Cliente nuevo» con el alta mínima), la casilla Urgente con su nota y la
// forma de pago del pedido, prellenada con la del cliente y editable (si cambia, queda la marca «cambió»). Lote 235: el almacén solo se muestra si la compañía tiene
// más de uno activo, y viene YA escogido con el almacén principal (se puede cambiar; no es un campo vacío).
// Lote 260: con el catálogo del cliente, la forma de pago sigue la regla de su perfil (`PaymentFields`): sin `sales.payment.loosen` solo las iguales o más estrictas;
// con el permiso todas, y una más flexible pide el motivo (se limpia al volver a una permitida). Sin catálogo, como siempre.
import { useEffect, useRef, useState } from 'react'
import { Can } from '../../../kernel/access'
import { applyProblemDetails } from '../../../kernel/api/problem'
import { useLookups } from '../../../kernel/catalogs'
import { useT } from '../../../kernel/i18n'
import { Chip, Spinner } from '../../../kernel/ui'
import type { components } from '../../../kernel/api/schema'
import { needsPaymentNote, type PaymentPolicy, type PaymentServerErrors, type StoredPayment } from '../paymentChoice'
import { PaymentFields } from '../PaymentFields'
import type { StockWarehouse } from '../stockRules'
import { OverdueClientNotice } from '../overdue/OverdueNotice'
import { NewClientModal } from './NewClientModal'
import { TaxNoticeBanner } from './TaxNoticeBanner'
import { useClientSearch, type ClientListItemDto } from './wizardApi'
import { NOTES_MAX, withPaymentMethod, withPaymentNote, type WizardState } from './wizardRules'

type ClientDetailDto = components['schemas']['ClientDetailDto']

function useDebounced(value: string, ms = 300) {
  const [v, setV] = useState(value)
  useEffect(() => {
    const id = window.setTimeout(() => setV(value), ms)
    return () => window.clearTimeout(id)
  }, [value, ms])
  return v
}

export interface ClientStepProps {
  state: WizardState
  onChange: (next: (s: WizardState) => WizardState) => void
  onPickClient: (publicId: string | null, label: string) => void
  /** Ficha del cliente escogido (pueblo, estatus, forma de pago, exige firma). */
  client: ClientDetailDto | undefined
  clientLoading: boolean
  paymentChanged: boolean
  /** La compañía tiene más de un almacén activo: se muestra el campo Almacén. */
  needsWarehouse: boolean
  /** Lote 235: los almacenes activos (de GET /sales-orders/stock) y el de la orden (el escogido o, por omisión, el principal). */
  warehouses?: readonly StockWarehouse[]
  warehouseId?: string | null
  /** Alta mínima hecha: el cliente queda escogido. */
  onClientCreated: (client: ClientDetailDto) => void
  /** Lote 260: la regla de la forma de pago del cliente escogido (null = como siempre), la forma ya guardada en el borrador y los errores del servidor. */
  paymentPolicy?: PaymentPolicy | null
  storedPayment?: StoredPayment | null
  paymentErrors?: PaymentServerErrors
  /** Problema del motivo ya traducido (al pulsar «Siguiente» sin escribirlo). */
  paymentNoteError?: string | null
}

export function ClientStep({ state, onChange, onPickClient, client, clientLoading, paymentChanged, needsWarehouse, warehouses = [], warehouseId = null, onClientCreated, paymentPolicy = null, storedPayment = null, paymentErrors, paymentNoteError }: ClientStepProps) {
  const t = useT()
  const [q, setQ] = useState('')
  const [creating, setCreating] = useState(false)
  const search = useDebounced(q.trim())
  // la lista de clientes se despliega al tomar el foco el buscador (aunque no se escriba nada) y se cierra al perderlo
  const [open, setOpen] = useState(false)
  const results = useClientSearch(search)
  const searchRef = useRef<HTMLInputElement>(null)
  // si la compañía tiene un solo cliente, queda escogido por omisión (una vez; si luego lo cambian, no se vuelve a escoger solo)
  const autoPicked = useRef(false)
  useEffect(() => {
    if (autoPicked.current || state.clientPublicId || search !== '') return
    const only = results.data?.length === 1 ? results.data[0] : null
    if (only?.publicId) {
      autoPicked.current = true
      onPickClient(only.publicId, `${only.code} · ${only.name}`)
    }
  }, [results.data, search, state.clientPublicId, onPickClient])
  useEffect(() => {
    if (!state.clientPublicId) searchRef.current?.focus()
  }, [state.clientPublicId])
  const { data: methods = [] } = useLookups('SalesPaymentMethod')
  const { data: termOptions = [] } = useLookups('PaymentTerm', { includeDisabled: true })
  const isProspect = (client?.status ?? '').toUpperCase() === 'PROSPECT'
  const rows: ClientListItemDto[] = (results.data ?? []).slice(0, 30)

  return (
    <section className="wz-step" aria-labelledby="wz-step-title">
      <h2 id="wz-step-title">{t('salesWizard.client.title')}</h2>
      {state.clientPublicId && <TaxNoticeBanner clientPublicId={state.clientPublicId} />}
      {/* Lote 257: vencido del cliente (y si la regla no dejará solicitar la orden) */}
      {state.clientPublicId && <OverdueClientNotice clientPublicId={state.clientPublicId} />}
      {state.clientPublicId ? (
        <div className="wz-picked" role="status">
          <div className="wz-picked-main">
            <b>{client?.name ?? state.clientLabel}</b>
            <span className="help">
              {[client?.code ? t('salesWizard.client.number', { code: client.code }) : '', client?.physicalAddress?.city ?? ''].filter(Boolean).join(' · ')}
            </span>
            {isProspect && <Chip tone="warn">{t('salesWizard.client.prospect')}</Chip>}
            {clientLoading && <Spinner label={t('common.loading')} />}
          </div>
          <button type="button" className="btn" onClick={() => onPickClient(null, '')}>{t('salesWizard.client.change')}</button>
        </div>
      ) : (
        <div className="wz-search">
          <div className="f">
            <label htmlFor="wz-client-q">{t('salesWizard.client.search')}</label>
            <input id="wz-client-q" ref={searchRef} type="search" value={q} autoComplete="off" placeholder={t('salesWizard.client.searchPlaceholder')} onChange={(e) => setQ(e.target.value)} onFocus={() => setOpen(true)} onBlur={() => setOpen(false)} />
            <p className="help">{t('salesWizard.client.searchHelp')}</p>
          </div>
          {results.isError && <p className="ferr" role="alert">{applyProblemDetails(results.error).title}</p>}
          {search !== '' && results.isPending && <Spinner block />}
          {search !== '' && results.data && rows.length === 0 && <p className="help" role="status">{t('salesWizard.client.none')}</p>}
          {open && rows.length > 0 && (
            <ul className="wz-results" aria-label={t('salesWizard.client.results')} onMouseDown={(e) => e.preventDefault()}>
              {rows.map((c) => (
                <li key={c.publicId}>
                  <button type="button" className="unrow" onClick={() => onPickClient(c.publicId ?? null, `${c.code} · ${c.name}`)}>
                    <b>{c.name}</b>
                    <span className="meta">
                      {t('salesWizard.client.number', { code: c.code ?? '' })}
                      {(c.status ?? '').toUpperCase() === 'PROSPECT' && <> · {t('salesWizard.client.prospect')}</>}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <Can perm="clients.create_basic|clients.create">
            <button type="button" className="btn" onClick={() => setCreating(true)}>{t('salesWizard.client.new')}</button>
          </Can>
        </div>
      )}

      {needsWarehouse && (
        <div className="f">
          <label htmlFor="wz-wh">{t('salesWizard.client.warehouse')}</label>
          <select id="wz-wh" value={warehouseId ?? ''} onChange={(e) => onChange((s) => ({ ...s, warehousePublicId: e.target.value || null }))}>
            {/* un borrador puede traer un almacén que ya no está activo: se sigue viendo */}
            {warehouseId && !warehouses.some((w) => w.publicId === warehouseId) && <option value={warehouseId}>{t('salesWizard.client.warehouseOther')}</option>}
            {warehouses.map((w) => (
              <option key={w.publicId} value={w.publicId}>
                {w.code} · {w.name}{w.isMain ? ` (${t('salesWizard.client.warehouseMain')})` : ''}
              </option>
            ))}
          </select>
          <p className="help">{t('salesWizard.client.warehouseHelp')}</p>
        </div>
      )}

      <fieldset className="wz-fieldset">
        <legend>{t('salesWizard.client.orderData')}</legend>
        <label className="sw">
          <input type="checkbox" role="switch" checked={state.isUrgent} onChange={(e) => onChange((s) => ({ ...s, isUrgent: e.target.checked }))} />
          <span className="tk" aria-hidden="true" />
          <span>{t('salesWizard.client.urgent')}</span>
        </label>
        <div className="f">
          <label htmlFor="wz-notes">{t('salesWizard.client.notes')}</label>
          <textarea id="wz-notes" rows={3} maxLength={NOTES_MAX} value={state.notes} aria-describedby="wz-notes-count" onChange={(e) => onChange((s) => ({ ...s, notes: e.target.value }))} />
          <p className="help" id="wz-notes-count">{t('salesWizard.client.notesCount', { n: state.notes.length, max: NOTES_MAX })}</p>
        </div>
        <div className="r2">
          <PaymentFields
            idPrefix="wz"
            policy={state.clientPublicId ? paymentPolicy : null}
            method={state.paymentMethod}
            term={state.paymentTerm}
            note={state.paymentChangeNote}
            noteNeeded={needsPaymentNote(state.clientPublicId ? paymentPolicy : null, state.paymentMethod, state.paymentTerm, storedPayment)}
            onMethod={(v) => onChange((s) => {
              const n = withPaymentMethod(s, v)
              return withPaymentNote(n, needsPaymentNote(paymentPolicy, n.paymentMethod, n.paymentTerm, storedPayment))
            })}
            onTerm={(v) => onChange((s) => withPaymentNote({ ...s, paymentTerm: v }, needsPaymentNote(paymentPolicy, s.paymentMethod, v, storedPayment)))}
            onNote={(v) => onChange((s) => ({ ...s, paymentChangeNote: v }))}
            labels={{ payment: t('salesWizard.client.payment'), paymentNone: t('salesWizard.client.paymentNone'), term: t('salesWizard.client.term'), termNone: t('salesWizard.client.termNone') }}
            fallbackMethods={methods}
            fallbackTerms={termOptions}
            serverErrors={paymentErrors}
            noteError={paymentNoteError}
            methodExtra={paymentChanged && (
              <p className="help">
                <Chip tone="warn">{t('sales.badge.paymentChanged')}</Chip> {t('salesWizard.client.paymentChangedHelp')}
              </p>
            )}
          />
        </div>
      </fieldset>
      <NewClientModal
        open={creating}
        onClose={() => setCreating(false)}
        onCreated={(c) => {
          setCreating(false)
          onClientCreated(c)
        }}
      />
    </section>
  )
}
