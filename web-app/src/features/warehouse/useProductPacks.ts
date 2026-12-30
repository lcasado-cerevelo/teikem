// Empaques de los productos de una lista de líneas (recibo, recolección, avisos de salida): las líneas del API no traen el empaque, así que se lee del producto con
// `GET /api/v1/products?productPublicIds=…` (inventory.view), en tandas de 50 para no alargar la dirección. Sin ese permiso o si falla no se muestra empaque: se captura
// en unidades, como siempre. Comparte prefijo con la lista de productos: cambiar un producto refresca también esto.
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useCallback, useMemo } from 'react'
import { useCan } from '../../kernel/access'
import { api, unwrap } from '../../kernel/api/client'
import { warehouseKeys, type ProductListItemDto } from './api'
import { packFor, uniqueProductIds, type PackUse } from './productPacks'
import type { CalcPack } from './quantityCalc'

const CHUNK = 50

export type PackOf = (productPublicId: string | null | undefined) => CalcPack | null

/** Devuelve la función «empaque de este producto» para el uso de la pantalla (null = por unidad o todavía sin cargar). */
export function useProductPacks(productPublicIds: readonly (string | null | undefined)[], use: PackUse): PackOf {
  const canRead = useCan('inventory.view')
  const ids = uniqueProductIds(productPublicIds)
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
  return useCallback((id) => (id ? (map.get(id) ?? null) : null), [map])
}
