#!/usr/bin/env node
// Paridad del manual (F7/N1): compara docs/manual (español, la fuente) contra docs/manual/en (inglés), capítulo por capítulo.
// Por archivo mide: encabezados «## » y «### », filas de tabla, bloques de código, imágenes y marcadores <!-- kemi:portal --> / <!-- kemi:staff -->;
// y POR SECCIÓN (cada «##»/«###», en orden) las mismas cifras, para que una brecha diga en qué sección está. En la FAQ además cuenta las preguntas
// (negrita en su propio párrafo), las secciones por lote y la POSICIÓN de los marcadores: el portal va debajo del «## » y el staff dentro de la
// pregunta (debajo de ella); un marcador pegado ANTES de un «## » o de una pregunta se le pega a la sección o a la pregunta equivocada y se reporta.
// Sale con código 1 y la lista de diferencias si algo no coincide. Uso: node scripts/check-manual-parity.mjs [--verbose]
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, dirname, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'docs', 'manual')
const verbose = process.argv.includes('--verbose')

// Diferencias legítimas: archivos que solo existen en en/ (notas del traductor y capturas pendientes).
const ONLY_EN = new Set(['translation-notes.md', 'captures-pending.md'])

const PORTAL = /<!--\s*kemi:portal\s*-->/
const STAFF = /<!--\s*kemi:staff\s*-->/
const isMark = (l) => PORTAL.test(l) || STAFF.test(l)
const isQuestion = (l, prev) => /^\*\*[^*\s]/.test(l) && (prev === undefined || prev.trim() === '' || /^#{1,3}\s/.test(prev) || isMark(prev))

function listMd(dir, base = dir) {
  const out = []
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) {
      if (name === 'en' || name === 'img') continue
      out.push(...listMd(p, base))
    } else if (name.endsWith('.md')) out.push(relative(base, p).replaceAll('\\', '/'))
  }
  return out.sort()
}

/** Cifras de un archivo y de cada una de sus secciones («##»/«###»), más marcadores mal puestos. */
function analyze(text, rel) {
  const isFaq = rel === 'faq.md'
  const lines = text.split(/\r?\n/)
  const blank = () => ({ tableRows: 0, codeBlocks: 0, images: 0, portal: 0, staff: 0, questions: 0 })
  const total = { h2: 0, h3: 0, ...blank() }
  if (!isFaq) delete total.questions
  const sections = [{ title: '(inicio)', ...blank() }]
  const misplaced = []
  const entries = [] // FAQ: por sección, por pregunta: marcadores que lleva
  let fence = false
  let cur = sections[0]
  let curEntries = []
  entries.push(curEntries)
  let entry = null
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (/^\s*```/.test(line)) {
      if (!fence) { total.codeBlocks++; cur.codeBlocks++ }
      fence = !fence
      continue
    }
    if (fence) continue
    const h = /^(#{2,3})\s+(.*)$/.exec(line)
    if (h) {
      h[1] === '##' ? total.h2++ : total.h3++
      cur = { title: h[2].slice(0, 60), ...blank() }
      sections.push(cur)
      curEntries = []
      entries.push(curEntries)
      entry = null
      continue
    }
    if (/^\s*\|/.test(line)) { total.tableRows++; cur.tableRows++ }
    const imgs = (line.match(/!\[[^\]]*\]\([^)]*\)/g) || []).length
    total.images += imgs; cur.images += imgs
    const hasPortal = PORTAL.test(line)
    const hasStaff = STAFF.test(line)
    if (hasPortal) { total.portal++; cur.portal++ }
    if (hasStaff) { total.staff++; cur.staff++ }
    if (hasPortal || hasStaff) {
      // ¿pegado antes de un encabezado o de una pregunta? (solo líneas en blanco o marcadores entre medio)
      let j = i + 1
      while (j < lines.length && (lines[j].trim() === '' || isMark(lines[j]))) j++
      const next = lines[j] ?? ''
      if (/^#{2,3}\s/.test(next) && j !== i + 1 + 0) misplaced.push(`línea ${i + 1}: marcador justo antes del encabezado «${next.slice(0, 50)}»`)
      else if (/^#{2,3}\s/.test(next)) misplaced.push(`línea ${i + 1}: marcador justo antes del encabezado «${next.slice(0, 50)}»`)
      else if (isFaq && /^\*\*[^*\s]/.test(next) && (hasStaff || (hasPortal && entry))) misplaced.push(`línea ${i + 1}: marcador justo antes de la pregunta «${next.slice(0, 50)}»`)
      if (isFaq && entry) { if (hasStaff) entry.staff = true; if (hasPortal) entry.portal = true }
    }
    if (isFaq && isQuestion(line, lines[i - 1])) {
      total.questions++; cur.questions++
      entry = { staff: false, portal: false, q: line.slice(0, 50) }
      curEntries.push(entry)
    }
  }
  return { total, sections, misplaced, entries }
}

const es = listMd(root)
const en = listMd(join(root, 'en'), join(root, 'en'))
const diffs = []
for (const f of es) {
  if (!en.includes(f)) { diffs.push(`${f}: falta en en/`); continue }
  const a = analyze(readFileSync(join(root, f), 'utf8'), f)
  const b = analyze(readFileSync(join(root, 'en', f), 'utf8'), f)
  for (const k of Object.keys(a.total)) if (a.total[k] !== b.total[k]) diffs.push(`${f}: ${k} es=${a.total[k]} en=${b.total[k]}`)
  for (const m of b.misplaced) diffs.push(`${f}: (en) ${m}`)
  for (const m of a.misplaced) diffs.push(`${f}: (es) ${m}`)
  if (a.sections.length === b.sections.length) {
    // mismas secciones: dice en cuál está la diferencia
    a.sections.forEach((s, n) => {
      const t = b.sections[n]
      for (const k of Object.keys(s)) {
        if (k === 'title') continue
        if (s[k] !== t[k]) diffs.push(`${f}: sección ${n} «${s.title}» ${k} es=${s[k]} en=${t[k]}`)
      }
      if (f === 'faq.md') {
        const ea = a.entries[n]; const eb = b.entries[n]
        if (ea.length === eb.length) ea.forEach((q, m) => {
          if (q.staff !== eb[m].staff || q.portal !== eb[m].portal)
            diffs.push(`${f}: sección ${n} «${s.title}» pregunta ${m + 1} «${q.q}» marcadores es(staff=${q.staff},portal=${q.portal}) en(staff=${eb[m].staff},portal=${eb[m].portal})`)
        })
      }
    })
  } else diffs.push(`${f}: secciones es=${a.sections.length - 1} en=${b.sections.length - 1} (no se compara por sección)`)
  if (verbose) console.log(f, JSON.stringify(a.total))
}
for (const f of en) if (!es.includes(f) && !ONLY_EN.has(f)) diffs.push(`${f}: existe solo en en/ (no declarado como excepción)`)

if (diffs.length) {
  console.error(`Paridad del manual: ${diffs.length} diferencia(s)\n` + diffs.map((d) => '  - ' + d).join('\n'))
  process.exit(1)
}
console.log(`Paridad del manual OK (${es.length} archivos)`)
