import { onlineManager } from '@tanstack/react-query';
import { create } from 'zustand';
import { storage } from './db';
import { bumpOrders, readSalesInfo, salesSessionTenants, salesSessionUserId } from './salesStore';
import { afterSalesSync, notifySignedSent } from './salesNotify';
import { flushDeviceRevokes, markDeviceKeyGone } from '@services/deviceKey';
import { pushSalesOrders } from '@services/salesOfflineApi';
import { fetchSubmitAuth } from '@services/salesApi';
import { toPushOrder, type LocalOrder } from '@utils/offlineSalesRules';
import { planSubmit } from '@utils/submitAuthRules';
import { prunable, runTenantSync, serverOffset, syncCounts, type PushAuth, type SyncMode, type SyncTrigger, type TenantRunResult } from '@utils/salesSyncRules';
import { autoAuthMethod, FOREGROUND_AUTO, mergeAutoOptions, nextSyncInfo, resetBackoff, type AutoOptions, type SyncInfo } from '@utils/salesBackgroundRules';

// Lote 268 — SINCRONIZACIÓN de los pedidos de venta tomados sin conexión (el motor puro está en utils/salesSyncRules.ts; aquí se conecta con SQLite, axios y el
// estado de la pantalla).
//  - Automática (salesSyncAuto): al abrir la app, al volver la señal, al volver al frente (OfflineProvider) y cada 15 minutos con la app al frente; también al
//    «Guardar para enviar» con señal. Sube en CHECK (borrador sin reservar ni correo); solo si la compañía está en modo WINDOW con la sesión verificada sube en
//    SUBMIT con SESSION (Lote 261: sin pedir nada).
//  - A mano (salesSyncManual): «Sincronizar» en «Pendientes de enviar», con UNA confirmación para todos los pedidos listos de la compañía (la pide la pantalla:
//    SESSION, huella o contraseña; la contraseña solo vive en memoria durante el envío).
//  - Una sola sincronización a la vez por compañía (cerrojo); varias automáticas seguidas se juntan en una (coalescencia, como drainOutbox).
//  - Antes de cada una se borran del teléfono los enviados y descartados de hace más de 7 días.
//  - Lote 270: también la corre la tarea en segundo plano (offline/salesBackground.ts) con BACKGROUND_AUTO: solo CHECK (nunca solicita con la sesión). Cada
//    sincronización deja en el teléfono cuándo fue la última y si el servidor respondió (SyncInfo, «Última sincronización: hace X» aunque la app se haya
//    cerrado) y al terminar avisa lo que quedó «Requiere atención» y recalcula el recordatorio (afterSalesSync). Al volver la señal el backoff se reinicia
//    (salesResetBackoff).
//  - 2026-12-30 (pedido de Luis: que suban SOLOS): los pedidos FIRMADOS por el teléfono (services/deviceKey.ts) van en SUBMIT con su firma y sin confirmación en
//    TODA sincronización automática (al abrir, al volver la señal, al volver al frente, cada 15 min y en la tarea en segundo plano); al solicitarse se avisa
//    «Pedido enviado». Si el servidor dice que la llave ya no existe, el teléfono deja de firmar en esa compañía (markDeviceKeyGone).

export interface TenantSyncStatus {
  running: boolean;
  mode: SyncMode | null;
  done: number;
  total: number;
  /** Cuándo terminó la última (hora del teléfono) y qué pasó. */
  lastRunAt: number | null;
  last: TenantRunResult | null;
  lastTrigger: SyncTrigger | null;
  /** Lote 270: lo guardado en el teléfono (última vez que el servidor respondió, quién la hizo); sobrevive a cerrar la app. */
  info: SyncInfo | null;
}

const IDLE: TenantSyncStatus = { running: false, mode: null, done: 0, total: 0, lastRunAt: null, last: null, lastTrigger: null, info: null };

const infoKey = (tenantId: number) => `sales.syncinfo.${tenantId}`;

/** Lote 270: lee lo guardado de la última sincronización de la compañía (para «Pendientes de enviar» al abrirse). */
export async function loadSyncInfo(tenantId: number): Promise<SyncInfo | null> {
  const raw = await storage.kvGet(infoKey(tenantId)).catch(() => null);
  let info: SyncInfo | null = null;
  try {
    info = raw ? (JSON.parse(raw) as SyncInfo) : null;
  } catch {
    info = null;
  }
  patch(tenantId, { info });
  return info;
}

