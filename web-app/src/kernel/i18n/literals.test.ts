/// <reference types="node" />
// Plan de mensajes bilingües, F8 (6.6): escáner de textos en español escritos directo en el código de producción. Recorre los
// .ts/.tsx de src (sin pruebas, ayudas de prueba, ni los JSON de i18n) con el analizador de TypeScript, así los comentarios
// nunca cuentan, y falla ante texto visible en español fuera de t('clave'): texto JSX, atributos visibles (title,
// placeholder, aria-label, alt, label), argumentos de toast/alert/confirm/doc.text y cualquier otra cadena que claramente
// sea una frase en español. Las excepciones van en la lista de abajo, cada una con su porqué (y se quitan si ya no aplican).
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

const ROOT = resolve(__dirname, '../../..')
const SRC = join(ROOT, 'src')

/** Archivos de prueba y ayudas que solo cargan las pruebas (datos simulados del API). */
const NOT_PRODUCTION = /(\.test\.tsx?|\.d\.ts|test-setup\.ts|Mock\.ts|TestKit\.tsx?|TestApi\.ts)$/

function productionFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) {
      if (name !== '__tests__') productionFiles(path, out)
    } else if (/\.tsx?$/.test(name) && !NOT_PRODUCTION.test(name)) out.push(path)
  }
  return out
}

const ACCENT = /[áéíóúñü¿¡]/i
/** Palabras funcionales del español que casi no aparecen en inglés ni en identificadores. */
const SPANISH_WORDS = new Set([
  'de', 'del', 'la', 'las', 'los', 'el', 'que', 'para', 'con', 'sin', 'una', 'por', 'al', 'es', 'se', 'su', 'sus', 'hay',
  'este', 'esta', 'desde', 'hasta', 'como', 'pero', 'cuando', 'donde', 'y', 'o', 'u', 'un', 'lo', 'le', 'les', 'ya',
])

function words(text: string): string[] {
  return text.toLowerCase().match(/[a-záéíóúñü]+/g) ?? []
}

/** Palabras funcionales que no existen en inglés: con una basta en una frase de tres o más palabras sueltas. */
const STRONG_SPANISH = new Set(['de', 'del', 'las', 'los', 'que', 'para', 'con', 'una', 'por', 'desde', 'hasta', 'debe'])

