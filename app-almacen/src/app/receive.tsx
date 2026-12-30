import { useEffect, useMemo, useRef, useState } from 'react'
import { QuantityField } from '../features/count/QuantityField'
import { packLabel, splitByPack } from '../features/count/quantityCalc'
import { findProductPack } from '../kernel/warehouse/productLookup'
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'

import { useSession } from '../kernel/auth/useSession'
import { getCachedWarehouseOptions, useActiveWarehouse } from '../kernel/warehouse/activeWarehouse'
import { useT } from '../kernel/i18n/useT'
import { enqueue } from '../kernel/sync/outbox'
import { flushNow } from '../kernel/sync/engine'
import { refreshAssignments } from '../kernel/sync/download'
import { BigButton } from '../kernel/ui/BigButton'
import { LineList } from '../kernel/ui/LineList'
import { ScanField } from '../kernel/ui/ScanField'
import { colors, fontSize, spacing } from '../kernel/ui/theme'
import { useFormat } from '../kernel/format/useFormat'
import { vibrateError, vibrateOk } from '../kernel/ui/feedback'
import {
  addLocalReceiptLine,
  countLocalBins,
  discardLocalReceipt,
  findDocByCode,
  findLocalBinCodeByZoneType,
  findLocalBinsByCode,
  findProductByCode,
  getDocExpected,
  getDocProgress,
  getOpenReceipt,
  removeLocalReceiptLine,
  startLocalReceipt,
} from '../features/receive/localLookup'
import { fetchTargetSuggestions, type TargetSuggestion } from '../features/receive/receiveApi'
import { parseReceiptRequirement, receiveOptions } from '../features/receive/receiptRequirement'
import { ReceiveDocumentList } from '../features/receive/ReceiveDocumentList'
import type { LocalDoc } from '../features/receive/localLookup'
import { countTruckDoc, endTruck, getTruck, startTruck, truckBlockForDoc } from '../features/receive/receiveTruck'
import { allocateLines, batchDocs, getQueue, mergeExpected, setQueue, sharesOwner, takeDocIfFree } from '../features/receive/receiveQueue'
import { chunkAt, distSummary, exceedsCapacity, isRestBin, parsePerBin } from '../features/putaway/putawayLogic'
import { findBinByCode } from '../kernel/warehouse/binLookup'
import { StickyAlert } from '../kernel/ui/StickyAlert'
import { BinMarkList } from '../features/positions/BinMarkList'
import { capMarks, markRecommended, marksToRows, toggleMark, type MarkOption, type Marks } from '../features/positions/binMarks'
import { CauseSelect } from '../features/damage/CauseSelect'
import { DestinationModal } from '../features/damage/DestinationModal'
import { KeyboardInput } from '../kernel/ui/KeyboardInput'
import { CalendarButton, CalendarModal } from '../kernel/ui/CalendarModal'
import { KeyboardScreen } from '../kernel/ui/KeyboardScreen'
import {
  addSerial,
  attachDamage,
  buildLine,
  addSplitBin,
  buildReceiptBody,
  canAddLine,
  DAMAGE_CAUSE_OTHER,
  type DamagePlacement,
  type DraftLine,
  draftDamagedQty,
  draftExpiry,
  draftQuantity,
  docLotPrefill,
  expiryWarning,
  lotBlock,
  buildReceiptPartBody,
  newClientKey,
  partBlock,
  stagingOverflow,
  type LineDraft,
  linesMissingTarget,
  newLineDraft,
  parseReceivingMode,
  type ReceivingMode,
  removeSerial,
  requiresLot,
  requiresSerials,
  splitDraftLines,
  validateDamageBin,
  validateTargetBin,
} from '../features/receive/receiveLogic'
import { localStagingFree } from '../kernel/warehouse/stagingRoom'
import { useMyPermissions } from '../kernel/auth/permissions'
import { ReceiptDatePicker } from '../features/receive/ReceiptDatePicker'
import { useDayLabel } from '../features/receive/useDayLabel'
import { backdateDaysOf, canBackdateFrom, getChosenReceiptDate, normalizeReceiptDate, receiptDateStamp, setChosenReceiptDate } from '../features/receive/receiptDate'

/** Pantalla 3 (docs/mobile/app-almacen-plan.md §2): escanea una orden/aviso o recibo ciego → escanea producto →
 *  cantidad/lote/series → siguiente; Confirmar cierra el recibo y lo manda a la cola de salida.
 *  Lote 16: si el recibo se abrió en modo "Directo a posición" (el del almacén del aparato al empezarlo), tras la cantidad
 *  viene el paso "Escanea la posición destino" (validada contra las posiciones locales, con la pista "Sugerida: …" si hay
 *  señal); la línea se agrega al escanear una posición válida y se muestra con "→ {posición}". Con acomodo, igual que antes.
 *  Lote 269: al empezar se elige la «Fecha de recepción» (hoy por omisión; hasta los días que permite la compañía o, con el permiso, 365): viaja en el
 *  recibo y en cada parte (`receivedDate` + `capturedAtUtc`); el rechazo del servidor queda en la cola con su mensaje exacto. */
/** Recibo directo: no se ofrecen las posiciones de recepción (STAGING), de cruce de muelle ni de renta (mismas zonas que el servidor rechaza). */
const DIRECT_EXCLUDED_ZONES = ['STAGING', 'CROSSDOCK', 'RENTAL']

