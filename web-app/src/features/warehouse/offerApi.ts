// Lote 229 — hooks de las OFERTAS (`/api/v1/offers`, aparte de las listas de precios) y de la foto del producto (`/api/v1/products/{id}/image`).
// Ofertas: lectura sales.view, escritura sales.pricelist (módulo SALES_ORDERS). Foto del producto: lectura inventory.view o sales.view, escritura inventory.manage.
// Toda respuesta de cambio de una oferta trae la oferta completa (con sus `warnings`): se deja en la caché del detalle y se vuelve a pedir la lista.
// Lote 231 — biblioteca de kits de oferta (`/api/v1/offers/kits`, lectura sales.view, escritura sales.pricelist): buscar, leer y cambiar un kit (el nombre
// siempre; piezas y «ajustable» solo si nunca se usó: `compositionLocked`). Todo cambio de una oferta o de un kit vuelve a pedir la biblioteca (último precio,
// en cuántas ofertas está).
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, unwrap } from '../../kernel/api/client'
import type { components } from '../../kernel/api/schema'
import { fileNameFromDisposition } from '../integrations/integrationsApi'
import type { FlyerFormat, FlyerLayout } from './offerFlyerRules'
import type { OfferPackBody } from './offerPackRules'

type S = components['schemas']
export type OfferListItemDto = S['OfferListItemDto']
export type OfferDto = S['OfferDto']
export type OfferItemDto = S['OfferItemDto']
export type OfferChainDto = S['OfferChainDto']
export type OfferWarningDto = S['OfferWarningDto']
export type OfferRequest = S['OfferRequest']
export type OfferKitRequest = S['OfferKitRequest']
export type OfferKitUpdateRequest = S['OfferKitUpdateRequest']
export type ProductImageDto = S['ProductImageDto']
export type OfferKitLibraryItemDto = S['OfferKitLibraryItemDto']

export const offerKeys = {
  list: ['/api/v1/offers'] as const,
  detail: (publicId: string | null | undefined) => ['/api/v1/offers', 'detail', publicId ?? ''] as const,
  library: ['/api/v1/offers/kits'] as const,
  flyerSettings: ['/api/v1/offers/flyer-settings'] as const,
}

// ---- Shopper de la oferta (2026-12-23) ----
/** Las letras pequeñas que la compañía propone al crear una oferta. */
export function useOfferFlyerSettings(enabled = true) {
  return useQuery({ queryKey: offerKeys.flyerSettings, queryFn: () => unwrap(api.GET('/api/v1/offers/flyer-settings')), enabled, meta: { handleAccessDenied: false } })
}

export interface OfferFlyerFile {
  blob: Blob
  /** El que pone el servidor («shopper-…-20261223.pdf»); null si no vino. */
  fileName: string | null
}

/** El shopper en PDF, Excel o CSV. `departments` = solo esos (0 = sin categoría); sin él, todos. */
export async function fetchOfferFlyer(publicId: string, query: { format: FlyerFormat; lang?: 'es' | 'en'; layout?: FlyerLayout; grouped?: boolean; departments?: number[] }): Promise<OfferFlyerFile> {
  const res = await api.GET('/api/v1/offers/{publicId}/flyer', { params: { path: { publicId }, query }, parseAs: 'blob' })
  // con parseAs blob el error también llega ya leído (ProblemDetails): unwrap lo lanza como en las demás llamadas
  const blob = (await unwrap(Promise.resolve(res))) as unknown as Blob
  return { blob, fileName: fileNameFromDisposition(res.response.headers.get('Content-Disposition')) }
}

/** Lo baja al equipo. */
export function saveOfferFlyer(file: OfferFlyerFile, format: FlyerFormat): void {
  const url = URL.createObjectURL(file.blob)
  const a = document.createElement('a')
  a.href = url
  a.download = file.fileName ?? `shopper.${format}`
  a.click()
  URL.revokeObjectURL(url)
}

/** Biblioteca de kits de oferta por SKU o nombre (`q`: el SKU o el nombre contiene; hasta 500). `enabled` = pedirla solo con la pantalla abierta. */
export function useOfferKitLibrary(query: { q?: string; includeInactive?: boolean }, enabled = true) {
  return useQuery({
    queryKey: [...offerKeys.library, 'list', query],
    queryFn: () => unwrap(api.GET('/api/v1/offers/kits', { params: { query } })),
    enabled,
    placeholderData: keepPreviousData, // mientras llega la nueva búsqueda se ven los resultados anteriores
    meta: { handleAccessDenied: false },
  })
}

/** Un kit de la biblioteca (piezas, último precio y oferta, `compositionLocked`); 404 «Kit de oferta no encontrado.» si no es kit de oferta. */
export function useOfferKitLibraryItem(productPublicId: string | null | undefined) {
  return useQuery({
    queryKey: [...offerKeys.library, 'detail', productPublicId ?? ''],
    queryFn: () => unwrap(api.GET('/api/v1/offers/kits/{productPublicId}', { params: { path: { productPublicId: productPublicId ?? '' } } })),
    enabled: Boolean(productPublicId),
    meta: { handleAccessDenied: false },
  })
}

