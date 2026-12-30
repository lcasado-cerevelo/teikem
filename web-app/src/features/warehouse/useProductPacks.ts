// Empaques de los productos de una lista de líneas (recibo, conteo, recolección, avisos de salida). Desde 2026-12-30 (parte 2) la LÍNEA del API trae su empaque y manda: no
// hace falta `inventory.view`. Solo lo que no lo trae (una línea recién escogida, la línea de una orden de venta o un producto sin empaque: el API omite los vacíos) se lee
// del producto con `GET /api/v1/products?productPublicIds=…` (inventory.view), en tandas de 50 para no alargar la dirección. Sin ese permiso o si falla no se muestra
// empaque: se captura en unidades, como siempre. Comparte prefijo con la lista de productos: cambiar un producto refresca también esto.
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useCallback, useMemo } from 'react'
import { useCan } from '../../kernel/access'
import { api, unwrap } from '../../kernel/api/client'
import { warehouseKeys, type ProductListItemDto } from './api'
import { packFor, packSources, type PackSource, type PackUse } from './productPacks'
import type { CalcPack } from './quantityCalc'

const CHUNK = 50

export type PackOf = (productPublicId: string | null | undefined) => CalcPack | null

/**
 * Devuelve la función «empaque de este producto» para el uso de la pantalla (null = por unidad o todavía sin cargar). `sources`: las líneas tal como llegaron del API (con
 * su empaque) o, si no hay línea, el id del producto.
 */
export function useProductPacks(sources: readonly PackSource[], use: PackUse): PackOf {
  const canRead = useCan('inventory.view')
  // las líneas llegan en un arreglo nuevo en cada render: solo cuenta su contenido (la función devuelta queda estable mientras se teclea)
  const found = packSources(sources, use)
  const key = JSON.stringify([[...found.fromLines], found.missing])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const { fromLines, missing: ids } = useMemo(() => found, [key])
  const { data } = useQuery({
    queryKey: [warehouseKeys.products[0], 'packs', ids],
    queryFn: async () => {
      const chunks: string[][] = []
      for (let i = 0; i < ids.length; i += CHUNK) chunks.push(ids.slice(i, i + CHUNK))
      const pages = await Promise.all(chunks.map((c) => unwrap(api.GET('/api/v1/products', { params: { query: { productPublicIds: c, take: CHUNK } } }))))
      return pages.flatMap((p): ProductListItemDto[] => p.items ?? [])
    },
    enabled: canRead && ids.length > 0,
    staleTime: 60_000,
    // al agregar una línea se quedan los empaques de las demás mientras llega el nuevo
    placeholderData: keepPreviousData,
    meta: { handleAccessDenied: false },
  })
  const map = useMemo(() => new Map((data ?? []).map((p) => [p.publicId, packFor(p, use)])), [data, use])
  return useCallback((id) => (id ? (fromLines.get(id) ?? map.get(id) ?? null) : null), [fromLines, map])
}