export default function ReceiveScreen() {
  const { t } = useT()
  const f = useFormat()
  const router = useRouter()
  // Lote 172: «Mis tareas» abre el aviso asignado con ?doc=LLE-##### (una sola vez; se retoma como si se hubiera escaneado)
  const { doc: docParam } = useLocalSearchParams<{ doc?: string }>()
  const docOpened = useRef(false)
  // 2026-12-10: un solo envío a la vez al confirmar (la espera de la respuesta del servidor no deja tocar Confirmar dos veces)
  const sending = useRef(false)
  const { device, session } = useSession()
  const userId = session?.userId ?? null
  const activeWarehouse = useActiveWarehouse()
  const warehousePublicId = activeWarehouse.publicId
  const deviceMode = parseReceivingMode(activeWarehouse.receivingMode)
  // Lote 161: «el recibo exige documento» — con documento obligatorio no se ofrece el recibo a ciegas y solo se ofrece lo que la compañía permite
  const options = receiveOptions(parseReceiptRequirement(device?.receiptRequirement))
  // Modo de este recibo: por defecto el del almacén; se puede cambiar antes de abrirlo (solo vale para ese recibo).
  const [modeChoice, setModeChoice] = useState<ReceivingMode | null>(null)
  // Lote 198: ya escogidos el documento o los documentos (docs null = recibo ciego), espera el modo del recibo (solo si el almacén no tiene uno fijo)
  const [staged, setStaged] = useState<{ docs: LocalDoc[] | null } | null>(null)
  // Sin elección y sin modo conocido del almacén se manda null, como antes (el servidor usa el del almacén).
  const sentMode: ReceivingMode | null = modeChoice ?? deviceMode
  const [tick, setTick] = useState(0)
  const [docError, setDocError] = useState<string | null>(null)
  const [productError, setProductError] = useState<string | null>(null)
  const [draft, setDraft] = useState<LineDraft | null>(null)
  // Lote 16: paso de posición destino del borrador (solo recibo directo), su error y la pista del servidor.
  const [askTarget, setAskTarget] = useState(false)
  const [targetError, setTargetError] = useState<string | null>(null)
  const [suggestions, setSuggestions] = useState<TargetSuggestion[]>([])
  const suggestion = suggestions[0]?.binCode ?? null
  // Listado de posiciones marcables (2026-10-07): lo marcado, si se ve aunque la cantidad quepa en la sugerida, y lo que la sugerida pone en el campo.
  const [marks, setMarks] = useState<Marks>({})
  const [showAll, setShowAll] = useState(false)
  const [prefill, setPrefill] = useState<{ value: string; seq: number } | null>(null)
  // Reparto por posición (tarea 24c): cantidad por posición y las posiciones escaneadas, que se mandan juntas al confirmar el reparto.
  const [perBinText, setPerBinText] = useState('')
  const [splitCodes, setSplitCodes] = useState<string[]>([])
  const perBin = parsePerBin(perBinText)
  // La posición que recibe solo lo que quedaba (la décima de 185 de 20): alerta fija, cerrable, mientras esa posición esté en el reparto.
  const [closedAlertBin, setClosedAlertBin] = useState<string | null>(null)
  // Espacio libre (cupo) de cada posición del reparto, consultado al servidor si hay señal; sin señal no hay aviso de cupo.
  const [freeByBin, setFreeByBin] = useState<Record<string, number | null>>({})
  // 2026-10-08: unidades dañadas declaradas. Con ellas, las líneas ya armadas esperan aquí a que se diga dónde se dejan lo dañado (o que se desecha).
  const [pending, setPending] = useState<{ lines: DraftLine[]; left: LineDraft | null } | null>(null)
  const [damageError, setDamageError] = useState<string | null>(null)
  const [damagePrefill, setDamagePrefill] = useState<{ value: string; seq: number } | null>(null)
  // «Dar salida» a lo dañado: primero a dónde va (tirado, devuelto al proveedor, donado, saldo), luego se confirma
  const [askDestination, setAskDestination] = useState(false)
  // regla del dueño de FECHAS (2026-12-11): el vencimiento del lote se escribe con el teclado o se escoge en el calendario (botón con ícono)
  const [expiryCalendar, setExpiryCalendar] = useState(false)

  // tick fuerza releer la base local tras cada mutación (start/add/remove/confirm); getOpenReceipt() no usa tick.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const openReceipt = useMemo(() => getOpenReceipt(), [tick])
  const refresh = () => setTick((n) => n + 1)
  // Lote 269: fecha de recepción — se elige al empezar (hoy por omisión) y viaja en cada recibo y parte con el momento de la captura
  const myPermissions = useMyPermissions()
  const canBackdate = canBackdateFrom(myPermissions)
  const backdateDays = backdateDaysOf(device?.receiptBackdateDays)
  const today = f.today()
  const dayLabel = useDayLabel()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const storedDate = useMemo(() => getChosenReceiptDate(), [tick])
  // con un recibo abierto manda la fecha con que se empezó; sin recibo, la elegida hoy (si se eligió otro día, vuelve a hoy)
  const receiptDate = openReceipt
    ? (storedDate?.date ?? today)
    : normalizeReceiptDate(storedDate?.chosenOn === today ? storedDate.date : null, today, backdateDays, canBackdate)
  const pickReceiptDate = (date: string) => {
    setChosenReceiptDate(date === today ? null : date, today)
    refresh()
  }
  const dateStamp = () => receiptDateStamp(receiptDate, f.today())
  // Lote 184: el camión en curso («Recibir juntos»): los recibos de este camión viajan con su llave y el servidor los reúne en una recepción maestra
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const truck = useMemo(() => getTruck(), [tick])
  const direct = openReceipt?.receivingMode === 'DIRECT'
  // Lote 198: con acomodo todo entra a UNA posición de recepción (staging): la del almacén por omisión, o la primera de zona STAGING
  const stagingBinCode = openReceipt && warehousePublicId ? (getCachedWarehouseOptions().find((o) => o.publicId === warehousePublicId)?.receivingBinCode ?? findLocalBinCodeByZoneType(warehousePublicId, 'STAGING')) : null
  // Lote 175: recibir por partes y aviso de staging lleno (con lo que ya hay según los saldos locales)
  // Lote 191: con aviso u orden de compra, lo que dice el documento se ve en una lista para elegir (escanear sigue funcionando)
  // Lote 199: con varios documentos marcados se trabajan juntos: lo esperado, los productos y el avance son de todos
  const batch = openReceipt ? batchDocs(openReceipt.doc) : []
  const expected = mergeExpected(batch.map((d) => getDocExpected(d)))
  const docProductIds = expected.length > 0 ? expected.map((l) => l.productPublicId) : null
  const docProgress = (() => {
    const all = batch.flatMap((d) => getDocProgress(d) ?? [])
    return all.length > 0 ? all : null
  })()
  const batchLabels = batch.map((d) => d.label).join(' + ')
  const partBlocked = openReceipt ? partBlock(openReceipt.doc, openReceipt.lines, openReceipt.receivingMode) : 'noDoc'
  const partOk = openReceipt !== null && partBlocked === null
  const capturedQty = openReceipt?.lines.reduce((n, l) => n + l.receivedQty, 0) ?? 0
  const stagingFree = openReceipt && !direct && warehousePublicId ? localStagingFree(warehousePublicId) : null
  const stagingFull = stagingOverflow(stagingFree, capturedQty)

  // Pista "Sugerida: {bin}" al entrar al paso de destino (una sola, take=1). Sin señal no aparece; no se llena nada solo.
  const suggestProduct = draft && askTarget ? draft.productPublicId : null
  const suggestQty = draft && askTarget ? draftQuantity(draft) : 0
  useEffect(() => {
    if (!suggestProduct || !warehousePublicId) return undefined
    let alive = true
    void fetchTargetSuggestions(suggestProduct, warehousePublicId, suggestQty).then((rows) => {
      if (alive) setSuggestions(rows)
    })
    return () => {
      alive = false
    }
  }, [suggestProduct, suggestQty, warehousePublicId])

  // Lote 198: con señal se vuelve a bajar lo abierto, para que lo asignado en la web aparezca de una vez
  useEffect(() => {
    if (!warehousePublicId) return undefined
    let alive = true
    void refreshAssignments(warehousePublicId).then(() => {
      if (alive) setTick((n) => n + 1)
    })
    return () => {
      alive = false
    }
  }, [warehousePublicId])

  useEffect(() => {
    if (docOpened.current || !docParam || !warehousePublicId || getOpenReceipt() !== null) return
    docOpened.current = true
    scanDoc(docParam)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docParam, warehousePublicId])

  if (!warehousePublicId) {
    return (
      <View style={styles.fill}>
        <Text style={styles.error}>{t('errors.generic')}</Text>
      </View>
    )
  }

  function startBlind() {
    choose(null)
  }

  /** Lote 198: con modo fijo en el almacén se empieza de una vez; si no, se pregunta el modo en la misma pantalla. */
  function choose(docs: LocalDoc[] | null) {
    setDocError(null)
    if (deviceMode) return begin(docs, deviceMode)
    setStaged({ docs })
  }

  /** Empieza el recibo (o el primero de la tanda) con el modo dicho. */
  function begin(docs: LocalDoc[] | null, mode: ReceivingMode) {
    setModeChoice(mode)
    setStaged(null)
    if (!docs) {
      startLocalReceipt(warehousePublicId!, null, mode)
    } else {
      // varios del mismo dueño: se abre una carga y el servidor los reúne en una recepción maestra; si no, recibos separados
      if (docs.length > 1) {
        if (sharesOwner(docs)) startTruck(warehousePublicId!, newClientKey())
        else endTruck()
      }
      const [first, ...rest] = docs
      setQueue(rest)
      startLocalReceipt(warehousePublicId!, first, mode)
    }
    vibrateOk()
    refresh()
  }

  function pickDoc(doc: LocalDoc) {
    if (truckBlockForDoc(truck, doc)) {
      setDocError(t('receive.truckOtherOwner'))
      vibrateError()
      return
    }
    choose([doc])
  }

  /** Lote 198: recibir varios seguidos. Del mismo dueño (2 o más): se abre una carga y el servidor los reúne en una recepción maestra; si no, recibos separados. */
  function pickMany(docs: LocalDoc[]) {
    if (docs.length === 0) return
    choose(docs)
  }

  function scanDoc(code: string) {
    const doc = findDocByCode(warehousePublicId!, code)
    if (doc && ((doc.kind === 'po' && !options.purchaseOrder) || (doc.kind === 'asn' && !options.asn))) {
      setDocError(t(doc.kind === 'po' ? 'receive.docNotAllowedPo' : 'receive.docNotAllowedAsn'))
      vibrateError()
      return
    }
    if (!doc) {
      setDocError(t('receive.docNotFound'))
      vibrateError()
      return
    }
    if (truckBlockForDoc(truck, doc)) {
      setDocError(t('receive.truckOtherOwner'))
      vibrateError()
      return
    }
    choose([doc])
  }

  function scanProduct(code: string) {
    const product = findProductByCode(code)
    if (!product) {
      setProductError(t('receive.productNotFound'))
      vibrateError()
      return
    }
    // Lote 196: contra un aviso o una orden de compra solo entran los productos del documento
    if (docProductIds && !docProductIds.includes(product.publicId)) {
      setProductError(t('receive.productNotInDoc', { sku: product.sku, doc: batchLabels }))
      vibrateError()
      return
    }
    setProductError(null)
    // Lote 262: si la línea del aviso trae lote (y su vencimiento), se proponen; se pueden cambiar
    const fresh = newLineDraft(product)
    const prefill = requiresLot(fresh) ? docLotPrefill(batch.flatMap((d) => getDocExpected(d)), product.publicId, openReceipt?.lines ?? []) : null
    setDraft(prefill ? { ...fresh, lot: prefill.lot, expiry: prefill.expiryDate ? f.date(prefill.expiryDate) : '' } : fresh)
    vibrateOk()
  }

  function closeDraft() {
    setDraft(null)
    setAskTarget(false)
    setTargetError(null)
    setSuggestions([])
    setPerBinText('')
    setSplitCodes([])
    setClosedAlertBin(null)
    setMarks({})
    setShowAll(false)
    setPending(null)
    setDamageError(null)
    setDamagePrefill(null)
  }

  /**
   * Agrega al recibo las líneas armadas de la captura. Con unidades dañadas declaradas primero se pregunta dónde se dejan (paso aparte, con un solo
   * campo de escaneo): las líneas esperan en `pending` y, ya con la posición (o el desecho), se les reparte lo dañado y se agregan. `left` es la
   * captura que sigue después de un reparto que no cubrió toda la cantidad.
   */
  function commitLines(lines: DraftLine[], left: LineDraft | null = null, placement?: DamagePlacement) {
    if (!draft || !openReceipt) return
    let toAdd = lines
    let rest = left
    if (draftDamagedQty(draft) > 0) {
      if (!placement) {
        setPending({ lines, left })
        setDamageError(null)
        setDamagePrefill(null)
        return
      }
      const attached = attachDamage(draft, lines, placement)
      toAdd = attached.lines
      if (rest) rest = attached.leftover > 0 ? { ...rest, damagedQtyText: String(attached.leftover) } : { ...rest, damaged: false }
    }
    for (const line of toAdd) addLocalReceiptLine(openReceipt.id, line)
    // 2026-10-22 (Luis): el documento sin dueño se asigna a esta persona cuando CONFIRMA una cantidad (entra una línea), no al escogerlo ni al abrirlo
    for (const d of batch) if (toAdd.some((l) => getDocExpected(d).some((e) => e.productPublicId === l.productPublicId))) void takeDocIfFree(d, userId)
    setPending(null)
    vibrateOk()
    refresh()
    if (rest) {
      // Los sueltos siguen en la captura: se escanea la posición donde quedan (una sola).
      setDraft(rest)
      setPerBinText('')
      setSplitCodes([])
      setTargetError(null)
      setSuggestions([])
      return
    }
    closeDraft()
  }

  /** La posición escaneada para lo dañado: cualquier posición activa del almacén (cuarentena, recepción, guardado…). */
  function scanDamageBin(code: string) {
    if (!pending || !openReceipt) return
    const fail = (message: string) => {
      setDamageError(message)
      vibrateError()
    }
    if (countLocalBins(openReceipt.warehousePublicId) === 0) return fail(t('receive.targetNoBins'))
    const check = validateDamageBin(code, findLocalBinsByCode(openReceipt.warehousePublicId, code))
    if (!check.ok) return fail(t(check.reason === 'inactive' ? 'receive.damageBinInactive' : 'receive.damageBinNotFound'))
    commitLines(pending.lines, pending.left, { binCode: check.code, discard: false })
  }

  function discardDamaged() {
    if (!pending || !draft) return
    setAskDestination(true)
  }

  function discardDamagedTo(destination: string) {
    setAskDestination(false)
    if (!pending || !draft) return
    Alert.alert(t('receive.damageDiscardTitle'), t('receive.damageDiscardBody', { qty: f.qty(draftDamagedQty(draft)) }), [
      { text: t('common.no'), style: 'cancel' },
      { text: t('receive.damageDiscard'), style: 'destructive', onPress: () => commitLines(pending.lines, pending.left, { binCode: null, discard: true, destination }) },
    ])
  }

  function addCurrentLine() {
    if (!draft || !openReceipt || !canAddLine(draft)) return
    if (direct) {
      // Recibo directo: la cantidad está lista; falta dónde queda la mercancía.
      setTargetError(null)
      setSuggestions([])
      setAskTarget(true)
      return
    }
    commitLines([buildLine(draft)])
  }

  /** Lote 16: la posición destino escaneada. Valida sin señal contra las posiciones locales; si cuadra agrega la línea.
   *  Lote 262: contra un aviso u orden de compra el mismo producto ya puede quedar en varias posiciones (el servidor crea líneas hermanas). */
  function scanTarget(code: string) {
    if (!draft || !openReceipt) return
    const fail = (message: string) => {
      setTargetError(message)
      vibrateError()
    }
    if (countLocalBins(openReceipt.warehousePublicId) === 0) return fail(t('receive.targetNoBins'))
    const check = validateTargetBin(code, findLocalBinsByCode(openReceipt.warehousePublicId, code))
    if (!check.ok) {
      const key =
        check.reason === 'notStorage' ? 'receive.targetNotStorage' : check.reason === 'inactive' ? 'receive.targetInactive' : 'receive.targetNotFound'
      return fail(t(key))
    }
    if (perBin > 0 && !requiresSerials(draft)) {
      // Modo reparto: se acumula la posición; las líneas se agregan al confirmar el reparto.
      const total = draftQuantity(draft)
      const added = addSplitBin(splitCodes, check.code, total, perBin)
      if (!added.ok) {
        return fail(
          added.reason === 'duplicate'
            ? t('receive.splitRepeated')
            : t('receive.splitNoRoom', { total: f.qty(total) }),
        )
      }
      setSplitCodes(added.codes)
      setTargetError(null)
      vibrateOk()
      void findBinByCode(openReceipt.warehousePublicId, check.code)
        .then((found) => setFreeByBin((m) => ({ ...m, [check.code]: found?.freeQty ?? null })))
        .catch(() => undefined)
      return
    }
    const withTarget = { ...draft, targetBinCode: check.code }
    if (!canAddLine(withTarget, true)) return
    commitLines([buildLine(withTarget)])
  }

  /** Recibe en las posiciones marcadas del listado: una línea por posición con lo que se tomó de cada una. */
  function receiveInMarkedBins(rows: Array<{ binCode: string; qty: number }>) {
    if (!draft || !openReceipt || rows.length === 0) return
    commitLines(rows.map((r) => buildLine({ ...draft, qtyText: String(r.qty), targetBinCode: r.binCode })))
  }

  /** Confirma el reparto: agrega una línea por posición; lo que no cupo en posiciones llenas queda en la captura para ubicarlo aparte. */
  function confirmSplit() {
    if (!draft || !openReceipt || splitCodes.length === 0 || perBin <= 0) return
    const { lines: added, left } = splitDraftLines(draft, perBin, splitCodes)
    commitLines(added, left > 0 ? { ...draft, qtyText: String(left) } : null)
  }

  function cancelReceipt() {
    Alert.alert(t('receive.cancelConfirmTitle'), t('receive.cancelConfirmBody'), [
      { text: t('common.no'), style: 'cancel' },
      {
        text: t('receive.cancelReceipt'),
        style: 'destructive',
        onPress: () => {
          discardLocalReceipt()
          setQueue([])
          if (getTruck()) endTruck()
          closeDraft()
          setProductError(null)
          refresh()
        },
      },
    ])
  }

  /**
   * 2026-12-10: tras encolar el recibo se espera (hasta 3 s) lo que contesta el servidor: si lo RECHAZA (p. ej. «El producto X se controla por lote: indique la fecha de vencimiento del
   * lote.», o «La orden de compra ya tiene un recibo abierto…») se avisa aquí con su motivo, en vez de volver a Inicio como si hubiera salido bien. Sin señal, queda pendiente y se manda solo.
   */
  async function sendAndLeave(ids: number[]) {
    const errors: string[] = []
    for (const id of ids) {
      const result = await flushNow(id)
      if (result.status === 'rejected') errors.push(result.error || t('errors.generic'))
    }
    refresh()
    router.replace('/home')
    if (errors.length > 0) Alert.alert(t('receive.rejectedTitle'), t('receive.rejectedBody', { error: [...new Set(errors)].join('\n') }))
  }

  function confirmReceipt() {
    if (!openReceipt || openReceipt.lines.length === 0 || sending.current) return
    sending.current = true
    // Lote 199: con varios documentos marcados, lo capturado se reparte entre ellos en el orden en que se marcaron y sale un recibo por documento (con la llave de la carga si son 2 o más)
    const slices = batch.length > 1 ? allocateLines(openReceipt.lines, batch, batch.map((d) => getDocExpected(d))) : []
    const ids: number[] = []
    if (slices.length > 0) {
      const key = slices.length > 1 ? openReceipt.groupKey : null
      for (const sl of slices) ids.push(enqueue({ kind: 'receipt', body: buildReceiptBody(openReceipt.warehousePublicId, sl.doc, sl.lines, openReceipt.receivingMode, key, dateStamp()) }))
    } else {
      ids.push(enqueue({ kind: 'receipt', body: buildReceiptBody(openReceipt.warehousePublicId, openReceipt.doc, openReceipt.lines, openReceipt.receivingMode, openReceipt.groupKey, dateStamp()) }))
    }
    setQueue([])
    if (getTruck()) endTruck()
    discardLocalReceipt()
    void sendAndLeave(ids).finally(() => {
      sending.current = false
    })
  }

  // Lote 175: «Recibir una parte» — confirma una tanda de lo capturado (entra al staging y ya se puede acomodar) y deja el recibo abierto en el servidor.
  function receivePart() {
    if (!openReceipt || !openReceipt.doc || openReceipt.lines.length === 0 || partBlock(openReceipt.doc, openReceipt.lines, openReceipt.receivingMode) !== null || sending.current) return
    sending.current = true
    const slices = batch.length > 1 ? allocateLines(openReceipt.lines, batch, batch.map((d) => getDocExpected(d))) : [{ doc: openReceipt.doc, lines: openReceipt.lines }]
    const key = slices.length > 1 ? openReceipt.groupKey : batch.length > 1 ? null : openReceipt.groupKey
    const ids = slices.map((sl) => enqueue({ kind: 'receiptPart', body: buildReceiptPartBody(openReceipt.warehousePublicId, sl.doc, sl.lines, newClientKey(), key, dateStamp()) }))
    setQueue([])
    if (getTruck()) endTruck()
    discardLocalReceipt()
    void sendAndLeave(ids).finally(() => {
      sending.current = false
    })
  }

  // Paso 1: sin recibo abierto todavía. Nada que perder aquí, así que "Volver" sale directo a Inicio (a diferencia
  // de los pasos con captura en curso, donde la salida es a propósito por Confirmar o Cancelar). 2026-10-01 (Luis): va
  // abajo del todo, debajo del texto de ayuda de "Recibo ciego" (con `marginTop: auto` queda pegado al borde inferior).
  // Lote 198: escogido el documento (o los documentos), lo primero es el modo; al escoger uno estos botones desaparecen y sigue el recibo en esta misma pantalla
  if (!openReceipt && staged) {
    return (
      <KeyboardScreen contentContainerStyle={styles.fill}>
        <Text style={styles.title}>{t('receive.title')}</Text>
        <Text style={styles.help}>{staged.docs ? staged.docs.map((d) => d.label).join(' + ') : t('receive.startBlind')}</Text>
        <Text style={[styles.help, receiptDate < today && styles.warnText]} testID="receive-date-chosen">
          {t('receive.dateChosen', { day: dayLabel(receiptDate, today), date: f.date(receiptDate) })}
        </Text>
        <Text style={styles.label}>{t('receive.modeLabel')}</Text>
        <View style={styles.row}>
          {(['PUTAWAY', 'DIRECT'] as const).map((m) => (
            <Pressable key={m} accessibilityRole="radio" testID={`receive-mode-${m}`} onPress={() => begin(staged.docs, m)} style={styles.modeBtn}>
              <Text style={styles.modeText}>{t(m === 'DIRECT' ? 'receive.modeDirect' : 'receive.modePutaway')}</Text>
            </Pressable>
          ))}
        </View>
        <Text style={styles.help}>{t('receive.modePutawayHelp')}</Text>
        <Text style={styles.help}>{t('receive.modeDirectHelp')}</Text>
        <View style={styles.bottom}>
          <BigButton label={t('common.back')} variant="danger" onPress={() => setStaged(null)} />
        </View>
      </KeyboardScreen>
    )
  }

  if (!openReceipt) {
    return (
      <KeyboardScreen contentContainerStyle={styles.fill}>
        <Text style={styles.title}>{t('receive.title')}</Text>
        {truck || getQueue().length > 0 ? <Text style={styles.help}>{t('receive.queueNote', { count: getQueue().length })}</Text> : null}
        <ReceiptDatePicker value={receiptDate} today={today} backdateDays={backdateDays} canBackdate={canBackdate} onChange={pickReceiptDate} />
        <ScanField label={t('receive.scanDocLabel')} help={t('receive.scanDocHelp')} error={docError} onSubmit={scanDoc} />
        <ReceiveDocumentList warehousePublicId={warehousePublicId} options={options} userId={userId} onPick={pickDoc} onPickMany={pickMany} />
        {options.blind ? (
          <>
            <BigButton label={t('receive.startBlind')} variant="secondary" onPress={startBlind} />
            <Text style={styles.help}>{t('receive.startBlindHelp')}</Text>
          </>
        ) : (
          <Text style={styles.help}>{t('receive.documentRequired')}</Text>
        )}
        <View style={styles.bottom}>
          <BigButton label={t('common.back')} variant="danger" onPress={() => router.replace('/home')} />
        </View>
      </KeyboardScreen>
    )
  }

  // Paso 3c (2026-10-08): dónde se dejan las unidades dañadas declaradas (cualquier posición, la sugerida es la de cuarentena si existe; si no, donde
  // quedó lo bueno), o se desechan de una vez. Un solo campo de captura en pantalla, por eso es un paso aparte.
  if (draft && pending) {
    const damagedQty = draftDamagedQty(draft)
    const suggestedDamageBin =
      findLocalBinCodeByZoneType(openReceipt.warehousePublicId, 'QUARANTINE') ??
      pending.lines[0]?.targetBinCode ??
      findLocalBinCodeByZoneType(openReceipt.warehousePublicId, 'STAGING')
    return (
      <KeyboardScreen contentContainerStyle={styles.fill}>
        <Text style={styles.title}>{t('receive.damageTitle')}</Text>
        <Text style={styles.help}>{t('receive.damageIntro', { qty: f.qty(damagedQty), sku: draft.sku })}</Text>
        {suggestedDamageBin ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('positions.tapToUse')}
            testID="receive-damage-suggestion"
            onPress={() => {
              setDamageError(null)
              setDamagePrefill((p) => ({ value: suggestedDamageBin, seq: (p?.seq ?? 0) + 1 }))
            }}
            style={styles.suggestCard}
          >
            <Text style={styles.hint}>{t('receive.damageHint', { bin: suggestedDamageBin })}</Text>
          </Pressable>
        ) : null}
        <ScanField
          label={t('receive.damageScanLabel')}
          error={damageError}
          onSubmit={scanDamageBin}
          suggestedValue={suggestedDamageBin}
          prefill={damagePrefill}
          pick="bin"
        />
        <BigButton label={t('receive.damageDiscard')} variant="danger" onPress={discardDamaged} />
        <DestinationModal visible={askDestination} onSelect={discardDamagedTo} onClose={() => setAskDestination(false)} />
        <Text style={styles.help}>{t('receive.damageDiscardHelp')}</Text>
        <BigButton
          label={t('common.back')}
          variant="secondary"
          onPress={() => {
            setPending(null)
            setDamageError(null)
          }}
        />
      </KeyboardScreen>
    )
  }

  // Paso 3b (Lote 16, solo recibo directo): la posición destino de la línea. Un solo campo de captura en pantalla (el
  // lector escribe en todos los ScanField montados), por eso es un paso aparte y no un campo más del paso 3.
  if (draft && askTarget) {
    const total = draftQuantity(draft)
    const restAt = perBin > 0 ? splitCodes.findIndex((_, i) => isRestBin(total, perBin, i)) : -1
    const restCode = restAt >= 0 ? splitCodes[restAt] : null
    // Listado de posiciones marcables: las sugeridas por el servidor con su espacio libre; son "sugeridas" las primeras que juntas completan la cantidad.
    let covered = 0
    const markOptions: MarkOption[] =
      perBin === 0 && !requiresSerials(draft)
        ? suggestions.map((sg) => {
            const recommended = covered < total
            covered += sg.freeQty ?? total
            return {
              key: sg.binCode,
              binCode: sg.binCode,
              capacity: sg.freeQty,
              recommended,
              detail: [sg.freeQty != null ? t('positions.free', { qty: f.qty(sg.freeQty) }) : null, sg.reason || null].filter(Boolean).join(' · '),
            }
          })
        : []
    const effectiveMarks = capMarks(markOptions, marks, total)
    const first = suggestions[0]
    const doesNotFit = Boolean(first && first.freeQty != null && total > first.freeQty && perBin === 0)
    const listVisible = markOptions.length > 0 && (doesNotFit || showAll)
    return (
      <KeyboardScreen
        contentContainerStyle={styles.fill}
        banner={
          restCode && closedAlertBin !== restCode ? (
            <StickyAlert
              message={t('receive.restAlert', { bin: restCode, qty: f.qty(chunkAt(total, perBin, restAt)), per: f.qty(perBin) })}
              onClose={() => setClosedAlertBin(restCode)}
            />
          ) : null
        }
      >
        <Text style={styles.title}>{draft.productName}</Text>
        <Text style={styles.help}>{t('receive.lineQty', { qty: draftQuantity(draft), sku: draft.sku })}</Text>
        {suggestion ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('positions.tapToUse')}
            testID="receive-suggestion"
            onPress={() => {
              if (doesNotFit) {
                setMarks(toggleMark(markOptions, effectiveMarks, suggestion, total))
                return
              }
              setTargetError(null)
              setPrefill((p) => ({ value: suggestion, seq: (p?.seq ?? 0) + 1 }))
            }}
            style={styles.suggestCard}
          >
            <Text style={styles.hint}>{t('receive.targetHint', { bin: suggestion })}</Text>
            {first?.freeQty != null ? <Text style={styles.help}>{t('positions.free', { qty: f.qty(first.freeQty) })}</Text> : null}
            {doesNotFit && first?.freeQty != null ? <Text style={styles.warnText}>{t('positions.doesNotFit', { short: f.qty(total - first.freeQty) })}</Text> : null}
          </Pressable>
        ) : null}
        {markOptions.length > 1 && !doesNotFit ? (
          <BigButton label={t(showAll ? 'positions.hideAll' : 'positions.showAll')} variant="secondary" onPress={() => setShowAll((v) => !v)} />
        ) : null}
        {listVisible ? (
          <BinMarkList
            testID="receive-marks"
            options={markOptions}
            marks={effectiveMarks}
            total={total}
            onToggle={(key) => setMarks(toggleMark(markOptions, effectiveMarks, key, total))}
            onMarkRecommended={() => setMarks(markRecommended(markOptions, effectiveMarks, total))}
            onUse={() => receiveInMarkedBins(marksToRows(markOptions, effectiveMarks))}
            useLabel={t('positions.useReceive')}
          />
        ) : null}
        {!requiresSerials(draft) ? (
          <View style={styles.field}>
            <Text style={styles.label}>{t('receive.perBinLabel')}</Text>
            <KeyboardInput
              value={perBinText}
              onChangeText={(v) => {
                setPerBinText(v)
                setSplitCodes([])
              }}
              keyboardType="decimal-pad"
              style={styles.input}
              accessibilityLabel={t('receive.perBinLabel')}
            />
            <Text style={styles.help}>{t(perBin > 0 ? 'receive.perBinHelpOn' : 'receive.perBinHelp')}</Text>
          </View>
        ) : null}
        <ScanField
          label={t(perBin > 0 ? 'receive.scanNextTargetLabel' : 'receive.scanTargetLabel')}
          error={targetError}
          onSubmit={scanTarget}
          suggestedValue={perBin > 0 ? null : suggestion}
          prefill={prefill}
          pick="bin"
          excludeZoneTypes={DIRECT_EXCLUDED_ZONES}
        />
        {perBin > 0 && splitCodes.length > 0 ? (
          <View style={styles.field}>
            {splitCodes.map((c, i) => (
              <View key={c} style={styles.splitRow}>
                <View style={styles.splitText}>
                  <Text style={styles.label}>{t('receive.splitLine', { bin: c, qty: f.qty(chunkAt(draftQuantity(draft), perBin, i)) })}</Text>
                  {exceedsCapacity(freeByBin[c], chunkAt(draftQuantity(draft), perBin, i)) ? (
                    <Text style={styles.capWarn}>{t('receive.capacityWarn', { free: f.qty(freeByBin[c] ?? 0), qty: f.qty(chunkAt(draftQuantity(draft), perBin, i)) })}</Text>
                  ) : null}
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('receive.removeBin', { bin: c })}
                  onPress={() => setSplitCodes((codes) => codes.filter((x) => x !== c))}
                  style={styles.splitRemove}
                  hitSlop={8}
                >
                  <Text style={styles.splitRemoveLabel}>✕</Text>
                </Pressable>
              </View>
            ))}
            <Text style={styles.help}>
              {t('receive.splitTotal', {
                total: f.qty(distSummary(draftQuantity(draft), perBin, splitCodes.length).total),
                left: f.qty(distSummary(draftQuantity(draft), perBin, splitCodes.length).left),
              })}
            </Text>
            <View style={styles.row}>
              <BigButton label={t('receive.splitConfirm')} fullWidth={false} onPress={confirmSplit} />
            </View>
          </View>
        ) : null}
        <View style={styles.row}>
          <BigButton
            label={t('common.back')}
            variant="secondary"
            onPress={() => {
              setAskTarget(false)
              setTargetError(null)
            }}
          />
          <BigButton label={t('common.cancel')} variant="danger" onPress={closeDraft} />
        </View>
      </KeyboardScreen>
    )
  }

  // Paso 3: capturando cantidad/lote/series de un producto ya escaneado.
  if (draft) {
    // empaque del producto (Caja de 12): la calculadora cuenta por cajas y aquí se lee «= 24 Caja + 2»; lo recibido sigue en unidades
    const pack = findProductPack({ publicId: draft.productPublicId, sku: draft.sku }, 'receiving')
    const split = pack ? splitByPack(Number(draft.qtyText.replace(',', '.')) || 0, pack) : null
    const packHint = pack ? (split ? t('receive.packSplit', { packs: split.packs, name: pack.name, loose: split.loose }) : t('receive.packInfo', { pack: packLabel(pack, t('calc.of')) })) : null
    // Lote 262: qué le falta al lote (número / vencimiento / vencimiento válido) y el aviso de vencido o por vencer
    const lotIssue = lotBlock(draft, f.settings)
    const expiryIso = requiresLot(draft) ? draftExpiry(draft, f.settings) || null : null
    const warning = expiryWarning(expiryIso, f.today())
    return (
      <KeyboardScreen contentContainerStyle={styles.fill}>
        <Text style={styles.title}>{draft.productName}</Text>
        <Text style={styles.help}>{draft.sku}</Text>
        {!direct && stagingBinCode ? <Text style={styles.hint} testID="receive-staging-bin">{t('receive.stagingBin', { bin: stagingBinCode })}</Text> : null}

        {requiresSerials(draft) ? (
          <View style={styles.field}>
            <ScanField
              label={t('receive.serialsLabel')}
              onSubmit={(code) => {
                setDraft((d) => (d ? addSerial(d, code) : d))
                          }}
            />
            <LineList
              items={draft.serials.map((s) => ({ id: s, title: s }))}
              onRemove={(id) => setDraft((d) => (d ? removeSerial(d, String(id)) : d))}
              removeLabel={t('common.remove')}
            />
          </View>
        ) : (
          <View style={styles.field}>
            <Text style={styles.label}>{t('receive.qtyLabel')}</Text>
            <QuantityField
              autoFocus
              value={draft.qtyText}
              onChangeText={(v) => setDraft((d) => (d ? { ...d, qtyText: v } : d))}
              style={styles.input}
              accessibilityLabel={t('receive.qtyLabel')}
              pack={pack}
            />
            {packHint ? <Text style={styles.help}>{packHint}</Text> : null}
          </View>
        )}

        {/* 2026-10-08: «Vinieron unidades dañadas» → cantidad dañada y razón (lista; «Otra» pide escribirla), uno al lado del otro. */}
        {!requiresSerials(draft) ? (
          <View style={styles.field}>
            <Pressable
              accessibilityRole="checkbox"
              accessibilityState={{ checked: draft.damaged }}
              accessibilityLabel={t('receive.damageCheck')}
              testID="receive-damage-check"
              onPress={() => setDraft((d) => (d ? { ...d, damaged: !d.damaged } : d))}
              style={styles.checkRow}
            >
              <View style={[styles.box, draft.damaged && styles.boxOn]}>{draft.damaged ? <Text style={styles.boxMark}>✓</Text> : null}</View>
              <Text style={styles.label}>{t('receive.damageCheck')}</Text>
            </Pressable>
            {draft.damaged ? (
              <>
                <View style={styles.row}>
                  <View style={[styles.field, styles.half]}>
                    <Text style={styles.label}>{t('receive.damagedQtyLabel')}</Text>
                    <KeyboardInput
                      autoFocus
                      value={draft.damagedQtyText}
                      onChangeText={(v) => setDraft((d) => (d ? { ...d, damagedQtyText: v } : d))}
                      keyboardType="decimal-pad"
                      style={styles.input}
                      accessibilityLabel={t('receive.damagedQtyLabel')}
                    />
                  </View>
                  <View style={[styles.field, styles.half]}>
                    <Text style={styles.label}>{t('receive.damageCauseLabel')}</Text>
                    <CauseSelect
                      testID="receive-damage-cause"
                      value={draft.damageCause}
                      onChange={(code) => setDraft((d) => (d ? { ...d, damageCause: code } : d))}
                      placeholder={t('receive.damageCausePlaceholder')}
                      label={t('receive.damageCauseLabel')}
                    />
                  </View>
                </View>
                {draft.damageCause === DAMAGE_CAUSE_OTHER ? (
                  <View style={styles.field}>
                    <Text style={styles.label}>{t('receive.damageNoteLabel')}</Text>
                    <KeyboardInput
                      value={draft.damageNote}
                      onChangeText={(v) => setDraft((d) => (d ? { ...d, damageNote: v } : d))}
                      maxLength={300}
                      style={styles.input}
                      accessibilityLabel={t('receive.damageNoteLabel')}
                    />
                  </View>
                ) : null}
              </>
            ) : null}
          </View>
        ) : null}

        {requiresLot(draft) ? (
          <>
            <View style={styles.field}>
              <Text style={styles.label}>{t('receive.lotLabel')}</Text>
              <KeyboardInput
                value={draft.lot}
                onChangeText={(v) => setDraft((d) => (d ? { ...d, lot: v } : d))}
                style={[styles.input, lotIssue === 'lot' && styles.inputMissing]}
                accessibilityLabel={t('receive.lotLabel')}
                testID="receive-lot"
              />
              {lotIssue === 'lot' ? <Text style={styles.error}>{t('receive.lotRequired')}</Text> : null}
            </View>
            <View style={styles.field}>
              <Text style={styles.label}>{t('receive.expiryLabel')}</Text>
              <View style={styles.dateRow}>
                <View style={styles.dateGrow}>
                  <KeyboardInput
                    value={draft.expiry}
                    onChangeText={(v) => setDraft((d) => (d ? { ...d, expiry: v } : d))}
                    // tocar el campo vacío abre el calendario (con el lector o el teclado físico se sigue escribiendo igual)
                    onPressIn={() => {
                      if (!draft.expiry.trim()) setExpiryCalendar(true)
                    }}
                    placeholder={f.datePlaceholder()}
                    placeholderTextColor={colors.muted}
                    style={[styles.input, (lotIssue === 'expiryRequired' || lotIssue === 'expiryInvalid') && styles.inputMissing]}
                    accessibilityLabel={t('receive.expiryLabel')}
                    testID="receive-expiry"
                  />
                </View>
                <CalendarButton label={t('receive.expiryLabel')} onPress={() => setExpiryCalendar(true)} testID="receive-expiry-calendar" />
              </View>
              {expiryCalendar ? (
                <CalendarModal
                  title={t('receive.expiryLabel')}
                  value={f.parseDate(draft.expiry) ?? ''}
                  onPick={(iso) => {
                    setDraft((d) => (d ? { ...d, expiry: f.date(iso) } : d))
                    setExpiryCalendar(false)
                  }}
                  onClear={() => {
                    setDraft((d) => (d ? { ...d, expiry: '' } : d))
                    setExpiryCalendar(false)
                  }}
                  onClose={() => setExpiryCalendar(false)}
                  testID="receive-expiry-picker"
                />
              ) : null}
              {/* región y formatos: la fecha se escribe en el orden de la compañía (o en ISO). Lote 262: obligatoria en producto por lote */}
              {lotIssue === 'expiryInvalid' ? <Text style={styles.error}>{t('receive.expiryInvalid', { format: f.datePlaceholder() })}</Text> : null}
              {lotIssue === 'expiryRequired' ? <Text style={styles.error}>{t('receive.expiryRequired')}</Text> : null}
              {/* Lote 262 (decisión 4): vencido o a 30 días o menos solo se avisa; no bloquea */}
              {warning ? (
                <Text style={styles.warnText} testID="receive-expiry-warning">
                  {warning.kind === 'expired'
                    ? t('receive.expiryPast', { date: f.date(expiryIso ?? '') })
                    : t('receive.expirySoon', { days: warning.days, date: f.date(expiryIso ?? '') })}
                </Text>
              ) : null}
            </View>
          </>
        ) : null}

        <View style={styles.row}>
          <BigButton label={t('common.cancel')} variant="secondary" onPress={closeDraft} />
          <BigButton label={t(direct ? 'common.next' : 'receive.addLine')} onPress={addCurrentLine} disabled={!canAddLine(draft)} />
        </View>
      </KeyboardScreen>
    )
  }

  // Paso 2: recibo abierto, escaneando productos y viendo lo ya capturado. ScrollView (no View, como los otros dos
  // pasos): el ScanField se reenfoca tras cada línea agregada y, con el teclado abierto, tapaba Confirmar/Cancelar.
  return (
    <KeyboardScreen contentContainerStyle={styles.fill}>
      <Text style={styles.title}>
        {openReceipt.doc
          ? t(openReceipt.doc.kind === 'asn' ? 'receive.docLabelAsn' : 'receive.docLabelPo', {
              number: batchLabels,
              reference: batchLabels,
            })
          : t('receive.startBlind')}
      </Text>
      <Text style={[styles.help, receiptDate < today && styles.warnText]} testID="receive-date-chosen">
        {t('receive.dateChosen', { day: dayLabel(receiptDate, today), date: f.date(receiptDate) })}
      </Text>
      {docProgress ? (
        <View testID="receive-doc-progress">
          <Text style={styles.label}>{t('receive.docProgressTitle')}</Text>
          {docProgress.map((l, i) => (
            <Text key={i} style={styles.help}>
              {t('receive.docProgressLine', { sku: l.sku, posted: f.qty(l.postedQty), expected: f.qty(l.expectedQty) })}
            </Text>
          ))}
        </View>
      ) : null}
      <ScanField label={t('receive.scanProductLabel')} help={t('receive.scanProductHelp')} error={productError} onSubmit={scanProduct} pick={docProductIds ? undefined : 'product'} onlyProductIds={docProductIds} />
      {expected.length > 0 ? (
        <View style={styles.field} testID="receive-expected">
          <Text style={styles.label}>{t('receive.expectedTitle')}</Text>
          <Text style={styles.help}>{t('receive.expectedHelp')}</Text>
          {expected.map((l, i) => {
            const captured = openReceipt.lines.filter((x) => x.productPublicId === l.productPublicId).reduce((n, x) => n + x.receivedQty, 0)
            const left = Math.max(l.expectedQty - l.postedQty - captured, 0)
            return (
              <Pressable
                key={`${l.productPublicId}-${i}`}
                accessibilityRole="button"
                accessibilityLabel={t('receive.expectedPick', { sku: l.sku })}
                onPress={() => scanProduct(l.sku)}
                style={[styles.suggestCard, captured > 0 && left <= 0 && styles.expectedDone]}
                testID={`receive-expected-${l.sku}`}
              >
                <Text style={styles.label}>
                  {captured > 0 && left <= 0 ? '✓ ' : ''}
                  {l.sku} · {l.productName}
                </Text>
                <Text style={styles.help}>
                  {t('receive.expectedLine', { expected: f.qty(l.expectedQty), received: f.qty(l.postedQty + captured), left: f.qty(left) })}
                  {l.lotNumber ? ' · ' + l.lotNumber : ''}
                </Text>
              </Pressable>
            )
          })}
        </View>
      ) : null}
      <Text style={styles.label}>{t('receive.linesTitle')}</Text>
      <LineList
        items={openReceipt.lines.map((l, i) => ({
          id: openReceipt.lineRows[i].id,
          title: t('receive.lineQty', { qty: l.receivedQty, sku: l.sku }),
          subtitle:
            [
              l.lotNumber,
              l.lotNumber && l.expiryDate ? t('receive.lineExpiry', { date: f.date(l.expiryDate) }) : null,
              l.targetBinCode ? t('receive.lineTarget', { bin: l.targetBinCode }) : null,
              l.damagedQty > 0 ? t(l.damageDiscard ? 'receive.lineDamagedDiscard' : 'receive.lineDamaged', { qty: f.qty(l.damagedQty) }) : null,
            ]
              .filter(Boolean)
              .join(' · ') || undefined,
        }))}
        onRemove={(id) => {
          // pide confirmar: un toque sin querer no debe borrar lo contado (series o lote incluidos)
          const index = openReceipt.lineRows.findIndex((r) => r.id === Number(id))
          const line = index >= 0 ? openReceipt.lines[index] : null
          Alert.alert(t('receive.removeLineTitle'), t('receive.removeLineBody', { qty: line?.receivedQty ?? '', sku: line?.sku ?? '' }), [
            { text: t('common.no'), style: 'cancel' },
            {
              text: t('common.remove'),
              style: 'destructive',
              onPress: () => {
                removeLocalReceiptLine(Number(id))
                refresh()
              },
            },
          ])
        }}
        removeLabel={t('common.remove')}
        emptyLabel={t('receive.linesTitle')}
      />
      {expected.length > 0 ? (
        <Text style={styles.label} testID="receive-summary">
          {t('receive.summary', {
            expected: f.qty(expected.reduce((n, l) => n + l.expectedQty, 0)),
            received: f.qty(expected.reduce((n, l) => n + l.postedQty, 0) + capturedQty),
            failed: f.qty(openReceipt.lines.reduce((n, l) => n + l.damagedQty, 0)),
          })}
        </Text>
      ) : null}
      {partOk && openReceipt.lines.length > 0 && (
        <>
          <BigButton label={t('receive.receivePart')} variant="secondary" onPress={receivePart} />
          <Text style={styles.help}>{t('receive.receivePartHelp')}</Text>
        </>
      )}
      <BigButton
        label={t('receive.confirmReceipt')}
        onPress={confirmReceipt}
        disabled={openReceipt.lines.length === 0 || (direct && linesMissingTarget(openReceipt.lines) > 0)}
      />
      <Text style={styles.help}>{t(direct ? 'receive.confirmHelpDirect' : 'receive.confirmHelp')}</Text>
      {stagingFull && <Text style={styles.warnText}>{t('receive.stagingFull', { qty: f.qty(capturedQty), free: f.qty(stagingFree ?? 0) })}</Text>}
      <BigButton label={t('receive.cancelReceipt')} variant="danger" onPress={cancelReceipt} />
    </KeyboardScreen>
  )
}

