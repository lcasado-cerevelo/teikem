// Lote 13 — rejilla de líneas del detalle del recibo (maqueta `recibo()`: SKU · Producto · Esperado · Recibido · Diferencia).
// - Con documento (aviso de llegada u orden de compra): lo esperado es de solo lectura y solo se captura lo recibido; no hay
//   "Añadir ítem" (decisión 6: líneas extra solo por la app o el API).
// - Sin documento (ciego o devolución): producto (`ProductPicker`), esperado y recibido editables, papelera y SIEMPRE una
//   fila vacía al final; mientras se teclea lo recibido, si el esperado estaba vacío o en 0, se copia (`receiptLineEdit.ts`).
// - Guardado por fila al salir del campo, con Enter o al elegir producto (si ya hay recibido); la ficha devuelta queda en
//   caché e invalida la lista (`useReceiptLineRows`). Errores del servidor bajo el campo de su fila.
// - Productos LOT/SERIAL: ícono "Lote y series" (`ReceiptLineCaptureModal`); en SERIAL lo recibido son las series.
// - Lote 16, recibo DIRECTO A POSICIÓN: columna "Posición destino" (`BinPicker` controlado sin zonas de recepción ni de
//   cruce, con las sugeridas de `target-suggestions` primero) que se guarda al elegir; debajo la pista "Sugerida: {bin} ·
//   {motivo}" (si la elegida no es esa) y el aviso naranja "Excede el cupo de {bin}: caben {free}" (D4: no bloquea).
// - Lote 262: en productos por lote el vencimiento es obligatorio (asterisco, `aria-invalid`, mensaje exacto del servidor) y avisa
//   (sin bloquear) si ya venció o vence en 30 días o menos; las líneas guardadas muestran su lote y vencimiento. «Repartir» se ofrece
//   en TODO recibo abierto (con o sin documento, directo o con acomodo; no en productos por serie ni con cruce de plataforma) y usa
//   `POST …/split`. Las HERMANAS (líneas del recibo de una misma línea del documento) van juntas: una fila principal con lo esperado
//   del documento y la suma de lo recibido, y debajo cada una como «↳ parte n» con su ✕ para quitarla (receiptLineGroups.ts).
// - 2026-12-30, empaque de RECIBO: si el producto lo tiene (Tarima de 480), bajo lo recibido va «Por empaque» (abre la calculadora; entran UNIDADES)
//   y el equivalente «= 2 × Tarima de 480». Sin empaque de recibo se captura en unidades, como siempre.
// Confirmado o sin warehouse.receive: todo de solo lectura. `DataTable` con `pagination={false}` (las filas llevan lo
// tecleado: paginar lo desmontaría) y `exportable={false}` (rejilla de captura, excepción documentada en KIT.md); tarjetas
// bajo 720 px o si el panel mide menos de 600 px (760 px en un recibo directo).
// Las columnas NO dependen de las filas (DataTable pinta cada celda como un componente con la función de la columna: si
// cambiara en cada tecla, el campo se volvería a montar y perdería el foco): las celdas leen el estado de un contexto.
import { createContext, useContext, useMemo, useRef, useState } from 'react'
import type { components } from '../../kernel/api/schema'
import { useLang, useT } from '../../kernel/i18n'
import { formatQuantity } from '../../kernel/i18n/numberFormat'
import { ConfirmDialog, type DataColumn, DataTable, DateField, EmptyState, IconCopy, IconGrid, IconTag, IconTrash, type RowAction, toast, useElementWidth } from '../../kernel/ui'
import { IconAlert, IconClose } from '../../kernel/ui/icons'
import { productLabel, useReceiptTargetSuggestions, type ReceiptDetailDto } from './api'
import { formatDate, formatNumber, lotExpiryRequired } from './lineRules'
import { LotExpiryNotice } from './LotExpiryNotice'
import { PackCapture, PackEquivalent } from './PackQuantity'
import { BinPicker, ProductPicker } from './pickers'
import { ReceiptLineCaptureModal } from './ReceiptLineCaptureModal'
import { ReceiptLineDamageModal } from './ReceiptLineDamageModal'
import { ReceiptSplitModal } from './ReceiptSplitModal'
import { canDuplicateRow, isDirty, isEmptyRow, needsInlineCapture, parseQtyText, qtyText, rowMissingLot, rowNeedsTarget, rowVariance, type LineRow } from './receiptLineEdit'
import { groupLineRows, groupVariance, type LineGridItem, type LineGroupHead } from './receiptLineGroups'
import { canSplitRow } from './receiptSplit'
import { exceedsCapacity, TARGET_EXCLUDED_ZONE_TYPES, topSuggestion } from './receivingMode'
import { useProductPacks, type PackOf } from './useProductPacks'
import type { ReceiptLineRowsState } from './useReceiptLineRows'

