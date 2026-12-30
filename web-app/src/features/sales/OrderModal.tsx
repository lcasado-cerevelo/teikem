// Órdenes de venta (Lote 60): la ventana de una orden. En BORRADOR se arma y se edita (cliente, almacén, fecha requerida, notas y líneas con producto, cantidad
// y precio) y se «Solicita»: antes de reservar se comprueba el inventario y el crédito; si falta algo sale el diálogo de faltante (pedido / disponible /
// faltante) con las salidas que da el servidor (reservar lo disponible y dejar el resto en backorder, o volver a editar). Una orden SOLICITADA se ve con
// lo reservado y lo pendiente y permite cambiar la cantidad de una línea, surtir o cerrar con faltante y cancelar.
// 2026-12-30: la orden de OTRO vendedor lleva su aviso; sin sales.editothers se ve en solo lectura y con él se firma con la contraseña antes de cambiarla. El borrador
// de un cliente que exige la firma de quien autoriza deja dibujarla aquí, como el pedido guiado.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useEntryMode, wizardPath } from './entryMode'
import { Can, useCan } from '../../kernel/access'
import { applyProblemDetails, toApiError } from '../../kernel/api/problem'
import { useFormat } from '../../kernel/format'
import { useT } from '../../kernel/i18n'
import { useLookups } from '../../kernel/catalogs'
import { Chip, ClientPicker, ConfirmDialog, type DataColumn, DataTable, DateField, Modal, SignaturePad, Spinner, toast } from '../../kernel/ui'
import { useClient } from '../clients/api'
import { useStoredFileUrl } from '../orders/api'
import { useEditSignature } from './editSignature/editSignatureContext'
import { editAccess } from './editSignature/editSignatureRules'
import { OtherSellerNotice } from './editSignature/OtherSellerNotice'
import { AdditionModal } from './changes/AdditionModal'
import { ChangeHistoryPanel, OrderInvoices } from './changes/ChangeHistoryPanel'
import { ModifyOrderModal } from './changes/ModifyOrderModal'
import { PendingApprovalBanner } from './changes/PendingApprovalBanner'
import { useEditOptions } from './changes/changesApi'
import { TaxAmount, TaxReasonChip } from '../tax/TaxLineParts'
import { PackModal } from '../warehouse/PackModal'
import { PackCapture, PackEquivalent } from '../warehouse/PackQuantity'
import { ProductPicker, WarehousePicker } from '../warehouse/pickers'
import { useProductPacks } from '../warehouse/useProductPacks'
import { OrderBadges } from './OrderBadges'
import { PackError, PackQtyFields, usePackErrorText } from './PackQtyFields'
import { LinePackMath, PackDiscountValue, PackOfferHint } from './PackDiscountParts'
import { agreedPack, anyDiscount, grossOf, pricedPackOf, savedPacks } from './packDiscountRules'
import { PendingConfirmSection } from './PendingConfirmSection'
import { DispatchZoneBadges } from './DispatchZoneBadges'
import { OverdueBlockedNotice, OverdueClientNotice, OverdueWarnNotice } from './overdue/OverdueNotice'
import { OrderAuthorizationBanner, PaymentTermBanner } from './authorizations/OrderAuthorizationBanner'
import { RequestAuthorizationAction } from './authorizations/RequestAuthorization'
import { paymentTermSubmitNotice, type SalesAuthItem } from './authorizations/salesAuthRules'
import { overdueBlockFromCheck, overdueBlockOf, overdueWarning, type OverdueBlock } from './overdue/overdueRules'
import { offerKitOptions } from './offerKitOptions'
import { usePriceNoticeText } from './priceText'
import { LinePriceOrigin, PriceNoticeList } from './wizard/PriceNotices'
import { TaxNoticeBanner } from './wizard/TaxNoticeBanner'
import { catalogItemOf, priceSourceOf, savedLineOrigin } from './wizard/priceSource'
import { useSalesCatalog } from './wizard/wizardApi'
import { submittedWithAuthOf } from './wizard/submitAuthRules'
import { useDrawnSignature } from './wizard/useDrawnSignature'
import { ORDER_MEDIUMS, packOf } from './wizard/wizardRules'
import { keepPaymentNote, needsPaymentNote, paymentNoteIssue, paymentPolicy, paymentServerErrors, type PaymentServerErrors, type StoredPayment } from './paymentChoice'
import { PaymentFields } from './PaymentFields'
import { AUTHORIZED_BY_MAX, authorizerMissing, DELIVERY_MODES, draftError, draftSavings, draftSubtotal, effectivePrice, EXTRA_DEFAULTS, lineAmount, parseNumber, paymentChanged, prefillPayment, toRequest, withMethod, withTodayPrices, type DeliveryMode, type LineDraft, type OrderDraft } from './salesRules'
import { KitLineBlock, KitComponentsSection } from './KitLineBlock'
import { useSalesMutations, useSalesOrder, useSalesStock, useSellerOptions, type SalesAvailabilityDto, type SalesDispatchInfoDto, type SalesDispatchResultDto, type SalesOrderDto, type SalesOrderLineDto } from './salesApi'
import { LinkedDeliveryInfo } from '../integrations/LinkedDeliveryInfo'
import { StockInfo } from './StockInfo'
import { orderKitPieces, orderWarehouseId, showWarehouseField, stockWarehouses } from './stockRules'

import './orderSeller.css'
import './changes/changes.css'

let nextKey = 1

function draftOf(order: SalesOrderDto | null): OrderDraft {
  // una orden nueva arranca con una línea vacía para escoger el primer producto
  if (!order) return { clientPublicId: null, warehousePublicId: null, requiredDate: '', notes: '', ...EXTRA_DEFAULTS, lines: [{ key: nextKey++, productPublicId: null, sku: '', name: '', listPrice: null, quantity: '', price: '', isKit: false, components: null }] }
  return {
    clientPublicId: order.clientPublicId ?? null,
    warehousePublicId: order.warehousePublicId ?? null,
    requiredDate: order.requiredDate ?? '',
    notes: order.notes ?? '',
    isUrgent: order.terms?.isUrgent === true,
    // sin deliveryModeSet el servidor lo deduce del consignatario: se deja en «automático»
    deliveryMode: order.terms?.deliveryModeSet && (order.terms.deliveryMode === 'DELIVERY' || order.terms.deliveryMode === 'PICKUP') ? (order.terms.deliveryMode as DeliveryMode) : '',
    paymentMethod: order.terms?.paymentMethod ?? '',
    paymentTerm: order.terms?.paymentTerm ?? '',
    // Lote 260: el motivo guardado se conserva en el servidor mientras la forma no cambie; aquí solo se escribe uno nuevo
    paymentChangeNote: '',
    isConsignment: order.terms?.isConsignment === true,
    authorizedByName: order.terms?.authorizedByName ?? '',
    // el precio de una línea ya guardada viaja siempre (no se sabe si era el de lista)
    // requerimiento 9: la cantidad es el total (confirmado + por confirmar) y lo por confirmar se conserva al guardar
    lines: (order.lines ?? []).map((l) => ({ key: nextKey++, productPublicId: l.productPublicId ?? null, sku: l.sku ?? '', name: l.productName ?? '', listPrice: null,
      quantity: String(Math.round(((l.qtyOrdered ?? 0) + (l.qtyPendingConfirm ?? 0)) * 1000) / 1000), price: String(l.unitPrice ?? ''), isKit: l.isKit === true, components: null,
      ...((l.qtyPendingConfirm ?? 0) > 0 ? { pending: String(l.qtyPendingConfirm) } : {}) })),
  }
}

// ---------------------------------------------------------------- diálogo de faltante y crédito

/**
 * Lote 223: exportado para el pedido guiado, que solicita con «Enviar pedido» (contraseña) en vez de `/request`: `onRequest(allowBackorder, overrideCredit, overrideOverdue)`
 * reemplaza la solicitud de siempre (si lanza, el diálogo muestra el error y no se cierra).
 * Lote 257: la disponibilidad trae el vencido del cliente (`check.overdue`): WARN = aviso y se sigue; BLOCK = no se solicita, salvo «Autorizar y solicitar» con
 * orders.overdue_override (reenvía con overrideOverdue). Un 422 overdue_blocked al solicitar (la foto cambió entre la vista y la solicitud) muestra el mismo aviso.
 * Lote 258: quien no puede autorizar ve «Pedir autorización» (si el servidor lo permite) o «Ya hay una solicitud pendiente»; `onAuthorizationRequested` recibe la
 * solicitud creada (sin él, `onDone`).
 */
