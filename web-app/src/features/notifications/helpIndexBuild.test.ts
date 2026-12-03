// F7 (mensajes bilingües): el generador de los índices de Kemi (scripts/build-help-index.mjs) en los dos idiomas. Lo que importa: el índice del PORTAL —en español y en inglés— lleva SOLO lo
// marcado <!-- kemi:portal --> y nada marcado <!-- kemi:staff -->, y lo que se versiona es exactamente lo que sale del manual de hoy (si alguien edita el manual sin correr help:index, falla).
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { IDIOMAS, construir, indexarFaq, indexarManual, limpiar, paraPortal, sinMarca } from '../../../scripts/build-help-index.mjs'

interface Marked {
  k: 'f' | 'm'
  t: string
  c: string
  x: string
  p?: boolean
  s?: boolean
}

const ROOT = join(__dirname, '..', '..', '..', '..')
const read = (rel: string) => JSON.parse(readFileSync(join(ROOT, rel), 'utf8')) as Marked[]
const STAFF = { es: 'web-app/src/features/notifications/helpIndex.json', en: 'web-app/src/features/notifications/helpIndex.en.json' }
const PORTAL = { es: 'app-cliente/src/features/kemi/helpIndex.json', en: 'app-cliente/src/features/kemi/helpIndex.en.json' }
const key = (e: Marked) => `${e.k}\u0000${e.t}\u0000${e.c}\u0000${e.x}`

describe.each(['es', 'en'] as const)('índices de Kemi (%s)', (lang) => {
  const all = construir(lang) as Marked[]

  it('lo que se versiona es lo que sale del manual (personal y portal)', () => {
    expect(read(STAFF[lang])).toEqual(sinMarca(all))
    expect(read(PORTAL[lang])).toEqual(sinMarca(paraPortal(all)))
  })

  it('el portal lleva SOLO lo marcado portal: ninguna entrada staff ni sin marca portal, ni endpoints, ni marcadores en el texto', () => {
    const portal = read(PORTAL[lang])
    expect(portal.length).toBeGreaterThan(80)
    const byKey = new Map<string, Marked[]>()
    for (const e of all) byKey.set(key(e), [...(byKey.get(key(e)) ?? []), e])
    for (const e of portal) {
      expect(e.p).toBeUndefined()
      expect(e.s).toBeUndefined()
      const origin = byKey.get(key(e)) ?? []
      // la entrada sale de una que en el manual está marcada portal y no staff
      expect(origin.some((o) => o.p === true && !o.s)).toBe(true)
      expect(e.t).not.toMatch(/\bEndpoints\s*$/i)
      expect(`${e.t} ${e.x}`).not.toMatch(/kemi:(portal|staff)/)
    }
    // y al revés: lo marcado staff nunca llega
    const portalKeys = new Set(portal.map(key))
    for (const e of all.filter((x) => x.s)) expect(portalKeys.has(key(e))).toBe(false)
  })

  it('el índice del personal no se lleva las marcas internas', () => {
    for (const e of read(STAFF[lang])) {
      expect(e.p).toBeUndefined()
      expect(e.s).toBeUndefined()
    }
  })
})

