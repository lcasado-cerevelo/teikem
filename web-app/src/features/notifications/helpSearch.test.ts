// Lote 124 — la búsqueda de Kemi sin IA: palabras sin acentos ni plurales, intención por la forma de la pregunta, suelo de calidad y búsqueda "por otro lado".
import { describe, expect, it } from 'vitest'
import idx from './helpIndex.json'
import { buildIndex, expandQuery, intentOf, norm, palabras, screenTopics, type HelpEntry } from './helpSearch'

const e = (k: 'f' | 'm', t: string, x: string, c = 'Capítulo'): HelpEntry => ({ k, t, c, x })
const small = buildIndex([
  e('m', 'Cambio de contraseña', 'Cómo cambiar la contraseña desde el perfil: Mi perfil, Cambiar contraseña, escriba la actual y la nueva.'),
  e('f', '¿Qué significa "Credenciales inválidas."?', 'El correo no existe o la contraseña es incorrecta; el mensaje es el mismo a propósito.'),
  e('m', 'Registrar la entrega', 'El personal registra que una orden se entregó sin esperar a la app del chofer; queda el comprobante.'),
  e('m', 'Facturas', 'Las facturas del cliente se ven en su portal, de solo lectura.'),
])

describe('palabras', () => {
  it('sin acentos, sin palabras vacías, sin plurales y con las formas del verbo juntas', () => {
    expect(norm('¿Cómo ENTREGÓ la Órden?')).toBe('como entrego la orden')
    expect(palabras('Los clientes pagan facturas')).toEqual(['client', 'pagan', 'factur'])
    expect(palabras('registro')[0]).toBe(palabras('registrar')[0])
    expect(palabras('suspendo')[0]).toBe(palabras('suspender')[0])
    expect(palabras('contrato')[0]).not.toBe(palabras('contraseña')[0])
  })
})

describe('intentOf', () => {
  it('un fallo es de la FAQ, un procedimiento es del manual', () => {
    expect(intentOf('no me deja entrar')).toBe('blocked')
    expect(intentOf('qué significa credenciales inválidas')).toBe('blocked')
    expect(intentOf('cómo se hace un pick up')).toBe('how')
    expect(intentOf('facturas')).toBe('any')
  })
})

describe('búsqueda', () => {
  it('encuentra por las palabras de la pregunta, sin importar plurales ni acentos', () => {
    expect(small.search('como cambio mi contrasena').hits[0].entry.t).toBe('Cambio de contraseña')
    expect(small.search('credenciales invalidas').hits[0].entry.k).toBe('f')
    expect(small.search('quiero registrar una entrega').hits[0].entry.t).toBe('Registrar la entrega')
    expect(small.search('facturas').hits[0].entry.t).toBe('Facturas')
  })
  it('sin nada parecido no contesta (el suelo de calidad): "no lo sé" es una respuesta', () => {
    expect(small.search('xyzzy plugh').hits).toEqual([])
    expect(small.search('de la el').hits).toEqual([])
  })
  it('"por otro lado": salta lo que ya mostró', () => {
    const first = small.search('contraseña correo', 1).hits[0].entry
    const second = small.search('contraseña correo', 5, new Set([first])).hits
    expect(second.some((h) => h.entry === first)).toBe(false)
  })
})

describe('con el manual y la FAQ de verdad', () => {
  const all = idx as HelpEntry[]
  const real = buildIndex(all)
  it('el índice trae FAQ y manual', () => {
    expect(real.size).toBeGreaterThan(2000)
    expect(all.some((x) => x.k === 'f')).toBe(true)
    expect(all.some((x) => x.k === 'm')).toBe(true)
  })
  it.each([
    ['cómo cambio mi contraseña', 'contraseña'],
    ['no me deja entrar credenciales inválidas', 'Credenciales inválidas'],
    ['qué es el SLA en riesgo', 'SLA en riesgo'],
    ['COD sin cuadrar', 'COD'],
  ])('«%s» trae algo sobre «%s» entre las primeras opciones', (q, word) => {
    const hits = real.search(q).hits
    expect(hits.length).toBeGreaterThan(0)
    expect(hits.some((h) => (h.entry.t + h.entry.x).toLowerCase().includes(word.toLowerCase()))).toBe(true)
  })
  it('algo que no existe responde vacío', () => {
    expect(real.search('xyzzy plugh').hits).toEqual([])
  })
})

describe('inglés y pantalla', () => {
  it('las palabras comunes en inglés se acompañan de su equivalente en español', () => {
    expect(expandQuery('how do I change my password')).toContain('contraseña')
    expect(expandQuery('cambiar contraseña')).toBe('cambiar contraseña')
    expect(intentOf('how do I register a delivery')).toBe('how')
    expect(small.search('how do I change my password').hits[0].entry.t).toBe('Cambio de contraseña')
    expect(small.search('invoices').hits[0].entry.t).toBe('Facturas')
  })
  it('la pantalla donde está la persona sube lo documentado de ella', () => {
    expect(screenTopics('/orders/abc')).toContain('ordenes de transporte')
    expect(screenTopics('/warehouse/rentals/1')).toEqual(['rentas'])
    expect(screenTopics('/warehouse/products')).toContain('inventario y almacen')
    expect(screenTopics('/nada/raro')).toEqual([])
    const ctx = buildIndex([
      { k: 'm', t: 'Cancelar', c: 'Rentas (submódulo de Almacén)', x: 'Cómo cancelar una renta antes del despacho del equipo.' },
      { k: 'm', t: 'Cancelar', c: 'Órdenes de transporte', x: 'Cómo cancelar una orden antes del despacho del equipo.' },
    ])
    const plain = ctx.search('cancelar despacho')
    const onOrders = ctx.search('cancelar despacho', 5, undefined, screenTopics('/orders'))
    expect(onOrders.hits[0].entry.c).toBe('Órdenes de transporte')
    expect(onOrders.hits[0].score).toBeGreaterThan(plain.hits.find((h) => h.entry.c === 'Órdenes de transporte')!.score)
  })
})

