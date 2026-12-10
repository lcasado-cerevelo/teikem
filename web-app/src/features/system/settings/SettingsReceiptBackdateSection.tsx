// Lote 269 — Ajustes → Operación → «Recibos con fecha anterior» (módulo WMS_LOTSERIAL, admin.tenant): cuántos días hacia atrás se puede fechar un recibo
// sin el permiso `warehouse.receive_backdate` (`receiptBackdateDays`, 0 a 365; 7 por omisión; 0 = solo hoy). Se guarda por PUT /tenant/settings; el 400 del
// servidor («Los días hacia atrás para registrar recibos deben estar entre 0 y 365.») sale debajo del campo (el `Form` lo pone solo).
import { useForm } from 'react-hook-form'
import { useT } from '../../../kernel/i18n'
import { Field, Form, IconCheckin, NumberInput, Panel, toast } from '../../../kernel/ui'
import { backdateDaysError, RECEIPT_BACKDATE_DEFAULT_DAYS, RECEIPT_BACKDATE_MAX_DAYS, RECEIPT_BACKDATE_MIN_DAYS } from '../../warehouse/receiptDate'
import { useSaveTenantSettings, type TenantSettingsDto } from '../tenantSettingsApi'

export function SettingsReceiptBackdateSection({ settings, canEdit }: { settings: TenantSettingsDto; canEdit: boolean }) {
  const t = useT()
  const save = useSaveTenantSettings()
  const form = useForm<{ receiptBackdateDays: number | null }>({ values: { receiptBackdateDays: settings.receiptBackdateDays ?? RECEIPT_BACKDATE_DEFAULT_DAYS } })
  const dirty = form.formState.isDirty
  return (
    <Panel className="set-gap" icon={<IconCheckin />} title={t('docDate.settings.title')}>
      <Form
        form={form}
        onSubmit={async (v) => {
          if (backdateDaysError(v.receiptBackdateDays)) {
            form.setError('receiptBackdateDays', { message: t('docDate.settings.range') })
            return
          }
          await save.mutateAsync({ receiptBackdateDays: v.receiptBackdateDays })
          toast.success(t('system.settings.saved'))
        }}
      >
        <fieldset className="set-fs" disabled={!canEdit}>
          <div className="r2">
            <Field name="receiptBackdateDays" label={t('docDate.settings.label')} help={t('docDate.settings.help')}>
              <NumberInput min={RECEIPT_BACKDATE_MIN_DAYS} max={RECEIPT_BACKDATE_MAX_DAYS} step={1} className="mono" />
            </Field>
          </div>
          <p className="set-d">{t('docDate.settings.hint')}</p>
        </fieldset>
        {canEdit && (
          <div className="set-actions">
            <button type="button" className="btn" disabled={!dirty || form.formState.isSubmitting} onClick={() => form.reset()}>
              {t('system.settings.discard')}
            </button>
            <button type="submit" className="btn flow" disabled={!dirty || form.formState.isSubmitting}>
              {form.formState.isSubmitting ? t('system.settings.saving') : t('system.settings.save')}
            </button>
          </div>
        )}
      </Form>
    </Panel>
  )
}