type LineDto = components['schemas']['ReceiptLineDto']

interface EditorContextValue {
  state: ReceiptLineRowsState
  receipt: ReceiptDetailDto
  /** Número de fila (1…n) para las etiquetas accesibles. */
  position: ReadonlyMap<string, number>
  /** Empaque de recibo de cada producto (null = por unidad). */
  packOf: PackOf
}
const EditorContext = createContext<EditorContextValue | null>(null)

function useEditor(): EditorContextValue {
  const ctx = useContext(EditorContext)
  if (!ctx) throw new Error('ReceiptLinesEditor: celda fuera de la rejilla')
  return ctx
}

/** Cantidad para mostrar (solo lectura). */
function qtyView(text: string, lang: string): string {
  const n = parseQtyText(text)
  return n === null || Number.isNaN(n) ? '—' : formatNumber(n, lang)
}

/** Valor de orden de una cantidad tecleada (vacía o inválida: al final). */
function qtySort(text: string): number | undefined {
  const n = parseQtyText(text)
  return n === null || Number.isNaN(n) ? undefined : n
}

/**
 * Lote 262: valor de orden de una fila de la rejilla. Las partes de un grupo ordenan con el valor de su fila principal: con el mismo
 * valor, el orden de la tabla (estable) las deja juntas y debajo de ella, en cualquier sentido.
 */
function bySorted<V>(fn: (it: LineGridItem) => V): (it: LineGridItem) => V {
  return (it) => fn(it.kind === 'line' && it.group ? it.group : it)
}

/** Campo de cantidad de una celda: texto libre (coma o punto), guarda al salir o con Enter. */
function QtyCell({ row, field }: { row: LineRow; field: 'expected' | 'received' }) {
  const t = useT()
  const { state, position, packOf } = useEditor()
  const error = row.errors[field]
  const label = t(field === 'expected' ? 'warehouse.receipts.lines.expectedOf' : 'warehouse.receipts.lines.receivedOf', { n: position.get(row.key) ?? 0 })
  return (
    <span className="rcp-cell">
      <input
        className="rcp-qty"
        type="text"
        inputMode="decimal"
        autoComplete="off"
        aria-label={label}
        aria-invalid={error ? true : undefined}
        value={row[field]}
        onChange={(e) => state.input(row.key, field, e.target.value)}
        onBlur={() => void state.save(row.key)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            void state.save(row.key)
          }
        }}
      />
      {error && (
        <span className="ferr" role="alert">
          {error}
        </span>
      )}
      {field === 'received' && (
        <PackCapture
          pack={packOf(row.productPublicId)}
          quantity={parseQtyText(row.received)}
          label={label}
          onUse={(units) => {
            state.input(row.key, 'received', qtyText(units))
            void state.save(row.key)
          }}
        />
      )}
    </span>
  )
}

/** Lo recibido de solo lectura (recibo confirmado, sin permiso o por serie), con su equivalente en el empaque de recibo. */
function ReceivedView({ row }: { row: LineRow }) {
  const lang = useLang()
  const { packOf } = useEditor()
  return (
    <span className="wpk-qty">
      <span className="mono">{qtyView(row.received, lang)}</span>
      <PackEquivalent quantity={parseQtyText(row.received)} pack={packOf(row.productPublicId)} />
    </span>
  )
}

