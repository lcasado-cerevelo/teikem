// Kemi busca (Lote 124): la búsqueda de ayuda sin IA, sobre el manual y la FAQ ya indexados (helpIndex.json, generado por scripts/build-help-index.mjs).
// Es la misma idea que Yudi en SEPHAS: se buscan las palabras de la pregunta (sin acentos ni plurales, sin las palabras vacías), las raras pesan más
// que las comunes (idf), coincidir en el título vale más que en el cuerpo, la FORMA de la pregunta decide el peso de la FAQ frente al manual
// («no me deja» es de la FAQ; «cómo se hace» es del manual) y por debajo de un suelo de calidad Kemi dice que no sabe en vez de adivinar.
// F7 (mensajes bilingües, 2026-12-03): hay un índice en INGLÉS (helpIndex.en.json, de docs/manual/en). Cada índice se arma con las reglas de su idioma: palabras vacías y raíces del
// español o del inglés (`buildIndex(entries, lang)`); el español se queda exactamente como estaba. La pantalla escoge el índice por su idioma (ver brain.ts).

export interface HelpEntry {
  /** 'f' = FAQ, 'm' = manual. */
  k: 'f' | 'm'
  /** Título del apartado o pregunta de la FAQ. */
  t: string
  /** Capítulo o tema donde vive. */
  c: string
  /** Texto limpio (la respuesta). */
  x: string
}

export interface HelpHit {
  entry: HelpEntry
  score: number
}

export type HelpIntent = 'blocked' | 'how' | 'any'

/** Idioma de un índice de ayuda: el de la pantalla reducido a los dos que hay (todo lo que no es inglés busca en español, que es el idioma por omisión). */
export type KemiLang = 'es' | 'en'

export const helpLang = (lang: string | null | undefined): KemiLang => (String(lang ?? '').toLowerCase().startsWith('en') ? 'en' : 'es')

const VACIAS = new Set(
  ('de la el los las un una unos unas y o que no se en a al para con por es son su sus este esta ese esa lo le me mi te tu ha he hay como cuando donde muy mas' +
    ' segun sobre desde hasta entre ante bajo sin sino pero tambien tampoco aun cada ademas asi mientras pues quiero puedo puede hacer hago dime ayuda' +
    ' the of to an and or is are be this that you your it do does how why what where from with about into than then there these those will can should would')
    .split(' '),
)

/** Palabras vacías del inglés: no dicen de qué se trata la pregunta («how do I…», «can you tell me…»). Las de dos letras o menos ya se descartan por largo. */
const VACIAS_EN = new Set(
  ('the and are was were been being this that these those you your yours its does did done how why what which who whom where when from with about into onto than then' +
    ' there here will can could should would may might must shall not yes all any some mine our they them their his her him she want need help please tell know get got' +
    ' just only very also more most much many too way cannot doesn don didn isn aren wasn won couldn shouldn wouldn haven hasn let lets thing things something anything able')
    .split(' '),
)