/** `chainPublicId` = solo las ofertas activas y no vencidas que le aplican a esa cadena (ficha de la cadena, Lote 247). */
export function useOfferList(query: { q?: string; state?: string; includeInactive?: boolean; chainPublicId?: string }, enabled = true) {
  return useQuery({
    queryKey: [...offerKeys.list, 'list', query],
    queryFn: () => unwrap(api.GET('/api/v1/offers', { params: { query } })),
    enabled,
    meta: { handleAccessDenied: false },
  })
}

export function useOffer(publicId: string | null | undefined) {
  return useQuery({
    queryKey: offerKeys.detail(publicId),
    queryFn: () => unwrap(api.GET('/api/v1/offers/{publicId}', { params: { path: { publicId: publicId ?? '' } } })),
    enabled: Boolean(publicId),
    meta: { handleAccessDenied: false },
  })
}

/** Un archivo en multipart (campo `file`), como las demás fotos. */
function fileForm(file: File) {
  const form = new FormData()
  form.append('file', file)
  return { body: {}, bodySerializer: () => form }
}

export function useOfferActions() {
  const qc = useQueryClient()
  const after = (dto: OfferDto | undefined) => {
    if (dto?.publicId) qc.setQueryData(offerKeys.detail(dto.publicId), dto)
    void qc.invalidateQueries({ queryKey: [...offerKeys.list, 'list'] })
    void qc.invalidateQueries({ queryKey: offerKeys.library })
  }
  const opts = { onSuccess: after }
  const path = (publicId: string) => ({ params: { path: { publicId } } })
  const item = (publicId: string, itemId: number) => ({ params: { path: { publicId, itemId } } })
  return {
    create: useMutation({ mutationFn: (body: OfferRequest) => unwrap(api.POST('/api/v1/offers', { body })), ...opts }),
    update: useMutation({
      mutationFn: ({ publicId, body }: { publicId: string; body: OfferRequest }) => unwrap(api.PATCH('/api/v1/offers/{publicId}', { ...path(publicId), body })),
      ...opts,
    }),
    publish: useMutation({ mutationFn: (publicId: string) => unwrap(api.POST('/api/v1/offers/{publicId}/publish', path(publicId))), ...opts }),
    // Lote 234: la web ya no ofrece «Volver a borrador» (POST …/unpublish sigue en el API por compatibilidad)
    deactivate: useMutation({ mutationFn: (publicId: string) => unwrap(api.POST('/api/v1/offers/{publicId}/deactivate', path(publicId))), ...opts }),
    reactivate: useMutation({ mutationFn: (publicId: string) => unwrap(api.POST('/api/v1/offers/{publicId}/reactivate', path(publicId))), ...opts }),
    uploadImage: useMutation({
      mutationFn: ({ publicId, file }: { publicId: string; file: File }) => unwrap(api.POST('/api/v1/offers/{publicId}/image', { ...path(publicId), ...fileForm(file) })),
      ...opts,
    }),
    removeImage: useMutation({ mutationFn: (publicId: string) => unwrap(api.DELETE('/api/v1/offers/{publicId}/image', path(publicId))), ...opts }),
    addItems: useMutation({
      // «Usar un kit anterior» = un renglón con el kit de la biblioteca y su precio
      mutationFn: ({ publicId, items }: { publicId: string; items: ({ productPublicId: string; price: number } & OfferPackBody)[] }) =>
        unwrap(api.POST('/api/v1/offers/{publicId}/items', { ...path(publicId), body: { items } })),
      ...opts,
    }),
    setItemPrice: useMutation({
      mutationFn: ({ publicId, itemId, price }: { publicId: string; itemId: number; price: number }) =>
        unwrap(api.PATCH('/api/v1/offers/{publicId}/items/{itemId}', { ...item(publicId, itemId), body: { price } })),
      ...opts,
    }),
    /** 2026-12-30: el precio por paquete del renglón (con su precio por unidad si también cambia); `clearPack` lo quita. */
    setItemPack: useMutation({
      mutationFn: ({ publicId, itemId, body }: { publicId: string; itemId: number; body: OfferPackBody & { price?: number; clearPack?: boolean } }) =>
        unwrap(api.PATCH('/api/v1/offers/{publicId}/items/{itemId}', { ...item(publicId, itemId), body })),
      ...opts,
    }),
    /** Los textos libres del renglón en el shopper ('' = quitarlo). */
    setItemTexts: useMutation({
      mutationFn: ({ publicId, itemId, ...body }: { publicId: string; itemId: number; priceText: string; finePrint: string; highlight: string }) =>
        unwrap(api.PATCH('/api/v1/offers/{publicId}/items/{itemId}', { ...item(publicId, itemId), body })),
      ...opts,
    }),
    saveFlyerSettings: useMutation({
      mutationFn: (finePrintDefault: string) => unwrap(api.PUT('/api/v1/offers/flyer-settings', { body: { finePrintDefault } })),
      onSuccess: (dto) => qc.setQueryData(offerKeys.flyerSettings, dto),
    }),
    removeItem: useMutation({
      mutationFn: ({ publicId, itemId }: { publicId: string; itemId: number }) => unwrap(api.DELETE('/api/v1/offers/{publicId}/items/{itemId}', item(publicId, itemId))),
      ...opts,
    }),
    uploadItemImage: useMutation({
      mutationFn: ({ publicId, itemId, file }: { publicId: string; itemId: number; file: File }) =>
        unwrap(api.POST('/api/v1/offers/{publicId}/items/{itemId}/image', { ...item(publicId, itemId), ...fileForm(file) })),
      ...opts,
    }),
    removeItemImage: useMutation({
      mutationFn: ({ publicId, itemId }: { publicId: string; itemId: number }) => unwrap(api.DELETE('/api/v1/offers/{publicId}/items/{itemId}/image', item(publicId, itemId))),
      ...opts,
    }),
    addClients: useMutation({
      mutationFn: ({ publicId, clientPublicIds }: { publicId: string; clientPublicIds: string[] }) =>
        unwrap(api.POST('/api/v1/offers/{publicId}/clients', { ...path(publicId), body: { clientPublicIds } })),
      ...opts,
    }),
    removeClient: useMutation({
      mutationFn: ({ publicId, clientPublicId }: { publicId: string; clientPublicId: string }) =>
        unwrap(api.DELETE('/api/v1/offers/{publicId}/clients/{clientPublicId}', { params: { path: { publicId, clientPublicId } } })),
      ...opts,
    }),
    // Lote 247: cadenas a incluir o excluir (según el público de la oferta)
    addChains: useMutation({
      mutationFn: ({ publicId, chainPublicIds }: { publicId: string; chainPublicIds: string[] }) =>
        unwrap(api.POST('/api/v1/offers/{publicId}/chains', { ...path(publicId), body: { chainPublicIds } })),
      ...opts,
    }),
    removeChain: useMutation({
      mutationFn: ({ publicId, chainPublicId }: { publicId: string; chainPublicId: string }) =>
        unwrap(api.DELETE('/api/v1/offers/{publicId}/chains/{chainPublicId}', { params: { path: { publicId, chainPublicId } } })),
      ...opts,
    }),
    /** «Crear un kit nuevo»: queda en la biblioteca y nace con su renglón y su precio en esta oferta; responde el kit y la oferta. */
    createKit: useMutation({
      mutationFn: ({ publicId, body }: { publicId: string; body: OfferKitRequest }) => unwrap(api.POST('/api/v1/offers/{publicId}/kits', { ...path(publicId), body })),
      onSuccess: (dto) => after(dto.offer),
    }),
    /** Cambiar un kit de la biblioteca (`PATCH /offers/kits/{id}`): el nombre siempre; piezas y «ajustable» solo si nunca se usó (si no, 422 del servidor). */
    updateKit: useMutation({
      mutationFn: ({ productPublicId, body }: { productPublicId: string; body: OfferKitUpdateRequest }) =>
        unwrap(api.PATCH('/api/v1/offers/kits/{productPublicId}', { params: { path: { productPublicId } }, body })),
      onSuccess: () => {
        // el nombre del kit sale en los renglones de las ofertas: se vuelven a pedir (lista y detalles) junto con la biblioteca
        void qc.invalidateQueries({ queryKey: offerKeys.list })
        void qc.invalidateQueries({ queryKey: offerKeys.library })
      },
    }),
  }
}

