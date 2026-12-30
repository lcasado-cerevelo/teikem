// Antes de correr cualquier recorrido: se niega a seguir si el API contra el que van a correr tiene el correo REAL configurado (Brevo).
// Los recorridos crean usuarios y mandan invitaciones, avisos y confirmaciones de computadora; contra Brevo real una sola corrida se come el tope diario
// de la cuenta (300 correos al día en el plan gratis) y deja a la compañía sin correos de verdad durante el resto del día (pasó el 2026-10-24).
// Para correr contra un API con correo real a propósito: E2E_ALLOW_REAL_EMAIL=1. Para levantar el API sin correo: scripts/api-para-pruebas.ps1.
// Solo se detiene cuando SABE que el correo está configurado: si el API no contesta o no hay clientes, no estorba (los recorridos fallarán por su cuenta).
// Lote 243: si el correo configurado es el buzón LOCAL (Mailpit por SMTP, solo en Development: canal EMAIL con isLocal = true en
// GET /api/v1/notifications/channels), sí deja correr: ese correo nunca sale a la calle (scripts/api-para-pruebas.ps1 -Mailpit).
import { request } from '@playwright/test'

type ChannelStatus = { channel?: string; isConfigured?: boolean; isLocal?: boolean }

type Login = { status?: string; tenants?: { tenantId?: number; isDefault?: boolean }[]; tokens?: { accessToken?: string } }

export default async function globalSetup() {
  await refuseRealEmail()
  await prepareTestCompany()
}

/**
 * Deja la compañía de las pruebas como los recorridos la suponen. Antes lo hacía `scripts/smoke.sh`, que corría justo antes en el CI y se retiró de él
 * el 2026-10-21; desde entonces la base llega sin esto y ~20 recorridos fallaban al crear una orden con «El tipo de servicio es obligatorio.» (400):
 *   · tipo de servicio y de paquete por omisión de la compañía (STANDARD / BOX), solo si faltan: no pisa lo que ya tenga;
 *   · idioma guardado del administrador y de la plataforma en español (un recorrido interrumpido pudo dejarlo en inglés).
 *   · módulo de impuestos (TAX) APAGADO al empezar: los recorridos de facturación, cobros, notas de crédito y liquidación (73, 76, 78, 80, 96) esperan
 *     montos SIN impuesto, y los humos que corren antes en el CI (smoke-compras-quickbooks) lo dejan encendido y con tasa por omisión. Los recorridos de
 *     impuestos lo encienden ellos mismos y corren al final (proyectos «…-impuestos» de playwright.config.ts). Solo se apaga el módulo: no se borra nada.
 * Es idempotente y solo habla con el API de las pruebas (API_URL). Si el API no contesta no estorba: los recorridos fallarán por su cuenta.
 */
async function prepareTestCompany() {
  const api = process.env.API_URL ?? 'http://localhost:5000'
  const admin = { email: process.env.TEIKEM_ADMIN_EMAIL ?? 'teikem+admin@cerevelo.com', password: process.env.TEIKEM_ADMIN_PASSWORD ?? 'Teikem_Admin_2026!' }
  const platform = { email: process.env.TEIKEM_PLATFORM_EMAIL ?? 'teikem+support@cerevelo.com', password: process.env.TEIKEM_PLATFORM_PASSWORD ?? admin.password }
  const ctx = await request.newContext()
  try {
    let res
    try {
      res = await ctx.post(`${api}/api/v1/auth/login`, { data: admin })
    } catch {
      return
    }
    if (!res.ok()) return
    let body = (await res.json()) as Login & { tokens?: { tenantId?: number } }
    if (body.status === 'tenant_selection') {
      const tenant = body.tenants?.find((t) => t.isDefault) ?? body.tenants?.[0]
      res = await ctx.post(`${api}/api/v1/auth/login`, { data: { ...admin, tenantId: tenant?.tenantId } })
      if (!res.ok()) return
      body = (await res.json()) as typeof body
    }
    const token = body.tokens?.accessToken
    if (!token) return
    const headers = { Authorization: `Bearer ${token}` }
    const get = await ctx.get(`${api}/api/v1/tenant/settings`, { headers })
    if (!get.ok()) throw new Error(`[globalSetup] No se pudieron leer los ajustes de la compañía de las pruebas: ${get.status()} ${await get.text()}`)
    const settings = (await get.json()) as { defaultServiceType?: string | null; defaultPackageType?: string | null }
    if (!settings.defaultServiceType || !settings.defaultPackageType) {
      const put = await ctx.put(`${api}/api/v1/tenant/settings`, { headers, data: { defaultServiceType: settings.defaultServiceType ?? 'STANDARD', defaultPackageType: settings.defaultPackageType ?? 'BOX' } })
      if (!put.ok()) throw new Error(`[globalSetup] No se pudo poner el tipo de servicio y de paquete por omisión de la compañía de las pruebas: ${put.status()} ${await put.text()}`)
      console.log('[globalSetup] Compañía de las pruebas: tipo de servicio y de paquete por omisión puestos (STANDARD / BOX).')
    }
    await ctx.put(`${api}/api/v1/me/language`, { headers, data: { lang: 'es' } })
    // la plataforma, dentro de la misma compañía (sin tenantId el login puede contestar tenant_selection con otra primero)
    const p = await ctx.post(`${api}/api/v1/auth/login`, { data: { ...platform, tenantId: body.tokens?.tenantId } })
    const ptoken = p.ok() ? ((await p.json()) as Login).tokens?.accessToken : undefined
    if (!ptoken) throw new Error(`[globalSetup] El administrador de la plataforma (${platform.email}) no pudo entrar a la compañía de las pruebas: ${p.status()}. Sin él no se encienden ni apagan módulos.`)
    const pheaders = { Authorization: `Bearer ${ptoken}` }
    await ctx.put(`${api}/api/v1/me/language`, { headers: pheaders, data: { lang: 'es' } })
    const modules = await ctx.get(`${api}/api/v1/modules`, { headers: pheaders })
    const taxOn = modules.ok() && ((await modules.json()) as { key?: string; isEnabled?: boolean }[]).some((m) => m.key === 'TAX' && m.isEnabled)
    if (taxOn) {
      // cambiar módulos pide verificación reciente (reauth)
      const re = await ctx.post(`${api}/api/v1/auth/reauth`, { headers: pheaders, data: { password: platform.password } })
      const fresh = re.ok() ? ((await re.json()) as { accessToken?: string }).accessToken : undefined
      const off = await ctx.put(`${api}/api/v1/modules/TAX`, { headers: { Authorization: `Bearer ${fresh ?? ''}` }, data: { isEnabled: false } })
      if (!off.ok()) throw new Error(`[globalSetup] No se pudo apagar el módulo de impuestos de la compañía de las pruebas: ${off.status()} ${await off.text()}`)
      console.log('[globalSetup] Compañía de las pruebas: módulo de impuestos (TAX) apagado para empezar; los recorridos de impuestos lo encienden al final.')
    }
  } finally {
    await ctx.dispose()
  }
}

