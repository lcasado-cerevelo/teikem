// REGLA DEL DUEÑO — FECHAS (2026-12-11; auditoría en docs/auditoria-campos-de-fecha-2026-12-15.md): en el aparato de almacén toda fecha se sigue escribiendo
// con el teclado (lector y teclado físico del Zebra), y ADEMÁS lleva el calendario como BOTÓN CON ÍCONO junto al campo (CalendarButton; nunca un botón con la
// palabra «Calendario») y tocar el campo vacío lo abre (onPressIn). El escáner recorre los .tsx de producción con el analizador de TypeScript (los
// comentarios no cuentan) y falla ante: un `placeholder` literal con forma de fecha; un campo con el ejemplo de fecha de la compañía (`datePlaceholder()`) o
// con una etiqueta de fecha (`…expiry…`, `…date…`) que no abre el calendario; o un `<input type="date">`. La fecha de RECEPCIÓN es una lista de días (Hoy,
// Ayer…; ReceiptDatePicker) y no un cuadro de texto: no entra en la regla de texto. Excepciones abajo, cada una con su porqué.
import { fireEvent, render, screen } from '@testing-library/react-native'
import * as fs from 'fs'
import * as path from 'path'
import * as ts from 'typescript'

import { inRange, isIsoDay, monthGrid, shiftMonth, viewOf } from '../format/calendarGrid'
import { setLang } from '../i18n/i18n'
import { CalendarButton, CalendarModal } from './CalendarModal'

const SRC = path.resolve(__dirname, '../..')

/** Excepciones declaradas: `archivo:regla` (relativo a src, con /) → porqué. Hoy no hay ninguna. */
const EXCEPTIONS: Record<string, string> = {}

const DATE_LIKE = /^\s*((AAAA|YYYY|aaaa|yyyy|\d{4})[-/.](MM|mm|\d{1,2})[-/.](DD|dd|\d{1,2})|(DD|MM|dd|mm|\d{1,2})[-/.](MM|DD|mm|dd|\d{1,2})[-/.](AAAA|YYYY|aaaa|yyyy|\d{4}))\s*$/
const DATE_KEY = /\.(\w*[eE]xpiry\w*|\w*[dD]ate\w*)$/
/** La fecha de recepción no es un cuadro de texto (lista de días) y sus claves `receive.date*` son textos de esa lista. */
const NOT_A_TEXT_FIELD = /^receive\.date/

function files(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) return e.name === '__routeTests__' || e.name === 'node_modules' ? [] : files(p)
    return /\.tsx$/.test(e.name) && !/\.test\.tsx$/.test(e.name) ? [p] : []
  })
}

function literal(init: ts.JsxAttributeValue | undefined): string | null {
  if (!init) return null
  if (ts.isStringLiteral(init)) return init.text
  if (ts.isJsxExpression(init) && init.expression && (ts.isStringLiteral(init.expression) || ts.isNoSubstitutionTemplateLiteral(init.expression))) return init.expression.text
  return null
}

function tKey(init: ts.JsxAttributeValue | undefined): string | null {
  if (!init || !ts.isJsxExpression(init) || !init.expression || !ts.isCallExpression(init.expression)) return null
  const arg = init.expression.arguments[0]
  return init.expression.expression.getText() === 't' && arg && ts.isStringLiteral(arg) ? arg.text : null
}

const TEXT_FIELDS = new Set(['TextInput', 'KeyboardInput', 'ScanField', 'Field'])