// F7 (mensajes bilingües): el índice en INGLÉS, con palabras vacías y raíces del inglés; el español no cambia (las pruebas de arriba siguen igual).
import idxEn from './helpIndex.en.json'
import { helpLang } from './helpSearch'

describe('inglés: palabras, raíces e intención', () => {
  it('el idioma de la pantalla se reduce a los dos índices que hay', () => {
    expect(helpLang('en')).toBe('en')
    expect(helpLang('en-US')).toBe('en')
    expect(helpLang('es')).toBe('es')
    expect(helpLang('')).toBe('es')
    expect(helpLang(undefined)).toBe('es')
  })
  it('sin palabras vacías y con las formas del verbo y el plural juntos', () => {
    expect(palabras('How do I change my password?', 'en')).toEqual(palabras('password change', 'en').reverse())
    expect(palabras('importing invoices', 'en')).toEqual(palabras('imported invoice', 'en'))
    expect(palabras('deliveries', 'en')).toEqual(palabras('delivered', 'en'))
    expect(palabras('cancelled', 'en')).toEqual(palabras('cancel', 'en'))
    expect(palabras('shipping', 'en')[0]).toBe(palabras('ship', 'en')[0])
    expect(palabras('addresses', 'en')).toEqual(palabras('address', 'en'))
    expect(palabras('the of and what where can you', 'en')).toEqual([])
    // el español sigue con sus reglas aunque exista el inglés
    expect(palabras('Los clientes pagan facturas')).toEqual(['client', 'pagan', 'factur'])
  })
  it('un fallo es de la FAQ, un procedimiento es del manual, también en inglés', () => {
    expect(intentOf("why can't I sign in", 'en')).toBe('blocked')
    expect(intentOf('it says invalid credentials', 'en')).toBe('blocked')
    expect(intentOf('how do I import shipments', 'en')).toBe('how')
    expect(intentOf('where is the send log', 'en')).toBe('how')
    expect(intentOf('invoices', 'en')).toBe('any')
  })
  it('el índice en inglés no mezcla el glosario al español (bajaría la puntuación)', () => {
    const en = buildIndex([e('m', 'Password change', 'How to change the password from the profile: My profile, Change password.')], 'en')
    expect(en.lang).toBe('en')
    expect(en.search('how do I change my password').hits[0].score).toBeGreaterThan(0.9)
    expect(en.search('xyzzy plugh').hits).toEqual([])
  })
  it('los temas de pantalla también salen en inglés', () => {
    expect(screenTopics('/orders/abc', 'en')).toContain('transport shipments')
    expect(screenTopics('/warehouse/rentals/1', 'en')).toEqual(['rentals'])
    expect(screenTopics('/orders/abc')).toContain('ordenes de transporte')
  })
})

describe('con el manual y la FAQ en inglés de verdad (docs/manual/en)', () => {
  const all = idxEn as HelpEntry[]
  const real = buildIndex(all, 'en')
  it('el índice en inglés trae FAQ y manual completos, como el español', () => {
    expect(real.size).toBeGreaterThan(2000)
    expect(all.some((x) => x.k === 'f')).toBe(true)
    expect(all.some((x) => x.k === 'm')).toBe(true)
    // está en inglés: los capítulos se llaman como en docs/manual/en
    expect(all.some((x) => x.c.startsWith('Platform and security'))).toBe(true)
    expect(all.some((x) => x.c.startsWith('Plataforma y seguridad'))).toBe(false)
  })
  it.each([
    ['how do I change the language', /language/i],
    ['how do I change my preferred language', /preferred language/i],
    ['how do I send a notice to all users', /send notices/i],
    ['send an announcement in English', /announcements in spanish and english/i],
    ['how do I import shipments', /import/i],
    ['how do I change my password', /password change/i],
    ['I forgot my password', /forgot/i],
    ['how do I cancel an order', /cancel/i],
    ['record the delivery from the web', /record the delivery/i],
    ['print labels', /labels/i],
    ['COD reconciliation', /COD/],
    ['invoices to QuickBooks', /QuickBooks/],
    ['what does invalid credentials mean', /invalid credentials/i],
    ['what is SLA at risk', /SLA at risk/],
    ['how do I talk to Kemi with my voice', /talk/i],
    ['driver settlement', /driver settlement/i],
  ])('«%s» trae %s entre las primeras opciones', (q, re) => {
    const hits = real.search(q).hits
    expect(hits.length).toBeGreaterThan(0)
    expect(hits.some((h) => re.test(`${h.entry.t} ${h.entry.c}`))).toBe(true)
  })
  it('lo que no existe responde vacío', () => {
    expect(real.search('xyzzy plugh').hits).toEqual([])
  })
})
