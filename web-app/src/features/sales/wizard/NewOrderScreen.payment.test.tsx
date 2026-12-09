// Lote 260 — la forma de pago del pedido guiado sigue la del perfil del cliente, sobre un API simulado: el vendedor sin `sales.payment.loosen` ve la lista corta
// de un cliente NET30 (cheque, efectivo, ACH y crédito 15/20/30) con la explicación; el supervisor ve todas, las más flexibles marcadas, y al escoger una el motivo es
// obligatorio (no guarda sin él; viaja en paymentChangeNote; volver a una permitida lo limpia); una sola opción = solo lectura; el 403 y el 400 del servidor se
// muestran tal cual en el campo; sin datos de forma de pago en el catálogo, el campo es el de siempre.
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setLang } from '../../../kernel/i18n/i18n'
import { NET30_OPTIONS, net30Catalog } from '../paymentTestApi'
import NewOrderScreen from './NewOrderScreen'
import { problem, recordingFormData, type FakeApi, type FakeRequest } from './wizardTestApi'
import { WizardProviders } from './wizardTestKit'

const mock = vi.hoisted(() => ({ requests: [], route: null, forms: [] }) as FakeApi)

vi.mock('../../../kernel/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../kernel/api/client')>()
  const { fakeFetch } = await import('./wizardTestApi')
  return { ...actual, api: actual.createApiClient({ baseUrl: 'http://api.test', fetch: fakeFetch(mock) }) }
})

const CLIENT = { id: 1, publicId: 'c-1', code: 'C0001', name: 'Farmacia Central', status: 'ACTIVE', isActive: true, paymentTerm: 'NET30', requireOrderSignature: false, physicalAddress: { publicId: 'l-phys', line1: 'Calle Sol 12', city: 'Bayamón', isActive: true } }
const BRANDS = [{ brand: 'Ammex', offers: [], products: [{ productPublicId: 'p-1', sku: '52800', name: 'Guantes de nitrilo', price: 6.25, priceSource: 'CLIENT_LIST', isKit: false }] }]
const EXPLANATION = "La forma de pago Crédito (45 días) es más flexible que la del cliente (30 días): solo quien tiene el permiso 'sales.payment.loosen' puede escogerla, con un motivo."

const srv = vi.hoisted(() => ({ catalog: null as Record<string, unknown> | null, reply: null as ((r: FakeRequest) => Response | undefined) | null }))

function route(r: FakeRequest): Response | unknown | undefined {
  const { method: m, path: p } = r
  // dos clientes: con uno solo el asistente lo escoge por omisión
  if (m === 'GET' && p === '/api/v1/clients') return [CLIENT, { ...CLIENT, publicId: 'c-2', code: 'C0002', name: 'Otra farmacia' }]
  if (m === 'GET' && p === '/api/v1/clients/c-1') return CLIENT
  if (m === 'GET' && p === '/api/v1/sales-orders/catalog') return { clientPublicId: 'c-1', brands: BRANDS, ...(srv.catalog ?? {}) }
  if ((m === 'POST' && p === '/api/v1/sales-orders') || (m === 'PATCH' && p === '/api/v1/sales-orders/o-1')) {
    const custom = srv.reply?.(r)
    if (custom) return custom
    const b = r.body as { paymentMethod?: string; paymentTerm?: string; paymentChangeNote?: string }
    return {
      publicId: 'o-1',
      number: 'OV-00077',
      status: 'DRAFT',
      clientPublicId: 'c-1',
      clientName: 'Farmacia Central',
      lines: [],
      subtotal: 0,
      taxAmount: 0,
      total: 0,
      terms: { paymentMethod: b.paymentMethod, paymentTerm: b.paymentTerm, paymentLoosened: !!b.paymentChangeNote, paymentChangeNote: b.paymentChangeNote ?? null, shippingCharge: 0 },
    }
  }
  return undefined
}

function renderScreen(permissions?: string[]) {
  return render(
    <WizardProviders permissions={permissions}>
      <NewOrderScreen />
    </WizardProviders>,
  )
}

const sent = (method: string, path: string) => mock.requests.filter((r) => r.method === method && r.path === path)
const optionTexts = (select: HTMLElement) => within(select).getAllByRole('option').map((o) => o.textContent)
const optionValues = (select: HTMLElement) => within(select).getAllByRole('option').map((o) => (o as HTMLOptionElement).value)

async function pickClient(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByRole('searchbox', { name: 'Buscar cliente' }), 'farm')
  await user.click(await screen.findByRole('button', { name: /Farmacia Central/ }))
  await waitFor(() => expect(screen.getByRole('combobox', { name: 'Forma de pago' })).toHaveValue('CREDIT'))
  await waitFor(() => expect(screen.getByRole('combobox', { name: 'Término del crédito' })).toHaveValue('NET30'))
}