/** Producto de la fila: buscador en recibos sin documento; texto en los demás (en una parte de un grupo, el producto ya está en la
 *  fila principal). Debajo, el lote guardado, los errores de la fila y la captura del lote en la misma línea. */
function ProductCell({ row, editable, inGroup = false }: { row: LineRow; editable: boolean; inGroup?: boolean }) {
  const t = useT()
  const { state, position } = useEditor()
  return (
    <span className="rcp-cell rcp-prod">
      {inGroup ? null : editable ? (
        <ProductPicker
          value={row.productPublicId}
          aria-label={t('warehouse.receipts.lines.productOf', { n: position.get(row.key) ?? 0 })}
          invalid={Boolean(row.errors.product)}
          disabled={row.saving}
          onChange={(_publicId, product) => state.pickProduct(row.key, product)}
        />
      ) : (
        <span>{row.productName || row.sku || '—'}</span>
      )}
      {row.errors.product && (
        <span className="ferr" role="alert">
          {row.errors.product}
        </span>
      )}
      {row.errors.row && (
        <span className="ferr" role="alert">
          {row.errors.row}
        </span>
      )}
      {editable && <InlineCapture row={row} />}
      <LotMeta row={row} />
      <DamageChip row={row} />
      {row.saving && (
        <span className="rcp-faint" role="status">
          {t('warehouse.receipts.lines.saving')}
        </span>
      )}
    </span>
  )
}

/**
 * 2026-10-20 (pedido de Luis): al escoger un producto por LOTE o por SERIE, el lote (con fabricación y vencimiento) o las series se piden ahí mismo, en la línea,
 * sin esperar a que se grabe. Guarda al salir de cualquiera de los campos, cuando ya está lo recibido. En una línea ya guardada se usa «Lote y series».
 */
function InlineCapture({ row }: { row: LineRow }) {
  const t = useT()
  const { state, position } = useEditor()
  if (!needsInlineCapture(row)) return null
  const n = position.get(row.key) ?? 0
  const save = () => void state.save(row.key)
  if (row.trackingTypeCode === 'SERIAL') {
    return (
      <span className="rcp-inline">
        <textarea
          className="rcp-inline-serials"
          rows={3}
          autoComplete="off"
          placeholder={t('warehouse.receipts.lines.serialsInline')}
          aria-label={t('warehouse.receipts.lines.serialsOf', { n })}
          aria-invalid={row.errors.serials ? true : undefined}
          value={row.serialsText}
          disabled={row.saving}
          onChange={(e) => state.inputSerials(row.key, e.target.value)}
          onBlur={save}
        />
        {row.errors.serials && (
          <span className="ferr" role="alert">
            {row.errors.serials}
          </span>
        )}
      </span>
    )
  }
  const expiryRequired = lotExpiryRequired(row.trackingTypeCode, state.mode.isReturn === true)
  const expiryInvalid = Boolean(row.errors.lotExp) || (Boolean(row.errors.lot) && row.lot.trim() !== '' && row.lotExp === '' && expiryRequired)
  return (
    <span className="rcp-inline">
      {/* se guarda al salir del GRUPO (no al pasar del lote al vencimiento: grabaría la línea sin la fecha) */}
      <span className="rcp-inline-lot" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) save() }}>
        <input
          type="text"
          maxLength={60}
          autoComplete="off"
          placeholder={`${t('warehouse.receipts.fields.lot')} *`}
          aria-label={t('warehouse.receipts.lines.lotOf', { n })}
          aria-required={true}
          aria-invalid={row.errors.lot && !expiryInvalid ? true : undefined}
          value={row.lot}
          disabled={row.saving}
          onChange={(e) => state.inputLot(row.key, 'lot', e.target.value)}
        />
        <DateField
          aria-label={t('warehouse.receipts.lines.manufactureOf', { n })}
          title={t('warehouse.receipts.fields.manufactureDate')}
          value={row.lotMfg}
          disabled={row.saving}
          onChange={(v) => state.inputLot(row.key, 'lotMfg', v)}
        />
        <DateField
          aria-label={t('warehouse.receipts.lines.expiryOf', { n })}
          aria-required={expiryRequired ? true : undefined}
          aria-invalid={expiryInvalid ? true : undefined}
          title={t('warehouse.receipts.fields.expiryDate')}
          placeholder={expiryRequired ? t('warehouse.receipts.lines.expiryRequiredPh') : undefined}
          value={row.lotExp}
          disabled={row.saving}
          onChange={(v) => state.inputLot(row.key, 'lotExp', v)}
        />
      </span>
      <LotExpiryNotice expiry={row.lotExp} />
      {row.errors.lot && (
        <span className="ferr" role="alert">
          {row.errors.lot}
        </span>
      )}
      {row.errors.lotExp && (
        <span className="ferr" role="alert">
          {row.errors.lotExp}
        </span>
      )}
    </span>
  )
}

