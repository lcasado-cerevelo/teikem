// Pieza "Recolección y empaque" (Lote 13) — panel izquierdo "Recolección" de `PickBatchListScreen` (maqueta `picking()`;
// antes era el modal "Nueva recolección"). Solo con warehouse.pick (la pantalla no lo monta sin él).
// Almacén arriba (si la compañía tiene un solo almacén activo, ya elegido) y una rejilla de líneas en `DataTable`
// (`pagination={false}` y `exportable={false}`: filas con controles editables; tarjetas si el panel mide menos de 560 px):
// Producto (`ProductPickerInput` del almacén con existencia disponible y del mismo dueño que las demás filas; pista "N disp."),
// Cantidad, Posición (`BinPickerInput` con `options`: SOLO las posiciones donde el producto —y el lote, si se eligió— tiene
// disponible recolectable, cada una con su disponible, en el orden FEFO del servidor; la primera va "Sugerida" y se anuncia
// como "FEFO: …"; deshabilitada sin producto; al cambiar producto o lote una posición que ya no aplica se quita sola;
// vacía = el servidor elige por FEFO), Lote (solo LOT/SERIAL) y Series (solo SERIAL: botón "Series (n)" que
// abre un modal), papelera. Al elegir producto en la última fila se agrega otra vacía (hasta 100 líneas); "Añadir línea"
// también agrega una. "Recolectar (bajar de inventario)" graba TODO en un solo POST /api/v1/pick-batches (sin las filas
// vacías; los errores del servidor vuelven a su fila) y "Limpiar" deja una fila vacía. Al grabar: toast, líneas limpias
// (se queda el almacén) y `onCollected` (la lista la resalta); no navega a la ficha. Lógica pura en `collectForm.ts`.
import { zodResolver } from '@hookform/resolvers/zod'
import { useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useController, useFieldArray, useForm, useFormContext, useWatch } from 'react-hook-form'
import { useCan } from '../../kernel/access'
import { Link } from 'react-router-dom'
import { useTenantSettings } from '../../kernel/catalogs/api'
import { applyProblemDetails } from '../../kernel/api/problem'
import { useLang, useT } from '../../kernel/i18n'
import {
  ComboSelectInput,
  DataTable,
  Field,
  Form,
  IconBasket,
  IconCopy,
  IconGrid,
  IconTrash,
  Modal,
  NumberInput,
  Panel,
  Select,
  TextArea,
  toast,
  useElementWidth,
  type DataColumn,
  type RowAction,
} from '../../kernel/ui'
import { useFieldInfo } from '../../kernel/ui/formContext'
import { api, unwrap } from '../../kernel/api/client'
import {
  useCreateManualIssue,
  useCreatePickBatch,
  useExitOptions,
  useInventoryBalances,
  useManualIssueReasons,
  useProductLots,
  useWarehouses,
  type PickBatchDto,
  type ProductListItemDto,
} from './api'
import {
  buildCollectBody,
  collectSchema,
  EMPTY_COLLECT_LINE,
  fefoAvailable,
  fefoBinOptions,
  fefoCandidates,
  isBlankLine,
  MANUAL_NOTE_MAX,
  MAX_PICK_LINES,
  needsTrailingBlank,
  OWN,
  ownerFilterFor,
  planCollect,
  remapCollectErrors,
  exitLabel,
  firstExit,
  skippedRotation,
  type CollectFormValues,
  type CollectLine,
} from './collectForm'
import { formatNumber, parseSerials, type LineIssue } from './lineRules'
import { SessionContext } from '../../app/session'
import { buildManualIssueBody, initialReasonCode, lastReasonStorageKey, nextIdempotencyKey, readLastReason, writeLastReason } from './manualIssueView'
import { PackCapture } from './PackQuantity'
import type { CollectPreload } from './pickDocumentView'
import { BinPickerInput, ProductPickerInput, WarehousePickerInput, type BinPickerOption } from './pickers'
import { useProductPacks } from './useProductPacks'
import './warehouse.css'

/** Bajo este ancho del panel la rejilla pasa a tarjetas. */
const CARDS_BELOW_PX = 560
const FORM_ID = 'pick-batch-collect'

interface GridRow {
  key: string
  index: number
}

const NO_BIN_OPTIONS: BinPickerOption[] = []

