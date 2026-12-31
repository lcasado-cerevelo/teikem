// Mensajes bilingües F8 (Q5) — barrido en inglés: con la interfaz en inglés abre TODAS las rutas del personal (las que declara
// src/app/routes.tsx, con su pantalla de alta o modal principal y sus pestañas), el portal del cliente (app-cliente exportada a web, con el
// API simulado de su visual-check) y app-almacen (visual-check), extrae el texto visible (también placeholders, title y aria-label)
// y FALLA listando (pantalla, texto) cuando hay español que no es dato sembrado ni nombre propio.
// Contra el API real de pruebas (SIN correo: Auth__Onboarding__Enabled=false, sin Brevo__ApiKey). Capturas en inglés (claro y oscuro):
// docs/manual/frontend/img/f8-barrido-*.png.
// Requisito del portal y del almacén: `npm run export:visual` en app-cliente y app-almacen (generan dist-visual).
// Correr: WEB_URL=http://localhost:5842 API_URL=http://localhost:5841 npx playwright test f8-barrido-ingles --project=escritorio --no-deps --trace off --workers=1
import { createServer, type Server } from 'node:http'
import { createReadStream, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test, type Page } from '@playwright/test'
import { sqlcmd } from './sqlHelpers'
import { login } from './staffHelpers'

test.use({ locale: 'es-PR', deviceScaleFactor: 1 })
test.setTimeout(1_500_000)   // ~8 min en una base que ya pasó por los humos y los demás recorridos; más en el CI con cuatro a la vez

const SHOTS = process.env.SHOTS_DIR ?? fileURLToPath(new URL('../../docs/manual/frontend/img/', import.meta.url))
const ROOT = fileURLToPath(new URL('../../', import.meta.url))
const PORTAL_DIR = process.env.PORTAL_EXPORT_DIR ?? join(ROOT, 'app-cliente/dist-visual')
const ALMACEN_DIR = process.env.ALMACEN_EXPORT_DIR ?? join(ROOT, 'app-almacen/dist-visual')
const PORTAL_PORT = Number(process.env.PORTAL_PORT ?? 5843)
const ALMACEN_PORT = Number(process.env.ALMACEN_PORT ?? 5844)

// ---------------------------------------------------------------- detección de español
/** Palabras españolas que en inglés no existen (se evitan las ambiguas: no, es, en, a, me, he, sin como apellido...). */
const SPANISH_WORDS = new Set([
  'el', 'la', 'los', 'las', 'del', 'para', 'con', 'por', 'una', 'uno', 'unos', 'unas', 'hay', 'y', 'o', 'de', 'un', 'al', 'su', 'sus', 'que', 'como', 'lo', 'mi', 'tu',
  'guardar', 'cancelar', 'nuevo', 'nueva', 'nuevos', 'nuevas', 'editar', 'eliminar', 'buscar', 'todos', 'todas', 'cerrar', 'aceptar', 'siguiente', 'anterior', 'cargando',
  'ninguno', 'ninguna', 'estado', 'fecha', 'nombre', 'cliente', 'clientes', 'orden', 'ordenes', 'correo', 'usuario', 'usuarios', 'acciones', 'cantidad', 'producto', 'productos',
  'agregar', 'crear', 'quitar', 'volver', 'entrar', 'salir', 'ajustes', 'configuración', 'sin', 'desde', 'hasta', 'este', 'esta', 'estos', 'estas', 'sobre', 'entre', 'según',
  'pendiente', 'pendientes', 'activo', 'activa', 'inactivo', 'inactiva', 'guardado', 'enviar', 'enviado', 'recibir', 'recibido', 'despacho', 'almacén', 'almacen', 'envíos', 'envios',
  'entrega', 'entregada', 'tipo', 'código', 'codigo', 'detalle', 'resumen', 'historial', 'archivo', 'archivos', 'mensaje', 'mensajes', 'ayuda', 'idioma', 'tema', 'claro', 'oscuro',
])
const ACCENTS = /[áéíóúñ¿¡ü]/i
/** Texto que es legítimo en un texto en inglés: el nombre del idioma y los nombres propios de la compañía de pruebas. */
const NAME_STRIP = [
  /Español/g, /Advance Depot/g, /Teikem/g, /Cerevelo/gi,
  // datos sembrados por db-init (compañía demo): almacén, zona de recepción, consignatario y numeración de ejemplo
  /Almac[eé]n principal/g, /Recepción/g, /Farmacia Las Marías/g, /CLIENTE1/g,
  // la ayuda de importación explica la codificación del CSV y por eso nombra la «ñ»
  /accents and ñ/g, /the ñ/g,
  // datos del API simulado de los visual-check (portal): ciudad y contacto con acento
  /Bayamón/g, /Pedro Díaz/g,
]

