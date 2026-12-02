// Lote 251 — Ajustes → Numeración sobre un fetch simulado: agrupa por módulo, ejemplo en vivo con la vista previa del servidor (sin guardar), el error
// del comodín y del reinicio junto a su control, la sugerencia del reinicio, guardar (PUT con el patrón sin espacios), el 400 del servidor bajo el
// campo, subir el siguiente número solo hacia arriba, «Restablecer» con confirmación, {client} = por cliente y solo lectura sin admin.tenant.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setLang } from '../../../kernel/i18n/i18n'
import { NumberingTab } from './NumberingTab'

type Req = { method: string; path: string; body: unknown }
type Doc = Record<string, unknown>

const mock = vi.hoisted(() => ({
  requests: [] as Req[],
  docs: [] as Record<string, unknown>[],
  saveFail: null as null | { status: number; title: string; field?: string },
}))

vi.mock('../../../kernel/api/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../kernel/api/client')>()
  const fetch = async (req: Request) => {
    const url = new URL(req.url)
    const p = url.pathname
    let body: unknown = null
    try {
      body = req.method === 'GET' ? null : await req.clone().json()
    } catch {
      body = null
    }
    mock.requests.push({ method: req.method, path: p, body })
    if (p === '/api/v1/tenant/numbering' && req.method === 'GET') return json(mock.docs)
    if (p === '/api/v1/tenant/numbering/preview') {
      const b = body as { kind: string; pattern: string; resetPeriod: string }
      if (b.pattern.includes('{aaaa}'))
        return json({ kind: b.kind, pattern: b.pattern, resetPeriod: b.resetPeriod, isValid: false, errorField: 'pattern', error: 'El comodín {aaaa} no existe. Use {yyyy}, {yy}, {MM}, {dd}, {HH}, {mm}, {ss}, {client} o {consignee}.', example: null, suggestedResetPeriod: 'NEVER' })
      const hasYear = b.pattern.includes('{yyyy}')
      if (b.resetPeriod === 'YEAR' && !hasYear)
        return json({ kind: b.kind, pattern: b.pattern, resetPeriod: b.resetPeriod, isValid: false, errorField: 'resetPeriod', error: 'Para reiniciar cada año el patrón debe llevar {yyyy} o {yy}.', example: 'OC-00023', suggestedResetPeriod: 'NEVER' })
      return json({ kind: b.kind, pattern: b.pattern, resetPeriod: b.resetPeriod, isValid: true, example: b.pattern.replace('{yyyy}', '2026').replace('#####', '00023'), suggestedResetPeriod: hasYear ? 'YEAR' : 'NEVER', usesSampleCodes: false })
    }
    const m = /^\/api\/v1\/tenant\/numbering\/([A-Z]+)(\/next-number|\/reset)?$/.exec(p)
    if (m) {
      const kind = m[1]
      const cur = mock.docs.find((d) => d.kind === kind) as Doc
      if (mock.saveFail) {
        const f = mock.saveFail
        return problem(f.status, { title: f.title, code: f.status === 409 ? 'conflict' : 'validation', errors: f.field ? { [f.field]: [f.title] } : undefined })
      }
      let next: Doc
      if (m[2] === '/next-number') next = { ...cur, nextValue: (body as { nextValue: number }).nextValue }
      else if (m[2] === '/reset') next = { ...cur, pattern: cur.defaultPattern, resetPeriod: cur.defaultResetPeriod, isFactory: true }
      else next = { ...cur, ...(body as object), isFactory: false, example: 'nuevo' }
      mock.docs = mock.docs.map((d) => (d.kind === kind ? next : d))
      return json(next)
    }
    return problem(404, { title: 'no encontrado' })
  }
  return { ...actual, api: actual.createApiClient({ baseUrl: 'http://api.test', fetch }) }
})

function json(body: unknown) {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
}
function problem(status: number, body: object) {
  return new Response(JSON.stringify({ status, ...body }), { status, headers: { 'Content-Type': 'application/problem+json' } })
}