/** Palabras sueltas de la frase (separadas por espacios, sin signos); `rcp-asn-del` o `a.b.c` no cuentan como palabras. */
function plainWords(text: string): string[] {
  return text
    .toLowerCase()
    .split(/\s+/)
    .map((x) => x.replace(/^[.,;:¿?¡!«»()"']+|[.,;:¿?¡!«»()"']+$/g, ''))
    .filter((x) => /^[a-záéíóúñü]+$/.test(x))
}

/**
 * Frase en español sin lugar a dudas: lleva tilde/ñ/¿¡ en una palabra, dos palabras funcionales en tres o más palabras,
 * o una palabra funcional que no existe en inglés en una frase de tres o más palabras sueltas.
 */
function clearlySpanish(text: string): boolean {
  const w = words(text)
  if (w.some((x) => x.length >= 3 && ACCENT.test(x))) return true
  if (w.length >= 3 && w.filter((x) => SPANISH_WORDS.has(x)).length >= 2) return true
  const plain = plainWords(text)
  return plain.length >= 3 && plain.some((x) => STRONG_SPANISH.has(x))
}

/**
 * Palabras de la interfaz y de los ejemplos que solo existen en español (sin tilde, así que la regla de tildes no las ve).
 * Solo cuentan en lugares visibles: un ejemplo de placeholder en español también se ve en inglés.
 */
const SPANISH_VOCAB = new Set([
  'orden', 'ordenes', 'cliente', 'clientes', 'pueblo', 'entrada', 'salida', 'mostrador', 'importes', 'entregas', 'sistema',
  'empresa', 'miempresa', 'logistica', 'guardar', 'cancelar', 'buscar', 'cerrar', 'nuevo', 'nueva', 'eliminar', 'editar',
  'agregar', 'generados', 'factura', 'fecha', 'nombre', 'correo', 'conduce', 'consignatario', 'chofer', 'camion', 'pagina',
])

/** En un lugar visible basta menos: una tilde, una palabra que solo es española, o una palabra funcional en dos o más palabras. */
function visibleSpanish(text: string): boolean {
  const w = words(text)
  if (w.some((x) => ACCENT.test(x) && /[a-z]/.test(x))) return true
  if (w.some((x) => SPANISH_VOCAB.has(x))) return true
  return w.length >= 2 && w.some((x) => SPANISH_WORDS.has(x) && x.length > 1)
}

/**
 * `throw new Error('Componente: …')` o un mensaje que nombra un componente (`… dentro de <Field>`): invariante de
 * programación (falta un proveedor, índice fuera de rango); solo lo ve quien programa.
 */
const INVARIANT = /^[A-Z][A-Za-z0-9]+: |<[A-Z]\w*/

const VISIBLE_ATTRS = new Set(['title', 'placeholder', 'aria-label', 'alt', 'label', 'aria-description', 'aria-valuetext', 'aria-roledescription'])
/** Llamadas cuyo argumento de texto lo ve la persona: avisos, diálogos del navegador y texto de un PDF (jsPDF). */
const VISIBLE_CALLS = /^(toast(\.\w+)?|alert|confirm|prompt|window\.(alert|confirm|prompt)|\w+\.text|\w+\.setTitle)$/
/** Llamadas cuyo primer argumento es una clave del diccionario, no un texto. */
const KEY_CALLS = /^(t|translate|tr|i18n\.t)$/

interface Exception {
  file: string
  /** Fragmento del texto que se permite. */
  text: string
  why: string
}

/**
 * Excepciones justificadas. Cada una se revisa: si el texto ya no existe la prueba lo dice, para que la lista no crezca
 * con entradas viejas.
 */
const BRAND_MIRROR = 'validateBrandingJson: espejo del validador del servidor con sus mismos mensajes (vectores compartidos en brandVectors.test.ts); ninguna pantalla muestra ese mensaje'

const EXCEPTIONS: Exception[] = [
  {
    file: 'src/features/clients/addressRules.ts',
    text: 'Dirección física',
    why: 'dato que se guarda (nombre interno de la localización física/postal, que nadie edita); no es texto de pantalla',
  },
  { file: 'src/features/clients/addressRules.ts', text: 'Dirección postal', why: 'ídem: nombre interno guardado en la base' },
  {
    file: 'src/features/fleet/fleetRules.ts',
    text: 'Certificación (.*) vencida el',
    why: 'patrón que reconoce el texto que devuelve el servidor (y la traducción se hace al mostrarlo)',
  },
  { file: 'src/features/fleet/fleetRules.ts', text: 'Certificación (.*) vence el', why: 'ídem: patrón del texto del servidor' },
  { file: 'src/kernel/ui/brandTheme.ts', text: 'del texto atenuado', why: BRAND_MIRROR },
  { file: 'src/kernel/ui/brandTheme.ts', text: 'del color de', why: BRAND_MIRROR },
  { file: 'src/kernel/ui/brandTheme.ts', text: 'Los colores de', why: BRAND_MIRROR },
  { file: 'src/kernel/ui/brandTheme.ts', text: 'La marca ', why: BRAND_MIRROR },
  { file: 'src/kernel/ui/brandTheme.ts', text: 'El campo ', why: BRAND_MIRROR },
  { file: 'src/kernel/ui/brandTheme.ts', text: 'El color ', why: BRAND_MIRROR },
  { file: 'src/kernel/ui/brandTheme.ts', text: 'El contraste ', why: BRAND_MIRROR },
  {
    file: 'src/kernel/dsl/RuleEvaluator.ts',
    text: 'Operador de filtro desconocido',
    why: 'espejo de RuleEvaluator.cs (mismos vectores de prueba); solo salta con un filtro mal armado en el código, no por algo que escriba la persona',
  },
  {
    file: 'src/kernel/ui/orderLabelLayout.ts',
    text: 'Farmacia Las Marías',
    why: 'nombre propio de los datos de muestra de la vista previa del label',
  },
]

interface Finding {
  file: string
  line: number
  where: string
  text: string
}

function callName(expr: ts.Expression, sf: ts.SourceFile): string {
  return expr.getText(sf).replace(/\s+/g, '')
}

function scanFile(path: string): Finding[] {
  return scanSource(relative(ROOT, path).split('\\').join('/'), readFileSync(path, 'utf8'))
}

function scanSource(file: string, source: string): Finding[] {
  const path = file
  const sf = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, path.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  const found: Finding[] = []
  const add = (node: ts.Node, where: string, text: string) =>
    found.push({ file, line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1, where, text })

  const literalText = (n: ts.Node): string | null => {
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) return n.text
    if (ts.isTemplateExpression(n)) return [n.head.text, ...n.templateSpans.map((s) => s.literal.text)].join(' ')
    return null
  }

  /** Dónde está una cadena: visible (atributo, llamada visible), clave del diccionario, par bilingüe o código. */
  const context = (n: ts.Node): 'visible' | 'skip' | 'code' => {
    const p = n.parent
    if (ts.isImportDeclaration(p) || ts.isExportDeclaration(p) || ts.isLiteralTypeNode(p) || ts.isExternalModuleReference(p)) return 'skip'
    if (ts.isNewExpression(p) && p.expression.getText(sf) === 'Error' && INVARIANT.test(literalText(n) ?? '')) return 'skip'
    // { es: '…', en: '…' } o nameEs/nameEn: el texto en español va junto a su traducción.
    if (ts.isPropertyAssignment(p) && p.initializer === n) {
      const key = p.name.getText(sf).replace(/['"]/g, '')
      if (key === 'es' || /Es$/.test(key)) return 'skip'
    }
    let cur: ts.Node = n
    let up: ts.Node = p
    // sube por expresiones que solo combinan el texto (a ? 'x' : 'y', 'x' + y, (…))
    while (ts.isConditionalExpression(up) || ts.isBinaryExpression(up) || ts.isParenthesizedExpression(up) || ts.isJsxExpression(up)) {
      cur = up
      up = up.parent
    }
    if (ts.isJsxAttribute(up)) return VISIBLE_ATTRS.has(up.name.getText(sf)) ? 'visible' : 'code'
    if (ts.isJsxElement(up) || ts.isJsxFragment(up)) return 'visible'
    if (ts.isCallExpression(up) && up.arguments.includes(cur as ts.Expression)) {
      const name = callName(up.expression, sf)
      if (KEY_CALLS.test(name) && up.arguments[0] === cur) return 'skip'
      if (VISIBLE_CALLS.test(name)) return 'visible'
    }
    return 'code'
  }

  const visit = (n: ts.Node) => {
    if (ts.isJsxText(n)) {
      const text = n.text.replace(/\s+/g, ' ').trim()
      if (text && visibleSpanish(text)) add(n, 'texto JSX', text)
    } else {
      const text = literalText(n)
      if (text !== null) {
        const where = context(n)
        if (where === 'visible' ? visibleSpanish(text) : where === 'code' && clearlySpanish(text)) add(n, where === 'visible' ? 'texto visible' : 'cadena', text)
        if (!ts.isTemplateExpression(n)) return
      }
    }
    ts.forEachChild(n, visit)
  }
  visit(sf)
  return found
}

const isExcepted = (f: Finding) => EXCEPTIONS.some((e) => e.file === f.file && f.text.includes(e.text))

describe('textos en español escritos directo en el código', () => {
  const findings = productionFiles(SRC).flatMap(scanFile)

  it('el escáner reconoce los casos que debe atrapar y deja pasar identificadores y claves', () => {
    const sample = [
      "const a = <p title=\"Lista de órdenes\">Hola, ¿cómo está?</p>",
      "const b = <Field label={t('orders.title')} placeholder=\"SKU-000\" />",
      "toast.error('No se pudo guardar la orden.')",
      "doc.text('Página 1', 10, 10)",
      "const c = { es: 'Índigo', en: 'Indigo' }",
      "// comentario: la orden de la semana no cuenta",
      "const d = cond ? 'PENDING_PICKUP' : 'orders.list.title'",
      "throw new Error(`La variante ${n} no tiene condición`)",
      "throw new Error('OrderPanel: falta el contexto de la orden')",
      "const e = <input placeholder=\"https://sistema.cliente.com/api\" aria-label=\"Order Summary\" />",
    ].join('\n')
    expect(scanSource('probe.tsx', sample).map((f) => f.line)).toEqual([1, 1, 3, 4, 8, 10])
    expect(clearlySpanish('No se encontró la orden.')).toBe(true)
    expect(clearlySpanish('La orden de la semana')).toBe(true)
    expect(clearlySpanish('orders.list.title')).toBe(false)
    expect(clearlySpanish('PENDING_PICKUP')).toBe(false)
    expect(clearlySpanish('Content-Type')).toBe(false)
    expect(clearlySpanish('The order is ready')).toBe(false)
    expect(clearlySpanish('Archivos de datos')).toBe(true)
    expect(clearlySpanish('rowbtn danger rcp-asn-del')).toBe(false)
    expect(clearlySpanish('tx-la- x')).toBe(false)
    expect(visibleSpanish('Guardar cambios')).toBe(true)
    expect(visibleSpanish('Order Summary')).toBe(false)
    expect(visibleSpanish('Lista de órdenes')).toBe(true)
    expect(visibleSpanish('SKU-000')).toBe(false)
  })

  it('no hay texto visible en español fuera de t()', () => {
    const open = findings.filter((f) => !isExcepted(f)).map((f) => `${f.file}:${f.line} [${f.where}] ${JSON.stringify(f.text.slice(0, 120))}`)
    expect(open).toEqual([])
  })

  it('cada excepción declarada sigue haciendo falta', () => {
    const stale = EXCEPTIONS.filter((e) => !findings.some((f) => f.file === e.file && f.text.includes(e.text))).map((e) => `${e.file}: ${e.text}`)
    expect(stale).toEqual([])
  })
})