export function AvailabilityDialog({ order, check, onClose, onDone, onRequest, onAuthorizationRequested }: {
  order: SalesOrderDto
  check: SalesAvailabilityDto
  onClose: () => void
  onDone: () => void
  onRequest?: (allowBackorder: boolean, overrideCredit: boolean, overrideOverdue: boolean) => Promise<unknown>
  onAuthorizationRequested?: (item: SalesAuthItem) => void
}) {
  const t = useT()
  const f = useFormat()
  const { request } = useSalesMutations()
  const canOverride = useCan('orders.credit_override')
  const canOverrideOverdue = useCan('orders.overdue_override')
  const [override, setOverride] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const [blockedByServer, setBlockedByServer] = useState<OverdueBlock | null>(null)
  const credit = check.credit
  const exceeded = !!credit?.exceeded
  const shortLines = (check.lines ?? []).filter((l) => (l.shortage ?? 0) > 0)
  const blockedByCredit = exceeded && !(override && canOverride)
  const overdueBlock = blockedByServer ?? overdueBlockFromCheck(check.overdue)
  const overdueWarn = overdueBlock ? null : overdueWarning(check.overdue)
  const busy = request.isPending || sending

  const send = async (allowBackorder: boolean, overrideOverdue: boolean) => {
    const result = onRequest
      ? await onRequest(allowBackorder, exceeded && override, overrideOverdue)
      : await request.mutateAsync({ id: order.publicId!, allowBackorder, overrideCredit: exceeded && override ? true : undefined, overrideOverdue: overrideOverdue || undefined })
    toast.success(t('sales.requested', { number: order.number ?? '' }))
    // 2026-12-15 (requerimiento 2): el término distinto del cliente quedó pendiente de aprobación (la orden sigue su curso)
    const pendingTerm = paymentTermSubmitNotice(result as SalesOrderDto | null | undefined)
    if (pendingTerm !== null) toast.info(t('salesAuth.term.submitted', { term: pendingTerm }))
    onDone()
  }

  const go = async (allowBackorder: boolean) => {
    setError(null)
    try {
      setSending(true)
      await send(allowBackorder, false)
    } catch (e) {
      const block = overdueBlockOf(toApiError(e))
      if (block) setBlockedByServer(block)
      else setError(applyProblemDetails(e).title)
    } finally {
      setSending(false)
    }
  }

  /** «Autorizar y solicitar»: si falla, la confirmación muestra el error del servidor y no se cierra. */
  const authorize = async () => {
    setError(null)
    setSending(true)
    try {
      await send(shortLines.length > 0, true)
    } finally {
      setSending(false)
    }
  }

  return (
    <Modal
      open
      size="md"
      title={t('sales.check.title', { number: order.number ?? '' })}
      onClose={onClose}
      dismissible={!busy}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose} disabled={busy}>{t('sales.check.back')}</button>
          {shortLines.length > 0 ? (
            <button type="button" className="btn flow" disabled={busy || blockedByCredit || !!overdueBlock} onClick={() => void go(true)}>{t('sales.check.backorder')}</button>
          ) : (
            <button type="button" className="btn flow" disabled={busy || blockedByCredit || !!overdueBlock} onClick={() => void go(false)}>{t('sales.check.request')}</button>
          )}
        </>
      }
    >
      <div className="pb sales-form">
        {shortLines.length > 0 && (
          <>
            <p>{t('sales.check.shortage')}</p>
            <table className="sales-table">
              <thead>
                <tr>
                  <th scope="col">{t('sales.col.product')}</th>
                  <th scope="col" className="num">{t('sales.check.ordered')}</th>
                  <th scope="col" className="num">{t('sales.check.available')}</th>
                  <th scope="col" className="num">{t('sales.check.missing')}</th>
                </tr>
              </thead>
              <tbody>
                {shortLines.map((l) => (
                  <tr key={l.lineNo}>
                    <td><b>{l.sku}</b><div className="help">{l.productName}</div></td>
                    <td className="num">{f.number(l.ordered ?? 0)}</td>
                    <td className="num">{f.number(l.available ?? 0)}</td>
                    <td className="num"><b>{f.number(l.shortage ?? 0)}</b></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="help">{t('sales.check.shortageHelp')}</p>
          </>
        )}
        {exceeded && (
          <div className="sales-credit" role="alert">
            <p><b>{credit?.message}</b></p>
            {canOverride ? (
              <label className="sw">
                <input type="checkbox" role="switch" checked={override} onChange={(e) => setOverride(e.target.checked)} />
                <span className="tk" aria-hidden="true" />
                <span>{t('sales.check.override')}</span>
              </label>
            ) : (
              <p className="help">{t('sales.check.needOverride')}</p>
            )}
          </div>
        )}
        {overdueBlock && (
          <OverdueBlockedNotice block={overdueBlock} canOverride={canOverrideOverdue} onAuthorize={authorize} disabled={busy || blockedByCredit}>
            <RequestAuthorizationAction block={overdueBlock} order={{ publicId: order.publicId!, number: order.number }} disabled={busy} onRequested={(item) => (onAuthorizationRequested ? onAuthorizationRequested(item) : onDone())} />
          </OverdueBlockedNotice>
        )}
        {overdueWarn && <OverdueWarnNotice overdue={overdueWarn} />}
        {shortLines.length === 0 && !exceeded && !overdueBlock && <p>{t('sales.check.ok')}</p>}
        {error && <p className="ferr" role="alert">{error}</p>}
      </div>
    </Modal>
  )
}

// ---------------------------------------------------------------- piezas comunes (Lote 222)

type OrderTerms = NonNullable<SalesOrderDto['terms']>

/** Línea «Cargo de envío» con su porqué (la regla que lo puso o lo quitó: compañía, cliente, monto mínimo o recogido). */
function ShippingLine({ terms }: { terms: OrderTerms | undefined }) {
  const t = useT()
  const f = useFormat()
  if (!terms || (!terms.shippingReason && !((terms.shippingCharge ?? 0) > 0))) return null
  const charge = terms.shippingCharge ?? 0
  return (
    <p className="sales-ship" role="status">
      <b>{charge > 0 ? t('sales.ship.line', { amount: f.money(charge) }) : t('sales.ship.free')}</b>
      {charge > 0 && (terms.shippingTaxAmount ?? 0) > 0 && ` ${t('sales.ship.tax', { tax: f.money(terms.shippingTaxAmount ?? 0) })}`}
      {terms.shippingReasonLabel && <span className="help">{t('sales.ship.reason', { reason: terms.shippingReasonLabel })}</span>}
    </p>
  )
}

/** La firma dibujada de quien autoriza (se pide con la sesión: nunca un enlace directo al archivo). */
function SignatureView({ filePublicId }: { filePublicId: string }) {
  const t = useT()
  const file = useStoredFileUrl(filePublicId)
  if (!file.data) return null
  return (
    <div className="sales-sign">
      <img src={file.data} alt={t('sales.sign.alt')} />
    </div>
  )
}

// ---------------------------------------------------------------- borrador

function DraftEditor({ order, onClose, onOpenOrder }: { order: SalesOrderDto | null; onClose: () => void; onOpenOrder?: (publicId: string) => void }) {
  const t = useT()
  const f = useFormat()
  const { create, update, check, cancel, remove } = useSalesMutations()
  const navigate = useNavigate()
  const [, setEntryMode] = useEntryMode()
  const [deleting, setDeleting] = useState(false)
  const [draft, setDraft] = useState<OrderDraft>(() => draftOf(order))
  // Lote 244: el vendedor de la orden ('' = el que propone la ruta del cliente); se guarda con la orden. Cambiar de cliente vuelve a la propuesta.
  const [seller, setSeller] = useState<string>(() => (order && order.sellerProposed !== true && order.sellerUserId != null ? String(order.sellerUserId) : ''))
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState<SalesOrderDto | null>(null)
  const [checking, setChecking] = useState<{ order: SalesOrderDto; check: SalesAvailabilityDto } | null>(null)
  const [cancelling, setCancelling] = useState(false)
  const current = saved ?? order
  const sign = useEditSignature()
  const drawn = useDrawnSignature(current)
  const busy = create.isPending || update.isPending || check.isPending || drawn.busy
  const set = (patch: Partial<OrderDraft>) => {
    if (patch.clientPublicId !== undefined && patch.clientPublicId !== draft.clientPublicId) setSeller('')
    setDraft((d) => ({ ...d, ...patch }))
  }
  const sellerOpts = useSellerOptions(draft.clientPublicId)
  const setLine = (key: number, patch: Partial<LineDraft>) => set({ lines: draft.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)) })
  // Lote 235: la orden conserva su almacén. Con un solo almacén activo no se pregunta; con varios, el campo viene ya escogido con el PRINCIPAL. De ese almacén sale
  // «Disponible: N» de cada línea, el distintivo de backorder (no bloquea) y la nota de otros almacenes. Sin acceso a esos datos, el campo de siempre.
  const stock = useSalesStock()
  const warehouseId = orderWarehouseId(stock.data, draft.warehousePublicId)
  // Lote 234: los kits de oferta que se ofrecen son los MISMOS del pedido guiado: los del catálogo del cliente escogido (ofertas vigentes que le aplican hoy), al
  // precio de la oferta. El buscador de productos ya no trae «cualquier» kit de oferta.
  const catalog = useSalesCatalog(draft.clientPublicId)
  const clientCatalog = draft.clientPublicId && !catalog.isPlaceholderData ? catalog.data : undefined
  const offerKits = useMemo(() => offerKitOptions(clientCatalog), [clientCatalog])
  // 2026-12-30: el paquete de venta sale de donde sale el precio de ESE cliente (catálogo del pedido); null = se vende suelto
  const packError = usePackErrorText()
  const salePackOf = (productPublicId: string | null) => packOf(catalogItemOf(clientCatalog, productPublicId))
  // 2026-12-30 (parte 3): el precio de hoy para el cliente (no el de la ficha) y, con una oferta de paquete, su descuento: la vista previa da lo mismo que el servidor al guardar
  const priced = withTodayPrices(draft, (id) => catalogItemOf(clientCatalog, id)?.price)
  const offerPackFor = (l: LineDraft) => {
    const item = catalogItemOf(clientCatalog, l.productPublicId)
    const savedLine = current?.lines?.find((x) => x.productPublicId === l.productPublicId)
    return agreedPack(effectivePrice(l), item ? { price: item.price ?? null, pack: pricedPackOf(item.price, item) } : null, pricedPackOf(savedLine?.unitPrice, savedLine))
  }
  const savings = draftSavings(priced, offerPackFor)
  // Lote 247: los avisos de precio de la línea (p. ej. SPECIAL_ABOVE_GENERAL, «precio especial más caro que la lista general»), los mismos del pedido guiado:
  // lo que devolvió el servidor al guardar (linePrices) y lo que dice el catálogo del cliente. Solo informan: se cobra el más bajo.
  const noticeText = usePriceNoticeText()
  const lineNotices = (productPublicId: string | null) => (productPublicId ? priceSourceOf(productPublicId, clientCatalog, current, noticeText).notices : [])
  // Lote 222: la forma de pago se prellena con la del cliente (una vez por cliente escogido; una orden ya guardada conserva la suya)
  const client = useClient(draft.clientPublicId, true)
  const { data: methodOptions = [] } = useLookups('SalesPaymentMethod')
  const { data: termOptions = [] } = useLookups('PaymentTerm', { includeDisabled: true })
  const prefilledFor = useRef<string | null>(order?.clientPublicId ?? null)
  useEffect(() => {
    const c = client.data
    if (!c?.publicId || c.publicId !== draft.clientPublicId || prefilledFor.current === c.publicId) return
    prefilledFor.current = c.publicId
    const p = prefillPayment(c.paymentTerm)
    const consignment = (c.paymentTerm ?? '').toUpperCase() === 'CONSIGNMENT'
    setDraft((d) => ({ ...d, paymentMethod: p.method, paymentTerm: p.term, paymentChangeNote: '', isConsignment: consignment }))
  }, [client.data, draft.clientPublicId])
  // Lote 260: la forma de pago sigue la regla del perfil del cliente (catálogo del pedido); la ya guardada para ESE cliente no se revisa si no cambia
  const [payErrs, setPayErrs] = useState<PaymentServerErrors>({})
  const storedPayment: StoredPayment | null = current && current.clientPublicId === draft.clientPublicId && current.terms?.paymentMethod
    ? { method: current.terms.paymentMethod, term: current.terms.paymentTerm ?? '', methodLabel: current.terms.paymentMethodLabel, termLabel: current.terms.paymentTermLabel }
    : null
  const payPolicy = paymentPolicy(clientCatalog, storedPayment)
  const payNoteNeeded = needsPaymentNote(payPolicy, draft.paymentMethod, draft.paymentTerm, storedPayment)
  const setPayment = (patch: (d: OrderDraft) => OrderDraft) => {
    setPayErrs({})
    setDraft((d) => {
      const n = patch(d)
      return { ...n, paymentChangeNote: keepPaymentNote(n.paymentChangeNote, needsPaymentNote(payPolicy, n.paymentMethod, n.paymentTerm, storedPayment)) }
    })
  }
  const changed = client.data?.publicId === draft.clientPublicId ? paymentChanged(client.data?.paymentTerm, draft.paymentMethod, draft.paymentTerm) : current?.terms?.paymentChanged === true
  const needsAuthorizer = (client.data?.publicId === draft.clientPublicId ? client.data?.requireOrderSignature : current?.terms?.clientRequiresSignature) === true

  const save = async (): Promise<SalesOrderDto | null> => {
    setError(null)
    const problem = draftError(priced) ?? paymentNoteIssue(draft.paymentChangeNote, payNoteNeeded)
    if (problem) {
      setError(t(`sales.errors.${problem}`))
      return null
    }
    const badPack = draft.lines.map((l) => packError(l.sku, salePackOf(l.productPublicId), l.quantity)).find((x) => x !== null)
    if (badPack) {
      setError(badPack)
      return null
    }
    if (drawn.strokes.length > 0 && draft.authorizedByName.trim() === '') {
      setError(t('salesWizard.errors.authorizedByRequired'))
      return null
    }
    if (!(await sign.ensure(current))) return null
    try {
      // con varios almacenes viaja el que se ve escogido (el principal por omisión)
      const base = toRequest(showWarehouseField(stock.data) && !draft.warehousePublicId ? { ...priced, warehousePublicId: warehouseId } : priced)
      const body = { ...base, ...(seller ? { sellerUserId: Number(seller) } : { clearSeller: true }) }
      const dto = current ? await update.mutateAsync({ id: current.publicId!, body }) : await create.mutateAsync(body)
      setSaved(dto)
      const signed = await drawn.sync(dto.publicId!, draft.authorizedByName)
      if (signed) setSaved(signed)
      return signed ?? dto
    } catch (e) {
      const p = applyProblemDetails(e)
      setError(p.title)
      setPayErrs(paymentServerErrors(p.errors))
      return null
    }
  }

  const saveDraft = async () => {
    const dto = await save()
    if (!dto) return
    toast.success(t('sales.saved', { number: dto.number ?? '' }))
    onClose()
  }

  // 2026-11-11: mientras sea borrador se puede seguir en el asistente por pasos; se guarda primero y se retoma ese mismo borrador
  // Si lo escrito está completo se guarda primero; si está a medias (p. ej. falta el producto) NO se bloquea el cambio: el asistente retoma lo último guardado
  // (o abre uno nuevo) y ahí se termina paso a paso.
  const switchToWizard = async () => {
    let publicId = current?.publicId ?? null
    if (!draftError(priced)) {
      const dto = await save()
      if (!dto) return
      publicId = dto.publicId ?? publicId
    }
    setEntryMode('wizard')
    navigate(wizardPath(publicId))
  }

  const saveAndRequest = async () => {
    // sin el nombre o la firma que exige el cliente el servidor no la solicita: se dice antes (el borrador sí se guarda sin ella). Quien no lee la ficha del cliente
    // lo sabe por la orden guardada.
    const name = draft.authorizedByName.trim() !== ''
    const missing = (requires: boolean | undefined, signed: boolean) => {
      if (!requires || (name && signed)) return false
      setError(t(`salesWizard.errors.${name ? 'signatureRequired' : 'authorizedByRequired'}`))
      return true
    }
    if (missing(needsAuthorizer, drawn.present)) return
    const dto = await save()
    if (!dto || missing(dto.terms?.clientRequiresSignature, Boolean(dto.terms?.signatureFilePublicId))) return
    try {
      const result = await check.mutateAsync(dto.publicId!)
      setChecking({ order: dto, check: result })   // una sola puerta: con o sin faltante, el diálogo muestra el resultado y confirma
    } catch (e) {
      setError(applyProblemDetails(e).title)
    }
  }

  return (
    <Modal
      open
      size="lg"
      title={current ? t('sales.edit.title', { number: current.number ?? '' }) : t('sales.new')}
      onClose={onClose}
      dismissible={!busy}
      footer={
        <>
          {/* Lote 239: un borrador sin productos fue un error: se BORRA (no se cancela). Con productos se cancela como siempre. */}
          {current && (current.lines?.length ?? 0) === 0 && (
            <Can perm="sales.create">
              <button type="button" className="btn danger" onClick={() => void sign.ensure(current).then((yes) => yes && setDeleting(true))} disabled={busy}>{t('sales.deleteDraft')}</button>
            </Can>
          )}
          {current && (current.lines?.length ?? 0) > 0 && (
            <Can perm="sales.cancel">
              <button type="button" className="btn danger" onClick={() => void sign.ensure(current).then((yes) => yes && setCancelling(true))} disabled={busy}>{t('sales.cancelOrder')}</button>
            </Can>
          )}
          <button type="button" className="btn" onClick={onClose} disabled={busy}>{t('sales.close')}</button>
          <button type="button" className="btn" onClick={() => void saveDraft()} disabled={busy}>{t('sales.saveDraft')}</button>
          <button type="button" className="btn flow" onClick={() => void saveAndRequest()} disabled={busy}>{busy ? t('common.loading') : t('sales.saveAndRequest')}</button>
        </>
      }
    >
      <div className="pb sales-form">
        <OtherSellerNotice order={current} />
        {/* arriba, como en el asistente: seguir esta misma orden en el modo por pasos */}
        <div className="act" style={{ justifyContent: 'flex-end', marginBottom: 8 }}>
          <button type="button" className="btn" onClick={() => void switchToWizard()} disabled={busy}>{t('sales.switchToWizard')}</button>
        </div>
        {/* Lote 258: la última solicitud de autorización por vencido (rechazada con su motivo, caducada o retirada) */}
        {current && <OrderAuthorizationBanner order={current} />}
        {current && <PaymentTermBanner order={current} />}
        <div className="r2">
          <div className="f">
            <label htmlFor="so-client">{t('sales.client')}</label>
            <ClientPicker id="so-client" value={draft.clientPublicId} onChange={(id) => set({ clientPublicId: id })} />
            <TaxNoticeBanner clientPublicId={draft.clientPublicId} />
            <OverdueClientNotice clientPublicId={draft.clientPublicId} />
          </div>
          {stock.isPending ? null : stock.data ? (
            showWarehouseField(stock.data) && (
              <div className="f">
                <label htmlFor="so-wh">{t('sales.warehouse')}</label>
                <select id="so-wh" value={warehouseId ?? ''} onChange={(e) => set({ warehousePublicId: e.target.value || null })}>
                  {warehouseId && !stockWarehouses(stock.data).some((w) => w.publicId === warehouseId) && <option value={warehouseId}>{current?.warehouseName ?? ''}</option>}
                  {stockWarehouses(stock.data).map((w) => (
                    <option key={w.publicId} value={w.publicId}>
                      {w.code} · {w.name}{w.isMain ? ` (${t('salesWizard.client.warehouseMain')})` : ''}
                    </option>
                  ))}
                </select>
                <p className="help">{t('sales.warehouseHelp')}</p>
              </div>
            )
          ) : (
            <div className="f">
              <label htmlFor="so-wh">{t('sales.warehouse')}</label>
              <WarehousePicker id="so-wh" value={draft.warehousePublicId} onChange={(id) => set({ warehousePublicId: id })} />
              <p className="help">{t('sales.warehouseHelp')}</p>
            </div>
          )}
        </div>
        {draft.clientPublicId && sellerOpts.data && (
          <div className="f so-seller">
            <label htmlFor="so-seller">{t('sales.seller.label')}</label>
            <select id="so-seller" value={seller || String(sellerOpts.data.proposedUserId ?? '')} onChange={(e) => setSeller(e.target.value)}>
              {sellerOpts.data.proposedUserId == null && <option value="">{t('sales.seller.none')}</option>}
              {(sellerOpts.data.options ?? []).map((o) => (
                <option key={o.userId} value={String(o.userId)}>
                  {o.name}{o.isProposed ? ` · ${t('sales.seller.proposed')}` : ''}{o.kind ? ` (${t(`clients.sales.kind${o.kind}`)})` : ''}
                </option>
              ))}
            </select>
            <p className="help so-seller-help">
              {sellerOpts.data.routeName ? `${t('sales.seller.route')}: ${sellerOpts.data.routeName}. ` : `${t('sales.seller.noRoute')}. `}
              {(sellerOpts.data.options ?? []).length === 0 ? t('sales.seller.noOptions') : t('sales.seller.help')}
            </p>
          </div>
        )}
        <div className="r2">
          <div className="f">
            <label htmlFor="so-req">{t('sales.requiredDate')}</label>
            <DateField id="so-req" value={draft.requiredDate} onChange={(v) => set({ requiredDate: v })} />
          </div>
          <div className="f">
            <label htmlFor="so-notes">{t('sales.notes')}</label>
            <input id="so-notes" value={draft.notes} maxLength={500} autoComplete="off" onChange={(e) => set({ notes: e.target.value })} />
          </div>
        </div>
        <fieldset className="tax-comps sales-extra">
          <legend>{t('sales.extra.title')}</legend>
          <label className="sw">
            <input type="checkbox" role="switch" checked={draft.isUrgent} onChange={(e) => set({ isUrgent: e.target.checked })} />
            <span className="tk" aria-hidden="true" />
            <span>{t('sales.extra.urgent')}</span>
          </label>
          <p className="help">{t('sales.extra.urgentHelp')}</p>
          <div className="r2">
            <div className="f">
              <label htmlFor="so-delivery">{t('sales.extra.delivery')}</label>
              <select id="so-delivery" value={draft.deliveryMode} onChange={(e) => set({ deliveryMode: e.target.value as DeliveryMode })}>
                <option value="">{t('sales.extra.deliveryAuto')}</option>
                {DELIVERY_MODES.map((m) => (
                  <option key={m} value={m}>{t(m === 'PICKUP' ? 'sales.badge.pickup' : 'sales.badge.delivery')}</option>
                ))}
              </select>
              <p className="help">{t('sales.extra.deliveryHelp')}</p>
            </div>
            <PaymentFields
              idPrefix="so"
              policy={draft.clientPublicId ? payPolicy : null}
              method={draft.paymentMethod}
              term={draft.paymentTerm}
              note={draft.paymentChangeNote}
              noteNeeded={payNoteNeeded}
              onMethod={(v) => setPayment((d) => withMethod(d, v))}
              onTerm={(v) => setPayment((d) => ({ ...d, paymentTerm: v }))}
              onNote={(v) => {
                setPayErrs({})
                set({ paymentChangeNote: v })
              }}
              labels={{ payment: t('sales.extra.payment'), paymentNone: t('sales.extra.paymentNone'), term: t('sales.extra.term'), termNone: t('sales.extra.termNone') }}
              fallbackMethods={methodOptions}
              fallbackTerms={termOptions}
              serverErrors={payErrs}
              methodExtra={changed && <p className="help"><Chip tone="warn">{t('sales.badge.paymentChanged')}</Chip> {t('sales.badge.paymentChangedHelp')}</p>}
            />
          </div>
          {draft.paymentMethod === 'CONSIGNMENT' && (
            <label className="sw">
              <input type="checkbox" role="switch" checked={draft.isConsignment} onChange={(e) => set({ isConsignment: e.target.checked })} />
              <span className="tk" aria-hidden="true" />
              <span>{t('sales.extra.consignment')}</span>
            </label>
          )}
          <div className="f">
            <label htmlFor="so-auth">{needsAuthorizer ? t('sales.extra.authorizedByRequired') : t('sales.extra.authorizedBy')}</label>
            <input id="so-auth" value={draft.authorizedByName} maxLength={AUTHORIZED_BY_MAX} autoComplete="off" aria-required={needsAuthorizer} onChange={(e) => set({ authorizedByName: e.target.value })} />
            <p className={authorizerMissing(needsAuthorizer, draft.authorizedByName) ? 'help ferr' : 'help'}>{needsAuthorizer ? t('sales.extra.signatureRequired') : t('sales.extra.authorizedByHelp')}</p>
          </div>
          {/* la firma dibujada: solo si el cliente la exige o la orden ya tiene una (en la web el cliente normalmente no está delante) */}
          {(needsAuthorizer || current?.terms?.signatureFilePublicId) && (
            <div className="so-sign">
              <SignaturePad label={t('salesWizard.auth.signature')} value={drawn.strokes} onChange={(s) => (setError(null), drawn.draw(s))} required={needsAuthorizer} describedBy="so-sign-help" />
              <p className="help" id="so-sign-help">
                {t(drawn.hasSaved && drawn.strokes.length === 0 ? 'salesWizard.auth.savedSignature' : needsAuthorizer ? 'salesWizard.auth.signatureRequiredHelp' : 'salesWizard.auth.signatureOptional')}
              </p>
              {drawn.hasSaved && drawn.strokes.length === 0 && current?.terms?.signatureFilePublicId && <SignatureView filePublicId={current.terms.signatureFilePublicId} />}
            </div>
          )}
        </fieldset>
        <fieldset className="tax-comps">
          <legend>{t('sales.lines')}</legend>
          {priced.lines.map((l, i) => (
            <div key={l.key} className="sales-line">
              <div className="f">
                <label htmlFor={`so-p-${l.key}`}>{t('sales.line.product', { n: i + 1 })}</label>
                <ProductPicker
                  id={`so-p-${l.key}`}
                  ownOnly
                  extraOptions={offerKits}
                  value={l.productPublicId}
                  // 2026-12-30: quien edita sin permiso de catálogo (la oficina de ventas) no puede leer la ficha del producto: se ve el de la línea
                  placeholder={l.productPublicId && l.sku ? `${l.sku} · ${l.name}` : undefined}
                  onChange={(id, p) => setLine(l.key, { productPublicId: id, sku: p?.sku ?? '', name: p?.name ?? '', listPrice: p?.salePrice ?? null, price: '', isKit: p?.isKit === true, components: null,
                    // se vende solo por paquete: arranca en un paquete
                    ...(l.quantity.trim() === '' && id && salePackOf(id) ? { quantity: String(salePackOf(id)) } : {}) })}
                />
              </div>
              {salePackOf(l.productPublicId) ? (
                <div className="f">
                  <PackQtyFields fill sku={l.sku} name={l.name || l.sku} pack={salePackOf(l.productPublicId) ?? 1} quantity={l.quantity} onSet={(quantity) => setLine(l.key, { quantity })} />
                </div>
              ) : (
                <div className="f">
                  <label htmlFor={`so-q-${l.key}`}>{t('sales.line.qty', { n: i + 1 })}</label>
                  <input id={`so-q-${l.key}`} inputMode="decimal" value={l.quantity} onChange={(e) => setLine(l.key, { quantity: e.target.value })} />
                </div>
              )}
              <div className="f">
                <label htmlFor={`so-pr-${l.key}`}>{t('sales.line.price', { n: i + 1 })}</label>
                <input
                  id={`so-pr-${l.key}`}
                  inputMode="decimal"
                  value={l.price}
                  placeholder={l.listPrice === null ? '' : f.money(l.listPrice)}
                  onChange={(e) => setLine(l.key, { price: e.target.value })}
                />
              </div>
              <div className="f sales-amount" aria-label={t('sales.line.amount', { n: i + 1 })}>
                <span>{effectivePrice(l) === null || parseNumber(l.quantity) === null ? '—' : f.money(lineAmount(l, offerPackFor(l)))}</span>
              </div>
              <button type="button" className="btn ghost" aria-label={t('sales.line.remove', { n: i + 1 })} onClick={() => set({ lines: draft.lines.filter((x) => x.key !== l.key) })}>✕</button>
              <PackError className="so-pack-err" sku={l.sku} pack={salePackOf(l.productPublicId)} quantity={l.quantity} />
              <PackOfferHint pack={offerPackFor(l)} packOnly={salePackOf(l.productPublicId) !== null} />
              <LinePackMath quantity={parseNumber(l.quantity)} unitPrice={effectivePrice(l)} pack={offerPackFor(l)} />
              {savedLineOrigin(current, l.productPublicId) && <LinePriceOrigin line={savedLineOrigin(current, l.productPublicId) ?? {}} money={f.money} />}
              {lineNotices(l.productPublicId).length > 0 && (
                <div className="so-line-notices">
                  <PriceNoticeList notices={lineNotices(l.productPublicId)} label={t('salesWizard.products.notices', { sku: l.sku })} />
                </div>
              )}
              <StockInfo stock={stock.data} warehousePublicId={warehouseId} productPublicId={l.productPublicId} quantity={l.quantity} pieces={orderKitPieces(l.components, current?.lines?.find((x) => x.productPublicId === l.productPublicId))} />
              {l.isKit && <KitLineBlock line={l} saved={current?.lines?.find((x) => x.productPublicId === l.productPublicId)} onPieces={(components) => setLine(l.key, { components })} />}
            </div>
          ))}
          <div className="tax-comps-foot">
            <button type="button" className="btn" onClick={() => set({ lines: [...draft.lines, { key: nextKey++, productPublicId: null, sku: '', name: '', listPrice: null, quantity: '', price: '', isKit: false, components: null }] })}>{t('sales.addLine')}</button>
            <b role="status">
              {savings > 0 && <span className="pkd-totals">{t('packDiscount.savingsOf', { amount: f.money(savings) })}</span>}
              {t('sales.subtotal', { n: f.money(draftSubtotal(priced, offerPackFor)) })}
            </b>
          </div>
        </fieldset>
        <ShippingLine terms={current?.terms} />
        <p className="help">{t('sales.priceHelp')}</p>
        {error && <p className="ferr" role="alert">{error}</p>}
      </div>
      {checking && (
        <AvailabilityDialog
          order={checking.order}
          check={checking.check}
          onClose={() => setChecking(null)}
          onDone={() => {
            setChecking(null)
            onClose()
          }}
          onAuthorizationRequested={() => {
            // Lote 258: la orden queda «Pendiente de autorización»: se abre en solo lectura (o se cierra si la pantalla no sabe abrirla)
            const id = checking.order.publicId!
            setChecking(null)
            if (onOpenOrder) onOpenOrder(id)
            else onClose()
          }}
        />
      )}
      <ConfirmDialog
        open={cancelling}
        title={t('sales.cancelTitle', { number: current?.number ?? '' })}
        message={t('sales.cancelBody')}
        confirmLabel={t('sales.cancelOrder')}
        tone="danger"
        onConfirm={async () => {
          await cancel.mutateAsync({ id: current!.publicId! })
          toast.success(t('sales.cancelled', { number: current?.number ?? '' }))
          setCancelling(false)
          onClose()
        }}
        onClose={() => setCancelling(false)}
      />
      <ConfirmDialog
        open={deleting}
        title={t('sales.deleteDraftTitle', { number: current?.number ?? '' })}
        message={t('sales.deleteDraftBody')}
        confirmLabel={t('sales.deleteDraft')}
        tone="danger"
        onConfirm={async () => {
          await remove.mutateAsync({ id: current!.publicId! })
          toast.success(t('sales.deleted', { number: current?.number ?? '' }))
          setDeleting(false)
          onClose()
        }}
        onClose={() => setDeleting(false)}
      />
    </Modal>
  )
}

