// 2026-12-30 — firmar con la contraseña para editar la orden de otro vendedor, sobre un API simulado: las reglas, la ficha y el borrador (aviso, ventana de la firma con
// los errores del servidor en su campo, el código MFA solo si hace falta, repetir la acción si la firma venció a medio camino), la orden que no se puede editar y la
// firma dibujada del cliente en el formulario clásico.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setLang } from '../../../kernel/i18n/i18n'
import { OrderModal } from '../OrderModal'
import { problem, recordingFormData, type FakeApi } from '../wizard/wizardTestApi'
import { WizardProviders } from '../wizard/wizardTestKit'
import { editAccess, ownerName, validSignature } from './editSignatureRules'
import { EditSignatureProvider } from './EditSignatureProvider'

const mock = vi.hoisted(() => ({ requests: [], route: null, forms: [] }) as FakeApi)
vi.mock('../../../kernel/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../kernel/api/client')>()
  const { fakeFetch } = await import('../wizard/wizardTestApi')
  return { ...actual, api: actual.createApiClient({ baseUrl: 'http://api.test', fetch: fakeFetch(mock) }) }
})

const PASSWORD = 'Secreta1!'
const FORBIDDEN = 'Solo quien tiene permiso para editar órdenes de otro vendedor puede hacerlo.'
const PERMS = ['sales.view', 'sales.create', 'sales.cancel', 'sales.modify', 'sales.viewall', 'clients.read']
const TERMS = { isUrgent: false, deliveryMode: 'PICKUP', deliveryModeSet: true, paymentMethod: 'COD_CASH', paymentTerm: null, shippingCharge: 0, shippingTaxAmount: 0, isConsignment: false, authorizedByName: null }
const LINE = { id: 10, lineNo: 1, productPublicId: 'p-1', sku: '52800', productName: 'Guantes', qtyOrdered: 4, qtyReserved: 0, qtyBackordered: 0, qtyShipped: 0, qtyPendingConfirm: 2, pendingConfirmAmount: 25, unitPrice: 12.5, lineSubtotal: 50 }
const ORDER = { publicId: 'o-1', number: 'OV-00042', status: 'DRAFT', statusLabel: 'Borrador', clientPublicId: 'c-1', clientName: 'Farmacia Central', sellerName: 'Ana Vendedora', lines: [LINE], subtotal: 50, taxAmount: 0, total: 50, terms: TERMS, hasPendingConfirm: true, pendingConfirmAmount: 25, pendingConfirmRoute: 'DRAFT_IN_PLACE', isOtherSellersOrder: true, canEditOthers: true }

/** El servidor simulado: firma vigente o no, y qué exige para firmar. */
const server = { order: ORDER as Record<string, unknown>, signed: false, mfa: false, tellMfa: true, requireSignature: false }

function route(r: FakeApi['requests'][number]) {
  const { method: m, path: p } = r
  if (m === 'GET' && p === '/api/v1/sales-orders/submit-auth') return { mode: 'ALWAYS', requiresPassword: true, requiresMfaCode: server.mfa && server.tellMfa }
  if (m === 'GET' && p === '/api/v1/clients/c-1') return { id: 1, publicId: 'c-1', name: 'Farmacia Central', paymentTerm: 'CASH', requireOrderSignature: server.requireSignature }
  if (m === 'GET' && p === '/api/v1/sales-orders/catalog') return { brands: [] }
  if (m === 'GET' && p === '/api/v1/sales-orders/o-1') return server.order
  if (m === 'GET' && p === '/api/v1/sales-orders/o-1/availability') return { lines: [], hasShortage: false, credit: null }
  if (m === 'POST' && p === '/api/v1/sales-orders/o-1/edit-signature') {
    const b = r.body as { password: string; mfaCode?: string }
    if (b.password !== PASSWORD) return problem(400, 'Contraseña incorrecta.', 'validation', { password: ['Contraseña incorrecta.'] })
    if (server.mfa && b.mfaCode !== '123456') return problem(400, 'Código MFA inválido.', 'validation', { mfaCode: ['Código MFA inválido.'] })
    server.signed = true
    const expiresAtUtc = new Date(Date.now() + 15 * 60_000).toISOString()
    server.order = { ...server.order, editSignatureValidUntilUtc: expiresAtUtc }
    return { expiresAtUtc }
  }
  if (m === 'POST' && p === '/api/v1/sales-orders/o-1/signature') {
    server.order = { ...server.order, terms: { ...(server.order.terms as object), signatureFilePublicId: 'f-1' } }
    return server.order
  }
  if ((m === 'PATCH' && p === '/api/v1/sales-orders/o-1') || (m === 'POST' && p.startsWith('/api/v1/sales-orders/o-1/'))) {
    if (server.order.isOtherSellersOrder && !server.signed) return problem(403, 'Firme con su contraseña para editar la orden de otro vendedor.', 'edit_signature_required')
    return server.order
  }
  return undefined
}

