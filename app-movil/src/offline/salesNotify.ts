import { Alert, AppState, Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import i18next, { getFixedT, t as translate } from 'i18next';
import '@/lang/i18n'; // la tarea en segundo plano puede arrancar sin pantallas: los textos tienen que estar cargados
import { storage } from './db';
import { restoreSalesSession, salesSessionUserId, useSalesOfflineStore } from './salesStore';
import { syncBackgroundRegistration } from './salesBackgroundRegistration';
import { attentionDecision, backgroundWorkCount, REMINDER_MAX_SCHEDULED, reminderPlan, shouldRegisterBackground, type ReminderState } from '@utils/salesBackgroundRules';
import { isInfoProblem, problemKey } from '@utils/salesSyncRules';
import type { LocalOrder } from '@utils/offlineSalesRules';

// Lote 270 — AVISOS LOCALES de los pedidos de venta sin enviar (no usan el servidor ni la señal: los programa el propio teléfono).
//  1) Recordatorio «Tienes N pedidos sin enviar: abre la app para enviarlos»: cada 2 h desde que hay pedidos sin enviar, de 8:00 a 20:00 (hora del teléfono),
//     programado de antemano para unos 3 días (suena aunque la app esté cerrada y sin señal); se vuelve a calcular cada vez que cambian los pedidos, al
//     sincronizar y al cambiar de idioma, y se cancela al quedar en cero. Las horas y la cantidad las decide utils/salesBackgroundRules.ts (reminderPlan).
//  2) «Un pedido necesita tu atención» cuando una sincronización (al frente o en segundo plano) deja un pedido «Requiere atención»: una vez por pedido y
//     revisión; no se avisa si el vendedor está mirando «Pendientes de enviar» o si él tocó «Sincronizar». Tocarlo abre «Pendientes de enviar».
//  3) El permiso: la primera vez que se guarda un pedido sin conexión se explica para qué sirven los avisos y se pide (si el sistema todavía deja pedirlo).
// En la web (vista previa y recorrido visual) no hay avisos del sistema: se anotan en window.__teikemLocalNotices para que la prueba los vea.

export const SALES_REMINDER_KIND = 'SALES_PENDING_REMINDER';
export const SALES_ATTENTION_KIND = 'SALES_NEEDS_ATTENTION';
/** 2026-12-30: «Pedido enviado» cuando un pedido firmado por el teléfono se solicitó solo. */
export const SALES_SENT_KIND = 'SALES_SIGNED_SENT';
/** Canal de Android de estos avisos (importancia normal: suenan pero no interrumpen como los avisos emergentes de la oficina). */
export const SALES_CHANNEL = 'ventas';

const reminderId = (i: number) => `sales-reminder-${i}`;
const ATTENTION_ID = 'sales-attention';
const SENT_ID = 'sales-signed-sent';
const K_REMINDER = 'sales.reminder';
const K_ATTENTION = 'sales.attention.notified';
const K_LANG = 'sales.notice.lang';
const K_ASKED = 'sales.notice.asked';

export function isSalesNoticeKind(kind: unknown): boolean {
  return kind === SALES_REMINDER_KIND || kind === SALES_ATTENTION_KIND || kind === SALES_SENT_KIND;
}

// ---------------------------------------------------------------- la pantalla «Pendientes de enviar» a la vista (no se avisa lo que el vendedor ya está viendo)

let pendingVisible = false;

export function setPendingScreenVisible(v: boolean): void {
  pendingVisible = v;
  if (v) void dismissAttention();
}

const watching = () => pendingVisible && AppState.currentState === 'active';

// ---------------------------------------------------------------- idioma, permiso y canal

/** El idioma de los avisos: con la app al frente el de la app (y se recuerda en el teléfono); en segundo plano el recordado (el llavero puede estar cerrado). */
async function noticeLang(): Promise<string> {
  const current = i18next.language === 'en' ? 'en' : 'es';
  if (AppState.currentState === 'active') {
    await storage.kvSet(K_LANG, current).catch(() => undefined);
    return current;
  }
  const saved = await storage.kvGet(K_LANG).catch(() => null);
  return saved === 'en' || saved === 'es' ? saved : current;
}

async function noticeT(): Promise<ReturnType<typeof getFixedT>> {
  return getFixedT(await noticeLang());
}

export type NoticePermission = 'granted' | 'undetermined' | 'denied';

/** ¿Deja el sistema mostrar avisos? (iOS «provisional» cuenta como sí). En la web siempre (se anotan). */
export async function noticePermission(): Promise<{ status: NoticePermission; canAskAgain: boolean }> {
  if (Platform.OS === 'web') return { status: 'granted', canAskAgain: false };
  try {
    const p = await Notifications.getPermissionsAsync();
    if (p.granted || p.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL) return { status: 'granted', canAskAgain: p.canAskAgain };
    return { status: p.status === 'undetermined' ? 'undetermined' : 'denied', canAskAgain: p.canAskAgain };
  } catch {
    return { status: 'denied', canAskAgain: false };
  }
}

let channelReady = false;

async function ensureChannel(t: ReturnType<typeof getFixedT>): Promise<void> {
  if (Platform.OS !== 'android' || channelReady) return;
  await Notifications.setNotificationChannelAsync(SALES_CHANNEL, { name: t('SALES_NOTICE.CHANNEL'), importance: Notifications.AndroidImportance.DEFAULT });
  channelReady = true;
}

// ---------------------------------------------------------------- en la web: una bitácora en memoria (la ve el recorrido visual)

interface WebNotice { id: string; kind: string; title: string; body: string; at: number | null; data: Record<string, string> }

function webLog(): WebNotice[] {
  const g = globalThis as unknown as { __teikemLocalNotices?: WebNotice[] };
  if (!g.__teikemLocalNotices) g.__teikemLocalNotices = [];
  return g.__teikemLocalNotices;
}

async function show(id: string, title: string, body: string, data: Record<string, string>, at: number | null, t: ReturnType<typeof getFixedT>): Promise<void> {
  if (Platform.OS === 'web') {
    const log = webLog().filter((n) => n.id !== id);
    log.push({ id, kind: data.kind, title, body, at, data });
    const g = globalThis as unknown as { __teikemLocalNotices: WebNotice[]; __teikemLocalNoticeShows?: Record<string, number> };
    g.__teikemLocalNotices = log;
    // cuántas veces se mostró cada aviso inmediato (el recorrido comprueba que «requiere atención» no se repite)
    if (at == null) g.__teikemLocalNoticeShows = { ...(g.__teikemLocalNoticeShows ?? {}), [id]: (g.__teikemLocalNoticeShows?.[id] ?? 0) + 1 };
    return;
  }
  await ensureChannel(t);
  await Notifications.scheduleNotificationAsync({
    identifier: id,
    content: { title, body, data },
    trigger: at != null
      ? { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at, ...(Platform.OS === 'android' ? { channelId: SALES_CHANNEL } : {}) }
      : Platform.OS === 'android' ? { channelId: SALES_CHANNEL } : null,
  });
}

async function cancel(id: string): Promise<void> {
  if (Platform.OS === 'web') {
    (globalThis as unknown as { __teikemLocalNotices: WebNotice[] }).__teikemLocalNotices = webLog().filter((n) => n.id !== id);
    return;
  }
  await Notifications.cancelScheduledNotificationAsync(id).catch(() => undefined);
}

async function dismissAttention(): Promise<void> {
  if (Platform.OS === 'web') return;
  await Notifications.dismissNotificationAsync(ATTENTION_ID).catch(() => undefined);
}

// ---------------------------------------------------------------- los pedidos de la persona

async function sessionOrders(): Promise<LocalOrder[] | null> {
  const userId = salesSessionUserId() ?? (await restoreSalesSession())?.userId ?? null;
  if (!userId) return null;
  return storage.salesOrderList(userId);
}

async function readJson<T>(key: string): Promise<T | null> {
  const raw = await storage.kvGet(key).catch(() => null);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- 1) el recordatorio

async function cancelReminders(): Promise<void> {
  for (let i = 0; i < REMINDER_MAX_SCHEDULED; i++) await cancel(reminderId(i));
}

async function doRefresh(manageBackground: boolean): Promise<void> {
  const orders = await sessionOrders();
  const prev = await readJson<ReminderState>(K_REMINDER);
  if (!orders) {
    if (prev) await cancelReminders();
    await storage.kvDel(K_REMINDER).catch(() => undefined);
    if (manageBackground) await syncBackgroundRegistration(false);
    return;
  }
  const perm = await noticePermission();
  const lang = await noticeLang();
  const plan = reminderPlan({ now: Date.now(), orders, prev, lang, permitted: perm.status === 'granted' });
  if (plan.action === 'CANCEL') await cancelReminders();
  if (plan.action === 'SCHEDULE' && plan.state) {
    const t = getFixedT(lang);
    await cancelReminders();
    const { count, slots } = plan.state;
    for (let i = 0; i < slots.length; i++) {
      await show(reminderId(i), t('SALES_NOTICE.REMINDER_TITLE'), t(count === 1 ? 'SALES_NOTICE.REMINDER_BODY_ONE' : 'SALES_NOTICE.REMINDER_BODY_MANY', { count }), { kind: SALES_REMINDER_KIND }, slots[i], t);
    }
  }
  if (plan.state) await storage.kvSet(K_REMINDER, JSON.stringify(plan.state)).catch(() => undefined);
  else await storage.kvDel(K_REMINDER).catch(() => undefined);
  if (manageBackground) await syncBackgroundRegistration(shouldRegisterBackground({ hasSession: true, work: backgroundWorkCount(orders) }));
}

let chain: Promise<void> = Promise.resolve();

/**
 * Vuelve a calcular los recordatorios (y si la tarea en segundo plano debe quedar registrada). Uno a la vez; nunca lanza. `manageBackground` = false desde la
 * propia tarea en segundo plano (no se da de baja a sí misma mientras corre; la app lo decide al abrirse).
 */
export function refreshSalesReminders(opts: { manageBackground?: boolean } = {}): Promise<void> {
  chain = chain.then(() => doRefresh(opts.manageBackground ?? true)).catch(() => undefined);
  return chain;
}

// cada cambio en los pedidos del teléfono (guardar, corregir, sincronizar, descartar) y cada cambio de idioma recalcula los recordatorios (juntos, 1.5 s después)
let debounce: ReturnType<typeof setTimeout> | null = null;
const soon = () => {
  if (debounce) clearTimeout(debounce);
  debounce = setTimeout(() => {
    debounce = null;
    void refreshSalesReminders();
  }, 1500);
};
useSalesOfflineStore.subscribe((s, p) => {
  if (s.ordersVersion !== p.ordersVersion) soon();
});
i18next.on('languageChanged', soon);

// ---------------------------------------------------------------- 2) «Un pedido necesita tu atención»

/** Después de una sincronización: avisa los pedidos que quedaron «Requiere atención» por primera vez (con esa revisión). Nunca lanza. */
export async function notifyAttention(source: 'foreground' | 'background' | 'manual'): Promise<number> {
  try {
    const orders = await sessionOrders();
    if (!orders) return 0;
    const notified = (await readJson<string[]>(K_ATTENTION)) ?? [];
    const perm = await noticePermission();
    const d = attentionDecision({ orders, notified, suppress: source === 'manual' || watching() || perm.status !== 'granted' });
    await storage.kvSet(K_ATTENTION, JSON.stringify(d.remember)).catch(() => undefined);
    if (d.notify.length === 0) return 0;
    const t = await noticeT();
    const first = d.notify[0];
    const reason = first.problems.find((p) => !isInfoProblem(p.code));
    const one = d.notify.length === 1;
    const title = one ? t('SALES_NOTICE.ATTENTION_ONE_TITLE') : t('SALES_NOTICE.ATTENTION_MANY_TITLE', { count: d.notify.length });
    const body = one
      ? t('SALES_NOTICE.ATTENTION_ONE_BODY', { client: first.clientName || t('SALES_OFFLINE.NO_CLIENT'), reason: t(`SALES_SYNC.PROBLEM.${problemKey(reason?.code)}`) })
      : t('SALES_NOTICE.ATTENTION_MANY_BODY', { count: d.notify.length });
    const tenants = [...new Set(d.notify.map((o) => o.tenantId))];
    await show(ATTENTION_ID, title, body, { kind: SALES_ATTENTION_KIND, ...(tenants.length === 1 ? { tenant: String(tenants[0]) } : {}) }, null, t);
    return d.notify.length;
  } catch {
    return 0;
  }
}

/**
 * 2026-12-30 — «Pedido OV-00431 enviado»: los pedidos firmados por el teléfono que la sincronización automática acaba de solicitar sola (al frente o en segundo
 * plano). Un solo aviso por sincronización; no se avisa si el vendedor está mirando «Pendientes de enviar» (lo ve ahí) o sin permiso de avisos. Nunca lanza.
 */
export async function notifySignedSent(sent: readonly { key: string; number: string | null; clientName: string }[]): Promise<number> {
  try {
    if (sent.length === 0 || watching()) return 0;
    if ((await noticePermission()).status !== 'granted') return 0;
    const t = await noticeT();
    const first = sent[0];
    const one = sent.length === 1;
    const title = one ? t('SALES_NOTICE.SENT_ONE_TITLE', { number: first.number ?? '' }).replace(/\s+/g, ' ').trim() : t('SALES_NOTICE.SENT_MANY_TITLE', { count: sent.length });
    const body = one ? t('SALES_NOTICE.SENT_ONE_BODY', { client: first.clientName || t('SALES_OFFLINE.NO_CLIENT') }) : t('SALES_NOTICE.SENT_MANY_BODY', { count: sent.length });
    await show(SENT_ID, title, body, { kind: SALES_SENT_KIND }, null, t);
    return sent.length;
  } catch {
    return 0;
  }
}

/** Lo que se hace al terminar cualquier sincronización (al frente, a mano o en segundo plano): avisar lo que requiere atención y recalcular el recordatorio. */
export async function afterSalesSync(source: 'foreground' | 'background' | 'manual'): Promise<void> {
  await notifyAttention(source);
  await refreshSalesReminders({ manageBackground: source !== 'background' });
}

// ---------------------------------------------------------------- 3) el permiso (con su explicación, una sola vez)

/**
 * La primera vez que se guarda un pedido sin conexión: si el sistema todavía deja pedir el permiso, explica para qué son los avisos y lo pide. `force` = desde
 * «Activar avisos» en «Pendientes de enviar» (aunque ya se haya explicado). Devuelve el permiso final.
 */
export async function askNoticePermission(force = false): Promise<NoticePermission> {
  const now = await noticePermission();
  if (Platform.OS === 'web' || now.status === 'granted' || !now.canAskAgain) return now.status;
  if (!force && (await storage.kvGet(K_ASKED).catch(() => null)) === '1') return now.status;
  await storage.kvSet(K_ASKED, '1').catch(() => undefined);
  const t = translate;
  const allow = await new Promise<boolean>((resolve) => {
    Alert.alert(t('SALES_NOTICE.ASK_TITLE'), t('SALES_NOTICE.ASK_BODY'), [
      { text: t('SALES_NOTICE.ASK_LATER'), style: 'cancel', onPress: () => resolve(false) },
      { text: t('SALES_NOTICE.ASK_ALLOW'), onPress: () => resolve(true) },
    ], { cancelable: true, onDismiss: () => resolve(false) });
  });
  if (!allow) return now.status;
  try {
    const p = await Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowSound: true, allowBadge: false } });
    void refreshSalesReminders();
    return p.granted ? 'granted' : p.status === 'undetermined' ? 'undetermined' : 'denied';
  } catch {
    return now.status;
  }
}

// ---------------------------------------------------------------- al cerrar sesión

/** Al cerrar sesión: fuera los recordatorios y el aviso (el siguiente que entre al teléfono no debe ver los de otro); la tarea en segundo plano se da de baja. */
export async function clearSalesNotices(): Promise<void> {
  await cancelReminders().catch(() => undefined);
  await cancel(ATTENTION_ID).catch(() => undefined);
  await cancel(SENT_ID).catch(() => undefined);
  await storage.kvDel(K_REMINDER).catch(() => undefined);
  await storage.kvDel(K_ATTENTION).catch(() => undefined);
  await syncBackgroundRegistration(false);
}
