// Sincroniza el idioma de la interfaz con la preferencia guardada en el servidor (PUT /api/v1/me/language).
// Regla: en pantalla manda SIEMPRE lo que la persona eligió en este navegador (hasStoredLang); la preferencia del servidor
// solo se aplica cuando el dispositivo no tiene ninguna elección guardada. Si el envío falla (red), no se bloquea ni se avisa:
// queda pendiente y se reintenta en el siguiente cambio o al entrar.
import { api } from '../api/client'
import { getLang, hasStoredLang, setLang, type Lang } from './i18n'

const PENDING_KEY = 'teikem.lang.pending'

function isLang(value: unknown): value is Lang {
  return value === 'es' || value === 'en'
}

function markPending(): void {
  try {
    globalThis.localStorage?.setItem(PENDING_KEY, '1')
  } catch {
    // sin almacenamiento: no se puede recordar el pendiente
  }
}

function clearPending(): void {
  try {
    globalThis.localStorage?.removeItem(PENDING_KEY)
  } catch {
    // nada que limpiar
  }
}

function isPending(): boolean {
  try {
    return globalThis.localStorage?.getItem(PENDING_KEY) != null
  } catch {
    return false
  }
}

/** Manda el idioma vigente al servidor. Nunca lanza: si falla queda pendiente. */
export async function pushLangToServer(lang: Lang = getLang()): Promise<void> {
  try {
    const { error } = await api.PUT('/api/v1/me/language', { body: { lang } })
    if (error) markPending()
    else clearPending()
  } catch {
    markPending()
  }
}

/** Cambio hecho por la persona con el selector: se guarda local (setLang) y, con sesión, se manda al servidor una sola vez. */
export function changeLang(next: Lang, hasSession: boolean): void {
  if (next === getLang()) return
  setLang(next)
  if (hasSession) void pushLangToServer(next)
  else markPending() // sin sesión no se llama: se manda al entrar
}

/**
 * Al cargar la sesión (login o recarga): sin elección local se arranca en el idioma guardado en el servidor; con elección local
 * no se pisa, y si había un envío pendiente se reintenta con el idioma elegido en este dispositivo.
 * Devuelve true si se aplicó el idioma del servidor.
 */
export function reconcileLang(preferredLang: string | null | undefined): boolean {
  if (!hasStoredLang()) {
    if (!isLang(preferredLang)) return false
    if (preferredLang !== getLang()) setLang(preferredLang)
    return true
  }
  if (isPending()) void pushLangToServer(getLang())
  return false
}