const isLotTracked = (code: string | null | undefined) => code === 'LOT' || code === 'SERIAL'

/** Saldos disponibles del producto en el almacén (misma consulta para la pista "N disp." y el FEFO de la posición). */
function useLineStock(warehousePublicId: string | null, productPublicId: string | null) {
  const q = useInventoryBalances(
    {
      warehousePublicIds: warehousePublicId ? [warehousePublicId] : undefined,
      productPublicIds: productPublicId ? [productPublicId] : undefined,
      onlyAvailable: true,
      take: 200,
    },
    { enabled: Boolean(warehousePublicId && productPublicId), handleAccessDenied: false },
  )
  const on = Boolean(warehousePublicId && productPublicId)
  // mientras llega la del producto nuevo, keepPreviousData mostraría la del anterior: se ignora
  const items = q.isPlaceholderData || !on ? undefined : q.data?.items ?? undefined
  return { items, loading: on && (q.isLoading || q.isPlaceholderData), failed: on && q.isError }
}

// =====================================================================================================================
// Celdas de la rejilla (cada una lee su línea del formulario)
// =====================================================================================================================
function ProductCell({ index, warehousePublicId, onPicked }: { index: number; warehousePublicId: string | null; onPicked: (index: number, p: ProductListItemDto | null) => void }) {
  const t = useT()
  const lang = useLang()
  const lines = useWatch({ name: 'lines' }) as CollectLine[] | undefined
  const line = lines?.[index]
  const owner = ownerFilterFor(lines ?? [], index)
  const { items: stock } = useLineStock(warehousePublicId, line?.productPublicId ?? null)
  const available = line?.productPublicId ? (stock ? fefoAvailable(stock) : line.available) : null
  return (
    <Field
      name={`lines.${index}.productPublicId`}
      label={t('warehouse.pickBatches.collectPanel.lineProduct', { n: index + 1 })}
      hideLabel
      help={available != null ? t('warehouse.pickBatches.collectPanel.available', { qty: formatNumber(available, lang) }) : undefined}
    >
      <ProductPickerInput
        warehousePublicId={warehousePublicId}
        onlyAvailable
        ownOnly={owner.ownOnly}
        ownerClientPublicId={owner.ownerClientPublicId}
        disabled={!warehousePublicId}
        placeholder={warehousePublicId ? undefined : t('warehouse.pickBatches.pickWarehouseFirst')}
        onPicked={(p) => onPicked(index, p)}
      />
    </Field>
  )
}

function QuantityCell({ index }: { index: number }) {
  const t = useT()
  const { setValue } = useFormContext()
  const tracking = useWatch({ name: `lines.${index}.trackingTypeCode` }) as string
  const productPublicId = useWatch({ name: `lines.${index}.productPublicId` }) as string | null
  const quantity = useWatch({ name: `lines.${index}.quantity` }) as number | null
  // empaque de DESPACHO (2026-12-30): ayuda para capturar y ver el equivalente; salen unidades (por serie se escogen las series)
  const packLine = useWatch({ name: `lines.${index}.packLine` }) as CollectLine['packLine']
  const pack = useProductPacks([packLine, productPublicId], 'dispatch')(productPublicId)
  const label = t('warehouse.pickBatches.collectPanel.lineQty', { n: index + 1 })
  return (
    <div className="wpk-field">
      <Field name={`lines.${index}.quantity`} label={label} hideLabel>
        <NumberInput className="collect-qty" min={0} step={tracking === 'SERIAL' ? '1' : '0.001'} />
      </Field>
      {tracking !== 'SERIAL' && (
        <PackCapture pack={pack} quantity={quantity} label={label} onUse={(units) => setValue(`lines.${index}.quantity`, units, { shouldDirty: true, shouldValidate: true })} />
      )}
    </div>
  )
}

