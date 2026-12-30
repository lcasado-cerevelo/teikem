// Lote 8A-app — producto por código de barras o SKU, de la base local (kernel/sync/download.ts lo mantiene al día).
// Compartido por Recibir, Despacho y Conteo.
import { getDb } from '../db/database'

export type TrackingType = 'NONE' | 'LOT' | 'SERIAL'

export interface LocalProduct {
  publicId: string
  sku: string
  name: string
  trackingTypeCode: TrackingType
  /** Dueño 3PL del producto (null si es inventario propio del tenant), ya sincronizado con el producto. */
  ownerClientPublicId: string | null
  ownerName: string | null
}

export function findProductByCode(code: string): LocalProduct | null {
  const row = getDb().getFirstSync<{
    public_id: string
    sku: string
    name: string
    tracking_type_code: string | null
    owner_client_public_id: string | null
    owner_name: string | null
  }>(
    'SELECT public_id, sku, name, tracking_type_code, owner_client_public_id, owner_name FROM product WHERE is_active = 1 AND (barcode = ? OR sku = ?) LIMIT 1',
    [code, code],
  )
  if (!row) return null
  const tracking = row.tracking_type_code === 'LOT' || row.tracking_type_code === 'SERIAL' ? row.tracking_type_code : 'NONE'
  return {
    publicId: row.public_id,
    sku: row.sku,
    name: row.name,
    trackingTypeCode: tracking,
    ownerClientPublicId: row.owner_client_public_id,
    ownerName: row.owner_name,
  }
}

/**
 * Empaques del producto (2026-12-30): tres, independientes y opcionales. Cada pantalla dice CUÁL usa:
 *  - `receiving` (RECIBO): Recibir.
 *  - `storage` (ALMACENAJE): Conteo, Transferir y Ajustar.
 *  - `dispatch` (DESPACHO): Despacho manual, de órdenes de venta y de avisos de salida.
 * Sin empaque (null) = por unidad. Lo guardado y el inventario van siempre en unidad base: el empaque solo ayuda a capturar y a leer el equivalente.
 */
export type PackUse = 'receiving' | 'storage' | 'dispatch'

/** Columnas de la tabla local `product` de cada empaque (el de recibo conserva las de siempre). */
export const PACK_COLUMNS: Record<PackUse, { name: string; qty: string }> = {
  receiving: { name: 'pack_uom_name', qty: 'pack_qty' },
  storage: { name: 'storage_pack_uom_name', qty: 'storage_pack_qty' },
  dispatch: { name: 'dispatch_pack_uom_name', qty: 'dispatch_pack_qty' },
}

/** Empaque del producto para ese uso (Caja de 12, Barril de 50…) de la base local, por SKU o por id público; null si no tiene (por unidad) o no está descargado. */
export function findProductPack(ref: { sku?: string | null; publicId?: string | null }, use: PackUse): { name: string; qty: number } | null {
  try {
    const col = PACK_COLUMNS[use]
    const row = getDb().getFirstSync<{ pack_name: string | null; pack_qty: number | null }>(
      `SELECT ${col.name} AS pack_name, ${col.qty} AS pack_qty FROM product WHERE (public_id = ? OR sku = ?) LIMIT 1`,
      [ref.publicId ?? '', ref.sku ?? ''],
    )
    return row?.pack_name && row.pack_qty && row.pack_qty > 0 ? { name: row.pack_name, qty: row.pack_qty } : null
  } catch {
    return null
  }
}
