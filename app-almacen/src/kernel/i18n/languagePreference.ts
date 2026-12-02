// Idioma preferido guardado en el servidor (plan de mensajes bilingües, 6.4). Regla de Luis: en pantalla manda SIEMPRE lo
// que la persona eligió en este aparato; la preferencia del servidor no lo pisa y solo se aplica cuando el aparato no tiene
// ninguna elección guardada (aparato nuevo). Al cambiar el idioma con el selector se guarda local y se manda a
// `PUT /api/v1/me/language` si hay sesión; si no hay sesión o falla la red, no se bloquea ni se avisa: queda pendiente
// (kv `langPending`) y se reintenta en el siguiente cambio o entrada.
import { api } from '../api/client'
import { getSessionState } from '../auth/session'
import { getKv, KvKeys, setKv } from '../db/kv'
import { applyLangTransient, getLang, hasLocalLangChoice, type Lang, setLang } from './i18n'

function asLang(value: string | null | undefined): Lang | null {
  return value === 'es' || value === 'en' ? value : null
}

let pushing = false

/** Manda al servidor el idioma pendiente. true si ya no queda nada pendiente; false si no hubo sesión o falló. Nunca lanza. */
export async function pushPendingLang(): Promise<boolean> {
  const pending = asLang(getKv(KvKeys.langPending))
  if (!pending) return true
  if (!getSessionState().session || pushing) return false
  pushing = true
  try {
    const { response } = await api.PUT('/api/v1/me/language', { body: { lang: pending } })
    if (!response.ok) return false
    // si mientras tanto eligió otro, el pendiente nuevo se queda para su propio envío
    if (getKv(KvKeys.langPending) === pending) setKv(KvKeys.langPending, null)
    return true
  } catch {
    return false
  } finally {
    pushing = false
  }
}

/** El selector: cambia el idioma, lo guarda como elección de este aparato y lo manda al servidor (una llamada por cambio). */
export async function chooseLang(lang: Lang): Promise<void> {
  setLang(lang)
  // setLang no escribe si ya era el activo por omisión: la elección explícita se guarda igual
  if (getKv(KvKeys.lang) !== lang) setKv(KvKeys.lang, lang)
  setKv(KvKeys.langPending, lang)
  await pushPendingLang()
}

/** Tras entrar con PIN: primero reintenta lo pendiente; si el aparato no tiene elección propia, adopta el idioma del servidor. */
export async function syncLangOnLogin(serverLang: string | null | undefined): Promise<void> {
  if (asLang(getKv(KvKeys.langPending))) {
    await pushPendingLang()
    return
  }
  const preferred = asLang(serverLang)
  if (preferred && !hasLocalLangChoice() && preferred !== getLang()) applyLangTransient(preferred)
}
