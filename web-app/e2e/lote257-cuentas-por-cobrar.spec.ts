// Lote 257 — Cuentas por cobrar y morosidad contra el API REAL de pruebas (SIN correo: Brevo__ApiKey vacía, Auth__Onboarding__Enabled=false; nunca el API del
// dueño). La preparación va por el API: enciende SALES_ORDERS y BILLING, crea un producto con existencia en ALM-01, tres clientes inventados (Alfa, Beta, Gama) con
// ruta, representante y cadena, sus facturas de venta (orden → despacho → corrida de facturación revisada y aprobada) y un reporte «Facturas abiertas» de QuickBooks
// SINTÉTICO (nombres inventados, números 2025-9xxx; nunca datos reales) que se confirma por el API; pone a Alfa en «Bloquear» y a Beta en «Avisar».
// Con E2E_SQL_DB (y E2E_SQL_USER/E2E_SQL_PASSWORD si la base no usa la sesión de Windows) una cuarta factura se marca «en QuickBooks» antes del corte por SQL y queda
// «por confirmar» (sin la variable ese paso se salta: el API no deja fechar la marca hacia atrás).
// La foto de cobros es UNA por compañía: escritorio y móvil comparten la misma preparación (la hace el primero que llega; el otro la espera) y solo el escritorio
// confirma desde la pantalla (el mismo archivo reemplaza su propio lote: la foto no cambia); el móvil solo simula.
// Recorre: la pestaña «Morosidad» (Cobros al …, tarjetas, antigüedad, clientes), filtros y agrupaciones, el detalle de un cliente, las pendientes con «Enlazar a un
// cliente», «Exportar a Excel» (se descarga y trae sus hojas), importar (simulación, casillas «cobrada», confirmación, lotes), la ficha del cliente («Cuentas por
// cobrar» y «Bloqueo por vencido»), Ajustes → Operación (los deja como estaban), el aviso en la ventana de la orden (WARN) y el asistente de la orden con el aviso, el
// bloqueo (422) y «Autorizar y solicitar» (orders.overdue_override del administrador); escritorio y móvil (360 px, sin scroll horizontal), claro/oscuro y es/en.
// Capturas: docs/manual/frontend/img/l257-web-*.png (escritorio) y l257-web-movil-*.png (móvil).
// Correr: API_URL=http://localhost:5000 npx playwright test lote257-cuentas-por-cobrar --project escritorio --project movil --trace off
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as XLSX from 'xlsx'
import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test'
import { ADMIN, API_URL, IMG_DIR, LETTERS, apiHeaders, login, ok, tenantDay } from './staffHelpers'
import { releaseTurn, takeTurn } from './turnHelpers'

test.use({ locale: 'es-PR' })
test.setTimeout(600_000)
test.describe.configure({ mode: 'serial' })

const SA = `${API_URL}/api/v1/sales-analysis`
const PLATFORM = { email: process.env.TEIKEM_PLATFORM_EMAIL ?? 'teikem+support@cerevelo.com', password: process.env.TEIKEM_PLATFORM_PASSWORD ?? ADMIN.password }
const SQL_DB = process.env.E2E_SQL_DB
/** Una sola preparación por corrida: los trabajadores de Playwright son hijos del mismo proceso (process.ppid). */
const SHARED = join(tmpdir(), `teikem-l257-${process.ppid}`)

interface Seed {
  sfx: string
  alfa: { publicId: string; name: string }
  beta: { publicId: string; name: string }
  gama: { publicId: string; name: string; id: number }
  route: string
  chain: string
  invAlfa: string
  invGama: string
  invToConfirm: string | null
  unmatched: string
  csvName: string
  csv: string
}
let seed: Seed

// ------------------------------------------------------------------ preparación (API)

async function platformToken(request: APIRequestContext, tenantId: number): Promise<string> {
  const l = await ok<{ tokens: { accessToken: string } }>(request.post(`${API_URL}/api/v1/auth/login`, { data: { email: PLATFORM.email, password: PLATFORM.password, tenantId } }), 'login de la plataforma')
  const re = await ok<{ accessToken: string }>(request.post(`${API_URL}/api/v1/auth/reauth`, { headers: { Authorization: `Bearer ${l.tokens.accessToken}` }, data: { password: PLATFORM.password } }), 'reautenticación de la plataforma')
  return re.accessToken
}

const mdy = (iso: string) => `${iso.slice(5, 7)}/${iso.slice(8, 10)}/${iso.slice(0, 4)}`
const money2 = (n: number) => n.toFixed(2)

function sql(query: string) {
  const args = ['-S', process.env.E2E_SQL_SERVER ?? 'localhost,1433', '-C', '-I', '-b', '-d', SQL_DB!, '-Q', query]
  if (process.env.E2E_SQL_USER) args.push('-U', process.env.E2E_SQL_USER, '-P', process.env.E2E_SQL_PASSWORD ?? '')
  else args.push('-E')
  execFileSync(process.env.E2E_SQLCMD ?? 'sqlcmd', args)
}

async function importReport(request: APIRequestContext, headers: Record<string, string>, name: string, csv: string) {
  const imp = await ok<{ dryRun: boolean; counts: { matched: number; toConfirm: number } }>(
    request.post(`${API_URL}/api/v1/receivables/import`, { headers, multipart: { file: { name, mimeType: 'text/csv', buffer: Buffer.from(csv, 'latin1') }, dryRun: 'false' } }),
    'confirmar el reporte',
  )
  expect(imp.dryRun).toBe(false)
  return imp
}