/**
 * Lote 262: posición destino (recibo con acomodo) y lote guardado de la línea («Lote L-1 · vence 03/10/2027») con el aviso de vencimiento; en un producto por lote que recibe
 * algo sin lote o con un lote sin vencimiento, el aviso de lo que falta (Confirmar no deja pasar así; se corrige con «Lote y series»).
 */
function LotMeta({ row }: { row: LineRow }) {
  const t = useT()
  const lang = useLang()
  const { state } = useEditor()
  if (row.lineId === null) return null
  const missing = rowMissingLot(row, state.mode.isReturn === true)
  // con acomodo la posición destino no tiene columna: se muestra aquí (la fija el reparto por posición)
  const target = state.mode.direct ? null : row.targetBinCode
  if (!row.lotNumber && !missing && !target) return null
  return (
    <span className="rlx-meta">
      {target && <span className="rlx-lot">{t('warehouse.receipts.lines.targetLabel', { bin: target })}</span>}
      {row.lotNumber && (
        <span className="rlx-lot">
          {t('warehouse.receipts.lines.lotLabel', { lot: row.lotNumber })}
          {row.lotExpiry ? ` · ${t('warehouse.receipts.lines.expiresOn', { date: formatDate(row.lotExpiry, lang) })}` : ''}
        </span>
      )}
      {row.lotExpiry && <LotExpiryNotice expiry={row.lotExpiry} />}
      {missing && (
        <span className="chip s-warn rcp-over" role="status">
          {t(row.lotNumber ? 'warehouse.receipts.lines.expiryMissing' : 'warehouse.receipts.lines.lotMissing')}
        </span>
      )}
    </span>
  )
}

/** Lote 262: producto de la fila principal de un grupo de hermanas, con cuántas partes tiene. */
function GroupProductCell({ head }: { head: LineGroupHead }) {
  const t = useT()
  return (
    <span className="rcp-cell rcp-prod">
      <span>{head.productName || head.sku || '—'}</span>
      <span className="rlg-count">{t('warehouse.receipts.lines.groupParts', { n: head.parts })}</span>
    </span>
  )
}

/** 2026-10-08: lo dañado declarado en la línea («3 dañadas · Q-01», «… · desechar» o el DAN-##### ya creado al confirmar). */
function DamageChip({ row }: { row: LineRow }) {
  const t = useT()
  const lang = useLang()
  const { receipt } = useEditor()
  const line = row.lineId === null ? null : (receipt.lines ?? []).find((l) => l.id === row.lineId)
  if (!line || (line.damagedQty ?? 0) <= 0) return null
  const where = line.damageDiscard ? t('warehouse.receipts.damage.chipDiscard') : line.damageBinCode
  return (
    <span className="chip s-cod rcp-over" role="status">
      {[t('warehouse.receipts.damage.chip', { qty: formatNumber(line.damagedQty ?? 0, lang) }), where, line.damageReportCode].filter(Boolean).join(' · ')}
    </span>
  )
}

