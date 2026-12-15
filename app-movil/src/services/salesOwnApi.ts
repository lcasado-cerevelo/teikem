import { api } from '@config/axios';
import type { OwnDeleteAction, OwnLineDto, OwnModifyAction } from '@utils/ownOrderRules';

// 2026-12-15 (requerimiento 10) — «Mis pedidos»: cambiar y borrar el pedido propio mientras no se haya recolectado (sales.create; el servidor exige ser el dueño).
// Cada llamada lleva la compañía (`tenantId`) y `silentForbidden`: el 403 «Solo puede cambiar o borrar los pedidos que usted tomó.» lo muestra la pantalla.

const opts = (tenantId: number) => ({ tenantId, silentForbidden: true });

/** GET own-options (SalesOwnOrderOptionsDto). */
export interface OwnOrderOptions {
  orderPublicId: string;
  number: string;
  status: string;
  isOwner: boolean;
  deleteAction?: OwnDeleteAction | null;
  modifyAction?: OwnModifyAction | null;
  deleteBlockedReason?: string | null;
  modifyBlockedReason?: string | null;
  authorizedByName?: string | null;
  lines: OwnLineDto[];
  rowVersion?: string | null;
}

/** POST own-delete (SalesOwnDeleteResultDto): DELETED | DISCARDED | CANCELLED. */
export interface OwnDeleteResult {
  result: string;
  order?: { publicId: string; number: string; status: string } | null;
}

/** POST own-changes: lo que la pantalla usa de SalesOrderChangeDto (item.isPending = quedó esperando la segunda aprobación). */
export interface OwnChangeResult {
  item?: { changeNo?: number; isPending?: boolean; summary?: string | null; statusLabel?: string } | null;
}

export async function fetchOwnOptions(tenantId: number, publicId: string): Promise<OwnOrderOptions> {
  const { data } = await api.get<OwnOrderOptions>(`sales-orders/${publicId}/own-options`, opts(tenantId));
  return data;
}

export async function deleteOwnOrder(tenantId: number, publicId: string): Promise<OwnDeleteResult> {
  const { data } = await api.post<OwnDeleteResult>(`sales-orders/${publicId}/own-delete`, {}, opts(tenantId));
  return data;
}

export async function changeOwnOrder(tenantId: number, publicId: string, body: object): Promise<OwnChangeResult> {
  const { data } = await api.post<OwnChangeResult>(`sales-orders/${publicId}/own-changes`, body, opts(tenantId));
  return data;
}