describe('NewOrderScreen — forma de pago con la regla del perfil del cliente (Lote 260)', () => {
  beforeAll(() => setLang('es'))
  beforeEach(() => {
    vi.stubGlobal('FormData', recordingFormData(mock))
    mock.requests.length = 0
    mock.forms = []
    mock.route = route
    srv.catalog = null
    srv.reply = null
  })
  afterEach(() => vi.unstubAllGlobals())

  it('vendedor sin el permiso, cliente NET30: solo cheque, efectivo, ACH y crédito 15/20/30 (la prellenada escogida), con la explicación; sin motivo', async () => {
    srv.catalog = net30Catalog(false) as Record<string, unknown>
    const user = userEvent.setup()
    renderScreen()
    await pickClient(user)
    const pay = screen.getByRole('combobox', { name: 'Forma de pago' })
    await waitFor(() => expect(optionValues(pay)).toEqual(['', 'COD_CHECK', 'COD_CASH', 'COD_ACH', 'CREDIT']))
    expect(optionTexts(pay)).not.toContain('Consignación')
    const term = screen.getByRole('combobox', { name: 'Término del crédito' })
    expect(optionValues(term)).toEqual(['', 'NET15', 'NET20', 'NET30'])
    expect(optionTexts(term).join('|')).not.toMatch(/45|60|representante/)
    expect(screen.getByText(/Solo aparecen las formas de pago iguales o más estrictas que la del cliente \(Neto 30\)/)).toBeInTheDocument()
    expect(pay).toHaveAccessibleDescription(/hace falta el permiso «Cambiar la forma de pago de una orden a una más flexible»/)
    // endurecer sí se puede, sin motivo
    await user.selectOptions(term, 'NET15')
    expect(screen.queryByRole('textbox', { name: /Motivo de la forma de pago/ })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Siguiente' }))
    await screen.findByRole('heading', { level: 2, name: 'Productos' })
    expect(sent('POST', '/api/v1/sales-orders')[0].body).toMatchObject({ paymentMethod: 'CREDIT', paymentTerm: 'NET15' })
    expect(sent('POST', '/api/v1/sales-orders')[0].body).not.toHaveProperty('paymentChangeNote')
  })

  it('supervisor con el permiso: todas, las más flexibles marcadas; al escoger 45 días el motivo es obligatorio, viaja en paymentChangeNote y se limpia al volver', async () => {
    srv.catalog = net30Catalog(true) as Record<string, unknown>
    const user = userEvent.setup()
    renderScreen()
    await pickClient(user)
    const pay = screen.getByRole('combobox', { name: 'Forma de pago' })
    await waitFor(() => expect(optionValues(pay)).toEqual(['', 'COD_CHECK', 'COD_CASH', 'COD_ACH', 'CREDIT', 'CONSIGNMENT']))
    expect(optionTexts(pay)).toContain('Consignación · más flexible que la del cliente')
    const term = screen.getByRole('combobox', { name: 'Término del crédito' })
    expect(optionTexts(term)).toEqual(['Escoja el término', 'Neto 15', 'Neto 20', 'Neto 30', 'Neto 45 · más flexible que la del cliente', 'Neto 60 · más flexible que la del cliente', 'Cobra el representante · más flexible que la del cliente'])
    expect(screen.getByText(/Puede escoger una forma de pago más flexible que la del cliente \(Neto 30\)/)).toBeInTheDocument()

    await user.selectOptions(term, 'NET45')
    expect(screen.getByText('Más flexible que la del cliente')).toBeInTheDocument()
    const note = screen.getByRole('textbox', { name: 'Motivo de la forma de pago más flexible (obligatorio)' })
    expect(note).toBeRequired()
    expect(note).toHaveAttribute('maxLength', '300')
    // sin motivo no guarda
    await user.click(screen.getByRole('button', { name: 'Siguiente' }))
    expect(screen.getAllByRole('alert').map((a) => a.textContent)).toContain('Indique el motivo de la forma de pago más flexible que la del cliente.')
    expect(sent('POST', '/api/v1/sales-orders')).toHaveLength(0)

    // volver a una permitida limpia el motivo; escoger otra vez la flexible lo pide vacío
    await user.type(note, 'Escrito por error')
    await user.selectOptions(term, 'NET30')
    expect(screen.queryByRole('textbox', { name: /Motivo de la forma de pago/ })).not.toBeInTheDocument()
    await user.selectOptions(term, 'NET45')
    expect(screen.getByRole('textbox', { name: /Motivo de la forma de pago/ })).toHaveValue('')
    // y cambiar de forma a contra entrega también lo quita
    await user.type(screen.getByRole('textbox', { name: /Motivo de la forma de pago/ }), 'Otro')
    await user.selectOptions(pay, 'COD_CASH')
    expect(screen.queryByRole('textbox', { name: /Motivo de la forma de pago/ })).not.toBeInTheDocument()
    await user.selectOptions(pay, 'CREDIT')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Término del crédito' }), 'NET45')
    expect(screen.getByRole('textbox', { name: /Motivo de la forma de pago/ })).toHaveValue('')

    await user.type(screen.getByRole('textbox', { name: /Motivo de la forma de pago/ }), '  Cliente de 10 años, siempre paga a tiempo ')
    expect(screen.getByText(/44 de 300 caracteres/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Siguiente' }))
    await screen.findByRole('heading', { level: 2, name: 'Productos' })
    expect(sent('POST', '/api/v1/sales-orders')[0].body).toMatchObject({ paymentMethod: 'CREDIT', paymentTerm: 'NET45', paymentChangeNote: 'Cliente de 10 años, siempre paga a tiempo' })

    // de vuelta al paso Cliente: la forma guardada ya no pide motivo (no se vuelve a revisar)
    await user.click(screen.getByRole('button', { name: 'Atrás' }))
    await screen.findByRole('heading', { level: 2, name: 'Cliente' })
    expect(screen.getByRole('combobox', { name: 'Término del crédito' })).toHaveValue('NET45')
    expect(screen.queryByRole('textbox', { name: /Motivo de la forma de pago/ })).not.toBeInTheDocument()
  })

  it('el 403 (falta el permiso) y el 400 del motivo del servidor se muestran tal cual en su campo', async () => {
    srv.catalog = net30Catalog(true) as Record<string, unknown>
    srv.reply = (r) => {
      const b = r.body as { paymentChangeNote?: string }
      if (b.paymentChangeNote === 'x') return problem(400, 'Indique el motivo de la forma de pago más flexible que la del cliente.', 'validation', { paymentChangeNote: ['Indique el motivo de la forma de pago más flexible que la del cliente.'] })
      return problem(403, "Falta el permiso 'sales.payment.loosen'.", 'forbidden', { paymentMethod: [EXPLANATION] })
    }
    const user = userEvent.setup()
    renderScreen()
    await pickClient(user)
    await user.selectOptions(screen.getByRole('combobox', { name: 'Término del crédito' }), 'NET45')
    await user.type(screen.getByRole('textbox', { name: /Motivo de la forma de pago/ }), 'Lo autorizó la gerencia')
    await user.click(screen.getByRole('button', { name: 'Siguiente' }))
    expect(await screen.findByText(EXPLANATION)).toBeInTheDocument()
    expect(screen.getByText("Falta el permiso 'sales.payment.loosen'.")).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Forma de pago' })).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByRole('heading', { level: 2, name: 'Cliente' })).toBeInTheDocument()
    // corregir el motivo borra el error del campo
    const note = screen.getByRole('textbox', { name: /Motivo de la forma de pago/ })
    await user.clear(note)
    expect(screen.queryByText(EXPLANATION)).not.toBeInTheDocument()
    await user.type(note, 'x')
    await user.click(screen.getByRole('button', { name: 'Siguiente' }))
    const errs = await screen.findAllByText('Indique el motivo de la forma de pago más flexible que la del cliente.')
    expect(errs.length).toBeGreaterThanOrEqual(2)   // bajo el motivo y abajo
    expect(note).toHaveAttribute('aria-invalid', 'true')
  })

  it('una sola forma posible sin el permiso: el campo es de solo lectura con la explicación', async () => {
    const cash = NET30_OPTIONS.find((o) => o.method === 'COD_CASH')!
    srv.catalog = { clientPaymentTerm: 'CASH', clientPaymentTermLabel: 'Efectivo', allowedPaymentOptions: [{ ...cash, isPrefill: true }], paymentOptions: [{ ...cash, isPrefill: true }, NET30_OPTIONS[5]], canLoosenPayment: false }
    const user = userEvent.setup()
    renderScreen()
    await user.type(screen.getByRole('searchbox', { name: 'Buscar cliente' }), 'farm')
    await user.click(await screen.findByRole('button', { name: /Farmacia Central/ }))
    const field = await screen.findByRole('textbox', { name: 'Forma de pago' })
    expect(field).toHaveAttribute('readonly')
    expect(field).toHaveValue('Contra entrega en efectivo')
    expect(screen.getByText(/La forma de pago sigue la del cliente \(Efectivo\)\. Para cambiarla a una más flexible hace falta el permiso/)).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: 'Forma de pago' })).not.toBeInTheDocument()
  })

  it('sin datos de forma de pago en el catálogo (servidor anterior), el campo es el de siempre: todas las formas del catálogo de valores y sin motivo', async () => {
    const user = userEvent.setup()
    renderScreen()
    await pickClient(user)
    const pay = screen.getByRole('combobox', { name: 'Forma de pago' })
    expect(optionValues(pay)).toEqual(['', 'COD_CHECK', 'COD_CASH', 'CREDIT', 'CONSIGNMENT'])
    expect(screen.queryByText(/Solo aparecen las formas de pago/)).not.toBeInTheDocument()
    await user.selectOptions(pay, 'CONSIGNMENT')
    expect(screen.queryByRole('textbox', { name: /Motivo de la forma de pago/ })).not.toBeInTheDocument()
  })
})
