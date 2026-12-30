import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Text } from '@components/Text';
import ScreenHeader from '@components/ScreenHeader';
import CompanyChips from '@components/CompanyChips';
import ClientStep from '@components/sales/ClientStep';
import { anyBackorder, lineStock, orderWarehouseId, showWarehouseField, stockWarehouses } from '@utils/salesStockRules';
import ProductsStep, { CartBar } from '@components/sales/ProductsStep';
import DeliveryStep from '@components/sales/DeliveryStep';
import { AuthorizationStep, SignatureBlock } from '@components/sales/AuthorizationStep';
import { BiometricOfferSheet, PasswordSheet, ShortageSheet } from '@components/sales/SubmitSheets';
import OverdueChip from '@components/sales/OverdueChip';
import OverdueBlockedNotice from '@components/sales/OverdueBlockedNotice';
import AuthRequestSlot from '@components/sales/AuthRequestSlot';
import { AuthPanel } from '@components/sales/AuthStatus';
import { Badge, Button, ErrorText, Help, SumRow } from '@components/sales/ui';
import OfflineBar, { stamp } from '@components/sales/OfflineBar';
import { AskAuthorization, CreditEstimateNotice, ShortageNotice, UnsentBanner } from '@components/sales/OfflineNotices';
import { useIsOnline } from '@hooks/useIsOnline';
import { useLocalOrders, useSalesOffline } from '@hooks/useSalesOffline';
import { sourceFor } from '@services/salesSource';
import { getLocalOrder, localClient, localTaxRates, saveLocalOrder } from '@/offline/salesStore';
import { salesSyncAuto } from '@/offline/salesSync';
import { signLocalOrders } from '@/offline/salesSign';
import { RegisterDeviceSheet, useDeviceKey, useDeviceSigner } from '@components/sales/DeviceKey';
import { validSignature } from '@utils/deviceKeyRules';
import { askNoticePermission } from '@/offline/salesNotify';
import {
  canStartLocalOrder, creditEstimate, estimateTotals, isEditable, localModeFor, OFFLINE_PERMISSION, pendingTotalFor, resumeLocal, unsentCount, type LocalConfirmation,
  type LocalOrder, type LocalOrderDraft,
} from '@utils/offlineSalesRules';
import { useAccess } from '@hooks/access';
import { useAuth } from '@hooks/AuthContext';
import { useStyles, useTheme } from '@hooks/ThemeContext';
import type { Colors } from '@constants/theme';
import { authenticate, getBiometricEnabled, isBiometricAvailable } from '@services/auth/biometricAuth';
import { prefsStorage } from '@services/prefsStorage';
import {
  checkAvailability, createDraft, fetchMfaEnabled, fetchSalesOrder, fetchSubmitAuth, removeSignature, requestAuthorization, submitOrder, updateDraft, uploadSignature,
  type ClientForOrder, type SalesAvailability, type SalesOrder,
} from '@services/salesApi';
import {
  afterBiometric, emptyWizard, errorMessage, firstAuthStep, firstInvalidStep, isPaymentChanged, money, orderSummary, requiredDateValid, resumeStep,
  signatureAction, signatureBase64, stateFromDraft, stepError, stepIndex, stepRequest, submitBody, submitOutcome, toApiError, WIZARD_STEPS, withClient,
  withClientPayment, withServerPrices, type StepContext, type SubmitAuth, type WizardErrorKey, type WizardState, type WizardStep,
} from '@utils/salesOrderRules';
import { doneOverdueNote, overdueBlockedAction, overdueBlockFrom, overdueChip, OVERDUE_OVERRIDE_PERMISSION, type OverdueBlock } from '@utils/overdueRules';
import { authBlockExtras, authRequestBody, blockedOffer, orderAuthView, promiseKey, type AuthBlockExtras, type AuthView } from '@utils/authRequestRules';

import { submittedTermNotice } from '@utils/paymentTermAuthRules';
import {
  fixedChoice, keptChoice, noteAfterPick, noteToSend, paymentNoteError, paymentProblem, paymentView, withOption, withPaymentNote, type OptionView, type PaymentNoteError,
  type PaymentProblem,
} from '@utils/paymentOptionsRules';
import {
  afterOffer, BIOMETRIC_OFFER_KEY, parseAskedAt, passwordPlan, planSubmit, sessionRejected, sessionSubmitAllowed, shouldOfferBiometric, submittedWith, verifiedUntilTime,
  type PasswordPlan, type PasswordReason, type SubmitAuthInfo,
} from '@utils/submitAuthRules';

// Lote 226 (P4 del pedido de vendedores) — NUEVO PEDIDO en la app del personal (sales.create): los mismos cuatro pasos del pedido guiado de la web (Cliente →
// Productos → Entrega → Autorización) con su barra de progreso. «Siguiente» guarda el BORRADOR de la orden de venta en el servidor con el paso (POST la primera
// vez, PATCH después): si el teléfono se apaga, el pedido está en «Mis pedidos» (y en Órdenes de venta de la web) como borrador y se retoma donde iba. Sin señal no
// se avanza (no hay modo sin señal en esta versión). «Enviar pedido» sube la firma dibujada con el dedo, pide la HUELLA o el rostro (la misma de la pantalla de
// bloqueo) y manda authMethod=BIOMETRIC; si el teléfono no la tiene, si no se confirma o si la verificación de la sesión venció (403 aal2_required), pide la
// contraseña (y el código MFA). Si falta inventario (409) o se pasa del crédito (422), la hoja del faltante repite el envío. Al final: OV-#####, total y «Nuevo pedido».
// Lote 257: al escoger el cliente se consulta su vencido (GET /clients/{id}/receivable) y se ve el chip «Vencido $X · la más vieja N días» (rojo = se detendrá,
// ámbar = solo avisa); se repite antes de enviar. Si el envío responde 422 overdue_blocked, el aviso OverdueBlockedNotice muestra el mensaje del servidor y, con
// orders.overdue_override, «Autorizar y solicitar» (reenvía con overrideOverdue = true, conservando el backorder y el crédito ya autorizados en este envío).
// Lote 258: sin el permiso, el mismo aviso ofrece «Pedir autorización» (nota opcional) → POST request-authorization y vuelve a «Mis pedidos» con «Solicitud
// enviada; le avisaremos cuando la autoricen». Si la orden ya tiene una solicitud pendiente, lo dice. Un borrador pendiente no se retoma aquí (no se edita); uno
// rechazado o vencido se retoma con el motivo o «Venció» arriba de los pasos.
// Lote 260: la forma de pago sale del catálogo del cliente (GET sales-orders/catalog: el mismo que usa Productos): sin sales.payment.loosen solo las iguales o más
// estrictas que la del perfil; con el permiso todas y, si se escoge una más flexible, el «Motivo» obligatorio que viaja en paymentChangeNote. El 403 (falta el
// permiso, con su explicación) y el 400 (falta el motivo) se muestran tal cual y regresan al paso Cliente.
// Lote 261: al llegar a Autorización y al tocar «Enviar pedido» se consulta GET sales-orders/submit-auth y se decide sin adivinar (submitAuthRules.ts): modo WINDOW
// con la sesión verificada → se envía sin pedir nada (authMethod SESSION, «Verificado hasta las HH:MM»; si el servidor ya no lo acepta, 403 aal2_required o 400
// en authMethod, se cae solo a la huella o la contraseña); TRUSTED_NETWORK desde la red de confianza → solo la contraseña («no se pide el código»); si no, como
// antes. Sin respuesta de submit-auth, como antes. Antes de la contraseña, si el teléfono tiene huella y «Abrir con huella» está apagado, se ofrece activarlo
// (una vez por envío y no más de una vez cada 7 días).
// Lote 267 (pedido SIN CONEXIÓN, con sales.offline): sin señal (o si el vendedor escoge «Tomar este pedido sin conexión»), el asistente toma sus datos de lo
// descargado (fuente LOCAL: cartera, precio del cliente, existencias, formas de pago del Lote 260) y cada «Siguiente» guarda el pedido EN EL TELÉFONO (clave UUID
// y revisión; ver offlineSalesRules.ts). El resumen es el «Total estimado» (el envío lo calcula el servidor), con avisos de crédito, vencido y faltante que solo
// avisan; «Guardar para enviar» pide la huella o el PIN del teléfono (si lo tiene) y deja el pedido «Pendiente de enviar». Sin cliente nuevo sin conexión (D11).
// Una descarga de más de 72 h no deja empezar pedidos nuevos (D4). Con señal, el envío inmediato de siempre.
// Lote 268: subirlo y resolver motivos está en «Pendientes de enviar» (SalesPending); «Corregir» abre aquí el pedido local en el paso del motivo (params.step) y
// al «Guardar para enviar» con señal se sube enseguida en CHECK.

