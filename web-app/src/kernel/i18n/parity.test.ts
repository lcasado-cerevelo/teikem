// Plan de mensajes bilingües, F8 (6.6): los diccionarios es/en van en paridad. Falla si una clave existe en un idioma y no
// en el otro, si los marcadores {nombre} de un texto no coinciden entre idiomas, o si un texto en inglés quedó idéntico al
// español (más de 12 caracteres) sin estar en la lista de excepciones de abajo, que se revisa a mano.
import { describe, expect, it } from 'vitest'
import en from './en.json'
import es from './es.json'

type Dict = { [key: string]: string | Dict }

function flatten(dict: Dict, prefix = '', out: Record<string, string> = {}): Record<string, string> {
  for (const [k, v] of Object.entries(dict)) {
    const key = prefix ? `${prefix}.${k}` : k
    if (typeof v === 'string') out[key] = v
    else flatten(v, key, out)
  }
  return out
}

const ES = flatten(es as Dict)
const EN = flatten(en as Dict)

/** Marcadores que t() sustituye (misma expresión que translate()), ordenados y sin repetir. */
const placeholders = (s: string) => [...new Set([...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))].sort()

/**
 * Textos de más de 12 caracteres que son iguales en los dos idiomas a propósito. Cada clave nueva aquí se revisa: si en
 * realidad quedó en español en en.json, se traduce en vez de agregarla.
 */
const SAME_IN_BOTH: Record<string, string> = {
  // Solo marcadores y signos: no hay palabras que traducir.
  'packDiscount.lineAmount': 'la cuenta del renglón: «7 × $2.00 = $14.00»',
  'shell.legal.rights': 'solo marcadores',
  'platform.emailUsage.account.placeholder': 'nombre de una variable de entorno (Brevo__ApiKey): es un identificador, no se traduce (2026-12-17)',
  'salesAnalysis.ar.detailTitle': 'solo marcadores (Lote 257: código · nombre del cliente)',
  'salesAnalysis.ar.imp.conflictWho': 'solo marcadores (Lote 257: total · quién · cuándo)',
  'salesAnalysis.ar.dueDiffHelp': 'nombres propios (Teikem, QuickBooks) y marcadores de fecha (Lote 257)',
  'salesAuth.left.hours': 'solo marcadores y unidades (h, min) (Lote 258: cuenta atrás «Vence en…»)',
  'consignees.import.conditionSummary': 'solo marcadores',
  'analytics.charts.ariaLabel': 'solo marcadores',
  'orders.quick.summary.line': 'solo marcadores',
  'warehouse.barcodes.productGroup': 'solo marcadores',
  'warehouse.split.line': 'solo marcadores',
  'rentalProcesses.dialog.where': 'solo marcadores',
  'sales.seller.kind': 'solo marcadores',
  'tax.products.saved': 'solo marcadores',
  // Términos que el español de la interfaz usa en inglés (glosario 4.1 del plan; así aparecen en el manual).
  'shell.legal.powered': 'marca «Powered by» en los dos idiomas',
  'nav.scan.subtitle': 'inbound / outbound / COD: términos del glosario',
  'nav.integrations.subtitle': 'ERP, webhooks: siglas y término técnico',
  'orders.docs.waybillTitle': 'Waybill summary: nombre del documento en el glosario',
  'orders.docs.waybillFile': 'nombre de archivo del Waybill summary',
  'orders.list.waybill': 'Waybill summary: nombre del documento en el glosario',
  'cod.methods.COMPANY_CHECK': 'Company check: así está en el catálogo CodPaymentMethod (es y en)',
  'sales.stock.backorderChip': 'Backorder: término del glosario',
  'integrations.out.http.authKinds.BEARER': 'Bearer: nombre del esquema HTTP',
  'warehouse.products.reports.subtotal': 'Subtotal: igual en los dos idiomas',
  'warehouse.cycleCounts.calc.total': 'Total: igual en los dos idiomas',
  'pay.line.subtotal': 'Subtotal: igual en los dos idiomas',
  'sales.subtotal': 'Subtotal: igual en los dos idiomas',
  'system.users.roles.count': 'roles: igual en los dos idiomas',
  'system.settings.brand.hexLabel': 'hexadecimal: igual en los dos idiomas',
  // Nombres propios, ejemplos y formatos.
  'clients.notif.extraPhonesPh': 'ejemplo de teléfonos',
  'ui.table.export.xlsx': 'nombre del formato',
  'integrations.format.kinds.EXCEL': 'nombre del formato',
  'system.settings.region.tz.America/Anchorage': 'nombre propio de la zona horaria',
}

/** Textos cuyas llaves son literales (no marcadores de t()) y por eso se traducen distinto en cada idioma. */
const LITERAL_BRACES: Record<string, string> = {
  'integrations.hooks.verifyHelp': 'muestra el formato de la firma «{X-Teikem-Timestamp}.{cuerpo}»; t() no recibe parámetros aquí',
}

describe('paridad de es.json y en.json', () => {
  it('toda clave de es.json existe en en.json', () => {
    expect(Object.keys(ES).filter((k) => !(k in EN))).toEqual([])
  })

  it('toda clave de en.json existe en es.json', () => {
    expect(Object.keys(EN).filter((k) => !(k in ES))).toEqual([])
  })

  it('los marcadores {nombre} coinciden entre idiomas', () => {
    const diff = Object.keys(ES)
      .filter((k) => k in EN && !(k in LITERAL_BRACES))
      .filter((k) => placeholders(ES[k]).join(',') !== placeholders(EN[k]).join(','))
      .map((k) => `${k}: es {${placeholders(ES[k]).join(',')}} / en {${placeholders(EN[k]).join(',')}}`)
    expect(diff).toEqual([])
  })

  it('ningún texto en inglés queda igual al español (más de 12 caracteres) sin excepción declarada', () => {
    const same = Object.keys(ES).filter((k) => EN[k] === ES[k] && ES[k].length > 12 && !(k in SAME_IN_BOTH))
    expect(same.map((k) => `${k}: ${ES[k]}`)).toEqual([])
  })

  it('las excepciones siguen vigentes (no quedan entradas viejas en las listas)', () => {
    expect(Object.keys(SAME_IN_BOTH).filter((k) => EN[k] !== ES[k] || ES[k] === undefined)).toEqual([])
    expect(Object.keys(LITERAL_BRACES).filter((k) => ES[k] === undefined || placeholders(ES[k]).join() === placeholders(EN[k] ?? '').join())).toEqual([])
  })
})