/** Lote 16: aviso naranja de cupo excedido (D4: se puede confirmar igual). */
function OverCapacity({ row }: { row: LineRow }) {
  const t = useT()
  const lang = useLang()
  const received = parseQtyText(row.received)
  if (!row.targetBinCode || row.targetFreeQty == null || !exceedsCapacity(row.targetFreeQty, received)) return null
  return (
    <span className="chip s-cod rcp-over" role="status">
      {t('warehouse.receipts.lines.overCapacity', { bin: row.targetBinCode, free: formatQuantity(row.targetFreeQty, lang) })}
    </span>
  )
}

/** Lote 16: posición destino de la fila (recibo directo). Editable: selector que guarda al elegir, con la pista de la
 *  sugerida; si no, el código. */
function TargetCell({ row }: { row: LineRow }) {
  const t = useT()
  const { state, position, receipt } = useEditor()
  const header = receipt.header ?? {}
  const editable = state.mode.editable
  // solo se piden sugerencias para las líneas guardadas que reciben algo (las que necesitan destino)
  const need = rowNeedsTarget(row)
  const suggestions = useReceiptTargetSuggestions(header.publicId, row.lineId, 3, { enabled: editable && need, handleAccessDenied: false })
  const top = need ? topSuggestion(suggestions.data) : null
  const suggestedIds = useMemo(() => (suggestions.data ?? []).map((s) => s.binId), [suggestions.data])

  if (!editable) {
    return (
      <span className="rcp-cell">
        <span className={row.targetBinCode ? 'ref' : 'rcp-faint'}>{row.targetBinCode ?? '—'}</span>
        <OverCapacity row={row} />
      </span>
    )
  }
  if (isEmptyRow(row)) return <span className="rcp-faint">—</span>
  const error = row.errors.target
  return (
    <span className="rcp-cell rcp-target">
      <BinPicker
        warehousePublicId={header.warehousePublicId}
        value={row.targetBinId}
        onChange={(_id, bin) => state.pickTarget(row.key, bin ? { id: bin.id, code: bin.code, zoneTypeCode: bin.zoneTypeCode } : null)}
        excludeZoneTypeCodes={TARGET_EXCLUDED_ZONE_TYPES}
        suggestedBinIds={suggestedIds}
        placeholder={t('warehouse.receipts.lines.targetPlaceholder')}
        aria-label={t('warehouse.receipts.lines.targetOf', { n: position.get(row.key) ?? 0 })}
        invalid={Boolean(error)}
        disabled={row.saving}
      />
      {top && top.binId !== row.targetBinId && (
        <span className="rcp-faint rcp-hint">{t('warehouse.receipts.lines.targetSuggested', { bin: top.binCode ?? '', reason: top.reason ?? '' })}</span>
      )}
      <OverCapacity row={row} />
      {error && (
        <span className="ferr" role="alert">
          {error}
        </span>
      )}
    </span>
  )
}

/** Ancho del panel (px) bajo el cual la rejilla pasa a tarjetas; en directo, más (la columna de destino). */
const CARDS_BELOW = 600
const DIRECT_CARDS_BELOW = 760

export interface ReceiptLinesEditorProps {
  receipt: ReceiptDetailDto
  state: ReceiptLineRowsState
}