const sent = (method: string, path: string) => mock.requests.filter((r) => r.method === method && r.path === `/api/v1/sales-orders/o-1${path}`)
const show = (perms = PERMS) =>
  render(
    <WizardProviders permissions={perms} route="/sales-orders">
      <EditSignatureProvider>
        <OrderModal publicId="o-1" onClose={() => {}} />
      </EditSignatureProvider>
    </WizardProviders>,
  )
const signDialog = () => screen.findByRole('dialog', { name: /^Firmar para editar/ })

describe('orden de otro vendedor — reglas', () => {
  it('la suya, la que no puede editar y la que edita firmando', () => {
    expect([null, {}, { isOtherSellersOrder: false, canEditOthers: true }].map(editAccess)).toEqual(['OWN', 'OWN', 'OWN'])
    expect(editAccess({ isOtherSellersOrder: true })).toBe('BLOCKED')
    expect(editAccess({ isOtherSellersOrder: true, canEditOthers: true })).toBe('SIGN')
  })

  it('de quién es: su vendedor (no el propuesto por la ruta) o quien la solicitó; si no se sabe, nada', () => {
    expect(ownerName({ sellerName: 'Ana', requestedByName: 'Beto' })).toBe('Ana')
    expect(ownerName({ sellerName: 'Propuesta', sellerProposed: true, requestedByName: 'Beto' })).toBe('Beto')
    expect(ownerName({ sellerName: 'Propuesta', sellerProposed: true })).toBeNull()
  })

  it('la firma vigente: la que venza más tarde, y nada si ya venció (las horas del API sin zona son UTC)', () => {
    const now = Date.UTC(2026, 11, 30, 15, 0)
    expect(validSignature(null, null, now)).toBeNull()
    expect(validSignature('2026-12-30T15:05:00', null, now)).toBe('2026-12-30T15:05:00')
    expect(validSignature('2026-12-30T15:05:00', '2026-12-30T15:14:00Z', now)).toBe('2026-12-30T15:14:00Z')
    expect(validSignature('2026-12-30T15:00:00', '2026-12-30T14:59:00Z', now)).toBeNull()
  })
})

