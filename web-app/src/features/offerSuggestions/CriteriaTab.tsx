// Pestaña «Criterios»: los números con los que se decide qué sugerir y cuánto descontar, uno por compañía. Los límites y los valores por omisión los manda el API.
import { zodResolver } from '@hookform/resolvers/zod'
import { useMemo } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { applyProblemDetails } from '../../kernel/api/problem'
import { useFormat } from '../../kernel/format'
import { useT } from '../../kernel/i18n'
import { Field, Form, IconGear, NumberInput, Panel, Spinner, toast } from '../../kernel/ui'
import { useSuggestionActions, useSuggestionSettings, type OfferSuggestionSettingsDto, type OfferSuggestionSettingsRequest } from './offerSuggestionsApi'
import { CRITERIA_GROUPS, type CriterionKey } from './offerSuggestionsRules'

const P = 'offerSuggestions.criteria'

export function CriteriaTab() {
  const query = useSuggestionSettings()
  if (query.isPending) return <Spinner block />
  if (query.isError) return <p className="ferr" role="alert">{applyProblemDetails(query.error).title}</p>
  return <CriteriaForm key={query.data.updatedAtUtc ?? 'new'} settings={query.data} />
}

function CriteriaForm({ settings }: { settings: OfferSuggestionSettingsDto }) {
  const t = useT()
  const f = useFormat()
  const { saveSettings } = useSuggestionActions()
  const limits = useMemo(() => new Map((settings.criteria ?? []).map((c) => [c.key ?? '', c])), [settings.criteria])
  const schema = useMemo(() => {
    const shape: Record<string, z.ZodNumber> = {}
    for (const { fields } of CRITERIA_GROUPS)
      for (const k of fields) {
        const c = limits.get(k)
        const message = t(`${P}.range`, { min: c?.min ?? 0, max: c?.max ?? 0 })
        shape[k] = z.number(message).int(message).min(c?.min ?? 0, message).max(c?.max ?? Number.MAX_SAFE_INTEGER, message)
      }
    return z.object(shape).superRefine((v, ctx) => {
      if (v.discountMedium < v.discountLow || v.discountHigh < v.discountMedium) ctx.addIssue({ code: 'custom', path: ['discountHigh'], message: t(`${P}.order`) })
    })
  }, [limits, t])
  const values = useMemo(() => Object.fromEntries(CRITERIA_GROUPS.flatMap((g) => g.fields.map((k: CriterionKey) => [k, settings[k] ?? 0]))), [settings])
  const form = useForm<Record<string, number>>({ resolver: zodResolver(schema), defaultValues: values })
  return (
    <Form
      form={form}
      onSubmit={async (v) => {
        await saveSettings.mutateAsync(v as OfferSuggestionSettingsRequest)
        toast.success(t(`${P}.saved`))
      }}
    >
      <Panel icon={<IconGear />} title={t(`${P}.title`)}>
        <p className="osg-note">{t(`${P}.intro`)}</p>
        {CRITERIA_GROUPS.map((g) => (
          <fieldset key={g.key} className="osg-group">
            <legend>{t(`${P}.group.${g.key}`)}</legend>
            <div className="osg-grid">
              {g.fields.map((k) => (
                <Field key={k} name={k} label={t(`${P}.field.${k}`)} help={t(`${P}.default`, { n: f.number(limits.get(k)?.default ?? 0) })} tip={t(`${P}.help.${k}`)}>
                  <NumberInput min={limits.get(k)?.min} max={limits.get(k)?.max} step={1} />
                </Field>
              ))}
            </div>
          </fieldset>
        ))}
        <div className="osg-actions">
          <button type="submit" className="btn flow" disabled={form.formState.isSubmitting}>{t(`${P}.save`)}</button>
          <button type="button" className="btn" onClick={() => limits.forEach((c, k) => form.setValue(k, c.default ?? 0, { shouldDirty: true, shouldValidate: true }))}>{t(`${P}.reset`)}</button>
          {settings.updatedAtUtc && <span className="osg-sub">{t(`${P}.updated`, { name: settings.updatedByName ?? '—', date: f.dateTime(settings.updatedAtUtc) })}</span>}
        </div>
      </Panel>
    </Form>
  )
}
