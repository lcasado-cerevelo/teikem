// Lote 251 (Lote B del plan de numeración de los documentos de la compañía) — Ajustes → Numeración. Una tabla por grupo (Compras, Almacén, Ventas…; los
// documentos de módulos apagados no llegan del servidor) con: Documento, Patrón (editable, con la ayuda de los comodines que ese documento admite),
// Ejemplo (en vivo con la vista previa del servidor, con un retraso corto: el analizador NO se duplica aquí), Reiniciar el consecutivo (Nunca / Cada año
// / Cada mes / Cada día, con la sugerencia según los comodines escritos), Siguiente número (solo hacia arriba) y «Restablecer». Guardar, subir y
// restablecer piden confirmar la identidad: el cliente abre el diálogo de reautenticación del kit ante el 403 `aal2_required` y reintenta solo.
// Sin admin.tenant todo es de solo lectura. Clases con prefijo `numb-`.
import { createContext, useContext, useMemo, useState } from 'react'
import { zonedInputFromUtc } from '../../../kernel/api/tenantZone'
import { applyProblemDetails } from '../../../kernel/api/problem'
import { useT } from '../../../kernel/i18n'
import { CARDS_QUERY, Chip, ConfirmDialog, DataTable, EmptyState, HelpTip, IconDoc, Panel, toast, useMediaQuery, type DataColumn } from '../../../kernel/ui'
import { IconRotateCcw } from '../../../kernel/ui/actionIcons'
import { useDebounced } from '../../warehouse/lineRules'
import {
  KNOWN_GROUPS,
  RESET_PERIODS,
  draftOf,
  groupDocuments,
  isDirty,
  isResetPeriod,
  nextValueProblem,
  countsPerClient,
  wildcardHelp,
  type NumberingDraft,
  type TenantNumberingDto,
} from './numbering'
import { useNumberingPreview, useResetNumbering, useSaveNumbering, useSetNextNumber, useTenantNumbering } from './numberingApi'

const NO_DOCS: TenantNumberingDto[] = []
const PREVIEW_DELAY_MS = 350

type T = ReturnType<typeof useT>

/** Error de una fila tras guardar (400 con el campo o 409/otro sin campo). */
interface RowError {
  field: 'pattern' | 'resetPeriod' | 'nextValue' | null
  message: string
}

function rowErrorOf(err: unknown): RowError {
  const p = applyProblemDetails(err)
  for (const f of ['pattern', 'resetPeriod', 'nextValue'] as const) {
    const m = p.errors[f]?.[0]
    if (m) return { field: f, message: m }
  }
  return { field: null, message: p.title }
}

function resetLabel(t: T, code: string | null | undefined): string {
  return isResetPeriod(code) ? t(`system.settings.numbering.reset.${code}`) : (code ?? '')
}

function groupLabel(t: T, group: string): string {
  return (KNOWN_GROUPS as readonly string[]).includes(group) ? t(`system.settings.numbering.groups.${group}`) : group
}

/** La vista previa del borrador de una fila (misma clave de consulta en todas las celdas de la fila: una sola petición). */
function useRowPreview(doc: TenantNumberingDto, draft: NumberingDraft | undefined) {
  const dirty = isDirty(draft, doc)
  const pattern = useDebounced(draft?.pattern ?? doc.pattern ?? '', PREVIEW_DELAY_MS)
  const reset = useDebounced(draft?.resetPeriod ?? doc.resetPeriod ?? 'NEVER', PREVIEW_DELAY_MS)
  const q = useNumberingPreview(doc.kind ?? '', pattern, reset, dirty)
  return { dirty, preview: dirty ? q.data : undefined, fetching: dirty && q.isFetching }
}

function ExampleCell({ doc, draft }: { doc: TenantNumberingDto; draft: NumberingDraft | undefined }) {
  const t = useT()
  const { dirty, preview, fetching } = useRowPreview(doc, draft)
  if (!dirty) return <span className="numb-ex mono">{doc.example}</span>
  if (!preview) return <span className="numb-sub">{t('common.loading')}</span>
  return (
    <span className="numb-ex-wrap" aria-live="polite" aria-busy={fetching}>
      <span className="numb-ex mono" data-testid={`numb-example-${doc.kind}`}>
        {preview.example ?? '—'}
      </span>
      {preview.usesSampleCodes && <span className="numb-sub">{t('system.settings.numbering.sampleCodes')}</span>}
    </span>
  )
}

