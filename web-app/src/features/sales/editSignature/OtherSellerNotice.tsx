// 2026-12-30 — el aviso de la orden de otro vendedor (ficha, borrador y pedido guiado): de quién es y qué falta para cambiarla. Sin el permiso, que solo se puede ver;
// con él, «firme con su contraseña» y el botón Firmar o, ya firmada, hasta cuándo vale la firma. Nada si la orden es de quien la mira.
import { useFormat } from '../../../kernel/format'
import { useT } from '../../../kernel/i18n'
import { useNow } from '../authorizations/useNow'
import { useEditSignature } from './editSignatureContext'
import { editAccess, ownerName, validSignature, type OtherSellerOrder } from './editSignatureRules'
import './editSignature.css'

export function OtherSellerNotice({ order }: { order: OtherSellerOrder | null | undefined }) {
  const access = editAccess(order)
  if (!order || access === 'OWN') return null
  return <Notice order={order} blocked={access === 'BLOCKED'} />
}

function Notice({ order, blocked }: { order: OtherSellerOrder; blocked: boolean }) {
  const t = useT()
  const f = useFormat()
  const sign = useEditSignature()
  const now = useNow(15_000)
  const seller = ownerName(order) ?? t('salesEditSign.otherSeller')
  const until = blocked ? null : validSignature(order.editSignatureValidUntilUtc, sign.signedUntil(order.publicId), now)
  const tone = blocked ? 'blocked' : until ? 'signed' : 'pending'
  return (
    <div className={`ses-notice ses-${tone}`} role="status" data-testid="other-seller">
      <p>{t(`salesEditSign.notice.${tone}`, { seller, time: until ? f.time(until) : '' })}</p>
      {tone === 'pending' && <button type="button" className="btn sm" onClick={() => void sign.ensure(order)}>{t('salesEditSign.sign')}</button>}
    </div>
  )
}
