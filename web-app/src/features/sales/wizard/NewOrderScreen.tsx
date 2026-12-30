// Lote 223 (P3 del pedido de vendedores) — el PEDIDO GUIADO web (`/sales-orders/new-order`, sales.create, módulo SALES_ORDERS): pantalla completa con cuatro
// pasos y su barra de progreso (Cliente → Productos → Entrega → Autorización). «Siguiente» guarda el BORRADOR de la orden de venta con el paso (POST la primera
// vez, PATCH después; el servidor valida lo que el paso exige) y la dirección queda con `?order=<publicId>`: si el teléfono se apaga, el pedido está en Órdenes de
// venta como borrador y al volver a abrir la dirección se retoma donde iba. «Enviar pedido» sube la firma dibujada y solicita con POST /submit; si falta inventario
// (409) o se pasa del crédito (422) abre el diálogo de faltante de siempre, que repite el envío. Al final, la pantalla con el número OV-#####, el total y «Nuevo pedido».
// Lote 257: si el cliente tiene facturas vencidas y la regla bloquea (422 overdue_blocked) se abre el mismo diálogo, con el aviso y, para quien tiene
// orders.overdue_override, «Autorizar y solicitar» (reenvía con overrideOverdue). Un aviso que deja seguir (WARN) sale en la pantalla final.
// Lote 258: quien no puede autorizar ve «Pedir autorización» en ese diálogo; al pedirla se abre la orden (pendiente, en solo lectura) en Órdenes de venta.
// Lote 260: la forma de pago sigue la regla del perfil del cliente (catálogo del pedido: lista corta, completa y si puede aflojar); una más flexible exige el motivo
// antes de «Siguiente», y el 403 / 400 del servidor se muestran tal cual en el campo (se vuelve al paso Cliente si hace falta).
// 2026-12-30 (pedido de Luis): en la web NO se pide contraseña al enviar (`authMethod = WEB`); en el teléfono sí. Un borrador de OTRO vendedor se edita firmando con la
// contraseña (`EditSignatureProvider`); quien no puede editarlo lo ve en la ventana de la orden, en solo lectura.
import { useEffect, useRef, useState } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { Can, useCan } from '../../../kernel/access'
import { useEntryMode } from '../entryMode'
import { applyProblemDetails, toApiError } from '../../../kernel/api/problem'
import { useFormat } from '../../../kernel/format'
import { useT } from '../../../kernel/i18n'
import { ConfirmDialog, Spinner, toast } from '../../../kernel/ui'
import { useClient } from '../../clients/api'
import { EditSignatureProvider } from '../editSignature/EditSignatureProvider'
import { useEditSignature } from '../editSignature/editSignatureContext'
import { editAccess } from '../editSignature/editSignatureRules'
import { OtherSellerNotice } from '../editSignature/OtherSellerNotice'
import { AvailabilityDialog } from '../OrderModal'
import { OverdueWarnNotice } from '../overdue/OverdueNotice'
import { overdueWarning } from '../overdue/overdueRules'
import { paymentTermSubmitNotice } from '../authorizations/salesAuthRules'
import { useSalesMutations, useSalesOrder, useSalesStock, type SalesAvailabilityDto, type SalesOrderDto, type SalesOrderRequest } from '../salesApi'
import { anyBackorder, orderKitPieces, orderWarehouseId, showWarehouseField, stockWarehouses } from '../stockRules'
import { AuthorizationStep } from './AuthorizationStep'
import { ClientStep } from './ClientStep'
import { DeliveryStep } from './DeliveryStep'
import { CartBar, ProductsStep } from './ProductsStep'
import { needsPaymentNote, paymentPolicy, paymentServerErrors, type PaymentServerErrors, type StoredPayment } from '../paymentChoice'
import { catalogItemOf } from './priceSource'
import { useSalesCatalog, useWizardMutations, type SalesCatalogDto } from './wizardApi'
import { useDrawnSignature } from './useDrawnSignature'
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

export default function NewOrderScreen() {
  return (
    <EditSignatureProvider>
      <NewOrder />
    </EditSignatureProvider>
  )
}

