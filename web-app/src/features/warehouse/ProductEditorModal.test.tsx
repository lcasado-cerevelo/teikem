// Modal único de producto (Fase 5, maqueta `renderProductModalHtml`; Lote 12): orden de campos (con Marca y Modelo),
// desplegables con buscador, alta sin bloque de ajuste, edición con SKU bloqueado, interruptor "Producto activo" bloqueado
// con saldo, bloque de ajuste oculto tras "Añadir ajuste" (nota obligatoria, se oculta y refresca el Total al aplicar, el
// 409 del servidor queda dentro del bloque) y acceso a Lotes/Series. Sobre un fetch simulado.
// Lote 230: ventana ancha con bloques (Identificación, Inventario, Precios, Medidas y peso), ayuda plegada en «?», unidad de medidas y de peso
// pedidas y sugeridas (units-suggestion), volumen calculado (no editable) con las tres medidas o manual sin ellas, y lo que viaja al guardar.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { AccessProvider } from '../../kernel/access'
import { setLang } from '../../kernel/i18n/i18n'
import type { ProductDetailDto } from './api'
import { ProductEditorModal } from './ProductEditorModal'

interface Call {
  method: string
  url: URL
  body: unknown
}
const mock = vi.hoisted(() => ({
  calls: [] as Call[],
  onHand: 12,
  adjustFails: false,
  balances: false,
  defaultCategory: false,
  packErrors: null as Record<string, string[]> | null,
  suggestion: { regionCode: 'PR', system: 'IMPERIAL', dimensionUnit: 'IN', largeDimensionUnit: 'FT', weightUnit: 'LB', dimensionUnits: ['IN', 'CM', 'FT', 'M'], weightUnits: ['LB', 'KG'] } as Record<string, unknown>,
}))
vi.mock('../../kernel/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../kernel/api/client')>()
  const fetch = async (req: Request) => {
    const url = new URL(req.url)
    const text = req.method === 'GET' ? '' : await req.text()
    mock.calls.push({ method: req.method, url, body: text ? JSON.parse(text) : null })
    const body = route(req.method, url)
    return body instanceof Response ? body : new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }
  return { ...actual, api: actual.createApiClient({ baseUrl: 'http://api.test', fetch }) }
})

const WH = '11111111-1111-1111-1111-111111111111'
const PID = 'aaaaaaaa-0000-0000-0000-000000000001'

const LOOKUPS: Record<string, { code: string; label: string; sortOrder: number }[]> = {
  TrackingType: [
    { code: 'NONE', label: 'Ninguno', sortOrder: 1 },
    { code: 'LOT', label: 'Lote', sortOrder: 2 },
    { code: 'SERIAL', label: 'Serie', sortOrder: 3 },
  ],
  UnitOfMeasure: [
    { code: 'UN', label: 'Unidad', sortOrder: 1 },
    { code: 'BOX', label: 'Caja', sortOrder: 2 },
    { code: 'PALLET', label: 'Tarima', sortOrder: 3 },
  ],
  AdjustmentReason: [
    { code: 'FOUND', label: 'Encontrado', sortOrder: 1 },
    { code: 'COUNT_VARIANCE', label: 'Diferencia de conteo', sortOrder: 2 },
    { code: 'DAMAGE', label: 'Daño', sortOrder: 3 },
  ],
}

const BINS = [{ id: 10, code: 'A-01', zoneId: 1, zoneCode: 'A', zoneTypeCode: 'STORAGE', isActive: true }]

function route(method: string, url: URL): unknown {
  const p = url.pathname
  if (p.startsWith('/api/v1/catalogs/')) return LOOKUPS[p.slice('/api/v1/catalogs/'.length)] ?? []
  if (p === '/api/v1/product-categories') {
    // isDefault = la categoría por defecto de los productos nuevos (Ajustes de la compañía → Operación)
    return [
      { id: 3, name: 'Médico', path: 'Médico', isActive: true, productCount: 1, isDefault: false },
      { id: 7, name: 'AxisCare', path: 'AxisCare', isActive: true, productCount: 20, isDefault: mock.defaultCategory },
      { id: 9, name: 'Nitrilo', path: 'Guantes / Nitrilo', parentId: 8, isActive: true, productCount: 2, isDefault: false },
    ]
  }
  if (p === '/api/v1/warehouses') return [{ id: 1, publicId: WH, code: 'ALM-01', name: 'Almacén principal', isActive: true }]
  if (p === `/api/v1/warehouses/${WH}/bins`) {
    // listado paginado (Lote 1); el modal pide la posición por defecto por id (binIds)
    const ids = url.searchParams.getAll('binIds').map(Number)
    const items = BINS.filter((x) => ids.length === 0 || ids.includes(x.id))
    return { total: items.length, skip: 0, take: 100, items }
  }
  if (p === '/api/v1/inventory/balances' && mock.balances)
    return {
      total: 3, skip: 0, take: 200, totalOnHand: 17, totalAvailable: 12,
      items: [
        { id: 1, warehouseCode: 'ALM-01', binCode: 'A-01', zoneCode: 'PCK', lotNumber: 'L-3', expiryDate: '2026-12-31', qtyOnHand: 12, qtyReserved: 2, qtyAvailable: 10 },
        { id: 2, warehouseCode: 'ALM-01', binCode: 'B-02', zoneCode: 'RES', qtyOnHand: 5, qtyReserved: 3, qtyAvailable: 2 },
        { id: 3, warehouseCode: 'ALM-01', binCode: 'C-03', zoneCode: 'RES', qtyOnHand: 0, qtyReserved: 0, qtyAvailable: 0 },
      ],
    }
  if (p === '/api/v1/products/brands') return ['Abbott', 'Roche']
  if (p === '/api/v1/products/units-suggestion') return mock.suggestion
  if (p === `/api/v1/products/${PID}` && method === 'GET') return { ...detail({ trackingTypeCode: 'NONE' }), product: { ...detail().product, trackingTypeCode: 'NONE', qtyOnHand: mock.onHand } }
  if (mock.packErrors && (method === 'POST' || method === 'PATCH') && p.startsWith('/api/v1/products'))
    return new Response(JSON.stringify({ title: 'Hay datos inválidos.', status: 400, code: 'validation', errors: mock.packErrors }), {
      status: 400,
      headers: { 'Content-Type': 'application/problem+json' },
    })
  if (p === `/api/v1/products/${PID}` && method === 'PATCH') return detail()
  if (p === '/api/v1/products' && method === 'POST') return { product: { id: 99, publicId: PID } }
  // Lote 237: el campo «Impuesto» guarda por el endpoint de Impuestos
  if (p.startsWith('/api/v1/tax/products/') && p.endsWith('/category') && method === 'PUT') return { productId: 7, sku: 'GLU-100', name: 'Medidor de glucosa', category: 'EXEMPT' }
  if (p === '/api/v1/inventory/adjustments' && method === 'POST') {
    if (mock.adjustFails)
      return new Response(
        JSON.stringify({ title: 'Inventario insuficiente de GLU-100 en A-01: disponible 12, solicitado 20.', status: 409, code: 'insufficient_stock' }),
        { status: 409, headers: { 'Content-Type': 'application/problem+json' } },
      )
    mock.onHand -= 2
    return { transactions: [], balances: [] }
  }
  return new Response(JSON.stringify({ title: 'Sin acceso', code: 'forbidden' }), { status: 403 })
}

