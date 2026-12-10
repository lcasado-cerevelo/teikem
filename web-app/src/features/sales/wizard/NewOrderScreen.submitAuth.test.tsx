// Lote 261 — «Enviar pedido» según la política de la compañía (`GET /sales-orders/submit-auth`) sobre un API simulado: ALWAYS con el código MFA que pide el
// servidor, WINDOW enviando sin pedir nada (`authMethod = SESSION`, también desde el diálogo de faltante), WINDOW que cae sola a la contraseña por el 403
// aal2_required o por el 400 en authMethod y reintenta, y TRUSTED_NETWORK con solo la contraseña. Se retoma un borrador ya listo (`?order=`) para llegar al paso.
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setLang } from '../../../kernel/i18n/i18n'
import NewOrderScreen from './NewOrderScreen'
import { problem, recordingFormData, type FakeApi, type FakeRequest } from './wizardTestApi'
import { WizardProviders } from './wizardTestKit'

const mock = vi.hoisted(() => ({ requests: [], route: null, forms: [] }) as FakeApi)

vi.mock('../../../kernel/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../kernel/api/client')>()
  const { fakeFetch } = await import('./wizardTestApi')
  return { ...actual, api: actual.createApiClient({ baseUrl: 'http://api.test', fetch: fakeFetch(mock) }) }
})

const PASSWORD = 'Secreta1!'
const CODE = '123456'
const TERMS = { isUrgent: false, deliveryMode: 'PICKUP', deliveryModeSet: true, paymentMethod: 'COD_CASH', paymentTerm: null, shippingCharge: 0, shippingTaxAmount: 0, isConsignment: false, authorizedByName: 'Ana', signatureFilePublicId: null, awaitingClientApproval: false, clientRequiresSignature: false }
const DRAFT = { publicId: 'o-1', number: 'OV-00042', status: 'DRAFT', clientPublicId: 'c-1', clientName: 'Farmacia Central', lines: [{ id: 1, lineNo: 1, productPublicId: 'p-1', sku: '52800', productName: 'Guantes', qtyOrdered: 2, unitPrice: 6.25 }], subtotal: 12.5, taxAmount: 1.44, total: 13.94, terms: TERMS }
const CLIENT = { id: 1, publicId: 'c-1', code: 'C0001', name: 'Farmacia Central', status: 'ACTIVE', isActive: true, paymentTerm: 'CASH', requireOrderSignature: false }

/** El servidor simulado: la respuesta de submit-auth, si acepta SESSION, si exige el código, si falta inventario. */
const server = vi.hoisted(() => ({
  auth: null as Record<string, unknown> | null,
  session: 'ok' as 'ok' | 'expired' | 'modeChanged',
  requireMfa: false,
  shortage: false,
  order: null as Record<string, unknown> | null,
}))

function route(r: FakeRequest): Response | unknown | undefined {
  const { method: m, path: p } = r
  if (m === 'GET' && p === '/api/v1/sales-orders/submit-auth') return server.auth ?? problem(404, 'no encontrado')
  if (m === 'GET' && p === '/api/v1/clients/c-1') return CLIENT
  if (m === 'GET' && p === '/api/v1/sales-orders/catalog') return { clientPublicId: 'c-1', brands: [] }
  if (m === 'GET' && p === '/api/v1/sales-orders/o-1') return server.order
  if (m === 'PATCH' && p === '/api/v1/sales-orders/o-1') return server.order
  if (m === 'GET' && p === '/api/v1/sales-orders/o-1/availability') return { lines: [{ lineNo: 1, sku: '52800', productName: 'Guantes', ordered: 2, available: 1, shortage: 1 }], hasShortage: true, credit: null }
  if (m === 'POST' && p === '/api/v1/sales-orders/o-1/submit') {
    const b = r.body as { authMethod: string; password?: string; mfaCode?: string; allowBackorder?: boolean }
    if (b.authMethod === 'SESSION') {
      if (server.session === 'expired') {
        // la verificación venció: el servidor ya no deja SESSION y submit-auth (al volver a consultarse) pide contraseña y código
        server.auth = { mode: 'WINDOW', windowMinutes: 30, sessionVerified: false, requiresPassword: true, requiresMfaCode: true, sessionAllowed: false }
        return problem(403, 'Esta acción requiere reautenticación reciente (AAL2).', 'aal2_required')
      }
      if (server.session === 'modeChanged') {
        server.auth = { mode: 'ALWAYS', windowMinutes: 30, requiresPassword: true, requiresMfaCode: false, sessionAllowed: false }
        return problem(400, 'La compañía no permite confirmar el envío con la verificación de la sesión.', 'validation', { authMethod: ['La compañía no permite confirmar el envío con la verificación de la sesión.'] })
      }
    } else {
      if (b.password !== PASSWORD) return problem(400, 'Contraseña incorrecta.', 'validation', { password: ['Contraseña incorrecta.'] })
      if (server.requireMfa && b.mfaCode !== CODE) return problem(400, 'Código MFA inválido.', 'validation', { mfaCode: ['Código MFA inválido.'] })
    }
    if (server.shortage && !b.allowBackorder) return problem(409, 'No alcanza el inventario.', 'insufficient_stock')
    server.order = { ...server.order!, status: 'REQUESTED', hasBackorder: !!b.allowBackorder, terms: { ...(server.order!.terms as object), submittedWithAuth: b.authMethod } }
    return server.order
  }
  return undefined
}