async function createSeed(request: APIRequestContext): Promise<Seed> {
  const base = await apiHeaders(request)
  // aprobar la corrida de facturación exige verificación reciente (AAL2)
  const aal2 = await ok<{ accessToken: string }>(request.post(`${API_URL}/api/v1/auth/reauth`, { headers: base, data: { password: ADMIN.password } }), 'reautenticación')
  const headers = { Authorization: `Bearer ${aal2.accessToken}` }
  const sfx = `C${LETTERS}`
  const me = await ok<{ tenantId: number }>(request.get(`${API_URL}/api/v1/me`, { headers }), 'me')
  const ptok = await platformToken(request, me.tenantId)
  for (const key of ['SALES_ORDERS', 'BILLING'])
    await ok(request.put(`${API_URL}/api/v1/modules/${key}`, { headers: { Authorization: `Bearer ${ptok}` }, data: { isEnabled: true } }), `encender ${key}`)

  // producto con existencia en el almacén principal (posición propia)
  const whs = await ok<{ publicId: string; code: string }[]>(request.get(`${API_URL}/api/v1/warehouses`, { headers }), 'almacenes')
  const wh = whs.find((w) => w.code === 'ALM-01') ?? whs[0]
  const zone = await ok<{ id: number }>(request.post(`${API_URL}/api/v1/warehouses/${wh.publicId}/zones`, { headers, data: { code: `Z${sfx}`.slice(0, 10), name: `Cobros ${sfx}`, zoneType: 'PICKING' } }), 'zona')
  const bin = await ok<{ id: number }>(request.post(`${API_URL}/api/v1/warehouses/${wh.publicId}/bins`, { headers, data: { zoneId: zone.id, code: `CX-${sfx}` } }), 'posición')
  const prod = await ok<{ product: { publicId: string } }>(request.post(`${API_URL}/api/v1/products`, { headers, data: { sku: `L257${sfx}`, name: `Tiras de prueba ${sfx}`, brand: 'COBROS257', purchaseCost: 4, salePrice: 12.5 } }), 'producto')
  await ok(request.post(`${API_URL}/api/v1/inventory/adjustments`, { headers, data: { productPublicId: prod.product.publicId, warehousePublicId: wh.publicId, binId: bin.id, quantity: 400, reason: 'FOUND', notes: 'recorrido L257' } }), 'existencia')

  // clientes inventados, ruta, representante y cadena
  const mk = async (name: string) => ok<{ id: number; publicId: string }>(request.post(`${API_URL}/api/v1/clients`, { headers, data: { name, paymentTerm: 'NET30', contract: { startDate: '2026-01-01' } } }), `cliente ${name}`)
  const names = { alfa: `Farmacia Alfa Cobro ${sfx}`, beta: `Colmado Beta Cobro ${sfx}`, gama: `Botica Gama Cobro ${sfx}`, delta: `Tienda Delta Cobro ${sfx}` }
  const alfa = await mk(names.alfa)
  const beta = await mk(names.beta)
  const gama = await mk(names.gama)
  const delta = SQL_DB ? await mk(names.delta) : null
  const route = `Ruta Cobros ${sfx}`
  const routeId = (await ok<{ id: number }>(request.post(`${SA}/routes`, { headers, data: { name: route } }), 'ruta')).id
  // el representante siempre es un usuario de Teikem: una vendedora con su rol
  const role = `Cobros L257 ${sfx}`
  await ok(request.post(`${API_URL}/api/v1/roles`, { headers, data: { name: role, permissions: ['sales.view', 'sales.create', 'clients.read'] } }), 'rol de la vendedora')
  const seller = await ok<{ user: { id: number } }>(request.post(`${API_URL}/api/v1/users`, { headers, data: { email: `cobros.${sfx.toLowerCase()}@teikem.local`, fullName: `Vendedora Cobros ${sfx}`, password: ADMIN.password, roles: [role] } }), 'vendedora')
  const rep = await ok<{ id: number }>(request.post(`${SA}/reps`, { headers, data: { name: `Rep Cobros ${sfx}`, routeId, userId: seller.user.id } }), 'representante')
  await ok(request.post(`${SA}/clients/assign-rep`, { headers, data: { clientIds: [alfa.id, beta.id], repId: rep.id } }), 'asignar al representante')
  for (const c of [alfa, beta]) await ok(request.put(`${SA}/clients/${c.id}/sales`, { headers, data: { routeId } }), 'ruta del cliente')
  const chain = `Farmacias Cobro ${sfx}`
  const ch = await ok<{ publicId: string }>(request.post(`${API_URL}/api/v1/client-chains`, { headers, data: { name: chain } }), 'cadena')
  await ok(request.post(`${API_URL}/api/v1/client-chains/${ch.publicId}/clients`, { headers, data: { clientPublicIds: [alfa.publicId, gama.publicId] } }), 'clientes de la cadena')

  // facturas de venta de Teikem: orden → despacho → corrida revisada y aprobada (solo las emitidas se concilian)
  const invoice = async (clientPublicId: string, qty: number) => {
    const o = await ok<{ publicId: string }>(request.post(`${API_URL}/api/v1/sales-orders`, { headers, data: { warehousePublicId: wh.publicId, clientPublicId, lines: [{ productPublicId: prod.product.publicId, quantity: qty }] } }), 'orden')
    await ok(request.post(`${API_URL}/api/v1/sales-orders/${o.publicId}/request`, { headers, data: {} }), 'solicitar')
    const d = await ok<{ lines: { id: number; qtyReserved: number }[] }>(request.get(`${API_URL}/api/v1/sales-orders/${o.publicId}`, { headers }), 'orden')
    await ok(request.post(`${API_URL}/api/v1/sales-orders/${o.publicId}/dispatch`, { headers, data: { lines: d.lines.map((l) => ({ lineId: l.id, quantity: l.qtyReserved })) } }), 'despacho')
    const run = await ok<{ id: number }>(request.post(`${API_URL}/api/v1/billing/runs`, { headers, data: { clientPublicId, periodStart: tenantDay(-2), periodEnd: tenantDay(2), includeProducts: true, includeFreight: false } }), 'corrida')
    await ok(request.post(`${API_URL}/api/v1/billing/runs/${run.id}/review`, { headers, data: {} }), 'revisar')
    const appr = await ok<{ invoices: { publicId: string; number: string }[] }>(request.post(`${API_URL}/api/v1/billing/runs/${run.id}/approve`, { headers, data: {} }), 'aprobar')
    const inv = await ok<{ number: string; total: number; issueDate: string; dueDate: string }>(request.get(`${API_URL}/api/v1/billing/invoices/${appr.invoices[0].publicId}`, { headers }), 'factura')
    return inv
  }
  const invA = await invoice(alfa.publicId, 10)
  const invG = await invoice(gama.publicId, 4)
  const invD = delta ? await invoice(delta.publicId, 2) : null
  if (invD) sql(`UPDATE dbo.Invoice SET QuickBooksAt = DATEADD(day, -3, SYSUTCDATETIME()) WHERE InvoiceNumber = N'${invD.number}'`)

  // el reporte «Facturas abiertas» SINTÉTICO (mismo formato que el de QuickBooks Desktop; nombres inventados)
  const today = tenantDay(0)
  const up = (s: string) => s.toUpperCase()
  const n3 = sfx.slice(-3)
  const unmatched = `DROGUERIA INVENTADA ${sfx}`
  const partial = Math.round(invA.total * 0.6 * 100) / 100
  const groups: { name: string; rows: string[]; total: number }[] = [
    {
      name: up(names.alfa),
      rows: [
        `,"Invoice","${mdy(invA.issueDate)}","${invA.number}","PO-257","${up(names.alfa)}","Net 30","${mdy(invA.dueDate)}",,,${money2(partial)}`,
        `,"Invoice","${mdy(tenantDay(-120))}","2025-9${n3}1",,"${up(names.alfa)}","Net 30","${mdy(tenantDay(-90))}",,"90",300.00`,
        `,"Invoice","${mdy(tenantDay(-45))}","2025-9${n3}2",,"${up(names.alfa)}","Net 30","${mdy(tenantDay(-15))}",,"15",45.00`,
        `,"Invoice","${mdy(tenantDay(-10))}","2025-9${n3}3",,"${up(names.alfa)}","Net 30","${mdy(tenantDay(20))}",,,80.00`,
      ],
      total: partial + 300 + 45 + 80,
    },
    {
      name: up(names.beta),
      rows: [
        `,"Invoice","${mdy(tenantDay(-60))}","2025-9${n3}4",,"${up(names.beta)}","CHEQUE","${mdy(tenantDay(-60))}",,"60",150.00`,
        `,"Credit Memo","${mdy(tenantDay(-10))}","2025-9${n3}5",,"${up(names.beta)}",,"${mdy(tenantDay(-10))}",,,-20.00`,
      ],
      total: 130,
    },
    {
      name: up(names.gama),
      // la factura de Gama con otro vencimiento en QuickBooks: «vence distinto» (prevalece el de Teikem)
      rows: [`,"Invoice","${mdy(invG.issueDate)}","${invG.number}",,"${up(names.gama)}","Net 30","${mdy(tenantDay(20))}",,,${money2(invG.total)}`],
      total: invG.total,
    },
    {
      name: unmatched,
      rows: [
        `,"Invoice","${mdy(tenantDay(-100))}","2025-9${n3}6",,"${unmatched}","Net 45","${mdy(tenantDay(-55))}",,"55",75.50`,
        `,"General Journal","${mdy(tenantDay(-30))}","GL",,"${unmatched}",,,,,-10.00`,
      ],
      total: 65.5,
    },
  ]
  let csv = ',"Type","Date","Num","P. O. #","Name","Terms","Due Date","Class","Aging","Open Balance"\r\n'
  let grand = 0
  for (const g of groups) {
    csv += `"${g.name}",,,,,,,,,,\r\n${g.rows.join('\r\n')}\r\n"Total ${g.name}",,,,,,,,,,${money2(g.total)}\r\n`
    grand += g.total
  }
  csv += `"TOTAL",,,,,,,,,,${money2(grand)}\r\n`
  const csvName = `Open Invoices L257 ${sfx}.csv`
  expect(today).toBe(tenantDay(0))
  const imp = await importReport(request, headers, csvName, csv)
  expect(imp.counts.matched).toBe(2)
  await ok(request.patch(`${API_URL}/api/v1/clients/${alfa.publicId}/profile`, { headers, data: { overdueGuard: 'BLOCK' } }), 'Alfa en Bloquear')
  await ok(request.patch(`${API_URL}/api/v1/clients/${beta.publicId}/profile`, { headers, data: { overdueGuard: 'WARN' } }), 'Beta en Avisar')

  return {
    sfx,
    alfa: { publicId: alfa.publicId, name: names.alfa },
    beta: { publicId: beta.publicId, name: names.beta },
    gama: { publicId: gama.publicId, name: names.gama, id: gama.id },
    route,
    chain,
    invAlfa: invA.number,
    invGama: invG.number,
    invToConfirm: invD?.number ?? null,
    unmatched,
    csvName,
    csv,
  }
}

