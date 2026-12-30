// Panel «Numeración»: quién asigna el número de orden y de factura (el cliente o Teikem, automático) y los tres formatos propios
// (orden, factura del cliente, paquete). Lote 252: los formatos aceptan los comodines de fecha y hora y {consignee} (no {client}); bajo cada
// campo, el SIGUIENTE número de ejemplo que arma el servidor (GET /clients/{id}/numbering/preview, con pausa entre teclas; un formato inválido
// muestra su mensaje exacto) y, si el campo está vacío, el patrón de la COMPAÑÍA que usa. Patrón vacío = el de la compañía. PATCH /number-settings.
import { zodResolver } from '@hookform/resolvers/zod'
import { useEffect, useMemo, useState } from 'react'
import { useForm, useFormState, useWatch } from 'react-hook-form'
import { Can, useCan } from '../../kernel/access'
import { applyProblemDetails } from '../../kernel/api/problem'
import { useT } from '../../kernel/i18n'
import { Field, Form, Panel, Select, TextInput, toast } from '../../kernel/ui'
import { IconHash } from '../../kernel/ui/screenIcons'
import { useClientNumberPreview, useUpdateNumberSettings } from './api'
import {
  buildNumberingRequest,
  CLIENT_WILDCARDS,
  effectivePattern,
  numberingSchema,
  numberingValuesOf,
  PATTERN_API_KIND,
  PATTERN_FIELD,
  PATTERN_MAX,
  type ClientDetail,
  type NumberingValues,
  type PatternIssue,
  type PatternKind,
} from './clientRules'

const PREVIEW_DELAY_MS = 300

/** Valor que se mantiene `delay` ms sin cambiar (pausa entre teclas antes de pedir el ejemplo al servidor). */
function useSettled(value: string, delay: number): string {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const id = setTimeout(() => setSettled(value), delay)
    return () => clearTimeout(id)
  }, [value, delay])
  return settled
}

/** Patrón de la compañía que usa el cliente sin formato propio (el efectivo del servidor cuando no tiene el suyo). */
function companyPatternOf(kind: PatternKind, client: ClientDetail): string | null {
  const n = client.numberSettings
  if (kind === 'package') return null   // el paquete no tiene patrón de la compañía: sin formato propio lleva el número del sistema
  const own = kind === 'order' ? n?.orderNumberFormat : n?.invoiceNumberFormat
  const eff = kind === 'order' ? n?.effectiveOrderNumberFormat : n?.effectiveInvoiceNumberFormat
  return own && own.trim() !== '' ? null : (eff ?? null)
}

/** Bajo un formato: el siguiente número de ejemplo (o el mensaje exacto del servidor), el patrón de la compañía que usa y el reinicio. */
function PatternExample({ kind, client }: { kind: PatternKind; client: ClientDetail }) {
  const t = useT()
  const raw = String(useWatch<NumberingValues>({ name: PATTERN_FIELD[kind] }) ?? '').trim()
  const settled = useSettled(raw, PREVIEW_DELAY_MS)
  const preview = useClientNumberPreview(client.publicId ?? '', PATTERN_API_KIND[kind], settled)
  const pending = settled !== raw || preview.isFetching
  const data = preview.data
  // si el campo ya muestra el error del guardado (el mismo mensaje del servidor), no se repite aquí
  const { errors } = useFormState<NumberingValues>({ name: PATTERN_FIELD[kind] })
  const fieldHasError = !!errors[PATTERN_FIELD[kind]]

  if (preview.isError && !pending) {
    if (fieldHasError) return null
    const p = applyProblemDetails(preview.error)
    return (
      <p className="meta cnum-ex" aria-live="polite">
        <span className="ferr">{Object.values(p.errors).flat()[0] ?? p.title}</span>
      </p>
    )
  }
  return (
    <div className="cnum-ex" aria-live="polite">
      <p className="meta cnum-next">
        {data?.systemNumber ? t('clients.numbering.example') : t('clients.numbering.next')}:{' '}
        <span className="mono cnum-val">{pending && !data ? '…' : (data?.value ?? '—')}</span>
      </p>
      {/* en su propia línea: junto al número, en la columna angosta del panel, el texto se partía en tres */}
      {data?.consigneeCode && !data.systemNumber ? <p className="meta cnum-note">{t('clients.numbering.withConsignee', { code: data.consigneeCode })}</p> : null}
      {data && !data.isOwn && data.systemNumber ? <p className="meta cnum-note">{t('clients.numbering.systemNumber')}</p> : null}
      {data && !data.isOwn && !data.systemNumber && data.companyPattern ? (
        <p className="meta cnum-note">
          {t('clients.numbering.usesCompany')}: <span className="mono">{data.companyPattern}</span>
        </p>
      ) : null}
      {data && data.resetPeriod && data.resetPeriod !== 'NEVER' ? <p className="meta cnum-note">{t(`clients.numbering.reset.${data.resetPeriod}`)}</p> : null}
    </div>
  )
}

