// 2026-12-30 — «Teléfonos que firman pedidos» en la ficha del usuario, sobre un API simulado: la lista, quitar con confirmación, vacío y sin permiso.
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setLang } from '../../kernel/i18n/i18n'
import type { FakeApi } from '../sales/wizard/wizardTestApi'
import { WizardProviders } from '../sales/wizard/wizardTestKit'
import { UserSalesPhonesSection } from './UserSalesPhonesSection'

const mock = vi.hoisted(() => ({ requests: [], route: null }) as FakeApi)
vi.mock('../../kernel/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../kernel/api/client')>()
  const { fakeFetch } = await import('../sales/wizard/wizardTestApi')
  return { ...actual, api: actual.createApiClient({ baseUrl: 'http://api.test', fetch: fakeFetch(mock) }) }
})

const PATH = '/api/v1/users/7/sales-device-keys'
let phones: { publicId: string; deviceId: string; deviceName: string; protection: string; createdAtUtc: string }[] = []

describe('Teléfonos que firman pedidos', () => {
  beforeAll(() => setLang('es'))
  beforeEach(() => {
    mock.requests.length = 0
    phones = [
      { publicId: 'k-1', deviceId: 'd-1', deviceName: 'Pixel 8 de Ana', protection: 'BIOMETRIC', createdAtUtc: '2026-12-30T15:30:00' },
      { publicId: 'k-2', deviceId: 'd-2', deviceName: 'Tableta', protection: 'PIN', createdAtUtc: '2026-12-29T15:30:00' },
    ]
    mock.route = ({ method, path }) => {
      if (method === 'GET' && path === PATH) return phones
      if (method !== 'DELETE') return undefined
      phones = phones.filter((p) => !path.endsWith(p.publicId))
      return new Response(null, { status: 204 })
    }
  })

  it('lista nombre, protección y desde cuándo; Quitar pide confirmación y deja el texto de vacío', async () => {
    const user = userEvent.setup()
    render(<WizardProviders permissions={['admin.users']}><UserSalesPhonesSection userId={7} /></WizardProviders>)
    const list = await screen.findByRole('list', { name: 'Teléfonos que firman pedidos' })
    const rows = within(list).getAllByRole('listitem')
    expect(rows[0]).toHaveTextContent(/Pixel 8 de Ana.*Huella.*Desde .*2026/)
    expect(rows[1]).toHaveTextContent(/Tableta.*PIN/)
    for (const name of ['Pixel 8 de Ana', 'Tableta']) {
      await user.click(screen.getByRole('button', { name: `Quitar el teléfono ${name}` }))
      const dialog = await screen.findByRole('dialog', { name: `Quitar el teléfono ${name}` })
      await user.click(within(dialog).getByRole('button', { name: 'Quitar' }))
      await waitFor(() => expect(screen.queryByText(name)).not.toBeInTheDocument())
    }
    expect(await screen.findByText('Ningún teléfono registrado.')).toBeInTheDocument()
    expect(mock.requests.filter((r) => r.method === 'DELETE').map((r) => r.path)).toEqual([`${PATH}/k-1`, `${PATH}/k-2`])
  })

  it('sin admin.users no se pinta ni se consulta', () => {
    render(<WizardProviders permissions={['sales.view']}><UserSalesPhonesSection userId={7} /></WizardProviders>)
    expect(screen.queryByTestId('user-sales-phones')).not.toBeInTheDocument()
    expect(mock.requests).toHaveLength(0)
  })
})
