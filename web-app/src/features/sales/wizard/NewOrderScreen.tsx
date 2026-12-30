// Lote 223 (P3 del pedido de vendedores) — el PEDIDO GUIADO web (`/sales-orders/new-order`, sales.create, módulo SALES_ORDERS): pantalla completa con cuatro
// pasos y su barra de progreso (Cliente → Productos → Entrega → Autorización). «Siguiente» guarda el BORRADOR de la orden de venta con el paso (POST la primera
// vez, PATCH después; el servidor valida lo que el paso exige) y la dirección queda con `?order=<publicId>`: si el teléfono se apaga, el pedido está en Órdenes de
// venta como borrador y al volver a abrir la dirección se retoma donde iba. «Enviar pedido» sube la firma dibujada, pide la contraseña (y el código MFA si la
// cuenta lo tiene) y solicita con POST /submit; si falta inventario (409) o se pasa del crédito (422) abre el diálogo de faltante de siempre, que repite el
// envío con la misma contraseña. Al final, la pantalla con el número OV-#####, el total y «Nuevo pedido».
// Lote 257: si el cliente tiene facturas vencidas y la regla bloquea (422 overdue_blocked) se abre el mismo diálogo, con el aviso y, para quien tiene
// orders.overdue_override, «Autorizar y solicitar» (reenvía con overrideOverdue). Un aviso que deja seguir (WARN) sale en la pantalla final.
// Lote 258: quien no puede autorizar ve «Pedir autorización» en ese diálogo; al pedirla se abre la orden (pendiente, en solo lectura) en Órdenes de venta.
// Lote 260: la forma de pago sigue la regla del perfil del cliente (catálogo del pedido: lista corta, completa y si puede aflojar); una más flexible exige el motivo
// antes de «Siguiente», y el 403 / 400 del servidor se muestran tal cual en el campo (se vuelve al paso Cliente si hace falta).
// Lote 261: al llegar al paso de enviar (y al cambiar de sesión o de cliente) se consulta `submit-auth` y se pide solo lo que hace falta: con WINDOW y la sesión
// verificada «Enviar pedido» manda `authMethod = SESSION` sin pedir nada (si el servidor responde 403 aal2_required o 400 en authMethod, cae sola a la ventana de
// la contraseña y reintenta); con TRUSTED_NETWORK desde la red de confianza, solo la contraseña; si no, lo de siempre. Sin respuesta, lo de siempre.
import { useContext, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Can, useCan } from '../../../kernel/access'
import { useEntryMode } from '../entryMode'
import { SessionContext } from '../../../app/session'
import { applyProblemDetails, toApiError } from '../../../kernel/api/problem'
import { useFormat } from '../../../kernel/format'
import { useT } from '../../../kernel/i18n'
import { ConfirmDialog, hasInk, signatureToPng, Spinner, toast, type SignatureStroke } from '../../../kernel/ui'
import { useClient } from '../../clients/api'
import { AvailabilityDialog } from '../OrderModal'
import { OverdueWarnNotice } from '../overdue/OverdueNotice'
import { overdueWarning } from '../overdue/overdueRules'
import { paymentTermSubmitNotice } from '../authorizations/salesAuthRules'
import { useSalesMutations, useSalesOrder, useSalesStock, type SalesAvailabilityDto, type SalesOrderDto, type SalesOrderRequest } from '../salesApi'
import { anyBackorder, orderKitPieces, orderWarehouseId, showWarehouseField, stockWarehouses } from '../stockRules'
import { AuthorizationStep, SubmitPasswordModal } from './AuthorizationStep'
import { ClientStep } from './ClientStep'
import { DeliveryStep } from './DeliveryStep'
import { CartBar, ProductsStep } from './ProductsStep'
import { needsPaymentNote, paymentPolicy, paymentServerErrors, type PaymentServerErrors, type StoredPayment } from '../paymentChoice'
import { catalogItemOf } from './priceSource'
import { useSalesCatalog, useSubmitAuth, useWizardMutations, type SalesCatalogDto } from './wizardApi'
import { sessionSubmitRejected, submitAuthPlan } from './submitAuthRules'
import {
  emptyWizard,
  firstInvalidStep,
  isPaymentChanged,
  orderSummary,
  resumeStep,
  stateFromDraft,
  stepError,
  stepIndex,
  stepRequest,
  submitOutcome,
  WIZARD_STEPS,
  withClient,
  withClientPayment,
  syncCart,
  withServerPrices,
  type StepContext,
  type WizardErrorKey,
  type WizardState,
  type WizardStep,
} from './wizardRules'
import '../sales.css'
import './wizard.css'

