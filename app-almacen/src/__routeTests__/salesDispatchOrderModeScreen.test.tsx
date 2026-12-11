// Lote 265 — despacho POR ORDEN en la pistola (la compañía en modo ORDER): /exit-dispatch muestra SOLO las órdenes listas, «Hoy» / «Más tarde» en el orden del tablero (sin avisos de
// salida ni «Seleccionar varios»), con búsqueda que filtra mientras se escribe y escaneo que abre la orden; /sales-dispatch muestra los ítems de la orden y se despacha escaneando el
// producto (con la cantidad pendiente sugerida), tocando el ítem o con «Todo despachado»; sin «Retiro» ni «Entrega»; todo por la cola local. En BATCH, como siempre.
// En archivo propio: renderRouter() no aísla del todo su estado global de navegación.
import { __resetAllForTests } from 'expo-sqlite'
import { __resetSecureStoreForTests } from 'expo-secure-store'
import { cleanup, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library'

import { __resetSessionForTests, updateDeviceIdentity } from '../kernel/auth/session'
import { __resetDbForTests, getDb } from '../kernel/db/database'
import { applyExitNotices, applySalesOrders } from '../kernel/sync/download'
import { __resetSyncEngineForTests } from '../kernel/sync/engine'
import { listOutbox } from '../kernel/sync/outbox'
import { localToday } from '../features/salesDispatch/orderBoard'
import { insertProduct, json, mockFetch, setupDevice } from './countKit'

beforeEach(() => {
  __resetAllForTests()
  __resetDbForTests()
  __resetSecureStoreForTests()
  __resetSessionForTests()
  __resetSyncEngineForTests()
})

afterEach(() => {
  cleanup()
  jest.restoreAllMocks()
})

const TODAY = localToday()
const TOMORROW = localToday(new Date(Date.now() + 36 * 3600 * 1000))

const reservation = (binId: number, binCode: string, quantity: number, lotId: number | null = null, lotNumber: string | null = null) => ({ binId, binCode, lotId, lotNumber, quantity })
type SyncOrder = Parameters<typeof applySalesOrders>[2][number]
const order = (id: number, over: Partial<SyncOrder>, lines: NonNullable<SyncOrder['lines']>): SyncOrder => ({
  id, publicId: `so-${id}`, number: `OV-0000${id}`, warehousePublicId: 'wh-1', clientName: `Cliente ${id}`, consigneeName: null, statusCode: 'REQUESTED', requiredDate: null, requestedAtUtc: null, isActive: true,
  ...over,
  lines,
})
const medLine = (id: number, qty: number) => ({ id, productPublicId: 'p1', sku: 'MED', productName: 'Medicina', qtyOrdered: qty, qtyReserved: qty, qtyShipped: 0, qtyBackordered: 0, reservations: [reservation(55, 'A-01', qty, 1, 'L-1')] })
const guaLine = (id: number, qty: number) => ({ id, productPublicId: 'p2', sku: 'GUA', productName: 'Guantes', qtyOrdered: qty, qtyReserved: qty, qtyShipped: 0, qtyBackordered: 0, reservations: [reservation(56, 'B-01', qty)] })

const ME = (c: { path: string }) => (c.path === '/api/v1/me' ? json(200, { userId: 7, permissions: ['sales.view', 'warehouse.pick', 'inventory.view'] }) : null)

async function seed(mode: 'ORDER' | 'BATCH' = 'ORDER') {
  await setupDevice()
  await updateDeviceIdentity({ salesDispatchMode: mode })
  const db = getDb()
  db.runSync("INSERT INTO bin (id, code, warehouse_public_id, zone_id, is_active) VALUES (55, 'A-01', 'wh-1', 1, 1), (56, 'B-01', 'wh-1', 1, 1)")
  db.runSync(
    `INSERT INTO stock_balance (id, warehouse_public_id, bin_id, product_id, product_public_id, lot_id, qty_on_hand, qty_reserved, updated_at_utc) VALUES
       (1, 'wh-1', 55, 1, 'p1', 1, 20, 10, '2026-12-09T10:00:00.000Z'), (2, 'wh-1', 56, 2, 'p2', NULL, 20, 6, '2026-12-09T10:00:00.000Z')`,
  )
  insertProduct(1, 'p1', 'MED', 'Medicina', '7501', 'NONE')
  insertProduct(2, 'p2', 'GUA', 'Guantes', '7502', 'NONE')
  insertProduct(9, 'p9', 'OTRO', 'Otro producto', '7509', 'NONE')
  applySalesOrders(db, 'wh-1', [
    order(1, { clientName: 'Farmacia Uno', dispatchDate: TODAY, boardRank: 2, dispatchZoneCode: 'METRO-1', zoneGroupCode: 'METRO' }, [medLine(10, 4), guaLine(20, 3)]),
    order(2, { clientName: 'Colmado Dos', dispatchDate: TOMORROW, boardRank: 3, dispatchZoneCode: 'PONCE', zoneGroupCode: 'ISLA' }, [medLine(30, 2)]),
    order(3, { clientName: 'Urgente SA', dispatchDate: TODAY, boardRank: 1, isUrgent: true, dispatchDocumentNumber: 'DSP-00009' }, [guaLine(40, 1)]),
    order(4, { clientName: 'Prospecto', awaitingClientApproval: true, boardRank: 4 }, [medLine(50, 1)]),
  ])
  applyExitNotices(db, 'wh-1', [
    {
      id: 9, publicId: 'sn-9', number: 'SAL-00009', warehousePublicId: 'wh-1', clientName: 'Aviso', reference: null, destination: null, statusCode: 'REQUESTED', requiredDate: null, requestedAtUtc: null, isActive: true,
      lines: [{ id: 90, productPublicId: 'p1', sku: 'MED', productName: 'Medicina', qtyOrdered: 1, qtyReserved: 1, qtyShipped: 0, qtyBackordered: 0, reservations: [reservation(55, 'A-01', 1)] }],
    },
  ])
}

const boardNumbers = () => screen.queryAllByTestId(/^board-order-/).map((n) => String(n.props.testID).replace('board-order-', ''))

/** Escanea (o escribe y acepta) un producto en la vista de ítems. */
async function scanProduct(code: string) {
  await fireEvent.changeText(screen.getByTestId('sales-scan-product'), code)
  await fireEvent.press(screen.getAllByLabelText('Aceptar')[0])
}

describe('Despacho por orden en la pistola (modo ORDER)', () => {
  it('el listado: solo las órdenes listas, Hoy / Más tarde en el orden del tablero, sin avisos de salida ni «Seleccionar varios»', async () => {
    await seed()
    mockFetch([ME])
    await renderRouter('src/app', { initialUrl: '/exit-dispatch' })
    await waitFor(() => expect(screen.getByText('Órdenes por despachar')).toBeTruthy())
    expect(screen.getByText('Hoy (2)')).toBeTruthy()
    expect(screen.getByText('Más tarde (1)')).toBeTruthy()
    expect(boardNumbers()).toEqual(['OV-00003', 'OV-00001', 'OV-00002'])   // urgente primero; la de mañana en «Más tarde»
    expect(screen.getByText('URGENTE')).toBeTruthy()
    expect(screen.getByText(/DSP-00009/)).toBeTruthy()
    expect(screen.getByText('De clientes nuevos pendientes de aprobación (no se despachan todavía): 1')).toBeTruthy()
    expect(screen.queryByTestId('exit-notice-SAL-00009')).toBeNull()
    expect(screen.queryByTestId('exit-group-toggle')).toBeNull()
    expect(screen.queryByTestId('board-order-OV-00004')).toBeNull()
  })

  it('buscar: escribir filtra por cliente o número mientras se escribe; escanear el DSP abre la orden directo', async () => {
    await seed()
    mockFetch([ME])
    await renderRouter('src/app', { initialUrl: '/exit-dispatch' })
    await waitFor(() => expect(screen.getByText('Hoy (2)')).toBeTruthy())
    // con el teclado en pantalla escribe una persona (no se acepta solo como una lectura)
    await fireEvent.press(screen.getAllByLabelText('Mostrar teclado')[0])
    await fireEvent.changeText(screen.getByTestId('board-search'), 'colmado')
    await waitFor(() => expect(boardNumbers()).toEqual(['OV-00002']))
    expect(screen.getByText('Coinciden con «colmado»: 1')).toBeTruthy()
    expect(screen.getByText('Hoy (0)')).toBeTruthy()
    await fireEvent.changeText(screen.getByTestId('board-search'), '0000')
    await waitFor(() => expect(boardNumbers()).toEqual(['OV-00003', 'OV-00001', 'OV-00002']))
    // una que no está: error claro y la lista completa
    await fireEvent.changeText(screen.getByTestId('board-search'), 'OV-77777')
    await fireEvent.press(screen.getAllByLabelText('Aceptar')[0])
    await waitFor(() => expect(screen.getByText('«OV-77777» no es una orden lista para despachar en este almacén. Si es nueva, toca Sincronizar ahora.')).toBeTruthy())
    // la que espera aprobación: se explica por qué no se abre
    await fireEvent.changeText(screen.getByTestId('board-search'), 'OV-00004')
    await fireEvent.press(screen.getAllByLabelText('Aceptar')[0])
    await waitFor(() => expect(screen.getByText('La orden OV-00004 es de un cliente nuevo pendiente de aprobación: no se puede despachar hasta que lo aprueben.')).toBeTruthy())
    // el documento de despacho impreso abre su orden
    await fireEvent.changeText(screen.getByTestId('board-search'), 'dsp-00009')
    await fireEvent.press(screen.getAllByLabelText('Aceptar')[0])
    await waitFor(() => expect(screen.getByText('Ítems de la orden')).toBeTruthy())
    expect(screen.getByText('OV-00003')).toBeTruthy()
  })

  it('ítems de la orden: escanear sugiere lo pendiente y se puede cambiar; otro producto o uno completo da error; tocar el ítem confirma; con faltantes solo «Dejar para después»', async () => {
    await seed()
    mockFetch([ME])
    await renderRouter('src/app', { initialUrl: '/sales-dispatch?order=OV-00001' })
    await waitFor(() => expect(screen.getByText('Ítems de la orden')).toBeTruthy())
    expect(screen.getByTestId('order-progress').props.children).toBe('0 de 2 ítems completos · 0 de 7 piezas')
    expect(screen.getByText('Sacar 4 de A-01 · lote L-1')).toBeTruthy()

    await scanProduct('7501')
    await waitFor(() => expect(screen.getByTestId('sales-confirm')).toBeTruthy())
    expect(screen.getByTestId('sales-qty').props.value).toBe('4')   // sugiere lo pendiente
    await fireEvent.changeText(screen.getByTestId('sales-qty'), '5')
    await fireEvent.press(screen.getByTestId('sales-qty-accept'))
    await waitFor(() => expect(screen.getByText('No puedes confirmar más de lo pendiente (4).')).toBeTruthy())
    await fireEvent.changeText(screen.getByTestId('sales-qty'), '3')
    await fireEvent.press(screen.getByTestId('sales-qty-accept'))
    await waitFor(() => expect(screen.getByText('Confirmado 3 · Falta 1')).toBeTruthy())

    await scanProduct('7501')   // otra vez: ahora sugiere solo lo que falta
    await waitFor(() => expect(screen.getByTestId('sales-qty').props.value).toBe('1'))
    expect(screen.getByText('Ya confirmado: 3')).toBeTruthy()
    await fireEvent.press(screen.getByTestId('sales-back-items'))

    await scanProduct('7509')
    await waitFor(() => expect(screen.getByText('«7509» no es un producto de esta orden. No se sumó nada.')).toBeTruthy())

    await fireEvent.press(screen.getByLabelText('Confirmar GUA de B-01'))   // tocar el ítem
    await waitFor(() => expect(screen.getByTestId('sales-qty').props.value).toBe('3'))
    await fireEvent.press(screen.getByTestId('sales-qty-accept'))
    await waitFor(() => expect(screen.getByText('✓ Completo (3)')).toBeTruthy())
    await scanProduct('GUA')
    await waitFor(() => expect(screen.getByText('GUA ya está completo en esta orden. No se sumó nada.')).toBeTruthy())

    await fireEvent.press(screen.getByTestId('sales-finish'))
    await waitFor(() => expect(screen.getByText('Ítems sin confirmar: 1. Se envía lo confirmado y lo que falta queda reservado para después.')).toBeTruthy())
    expect(screen.queryByTestId('sales-pickup')).toBeNull()
    expect(screen.queryByTestId('sales-deliver')).toBeNull()
    expect(screen.queryByTestId('sales-send')).toBeNull()
    await fireEvent.press(screen.getByTestId('sales-later'))   // sin señal: a la cola
    await waitFor(() => expect(screen.getByText('Despacho guardado: se envía cuando haya señal.')).toBeTruthy())
    const rows = listOutbox()
    expect(rows.map((r) => [r.kind, r.status, r.path])).toEqual([['salesDispatch', 'pending', '/api/v1/sales-orders/so-1/dispatch']])
    expect(JSON.parse(rows[0].body)).toEqual({ lines: [{ lineId: 10, quantity: 3, binId: 55, lotId: 1 }, { lineId: 20, quantity: 3, binId: 56 }] })
    expect(screen.getByText('Órdenes por despachar')).toBeTruthy()   // vuelve al listado
  })

  it('«Todo despachado» pide confirmación, confirma todo con lo reservado y se envía sin «Retiro» ni «Entrega»', async () => {
    await seed()
    const calls = mockFetch([
      ME,
      (c) => (c.method === 'POST' && c.path === '/api/v1/sales-orders/so-1/dispatch' ? json(200, { pickBatchPublicId: 'b1', pickBatchNumber: 'EMP-00031', order: {} }) : null),
    ])
    await renderRouter('src/app', { initialUrl: '/sales-dispatch?order=OV-00001' })
    await waitFor(() => expect(screen.getByText('Ítems de la orden')).toBeTruthy())
    await scanProduct('MED')
    await waitFor(() => expect(screen.getByTestId('sales-qty').props.value).toBe('4'))
    await fireEvent.changeText(screen.getByTestId('sales-qty'), '1')
    await fireEvent.press(screen.getByTestId('sales-qty-accept'))
    await waitFor(() => expect(screen.getByText('Confirmado 1 · Falta 3')).toBeTruthy())

    await fireEvent.press(screen.getByTestId('sales-all-dispatched'))
    await waitFor(() => expect(screen.getByText('¿Confirmar de una vez todo lo pendiente? Ítems: 2')).toBeTruthy())
    await fireEvent.press(screen.getByTestId('sales-all-no'))   // volver no confirma nada
    expect(screen.getByText('Confirmado 1 · Falta 3')).toBeTruthy()
    await fireEvent.press(screen.getByTestId('sales-all-dispatched'))
    await fireEvent.press(await screen.findByTestId('sales-all-yes'))
    await waitFor(() => expect(screen.getByText('Ítems confirmados: 2.')).toBeTruthy())
    expect(screen.getByTestId('order-progress').props.children).toBe('2 de 2 ítems completos · 7 de 7 piezas')
    expect(screen.queryByTestId('sales-all-dispatched')).toBeNull()

    await fireEvent.press(screen.getByTestId('sales-finish'))
    await waitFor(() => expect(screen.getByText('Toda la orden está confirmada.')).toBeTruthy())
    expect(screen.queryByTestId('sales-pickup')).toBeNull()
    expect(screen.queryByTestId('sales-deliver')).toBeNull()
    await fireEvent.press(screen.getByTestId('sales-send'))
    await waitFor(() => expect(screen.getByText('Despacho enviado: EMP-00031.')).toBeTruthy())
    const post = calls.find((c) => c.method === 'POST' && c.path === '/api/v1/sales-orders/so-1/dispatch')
    expect(post?.body).toEqual({ lines: [{ lineId: 10, quantity: 4, binId: 55, lotId: 1 }, { lineId: 20, quantity: 3, binId: 56 }] })
    expect(listOutbox().map((r) => [r.kind, r.status])).toEqual([['salesDispatch', 'sent']])
    await waitFor(() => expect(boardNumbers()).toEqual(['OV-00003', 'OV-00002']))   // la despachada ya no está
  })
})

describe('Modo BATCH: como siempre', () => {
  it('/exit-dispatch mezcla avisos y órdenes, con «Seleccionar varios», sin las secciones del modo por orden', async () => {
    await seed('BATCH')
    getDb().runSync('UPDATE exit_notice SET assigned_to_user_id = 7')
    getDb().runSync('UPDATE sales_order SET assigned_to_user_id = 7')
    mockFetch([ME])
    await renderRouter('src/app', { initialUrl: '/exit-dispatch' })
    await waitFor(() => expect(screen.getByTestId('exit-notice-SAL-00009')).toBeTruthy())
    expect(screen.getByTestId('exit-order-OV-00001')).toBeTruthy()
    expect(screen.getByTestId('exit-group-toggle')).toBeTruthy()
    expect(screen.queryByTestId('board-today')).toBeNull()
  })

  it('/sales-dispatch abre la orden con el despacho guiado y al terminar ofrece Retiro y Entrega', async () => {
    await seed('BATCH')
    mockFetch([ME])
    await renderRouter('src/app', { initialUrl: '/sales-dispatch?order=OV-00001' })
    await waitFor(() => expect(screen.getByTestId('sales-pending')).toBeTruthy())
    expect(screen.queryByText('Ítems de la orden')).toBeNull()
    expect(screen.queryByTestId('sales-all-dispatched')).toBeNull()
  })
})