function detail(over: Partial<NonNullable<ProductDetailDto['product']>> = {}): ProductDetailDto {
  return {
    product: {
      id: 7,
      publicId: PID,
      sku: 'GLU-100',
      name: 'Medidor de glucosa',
      categoryId: 3,
      baseUomCode: 'UN',
      trackingTypeCode: 'LOT',
      qtyOnHand: 12,
      qtyReserved: 0,
      qtyAvailable: 12,
      minQty: 5,
      isActive: true,
      isOwn: true,
      ...over,
    },
    preferredWarehousePublicId: WH,
    preferredBinId: 10,
    hasMovements: true,
    rowVersion: 'AAAAAAAAB9E=',
  }
}

type PackPair = [string, number] | null
/** Los tres empaques de la ficha (recibo, almacenaje, despacho); null = por unidad. */
const packs = (r: PackPair, s: PackPair, d: PackPair) => ({
  packUomCode: r?.[0] ?? null, packQty: r?.[1] ?? null,
  storagePackUomCode: s?.[0] ?? null, storagePackQty: s?.[1] ?? null,
  dispatchPackUomCode: d?.[0] ?? null, dispatchPackQty: d?.[1] ?? null,
})

/** Lote 237: el PUT de la categoría de impuesto del producto. */
const isTaxPut = (c: Call) => c.method === 'PUT' && c.url.pathname.startsWith('/api/v1/tax/products/')

function wrap(ui: ReactNode, permissions: string[], modules: string[] = ['WMS_LOTSERIAL']) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <AccessProvider permissions={permissions} modules={modules}>
          {ui}
        </AccessProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  )
}

/** Etiquetas de los campos de los bloques del formulario principal, en orden de aparición (sin los campos personalizados). */
function mainLabels(dialog: HTMLElement): string[] {
  const fieldset = dialog.querySelector('fieldset.pe-fields')!
  const rows = ['.pe-grid', '.productPackaging-line']
  const selector = rows.flatMap((r) => [`.pe-block:not(.pe-custom) ${r} > .f > label`, `.pe-block:not(.pe-custom) ${r} > .f > .f-head > label`]).join(', ')
  return Array.from(fieldset.querySelectorAll(selector)).map((l) =>
    (l.textContent ?? '').replace('*', '').trim(),
  )
}

/** El diálogo ya con su formulario (mientras cargan los catálogos es otro diálogo, con el indicador de carga). */
function findDialog(name: string): Promise<HTMLElement> {
  return waitFor(() => {
    const dialog = screen.getByRole('dialog', { name })
    if (!dialog.querySelector('form')) throw new Error('cargando')
    return dialog
  })
}

beforeAll(() => setLang('es'))
beforeEach(() => {
  mock.calls = []
  mock.onHand = 12
  mock.adjustFails = false
  mock.balances = false
  mock.defaultCategory = false
  mock.packErrors = null
  mock.suggestion = { regionCode: 'PR', system: 'IMPERIAL', dimensionUnit: 'IN', largeDimensionUnit: 'FT', weightUnit: 'LB', dimensionUnits: ['IN', 'CM', 'FT', 'M'], weightUnits: ['LB', 'KG'] }
})

/** Abre el bloque de ajuste, elige "Bajar" (Lote 14, D11) y llena Cantidad (positiva) y Motivo (Daño, con el buscador). */
async function fillAdjust(user: ReturnType<typeof userEvent.setup>, dialog: HTMLElement, qty: string) {
  await user.click(await within(dialog).findByRole('button', { name: /Añadir ajuste/ }))
  await user.click(await within(dialog).findByRole('radio', { name: /Bajar/ }))
  await user.type(await within(dialog).findByLabelText(/^Cantidad/), qty)
  await user.type(within(dialog).getByRole('combobox', { name: /^Motivo/ }), 'dañ')
  await user.click(await within(dialog).findByRole('option', { name: 'Daño' }))
}

