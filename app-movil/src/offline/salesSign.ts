import { storage } from './db';
import { bumpOrders } from './salesStore';
import type { DeviceSigner } from '@services/deviceKey';
import { canonicalFromPush, needsSignature } from '@utils/deviceKeyRules';
import { toPushOrder, type LocalOrder } from '@utils/offlineSalesRules';
import { isDeviceProblemCode } from '@utils/salesSyncRules';

// 2026-12-30 — FIRMAR con la llave del teléfono los pedidos que quedaron listos (los pedidos sin conexión que suben solos). Se firma EXACTAMENTE lo que viaja
// (toPushOrder): la cadena canónica v1 de la compañía, la persona, la clave y la revisión del pedido, el cliente y sus líneas. La firma se guarda junto al pedido
// (sync.deviceSignature) con la revisión que se firmó: si el pedido se edita, deja de valer.

/** El pedido con su firma (y sin el motivo de una firma anterior que el servidor no aceptó), o null si no se puede firmar. */
export function withSignature(o: LocalOrder, signer: DeviceSigner, now: number): LocalOrder | null {
  if (o.userId !== signer.userId) return null;
  const signedAtUtc = new Date(now).toISOString();
  const canonical = canonicalFromPush(toPushOrder(o), { tenantId: o.tenantId, userId: o.userId }, signedAtUtc);
  const signature = canonical ? signer.sign(canonical) : null;
  if (!signature) return null;
  const onlyDevice = o.problems.length > 0 && o.problems.every((p) => isDeviceProblemCode(p.code));
  return {
    ...o,
    problems: o.problems.filter((p) => !isDeviceProblemCode(p.code)),
    // firmado de nuevo tras un rechazo de la firma: vuelve a intentarse ya (sin esperar)
    sync: { ...(o.sync ?? {}), deviceSignature: { deviceId: signer.deviceId, signedAtUtc, signature, revision: o.revision }, deviceRejected: null, ...(onlyDevice ? { attempts: 0, nextAttemptAt: 0 } : {}) },
  };
}

/** Firma y guarda los pedidos dados (por su clave) que estén listos y sin una firma que valga. Devuelve cuántos quedaron firmados. */
export async function signLocalOrders(keys: readonly string[], signer: DeviceSigner): Promise<number> {
  let n = 0;
  for (const key of keys) {
    const o = await storage.salesOrderGet(key);
    // uno que se está enviando ahora mismo no se toca (lo guarda el envío al volver)
    if (!o || o.state === 'SENDING' || !needsSignature(o)) continue;
    const signed = withSignature(o, signer, Date.now());
    if (!signed) continue;
    await storage.salesOrderPut(signed);
    n++;
  }
  if (n > 0) bumpOrders();
  return n;
}

/** Una llave nueva (o el registro quitado): las firmas de la llave anterior ya no valen; se borran de los pedidos de la persona para que no reboten. */
export async function clearLocalSignatures(userId: number): Promise<void> {
  let changed = false;
  for (const o of await storage.salesOrderList(userId)) {
    if (!o.sync?.deviceSignature || o.state === 'SENT' || o.state === 'DISCARDED') continue;
    await storage.salesOrderPut({ ...o, sync: { ...o.sync, deviceSignature: null } });
    changed = true;
  }
  if (changed) bumpOrders();
}