function PatternCell({
  doc,
  draft,
  canEdit,
  saveError,
  onChange,
}: {
  doc: TenantNumberingDto
  draft: NumberingDraft | undefined
  canEdit: boolean
  saveError: RowError | undefined
  onChange: (pattern: string) => void
}) {
  const t = useT()
  const { preview } = useRowPreview(doc, draft)
  const name = doc.name ?? doc.kind ?? ''
  const live = preview && !preview.isValid && preview.errorField === 'pattern' ? preview.error : null
  const error = live ?? (saveError?.field === 'pattern' ? saveError.message : null)
  const errId = `numb-perr-${doc.kind}`
  const help = wildcardHelp(zonedInputFromUtc(new Date().toISOString()), new Date().getSeconds(), {
    client: doc.acceptsClient,
    consignee: doc.acceptsConsignee,
  })
  return (
    <div className="f numb-f numb-pat">
      <div className="numb-pat-row">
        <input
          className="mono"
          value={draft?.pattern ?? doc.pattern ?? ''}
          maxLength={80}
          spellCheck={false}
          autoComplete="off"
          disabled={!canEdit}
          aria-label={t('system.settings.numbering.patternOf', { name })}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errId : undefined}
          data-testid={`numb-pattern-${doc.kind}`}
          onChange={(e) => onChange(e.target.value)}
        />
        <HelpTip label={t('system.settings.numbering.wildcardsOf', { name })}>
          <span className="numb-tip">
            {help.map((w) => (
              <span key={w.token} className="numb-tip-row">
                <code>{w.token}</code> {t(`system.settings.numbering.wildcards.${w.key}`)} · <span className="mono">{w.example}</span>
              </span>
            ))}
          </span>
        </HelpTip>
      </div>
      {error && (
        <p className="ferr" id={errId} role="alert">
          {error}
        </p>
      )}
    </div>
  )
}

function ResetCell({
  doc,
  draft,
  canEdit,
  saveError,
  onChange,
}: {
  doc: TenantNumberingDto
  draft: NumberingDraft | undefined
  canEdit: boolean
  saveError: RowError | undefined
  onChange: (reset: string) => void
}) {
  const t = useT()
  const { preview } = useRowPreview(doc, draft)
  const name = doc.name ?? doc.kind ?? ''
  const value = draft?.resetPeriod ?? doc.resetPeriod ?? 'NEVER'
  const live = preview && !preview.isValid && preview.errorField === 'resetPeriod' ? preview.error : null
  const error = live ?? (saveError?.field === 'resetPeriod' ? saveError.message : null)
  const suggested = preview?.suggestedResetPeriod
  const errId = `numb-rerr-${doc.kind}`
  return (
    <div className="f numb-f">
      <select
        value={value}
        disabled={!canEdit}
        aria-label={t('system.settings.numbering.resetOf', { name })}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errId : undefined}
        data-testid={`numb-reset-${doc.kind}`}
        onChange={(e) => onChange(e.target.value)}
      >
        {RESET_PERIODS.map((r) => (
          <option key={r} value={r}>
            {t(`system.settings.numbering.reset.${r}`)}
          </option>
        ))}
      </select>
      {error && (
        <p className="ferr" id={errId} role="alert">
          {error}
        </p>
      )}
      {canEdit && suggested && isResetPeriod(suggested) && suggested !== value && (
        <button type="button" className="numb-link" onClick={() => onChange(suggested)}>
          {t('system.settings.numbering.useSuggested', { reset: resetLabel(t, suggested) })}
        </button>
      )}
    </div>
  )
}

function NextCell({
  doc,
  canEdit,
  text,
  saveError,
  busy,
  onText,
  onRaise,
}: {
  doc: TenantNumberingDto
  canEdit: boolean
  text: string | undefined
  saveError: RowError | undefined
  busy: boolean
  onText: (v: string) => void
  onRaise: (n: number) => void
}) {
  const t = useT()
  const name = doc.name ?? doc.kind ?? ''
  const current = doc.nextValue ?? 1
  if (countsPerClient(doc))
    return (
      <span className="numb-sub numb-perclient" title={t('system.settings.numbering.perClientHelp')}>
        {t('system.settings.numbering.perClient')}
      </span>
    )
  if (!canEdit) return <span className="mono">{current}</span>
  const value = text ?? String(current)
  const problem = text === undefined ? 'same' : nextValueProblem(value, current)
  const local = problem === 'below' ? t('system.settings.numbering.nextBelow', { n: current }) : problem === 'required' || problem === 'min' ? t('system.settings.numbering.nextInvalid') : null
  const error = local ?? (saveError?.field === 'nextValue' ? saveError.message : null)
  const errId = `numb-nerr-${doc.kind}`
  return (
    <div className="f numb-f">
      <div className="numb-next">
        <input
          className="mono"
          inputMode="numeric"
          value={value}
          aria-label={t('system.settings.numbering.nextOf', { name })}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errId : undefined}
          data-testid={`numb-next-${doc.kind}`}
          onChange={(e) => onText(e.target.value.replace(/[^\d]/g, ''))}
        />
        {problem === null && (
          <button type="button" className="btn sm flow" disabled={busy} data-testid={`numb-raise-${doc.kind}`} onClick={() => onRaise(Number(value))}>
            {t('system.settings.numbering.raise')}
          </button>
        )}
      </div>
      {error && (
        <p className="ferr" id={errId} role="alert">
          {error}
        </p>
      )}
    </div>
  )
}

