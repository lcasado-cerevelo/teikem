// 2026-12-30 — la orden de otro vendedor y la firma, contra el API REAL de pruebas (SIN correo). Personas nuevas de la compañía demo: dos vendedores (Sales), la oficina
// (SalesOffice, sales.editothers) y el supervisor (SalesSupervisor, sin él).
// - Ana crea un borrador; Beto no la ve; la oficina la ve, intenta guardarla → ventana de la firma → contraseña mala (mensaje exacto) → buena → guarda; el supervisor la ve
//   en solo lectura con la explicación. Una orden ya solicitada: la oficina firma antes de «Modificar orden».
// - El pedido guiado envía sin pedir contraseña; el formulario clásico deja dibujar la firma del cliente que la exige y solicita.
// - Ficha del usuario: «Teléfonos que firman pedidos» (la llave se registra por el API con una P-256 de crypto.subtle) y Quitar.
// Capturas (claro y oscuro, es y en, escritorio y 360 px) en MANUAL_IMG_DIR/orden-ajena-*; sin esa variable no se guardan.
import { mkdirSync } from 'node:fs'
import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test'
import { ADMIN, API_URL, apiHeaders, enableModules, LETTERS, ok } from './staffHelpers'

test.use({ locale: 'es-PR', deviceScaleFactor: 2 })
test.setTimeout(420_000)

const DIR = process.env.MANUAL_IMG_DIR
const FORBIDDEN = 'Solo quien tiene permiso para editar órdenes de otro vendedor puede hacerlo.'

const noHScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)

async function setLang(page: Page, lang: 'es' | 'en') {
  const dd = page.locator('.langdd').first()
  const btn = dd.locator('button[aria-haspopup="menu"]')
  await btn.dispatchEvent('click')
  await dd.locator('button[role="menuitemradio"]').filter({ hasText: lang === 'en' ? /English|Inglés/ : /Español|Spanish/ }).first().dispatchEvent('click')
  await expect(btn.locator('.lbl')).toHaveText(lang.toUpperCase())
  await page.waitForLoadState('networkidle').catch(() => {})
}

/** Claro y oscuro en español, y claro en inglés, de lo que se ve en la ventana (o de un elemento). */
async function shots(page: Page, name: string, target?: Locator, inEnglish?: () => Promise<void>) {
  await noHScroll(page)
  if (!DIR) return
  mkdirSync(DIR, { recursive: true })
  await page.waitForLoadState('networkidle').catch(() => {})
  await page.mouse.move(0, 0)
  const el = target ? await target.elementHandle() : page
  const take = (suffix: string) => el!.screenshot({ path: `${DIR.replace(/\/?$/, '/')}orden-ajena-${name}${suffix}.png`, animations: 'disabled', caret: 'hide' })
  const theme = (v: string) => page.evaluate((x) => document.documentElement.setAttribute('data-theme', x), v)
  const before = await page.evaluate(() => document.documentElement.getAttribute('data-theme') ?? 'light')
  await theme('light')
  await take('')
  await theme('dark')
  await take('-oscuro')
  await theme('light')
  await setLang(page, 'en')
  if (inEnglish) await inEnglish()   // lo que el servidor contesta (un error) sale en el idioma de la petición: se repite ya en inglés
  await take('-en')
  await setLang(page, 'es')
  await theme(before)
}

async function person(request: APIRequestContext, admin: Record<string, string>, email: string, fullName: string, role: string) {
  await ok(request.post(`${API_URL}/api/v1/users`, { headers: admin, data: { email, fullName, password: ADMIN.password, roles: [role] } }), `usuario ${role}`)
  const l = await ok<{ tokens: { accessToken: string } }>(request.post(`${API_URL}/api/v1/auth/login`, { data: { email, password: ADMIN.password } }), `login ${role}`)
  const headers = { Authorization: `Bearer ${l.tokens.accessToken}` }
  const legal = (await (await request.get(`${API_URL}/api/v1/legal/status`, { headers })).json()) as { required?: boolean; currentVersion?: string }
  if (legal.required) await request.post(`${API_URL}/api/v1/legal/accept`, { headers, data: { version: legal.currentVersion, lang: 'es' } })
  const me = await ok<{ userId: number; permissions: string[] }>(request.get(`${API_URL}/api/v1/me`, { headers }), `me ${role}`)
  return { email, name: fullName, headers, id: me.userId, permissions: me.permissions }
}

