import { onlineManager } from '@tanstack/react-query';
import { create } from 'zustand';
import { storage } from './db';
import { bumpOrders, readSalesInfo, salesSessionTenants, salesSessionUserId } from './salesStore';
import { pushSalesOrders } from '@services/salesOfflineApi';
import { fetchSubmitAuth } from '@services/salesApi';
import { toPushOrder, type LocalOrder } from '@utils/offlineSalesRules';
import { planSubmit } from '@utils/submitAuthRules';
import { prunable, runTenantSync, serverOffset, syncCounts, type PushAuth, type SyncMode, type SyncTrigger, type TenantRunResult } from '@utils/salesSyncRules';

// Lote 268 — SINCRONIZACIÓN de los pedidos de venta tomados sin conexión (el motor puro está en utils/salesSyncRules.ts; aquí se conecta con SQLite, axios y el
// estado de la pantalla).
//  - Automática (salesSyncAuto): al abrir la app, al volver la señal, al volver al frente (OfflineProvider) y cada 15 minutos con la app al frente; también al
//    «Guardar para enviar» con señal. Sube en CHECK (borrador sin reservar ni correo); solo si la compañía está en modo WINDOW con la sesión verificada sube en
//    SUBMIT con SESSION (Lote 261: sin pedir nada). No hay tarea en segundo plano.
//  - A mano (salesSyncManual): «Sincronizar» en «Pendientes de enviar», con UNA confirmación para todos los pedidos listos de la compañía (la pide la pantalla:
//    SESSION, huella o contraseña; la contraseña solo vive en memoria durante el envío).
//  - Una sola sincronización a la vez por compañía (cerrojo); varias automáticas seguidas se juntan en una (coalescencia, como drainOutbox).
//  - Antes de cada una se borran del teléfono los enviados y descartados de hace más de 7 días.

export interface TenantSyncStatus {
  running: boolean;
  mode: SyncMode | null;
  done: number;
  total: number;
  /** Cuándo terminó la última (hora del teléfono) y qué pasó. */
  lastRunAt: number | null;
  last: TenantRunResult | null;
  lastTrigger: SyncTrigger | null;
}

const IDLE: TenantSyncStatus = { running: false, mode: null, done: 0, total: 0, lastRunAt: null, last: null, lastTrigger: null };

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

async function runOne(tenantId: number, trigger: SyncTrigger, auth: PushAuth | null): Promise<TenantRunResult> {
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
    return result;
  } catch {
    // el motor no lanza; si algo del teléfono falló (SQLite), se deja como estaba
    patch(tenantId, { running: false, mode: null });
    return { ...EMPTY, error: { kind: 'SERVER', message: null } };
  }
}

/** «Sincronizar» a mano para una compañía: con la confirmación (SUBMIT de los listos) o sin ella (solo CHECK: descartes, revisar, preguntar por autorizaciones). */
export function salesSyncManual(tenantId: number, auth: PushAuth | null): Promise<TenantRunResult> {
  return withLock(tenantId, () => runOne(tenantId, 'manual', auth));
}

let active: Promise<void> | null = null;
let followUp: Promise<void> | null = null;

/** Sincronización automática de todas las compañías de la sesión (solo con señal). Nunca lanza. */
export function salesSyncAuto(): Promise<void> {
  if (!active) {
    active = runAuto().finally(() => {
      active = null;
    });
    return active;
  }
  if (!followUp) {
    followUp = active
      .catch(() => undefined)
      .then(() => {
        followUp = null;
        return salesSyncAuto();
      });
  }
  return followUp;
}

async function runAuto(): Promise<void> {
  const userId = salesSessionUserId();
  if (!userId) return;
  for (const tenantId of salesSessionTenants()) {
    if (!onlineManager.isOnline()) return;
    try {
      const orders = await storage.salesOrderList(userId, tenantId);
      if (orders.length === 0) continue;
      // con pedidos listos, ¿la compañía deja enviarlos sin pedir nada? (WINDOW con la sesión verificada → SUBMIT con SESSION; si no, CHECK)
      let auth: PushAuth | null = null;
      if (syncCounts(orders).ready > 0) {
        const info = await fetchSubmitAuth(tenantId);
        if (planSubmit(info, { biometricAvailable: false }).kind === 'SESSION') auth = { authMethod: 'SESSION' };
      }
      const r = await withLock(tenantId, () => runOne(tenantId, 'auto', auth));
      // la sesión ya no valía (403 aal2_required / la compañía cambió de modo): se suben en CHECK como siempre
      if (auth && r.error?.kind === 'REAUTH') await withLock(tenantId, () => runOne(tenantId, 'auto', null));
    } catch {
      /* el siguiente intento lo vuelve a probar */
    }
  }
}
