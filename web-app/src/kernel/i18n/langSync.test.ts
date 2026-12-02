import { beforeEach, describe, expect, it, vi } from 'vitest'

const put = vi.fn()
vi.mock('../api/client', () => ({ api: { PUT: (...args: unknown[]) => put(...args) } }))

import { getLang, hasStoredLang, setLang } from './i18n'
import { changeLang, reconcileLang } from './langSync'

beforeEach(() => {
  localStorage.clear()
  put.mockReset()
  put.mockResolvedValue({ data: { lang: 'en' } })
  setLang('es')
  localStorage.clear() // el dispositivo vuelve a no tener elección guardada
})

describe('langSync', () => {
  it('el selector con sesión llama al endpoint una sola vez por cambio', () => {
    changeLang('en', true)
    expect(getLang()).toBe('en')
    expect(put).toHaveBeenCalledTimes(1)
    expect(put).toHaveBeenCalledWith('/api/v1/me/language', { body: { lang: 'en' } })
    changeLang('en', true) // mismo idioma: no hay cambio
    expect(put).toHaveBeenCalledTimes(1)
  })

  it('sin sesión no llama al servidor, pero guarda local y deja el envío pendiente', async () => {
    changeLang('en', false)
    expect(put).not.toHaveBeenCalled()
    expect(hasStoredLang()).toBe(true)
    reconcileLang('es') // al entrar: la elección local manda y se manda al servidor
    await vi.waitFor(() => expect(put).toHaveBeenCalledTimes(1))
    expect(getLang()).toBe('en')
  })

  it('no pisa la elección local con la preferencia del servidor', () => {
    setLang('en')
    expect(reconcileLang('es')).toBe(false)
    expect(getLang()).toBe('en')
    expect(put).not.toHaveBeenCalled()
  })

  it('sin elección local aplica el idioma guardado en el servidor', () => {
    expect(hasStoredLang()).toBe(false)
    expect(reconcileLang('en')).toBe(true)
    expect(getLang()).toBe('en')
    setLang('es')
  })

  it('ignora una preferencia desconocida o vacía', () => {
    expect(reconcileLang(null)).toBe(false)
    expect(reconcileLang('fr')).toBe(false)
    expect(getLang()).toBe('es')
  })

  it('si falla la red no lanza y reintenta en el siguiente login', async () => {
    put.mockRejectedValueOnce(new Error('net'))
    changeLang('en', true)
    await vi.waitFor(() => expect(localStorage.getItem('teikem.lang.pending')).toBe('1'))
    reconcileLang('es')
    await vi.waitFor(() => expect(put).toHaveBeenCalledTimes(2))
    await vi.waitFor(() => expect(localStorage.getItem('teikem.lang.pending')).toBeNull())
  })
})