// ---------------------------------------------------------------- orden solicitada (y las demás, solo lectura)

// ---------------------------------------------------------------- despachar (Lote 63)

/** Despacha contra la orden: por línea, cuánto sale (por omisión todo lo reservado). El sistema usa las posiciones y lotes que reservó; el aparato permite tomar de otra posición. */
export function DispatchModal({ order, onClose, onDone }: { order: SalesOrderDto; onClose: () => void; onDone: (r: SalesDispatchResultDto) => void }) {
  const t = useT()
  const f = useFormat()
  const { dispatch } = useSalesMutations()
  const lines = (order.lines ?? []).filter((l) => (l.qtyReserved ?? 0) > 0)
  const [qty, setQty] = useState<Record<number, string>>(() => Object.fromEntries(lines.map((l) => [l.id!, String(l.qtyReserved)])))
  // empaque de DESPACHO del producto (2026-12-30): equivalente y captura por empaque; salen unidades
  const packOf = useProductPacks(lines.map((l) => l.productPublicId), 'dispatch')
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)

  const save = async () => {
    setError(null)
    const picked = lines.map((l) => ({ line: l, q: parseNumber(qty[l.id!] ?? '') })).filter((x) => x.q !== null && x.q > 0)
    if (lines.some((l) => (qty[l.id!] ?? '').trim() !== '' && parseNumber(qty[l.id!]) === null)) return setError(t('sales.errors.quantity'))
    if (picked.length === 0) return setError(t('sales.dispatch.errors.none'))
    const over = picked.find((x) => (x.q ?? 0) > (x.line.qtyReserved ?? 0))
    if (over) return setError(t('sales.dispatch.errors.more', { sku: over.line.sku ?? '', n: over.line.qtyReserved ?? 0 }))
    try {
      const result = await dispatch.mutateAsync({ id: order.publicId!, body: { lines: picked.map((x) => ({ lineId: x.line.id, quantity: x.q ?? 0 })), note: note.trim() || undefined } })
      onDone(result)
    } catch (e) {
      setError(applyProblemDetails(e).title)
    }
  }

  return (
    <Modal
      open
      size="md"
      title={t('sales.dispatch.title', { number: order.number ?? '' })}
      onClose={onClose}
      dismissible={!dispatch.isPending}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose} disabled={dispatch.isPending}>{t('common.cancel')}</button>
          <button type="button" className="btn flow" onClick={() => void save()} disabled={dispatch.isPending}>{dispatch.isPending ? t('common.loading') : t('sales.dispatch.confirm')}</button>
        </>
      }
    >
      <div className="pb sales-form">
        <p className="help">{t('sales.dispatch.help')}</p>
        <table className="sales-table wpk-stack">
          <thead>
            <tr>
              <th scope="col">{t('sales.col.product')}</th>
              <th scope="col" className="num">{t('sales.col.reserved')}</th>
              <th scope="col" className="num">{t('sales.dispatch.qty')}</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => (
              <tr key={l.id}>
                <td><b>{l.sku}</b><div className="help">{l.productName}</div></td>
                <td className="num" data-label={t('sales.col.reserved')}>
                  <span className="wpk-qty">
                    <span>{f.number(l.qtyReserved ?? 0)}</span>
                    <PackEquivalent quantity={l.qtyReserved} pack={packOf(l.productPublicId)} />
                  </span>
                </td>
                <td className="num" data-label={t('sales.dispatch.qty')}>
                  <div className="wpk-end">
                    <input aria-label={t('sales.dispatch.qtyOf', { sku: l.sku ?? '' })} inputMode="decimal" className="sales-qty" value={qty[l.id!] ?? ''} onChange={(e) => setQty((m) => ({ ...m, [l.id!]: e.target.value }))} />
                    <PackCapture
                      pack={packOf(l.productPublicId)}
                      quantity={parseNumber(qty[l.id!] ?? '')}
                      label={t('sales.dispatch.qtyOf', { sku: l.sku ?? '' })}
                      onUse={(units) => setQty((m) => ({ ...m, [l.id!]: String(units) }))}
                    />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="f">
          <label htmlFor="so-dnote">{t('sales.dispatch.note')}</label>
          <input id="so-dnote" value={note} maxLength={500} autoComplete="off" onChange={(e) => setNote(e.target.value)} />
        </div>
        {error && <p className="ferr" role="alert">{error}</p>}
      </div>
    </Modal>
  )
}

