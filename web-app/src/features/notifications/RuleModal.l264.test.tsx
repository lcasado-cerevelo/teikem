// Lote 264 — reglas de aviso: «Un solo correo para todos los destinatarios» (solo en el canal Correo) viaja como `singleMessage` en el canal EMAIL, se lee de la regla
// guardada, el 400 del servidor se muestra tal cual, y el aviso al almacén (SALES_ORDER_TO_DISPATCH) aparece en el catálogo de eventos de «Nueva regla».
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { AccessProvider } from '../../kernel/access'
import { setLang } from '../../kernel/i18n/i18n'
import { RuleModal } from './RuleModal'
import { buildRequest, defaultChannels, formOfRule, serverErrorText } from './ruleForm'
import type { NotificationRuleDto } from './notificationsApi'

const mock = vi.hoisted(() => ({ requests: [] as { method: string; path: string; body: unknown }[], patchStatus: 200 }))

vi.mock('../../kernel/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../kernel/api/client')>()
  const fetch = async (req: Request) => {
    const url = new URL(req.url)
    const text = await req.clone().text()
    const body = text ? JSON.parse(text) : undefined
    mock.requests.push({ method: req.method, path: url.pathname, body })
    const p = url.pathname
    if (p === '/api/v1/notifications/events') return json(EVENTS)
    if (p === '/api/v1/notifications/channels') return json([{ channel: 'EMAIL', isConfigured: true }, { channel: 'SMS', isConfigured: false }, { channel: 'APP', isConfigured: true }, { channel: 'PUSH', isConfigured: false }])
    if (req.method === 'PATCH' && p.startsWith('/api/v1/notifications/rules/')) {
      if (mock.patchStatus === 400)
        return new Response(JSON.stringify({ title: 'Uno o más datos no son válidos.', status: 400, errors: { channels: ['"Un solo correo para todos" solo vale para el canal correo.'] } }), {
          status: 400,
          headers: { 'Content-Type': 'application/problem+json' },
        })
      return json({ ...RULE, ...(body as object) })
    }
    return json([])
  }
  return { ...actual, api: actual.createApiClient({ baseUrl: 'http://api.test', fetch }) }
})

function json(body: unknown) {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
}

const EVENTS = [
  {
    code: 'SALES_ORDER_TO_DISPATCH', moduleKey: 'SALES_ORDERS', category: 'SALES', name: 'Orden de venta por despachar (almacén)', nameEn: 'Sales order to dispatch (warehouse)', isOptional: true,
    variables: [{ name: 'orderNumber', label: 'Número de orden', labelEn: 'Order number', sample: 'OV-00012' }, { name: 'zone', label: 'Zona', labelEn: 'Zone', sample: 'PONCE · Ponce' }],
    defaultSubject: 'Orden {orderNumber} por despachar', defaultSubjectEn: 'Order {orderNumber} to dispatch', defaultBody: '{orderNumber} · {zone}', defaultBodyEn: '{orderNumber} · {zone}',
    contextRecipients: [{ key: 'WAREHOUSE_STAFF', label: 'Personal del almacén (quienes pueden recolectar)', labelEn: 'Warehouse staff', isDefault: true, audience: 'STAFF' }],
  },
  { code: 'TEST', moduleKey: null, category: 'OTHER', name: 'Aviso de prueba', nameEn: 'Test notification', isOptional: true, variables: [], defaultSubject: 'Prueba', defaultSubjectEn: 'Test', defaultBody: 'x', defaultBodyEn: 'x' },
]
const ch = (channel: string, on: boolean, single = false) => ({ channel, isEnabled: on, subjectEs: 'Orden {orderNumber} por despachar', subjectEn: 'Order', bodyEs: 'b', bodyEn: 'b', isConfigured: channel === 'EMAIL' || channel === 'APP', singleMessage: single })
const RULE: NotificationRuleDto = {
  publicId: 'r9',
  eventCode: 'SALES_ORDER_TO_DISPATCH',
  name: 'Almacén: orden nueva (correo al grupo)',
  isActive: false,
  rowVersion: 'AAA=',
  channels: [ch('EMAIL', true, true), ch('SMS', false), ch('APP', false), ch('PUSH', false)],
  recipients: [{ kind: 'EMAIL', roleId: null, userId: null, value: 'almacen@x.com', label: 'almacen@x.com' }],
}