async function loginAs(page: Page, email: string) {
  await page.goto('/login')
  await page.evaluate(() => {
    localStorage.clear()
    sessionStorage.clear()
    localStorage.setItem('teikem.lang', 'es')
  })
  await page.goto('/login')
  await page.getByLabel('Correo electrónico').fill(email)
  await page.getByLabel('Contraseña', { exact: true }).fill(ADMIN.password)
  await page.getByRole('button', { name: 'Entrar' }).click()
  await page.waitForURL((url) => url.pathname === '/', { timeout: 30_000 })
}

const openOrder = async (page: Page, publicId: string) => {
  await page.goto(`/sales-orders?order=${publicId}`)
  const dialog = page.getByRole('dialog').first()
  await expect(dialog.getByRole('heading', { level: 2, name: /OV-/ })).toBeVisible({ timeout: 30_000 })
  return dialog
}

/** Dibuja un garabato en el cuadro de la firma. */
async function draw(page: Page, pad: Locator) {
  await pad.scrollIntoViewIfNeeded()
  const b = (await pad.boundingBox())!
  await page.mouse.move(b.x + b.width * 0.2, b.y + b.height * 0.6)
  await page.mouse.down()
  for (const [x, y] of [[0.3, 0.25], [0.4, 0.7], [0.5, 0.3], [0.6, 0.65], [0.78, 0.4]]) await page.mouse.move(b.x + b.width * x, b.y + b.height * y, { steps: 4 })
  await page.mouse.up()
}

