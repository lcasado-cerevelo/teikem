// Descartar (posponer) sugerencias: por cuántos días y por qué (opcional). Se descartan los motivos que se ven hoy: si el producto cae después en otro, vuelve a salir.
import { zodResolver } from '@hookform/resolvers/zod'
import { useMemo } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { useT } from '../../kernel/i18n'
import { Field, NumberInput, TextArea, toast } from '../../kernel/ui'
import { FormModal } from '../clients/contractUi'
import { useSuggestionActions, useSuggestionSettings, type OfferSuggestionDto } from './offerSuggestionsApi'

const P = 'offerSuggestions.dismiss'

export function DismissDialog({ rows, onClose, onDone }: { rows: OfferSuggestionDto[]; onClose: () => void; onDone: (productIds: string[]) => void }) {
  const settings = useSuggestionSettings()
  // el plazo por omisión sale de los criterios: se espera a tenerlo para abrir el formulario
  if (settings.isPending) return null
  return <Dialog rows={rows} days={settings.data?.dismissDays ?? 30} onClose={onClose} onDone={onDone} />
}

function Dialog({ rows, days, onClose, onDone }: { rows: OfferSuggestionDto[]; days: number; onClose: () => void; onDone: (productIds: string[]) => void }) {
  const t = useT()
  const { dismiss } = useSuggestionActions()
  const schema = useMemo(() => {
    const range = t(`${P}.daysError`)
    return z.object({ days: z.number(range).int(range).min(1, range).max(365, range), reason: z.string().trim().max(300, t(`${P}.reasonError`)) })
  }, [t])
  const form = useForm<z.input<typeof schema>>({ resolver: zodResolver(schema), defaultValues: { days, reason: '' } })
  return (
    <FormModal
      id="osg-dismiss"
      title={rows.length === 1 ? t(`${P}.titleOne`, { name: rows[0].name ?? '' }) : t(`${P}.title`, { n: rows.length })}
      open
      onClose={onClose}
      form={form}
      saveLabel={t(`${P}.confirm`)}
      onSubmit={async (v) => {
        await dismiss.mutateAsync({
          items: rows.map((r) => ({ productPublicId: r.productPublicId, types: (r.reasons ?? []).map((x) => x.type ?? '') })),
          days: v.days,
          reason: v.reason.trim() || null,
        })
        toast.success(t(`${P}.done`, { n: rows.length }))
        onDone(rows.map((r) => r.productPublicId ?? ''))
      }}
    >
      <p className="osg-note">{t(`${P}.body`)}</p>
      <Field name="days" label={t(`${P}.days`)} required>
        <NumberInput min={1} max={365} step={1} />
      </Field>
      <Field name="reason" label={t(`${P}.reason`)}>
        <TextArea rows={2} maxLength={300} />
      </Field>
    </FormModal>
  )
}