// ---- Foto del producto (Lote 229) ----
export const productImageKey = (publicId: string | null | undefined) => ['/api/v1/products/image', publicId ?? ''] as const

export function useProductImage(publicId: string | null | undefined) {
  return useQuery({
    queryKey: productImageKey(publicId),
    queryFn: () => unwrap(api.GET('/api/v1/products/{publicId}/image', { params: { path: { publicId: publicId ?? '' } } })),
    enabled: Boolean(publicId),
    meta: { handleAccessDenied: false },
  })
}

export function useProductImageActions(publicId: string) {
  const qc = useQueryClient()
  const onSuccess = (dto: ProductImageDto) => {
    qc.setQueryData(productImageKey(publicId), dto)
    // la foto efectiva de las listas, las ofertas y el catálogo del pedido puede cambiar
    void qc.invalidateQueries({ queryKey: ['/api/v1/price-lists'] })
    void qc.invalidateQueries({ queryKey: offerKeys.list })
    void qc.invalidateQueries({ queryKey: ['/api/v1/sales-orders/catalog'] })
  }
  const path = { params: { path: { publicId } } }
  return {
    upload: useMutation({ mutationFn: (file: File) => unwrap(api.POST('/api/v1/products/{publicId}/image', { ...path, ...fileForm(file) })), onSuccess }),
    remove: useMutation({ mutationFn: () => unwrap(api.DELETE('/api/v1/products/{publicId}/image', path)), onSuccess }),
  }
}