/** Ayuda con los comodines que acepta el formato del cliente ({client} no). */
function WildcardHelp() {
  const t = useT()
  return (
    <div className="cnum-help">
      <p className="meta cnum-help-t">{t('clients.numbering.wildTitle')}</p>
      <ul className="cnum-wild">
        {CLIENT_WILDCARDS.map((w) => (
          <li key={w}>
            <code className="cnum-code">{`{${w}}`}</code> <span>{t(`clients.numbering.wild.${w}`)}</span>
          </li>
        ))}
      </ul>
      <p className="meta cnum-help-t">{t('clients.numbering.noClient')}</p>
    </div>
  )
}

export function ClientNumberingPanel({ client }: { client: ClientDetail }) {
  const t = useT()
  const canEdit = useCan('clients.update')
  const publicId = client.publicId ?? ''
  const save = useUpdateNumberSettings(publicId)
  const original = useMemo(() => numberingValuesOf(client), [client])

  const patternMessage = useMemo(
    () => (issue: PatternIssue) =>
      issue.code === 'badChar' ? t('clients.errors.patternBadChar', { ch: issue.ch }) : t(`clients.errors.pattern.${issue.code}`, { max: PATTERN_MAX }),
    [t],
  )
  const schema = useMemo(() => numberingSchema(patternMessage), [patternMessage])
  const form = useForm({ resolver: zodResolver(schema), values: original, resetOptions: { keepDirtyValues: true } })

  const assignerOptions = [
    { value: 'client', label: t('clients.numbering.byClient') },
    { value: 'teikem', label: t('clients.numbering.byTeikem') },
  ]
  const n = client.numberSettings
  const patternField = (kind: PatternKind, label: string) => (
    <div className="cl-pattern" key={kind}>
      <Field name={PATTERN_FIELD[kind]} label={label}>
        <TextInput
          maxLength={PATTERN_MAX}
          placeholder={kind === 'package' ? t('clients.numbering.systemShort') : effectivePattern(kind, '', companyPatternOf(kind, client))}
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
        />
      </Field>
      <PatternExample kind={kind} client={client} />
    </div>
  )
  const packageSummary = n?.packageNumberFormat ? (n?.packageNumberPreview ?? '') : t('clients.numbering.systemShort')

  return (
    <Panel
      icon={<IconHash />}
      title={t('clients.numbering.title')}
      collapsible
      defaultCollapsed
      summary={t('clients.summary.numberingExamples', {
        order: n?.orderNumberPreview ?? '',
        invoice: n?.invoiceNumberPreview ?? '',
        pkg: packageSummary,
      })}
    >
      <Form
        form={form}
        onSubmit={async (v) => {
          const updated = await save.mutateAsync(buildNumberingRequest(v))
          form.reset(numberingValuesOf(updated))
          toast.success(t('clients.saved'))
        }}
      >
        <fieldset className="cl-fs" disabled={!canEdit}>
          <div className="r2">
            <Field name="orderAssigner" label={t('clients.numbering.orderBy')}>
              <Select options={assignerOptions} />
            </Field>
            <Field name="invoiceAssigner" label={t('clients.numbering.invoiceBy')}>
              <Select options={assignerOptions} />
            </Field>
          </div>
          <p className="help">{t('clients.numbering.hint')}</p>
          <WildcardHelp />
          <div className="r3 cl-patterns">
            {patternField('order', t('clients.numbering.order'))}
            {patternField('invoice', t('clients.numbering.invoice'))}
            {patternField('package', t('clients.numbering.package'))}
          </div>
          <p className="help">{t('clients.numbering.emptyHelp')}</p>
          <p className="help">{t('clients.numbering.packageNeedsClient')}</p>
          {n?.packageNumberFormat && !n.packageNumberFormat.includes('{client}') && (
            <p className="help cnum-legacy" role="note">
              {t('clients.numbering.packageLegacy')}
            </p>
          )}
        </fieldset>
        <Can perm="clients.update">
          <div className="form-acts">
            <button type="submit" className="btn flow" disabled={form.formState.isSubmitting || !form.formState.isDirty}>
              {form.formState.isSubmitting ? t('common.loading') : t('ui.form.save')}
            </button>
          </div>
        </Can>
      </Form>
    </Panel>
  )
}
