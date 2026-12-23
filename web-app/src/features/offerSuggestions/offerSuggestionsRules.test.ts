// 2026-12-23 — reglas puras de «Sugerencias de ofertas»: la frase de cada tipo en español y en inglés, el departamento con sus subcategorías, el nombre propuesto, el
// público, las parejas que faltan y los límites del precio.
import { describe, expect, it } from 'vitest'
import { translate, type Lang } from '../../kernel/i18n'
import type { Formatters } from '../../kernel/format'
import type { OfferSuggestionDto, OfferSuggestionReasonDto } from './offerSuggestionsApi'
import { addDays, categoryChain, countByType, CRITERIA_GROUPS, inCategory, marginOf, missingPartners, NO_CATEGORY, priceIssue, proposedName, reasonText, suggestedAudience, SUGGESTION_TYPES } from './offerSuggestionsRules'

const tr = (lang: Lang) => (key: string, params?: Record<string, string | number>) => translate(lang, key, params)
const f = { number: (n: number) => String(n), date: (d: string) => d } as unknown as Formatters
const CATEGORIES = [{ id: 1, parentId: null, name: 'Carnicería', path: 'Carnicería' }, { id: 4, parentId: 1, name: 'Res', path: 'Carnicería › Res' }, { id: 2, parentId: null, name: 'Dairy', path: 'Dairy' }]
const row = (x: Partial<OfferSuggestionDto>) => ({ productPublicId: 'p', reasons: [], suggestedPrice: 9, currentPrice: 10, floorPrice: 6, cost: 5, targeted: false, clientPublicIds: [], ...x }) as OfferSuggestionDto

