// El cerebro de Kemi en el portal: busca en el índice del CLIENTE (solo el manual y la FAQ marcados para el portal; lo interno del personal no está). Es el mismo cerebro (shared/kemi/brain.ts) que
// usa la web del personal con su propio índice; cuando Kemi tenga IA será UNA sola, detrás de un endpoint del servidor que decide el público por la sesión.
import { createSearchBrain } from '../../../../shared/kemi/brain'
import type { HelpEntry } from '../../../../shared/kemi/helpSearch'

// F7: un índice por idioma (helpIndex.json en español, helpIndex.en.json en inglés), cada uno con import dinámico: se carga el del idioma de la pantalla la primera vez que se pregunta.
export const portalBrain = createSearchBrain('portal', async (lang) => (lang === 'en' ? (await import('./helpIndex.en.json')).default : (await import('./helpIndex.json')).default) as HelpEntry[])
