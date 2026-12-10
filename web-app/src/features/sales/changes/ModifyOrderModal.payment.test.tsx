// Lote 260 — «Modificar la orden», paso Términos: la forma de pago sigue la regla del perfil del cliente. Sin el permiso, la lista corta (y la forma que ya tiene la
// orden aunque sea más flexible, sin motivo); con él, todas y el motivo obligatorio al escoger una más flexible, que viaja en terms.paymentChangeNote; el bloqueo de
// la vista previa (en el idioma de la interfaz) frena el guardado; el 403 al guardar se muestra tal cual.
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setLang } from '../../../kernel/i18n/i18n'
import { net30Catalog } from '../paymentTestApi'
import type { SalesOrderDto } from '../salesApi'
import { ModifyOrderModal } from './ModifyOrderModal'
import type { EditOptionsDto } from './changesApi'
import { mock, sent, wrap } from './testKit'

vi.mock('../../../kernel/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../kernel/api/client')>()
  const { fetchFor } = await import('./testKit')
  return { ...actual, api: actual.createApiClient({ baseUrl: 'http://api.test', fetch: fetchFor() }) }
})
vi.mock('../../consignees/ConsigneePicker', () => ({ ConsigneePicker: () => <input aria-label="Consignatario" /> }))
vi.mock('../../warehouse/pickers', () => ({ ProductPicker: () => <input aria-label="Buscar un producto" /> }))

const ORDER: SalesOrderDto = { publicId: 'o-1', number: 'OV-00001', status: 'REQUESTED', clientPublicId: 'c-1', clientName: 'Cliente', requestedDate: '2026-11-20', terms: { paymentMethod: 'CREDIT', paymentTerm: 'NET30', deliveryMode: 'DELIVERY', deliveryModeSet: true }, lines: [] }
const LINE = { lineId: 11, lineNo: 1, productPublicId: 'p-1', sku: 'A1', name: 'Guantes', qtyOrdered: 8, minQuantity: 0, minQuantityWithReopen: 0, inCollected: 0, inPacked: 0, out: 0, invoiced: 0, isRemoved: false, unitPrice: 12.5, taxRatePct: 11.5, hasTaxOverride: false, isKit: false }
const OPTIONS: EditOptionsDto = {
  orderPublicId: 'o-1', orderNumber: 'OV-00001', status: 'REQUESTED', mustUseAddition: false, canAddition: true, lines: [LINE], invoices: [], batches: [],
  settings: { approvalMode: 'NONE', attachmentRequired: false, approvalFromClient: false, attachmentFromClient: false },
  permissions: { modify: true, price: true, tax: true, reopenPack: true, approve: true, creditOverride: false }, billingTrigger: 'ON_DISPATCH', total: 100, rowVersion: 'rv1',
}
const PREVIEW = {
  before: { lines: [], terms: {}, subtotal: 0, taxAmount: 0, shippingCharge: 0, shippingTaxAmount: 0, total: 100 },
  after: { lines: [], terms: {}, subtotal: 0, taxAmount: 0, shippingCharge: 0, shippingTaxAmount: 0, total: 100 },
  diff: { added: [], removed: [], changed: [], terms: [{ field: 'paymentTerm', before: 'NET30', after: 'NET45' }], totalBefore: 100, totalAfter: 100, delta: 0 },
  summary: 'x', effects: { reversedBatches: [], reopenedPacks: [], warehouseImpact: '' }, credit: {}, creditChecked: false, creditExceeded: false, requiresApproval: false, attachmentRequired: false,
  needsReopen: false, blockers: [] as string[], totalBefore: 100, totalAfter: 100, totalDelta: 0,
}
const EXPLANATION = "La forma de pago Crédito (45 días) es distinta de la del cliente (30 días): solo quien tiene el permiso «Cambiar términos de pago» (sales.payment.loosen) puede cambiarla, con un motivo."

async function toTerms(user: ReturnType<typeof userEvent.setup>) {
  await screen.findByLabelText('Cantidad')
  const dialog = screen.getByRole('dialog', { name: /Modificar la orden OV-00001/ })
  await user.click(within(dialog).getByRole('button', { name: 'Siguiente' }))
  await waitFor(() => expect(within(dialog).getByRole('combobox', { name: 'Término del crédito' })).toBeInTheDocument())
  return dialog
}

async function authorize(user: ReturnType<typeof userEvent.setup>, dialog: HTMLElement) {
  await user.type(within(dialog).getByLabelText('Nombre de quien autorizó'), 'Marta Ríos')
  await user.selectOptions(within(dialog).getByLabelText('Cómo autorizó'), 'PHONE')
  await user.type(within(dialog).getByLabelText('Motivo del cambio'), 'Lo pidió por teléfono')
  await user.click(within(dialog).getByRole('button', { name: 'Siguiente' }))
}