function scan(file: string): { key: string; where: string }[] {
  const rel = path.relative(SRC, file).split(path.sep).join('/')
  const sf = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const out: { key: string; where: string }[] = []
  const add = (node: ts.Node, rule: string, what: string) => out.push({ key: `${rel}:${rule}`, where: `${rel}:${sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1} ${what}` })
  const visit = (node: ts.Node) => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText(sf)
      const attrs = new Map<string, ts.JsxAttributeValue | undefined>()
      for (const p of node.attributes.properties) if (ts.isJsxAttribute(p)) attrs.set(p.name.getText(sf), p.initializer)
      if (tag === 'input' && /^(date|datetime-local|month|week)$/.test(literal(attrs.get('type')) ?? '')) add(node, 'native', '<input type="date">: use CalendarButton/CalendarModal')
      const ph = attrs.get('placeholder')
      const phText = literal(ph)
      if (phText && DATE_LIKE.test(phText)) add(node, 'placeholder', `placeholder "${phText}" con forma de fecha`)
      if (TEXT_FIELDS.has(tag)) {
        const key = tKey(attrs.get('accessibilityLabel')) ?? tKey(attrs.get('label'))
        const isDate = (!!ph && ph.getText(sf).includes('datePlaceholder()')) || (!!key && DATE_KEY.test(key) && !NOT_A_TEXT_FIELD.test(key))
        // un campo de fecha abre el calendario al tocarlo vacío (onPressIn) o lo delega en su ayudante (Field con onCalendar)
        if (isDate && !attrs.has('onPressIn') && !attrs.has('onCalendar')) add(node, 'calendar', `${tag} de fecha${key ? ` «${key}»` : ''} sin calendario: agregue CalendarButton + CalendarModal y onPressIn`)
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  const text = sf.getFullText()
  // si el archivo tiene un campo de fecha con calendario, también pinta el botón con el ícono
  if ((/onCalendar=|setExpiryCalendar\(true\)/.test(text)) && !/<CalendarButton/.test(text)) out.push({ key: `${rel}:button`, where: `${rel} abre el calendario pero no pinta CalendarButton` })
  return out
}

describe('regla de fechas: calendario en todo campo de fecha (aparato de almacén)', () => {
  const all = files(SRC).flatMap(scan)

  it('todo campo de fecha de texto lleva el calendario (botón con ícono y tocar vacío lo abre)', () => {
    expect(all.filter((f) => !(f.key in EXCEPTIONS)).map((f) => f.where)).toEqual([])
  })

  it('cada excepción declarada sigue haciendo falta', () => {
    const keys = new Set(all.map((f) => f.key))
    expect(Object.keys(EXCEPTIONS).filter((k) => !keys.has(k))).toEqual([])
  })
})

describe('calendario del aparato', () => {
  beforeEach(() => setLang('es'))

  it('reglas puras: cuadrícula, meses, límites', () => {
    const g = monthGrid(2026, 11, 0)
    expect(g[0].slice(0, 3)).toEqual([null, null, '2026-12-01'])
    expect(g.flat().filter(Boolean)).toHaveLength(31)
    expect(shiftMonth(2026, 11, 1)).toEqual({ year: 2027, month: 0 })
    expect(viewOf('', '2026-12-15')).toEqual({ year: 2026, month: 11 })
    expect(viewOf('2027-03-31', '2026-12-15')).toEqual({ year: 2027, month: 2 })
    expect(inRange('2026-12-14', '2026-12-15')).toBe(false)
    expect(isIsoDay('2027-02-29')).toBe(false)
  })

  it('el botón es un ícono (sin la palabra «Calendario») con nombre accesible', async () => {
    const onPress = jest.fn()
    await render(<CalendarButton label="Vencimiento" onPress={onPress} testID="cal" />)
    expect(screen.getByTestId('calendar-icon', { includeHiddenElements: true })).toBeTruthy()
    expect(screen.queryByText(/calendario/i)).toBeNull()
    await fireEvent.press(screen.getByLabelText('Abrir el calendario: Vencimiento'))
    expect(onPress).toHaveBeenCalled()
  })

  it('el calendario abre en el mes de la fecha y entrega el día escogido; «Quitar fecha» la vacía', async () => {
    const onPick = jest.fn()
    const onClear = jest.fn()
    await render(<CalendarModal title="Vencimiento" value="2027-03-09" onPick={onPick} onClear={onClear} onClose={() => undefined} testID="cp" />)
    expect(screen.getByTestId('cp-title').props.children).toBe('Marzo 2027')
    await fireEvent.press(screen.getByTestId('cp-day-2027-03-20'))
    expect(onPick).toHaveBeenCalledWith('2027-03-20')
    await fireEvent.press(screen.getByTestId('cp-next'))
    expect(screen.getByTestId('cp-title').props.children).toBe('Abril 2027')
    await fireEvent.press(screen.getByText('Quitar fecha'))
    expect(onClear).toHaveBeenCalled()
  })
})