describe('ofertas sugeridas: reglas', () => {
  it('cada tipo tiene nombre, ayuda y frase sin huecos en los dos idiomas', () => {
    for (const lang of ['es', 'en'] as const) {
      const t = tr(lang)
      for (const type of SUGGESTION_TYPES) {
        expect(t(`offerSuggestions.type.${type}`)).not.toContain('offerSuggestions.')
        expect(t(`offerSuggestions.typeHelp.${type}`)).not.toContain('offerSuggestions.')
        for (const extra of [{}, { percent: 40, days: 9, groupKind: 'ROUTE' }, { percent: 40, days: 9, groupKind: 'CHAIN' }]) {
          const text = reasonText(t, f, { type, severity: 1, ...extra } as OfferSuggestionReasonDto)
          expect(text).not.toMatch(/offerSuggestions\.|\{|undefined|null/)
        }
      }
    }
    expect(reasonText(tr('es'), f, { type: 'NO_MOVEMENT', severity: 1, quantity: 8 } as OfferSuggestionReasonDto)).toBe('Hay 8 en existencia y ninguna venta en los últimos 12 meses.')
    expect(reasonText(tr('es'), f, { type: 'OVERSTOCK', severity: 1, quantity: 110, months: 11, units: 10 } as OfferSuggestionReasonDto)).toBe('Hay 110: alcanza para 11 meses (se venden 10 al mes).')
    // lo normal casi cero: sin un «+10186 %» que no dice nada
    expect(reasonText(tr('es'), f, { type: 'SEASONAL', severity: 1, date: '2025-12-23', dateTo: '2026-02-02', units: 80, previousUnits: 0.8, percent: 10186 } as OfferSuggestionReasonDto)).toBe('El año pasado, del 2025-12-23 al 2026-02-02, vendió 80; el resto del año, casi nada.')
  })

  it('cada criterio tiene etiqueta y ayuda en los dos idiomas', () => {
    for (const lang of ['es', 'en'] as const)
      for (const g of CRITERIA_GROUPS)
        for (const k of g.fields)
          for (const part of ['field', 'help']) expect(tr(lang)(`offerSuggestions.criteria.${part}.${k}`)).not.toContain('offerSuggestions.')
  })

  it('un departamento trae lo de sus subcategorías y «Sin categoría» solo lo que no tiene', () => {
    const [beef, meat, none] = [row({ categoryId: 4 }), row({ categoryId: 1 }), row({ categoryId: null })]
    expect(categoryChain(4, CATEGORIES)).toEqual([1, 4])
    expect([beef, meat, none].map((r) => inCategory(r, '1', CATEGORIES))).toEqual([true, true, false])
    expect([beef, meat, none].map((r) => inCategory(r, '4', CATEGORIES))).toEqual([true, false, false])
    expect([beef, meat, none].map((r) => inCategory(r, NO_CATEGORY, CATEGORIES))).toEqual([false, false, true])
    expect([beef, meat, none].every((r) => inCategory(r, '', CATEGORIES))).toBe(true)
    // un ciclo en los datos no cuelga la pantalla
    expect(categoryChain(1, [{ id: 1, parentId: 2, name: 'a', path: 'a' }, { id: 2, parentId: 1, name: 'b', path: 'b' }])).toHaveLength(2)
  })

  it('el nombre menciona el departamento solo si todas son del mismo', () => {
    const t = tr('es')
    const meat = row({ departmentId: 1, department: 'Carnicería' })
    expect(proposedName(t, f, [meat, meat], '2026-12-23')).toBe('Ofertas de Carnicería — semana del 2026-12-23')
    expect(proposedName(t, f, [meat, row({ departmentId: 2, department: 'Dairy' })], '2026-12-23')).toBe('Ofertas sugeridas — semana del 2026-12-23')
    expect(proposedName(t, f, [meat, row({ departmentId: null, department: null })], '2026-12-23')).toBe('Ofertas sugeridas — semana del 2026-12-23')
    expect(proposedName(t, f, [row({ departmentId: null })], '2026-12-23')).toBe('Ofertas sugeridas — semana del 2026-12-23')
    expect(proposedName(tr('en'), f, [meat], '2026-12-23')).toBe('Carnicería offers — week of 2026-12-23')
  })

  it('el público es dirigido solo si todas las escogidas lo son', () => {
    const a = row({ targeted: true, clientPublicIds: ['c1', 'c2'] })
    const b = row({ targeted: true, clientPublicIds: ['c2', 'c3'] })
    expect(suggestedAudience([a, b])).toEqual({ clientIds: ['c1', 'c2', 'c3'], mode: 'INCLUDE', mixed: false })
    expect(suggestedAudience([a, row({})])).toEqual({ clientIds: ['c1', 'c2'], mode: 'ALL', mixed: true })
    expect(suggestedAudience([row({})])).toEqual({ clientIds: [], mode: 'ALL', mixed: false })
  })

  it('avisa la pareja que falta, una vez y solo si se puede agregar', () => {
    const pair = (id: string, partner: string, extra = {}) => row({ productPublicId: id, reasons: [{ type: 'BOUGHT_TOGETHER', severity: 1, partnerProductPublicId: partner } as OfferSuggestionReasonDto], ...extra })
    const [a, b, c] = [pair('a', 'b'), pair('b', 'a'), pair('c', 'b')]
    expect(missingPartners([a, c], [a, b, c]).map((x) => x.partner.productPublicId)).toEqual(['b'])
    expect(missingPartners([a, b], [a, b, c])).toEqual([])
    expect(missingPartners([a], [a, pair('b', 'a', { suggestedPrice: null })])).toEqual([])
    expect(missingPartners([a], [a])).toEqual([])
  })

  it('el precio va entre el piso (incluido) y el de hoy (excluido)', () => {
    expect([null, 0, 5.99, 6, 9.99, 10].map((p) => priceIssue(p, row({})))).toEqual(['required', 'required', 'floor', null, null, 'notLower'])
    expect([marginOf(6, 5), marginOf(6, 0), marginOf(null, 5)]).toEqual([20, null, null])
  })

  it('suma días sin moverse por la zona horaria y cuenta cada motivo', () => {
    expect([addDays('2026-12-23', 13), addDays('2027-02-28', 1)]).toEqual(['2027-01-05', '2027-03-01'])
    const r = (type: string) => ({ type, severity: 1 }) as OfferSuggestionReasonDto
    expect(countByType([row({ reasons: [r('OVERSTOCK'), r('EXPIRING')] }), row({ reasons: [r('OVERSTOCK')] })])).toEqual({ OVERSTOCK: 2, EXPIRING: 1 })
  })
})
