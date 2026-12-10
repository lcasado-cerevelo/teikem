// Pantalla D (Lote F6) — Compras: ficha de la orden de compra. `/warehouse/purchase-orders/:publicId`.
// Lectura: purchasing.view + PURCHASING (por la ruta). Edición/enviar/cancelar/eliminar: purchasing.manage.
// Resolver un faltante: inventory.adjust, con `ResolveShortageModal` (Lote 14: el único lugar donde se resuelven los faltantes; REORDER exige
// además purchasing.manage y MANUAL_ADJUSTMENT el módulo WMS_LOTSERIAL).
// Lote 2: la edición exige al menos una línea con cantidad > 0. Proveedor y almacén (decisión del 2026-09-30): editables solo
// mientras la orden está en Borrador (DRAFT) y se puede editar —Proveedor con buscador sobre los activos, Almacén con el mismo
// selector del alta, ambos obligatorios—; fuera de DRAFT, de solo lectura. El PATCH lleva solo lo que cambió
// (`purchaseOrderPartyChanges`); 404/422 de uno de ellos quedan bajo su campo y el 409 en el aviso (purchaseOrderEdit.ts).
// Pipeline: solo SENT y CANCELLED son manuales; PARTIAL/RECEIVED los pone la confirmación del recibo o la resolución.
// Lote 269: «Fecha de la orden» editable con la misma capacidad que el resto de la edición (sin futuras; marcada «en QuickBooks» el servidor da 409 y
// el aviso del formulario lo muestra tal cual) y «Quitar fecha esperada» (`clearExpectedDate`). El PATCH de fechas lleva solo lo que cambió.
import { zodResolver } from '@hookform/resolvers/zod'
import { useEffect, useMemo, useState } from 'react'
import { useFieldArray, useForm, useWatch } from 'react-hook-form'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { z } from 'zod'
import { Can, useCan } from '../../kernel/access'
import { ApiError } from '../../kernel/api/problem'
import { StatusChip, StatusPipeline } from '../../kernel/catalogs'
import { useLang, useT } from '../../kernel/i18n'
import {
  Chip,
  ComboSelectInput,
  ConfirmDialog,
  DataTable,
  DateInput,
  EmptyState,
  Field,
  Form,
  NumberInput,
  Panel,
  Spinner,
  Tabs,
  TextArea,
  toast,
  type DataColumn,
  type RowAction,
} from '../../kernel/ui'
import {
  usePurchaseOrder,
  usePurchaseOrderAction,
  usePurchaseOrderShortageLines,
  useProduct,
  useSuppliers,
  type PurchaseOrderDto,
  type ShortageLineDto,
} from './api'
import { decimalsOf } from './lineRules'
import { ProductPickerInput, WarehousePickerInput } from './pickers'
import { preloadCost, priceDiffers, ProductPriceNote } from './ProductPriceNote'
import { isDraftPurchaseOrder, partyErrorField, purchaseOrderPartyChanges, supplierOptionsWithCurrent } from './purchaseOrderEdit'
import { PurchaseOrderQuickBooksBar } from './PurchaseOrderQuickBooksBar'
import { ResolveShortageModal } from './ResolveShortageModal'
import { IconCart } from '../../kernel/ui/screenIcons'
import { formatDate as formatCompanyDate } from '../../kernel/format'
import { tenantToday } from '../../kernel/api/tenantZone'
import { expectedBeforeOrder, orderDateIsFuture, purchaseOrderDatesPatch } from './receiptDate'

const STATUS_DOMAIN = 'PurchaseOrderStatus'
const ENTITY_TYPE = 'PURCHASE_ORDER'
/** Transiciones que se piden desde la pantalla (POST send / cancel); PARTIAL y RECEIVED las dispara el sistema. */
const MANUAL_TARGETS = ['SENT', 'CANCELLED'] as const
type TabKey = 'lines' | 'shortages'

function formatDate(iso: string | null | undefined, _lang: string): string {
  // fecha corta de la compañía (Región y formatos); un día 'YYYY-MM-DD' no se corre de zona
  return formatCompanyDate(iso)
}

