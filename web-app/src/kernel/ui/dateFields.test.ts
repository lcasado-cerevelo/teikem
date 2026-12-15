/// <reference types="node" />
// REGLA DEL DUEÑO — FECHAS (2026-12-11; auditoría en docs/auditoria-campos-de-fecha-2026-12-15.md): todo campo de fecha de la web lleva CALENDARIO como
// ÍCONO junto al campo (nunca un botón con la palabra «Calendario») y tocar el campo vacío lo abre; la hora, su selector. En la web eso es el kit:
// `DateField`/`DateInput` (fecha), `DateTimeField`/`DateTimeInput` (fecha y hora) y `TextInput type="time"` (hora, el selector del navegador).
// Este escáner recorre los .tsx de producción con el analizador de TypeScript (los comentarios no cuentan) y falla ante:
//   1. un `<input>` o `TextInput` de tipo `date`, `datetime-local`, `month` o `week` (el del navegador no usa el formato de la compañía ni abre al tocar);
//   2. un `placeholder` literal con forma de fecha («AAAA-MM-DD», «2026-12-31», «MM/DD/YYYY»): señal de un cuadro de texto libre para una fecha;
//   3. un `<input>`/`TextInput` de texto cuyo `name`/`id` literal dice fecha («expiryDate», «fecha»).
// Además vigila que el kit siga trayendo el ícono y la apertura al tocar. Las excepciones van abajo, cada una con su porqué.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

const ROOT = resolve(__dirname, '../../..')
const SRC = join(ROOT, 'src')
const NOT_PRODUCTION = /(\.test\.tsx?|\.d\.ts|test-setup\.ts|Mock\.ts|TestKit\.tsx?|TestApi\.ts)$/

/**
 * Excepciones declaradas: `archivo:regla` (ruta relativa a web-app, con /) → porqué. Hoy no hay ninguna; si una pantalla de verdad necesita otra cosa,
 * se agrega aquí con su razón (y se quita cuando deje de aplicar).
 */
const EXCEPTIONS: Record<string, string> = {}

const NATIVE_DATE_TYPES = new Set(['date', 'datetime-local', 'month', 'week'])
/** Texto de ejemplo con forma de fecha: AAAA-MM-DD, YYYY/MM/DD, DD.MM.AAAA, 2026-12-31, 12/31/2026… */
const DATE_LIKE = /^\s*((AAAA|YYYY|aaaa|yyyy|\d{4})[-/.](MM|mm|\d{1,2})[-/.](DD|dd|\d{1,2})|(DD|MM|dd|mm|\d{1,2})[-/.](MM|DD|mm|dd|\d{1,2})[-/.](AAAA|YYYY|aaaa|yyyy|\d{4}))\s*$/
const DATE_NAME = /(^|[^a-z])(date|fecha)|Date$|Date[A-Z]|^dob$|birth/i

function productionFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) {
      if (name !== '__tests__') productionFiles(path, out)
    } else if (/\.tsx$/.test(name) && !NOT_PRODUCTION.test(name)) out.push(path)
  }
  return out
}

function literalOf(attr: ts.JsxAttribute): string | null {
  const init = attr.initializer
  if (!init) return null
  if (ts.isStringLiteral(init)) return init.text
  if (ts.isJsxExpression(init) && init.expression && (ts.isStringLiteral(init.expression) || ts.isNoSubstitutionTemplateLiteral(init.expression))) return init.expression.text
  return null
}

interface Finding {
  key: string
  where: string
  what: string
}

function scan(file: string): Finding[] {
  const text = readFileSync(file, 'utf8')
  const rel = relative(ROOT, file).replace(/\\/g, '/')
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const out: Finding[] = []
  const add = (node: ts.Node, rule: string, what: string) => {
    const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1
    out.push({ key: `${rel}:${rule}`, where: `${rel}:${line}`, what })
  }
  const visit = (node: ts.Node) => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText(sf)
      const attrs = new Map<string, string | null>()
      for (const p of node.attributes.properties) if (ts.isJsxAttribute(p)) attrs.set(p.name.getText(sf), literalOf(p))
      const isInput = tag === 'input' || tag === 'TextInput'
      const type = attrs.get('type') ?? null
      if (isInput && type && NATIVE_DATE_TYPES.has(type)) add(node, 'native', `<${tag} type="${type}">: use DateField/DateInput o DateTimeField/DateTimeInput del kit`)
      const placeholder = attrs.get('placeholder')
      if (placeholder && DATE_LIKE.test(placeholder)) add(node, 'placeholder', `placeholder "${placeholder}" con forma de fecha: la fecha va con el DateField del kit`)
      if (isInput && (!attrs.has('type') || type === 'text')) {
        const name = attrs.get('name') ?? attrs.get('id') ?? null
        if (name && DATE_NAME.test(name)) add(node, 'name', `<${tag}> de texto llamado "${name}": si es una fecha, use el DateField del kit`)
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return out
}

describe('regla de fechas: calendario en todo campo de fecha (web)', () => {
  const files = productionFiles(SRC)

  it('ninguna pantalla captura una fecha con un cuadro de texto libre ni con el <input type="date"> del navegador', () => {
    const found = files.flatMap(scan).filter((f) => !(f.key in EXCEPTIONS))
    expect(found.map((f) => `${f.where} — ${f.what}`)).toEqual([])
  })

  it('cada excepción declarada sigue haciendo falta', () => {
    const keys = new Set(files.flatMap(scan).map((f) => f.key))
    expect(Object.keys(EXCEPTIONS).filter((k) => !keys.has(k))).toEqual([])
  })

  it('el kit trae el calendario como ícono y lo abre al tocar el campo; la hora trae su selector', () => {
    const read = (p: string) => readFileSync(join(SRC, p), 'utf8')
    const dateField = read('kernel/ui/DateField.tsx')
    expect(dateField).toMatch(/className="datefield-btn"/)          // el ícono junto al campo
    expect(dateField).toMatch(/aria-label=\{t\('ui\.date\.openCalendar'\)\}/)
    expect(dateField).toMatch(/<svg/)                                // ícono dibujado, no una palabra
    expect(dateField).toMatch(/onClick=\{\(\) => !locked && setOpen\(true\)\}/)   // tocar el campo abre el calendario
    const dateTime = read('kernel/ui/DateTimeField.tsx')
    expect(dateTime).toMatch(/<DateField/)
    expect(dateTime).toMatch(/aria-label=\{t\('ui\.date\.openTime'\)\}/)
    expect(dateTime).toMatch(/type="time"/)
    expect(read('kernel/ui/Form.tsx')).toMatch(/openPickerIfEmpty/)
  })
})