const DOCS: Doc[] = [
  { kind: 'PURCHASE', name: 'Orden de compra', group: 'PURCHASING', pattern: 'PO-#####', resetPeriod: 'NEVER', isFactory: true, defaultPattern: 'PO-#####', defaultResetPeriod: 'NEVER', acceptsClient: false, acceptsConsignee: false, nextValue: 23, example: 'PO-00023' },
  { kind: 'ASN', name: 'Aviso de llegada', group: 'PURCHASING', pattern: 'LLE-{client}-#####', resetPeriod: 'NEVER', isFactory: false, defaultPattern: 'LLE-#####', defaultResetPeriod: 'NEVER', acceptsClient: true, acceptsConsignee: false, nextValue: 1, example: 'LLE-00001' },
  { kind: 'ORDER', name: 'Número de envío', group: 'TRANSPORT', pattern: 'ORD-#####', resetPeriod: 'NEVER', isFactory: true, defaultPattern: 'ORD-#####', defaultResetPeriod: 'NEVER', acceptsClient: false, acceptsConsignee: true, nextValue: 1, example: 'ORD-00001', perClient: true },
  { kind: 'RECEIPT', name: 'Recibo', group: 'WAREHOUSE', pattern: 'RX-#####', resetPeriod: 'NEVER', isFactory: false, defaultPattern: 'REC-#####', defaultResetPeriod: 'NEVER', acceptsClient: false, acceptsConsignee: false, nextValue: 7, example: 'RX-00007' },
]

function wrap(canEdit = true) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <NumberingTab canEdit={canEdit} />
    </QueryClientProvider>,
  )
}

const writes = () => mock.requests.filter((r) => r.method !== 'GET' && !r.path.endsWith('/preview'))
const previews = () => mock.requests.filter((r) => r.path.endsWith('/preview'))

beforeAll(() => setLang('es'))
beforeEach(() => {
  mock.requests = []
  mock.docs = DOCS.map((d) => ({ ...d }))
  mock.saveFail = null
})