/** Datos sembrados por la base de pruebas (nombres demo): se ignoran aunque salgan fuera de una celda (listas, selectores). */
const SEEDED_DATA: RegExp[] = [
  /^Almac[eé]n demo/i,
  /^Compañía demo/i,
  /^Cliente demo/i,
]

/**
 * Nombres PROPIOS que alguien escribió en la base de las pruebas (clientes, consignatarios, almacenes, choferes, personas, integraciones, ofertas, rutas de
 * venta…). En el CI la base ya pasó por los humos y por los demás recorridos y trae cientos en español («Cliente 117 …», «Farmacia Despacho …»): son datos,
 * no interfaz. Se leen de la base (no una lista fija) y se quitan del texto ANTES de buscar español, así lo que los rodea sí se revisa
 * («Review the urgent order OV-00030 (Farmacia …)»). Quedan FUERA a propósito los catálogos, los roles de plantilla y lo sembrado con traducción.
 */
let dataNames: string[] = []
const DATA_COLUMNS: readonly string[] = [
  'Client.Name', 'Client.Code', 'Client.LegalName', 'ClientChain.Name', 'ClientContact.FullName', 'Location.Name', 'Location.Code', 'Location.City', 'Location.Line1', 'Location.ContactName',
  'Warehouse.Name', 'Warehouse.Code', 'WarehouseZone.Name', 'WarehouseZone.Code', 'Driver.FullName', 'Vehicle.Code', 'Vehicle.Make', 'Vehicle.Model', 'AspNetUsers.FullName', 'PortalUser.FullName',
  'Supplier.Name', 'Supplier.ContactName', 'Product.Name', 'Product.Brand', 'Product.Model', 'Offer.Name', 'PriceList.Name', 'SalesRoute.Name', 'SalesRep.Name', 'Integration.Name', 'ApiCredential.Name',
  'ImportTemplate.Name', 'LabelTemplate.Name', 'Printer.Name', 'DispatchZone.Name', 'ZoneGroup.Name', 'RateZone.Name', 'Message.Body', 'MessageThread.Title', 'UserNotification.Title', 'Announcement.Title',
  'Contract.Title', 'MaintenanceSchedule.Name', 'CompetitorBrand.Name', 'UserDevice.Name', 'Tenant.Name', 'SpecialServiceType.Name',
  // lo que una persona escribió en la mensajería con clientes y consignatarios (Clientes → Mensajes: «Hola Ana, ¿puedes confirmarnos la dirección de tu envío?»)
  'ClientMessage.Body', 'ConsigneeMessage.Body', 'MessageThread.LastMessagePreview',
  // categorías de producto que crean otros recorridos («Carnicería», «Carnicería / Res»: salen en Productos, Averías y Ajustes → Operación)
  'ProductCategory.Name',
]

