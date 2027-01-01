// El modo con el que se abre una orden DENTRO de un clic: manda la preferencia del servidor aunque todavía no haya llegado (se espera), y la copia
// de este navegador solo vale si el servidor no responde. Antes, un clic dado nada más cargar la pantalla usaba la copia vieja del navegador.
import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const server = vi.hoisted(() => ({ answer: (): Promise<string | null> => Promise.resolve(null) }))

vi.mock('../../app/session', () => ({ useSession: () => ({ me: { userId: 7 } }) }))
vi.mock('../../kernel/prefs/useUserPreference', () => ({
  useUserPreference: () => [null, () => undefined, false],
  preferenceQuery: (key: string) => ({ queryKey: ['me', 'preferences', key], queryFn: () => server.answer(), staleTime: Infinity }),
}))

import { useResolveEntryMode, writeEntryMode } from './entryMode'

function setup() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  return renderHook(() => useResolveEntryMode(), { wrapper }).result
}

describe('modo de captura al abrir una orden (dentro de un clic)', () => {
  beforeEach(() => window.localStorage.clear())

  it('espera la respuesta del servidor y la prefiere a la copia vieja de este navegador', async () => {
    writeEntryMode(7, 'wizard')
    let release: (v: string) => void = () => undefined
    server.answer = () => new Promise<string>((resolve) => { release = resolve })
    const pending = setup().current()
    release('full')
    expect(await pending).toBe('full')
  })

  it('sin preferencia en el servidor vale la copia de este navegador', async () => {
    writeEntryMode(7, 'wizard')
    server.answer = () => Promise.resolve(null)
    expect(await setup().current()).toBe('wizard')
  })

  it('si el servidor falla vale la copia de este navegador', async () => {
    writeEntryMode(7, 'wizard')
    server.answer = () => Promise.reject(new Error('sin red'))
    expect(await setup().current()).toBe('wizard')
  })
})