describe('ProductEditorModal', () => {
  it('alta (Lote 230): ventana ancha con los bloques y sus campos en orden, Rastreo "Ninguno" y Unidad por defecto, sin interruptor ni ajuste', async () => {
    wrap(<ProductEditorModal open product={null} onClose={() => {}} />, ['inventory.view', 'inventory.manage', 'inventory.adjust'])
    const dialog = await findDialog('Nuevo producto')
    await within(dialog).findByLabelText(/^SKU/)
    expect(dialog).toHaveClass('xl')
    // (el bloque de campos personalizados se oculta por CSS cuando la compañía no tiene ninguno)
    // Lote 229: el bloque «Foto» va primero (con un producto nuevo solo avisa que la foto se pone después de guardar)
    expect(within(dialog).getAllByRole('heading', { level: 3 }).map((h) => h.textContent).slice(0, 6)).toEqual([
      'Foto',
      'Identificación',
      'Inventario',
      'Empaque',
      'Precios',
      'Medidas y peso',
    ])
    expect(mainLabels(dialog)).toEqual([
      // Identificación
      'SKU',
      'Nombre',
      'Unidad',
      'Categoría',
      'Marca',
      'Modelo',
      // Inventario
      'Rastreo',
      'Dueño del inventario',
      'Rotación',
      'Código de barras',
      'Punto de reorden',
      'Almacén por defecto',
      'Posición por defecto',
      'Mínimo de picking',
      'Máximo de picking',
      'Total (se ajusta al editar)',
      // Empaque (2026-12-30: bloque propio; con la casilla marcada, un solo renglón)
      'Empaque (opcional)',
      'Unidades por empaque',
      // Precios
      'Costo de compra',
      'Precio de venta',
      'Unidades del paquete de venta',
      // Medidas y peso
      'Unidad de las medidas',
      'Largo',
      'Ancho',
      'Alto',
      'Volumen (in³)',
      'Peso',
      'Unidad del peso',
    ])
    // la ayuda larga queda plegada en el «?» de la etiqueta
    expect(within(dialog).queryByText(/De qué saldo de este producto sale primero/)).toBeNull()
    await userEvent.setup().click(within(dialog).getByRole('button', { name: 'Ayuda: Rotación' }))
    expect(within(dialog).getByRole('note')).toHaveTextContent(/De qué saldo de este producto sale primero/)
    expect(within(dialog).getByRole('button', { name: 'Ayuda: Unidades por empaque' })).toBeInTheDocument()
    // la categoría se ve como ruta «Categoría → Subcategoría»
    await userEvent.setup().click(within(dialog).getByRole('combobox', { name: 'Categoría' }))
    expect(await within(dialog).findByRole('option', { name: 'Guantes → Nitrilo' })).toBeInTheDocument()
    // desplegables con buscador: muestran la etiqueta del catálogo
    expect(within(dialog).getByRole('combobox', { name: 'Rastreo' })).toHaveValue('Ninguno')
    expect(within(dialog).getByRole('combobox', { name: 'Unidad' })).toHaveValue('Unidad')
    expect(within(dialog).getByRole('combobox', { name: 'Categoría' })).toHaveValue('')
    // sin el interruptor «Producto activo» (el de «Se vende solo por paquete» sí está, apagado y deshabilitado sin empaque)
    expect(within(dialog).queryByRole('switch', { name: /Producto activo/ })).toBeNull()
    expect(within(dialog).queryByRole('button', { name: /Aplicar ajuste/ })).toBeNull()
    expect(within(dialog).queryByRole('button', { name: /Añadir ajuste/ })).toBeNull()
    expect(within(dialog).getByRole('button', { name: 'Cancelar' })).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Guardar' })).toBeInTheDocument()
  })

  it('alta con categoría por defecto en los ajustes: llega con esa categoría y se manda al guardar; sin default, vacía', async () => {
    const user = userEvent.setup()
    mock.defaultCategory = true
    const { unmount } = wrap(<ProductEditorModal open product={null} onClose={() => {}} />, ['inventory.view', 'inventory.manage'])
    const dialog = await findDialog('Nuevo producto')
    expect(await within(dialog).findByRole('combobox', { name: 'Categoría' })).toHaveValue('AxisCare')
    await user.type(within(dialog).getByLabelText(/^SKU/), 'NEW-2')
    await user.type(within(dialog).getByLabelText(/^Nombre/), 'Producto con default')
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(mock.calls.some((c) => c.method === 'POST')).toBe(true))
    expect(mock.calls.find((c) => c.method === 'POST')!.body).toMatchObject({ sku: 'NEW-2', categoryId: 7 })
    unmount()

    // sin default en los ajustes: ninguna categoría preseleccionada
    mock.defaultCategory = false
    wrap(<ProductEditorModal open product={null} onClose={() => {}} />, ['inventory.view', 'inventory.manage'])
    const again = await findDialog('Nuevo producto')
    expect(await within(again).findByRole('combobox', { name: 'Categoría' })).toHaveValue('')
  })

  it('edición: la categoría por defecto NO se aplica a un producto que ya existe (conserva la suya o queda sin categoría)', async () => {
    mock.defaultCategory = true
    const { unmount } = wrap(<ProductEditorModal open product={detail()} onClose={() => {}} />, ['inventory.view', 'inventory.manage'])
    const dialog = await findDialog('Editar producto')
    expect(await within(dialog).findByRole('combobox', { name: 'Categoría' })).toHaveValue('Médico')
    unmount()

    wrap(<ProductEditorModal open product={detail({ categoryId: null })} onClose={() => {}} />, ['inventory.view', 'inventory.manage'])
    const noCategory = await findDialog('Editar producto')
    expect(await within(noCategory).findByRole('combobox', { name: 'Categoría' })).toHaveValue('')
  })

  it('alta: sin SKU no llama al API y muestra el mensaje del manual', async () => {
    const user = userEvent.setup()
    wrap(<ProductEditorModal open product={null} onClose={() => {}} />, ['inventory.view', 'inventory.manage'])
    const dialog = await findDialog('Nuevo producto')
    await user.type(await within(dialog).findByLabelText(/^Nombre/), 'Producto')
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }))
    expect(await within(dialog).findByText('El SKU es obligatorio.')).toBeInTheDocument()
    expect(mock.calls.some((c) => c.method === 'POST')).toBe(false)
  })

  it('edición: SKU bloqueado, Total con el saldo y "usa Ajustar abajo", interruptor bloqueado con saldo y su nota', async () => {
    wrap(<ProductEditorModal open product={detail()} onClose={() => {}} />, ['inventory.view', 'inventory.manage'])
    const dialog = await findDialog('Editar producto')
    const sku = await within(dialog).findByLabelText('SKU')
    expect(sku).toHaveValue('GLU-100')
    expect(sku).toBeDisabled()
    expect(within(dialog).getByLabelText('Total (usa Ajustar abajo)')).toHaveValue('12')
    const active = within(dialog).getByRole('switch', { name: 'Producto activo (aparece al crear órdenes)' })
    expect(active).toBeChecked()
    expect(active).toBeDisabled()
    expect(within(dialog).getByText('No se puede desactivar mientras tenga inventario disponible.')).toBeInTheDocument()
    // sin inventory.adjust no hay bloque de ajuste
    expect(within(dialog).queryByRole('button', { name: /Aplicar ajuste/ })).toBeNull()
    // rastreo por lote: acceso a los lotes desde el modal, sin series
    expect(within(dialog).getByRole('link', { name: 'Ver lotes' })).toHaveAttribute('href', `/warehouse/products/${PID}?tab=lots`)
    expect(within(dialog).queryByRole('link', { name: 'Ver series' })).toBeNull()
  })

  it('panel colapsable "Dónde está": no pide nada hasta abrirlo; luego lista las posiciones con existencia (en mano, reservado, disponible) y el total', async () => {
    const user = userEvent.setup()
    mock.balances = true
    wrap(<ProductEditorModal open product={detail()} onClose={() => {}} />, ['inventory.view', 'inventory.manage'])
    const dialog = await findDialog('Editar producto')
    await within(dialog).findByLabelText('SKU')
    expect(mock.calls.some((c) => c.url.pathname === '/api/v1/inventory/balances')).toBe(false)
    await user.click(within(dialog).getByText('Dónde está (existencia por posición)'))
    const table = await within(dialog).findByRole('table')
    expect(within(table).getByText('A-01')).toBeInTheDocument()
    expect(within(table).getByText('L-3 · 2026-12-31')).toBeInTheDocument()
    expect(within(table).getByText('B-02')).toBeInTheDocument()
    // la posición sin existencia no se lista
    expect(within(table).queryByText('C-03')).toBeNull()
    // total: 12 + 5 en mano, 2 + 3 reservado, 10 + 2 disponible
    const total = within(table).getByRole('row', { name: /Total/ })
    expect(within(total).getAllByRole('cell').map((c) => c.textContent)).toEqual(['17', '5', '12'])
    const query = mock.calls.find((c) => c.url.pathname === '/api/v1/inventory/balances')!.url.searchParams
    expect(query.getAll('productPublicIds')).toEqual([PID])
    expect(query.get('includeZero')).toBe('false')
  })

  it('edición sin saldo: el interruptor se puede apagar; serie: Ver lotes y Ver series', async () => {
    mock.onHand = 0
    wrap(<ProductEditorModal open product={detail({ qtyOnHand: 0, trackingTypeCode: 'SERIAL' })} onClose={() => {}} />, [
      'inventory.view',
      'inventory.manage',
    ])
    const dialog = await findDialog('Editar producto')
    const active = await within(dialog).findByRole('switch', { name: /Producto activo/ })
    expect(active).toBeEnabled()
    expect(within(dialog).queryByText('No se puede desactivar mientras tenga inventario disponible.')).toBeNull()
    expect(within(dialog).getByRole('link', { name: 'Ver series' })).toHaveAttribute('href', `/warehouse/products/${PID}?tab=serials`)
  })

  it('ajuste oculto tras "Añadir ajuste"; Subir/Bajar con motivos según la dirección, sin los reservados; nota obligatoria sin llamar al API', async () => {
    const user = userEvent.setup()
    wrap(<ProductEditorModal open product={detail({ trackingTypeCode: 'NONE' })} onClose={() => {}} />, [
      'inventory.view',
      'inventory.manage',
      'inventory.adjust',
    ])
    const dialog = await findDialog('Editar producto')
    expect(await within(dialog).findByRole('button', { name: /Añadir ajuste/ })).toBeInTheDocument()
    expect(within(dialog).queryByLabelText(/^Cantidad/)).toBeNull()
    expect(within(dialog).queryByRole('button', { name: /Aplicar ajuste/ })).toBeNull()

    await user.click(within(dialog).getByRole('button', { name: /Añadir ajuste/ }))
    // los motivos reservados al sistema no se ofrecen
    await user.type(within(dialog).getByRole('combobox', { name: /^Motivo/ }), 'diferencia')
    expect(await within(dialog).findByText('Sin coincidencias')).toBeInTheDocument()
    await user.clear(within(dialog).getByRole('combobox', { name: /^Motivo/ }))
    // al bajar no se ofrece Encontrado (D11)
    await user.click(within(dialog).getByRole('radio', { name: /Bajar/ }))
    await user.type(within(dialog).getByRole('combobox', { name: /^Motivo/ }), 'encon')
    expect(await within(dialog).findByText('Sin coincidencias')).toBeInTheDocument()
    await user.clear(within(dialog).getByRole('combobox', { name: /^Motivo/ }))
    await user.click(within(dialog).getByRole('radio', { name: /Subir/ }))
    await user.type(within(dialog).getByRole('combobox', { name: /^Motivo/ }), 'encon')
    await user.click(await within(dialog).findByRole('option', { name: 'Encontrado' }))
    await user.type(within(dialog).getByLabelText(/^Cantidad/), '2')
    await user.click(within(dialog).getByRole('button', { name: /Aplicar ajuste/ }))
    expect(await within(dialog).findByText('Escriba una nota que explique el ajuste.')).toBeInTheDocument()
    expect(mock.calls.some((c) => c.method === 'POST')).toBe(false)

    // Cancelar ajuste lo cierra; al volver a abrirlo está limpio
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar ajuste' }))
    await user.click(await within(dialog).findByRole('button', { name: /Añadir ajuste/ }))
    expect(within(dialog).getByLabelText(/^Cantidad/)).toHaveValue(null)
    expect(within(dialog).getByRole('radio', { name: /Subir/ })).toHaveAttribute('aria-checked', 'false')
  })

  it('Aplicar ajuste: POST con la nota, el producto fijo y la posición por defecto; refresca el Total y oculta el bloque', async () => {
    const user = userEvent.setup()
    wrap(<ProductEditorModal open product={detail({ trackingTypeCode: 'NONE' })} onClose={() => {}} />, [
      'inventory.view',
      'inventory.manage',
      'inventory.adjust',
    ])
    const dialog = await findDialog('Editar producto')
    await fillAdjust(user, dialog, '2')
    await user.type(within(dialog).getByLabelText(/^Nota/), 'Caja dañada en plataforma')
    await user.click(within(dialog).getByRole('button', { name: /Aplicar ajuste/ }))
    await waitFor(() => expect(mock.calls.some((c) => c.method === 'POST')).toBe(true))
    const post = mock.calls.find((c) => c.method === 'POST')!
    expect(post.url.pathname).toBe('/api/v1/inventory/adjustments')
    expect(post.body).toEqual({ productPublicId: PID, warehousePublicId: WH, binId: 10, quantity: -2, reason: 'DAMAGE', notes: 'Caja dañada en plataforma' })
    // el Total del modal pasa a lo que dice la ficha refrescada y el bloque vuelve a quedar oculto
    await waitFor(() => expect(within(dialog).getByLabelText('Total (usa Ajustar abajo)')).toHaveValue('10'))
    expect(await within(dialog).findByRole('button', { name: /Añadir ajuste/ })).toBeInTheDocument()
    expect(within(dialog).queryByLabelText(/^Nota/)).toBeNull()
    expect(screen.getByRole('dialog', { name: 'Editar producto' })).toBeInTheDocument()
  })

  it('409 insufficient_stock: el mensaje del servidor queda dentro del bloque y el bloque sigue abierto', async () => {
    const user = userEvent.setup()
    mock.adjustFails = true
    wrap(<ProductEditorModal open product={detail({ trackingTypeCode: 'NONE' })} onClose={() => {}} />, [
      'inventory.view',
      'inventory.manage',
      'inventory.adjust',
    ])
    const dialog = await findDialog('Editar producto')
    await fillAdjust(user, dialog, '20')
    await user.type(within(dialog).getByLabelText(/^Nota/), 'Merma')
    await user.click(within(dialog).getByRole('button', { name: /Aplicar ajuste/ }))
    const block = dialog.querySelector('form.pe-adjust') as HTMLElement
    expect(await within(block).findByRole('alert')).toHaveTextContent('Inventario insuficiente de GLU-100 en A-01: disponible 12, solicitado 20.')
    expect(within(dialog).getByLabelText(/^Nota/)).toHaveValue('Merma')
    expect(within(dialog).getByLabelText('Total (usa Ajustar abajo)')).toHaveValue('12')
  })

  it('alta con Marca y Modelo; edición: quitar la marca manda "" (PATCH) y el modelo sin cambio va null', async () => {
    const user = userEvent.setup()
    const { unmount } = wrap(<ProductEditorModal open product={null} onClose={() => {}} />, ['inventory.view', 'inventory.manage'])
    let dialog = await findDialog('Nuevo producto')
    await user.type(await within(dialog).findByLabelText(/^SKU/), 'NEW-1')
    await user.type(within(dialog).getByLabelText(/^Nombre/), 'Producto nuevo')
    // sugerencias de marcas existentes (datalist), pero se puede escribir una nueva
    const brand = within(dialog).getByLabelText('Marca')
    await waitFor(() => expect(document.getElementById(brand.getAttribute('list')!)?.querySelectorAll('option')).toHaveLength(2))
    await user.type(brand, 'Marca Nueva')
    await user.type(within(dialog).getByLabelText('Modelo'), 'X-200')
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(mock.calls.some((c) => c.method === 'POST')).toBe(true))
    expect(mock.calls.find((c) => c.method === 'POST')!.body).toMatchObject({ sku: 'NEW-1', brand: 'Marca Nueva', model: 'X-200' })
    unmount()

    mock.calls = []
    wrap(<ProductEditorModal open product={detail({ brand: 'Abbott', model: 'Lite' })} onClose={() => {}} />, ['inventory.view', 'inventory.manage'])
    dialog = await findDialog('Editar producto')
    expect(await within(dialog).findByLabelText('Marca')).toHaveValue('Abbott')
    await user.clear(within(dialog).getByLabelText('Marca'))
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(mock.calls.some((c) => c.method === 'PATCH')).toBe(true))
    const patch = mock.calls.find((c) => c.method === 'PATCH')!.body as Record<string, unknown>
    expect(patch.brand).toBe('')
    expect(patch.model).toBeNull()
  })

  // 2026-12-30 (V12): «Se vende solo por paquete» va con el precio, con sus propias unidades; el empaque no la toca
  it('«Se vende solo por paquete»: en «Precios», no en «Empaque»; sus unidades se habilitan con la casilla, son obligatorias y no piden empaque', async () => {
    const user = userEvent.setup()
    const { unmount } = wrap(<ProductEditorModal open product={null} onClose={() => {}} />, ['inventory.view', 'inventory.manage'])
    let dialog = await findDialog('Nuevo producto')
    const sbp = () => within(within(dialog).getByRole('region', { name: 'Precios' })).getByRole('switch', { name: 'Se vende solo por paquete' })
    const qty = () => within(within(dialog).getByRole('region', { name: 'Precios' })).getByLabelText('Unidades del paquete de venta')
    await user.type(await within(dialog).findByLabelText(/^SKU/), 'PAQ-6')
    expect(within(within(dialog).getByRole('region', { name: 'Empaque' })).queryByRole('switch', { name: 'Se vende solo por paquete' })).toBeNull()
    expect(sbp()).toBeEnabled()
    expect(qty()).toBeDisabled()
    await user.type(within(dialog).getByLabelText(/^Nombre/), 'Guantes x 6')
    await user.click(sbp())
    expect(qty()).toBeEnabled()
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }))
    expect(await within(dialog).findByText('Indique cuántas unidades trae el paquete de venta.')).toBeInTheDocument()
    expect(mock.calls.some((c) => c.method === 'POST')).toBe(false)
    await user.type(qty(), '6')
    expect(await within(dialog).findByText('En los pedidos se pide de 6 en 6.')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(mock.calls.some((c) => c.method === 'POST')).toBe(true))
    expect(mock.calls.find((c) => c.method === 'POST')!.body).toMatchObject({ sku: 'PAQ-6', packUom: null, packQty: null, sellByPack: true, salePackQty: 6 })
    unmount()

    // edición: cambiar el empaque no toca la regla (null = sin cambio)
    mock.calls = []
    const second = wrap(<ProductEditorModal open product={detail({ ...packs(['BOX', 6], ['BOX', 6], ['BOX', 6]), sellByPack: true, salePackQty: 4 })} onClose={() => {}} />, ['inventory.view', 'inventory.manage'])
    dialog = await findDialog('Editar producto')
    expect(sbp()).toBeChecked()
    expect(qty()).toHaveValue(4)
    await user.clear(within(dialog).getByLabelText(/^Unidades por empaque/))
    await user.type(within(dialog).getByLabelText(/^Unidades por empaque/), '12')
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(mock.calls.some((c) => c.method === 'PATCH')).toBe(true))
    expect(mock.calls.find((c) => c.method === 'PATCH')!.body).toMatchObject({ packUom: 'BOX', packQty: 12, sellByPack: null, salePackQty: null })
    second.unmount()

    // apagarla vacía la cantidad y viaja apagada
    mock.calls = []
    wrap(<ProductEditorModal open product={detail({ sellByPack: true, salePackQty: 4 })} onClose={() => {}} />, ['inventory.view', 'inventory.manage'])
    dialog = await findDialog('Editar producto')
    await user.click(sbp())
    expect(qty()).toBeDisabled()
    expect(qty()).toHaveValue(null)
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(mock.calls.some((c) => c.method === 'PATCH')).toBe(true))
    expect(mock.calls.find((c) => c.method === 'PATCH')!.body).toMatchObject({ sellByPack: false, salePackQty: null })
  })

  it('rotación (2026-10-20): las opciones de la excepción dependen del tipo — con lote FEFO o FIFO; sin lote ni series FIFO o por posición', async () => {
    const { unmount } = wrap(<ProductEditorModal open product={detail({ trackingTypeCode: 'LOT' })} onClose={() => {}} />, ['inventory.view', 'inventory.manage'])
    let dialog = await findDialog('Editar producto')
    let rotation = within(dialog).getByLabelText('Rotación')
    expect(within(rotation).getByRole('option', { name: /^FEFO/ })).toBeInTheDocument()
    expect(within(rotation).queryByRole('option', { name: /posición/i })).toBeNull()
    unmount()

    wrap(<ProductEditorModal open product={detail({ trackingTypeCode: 'NONE' })} onClose={() => {}} />, ['inventory.view', 'inventory.manage'])
    dialog = await findDialog('Editar producto')
    rotation = within(dialog).getByLabelText('Rotación')
    expect(within(rotation).getByRole('option', { name: /Por posición/ })).toBeInTheDocument()
    expect(within(rotation).queryByRole('option', { name: /^FEFO/ })).toBeNull()
  })

  it('rotación (Lote 34): alta con FIFO manda rotationMethod; edición: sin tocarla va null, y volver a «Igual que la compañía» manda "" (quita la excepción)', async () => {
    const user = userEvent.setup()
    const { unmount } = wrap(<ProductEditorModal open product={null} onClose={() => {}} />, ['inventory.view', 'inventory.manage'])
    let dialog = await findDialog('Nuevo producto')
    await user.type(await within(dialog).findByLabelText(/^SKU/), 'ROT-1')
    await user.type(within(dialog).getByLabelText(/^Nombre/), 'Producto con rotación')
    const rotation = within(dialog).getByLabelText('Rotación')
    expect(rotation).toHaveValue('') // por omisión: igual que la compañía
    expect(within(dialog).getByRole('option', { name: 'Igual que la compañía' })).toBeInTheDocument()
    await user.selectOptions(rotation, 'FIFO')
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(mock.calls.some((c) => c.method === 'POST')).toBe(true))
    expect(mock.calls.find((c) => c.method === 'POST')!.body).toMatchObject({ sku: 'ROT-1', rotationMethod: 'FIFO' })
    unmount()

    // edición de un producto con excepción FIFO: tocar otro campo no manda la rotación (null = sin cambio)
    mock.calls = []
    const { unmount: unmount2 } = wrap(<ProductEditorModal open product={{ ...detail({ brand: 'Abbott' }), rotationMethod: 'FIFO' }} onClose={() => {}} />, ['inventory.view', 'inventory.manage'])
    dialog = await findDialog('Editar producto')
    expect(await within(dialog).findByLabelText('Rotación')).toHaveValue('FIFO')
    await user.type(within(dialog).getByLabelText('Modelo'), 'M-1')
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(mock.calls.some((c) => c.method === 'PATCH')).toBe(true))
    expect((mock.calls.find((c) => c.method === 'PATCH')!.body as Record<string, unknown>).rotationMethod).toBeNull()
    unmount2()

    // quitar la excepción: '' (el servidor la deja en NULL = la de la compañía)
    mock.calls = []
    wrap(<ProductEditorModal open product={{ ...detail({ brand: 'Abbott' }), rotationMethod: 'FIFO' }} onClose={() => {}} />, ['inventory.view', 'inventory.manage'])
    dialog = await findDialog('Editar producto')
    await user.selectOptions(await within(dialog).findByLabelText('Rotación'), '')
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(mock.calls.some((c) => c.method === 'PATCH')).toBe(true))
    expect((mock.calls.find((c) => c.method === 'PATCH')!.body as Record<string, unknown>).rotationMethod).toBe('')
  })

  it('mínimo de picking con la posición por defecto fuera de una zona PICKING: aviso bajo Posición y sin guardar', async () => {
    const user = userEvent.setup()
    wrap(<ProductEditorModal open product={{ ...detail({ trackingTypeCode: 'NONE' }), minPickQty: 2 }} onClose={() => {}} />, ['inventory.view', 'inventory.manage'])
    const dialog = await findDialog('Editar producto')
    await within(dialog).findByLabelText(/^Nombre/)
    // la posición por defecto se pide por id (el listado paginado ya no trae todas)
    await waitFor(() =>
      expect(mock.calls.some((c) => c.url.pathname.endsWith('/bins') && c.url.searchParams.getAll('binIds').join() === '10')).toBe(true),
    )
    await user.type(within(dialog).getByLabelText(/^Nombre/), ' X')
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }))
    expect(await within(dialog).findByText('El mínimo de picking requiere una posición preferida en una zona PICKING.')).toBeInTheDocument()
    expect(mock.calls.some((c) => c.method === 'PATCH')).toBe(false)
  })

  it('Lote 237 — «Impuesto»: sin el módulo de Impuestos no sale; con él va en el bloque Precios con las tres opciones y la categoría del producto', async () => {
    const { unmount } = wrap(<ProductEditorModal open product={{ ...detail(), taxCategory: 'EXEMPT' }} onClose={() => {}} />, ['inventory.view', 'inventory.manage', 'tax.manage'])
    let dialog = await findDialog('Editar producto')
    expect(within(dialog).queryByLabelText('Impuesto')).toBeNull()
    unmount()

    wrap(<ProductEditorModal open product={{ ...detail(), taxCategory: 'EXEMPT' }} onClose={() => {}} />, ['inventory.view', 'inventory.manage', 'tax.manage'], ['WMS_LOTSERIAL', 'TAX'])
    dialog = await findDialog('Editar producto')
    const select = await within(dialog).findByLabelText('Impuesto')
    expect(select).toHaveValue('EXEMPT')
    expect(select).toBeEnabled()
    expect(within(select as HTMLElement).getAllByRole('option').map((o) => o.textContent)).toEqual(['Gravable', 'Exento', 'Tasa cero'])
    expect(select.closest('.pe-block')).toHaveTextContent('Precios')
    expect(within(dialog).getByText(/Gravable: paga el impuesto de la compañía/)).toBeInTheDocument()
  })

  it('Lote 237 — «Impuesto» en edición: cambiarlo manda solo el PUT de la categoría (sin PATCH del producto); sin tocarlo no manda nada', async () => {
    const user = userEvent.setup()
    wrap(<ProductEditorModal open product={detail()} onClose={() => {}} />, ['inventory.view', 'inventory.manage', 'tax.manage'], ['WMS_LOTSERIAL', 'TAX'])
    const dialog = await findDialog('Editar producto')
    const select = await within(dialog).findByLabelText('Impuesto')
    expect(select).toHaveValue('TAXABLE')   // sin categoría = gravable
    await user.selectOptions(select, 'ZERO_RATE')
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(mock.calls.some((c) => c.method === 'PUT' && c.url.pathname === '/api/v1/tax/products/7/category')).toBe(true))
    expect(mock.calls.find(isTaxPut)!.body).toEqual({ category: 'ZERO_RATE' })
    expect(mock.calls.some((c) => c.method === 'PATCH')).toBe(false)
  })

  it('Lote 237 — «Impuesto» sin tax.manage: se ve en solo lectura con su nota y guardar otro campo no toca la categoría', async () => {
    const user = userEvent.setup()
    wrap(<ProductEditorModal open product={{ ...detail(), taxCategory: 'ZERO_RATE' }} onClose={() => {}} />, ['inventory.view', 'inventory.manage'], ['WMS_LOTSERIAL', 'TAX'])
    const dialog = await findDialog('Editar producto')
    const select = await within(dialog).findByLabelText('Impuesto')
    expect(select).toHaveValue('ZERO_RATE')
    expect(select).toBeDisabled()
    expect(within(dialog).getByText('Solo lo cambia quien administra los impuestos.')).toBeInTheDocument()
    await user.type(within(dialog).getByLabelText('Modelo'), 'X-1')
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(mock.calls.some((c) => c.method === 'PATCH')).toBe(true))
    expect(mock.calls.some(isTaxPut)).toBe(false)
  })

  it('Lote 237 — «Impuesto» en el alta: Exento se guarda después de crear (PUT con el id nuevo); Gravable no manda nada', async () => {
    const user = userEvent.setup()
    const { unmount } = wrap(<ProductEditorModal open product={null} onClose={() => {}} />, ['inventory.view', 'inventory.manage', 'tax.manage'], ['WMS_LOTSERIAL', 'TAX'])
    let dialog = await findDialog('Nuevo producto')
    await user.type(await within(dialog).findByLabelText(/^SKU/), 'NEW-1')
    await user.type(within(dialog).getByLabelText(/^Nombre/), 'Producto nuevo')
    expect(within(dialog).getByLabelText('Impuesto')).toHaveValue('TAXABLE')
    await user.selectOptions(within(dialog).getByLabelText('Impuesto'), 'EXEMPT')
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(mock.calls.some((c) => c.method === 'PUT' && c.url.pathname === '/api/v1/tax/products/99/category')).toBe(true))
    expect(mock.calls.find(isTaxPut)!.body).toEqual({ category: 'EXEMPT' })
    // el alta va primero y no lleva la categoría (se guarda por el endpoint de Impuestos)
    const order = mock.calls.filter((c) => c.method === 'POST' || c.method === 'PUT').map((c) => `${c.method} ${c.url.pathname}`)
    expect(order.indexOf('POST /api/v1/products')).toBeLessThan(order.indexOf('PUT /api/v1/tax/products/99/category'))
    expect(mock.calls.find((c) => c.method === 'POST' && c.url.pathname === '/api/v1/products')!.body).not.toHaveProperty('taxCategory')
    unmount()

    mock.calls = []
    wrap(<ProductEditorModal open product={null} onClose={() => {}} />, ['inventory.view', 'inventory.manage', 'tax.manage'], ['WMS_LOTSERIAL', 'TAX'])
    dialog = await findDialog('Nuevo producto')
    await user.type(await within(dialog).findByLabelText(/^SKU/), 'NEW-2')
    await user.type(within(dialog).getByLabelText(/^Nombre/), 'Otro producto')
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(mock.calls.some((c) => c.method === 'POST' && c.url.pathname === '/api/v1/products')).toBe(true))
    expect(mock.calls.some(isTaxPut)).toBe(false)
  })

  it('sin inventory.manage: solo lectura con "Cerrar"', async () => {
    wrap(<ProductEditorModal open product={detail()} onClose={() => {}} />, ['inventory.view'])
    const dialog = await findDialog('Ver datos del producto')
    expect(await within(dialog).findByLabelText(/^Nombre/)).toBeDisabled()
    expect(within(dialog).queryByRole('button', { name: 'Guardar' })).toBeNull()
    // la ✕ de la cabecera y el botón de texto del pie
    expect(within(dialog).getAllByRole('button', { name: 'Cerrar' })).toHaveLength(2)
  })

  it('Lote 230: unidad de medidas y de peso sugeridas por la región en un producto nuevo; con unidad propia, esa', async () => {
    mock.suggestion = { ...mock.suggestion, regionCode: 'MX', system: 'METRIC', dimensionUnit: 'CM', largeDimensionUnit: 'M', weightUnit: 'KG' }
    const { unmount } = wrap(<ProductEditorModal open product={null} onClose={() => {}} />, ['inventory.view', 'inventory.manage'])
    let dialog = await findDialog('Nuevo producto')
    expect(within(dialog).getByLabelText(/^Unidad de las medidas/)).toHaveValue('CM')
    expect(within(dialog).getByLabelText(/^Unidad del peso/)).toHaveValue('KG')
    expect(within(dialog).getByLabelText('Volumen (cm³)')).toBeInTheDocument()
    expect(within(dialog).getByText(/Medidas de la unidad base \(lo que se vende\)/)).toBeInTheDocument()
    unmount()

    const own = {
      ...detail({ trackingTypeCode: 'NONE' }),
      volumeM3: 0.6796,
      weightKg: 1.134,
      measures: { length: 2, width: 3, height: 4, dimensionUnit: 'FT', volume: 24, volumeUnit: 'FT3', volumeCalculated: true, weight: 2.5, weightUnit: 'LB' },
    }
    wrap(<ProductEditorModal open product={own} onClose={() => {}} />, ['inventory.view', 'inventory.manage'])
    dialog = await findDialog('Editar producto')
    expect(within(dialog).getByLabelText(/^Unidad de las medidas/)).toHaveValue('FT')
    expect(within(dialog).getByLabelText(/^Unidad del peso/)).toHaveValue('LB')
    expect(within(dialog).getByLabelText('Peso')).toHaveValue(2.5)
    // con las tres medidas: calculado y no editable
    const vol = within(dialog).getByLabelText('Volumen (ft³)')
    expect(vol).toHaveValue('24')
    expect(vol).toBeDisabled()
  })

  it('Lote 230: medidas y volumen sincronizados — con las tres se calcula (no editable), sin una se escribe a mano; el alta manda medidas, unidad y peso', async () => {
    const user = userEvent.setup()
    wrap(<ProductEditorModal open product={null} onClose={() => {}} />, ['inventory.view', 'inventory.manage'])
    const dialog = await findDialog('Nuevo producto')
    await user.type(within(dialog).getByLabelText(/^SKU/), 'CAJA-1')
    await user.type(within(dialog).getByLabelText(/^Nombre/), 'Cajita')
    // sin medidas: volumen manual
    const manual = within(dialog).getByLabelText('Volumen (in³)')
    expect(manual).toBeEnabled()
    expect(within(dialog).getByText('Sin las tres medidas, escríbalo a mano.')).toBeInTheDocument()
    await user.type(manual, '50')
    expect(within(dialog).getByText('Se guarda como 0.0008 m³.')).toBeInTheDocument()
    await user.type(within(dialog).getByLabelText('Largo'), '10')
    await user.type(within(dialog).getByLabelText('Ancho'), '10')
    await user.type(within(dialog).getByLabelText('Alto'), '10')
    // con las tres: calculado en in³ (10 × 10 × 10) y no editable, con su equivalente en m³
    const calc = within(dialog).getByLabelText('Volumen (in³)')
    expect(calc).toHaveValue('1,000')
    expect(calc).toBeDisabled()
    expect(within(dialog).getByText('Calculado con las tres medidas (se guarda como 0.0164 m³).')).toBeInTheDocument()
    // al quitar una vuelve el manual con lo que se había escrito
    await user.clear(within(dialog).getByLabelText('Alto'))
    expect(within(dialog).getByLabelText('Volumen (in³)')).toHaveValue(50)
    await user.type(within(dialog).getByLabelText('Alto'), '10')
    await user.type(within(dialog).getByLabelText('Peso'), '2.5')
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(mock.calls.some((c) => c.method === 'POST')).toBe(true))
    const body = mock.calls.find((c) => c.method === 'POST')!.body as Record<string, unknown>
    expect(body).toMatchObject({ sku: 'CAJA-1', length: 10, width: 10, height: 10, dimensionUnit: 'IN', volumeM3: null, weight: 2.5, weightUnit: 'LB' })
    expect(body).not.toHaveProperty('weightKg')
  })

  it('Lote 230: edición — sin tocar medidas no viajan; volumen manual tocado viaja en m³; medida negativa con el mensaje del servidor', async () => {
    const user = userEvent.setup()
    const manualOnly = { ...detail({ trackingTypeCode: 'NONE' }), volumeM3: 0.3, measures: { volume: 0.3, volumeUnit: 'M3', volumeCalculated: false } }
    mock.suggestion = { ...mock.suggestion, dimensionUnit: 'CM', weightUnit: 'KG' }
    const { unmount } = wrap(<ProductEditorModal open product={manualOnly} onClose={() => {}} />, ['inventory.view', 'inventory.manage'])
    let dialog = await findDialog('Editar producto')
    // el volumen guardado en m³ se ve en la unidad sugerida (0.3 m³ = 300,000 cm³)
    expect(within(dialog).getByLabelText('Volumen (cm³)')).toHaveValue(300000)
    await user.type(within(dialog).getByLabelText('Modelo'), 'M-1')
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(mock.calls.some((c) => c.method === 'PATCH')).toBe(true))
    expect(mock.calls.find((c) => c.method === 'PATCH')!.body).toMatchObject({ length: null, width: null, height: null, dimensionUnit: null, volumeM3: null, weight: null, weightUnit: null })
    unmount()

    mock.calls = []
    wrap(<ProductEditorModal open product={manualOnly} onClose={() => {}} />, ['inventory.view', 'inventory.manage'])
    dialog = await findDialog('Editar producto')
    await user.selectOptions(within(dialog).getByLabelText(/^Unidad de las medidas/), 'M')
    const vol = within(dialog).getByLabelText('Volumen (m³)')
    await user.clear(vol)
    await user.type(vol, '0.5')
    await user.type(within(dialog).getByLabelText('Largo'), '-1')
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }))
    expect(await within(dialog).findByText('El largo no puede ser negativo.')).toBeInTheDocument()
    expect(mock.calls.some((c) => c.method === 'PATCH')).toBe(false)
    await user.clear(within(dialog).getByLabelText('Largo'))
    await user.click(within(dialog).getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(mock.calls.some((c) => c.method === 'PATCH')).toBe(true))
    expect(mock.calls.find((c) => c.method === 'PATCH')!.body).toMatchObject({ dimensionUnit: 'M', volumeM3: 0.5 })
  })
})

