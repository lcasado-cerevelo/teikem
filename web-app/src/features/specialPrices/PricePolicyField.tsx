// 2026-12-30 (4.5 de docs/empaques-y-venta-por-paquete-diseno.md) — qué precio se le da al cliente o a la cadena: «Precio más bajo» (por omisión) o el de su lista.
// Va arriba de «Precios especiales». Lo cambia quien puede editar la ficha del dueño (cliente: clients.update; cadena: sales.chain); los demás lo leen.
import { useEffect, useId, useState } from 'react'
import { useCan } from '../../kernel/access'
import { applyProblemDetails } from '../../kernel/api/problem'
import { useT } from '../../kernel/i18n'
import { toast } from '../../kernel/ui'
import { useSavePricePolicy, type PricePolicy, type SpecialOwnerKind } from './specialPricesApi'
import './salePack.css'

export interface PricePolicyFieldProps {
  ownerKind: SpecialOwnerKind
  ownerPublicId: string
  ownerActive: boolean
  policy: PricePolicy
  /** Solo la cadena: el rowVersion de su ficha (409 si otra persona la cambió). */
  rowVersion?: string | null
}

export function PricePolicyField({ ownerKind, ownerPublicId, ownerActive, policy, rowVersion }: PricePolicyFieldProps) {
  const t = useT()
  const id = useId()
  const canEdit = useCan(ownerKind === 'client' ? 'clients.update' : 'sales.chain') && ownerActive
  const save = useSavePricePolicy(ownerKind, ownerPublicId)
  const [sel, setSel] = useState<PricePolicy>(policy)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => setSel(policy), [policy])
  const K = `pricePolicy.${ownerKind}`
  const optionLabel = (p: PricePolicy) => (p === 'OWN' ? t(`${K}.own`) : t('pricePolicy.lowest'))

  const submit = async () => {
    setError(null)
    try {
      await save.mutateAsync({ pricePolicy: sel, rowVersion: rowVersion ?? undefined })
      toast.success(t('pricePolicy.saved'))
    } catch (e) {
      const p = applyProblemDetails(e)
      setError(p.errors?.pricePolicy?.[0] ?? p.title)
    }
  }

  const help = (
    <p className="help spy-help" id={`${id}-help`}>
      {t(`${K}.${sel === 'OWN' ? 'ownHelp' : 'lowestHelp'}`)}
    </p>
  )
  if (!canEdit)
    return (
      <div className="spy">
        <p className="spy-read">
          {t(`${K}.label`)}: <b>{optionLabel(policy)}</b>
        </p>
        {help}
      </div>
    )
  return (
    <div className="spy">
      <div className="f">
        <label htmlFor={id}>{t(`${K}.label`)}</label>
        <select id={id} value={sel} aria-describedby={`${id}-help`} aria-invalid={error ? true : undefined} onChange={(e) => setSel(e.target.value === 'OWN' ? 'OWN' : 'LOWEST')}>
          <option value="LOWEST">{optionLabel('LOWEST')}</option>
          <option value="OWN">{optionLabel('OWN')}</option>
        </select>
      </div>
      <button type="button" className="btn flow" disabled={sel === policy || save.isPending} onClick={() => void submit()}>
        {save.isPending ? t('common.loading') : t('pricePolicy.save')}
      </button>
      {error && (
        <p className="ferr" role="alert">
          {error}
        </p>
      )}
      {help}
    </div>
  )
}