type SubmitError = { message: string; field: 'password' | 'mfaCode' | null }
/** Cómo se confirma el envío en curso (se repite igual desde el diálogo de faltante). */
type SubmitCredentials = { method: 'SESSION' } | { method: 'PASSWORD'; password: string; mfaCode: string }

export default function NewOrderScreen() {
  const t = useT()
  const f = useFormat()
  const [params, setParams] = useSearchParams()
  // el borrador que se retoma es el de la dirección al ENTRAR; el `?order=` que pone el primer guardado no vuelve a cargarlo
  const [resumeId] = useState(() => params.get('order'))
  const resumed = useSalesOrder(resumeId)
  const [resumeDone, setResumeDone] = useState(resumeId === null)
  const session = useContext(SessionContext)
  const mfa = session?.me?.mfaEnabled ?? false
  const sessionKey = `${session?.tenantId ?? ''}:${session?.me?.userId ?? ''}`
  const navigate = useNavigate()
  const { remove } = useSalesMutations()
  const [deleting, setDeleting] = useState(false)
  const [, setEntryMode] = useEntryMode()   // abrir el formulario completo lo deja como el modo de esta persona
  // y ENTRAR al asistente lo deja como el suyo: solo al montar (si dependiera de setEntryMode, al pulsar «Cambiar al formulario» el efecto lo volvería a poner en «asistente»)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { setEntryMode('wizard') }, [])

  const [state, setState] = useState<WizardState>(emptyWizard)
  const [step, setStep] = useState<WizardStep>('CLIENT')
  const [saved, setSaved] = useState<SalesOrderDto | null>(null)
  const [strokes, setStrokes] = useState<SignatureStroke[]>([])
  const [sigDirty, setSigDirty] = useState(false)
  const [stepErr, setStepErr] = useState<WizardErrorKey | null>(null)
  const [serverErr, setServerErr] = useState<string | null>(null)
  const [payErrs, setPayErrs] = useState<PaymentServerErrors>({})
  const [prefillFor, setPrefillFor] = useState<string | null>(null)
  const [recalculating, setRecalculating] = useState(false)
  const [preparing, setPreparing] = useState(false)
  const [passwordOpen, setPasswordOpen] = useState(false)
  const [submitErr, setSubmitErr] = useState<SubmitError | null>(null)
  // Lote 261: qué pide la ventana de la contraseña (código sí/no, red de confianza) y el aviso si se esperaba enviar sin pedir nada
  const [passwordAsk, setPasswordAsk] = useState<{ mfa: boolean; trustedNetwork: boolean }>({ mfa: false, trustedNetwork: false })
  const [sessionNotice, setSessionNotice] = useState<string | null>(null)
  const [checking, setChecking] = useState<{ order: SalesOrderDto; check: SalesAvailabilityDto } | null>(null)
  const [done, setDone] = useState<SalesOrderDto | null>(null)
  const credentials = useRef<SubmitCredentials | null>(null)
  // Lote 261: la respuesta de submit-auth con la que el servidor rechazó SESSION (por su `dataUpdatedAt`): con ella ya no se intenta sin contraseña
  const [sessionFailedAt, setSessionFailedAt] = useState<number | null>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const firstRender = useRef(true)

  const { create, update, signature, removeSignature, availability, submit } = useWizardMutations()
  const client = useClient(state.clientPublicId, true)
  // Lote 235 (Luis): la orden conserva su almacén (uno por orden). Con un solo almacén activo no se pregunta; con varios, el campo sale en el paso Cliente ya
  // escogido con el PRINCIPAL (se puede cambiar). De ese almacén sale el «Disponible: N» de cada producto, el distintivo de backorder y la nota de otros almacenes.
  const stock = useSalesStock()
  const needsWarehouse = showWarehouseField(stock.data)
  const warehouseId = orderWarehouseId(stock.data, state.warehousePublicId)
  const requiresSignature = client.data?.requireOrderSignature ?? saved?.terms?.clientRequiresSignature ?? false
  const hasSavedSignature = !!saved?.terms?.signatureFilePublicId && !sigDirty
  // Lote 260: la regla de la forma de pago del cliente (la forma ya guardada en el borrador, para ESE cliente, no se vuelve a revisar si no cambia)
  const catalog = useSalesCatalog(state.clientPublicId)
  const clientCatalog = state.clientPublicId && !catalog.isPlaceholderData ? catalog.data : undefined
  const [syncedCatalog, setSyncedCatalog] = useState<SalesCatalogDto | null>(null)
  const stored: StoredPayment | null = saved && saved.clientPublicId === state.clientPublicId && saved.terms?.paymentMethod
    ? { method: saved.terms.paymentMethod, term: saved.terms.paymentTerm ?? '', methodLabel: saved.terms.paymentMethodLabel, termLabel: saved.terms.paymentTermLabel }
    : null
  const policy = paymentPolicy(clientCatalog, stored)
  const paymentNoteNeeded = needsPaymentNote(policy, state.paymentMethod, state.paymentTerm, stored)
  const canPrice = useCan('sales.price')   // 2026-12-15 (requerimiento 7): sin él, un ajuste del vendedor solo baja (hasta el mínimo)
  const ctx: StepContext = { requiresSignature, hasSignature: hasInk(strokes) || hasSavedSignature, paymentNoteNeeded, canPrice }
  const physicalId = client.data?.physicalAddress?.isActive === false ? null : client.data?.physicalAddress?.publicId ?? null
  const idx = stepIndex(step)
  // Lote 261: qué pedirá «Enviar pedido» (se consulta al abrir el paso de enviar; un error o sin respuesta = lo de siempre)
  const submitAuth = useSubmitAuth(step === 'AUTHORIZATION' && !done, sessionKey, state.clientPublicId)
  const submitAuthInfo = submitAuth.isSuccess ? submitAuth.data : null
  const sessionFailed = sessionFailedAt !== null && sessionFailedAt === submitAuth.dataUpdatedAt
  const submitPlan = submitAuthPlan(submitAuthInfo, { mfaEnabled: mfa, sessionFailed })
  const busy = create.isPending || update.isPending || signature.isPending || removeSignature.isPending || preparing

  const change = (next: (s: WizardState) => WizardState) => {
    setStepErr(null)
    setPayErrs({})
    setState(next)
  }

  /** Error del servidor al guardar: el título abajo y, si es de la forma de pago (403 / 400 del Lote 260), el mensaje tal cual en su campo, en el paso Cliente. */
  const showServerError = (e: unknown) => {
    const p = applyProblemDetails(e)
    setServerErr(p.title)
    const pay = paymentServerErrors(p.errors)
    setPayErrs(pay)
    if ((pay.paymentMethod || pay.paymentChangeNote) && step !== 'CLIENT') setStep('CLIENT')
  }

  // retomar un borrador (`?order=`): solo uno que siga en borrador (se ajusta el estado al llegar la orden, sin efecto)
  if (!resumeDone && resumed.data) {
    const dto = resumed.data
    setResumeDone(true)
    if ((dto.status ?? '').toUpperCase() === 'DRAFT') {
      setState(stateFromDraft(dto))
      setSaved(dto)
      setStep(resumeStep(dto))
    } else {
      setServerErr(t('salesWizard.resumeNotDraft', { number: dto.number ?? '' }))
    }
  }

  // 2026-12-30: al llegar el catálogo del cliente (cambió el cliente, se retomó un borrador), el carrito toma su precio y su regla de paquete, que van juntos
  if (clientCatalog && clientCatalog !== syncedCatalog) {
    setSyncedCatalog(clientCatalog)
    setState((s) => {
      const cart = syncCart(s.cart, (id) => catalogItemOf(clientCatalog, id))
      return cart === s.cart ? s : { ...s, cart }
    })
  }

  // la forma de pago se prellena con la del cliente al escogerlo (no al retomar: el borrador conserva la suya)
  if (prefillFor && client.data?.publicId === prefillFor) {
    const term = client.data.paymentTerm
    setPrefillFor(null)
    setState((s) => (s.clientPublicId === prefillFor ? withClientPayment(s, term) : s))
  }

  // al cambiar de paso, el foco va al paso nuevo (lectores de pantalla y teclado) y la vista vuelve arriba
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false
      return
    }
    bodyRef.current?.focus()
  }, [step, done])

  const pickClient = (publicId: string | null, label: string) => {
    setStepErr(null)
    setPayErrs({})
    setState((s) => withClient(s, publicId, label))
    setPrefillFor(publicId)
  }

  /** Guarda el borrador con lo que exige `which` y deja los precios y el número que devolvió el servidor. */
  const save = async (which: WizardStep, s: WizardState): Promise<SalesOrderDto> => {
    // con varios almacenes viaja el que se ve escogido (el principal por omisión); con uno solo el servidor lo pone
    const body = stepRequest(which, needsWarehouse && !s.warehousePublicId ? { ...s, warehousePublicId: warehouseId } : s) as SalesOrderRequest
    const dto = s.orderPublicId ? await update.mutateAsync({ id: s.orderPublicId, body }) : await create.mutateAsync(body)
    setSaved(dto)
    setState((cur) => ({ ...cur, orderPublicId: dto.publicId ?? cur.orderPublicId, number: dto.number ?? cur.number, cart: withServerPrices(cur.cart, dto.lines, dto.linePrices) }))
    if (!s.orderPublicId && dto.publicId) setParams({ order: dto.publicId }, { replace: true })
    return dto
  }

  const goNext = async () => {
    setServerErr(null)
    const err = stepError(step, state, ctx)
    if (err) return setStepErr(err)
    let s = state
    // a la entrega se llega con la dirección física del cliente ya escogida (se puede cambiar)
    if (step === 'PRODUCTS' && s.deliveryMode === 'DELIVERY' && !s.consigneePublicId && physicalId) s = { ...s, consigneePublicId: physicalId }
    if (s !== state) setState(s)
    try {
      await save(step, s)
      setStep(WIZARD_STEPS[idx + 1])
    } catch (e) {
      showServerError(e)
    }
  }

  const goBack = () => {
    setStepErr(null)
    setServerErr(null)
    setPayErrs({})
    if (idx > 0) setStep(WIZARD_STEPS[idx - 1])
  }

  const goTo = (target: WizardStep) => {
    if (stepIndex(target) >= idx) return
    setStepErr(null)
    setServerErr(null)
    setStep(target)
  }

  /** Entrega o consignatario cambiados: se guarda el borrador para que el servidor vuelva a calcular el envío. */
  const recalc = async (patch: Partial<WizardState>) => {
    setStepErr(null)
    setServerErr(null)
    const s = { ...state, ...patch }
    setState(s)
    if (!s.orderPublicId) return
    setRecalculating(true)
    try {
      await save('PRODUCTS', s)
    } catch (e) {
      showServerError(e)
    } finally {
      setRecalculating(false)
    }
  }

  /** La firma dibujada sube como PNG (o se quita si se borró); el nombre de quien autoriza va con ella. */
  const syncSignature = async (id: string) => {
    if (!sigDirty) return
    if (hasInk(strokes)) {
      const file = await signatureToPng(strokes)
      setSaved(await signature.mutateAsync({ id, file, authorizedByName: state.authorizedByName.trim() }))
    } else if (saved?.terms?.signatureFilePublicId) {
      setSaved(await removeSignature.mutateAsync(id))
    }
    setSigDirty(false)
  }

  const startSubmit = async () => {
    setServerErr(null)
    const bad = firstInvalidStep(state, ctx)
    if (bad) {
      setStep(bad.step)
      setStepErr(bad.error)
      return
    }
    setPreparing(true)
    try {
      const dto = await save('AUTHORIZATION', state)
      await syncSignature(dto.publicId!)
      setSubmitErr(null)
      setSessionNotice(null)
      // la hora se compara al pulsar: si la verificación ya venció no se intenta sin contraseña
      const plan = submitAuthPlan(submitAuthInfo, { mfaEnabled: mfa, sessionFailed, nowMs: Date.now() })
      if (plan.kind === 'session') await sendWithSession(dto)
      else openPassword(plan.mfa, plan.trustedNetwork)
    } catch (e) {
      showServerError(e)
    } finally {
      setPreparing(false)
    }
  }

  const openPassword = (withMfa: boolean, trustedNetwork: boolean) => {
    setPasswordAsk({ mfa: withMfa, trustedNetwork })
    setPasswordOpen(true)
  }

  /** Lote 261 (WINDOW): envía con la verificación de la sesión; si el servidor ya no la acepta, cae a la contraseña (+ código) y se reintenta desde ahí. */
  const sendWithSession = async (order: SalesOrderDto) => {
    credentials.current = { method: 'SESSION' }
    try {
      await sendDefault(order)
    } catch (e) {
      const err = toApiError(e)
      if (sessionSubmitRejected(err)) {
        credentials.current = null
        setSessionFailedAt(submitAuth.dataUpdatedAt)
        setSessionNotice(t('salesWizard.submitAuth.sessionExpired'))
        openPassword(mfa, false)
        return
      }
      if (!(await toAvailability(err, order))) {
        credentials.current = null
        setServerErr(err.title)
      }
    }
  }

  /** Faltante, crédito o vencido: el diálogo de siempre, que repite el envío con la misma confirmación. Devuelve false si no era uno de esos. */
  const toAvailability = async (err: { status?: number; code?: string; errors?: Record<string, string[]> }, order: SalesOrderDto | null): Promise<boolean> => {
    const outcome = submitOutcome(err)
    if (outcome !== 'shortage' && outcome !== 'credit' && outcome !== 'overdue') return false
    try {
      const check = await availability.mutateAsync(state.orderPublicId!)
      setPasswordOpen(false)
      setChecking({ order: order ?? saved!, check })
    } catch (e2) {
      const title = applyProblemDetails(e2).title
      if (passwordOpen) setSubmitErr({ message: title, field: null })
      else setServerErr(title)
    }
    return true
  }

  /** Lote 235: si alguna línea pasa de lo disponible, el vendedor ya vio el distintivo «Backorder: N» al capturar: se envía con backorder sin volver a preguntar. */
  const sendDefault = (order: SalesOrderDto | null) =>
    send(anyBackorder(stock.data, warehouseId, state.cart.map((l) => ({ ...l, components: orderKitPieces(l.components, (order ?? saved)?.lines?.find((x) => x.productPublicId === l.productPublicId)) }))), false)

  /** POST /submit con la confirmación que se tiene en memoria (contraseña o, Lote 261, la sesión); lanza el error tal cual (el diálogo de faltante lo muestra). */
  const send = async (allowBackorder: boolean, overrideCredit: boolean, overrideOverdue = false) => {
    const id = state.orderPublicId!
    const c: SubmitCredentials = credentials.current ?? { method: 'PASSWORD', password: '', mfaCode: '' }
    const flags = { allowBackorder: allowBackorder || undefined, overrideCredit: overrideCredit || undefined, overrideOverdue: overrideOverdue || undefined }
    const dto = await submit.mutateAsync({
      id,
      body: c.method === 'SESSION'
        ? { authMethod: 'SESSION', ...flags }
        : { authMethod: 'PASSWORD', password: c.password, mfaCode: passwordAsk.mfa && c.mfaCode ? c.mfaCode : undefined, ...flags },
    })
    credentials.current = null
    setDone(dto)
    return dto
  }

  const confirmPassword = async (password: string, mfaCode: string) => {
    credentials.current = { method: 'PASSWORD', password, mfaCode }
    setSubmitErr(null)
    try {
      await sendDefault(null)
      setPasswordOpen(false)
    } catch (e) {
      const err = toApiError(e)
      const outcome = submitOutcome(err)
      if (outcome === 'password' || outcome === 'mfa') return setSubmitErr({ message: err.title, field: outcome === 'mfa' ? 'mfaCode' : 'password' })
      // la contraseña ya se verificó: el diálogo de faltante repite con ella (backorder, crédito o vencido autorizado)
      if (await toAvailability(err, null)) return
      setSubmitErr({ message: err.title, field: null })
    }
  }

  const startOver = () => {
    setState(emptyWizard())
    setSaved(null)
    setStrokes([])
    setSigDirty(false)
    setStepErr(null)
    setServerErr(null)
    setPayErrs({})
    setDone(null)
    setChecking(null)
    setSessionFailedAt(null)
    setSessionNotice(null)
    setStep('CLIENT')
    setParams({}, { replace: true })
  }

  const header = (
    <div className="head">
      <div>
        <h1>{t('salesWizard.title')}</h1>
        <p>{state.number ? t('salesWizard.draftNumber', { number: state.number }) : t('salesWizard.subtitle')}</p>
      </div>
      <div className="act">
        {/* mientras sea borrador se puede seguir en el formulario completo: el borrador ya está guardado en el servidor (cada paso lo guarda) */}
        <Link className="btn" to={saved?.publicId ? `/sales-orders?order=${encodeURIComponent(saved.publicId)}` : '/sales-orders?new=1'} onClick={() => setEntryMode('full')}>{t('salesWizard.switchToFull')}</Link>
        {/* Lote 239: un borrador guardado SIN productos fue un error: se borra (no se cancela) */}
        {saved?.publicId && (saved.lines?.length ?? 0) === 0 && (
          <Can perm="sales.create">
            <button type="button" className="btn danger" onClick={() => setDeleting(true)}>{t('sales.deleteDraft')}</button>
          </Can>
        )}
        <Link className="btn" to="/sales-orders">{t('salesWizard.exit')}</Link>
      </div>
      <ConfirmDialog
        open={deleting}
        title={t('sales.deleteDraftTitle', { number: saved?.number ?? '' })}
        message={t('sales.deleteDraftBody')}
        confirmLabel={t('sales.deleteDraft')}
        tone="danger"
        onConfirm={async () => {
          await remove.mutateAsync({ id: saved!.publicId! })
          toast.success(t('sales.deleted', { number: saved?.number ?? '' }))
          setDeleting(false)
          navigate('/sales-orders')
        }}
        onClose={() => setDeleting(false)}
      />
    </div>
  )

  if (!resumeDone) {
    return (
      <div className="wz-screen">
        {header}
        {resumed.isError ? <p className="ferr" role="alert">{applyProblemDetails(resumed.error).title}</p> : <Spinner block label={t('common.loading')} />}
      </div>
    )
  }

  if (done) {
    const sum = orderSummary(done)
    return (
      <div className="wz-screen">
        {header}
        <div className="wz-body" ref={bodyRef} tabIndex={-1}>
          <section className="wz-done" aria-labelledby="wz-done-title">
            <h2 id="wz-done-title">{t('salesWizard.done.title')}</h2>
            <p className="wz-done-number mono">{done.number}</p>
            <dl className="wz-final-sum">
              <div><dt>{t('salesWizard.auth.client')}</dt><dd>{done.clientName}</dd></div>
              {sum.savings > 0 && <div><dt>{t('packDiscount.savings')}</dt><dd className="mono">{f.money(sum.savings)}</dd></div>}
              <div><dt>{t('salesWizard.summary.total')}</dt><dd className="mono">{f.money(sum.total)}</dd></div>
              {sum.pendingConfirm > 0 && (
                <div><dt>{t('salesWizard.partial.summaryPending')}</dt><dd className="mono">{f.money(sum.pendingConfirm)}</dd></div>
              )}
            </dl>
            {sum.pendingConfirm > 0 && <p className="note" role="status">{t('salesWizard.partial.doneNote')}</p>}
            {done.terms?.awaitingClientApproval && <p className="note" role="status">{t('salesWizard.done.awaiting')}</p>}
            {done.hasBackorder && <p className="note" role="status">{t('salesWizard.done.backorder')}</p>}
            {paymentTermSubmitNotice(done) !== null && (
              <p className="note" role="status" data-testid="wz-done-term">{t('salesAuth.term.submitted', { term: paymentTermSubmitNotice(done) })}</p>
            )}
            {overdueWarning(done.overdue) && <OverdueWarnNotice overdue={overdueWarning(done.overdue)!} />}
            <div className="wz-done-actions">
              <button type="button" className="btn flow" onClick={startOver}>{t('salesWizard.done.newOrder')}</button>
              <Link className="btn" to={`/sales-orders?order=${done.publicId ?? ''}`}>{t('salesWizard.done.view')}</Link>
            </div>
          </section>
        </div>
      </div>
    )
  }

  const last = step === 'AUTHORIZATION'
  return (
    <div className="wz-screen">
      {header}
      <nav aria-label={t('salesWizard.progress')}>
        <p className="wz-progress-text">{t('salesWizard.stepOf', { n: idx + 1, total: WIZARD_STEPS.length, name: t(`salesWizard.steps.${step}`) })}</p>
        <div className="wz-bar" role="progressbar" aria-label={t('salesWizard.progress')} aria-valuemin={1} aria-valuemax={WIZARD_STEPS.length} aria-valuenow={idx + 1}>
          <span style={{ width: `${((idx + 1) / WIZARD_STEPS.length) * 100}%` }} />
        </div>
        <ol className="wz-progress">
          {WIZARD_STEPS.map((s, i) => (
            <li key={s} className={i === idx ? 'on' : i < idx ? 'past' : undefined}>
              <button type="button" disabled={i === idx || i > idx + 1 || busy} aria-current={i === idx ? 'step' : undefined} onClick={() => (i === idx + 1 ? void goNext() : goTo(s))}>
                <span className="wz-num" aria-hidden="true">{i + 1}</span>
                <span className="wz-lab">{t(`salesWizard.steps.${s}`)}</span>
              </button>
            </li>
          ))}
        </ol>
      </nav>

      <div className="wz-body" ref={bodyRef} tabIndex={-1}>
        {step === 'CLIENT' && (
          <ClientStep
            state={state}
            onChange={change}
            onPickClient={pickClient}
            client={client.data}
            clientLoading={client.isFetching}
            paymentChanged={!!state.clientPublicId && !!client.data && isPaymentChanged(state, client.data.paymentTerm)}
            paymentPolicy={policy}
            storedPayment={stored}
            paymentErrors={payErrs}
            paymentNoteError={stepErr === 'paymentNoteRequired' || stepErr === 'paymentNoteMax' ? t(`salesWizard.errors.${stepErr}`) : null}
            needsWarehouse={needsWarehouse}
            warehouses={stockWarehouses(stock.data)}
            warehouseId={warehouseId}
            onClientCreated={(c) => {
              setStepErr(null)
              setState((s) => withClientPayment(withClient(s, c.publicId ?? null, `${c.code ?? ''} · ${c.name ?? ''}`), c.paymentTerm))
            }}
          />
        )}
        {step === 'PRODUCTS' && <ProductsStep state={state} onChange={change} stock={stock.data} warehouseId={warehouseId} />}
        {step === 'DELIVERY' && <DeliveryStep state={state} onChange={change} onRecalc={(p) => void recalc(p)} client={client.data} saved={saved} recalculating={recalculating} stock={stock.data} warehouseId={warehouseId} />}
        {step === 'AUTHORIZATION' && (
          <AuthorizationStep
            state={state}
            onChange={change}
            strokes={strokes}
            onStrokes={(next) => {
              setStepErr(null)
              setStrokes(next)
              setSigDirty(true)
            }}
            requiresSignature={requiresSignature}
            hasSavedSignature={hasSavedSignature}
            saved={saved}
            submitPlan={submitPlan}
          />
        )}
      </div>

      <div className="wz-foot">
        {step === 'PRODUCTS' && <CartBar state={state} onChange={change} saved={saved} stock={stock.data} warehouseId={warehouseId} />}
        {stepErr && <p className="ferr" role="alert">{t(`salesWizard.errors.${stepErr}`)}</p>}
        {serverErr && <p className="ferr" role="alert">{serverErr}</p>}
        <div className="wz-nav">
          <button type="button" className="btn" onClick={goBack} disabled={idx === 0 || busy}>{t('salesWizard.back')}</button>
          {last ? (
            <button type="button" className="btn flow" onClick={() => void startSubmit()} disabled={busy}>{busy ? t('salesWizard.saving') : t('salesWizard.send')}</button>
          ) : (
            <button type="button" className="btn flow" onClick={() => void goNext()} disabled={busy}>{busy ? t('salesWizard.saving') : t('salesWizard.next')}</button>
          )}
        </div>
        <p className="help wz-draft-help">{t('salesWizard.draftHelp')}</p>
      </div>

      <SubmitPasswordModal
        key={passwordOpen ? 'open' : 'closed'}
        open={passwordOpen}
        mfa={passwordAsk.mfa}
        trustedNetwork={passwordAsk.trustedNetwork}
        notice={sessionNotice}
        busy={submit.isPending || availability.isPending}
        error={submitErr?.message ?? null}
        field={submitErr?.field ?? null}
        onCancel={() => {
          credentials.current = null
          setPasswordOpen(false)
        }}
        onConfirm={(password, code) => void confirmPassword(password, code)}
      />
      {checking && (
        <AvailabilityDialog
          order={checking.order}
          check={checking.check}
          onRequest={(allowBackorder, overrideCredit, overrideOverdue) => send(allowBackorder, overrideCredit, overrideOverdue)}
          onClose={() => {
            credentials.current = null
            setChecking(null)
          }}
          onDone={() => setChecking(null)}
          onAuthorizationRequested={() => {
            // Lote 258: la orden queda «Pendiente de autorización» (bloqueada para editar): se abre en la ventana de la orden, en solo lectura
            const id = checking.order.publicId ?? ''
            credentials.current = null
            setChecking(null)
            navigate(`/sales-orders?order=${encodeURIComponent(id)}`)
          }}
        />
      )}
    </div>
  )
}