// =====================================================================================================================
// Pestaña Líneas: fecha esperada, notas y líneas (una columna a 480 px, `.r3`).
// =====================================================================================================================

interface LineFormValues {
  productPublicId: string
  sku: string
  productName: string
  qtyReceived: number
  qtyOrdered: number | null
  unitCost: number | null
  /** Solo líneas nuevas: costo del producto elegido y «actualizar el precio del producto con este». */
  storedCost: number | null
  updatePrice: boolean
}

function LinesTab({ po }: { po: PurchaseOrderDto }) {
  const t = useT()
  const action = usePurchaseOrderAction()
  const canManage = useCan('purchasing.manage')
  const canEdit = canManage && po.canEdit === true
  // proveedor y almacén: solo en Borrador (fuera de DRAFT, un valor distinto da 409)
  const canChangeParties = canEdit && isDraftPurchaseOrder(po)
  const suppliers = useSuppliers({ includeInactive: false }, { enabled: canChangeParties })
  const supplierOptions = useMemo(
    () => supplierOptionsWithCurrent(suppliers.data ?? [], { id: po.supplierId, name: po.supplierName }, t('warehouse.suppliers.inactive')),
    [suppliers.data, po.supplierId, po.supplierName, t],
  )
  const initialCount = po.lines?.length ?? 0

  const lineSchema = useMemo(
    () =>
      z.object({
        productPublicId: z.string().min(1, t('warehouse.purchaseOrders.errors.productRequired')),
        sku: z.string(),
        productName: z.string(),
        qtyReceived: z.number(),
        qtyOrdered: z
          .number(t('warehouse.purchaseOrders.errors.qtyInvalid'))
          .nullable()
          .superRefine((v, ctx) => {
            if (v === null || v <= 0) ctx.addIssue({ code: z.ZodIssueCode.custom, message: t('warehouse.purchaseOrders.errors.qtyRequired') })
            else if (decimalsOf(v) > 3) ctx.addIssue({ code: z.ZodIssueCode.custom, message: t('warehouse.purchaseOrders.errors.qtyDecimals') })
          }),
        unitCost: z
          .number(t('warehouse.purchaseOrders.errors.costInvalid'))
          .nullable()
          .superRefine((v, ctx) => {
            if (v === null) return
            if (v < 0) ctx.addIssue({ code: z.ZodIssueCode.custom, message: t('warehouse.purchaseOrders.errors.costNegative') })
            else if (decimalsOf(v) > 4) ctx.addIssue({ code: z.ZodIssueCode.custom, message: t('warehouse.purchaseOrders.errors.costDecimals') })
          }),
        storedCost: z.number().nullable(),
        updatePrice: z.boolean(),
      }),
    [t],
  )
  const schema = useMemo(
    () =>
      z.object({
        supplierId: z.string().min(1, t('warehouse.purchaseOrders.errors.supplierRequired')),
        warehousePublicId: z.string().nullable().refine((v) => Boolean(v), t('warehouse.purchaseOrders.errors.warehouseRequired')),
        orderDate: z.string(),
        expectedDate: z.string(),
        notes: z.string(),
        lines: z
          .array(lineSchema)
          .min(1, t('warehouse.purchaseOrders.errors.linesRequired'))
          .max(200, t('warehouse.purchaseOrders.errors.tooManyLines'))
          .refine((lines) => lines.some((l) => (l.qtyOrdered ?? 0) > 0), t('warehouse.purchaseOrders.errors.linesQtyRequired'))
          .superRefine((lines, ctx) => {
            const seen = new Set<string>()
            lines.forEach((l, i) => {
              if (!l.productPublicId) return
              if (seen.has(l.productPublicId)) {
                ctx.addIssue({ code: z.ZodIssueCode.custom, message: t('warehouse.purchaseOrders.errors.duplicateProduct'), path: [i, 'productPublicId'] })
              }
              seen.add(l.productPublicId)
            })
          }),
      }).superRefine((v, ctx) => {
        // con los valores resultantes y solo si cambió alguna de las dos fechas (como el servidor)
        const orderChanged = v.orderDate !== (po.orderDate ?? '')
        const changed = orderChanged || v.expectedDate !== (po.expectedDate ?? '')
        // la fecha de la orden se revisa solo si se cambió (una orden vieja con datos raros no queda bloqueada para cambiar otra cosa)
        if (orderChanged && !v.orderDate) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['orderDate'], message: t('docDate.purchaseOrder.errors.required') })
        if (orderChanged && orderDateIsFuture(v.orderDate, tenantToday())) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['orderDate'], message: t('docDate.purchaseOrder.errors.future') })
        if (changed && expectedBeforeOrder(v.expectedDate, v.orderDate)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['expectedDate'], message: t('docDate.purchaseOrder.errors.expectedBefore') })
      }),
    [t, lineSchema, po.orderDate, po.expectedDate],
  )

  const form = useForm({
    resolver: zodResolver(schema),
    values: {
      supplierId: po.supplierId != null ? String(po.supplierId) : '',
      warehousePublicId: (po.warehousePublicId ?? null) as string | null,
      orderDate: po.orderDate ?? '',
      expectedDate: po.expectedDate ?? '',
      notes: po.notes ?? '',
      lines: (po.lines ?? []).map((l) => ({
        productPublicId: l.productPublicId ?? '',
        sku: l.sku ?? '',
        productName: l.productName ?? '',
        qtyReceived: l.qtyReceived ?? 0,
        qtyOrdered: l.qtyOrdered ?? null,
        unitCost: l.unitCost ?? null,
        storedCost: null,
        updatePrice: false,
      })),
    },
  })
  const { fields, append, remove } = useFieldArray({ control: form.control, name: 'lines' })
  const watched = useWatch({ control: form.control, name: 'lines' })
  const expectedValue = useWatch({ control: form.control, name: 'expectedDate' }) ?? ''
  const linesErrors = form.formState.errors.lines
  const linesError = linesErrors?.message ?? linesErrors?.root?.message
  const emptyLine: LineFormValues = { productPublicId: '', sku: '', productName: '', qtyReceived: 0, qtyOrdered: null, unitCost: null, storedCost: null, updatePrice: false }

  return (
    <Form
      form={form}
      onSubmit={async (v) => {
        // solo lo que cambió (sin cambio = no se manda, el API lo lee como "no cambiar")
        const parties = canChangeParties ? purchaseOrderPartyChanges(po, v) : {}
        try {
          await action.mutateAsync({
            publicId: po.publicId ?? '',
            action: 'update',
            body: {
              ...purchaseOrderDatesPatch(v, po, true),
              notes: v.notes,
              lines: v.lines.map((l) => ({ productPublicId: l.productPublicId, qtyOrdered: l.qtyOrdered, unitCost: l.unitCost, updateProductPrice: l.updatePrice && priceDiffers(l.unitCost, l.storedCost) ? true : null })),
              rowVersion: po.rowVersion ?? null,
              ...parties,
            },
          })
        } catch (err) {
          // 404/422 de proveedor o almacén llegan sin campo: si cambió uno solo, bajo ese campo; si no, al aviso del Form
          const field = partyErrorField(err, parties)
          if (field && err instanceof ApiError) {
            form.setError(field, { message: err.title })
            return
          }
          throw err
        }
        toast.success(t('warehouse.purchaseOrders.saved'))
      }}
    >
      <fieldset disabled={!canEdit} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
        {canChangeParties ? (
          <div className="r2">
            <Field name="supplierId" label={t('warehouse.purchaseOrders.fields.supplier')} required>
              <ComboSelectInput options={supplierOptions} loading={suppliers.isLoading} placeholder={t('warehouse.purchaseOrders.fields.supplierSearch')} />
            </Field>
            <Field name="warehousePublicId" label={t('warehouse.purchaseOrders.fields.warehouse')} required>
              <WarehousePickerInput />
            </Field>
          </div>
        ) : (
          <div className="r2">
            <div className="f">
              <label>{t('warehouse.purchaseOrders.fields.supplier')}</label>
              <p>{po.supplierName}</p>
            </div>
            <div className="f">
              <label>{t('warehouse.purchaseOrders.fields.warehouse')}</label>
              <p>{po.warehouseCode}</p>
            </div>
          </div>
        )}
        <div className="r2">
          <Field name="orderDate" label={t('docDate.purchaseOrder.orderDate')} required help={t('docDate.purchaseOrder.orderDateHelp')}>
            <DateInput max={tenantToday()} />
          </Field>
          <div className="pod-expected">
            <Field name="expectedDate" label={t('warehouse.purchaseOrders.fields.expectedDate')} help={expectedValue === '' && po.expectedDate ? t('docDate.purchaseOrder.clearExpectedHint') : undefined}>
              <DateInput />
            </Field>
            {canEdit && expectedValue !== '' && (
              <button type="button" className="btn sm pod-clear" onClick={() => form.setValue('expectedDate', '', { shouldDirty: true })}>
                {t('docDate.purchaseOrder.clearExpected')}
              </button>
            )}
          </div>
        </div>
        {canEdit && po.quickBooksAtUtc && <p className="note pod-qb">{t('docDate.purchaseOrder.quickBooksNote')}</p>}
        <Field name="notes" label={t('warehouse.purchaseOrders.fields.notes')}>
          <TextArea rows={2} />
        </Field>

        <p className="help">{t('warehouse.purchaseOrders.fields.lines')}</p>
        {linesError && (
          <p className="ferr" role="alert">
            {linesError}
          </p>
        )}
        {fields.map((f, i) => {
          const locked = f.qtyReceived > 0
          return (
            <div key={f.id} style={{ padding: 12, marginBottom: 10, border: '1px solid var(--line)', borderRadius: 9 }}>
              <div className="r3">
                {i < initialCount ? (
                  <div className="f">
                    <label>{t('warehouse.purchaseOrders.fields.product')}</label>
                    <p>
                      {f.sku} · {f.productName}
                    </p>
                  </div>
                ) : (
                  <Field name={`lines.${i}.productPublicId`} label={t('warehouse.purchaseOrders.fields.product')} required>
                    <ProductPickerInput
                      ownOnly
                      onPicked={(p) => {
                        form.setValue(`lines.${i}.storedCost`, p?.purchaseCost ?? null)
                        form.setValue(`lines.${i}.updatePrice`, false)
                        if (preloadCost(p?.purchaseCost) != null && form.getValues(`lines.${i}.unitCost`) == null) form.setValue(`lines.${i}.unitCost`, preloadCost(p?.purchaseCost))
                      }}
                    />
                  </Field>
                )}
                <Field name={`lines.${i}.qtyOrdered`} label={t('warehouse.purchaseOrders.fields.qtyOrdered')} required>
                  <NumberInput step="0.001" disabled={locked} />
                </Field>
                <Field name={`lines.${i}.unitCost`} label={t('warehouse.purchaseOrders.fields.unitCost')}>
                  <NumberInput step="0.0001" disabled={locked} />
                </Field>
              </div>
              {i < initialCount && !locked && f.productPublicId ? (
                <StoredCostLoader productPublicId={f.productPublicId} onLoaded={(c) => form.setValue(`lines.${i}.storedCost`, c)} />
              ) : null}
              <ProductPriceNote
                entered={watched?.[i]?.unitCost}
                stored={watched?.[i]?.storedCost}
                checked={watched?.[i]?.updatePrice ?? false}
                onToggle={(v) => form.setValue(`lines.${i}.updatePrice`, v)}
              />
              {locked ? (
                <p className="note">{t('warehouse.purchaseOrders.lineHasReceipts')}</p>
              ) : (
                fields.length > 1 && (
                  <button type="button" className="btn sm danger" onClick={() => remove(i)}>
                    {t('warehouse.purchaseOrders.fields.removeLine')}
                  </button>
                )
              )}
            </div>
          )
        })}
        {canEdit && (
          <button type="button" className="btn sm" disabled={fields.length >= 200} onClick={() => append(emptyLine)}>
            {t('warehouse.purchaseOrders.fields.addLine')}
          </button>
        )}
      </fieldset>
      {canEdit && (
        <div className="form-acts">
          <button type="submit" className="btn flow" disabled={form.formState.isSubmitting || !form.formState.isDirty}>
            {form.formState.isSubmitting ? t('common.loading') : t('ui.form.save')}
          </button>
        </div>
      )}
    </Form>
  )
}