async function refuseRealEmail() {
  if (process.env.E2E_ALLOW_REAL_EMAIL === '1') return
  const api = process.env.API_URL ?? 'http://localhost:5000'
  const email = process.env.TEIKEM_ADMIN_EMAIL ?? 'teikem+admin@cerevelo.com'
  const password = process.env.TEIKEM_ADMIN_PASSWORD ?? 'Teikem_Admin_2026!'
  const ctx = await request.newContext()
  let configured = false
  let local = false
  try {
    let res = await ctx.post(`${api}/api/v1/auth/login`, { data: { email, password } })
    if (!res.ok()) return
    let body = (await res.json()) as Login
    if (body.status === 'tenant_selection') {
      const tenant = body.tenants?.find((t) => t.isDefault) ?? body.tenants?.[0]
      res = await ctx.post(`${api}/api/v1/auth/login`, { data: { email, password, tenantId: tenant?.tenantId } })
      if (!res.ok()) return
      body = (await res.json()) as Login
    }
    const token = body.tokens?.accessToken
    if (!token) return
    const headers = { Authorization: `Bearer ${token}` }
    const clients = await ctx.get(`${api}/api/v1/clients?take=1`, { headers })
    if (!clients.ok()) return
    const first = ((await clients.json()) as { publicId?: string }[])[0]
    if (!first?.publicId) return
    const settings = await ctx.get(`${api}/api/v1/clients/${first.publicId}/notifications/settings`, { headers })
    if (!settings.ok()) return
    configured = ((await settings.json()) as { emailConfigured?: boolean }).emailConfigured === true
    if (configured) {
      // ¿es el buzón local? Solo se acepta si el API lo dice expresamente; ante cualquier duda se sigue negando.
      // (un fallo aquí NO deja pasar: local queda en false y abajo se niega como siempre)
      try {
        const channels = await ctx.get(`${api}/api/v1/notifications/channels`, { headers })
        if (channels.ok()) {
          const list = (await channels.json()) as ChannelStatus[]
          local = Array.isArray(list) && list.some((c) => c.channel === 'EMAIL' && c.isConfigured === true && c.isLocal === true)
        }
      } catch {
        local = false
      }
    }
  } catch {
    return
  } finally {
    await ctx.dispose()
  }
  if (configured && local) {
    console.log(`[globalSetup] El API en ${api} manda el correo al buzón local (Mailpit): correo al buzón local, nunca a la calle.`)
    return
  }
  if (configured) {
    throw new Error(
      `El API en ${api} tiene el correo REAL configurado (Brevo): los recorridos mandarían cientos de correos de verdad y se comerían el tope diario de la cuenta.\n` +
        `  · Levante el API sin correo:  powershell -ExecutionPolicy Bypass -File scripts\\api-para-pruebas.ps1\n` +
        `  · O, si quiere correo real a propósito:  E2E_ALLOW_REAL_EMAIL=1`,
    )
  }
}
