// Lote 262 — repartir una línea del recibo en varias partes con `POST /receipts/{publicId}/lines/{lineId}/split` (una sola llamada,
// todo o nada; antes eran llamadas sueltas de línea y solo en un recibo directo sin documento). Se ofrece en TODO recibo abierto: con
// o sin documento (orden de compra o aviso), directo a posición o con acomodo; no en productos por serie ni en líneas con cruce de
// plataforma. Cada parte lleva su cantidad, su posición destino y, en productos por lote, su lote y su vencimiento (obligatorio, con
// el aviso de vencido o a ≤ 30 días que no bloquea). La parte 1 se queda en la línea; las demás nacen como hermanas. Lo que una parte
// deja vacío (la posición) lo toma de la línea. Con tandas ya confirmadas la parte 1 conserva el lote de la línea y no baja de lo
// asentado. De 2 a 20 partes y sin pasar de 200 líneas en el recibo. Errores del servidor (`parts[i].…`) bajo el campo de su parte; los
// demás (409/422) arriba. Lógica pura en receiptSplit.ts.
import { zodResolver } from '@hookform/resolvers/zod'
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo } from 'react'
import { useFieldArray, useForm, useWatch } from 'react-hook-form'
import { z } from 'zod'
import { ApiError } from '../../kernel/api/problem'
import type { components } from '../../kernel/api/schema'
import { useLang, useT } from '../../kernel/i18n'
import { DateInput, Field, Form, Modal, NumberInput, TextInput, toast } from '../../kernel/ui'
import { IconClose } from '../../kernel/ui/icons'
import { productLabel, useSplitReceiptLine, warehouseKeys, type ReceiptDetailDto } from './api'
import { formatNumber, lotExpiryRequired, remapProblemFields } from './lineRules'
import { LotExpiryNotice } from './LotExpiryNotice'
import { PackCapture } from './PackQuantity'
import { BinPickerInput } from './pickers'
import { canAddPart, initialSplitParts, partFromLine, splitContextOf, splitFieldFor, splitPartIssues, splitRequestBody, splitTotal, SPLIT_MIN_PARTS } from './receiptSplit'
import { TARGET_EXCLUDED_ZONE_TYPES } from './receivingMode'
import { useProductPacks } from './useProductPacks'

type LineDto = components['schemas']['ReceiptLineDto']

export interface ReceiptSplitModalProps {
  receipt: ReceiptDetailDto
  line: LineDto
  onClose: () => void
  /** La ficha que devolvió el reparto. */
  onSaved?: (receipt: ReceiptDetailDto) => void
}