function loadDataNames(): string[] {
  const parts = DATA_COLUMNS.map((c) => {
    const [table, column] = c.split('.')
    return `SELECT CAST(${column} AS NVARCHAR(400)) AS N FROM dbo.${table} WHERE ${column} IS NOT NULL`
  })
  // roles: los que creó alguien o se renombraron; el nombre de una plantilla (TenantId NULL) se traduce y su texto en español SÍ sería una fuga
  parts.push('SELECT Name FROM dbo.Role WHERE TenantId IS NOT NULL AND Name NOT IN (SELECT Name FROM dbo.Role WHERE TenantId IS NULL)')
  // gráficos e indicadores propios; los sembrados se traducen por su clave salvo que alguien los renombre
  parts.push('SELECT Name FROM dbo.ChartDefinition WHERE SeedKey IS NULL OR Name LIKE N\'Mis %\'')
  // la gráfica de ventas por ruta parte el nombre de la ruta en renglones: el primero queda sin su última palabra
  parts.push("SELECT LEFT(Name, LEN(Name) - CHARINDEX(' ', REVERSE(Name))) FROM dbo.SalesRoute WHERE CHARINDEX(' ', Name) > 0")
  const out = sqlcmd(`SET NOCOUNT ON; SELECT DISTINCT REPLACE(REPLACE(N, CHAR(13), ' '), CHAR(10), ' ') FROM (${parts.join(' UNION ALL ')}) x WHERE LEN(N) >= 3`, ['-I', '-w', '1000'])
  // un dato que se llama igual que un texto de la interfaz («Despacho», «Producto») no se quita: taparía una fuga de verdad
  const ui = new Set<string>()
  const walk = (o: unknown) => {
    if (typeof o === 'string') ui.add(o.trim().toLowerCase())
    else if (o && typeof o === 'object') Object.values(o).forEach(walk)
  }
  walk(JSON.parse(readFileSync(fileURLToPath(new URL('../src/kernel/i18n/es.json', import.meta.url)), 'utf-8')))
  return [...new Set(out.split(/\r?\n/).map((n) => n.replace(/\s+/g, ' ').trim()))]
    .filter((n) => n.length >= 3 && !ui.has(n.toLowerCase()) && (ACCENTS.test(n) || /[a-z]/i.test(n)))
    .sort((a, b) => b.length - a.length)   // los largos primero: «Cliente FA1 X» antes que «Cliente FA1»
}

export interface Finding { where: string; text: string }

function spanishHit(raw: string): string | null {
  let s = raw.replace(/\S+@\S+/g, ' ')   // un correo (ana@cliente.co) no es texto
  for (const n of dataNames) if (s.includes(n)) s = s.split(n).join(' ')
  for (const r of NAME_STRIP) s = s.replace(r, ' ')
  if (SEEDED_DATA.some((r) => r.test(s.trim()))) return null
  const m = ACCENTS.exec(s)
  if (m) return m[0]
  const tokens = s.toLowerCase().match(/[\p{L}]+/gu) ?? []
  // «no hay» / «sin datos»: frase típica de vacío
  if (/\bno hay\b/i.test(s)) return 'no hay'
  const words = tokens.filter((w) => SPANISH_WORDS.has(w))
  // una palabra suelta tipo «Código»/«Usuario» en un texto de una sola palabra cuenta; en una frase larga basta una palabra clara
  const hit = words.find((w) => w.length > 3) ?? (words.length >= 2 ? words[0] : undefined)
  return hit ?? null
}

interface Seen { text: string; cell: boolean }

/** Todo el texto visible de la página, más placeholder/title/aria-label/alt; marca los que están en una celda de datos. */
async function extract(page: Page): Promise<Seen[]> {
  return page.evaluate(() => {
    const out: { text: string; cell: boolean }[] = []
    const skip = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE'])
    const visible = (el: Element | null): boolean => {
      for (let e = el; e; e = e.parentElement) {
        const cs = getComputedStyle(e)
        if (cs.display === 'none' || cs.visibility === 'hidden') return false
      }
      return true
    }
    const isCell = (el: Element | null) => !!el?.closest('td, [role=cell], [role=gridcell]')
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    let n: Node | null
    while ((n = walker.nextNode())) {
      const el = n.parentElement
      if (!el || skip.has(el.tagName)) continue
      const text = (n.textContent ?? '').replace(/\s+/g, ' ').trim()
      if (!text || !/\p{L}/u.test(text)) continue
      if (!visible(el)) continue
      out.push({ text, cell: isCell(el) })
    }
    document.querySelectorAll('[placeholder], [title], [aria-label], img[alt]').forEach((el) => {
      if (!visible(el)) return
      for (const a of ['placeholder', 'title', 'aria-label', 'alt']) {
        const v = el.getAttribute(a)?.replace(/\s+/g, ' ').trim()
        if (v && /\p{L}/u.test(v)) out.push({ text: v, cell: isCell(el) })
      }
    })
    return out
  })
}