async function saveSyncInfo(tenantId: number, r: TenantRunResult, source: NonNullable<SyncInfo['source']>): Promise<void> {
  const prev = useSalesSyncStore.getState().byTenant[tenantId]?.info ?? (await loadSyncInfo(tenantId));
  const info = nextSyncInfo(prev, { pushed: r.pushed, serverTimeUtc: r.serverTimeUtc, attempted: r.pushed + r.notSent > 0 || !!r.error }, Date.now(), source);
  patch(tenantId, { info });
  await storage.kvSet(infoKey(tenantId), JSON.stringify(info)).catch(() => undefined);
}

export const useSalesSyncStore = create<{ byTenant: Record<number, TenantSyncStatus> }>(() => ({ byTenant: {} }));

function patch(tenantId: number, p: Partial<TenantSyncStatus>): void {
  useSalesSyncStore.setState((s) => ({ byTenant: { ...s.byTenant, [tenantId]: { ...(s.byTenant[tenantId] ?? IDLE), ...p } } }));
}

export function salesSyncStatus(tenantId: number): TenantSyncStatus {
  return useSalesSyncStore.getState().byTenant[tenantId] ?? IDLE;
}

/** Diferencia del reloj del servidor con el del teléfono por compañía (la última respuesta, o la descarga). */
const offsets = new Map<number, number>();

async function offsetFor(tenantId: number): Promise<number> {
  const known = offsets.get(tenantId);
  if (known != null) return known;
  const info = await readSalesInfo(tenantId).catch(() => null);
  return info?.meta?.serverTimeUtc ? serverOffset(info.meta.serverTimeUtc, info.downloadedAt) : 0;
}

const locks = new Map<number, Promise<unknown>>();

/** Una sincronización a la vez por compañía: la que llega espera a la que corre (y lee los pedidos ya al día). */
function withLock<T>(tenantId: number, fn: () => Promise<T>): Promise<T> {
  const prev = locks.get(tenantId) ?? Promise.resolve();
  const next = prev.catch(() => undefined).then(fn);
  locks.set(tenantId, next.catch(() => undefined));
  return next;
}

const EMPTY: TenantRunResult = { pushed: 0, sent: 0, awaiting: 0, confirm: 0, attention: 0, discarded: 0, notSent: 0, submitTried: 0, error: null, serverTimeUtc: null };

async function runOne(tenantId: number, trigger: SyncTrigger, auth: PushAuth | null, source: NonNullable<SyncInfo['source']> = trigger === 'manual' ? 'manual' : 'foreground'): Promise<TenantRunResult> {
  const userId = salesSessionUserId();
  if (!userId) return EMPTY;
  let orders: LocalOrder[] = await storage.salesOrderList(userId, tenantId);
  const old = prunable(orders, Date.now());
  if (old.length > 0) {
    for (const key of old) await storage.salesOrderDelete(key);
    orders = orders.filter((o) => !old.includes(o.key));
    bumpOrders();
  }
  patch(tenantId, { running: true, mode: null, done: 0, total: 0 });
  try {
    const result = await runTenantSync(
      {
        now: () => Date.now(),
        sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
        push: pushSalesOrders,
        save: async (o) => {
          await storage.salesOrderPut(o);
          bumpOrders();
        },
        toPush: toPushOrder,
        onProgress: (p) => patch(tenantId, { mode: p.mode, done: p.done, total: p.total }),
      },
      { tenantId, orders, trigger, auth, serverOffsetMs: await offsetFor(tenantId) },
    );
    if (result.serverTimeUtc) offsets.set(tenantId, serverOffset(result.serverTimeUtc, Date.now()));
    const didSomething = result.pushed + result.notSent + result.discarded > 0 || !!result.error;
    patch(tenantId, { running: false, mode: null, ...(didSomething || trigger === 'manual' ? { last: result, lastRunAt: Date.now(), lastTrigger: trigger } : {}) });
    await saveSyncInfo(tenantId, result, source);
    if (result.deviceKeyGone) await markDeviceKeyGone(tenantId).catch(() => undefined);
    return result;
  } catch {
    // el motor no lanza; si algo del teléfono falló (SQLite), se deja como estaba
    patch(tenantId, { running: false, mode: null });
    return { ...EMPTY, error: { kind: 'SERVER', message: null } };
  }
}

