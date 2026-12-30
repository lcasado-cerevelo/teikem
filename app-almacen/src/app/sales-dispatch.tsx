import { useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'

import { useFormat } from '../kernel/format/useFormat'
import { useActiveWarehouse } from '../kernel/warehouse/activeWarehouse'
import { resolveBinLocalFirst } from '../kernel/warehouse/binLookup'
import { useT } from '../kernel/i18n/useT'
import { downloadSalesOrdersIfAllowed } from '../kernel/sync/download'
import { flushNow } from '../kernel/sync/engine'
import { discardRow, outboxResult } from '../kernel/sync/outbox'
import { BigButton } from '../kernel/ui/BigButton'
import { KeyboardInput } from '../kernel/ui/KeyboardInput'
import { KeyboardScreen } from '../kernel/ui/KeyboardScreen'
import { ScanField } from '../kernel/ui/ScanField'
import { vibrateError, vibrateOk } from '../kernel/ui/feedback'
import { colors, fontSize, radius, spacing } from '../kernel/ui/theme'
import { findSalesOrderByNumber, getSalesOrderLines, listSalesOrders, queueSalesDispatch, serialProductIds, type LocalSalesOrder } from '../features/salesDispatch/localSales'
import { OrderBoard } from '../features/salesDispatch/OrderBoard'
import { useOrderMode } from '../features/salesDispatch/useOrderMode'
import {
  addConfirmation,
  allConfirmed,
  applyAllDispatched,
  checkConfirmQty,
  findItemForProduct,
  itemRows,
  orderProgress,
  pendingQty,
  planAllDispatched,
  undoItem,
} from '../features/salesDispatch/orderItems'
import { dispatchScope } from '../features/dispatch/dispatchScope'
import { useMyPermissions } from '../kernel/auth/permissions'
import { useSession } from '../kernel/auth/useSession'
import { takeDispatchIfFree } from '../features/dispatch/dispatchTake'
import { DispatchPackHint } from '../features/dispatch/DispatchPackHint'
import { PendingProducts } from '../features/salesDispatch/PendingProducts'
import { findProductByCode } from '../kernel/warehouse/productLookup'
import {
  buildTasks,
  checkPickQty,
  kitSummaries,
  dispatchBatchNumber,
  nextTask,
  pendingTasks,
  taskForProduct,
  parseQty,
  totalPicked,
  type SalesPick,
  type SalesTask,
} from '../features/salesDispatch/salesDispatchLogic'

type Step = 'list' | 'pick' | 'finish' | 'pieces' | 'sending'

/** Despachar contra una orden de venta (Lote 65, P4 S2): la lista de órdenes con algo reservado, el escaneo del número de la orden y el despacho GUIADO por lo que el
 *  sistema reservó (posición → cantidad). Al terminar: Retiro, Entrega (con bultos; solo si la orden tiene consignatario) o Dejar para después. El despacho va por la cola de
 *  salida (sirve sin señal) y el servidor lo valida al sincronizar: la existencia de la posición y que no se despache más de lo reservado. */
export default function SalesDispatchScreen() {
  const { t } = useT()
  const f = useFormat()
  const router = useRouter()
  const warehousePublicId = useActiveWarehouse().publicId
  // Lote 195: «Mis tareas» abre la orden asignada con ?order=OV-##### (una sola vez; como si se hubiera escaneado)
  const { order: orderParam } = useLocalSearchParams<{ order?: string }>()
  const orderOpened = useRef(false)
  // Lote 193: las órdenes de venta no se asignan; sin warehouse.pick.any no se ofrecen
  const permissions = useMyPermissions()
  const { session } = useSession()
  const scope = useMemo(() => dispatchScope(permissions, session?.userId), [permissions, session?.userId])
  const [step, setStep] = useState<Step>('list')
  const [tick, setTick] = useState(0)
  const [order, setOrder] = useState<LocalSalesOrder | null>(null)
  const [picks, setPicks] = useState<SalesPick[]>([])
  const [skipped, setSkipped] = useState<Set<string>>(new Set())
  const [qtyText, setQtyText] = useState('')
  const [activeKey, setActiveKey] = useState<string | null>(null)   // Lote 198: la tarea del producto aceptado (posición y cantidad en curso)
  const [binChosen, setBinChosen] = useState<{ id: number; code: string } | null>(null)
  const [productError, setProductError] = useState<string | null>(null)
  const [pieces, setPieces] = useState('1')
  const [scanError, setScanError] = useState<string | null>(null)
  const [binError, setBinError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const lock = useRef(false)
  // Lote 265: despacho POR ORDEN — el listado «Hoy» / «Más tarde» y la vista «ítems de la orden» (escanear, tocar o «Todo despachado»); en BATCH, todo como siempre
  const orderMode = useOrderMode()
  const [confirmAll, setConfirmAll] = useState(false)
  const [otherBin, setOtherBin] = useState(false)

  // tick fuerza releer la copia local tras volver de enviar.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const orders = useMemo(() => (warehousePublicId ? listSalesOrders(warehousePublicId, scope) : []), [warehousePublicId, tick, scope])
  const lines = useMemo(() => (order ? getSalesOrderLines(order.id) : []), [order])
  const tasks = useMemo(() => buildTasks(lines), [lines])
  const active = activeKey ? tasks.find((x) => x.key === activeKey) ?? null : null
  const doneAll = step === 'pick' && order !== null && nextTask(tasks, picks, skipped) === null
  const serials = useMemo(() => serialProductIds(tasks.map((x) => x.productPublicId)), [tasks])
  const plan = useMemo(() => planAllDispatched(tasks, picks, serials), [tasks, picks, serials])

  useEffect(() => {
    if (orderOpened.current || !orderParam || !warehousePublicId) return
    orderOpened.current = true
    scanOrder(orderParam)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderParam, warehousePublicId])

  if (!warehousePublicId) {
    return (
      <View style={styles.fill}>
        <Text style={styles.error}>{t('errors.generic')}</Text>
      </View>
    )
  }

  function open(o: LocalSalesOrder) {
    if (orderMode && o.awaitingClientApproval) {
      setScanError(t('orderBoard.awaitingOne', { number: o.number }))
      vibrateError()
      return
    }
    setConfirmAll(false)
    setOtherBin(false)
    setActiveKey(null)
    setBinChosen(null)
    setProductError(null)
    setOrder(o)
    setPicks([])
    setSkipped(new Set())
    setBinError(null)
    setScanError(null)
    setNotice(null)
    setStep('pick')
    const first = nextTask(buildTasks(getSalesOrderLines(o.id)), [], new Set())
    setQtyText(first ? String(first.qty) : '')
    vibrateOk()
  }

  function scanOrder(code: string) {
    const found = findSalesOrderByNumber(warehousePublicId!, code, scope)
    if (!found || found.reserved <= 0) {
      setScanError(t('salesDispatch.orderNotFound'))
      vibrateError()
      return
    }
    open(found)
  }

  function backToList() {
    setOrder(null)
    setPicks([])
    setActiveKey(null)
    setConfirmAll(false)
    setStep('list')
  }

  function advance(nextPicks: SalesPick[], nextSkipped: Set<string>) {
    setActiveKey(null)
    setBinChosen(null)
    setPicks(nextPicks)
    setSkipped(nextSkipped)
    setQtyText('')
    setBinError(null)
    setProductError(null)
  }

  /** Lote 198: el producto escaneado o escrito; toma la primera línea pendiente de la orden (un kit: sus piezas, en orden). */
  function scanProduct(code: string) {
    const found = findProductByCode(code)
    const task = taskForProduct(tasks, picks, skipped, found?.publicId ?? null, code)
    if (!task) {
      setProductError(t('salesDispatch.productNotPending'))
      vibrateError()
      return
    }
    setProductError(null)
    setBinError(null)
    setBinChosen(null)
    setQtyText(String(task.qty))
    setActiveKey(task.key)
    vibrateOk()
  }

  /** Lee la posición de la tarea actual: la reservada o cualquier otra (la reserva se mueve ahí si tiene existencia; el servidor lo valida). Sigue la cantidad. */
  async function scanBin(task: SalesTask, code: string): Promise<boolean> {
    const bin = await resolveBinLocalFirst(warehousePublicId!, code).catch(() => null)
    if (!bin) {
      setBinError(t('salesDispatch.binNotFound'))
      vibrateError()
      return false
    }
    setBinError(null)
    setBinChosen({ id: bin.id, code: bin.code })
    setNotice(bin.id !== task.binId ? t('salesDispatch.binMoves', { bin: bin.code }) : null)
    vibrateOk()
    return true
  }

  function acceptQty(task: SalesTask) {
    if (!binChosen) return
    const block = checkPickQty(task, qtyText)
    if (block) {
      setBinError(t(block === 'qtyInvalid' ? 'salesDispatch.qtyInvalid' : 'salesDispatch.qtyTooMuch', { qty: f.qty(task.qty) }))
      vibrateError()
      return
    }
    // 2026-10-22 (Luis): la orden sin dueño se asigna a esta persona cuando CONFIRMA la cantidad de una línea
    if (order) void takeDispatchIfFree({ id: order.id, publicId: order.publicId, kind: 'SALES_ORDER', assignedToUserId: order.assignedToUserId }, session?.userId ?? null)
    advance([...picks, { taskKey: task.key, binId: binChosen.id, binCode: binChosen.code, qty: parseQty(qtyText) ?? 0 }], skipped)
    vibrateOk()
  }

  function undo(key: string) {
    const nextPicks = picks.filter((p) => p.taskKey !== key)
    const nextSkipped = new Set([...skipped].filter((k) => k !== key))
    advance(nextPicks, nextSkipped)
  }

  // ---------------------------------------------------------------- Lote 265: ítems de la orden (modo ORDER)

  /** Abre la confirmación de un ítem: sugiere lo pendiente y la posición reservada. */
  function openItem(task: SalesTask) {
    setActiveKey(task.key)
    setQtyText(String(pendingQty(task, picks)))
    setBinChosen({ id: task.binId, code: task.binCode })
    setOtherBin(false)
    setProductError(null)
    setBinError(null)
    setNotice(null)
  }

  /** El producto escaneado o escrito: el ítem pendiente de ese producto; si no es de la orden o ya está completo, un error claro (sin sumar nada). */
  function scanItem(code: string) {
    const found = findProductByCode(code)
    const r = findItemForProduct(tasks, picks, found?.publicId ?? null, code)
    if ('error' in r) {
      setProductError(r.error === 'complete' ? t('orderItems.complete', { sku: r.sku ?? code }) : t('orderItems.notInOrder', { code }))
      vibrateError()
      return
    }
    openItem(r.task)
    vibrateOk()
  }

  function confirmItem(task: SalesTask) {
    const bin = binChosen ?? { id: task.binId, code: task.binCode }
    const block = checkConfirmQty(task, picks, qtyText)
    if (block) {
      setBinError(t(block === 'qtyInvalid' ? 'salesDispatch.qtyInvalid' : 'orderItems.qtyTooMuch', { qty: f.qty(pendingQty(task, picks)) }))
      vibrateError()
      return
    }
    const qty = parseQty(qtyText) ?? 0
    if (order) void takeDispatchIfFree({ id: order.id, publicId: order.publicId, kind: 'SALES_ORDER', assignedToUserId: order.assignedToUserId }, session?.userId ?? null)
    setPicks(addConfirmation(picks, task, bin, qty))
    setActiveKey(null)
    setBinChosen(null)
    setOtherBin(false)
    setBinError(null)
    setNotice(t('orderItems.confirmed', { qty: f.qty(qty), sku: task.sku }))
    vibrateOk()
  }

  function undoConfirmed(task: SalesTask) {
    setPicks(undoItem(picks, task.key))
    setActiveKey(null)
    setBinChosen(null)
    setOtherBin(false)
    setNotice(null)
  }

  /** «Todo despachado» (ya confirmado por el operario): todo lo pendiente con lo reservado, menos lo de serie y los kits que no cierran. */
  function applyAll() {
    if (plan.items === 0) return
    if (order) void takeDispatchIfFree({ id: order.id, publicId: order.publicId, kind: 'SALES_ORDER', assignedToUserId: order.assignedToUserId }, session?.userId ?? null)
    setPicks(applyAllDispatched(tasks, picks, plan))
    setConfirmAll(false)
    setProductError(null)
    setNotice(t('orderItems.allApplied', { n: plan.items }))
    vibrateOk()
  }

  async function send(withDelivery: boolean) {
    if (!order || lock.current) return
    const incomplete = kitSummaries(tasks, picks).find((k) => k.hasPicks && k.kits === 0)
    if (incomplete) {
      setScanError(t('salesDispatch.kitIncomplete', { kit: incomplete.kitSku }))
      vibrateError()
      return
    }
    const n = Math.max(1, Math.round(Number(pieces) || 1))
    lock.current = true
    setStep('sending')
    let id = 0
    try {
      id = queueSalesDispatch(order, tasks, picks, withDelivery ? { packages: n } : null)
    } catch {
      lock.current = false
      setStep('finish')
      setScanError(t('errors.generic'))
      vibrateError()
      return
    }
    const result = await flushNow(id)
    lock.current = false
    if (result.status === 'rejected') {
      // el servidor ya deshizo los saldos (runOutbox); la fila no queda en Sincronización: se muestra el mensaje exacto y se baja la orden como está
      discardRow(id)
      void downloadSalesOrdersIfAllowed(warehousePublicId!).catch(() => undefined)
      setOrder(null)
      setPicks([])
      setStep('list')
      setScanError(result.error || t('errors.generic'))
      setNotice(null)
      setTick((x) => x + 1)
      vibrateError()
      return
    }
    const number = result.status === 'sent' ? dispatchBatchNumber(outboxResult(id)) : null
    setNotice(result.status === 'sent' ? (number ? t('salesDispatch.sent', { number }) : t('salesDispatch.sentNoNumber')) : t('salesDispatch.queued'))
    setScanError(null)
    setOrder(null)
    setPicks([])
    setStep('list')
    setTick((x) => x + 1)
    vibrateOk()
  }

  if (step === 'sending') {
    return (
      <KeyboardScreen contentContainerStyle={styles.fill}>
        <Text style={styles.title}>{t('salesDispatch.title')}</Text>
        <ActivityIndicator color={colors.brand} />
        <Text style={styles.help}>{t('salesDispatch.sending')}</Text>
      </KeyboardScreen>
    )
  }

  if ((step === 'list' || !order) && orderMode) {
    return (
      <KeyboardScreen contentContainerStyle={styles.fill}>
        <Text style={styles.title}>{t('orderBoard.title')}</Text>
        <OrderBoard warehousePublicId={warehousePublicId} scope={scope} myId={session?.userId ?? null} tick={tick} notice={notice} error={scanError} onOpen={open} />
        <View style={styles.bottom}>
          <BigButton label={t('common.back')} variant="danger" onPress={() => router.replace('/home')} />
        </View>
      </KeyboardScreen>
    )
  }

  if (step === 'list' || !order) {
    return (
      <KeyboardScreen contentContainerStyle={styles.fill}>
        <Text style={styles.title}>{t('salesDispatch.title')}</Text>
        <ScanField label={t('salesDispatch.scanOrder')} help={t('salesDispatch.scanOrderHelp')} error={scanError} notice={notice} onSubmit={scanOrder} testID="sales-scan-order" />
        {orders.length === 0 ? <Text style={styles.help}>{t('salesDispatch.noOrders')}</Text> : null}
        {orders.map((o) => (
          <Pressable
            key={o.id}
            accessibilityRole="button"
            accessibilityLabel={t('salesDispatch.openOrder', { number: o.number })}
            onPress={() => open(o)}
            style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
            testID={`sales-order-${o.number}`}
          >
            <Text style={styles.cardTitle}>{o.number}</Text>
            <Text style={styles.help}>{[o.clientName, o.consigneeName].filter(Boolean).join(' · ')}</Text>
            <Text style={styles.help}>
              {t('salesDispatch.toDispatch', { qty: f.qty(o.reserved) })}
              {o.requiredDate ? ' · ' + t('salesDispatch.required', { date: f.date(o.requiredDate) }) : ''}
            </Text>
          </Pressable>
        ))}
        <View style={styles.bottom}>
          <BigButton label={t('common.back')} variant="danger" onPress={() => router.replace('/home')} />
        </View>
      </KeyboardScreen>
    )
  }

  if (step === 'finish' || step === 'pieces') {
    const total = totalPicked(picks)
    return (
      <KeyboardScreen contentContainerStyle={styles.fill}>
        <Text style={styles.title}>{t('salesDispatch.finishTitle', { number: order.number })}</Text>
        <Text style={styles.label}>{t('salesDispatch.finishSummary', { lines: picks.length, qty: f.qty(total) })}</Text>
        {kitSummaries(tasks, picks).filter((k) => k.hasPicks).map((k) => (
          <Text key={k.lineId} style={styles.help}>
            {t('salesDispatch.kitSummary', { kit: k.kitSku, kits: k.kits })}
          </Text>
        ))}
        {scanError ? <Text style={styles.error}>{scanError}</Text> : null}
        {orderMode ? (
          // Lote 265: por orden no hay «Retiro» ni «Entrega»: se envía lo confirmado; con faltantes, lo que falta queda reservado para después
          <>
            {allConfirmed(tasks, picks) ? (
              <>
                <Text style={styles.okText}>{t('orderItems.finishAll')}</Text>
                <BigButton label={t('orderItems.send')} onPress={() => void send(false)} testID="sales-send" />
              </>
            ) : (
              <>
                <Text style={styles.help}>{t('orderItems.finishMissing', { n: itemRows(tasks, picks).filter((r) => r.state !== 'done').length })}</Text>
                <BigButton label={t('salesDispatch.later')} onPress={() => void send(false)} testID="sales-later" />
              </>
            )}
            <BigButton label={t('common.back')} variant="secondary" onPress={() => setStep('pick')} />
          </>
        ) : step === 'finish' ? (
          <>
            <Text style={styles.help}>{t('salesDispatch.nextHelp')}</Text>
            <BigButton label={t('salesDispatch.pickup')} onPress={() => void send(false)} testID="sales-pickup" />
            {order.consigneeName ? <BigButton label={t('salesDispatch.deliver')} variant="secondary" onPress={() => setStep('pieces')} testID="sales-deliver" /> : null}
            <BigButton label={t('salesDispatch.later')} variant="secondary" onPress={() => void send(false)} testID="sales-later" />
            <Text style={styles.help}>{t('salesDispatch.laterHelp')}</Text>
            <BigButton label={t('common.back')} variant="secondary" onPress={() => setStep('pick')} />
          </>
        ) : (
          <>
            <Text style={styles.help}>{t('salesDispatch.deliverTo', { name: order.consigneeName ?? '' })}</Text>
            <View style={styles.field}>
              <Text style={styles.label}>{t('dispatch.piecesLabel')}</Text>
              <KeyboardInput value={pieces} onChangeText={setPieces} keyboardType="number-pad" style={styles.input} accessibilityLabel={t('dispatch.piecesLabel')} testID="sales-pieces" />
            </View>
            <BigButton label={t('salesDispatch.deliverConfirm')} onPress={() => void send(true)} testID="sales-deliver-confirm" />
            <BigButton label={t('common.back')} variant="secondary" onPress={() => setStep('finish')} />
          </>
        )}
      </KeyboardScreen>
    )
  }

  if (orderMode) {
    const rows = itemRows(tasks, picks)
    const progress = orderProgress(tasks, picks)
    const done = allConfirmed(tasks, picks)
    const current = active ? rows.find((r) => r.task.key === active.key) ?? null : null
    return (
      <KeyboardScreen contentContainerStyle={styles.fill}>
        <View style={styles.headRow}>
          <Text style={styles.title}>{order.number}</Text>
          {order.isUrgent ? <Text style={styles.urgent}>{t('orderBoard.urgent')}</Text> : null}
        </View>
        <Text style={styles.help}>{[order.clientName, order.consigneeName].filter(Boolean).join(' · ')}</Text>
        <Text style={styles.label} testID="order-progress">
          {t('orderItems.progress', { done: progress.doneItems, items: progress.items, confirmed: f.qty(progress.confirmed), total: f.qty(progress.total) })}
        </Text>
        {notice ? <Text style={styles.okText}>{notice}</Text> : null}

        {current ? (
          <View style={styles.current} testID="sales-confirm">
            <Text style={styles.label}>
              {current.task.sku} · {current.task.productName}
            </Text>
            {current.task.kitSku ? <Text style={styles.help}>{t('salesDispatch.kitPart', { kit: current.task.kitSku, per: f.qty(current.task.perKit ?? 1) })}</Text> : null}
            {current.task.lotNumber ? <Text style={styles.help}>{t('dispatch.lotNumber', { lot: current.task.lotNumber })}</Text> : null}
            <Text style={styles.help}>{t('orderItems.from', { bin: (binChosen ?? { code: current.task.binCode }).code })}</Text>
            {current.confirmed > 0 ? <Text style={styles.help}>{t('orderItems.alreadyConfirmed', { qty: f.qty(current.confirmed) })}</Text> : null}
            {current.pending > 0 ? (
              <>
                <Text style={styles.label}>{t('orderItems.qtySuggested', { qty: f.qty(current.pending) })}</Text>
                <KeyboardInput
                  value={qtyText}
                  onChangeText={(v) => {
                    setBinError(null)
                    setQtyText(v)
                  }}
                  keyboardType="decimal-pad"
                  style={styles.input}
                  accessibilityLabel={t('dispatch.qtyLabel')}
                  testID="sales-qty"
                />
                <DispatchPackHint productPublicId={current.task.productPublicId} sku={current.task.sku} qtyText={qtyText} testID="sales-pack-hint" />
                {binError ? <Text style={styles.error}>{binError}</Text> : null}
                <BigButton label={t('orderItems.confirm')} onPress={() => confirmItem(current.task)} testID="sales-qty-accept" />
                {otherBin ? (
                  <ScanField
                    label={t('salesDispatch.scanBin')}
                    help={t('salesDispatch.scanBinHelp', { bin: current.task.binCode })}
                    autoFocus={false}
                    onSubmit={(code) => {
                      void scanBin(current.task, code).then((ok) => {
                        if (ok) setOtherBin(false)
                      })
                    }}
                    pick="bin"
                    testID="sales-scan-bin"
                  />
                ) : (
                  <BigButton label={t('orderItems.otherBin')} variant="secondary" onPress={() => setOtherBin(true)} testID="sales-other-bin" />
                )}
              </>
            ) : null}
            {current.confirmed > 0 ? <BigButton label={t('orderItems.undoItem')} variant="secondary" onPress={() => undoConfirmed(current.task)} testID="sales-undo-item" /> : null}
            <BigButton
              label={t('common.back')}
              variant="secondary"
              onPress={() => {
                setActiveKey(null)
                setBinChosen(null)
                setOtherBin(false)
              }}
              testID="sales-back-items"
            />
          </View>
        ) : confirmAll ? (
          <View style={styles.current} testID="sales-confirm-all">
            <Text style={styles.label}>{t('orderItems.allConfirmTitle', { n: plan.items })}</Text>
            <Text style={styles.help}>{t('orderItems.allConfirmHelp')}</Text>
            {plan.serial > 0 ? <Text style={styles.help}>{t('orderItems.allSkipSerial', { n: plan.serial })}</Text> : null}
            {plan.kits.length > 0 ? <Text style={styles.help}>{t('orderItems.allSkipKits', { kits: plan.kits.join(', ') })}</Text> : null}
            <BigButton label={t('orderItems.allConfirmYes')} onPress={applyAll} testID="sales-all-yes" />
            <BigButton label={t('common.back')} variant="secondary" onPress={() => setConfirmAll(false)} testID="sales-all-no" />
          </View>
        ) : (
          <>
            {done ? (
              <Text style={styles.okText}>{t('orderItems.allDone')}</Text>
            ) : (
              <ScanField label={t('exitDispatch.scanProduct')} help={t('orderItems.scanHelp')} error={productError} onSubmit={scanItem} testID="sales-scan-product" />
            )}
            {plan.items > 0 ? <BigButton label={t('orderItems.allDispatched')} variant="secondary" onPress={() => setConfirmAll(true)} testID="sales-all-dispatched" /> : null}
            <Text style={styles.label}>{t('orderItems.items')}</Text>
            {rows.map((r) => (
              <Pressable
                key={r.task.key}
                accessibilityRole="button"
                accessibilityLabel={t('orderItems.itemA11y', { sku: r.task.sku, bin: r.task.binCode })}
                onPress={() => openItem(r.task)}
                style={({ pressed }) => [styles.itemRow, r.state === 'done' && styles.itemDone, pressed && styles.cardPressed]}
                testID={`order-item-${r.task.key}`}
              >
                <Text style={styles.itemTitle}>
                  {r.task.sku} · {r.task.productName}
                </Text>
                {r.task.kitSku ? <Text style={styles.help}>{t('salesDispatch.kitPart', { kit: r.task.kitSku, per: f.qty(r.task.perKit ?? 1) })}</Text> : null}
                <Text style={styles.help}>
                  {t('orderItems.itemWhere', { qty: f.qty(r.task.qty), bin: r.task.binCode })}
                  {r.task.lotNumber ? ' · ' + t('dispatch.lotNumber', { lot: r.task.lotNumber }) : ''}
                </Text>
                <Text style={r.state === 'done' ? styles.doneText : r.state === 'partial' ? styles.warnText : styles.help}>
                  {r.state === 'done' ? t('orderItems.itemDone', { qty: f.qty(r.confirmed) }) : t('orderItems.itemProgress', { confirmed: f.qty(r.confirmed), pending: f.qty(r.pending) })}
                </Text>
              </Pressable>
            ))}
            <BigButton label={t('salesDispatch.finish')} onPress={() => setStep('finish')} disabled={picks.length === 0} testID="sales-finish" />
            <BigButton label={t('salesDispatch.cancel')} variant="danger" onPress={backToList} testID="sales-cancel" />
          </>
        )}
      </KeyboardScreen>
    )
  }

  // step === 'pick'
  return (
    <KeyboardScreen contentContainerStyle={styles.fill}>
      <Text style={styles.title}>{order.number}</Text>
      <Text style={styles.help}>{[order.clientName, order.consigneeName].filter(Boolean).join(' · ')}</Text>
      {notice ? <Text style={styles.okText}>{notice}</Text> : null}

      {/* Lote 198: producto → posición → cantidad, un solo campo activo a la vez */}
      {!active ? (
        doneAll ? (
          <Text style={styles.okText}>{t('salesDispatch.allDone')}</Text>
        ) : (
          <>
            <ScanField
              label={t('exitDispatch.scanProduct')}
              help={t('exitDispatch.scanProductHelp')}
              error={productError}
              onSubmit={scanProduct}
              testID="sales-scan-product"
            />
            <PendingProducts tasks={pendingTasks(tasks, picks, skipped)} onChoose={scanProduct} testID="sales-pending" />
          </>
        )
      ) : (
        <View style={styles.current} testID="sales-current">
          <Text style={styles.label}>
            {active.sku} · {active.productName}
          </Text>
          {active.kitSku ? <Text style={styles.help}>{t('salesDispatch.kitPart', { kit: active.kitSku, per: f.qty(active.perKit ?? 1) })}</Text> : null}
          {active.lotNumber ? <Text style={styles.help}>{t('dispatch.lotNumber', { lot: active.lotNumber })}</Text> : null}
          {!binChosen ? (
            <>
              <ScanField
                label={t('salesDispatch.scanBin')}
                help={t('salesDispatch.scanBinHelp', { bin: active.binCode })}
                suggestedValue={active.binCode}
                autoFocus={false}
                error={binError}
                onSubmit={(code) => void scanBin(active, code)}
                pick="bin"
                testID="sales-scan-bin"
              />
              <BigButton label={t('common.back')} variant="secondary" onPress={() => setActiveKey(null)} testID="sales-back-product" />
            </>
          ) : (
            <>
              <Text style={styles.help}>{t('exitDispatch.binChosen', { bin: binChosen.code })}</Text>
              <Text style={styles.label}>{t('salesDispatch.qtyToTake', { qty: f.qty(active.qty) })}</Text>
              <KeyboardInput
                value={qtyText}
                onChangeText={(v) => {
                  setBinError(null)
                  setQtyText(v)
                }}
                keyboardType="decimal-pad"
                style={styles.input}
                accessibilityLabel={t('dispatch.qtyLabel')}
                testID="sales-qty"
              />
              <DispatchPackHint productPublicId={active.productPublicId} sku={active.sku} qtyText={qtyText} testID="sales-pack-hint" />
              {binError ? <Text style={styles.error}>{binError}</Text> : null}
              <BigButton label={t('scan.accept')} onPress={() => acceptQty(active)} testID="sales-qty-accept" />
              <BigButton label={t('common.back')} variant="secondary" onPress={() => setBinChosen(null)} testID="sales-back-bin" />
            </>
          )}
        </View>
      )}

      {picks.length > 0 ? <Text style={styles.label}>{t('salesDispatch.taken')}</Text> : null}
      {picks.map((p) => {
        const task = tasks.find((x) => x.key === p.taskKey)
        return (
          <Pressable
            key={p.taskKey}
            accessibilityRole="button"
            accessibilityLabel={t('salesDispatch.undoA11y', { sku: task?.sku ?? '', bin: p.binCode })}
            onPress={() => undo(p.taskKey)}
            style={({ pressed }) => [styles.doneRow, pressed && styles.cardPressed]}
          >
            <Text style={styles.label}>
              ✓ {f.qty(p.qty)} × {task?.sku} · {p.binCode}
            </Text>
            <Text style={styles.help}>{t('salesDispatch.tapToUndo')}</Text>
          </Pressable>
        )
      })}

      <BigButton label={t('salesDispatch.finish')} onPress={() => setStep('finish')} disabled={picks.length === 0} testID="sales-finish" />
      <BigButton
        label={t('salesDispatch.cancel')}
        variant="danger"
        onPress={() => {
          setOrder(null)
          setPicks([])
          setStep('list')
        }}
      />
    </KeyboardScreen>
  )
}

const styles = StyleSheet.create({
  fill: { flexGrow: 1, backgroundColor: colors.bg, padding: spacing.lg, gap: spacing.md },
  title: { color: colors.text, fontSize: fontSize.title, fontWeight: '700' },
  label: { color: colors.text, fontSize: fontSize.label, fontWeight: '600' },
  help: { color: colors.muted, fontSize: fontSize.message },
  error: { color: colors.error, fontSize: fontSize.message },
  okText: { color: colors.brand, fontSize: fontSize.message, fontWeight: '700' },
  warnText: { color: colors.warn, fontSize: fontSize.message, fontWeight: '700' },
  doneText: { color: colors.ok, fontSize: fontSize.message, fontWeight: '700' },
  urgent: { color: colors.warn, fontSize: fontSize.message, fontWeight: '700' },
  headRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm },
  itemRow: { gap: 2, padding: spacing.md, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.panelAlt },
  itemDone: { borderColor: colors.ok },
  itemTitle: { color: colors.text, fontSize: fontSize.label, fontWeight: '700' },
  field: { gap: spacing.xs },
  bottom: { marginTop: 'auto' },
  card: { gap: 2, padding: spacing.md, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.panelAlt },
  cardPressed: { backgroundColor: colors.panel },
  cardTitle: { color: colors.text, fontSize: fontSize.label, fontWeight: '700' },
  current: { gap: spacing.sm, padding: spacing.md, borderRadius: 12, borderWidth: 2, borderColor: colors.brand, backgroundColor: colors.panelAlt },
  doneRow: { gap: 2, padding: spacing.md, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line },
  input: {
    minHeight: 56,
    borderWidth: 2,
    borderColor: colors.line,
    borderRadius: 12,
    paddingHorizontal: spacing.md,
    fontSize: 20,
    color: colors.text,
    backgroundColor: colors.panelAlt,
  },
})