export function ReceiptSplitModal({ receipt, line, onClose, onSaved }: ReceiptSplitModalProps) {
  const t = useT()
  const lang = useLang()
  const qc = useQueryClient()
  const split = useSplitReceiptLine()
  const header = receipt.header ?? {}
  const publicId = header.publicId ?? ''
  const isReturn = header.typeCode === 'RETURN'
  const ctx = useMemo(() => splitContextOf(line, isReturn), [line, isReturn])
  const lotTracked = ctx.trackingTypeCode === 'LOT'
  const expiryRequired = lotExpiryRequired(ctx.trackingTypeCode, isReturn)
  const lineCount = receipt.lines?.length ?? 0

  const schema = useMemo(
    () =>
      z
        .object({
          parts: z.array(z.object({ receivedQty: z.number().nullable(), targetBinId: z.string(), lot: z.string(), expiryDate: z.string() })),
        })
        .superRefine((v, zc) => {
          for (const issue of splitPartIssues(v.parts, ctx))
            zc.addIssue({ code: 'custom', path: ['parts', issue.index, issue.field], message: t(issue.key, issue.params) })
        }),
    [t, ctx],
  )
  const form = useForm({ resolver: zodResolver(schema), defaultValues: { parts: initialSplitParts(line) } })
  const { fields, append, remove } = useFieldArray({ control: form.control, name: 'parts' })
  // idioma sin reiniciar: si ya se intentó guardar, los errores de la pantalla se vuelven a escribir en el idioma nuevo
  const { trigger, formState } = form
  const tried = formState.submitCount > 0
  useEffect(() => {
    if (tried) void trigger()
    // solo al cambiar el idioma (o el esquema que depende de él)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schema])
  const watched = useWatch({ control: form.control, name: 'parts' })
  const total = splitTotal(watched ?? [])
  // empaque de recibo del producto (2026-12-30): ayuda para la cantidad de cada parte
  const pack = useProductPacks([line.productPublicId], 'receiving')(line.productPublicId)
  const formId = `receipt-split-${line.id ?? 0}`
  const product = line.sku || line.productName || ''

  return (
    <Modal
      open
      size="lg"
      title={t('warehouse.receipts.split.title', { product })}
      onClose={onClose}
      dismissible={!form.formState.isSubmitting}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose} disabled={form.formState.isSubmitting}>
            {t('common.cancel')}
          </button>
          <button type="submit" form={formId} className="btn flow" disabled={form.formState.isSubmitting}>
            {form.formState.isSubmitting ? t('common.loading') : t('warehouse.receipts.split.save')}
          </button>
        </>
      }
    >
      <Form
        id={formId}
        form={form}
        onSubmit={async (v) => {
          // rowVersion de la caché al enviar (cambia con cada línea guardada en la rejilla)
          const cached = qc.getQueryData<ReceiptDetailDto>([warehouseKeys.receipt[0], publicId])
          let dto: ReceiptDetailDto
          try {
            dto = await split.mutateAsync({ publicId, lineId: line.id ?? 0, body: splitRequestBody(v.parts, ctx, cached?.rowVersion ?? receipt.rowVersion ?? null) })
          } catch (err) {
            // 409 (otro usuario cambió el recibo, tandas, cruce de plataforma): la ficha se vuelve a pedir
            if (err instanceof ApiError && err.code === 'conflict') void qc.invalidateQueries({ queryKey: [warehouseKeys.receipt[0], publicId] })
            throw remapProblemFields(err, splitFieldFor)
          }
          toast.success(t('warehouse.receipts.split.saved', { count: v.parts.length }))
          onSaved?.(dto)
          onClose()
        }}
      >
        <p className="note rsp-intro">
          {t('warehouse.receipts.split.intro', { product: productLabel({ sku: line.sku, name: line.productName }) })}{' '}
          {line.documentExpectedQty != null && (line.splitCount ?? 1) > 1
            ? t('warehouse.receipts.split.documentNote', { qty: formatNumber(line.documentExpectedQty, lang), n: line.splitCount ?? 1 })
            : ''}
        </p>
        {ctx.postedQty > 0 && <p className="note rsp-intro">{t('warehouse.receipts.split.postedNote', { n: formatNumber(ctx.postedQty, lang) })}</p>}
        <div className="rsp-parts">
          {fields.map((f, i) => {
            const lockLot = i === 0 && ctx.postedQty > 0
            return (
              <fieldset key={f.id} className="rsp-part">
                <legend className="rsp-legend">
                  <span>{t('warehouse.receipts.split.part', { n: i + 1 })}</span>
                  {i === 0 && <span className="rsp-faint">{t('warehouse.receipts.split.partStays')}</span>}
                </legend>
                {fields.length > SPLIT_MIN_PARTS && (
                  <button
                    type="button"
                    className="rowbtn danger rsp-del"
                    aria-label={t('warehouse.receipts.split.removePart', { n: i + 1 })}
                    title={t('warehouse.receipts.split.removePart', { n: i + 1 })}
                    onClick={() => remove(i)}
                  >
                    <IconClose />
                  </button>
                )}
                <div className={lotTracked ? 'rsp-grid rsp-grid-lot' : 'rsp-grid'}>
                  <div className="wpk-field">
                    <Field name={`parts.${i}.receivedQty`} label={t('warehouse.receipts.split.qty')} required>
                      <NumberInput min={0} step="0.001" />
                    </Field>
                    <PackCapture
                      pack={pack}
                      quantity={watched?.[i]?.receivedQty}
                      label={`${t('warehouse.receipts.split.part', { n: i + 1 })} · ${t('warehouse.receipts.split.qty')}`}
                      onUse={(units) => form.setValue(`parts.${i}.receivedQty`, units, { shouldDirty: true, shouldValidate: true })}
                    />
                  </div>
                  <Field name={`parts.${i}.targetBinId`} label={t('warehouse.receipts.split.target')} help={i === 0 ? undefined : t('warehouse.receipts.split.targetHelp')}>
                    <BinPickerInput
                      warehousePublicId={header.warehousePublicId}
                      excludeZoneTypeCodes={TARGET_EXCLUDED_ZONE_TYPES}
                      placeholder={t('warehouse.receipts.lines.targetPlaceholder')}
                    />
                  </Field>
                  {lotTracked && (
                    <>
                      <Field name={`parts.${i}.lot`} label={t('warehouse.receipts.fields.lot')} required help={lockLot ? t('warehouse.receipts.split.lotLocked') : undefined}>
                        <TextInput maxLength={60} readOnly={lockLot} />
                      </Field>
                      <Field name={`parts.${i}.expiryDate`} label={t('warehouse.receipts.fields.expiryDate')} required={expiryRequired}>
                        <DateInput readOnly={lockLot && Boolean(line.expiryDate)} />
                      </Field>
                    </>
                  )}
                </div>
                {lotTracked && <LotExpiryNotice expiry={watched?.[i]?.expiryDate} />}
              </fieldset>
            )
          })}
        </div>
        <div className="rsp-foot">
          <button type="button" className="btn sm" disabled={!canAddPart(fields.length, lineCount)} onClick={() => append(partFromLine(line, null))}>
            {t('warehouse.receipts.split.addPart')}
          </button>
          <span className="rsp-total" role="status">
            {t('warehouse.receipts.split.total', { total: formatNumber(total, lang) })}
            {line.expectedQty != null ? ` · ${t('warehouse.receipts.split.expected', { qty: formatNumber(line.expectedQty, lang) })}` : ''}
          </span>
        </div>
      </Form>
    </Modal>
  )
}
