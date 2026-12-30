// 2026-12-30 — ficha del usuario (Sistema → Roles y usuarios → Editar) → «Teléfonos que firman pedidos» (admin.users, módulo SALES_ORDERS): los teléfonos que esta
// persona registró en la app del vendedor para que sus pedidos sin conexión suban firmados solos. Se pueden quitar (un teléfono perdido); registrarlos, solo desde el teléfono.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { ModuleKeys, useCan, useModule } from '../../kernel/access'
import { api, applyProblemDetails, unwrap } from '../../kernel/api/client'
import type { components } from '../../kernel/api/schema'
import { useFormat } from '../../kernel/format'
import { useT } from '../../kernel/i18n'
import { Chip, ConfirmDialog, toast } from '../../kernel/ui'
import './userSalesPhones.css'

type Phone = components['schemas']['SalesDeviceKeyDto']

export function UserSalesPhonesSection({ userId }: { userId: number | null | undefined }) {
  const sales = useModule(ModuleKeys.SalesOrders)
  const canAdmin = useCan('admin.users')
  if (!sales || !canAdmin || !userId) return null
  return <PhonesBody userId={userId} />
}

function PhonesBody({ userId }: { userId: number }) {
  const t = useT()
  const f = useFormat()
  const qc = useQueryClient()
  const queryKey = ['/api/v1/users/{userId}/sales-device-keys', userId]
  const phones = useQuery({
    queryKey,
    queryFn: () => unwrap(api.GET('/api/v1/users/{userId}/sales-device-keys', { params: { path: { userId } } })),
    meta: { handleAccessDenied: false },
  })
  const revoke = useMutation({
    mutationFn: (publicId: string) => unwrap(api.DELETE('/api/v1/users/{userId}/sales-device-keys/{publicId}', { params: { path: { userId, publicId } } })),
    onSettled: () => qc.invalidateQueries({ queryKey }),
  })
  const [removing, setRemoving] = useState<Phone | null>(null)
  const nameOf = (p: Phone | null) => p?.deviceName || t('salesPhones.unnamed')

  return (
    <section className="usp" aria-labelledby={`usp-${userId}-h`} data-testid="user-sales-phones">
      <h3 id={`usp-${userId}-h`}>{t('salesPhones.title')}</h3>
      <p className="help">{t('salesPhones.help')}</p>
      {phones.isPending && <p role="status">{t('common.loading')}</p>}
      {phones.isError && <p className="ferr" role="alert">{applyProblemDetails(phones.error).title}</p>}
      {phones.data?.length === 0 && <p role="status"><b>{t('salesPhones.empty')}</b></p>}
      {(phones.data ?? []).length > 0 && (
        <ul className="usp-list" aria-label={t('salesPhones.title')}>
          {phones.data!.map((p) => (
            <li key={p.publicId} className="usp-row">
              <div className="usp-main">
                <b>{nameOf(p)}</b> {(p.protection === 'BIOMETRIC' || p.protection === 'PIN') && <Chip>{t(`salesPhones.${p.protection}`)}</Chip>}
                <span className="help">{t('salesPhones.since', { when: f.dateTime(p.createdAtUtc) })}</span>
              </div>
              <button type="button" className="btn sm" aria-label={t('salesPhones.removeOf', { name: nameOf(p) })} onClick={() => setRemoving(p)}>{t('salesPhones.remove')}</button>
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog
        open={removing !== null}
        title={t('salesPhones.removeTitle', { name: nameOf(removing) })}
        message={t('salesPhones.removeBody')}
        confirmLabel={t('salesPhones.remove')}
        tone="danger"
        onConfirm={async () => {
          await revoke.mutateAsync(removing!.publicId!)
          toast.success(t('salesPhones.removed', { name: nameOf(removing) }))
        }}
        onClose={() => setRemoving(null)}
      />
    </section>
  )
}