/** La preparación la hace el primer trabajador que llega (mkdir es atómico); los demás esperan su resultado. */
async function sharedSeed(request: APIRequestContext): Promise<Seed> {
  const file = join(SHARED, 'seed.json')
  const failed = join(SHARED, 'error.txt')
  let mine = false
  try {
    mkdirSync(SHARED)
    mine = true
  } catch {
    mine = false
  }
  if (mine) {
    try {
      const s = await createSeed(request)
      writeFileSync(file, JSON.stringify(s))
      return s
    } catch (e) {
      writeFileSync(failed, String(e))
      throw e
    }
  }
  for (let i = 0; i < 600; i++) {
    if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8')) as Seed
    if (existsSync(failed)) throw new Error(`la preparación compartida falló: ${readFileSync(failed, 'utf8')}`)
    await new Promise((r) => setTimeout(r, 1000))
  }
  throw new Error('la preparación compartida no terminó en 10 minutos')
}

test.beforeAll(async ({ request }, info) => {
  // la foto de cobros es de toda la compañía y el recorrido del Lote 258 confirma otra: se turnan
  info.setTimeout(1_800_000)
  await takeTurn('cuentas-por-cobrar')
  const shared = await sharedSeed(request)
  // cada tamaño confirma su propio reporte como la foto vigente: el del Lote 258 pudo reemplazarla entre los dos, y el escritorio enlaza a Gama el nombre sin emparejar
  // (el enlace se recuerda para los reportes siguientes), así que ese nombre también es propio de cada tamaño
  const mark = info.project.name.startsWith('movil') ? 'M' : 'E'
  const unmatched = `${shared.unmatched} ${mark}`
  seed = { ...shared, unmatched, csv: shared.csv.replaceAll(shared.unmatched, unmatched), csvName: shared.csvName.replace('.csv', ` ${mark}.csv`) }
  await importReport(request, await apiHeaders(request), seed.csvName, seed.csv)
})