function BinCell({ index, warehousePublicId, enforced }: { index: number; warehousePublicId: string | null; enforced: boolean }) {
  const t = useT()
  const lang = useLang()
  const productPublicId = useWatch({ name: `lines.${index}.productPublicId` }) as string | null
  const lotId = useWatch({ name: `lines.${index}.lotId` }) as string
  const binId = useWatch({ name: `lines.${index}.binId` }) as string
  const { items: stock, loading, failed } = useLineStock(warehousePublicId, productPublicId)
  const exit = useExitOptions(warehousePublicId, productPublicId, { enabled: !enforced, handleAccessDenied: false })
  const lot = lotId ? Number(lotId) : null
  // solo donde hay disponible del producto (y del lote), en orden FEFO; sin producto, ninguna
  const options = useMemo<BinPickerOption[]>(
    () =>
      stock && productPublicId
        ? fefoBinOptions(stock, lot).map((b) => ({
            id: b.binId,
            code: b.binCode,
            zoneCode: b.zoneCode,
            zoneTypeCode: b.zoneTypeCode,
            hint: t('ui.binPicker.available', { qty: formatNumber(b.qtyAvailable, lang) }),
          }))
        : NO_BIN_OPTIONS,
    [stock, productPublicId, lot, t, lang],
  )
  // La propuesta es la del servidor (rank 1: FEFO o FIFO según la compañía y el producto); sin ella (sin inventory.view) la réplica FEFO de la pantalla
  const exitRows = exit.data?.items
  const proposed = firstExit(exitRows)
  const suggested = useMemo(() => (proposed?.binId != null ? [proposed.binId] : options.length > 0 ? [options[0].id] : []), [proposed, options])
  const first = stock && productPublicId && !binId ? fefoCandidates(stock, lot)[0] : undefined
  const hint = proposed && !binId ? t('warehouse.pickBatches.collectPanel.fefoHint', { bin: exitLabel(proposed) }) : first && !binId && !proposed ? t('warehouse.pickBatches.collectPanel.fefoHint', { bin: [first.binCode, first.lotNumber].filter(Boolean).join(' · ') }) : undefined
  // Rotación en modo «sugerir»: si escogió otra posición, se le advierte (puede seguir)
  const skipped = binId ? skippedRotation(exitRows, { binId: Number(binId) }) : null
  const warning = skipped ? t('warehouse.pickBatches.collectPanel.rotationSkips', { bin: exitLabel(skipped) }) : undefined
  if (enforced) return productPublicId ? <span className="collect-na">{t('warehouse.pickBatches.collectPanel.rotationAuto')}</span> : <span className="collect-na">—</span>
  return (
    <Field name={`lines.${index}.binId`} label={t('warehouse.pickBatches.collectPanel.lineBin', { n: index + 1 })} hideLabel help={warning ? <span className="collect-warn" role="alert">{warning}</span> : hint}>
      {/* vacío = el servidor elige por FEFO; al cambiar de almacén, producto o lote una posición que ya no aplica se quita sola */}
      <BinPickerInput
        warehousePublicId={warehousePublicId}
        // saldos ilegibles (sin inventory.view, error): todas las posiciones con existencias, como antes; el servidor valida
        options={failed ? undefined : options}
        onlyWithStock
        optionsLoading={loading}
        suggestedBinIds={suggested}
        disabled={!productPublicId}
        placeholder={productPublicId ? t('warehouse.pickBatches.fefo') : t('ui.binPicker.pickProductFirst')}
      />
    </Field>
  )
}

function LotCell({ index, warehousePublicId, enforced }: { index: number; warehousePublicId: string | null; enforced: boolean }) {
  const t = useT()
  const productPublicId = useWatch({ name: `lines.${index}.productPublicId` }) as string | null
  const tracking = useWatch({ name: `lines.${index}.trackingTypeCode` }) as string
  const tracked = isLotTracked(tracking)
  const lotId = useWatch({ name: `lines.${index}.lotId` }) as string
  const lots = useProductLots(productPublicId, { enabled: tracked, handleAccessDenied: false })
  const exit = useExitOptions(warehousePublicId, productPublicId, { enabled: tracked && !enforced, handleAccessDenied: false })
  const skipped = lotId ? skippedRotation(exit.data?.items, { lotId: Number(lotId) }) : null
  const options = useMemo(
    () =>
      (lots.data ?? [])
        .filter((l) => l.isActive !== false && (l.qtyOnHand ?? 0) > 0)
        .map((l) => ({ value: String(l.id), label: l.lotNumber ?? String(l.id), hint: l.expiryDate ?? undefined })),
    [lots.data],
  )
  if (!tracked) return <span className="collect-na">—</span>
  if (enforced) return <span className="collect-na">{t('warehouse.pickBatches.collectPanel.rotationAuto')}</span>
  return (
    <Field
      name={`lines.${index}.lotId`}
      label={t('warehouse.pickBatches.collectPanel.lineLot', { n: index + 1 })}
      hideLabel
      help={skipped ? <span className="collect-warn" role="alert">{t('warehouse.pickBatches.collectPanel.rotationSkips', { bin: exitLabel(skipped) })}</span> : undefined}
    >
      <ComboSelectInput options={options} loading={lots.isLoading} placeholder={t('warehouse.pickBatches.fefo')} />
    </Field>
  )
}