type StepErr = WizardErrorKey | 'requiredDate' | PaymentNoteError;
type PasswordState = { reason: PasswordReason; error: string | null; field: 'password' | 'mfaCode' | null; mfa: boolean | null; trusted: boolean };

export default function NewSalesOrder() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const styles = useStyles(createStyles);
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const qc = useQueryClient();
  const access = useAccess();
  const { setBiometricEnabled, user } = useAuth();
  const params = useLocalSearchParams<{ tenantId?: string; order?: string; local?: string; step?: string }>();
  const companies = useMemo(() => access.companiesWith('sales.create'), [access]);
  const [tenantPick, setTenantPick] = useState<number | null>(params.tenantId ? Number(params.tenantId) : null);
  const company = companies.find((c) => c.tenantId === tenantPick) ?? companies[0] ?? null;
  const tenantId = company?.tenantId ?? 0;
  const userId = user?.userId ?? 0;

  const [resumeId] = useState(() => (typeof params.order === 'string' && params.order ? params.order : null));
  const [resumeDone, setResumeDone] = useState(resumeId === null);
  const [state, setState] = useState<WizardState>(emptyWizard);
  const [step, setStep] = useState<WizardStep>('CLIENT');
  const [saved, setSaved] = useState<SalesOrder | null>(null);
  const [drawn, setDrawn] = useState<string | null>(null);
  const [sigDirty, setSigDirty] = useState(false);
  const [stepErr, setStepErr] = useState<StepErr | null>(null);
  const [serverErr, setServerErr] = useState<string | null>(null);
  const [prefillFor, setPrefillFor] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [recalculating, setRecalculating] = useState(false);
  const [password, setPassword] = useState<PasswordState | null>(null);
  // Lote 261: la oferta de activar «Abrir con huella» (con la contraseña que se iba a pedir) y si ya se preguntó en este envío
  const [bioOffer, setBioOffer] = useState<{ pending: PasswordPlan } | null>(null);
  const [offerBusy, setOfferBusy] = useState(false);
  const askedOffer = useRef(false);
  const lastInfo = useRef<SubmitAuthInfo | null>(null);
  const [shortage, setShortage] = useState<{ check: SalesAvailability; error: string | null } | null>(null);
  const [done, setDone] = useState<SalesOrder | null>(null);
  const [overdue, setOverdue] = useState<{ block: OverdueBlock; extras: AuthBlockExtras | null; authorized: boolean; error: string | null } | null>(null);
  // Lote 258: el borrador retomado fue rechazado o venció (se muestra el motivo o «Venció» hasta que se envíe o se empiece otro)
  const [resumedAuth, setResumedAuth] = useState<AuthView | null>(null);
  // Lote 260: el motivo de una forma de pago más flexible (solo con sales.payment.loosen) y el último error del servidor sobre la forma de pago
  const [payNote, setPayNote] = useState('');
  const [payErr, setPayErr] = useState<PaymentProblem | null>(null);
  const auth = useRef<SubmitAuth | null>(null);
  // Lote 257: lo que ya se decidió en ESTE envío (se conserva al repetirlo desde cualquier hoja); se limpia al empezar a enviar otra vez
  const overrideOverdue = useRef(false);
  const lastFlags = useRef({ allowBackorder: false, overrideCredit: false });
  const scrollRef = useRef<ScrollView>(null);
  // Lote 267: el pedido en el teléfono (clave del pedido local, lo guardado, la pantalla final) y lo propio de sin conexión (backorder, pedir autorización)
  const online = useIsOnline();
  const offlinePerm = (company?.permissions ?? []).includes(OFFLINE_PERMISSION);
  const [localKey, setLocalKey] = useState<string | null>(() => (typeof params.local === 'string' && params.local ? params.local : null));
  const [localResumeDone, setLocalResumeDone] = useState(() => !(typeof params.local === 'string' && params.local));
  const [localOrder, setLocalOrder] = useState<LocalOrder | null>(null);
  const [localDone, setLocalDone] = useState<LocalOrder | null>(null);
  // 2026-12-30: la llave del teléfono (firmar al guardar para que el pedido suba solo) y la hoja de registro desde «Pedido guardado»
  const signer = useDeviceSigner();
  const deviceKey = useDeviceKey();
  const [registerOpen, setRegisterOpen] = useState(false);
  const [preferLocal, setPreferLocal] = useState(false);
  const [allowBackorder, setAllowBackorder] = useState(false);
  const [askAuth, setAskAuth] = useState<{ note: string } | null>(null);
  const local = localModeFor({ hasPermission: offlinePerm, online, preferLocal, resumingLocal: !!localKey, hasServerDraft: !!state.orderPublicId || !!resumeId });
  const source = sourceFor(local ? 'LOCAL' : 'LIVE');
  const offline = useSalesOffline(offlinePerm ? tenantId : 0);
  const localOrders = useLocalOrders(offlinePerm ? userId : null, tenantId);

  const resumed = useQuery({ queryKey: ['sales-order', tenantId, resumeId], queryFn: () => fetchSalesOrder(tenantId, resumeId!), enabled: !!resumeId && !!tenantId && !resumeDone });
  const client = useQuery({
    queryKey: ['sales-client', source.mode, tenantId, state.clientPublicId ?? ''],
    queryFn: () => source.client(tenantId, state.clientPublicId!),
    enabled: !!tenantId && !!state.clientPublicId,
    staleTime: 60_000,
  });
  const methods = useQuery({ queryKey: ['sales-lookups', source.mode, tenantId, 'SalesPaymentMethod'], queryFn: () => source.lookups(tenantId, 'SalesPaymentMethod'), enabled: !!tenantId, staleTime: 600_000 });
  const terms = useQuery({ queryKey: ['sales-lookups', source.mode, tenantId, 'PaymentTerm'], queryFn: () => source.lookups(tenantId, 'PaymentTerm'), enabled: !!tenantId, staleTime: 600_000 });
  // Lote 235: los almacenes activos (con el principal) y lo disponible por producto y almacén, en una sola consulta
  const stock = useQuery({ queryKey: ['sales-stock', source.mode, tenantId, offline.info?.downloadedAt ?? 0], queryFn: () => source.stock(tenantId), enabled: !!tenantId, staleTime: 30_000 });
  const mfa = useQuery({ queryKey: ['sales-mfa', tenantId], queryFn: () => fetchMfaEnabled(tenantId), enabled: !!tenantId && !local, staleTime: 600_000 });
  // Lote 261: qué pedirá «Enviar pedido» (se vuelve a consultar al tocarlo); fetchSubmitAuth nunca falla: null = como antes
  const submitAuth = useQuery({ queryKey: ['sales-submit-auth', tenantId], queryFn: () => fetchSubmitAuth(tenantId), enabled: !!tenantId && step === 'AUTHORIZATION' && !done && !local, staleTime: 0 });
  const sessionReady = step === 'AUTHORIZATION' && sessionSubmitAllowed(submitAuth.data);
  const sessionUntil = sessionReady ? verifiedUntilTime(submitAuth.data?.sessionVerifiedUntilUtc) : null;
  // Lote 257: el vencido del cliente escogido (informativo: el servidor vuelve a decidir al enviar; sin permiso o sin señal no hay chip)
  const receivable = useQuery({
    queryKey: ['sales-client-receivable', source.mode, tenantId, state.clientPublicId ?? ''],
    queryFn: () => source.receivable(tenantId, state.clientPublicId!),
    enabled: !!tenantId && !!state.clientPublicId,
    staleTime: 60_000,
  });
  // Lote 260: las formas de pago del cliente (lista corta, completa y si puede aflojar) vienen en el catálogo del pedido (misma consulta que Productos)
  const catalog = useQuery({
    queryKey: ['sales-catalog', source.mode, tenantId, state.clientPublicId ?? ''],
    queryFn: () => source.catalog(tenantId, state.clientPublicId!),
    enabled: !!tenantId && !!state.clientPublicId,
    staleTime: 60_000,
  });
  // Lote 267: sin conexión, la ficha descargada (crédito, exención de IVU) y las tasas de IVU de los productos para el total estimado
  const localClientData = useQuery({
    queryKey: ['sales-local-client', tenantId, state.clientPublicId ?? '', offline.info?.downloadedAt ?? 0],
    queryFn: () => localClient(tenantId, state.clientPublicId!),
    enabled: local && !!tenantId && !!state.clientPublicId,
  });
  const taxRates = useQuery({ queryKey: ['sales-tax-rates', tenantId, offline.info?.downloadedAt ?? 0], queryFn: () => localTaxRates(tenantId), enabled: local && !!tenantId });
  const estimate = local ? estimateTotals(state.cart, taxRates.data ?? {}, localClientData.data?.taxExempt) : null;
  const credit = local ? creditEstimate(localClientData.data?.credit, pendingTotalFor(localOrders.orders, state.clientPublicId, localKey), estimate?.total ?? 0) : null;
  const kept = keptChoice(saved, state.clientPublicId);
  const payView = paymentView(catalog.data, { method: state.paymentMethod, term: state.paymentTerm }, kept);
  const companyPerms = company?.permissions ?? [];
  const overdueView = state.clientPublicId ? overdueChip(receivable.data, companyPerms.includes(OVERDUE_OVERRIDE_PERMISSION)) : null;

  // con un solo almacén no se pregunta; con varios, el campo sale ya escogido con el PRINCIPAL (se puede cambiar)
  const needsWarehouse = showWarehouseField(stock.data);
  const warehouseId = orderWarehouseId(stock.data, state.warehousePublicId);
  const warehouseOptions = stockWarehouses(stock.data).map((w) => ({ code: w.publicId ?? '', label: `${w.code ?? ''} · ${w.name ?? ''}${w.isMain ? ` (${t('SALES_ORDER.CLIENT.WAREHOUSE_MAIN')})` : ''}` }));
  const requiresSignature = client.data?.requireOrderSignature ?? saved?.terms?.clientRequiresSignature ?? false;
  const savedSignature = saved?.terms?.signatureFilePublicId ?? null;
  const hasSignature = signatureBase64(drawn) !== '' || (!!savedSignature && !sigDirty);
  const ctx: StepContext = { requiresSignature, hasSignature };
  const physicalId = client.data?.physicalAddress?.isActive === false ? null : client.data?.physicalAddress?.publicId ?? null;
  const idx = stepIndex(step);

  // retomar un borrador (desde «Mis pedidos»): solo uno que siga en borrador
  if (!resumeDone && resumed.data) {
    const dto = resumed.data;
    setResumeDone(true);
    const authView = orderAuthView(dto, resumed.dataUpdatedAt);
    if (authView?.status === 'PENDING') {
      // Lote 258: espera autorización: no se edita (el servidor respondería 409); se cambia retirando la solicitud en «Mis pedidos»
      setServerErr(t('SALES_AUTH.RESUME_PENDING', { number: dto.number ?? '' }));
    } else if ((dto.status ?? '').toUpperCase() === 'DRAFT') {
      setState(stateFromDraft(dto));
      setSaved(dto);
      setStep(resumeStep(dto));
      setResumedAuth(authView);
    } else {
      setServerErr(t('SALES_ORDER.RESUME_NOT_DRAFT', { number: dto.number ?? '' }));
    }
  }
  if (!resumeDone && resumed.isError) setResumeDone(true);

  // Lote 267: retomar un pedido guardado en el teléfono (desde «Mis pedidos»): solo uno de esta persona que se pueda corregir
  useEffect(() => {
    if (localResumeDone || !localKey || !userId) return;
    let alive = true;
    void getLocalOrder(localKey).then((o) => {
      if (!alive) return;
      if (o && o.userId === userId && isEditable(o.state)) {
        const r = resumeLocal(o);
        setState(r.wizard);
        setPayNote(r.payNote);
        setDrawn(r.signature);
        setSigDirty(false);
        // Lote 268: desde «Pendientes de enviar» se abre en el paso donde se corrige el motivo (Productos, Entrega, Cliente o Autorización)
        setStep(WIZARD_STEPS.includes(params.step as WizardStep) && o.state !== 'LOCAL_DRAFT' ? (params.step as WizardStep) : r.step);
        setLocalOrder(o);
        setAllowBackorder(o.draft.allowBackorder);
        setAskAuth(o.draft.requestAuthorization);
        if (o.tenantId !== tenantId) setTenantPick(o.tenantId);
      } else {
        setServerErr(t('SALES_OFFLINE.RESUME_NOT_EDITABLE'));
        setLocalKey(null);
      }
      setLocalResumeDone(true);
    });
    return () => {
      alive = false;
    };
  }, [localKey, localResumeDone, userId, tenantId, t, params.step]);

  // la forma de pago se prellena con la del cliente al escogerlo (no al retomar: el borrador conserva la suya)
  if (prefillFor && client.data?.publicId === prefillFor) {
    const term = client.data.paymentTerm;
    setPrefillFor(null);
    setState((s) => (s.clientPublicId === prefillFor ? withClientPayment(s, term) : s));
  }

  // Lote 260: sin el permiso y con una sola forma posible, esa es la del pedido (de solo lectura)
  const fixed = state.clientPublicId && !prefillFor ? fixedChoice(payView, { method: state.paymentMethod, term: state.paymentTerm }) : null;
  if (fixed) setState((s) => withOption(s, fixed));

  // al cambiar de paso, la vista vuelve arriba
  useEffect(() => {
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [step, done]);

  const problem = (e: unknown) => {
    if (local) return t('SALES_OFFLINE.SAVE_ERROR');
    const api = toApiError(e);
    if (api.network) return t('SALES_ORDER.NO_SIGNAL');
    // Lote 260: 403 (falta sales.payment.loosen, con la explicación) o 400 del motivo: tal cual, y de vuelta al paso Cliente donde se corrige
    const pay = paymentProblem(api);
    if (pay) {
      setPayErr(pay);
      setStep('CLIENT');
      return pay.message;
    }
    return errorMessage(api) ?? t('SALES_ORDER.ERROR');
  };

  const change = (next: (s: WizardState) => WizardState) => {
    setStepErr(null);
    setState(next);
  };

  const pickClient = (publicId: string | null, label: string) => {
    setStepErr(null);
    setPayNote('');
    setPayErr(null);
    setState((s) => withClient(s, publicId, label));
    setPrefillFor(publicId);
  };

  /** Guarda el borrador con lo que exige `which` y deja los precios y el número que devolvió el servidor. */
  const save = async (which: WizardStep, s: WizardState): Promise<SalesOrder> => {
    // con varios almacenes viaja el que se ve escogido (el principal por omisión)
    const base = stepRequest(which, needsWarehouse && !s.warehousePublicId ? { ...s, warehousePublicId: warehouseId } : s);
    // Lote 260: el motivo viaja solo si se escoge AHORA una forma más flexible (con el permiso)
    const body = withPaymentNote(base, paymentView(catalog.data, { method: s.paymentMethod, term: s.paymentTerm }, keptChoice(saved, s.clientPublicId)), payNote);
    const dto = s.orderPublicId ? await updateDraft(tenantId, s.orderPublicId, body) : await createDraft(tenantId, body);
    setSaved(dto);
    setState((cur) => ({ ...cur, orderPublicId: dto.publicId ?? cur.orderPublicId, number: dto.number ?? cur.number, cart: withServerPrices(cur.cart, dto.lines) }));
    setPayErr(null);
    void qc.invalidateQueries({ queryKey: ['my-sales-orders'] });
    return dto;
  };

  /** Lote 267: lo que se guarda en el teléfono (el asistente tal cual, el motivo, la firma, backorder y «pedir autorización») y el último paso alcanzado. */
  const localDraft = (which: WizardStep, s: WizardState): LocalOrderDraft => {
    const prevIdx = localOrder ? stepIndex(localOrder.draft.lastStep) : -1;
    return {
      wizard: { ...s, orderPublicId: null, number: null, warehousePublicId: needsWarehouse && !s.warehousePublicId ? warehouseId : s.warehousePublicId },
      payNote,
      paymentChangeNote: noteToSend(paymentView(catalog.data, { method: s.paymentMethod, term: s.paymentTerm }, null), payNote) ?? null,
      signature: signatureBase64(drawn) !== '' ? drawn : null,
      allowBackorder,
      requestAuthorization: askAuth && overdueView?.tone === 'block' ? askAuth : null,
      lastStep: WIZARD_STEPS[Math.max(prevIdx, stepIndex(which))],
    };
  };

  /** Lote 267: guarda el pedido EN EL TELÉFONO (la primera vez con su clave UUID; después la revisión sube si cambió). `ready` = «Guardar para enviar». */
  const saveLocal = async (which: WizardStep, s: WizardState, ready?: { confirmation: LocalConfirmation }): Promise<LocalOrder> => {
    const est = estimateTotals(s.cart, taxRates.data ?? {}, localClientData.data?.taxExempt);
    const rec = await saveLocalOrder({
      key: localKey, tenantId, userId, draft: localDraft(which, s), estimatedTotal: est.total, catalogGeneratedAtUtc: offline.info?.meta?.generatedAtUtc ?? null, ready: ready ?? null,
    });
    setLocalKey(rec.key);
    setLocalOrder(rec);
    return rec;
  };

  /** Lote 260: escoger otra forma de pago; si la nueva ya no pide motivo (volvió a una permitida), el motivo se limpia. */
  const pickPayment = (o: OptionView) => {
    const next = withOption(state, o);
    setPayNote((n) => noteAfterPick(n, paymentView(catalog.data, { method: next.paymentMethod, term: next.paymentTerm }, kept)));
    setPayErr(null);
    change(() => next);
  };

  const goNext = async () => {
    setServerErr(null);
    const err = stepError(step, state, ctx) ?? (step === 'DELIVERY' && !requiredDateValid(state.requiredDate) ? 'requiredDate' : null)
      ?? (step === 'CLIENT' ? paymentNoteError(payView, payNote) : null);
    if (err) return setStepErr(err);
    let s = state;
    // a la entrega se llega con la dirección física del cliente ya escogida (se puede cambiar)
    if (step === 'PRODUCTS' && s.deliveryMode === 'DELIVERY' && !s.consigneePublicId && physicalId) s = { ...s, consigneePublicId: physicalId };
    if (s !== state) setState(s);
    setBusy(true);
    try {
      if (local) await saveLocal(step, s);
      else await save(step, s);
      setStep(WIZARD_STEPS[idx + 1]);
    } catch (e) {
      setServerErr(problem(e));
    } finally {
      setBusy(false);
    }
  };

  const goBack = () => {
    setStepErr(null);
    setServerErr(null);
    if (idx > 0) setStep(WIZARD_STEPS[idx - 1]);
  };

  /** Entrega o consignatario cambiados: se guarda el borrador para que el servidor vuelva a calcular el envío. */
  const recalc = async (patch: Partial<WizardState>) => {
    setStepErr(null);
    setServerErr(null);
    const s = { ...state, ...patch };
    setState(s);
    if (!s.orderPublicId) return;
    setRecalculating(true);
    try {
      await save('PRODUCTS', s);
    } catch (e) {
      setServerErr(problem(e));
    } finally {
      setRecalculating(false);
    }
  };

  /** La firma dibujada sube como PNG (o se quita si se borró la que había); el nombre de quien autoriza va con ella. */
  const syncSignature = async (id: string) => {
    const action = signatureAction(sigDirty, drawn, savedSignature);
    if (action === 'upload') setSaved(await uploadSignature(tenantId, id, signatureBase64(drawn), state.authorizedByName.trim()));
    else if (action === 'remove') setSaved(await removeSignature(tenantId, id));
    setSigDirty(false);
  };

  /** POST /submit con la reautenticación que se tiene en memoria; devuelve el error tal cual para que lo clasifique quien llama. */
  const send = async (allowBackorder: boolean, overrideCredit: boolean) => {
    const a = auth.current!;
    lastFlags.current = { allowBackorder, overrideCredit };
    const dto = await submitOrder(tenantId, state.orderPublicId!, submitBody(a, {
      mfa: !!mfa.data || (a.method === 'PASSWORD' && a.mfaCode.trim() !== ''), allowBackorder, overrideCredit, overrideOverdue: overrideOverdue.current,
    }));
    auth.current = null;
    setPassword(null);
    setShortage(null);
    setOverdue(null);
    setDone(dto);
    void qc.invalidateQueries({ queryKey: ['my-sales-orders'] });
    return dto;
  };

  /** Lo que pasó al enviar: la contraseña mala se queda en su hoja; el faltante o el crédito abren la hoja del faltante; la verificación vencida pide la contraseña. */
  const handleSendError = async (e: unknown) => {
    const api = toApiError(e);
    const outcome = submitOutcome(api);
    if (outcome === 'password' || outcome === 'mfa') {
      setPassword((p) => (p ? { ...p, error: errorMessage(api), field: outcome === 'mfa' ? 'mfaCode' : 'password' } : { ...expiredPassword(), reason: 'NO_BIOMETRIC', error: errorMessage(api), field: outcome === 'mfa' ? 'mfaCode' : 'password' }));
      return;
    }
    if (outcome === 'reauth') {
      auth.current = null;
      setShortage(null);
      setOverdue(null);
      setPassword(expiredPassword());
      return;
    }
    if (outcome === 'overdue') {
      // Lote 257: facturas vencidas (BLOCK). La reautenticación ya se verificó: «Autorizar y solicitar» repite con ella; sin permiso, solo el mensaje
      const block = overdueBlockFrom(api) ?? { message: errorMessage(api), amount: null, oldestDays: null };
      const hadSheet = !!password || !!shortage;
      setPassword(null);
      setShortage(null);
      const extras = authBlockExtras(api);
      const open = () => setOverdue({ block, extras, authorized: overrideOverdue.current, error: null });
      if (hadSheet) setTimeout(open, 400);
      else open();
      return;
    }
    if (outcome === 'shortage' || outcome === 'credit') {
      // la reautenticación ya se verificó: la hoja del faltante repite con ella (backorder o crédito autorizado)
      try {
        const check = await checkAvailability(tenantId, state.orderPublicId!);
        // en iOS una hoja no se abre mientras otra se está cerrando: si estaba la de la contraseña (o la del vencido), se espera a que se cierre
        const hadPassword = !!password || !!overdue;
        setPassword(null);
        setOverdue(null);
        if (hadPassword) setTimeout(() => setShortage({ check, error: null }), 400);
        else setShortage({ check, error: null });
      } catch (e2) {
        setServerErr(problem(e2));
      }
      return;
    }
    auth.current = null;
    if (password) setPassword({ ...password, error: problem(e), field: null });
    else setServerErr(problem(e));
  };

  const trySend = async (allowBackorder = false, overrideCredit = false) => {
    // nunca se manda sin haber confirmado antes (huella o contraseña) en esta misma acción
    if (!auth.current) {
      setShortage(null);
      setPassword(expiredPassword());
      return;
    }
    setBusy(true);
    try {
      await send(allowBackorder, overrideCredit);
    } catch (e) {
      // Lote 261: SESSION ya no vale (403 aal2_required) o la compañía ya no lo permite (400 en authMethod): se cae solo a la huella o la contraseña
      if (auth.current?.method === 'SESSION' && sessionRejected(toApiError(e))) {
        await fallbackFromSession();
        return;
      }
      const outcome = submitOutcome(toApiError(e));
      if (shortage && outcome !== 'reauth' && outcome !== 'overdue') setShortage({ ...shortage, error: problem(e) });
      else if (overdue && outcome === 'other') setOverdue({ ...overdue, error: problem(e) });
      else await handleSendError(e);
    } finally {
      setBusy(false);
    }
  };

  /** Lote 257: «Sí, autorizar y solicitar» — repite el envío con overrideOverdue = true y lo que ya se había decidido (backorder, crédito autorizado). */
  const authorizeOverdue = async () => {
    overrideOverdue.current = true;
    await trySend(lastFlags.current.allowBackorder, lastFlags.current.overrideCredit);
  };

  /** Lote 258: «Pedir autorización» con la nota → la orden queda pendiente (borrador sin editar ni reservar) y se vuelve a «Mis pedidos» con el aviso de enviada. */
  const sendAuthRequest = async (note: string) => {
    if (!overdue || !state.orderPublicId) return;
    setBusy(true);
    try {
      await requestAuthorization(tenantId, state.orderPublicId, authRequestBody(note));
      auth.current = null;
      setOverdue(null);
      void qc.invalidateQueries({ queryKey: ['my-sales-orders'] });
      void qc.invalidateQueries({ queryKey: ['my-sales-auth'] });
      router.replace({ pathname: '/(auth)/SalesOrders', params: { tenantId: String(tenantId), requested: state.number ?? '' } });
    } catch (e) {
      setOverdue((o) => (o ? { ...o, error: problem(e) } : o));
    } finally {
      setBusy(false);
    }
  };

  /** Lote 267: «Guardar para enviar» sin conexión: valida como «Enviar pedido», pide la huella o el PIN del teléfono (si lo tiene) y deja el pedido PENDING. */
  const saveForLater = async () => {
    setServerErr(null);
    const noteBad = paymentNoteError(payView, payNote);
    if (noteBad) {
      setStep('CLIENT');
      setStepErr(noteBad);
      return;
    }
    const bad = firstInvalidStep(state, ctx);
    if (bad) {
      setStep(bad.step);
      setStepErr(bad.error);
      return;
    }
    setBusy(true);
    try {
      let confirmation: LocalConfirmation = 'NONE';
      // 2026-12-30 (pedido de Luis: que suban solos): con el teléfono REGISTRADO se pide la huella o el PIN de la app AHORA y el pedido se firma con la llave
      // del teléfono: la sincronización automática lo solicita sin pedir nada más. Sin registrar, como antes.
      const unlocked = await signer.unlock(tenantId, t('SALES_OFFLINE.CONFIRM_PROMPT'));
      if (unlocked.kind === 'CANCELLED') {
        setServerErr(t('SALES_OFFLINE.CONFIRM_CANCELLED'));
        return;
      }
      if (unlocked.kind === 'WIPED') {
        setServerErr(t('DEVICE_KEY.SIGN.WIPED'));
        return;
      }
      if (unlocked.kind === 'SIGNER' && unlocked.method === 'BIOMETRIC') confirmation = 'BIOMETRIC';
      if (unlocked.kind === 'NONE' && unlocked.plan !== 'LEGACY_NONE' && (await isBiometricAvailable())) {
        // la intención del vendedor (no la confirmación del servidor, que se pide al enviar): viaja como localConfirmation y queda en la bitácora
        if (!(await authenticate(t('SALES_OFFLINE.CONFIRM_PROMPT'), t('LOCK.CANCEL')))) {
          setServerErr(t('SALES_OFFLINE.CONFIRM_CANCELLED'));
          return;
        }
        confirmation = 'BIOMETRIC';
      }
      let rec = await saveLocal('AUTHORIZATION', state, { confirmation });
      if (unlocked.kind === 'SIGNER') {
        await signLocalOrders([rec.key], unlocked.signer);
        rec = (await getLocalOrder(rec.key)) ?? rec;
      }
      setLocalDone(rec);
      // Lote 268: con señal se sube enseguida como borrador para que el servidor lo revise (CHECK; o SUBMIT si la compañía deja enviar con la sesión)
      if (online) void salesSyncAuto();
      // Lote 270: la primera vez, se explica para qué son los avisos locales (recordatorio y «requiere atención») y se pide el permiso si aún se puede
      void askNoticePermission();
    } catch {
      setServerErr(t('SALES_OFFLINE.SAVE_ERROR'));
    } finally {
      setBusy(false);
    }
  };

  const startSubmit = async () => {
    setServerErr(null);
    overrideOverdue.current = false;
    const noteBad = paymentNoteError(payView, payNote);
    if (noteBad) {
      setStep('CLIENT');
      setStepErr(noteBad);
      return;
    }
    const bad = firstInvalidStep(state, ctx);
    if (bad) {
      setStep(bad.step);
      setStepErr(bad.error);
      return;
    }
    setBusy(true);
    try {
      const dto = await save('AUTHORIZATION', state);
      await syncSignature(dto.publicId);
    } catch (e) {
      setServerErr(problem(e));
      setBusy(false);
      return;
    }
    // Lote 261: qué pide la compañía para ESTE envío (consulta fresca; sin respuesta, null = como antes)
    const info = await qc.fetchQuery({ queryKey: ['sales-submit-auth', tenantId], queryFn: () => fetchSubmitAuth(tenantId), staleTime: 0 });
    setBusy(false);
    await authorize(info);
  };

  /** Lote 235: el vendedor ya vio el distintivo de backorder. */
  const backorder = () => anyBackorder(stock.data, warehouseId, state.cart);

  /** La hoja de la contraseña con lo que pide el servidor (código o no, red de confianza). */
  const openPassword = (plan: PasswordPlan) => setPassword({ reason: plan.reason, error: null, field: null, mfa: plan.mfa, trusted: plan.trustedNetwork });

  /** La verificación venció (403 aal2_required con la huella) o no hay confirmación en memoria: la contraseña con lo que pedía el servidor. */
  const expiredPassword = (): PasswordState => {
    const plan = passwordPlan(lastInfo.current, false, 'EXPIRED');
    return { reason: 'EXPIRED', error: null, field: null, mfa: plan.mfa, trusted: plan.trustedNetwork };
  };

  /**
   * Lote 261 — confirma y envía según submit-auth (planSubmit): SESSION sin pedir nada; la huella (o el rostro, o el PIN del teléfono) como en la pantalla de
   * bloqueo; si no, la contraseña (antes, la oferta de activar «Abrir con huella» si corresponde). `rejected` = el servidor acaba de rechazar SESSION.
   */
  const authorize = async (info: SubmitAuthInfo | null, rejected = false) => {
    lastInfo.current = info;
    const bio = await isBiometricAvailable();
    const plan = planSubmit(info, { biometricAvailable: firstAuthStep(bio) === 'BIOMETRIC' }, { sessionRejected: rejected });
    if (plan.kind === 'SESSION') {
      auth.current = { method: 'SESSION' };
      return trySend(backorder());
    }
    if (plan.kind === 'BIOMETRIC') {
      const ok = await authenticate(t('SALES_ORDER.SEND.BIOMETRIC_PROMPT'), t('LOCK.CANCEL'));
      if (afterBiometric(ok) === 'password') return askPassword(plan.fallback, bio);
      auth.current = { method: 'BIOMETRIC' };
      return trySend(backorder());
    }
    return askPassword(plan, bio);
  };

  /** Antes de la hoja de la contraseña: la oferta de la huella (teléfono con huella, «Abrir con huella» apagado, no preguntado en este envío ni en 7 días). */
  const askPassword = async (plan: PasswordPlan, bio: boolean) => {
    const offerNow = shouldOfferBiometric({
      plan, biometricAvailable: bio, biometricEnabled: await getBiometricEnabled(), askedThisSubmit: askedOffer.current,
      lastAskedAt: parseAskedAt(await prefsStorage.get(BIOMETRIC_OFFER_KEY)), now: Date.now(),
    });
    if (offerNow) return setBioOffer({ pending: plan });
    openPassword(plan);
  };

  /** SESSION rechazado: se cierran las hojas, se vuelve a preguntar al servidor (sin señal, lo último que dijo) y se sigue con la huella o la contraseña. */
  const fallbackFromSession = async () => {
    auth.current = null;
    const hadSheet = !!shortage || !!overdue;
    setShortage(null);
    setOverdue(null);
    const fresh = await qc.fetchQuery({ queryKey: ['sales-submit-auth', tenantId], queryFn: () => fetchSubmitAuth(tenantId), staleTime: 0 });
    if (hadSheet) await new Promise((r) => setTimeout(r, 400));   // iOS: una hoja no se abre mientras otra se cierra
    await authorize(fresh ?? lastInfo.current, true);
  };

  /** «Activar»: primero la huella del teléfono (como useBiometricOffer); si pasa, «Abrir con huella» queda activo y el envío sigue con ella o con la contraseña. */
  const offerEnable = async () => {
    if (!bioOffer) return;
    setOfferBusy(true);
    askedOffer.current = true;
    await prefsStorage.set(BIOMETRIC_OFFER_KEY, String(Date.now()));
    const ok = await authenticate(t('LOGIN.BIOMETRIC_ENABLE_PROMPT'), t('LOGIN.BIOMETRIC_CANCEL'));
    if (ok) await setBiometricEnabled(true);
    setOfferBusy(false);
    const next = afterOffer(ok ? 'ENABLED' : 'FAILED', bioOffer.pending, lastInfo.current);
    setBioOffer(null);
    if (next.kind === 'BIOMETRIC_SEND') {
      auth.current = { method: 'BIOMETRIC' };
      await trySend(backorder());
      return;
    }
    setTimeout(() => openPassword(next), 400);
  };

  /** «Ahora no»: la contraseña; no se vuelve a preguntar en este envío ni en 7 días. */
  const offerLater = () => {
    if (!bioOffer) return;
    askedOffer.current = true;
    void prefsStorage.set(BIOMETRIC_OFFER_KEY, String(Date.now()));
    const pending = bioOffer.pending;
    setBioOffer(null);
    setTimeout(() => openPassword(pending), 400);
  };

  const confirmPassword = async (pw: string, code: string) => {
    auth.current = { method: 'PASSWORD', password: pw, mfaCode: code };
    setPassword((p) => (p ? { ...p, error: null, field: null } : p));
    await trySend(backorder());
  };

  const startOver = () => {
    setState(emptyWizard());
    setSaved(null);
    setDrawn(null);
    setSigDirty(false);
    setStepErr(null);
    setServerErr(null);
    setDone(null);
    setShortage(null);
    setOverdue(null);
    setResumedAuth(null);
    setPayNote('');
    setPayErr(null);
    overrideOverdue.current = false;
    askedOffer.current = false;
    setLocalKey(null);
    setLocalOrder(null);
    setLocalDone(null);
    setAllowBackorder(false);
    setAskAuth(null);
    setStep('CLIENT');
  };

  if (!company) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <ScreenHeader title={t('SALES_ORDER.NEW')} />
        <Text style={styles.empty}>{t('SALES_ORDER.NO_ACCESS')}</Text>
      </SafeAreaView>
    );
  }

  if (!resumeDone || !localResumeDone) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <ScreenHeader title={t('SALES_ORDER.NEW')} />
        <ActivityIndicator color={colors.primary} />
      </SafeAreaView>
    );
  }

  // Lote 267: el pedido quedó en el teléfono («Pendiente de enviar»)
  if (localDone) {
    const pending = unsentCount(localOrders.orders);
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <ScreenHeader title={t('SALES_ORDER.NEW')} />
        <ScrollView ref={scrollRef} contentContainerStyle={styles.body}>
          <Text style={styles.doneTitle} accessibilityRole="header">{t('SALES_OFFLINE.SAVED_TITLE')}</Text>
          <Text style={styles.doneBody} testID="local-saved" accessibilityLiveRegion="polite">{t('SALES_OFFLINE.SAVED_BODY')}</Text>
          <View style={styles.sumBox}>
            <SumRow label={t('SALES_ORDER.AUTH.CLIENT')} value={localDone.clientName} />
            <SumRow label={t('SALES_ORDER.AUTH.LINES')} value={String(localDone.draft.wizard.cart.length)} />
            <SumRow label={t('SALES_OFFLINE.TOTAL_ESTIMATED')} value={money(localDone.estimatedTotal)} note={t('SALES_OFFLINE.SHIPPING_LATER')} strong />
          </View>
          {localDone.localConfirmation === 'BIOMETRIC' && !validSignature(localDone) ? <Text style={styles.doneWith}>{t('SALES_OFFLINE.CONFIRMED_BIOMETRIC')}</Text> : null}
          {validSignature(localDone) ? (
            <>
              <Text style={styles.doneWith} testID="local-signed">{t('DEVICE_KEY.SIGN.SIGNED')}</Text>
              <Help>{t('DEVICE_KEY.SIGN.SIGNED_HELP')}</Help>
            </>
          ) : (
            <>
              <Help>{t('SALES_SYNC.SAVED_SYNC')}</Help>
              {!deviceKey.registered(tenantId) ? (
                <View style={styles.sumBox} testID="local-register-hint">
                  <Help>{t(online ? 'DEVICE_KEY.SIGN.NOT_REGISTERED' : 'DEVICE_KEY.SIGN.NOT_REGISTERED_OFFLINE')}</Help>
                  {online ? <Button kind="outline" label={t('DEVICE_KEY.PANEL.REGISTER')} onPress={() => setRegisterOpen(true)} testID="local-register" /> : null}
                </View>
              ) : null}
            </>
          )}
          <RegisterDeviceSheet visible={registerOpen} onClose={() => setRegisterOpen(false)} />
          <UnsentBanner count={Math.max(pending, 1)} />
          <Button label={t('SALES_ORDER.DONE.NEW_ORDER')} onPress={startOver} testID="local-new-order" />
          <Button kind="outline" label={t('SALES_SYNC.VIEW_PENDING')} onPress={() => router.replace({ pathname: '/(auth)/SalesPending', params: { tenantId: String(tenantId) } })} testID="local-view-pending" />
          <Button kind="outline" label={t('SALES_ORDER.MINE')} onPress={() => router.replace({ pathname: '/(auth)/SalesOrders', params: { tenantId: String(tenantId) } })} />
        </ScrollView>
      </SafeAreaView>
    );
  }

  // Lote 267: sin conexión y sin datos descargados, o con una descarga de más de 72 h: no se empieza un pedido nuevo (uno ya guardado sí se corrige)
  if (local && !localKey && !canStartLocalOrder(offline.age)) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <ScreenHeader title={t('SALES_ORDER.NEW')} />
        <ScrollView contentContainerStyle={styles.body}>
          <OfflineBar tenantId={tenantId} online={online} local hasPermission={offlinePerm} />
          <Text style={styles.blockedText} testID="offline-cannot-start" accessibilityRole="alert">
            {t(offline.age.level === 'NONE' ? 'SALES_OFFLINE.NO_DATA_BODY' : 'SALES_OFFLINE.CANNOT_START_OLD')}
          </Text>
          {preferLocal ? <Button kind="outline" label={t('SALES_OFFLINE.BACK_ONLINE')} onPress={() => setPreferLocal(false)} /> : null}
          <Button kind="outline" label={t('SALES_ORDER.MINE')} onPress={() => router.replace({ pathname: '/(auth)/SalesOrders', params: { tenantId: String(tenantId) } })} />
        </ScrollView>
      </SafeAreaView>
    );
  }

  if (done) {
    const sum = orderSummary(done);
    const overdueNote = doneOverdueNote(done.overdue);
    const doneWith = submittedWith(done.terms?.submittedWithAuth);   // Lote 261: cómo se confirmó
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <ScreenHeader title={t('SALES_ORDER.NEW')} />
        <ScrollView ref={scrollRef} contentContainerStyle={styles.body}>
          <Text style={styles.doneTitle} accessibilityRole="header">{t('SALES_ORDER.DONE.TITLE')}</Text>
          <Text style={styles.doneNumber} accessibilityLiveRegion="polite">{done.number}</Text>
          <View style={styles.sumBox}>
            <SumRow label={t('SALES_ORDER.AUTH.CLIENT')} value={done.clientName ?? ''} />
            {sum.discount > 0 ? <SumRow label={t('SALES_ORDER.PACK_PRICE.SAVINGS')} value={`−${money(sum.discount)}`} /> : null}
            <SumRow label={t('SALES_ORDER.SUMMARY.TOTAL')} value={money(sum.total)} strong />
            {sum.pendingConfirm > 0 ? <SumRow label={t('SALES_PENDING.SUMMARY')} value={money(sum.pendingConfirm)} /> : null}
          </View>
          {sum.pendingConfirm > 0 ? <Help>{t('SALES_ORDER.PARTIAL.DONE_NOTE')}</Help> : null}
          {doneWith ? <Text style={styles.doneWith} testID="done-submitted-with">{t(`SALES_ORDER.SUBMITTED_WITH.${doneWith}`)}</Text> : null}
          {done.terms?.awaitingClientApproval ? <Help>{t('SALES_ORDER.DONE.AWAITING')}</Help> : null}
          {done.hasBackorder ? <Help>{t('SALES_ORDER.DONE.BACKORDER')}</Help> : null}
          {/* 2026-12-15 (requerimiento 2): el término distinto del cliente quedó pendiente de aprobación; la orden sigue su curso */}
          {submittedTermNotice(done) !== null ? <View testID="done-term-pending"><Help>{t('SALES_TERM_AUTH.SUBMITTED', { term: submittedTermNotice(done) })}</Help></View> : null}
          {overdueNote ? <Help>{t(`SALES_ORDER.OVERDUE.DONE_${overdueNote}`)}</Help> : null}
          <Button label={t('SALES_ORDER.DONE.NEW_ORDER')} onPress={startOver} />
          <Button kind="outline" label={t('SALES_ORDER.MINE')} onPress={() => router.replace({ pathname: '/(auth)/SalesOrders', params: { tenantId: String(tenantId) } })} />
        </ScrollView>
      </SafeAreaView>
    );
  }

  const last = step === 'AUTHORIZATION';
  // Lote 267: cuántos productos no alcanzan según las existencias descargadas (solo avisa)
  const shortCount = local ? state.cart.filter((l) => (lineStock(stock.data, l.productPublicId, warehouseId, l.quantity, l.components)?.backorder ?? 0) > 0).length : 0;
  // Lote 258: qué ofrece el aviso del bloqueo (autorizar, pedir autorización, ya pendiente o nada) y la promesa de pago que no alcanza
  const offer = blockedOffer(overdue?.extras, overdueBlockedAction(companyPerms, overdue?.authorized ?? false) === 'AUTHORIZE');
  const promise = overdue?.extras?.activePromise ?? null;
  const promiseNote = promise ? t(`SALES_AUTH.${promiseKey(promise)}`, { date: promise.validUntil ?? '', remaining: money(promise.remaining) }) : null;
  const pct = ((idx + 1) / WIZARD_STEPS.length) * 100;
  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <ScreenHeader title={t('SALES_ORDER.NEW')} />
      {companies.length > 1 && !state.orderPublicId && !localKey ? <CompanyChips companies={companies} activeId={tenantId} onPick={(id) => { setTenantPick(id); startOver(); }} /> : null}
      <View style={styles.progress}>
        <View style={styles.progressTop}>
          <Text style={styles.progressText}>{t('SALES_ORDER.STEP_OF', { n: idx + 1, total: WIZARD_STEPS.length, name: t(`SALES_ORDER.STEPS.${step}`) })}</Text>
          {state.number ? <Badge label={t('SALES_ORDER.DRAFT_NUMBER', { number: state.number })} /> : null}
          {local && localOrder ? <Badge tone={localOrder.state === 'LOCAL_DRAFT' ? 'caution' : 'info'} label={t(`SALES_OFFLINE.STATE.${localOrder.state}`)} testID="local-state" /> : null}
        </View>
        <View style={styles.bar} accessibilityRole="progressbar" accessibilityLabel={t('SALES_ORDER.PROGRESS')} accessibilityValue={{ min: 1, max: WIZARD_STEPS.length, now: idx + 1 }}>
          <View style={[styles.barFill, { width: `${pct}%` }]} />
        </View>
      </View>

      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView ref={scrollRef} style={styles.scroll} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          {resumedAuth ? <AuthPanel view={resumedAuth} number={state.number ?? ''} /> : null}
          {step === 'CLIENT' && !state.orderPublicId ? (
            <OfflineBar
              tenantId={tenantId}
              online={online}
              local={local}
              hasPermission={offlinePerm}
              canToggle={online && !localKey && !resumeId}
              preferLocal={preferLocal}
              onTogglePreferLocal={(v) => { setPreferLocal(v); setServerErr(null); }}
            />
          ) : (
            <OfflineBar tenantId={tenantId} online={online} local={local} hasPermission={offlinePerm} compact />
          )}
          {step === 'CLIENT' ? (
            <ClientStep
              source={source}
              notice={local ? <CreditEstimateNotice estimate={credit} /> : null}
              tenantId={tenantId}
              state={state}
              onChange={change}
              onPickClient={pickClient}
              client={client.data}
              clientLoading={client.isFetching}
              paymentChanged={!!state.clientPublicId && !!client.data && isPaymentChanged(state, client.data.paymentTerm)}
              warehouses={warehouseOptions}
              warehouseId={warehouseId}
              canCreateClient={access.can('clients.create_basic') || access.can('clients.create')}
              methods={methods.data ?? []}
              terms={terms.data ?? []}
              overdue={overdueView}
              payment={state.clientPublicId ? {
                view: payView,
                loading: catalog.isPending && catalog.fetchStatus !== 'idle',
                note: payNote,
                onNote: (v) => { setStepErr(null); setPayErr(null); setPayNote(v); },
                onPick: pickPayment,
                noteError: stepErr === 'paymentNoteRequired' || stepErr === 'paymentNoteMax' ? t(`SALES_ORDER.ERRORS.${stepErr}`) : payErr?.kind === 'note' ? payErr.message : null,
                keptNote: saved?.terms?.paymentChangeNote ?? null,
              } : null}
              onClientCreated={(c: ClientForOrder) => {
                setStepErr(null);
                setPayNote('');
                setPayErr(null);
                qc.setQueryData(['sales-client', 'LIVE', tenantId, c.publicId], c);
                setState((s) => withClientPayment(withClient(s, c.publicId, `${c.code} · ${c.name}`), c.paymentTerm));
              }}
            />
          ) : null}
          {step === 'PRODUCTS' ? (
            <ProductsStep
              tenantId={tenantId}
              state={state}
              onChange={change}
              stock={stock.data}
              warehouseId={warehouseId}
              source={source}
              stockNote={local && offline.age.downloadedAt ? t('SALES_OFFLINE.STOCK_NOTE', { date: stamp(offline.age.downloadedAt) }) : null}
            />
          ) : null}
          {step === 'DELIVERY' ? (
            <DeliveryStep tenantId={tenantId} state={state} onChange={change} onRecalc={(p) => void recalc(p)} client={client.data} saved={saved} recalculating={recalculating} canPickOther={access.can('locations.read')} stock={stock.data} warehouseId={warehouseId} source={source} estimate={estimate} />
          ) : null}
          {step === 'AUTHORIZATION' && overdueView ? <OverdueChip view={overdueView} /> : null}
          {step === 'AUTHORIZATION' ? (
            <AuthorizationStep
              state={state}
              onChange={change}
              requiresSignature={requiresSignature}
              saved={saved}
              estimate={estimate}
              extra={local ? (
                <View style={styles.localExtra}>
                  <CreditEstimateNotice estimate={credit} />
                  <ShortageNotice count={shortCount} allowBackorder={allowBackorder} onChange={setAllowBackorder} />
                  {overdueView?.tone === 'block' ? <AskAuthorization value={askAuth} onChange={setAskAuth} /> : null}
                </View>
              ) : undefined}
              sendNote={local ? <Help>{t('SALES_OFFLINE.SAVE_HELP')}</Help> : sessionReady ? (
                <View style={styles.sessionBox} testID="session-verified">
                  <Text style={styles.sessionText}>{t('SALES_ORDER.SEND.SESSION_READY')}</Text>
                  {sessionUntil ? <Text style={styles.sessionUntil}>{t('SALES_ORDER.SEND.SESSION_UNTIL', { time: sessionUntil })}</Text> : null}
                </View>
              ) : undefined}
            />
          ) : null}
        </ScrollView>

        <View style={[styles.foot, { paddingBottom: 10 + insets.bottom }]}>
          {step === 'PRODUCTS' ? <CartBar state={state} onChange={change} stock={stock.data} warehouseId={warehouseId} /> : null}
          {step === 'AUTHORIZATION' ? (
            <SignatureBlock
              tenantId={tenantId}
              drawn={drawn}
              onDrawn={(d) => { setStepErr(null); setDrawn(d); setSigDirty(true); }}
              savedFilePublicId={local ? null : savedSignature}
              dirty={sigDirty}
              required={requiresSignature}
            />
          ) : null}
          {stepErr ? <ErrorText>{t(`SALES_ORDER.ERRORS.${stepErr}`)}</ErrorText> : null}
          {serverErr ? <ErrorText>{serverErr}</ErrorText> : null}
          <View style={styles.nav}>
            <Button kind="outline" flex={1} label={t('SALES_ORDER.BACK')} onPress={goBack} disabled={idx === 0 || busy} />
            {last && local ? (
              <Button flex={1.5} label={t('SALES_OFFLINE.SAVE_BUTTON')} onPress={() => void saveForLater()} busy={busy} testID="sales-save-local" />
            ) : last ? (
              <Button flex={1.5} label={t('SALES_ORDER.SEND.BUTTON')} onPress={() => void startSubmit()} busy={busy} testID="sales-send" />
            ) : (
              <Button flex={1.5} label={t('SALES_ORDER.NEXT')} onPress={() => void goNext()} busy={busy} disabled={recalculating} testID="sales-next" />
            )}
          </View>
          {last && sessionUntil && !local ? (
            <Text style={styles.sessionFoot} testID="session-until-foot">{t('SALES_ORDER.SEND.SESSION_UNTIL', { time: sessionUntil })}</Text>
          ) : (
            <Text style={styles.draftHelp}>{t(local ? 'SALES_OFFLINE.DRAFT_HELP' : 'SALES_ORDER.DRAFT_HELP')}</Text>
          )}
        </View>
      </KeyboardAvoidingView>

      {signer.sheet}
      <PasswordSheet
        key={password ? `open-${password.reason}` : 'closed'}
        visible={!!password}
        reason={password?.reason ?? 'NO_BIOMETRIC'}
        mfa={password?.mfa ?? !!mfa.data}
        trustedNetwork={password?.trusted ?? false}
        busy={busy}
        error={password?.error ?? null}
        field={password?.field ?? null}
        onCancel={() => { auth.current = null; setPassword(null); }}
        onConfirm={(pw, code) => void confirmPassword(pw, code)}
      />
      <BiometricOfferSheet visible={!!bioOffer} busy={offerBusy} onEnable={() => void offerEnable()} onLater={offerLater} />
      <ShortageSheet
        visible={!!shortage}
        number={state.number ?? ''}
        check={shortage?.check ?? null}
        busy={busy}
        error={shortage?.error ?? null}
        onCancel={() => { auth.current = null; setShortage(null); }}
        onSend={(allowBackorder, overrideCredit) => void trySend(allowBackorder, overrideCredit)}
      />
      <OverdueBlockedNotice
        key={overdue ? `overdue-${overdue.authorized ? 'again' : 'first'}` : 'overdue-closed'}
        visible={!!overdue}
        block={overdue?.block ?? null}
        number={state.number ?? ''}
        canAuthorize={offer === 'AUTHORIZE'}
        busy={busy}
        error={overdue?.error ?? null}
        onCancel={() => { auth.current = null; setOverdue(null); }}
        onAuthorize={() => void authorizeOverdue()}
        requestSlot={offer === 'REQUEST' || offer === 'PENDING' ? <AuthRequestSlot offer={offer} busy={busy} onSend={(note) => void sendAuthRequest(note)} /> : undefined}
        promiseNote={promiseNote}
      />
    </SafeAreaView>
  );
}