/**
 * Estado de las filas (borradores, errores, siguiente número escrito) y sus acciones. Va en un contexto y NO en las columnas: `DataTable` pinta cada
 * celda como un componente con la función de la columna, así que unas columnas que cambian en cada tecla volverían a montar los controles (se pierde el foco).
 */
interface RowsApi {
  drafts: Record<string, NumberingDraft>
  nextTexts: Record<string, string>
  errors: Record<string, RowError>
  canEdit: boolean
  savePending: boolean
  nextPending: boolean
  edit: (doc: TenantNumberingDto, change: Partial<NumberingDraft>) => void
  discard: (kind: string) => void
  saveRow: (doc: TenantNumberingDto) => void
  raise: (doc: TenantNumberingDto, n: number) => void
  setNextText: (kind: string, v: string) => void
  askRestore: (doc: TenantNumberingDto) => void
}

const RowsContext = createContext<RowsApi | null>(null)

function useRows(): RowsApi {
  const v = useContext(RowsContext)
  if (!v) throw new Error('NumberingTab: falta el contexto de las filas')
  return v
}

function PatternCol({ doc }: { doc: TenantNumberingDto }) {
  const r = useRows()
  const k = doc.kind ?? ''
  return <PatternCell doc={doc} draft={r.drafts[k]} canEdit={r.canEdit} saveError={r.errors[k]} onChange={(pattern) => r.edit(doc, { pattern })} />
}

function ExampleCol({ doc }: { doc: TenantNumberingDto }) {
  const r = useRows()
  return <ExampleCell doc={doc} draft={r.drafts[doc.kind ?? '']} />
}

function ResetCol({ doc }: { doc: TenantNumberingDto }) {
  const r = useRows()
  const k = doc.kind ?? ''
  return <ResetCell doc={doc} draft={r.drafts[k]} canEdit={r.canEdit} saveError={r.errors[k]} onChange={(resetPeriod) => r.edit(doc, { resetPeriod })} />
}

function NextCol({ doc }: { doc: TenantNumberingDto }) {
  const r = useRows()
  const k = doc.kind ?? ''
  return (
    <NextCell
      doc={doc}
      canEdit={r.canEdit}
      text={r.nextTexts[k]}
      saveError={r.errors[k]}
      busy={r.nextPending}
      onText={(v) => r.setNextText(k, v)}
      onRaise={(n) => r.raise(doc, n)}
    />
  )
}

function ActionsCol({ doc }: { doc: TenantNumberingDto }) {
  const t = useT()
  const r = useRows()
  const kind = doc.kind ?? ''
  const dirty = isDirty(r.drafts[kind], doc)
  const name = doc.name ?? kind
  // en tarjetas la etiqueta «Acciones» siempre se ve: sin nada que hacer se dice, en vez de dejarla vacía
  const cards = useMediaQuery(CARDS_QUERY)
  if (!dirty && doc.isFactory) return cards ? <span className="numb-sub">{t('system.settings.numbering.noActions')}</span> : null
  return (
    <div className="numb-actions">
      {dirty && (
        <>
          <button type="button" className="btn sm flow" disabled={r.savePending} data-testid={`numb-save-${kind}`} onClick={() => r.saveRow(doc)}>
            {t('system.settings.numbering.save')}
          </button>
          <button type="button" className="btn sm" onClick={() => r.discard(kind)}>
            {t('system.settings.numbering.discard')}
          </button>
        </>
      )}
      {!dirty && !doc.isFactory && (
        <button type="button" className="btn sm" data-testid={`numb-restore-${kind}`} title={t('system.settings.numbering.restoreOf', { name })} onClick={() => r.askRestore(doc)}>
          <IconRotateCcw /> {t('system.settings.numbering.restore')}
        </button>
      )}
    </div>
  )
}

