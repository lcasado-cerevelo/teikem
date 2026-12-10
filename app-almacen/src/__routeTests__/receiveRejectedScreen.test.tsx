// 2026-12-10 — el servidor RECHAZA el recibo (400 de validación: producto por lote sin vencimiento, como lo manda una app vieja, o 409: la orden ya tiene un recibo abierto desde la web):
// la pistola ya no vuelve a Inicio en silencio; avisa con el motivo EXACTO del servidor (no el «Datos inválidos.» genérico) y dice dónde quedó. En archivo propio: renderRouter() no aísla
// del todo su estado global de navegación (ver homeLock.test.tsx).
import { Alert } from 'react-native'
import { __resetAllForTests } from 'expo-sqlite'
import { __resetSecureStoreForTests } from 'expo-secure-store'
import { cleanup, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library'

import { setApiBaseUrl } from '../kernel/api/client'
import { saveDeviceIdentity, saveUserSession, __resetSessionForTests } from '../kernel/auth/session'
import { __resetDbForTests, getDb } from '../kernel/db/database'
import { listOutbox } from '../kernel/sync/outbox'

const MESSAGE = 'El producto SKU-1 se controla por lote: indique la fecha de vencimiento del lote.'

beforeEach(() => {
  __resetAllForTests()
  __resetDbForTests()
  __resetSecureStoreForTests()
  __resetSessionForTests()
  setApiBaseUrl('http://api.test')
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = typeof input === 'string' ? input : (input as Request).url
    if (url.endsWith('/api/v1/receipts')) {
      return new Response(JSON.stringify({ title: 'Datos inválidos.', status: 400, code: 'validation', errors: { 'lines[0].lot': [MESSAGE] } }), { status: 400, headers: { 'content-type': 'application/json' } })
    }
    throw new TypeError('Network request failed')
  })
})

afterEach(() => {
  cleanup()
  jest.restoreAllMocks()
})

describe('Recibir — el servidor rechaza el recibo', () => {
  it('avisa con el motivo del servidor y deja el envío en «Con error»', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined)
    await saveDeviceIdentity({ devicePublicId: 'dev-1', deviceSecret: 'secret-1', tenantName: 'Teikem Demo', defaultWarehousePublicId: 'wh-1', theme: null, defaultWarehouseReceivingMode: 'PUTAWAY' })
    await saveUserSession({ accessToken: 'a', accessExpiresAtUtc: '', refreshToken: 'r', refreshExpiresAtUtc: '', tenantId: 1, userId: 7, fullName: 'Ana Ruiz' })
    getDb().runSync("INSERT INTO product (id, public_id, sku, name, barcode, tracking_type_code, is_active) VALUES (1, 'p1', 'SKU-1', 'Tornillo', '7501', 'NONE', 1)")

    await renderRouter('src/app', { initialUrl: '/receive' })
    await waitFor(() => expect(screen.getByText('Recibo ciego')).toBeTruthy())
    await fireEvent.press(screen.getByText('Recibo ciego'))
    await waitFor(() => expect(screen.getByLabelText('Escanea el producto')).toBeTruthy())
    await fireEvent(screen.getByLabelText('Escanea el producto'), 'submitEditing', { nativeEvent: { text: 'SKU-1' } })
    await waitFor(() => expect(screen.getByText('Agregar')).toBeTruthy())
    await fireEvent.press(screen.getByText('Agregar'))
    await waitFor(() => expect(screen.getByText('1 × SKU-1')).toBeTruthy())
    await fireEvent.press(screen.getByText('Confirmar recibo'))

    await waitFor(() => expect(alert).toHaveBeenCalled())
    const [title, body] = alert.mock.calls[0]
    expect(title).toBe('El servidor no aceptó el recibo')
    expect(body).toContain(MESSAGE)
    expect(body).not.toContain('Datos inválidos.')
    const rows = listOutbox()
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ status: 'rejected', last_error: MESSAGE })
  })
})