function wrap(rule: NotificationRuleDto | null) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <AccessProvider permissions={['notifications.manage']} modules={['SYSTEM']}>
        <RuleModal rule={rule} onClose={() => {}} />
      </AccessProvider>
    </QueryClientProvider>,
  )
}

beforeAll(() => setLang('es'))
beforeEach(() => {
  mock.requests = []
  mock.patchStatus = 200
})

describe('ruleForm · un solo correo para todos', () => {
  it('nace apagado, se lee de la regla guardada y viaja en cada canal', () => {
    expect(defaultChannels(undefined).every((c) => c.singleMessage === false)).toBe(true)
    const form = formOfRule(RULE)
    expect(form.channels.find((c) => c.channel === 'EMAIL')!.singleMessage).toBe(true)
    expect(form.channels.find((c) => c.channel === 'APP')!.singleMessage).toBe(false)
    const req = buildRequest(form, RULE)
    expect(req.channels?.find((c) => c.channel === 'EMAIL')?.singleMessage).toBe(true)
    expect(req.channels?.find((c) => c.channel === 'SMS')?.singleMessage).toBe(false)
  })

  it('el mensaje del servidor: los errores por campo antes que el título', () => {
    expect(serverErrorText({ title: 'Uno o más datos no son válidos.', errors: { channels: ['"Un solo correo para todos" solo vale para el canal correo.'] } })).toBe('"Un solo correo para todos" solo vale para el canal correo.')
    expect(serverErrorText({ title: 'Ya existe una regla con ese nombre.', errors: {} })).toBe('Ya existe una regla con ese nombre.')
  })
})

describe('RuleModal · Lote 264', () => {
  it('la casilla va SOLO en el canal Correo, marcada como en la regla, y al guardar viaja apagada si se desmarca', async () => {
    const user = userEvent.setup()
    wrap(RULE)
    const box = await screen.findByRole('checkbox', { name: 'Un solo correo para todos los destinatarios' })
    expect(box).toBeChecked()
    expect(box.closest('[data-channel]')).toHaveAttribute('data-channel', 'EMAIL')
    expect(screen.getAllByRole('checkbox', { name: 'Un solo correo para todos los destinatarios' })).toHaveLength(1)
    await user.click(box)
    await user.click(screen.getByRole('button', { name: 'Guardar' }))
    await waitFor(() => expect(mock.requests.some((r) => r.method === 'PATCH')).toBe(true))
    const patch = mock.requests.find((r) => r.method === 'PATCH')!.body as { channels: { channel: string; singleMessage: boolean }[] }
    expect(patch.channels.find((c) => c.channel === 'EMAIL')!.singleMessage).toBe(false)
  })

  it('el 400 del servidor se muestra tal cual', async () => {
    const user = userEvent.setup()
    mock.patchStatus = 400
    wrap(RULE)
    await screen.findByRole('checkbox', { name: 'Un solo correo para todos los destinatarios' })
    await user.click(screen.getByRole('button', { name: 'Guardar' }))
    expect(await screen.findByText('"Un solo correo para todos" solo vale para el canal correo.')).toBeInTheDocument()
  })

  it('«Nueva regla»: el aviso al almacén está en el catálogo de eventos (Ventas) y prellena «Personal del almacén»', async () => {
    const user = userEvent.setup()
    wrap(null)
    const select = await screen.findByLabelText('Evento')
    const option = within(select).getByRole('option', { name: 'Orden de venta por despachar (almacén)' })
    expect(option.closest('optgroup')).toHaveAttribute('label', 'Ventas')
    await user.selectOptions(select, 'SALES_ORDER_TO_DISPATCH')
    expect(await screen.findByText('Personal del almacén (quienes pueden recolectar)')).toBeInTheDocument()
  })
})