const styles = StyleSheet.create({
  fill: { flexGrow: 1, backgroundColor: colors.bg, padding: spacing.lg, gap: spacing.md },
  title: { color: colors.text, fontSize: fontSize.title, fontWeight: '700' },
  label: { color: colors.text, fontSize: fontSize.label, fontWeight: '600' },
  help: { color: colors.muted, fontSize: fontSize.message },
  truckBox: { gap: spacing.sm, padding: spacing.md, borderRadius: 12, borderWidth: 2, borderColor: colors.brand, backgroundColor: colors.panelAlt },
  suggestCard: { gap: 2, padding: spacing.md, borderRadius: 12, borderWidth: 2, borderColor: colors.brand, backgroundColor: colors.panelAlt },
  expectedDone: { borderColor: colors.line, opacity: 0.7 },
  warnText: { color: colors.warn, fontSize: fontSize.message, fontWeight: '700' },
  hint: { color: colors.warn, fontSize: 18, fontWeight: '700' },
  error: { color: colors.error, fontSize: fontSize.message },
  field: { gap: spacing.xs },
  splitRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  splitText: { flex: 1, gap: 2 },
  capWarn: { color: colors.warn, fontSize: fontSize.listSubtitle, fontWeight: '700' },
  splitRemove: { minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: colors.panelAlt },
  splitRemoveLabel: { color: colors.error, fontSize: 22, fontWeight: '700' },
  modeBtn: {
    flex: 1,
    minHeight: 56,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: colors.line,
    backgroundColor: colors.panelAlt,
  },
  modeBtnOn: { borderColor: colors.brand },
  modeText: { color: colors.text, fontSize: fontSize.label, fontWeight: '600', textAlign: 'center' },
  // Pega el botón al borde inferior cuando el contenido es corto (el contenedor del ScrollView crece: flexGrow 1).
  bottom: { marginTop: 'auto' },
  row: { flexDirection: 'row', gap: spacing.md },
  half: { flex: 1 },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 56 },
  box: { width: 32, height: 32, borderRadius: 8, borderWidth: 2, borderColor: colors.line, backgroundColor: colors.panelAlt, alignItems: 'center', justifyContent: 'center' },
  boxOn: { borderColor: colors.brand, backgroundColor: colors.brand },
  boxMark: { color: colors.onStrong, fontSize: 20, fontWeight: '700' },
  // Lote 262: campo obligatorio vacío o mal escrito (borde de error de la paleta)
  inputMissing: { borderColor: colors.error },
  // vencimiento: el campo (con su botón del teclado) y, al lado, el botón del calendario
  dateRow: { flexDirection: 'row', alignItems: 'stretch', gap: spacing.sm },
  dateGrow: { flex: 1, minWidth: 0 },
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