const values = (el: HTMLElement) => within(el).getAllByRole('option').map((o) => (o as HTMLOptionElement).value)

describe('Modificar la orden — forma de pago con la regla del perfil del cliente (Lote 260)', () => {
  beforeAll(() => setLang('es'))
  beforeEach(() => {
    mock.requests.length = 0
    mock.routes = {
      'GET /api/v1/sales-orders/o-1/edit-options': () => ({ json: OPTIONS }),
      'GET /api/v1/sales-orders/catalog': () => ({ json: net30Catalog(false) }),
      'POST /api/v1/sales-orders/o-1/changes/preview': () => ({ json: PREVIEW }),
      'POST /api/v1/sales-orders/o-1/changes': () => ({ json: { item: { changeNo: 3, isPending: false } } }),
      'GET /api/v1/clients/c-1': () => ({ json: { publicId: 'c-1', contacts: [] } }),
    }
  })

  it('Lote 271 — sin el permiso: la forma queda bloqueada a la del cliente (solo lectura); la que ya tiene la orden se ve aunque sea distinta y no pide motivo', async () => {
    const user = userEvent.setup()
    const { unmount } = wrap(<ModifyOrderModal order={ORDER} onClose={() => {}} onAddition={() => {}} />)
    await screen.findByLabelText('Cantidad')
    const dialog = screen.getByRole('dialog', { name: /Modificar la orden OV-00001/ })
    await user.click(within(dialog).getByRole('button', { name: 'Siguiente' }))
    const field = await within(dialog).findByRole('textbox', { name: 'Forma de pago' })
    expect(field).toHaveAttribute('readonly')
    expect(field).toHaveValue('Crédito · Neto 30')
    expect(within(dialog).getByText(/Solo quien tiene el permiso «Cambiar términos de pago» puede cambiarlo/)).toBeInTheDocument()
    unmount()

    const old = { ...ORDER, terms: { ...ORDER.terms, paymentTerm: 'NET60', paymentTermLabel: 'Neto 60' } }
    wrap(<ModifyOrderModal order={old} onClose={() => {}} onAddition={() => {}} />)
    const d2 = await toTerms(user)
    const term = within(d2).getByRole('combobox', { name: 'Término del crédito' })
    expect(term).toHaveValue('NET60')
    expect(within(term).getByRole('option', { name: 'Neto 60 · distinta de la del cliente · la que ya tiene la orden' })).toBeInTheDocument()
    expect(within(d2).queryByRole('textbox', { name: /Motivo de la forma de pago/ })).not.toBeInTheDocument()
  })

  it('con el permiso: escoger 45 días pide el motivo (no avanza sin él) y viaja en terms.paymentChangeNote en la vista previa y al guardar', async () => {
    mock.routes['GET /api/v1/sales-orders/catalog'] = () => ({ json: net30Catalog(true) })
    const user = userEvent.setup()
    const onClose = vi.fn()
    wrap(<ModifyOrderModal order={ORDER} onClose={onClose} onAddition={() => {}} />, ['sales.view', 'sales.modify', 'sales.payment.loosen'])
    const dialog = await toTerms(user)
    const term = within(dialog).getByRole('combobox', { name: 'Término del crédito' })
    await waitFor(() => expect(values(term)).toEqual(['', 'NET15', 'NET20', 'NET30', 'NET45', 'NET60', 'PK_BY_REP']))
    await user.selectOptions(term, 'NET45')
    const note = within(dialog).getByRole('textbox', { name: 'Motivo de la forma de pago distinta (obligatorio)' })
    await user.click(within(dialog).getByRole('button', { name: 'Siguiente' }))
    expect(within(dialog).getByText('Indique el motivo de la forma de pago distinta de la del cliente.')).toBeInTheDocument()
    expect(within(dialog).getByRole('combobox', { name: 'Término del crédito' })).toBeInTheDocument()
    await user.type(note, 'Cliente de 10 años')
    await user.click(within(dialog).getByRole('button', { name: 'Siguiente' }))
    await authorize(user, dialog)
    await waitFor(() => expect(sent('POST', '/api/v1/sales-orders/o-1/changes/preview')).toHaveLength(1))
    expect(sent('POST', '/api/v1/sales-orders/o-1/changes/preview')[0].body).toMatchObject({ terms: { paymentTerm: 'NET45', paymentChangeNote: 'Cliente de 10 años' } })
    await user.click(await within(dialog).findByRole('button', { name: 'Guardar la modificación' }))
    await waitFor(() => expect(sent('POST', '/api/v1/sales-orders/o-1/changes')).toHaveLength(1))
    expect(sent('POST', '/api/v1/sales-orders/o-1/changes')[0].body).toMatchObject({ terms: { paymentTerm: 'NET45', paymentChangeNote: 'Cliente de 10 años' } })
    await waitFor(() => expect(onClose).toHaveBeenCalled())
  })

  it('volver a una forma permitida limpia el motivo y ya no viaja', async () => {
    mock.routes['GET /api/v1/sales-orders/catalog'] = () => ({ json: net30Catalog(true) })
    const user = userEvent.setup()
    wrap(<ModifyOrderModal order={ORDER} onClose={() => {}} onAddition={() => {}} />, ['sales.view', 'sales.modify', 'sales.payment.loosen'])
    const dialog = await toTerms(user)
    const term = within(dialog).getByRole('combobox', { name: 'Término del crédito' })
    await waitFor(() => expect(values(term)).toContain('NET60'))
    await user.selectOptions(term, 'NET60')
    await user.type(within(dialog).getByRole('textbox', { name: /Motivo de la forma de pago/ }), 'Por error')
    await user.selectOptions(term, 'NET30')   // Lote 271: la del cliente (otra, aunque más estricta, también pide el motivo)
    expect(within(dialog).queryByRole('textbox', { name: /Motivo de la forma de pago/ })).not.toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Siguiente' }))
    await authorize(user, dialog)
    await waitFor(() => expect(sent('POST', '/api/v1/sales-orders/o-1/changes/preview')).toHaveLength(1))
    const body = sent('POST', '/api/v1/sales-orders/o-1/changes/preview')[0].body as { terms?: Record<string, unknown> }
    expect(body.terms ?? {}).not.toHaveProperty('paymentChangeNote')   // volvió a la que ya tenía la orden: ni forma ni motivo viajan
  })

  it('el bloqueo de la vista previa se muestra (en inglés con la interfaz en inglés) y frena el guardado; el 403 al guardar sale tal cual', async () => {
    mock.routes['GET /api/v1/sales-orders/catalog'] = () => ({ json: net30Catalog(true) })
    mock.routes['POST /api/v1/sales-orders/o-1/changes/preview'] = () => ({ json: { ...PREVIEW, blockers: [EXPLANATION] } })
    setLang('en')
    const user = userEvent.setup()
    const { unmount } = wrap(<ModifyOrderModal order={ORDER} onClose={() => {}} onAddition={() => {}} />, ['sales.view', 'sales.modify', 'sales.payment.loosen'])
    await screen.findByLabelText('Quantity')
    const dialog = screen.getByRole('dialog', { name: /Modify order OV-00001/ })
    await user.click(within(dialog).getByRole('button', { name: 'Next' }))
    const term = await within(dialog).findByRole('combobox', { name: 'Credit term' })
    await waitFor(() => expect(values(term)).toContain('NET45'))
    await user.selectOptions(term, 'NET45')
    await user.type(within(dialog).getByRole('textbox', { name: 'Reason for the different payment method (required)' }), 'Long-time client')
    await user.click(within(dialog).getByRole('button', { name: 'Next' }))
    await user.type(within(dialog).getByLabelText('Name of who authorized'), 'Marta')
    await user.selectOptions(within(dialog).getByLabelText('How they authorized'), 'EMAIL')
    await user.type(within(dialog).getByLabelText('Reason for the change'), 'Email')
    await user.click(within(dialog).getByRole('button', { name: 'Next' }))
    expect(await within(dialog).findByText(/The payment method Crédito \(45 días\) differs from the client's \(30 días\)/)).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Save the modification' })).toBeDisabled()
    setLang('es')
    unmount()

    // la vista previa sin bloqueo (cambió entre medio) y el registro con 403: el título y la explicación tal cual
    mock.requests.length = 0
    mock.routes['POST /api/v1/sales-orders/o-1/changes/preview'] = () => ({ json: PREVIEW })
    mock.routes['POST /api/v1/sales-orders/o-1/changes'] = () => ({ status: 403, json: { title: "Falta el permiso 'sales.payment.loosen'.", status: 403, code: 'forbidden', errors: { paymentMethod: [EXPLANATION] } } })
    wrap(<ModifyOrderModal order={ORDER} onClose={() => {}} onAddition={() => {}} />, ['sales.view', 'sales.modify', 'sales.payment.loosen'])
    const d2 = await toTerms(user)
    const t2 = within(d2).getByRole('combobox', { name: 'Término del crédito' })
    await waitFor(() => expect(values(t2)).toContain('NET45'))
    await user.selectOptions(t2, 'NET45')
    await user.type(within(d2).getByRole('textbox', { name: /Motivo de la forma de pago/ }), 'Cliente de 10 años')
    await user.click(within(d2).getByRole('button', { name: 'Siguiente' }))
    await authorize(user, d2)
    await user.click(await within(d2).findByRole('button', { name: 'Guardar la modificación' }))
    expect(await within(d2).findByText("Falta el permiso 'sales.payment.loosen'.")).toBeInTheDocument()
    expect(within(d2).getByText(EXPLANATION)).toBeInTheDocument()
  })
})