// =====================================================================================================================
// Pestaña Faltantes (el modal de resolución vive en ResolveShortageModal.tsx)
// =====================================================================================================================

function ShortagesTab({ po }: { po: PurchaseOrderDto }) {
  const t = useT()
  const { data = [], isLoading, error } = usePurchaseOrderShortageLines(po.publicId)
  const [toResolve, setToResolve] = useState<ShortageLineDto | null>(null)

  const columns = useMemo<DataColumn<ShortageLineDto>[]>(
    () => [
      { id: 'sku', header: t('warehouse.purchaseOrders.shortages.columns.sku'), cell: (l) => <span className="ref">{l.sku}</span>, sortValue: (l) => l.sku, card: 'title' },
      { id: 'product', header: t('warehouse.purchaseOrders.shortages.columns.product'), cell: (l) => l.productName, sortValue: (l) => l.productName },
      { id: 'qtyOrdered', header: t('warehouse.purchaseOrders.shortages.columns.qtyOrdered'), cell: (l) => l.qtyOrdered, sortValue: (l) => l.qtyOrdered, align: 'end' },
      { id: 'qtyReceived', header: t('warehouse.purchaseOrders.shortages.columns.qtyReceived'), cell: (l) => l.qtyReceived, sortValue: (l) => l.qtyReceived, align: 'end' },
      { id: 'qtyResolved', header: t('warehouse.purchaseOrders.shortages.columns.qtyResolved'), cell: (l) => l.qtyResolved, sortValue: (l) => l.qtyResolved, align: 'end' },
      {
        id: 'qtyPending',
        header: t('warehouse.purchaseOrders.shortages.columns.pending'),
        cell: (l) => (l.qtyPending ?? 0) > 0 ? <Chip tone="warn">{l.qtyPending}</Chip> : l.qtyPending,
        sortValue: (l) => l.qtyPending,
        align: 'end',
      },
    ],
    [t],
  )

  const actions = useMemo<RowAction<ShortageLineDto>[]>(
    () => [
      {
        key: 'resolve',
        label: t('warehouse.purchaseOrders.shortages.resolve'),
        perm: 'inventory.adjust',
        visible: (l) => (l.qtyPending ?? 0) > 0,
        onClick: (l) => setToResolve(l),
      },
    ],
    [t],
  )

  return (
    <Panel flush icon={<IconCart />} title={t('warehouse.purchaseOrders.shortages.title')}>
      {error ? (
        <p className="pb ferr" role="alert">
          {error.message}
        </p>
      ) : (
        <DataTable
          label={t('warehouse.purchaseOrders.shortages.title')}
          columns={columns}
          rows={data}
          rowKey={(l) => l.purchaseOrderLineId ?? 0}
          loading={isLoading}
          rowActions={actions}
          empty={<EmptyState title={t('warehouse.purchaseOrders.shortages.empty')} />}
        />
      )}
      <ResolveShortageModal open={toResolve !== null} onClose={() => setToResolve(null)} po={po} line={toResolve} />
    </Panel>
  )
}