test('La orden de otro vendedor se firma con la contraseña; en la web no se pide para enviar', async ({ page, request, isMobile }) => {
  const admin = await apiHeaders(request)
  const sfx = `${isMobile ? 'M' : 'W'}${LETTERS}`
  const tag = isMobile ? 'movil-' : ''
  await enableModules(request, ['SALES_ORDERS', 'CATALOG'])
  const whs = await ok<{ publicId: string; code: string }[]>(request.get(`${API_URL}/api/v1/warehouses`, { headers: admin }), 'almacenes')
  const wh = whs.find((w) => w.code === 'ALM-01') ?? whs[0]
  const prod = await ok<{ product: { publicId: string } }>(request.post(`${API_URL}/api/v1/products`, { headers: admin, data: { sku: `OA${sfx}`, name: `Guantes ${sfx}`, trackingType: 'NONE', purchaseCost: 2, salePrice: 9 } }), 'producto')
  const newClient = (name: string) => ok<{ publicId: string }>(request.post(`${API_URL}/api/v1/clients`, { headers: admin, data: { name, paymentTerm: 'CASH', contract: { startDate: '2026-01-01' } } }), 'cliente')
  const clientName = `Farmacia Ajena ${sfx}`
  const client = await newClient(clientName)
  const signer = await newClient(`Colmado Firma ${sfx}`)
  await ok(request.patch(`${API_URL}/api/v1/clients/${signer.publicId}/profile`, { headers: admin, data: { requireOrderSignature: true } }), 'el cliente exige la firma')

  const low = sfx.toLowerCase()
  const ana = await person(request, admin, `ana.${low}@teikem.local`, `Ana Vendedora ${sfx}`, 'Sales')
  const beto = await person(request, admin, `beto.${low}@teikem.local`, `Beto Vendedor ${sfx}`, 'Sales')
  const office = await person(request, admin, `olga.${low}@teikem.local`, `Olga Oficina ${sfx}`, 'SalesOffice')
  const sup = await person(request, admin, `sara.${low}@teikem.local`, `Sara Supervisora ${sfx}`, 'SalesSupervisor')
  expect(office.permissions).toContain('sales.editothers')
  expect(sup.permissions).not.toContain('sales.editothers')

  type Order = { publicId: string; number: string; notes?: string; isOtherSellersOrder?: boolean }
  const newDraft = (clientPublicId: string) => ok<Order>(request.post(`${API_URL}/api/v1/sales-orders`, {
    headers: ana.headers, data: { warehousePublicId: wh.publicId, clientPublicId, paymentMethod: 'COD_CASH', deliveryMode: 'PICKUP', lines: [{ productPublicId: prod.product.publicId, quantity: 2 }] },
  }), 'borrador de Ana')
  const draft = await newDraft(client.publicId)
  const requested = await newDraft(client.publicId)
  await ok(request.post(`${API_URL}/api/v1/sales-orders/${requested.publicId}/request`, { headers: ana.headers, data: { allowBackorder: true } }), 'solicitar')
  const read = (id: string, h: Record<string, string>) => ok<Order & { status: string; terms: { signatureFilePublicId?: string; authorizedByName?: string } }>(request.get(`${API_URL}/api/v1/sales-orders/${id}`, { headers: h }), 'orden')

  await test.step('otro vendedor no la ve', async () => {
    await loginAs(page, beto.email)
    await page.goto('/sales-orders')
    await page.getByRole('searchbox', { name: 'Buscar por número, cliente o producto' }).fill(clientName)
    await page.waitForLoadState('networkidle')
    await expect(page.getByText(draft.number)).toHaveCount(0)
    await page.goto(`/sales-orders?order=${draft.publicId}`)
    await expect(page.getByRole('dialog').getByText('Orden de venta no encontrada.')).toBeVisible()
  })

  await test.step('la oficina firma para editarla', async () => {
    await loginAs(page, office.email)
    const dialog = await openOrder(page, draft.publicId)
    const notice = dialog.getByTestId('other-seller')
    await expect(notice).toContainText(`Esta orden es de ${ana.name}. Para cambiarla, firme con su contraseña.`)
    await dialog.getByLabel('Notas', { exact: true }).fill('Cambiada por la oficina')
    // sin permiso de catálogo la oficina igual ve qué producto lleva la línea
    const product = dialog.getByLabel('Producto de la línea 1')
    expect([await product.inputValue(), await product.getAttribute('placeholder')].join(' ')).toContain(`Guantes ${sfx}`)
    expect((await notice.boundingBox())!.height).toBeLessThan(isMobile ? 130 : 70)
    await shots(page, `${tag}aviso`)
    await dialog.getByRole('button', { name: 'Guardar borrador' }).click()
    const sign = page.getByRole('dialog', { name: `Firmar para editar ${draft.number}` })
    await sign.getByLabel('Contraseña', { exact: true }).fill('mala-1234')
    await sign.getByRole('button', { name: 'Firmar' }).click()
    await expect(sign.getByRole('alert')).toHaveText('Contraseña incorrecta.')
    await expect(sign.getByLabel('Código de verificación')).toHaveCount(0)
    await shots(page, `${tag}firma`, undefined, async () => {
      const signEn = page.getByRole('dialog', { name: `Sign to edit ${draft.number}` })
      await signEn.getByLabel('Password', { exact: true }).fill('mala-1234')
      await signEn.getByRole('button', { name: 'Sign', exact: true }).click()
      await expect(signEn.getByRole('alert')).toHaveText('Incorrect password.')
    })
    await sign.getByLabel('Contraseña', { exact: true }).fill(ADMIN.password)
    await sign.getByRole('button', { name: 'Firmar' }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    expect((await read(draft.publicId, office.headers)).notes).toBe('Cambiada por la oficina')
    // la firma sigue vigente al volver a abrirla
    const again = await openOrder(page, draft.publicId)
    await expect(again.getByTestId('other-seller')).toHaveText(new RegExp(`Esta orden es de ${ana.name}\\. Firma vigente hasta las \\d{1,2}:\\d{2}`))
    await shots(page, `${tag}firmada`, again.getByTestId('other-seller'))
  })

  await test.step('una solicitada: la firma se pide antes de «Modificar orden»', async () => {
    const dialog = await openOrder(page, requested.publicId)
    await expect(dialog.getByTestId('other-seller')).toContainText(`Esta orden es de ${ana.name}. Para cambiarla, firme con su contraseña.`)
    await shots(page, `${tag}ficha`)
    await dialog.getByRole('button', { name: 'Modificar orden' }).click()
    const sign = page.getByRole('dialog', { name: `Firmar para editar ${requested.number}` })
    await sign.getByLabel('Contraseña', { exact: true }).fill(ADMIN.password)
    await sign.getByLabel('Contraseña', { exact: true }).press('Enter')
    await expect(page.getByRole('dialog', { name: new RegExp(`Modificar.*${requested.number}`) })).toBeVisible()
  })

  await test.step('el borrador de otro en el pedido guiado', async () => {
    await page.goto(`/sales-orders/new-order?order=${draft.publicId}`)
    await expect(page.getByTestId('other-seller')).toContainText('Firma vigente hasta las')
    expect((await page.getByRole('img', { name: /Firma de quien autoriza/ }).boundingBox())!.height).toBeLessThan(240)
    await page.getByTestId('other-seller').scrollIntoViewIfNeeded()
    await shots(page, `${tag}guiado`)
  })

  await test.step('el supervisor la ve en solo lectura', async () => {
    await loginAs(page, sup.email)
    // desde el pedido guiado también acaba en la ficha
    await page.goto(`/sales-orders/new-order?order=${draft.publicId}`)
    await page.waitForURL((u) => u.pathname === '/sales-orders')
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByTestId('other-seller')).toContainText(FORBIDDEN, { timeout: 30_000 })
    for (const name of ['Guardar borrador', 'Solicitar…', 'Firmar']) await expect(dialog.getByRole('button', { name })).toHaveCount(0)
    await shots(page, `${tag}bloqueada`)
    const other = await openOrder(page, requested.publicId)
    await expect(other.getByTestId('other-seller')).toContainText(FORBIDDEN)
    await expect(other.getByRole('button', { name: 'Modificar orden' })).toHaveCount(0)
    await expect(other.getByRole('button', { name: 'Orden interna de adición' })).toHaveCount(0)
  })

  await test.step('el pedido guiado envía sin contraseña', async () => {
    await loginAs(page, ana.email)
    await page.goto(`/sales-orders/new-order?order=${draft.publicId}`)
    await expect(page.getByText('Paso 4 de 4: Autorización')).toBeVisible({ timeout: 30_000 })
    await expect(page.getByTestId('other-seller')).toHaveCount(0)
    await shots(page, `${tag}enviar`)
    await page.getByRole('button', { name: 'Enviar pedido' }).click()
    await expect(page.getByRole('heading', { level: 2, name: 'Pedido enviado' })).toBeVisible({ timeout: 30_000 })
    await expect(page.locator('input[type="password"]')).toHaveCount(0)
    expect((await read(draft.publicId, ana.headers)).status).not.toBe('DRAFT')
  })

  await test.step('el formulario clásico dibuja la firma que exige el cliente', async () => {
    const order = await newDraft(signer.publicId)
    const dialog = await openOrder(page, order.publicId)
    await dialog.getByRole('button', { name: 'Solicitar…' }).click()
    await expect(dialog.getByRole('alert').last()).toHaveText('Este cliente exige el nombre de quien autoriza el pedido.')
    await dialog.getByLabel('Quién autoriza el pedido (obligatorio)').fill('Carmen Ruiz')
    await dialog.getByRole('button', { name: 'Solicitar…' }).click()
    await expect(dialog.getByRole('alert').last()).toHaveText('Dibuje la firma de quien autoriza el pedido.')
    const pad = dialog.getByRole('img', { name: /Firma de quien autoriza/ })
    await draw(page, pad)
    await expect(dialog.getByText('Dibuje la firma de quien autoriza el pedido.')).toHaveCount(0)
    const box = (await pad.boundingBox())!
    expect(box.width).toBeGreaterThan(240)
    expect(box.height).toBeLessThan(200)
    await shots(page, `${tag}clasico`)
    await dialog.getByRole('button', { name: 'Solicitar…' }).click()
    const check = page.getByRole('dialog', { name: `Solicitar la orden ${order.number}` })
    await check.getByRole('button', { name: 'Reservar lo disponible y dejar el resto en backorder' }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 30_000 })
    const saved = await read(order.publicId, ana.headers)
    expect(saved.status).not.toBe('DRAFT')
    expect(saved.terms.authorizedByName).toBe('Carmen Ruiz')
    expect(saved.terms.signatureFilePublicId).toBeTruthy()
    await expect((await openOrder(page, order.publicId)).getByRole('img', { name: 'Firma de quien autoriza el pedido' })).toBeVisible()
  })

  await test.step('los teléfonos que firman pedidos en la ficha del usuario', async () => {
    const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
    const publicKey = Buffer.from(await crypto.subtle.exportKey('spki', pair.publicKey)).toString('base64')
    const deviceName = `Pixel 8 de Ana ${sfx}`
    await ok(request.post(`${API_URL}/api/v1/sales-orders/device-keys`, { headers: ana.headers, data: { password: ADMIN.password, deviceId: `e2e-${low}`, deviceName, publicKey, protection: 'BIOMETRIC' } }), 'registrar el teléfono')
    await loginAs(page, ADMIN.email)
    await page.goto('/system/users')
    await page.getByRole('tab', { name: 'Usuarios' }).click()
    await page.getByPlaceholder('Buscar por nombre o correo…').fill(ana.email)
    await page.getByRole('button', { name: 'Editar' }).first().click()
    const user = page.getByRole('dialog', { name: 'Editar usuario' })
    const phones = user.getByTestId('user-sales-phones')
    const row = phones.getByRole('listitem')
    await expect(row).toContainText(deviceName)
    await expect(row).toContainText('Huella')
    await expect(row).toContainText('Desde')
    expect((await row.boundingBox())!.height).toBeLessThan(90)
    await phones.scrollIntoViewIfNeeded()
    await shots(page, `${tag}telefonos`)
    await phones.getByRole('button', { name: `Quitar el teléfono ${deviceName}` }).click()
    await page.getByRole('dialog', { name: `Quitar el teléfono ${deviceName}` }).getByRole('button', { name: 'Quitar' }).click()
    await expect(phones.getByText('Ningún teléfono registrado.')).toBeVisible()
    await shots(page, `${tag}telefonos-vacio`, phones)
  })
})