/** «Sincronizar» a mano para una compañía: con la confirmación (SUBMIT de los listos) o sin ella (solo CHECK: descartes, revisar, preguntar por autorizaciones). */
export async function salesSyncManual(tenantId: number, auth: PushAuth | null): Promise<TenantRunResult> {
  const r = await withLock(tenantId, () => runOne(tenantId, 'manual', auth));
  // Lote 270: el vendedor está viendo el resultado (no se avisa «requiere atención»); el recordatorio se recalcula
  await afterSalesSync('manual').catch(() => undefined);
  return r;
}

let active: Promise<void> | null = null;
let followUp: Promise<void> | null = null;
let followOpts: AutoOptions | null = null;

/**
 * Sincronización automática de todas las compañías de la sesión (solo con señal). Nunca lanza. Lote 270: `opts` dice si puede solicitar con la sesión (al
 * frente sí; en segundo plano nunca) y quién la pide; varias seguidas se juntan en una con lo más prudente.
 */
export function salesSyncAuto(opts: AutoOptions = FOREGROUND_AUTO): Promise<void> {
  if (!active) {
    active = runAuto(opts).finally(() => {
      active = null;
    });
    return active;
  }
  followOpts = mergeAutoOptions(followOpts, opts);
  if (!followUp) {
    followUp = active
      .catch(() => undefined)
      .then(() => {
        const next = followOpts ?? opts;
        followUp = null;
        followOpts = null;
        return salesSyncAuto(next);
      });
  }
  return followUp;
}

async function runAuto(opts: AutoOptions): Promise<void> {
  const userId = salesSessionUserId();
  if (!userId) return;
  let ran = false;
  const signedSent: NonNullable<TenantRunResult['signedSent']> = [];
  // las llaves borradas del teléfono sin señal (5 PIN fallidos, «Quitar registro») se revocan en el servidor ahora que la hay
  if (onlineManager.isOnline()) await flushDeviceRevokes().catch(() => undefined);
  for (const tenantId of salesSessionTenants()) {
    if (!onlineManager.isOnline()) break;
    try {
      const orders = await storage.salesOrderList(userId, tenantId);
      if (orders.length === 0) continue;
      // con pedidos listos, ¿la compañía deja enviarlos sin pedir nada? (WINDOW con la sesión verificada → SUBMIT con SESSION; si no, CHECK).
      // Lote 270: en segundo plano nunca (allowSession = false): solo CHECK.
      const ready = syncCounts(orders).ready;
      const planKind = opts.allowSession && ready > 0 ? planSubmit(await fetchSubmitAuth(tenantId), { biometricAvailable: false }).kind : null;
      const auth: PushAuth | null = autoAuthMethod({ allowSession: opts.allowSession, ready, planKind }) === 'SESSION' ? { authMethod: 'SESSION' } : null;
      ran = true;
      const r = await withLock(tenantId, () => runOne(tenantId, 'auto', auth, opts.source));
      signedSent.push(...(r.signedSent ?? []));
      // la sesión ya no valía (403 aal2_required / la compañía cambió de modo): se suben en CHECK como siempre
      if (auth && r.error?.kind === 'REAUTH') await withLock(tenantId, () => runOne(tenantId, 'auto', null, opts.source));
    } catch {
      /* el siguiente intento lo vuelve a probar */
    }
  }
  // Lote 270: avisar lo que quedó «Requiere atención» y recalcular el recordatorio
  if (ran) await afterSalesSync(opts.source).catch(() => undefined);
  // 2026-12-30: los que se solicitaron solos con la firma del teléfono: «Pedido … enviado»
  if (signedSent.length > 0) await notifySignedSent(signedSent).catch(() => undefined);
}

/**
 * Lote 270: al volver la señal (y cuando corre la tarea en segundo plano, que el sistema solo lanza con red), los pedidos que esperaban su próximo intento
 * por falta de señal se intentan ya: su backoff (30 s, 1, 2, 5, 15, 30 min) empieza de nuevo. Nunca lanza.
 */
export async function salesResetBackoff(): Promise<number> {
  const userId = salesSessionUserId();
  if (!userId) return 0;
  let changed = 0;
  for (const tenantId of salesSessionTenants()) {
    // con el cerrojo de la compañía: nunca a la mitad de un envío (no pisa lo que el envío está guardando)
    await withLock(tenantId, async () => {
      try {
        const now = Date.now();
        for (const o of await storage.salesOrderList(userId, tenantId)) {
          const next = resetBackoff(o, now);
          if (!next) continue;
          await storage.salesOrderPut(next);
          changed++;
        }
      } catch {
        /* SQLite ocupado: el backoff sigue como estaba */
      }
    });
  }
  return changed;
}