// 2026-12-30 (Parte 1 de «Empaques y venta por paquete»): recibo, almacenaje y despacho, con la casilla «Mismo empaque…»
describe('ProductEditorModal · bloque Empaque', () => {
  const PERMS = ['inventory.view', 'inventory.manage']
  const NEW_FIELDS = ['storagePackUom', 'storagePackQty', 'clearStoragePack', 'dispatchPackUom', 'dispatchPackQty', 'clearDispatchPack']
  const same = (d: HTMLElement) => within(d).getByRole('switch', { name: 'Mismo empaque para recibo, almacenaje y despacho' })
  const row = (d: HTMLElement, name: string) => within(within(d).getByRole('group', { name }))
  const unit = (d: HTMLElement, name: string) => row(d, name).getByRole('combobox', { name: 'Empaque (opcional)' })
  const qty = (d: HTMLElement, name: string) => row(d, name).getByLabelText('Unidades por empaque')
  const values = (d: HTMLElement) =>
    ['Recibo', 'Almacenaje', 'Despacho'].map((n) => [(unit(d, n) as HTMLInputElement).value, (qty(d, n) as HTMLInputElement).value])
  async function clearRow(user: ReturnType<typeof userEvent.setup>, d: HTMLElement, name: string) {
    await user.click(row(d, name).getByRole('button', { name: 'Quitar' }))
    await user.clear(qty(d, name))
  }
  async function save(user: ReturnType<typeof userEvent.setup>, d: HTMLElement, method: 'POST' | 'PATCH') {
    await user.click(within(d).getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(mock.calls.some((c) => c.method === method)).toBe(true))
    return mock.calls.find((c) => c.method === method)!.body as Record<string, unknown>
  }
  async function open(over: ReturnType<typeof packs>) {
    const view = wrap(<ProductEditorModal open product={detail(over)} onClose={() => {}} />, PERMS)
    return { ...view, dialog: await findDialog('Editar producto') }
  }

  it('E15/E16: alta con la casilla marcada y un renglón «Por unidad»; al desmarcar, los tres arrancan con el valor y vaciar Almacenaje dice «Por unidad»', async () => {
    const user = userEvent.setup()
    wrap(<ProductEditorModal open product={null} onClose={() => {}} />, PERMS)
    const d = await findDialog('Nuevo producto')
    expect(same(d)).toBeChecked()
    expect(within(d).queryByRole('group', { name: 'Recibo' })).toBeNull()
    expect(within(d).getAllByText('Por unidad')).toHaveLength(1)
    await user.type(within(d).getByLabelText(/^SKU/), 'EMP-1')
    await user.type(within(d).getByLabelText(/^Nombre/), 'Con empaques')
    await user.click(within(d).getByRole('combobox', { name: 'Empaque (opcional)' }))
    await user.click(await within(d).findByRole('option', { name: 'Caja' }))
    await user.type(within(d).getByLabelText('Unidades por empaque'), '12')
    expect(within(d).queryByText('Por unidad')).toBeNull()

    await user.click(same(d))
    expect(values(d)).toEqual([['Caja', '12'], ['Caja', '12'], ['Caja', '12']])
    await clearRow(user, d, 'Almacenaje')
    expect(row(d, 'Almacenaje').getByText('Por unidad')).toBeInTheDocument()
    expect(within(d).getAllByText('Por unidad')).toHaveLength(1)

    const body = await save(user, d, 'POST')
    expect(body).toMatchObject({ packUom: 'BOX', packQty: 12, clearStoragePack: true, dispatchPackUom: 'BOX', dispatchPackQty: 12 })
    expect(body).not.toHaveProperty('storagePackUom')
    expect(body).not.toHaveProperty('clearDispatchPack')
  })

  it('casilla marcada: manda solo packUom/packQty (o clearPack al vaciar) y ninguno de los seis campos nuevos', async () => {
    const user = userEvent.setup()
    const first = await open(packs(['BOX', 12], ['BOX', 12], ['BOX', 12]))
    expect(same(first.dialog)).toBeChecked()
    await user.clear(within(first.dialog).getByLabelText('Unidades por empaque'))
    await user.type(within(first.dialog).getByLabelText('Unidades por empaque'), '24')
    let body = await save(user, first.dialog, 'PATCH')
    expect(body).toMatchObject({ packUom: 'BOX', packQty: 24, clearPack: null })
    for (const f of NEW_FIELDS) expect(body).not.toHaveProperty(f)
    first.unmount()

    mock.calls = []
    const second = await open(packs(['BOX', 12], ['BOX', 12], ['BOX', 12]))
    const block = within(within(second.dialog).getByRole('region', { name: 'Empaque' }))
    await user.click(block.getByRole('button', { name: 'Quitar' }))
    await user.clear(block.getByLabelText('Unidades por empaque'))
    body = await save(user, second.dialog, 'PATCH')
    expect(body).toMatchObject({ packUom: null, packQty: null, clearPack: true })
    for (const f of NEW_FIELDS) expect(body).not.toHaveProperty(f)
  })

  it('renglones distintos: abre desmarcada; vaciar solo el de recibo no toca los otros dos', async () => {
    const user = userEvent.setup()
    const { dialog: d } = await open(packs(['PALLET', 480], ['BOX', 12], null))
    expect(same(d)).not.toBeChecked()
    expect(values(d)).toEqual([['Tarima', '480'], ['Caja', '12'], ['', '']])
    expect(row(d, 'Despacho').getByText('Por unidad')).toBeInTheDocument()
    await clearRow(user, d, 'Recibo')
    expect(await save(user, d, 'PATCH')).toMatchObject({ clearPack: true, storagePackUom: 'BOX', storagePackQty: 12, clearDispatchPack: true })
  })

  it('abrir y cerrar la casilla sin cambiar nada no guarda nada', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    wrap(<ProductEditorModal open product={detail(packs(['BOX', 12], ['BOX', 12], ['BOX', 12]))} onClose={onClose} />, PERMS)
    const d = await findDialog('Editar producto')
    await user.click(same(d))
    await user.click(within(d).getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(mock.calls.some((c) => c.method === 'PATCH')).toBe(false)
  })

  it('E17: volver a marcar con renglones distintos pide confirmar; cancelar (también con Escape) no cambia nada y aceptar deja los tres con el de recibo', async () => {
    const user = userEvent.setup()
    const { dialog: d } = await open(packs(['PALLET', 480], ['BOX', 12], ['BOX', 6]))
    await user.click(same(d))
    let confirm = await screen.findByRole('dialog', { name: '¿Usar el mismo empaque para los tres?' })
    expect(confirm).toHaveTextContent('Almacenaje y despacho quedarán con el empaque de recibo (Tarima de 480).')
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog', { name: '¿Usar el mismo empaque para los tres?' })).toBeNull())
    expect(d).toBeInTheDocument()   // Escape cierra solo la pregunta, no el editor
    expect(same(d)).not.toBeChecked()
    expect(values(d)).toEqual([['Tarima', '480'], ['Caja', '12'], ['Caja', '6']])

    await user.click(same(d))
    confirm = await screen.findByRole('dialog', { name: '¿Usar el mismo empaque para los tres?' })
    await user.click(within(confirm).getByRole('button', { name: 'Usar el de recibo' }))
    await waitFor(() => expect(same(d)).toBeChecked())
    expect(within(d).queryByRole('group', { name: 'Almacenaje' })).toBeNull()
    // el renglón de recibo no se tocó, pero los otros dos sí cambian: se manda igual
    const body = await save(user, d, 'PATCH')
    expect(body).toMatchObject({ packUom: 'PALLET', packQty: 480 })
    for (const f of NEW_FIELDS) expect(body).not.toHaveProperty(f)
  })

  it('cada error cae en su renglón: los de la pantalla y los 400 del servidor', async () => {
    const user = userEvent.setup()
    const { dialog: d } = await open(packs(['BOX', 12], ['BOX', 12], ['BOX', 6]))
    await user.clear(qty(d, 'Almacenaje'))
    await user.clear(qty(d, 'Despacho'))
    await user.type(qty(d, 'Despacho'), '1.2345')
    await user.click(within(d).getByRole('button', { name: 'Guardar' }))
    expect(await row(d, 'Almacenaje').findByText('Indique cuántas unidades trae el empaque de almacenaje.')).toBeInTheDocument()
    expect(row(d, 'Despacho').getByText('Las unidades por empaque de despacho deben ser un número mayor que 0 (hasta 3 decimales).')).toBeInTheDocument()
    expect(row(d, 'Recibo').queryByRole('alert')).toBeNull()
    expect(mock.calls.some((c) => c.method === 'PATCH')).toBe(false)

    await user.type(qty(d, 'Almacenaje'), '10')
    await user.clear(qty(d, 'Despacho'))
    await user.type(qty(d, 'Despacho'), '5')
    mock.packErrors = { storagePackUom: ['Error de almacenaje.'], dispatchPackQty: ['Error de despacho.'] }
    await user.click(within(d).getByRole('button', { name: 'Guardar' }))
    expect(await row(d, 'Almacenaje').findByText('Error de almacenaje.')).toBeInTheDocument()
    expect(row(d, 'Despacho').getByText('Error de despacho.')).toBeInTheDocument()
    expect(row(d, 'Recibo').queryByRole('alert')).toBeNull()
  })

  it('solo consulta (sin inventory.manage): los renglones se ven y la casilla no se puede cambiar', async () => {
    wrap(<ProductEditorModal open product={detail(packs(['PALLET', 480], null, null))} onClose={() => {}} />, ['inventory.view'])
    const d = await waitFor(() => {
      const dialog = screen.getByRole('dialog')
      if (!dialog.querySelector('form')) throw new Error('cargando')
      return dialog
    })
    expect(same(d)).toBeDisabled()
    expect(values(d)[0]).toEqual(['Tarima', '480'])
  })
})