function NewOrder() {
  const t = useT()
  const f = useFormat()
  const [params, setParams] = useSearchParams()
  // el borrador que se retoma es el de la dirección al ENTRAR; el `?order=` que pone el primer guardado no vuelve a cargarlo
  const [resumeId] = useState(() => params.get('order'))
  const resumed = useSalesOrder(resumeId)
  const [resumeDone, setResumeDone] = useState(resumeId === null)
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
  const drawn = useDrawnSignature(saved)
  const sign = useEditSignature()
  const [stepErr, setStepErr] = useState<WizardErrorKey | null>(null)
  const [serverErr, setServerErr] = useState<string | null>(null)
  const [payErrs, setPayErrs] = useState<PaymentServerErrors>({})
  const [prefillFor, setPrefillFor] = useState<string | null>(null)
  const [recalculating, setRecalculating] = useState(false)
  const [preparing, setPreparing] = useState(false)
  const [checking, setChecking] = useState<{ order: SalesOrderDto; check: SalesAvailabilityDto } | null>(null)
  const [done, setDone] = useState<SalesOrderDto | null>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const firstRender = useRef(true)

  const { create, update, availability, submit } = useWizardMutations()
  const client = useClient(state.clientPublicId, true)
  // Lote 235 (Luis): la orden conserva su almacén (uno por orden). Con un solo almacén activo no se pregunta; con varios, el campo sale en el paso Cliente ya
  // escogido con el PRINCIPAL (se puede cambiar). De ese almacén sale el «Disponible: N» de cada producto, el distintivo de backorder y la nota de otros almacenes.
  const stock = useSalesStock()
  const needsWarehouse = showWarehouseField(stock.data)
  const warehouseId = orderWarehouseId(stock.data, state.warehousePublicId)
  const requiresSignature = client.data?.requireOrderSignature ?? saved?.terms?.clientRequiresSignature ?? false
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
  const ctx: StepContext = { requiresSignature, hasSignature: drawn.present, paymentNoteNeeded, canPrice }
  const physicalId = client.data?.physicalAddress?.isActive === false ? null : client.data?.physicalAddress?.publicId ?? null
  const idx = stepIndex(step)
  const busy = create.isPending || update.isPending || drawn.busy || submit.isPending || availability.isPending || preparing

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
    if (!(await sign.ensure(saved))) return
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
    if (!s.orderPublicId || !(await sign.ensure(saved))) return
    setRecalculating(true)
    try {
      await save('PRODUCTS', s)
    } catch (e) {
      showServerError(e)
    } finally {
      setRecalculating(false)
    }
  }

  const startSubmit = async () => {
    setServerErr(null)
    const bad = firstInvalidStep(state, ctx)
    if (bad) {
      setStep(bad.step)
      setStepErr(bad.error)
      return
    }
    if (!(await sign.ensure(saved))) return
    setPreparing(true)
    try {
      let order = await save('AUTHORIZATION', state)
      const withSignature = await drawn.sync(order.publicId!, state.authorizedByName)
      if (withSignature) setSaved((order = withSignature))
      try {
        // Lote 235: si alguna línea pasa de lo disponible, el vendedor ya vio el distintivo «Backorder: N» al capturar: se envía con backorder sin volver a preguntar
        const short = anyBackorder(stock.data, warehouseId, state.cart.map((l) => ({ ...l, components: orderKitPieces(l.components, order.lines?.find((x) => x.productPublicId === l.productPublicId)) })))
        await send(short, false)
      } catch (e) {
        // faltante, crédito o vencido: el diálogo de siempre, que repite el envío
        if (submitOutcome(toApiError(e)) === 'other') throw e
        setChecking({ order, check: await availability.mutateAsync(order.publicId!) })
      }
    } catch (e) {
      showServerError(e)
    } finally {
      setPreparing(false)
    }
  }

  /** POST /submit; lanza el error tal cual (el diálogo de faltante lo muestra). */
  const send = async (allowBackorder: boolean, overrideCredit: boolean, overrideOverdue = false) => {
    const dto = await submit.mutateAsync({
      id: state.orderPublicId!,
      body: { allowBackorder: allowBackorder || undefined, overrideCredit: overrideCredit || undefined, overrideOverdue: overrideOverdue || undefined },
    })
    setDone(dto)
    return dto
  }

  const startOver = () => {
    setState(emptyWizard())
    setSaved(null)
    drawn.reset()
    setStepErr(null)
    setServerErr(null)
    setPayErrs({})
    setDone(null)
    setChecking(null)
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
            <button type="button" className="btn danger" onClick={() => void sign.ensure(saved).then((yes) => yes && setDeleting(true))}>{t('sales.deleteDraft')}</button>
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

  // el borrador de otro vendedor que esta persona no puede editar: se ve en la ventana de la orden, con su explicación
  const readOnlyId = editAccess(saved) === 'BLOCKED' ? saved?.publicId : null
  if (readOnlyId) return <Navigate to={`/sales-orders?order=${encodeURIComponent(readOnlyId)}`} replace />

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
        <OtherSellerNotice order={saved} />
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
            strokes={drawn.strokes}
            onStrokes={(next) => {
              setStepErr(null)
              drawn.draw(next)
            }}
            requiresSignature={requiresSignature}
            hasSavedSignature={drawn.hasSaved}
            saved={saved}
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

      {checking && (
        <AvailabilityDialog
          order={checking.order}
          check={checking.check}
          onRequest={(allowBackorder, overrideCredit, overrideOverdue) => send(allowBackorder, overrideCredit, overrideOverdue)}
          onClose={() => setChecking(null)}
          onDone={() => setChecking(null)}
          onAuthorizationRequested={() => {
            // Lote 258: la orden queda «Pendiente de autorización» (bloqueada para editar): se abre en la ventana de la orden, en solo lectura
            const id = checking.order.publicId ?? ''
            setChecking(null)
            navigate(`/sales-orders?order=${encodeURIComponent(id)}`)
          }}
        />
      )}
    </div>
  )
}
