// Idioma preferido en el servidor: una llamada por cambio, sin sesión queda pendiente y se manda al entrar, la elección del aparato no se pisa, el idioma guardado solo se aplica sin elección local.
import { clearSession, saveSession } from '../auth/session'
import { StoreKeys, storeDelete, storeGet, storeSet } from '../storage'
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
  it('sin sesión cambia el idioma, no llama, lo anota pendiente y lo manda al entrar', async () => {
    chooseLang('en')
    await flush()
    expect(getLang()).toBe('en')
    expect(puts).toEqual([])
    expect(await storeGet(StoreKeys.langPending)).toBe('en')
    await login()
    await syncLangOnLogin('es')
    expect(puts).toEqual([{ lang: 'en' }])
    expect(getLang()).toBe('en')
    expect(await storeGet(StoreKeys.langPending)).toBeNull()
  })
  it('el pendiente anotado antes de entrar sobrevive a reiniciar la app', async () => {
    chooseLang('en')
    await flush()
    resetLangSyncForTests() // la app se cerró: solo queda lo guardado en el aparato
    await login()
    await syncLangOnLogin('es')
    expect(puts).toEqual([{ lang: 'en' }])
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
  it('la elección del aparato no la pisa el servidor (y se guarda en la cuenta al entrar)', async () => {
    chooseLang('es')
    await flush()
    await login()
    await syncLangOnLogin('en')
    expect(getLang()).toBe('es')
    expect(puts).toEqual([{ lang: 'es' }])
  })
  it('elegir otra vez el idioma que ya estaba elegido no vuelve a llamar', async () => {
    await login()
    chooseLang('en')
    await flush()
    chooseLang('en')
    await flush()
    expect(puts).toEqual([{ lang: 'en' }])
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