/** ¿Qué sigue con lo despachado? Retiro (ahí termina), entrega (orden de transporte) o decidirlo después. */
export function NextDialog({ result, onPickup, onDelivery, onLater }: { result: SalesDispatchResultDto; onPickup: () => void; onDelivery: () => void; onLater: () => void }) {
  const t = useT()
  return (
    <Modal
      open
      size="sm"
      title={t('sales.next.title', { number: result.pickBatchNumber ?? '' })}
      onClose={onLater}
      footer={<button type="button" className="btn" onClick={onLater}>{t('sales.next.later')}</button>}
    >
      <div className="pb sales-form">
        <p>{t('sales.next.question')}</p>
        <button type="button" className="btn" onClick={onPickup}>{t('sales.next.pickup')}</button>
        <button type="button" className="btn flow" onClick={onDelivery}>{t('sales.next.delivery')}</button>
        <p className="help">{t('sales.next.help')}</p>
      </div>
    </Modal>
  )
}

/** Lote 249: las facturas de la orden y de sus adiciones con su estado frente a QuickBooks (de `edit-options`; con la base «al solicitar» una orden pedida ya puede estar facturada sin salidas). */
function OrderInvoicesSection({ orderPublicId }: { orderPublicId: string }) {
  const opts = useEditOptions(orderPublicId)
  return <OrderInvoices invoices={opts.data?.invoices ?? []} />
}