/** Botón "Series (n)" dentro de un <Field name="lines.i.serialNumbers">: abre un modal con las series (una por renglón). */
function SerialsButton({ index }: { index: number }) {
  const t = useT()
  const info = useFieldInfo('SerialsButton')
  const { control } = useFormContext()
  const { field } = useController({ name: info.name, control })
  const sku = useWatch({ name: `lines.${index}.sku` }) as string
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState('')
  const areaId = useId()
  const helpId = `${areaId}-help`
  const value = (field.value as string | undefined) ?? ''
  const n = parseSerials(value).length
  return (
    <>
      <button
        type="button"
        id={info.id}
        className="btn sm collect-serials"
        aria-invalid={info.invalid || undefined}
        aria-describedby={info.describedBy}
        onClick={() => {
          setDraft(value)
          setOpen(true)
        }}
      >
        {t('warehouse.pickBatches.collectPanel.serialsButton', { n })}
      </button>
      <Modal
        open={open}
        title={t('warehouse.pickBatches.collectPanel.serialsTitle', { n: index + 1, sku })}
        onClose={() => setOpen(false)}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setOpen(false)}>
              {t('common.cancel')}
            </button>
            <button
              type="button"
              className="btn flow"
              onClick={() => {
                field.onChange(draft)
                field.onBlur()
                setOpen(false)
              }}
            >
              {t('common.done')}
            </button>
          </>
        }
      >
        <div className="f">
          <label htmlFor={areaId}>{t('warehouse.pickBatches.fields.serials')}</label>
          <textarea id={areaId} rows={8} value={draft} aria-describedby={helpId} onChange={(e) => setDraft(e.target.value)} />
          <p id={helpId} className="help">
            {t('warehouse.receipts.fields.serialsHelp')} {t('warehouse.pickBatches.collectPanel.serialsCount', { n: parseSerials(draft).length })}
          </p>
        </div>
      </Modal>
    </>
  )
}

function SerialsCell({ index }: { index: number }) {
  const t = useT()
  const tracking = useWatch({ name: `lines.${index}.trackingTypeCode` }) as string
  if (tracking !== 'SERIAL') return <span className="collect-na">—</span>
  return (
    <Field name={`lines.${index}.serialNumbers`} label={t('warehouse.pickBatches.collectPanel.lineSerials', { n: index + 1 })} hideLabel>
      <SerialsButton index={index} />
    </Field>
  )
}

// =====================================================================================================================
// Panel
// =====================================================================================================================
export interface CollectPanelProps {
  /** 2026-11-11: lo reservado por un documento, para cargarlo en el formulario (cada cambio de `token` vuelve a cargar). */
  preload?: CollectPreload | null
  /** Recolección recién creada (la lista la resalta). */
  onCollected?: (batch: PickBatchDto) => void
  /** Lote 264: solo «Despacho manual» (sin recolección libre ni el interruptor), sin el panel alrededor: lo abre el tablero de despacho por orden en una ventana. */
  manualOnly?: boolean
}