describe('Ajustes → Numeración', () => {
  it('agrupa por módulo con el aviso fijo, la ayuda de comodines y el patrón de fábrica', async () => {
    wrap()
    expect(screen.getByText('Los documentos ya creados conservan su número; el cambio vale para los nuevos.')).toBeInTheDocument()
    expect(await screen.findByRole('table', { name: 'Numeración: Compras' })).toBeInTheDocument()
    expect(screen.getByRole('table', { name: 'Numeración: Almacén' })).toBeInTheDocument()
    const help = screen.getByRole('list', { name: 'Comodines del patrón' })
    expect(within(help).getByText('{yyyy}')).toBeInTheDocument()
    expect(within(help).getByText('{consignee}')).toBeInTheDocument()
    expect(screen.getByLabelText('Patrón de «Orden de compra»')).toHaveValue('PO-#####')
    expect(screen.getByText('PO-00023')).toBeInTheDocument()
    expect(screen.getByText(/De fábrica: REC-#####/)).toBeInTheDocument()
    // el documento con {client} y el documento por cliente (número de envío): la cuenta es de cada cliente, sin «Siguiente número» que editar
    expect(screen.getAllByText('Por cliente')).toHaveLength(2)
    expect(screen.getByRole('table', { name: 'Numeración: Transporte' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Siguiente número de «Número de envío»')).toBeNull()
    expect(screen.queryByLabelText('Siguiente número de «Aviso de llegada»')).toBeNull()
    expect(screen.getByLabelText('Siguiente número de «Orden de compra»')).toHaveValue('23')
    // solo los personalizados ofrecen «Restablecer»
    expect(screen.queryByTestId('numb-restore-PURCHASE')).toBeNull()
    expect(screen.getByTestId('numb-restore-RECEIPT')).toBeInTheDocument()
  })

  it('ejemplo en vivo sin guardar, sugerencia del reinicio y guardar el patrón', async () => {
    const user = userEvent.setup()
    wrap()
    const input = await screen.findByLabelText('Patrón de «Orden de compra»')
    await user.clear(input)
    await user.type(input, ' OC-{{yyyy}-##### ')
    await waitFor(() => expect(screen.getByTestId('numb-example-PURCHASE')).toHaveTextContent('OC-2026-00023'))
    expect(writes()).toHaveLength(0)
    expect(previews().at(-1)?.body).toEqual({ kind: 'PURCHASE', pattern: ' OC-{yyyy}-##### ', resetPeriod: 'NEVER' })
    // sugiere «Cada año» por el {yyyy}
    await user.click(await screen.findByRole('button', { name: 'Usar «Cada año»' }))
    expect(screen.getByLabelText('Reiniciar el consecutivo de «Orden de compra»')).toHaveValue('YEAR')
    await user.click(screen.getByTestId('numb-save-PURCHASE'))
    await waitFor(() => expect(writes()).toHaveLength(1))
    expect(writes()[0]).toEqual({ method: 'PUT', path: '/api/v1/tenant/numbering/PURCHASE', body: { pattern: 'OC-{yyyy}-#####', resetPeriod: 'YEAR' } })
    await waitFor(() => expect(screen.queryByTestId('numb-save-PURCHASE')).toBeNull())
    expect(screen.getByLabelText('Patrón de «Orden de compra»')).toHaveValue('OC-{yyyy}-#####')
  })

  it('el comodín desconocido y el reinicio sin fecha se explican junto a su control', async () => {
    const user = userEvent.setup()
    wrap()
    const input = await screen.findByLabelText('Patrón de «Orden de compra»')
    await user.clear(input)
    await user.type(input, 'PO-{{aaaa}-#####')
    expect(await screen.findByText(/El comodín \{aaaa\} no existe/)).toBeInTheDocument()
    expect(input).toHaveAttribute('aria-invalid', 'true')
    await user.clear(input)
    await user.type(input, 'OC-#####')
    await user.selectOptions(screen.getByLabelText('Reiniciar el consecutivo de «Orden de compra»'), 'YEAR')
    expect(await screen.findByText('Para reiniciar cada año el patrón debe llevar {yyyy} o {yy}.')).toBeInTheDocument()
    // «Descartar» vuelve a lo guardado
    await user.click(screen.getByRole('button', { name: 'Descartar' }))
    expect(screen.getByLabelText('Patrón de «Orden de compra»')).toHaveValue('PO-#####')
  })

  it('el 400 del servidor al guardar sale bajo el campo', async () => {
    const user = userEvent.setup()
    mock.saveFail = { status: 400, title: 'El documento «Orden de compra» no tiene cliente; no puede llevar {client}.', field: 'pattern' }
    wrap()
    const input = await screen.findByLabelText('Patrón de «Orden de compra»')
    await user.clear(input)
    await user.type(input, 'PO-{{client}-#####')
    await user.click(screen.getByTestId('numb-save-PURCHASE'))
    expect(await screen.findByText('El documento «Orden de compra» no tiene cliente; no puede llevar {client}.')).toBeInTheDocument()
  })

  it('el siguiente número solo sube', async () => {
    const user = userEvent.setup()
    wrap()
    const next = await screen.findByLabelText('Siguiente número de «Orden de compra»')
    expect(next).toHaveValue('23')
    await user.clear(next)
    await user.type(next, '20')
    expect(screen.getByText('No puede ser menor que el siguiente actual (23).')).toBeInTheDocument()
    expect(screen.queryByTestId('numb-raise-PURCHASE')).toBeNull()
    await user.clear(next)
    await user.type(next, '40')
    await user.click(screen.getByTestId('numb-raise-PURCHASE'))
    await waitFor(() => expect(writes()).toEqual([{ method: 'PUT', path: '/api/v1/tenant/numbering/PURCHASE/next-number', body: { nextValue: 40 } }]))
    await waitFor(() => expect(screen.getByLabelText('Siguiente número de «Orden de compra»')).toHaveValue('40'))
  })

  it('«Restablecer» pide confirmación y vuelve a la fábrica', async () => {
    const user = userEvent.setup()
    wrap()
    await user.click(await screen.findByTestId('numb-restore-RECEIPT'))
    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('Vuelve al patrón de fábrica REC-##### y a reiniciar «Nunca».')
    await user.click(within(dialog).getByRole('button', { name: 'Restablecer' }))
    await waitFor(() => expect(writes()).toEqual([{ method: 'POST', path: '/api/v1/tenant/numbering/RECEIPT/reset', body: null }]))
    await waitFor(() => expect(screen.getByLabelText('Patrón de «Recibo»')).toHaveValue('REC-#####'))
  })

  it('sin admin.tenant es de solo lectura: controles deshabilitados, sin acciones ni vista previa', async () => {
    wrap(false)
    expect(await screen.findByLabelText('Patrón de «Orden de compra»')).toBeDisabled()
    expect(screen.getByLabelText('Reiniciar el consecutivo de «Orden de compra»')).toBeDisabled()
    expect(screen.queryByLabelText('Siguiente número de «Orden de compra»')).toBeNull()
    expect(screen.queryByTestId('numb-restore-RECEIPT')).toBeNull()
    expect(screen.queryByRole('columnheader', { name: 'Acciones' })).toBeNull()
    expect(previews()).toHaveLength(0)
  })
})
