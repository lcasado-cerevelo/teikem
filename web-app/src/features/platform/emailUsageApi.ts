// «Correos enviados» (2026-12-17, solo el administrador de la plataforma): consumo, límites con aviso, historial de avisos y cuenta de Brevo (solo el
// NOMBRE de la variable de entorno; la llave nunca viaja). Rutas /api/v1/platform/email-usage y /api/v1/platform/email-accounts.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, unwrap } from '../../kernel/api/client'
import type { components } from '../../kernel/api/schema'

export type EmailUsageReportDto = components['schemas']['EmailUsageReportDto']
export type EmailUsageRowDto = components['schemas']['EmailUsageRowDto']
export type EmailUsageLimitDto = components['schemas']['EmailUsageLimitDto']
export type EmailUsageLimitRequest = components['schemas']['EmailUsageLimitRequest']
export type EmailUsageAlertDto = components['schemas']['EmailUsageAlertDto']
export type BrevoAccountsDto = components['schemas']['BrevoAccountsDto']
export type BrevoTenantAccountDto = components['schemas']['BrevoTenantAccountDto']

const USAGE = '/api/v1/platform/email-usage'
const LIMITS = '/api/v1/platform/email-usage/limits'
const ALERTS = '/api/v1/platform/email-usage/alerts'
const ACCOUNTS = '/api/v1/platform/email-accounts'

export interface EmailUsageQuery {
  from?: string
  to?: string
  groupBy: 'DAY' | 'MONTH'
  tenant?: string
  kind?: string
  account?: string
}

export function useEmailUsage(query: EmailUsageQuery) {
  const q = { ...query, from: query.from || undefined, to: query.to || undefined, tenant: query.tenant || undefined, kind: query.kind || undefined, account: query.account || undefined }
  return useQuery({ queryKey: [USAGE, q], queryFn: () => unwrap(api.GET('/api/v1/platform/email-usage', { params: { query: q } })) })
}

export function useEmailLimits() {
  return useQuery({ queryKey: [LIMITS], queryFn: () => unwrap(api.GET('/api/v1/platform/email-usage/limits')) })
}

export function useEmailAlerts() {
  return useQuery({ queryKey: [ALERTS], queryFn: () => unwrap(api.GET('/api/v1/platform/email-usage/alerts', { params: { query: { take: 200 } } })) })
}

export function useBrevoAccounts() {
  return useQuery({ queryKey: [ACCOUNTS], queryFn: () => unwrap(api.GET('/api/v1/platform/email-accounts')) })
}

/** Las mutaciones de los límites: al terminar se recargan límites y avisos (un cambio puede avisar al instante). */
export function useEmailLimitMutations() {
  const qc = useQueryClient()
  const refresh = () => Promise.all([qc.invalidateQueries({ queryKey: [LIMITS] }), qc.invalidateQueries({ queryKey: [ALERTS] })])
  return {
    create: useMutation({ mutationFn: (body: EmailUsageLimitRequest) => unwrap(api.POST('/api/v1/platform/email-usage/limits', { body })), onSuccess: refresh }),
    update: useMutation({
      mutationFn: ({ publicId, body }: { publicId: string; body: EmailUsageLimitRequest }) =>
        unwrap(api.PUT('/api/v1/platform/email-usage/limits/{publicId}', { params: { path: { publicId } }, body })),
      onSuccess: refresh,
    }),
    setActive: useMutation({
      mutationFn: ({ publicId, isActive }: { publicId: string; isActive: boolean }) =>
        unwrap(api.PUT('/api/v1/platform/email-usage/limits/{publicId}/active', { params: { path: { publicId } }, body: { isActive } })),
      onSuccess: refresh,
    }),
    remove: useMutation({
      mutationFn: async (publicId: string) => {
        const { error } = await api.DELETE('/api/v1/platform/email-usage/limits/{publicId}', { params: { path: { publicId } } })
        if (error) throw error
      },
      onSuccess: refresh,
    }),
  }
}

/** Cuenta de Brevo: cambiar o quitar el nombre de la variable (global o de una compañía). */
export function useBrevoAccountMutations() {
  const qc = useQueryClient()
  const done = (data: BrevoAccountsDto) => qc.setQueryData([ACCOUNTS], data)
  return {
    setGlobal: useMutation({ mutationFn: (variable: string | null) => unwrap(api.PUT('/api/v1/platform/email-accounts/global', { body: { variable } })), onSuccess: done }),
    setTenant: useMutation({
      mutationFn: ({ publicId, variable }: { publicId: string; variable: string | null }) =>
        unwrap(api.PUT('/api/v1/platform/email-accounts/tenants/{publicId}', { params: { path: { publicId } }, body: { variable } })),
      onSuccess: done,
    }),
    removeTenant: useMutation({
      mutationFn: (publicId: string) => unwrap(api.DELETE('/api/v1/platform/email-accounts/tenants/{publicId}', { params: { path: { publicId } } })),
      onSuccess: done,
    }),
  }
}
