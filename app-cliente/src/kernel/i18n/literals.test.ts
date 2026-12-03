// Escáner de literales: ningún texto visible en español escrito directo en el código de producción (todo va con t('clave') en es.json y en.json).
import * as ts from 'typescript'

// Sin tipos de Node en esta app: se declara lo mínimo que usa la prueba.
type Entry = { name: string; isDirectory(): boolean }
declare const __dirname: string
declare function require(name: string): unknown
const fs = require('fs') as { readdirSync(d: string, o: { withFileTypes: true }): Entry[]; readFileSync(p: string, e: 'utf8'): string }
const path = require('path') as { resolve(...p: string[]): string; join(...p: string[]): string; relative(a: string, b: string): string; sep: string }

const ROOT = path.resolve(__dirname, '../..')

/** Excepciones justificadas: archivo (relativo a src) -> textos permitidos. */
const ALLOWED: Record<string, string[]> = {
  // Autónimo: el nombre de cada idioma se escribe en su propio idioma, igual en ambas interfaces.
  'features/consignees/ConsigneeNoticesScreen.tsx': ['Español'],
  'kernel/ui/PreferencesBar.tsx': ['Español'],
  // Error de programación (nadie lo ve en producción): el contexto se usó fuera de su proveedor.
  'features/kemi/KemiProvider.tsx': ['useKemi debe usarse dentro de <KemiProvider>'],
  // Nombres es/en de la marca (par nameEs/nameEn) y validación espejo del servidor (BrandingRules), que no se muestra en esta app.
  'kernel/ui/brandTheme.ts': ['*'],
}

const SPANISH_WORDS = new Set(
  'el la los las un una de del al y o en con por para sin sobre es son no se su sus que como más esta este estos estas ya hay tiene tienen puede pueden debe nuevo nueva guardar cancelar cerrar aceptar continuar volver siguiente anterior buscar editar eliminar crear enviar entrar salir contraseña correo usuario código error cargando intenta otra vez primero antes ninguno ninguna todos todas sí'.split(' '),
)

function isSpanish(text: string): boolean {
  const s = text.trim()
  if (s.length < 3) return false
  if (/[áéíóúñ¿¡ü]/i.test(s) && /\s|^[A-ZÁÉÍÓÚÑ]/.test(s)) return true
  const words = s.toLowerCase().split(/[^a-záéíóúñü]+/).filter(Boolean)
  if (words.length < 2) return false
  return words.filter((w) => SPANISH_WORDS.has(w)).length >= 2
}

function files(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) return e.name === 'test-mocks' || e.name === 'node_modules' ? [] : files(p)
    return /\.tsx?$/.test(e.name) && !/\.(test|spec)\.tsx?$/.test(e.name) && !e.name.endsWith('.d.ts') ? [p] : []
  })
}

/** Textos visibles (JSX, atributos, argumentos) que parecen español; las claves y los imports no cuentan. */
export function findSpanishLiterals(source: string, fileName = 'x.tsx'): string[] {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const found: string[] = []
  const visit = (n: ts.Node) => {
    if (ts.isImportDeclaration(n) || ts.isExportDeclaration(n) || ts.isLiteralTypeNode(n) || ts.isTypeNode(n)) return
    let text: string | undefined
    if (ts.isJsxText(n)) text = n.text
    else if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) {
      const p = n.parent
      // Se ignoran comparaciones, índices, claves de objeto y llamadas a t(...) (la clave no es texto visible).
      const isKey = (ts.isPropertyAssignment(p) && p.name === n) || ts.isElementAccessExpression(p) || ts.isCaseClause(p)
      const isCompare = ts.isBinaryExpression(p) && [ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken].includes(p.operatorToken.kind)
      if (!isKey && !isCompare) text = n.text
    } else if (ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n)) text = n.text
    if (text !== undefined && isSpanish(text)) found.push(text.trim())
    ts.forEachChild(n, visit)
  }
  visit(sf)
  return found
}

describe('literales en español en el código', () => {
  it('detecta texto en español pero no inglés ni identificadores', () => {
    expect(findSpanishLiterals('const a = <Text>Guardar los cambios</Text>')).toEqual(['Guardar los cambios'])
    expect(findSpanishLiterals('const a = <Button title="Contraseña" />')).toEqual(['Contraseña'])
    expect(findSpanishLiterals("const a = <Text>{t('home.title')}</Text>; const b = 'order-list'")).toEqual([])
  })
  it('ningún archivo de producción tiene texto visible escrito directo en español', () => {
    const bad: string[] = []
    for (const f of files(ROOT)) {
      const rel = path.relative(ROOT, f).split(path.sep).join('/')
      const allowed = ALLOWED[rel] ?? []
      for (const lit of findSpanishLiterals(fs.readFileSync(f, 'utf8'), f)) if (!allowed.includes('*') && !allowed.includes(lit)) bad.push(`${rel}: ${lit}`)
    }
    expect(bad).toEqual([])
  })
})
