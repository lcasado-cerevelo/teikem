// Idioma preferido en el servidor (PUT /api/v1/me/language). En pantalla manda SIEMPRE lo elegido en este aparato; la preferencia del servidor solo se aplica si el aparato no tiene elección (aparato nuevo).
// Al cambiar el idioma con el selector se guarda local y, si hay sesión, se manda al servidor; sin sesión (antes de entrar) queda pendiente y se manda al entrar.
// Si falla la red no se avisa ni se bloquea: queda pendiente y se reintenta en el siguiente cambio o login.
import { api } from '../api/client'
import { getSessionState } from '../auth/session'
import { StoreKeys, storeDelete, storeGet, storeSet } from '../storage'
import { applyServerLang, getLang, hasLocalLangChoice, type Lang, setLang } from './i18n'

let pending: Lang | null = null

async function markPending(lang: Lang): Promise<void> {
  pending = lang
  await storeSet(StoreKeys.langPending, lang)
}

async function push(lang: Lang): Promise<void> {
  // Sin sesión no se llama: se anota pendiente y syncLangOnLogin lo manda al entrar (si no, la elección hecha antes de entrar nunca llegaba a la cuenta).
  if (!getSessionState().session) {
    await markPending(lang)
    return
  }
  try {
    const { response } = await api.PUT('/api/v1/me/language', { body: { lang } })
    if (!response.ok) throw new Error('rechazado')
    if (pending && (pending === lang || lang === getLang())) {
      pending = null
      await storeDelete(StoreKeys.langPending)
    }
  } catch {
    await markPending(lang)
  }
}

/** Cambio hecho por la persona con el selector: guarda en el aparato y avisa al servidor (una sola llamada por cambio; sin sesión no llama: queda pendiente para el login). */
export function chooseLang(lang: Lang): void {
  // La primera elección explícita en un aparato nuevo cuenta como cambio aunque coincida con el idioma por omisión: desde ahí el aparato ya no sigue al servidor.
  const changed = lang !== getLang() || !hasLocalLangChoice()
  setLang(lang)
  if (changed) void push(lang)
  else if (pending) void push(pending)
}

/** Tras iniciar sesión: reenvía un cambio que quedó pendiente; si no, aplica el idioma del servidor solo cuando el aparato no tiene elección. Nunca lanza. */
export async function syncLangOnLogin(serverLang: string | null | undefined): Promise<void> {
  try {
    const saved = pending ?? (await storeGet(StoreKeys.langPending))
    if (saved === 'es' || saved === 'en') {
      pending = saved
      await push(saved)
      return
    }
    applyServerLang(serverLang)
  } catch {
    // el idioma nunca bloquea el acceso
  }
}

/** Solo para pruebas. */
export function resetLangSyncForTests(): void {
  pending = null
}
