// Idioma preferido en el servidor: una llamada por cambio, sin sesión no llama, la elección del aparato no se pisa, el idioma guardado solo se aplica sin elección local.
import { clearSession, saveSession } from '../auth/session'
import { StoreKeys, storeDelete, storeSet } from '../storage'
import { getLang, initLang, resetLangForTests } from './i18n'
import { chooseLang, resetLangSyncForTests, syncLangOnLogin } from './langSync'

let puts: unknown[]
let fail: boolean
const flush = () => new Promise((r) => setTimeout(r, 20))

beforeEach(async () => {
  puts = []
  fail = false
  resetLangForTests()
  resetLangSyncForTests()
  await storeDelete(StoreKeys.lang)
  await storeDelete(StoreKeys.langPending)
  await clearSession()
  globalThis.fetch = jest.fn(async (req: Request) => {
    if (req.method === 'PUT' && new URL(req.url).pathname === '/api/v1/me/language') {
      if (fail) throw new Error('sin red')
      puts.push(JSON.parse(await req.clone().text()))
    }
    return new Response(JSON.stringify({ lang: 'en' }), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }) as unknown as typeof fetch
})

const login = () => saveSession({ accessToken: 'a', refreshToken: 'r', tenantId: 1 })

describe('selector de idioma y servidor', () => {
  it('con sesión llama al servidor una sola vez por cambio', async () => {
    await login()
    chooseLang('en')
    await flush()
    expect(getLang()).toBe('en')
    expect(puts).toEqual([{ lang: 'en' }])
  })
  it('sin sesión cambia el idioma pero no llama', async () => {
    chooseLang('en')
    await flush()
    expect(getLang()).toBe('en')
    expect(puts).toEqual([])
  })
  it('si falla la red no lanza y reintenta en el siguiente login', async () => {
    await login()
    fail = true
    chooseLang('en')
    await flush()
    expect(puts).toEqual([])
    fail = false
    await syncLangOnLogin('es')
    expect(puts).toEqual([{ lang: 'en' }])
    expect(getLang()).toBe('en')
  })
  it('la elección del aparato no la pisa el servidor', async () => {
    chooseLang('es')
    await syncLangOnLogin('en')
    expect(getLang()).toBe('es')
  })
  it('un idioma guardado en el aparato (arranque) tampoco lo pisa', async () => {
    await storeSet(StoreKeys.lang, 'es')
    await initLang()
    await syncLangOnLogin('en')
    expect(getLang()).toBe('es')
  })
  it('sin elección local aplica el idioma guardado en el servidor', async () => {
    await syncLangOnLogin('en')
    expect(getLang()).toBe('en')
    expect(puts).toEqual([])
  })
})