describe('generador en inglés', () => {
  it('lee docs/manual/en y no indexa las notas de la traducción', () => {
    expect(IDIOMAS.en.omitir.has('translation-notes.md')).toBe(true)
    expect(IDIOMAS.en.omitir.has('captures-pending.md')).toBe(true)
    const all = construir('en') as Marked[]
    expect(all.some((e) => /Translation notes|Captures pending/i.test(e.c))).toBe(false)
  })

  it('limpiar no deja paréntesis con comas sueltas al quitar varias rutas seguidas', () => {
    expect(limpiar('Routes (`/api/v1/auth`, `/api/v1/me`, and\n`/api/v1/users`, whose create returns it) are excluded.')).toBe('Routes (whose create returns it) are excluded.')
  })

  it('limpiar quita el formato igual en inglés: código, JSON, endpoints, comentarios y tablas', () => {
    const md = [
      '<!-- kemi:portal -->',
      '**How do I** change the `language`? See [chapter 60](60-idioma-preferido.md).',
      'GET /api/v1/me/language',
      '```json',
      '{ "lang": "en" }',
      '```',
      '| Field | Message | HTTP |',
      '|---|---|---|',
      '| Language | The language is not valid. | 400 |',
      '> Note: the *screen* keeps it.',
    ].join('\n')
    expect(limpiar(md)).toBe('How do I change the language? See chapter 60.\nField · Message · HTTP\nLanguage · The language is not valid. · 400\nNote: the screen keeps it.')
  })

  it('el título del capítulo pierde su número y sus lotes en inglés («Chapter 8A — …», «(Batch 6; …)»)', () => {
    const md = '# Chapter 8A — Warehouse app backend (Batch 8A; extended in Batch 9 (offline))\n\n## Who can\n\n' + 'Anyone with the warehouse.view permission can open the screen and see the list of devices and their sessions.\n'
    const [e] = indexarManual(md, 'en') as Marked[]
    expect(e.c).toBe('Warehouse app backend')
    expect(e.t).toBe('Warehouse app backend — Who can')
  })

  it('FAQ: el marcador portal justo ANTES del «## » es de la sección que empieza y no se le pega a la última pregunta de la anterior', () => {
    const md = [
      '## Batch 98 — Staff only',
      '',
      '**The log says “No recipients”.**',
      'The client has no active users in the portal and no extra e-mails in that notice.',
      '',
      '<!-- kemi:portal -->',
      '## Batch 99 — Legal document',
      '',
      '**Do I have to accept the privacy policy again?**',
      'Only when the document changes; then everyone sees it again on their next sign-in.',
      '',
      '**Who published the new version?**',
      '<!-- kemi:staff -->',
      'The owner, from Tenant settings; the client does not see who accepted it.',
    ].join('\n')
    const entries = indexarFaq(md, 'en') as Marked[]
    const staffQ = entries.find((e) => /No recipients/.test(e.t))!
    const legal = entries.find((e) => /accept the privacy/.test(e.t))!
    expect(staffQ.p).toBeUndefined()
    expect(staffQ.c).toBe('Staff only')
    expect(legal.p).toBe(true)
    expect(legal.c).toBe('Legal document')
    expect(paraPortal(entries).map((e: Marked) => e.t)).toEqual(['Do I have to accept the privacy policy again?'])
  })
})

describe('carga perezosa de los índices', () => {
  // los índices pesan ~2,3 MB cada uno: solo se cargan con import dinámico (un chunk por idioma) y nunca entran al bundle principal
  const SRC = join(ROOT, 'web-app', 'src')
  const files = (readdirSync(SRC, { recursive: true }) as string[]).filter((f) => /\.(ts|tsx)$/.test(f) && !/\.test\.tsx?$/.test(f))
  it('ningún archivo de la aplicación importa un índice de forma estática', () => {
    for (const f of files) expect(readFileSync(join(SRC, f), 'utf8')).not.toMatch(/(from|import)\s+['"][^'"]*helpIndex(\.en)?\.json['"]/)
  })
  it('Kemi carga cada idioma con su propio import dinámico', () => {
    const ask = readFileSync(join(SRC, 'features', 'notifications', 'KemiAsk.tsx'), 'utf8')
    expect(ask).toContain("import('./helpIndex.json')")
    expect(ask).toContain("import('./helpIndex.en.json')")
    const portal = readFileSync(join(ROOT, 'app-cliente', 'src', 'features', 'kemi', 'portalBrain.ts'), 'utf8')
    expect(portal).toContain("import('./helpIndex.json')")
    expect(portal).toContain("import('./helpIndex.en.json')")
  })
})