describe('orden de otro vendedor — firma', () => {
  beforeAll(() => setLang('es'))
  beforeEach(() => {
    vi.stubGlobal('FormData', recordingFormData(mock))
    mock.requests.length = 0
    mock.forms = []
    mock.route = route
    Object.assign(server, { order: ORDER, signed: false, mfa: false, tellMfa: true, requireSignature: false })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('el borrador avisa de quién es; guardar pide la firma, la contraseña mala queda en el campo y la buena guarda y deja la vigencia', async () => {
    const user = userEvent.setup()
    show()
    expect(await screen.findByText('Esta orden es de Ana Vendedora. Para cambiarla, firme con su contraseña.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Guardar borrador' }))
    const dialog = await signDialog()
    expect(sent('PATCH', '')).toHaveLength(0)
    expect(within(dialog).queryByLabelText('Código de verificación')).not.toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Firmar' }))
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Firme con su contraseña para editar la orden de otro vendedor.')
    await user.type(within(dialog).getByLabelText('Contraseña'), 'mala{Enter}')
    expect(await within(dialog).findByText('Contraseña incorrecta.')).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Contraseña')).toHaveAttribute('aria-invalid', 'true')
    await user.clear(within(dialog).getByLabelText('Contraseña'))
    await user.type(within(dialog).getByLabelText('Contraseña'), `${PASSWORD}{Enter}`)
    await waitFor(() => expect(sent('PATCH', '')).toHaveLength(1))
    expect(screen.getByText(/^Esta orden es de Ana Vendedora\. Firma vigente hasta las \d{1,2}:\d{2}/)).toBeInTheDocument()
    // ya firmada no la vuelve a pedir
    await user.click(screen.getByRole('button', { name: 'Guardar borrador' }))
    await waitFor(() => expect(sent('PATCH', '')).toHaveLength(2))
    expect(sent('POST', '/edit-signature')).toHaveLength(2)
  })

  it('si la firma venció a medio camino, el 403 abre la ventana y repite la misma acción; cancelar muestra el error del servidor', async () => {
    // la orden dice que está firmada, el servidor ya no la acepta
    server.order = { ...ORDER, editSignatureValidUntilUtc: new Date(Date.now() + 60_000).toISOString() }
    const user = userEvent.setup()
    show()
    await user.click(await screen.findByRole('button', { name: 'Guardar borrador' }))
    await user.click(within(await signDialog()).getByRole('button', { name: 'Cancelar' }))
    expect(await screen.findByText('Firme con su contraseña para editar la orden de otro vendedor.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Guardar borrador' }))
    await user.type(within(await signDialog()).getByLabelText('Contraseña'), `${PASSWORD}{Enter}`)
    await waitFor(() => expect(sent('PATCH', '')).toHaveLength(3))
    expect(sent('PATCH', '')[2].body).toEqual(sent('PATCH', '')[1].body)
    expect(screen.queryByText('Firme con su contraseña para editar la orden de otro vendedor.')).not.toBeInTheDocument()
  })

  it('el código MFA sale si submit-auth lo pide o si el servidor lo exige; Escape cierra solo la firma', async () => {
    server.mfa = true
    const user = userEvent.setup()
    const { unmount } = show()
    await user.click(await screen.findByRole('button', { name: 'Firmar' }))
    expect(await within(await signDialog()).findByLabelText('Código de verificación')).toBeInTheDocument()
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /^Firmar/ })).not.toBeInTheDocument())
    expect(screen.getByRole('dialog', { name: /Orden OV-00042/ })).toBeInTheDocument()
    unmount()

    server.tellMfa = false
    show()
    await user.click(await screen.findByRole('button', { name: 'Firmar' }))
    const dialog = await signDialog()
    await user.type(within(dialog).getByLabelText('Contraseña'), `${PASSWORD}{Enter}`)
    expect(await within(dialog).findByText('Código MFA inválido.')).toBeInTheDocument()
    await user.type(within(dialog).getByLabelText('Código de verificación'), '123456')
    await user.click(within(dialog).getByRole('button', { name: 'Firmar' }))
    expect(await screen.findByText(/Firma vigente hasta las/)).toBeInTheDocument()
  })

  it('la ficha de una solicitada pide la firma antes de abrir Modificar, Cancelar, la adición y lo por confirmar', async () => {
    server.order = { ...ORDER, status: 'REQUESTED', statusLabel: 'Solicitada', pendingConfirmRoute: 'RESERVE' }
    const user = userEvent.setup()
    show()
    const names = ['Modificar', 'Cancelar orden', 'Orden interna de adición', 'Confirmar lo por confirmar de 52800']
    for (const name of names) {
      const button = (await screen.findAllByRole('button', { name: new RegExp(name) }))[0]
      await user.click(button)
      await user.click(within(await signDialog()).getByRole('button', { name: 'Cancelar' }))
      expect(screen.getAllByRole('dialog')).toHaveLength(1)
    }
  })

  it('sin el permiso no se edita: el borrador se ve en solo lectura, sin acciones, con la explicación', async () => {
    server.order = { ...ORDER, canEditOthers: false }
    const { unmount } = show()
    expect(await screen.findByTestId('other-seller')).toHaveTextContent(`Esta orden es de Ana Vendedora: puede verla, pero no cambiarla. ${FORBIDDEN}`)
    for (const name of ['Guardar borrador', 'Solicitar…', 'Cancelar orden', 'Firmar', /Confirmar/, /Descartar/]) expect(screen.queryByRole('button', { name })).not.toBeInTheDocument()
    unmount()
    server.order = { ...ORDER, canEditOthers: false, status: 'REQUESTED', statusLabel: 'Solicitada' }
    show()
    await screen.findByTestId('other-seller')
    for (const name of ['Modificar', 'Cancelar orden', 'Orden interna de adición', /Confirmar/]) expect(screen.queryByRole('button', { name })).not.toBeInTheDocument()
  })

  it('la orden propia no avisa ni pide nada', async () => {
    server.order = { ...ORDER, isOtherSellersOrder: false, canEditOthers: false }
    const user = userEvent.setup()
    show()
    await user.click(await screen.findByRole('button', { name: 'Guardar borrador' }))
    await waitFor(() => expect(sent('PATCH', '')).toHaveLength(1))
    expect(screen.queryByTestId('other-seller')).not.toBeInTheDocument()
    expect(sent('POST', '/edit-signature')).toHaveLength(0)
  })

  it('formulario clásico: el cliente que exige la firma la dibuja ahí; sin nombre o sin firma no se solicita, y sube como PNG', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ({ fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {} }) as never)
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (cb: BlobCallback) {
      cb(new Blob(['png'], { type: 'image/png' }))
    })
    server.order = { ...ORDER, isOtherSellersOrder: false }
    server.requireSignature = true
    const user = userEvent.setup()
    show()
    const name = await screen.findByLabelText('Quién autoriza el pedido (obligatorio)')
    await user.click(screen.getByRole('button', { name: 'Solicitar…' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Este cliente exige el nombre de quien autoriza el pedido.')
    await user.type(name, 'Ana Ruiz')
    await user.click(screen.getByRole('button', { name: 'Solicitar…' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Dibuje la firma de quien autoriza el pedido.')
    expect(sent('PATCH', '')).toHaveLength(0)
    const box = screen.getByRole('img', { name: /Firma de quien autoriza/ })
    fireEvent.pointerDown(box, { clientX: 10, clientY: 10, pointerId: 1, pointerType: 'touch' })
    fireEvent.pointerMove(box, { clientX: 80, clientY: 50, pointerId: 1, pointerType: 'touch' })
    fireEvent.pointerUp(box, { clientX: 80, clientY: 50, pointerId: 1, pointerType: 'touch' })
    await user.click(screen.getByRole('button', { name: 'Solicitar…' }))
    expect(await screen.findByRole('dialog', { name: 'Solicitar la orden OV-00042' })).toBeInTheDocument()
    expect(sent('POST', '/signature')).toHaveLength(1)
    expect(sent('POST', '/signature')[0].form).toMatchObject({ authorizedByName: 'Ana Ruiz' })
    // solicitar en la web no pide contraseña
    await user.click(screen.getByRole('button', { name: 'Solicitar y reservar' }))
    await waitFor(() => expect(sent('POST', '/request')).toHaveLength(1))
    expect(sent('POST', '/request')[0].body).toEqual({ allowBackorder: false })
    vi.restoreAllMocks()
  })
})
