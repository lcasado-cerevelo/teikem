// Lote 262 — recibo directo contra un aviso con un producto por lote: (1) la app propone el lote y el vencimiento que trae la línea
// del aviso; (2) el mismo producto se deja en DOS posiciones contra el documento (antes la regla H11 lo frenaba con «Ya se capturó
// … con destino …»: el servidor del Lote 262 crea líneas hermanas); (3) sin vencimiento no se puede agregar la línea (el aviso viejo
// con lote y sin fecha propone solo el lote) y lo encolado lleva lote, vencimiento y posición de cada línea.
// En archivo propio: renderRouter() no aísla del todo su estado global de navegación (ver homeLock.test.tsx).
import { __resetAllForTests } from 'expo-sqlite'
import { __resetSecureStoreForTests } from 'expo-secure-store'
import { cleanup, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library'

import { getOpenReceipt } from '../features/receive/localLookup'
import { setApiBaseUrl } from '../kernel/api/client'
import { saveDeviceIdentity, saveUserSession, __resetSessionForTests } from '../kernel/auth/session'
import { __resetDbForTests, getDb } from '../kernel/db/database'
import { listOutbox } from '../kernel/sync/outbox'

beforeEach(() => {
  __resetAllForTests()
  __resetDbForTests()
  __resetSecureStoreForTests()
  __resetSessionForTests()
  setApiBaseUrl('http://api.test')
  jest.spyOn(globalThis, 'fetch').mockImplementation(async () => {
    throw new TypeError('Network request failed')
  })
})

afterEach(() => {
  cleanup()
  jest.restoreAllMocks()
})

const scan = (label: string, code: string) => fireEvent(screen.getByLabelText(label), 'submitEditing', { nativeEvent: { text: code } })

async function scanProductAndOpen(): Promise<void> {
  await waitFor(() => expect(screen.getByLabelText('Escanea el producto')).toBeTruthy())
  await scan('Escanea el producto', 'SKU-2')
  await waitFor(() => expect(screen.getByLabelText('Lote')).toBeTruthy())
}

async function toTarget(target: string): Promise<void> {
  await fireEvent.press(screen.getByText('Siguiente'))
  await waitFor(() => expect(screen.getByLabelText('Escanea la posición destino')).toBeTruthy())
  await scan('Escanea la posición destino', target)
}

describe('Recibir directo contra aviso — lotes con vencimiento y varias posiciones (Lote 262)', () => {
  it('propone lote y vencimiento del aviso, deja el mismo producto en dos posiciones y exige el vencimiento', async () => {
    await saveDeviceIdentity({
      devicePublicId: 'dev-1',
      deviceSecret: 'secret-1',
      tenantName: 'Teikem Demo',
      defaultWarehousePublicId: 'wh-1',
      theme: null,
      defaultWarehouseReceivingMode: 'DIRECT',
    })
    await saveUserSession({ accessToken: 'a', accessExpiresAtUtc: '', refreshToken: 'r', refreshExpiresAtUtc: '', tenantId: 1, userId: 7, fullName: 'Ana Ruiz' })
    const db = getDb()
    db.runSync("INSERT INTO product (id, public_id, sku, name, tracking_type_code, is_active) VALUES (2, 'p2', 'SKU-2', 'Jarabe', 'LOT', 1)")
    db.runSync("INSERT INTO asn (id, warehouse_public_id, reference, is_active) VALUES (20, 'wh-1', 'ASN-9', 1)")
    db.runSync("INSERT INTO asn_line (id, asn_id, product_public_id, sku, product_name, expected_qty, lot_number, expiry_date) VALUES (1, 20, 'p2', 'SKU-2', 'Jarabe', 6, 'L-A', '2030-03-31')")
    db.runSync("INSERT INTO asn_line (id, asn_id, product_public_id, sku, product_name, expected_qty, lot_number, expiry_date) VALUES (2, 20, 'p2', 'SKU-2', 'Jarabe', 4, 'L-B', NULL)")
    db.runSync("INSERT INTO bin (id, code, warehouse_public_id, zone_type_code, is_active) VALUES (1, 'R-01', 'wh-1', 'RESERVE', 1)")
    db.runSync("INSERT INTO bin (id, code, warehouse_public_id, zone_type_code, is_active) VALUES (2, 'R-02', 'wh-1', 'RESERVE', 1)")

    await renderRouter('src/app', { initialUrl: '/receive' })
    await waitFor(() => expect(screen.getByLabelText('Escanea la orden o el aviso')).toBeTruthy())
    await scan('Escanea la orden o el aviso', 'ASN-9')

    // 1) lote y vencimiento propuestos por la línea del aviso (fecha en el orden de la compañía: Puerto Rico MM/DD/AAAA)
    await scanProductAndOpen()
    expect(screen.getByLabelText('Lote').props.value).toBe('L-A')
    expect(screen.getByLabelText('Vencimiento').props.value).toBe('03/31/2030')
    expect(screen.queryByText('Escribe la fecha de vencimiento del lote: sin ella no se puede recibir.')).toBeNull()
    await fireEvent.changeText(screen.getByLabelText('Cantidad'), '4')
    await toTarget('R-01')
    await waitFor(() => expect(getOpenReceipt()?.lines).toHaveLength(1))

    // 2) el mismo producto y el mismo lote a OTRA posición: ya no se frena (sin «No se puede enviar así»)
    await scanProductAndOpen()
    expect(screen.getByLabelText('Lote').props.value).toBe('L-A') // quedan 2 de L-A
    await fireEvent.changeText(screen.getByLabelText('Cantidad'), '2')
    await toTarget('R-02')
    await waitFor(() => expect(getOpenReceipt()?.lines).toHaveLength(2))
    expect(screen.queryByText(/Ya se capturó/)).toBeNull()

    // 3) L-A completo → propone L-B, que el aviso trae sin fecha: el vencimiento es obligatorio
    await scanProductAndOpen()
    expect(screen.getByLabelText('Lote').props.value).toBe('L-B')
    expect(screen.getByLabelText('Vencimiento').props.value).toBe('')
    expect(screen.getByText('Escribe la fecha de vencimiento del lote: sin ella no se puede recibir.')).toBeTruthy()
    await fireEvent.press(screen.getByText('Siguiente'))
    expect(screen.queryByLabelText('Escanea la posición destino')).toBeNull() // «Siguiente» apagado
    // sin número de lote, lo pide también
    await fireEvent.changeText(screen.getByLabelText('Lote'), '')
    await waitFor(() => expect(screen.getByText('Escribe el número de lote: sin él no se puede recibir.')).toBeTruthy())
    await fireEvent.changeText(screen.getByLabelText('Lote'), 'L-B')
    await fireEvent.changeText(screen.getByLabelText('Vencimiento'), '09/31/2030')
    await waitFor(() => expect(screen.getByText('La fecha no es válida. Escríbela así: MM/DD/AAAA')).toBeTruthy())
    await fireEvent.changeText(screen.getByLabelText('Vencimiento'), '09/30/2030')
    await waitFor(() => expect(screen.queryByText('Escribe la fecha de vencimiento del lote: sin ella no se puede recibir.')).toBeNull())
    await fireEvent.changeText(screen.getByLabelText('Cantidad'), '4')
    await toTarget('R-02')
    await waitFor(() => expect(getOpenReceipt()?.lines).toHaveLength(3))
    await waitFor(() => expect(screen.getByText('L-B · vence 09/30/2030 · → R-02')).toBeTruthy())

    // Confirmar: una sola llamada con las tres líneas (el servidor arma las hermanas de cada línea del aviso)
    await fireEvent.press(screen.getByText('Confirmar recibo'))
    await waitFor(() => expect(listOutbox()).toHaveLength(1))
    const body = JSON.parse(listOutbox()[0].body)
    expect(body).toMatchObject({ asnId: 20, receivingMode: 'DIRECT', confirm: true })
    expect(body.lines.map((l: { receivedQty: number; lot: unknown; targetBinCode: string }) => [l.receivedQty, l.lot, l.targetBinCode])).toEqual([
      [4, { number: 'L-A', expiryDate: '2030-03-31' }, 'R-01'],
      [2, { number: 'L-A', expiryDate: '2030-03-31' }, 'R-02'],
      [4, { number: 'L-B', expiryDate: '2030-09-30' }, 'R-02'],
    ])
  })

  it('un lote ya vencido solo avisa (decisión 4); se puede agregar igual', async () => {
    await saveDeviceIdentity({
      devicePublicId: 'dev-1',
      deviceSecret: 'secret-1',
      tenantName: 'Teikem Demo',
      defaultWarehousePublicId: 'wh-1',
      theme: null,
      defaultWarehouseReceivingMode: 'PUTAWAY',
    })
    await saveUserSession({ accessToken: 'a', accessExpiresAtUtc: '', refreshToken: 'r', refreshExpiresAtUtc: '', tenantId: 1, userId: 7, fullName: 'Ana Ruiz' })
    getDb().runSync("INSERT INTO product (id, public_id, sku, name, tracking_type_code, is_active) VALUES (2, 'p2', 'SKU-2', 'Jarabe', 'LOT', 1)")

    await renderRouter('src/app', { initialUrl: '/receive' })
    await waitFor(() => expect(screen.getByText('Recibo ciego')).toBeTruthy())
    await fireEvent.press(screen.getByText('Recibo ciego'))
    await scanProductAndOpen()
    expect(screen.getByLabelText('Lote').props.value).toBe('') // recibo ciego: nada que proponer
    await fireEvent.changeText(screen.getByLabelText('Lote'), 'L-9')
    await fireEvent.changeText(screen.getByLabelText('Vencimiento'), '2000-01-01')
    await waitFor(() => expect(screen.getByText('Este lote ya venció (01/01/2000). Se puede recibir igual; revisa la fecha.')).toBeTruthy())
    await fireEvent.press(screen.getByText('Agregar'))
    await waitFor(() => expect(getOpenReceipt()?.lines).toHaveLength(1))
    expect(getOpenReceipt()?.lines[0]).toMatchObject({ lotNumber: 'L-9', expiryDate: '2000-01-01' })
  })
})