// =====================================================================================================================
// Pantalla
// =====================================================================================================================

export default function PurchaseOrderDetailScreen() {
  const t = useT()
  const lang = useLang()
  const navigate = useNavigate()
  const { publicId = '' } = useParams()
  const { data: po, isLoading, error } = usePurchaseOrder(publicId)
  const action = usePurchaseOrderAction()
  const canManage = useCan('purchasing.manage')
  const [tab, setTab] = useState<TabKey>('lines')
  const [confirmDelete, setConfirmDelete] = useState(false)

  if (isLoading) return <Spinner block />
  if (error || !po) {
    const notFound = error instanceof ApiError && error.code === 'not_found'
    return (
      <EmptyState
        title={notFound ? t('warehouse.purchaseOrders.notFound') : (error?.message ?? t('errors.generic'))}
        action={
          <Link className="btn" to="/warehouse/purchase-orders">
            {t('warehouse.purchaseOrders.back')}
          </Link>
        }
      />
    )
  }

  return (
    <div className="wrap">
      <div className="head">
        <div style={{ minWidth: 0 }}>
          <h1>
            <span className="ref">{po.number}</span> · {po.supplierName}
          </h1>
          <p>
            <StatusChip domain={STATUS_DOMAIN} code={po.statusCode} label={po.status} /> {formatDate(po.orderDate, lang)} ·{' '}
            {t('warehouse.purchaseOrders.fields.expectedDate')}: {formatDate(po.expectedDate, lang) || '—'}
          </p>
        </div>
        <div className="act">
          <Can perm="purchasing.manage">
            {po.canDelete && (
              <button type="button" className="btn danger" onClick={() => setConfirmDelete(true)}>
                {t('warehouse.purchaseOrders.delete')}
              </button>
            )}
          </Can>
        </div>
      </div>

      <PurchaseOrderQuickBooksBar po={po} />

      <div style={{ marginBottom: 14 }}>
        <StatusPipeline
          domain={STATUS_DOMAIN}
          entityType={ENTITY_TYPE}
          entityId={po.id}
          currentCode={po.statusCode}
          disabled={!canManage}
          manualTargets={MANUAL_TARGETS}
          onTransition={(toCode, comment) => {
            if (toCode === 'SENT') return action.mutateAsync({ publicId, action: 'send', body: { comment, rowVersion: po.rowVersion ?? null } })
            if (toCode === 'CANCELLED') return action.mutateAsync({ publicId, action: 'cancel', body: { comment, rowVersion: po.rowVersion ?? null } })
            return Promise.resolve()
          }}
        />
      </div>

      <div style={{ marginBottom: 14 }}>
        <Tabs<TabKey>
          label={t('warehouse.purchaseOrders.title')}
          value={tab}
          onChange={setTab}
          tabs={[
            { key: 'lines', label: t('warehouse.purchaseOrders.tabLines') },
            { key: 'shortages', label: t('warehouse.purchaseOrders.tabShortages') },
          ]}
        />
      </div>

      {tab === 'lines' && (
        <Panel icon={<IconCart />} title={t('warehouse.purchaseOrders.tabLines')}>
          <LinesTab po={po} />
        </Panel>
      )}
      {tab === 'shortages' && <ShortagesTab po={po} />}

      <ConfirmDialog
        open={confirmDelete}
        tone="danger"
        title={t('warehouse.purchaseOrders.deleteTitle')}
        message={t('warehouse.purchaseOrders.deleteBody', { number: po.number ?? '' })}
        confirmLabel={t('warehouse.purchaseOrders.delete')}
        onConfirm={async () => {
          await action.mutateAsync({ publicId, action: 'delete' })
          toast.success(t('warehouse.purchaseOrders.deleted'))
          navigate('/warehouse/purchase-orders')
        }}
        onClose={() => setConfirmDelete(false)}
      />
    </div>
  )
}

/**
 * Lote 180 (menores): una línea que ya existía en la orden no trae el costo guardado del producto; se lee del producto (comparte caché) para poder mostrar el aviso de diferencia de
 * precio al editar la línea, igual que en una línea nueva. Sin render; solo pone `storedCost` en el formulario cuando llega.
 */
function StoredCostLoader({ productPublicId, onLoaded }: { productPublicId: string; onLoaded: (cost: number | null) => void }) {
  const { data } = useProduct(productPublicId, { handleAccessDenied: false })
  const cost = data?.product?.purchaseCost ?? null
  useEffect(() => {
    if (data) onLoaded(cost)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, cost])
  return null
}
