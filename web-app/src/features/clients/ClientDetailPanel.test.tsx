// Ficha del cliente: guardar «Precio que se le da al cliente» relee la ficha y no debe pisar lo que esté a medio escribir en los demás paneles (fetch simulado).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { AccessProvider } from '../../kernel/access'
import { setLang } from '../../kernel/i18n/i18n'
import { ClientDetailPanel } from './ClientDetailPanel'

const ID = 'c0000000-0000-0000-0000-000000000001'
const mock = vi.hoisted(() => ({ requests: [] as { method: string; path: string; body: Record<string, unknown> | undefined }[], client: {} as Record<string, unknown> }))

vi.mock('../../kernel/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../kernel/api/client')>()
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
  const fetch = async (req: Request) => {
    const path = new URL(req.url).pathname
    const text = req.method === 'GET' ? '' : await req.text()
    const body = text ? JSON.parse(text) : undefined
    mock.requests.push({ method: req.method, path, body })
    if (req.method === 'PATCH' && path === `/api/v1/clients/${ID}/profile`) {
      mock.client = { ...mock.client, pricePolicy: body.pricePolicy ?? mock.client.pricePolicy, legalName: body.legalName ?? mock.client.legalName, rowVersion: 'BBB=' }
      return json(mock.client)
    }
    if (path === `/api/v1/clients/${ID}`) return json(mock.client)
    if (path === `/api/v1/special-prices/clients/${ID}`) return json({ ownerKind: 'CLIENT', ownerPublicId: ID, ownerName: 'Farmacia Central', rows: [], chainRows: [], warnings: [] })
    if (path.startsWith('/api/v1/catalogs/')) return json([])
    return json({ title: 'No encontrado', status: 404 }, 404)
  }
  return { ...actual, api: actual.createApiClient({ baseUrl: 'http://api.test', fetch }) }
})

beforeAll(() => setLang('es'))
beforeEach(() => {
  mock.requests = []
  mock.client = { id: 1, publicId: ID, code: 'FARM', name: 'Farmacia Central', legalName: 'Central Inc', status: 'ACTIVE', isActive: true, rowVersion: 'AAA=', pricePolicy: 'LOWEST', addresses: [], contactPoints: [], contacts: [], contracts: [] }
  window.localStorage.clear()
})

describe('ficha del cliente — datos a medio escribir', () => {
  it('guardar «Precio que se le da al cliente» no pisa el perfil sin guardar, y luego se guarda con el rowVersion nuevo', async () => {
    const user = userEvent.setup()
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <AccessProvider permissions={['clients.read', 'clients.update', 'sales.view']} modules={['SALES_ORDERS', 'CATALOG']}>
          <MemoryRouter>
            <ClientDetailPanel publicId={ID} />
          </MemoryRouter>
        </AccessProvider>
      </QueryClientProvider>,
    )
    await user.click(await screen.findByRole('heading', { name: 'Perfil fiscal' }))
    const legal = await screen.findByRole('textbox', { name: /^Razón social/ })
    await user.type(legal, ' de Ponce')
    await user.click(screen.getByRole('heading', { name: 'Precios especiales' }))
    const policy = await screen.findByLabelText('Precio que se le da al cliente')
    await user.selectOptions(policy, 'OWN')
    const saveButton = within(policy.closest('.spy') as HTMLElement).getByRole('button', { name: 'Guardar' })
    await user.click(saveButton)
    const patches = () => mock.requests.filter((r) => r.method === 'PATCH')
    await waitFor(() => expect(patches()).toHaveLength(1))
    await waitFor(() => expect(saveButton).toBeDisabled())
    expect(policy).toHaveValue('OWN')
    expect(legal).toHaveValue('Central Inc de Ponce')
    await user.click(within(legal.closest('form') as HTMLElement).getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(patches()).toHaveLength(2))
    expect(patches()[1].body).toMatchObject({ legalName: 'Central Inc de Ponce', rowVersion: 'BBB=' })
  })
})