test.afterAll(() => releaseTurn('cuentas-por-cobrar'))

// ------------------------------------------------------------------ ayudas de pantalla

async function setLook(page: Page, lang: 'es' | 'en', theme: 'light' | 'dark') {
  await page.evaluate(
    ([l, th]) => {
      localStorage.setItem('teikem.lang', l)
      localStorage.setItem('teikem.theme', th)
    },
    [lang, theme] as const,
  )
}

/**
 * Nada se sale del ancho de la ventana. Los contenedores con desplazamiento propio (.sa-scroll, .seg) se miden ellos mismos, no su contenido. `scope` limita la
 * revisión a una parte de la pantalla (Ajustes → Operación tiene paneles de otros lotes).
 */
async function expectNoHorizontalScroll(page: Page, scope = '.stage *, .bar *') {
  const { scrollWidth, innerWidth, offenders } = await page.evaluate((sel) => {
    const vw = document.documentElement.clientWidth
    const out: string[] = []
    document.querySelectorAll(sel).forEach((el) => {
      if (el.parentElement?.closest('.seg, svg, .sr-only, .sa-scroll')) return
      const style = getComputedStyle(el)
      if (style.visibility === 'hidden' || style.display === 'none') return
      if (el.matches('.sw input, .sr-only')) return
      const r = el.getBoundingClientRect()
      if (r.width > 0 && (r.right > vw + 1 || r.left < -1)) out.push(`${el.tagName.toLowerCase()}.${String(el.getAttribute('class') ?? '').trim().replace(/\s+/g, '.')} [${Math.round(r.left)}, ${Math.round(r.right)}]`)
    })
    return { scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth, offenders: out.slice(0, 10) }
  }, scope)
  expect(scrollWidth).toBeLessThanOrEqual(innerWidth)
  expect(offenders).toEqual([])
}

/**
 * Captura de un elemento (con la ventana alta para que quepa entero) o de la página completa: el shell desplaza dentro de su panel, así que se mide lo que hace
 * falta y se agranda la ventana a ese alto antes de la foto.
 */
