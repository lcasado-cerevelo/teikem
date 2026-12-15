// REGLA DEL DUEÑO — FECHAS (2026-12-11; auditoría en docs/auditoria-campos-de-fecha-2026-12-15.md): todo campo de fecha del portal del cliente lleva
// CALENDARIO como ÍCONO (nunca un botón con la palabra «Calendario») y tocar el campo vacío lo abre. En esta app eso es `DateInput` del kit (teléfono:
// CalendarModal dibujado sin módulo nativo; web: el <input type="date"> del navegador). El escáner recorre los .tsx de producción con el analizador de
// TypeScript (los comentarios no cuentan) y falla ante: un `placeholder` literal con forma de fecha; un `Field`/`TextInput` cuya etiqueta es una clave de
// fecha (`…date…`, `…expiry…`); o un `<input type="date|datetime-local|month|week">` fuera del kit. Excepciones abajo, cada una con su porqué.
import * as ts from 'typescript'

import { inRange, isIsoDay, monthGrid, shiftMonth, todayIso, typedDate, viewOf } from './calendarGrid'

type Entry = { name: string; isDirectory(): boolean }
declare const __dirname: string
declare function require(name: string): unknown
const fs = require('fs') as { readdirSync(d: string, o: { withFileTypes: true }): Entry[]; readFileSync(p: string, e: 'utf8'): string }
const path = require('path') as { resolve(...p: string[]): string; join(...p: string[]): string; relative(a: string, b: string): string; sep: string }

const SRC = path.resolve(__dirname, '../..')

/** Excepciones declaradas: `archivo:regla` (relativo a src, con /) → porqué. */
const EXCEPTIONS: Record<string, string> = {
  // el propio campo de fecha del kit: el ejemplo «AAAA-MM-DD» dice cómo escribirla a mano, junto al ícono del calendario
  'kernel/ui/DateInput.tsx:placeholder': 'kit: orden para escribir la fecha, con el calendario al lado',
  // el campo de la web del kit ES el <input type="date"> del navegador (calendario con ícono; tocarlo vacío lo abre con showPicker)
  'kernel/ui/DateInput.web.tsx:native': 'kit (web): el calendario del navegador',
}

const NATIVE = new Set(['date', 'datetime-local', 'month', 'week'])
const DATE_LIKE = /^\s*((AAAA|YYYY|aaaa|yyyy|\d{4})[-/.](MM|mm|\d{1,2})[-/.](DD|dd|\d{1,2})|(DD|MM|dd|mm|\d{1,2})[-/.](MM|DD|mm|dd|\d{1,2})[-/.](AAAA|YYYY|aaaa|yyyy|\d{4}))\s*$/
const DATE_KEY = /(^|\.)(\w*[dD]ate\w*|\w*[eE]xpiry\w*|from|to)$/

function files(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) return e.name === 'test-mocks' || e.name === 'node_modules' ? [] : files(p)
    return /\.tsx$/.test(e.name) && !/\.test\.tsx$/.test(e.name) ? [p] : []
  })
}

function literal(init: ts.JsxAttributeValue | undefined): string | null {
  if (!init) return null
  if (ts.isStringLiteral(init)) return init.text
  if (ts.isJsxExpression(init) && init.expression && (ts.isStringLiteral(init.expression) || ts.isNoSubstitutionTemplateLiteral(init.expression))) return init.expression.text
  return null
}

/** Clave de t('…') de una etiqueta (`label={t('create.exit.date')}`), o null. */
function tKey(init: ts.JsxAttributeValue | undefined): string | null {
  if (!init || !ts.isJsxExpression(init) || !init.expression || !ts.isCallExpression(init.expression)) return null
  const call = init.expression
  const arg = call.arguments[0]
  return call.expression.getText() === 't' && arg && ts.isStringLiteral(arg) ? arg.text : null
}

