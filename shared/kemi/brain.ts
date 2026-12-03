// El «cerebro» de Kemi (Lote 218): UNA sola interfaz que usan la web del personal y el portal del cliente. Hoy el cerebro BUSCA en el manual y la FAQ (sin IA); el día que Kemi
// tenga inteligencia artificial, esa IA implementa esta misma interfaz detrás de UN solo endpoint del servidor (el público —personal o portal— lo decide el servidor por la sesión,
// nunca el cliente), y las dos pantallas de Kemi la usan sin cambiar: ni caja de pregunta, ni micrófono, ni globos. Lo que cambia entre personal y portal es el índice (audience).
import { buildIndex, helpLang, type HelpEntry, type HelpIndex, type KemiLang } from './helpSearch'

/** Quién pregunta: el personal de la compañía (web) o una persona del portal del cliente. Cada uno tiene su propio índice de ayuda (y cada índice, su versión en español y en inglés). */
export type KemiAudience = 'staff' | 'portal'

export interface KemiQuestion {
  text: string
  /** Idioma de la pantalla: decide en qué índice se busca (español o inglés; F7). Se lee en CADA pregunta, así que cambiar el idioma no pide reiniciar. */
  lang: string
  /** Temas de la pantalla donde está la persona: lo documentado de ella sube en el ranking. */
  topics: string[]
  /** Lo que ya se le mostró (para «no me sirvió, busca por otro lado»). */
  exclude?: ReadonlySet<HelpEntry>
  /** Cuántas opciones traer. */
  limit?: number
}

export interface KemiBrain {
  readonly audience: KemiAudience
  /** Hasta `limit` opciones (5 por omisión), de la mejor a la peor; vacío = Kemi no sabe. */
  ask(q: KemiQuestion): Promise<HelpEntry[]>
}

/**
 * El cerebro de hoy: busca las palabras de la pregunta en el índice de su público y del idioma de la pantalla. Cada índice se carga la primera vez que alguien pregunta en ese idioma
 * (un chunk aparte por idioma) y queda en memoria; si falló, se vuelve a intentar la próxima vez. Si la persona cambia de idioma, la siguiente pregunta usa el otro índice.
 */
export function createSearchBrain(audience: KemiAudience, loadEntries: (lang: KemiLang) => Promise<HelpEntry[]>): KemiBrain {
  const indexes = new Map<KemiLang, Promise<HelpIndex>>()
  const load = (lang: KemiLang) => {
    let index = indexes.get(lang)
    if (!index) {
      const loading = loadEntries(lang).then((entries) => buildIndex(entries, lang))
      indexes.set(lang, loading)
      loading.catch(() => {
        if (indexes.get(lang) === loading) indexes.delete(lang)
      })
      index = loading
    }
    return index
  }
  return {
    audience,
    async ask(q) {
      const idx = await load(helpLang(q.lang))
      return idx.search(q.text, q.limit ?? 5, q.exclude, q.topics).hits.map((h) => h.entry)
    },
  }
}