async function snap(page: Page, name: string, opts: { target?: Locator; tall?: number } = {}) {
  mkdirSync(IMG_DIR, { recursive: true })
  await page.waitForLoadState('networkidle')
  await page.mouse.move(0, 0)
  const size = page.viewportSize()!
  if (opts.target) {
    if (opts.tall) await page.setViewportSize({ width: size.width, height: opts.tall })
    await opts.target.scrollIntoViewIfNeeded()
    await opts.target.screenshot({ path: `${IMG_DIR}${name}.png`, animations: 'disabled', caret: 'hide' })
    if (opts.tall) await page.setViewportSize(size)
    return
  }
  await page.evaluate(() => document.querySelectorAll('*').forEach((el) => { if (el.scrollTop > 0) el.scrollTop = 0 }))
  // lo que le falta a la ventana = lo que se desplaza el panel que más se desplaza (el shell recorta con overflow)
  const need = await page.evaluate(() => {
    let extra = 0
    document.querySelectorAll('*').forEach((el) => {
      const oy = getComputedStyle(el).overflowY
      if ((oy === 'auto' || oy === 'scroll') && el.scrollHeight - el.clientHeight > extra && el.clientHeight > 200) extra = el.scrollHeight - el.clientHeight
    })
    return Math.ceil(window.innerHeight + extra + 16)
  })
  await page.setViewportSize({ width: size.width, height: Math.min(Math.max(need, size.height), size.width < 500 ? 3200 : 4000) })
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${IMG_DIR}${name}.png`, fullPage: true, animations: 'disabled', caret: 'hide' })
  await page.setViewportSize(size)
}

const panel = (page: Page, title: string | RegExp) => page.locator('.arx .panel').filter({ has: page.getByRole('heading', { name: title }) })
/** Fila (escritorio) o tarjeta (móvil) de una tabla del kit que contiene el texto. */
const item = (scope: Locator, isMobile: boolean, text: string) => (isMobile ? scope.locator('.dt-card', { hasText: text }) : scope.locator('tr', { hasText: text }))

// ------------------------------------------------------------------ recorrido

test('Morosidad: informe, filtros, agrupaciones, detalle, pendientes con enlace, Excel e importar (simulación y confirmación)', async ({ page, isMobile }) => {
  const tag = isMobile ? 'l257-web-movil' : 'l257-web'
  await login(page)
  await setLook(page, 'es', 'light')
  await page.goto('/analytics/sales?tab=receivables')
  await expect(page.getByRole('tab', { name: 'Morosidad' })).toHaveAttribute('aria-selected', 'true')

  // ---- la foto vigente siempre arriba; tarjetas y clientes (sus filas, con la decisión)
  await expect(page.locator('.arx-snap')).toContainText('Cobros al', { timeout: 30_000 })
  await expect(page.locator('.arx-snap-age')).toHaveText('del día')
  const clients = panel(page, 'Clientes con saldo')
  await expect(item(clients, isMobile, seed.alfa.name)).toHaveCount(1, { timeout: 30_000 })
  await expect(item(clients, isMobile, seed.alfa.name)).toContainText('Bloquea')
  await expect(item(clients, isMobile, seed.alfa.name)).toContainText('90 días')
  await expect(item(clients, isMobile, seed.beta.name)).toContainText('Avisa')
  await expect(item(clients, isMobile, seed.gama.name)).toContainText('Sigue')
  const kpis = page.getByRole('group', { name: 'Totales de la morosidad' })
  await expect(kpis.getByRole('group', { name: 'Clientes con vencido' })).toContainText('2 de 3')
  if (!isMobile) {
    const row = clients.locator('tr', { hasText: seed.alfa.name })
    expect((await row.boundingBox())!.height, 'alto de la fila de un cliente').toBeLessThanOrEqual(90)
  }
  await expectNoHorizontalScroll(page)

  // ---- filtros: ruta (Alfa y Beta), solo vencido con mínimo (solo Alfa), y limpiar
  await page.getByRole('combobox', { name: 'Ruta' }).selectOption({ label: seed.route })
  await expect(item(clients, isMobile, seed.gama.name)).toHaveCount(0)
  await expect(item(clients, isMobile, seed.beta.name)).toHaveCount(1)
  await page.getByRole('switch', { name: 'Solo con vencido' }).check()
  await page.getByLabel('Vencido mínimo').fill('200')
  await expect(item(clients, isMobile, seed.beta.name)).toHaveCount(0)
  await expect(item(clients, isMobile, seed.alfa.name)).toHaveCount(1)
  await page.getByRole('button', { name: 'Limpiar' }).click()
  await expect(item(clients, isMobile, seed.gama.name)).toHaveCount(1)

  // ---- agrupar por ruta (un clic en el grupo filtra esa ruta), por cadena y por representante
  await page.getByRole('combobox', { name: 'Agrupar por' }).selectOption('ROUTE')
  const groups = panel(page, 'Por ruta')
  await expect(item(groups, isMobile, seed.route)).toHaveCount(1)
  await expect(item(groups, isMobile, 'Sin ruta')).toHaveCount(1)
  if (!isMobile) await snap(page, `${tag}-agrupado`, { target: groups })
  await item(groups, isMobile, seed.route).first().click()
  await expect(page.getByRole('combobox', { name: 'Agrupar por' })).toHaveValue('CLIENT')
  await expect(page.getByRole('combobox', { name: 'Ruta' })).not.toHaveValue('')
  await expect(item(clients, isMobile, seed.gama.name)).toHaveCount(0)
  await page.getByRole('button', { name: 'Limpiar' }).click()
  await page.getByRole('combobox', { name: 'Agrupar por' }).selectOption('CHAIN')
  await expect(item(panel(page, 'Por cadena'), isMobile, seed.chain)).toHaveCount(1)
  await page.getByRole('combobox', { name: 'Agrupar por' }).selectOption('REP')
  await expect(item(panel(page, 'Por representante'), isMobile, `Rep Cobros ${seed.sfx}`)).toHaveCount(1)
  await expectNoHorizontalScroll(page)
  await page.getByRole('combobox', { name: 'Agrupar por' }).selectOption('CLIENT')

  // ---- detalle de Alfa (conciliada con abono parcial y externas con días vencida) y de Gama («vence distinto»)
  await item(clients, isMobile, seed.alfa.name).first().click()
  const detail = page.locator('.arx-detail')
  await expect(detail.getByRole('heading', { name: new RegExp(seed.alfa.name) })).toBeVisible({ timeout: 30_000 })
  await expect(item(detail, isMobile, seed.invAlfa)).toContainText('Conciliada')
  await expect(item(detail, isMobile, '300.00')).toContainText('Externa')
  await expect(item(detail, isMobile, '300.00')).toContainText('90 días')
  await expect(detail).toContainText('la factura más vieja lleva 90 días')
  await expectNoHorizontalScroll(page)
  await snap(page, `${tag}-detalle`, { target: detail, tall: 2400 })
  await detail.getByRole('button', { name: 'Cerrar el detalle' }).click()
  await item(clients, isMobile, seed.gama.name).first().click()
  await expect(item(detail, isMobile, seed.invGama)).toContainText('vence distinto', { timeout: 30_000 })
  await detail.getByRole('button', { name: 'Cerrar el detalle' }).click()

  // ---- Excel: se descarga con sus hojas (escritorio)
  if (!isMobile) {
    const dir = mkdtempSync(join(tmpdir(), 'l257-xlsx-'))
    const [download] = await Promise.all([page.waitForEvent('download', { timeout: 60_000 }), page.getByRole('button', { name: 'Exportar a Excel' }).click()])
    const file = join(dir, download.suggestedFilename())
    await download.saveAs(file)
    const wb = XLSX.read(readFileSync(file))
    expect(wb.SheetNames).toEqual(['Resumen', 'Clientes', 'Facturas', 'Créditos', 'Pendientes'])
    const inv = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets['Facturas'], { header: 1 })
    expect(inv.some((r) => r.includes(seed.invAlfa))).toBe(true)
    const cl = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets['Clientes'], { header: 1 })
    expect(cl.some((r) => r.includes(seed.beta.name))).toBe(true)
  }

  // ---- capturas del informe: claro/oscuro × es/en
  for (const [lang, theme] of [
    ['es', 'light'],
    ['es', 'dark'],
    ['en', 'light'],
    ['en', 'dark'],
  ] as const) {
    await setLook(page, lang, theme)
    await page.goto('/analytics/sales?tab=receivables')
    await expect(item(panel(page, lang === 'es' ? 'Clientes con saldo' : 'Clients with a balance'), isMobile, seed.alfa.name)).toHaveCount(1, { timeout: 30_000 })
    await expectNoHorizontalScroll(page)
    await snap(page, `${tag}-informe-${lang}-${theme === 'light' ? 'claro' : 'oscuro'}`)
  }
  await setLook(page, 'es', 'light')

  // ---- pendientes: por confirmar (con SQL), externas sin emparejar con «Enlazar a un cliente» (escritorio) y sin pasar a QuickBooks
  await page.goto('/analytics/sales?tab=receivables&sec=pending')
  const unmatched = panel(page, 'Externas sin emparejar')
  await expect(unmatched).toBeVisible({ timeout: 30_000 })
  if (seed.invToConfirm) await expect(item(panel(page, 'Por confirmar'), isMobile, seed.invToConfirm)).toHaveCount(1)
  await expectNoHorizontalScroll(page)
  await snap(page, `${tag}-pendientes`)
  if (!isMobile) {
    await expect(item(unmatched, false, seed.unmatched)).toHaveCount(1)
    await item(unmatched, false, seed.unmatched).getByRole('button', { name: 'Enlazar a un cliente' }).click()
    const dlg = page.getByRole('dialog', { name: 'Enlazar a un cliente de Teikem' })
    await dlg.getByLabel('Buscar el cliente').fill(seed.gama.name)
    await dlg.getByRole('option', { name: new RegExp(seed.gama.name) }).click()
    await snap(page, `${tag}-enlazar`, { target: dlg })
    await dlg.getByRole('button', { name: 'Enlazar' }).click()
    await expect(page.locator('.toast.on').filter({ hasText: 'quedó enlazado' })).toHaveCount(1, { timeout: 20_000 })
    await expect(item(unmatched, false, seed.unmatched)).toHaveCount(0)
  }

  // ---- importar: simular (nada guardado) y, en escritorio, confirmar (el mismo archivo reemplaza su propio lote)
  await page.goto('/analytics/sales?tab=receivables&sec=import')
  await expect(page.getByRole('heading', { name: 'Importar reporte de QuickBooks' })).toBeVisible({ timeout: 30_000 })
  await expect(page.getByRole('button', { name: 'Confirmar', exact: true })).toBeDisabled()
  await page.getByLabel('Reporte «Facturas abiertas» (CSV)').setInputFiles({ name: seed.csvName, mimeType: 'text/csv', buffer: Buffer.from(seed.csv, 'latin1') })
  await page.getByRole('button', { name: 'Simular' }).click()
  const result = page.getByRole('region', { name: 'Resultado de la importación' })
  await expect(result).toContainText('No se guardó nada', { timeout: 60_000 })
  await expect(result).toContainText('Cuadra con las filas')
  await expect(result).toContainText('El mismo archivo ya se había confirmado')
  await result.locator('summary', { hasText: 'Conciliadas' }).click()
  await expect(result.getByLabel('Facturas conciliadas', { exact: true })).toContainText(seed.invAlfa)
  if (seed.invToConfirm) {
    const box = result.getByRole('checkbox', { name: `Marcar la factura ${seed.invToConfirm} como cobrada` })
    await box.check()
    await expect(result).toContainText(/1 de \d+ marcadas como cobradas/)
  }
  await expectNoHorizontalScroll(page)
  await snap(page, `${tag}-importar-simulacion`)
  if (!isMobile) {
    if (seed.invToConfirm) await result.getByRole('checkbox', { name: `Marcar la factura ${seed.invToConfirm} como cobrada` }).uncheck()
    await page.getByRole('button', { name: 'Confirmar', exact: true }).click()
    const dlg = page.getByRole('dialog', { name: '¿Confirmar el reporte de cobros?' })
    await expect(dlg).toContainText(seed.csvName)
    await dlg.getByRole('button', { name: 'Confirmar', exact: true }).click()
    await expect(result).toContainText('Reporte confirmado', { timeout: 60_000 })
    const batches = panel(page, 'Reportes confirmados')
    await expect(batches.locator('tr', { hasText: seed.csvName }).filter({ hasText: 'Vigente' })).toHaveCount(1)
    await snap(page, `${tag}-importar-confirmado`)
  }
})

test('Ficha del cliente, ajustes, aviso en la orden y el asistente con bloqueo y autorización', async ({ page, request, isMobile }) => {
  const tag = isMobile ? 'l257-web-movil' : 'l257-web'
  await login(page)
  await setLook(page, 'es', 'light')

  // ---- ficha de Alfa: «Cuentas por cobrar» con la regla efectiva y el bloqueo en «Bloquear»
  await page.goto(`/catalog/clients?client=${seed.alfa.publicId}`)
  const head = page.getByRole('heading', { name: 'Cuentas por cobrar' })
  await expect(head).toBeVisible({ timeout: 30_000 })
  const arPanel = page.locator('section.kit-panel').filter({ has: head })
  await expect(arPanel).toContainText('Vencido')
  await head.click()
  await expect(arPanel.getByLabel('Bloqueo por vencido')).toHaveValue('BLOCK')
  await expect(arPanel).toContainText('El cliente tiene')
  await expect(arPanel.getByLabel('Facturas con saldo', { exact: true })).toContainText('2025-9')
  await arPanel.scrollIntoViewIfNeeded()
  await expectNoHorizontalScroll(page)
  await snap(page, `${tag}-ficha`, { target: arPanel, tall: 2600 })
  if (!isMobile) {
    // la excepción de Gama se cambia y se guarda con el PATCH del perfil
    await page.goto(`/catalog/clients?client=${seed.gama.publicId}`)
    const gh = page.getByRole('heading', { name: 'Cuentas por cobrar' })
    await gh.click()
    const gp = page.locator('section.kit-panel').filter({ has: gh })
    await gp.getByLabel('Bloqueo por vencido').selectOption('WARN')
    await gp.getByRole('button', { name: 'Guardar', exact: true }).click()
    await expect(page.locator('.toast.on').filter({ hasText: 'Bloqueo por vencido del cliente guardado.' })).toHaveCount(1, { timeout: 20_000 })
    const headers = await apiHeaders(request)
    const g = await ok<{ overdueGuard: string }>(request.get(`${API_URL}/api/v1/clients/${seed.gama.publicId}`, { headers }), 'Gama')
    expect(g.overdueGuard).toBe('WARN')
    await setLook(page, 'es', 'dark')
    await page.goto(`/catalog/clients?client=${seed.alfa.publicId}`)
    await page.getByRole('heading', { name: 'Cuentas por cobrar' }).click()
    await snap(page, `${tag}-ficha-oscuro`, { target: page.locator('section.kit-panel').filter({ has: page.getByRole('heading', { name: 'Cuentas por cobrar' }) }), tall: 2600 })
    await setLook(page, 'es', 'light')
  }

  // ---- Ajustes → Operación → Clientes con facturas vencidas (escritorio cambia los días de gracia y los devuelve)
  await page.goto('/system/settings?tab=ops')
  const setPanel = page.locator('section.kit-panel').filter({ has: page.getByRole('heading', { name: 'Clientes con facturas vencidas' }) })
  await expect(setPanel).toBeVisible({ timeout: 30_000 })
  await setPanel.scrollIntoViewIfNeeded()
  await expect(setPanel.getByLabel('Al hacer una orden nueva')).toBeVisible()
  await expectNoHorizontalScroll(page, '.kit-panel:has(#set-ovd-mode) *')
  await snap(page, `${tag}-ajustes`, { target: setPanel, tall: 2000 })
  if (!isMobile) {
    const grace = setPanel.getByLabel('Días de gracia (términos con días de crédito)')
    const original = await grace.inputValue()
    await grace.fill('400')
    await setPanel.getByRole('button', { name: 'Guardar cambios' }).click()
    await expect(setPanel).toContainText('Escriba un número entero de días entre 0 y 365.')
    await grace.fill(String(Number(original) + 1))
    await setPanel.getByRole('button', { name: 'Guardar cambios' }).click()
    await expect(page.locator('.toast.on').filter({ hasText: 'Ajuste de clientes con facturas vencidas guardado.' })).toHaveCount(1, { timeout: 20_000 })
    await grace.fill(original)
    await setPanel.getByRole('button', { name: 'Guardar cambios' }).click()
    await expect(setPanel.getByRole('button', { name: 'Guardar cambios' })).toBeDisabled({ timeout: 20_000 })
    for (const [lang, theme] of [
      ['es', 'dark'],
      ['en', 'light'],
    ] as const) {
      await setLook(page, lang, theme)
      await page.goto('/system/settings?tab=ops')
      const p = page.locator('section.kit-panel').filter({ has: page.getByRole('heading', { name: lang === 'es' ? 'Clientes con facturas vencidas' : 'Clients with overdue invoices' }) })
      await p.scrollIntoViewIfNeeded()
      await snap(page, `${tag}-ajustes-${lang}-${theme === 'light' ? 'claro' : 'oscuro'}`, { target: p })
    }
    await setLook(page, 'es', 'light')

    // ---- ventana de la orden: Beta (Avisar) muestra el aviso al escogerla
    await page.goto('/sales-orders?new=1')
    const modal = page.getByRole('dialog', { name: 'Nueva orden' })
    await expect(modal).toBeVisible({ timeout: 30_000 })
    await modal.getByRole('combobox', { name: 'Cliente que compra' }).fill(seed.beta.name.slice(0, 18))
    await page.getByRole('option', { name: new RegExp(seed.beta.name) }).first().click()
    const warn = modal.getByTestId('overdue-notice')
    await expect(warn).toContainText('Vencido $130.00', { timeout: 30_000 })
    await expect(warn).toContainText('Se avisa, pero la orden se puede solicitar.')
    await snap(page, `${tag}-orden-aviso`, { target: modal.locator('.r2').first() })
    await page.keyboard.press('Escape')
  }

  // ---- asistente de la orden: Alfa (Bloquear) — el aviso al escogerla; en escritorio el envío, el 422 y «Autorizar y solicitar»
  await page.goto('/sales-orders/new-order')
  await expect(page.getByText('Paso 1 de 4: Cliente')).toBeVisible({ timeout: 30_000 })
  await page.getByRole('searchbox', { name: 'Buscar cliente' }).fill(seed.alfa.name.slice(0, 20))
  await page.locator('.wz-results button', { hasText: seed.alfa.name }).first().click()
  const notice = page.getByTestId('overdue-notice')
  await expect(notice).toContainText('Vencido $', { timeout: 30_000 })
  await expect(notice).toContainText('(la más vieja lleva 90 días)')
  await expect(notice).toContainText('Con este vencido no se podrá solicitar la orden.')
  await expect(notice).toContainText('Usted puede autorizarlo al solicitar.')
  await expectNoHorizontalScroll(page)
  await snap(page, `${tag}-asistente-aviso`, { target: page.locator('.wz-step'), tall: 2000 })
  if (isMobile) return

  await page.getByRole('button', { name: 'Siguiente' }).click()
  await expect(page.getByText('Paso 2 de 4: Productos')).toBeVisible({ timeout: 30_000 })
  const brandTab = page.getByRole('tab', { name: 'COBROS257' })
  if (await brandTab.count()) await brandTab.click()
  await page.getByLabel(`Cantidad de L257${seed.sfx}`).fill('2')
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await expect(page.getByText('Paso 3 de 4: Entrega')).toBeVisible({ timeout: 30_000 })
  await page.getByRole('radio', { name: /Recogido/ }).check()
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await expect(page.getByText('Paso 4 de 4: Autorización')).toBeVisible({ timeout: 30_000 })
  await page.getByLabel('Nombre de quien autoriza').fill('Ana Rivera')
  await page.getByRole('button', { name: 'Enviar pedido' }).click()
  const check = page.getByRole('dialog', { name: /^Solicitar la orden OV-/ })
  const blocked = check.getByTestId('overdue-blocked')
  await expect(blocked).toContainText('El cliente tiene', { timeout: 30_000 })
  await expect(blocked).toContainText('vencido (la factura más vieja lleva 90 días).')
  await snap(page, `${tag}-asistente-bloqueo`, { target: check })
  await check.getByRole('button', { name: 'Autorizar y solicitar' }).click()
  const confirm = page.getByRole('dialog', { name: '¿Autorizar el vencido y solicitar la orden?' })
  await snap(page, `${tag}-asistente-autorizar`, { target: confirm })
  await confirm.getByRole('button', { name: 'Autorizar y solicitar' }).click()
  await expect(page.getByRole('heading', { level: 2, name: 'Pedido enviado' })).toBeVisible({ timeout: 30_000 })
  await expect(page.getByTestId('overdue-warn')).toContainText('La orden se solicitó con la autorización del vencido.')
  await snap(page, `${tag}-asistente-enviado`, { target: page.locator('.wz-done') })
})
