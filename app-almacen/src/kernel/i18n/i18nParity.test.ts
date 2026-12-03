// F8 (plan de mensajes bilingües): paridad es/en del diccionario y escáner de literales en español en el código de producción.
import * as fs from 'fs'
import * as path from 'path'
import * as ts from 'typescript'

import en from './en.json'
import es from './es.json'

type Dict = { [key: string]: string | Dict }

function flatten(d: Dict, prefix = ''): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(d)) {
    if (typeof v === 'string') out[prefix + k] = v
    else Object.assign(out, flatten(v, `${prefix}${k}.`))
  }
  return out
}

const E = flatten(es as Dict)
const N = flatten(en as Dict)
const placeholders = (s: string) => (s.match(/\{(\w+)\}/g) ?? []).sort().join(',')

/** Textos largos que son iguales en ambos idiomas a propósito: solo marcadores y símbolos, o términos sin traducción. */
const SAME_TEXT_EXCEPTIONS: ReadonlySet<string> = new Set([
  'receive.splitLine', // «{bin} · {qty}»: solo marcadores
  'receive.lineQty', // «{qty} × {sku}»
  'putaway.distLine',
  'dispatch.lineQty',
  'count.openCountTitle',
  'count.foundLineTitle',
  'calc.total', // «Total: {total}» se escribe igual en ambos idiomas
])

describe('paridad es/en del diccionario', () => {
  it('toda clave de es existe en en y al revés', () => {
    expect(Object.keys(E).filter((k) => !(k in N))).toEqual([])
    expect(Object.keys(N).filter((k) => !(k in E))).toEqual([])
  })

  it('los marcadores {nombre} coinciden entre idiomas', () => {
    expect(Object.keys(E).filter((k) => k in N && placeholders(E[k]) !== placeholders(N[k]))).toEqual([])
  })

  it('no hay textos largos en inglés idénticos al español fuera de la lista de excepciones', () => {
    const same = Object.keys(E).filter((k) => N[k] === E[k] && E[k].length > 12 && !SAME_TEXT_EXCEPTIONS.has(k))
    expect(same).toEqual([])
  })
})

// ---- Escáner de literales ----
const SRC = path.resolve(__dirname, '../..')
const TEXT_ATTRS = new Set(['title', 'label', 'placeholder', 'accessibilityLabel', 'accessibilityHint', 'alt', 'aria-label', 'subtitle', 'pressLabel', 'hint', 'message'])
const SPANISH = /[áéíóúñ¿¡]|\b(el|la|los|las|de|del|para|con|sin|por|que|una|un|no|se|su|en|y|o|al|más|este|esta|hay|pendientes?|cancelar|aceptar|guardar|volver|cantidad|posición|producto|error|enviar|escanear|continuar|inicio)\b/i

function listFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) return e.name === '__routeTests__' || e.name === 'node_modules' ? [] : listFiles(p)
    return /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) && !e.name.endsWith('.d.ts') ? [p] : []
  })
}

/** Texto con letras y aspecto de frase en español (con tildes o con palabras vacías del español). */
function looksSpanish(s: string): boolean {
  return /[a-záéíóúñ]/i.test(s) && SPANISH.test(s)
}

/** Excepciones justificadas: «archivo: texto». Ninguna hoy. */
const LITERAL_EXCEPTIONS: ReadonlySet<string> = new Set([])

function scan(file: string): string[] {
  const text = fs.readFileSync(file, 'utf8')
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  const found: string[] = []
  const rel = path.relative(SRC, file)
  const report = (node: ts.Node, s: string) => {
    const key = `${rel}: ${s.trim()}`
    if (!LITERAL_EXCEPTIONS.has(key)) found.push(`${rel}:${sf.getLineAndCharacterOfPosition(node.getStart()).line + 1} ${s.trim()}`)
  }
  const strOf = (n: ts.Node | undefined): string | null =>
    n && (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) ? n.text : null
  const visit = (node: ts.Node) => {
    if (ts.isJsxText(node)) {
      const s = node.text.replace(/\s+/g, ' ').trim()
      if (s && looksSpanish(s)) report(node, s)
    } else if (ts.isJsxAttribute(node) && TEXT_ATTRS.has(node.name.getText())) {
      const init = node.initializer
      const s = init && ts.isStringLiteral(init) ? init.text : init && ts.isJsxExpression(init) ? strOf(init.expression) : null
      if (s && looksSpanish(s)) report(node, s)
    } else if (ts.isCallExpression(node) && /^(Alert\.alert|alert)$/.test(node.expression.getText())) {
      node.arguments.slice(0, 2).forEach((a) => {
        const s = strOf(a)
        if (s && looksSpanish(s)) report(a, s)
      })
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return found
}

describe('literales en español en el código de producción', () => {
  it('ninguna pantalla escribe texto visible en español sin pasar por t()', () => {
    expect(listFiles(SRC).flatMap(scan)).toEqual([])
  })
})
