import { StyleSheet } from 'react-native'
import { act, fireEvent, render } from '@testing-library/react-native'
import { __resetAllForTests } from 'expo-sqlite'

import { api } from '../api/client'
import { getSessionState } from '../auth/session'
import { __resetDbForTests } from '../db/database'
import { getKv, KvKeys, setKv } from '../db/kv'
import { LanguageSelector } from '../ui/LanguageSelector'
import { __resetLangForTests, getLang, hasLocalLangChoice } from './i18n'
import { chooseLang, syncLangOnLogin } from './languagePreference'

jest.mock('../api/client', () => ({ api: { PUT: jest.fn() } }))
jest.mock('../auth/session', () => ({ ...jest.requireActual('../auth/session'), getSessionState: jest.fn() }))

const put = api.PUT as unknown as jest.Mock
const sessionState = getSessionState as unknown as jest.Mock

function withSession(on: boolean) {
  sessionState.mockReturnValue({ session: on ? { accessToken: 'x' } : null })
}

beforeEach(() => {
  __resetAllForTests()
  __resetDbForTests()
  __resetLangForTests()
  put.mockReset()
  put.mockResolvedValue({ response: { ok: true } })
  withSession(true)
})

describe('selector de idioma y preferencia del servidor', () => {
  it('llama al endpoint una sola vez por cambio y guarda la elección local', async () => {
    const { getByTestId } = await render(<LanguageSelector />)
    await act(async () => fireEvent.press(getByTestId('lang-en')))
    expect(put).toHaveBeenCalledTimes(1)
    expect(put).toHaveBeenCalledWith('/api/v1/me/language', { body: { lang: 'en' } })
    expect(getLang()).toBe('en')
    expect(getKv(KvKeys.lang)).toBe('en')
    expect(getKv(KvKeys.langPending)).toBeNull()
  })

  it('sin sesión no llama; queda pendiente y se manda al entrar', async () => {
    withSession(false)
    await chooseLang('en')
    expect(put).not.toHaveBeenCalled()
    expect(getKv(KvKeys.langPending)).toBe('en')
    withSession(true)
    await syncLangOnLogin('es')
    expect(put).toHaveBeenCalledTimes(1)
    expect(getLang()).toBe('en')
    expect(getKv(KvKeys.langPending)).toBeNull()
  })

  it('si falla la red no lanza, deja pendiente y reintenta en el siguiente cambio', async () => {
    put.mockRejectedValueOnce(new Error('network'))
    await expect(chooseLang('en')).resolves.toBeUndefined()
    expect(getKv(KvKeys.langPending)).toBe('en')
    await chooseLang('es')
    expect(put).toHaveBeenLastCalledWith('/api/v1/me/language', { body: { lang: 'es' } })
    expect(getKv(KvKeys.langPending)).toBeNull()
  })

  it('un 4xx/5xx tampoco bloquea: queda pendiente', async () => {
    put.mockResolvedValueOnce({ response: { ok: false } })
    await chooseLang('en')
    expect(getKv(KvKeys.langPending)).toBe('en')
  })

  it('el idioma del servidor no pisa la elección local', async () => {
    setKv(KvKeys.lang, 'es')
    __resetLangForTests()
    await syncLangOnLogin('en')
    expect(getLang()).toBe('es')
    expect(put).not.toHaveBeenCalled()
  })

  it('sin elección local, aplica el idioma guardado en el servidor (sin guardarlo como elección)', async () => {
    expect(hasLocalLangChoice()).toBe(false)
    await syncLangOnLogin('en')
    expect(getLang()).toBe('en')
    expect(hasLocalLangChoice()).toBe(false)
    expect(put).not.toHaveBeenCalled()
  })

  it('ignora valores inválidos del servidor', async () => {
    await syncLangOnLogin('fr')
    expect(getLang()).toBe('es')
  })
})

describe('LanguageSelector: tamaño', () => {
  it('los botones ES/EN miden al menos 44 px de alto', async () => {
    const { getByTestId } = await render(<LanguageSelector />)
    const style = StyleSheet.flatten(getByTestId('lang-es').props.style)
    expect(style.minHeight).toBeGreaterThanOrEqual(44)
  })
})