function renderStep(mfa = false) {
  return render(
    <WizardProviders route="/sales-orders/new-order?order=o-1" mfa={mfa}>
      <NewOrderScreen />
    </WizardProviders>,
  )
}

const submits = () => mock.requests.filter((r) => r.method === 'POST' && r.path === '/api/v1/sales-orders/o-1/submit').map((r) => r.body)
const authReads = () => mock.requests.filter((r) => r.method === 'GET' && r.path === '/api/v1/sales-orders/submit-auth')

describe('NewOrderScreen — confirmación del envío (Lote 261)', () => {
  beforeAll(() => setLang('es'))
  beforeEach(() => {
    vi.stubGlobal('FormData', recordingFormData(mock))
    mock.requests.length = 0
    mock.forms = []
    mock.route = route
    server.auth = null
    server.session = 'ok'
    server.requireMfa = false
    server.shortage = false
    server.order = structuredClone(DRAFT)
  })
  afterEach(() => vi.unstubAllGlobals())

  it('ALWAYS: la contraseña y el código MFA que pide el servidor (aunque /me no lo diga); un código malo queda en su campo', async () => {
    server.auth = { mode: 'ALWAYS', windowMinutes: 30, sessionVerified: false, requiresPassword: true, requiresMfaCode: true, trustedNetworkSkipsMfa: false, sessionAllowed: false, trustedNetworkEnabled: false }
    server.requireMfa = true
    const user = userEvent.setup()
    renderStep(false)
    expect(await screen.findByText('Paso 4 de 4: Autorización')).toBeInTheDocument()
    await waitFor(() => expect(authReads()).toHaveLength(1))
    expect(screen.queryByText(/Verificado hasta/)).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Enviar pedido' }))
    const dialog = await screen.findByRole('dialog', { name: 'Confirme con su contraseña' })
    expect(within(dialog).queryByText('Está en una red de confianza de la compañía: no se pide el código.')).toBeNull()
    await user.type(within(dialog).getByLabelText('Contraseña'), PASSWORD)
    await user.type(within(dialog).getByLabelText('Código de verificación (MFA)'), '000000')
    await user.click(within(dialog).getByRole('button', { name: 'Enviar pedido' }))
    expect(await within(dialog).findByText('Código MFA inválido.')).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Código de verificación (MFA)')).toHaveAttribute('aria-invalid', 'true')
    await user.clear(within(dialog).getByLabelText('Código de verificación (MFA)'))
    await user.type(within(dialog).getByLabelText('Código de verificación (MFA)'), CODE)
    await user.click(within(dialog).getByRole('button', { name: 'Enviar pedido' }))
    expect(await screen.findByRole('heading', { level: 2, name: 'Pedido enviado' })).toBeInTheDocument()
    expect(submits()).toEqual([
      { authMethod: 'PASSWORD', password: PASSWORD, mfaCode: '000000' },
      { authMethod: 'PASSWORD', password: PASSWORD, mfaCode: CODE },
    ])
  })

  it('WINDOW con la sesión verificada: avisa «Verificado hasta las HH:MM» y envía con SESSION sin pedir nada; el faltante repite con SESSION', async () => {
    // 15:30 UTC = 11:30 a. m. en Puerto Rico (zona de la compañía)
    server.auth = { mode: 'WINDOW', windowMinutes: 30, sessionVerified: true, sessionVerifiedUntilUtc: '2099-12-09T15:30:00', requiresPassword: false, requiresMfaCode: false, trustedNetworkSkipsMfa: false, biometricAllowed: true, sessionAllowed: true, trustedNetworkEnabled: false }
    server.shortage = true
    const user = userEvent.setup()
    renderStep(true)
    expect(await screen.findByText(/^Verificado hasta las 11:30 a\. m\.: el pedido se envía sin pedirle la contraseña\.$/)).toBeInTheDocument()
    expect(screen.getByText(/«Enviar pedido» lo envía con la verificación de su sesión/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Enviar pedido' }))
    const check = await screen.findByRole('dialog', { name: 'Solicitar la orden OV-00042' })
    expect(screen.queryByRole('dialog', { name: 'Confirme con su contraseña' })).toBeNull()
    await user.click(within(check).getByRole('button', { name: 'Reservar lo disponible y dejar el resto en backorder' }))
    expect(await screen.findByRole('heading', { level: 2, name: 'Pedido enviado' })).toBeInTheDocument()
    expect(submits()).toEqual([{ authMethod: 'SESSION' }, { authMethod: 'SESSION', allowBackorder: true }])
  })

  it('WINDOW cuya verificación venció: el 403 aal2_required cae solo a la contraseña y el código, con el aviso, y reintenta con PASSWORD', async () => {
    server.auth = { mode: 'WINDOW', windowMinutes: 30, sessionVerified: true, sessionVerifiedUntilUtc: '2099-12-09T15:30:00', requiresPassword: false, requiresMfaCode: false, sessionAllowed: true }
    server.session = 'expired'
    server.requireMfa = true
    const user = userEvent.setup()
    renderStep(true)
    await screen.findByText(/Verificado hasta las/)
    await user.click(screen.getByRole('button', { name: 'Enviar pedido' }))
    const dialog = await screen.findByRole('dialog', { name: 'Confirme con su contraseña' })
    expect(within(dialog).getByText('La verificación de la sesión ya no vale: confirme el envío con su contraseña.')).toBeInTheDocument()
    await user.type(within(dialog).getByLabelText('Contraseña'), PASSWORD)
    await user.type(within(dialog).getByLabelText('Código de verificación (MFA)'), CODE)
    await user.click(within(dialog).getByRole('button', { name: 'Enviar pedido' }))
    expect(await screen.findByRole('heading', { level: 2, name: 'Pedido enviado' })).toBeInTheDocument()
    expect(submits()).toEqual([{ authMethod: 'SESSION' }, { authMethod: 'PASSWORD', password: PASSWORD, mfaCode: CODE }])
    // el envío con contraseña vuelve a preguntar qué pedir (el próximo pedido ya puede ir sin pedir nada)
    await waitFor(() => expect(authReads().length).toBeGreaterThanOrEqual(2))
  })

  it('WINDOW cuando la compañía ya cambió de modo: el 400 en authMethod también cae a la contraseña', async () => {
    server.auth = { mode: 'WINDOW', windowMinutes: 30, sessionVerified: true, requiresPassword: false, requiresMfaCode: false, sessionAllowed: true }
    server.session = 'modeChanged'
    const user = userEvent.setup()
    renderStep(false)
    expect(await screen.findByText('Sesión verificada: el pedido se envía sin pedirle la contraseña.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Enviar pedido' }))
    const dialog = await screen.findByRole('dialog', { name: 'Confirme con su contraseña' })
    expect(within(dialog).queryByLabelText('Código de verificación (MFA)')).toBeNull()
    expect(screen.queryByText('La compañía no permite confirmar el envío con la verificación de la sesión.')).toBeNull()
    await user.type(within(dialog).getByLabelText('Contraseña'), `${PASSWORD}{Enter}`)
    expect(await screen.findByRole('heading', { level: 2, name: 'Pedido enviado' })).toBeInTheDocument()
    expect(submits()).toEqual([{ authMethod: 'SESSION' }, { authMethod: 'PASSWORD', password: PASSWORD }])
  })

  it('TRUSTED_NETWORK desde la red de confianza: solo la contraseña, sin el campo del código, y lo dice', async () => {
    server.auth = { mode: 'TRUSTED_NETWORK', windowMinutes: 30, sessionVerified: false, requiresPassword: true, requiresMfaCode: false, trustedNetworkSkipsMfa: true, sessionAllowed: false, trustedNetworkEnabled: true }
    const user = userEvent.setup()
    renderStep(true)   // la cuenta tiene MFA, pero la red de confianza lo salta
    expect(await screen.findByText('Está en una red de confianza de la compañía: no se pide el código.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Enviar pedido' }))
    const dialog = await screen.findByRole('dialog', { name: 'Confirme con su contraseña' })
    expect(within(dialog).queryByLabelText('Código de verificación (MFA)')).toBeNull()
    expect(within(dialog).getByText('Está en una red de confianza de la compañía: no se pide el código.')).toBeInTheDocument()
    await user.type(within(dialog).getByLabelText('Contraseña'), `${PASSWORD}{Enter}`)
    expect(await screen.findByRole('heading', { level: 2, name: 'Pedido enviado' })).toBeInTheDocument()
    expect(submits()).toEqual([{ authMethod: 'PASSWORD', password: PASSWORD }])
  })

  it('Lote 271: con el MFA apagado en la compañía, solo la contraseña aunque la cuenta tenga MFA, y el navegador no la guarda', async () => {
    server.auth = { mode: 'ALWAYS', windowMinutes: 30, sessionVerified: false, requiresPassword: true, requiresMfaCode: false, trustedNetworkSkipsMfa: false, sessionAllowed: false, trustedNetworkEnabled: false, companyRequiresMfa: false }
    const user = userEvent.setup()
    renderStep(true)
    await waitFor(() => expect(authReads()).toHaveLength(1))
    await user.click(screen.getByRole('button', { name: 'Enviar pedido' }))
    const dialog = await screen.findByRole('dialog', { name: 'Confirme con su contraseña' })
    expect(within(dialog).queryByLabelText('Código de verificación (MFA)')).toBeNull()
    const pwd = within(dialog).getByLabelText('Contraseña') as HTMLInputElement
    expect(pwd.getAttribute('autocomplete')).toBe('new-password')
    expect(pwd.name).toBe('confirmation-secret')
    await user.type(pwd, `${PASSWORD}{Enter}`)
    expect(await screen.findByRole('heading', { level: 2, name: 'Pedido enviado' })).toBeInTheDocument()
    expect(submits()).toEqual([{ authMethod: 'PASSWORD', password: PASSWORD }])
  })

  it('si submit-auth falla, lo de siempre: contraseña y el código de la cuenta (nunca se bloquea el envío)', async () => {
    server.auth = null   // 404
    const user = userEvent.setup()
    renderStep(true)
    await screen.findByText('Paso 4 de 4: Autorización')
    await waitFor(() => expect(authReads()).toHaveLength(1))
    await user.click(screen.getByRole('button', { name: 'Enviar pedido' }))
    const dialog = await screen.findByRole('dialog', { name: 'Confirme con su contraseña' })
    await user.type(within(dialog).getByLabelText('Contraseña'), PASSWORD)
    await user.type(within(dialog).getByLabelText('Código de verificación (MFA)'), CODE)
    await user.click(within(dialog).getByRole('button', { name: 'Enviar pedido' }))
    expect(await screen.findByRole('heading', { level: 2, name: 'Pedido enviado' })).toBeInTheDocument()
    expect(submits()).toEqual([{ authMethod: 'PASSWORD', password: PASSWORD, mfaCode: CODE }])
  })
})
