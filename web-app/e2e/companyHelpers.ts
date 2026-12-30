// La compañía de las pruebas se llama distinto en cada base («Advance Logistics» en el CI, «Advance Depot» en otras): los recorridos que comprueban su
// nombre (el de un archivo exportado, el del logo, una lista de compañías) lo preguntan al API en vez de llevarlo escrito.
import type { APIRequestContext } from '@playwright/test'
import { API_URL, apiHeaders, ok } from './staffHelpers'

/** Nombre de la compañía de las pruebas, como lo dice el API. */
export async function companyName(request: APIRequestContext): Promise<string> {
  return (await ok<{ tenantName: string }>(request.get(`${API_URL}/api/v1/me`, { headers: await apiHeaders(request) }), 'me')).tenantName
}

/** El nombre como sale en un nombre de archivo: «Advance Logistics» → `advance-logistics`. */
export async function companySlug(request: APIRequestContext): Promise<string> {
  return (await companyName(request)).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
}