function OrderView({ order, onClose, onReturn, onOpenOrder }: { order: SalesOrderDto; onClose: () => void; onReturn?: (orderPublicId: string) => void; onOpenOrder?: (publicId: string) => void }) {
  const t = useT()
  const f = useFormat()
  const { cancel, fulfillLine, closeLine } = useSalesMutations()
  // Lote 249: modificar la orden (con quién lo autorizó) y la orden interna de adición
  const [modifying, setModifying] = useState(false)
  const [adding, setAdding] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [dispatching, setDispatching] = useState(false)
  const [next, setNext] = useState<SalesDispatchResultDto | null>(null)
  const [delivering, setDelivering] = useState<{ publicId: string; number: string } | null>(null)
  const open = order.status === 'REQUESTED' || order.status === 'PARTIAL'
  const canDispatch = open && (order.lines ?? []).some((l) => (l.qtyReserved ?? 0) > 0)
  const anyShipped = (order.lines ?? []).some((l) => (l.qtyShipped ?? 0) > 0)
  const terms = order.terms
  const submittedWith = submittedWithAuthOf(terms?.submittedWithAuth)
  // 2026-12-30: la de otro vendedor sin permiso se ve sin acciones de edición (el aviso dice por qué); con permiso se firma antes de abrir cada una
  const sign = useEditSignature()
  const editable = editAccess(order) !== 'BLOCKED'
  const signFirst = (open: () => void) => void sign.ensure(order).then((yes) => yes && open())
  const modifiable = order.status === 'REQUESTED' || order.status === 'PARTIAL' || order.status === 'SHIPPED'
  const canModify = editable && modifiable

  const run = async (p: Promise<unknown>, ok: string) => {
    try {
      await p
      toast.success(ok)
    } catch (e) {
      toast.error(applyProblemDetails(e).title)
    }
  }

  // 2026-12-30: con precio por paquete salen el importe, el descuento y el neto (lo que se cobra); sin descuento, la columna «Importe» de siempre
  const discounted = anyDiscount(order.lines)
  const columns = useMemo<DataColumn<SalesOrderLineDto>[]>(
    () => [
      { id: 'product', header: t('sales.col.product'), cell: (l) => (<><b className={l.isRemoved ? 'soc-struck' : undefined}>{l.sku}</b>{l.isRemoved && <> <Chip tone="neutral">{t('salesChanges.line.removed')}</Chip></>}{l.taxReason === 'MANUAL_OVERRIDE' && <> <Chip tone="cod" title={l.taxOverrideNote ?? undefined}>{t('salesChanges.taxManual')}</Chip></>} <TaxReasonChip reason={l.taxReason} /><div className="help">{l.productName}</div></>), exportValue: (l) => l.sku ?? '', sortValue: (l) => l.sku ?? '', card: 'title' },
      { id: 'ordered', header: t('sales.col.ordered'), cell: (l) => f.number(l.qtyOrdered ?? 0), sortValue: (l) => l.qtyOrdered ?? 0, align: 'end' },
      { id: 'reserved', header: t('sales.col.reserved'), cell: (l) => f.number(l.qtyReserved ?? 0), sortValue: (l) => l.qtyReserved ?? 0, align: 'end' },
      {
        id: 'backordered',
        header: t('sales.col.backordered'),
        cell: (l) => ((l.qtyBackordered ?? 0) > 0 ? <Chip tone="warn">{f.number(l.qtyBackordered ?? 0)}</Chip> : l.isClosed ? <Chip>{t('sales.col.closed')}</Chip> : '—'),
        exportValue: (l) => l.qtyBackordered ?? 0,
        sortValue: (l) => l.qtyBackordered ?? 0,
        align: 'end',
      },
      { id: 'shipped', header: t('sales.col.shipped'), cell: (l) => f.number(l.qtyShipped ?? 0), sortValue: (l) => l.qtyShipped ?? 0, align: 'end' },
      { id: 'price', header: t('sales.col.price'), cell: (l) => <span className="so-price-cell">{f.money(l.unitPrice ?? 0)}<LinePriceOrigin line={l} money={f.money} /></span>, exportValue: (l) => l.unitPrice ?? 0, sortValue: (l) => l.unitPrice ?? 0, align: 'end' },
      {
        id: 'tax',
        header: t('sales.col.tax'),
        cell: (l) => (l.isTaxExempt ? t('sales.col.exempt') : <TaxAmount amount={l.taxAmount} pct={l.taxRatePct} />),
        exportValue: (l) => l.taxAmount ?? 0,
        sortValue: (l) => l.taxAmount ?? 0,
        align: 'end',
      },
      { id: 'amount', header: t('sales.col.amount'), cell: (l) => f.money(grossOf(l)), exportValue: (l) => grossOf(l), sortValue: (l) => grossOf(l), align: 'end' },
      ...(discounted
        ? [
            { id: 'discount', header: t('packDiscount.column'), cell: (l: SalesOrderLineDto) => <PackDiscountValue amount={l.discountAmount} packs={savedPacks(l)} />, exportValue: (l: SalesOrderLineDto) => 0 - (l.discountAmount ?? 0), sortValue: (l: SalesOrderLineDto) => l.discountAmount ?? 0, align: 'end' as const },
            { id: 'net', header: t('packDiscount.net'), cell: (l: SalesOrderLineDto) => <b>{f.money(l.lineSubtotal ?? 0)}</b>, exportValue: (l: SalesOrderLineDto) => l.lineSubtotal ?? 0, sortValue: (l: SalesOrderLineDto) => l.lineSubtotal ?? 0, align: 'end' as const },
          ]
        : []),
      // requerimiento 9: lo que el cliente todavía tiene que confirmar (fuera del pedido, la reserva y el importe); la columna sale solo si la orden lo tiene
      ...(order.hasPendingConfirm
        ? [{
            id: 'pending',
            header: t('salesPending.col'),
            cell: (l: SalesOrderLineDto) => ((l.qtyPendingConfirm ?? 0) > 0 ? <Chip tone="warn">{f.number(l.qtyPendingConfirm ?? 0)}</Chip> : '—'),
            exportValue: (l: SalesOrderLineDto) => l.qtyPendingConfirm ?? 0,
            sortValue: (l: SalesOrderLineDto) => l.qtyPendingConfirm ?? 0,
            align: 'end' as const,
          }]
        : []),
    ],
    [t, f, order.hasPendingConfirm, discounted],
  )

  const dispatchColumns = useMemo<DataColumn<SalesDispatchInfoDto>[]>(
    () => [
      { id: 'number', header: t('sales.dispatches.number'), cell: (d) => (d.pickBatchPublicId ? <Can perm="pickbatches.view" fallback={<b>{d.number}</b>}><Link to={`/warehouse/pick-batches/${d.pickBatchPublicId}`}><b>{d.number}</b></Link></Can> : <b>{d.number}</b>), exportValue: (d) => d.number ?? '', sortValue: (d) => d.number ?? '', card: 'title' },
      {
        id: 'status',
        header: t('sales.col.status'),
        cell: (d) => <Chip tone={d.status === 'PACKED' ? 'deliv' : d.status === 'CANCELLED' ? 'neutral' : 'warn'}>{t(`sales.dispatches.statuses.${d.status}`)}</Chip>,
        exportValue: (d) => t(`sales.dispatches.statuses.${d.status}`),
        sortValue: (d) => d.status ?? '',
      },
      { id: 'qty', header: t('sales.dispatches.quantity'), cell: (d) => f.number(d.quantity ?? 0), sortValue: (d) => d.quantity ?? 0, align: 'end' },
      { id: 'when', header: t('sales.dispatches.when'), cell: (d) => f.dateTime(d.collectedAtUtc), exportValue: (d) => d.collectedAtUtc ?? '', sortValue: (d) => d.collectedAtUtc ?? '' },
      {
        id: 'delivery',
        header: t('sales.dispatches.delivery'),
        // Lote 227 (P7): despachado por la compañía enlazada no hay orden de transporte aquí; se muestra la de allá
        cell: (d) => (d.linkedDelivery ? <LinkedDeliveryInfo delivery={d.linkedDelivery} /> : (d.transportOrderNumber ?? '—')),
        exportValue: (d) => d.linkedDelivery?.providerOrderNumber ?? d.transportOrderNumber ?? '',
        sortValue: (d) => d.linkedDelivery?.providerOrderNumber ?? d.transportOrderNumber ?? '',
      },
    ],
    [t, f],
  )

  const canChangeLine = (l: SalesOrderLineDto) => open && !l.isClosed && !l.isRemoved && (l.qtyShipped ?? 0) === 0
  return (
    <Modal
      open
      size={discounted ? 'xl' : 'lg'}   // con descuento la tabla lleva dos columnas más
      title={t('sales.view.title', { number: order.number ?? '' })}
      onClose={onClose}
      footer={
        <>
          {canDispatch && (
            <Can perm="warehouse.pick">
              <button type="button" className="btn flow" onClick={() => setDispatching(true)}>{t('sales.dispatch.button')}</button>
            </Can>
          )}
          {canModify && (
            <Can perm="sales.modify">
              <button type="button" className="btn" onClick={() => signFirst(() => setModifying(true))}>{t('salesChanges.modify')}</button>
            </Can>
          )}
          {editable && open && !anyShipped && (
            <Can perm="sales.cancel">
              <button type="button" className="btn danger" onClick={() => signFirst(() => setCancelling(true))}>{t('sales.cancelOrder')}</button>
            </Can>
          )}
          {anyShipped && onReturn && (
            <Can perm="sales.return">
              <button type="button" className="btn" onClick={() => onReturn(order.publicId!)}>{t('salesReturns.fromOrder')}</button>
            </Can>
          )}
          <button type="button" className="btn flow" onClick={onClose}>{t('sales.close')}</button>
        </>
      }
    >
      <div className="pb sales-form">
        <OtherSellerNotice order={order} />
        <p>
          <Chip color={order.statusColor ?? undefined}>{order.statusLabel}</Chip>{' '}
          {order.hasBackorder && <Chip tone="warn">{t('sales.withBackorder')}</Chip>}
          {order.hasPendingConfirm && <> <Chip tone="warn" title={t('salesPending.badgeHelp')}>{t('salesPending.badge')}</Chip></>}
          {terms?.clientIsProspect && <> <Chip tone="warn">{t('sales.badge.newClient')}</Chip></>}
          {terms && (
            <OrderBadges
              info={{ isUrgent: terms.isUrgent, deliveryMode: terms.deliveryModeSet ? terms.deliveryMode : null, paymentChanged: terms.paymentChanged, paymentLoosened: terms.paymentLoosened, paymentChangeNote: terms.paymentChangeNote, isConsignment: terms.isConsignment, awaitingClientApproval: terms.awaitingClientApproval, isAddition: Boolean(order.parentPublicId), hasPendingChange: Boolean(order.pendingChangePublicId), awaitingAuthorization: order.awaitingAuthorization, awaitingPaymentTermAuthorization: order.awaitingPaymentTermAuthorization }}
            />
          )}
        </p>
        {terms?.awaitingClientApproval && <p className="note" role="status">{t('sales.badge.awaitingHelp')}</p>}
        {/* Lote 258: autorización por facturas vencidas (pendiente con «Retirar solicitud» y la cuenta atrás; rechazada con el motivo…) */}
        <OrderAuthorizationBanner order={order} />
        {/* 2026-12-15: el cambio de término de pago (pendiente: la orden sigue su curso, pero no se despacha ni se factura) */}
        <PaymentTermBanner order={order} />
        {order.pendingChangePublicId && <PendingApprovalBanner orderPublicId={order.publicId!} changePublicId={order.pendingChangePublicId} readOnly={!editable} />}
        <dl className="sales-facts">
          <div><dt>{t('sales.client')}</dt><dd>{order.clientName}</dd></div>
          <div><dt>{t('sales.warehouse')}</dt><dd>{order.warehouseName}</dd></div>
          {order.parentPublicId && (
            <div>
              <dt>{t('salesChanges.parent')}</dt>
              <dd>{onOpenOrder ? <button type="button" className="linklike" onClick={() => onOpenOrder(order.parentPublicId!)}>{order.parentNumber}</button> : order.parentNumber}</dd>
            </div>
          )}
          {(order.salesRouteName || order.sellerName) && <div className="so-seller-fact"><dt>{t('sales.seller.route')} · {t('sales.seller.label')}</dt><dd>{[order.salesRouteName, order.sellerName].filter(Boolean).join(' · ')}</dd></div>}
          <div><dt>{t('sales.requestedDate')}</dt><dd>{f.date(order.requestedDate)}{order.requestedByName ? ` · ${order.requestedByName}` : ''}</dd></div>
          <div><dt>{t('sales.requiredDate')}</dt><dd>{order.requiredDate ? f.date(order.requiredDate) : '—'}</dd></div>
          {/* Lote 263: a qué zona va (nivel con su corte, «Forzada por el cliente») y qué día sale («Sale hoy» / «Sale {fecha}», «Entró después del corte») */}
          <div className="szn-fact"><dt>{t('salesZone.fact.zone')}</dt><dd><DispatchZoneBadges info={order} detail /></dd></div>
          {order.dispatchDate && <div className="szn-fact-day"><dt>{t('salesZone.fact.day')}</dt><dd>{f.dateLong(order.dispatchDate, { weekday: 'long', day: 'numeric', month: 'long' })}</dd></div>}
          {/* Lote 261: cómo se confirmó el envío del pedido (contraseña, huella en la app o la verificación de la sesión) */}
          {submittedWith && <div className="so-submitted-fact"><dt>{t('sales.extra.submitted.label')}</dt><dd>{t(`sales.extra.submitted.${submittedWith}`)}</dd></div>}
          {order.notes && <div><dt>{t('sales.notes')}</dt><dd>{order.notes}</dd></div>}
          {terms?.paymentMethodLabel && <div><dt>{t('sales.extra.payment')}</dt><dd>{[terms.paymentMethodLabel, terms.paymentTermLabel].filter(Boolean).join(' · ')}</dd></div>}
          {/* Lote 260: el motivo de la forma de pago más flexible que la del cliente (lo escribió quien tiene sales.payment.loosen) */}
          {terms?.paymentLoosened && terms.paymentChangeNote && <div className="pyc-fact"><dt>{t('salesPayment.reasonFact')}</dt><dd>{terms.paymentChangeNote}</dd></div>}
          {/* 2026-12-15 (requerimiento 11): por qué medio se recibió el pedido */}
          {terms?.orderMedium && <div className="so-medium-fact"><dt>{t('sales.extra.orderMedium')}</dt><dd>{(ORDER_MEDIUMS as readonly string[]).includes(terms.orderMedium) ? t(`sales.orderMedium.${terms.orderMedium}`) : terms.orderMediumLabel ?? terms.orderMedium}</dd></div>}
          {terms?.deliveryModeSet && <div><dt>{t('sales.extra.delivery')}</dt><dd>{t(terms.deliveryMode === 'PICKUP' ? 'sales.badge.pickup' : 'sales.badge.delivery')}</dd></div>}
          {(terms?.authorizedByName || terms?.clientRequiresSignature) && (
            <div>
              <dt>{t('sales.extra.authorizedBy')}</dt>
              <dd>
                {terms?.authorizedByName ?? '—'}
                {terms?.clientRequiresSignature && !terms.signatureFilePublicId && <> <Chip tone="warn">{t('sales.sign.pending')}</Chip></>}
                {terms?.signatureFilePublicId && <SignatureView filePublicId={terms.signatureFilePublicId} />}
              </dd>
            </div>
          )}
        </dl>
        <DataTable
          label={t('sales.lines')}
          dense={discounted}
          columns={columns}
          rows={order.lines ?? []}
          rowKey={(l) => String(l.id)}
          empty={t('sales.noLines')}
          rowActions={[
            { key: 'qty', label: t('salesChanges.rowAction'), onClick: () => signFirst(() => setModifying(true)), perm: 'sales.modify', visible: (l) => editable && canChangeLine(l) },
            {
              key: 'fulfill',
              label: t('sales.fulfill'),
              onClick: (l) => void run(fulfillLine.mutateAsync({ id: order.publicId!, lineId: l.id! }), t('sales.fulfilled', { sku: l.sku ?? '' })),
              perm: 'sales.backorder',
              visible: (l) => open && !l.isClosed && (l.qtyBackordered ?? 0) > 0,
            },
            {
              key: 'close',
              label: t('sales.closeLine'),
              onClick: (l) => void run(closeLine.mutateAsync({ id: order.publicId!, lineId: l.id! }), t('sales.lineClosed', { sku: l.sku ?? '' })),
              perm: 'sales.backorder',
              visible: (l) => open && !l.isClosed && (l.qtyBackordered ?? 0) > 0,
            },
          ]}
        />
        <KitComponentsSection lines={order.lines ?? []} />
        <p className="sales-totals" role="status">
          {(order.discountAmount ?? 0) > 0 && (
            <span className="pkd-totals">{t('packDiscount.totals', { amount: f.money((order.subtotal ?? 0) + (order.discountAmount ?? 0)), discount: f.money(order.discountAmount ?? 0) })}</span>
          )}
          {t('sales.totals', { subtotal: f.money(order.subtotal ?? 0), tax: f.money(order.taxAmount ?? 0), total: f.money(order.total ?? 0) })}
          {order.hasPendingConfirm && <span className="help"> · {t('salesPending.totalsNote', { amount: f.money(order.pendingConfirmAmount ?? 0) })}</span>}
        </p>
        <PendingConfirmSection order={order} readOnly={!editable} />
        <ShippingLine terms={terms} />
        {(order.dispatches ?? []).length > 0 && (
          <DataTable
            label={t('sales.dispatches.title')}
            columns={dispatchColumns}
            rows={order.dispatches ?? []}
            rowKey={(d) => d.pickBatchPublicId ?? ''}
            empty={t('sales.dispatches.empty')}
            rowActions={[
              { key: 'deliver', label: t('sales.dispatches.deliver'), perm: 'warehouse.pick', visible: (d) => d.status === 'COLLECTED', onClick: (d) => setDelivering({ publicId: d.pickBatchPublicId!, number: d.number ?? '' }) },
            ]}
          />
        )}
        {(order.additions ?? []).length > 0 && (
          <section aria-label={t('salesChanges.additions.title')}>
            <h4>{t('salesChanges.additions.title')}</h4>
            <ul className="soc-adds">
              {(order.additions ?? []).map((a) => (
                <li key={a.publicId}>
                  {onOpenOrder ? <button type="button" className="linklike" onClick={() => onOpenOrder(a.publicId!)}>{a.number}</button> : <b>{a.number}</b>}
                  <Chip>{a.statusLabel}</Chip>
                  <span className="help">{f.money(a.total ?? 0)}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
        {(order.changeCount ?? 0) > 0 && (
          <section aria-label={t('salesChanges.history.title')}>
            <h4>{t('salesChanges.history.title')}</h4>
            <ChangeHistoryPanel orderPublicId={order.publicId!} />
          </section>
        )}
        {(anyShipped || modifiable || (order.additions ?? []).length > 0) && <OrderInvoicesSection orderPublicId={order.publicId!} />}
        {canModify && (
          <Can perm="sales.modify">
            <p><button type="button" className="btn sm" onClick={() => signFirst(() => setAdding(true))}>{t('salesChanges.addition.button')}</button></p>
          </Can>
        )}
      </div>
      {modifying && <ModifyOrderModal order={order} onClose={() => setModifying(false)} onAddition={() => (setModifying(false), setAdding(true))} />}
      {adding && <AdditionModal order={order} onClose={() => setAdding(false)} />}
      {dispatching && (
        <DispatchModal
          order={order}
          onClose={() => setDispatching(false)}
          onDone={(r) => {
            setDispatching(false)
            toast.success(t('sales.dispatch.done', { number: r.pickBatchNumber ?? '' }))
            setNext(r)
          }}
        />
      )}
      {next && (
        <NextDialog
          result={next}
          onPickup={() => setNext(null)}
          onLater={() => setNext(null)}
          onDelivery={() => {
            setDelivering({ publicId: next.pickBatchPublicId!, number: next.pickBatchNumber ?? '' })
            setNext(null)
          }}
        />
      )}
      {delivering && (
        <PackModal
          batch={{ publicId: delivering.publicId, number: delivering.number, clientName: null, rowVersion: null }}
          forSalesOrder={{ orderPublicId: order.publicId!, clientPublicId: order.clientPublicId!, consigneePublicId: order.consigneePublicId }}
          onClose={() => setDelivering(null)}
        />
      )}
      <ConfirmDialog
        open={cancelling}
        title={t('sales.cancelTitle', { number: order.number ?? '' })}
        message={t('sales.cancelRequestedBody')}
        confirmLabel={t('sales.cancelOrder')}
        tone="danger"
        onConfirm={async () => {
          await cancel.mutateAsync({ id: order.publicId! })
          toast.success(t('sales.cancelled', { number: order.number ?? '' }))
          setCancelling(false)
          onClose()
        }}
        onClose={() => setCancelling(false)}
      />
    </Modal>
  )
}

// ---------------------------------------------------------------- punto de entrada

/** `publicId` null = orden nueva. */
export function OrderModal({ publicId, onClose, onReturn, onOpenOrder }: { publicId: string | null; onClose: () => void; onReturn?: (orderPublicId: string) => void; onOpenOrder?: (publicId: string) => void }) {
  const t = useT()
  const order = useSalesOrder(publicId)
  const canCreate = useCan('sales.create')
  if (publicId === null) return <DraftEditor order={null} onClose={onClose} onOpenOrder={onOpenOrder} />
  if (order.isPending || order.isError) {
    return (
      <Modal open size="lg" title={t('sales.loading')} onClose={onClose} footer={<button type="button" className="btn" onClick={onClose}>{t('sales.close')}</button>}>
        <div className="pb">{order.isError ? <p className="ferr" role="alert">{applyProblemDetails(order.error).title}</p> : <Spinner block />}</div>
      </Modal>
    )
  }
  // `key` solo por orden: al cambiar de estatus (despachar, cancelar) la ventana NO se reinicia (conserva el diálogo «¿qué sigue?» y la entrega)
  // Lote 258: un borrador que espera autorización por vencido no se edita: se ve en solo lectura con «Retirar solicitud»
  // 2026-12-30: ni el de otro vendedor si esta persona no puede editarlo
  return order.data.status === 'DRAFT' && canCreate && !order.data.awaitingAuthorization && editAccess(order.data) !== 'BLOCKED' ? (
    <DraftEditor key={`${order.data.publicId}-edit`} order={order.data} onClose={onClose} onOpenOrder={onOpenOrder} />
  ) : (
    <OrderView key={`${order.data.publicId}-view`} order={order.data} onClose={onClose} onReturn={onReturn} onOpenOrder={onOpenOrder} />
  )
}