const findings: Finding[] = []
const cellInfo: Finding[] = []
const scanned: string[] = []

async function scan(page: Page, where: string, strictCells = false) {
  scanned.push(where)
  process.stderr.write(`  barrido: ${where}\n`)
  const seen = await extract(page)
  const done = new Set<string>()
  for (const s of seen) {
    if (done.has(s.text)) continue
    done.add(s.text)
    if (spanishHit(s.text) === null) continue
    // las celdas de datos son datos de la base de pruebas: solo se listan como información (en el portal/almacén todo es del mock en inglés)
    if (s.cell && !strictCells) cellInfo.push({ where, text: s.text })
    else findings.push({ where, text: s.text })
  }
}

async function settle(page: Page) {
  await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => undefined)
  await page.waitForTimeout(700)
}

async function setTheme(page: Page, theme: 'light' | 'dark') {
  await page.evaluate((th) => { localStorage.setItem('teikem.theme', th); document.documentElement.setAttribute('data-theme', th) }, theme)
  await page.waitForTimeout(250)
}

async function shot(page: Page, name: string) {
  mkdirSync(SHOTS, { recursive: true })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
  await page.mouse.move(0, 0)
  await page.screenshot({ path: join(SHOTS, `f8-barrido-${name}.png`), animations: 'disabled', caret: 'hide' })
}

function report(title: string, list: Finding[]): string {
  const byWhere = new Map<string, string[]>()
  for (const f of list) byWhere.set(f.where, [...(byWhere.get(f.where) ?? []), f.text])
  return `${title}\n` + [...byWhere].map(([w, t]) => `  ${w}\n${t.map((x) => `      - ${x.slice(0, 140)}`).join('\n')}`).join('\n')
}

// ---------------------------------------------------------------- rutas del personal
/** Rutas fijas (sin parámetros) de `appRoutes`, leídas del propio routes.tsx: así el barrido sigue a las rutas nuevas sin tocarlo. */
function staffPaths(): string[] {
  const src = readFileSync(fileURLToPath(new URL('../src/app/routes.tsx', import.meta.url)), 'utf-8')
  const body = src.slice(src.indexOf('export const appRoutes'))
  const all = [...body.matchAll(/path:\s*'([^']+)'/g)].map((m) => m[1])
  return [...new Set(all)].filter((p) => !p.includes(':') && !p.includes('*') && p !== '/forbidden' && p !== '/module-off')
}

/** Pantallas representativas que se capturan en inglés, claro y oscuro. */
const SHOT_ROUTES: Record<string, string> = {
  '/': 'pulse',
  '/orders': 'orders',
  '/warehouse/products': 'products',
  '/system/users': 'users',
  '/system/settings': 'settings',
  '/catalog/clients': 'clients',
}

const CREATE = /^(\+\s*)?(New|Add|Create|Invite|Register|Upload|Import|Send)\b/

