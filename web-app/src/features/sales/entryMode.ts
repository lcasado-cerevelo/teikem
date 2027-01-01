// Modo de captura de una orden de venta (2026-11-11, pedido de Luis): «Asistente» (paso a paso, pantalla completa, pensado para tableta y celular) o «Formulario»
// (la ventana de siempre, todo a la vista). Es UNA sola forma de crear la orden con dos modos: el modo se recuerda POR PERSONA (por usuario, en el servidor),
// un borrador se retoma en el último modo usado y, mientras esté en borrador, se puede cambiar de uno a otro (se guarda primero).
import { useCallback } from 'react'
import { useSession } from '../../app/session'
import { useQueryClient } from '@tanstack/react-query'
import { preferenceQuery, useUserPreference } from '../../kernel/prefs/useUserPreference'

export type EntryMode = 'wizard' | 'full'

const KEY = 'teikem.salesEntryMode.'

/** Sin preferencia guardada: el asistente en pantallas angostas (celular, tableta vertical) y el formulario en escritorio. */
export function defaultEntryMode(): EntryMode {
  try {
    return window.matchMedia('(max-width: 900px)').matches ? 'wizard' : 'full'
  } catch {
    return 'full'
  }
}

export function readEntryMode(userId: number | undefined): EntryMode {
  try {
    const v = userId != null ? window.localStorage.getItem(KEY + userId) : null
    if (v === 'wizard' || v === 'full') return v
  } catch {
    /* sin almacenamiento (ventana privada): se usa el modo por omisión */
  }
  return defaultEntryMode()
}

export function writeEntryMode(userId: number | undefined, mode: EntryMode): void {
  if (userId == null) return
  try {
    window.localStorage.setItem(KEY + userId, mode)
  } catch {
    /* sin almacenamiento: no se recuerda, no es un error */
  }
}

/** `const [mode, setMode] = useEntryMode()` — el modo de esta persona, guardado en el servidor (por persona y compañía, en cualquier aparato). Mientras llega la respuesta
 * (o si falla) se usa la copia de este navegador y, sin ella, el modo por omisión; `setMode` lo guarda en los dos lados (y no hace nada si ya es ese). */
export function useEntryMode(): [EntryMode, (m: EntryMode) => void] {
  const userId = useSession().me?.userId
  const [server, saveServer] = useUserPreference('sales.entryMode')
  const mode: EntryMode = server === 'wizard' || server === 'full' ? server : readEntryMode(userId)
  const setMode = useCallback(
    (m: EntryMode) => {
      if (m === mode) return
      writeEntryMode(userId, m)
      saveServer(m)
    },
    [userId, saveServer, mode],
  )
  return [mode, setMode]
}

/** Cuánto se espera la respuesta del servidor al decidir el modo en un clic; pasado eso se usa la copia de este navegador (red lenta o caída). */
const RESOLVE_WAIT_MS = 3000

/**
 * `const resolveMode = useResolveEntryMode()` — el modo con el que se ABRE una orden, para usarlo dentro de un clic: si la preferencia del servidor
 * todavía no llegó, la espera (hasta 3 s) en vez de decidir con la copia de este navegador, que puede estar vieja (la persona cambió de modo en otro
 * aparato). Antes, un clic dado nada más cargar la pantalla abría el borrador en el modo que no era.
 */
export function useResolveEntryMode(): () => Promise<EntryMode> {
  const userId = useSession().me?.userId
  const qc = useQueryClient()
  return useCallback(async () => {
    try {
      const server = await Promise.race([
        qc.ensureQueryData(preferenceQuery('sales.entryMode')),
        new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), RESOLVE_WAIT_MS)),
      ])
      if (server === 'wizard' || server === 'full') return server
    } catch {
      /* sin respuesta del servidor: vale la copia de este navegador */
    }
    return readEntryMode(userId)
  }, [qc, userId])
}

/** Dirección del asistente: sin id abre uno nuevo; con id retoma ese borrador. */
export function wizardPath(orderPublicId?: string | null): string {
  return orderPublicId ? `/sales-orders/new-order?order=${encodeURIComponent(orderPublicId)}` : '/sales-orders/new-order'
}