export function ReceiptLinesEditor({ receipt, state }: ReceiptLinesEditorProps) {
  const t = useT()
  const lang = useLang()
  const { rows, mode } = state
  const { manual, editable } = mode
  const direct = mode.direct === true
  const boxRef = useRef<HTMLDivElement>(null)
  const width = useElementWidth(boxRef)
  const [capturing, setCapturing] = useState<LineDto | null>(null)
  const [removing, setRemoving] = useState<{ row: LineRow; part: number | null } | null>(null)
  // 2026-10-08: unidades dañadas de la línea
  const [damaging, setDamaging] = useState<LineDto | null>(null)
  // Lote 262: repartir una línea en varias partes (posición, lote) en cualquier recibo abierto
  const [splitting, setSplitting] = useState<LineDto | null>(null)

  // Lote 262: hermanas juntas bajo su fila principal; el número de fila (etiquetas accesibles) sigue el orden en pantalla
  const items = useMemo(() => groupLineRows(rows), [rows])
  const position = useMemo(() => {
    const map = new Map<string, number>()
    for (const it of items) if (it.kind === 'line') map.set(it.key, map.size + 1)
    return map
  }, [items])
  const packOf = useProductPacks([...(receipt.lines ?? []), ...rows.map((r) => r.productPublicId)], 'receiving')
  const ctx = useMemo<EditorContextValue>(() => ({ state, receipt, position, packOf }), [state, receipt, position, packOf])

  // estables mientras se teclea (solo cambian con el idioma o el modo)
  const columns = useMemo<DataColumn<LineGridItem>[]>(
    () => [
      {
        id: 'sku',
        header: t('warehouse.receipts.lines.sku'),
        cell: (it) => {
          if (it.kind === 'group') return <span className="ref">{it.sku || '—'}</span>
          if (it.part !== null) return <span className="rlg-part-label">{t('warehouse.receipts.lines.partOf', { n: it.part })}</span>
          const r = it.row
          return r.sku ? <span className="ref">{r.sku}</span> : <span className="rcp-faint">{isEmptyRow(r) ? t('warehouse.receipts.lines.newRow') : '—'}</span>
        },
        sortValue: bySorted((it) => (it.kind === 'group' ? it.sku : it.row.sku) || undefined),
        card: 'title',
      },
      {
        id: 'product',
        header: t('warehouse.receipts.lines.product'),
        cell: (it) =>
          it.kind === 'group' ? (
            <GroupProductCell head={it} />
          ) : (
            <ProductCell row={it.row} editable={editable && manual && it.row.asnLineId === null} inGroup={it.part !== null} />
          ),
        sortValue: bySorted((it) => (it.kind === 'group' ? it.productName : it.row.productName) || undefined),
      },
      {
        id: 'expected',
        header: t('warehouse.receipts.lines.expected'),
        align: 'end',
        cell: (it) => {
          // fila principal: lo esperado de la línea del documento (lo que piden la orden de compra o el aviso)
          if (it.kind === 'group') return <span className="mono">{it.documentExpected === null ? '—' : formatNumber(it.documentExpected, lang)}</span>
          return editable && manual ? <QtyCell row={it.row} field="expected" /> : <span className="mono">{qtyView(it.row.expected, lang)}</span>
        },
        sortValue: bySorted((it) => (it.kind === 'group' ? (it.documentExpected ?? undefined) : qtySort(it.row.expected))),
      },
      {
        id: 'received',
        header: t('warehouse.receipts.lines.received'),
        align: 'end',
        // SERIAL: lo recibido es el número de series (se capturan con "Lote y series")
        cell: (it) => {
          if (it.kind === 'group') return <span className="mono">{it.received === null ? '—' : formatNumber(it.received, lang)}</span>
          const r = it.row
          return editable && r.trackingTypeCode !== 'SERIAL' ? <QtyCell row={r} field="received" /> : <ReceivedView row={r} />
        },
        sortValue: bySorted((it) => (it.kind === 'group' ? (it.received ?? undefined) : qtySort(it.row.received))),
      },
      {
        id: 'diff',
        header: t('warehouse.receipts.lines.diff'),
        align: 'end',
        cell: (it) => {
          const d = it.kind === 'group' ? groupVariance(it) : rowVariance(it.row, manual)
          if (d === null) return <span className="rcp-faint">—</span>
          // Con el recibo abierto, lo que falta no es una diferencia en rojo: es lo que aún se descarga.
          if (d < 0 && editable) return <span className="mono rcp-diff0">{t('warehouse.receipts.lines.missing', { n: formatNumber(-d, lang) })}</span>
          return <span className={d === 0 ? 'mono rcp-diff0' : 'mono rcp-diff'}>{`${d > 0 ? '+' : ''}${formatNumber(d, lang)}`}</span>
        },
        sortValue: bySorted((it) => (it.kind === 'group' ? groupVariance(it) : rowVariance(it.row, manual)) ?? undefined),
      },
      // Lote 147: costo de la capa (congelado al confirmar) y de dónde salió; solo en recibos ya confirmados
      ...(!editable
        ? [
            {
              id: 'cost',
              header: t('warehouse.receipts.lines.cost'),
              align: 'end',
              cell: (it: LineGridItem) => {
                const dto = it.kind === 'line' ? (receipt.lines ?? []).find((l) => l.id === it.row.lineId) : undefined
                if (dto?.unitCost == null) return <span className="rcp-faint">—</span>
                return (
                  <span className="mono" title={dto.costSource ? t(`warehouse.receipts.lines.costSource.${dto.costSource}`) : undefined}>
                    {formatNumber(dto.unitCost, lang)}
                  </span>
                )
              },
              sortValue: bySorted((it: LineGridItem) => (it.kind === 'line' ? ((receipt.lines ?? []).find((l) => l.id === it.row.lineId)?.unitCost ?? undefined) : undefined)),
            } satisfies DataColumn<LineGridItem>,
          ]
        : []),
      // Lote 16: solo en recibos directos
      ...(direct
        ? [
            {
              id: 'target',
              header: t('warehouse.receipts.lines.target'),
              cell: (it: LineGridItem) => (it.kind === 'group' ? <span className="rcp-faint">—</span> : <TargetCell row={it.row} />),
              sortValue: bySorted((it: LineGridItem) => (it.kind === 'line' ? it.row.targetBinCode || undefined : undefined)),
            } satisfies DataColumn<LineGridItem>,
          ]
        : []),
    ],
    [t, lang, editable, manual, direct, receipt.lines],
  )

  const rowActions = useMemo<RowAction<LineGridItem>[]>(
    () => [
      {
        key: 'lotSerial',
        label: t('warehouse.receipts.lines.lotSerial'),
        icon: <IconTag />,
        perm: 'warehouse.receive',
        visible: (it) => it.kind === 'line' && editable && it.row.lineId !== null && (it.row.trackingTypeCode === 'LOT' || it.row.trackingTypeCode === 'SERIAL'),
        disabled: (it) => it.kind === 'line' && it.row.saving,
        onClick: (it) => it.kind === 'line' && setCapturing((receipt.lines ?? []).find((l) => l.id === it.row.lineId) ?? null),
      },
      {
        key: 'damage',
        label: t('warehouse.receipts.lines.damage'),
        icon: <IconAlert />,
        perm: 'warehouse.receive',
        // líneas ya guardadas con algo recibido y sin serie (los productos por serie todavía no declaran daño aquí)
        visible: (it) => it.kind === 'line' && editable && it.row.lineId !== null && it.row.trackingTypeCode !== 'SERIAL' && (parseQtyText(it.row.received) ?? 0) > 0,
        disabled: (it) => it.kind === 'line' && it.row.saving,
        onClick: (it) => it.kind === 'line' && setDamaging((receipt.lines ?? []).find((l) => l.id === it.row.lineId) ?? null),
      },
      {
        key: 'split',
        label: t('warehouse.receipts.lines.split'),
        icon: <IconGrid />,
        perm: 'warehouse.receive',
        // Lote 262: en todo recibo abierto (con o sin documento, directo o con acomodo); no serie ni cruce de plataforma
        visible: (it) => it.kind === 'line' && editable && canSplitRow(it.row),
        // con algo tecleado sin guardar, primero se guarda (el reparto parte de lo que tiene el servidor)
        disabled: (it) => it.kind === 'line' && (it.row.saving || isDirty(it.row, manual)),
        onClick: (it) => it.kind === 'line' && setSplitting((receipt.lines ?? []).find((l) => l.id === it.row.lineId) ?? null),
      },
      {
        key: 'duplicate',
        label: t('warehouse.receipts.lines.duplicate'),
        icon: <IconCopy />,
        perm: 'warehouse.receive',
        // 2026-10-12: solo en un recibo directo sin documento (cada línea con su posición): copia producto y cantidades y deja la posición SIN escoger
        visible: (it) => it.kind === 'line' && editable && direct && manual && canDuplicateRow(it.row, state.rows.length),
        disabled: (it) => it.kind === 'line' && it.row.saving,
        onClick: (it) => it.kind === 'line' && state.duplicate(it.row.key),
      },
      {
        key: 'remove',
        label: t('warehouse.receipts.lines.remove'),
        icon: <IconTrash />,
        tone: 'danger',
        perm: 'warehouse.receive',
        // las líneas del documento no se quitan (se captura 0) y las que tienen cruce de muelle tampoco
        visible: (it) => it.kind === 'line' && editable && it.row.asnLineId === null && it.row.allocatedToCrossDock <= 0 && !isEmptyRow(it.row),
        disabled: (it) => it.kind === 'line' && it.row.saving,
        onClick: (it) => {
          if (it.kind !== 'line') return
          if (it.row.lineId === null) void state.remove(it.row.key)
          else setRemoving({ row: it.row, part: null })
        },
      },
      {
        key: 'removePart',
        label: t('warehouse.receipts.lines.removePart'),
        icon: <IconClose />,
        tone: 'danger',
        perm: 'warehouse.receive',
        // Lote 262: una hermana se quita mientras quede otra de la misma línea del documento (sin tandas ni cruce de plataforma)
        visible: (it) => it.kind === 'line' && editable && it.group !== null && it.row.lineId !== null && it.row.postedQty <= 0 && it.row.allocatedToCrossDock <= 0,
        disabled: (it) => it.kind === 'line' && it.row.saving,
        onClick: (it) => it.kind === 'line' && setRemoving({ row: it.row, part: it.part }),
      },
    ],
    [t, editable, direct, manual, receipt.lines, state],
  )

  return (
    <div ref={boxRef} className={direct ? 'rcp-lines rcp-direct' : 'rcp-lines'}>
      <EditorContext.Provider value={ctx}>
        <DataTable
          label={t('warehouse.receipts.lines.title')}
          columns={columns}
          rows={items}
          rowKey={(it) => it.key}
          rowActions={rowActions}
          rowClassName={(it) => (it.kind === 'group' ? 'rlg-head' : [it.part !== null ? 'rlg-part' : '', it.row.saving ? 'rcp-saving' : ''].filter(Boolean).join(' ') || undefined)}
          pagination={false}
          exportable={false}
          // en directo la columna "Posición destino" pide más ancho: tarjetas antes (sin desbordar el panel)
          forceCards={width > 0 && width < (direct ? DIRECT_CARDS_BELOW : CARDS_BELOW)}
          empty={<EmptyState title={t('warehouse.receipts.detail.noLines')} />}
        />
      </EditorContext.Provider>
      {capturing && (
        <ReceiptLineCaptureModal
          receipt={receipt}
          line={capturing}
          onClose={() => setCapturing(null)}
          onSaved={(_dto, line) => {
            if (line) state.applyLine(line)
          }}
        />
      )}
      {damaging && (
        <ReceiptLineDamageModal
          receipt={receipt}
          line={damaging}
          onClose={() => setDamaging(null)}
          onSaved={(_dto, line) => {
            if (line) state.applyLine(line)
          }}
        />
      )}
      {splitting && <ReceiptSplitModal receipt={receipt} line={splitting} onClose={() => setSplitting(null)} />}
      <ConfirmDialog
        open={removing !== null}
        tone="danger"
        title={t(removing?.part != null ? 'warehouse.receipts.detail.removePartTitle' : 'warehouse.receipts.detail.removeTitle')}
        message={
          removing?.part != null
            ? t('warehouse.receipts.detail.removePartBody', { n: removing.part, product: productLabel({ sku: removing.row.sku, name: removing.row.productName }) })
            : t('warehouse.receipts.detail.removeBody', { product: productLabel({ sku: removing?.row.sku, name: removing?.row.productName }) })
        }
        confirmLabel={t(removing?.part != null ? 'warehouse.receipts.detail.removePart' : 'warehouse.receipts.detail.removeLine')}
        onConfirm={async () => {
          if (!removing) return
          await state.remove(removing.row.key)
          toast.success(t(removing.part != null ? 'warehouse.receipts.detail.partRemoved' : 'warehouse.receipts.detail.lineRemoved'))
        }}
        onClose={() => setRemoving(null)}
      />
    </div>
  )
}