test('barrido en inglés: todas las pantallas del personal', async ({ page }) => {
    page.setDefaultTimeout(8000)
  dataNames = loadDataNames()
  expect(dataNames.length, 'nombres de la base de las pruebas').toBeGreaterThan(0)
  await page.setViewportSize({ width: 1280, height: 900 })
  await login(page)
  // el idioma de la pantalla es el del aparato: se pasa a inglés recargando
  await page.evaluate(() => localStorage.setItem('teikem.lang', 'en'))
  await page.goto('/')
  await settle(page)
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')

  const paths = staffPaths()
  expect(paths.length).toBeGreaterThan(40)
  const errors: string[] = []

  for (const path of paths) {
    try {
      await page.goto(path)
      await settle(page)
      await scan(page, path)

      // pestañas
      const tabs = page.getByRole('tab')
      const nTabs = Math.min(await tabs.count(), 8)
      for (let i = 1; i < nTabs; i++) {
        const tab = tabs.nth(i)
        const label = ((await tab.innerText().catch(() => '')) || `tab ${i}`).slice(0, 30)
        await tab.click({ timeout: 3000 }).catch(() => undefined)
        await settle(page)
        await scan(page, `${path} [tab ${label}]`)
      }

      // alta / modal principal (sin datos especiales): se abre, se lee y se cierra
      const creators = page.getByRole('button', { name: CREATE })
      const nCreate = Math.min(await creators.count(), 3)
      for (let i = 0; i < nCreate; i++) {
        const b = page.getByRole('button', { name: CREATE }).nth(i)
        if (!(await b.isVisible().catch(() => false))) continue
        const label = ((await b.innerText().catch(() => '')) || `button ${i}`).replace(/\s+/g, ' ').slice(0, 30)
        await b.click({ timeout: 3000 }).catch(() => undefined)
        await page.waitForTimeout(900)
        await scan(page, `${path} [${label}]`)
        // enviar el formulario vacío: las validaciones de pantalla y los mensajes del servidor salen en inglés
        const submit = page.getByRole('dialog').getByRole('button', { name: /^(Save|Create|Add|Send|Register|Invite|Upload|Import)\b/ }).last()
        if (await submit.isVisible().catch(() => false)) {
          await submit.click({ timeout: 3000 }).catch(() => undefined)
          await page.waitForTimeout(1500)
          await scan(page, `${path} [${label}: submit empty]`)
        }
        await page.keyboard.press('Escape')
        await page.waitForTimeout(300)
        if (new URL(page.url()).pathname !== path) { await page.goto(path); await settle(page) }
      }

      const shotName = SHOT_ROUTES[path]
      if (shotName) {
        await page.goto(path)
        await settle(page)
        await shot(page, `${shotName}-en`)
        await setTheme(page, 'dark')
        await shot(page, `${shotName}-en-dark`)
        await setTheme(page, 'light')
      }
    } catch (e) {
      errors.push(`${path}: ${String((e as Error).message).split('\n')[0]}`)
    }
  }

  // Kemi y el menú de la barra (en cualquier pantalla)
  try {
    await page.goto('/')
    await settle(page)
    await page.getByRole('button', { name: /Kemi/i }).first().click({ timeout: 4000 })
    await page.waitForTimeout(800)
    await scan(page, '/ [Kemi]')
  } catch (e) {
    errors.push(`Kemi: ${String((e as Error).message).split('\n')[0]}`)
  }

  console.log(`rutas del personal recorridas: ${scanned.length}`)
  if (errors.length) console.log(`rutas con error al recorrer (no son fugas):\n  ${errors.join('\n  ')}`)
  if (cellInfo.length) console.log(report('celdas de datos con español (informativo: datos sembrados):', cellInfo.slice(0, 40)))
  // El barrido dura ~9 minutos y la base es compartida: mientras corre, los recorridos del otro worker crean clientes, choferes, integraciones, mensajes…
  // («Chofer idioma …», «Cliente 112 …», «Integración 0 API almacén …») que no estaban en la lista de nombres leída al empezar y salían como «español en la
  // interfaz». Antes del veredicto se vuelve a leer la lista de la base y se repasa cada hallazgo con ella: lo que era un nombre de dato cae y lo que es texto
  // de la interfaz o del servidor se queda (un dato que se llama igual que un texto de la interfaz no se quita nunca: ver loadDataNames).
  dataNames = loadDataNames()
  const mine = findings.filter((f) => !f.where.startsWith('portal') && !f.where.startsWith('almacen')).filter((f) => spanishHit(f.text) !== null)
  expect(mine, report('Español en la interfaz en inglés (personal):', mine)).toEqual([])
  expect(errors, 'rutas que no se pudieron recorrer').toEqual([])
})

// ---------------------------------------------------------------- portal y almacén (exportaciones web con API simulado)
const MIME: Record<string, string> = { '.html': 'text/html', '.js': 'application/javascript', '.json': 'application/json', '.png': 'image/png', '.ico': 'image/x-icon', '.ttf': 'font/ttf', '.css': 'text/css', '.svg': 'image/svg+xml', '.wasm': 'application/wasm' }
function serve(dir: string, port: number): Promise<Server> {
  const s = createServer((req, res) => {
    let f = join(dir, decodeURIComponent((req.url ?? '/').split('?')[0]))
    if (!existsSync(f) || statSync(f).isDirectory()) f = join(dir, 'index.html')
    res.writeHead(200, { 'content-type': MIME[extname(f)] ?? 'application/octet-stream' })
    createReadStream(f).pipe(res)
  })
  return new Promise((r) => s.listen(port, () => r(s)))
}