/** Sin acentos ni mayúsculas, solo letras y números. */
export const norm = (s: string): string =>
  String(s ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9ñ ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

/** Raíz común entre singular y plural (se aplica igual al índice y a la pregunta, así que las dos formas se encuentran). */
const raiz = (w: string): string => {
  let r = w
  if (w.length > 4 && w.endsWith('es')) r = w.slice(0, -2)
  else if (w.length > 3 && w.endsWith('s')) r = w.slice(0, -1)
  // las formas del verbo y del sustantivo comparten el arranque («registro», «registrar», «registrada»; «factura», «facturación»): se compara por los primeros 7 caracteres...
  if (r.length > 7) r = r.slice(0, 7)
  // ...y sin la vocal final, para que «cliente» y «clientes», «entrega» y «entregó» caigan en la misma clave
  if (r.length > 4 && /[aeo]$/.test(r)) r = r.slice(0, -1)
  return r
}

/**
 * Raíz del inglés (un Porter muy recortado, a propósito): plurales («invoices», «deliveries», «boxes»), gerundios y participios («importing», «imported», «cancelled») y la «e» final
 * («change», «changed», «changing» caen en la misma clave). Igual que en español, se aplica al índice y a la pregunta, así que basta con que sea constante.
 */
const raizEn = (w: string): string => {
  let r = w
  if (r.length > 4 && r.endsWith('ies')) r = `${r.slice(0, -3)}y`
  else if (r.length > 4 && r.endsWith('sses')) r = r.slice(0, -2)
  else if (r.length > 4 && /(xes|zes|ches|shes)$/.test(r)) r = r.slice(0, -2)
  else if (r.length > 3 && r.endsWith('s') && !/(ss|us|is)$/.test(r)) r = r.slice(0, -1)
  if (r.length > 5 && r.endsWith('ing')) r = r.slice(0, -3)
  else if (r.length > 4 && r.endsWith('ied')) r = `${r.slice(0, -3)}y`
  else if (r.length > 4 && r.endsWith('ed')) r = r.slice(0, -2)
  // consonante doble al final («stopped», «cancelled», «shipping»), salvo «ss» («address», «access», «pass»)
  if (r.length > 3 && /([b-df-hj-np-rt-z])\1$/.test(r)) r = r.slice(0, -1)
  if (r.length > 4 && r.endsWith('e')) r = r.slice(0, -1)
  if (r.length > 7) r = r.slice(0, 7)
  return r
}

/** Las palabras que cuentan de un texto, ya reducidas a su raíz, con las reglas del idioma (español por omisión). */
export const palabras = (s: string, lang: KemiLang = 'es'): string[] =>
  lang === 'en'
    ? norm(s)
        .split(' ')
        .filter((w) => w.length > 2 && !VACIAS_EN.has(w))
        .map(raizEn)
    : norm(s)
        .split(' ')
        .filter((w) => w.length > 2 && !VACIAS.has(w))
        .map(raiz)

const BLOCKED = /(cannot|can t|won t|doesn t|not working|what does|no me deja|no me permite|no puedo|no se puede|me dice|me sale|dice que|error|falla|bloque|por que no|porque no|rechaz|invalid|no aparece|no encuentro|que significa)/
const HOW = /(^| )(how do|how to|how can|how does|como|de que forma|donde (se|esta|puedo)|para que sirve|pasos|se hace|se crea|se registra|se configura|que es)( |$)/
// las mismas formas en inglés (con la pantalla en inglés se miran además de las de arriba: alguien puede escribir en español con la pantalla en inglés)
const BLOCKED_EN = /(cannot|can t|won t|doesn t|don t|didn t|isn t|aren t|not working|not showing|does not|do not|did not|is not|it says|says|error|fail|invalid|reject|blocked|unable|not allowed|missing|why (is|does|do|can|won|isn|am)|what does .* mean|i get|i got)/
const HOW_EN = /(^| )(how do|how to|how can|how does|how is|where (is|do|can|are)|what is|what are|steps|set up|setup|configure)( |$)/

/** La forma de la pregunta: un fallo («no me deja…», «qué significa…») es de la FAQ y un procedimiento («cómo se hace…») es del manual. */
export function intentOf(question: string, lang: KemiLang = 'es'): HelpIntent {
  const p = norm(question)
  const blocked = BLOCKED.test(p) || (lang === 'en' && BLOCKED_EN.test(p))
  const how = HOW.test(p) || (lang === 'en' && HOW_EN.test(p))
  if (blocked && !how) return 'blocked'
  if (how && !blocked) return 'how'
  return 'any'
}

const WEIGHT: Record<HelpIntent, { f: number; m: number }> = {
  blocked: { f: 1, m: 0.6 },
  how: { f: 0.6, m: 1 },
  any: { f: 0.9, m: 0.9 },
}

/** Por debajo de esto Kemi no contesta con lo que encontró: «no lo sé» es mejor que algo que se parece. */
export const FLOOR = 0.18

interface Prepared {
  entry: HelpEntry
  body: Set<string>
  title: Set<string>
  /** Las palabras del capítulo o tema: los apartados genéricos («Qué hace») se encuentran por el nombre de su capítulo. */
  ctx: Set<string>
  /** Capítulo y tema, normalizados, para el contexto de pantalla. */
  where: string
}

/**
 * Para el índice en ESPAÑOL: las palabras de uso común en inglés se acompañan de su equivalente para que quien pregunta en inglés también encuentre. El índice en inglés no lo usa
 * (sus palabras ya están en inglés y las de más solo bajarían la puntuación).
 */
const GLOSSARY: Record<string, string> = {
  order: 'orden', orders: 'orden', delivery: 'entrega', deliver: 'entrega', delivered: 'entrega', invoice: 'factura', invoices: 'factura', billing: 'facturación', claim: 'reclamación', claims: 'reclamación',
  password: 'contraseña', login: 'entrar acceso', sign: 'entrar acceso', driver: 'chofer', drivers: 'chofer', route: 'ruta', routes: 'ruta', client: 'cliente', clients: 'cliente', customer: 'cliente',
  consignee: 'consignatario', consignees: 'consignatario', warehouse: 'almacén', inventory: 'inventario', stock: 'inventario', return: 'devolución', returns: 'devolución', user: 'usuario', users: 'usuario',
  permission: 'permiso', permissions: 'permiso', report: 'informe', reports: 'informe', rental: 'renta', rentals: 'renta', tax: 'impuesto', taxes: 'impuesto', receipt: 'recibo', receiving: 'recibo',
  count: 'conteo', counting: 'conteo', label: 'etiqueta', labels: 'etiqueta', printer: 'impresora', notification: 'aviso', notifications: 'aviso', alert: 'aviso', alerts: 'aviso', message: 'mensaje',
  messages: 'mensaje', payment: 'pago', payments: 'pago', vehicle: 'vehículo', fleet: 'flota', document: 'documento', documents: 'documento', status: 'estatus', cancel: 'cancelar', create: 'crear',
  register: 'registrar', suspend: 'suspender', reactivate: 'reactivar', account: 'cuenta', profile: 'perfil', language: 'idioma', theme: 'tema', dark: 'oscuro', light: 'claro', error: 'error',
  scan: 'escaneo', pickup: 'pick up', cod: 'cod', sla: 'sla', indicator: 'indicador', indicators: 'indicador', chart: 'gráfico', charts: 'gráfico', email: 'correo', mail: 'correo', device: 'aparato',
  shipping: 'envío', shipment: 'envío', price: 'precio', prices: 'precio', contract: 'contrato', contracts: 'contrato', rate: 'tarifa', rates: 'tarifa', settlement: 'liquidación', dispatch: 'despacho',
}

/** La pregunta con el equivalente en español de las palabras comunes en inglés (si no hay ninguna, queda igual). */
export function expandQuery(question: string): string {
  const extra = norm(question).split(' ').map((w) => GLOSSARY[w]).filter(Boolean)
  return extra.length ? `${question} ${extra.join(' ')}` : question
}

/**
 * Dónde está la persona: palabras (sin acentos) del capítulo o tema del manual que le interesan en cada pantalla; lo documentado de su pantalla sube en el ranking.
 * Cada ruta lleva los temas del manual en español y los del manual en inglés (los nombres de los capítulos de docs/manual/en), porque se comparan con el índice del idioma.
 */
const SCREEN_TOPICS: Array<[string, string[], string[]]> = [
  ['/orders', ['ordenes de transporte', 'estatus de la orden', 'registrar la entrega', 'pick up', 'devolucion de ordenes', 'piezas faltantes'], ['transport shipments', 'transport orders', 'record the delivery', 'pick up', 'shipment return', 'missing pieces']],
  ['/catalog/clients', ['clientes y contratos', 'usuarios de portal'], ['clients and contracts', 'portal users']],
  ['/catalog/consignees', ['consignatarios', 'clientes y contratos'], ['consignees', 'clients and contracts']],
  ['/catalog/drivers', ['flota', 'choferes'], ['fleet', 'drivers']],
  ['/catalog/fleet', ['flota', 'choferes', 'mantenimiento'], ['fleet', 'drivers', 'maintenance']],
  ['/ops/dispatch', ['trips y rutas', 'despacho'], ['trips and routes', 'dispatch']],
  ['/ops/monitor', ['trips y rutas'], ['trips and routes']],
  ['/ops/scan', ['escaneo', 'ordenes de transporte'], ['scan', 'transport shipments']],
  ['/ops/claims', ['reclamaciones', 'piezas faltantes'], ['claims', 'missing pieces']],
  ['/money/cod', ['cod'], ['cod']],
  ['/money/billing', ['facturacion', 'pagos', 'notas de credito'], ['billing', 'payments', 'credit notes']],
  ['/money/driver-pay', ['liquidacion'], ['settlement']],
  ['/money/tax', ['impuestos'], ['taxes']],
  ['/sales-orders', ['ordenes de venta', 'kits', 'backorder'], ['sales orders', 'kits', 'backorder']],
  ['/warehouse/rental', ['rentas'], ['rentals']],
  ['/warehouse', ['inventario y almacen', 'recibo', 'conteo', 'almacen'], ['inventory and warehouse', 'receiving', 'cycle count', 'warehouse']],
  ['/system/users', ['plataforma y seguridad', 'usuarios', 'roles'], ['platform and security', 'users', 'roles']],
  ['/system/jobs', ['trabajos programados'], ['scheduled jobs']],
  ['/system/notifications', ['avisos'], ['notices']],
  ['/system/announcements', ['enviar avisos'], ['send notices']],
  ['/system/printers', ['impresoras y labels'], ['printers and labels']],
  ['/system', ['plataforma y seguridad'], ['platform and security']],
  ['/analytics', ['pulso del dia', 'indicadores', 'vistas'], ['day pulse', 'indicators', 'views']],
  ['/messages', ['mensajeria'], ['internal messaging']],
  ['/', ['pulso del dia'], ['day pulse']],
]

/** Los temas del manual que corresponden a la pantalla donde está la persona (la ruta más específica gana), en el idioma del índice. */
export function screenTopics(pathname: string, lang: KemiLang = 'es'): string[] {
  const p = pathname.replace(/\/+$/, '') || '/'
  const hit = SCREEN_TOPICS.find(([prefix]) => (prefix === '/' ? p === '/' : p === prefix || p.startsWith(`${prefix}/`) || (prefix === '/warehouse/rental' && p.startsWith(prefix))))
  return hit ? hit[lang === 'en' ? 2 : 1] : []
}

/** Lo mismo para el PORTAL del cliente (Lote 218): sus pantallas son otras; los temas son los nombres de capítulos y secciones del manual del cliente (español, inglés). */
const PORTAL_SCREEN_TOPICS: Array<[string, string[], string[]]> = [
  ['/warehouse', ['portal del cliente de almacen', 'almacen'], ['warehouse client portal', 'warehouse']],
  ['/orders', ['nuevo envio', 'como va mi envio', 'app del cliente'], ['new shipment', 'how is my shipment', 'client app']],
  ['/order', ['como va mi envio', 'nuevo envio', 'portal del cliente facturas'], ['how is my shipment', 'new shipment', 'client portal invoices']],
  ['/consignee-notices', ['avisos al consignatario'], ['consignee notices']],
  ['/consignee-messages', ['mensajes'], ['messages']],
  ['/consignee-orders', ['acceso del consignatario'], ['consignee access']],
  ['/notice-prefs', ['portal del cliente facturas', 'avisos'], ['client portal invoices', 'notices']],
  ['/notices', ['portal del cliente facturas', 'avisos'], ['client portal invoices', 'notices']],
  ['/messages', ['mensajes del portal'], ['portal messages']],
  ['/invoices', ['portal del cliente facturas', 'facturas'], ['client portal invoices', 'invoices']],
  ['/invoice', ['portal del cliente facturas', 'facturas'], ['client portal invoices', 'invoices']],
  ['/reports', ['informes', 'portal del cliente facturas'], ['reports', 'client portal invoices']],
  ['/profile', ['portal del cliente facturas', 'acceso seguro'], ['client portal invoices', 'secure access']],
  ['/settings', ['app del cliente', 'acceso seguro', 'idioma y tema'], ['client app', 'secure access', 'language and theme']],
  ['/home', ['app del cliente', 'portal del cliente facturas'], ['client app', 'client portal invoices']],
]

/** Los temas del manual del cliente que corresponden a la pantalla del portal donde está la persona, en el idioma del índice. */
export function portalScreenTopics(pathname: string, lang: KemiLang = 'es'): string[] {
  const p = pathname.replace(/\/+$/, '') || '/'
  const hit = PORTAL_SCREEN_TOPICS.find(([prefix]) => p === prefix || p.startsWith(`${prefix}/`))
  return hit ? hit[lang === 'en' ? 2 : 1] : []
}

export interface HelpIndex {
  size: number
  /** Idioma con el que se armó (palabras vacías y raíces). */
  lang: KemiLang
  search(question: string, limit?: number, skip?: ReadonlySet<HelpEntry>, topics?: readonly string[]): { intent: HelpIntent; hits: HelpHit[] }
}

/** Arma el índice una vez (idf incluido) con las reglas de su idioma; cada pregunta después solo puntúa. */
export function buildIndex(entries: readonly HelpEntry[], lang: KemiLang = 'es'): HelpIndex {
  const words = (s: string) => palabras(s, lang)
  const prepared: Prepared[] = entries.map((entry) => ({ entry, body: new Set(words(`${entry.t} ${entry.c} ${entry.x}`)), title: new Set(words(entry.t)), ctx: new Set(words(entry.c)), where: norm(entry.c) }))
  const df = new Map<string, number>()
  for (const p of prepared) for (const w of p.body) df.set(w, (df.get(w) ?? 0) + 1)
  const n = prepared.length || 1
  const idf = new Map<string, number>()
  for (const [w, c] of df) idf.set(w, Math.log(1 + n / (1 + c)))

  function score(p: Prepared, query: Set<string>): number {
    let body = 0
    let title = 0
    let ctx = 0
    let total = 0
    for (const w of query) {
      const weight = idf.get(w) ?? 1
      total += weight
      if (p.body.has(w)) body += weight
      if (p.title.has(w)) title += weight
      else if (p.ctx.has(w)) ctx += weight
    }
    if (!body && !title) return 0
    return (body + title * 1.6 + ctx * 0.8) / ((total || 1) * 2.6)
  }

  return {
    size: prepared.length,
    lang,
    search(question, limit = 5, skip, topics = []) {
      const query = new Set(lang === 'en' ? words(question) : words(expandQuery(question)))
      const intent = intentOf(question, lang)
      if (query.size === 0) return { intent, hits: [] }
      const w = WEIGHT[intent]
      const scored: HelpHit[] = []
      for (const p of prepared) {
        if (skip?.has(p.entry)) continue
        let s = score(p, query)
        if (!s) continue
        s *= w[p.entry.k]
        // el título ES la pregunta: si coincide palabra por palabra, gana
        if (p.title.size === query.size && [...query].every((q) => p.title.has(q))) s *= 1.5
        // lo documentado de la pantalla donde está la persona sube
        if (topics.length && topics.some((tp) => p.where.includes(tp))) s *= 1.35
        if (s >= FLOOR) scored.push({ entry: p.entry, score: Number(s.toFixed(3)) })
      }
      scored.sort((a, b) => b.score - a.score)
      return { intent, hits: withBothSources(scored, limit) }
    },
  }
}

/** Si los primeros salen todos de una misma fuente, cede el último puesto a la otra (si la hay por encima del suelo): «documentos» a secas es explorar, y eso lo cuenta el manual. */
function withBothSources(scored: HelpHit[], limit: number): HelpHit[] {
  const cut = scored.slice(0, limit)
  if (cut.length < limit) return cut
  if (new Set(cut.map((h) => h.entry.k)).size > 1) return cut
  const other = scored.find((h) => h.entry.k !== cut[0].entry.k)
  return other ? [...cut.slice(0, limit - 1), other] : cut
}