export function CollectPanel({ onCollected, preload, manualOnly = false }: CollectPanelProps) {
  const t = useT()
  const lang = useLang()
  // Modo «Despacho manual (sin entrega)» (2026-10-11): con warehouse.issue; agrega motivo (obligatorio) y nota y graba en
  // POST /api/v1/manual-issues con Idempotency-Key (documento DMA-#####). Apagado: «Recolectar (bajar de inventario)» como siempre.
  const canIssue = useCan('warehouse.issue')
  const canPick = useCan('warehouse.pick')
  const [manualOn, setManualOn] = useState(false)
  // quien solo tiene warehouse.issue (sin warehouse.pick) despacha siempre en modo manual
  const manual = canIssue && (manualOnly || manualOn || !canPick)
  const create = useCreatePickBatch()
  const createManual = useCreateManualIssue()
  const reasons = useManualIssueReasons({ enabled: canIssue })
  const attempt = useRef<{ key: string; bodyJson: string } | null>(null)
  const boxRef = useRef<HTMLDivElement>(null)
  const width = useElementWidth(boxRef)
  const issueText = useCallback((i: LineIssue) => t(`warehouse.lineRules.${i.code}`, i.params), [t])
  const schema = useMemo(() => collectSchema(t, issueText, { manual }), [t, issueText, manual])
  const form = useForm({
    resolver: zodResolver(schema),
    defaultValues: { warehousePublicId: null, lines: [EMPTY_COLLECT_LINE], reasonCode: '', note: '' } as CollectFormValues,
  })
  // Motivo preseleccionado (2026-10-11 b): el último que este usuario usó aquí (si aún existe) o el default de la compañía
  // (`isDefault`); el motivo sigue siendo obligatorio. La nota queda opcional, vacía y colapsada detrás de «Agregar nota».
  const session = useContext(SessionContext)
  const reasonKey = lastReasonStorageKey(session?.tenantId, session?.me?.userId)
  const preselectedReason = useCallback(() => initialReasonCode(reasons.data, readLastReason(reasonKey)), [reasons.data, reasonKey])
  const [noteOpen, setNoteOpen] = useState(false)
  useEffect(() => {
    if (manual && reasons.data && !form.getValues('reasonCode')) {
      const code = preselectedReason()
      if (code) form.setValue('reasonCode', code)
    }
  }, [manual, reasons.data, form, preselectedReason])
  // Rotación obligatoria (2026-10-20): GET /tenant/settings solo exige sesión; sin respuesta se trata como «sugerir» y el servidor decide igual
  const tenantSettings = useTenantSettings()
  const enforced = tenantSettings.data?.rotationEnforcement === 'ENFORCE'
  const { fields, append, remove, insert, replace } = useFieldArray({ control: form.control, name: 'lines' })
  // Documento → formulario: se sale del despacho manual, se pone el almacén de la reserva y una línea por posición/lote reservado (más una vacía al final)
  const preloadToken = preload?.token
  useEffect(() => {
    if (!preload) return
    setManualOn(false)
    form.setValue('warehousePublicId', preload.warehousePublicId)
    replace([...preload.lines, { ...EMPTY_COLLECT_LINE }])
    toast.success(t('warehouse.pickBatches.docs.preloaded', { number: preload.documentNumber }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preloadToken])
  const warehousePublicId = useWatch({ control: form.control, name: 'warehousePublicId' })
  const lines = useWatch({ control: form.control, name: 'lines' })

  // un solo almacén activo en la compañía: ya elegido (misma consulta que el selector)
  const warehouses = useWarehouses({ includeInactive: false }, { handleAccessDenied: false })
  useEffect(() => {
    const only = warehouses.data?.length === 1 ? warehouses.data[0].publicId : undefined
    if (only && !form.getValues('warehousePublicId')) form.setValue('warehousePublicId', only)
  }, [warehouses.data, form])

  const addTrailingBlank = useCallback(() => {
    if (needsTrailingBlank(form.getValues('lines'))) append({ ...EMPTY_COLLECT_LINE }, { shouldFocus: false })
  }, [form, append])

  const onPicked = useCallback(
    (index: number, p: ProductListItemDto | null) => {
      const base = `lines.${index}` as const
      form.setValue(`${base}.sku`, p?.sku ?? '')
      form.setValue(`${base}.trackingTypeCode`, p?.trackingTypeCode ?? '')
      form.setValue(`${base}.owner`, p ? (p.ownerClientPublicId ?? OWN) : '')
      form.setValue(`${base}.available`, p?.qtyAvailable ?? null)
      form.setValue(`${base}.lotId`, '')
      form.setValue(`${base}.serialNumbers`, '')
      if (p && form.getValues(`${base}.quantity`) == null) form.setValue(`${base}.quantity`, 1)
      if (p) addTrailingBlank()
    },
    [form, addTrailingBlank],
  )

  const removeLine = useCallback(
    (index: number) => {
      if (form.getValues('lines').length <= 1) form.setValue('lines.0', { ...EMPTY_COLLECT_LINE })
      else remove(index)
      addTrailingBlank()
    },
    [form, remove, addTrailingBlank],
  )

  /** Duplicar (2026-10-12, pedido del dueño): copia producto y cantidad justo debajo y deja la posición (y el lote y las series, que dependen de ella) sin escoger. */
  const duplicateLine = useCallback(
    (index: number) => {
      const line = form.getValues('lines')[index]
      if (!line) return
      insert(index + 1, { ...line, binId: '', lotId: '', serialNumbers: '' })
    },
    [form, insert],
  )

  /**
   * Plan de salida de una línea (pedido del dueño 2026-10-07): dada la cantidad, sugiere de qué posiciones (y lotes) sacarla en el orden FEFO, p. ej. 20 de A-01 y
   * 30 de B-03: la línea toma la primera parte y las demás entran como líneas nuevas justo debajo (cada una se puede cambiar con su selector de posición).
   * Descuenta lo que otras líneas del mismo producto ya toman de una posición. Sin existencia suficiente avisa cuánto falta y no cambia nada.
   */
  const suggestPositions = useCallback(
    async (index: number) => {
      const all = form.getValues('lines')
      const line = all[index]
      const wh = form.getValues('warehousePublicId')
      const qty = Number(line?.quantity)
      if (!wh || !line?.productPublicId || !(qty > 0)) {
        toast.error(t('warehouse.pickBatches.collectPanel.planNeedsQty'))
        return
      }
      try {
        const page = await unwrap(
          api.GET('/api/v1/inventory/balances', {
            params: { query: { warehousePublicIds: [wh], productPublicIds: [line.productPublicId], onlyAvailable: true, take: 200 } },
          }),
        )
        const taken = all
          .filter((l, i) => i !== index && l.productPublicId === line.productPublicId && l.binId)
          .map((l) => ({ binId: Number(l.binId), lotId: l.lotId ? Number(l.lotId) : null, qty: Number(l.quantity) || 0 }))
        const plan = planCollect(page.items ?? [], qty, { lotId: line.lotId ? Number(line.lotId) : null, taken })
        if (plan.short > 0) {
          toast.error(t('warehouse.pickBatches.collectPanel.planShort', { short: formatNumber(plan.short, lang) }))
          return
        }
        const [first, ...rest] = plan.parts
        if (!first) return
        const fill = (p: (typeof plan.parts)[number]) => ({ binId: String(p.binId), lotId: p.lotId != null && isLotTracked(line.trackingTypeCode) ? String(p.lotId) : '', quantity: p.qty })
        form.setValue(`lines.${index}.binId`, fill(first).binId)
        form.setValue(`lines.${index}.lotId`, fill(first).lotId)
        form.setValue(`lines.${index}.quantity`, first.qty)
        if (rest.length > 0) insert(index + 1, rest.map((p) => ({ ...line, ...fill(p), serialNumbers: '' })))
        toast.success(t('warehouse.pickBatches.collectPanel.planApplied', { count: plan.parts.length }))
      } catch (err) {
        toast.error(applyProblemDetails(err).title)
      }
    },
    [form, insert, t, lang],
  )

  const clearAll = () => {
    form.reset({ warehousePublicId: form.getValues('warehousePublicId'), lines: [{ ...EMPTY_COLLECT_LINE }], reasonCode: manual ? preselectedReason() : undefined, note: manual ? '' : undefined })
    setNoteOpen(false)
  }

  const showLot = (lines ?? []).some((l) => isLotTracked(l?.trackingTypeCode))
  const showSerials = (lines ?? []).some((l) => l?.trackingTypeCode === 'SERIAL')
  const rows = useMemo<GridRow[]>(() => fields.map((f, i) => ({ key: f.id, index: i })), [fields])

  const columns = useMemo<DataColumn<GridRow>[]>(() => {
    // rejilla de captura: sin orden por columna (reordenar movería las filas que se están llenando)
    const cols: DataColumn<GridRow>[] = [
      {
        id: 'product',
        header: t('warehouse.pickBatches.fields.product'),
        cell: (r) => <ProductCell index={r.index} warehousePublicId={warehousePublicId} onPicked={onPicked} />,
        card: 'title',
      },
      { id: 'quantity', header: t('warehouse.pickBatches.fields.quantity'), cell: (r) => <QuantityCell index={r.index} /> },
      { id: 'bin', header: t('warehouse.pickBatches.fields.bin'), cell: (r) => <BinCell index={r.index} warehousePublicId={warehousePublicId} enforced={enforced} /> },
    ]
    if (showLot) cols.push({ id: 'lot', header: t('warehouse.pickBatches.fields.lot'), cell: (r) => <LotCell index={r.index} warehousePublicId={warehousePublicId} enforced={enforced} /> })
    if (showSerials) cols.push({ id: 'serials', header: t('warehouse.pickBatches.collectPanel.serials'), cell: (r) => <SerialsCell index={r.index} /> })
    return cols
  }, [t, warehousePublicId, onPicked, showLot, showSerials, enforced])

  const rowActions = useMemo<RowAction<GridRow>[]>(
    () => [
      {
        key: 'suggest',
        label: t('warehouse.pickBatches.collectPanel.suggest'),
        icon: <IconGrid />,
        // producto y cantidad puestos, sin posición elegida y sin series (las series se escogen una por una)
        visible: (r) => {
          const l = lines?.[r.index]
          return !enforced && Boolean(l?.productPublicId && Number(l.quantity) > 0 && !l.binId && l.trackingTypeCode !== 'SERIAL')
        },
        onClick: (r) => void suggestPositions(r.index),
      },
      {
        key: 'duplicate',
        label: t('warehouse.pickBatches.collectPanel.duplicateLine'),
        icon: <IconCopy />,
        // con producto elegido y sin series (las series se escogen una por una)
        visible: (r) => {
          const l = lines?.[r.index]
          return Boolean(l?.productPublicId && l.trackingTypeCode !== 'SERIAL')
        },
        onClick: (r) => duplicateLine(r.index),
      },
      {
        key: 'remove',
        label: t('warehouse.pickBatches.collectPanel.removeLine'),
        icon: <IconTrash />,
        tone: 'danger',
        // la fila vacía del final no se quita (siempre hay una para seguir capturando)
        visible: (r) => !(r.index === rows.length - 1 && lines?.[r.index] !== undefined && isBlankLine(lines[r.index])),
        onClick: (r) => removeLine(r.index),
      },
    ],
    [t, rows.length, lines, removeLine, suggestPositions, duplicateLine, enforced],
  )

  const submitting = form.formState.isSubmitting
  // Lote 145: con «el despacho exige documento» el despacho manual está bloqueado (el servidor también responde 409)
  // Lote 263 (D-11): y también la recolección libre (POST /pick-batches): se avisa con el mismo mensaje del 409 del servidor y no se envía.
  // Si los ajustes en pantalla están viejos y el servidor responde 409, el mensaje sale tal cual en el aviso de arriba del formulario.
  const requirement = tenantSettings.data?.dispatchRequirement ?? 'FREE'
  const blockedByDocument = requirement !== 'FREE' && ['ANY_DOCUMENT', 'EXIT_NOTICE', 'SALES_ORDER'].includes(requirement)

  const reasonOptions = (reasons.data ?? []).map((r) => ({ value: r.code ?? '', label: r.label ?? r.code ?? '' }))

  const formEl = (
    <Form
      id={FORM_ID}
      form={form}
      onSubmit={async (v) => {
        if (manual) {
          const { body, indexMap } = buildManualIssueBody(v, { auto: enforced })
          // mismo cuerpo = misma llave (reintento tras un corte); otro cuerpo o ya grabado = llave nueva
          attempt.current = nextIdempotencyKey(attempt.current, body, () => crypto.randomUUID())
          let issued: PickBatchDto
          try {
            issued = await createManual.mutateAsync({ body, idempotencyKey: attempt.current.key })
          } catch (err) {
            throw remapCollectErrors(err, indexMap)
          }
          attempt.current = null
          toast.success(t('warehouse.manualIssues.issued', { number: issued.number ?? '' }))
          // el motivo recién usado es el que llega la próxima vez
          const usedReason = (v.reasonCode ?? '').trim()
          writeLastReason(reasonKey, usedReason)
          form.reset({ warehousePublicId: v.warehousePublicId, lines: [{ ...EMPTY_COLLECT_LINE }], reasonCode: initialReasonCode(reasons.data, usedReason), note: '' })
          setNoteOpen(false)
          onCollected?.(issued)
          return
        }
        const { body, indexMap } = buildCollectBody(v, { auto: enforced })
        let created: PickBatchDto
        try {
          created = await create.mutateAsync(body)
        } catch (err) {
          throw remapCollectErrors(err, indexMap)
        }
        toast.success(t('warehouse.pickBatches.collected', { number: created.number ?? '' }))
        form.reset({ warehousePublicId: v.warehousePublicId, lines: [{ ...EMPTY_COLLECT_LINE }] })
        onCollected?.(created)
      }}
    >
      <div className="collect-top">
        <Field name="warehousePublicId" label={t('warehouse.pickBatches.fields.warehouse')} required>
          <WarehousePickerInput />
        </Field>
        {canIssue && canPick && !manualOnly && (
          <div className="f">
            <label className="sw">
              <input type="checkbox" role="switch" checked={manualOn} onChange={(e) => setManualOn(e.target.checked)} />
              <span className="tk" aria-hidden="true" />
              <span>{t('warehouse.manualIssues.mode')}</span>
            </label>
            <p className="help">{t('warehouse.manualIssues.modeHelp')}</p>
          </div>
        )}
        {blockedByDocument && (
          <p className="ferr" role="alert">
            {manual ? t(`warehouse.manualIssues.requiresDocument.${requirement}`) : t(`salesZone.collectBlocked.${requirement}`)}{' '}
            {requirement === 'SALES_ORDER' ? (
              <Link to="/sales-orders">{t('salesZone.collectBlocked.goToSalesOrders')}</Link>
            ) : (
              <Link to="/warehouse/notices?tab=exit-notices">{t('warehouse.manualIssues.goToExitNotices')}</Link>
            )}
          </p>
        )}
        {manual && (
          <>
            <Field name="reasonCode" label={t('warehouse.manualIssues.fields.reason')} required>
              <Select options={reasonOptions} placeholder={t('warehouse.manualIssues.reasonPlaceholder')} />
            </Field>
            {noteOpen || Boolean(form.getValues('note')) || form.formState.errors.note ? (
              <Field name="note" label={t('warehouse.manualIssues.fields.note')} help={t('warehouse.manualIssues.noteHelp', { max: MANUAL_NOTE_MAX })}>
                <TextArea rows={2} />
              </Field>
            ) : (
              <div className="f">
                <button type="button" className="btn sm" onClick={() => setNoteOpen(true)}>
                  {t('warehouse.manualIssues.addNote')}
                </button>
              </div>
            )}
          </>
        )}
        <p className="note collect-note">{manual ? t('warehouse.manualIssues.linesHelp') : t('warehouse.pickBatches.linesHelp')}</p>
      </div>
      <div className="collect-grid">
        <DataTable
          label={t('warehouse.pickBatches.collectPanel.linesLabel')}
          columns={columns}
          rows={rows}
          rowKey={(r) => r.key}
          pagination={false}
          exportable={false}
          forceCards={width > 0 && width < CARDS_BELOW_PX}
          rowActions={rowActions}
        />
      </div>
      <div className="collect-foot">
        <button
          type="button"
          className="btn sm"
          disabled={fields.length >= MAX_PICK_LINES || submitting}
          onClick={() => append({ ...EMPTY_COLLECT_LINE })}
        >
          {t('warehouse.pickBatches.collectPanel.addLine')}
        </button>
        {fields.length >= MAX_PICK_LINES && <span className="help">{t('warehouse.pickBatches.collectPanel.maxLines')}</span>}
        <span className="collect-foot-act">
          <button type="button" className="btn" onClick={clearAll} disabled={submitting}>
            {t('warehouse.pickBatches.collectPanel.clear')}
          </button>
          <button type="submit" className="btn flow" disabled={submitting || blockedByDocument}>
            {submitting ? t('common.loading') : manual ? t('warehouse.manualIssues.submit') : t('warehouse.pickBatches.collectPanel.submit')}
          </button>
        </span>
      </div>
    </Form>
  )

  if (manualOnly)
    return (
      <div ref={boxRef} className="collect-panel">
        {formEl}
      </div>
    )
  return (
    <div ref={boxRef} className="collect-panel">
      <Panel flush icon={<IconBasket />} title={t('warehouse.pickBatches.collectPanel.title')}>
        {formEl}
      </Panel>
    </div>
  )
}