type MockApi = (method: string, url: string, body?: string | null) => { status: number; body: string; ctype?: string }
/** El API simulado de los visual-check (sin ejecutar su recorrido), en inglés. */
function loadMock(app: 'app-cliente' | 'app-almacen'): MockApi {
  process.env.VISUAL_LANG = 'en'
  const req = createRequire(import.meta.url)
  return (req(join(ROOT, app, 'scripts/visual-check.cjs')) as { api: MockApi }).api
}

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }

test.describe('portal del cliente', () => {
  test.skip(!existsSync(PORTAL_DIR), 'falta la exportación web de app-cliente (npm run export:visual)')
  let portal: Server
  test.beforeAll(async () => { portal = await serve(PORTAL_DIR, PORTAL_PORT) })
  test.afterAll(async () => { portal.closeAllConnections(); await new Promise((r) => portal.close(r)) })

  test('barrido en inglés: pantallas del portal', async ({ page }) => {
    page.setDefaultTimeout(8000)
    const api = loadMock('app-cliente')
    const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
    await page.route('**/api/v1/**', async (route) => {
      const req = route.request()
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
      const r = api(req.method(), req.url(), req.postData())
      return route.fulfill({ status: r.status, headers: { ...CORS, 'content-type': r.ctype ?? 'application/json' }, body: r.body })
    })
    await page.addInitScript(() => {
      localStorage.setItem('teikem.cliente.lang', 'en')
      localStorage.setItem('teikem.cliente.session', JSON.stringify({ accessToken: 'a', refreshToken: 'r', accessExpiresAtUtc: '2099-01-01T00:00:00Z', refreshExpiresAtUtc: '2099-01-01T00:00:00Z', tenantId: 1 }))
    })
    const base = `http://localhost:${PORTAL_PORT}`
    const go = async (route: string, label = route) => {
      await page.goto(base + route)
      await page.waitForTimeout(1800)
      await scan(page, `portal ${label}`, true)
    }
    await page.setViewportSize({ width: 1280, height: 900 })
    for (const r of ['/home', '/orders', '/order/new', '/invoices', '/warehouse', '/reports', '/messages', '/consignee-notices', '/settings', '/profile', '/lock', '/legal-view', '/order/' + uuid(100), '/invoice/' + uuid(401), '/consignee-messages']) await go(r)
    // modo detallado de la orden nueva y los informes
    await go('/order/new', '/order/new [detailed]')
    await page.getByTestId('neworder-mode-detailed').click({ timeout: 4000 }).catch(() => undefined)
    await page.waitForTimeout(500)
    await scan(page, 'portal /order/new [detailed mode]', true)
    await go('/reports', '/reports [run]')
    for (const id of ['report-shipments', 'report-byStatus']) {
      await page.getByTestId(id).click({ timeout: 4000 }).catch(() => undefined)
      await page.getByTestId('report-run').click({ timeout: 4000 }).catch(() => undefined)
      await page.waitForTimeout(800)
      await scan(page, `portal /reports [${id}]`, true)
    }
    // sin sesión
    await page.addInitScript(() => localStorage.removeItem('teikem.cliente.session'))
    for (const r of ['/login', '/forgot-password', '/accept-invite?email=ana%40cliente.co&token=abc', '/reset-password?token=abc', '/legal']) {
      await page.goto(base + r)
      await page.waitForTimeout(1500)
      await scan(page, `portal ${r.split('?')[0]} (no session)`, true)
    }
    const mine = findings.filter((f) => f.where.startsWith('portal'))
    expect(mine, report('Español en el portal en inglés:', mine)).toEqual([])
  })
})