function scan(file: string): { key: string; where: string }[] {
  const rel = path.relative(SRC, file).split(path.sep).join('/')
  const text = fs.readFileSync(file, 'utf8')
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const out: { key: string; where: string }[] = []
  const add = (node: ts.Node, rule: string, what: string) => out.push({ key: `${rel}:${rule}`, where: `${rel}:${sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1} ${what}` })
  const visit = (node: ts.Node) => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText(sf)
      const attrs = new Map<string, ts.JsxAttributeValue | undefined>()
      for (const p of node.attributes.properties) if (ts.isJsxAttribute(p)) attrs.set(p.name.getText(sf), p.initializer)
      const type = literal(attrs.get('type'))
      if (tag === 'input' && type && NATIVE.has(type)) add(node, 'native', `<input type="${type}">: use DateInput del kit`)
      const ph = literal(attrs.get('placeholder'))
      if (ph && DATE_LIKE.test(ph)) add(node, 'placeholder', `placeholder "${ph}" con forma de fecha: use DateInput del kit`)
      if (tag === 'Field' || tag === 'TextInput') {
        const key = tKey(attrs.get('label')) ?? tKey(attrs.get('accessibilityLabel'))
        if (key && DATE_KEY.test(key)) add(node, 'label', `${tag} de texto para «${key}»: use DateInput del kit`)
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return out
}

describe('regla de fechas: calendario en todo campo de fecha (portal del cliente)', () => {
  const all = files(SRC).flatMap(scan)

  it('ningún campo de fecha es un cuadro de texto libre', () => {
    expect(all.filter((f) => !(f.key in EXCEPTIONS)).map((f) => f.where)).toEqual([])
  })

  it('cada excepción declarada sigue haciendo falta', () => {
    const keys = new Set(all.map((f) => f.key))
    expect(Object.keys(EXCEPTIONS).filter((k) => !keys.has(k))).toEqual([])
  })

  it('el campo del kit trae el ícono del calendario y lo abre al tocar el campo vacío', () => {
    const phone = fs.readFileSync(path.join(SRC, 'kernel/ui/DateInput.tsx'), 'utf8')
    expect(phone).toMatch(/name="calendar-outline"/)
    expect(phone).toMatch(/onPressIn=\{\(\) => \{\s*if \(value === ''\) show\(\)/)
    expect(phone).toMatch(/<CalendarModal/)
    const web = fs.readFileSync(path.join(SRC, 'kernel/ui/DateInput.web.tsx'), 'utf8')
    expect(web).toMatch(/type="date"/)
    expect(web).toMatch(/showPicker\(\)/)
  })
})

describe('calendario (reglas puras)', () => {
  it('cuadrícula de diciembre de 2026 empezando en domingo', () => {
    const g = monthGrid(2026, 11, 0)
    expect(g[0].slice(0, 3)).toEqual([null, null, '2026-12-01'])   // el 1 de diciembre de 2026 es martes: con domingo al inicio, 2 casillas vacías
    expect(g.flat().filter(Boolean)).toHaveLength(31)
    expect(g.every((w) => w.length === 7)).toBe(true)
  })
  it('mover de mes, límites y días válidos', () => {
    expect(shiftMonth(2026, 11, 1)).toEqual({ year: 2027, month: 0 })
    expect(shiftMonth(2026, 0, -1)).toEqual({ year: 2025, month: 11 })
    expect(inRange('2026-12-15', '2026-12-15', null)).toBe(true)
    expect(inRange('2026-12-14', '2026-12-15', null)).toBe(false)
    expect(inRange('2026-12-16', null, '2026-12-15')).toBe(false)
    expect(isIsoDay('2026-02-30')).toBe(false)
    expect(isIsoDay('2028-02-29')).toBe(true)
    expect(viewOf('2027-03-09')).toEqual({ year: 2027, month: 2 })
    expect(viewOf('', new Date(2026, 11, 15))).toEqual({ year: 2026, month: 11 })
    expect(todayIso(new Date(2026, 11, 15, 23, 30))).toBe('2026-12-15')
  })
  it('lo escrito a mano: solo números y los guiones se ponen solos', () => {
    expect(typedDate('20261231')).toBe('2026-12-31')
    expect(typedDate('2026-12-31')).toBe('2026-12-31')
    expect(typedDate('202612')).toBe('2026-12')
    expect(typedDate('2026/1')).toBe('2026-1')
    expect(typedDate('abc')).toBe('')
  })
})