const createStyles = (colors: Colors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1 },
  scroll: { flex: 1 },
  body: { paddingHorizontal: 20, paddingBottom: 20, gap: 14 },
  empty: { textAlign: 'center', marginTop: 24, color: colors.muted, paddingHorizontal: 20 },
  progress: { paddingHorizontal: 20, paddingBottom: 10, gap: 6 },
  progressTop: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  progressText: { fontSize: 14, fontWeight: '600', color: colors.text },
  bar: { height: 6, borderRadius: 3, backgroundColor: colors.gray, overflow: 'hidden' },
  barFill: { height: 6, backgroundColor: colors.primary },
  foot: { paddingHorizontal: 20, paddingTop: 8, gap: 8, borderTopWidth: 1, borderTopColor: colors.gray, backgroundColor: colors.background },
  nav: { flexDirection: 'row', gap: 10 },
  draftHelp: { fontSize: 11, color: colors.muted, textAlign: 'center' },
  sessionFoot: { fontSize: 13, fontWeight: '700', color: colors.primary, textAlign: 'center' },
  sessionBox: { borderWidth: 1, borderColor: colors.primary, borderRadius: 12, padding: 12, gap: 4, backgroundColor: colors.backgroundSecondary },
  sessionText: { fontSize: 14, color: colors.text },
  sessionUntil: { fontSize: 14, fontWeight: '700', color: colors.primary },
  doneTitle: { fontSize: 20, fontWeight: '700', color: colors.text, textAlign: 'center', marginTop: 10 },
  doneNumber: { fontSize: 28, fontWeight: '700', color: colors.primary, textAlign: 'center' },
  doneWith: { fontSize: 13, color: colors.muted, textAlign: 'center' },
  doneBody: { fontSize: 15, color: colors.text, textAlign: 'center' },
  blockedText: { fontSize: 15, color: colors.text },
  localExtra: { gap: 10 },
  sumBox: { borderWidth: 1, borderColor: colors.gray, borderRadius: 12, padding: 12, backgroundColor: colors.backgroundSecondary },
});