test.describe('app-almacen', () => {
  test.skip(!existsSync(ALMACEN_DIR), 'falta la exportación web de app-almacen (npm run export:visual)')
  let almacen: Server
  test.beforeAll(async () => { almacen = await serve(ALMACEN_DIR, ALMACEN_PORT) })
  test.afterAll(async () => { almacen.closeAllConnections(); await new Promise((r) => almacen.close(r)) })

  test('barrido en inglés: pantallas del aparato de almacén', async ({ page }) => {
    page.setDefaultTimeout(8000)
    const api = loadMock('app-almacen')
    // la base local (sql.js) nace vacía: se simula la elección local previa leyendo 'lang' de la tabla kv como en (igual que su visual-check)
    await page.addInitScript(() => {
      let sqljs: unknown
      Object.defineProperty(globalThis, '__SQLJS__', {
        configurable: true,
        get: () => sqljs,
        set: (v: { Database: { prototype: { prepare: (...a: unknown[]) => Record<string, (...a: unknown[]) => unknown> } } }) => {
          const orig = v.Database.prototype.prepare
          v.Database.prototype.prepare = function (this: unknown, sql: unknown, ...rest: unknown[]) {
            const st = orig.call(this, sql, ...rest)
            if (!/FROM kv WHERE key/i.test(String(sql))) return st
            let params: unknown[] | null = null
            let done = false
            const b = st.bind.bind(st), s = st.step.bind(st), g = st.getAsObject.bind(st)
            st.bind = (p: unknown) => { params = p as unknown[]; done = false; return b(p) }
            st.step = () => (params && params[0] === 'lang' ? (done ? false : (done = true)) : s())
            st.getAsObject = () => (params && params[0] === 'lang' ? { value: 'en' } : g())
            return st
          }
          sqljs = v
        },
      })
    })
    await page.route('http://api.test/**', async (route) => {
      const req = route.request()
      const h = { ...CORS, 'content-type': 'application/json' }
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: h })
      const r = api(req.method(), req.url(), req.postData())
      return route.fulfill({ status: r.status, headers: h, body: r.body })
    })
    await page.setViewportSize({ width: 390, height: 844 })
    const step = async (where: string, fn?: () => Promise<void>) => {
      try { if (fn) await fn() } catch (e) { console.log('almacén', where, 'no se pudo abrir:', String((e as Error).message).split('\n')[0]) }
      await page.waitForTimeout(1200)
      await scan(page, `almacen ${where}`, true)
    }
    await page.goto(`http://localhost:${ALMACEN_PORT}/`)
    await page.waitForTimeout(2500)
    await step('register')
    await step('who are you', async () => {
      await page.getByTestId('server-url-input').fill('http://api.test/')
      await page.getByTestId('enroll-code-input').fill('ABCD1234')
      await page.getByText('Register', { exact: true }).last().click()
      await page.waitForTimeout(2500)
    })
    await step('PIN', async () => { await page.getByText('Operator One').first().click(); await page.waitForTimeout(800) })
    await step('menu', async () => {
      for (const d of ['1', '2', '3', '4']) await page.getByText(d, { exact: true }).first().click()
      await page.waitForTimeout(500)
      const enter = page.getByText('Sign in', { exact: true })
      if (await enter.count()) await enter.first().click()
      await page.waitForTimeout(4000)
    })
    const home = async () => {
      for (let i = 0; i < 6; i++) {
        if ((await page.locator('body').innerText()).includes('Teikem Warehouse')) return
        await page.goBack()
        await page.waitForTimeout(700)
      }
    }
    for (const tile of ['My tasks', 'Putaway', 'Dispatch', 'Lookup', 'Count']) {
      await step(tile, async () => { await page.getByText(tile, { exact: false }).first().click(); await page.waitForTimeout(1500) })
      await home()
    }
    await step('Receive', async () => { await page.getByText('Receive', { exact: false }).first().click(); await page.waitForTimeout(1500) })
    await step('Receive [notice]', async () => { await page.getByText('TEST-N1').first().click(); await page.waitForTimeout(1500) })
    const mine = findings.filter((f) => f.where.startsWith('almacen'))
    expect(mine, report('Español en app-almacen en inglés:', mine)).toEqual([])
  })
})