export function NumberingTab({ canEdit }: { canEdit: boolean }) {
  const t = useT()
  const query = useTenantNumbering()
  const save = useSaveNumbering()
  const setNext = useSetNextNumber()
  const reset = useResetNumbering()
  const docs = query.data ?? NO_DOCS
  const groups = useMemo(() => groupDocuments(docs), [docs])
  const [drafts, setDrafts] = useState<Record<string, NumberingDraft>>({})
  const [nextTexts, setNextTexts] = useState<Record<string, string>>({})
  const [errors, setErrors] = useState<Record<string, RowError>>({})
  const [restoring, setRestoring] = useState<TenantNumberingDto | null>(null)
  // en el teléfono la ayuda de los comodines empieza plegada (si no, ocupa toda la primera pantalla)
  const cards = useMediaQuery(CARDS_QUERY)

  const clearError = (kind: string) =>
    setErrors((e) => {
      if (!(kind in e)) return e
      const next = { ...e }
      delete next[kind]
      return next
    })

  const edit = (doc: TenantNumberingDto, change: Partial<NumberingDraft>) => {
    const kind = doc.kind ?? ''
    setDrafts((d) => ({ ...d, [kind]: { ...(d[kind] ?? draftOf(doc)), ...change } }))
    clearError(kind)
  }

  const discard = (kind: string) => {
    setDrafts((d) => {
      const next = { ...d }
      delete next[kind]
      return next
    })
    clearError(kind)
  }

  const saveRow = async (doc: TenantNumberingDto) => {
    const kind = doc.kind ?? ''
    const draft = drafts[kind]
    if (!draft) return
    try {
      await save.mutateAsync({ kind, pattern: draft.pattern.trim(), resetPeriod: draft.resetPeriod })
      discard(kind)
      toast.success(t('system.settings.numbering.saved', { name: doc.name ?? kind }))
    } catch (err) {
      const e = rowErrorOf(err)
      setErrors((x) => ({ ...x, [kind]: e }))
      if (e.field === null) toast.error(e.message)
    }
  }

  const raise = async (doc: TenantNumberingDto, nextValue: number) => {
    const kind = doc.kind ?? ''
    try {
      await setNext.mutateAsync({ kind, nextValue })
      setNextTexts((x) => {
        const next = { ...x }
        delete next[kind]
        return next
      })
      toast.success(t('system.settings.numbering.raised', { name: doc.name ?? kind, n: nextValue }))
    } catch (err) {
      const e = rowErrorOf(err)
      if (e.field === 'nextValue') setErrors((x) => ({ ...x, [kind]: e }))
      else toast.error(e.message)
    }
  }

  const columns = useMemo<DataColumn<TenantNumberingDto>[]>(
    () => [
      {
        id: 'document',
        header: t('system.settings.numbering.col.document'),
        card: 'title',
        sortValue: (d) => d.name ?? d.kind,
        exportValue: (d) => d.name ?? d.kind,
        cell: (d) => (
          <div className="numb-doc">
            <span className="numb-doc-name">
              <b>{d.name ?? d.kind}</b>
              {!d.isFactory && <Chip tone="route">{t('system.settings.numbering.custom')}</Chip>}
            </span>
            <span className="numb-sub">
              {t('system.settings.numbering.factory', { pattern: d.defaultPattern ?? '' })}
              {d.acceptsClient && d.acceptsConsignee
                ? ` · ${t('system.settings.numbering.acceptsBoth')}`
                : d.acceptsClient
                  ? ` · ${t('system.settings.numbering.acceptsClient')}`
                  : d.acceptsConsignee
                    ? ` · ${t('system.settings.numbering.acceptsConsignee')}`
                    : ''}
            </span>
            {d.kind === 'PACKBATCH' && <span className="numb-sub numb-warn">{t('system.settings.numbering.packWarning')}</span>}
          </div>
        ),
      },
      {
        id: 'pattern',
        header: t('system.settings.numbering.col.pattern'),
        sortValue: (d) => d.pattern,
        exportValue: (d) => d.pattern,
        cell: (d) => <PatternCol doc={d} />,
      },
      {
        id: 'example',
        header: t('system.settings.numbering.col.example'),
        sortValue: (d) => d.example,
        exportValue: (d) => d.example,
        cell: (d) => <ExampleCol doc={d} />,
      },
      {
        id: 'reset',
        header: t('system.settings.numbering.col.reset'),
        sortValue: (d) => resetLabel(t, d.resetPeriod),
        exportValue: (d) => resetLabel(t, d.resetPeriod),
        cell: (d) => <ResetCol doc={d} />,
      },
      {
        id: 'next',
        header: t('system.settings.numbering.col.next'),
        align: 'end',
        sortValue: (d) => d.nextValue ?? 0,
        exportValue: (d) => d.nextValue ?? 0,
        cell: (d) => <NextCol doc={d} />,
      },
      ...(canEdit
        ? [
            {
              id: 'actions',
              header: t('system.settings.numbering.col.actions'),
              exportable: false,
              cell: (d: TenantNumberingDto) => <ActionsCol doc={d} />,
            } satisfies DataColumn<TenantNumberingDto>,
          ]
        : []),
    ],
    // estables: el estado de las filas llega por RowsContext
    [t, canEdit],
  )

  if (query.isError) return <EmptyState title={t('system.settings.numbering.loadError')} body={applyProblemDetails(query.error).title} />

  const help = wildcardHelp(zonedInputFromUtc(new Date().toISOString()), new Date().getSeconds(), { client: true, consignee: true })
  const rows: RowsApi = {
    drafts,
    nextTexts,
    errors,
    canEdit,
    savePending: save.isPending,
    nextPending: setNext.isPending,
    edit,
    discard,
    saveRow: (doc) => void saveRow(doc),
    raise: (doc, n) => void raise(doc, n),
    setNextText: (kind, v) => {
      setNextTexts((x) => ({ ...x, [kind]: v }))
      clearError(kind)
    },
    askRestore: setRestoring,
  }

  return (
    <RowsContext.Provider value={rows}>
      <div className="numb">
        <p className="note numb-note" role="note">
          <b>{t('system.settings.numbering.keepNote')}</b> {canEdit && t('system.settings.numbering.identityNote')}
        </p>

        <Panel icon={<IconDoc />} title={t('system.settings.numbering.helpTitle')}>
          <details className="numb-help" open={!cards} key={cards ? 'cards' : 'table'}>
            <summary>{t('system.settings.numbering.helpToggle')}</summary>
            <p className="set-d">{t('system.settings.numbering.helpBasics')}</p>
            <ul className="numb-wc" aria-label={t('system.settings.numbering.helpTitle')}>
              {help.map((w) => (
                <li key={w.token}>
                  <code>{w.token}</code>
                  <span>{t(`system.settings.numbering.wildcards.${w.key}`)}</span>
                  <span className="mono numb-wc-ex">{w.example}</span>
                </li>
              ))}
            </ul>
            <p className="set-d">{t('system.settings.numbering.helpCodes')}</p>
          </details>
        </Panel>

        {query.isPending ? (
          <Panel flush title={t('system.settings.numbering.title')}>
            <DataTable columns={columns} rows={NO_DOCS} rowKey={(d) => d.kind ?? ''} loading label={t('system.settings.numbering.title')} />
          </Panel>
        ) : groups.length === 0 ? (
          <EmptyState title={t('system.settings.numbering.empty')} />
        ) : (
          groups.map((g) => (
            <Panel key={g.group} flush icon={<IconDoc />} title={groupLabel(t, g.group)} badge={g.items.length}>
              <DataTable
                columns={columns}
                rows={g.items}
                rowKey={(d) => d.kind ?? ''}
                pagination={false}
                exportable={false}
                label={t('system.settings.numbering.tableOf', { group: groupLabel(t, g.group) })}
              />
            </Panel>
          ))
        )}

        <ConfirmDialog
          open={restoring !== null}
          title={t('system.settings.numbering.restoreTitle', { name: restoring?.name ?? '' })}
          message={t('system.settings.numbering.restoreMessage', {
            pattern: restoring?.defaultPattern ?? '',
            reset: resetLabel(t, restoring?.defaultResetPeriod),
          })}
          confirmLabel={t('system.settings.numbering.restore')}
          onConfirm={async () => {
            if (!restoring) return
            const kind = restoring.kind ?? ''
            await reset.mutateAsync(kind)
            discard(kind)
            toast.success(t('system.settings.numbering.restored', { name: restoring.name ?? kind }))
            setRestoring(null)
          }}
          onClose={() => setRestoring(null)}
        />
      </div>
    </RowsContext.Provider>
  )
}
