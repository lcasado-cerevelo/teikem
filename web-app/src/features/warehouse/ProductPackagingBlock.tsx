// Bloque «Empaque» de Nuevo / Editar producto (2026-12-30, Parte 1 de «Empaques y venta por paquete»), dentro del formulario del editor.
// - Casilla «Mismo empaque para recibo, almacenaje y despacho»: marcada, un renglón que vale para los tres; desmarcada, los tres renglones, que arrancan
//   con el valor del renglón único. Un renglón vacío dice «Por unidad».
// - Volver a marcarla con renglones distintos pide confirmar: los tres quedan con el de recibo. El diálogo lo abre y lo cierra el editor
//   (`confirming`), que mientras tanto no se deja cerrar con Escape.
// - Reglas y cuerpos del API en `productPackagingRules.ts`.
import type { ReactNode } from 'react'
import { useFormContext, useWatch } from 'react-hook-form'
import { useLang, useT } from '../../kernel/i18n'
import { ComboSelectInput, ConfirmDialog, Field, NumberInput, type SelectOption } from '../../kernel/ui'
import { formatNumber } from './lineRules'
import { PACK_FIELDS, PACK_KINDS, allPacksEqual, isPerUnit, writtenPacks, type PackKind, type PackValue, type PackagingValues } from './productPackagingRules'
import './productPackaging.css'

const K = 'productPackaging'

export interface ProductPackagingBlockProps {
  idPrefix: string
  /** Unidades de medida del catálogo (la unidad base no se ofrece como empaque). */
  uomOptions: SelectOption[]
  confirming: boolean
  onConfirming: (open: boolean) => void
  /** Va al final del bloque: «Se vende solo por paquete» (referida al empaque de recibo). */
  children?: ReactNode
}

export function ProductPackagingBlock({ idPrefix, uomOptions, confirming, onConfirming, children }: ProductPackagingBlockProps) {
  const t = useT()
  const lang = useLang()
  const { control, setValue, clearErrors } = useFormContext<PackagingValues & { baseUom: string }>()
  const [same, packUom, packQty, storagePackUom, storagePackQty, dispatchPackUom, dispatchPackQty, baseUom] = useWatch({
    control,
    name: ['samePack', 'packUom', 'packQty', 'storagePackUom', 'storagePackQty', 'dispatchPackUom', 'dispatchPackQty', 'baseUom'],
  })
  const packs = writtenPacks({ packUom, packQty, storagePackUom, storagePackQty, dispatchPackUom, dispatchPackQty })
  const options = uomOptions.filter((o) => o.value !== baseUom)
  const titleId = `${idPrefix}-pack`
  const helpId = `${titleId}-help`

  /** Almacenaje y despacho: al desmarcar toman el valor del renglón único; al marcar se vacían (ocultos no cuentan). */
  const setOthers = (value: PackValue) => {
    for (const kind of ['storage', 'dispatch'] as const) {
      setValue(PACK_FIELDS[kind].uom, value.uom, { shouldDirty: true })
      setValue(PACK_FIELDS[kind].qty, value.qty, { shouldDirty: true })
      clearErrors([PACK_FIELDS[kind].uom, PACK_FIELDS[kind].qty])
    }
  }
  const join = () => {
    setOthers({ uom: '', qty: null })
    setValue('samePack', true, { shouldDirty: true })
  }
  const toggle = (checked: boolean) => {
    if (!checked) {
      setOthers(packs.receiving)
      setValue('samePack', false, { shouldDirty: true })
    } else if (allPacksEqual(packs)) join()
    else onConfirming(true)
  }

  const describe = (p: PackValue) => {
    if (isPerUnit(p)) return t(`${K}.confirm.perUnit`)
    if (!p.uom || p.qty == null) return t(`${K}.confirm.incomplete`)
    return t(`${K}.confirm.packOf`, { unit: uomOptions.find((o) => o.value === p.uom)?.label ?? p.uom, n: formatNumber(p.qty, lang) })
  }

  return (
    <section className="pe-block" aria-labelledby={titleId}>
      <h3 id={titleId} className="pe-block-title">
        {t(`${K}.title`)}
      </h3>
      <div className="pe-active productPackaging-same">
        <label className="sw">
          <input type="checkbox" role="switch" checked={same} onChange={(e) => toggle(e.target.checked)} aria-describedby={helpId} />
          <span className="tk" aria-hidden="true" />
          <span>{t(`${K}.same`)}</span>
        </label>
        <p className="help" id={helpId}>
          {t(same ? `${K}.sameHelp` : `${K}.separateHelp`)}
        </p>
      </div>
      {PACK_KINDS.map((kind) => (kind === 'receiving' || !same) && <PackLine key={kind} kind={kind} separate={!same} idPrefix={titleId} pack={packs[kind]} options={options} />)}
      {children}
      <ConfirmDialog
        open={confirming}
        title={t(`${K}.confirm.title`)}
        message={t(`${K}.confirm.message`, { pack: describe(packs.receiving) })}
        confirmLabel={t(`${K}.confirm.ok`)}
        onConfirm={join}
        onClose={() => onConfirming(false)}
      />
    </section>
  )
}

/** Un renglón: unidad del empaque y cuántas unidades base trae. Con los tres a la vista lleva su rótulo (y es un grupo con ese nombre). */
function PackLine({ kind, separate, idPrefix, pack, options }: { kind: PackKind; separate: boolean; idPrefix: string; pack: PackValue; options: SelectOption[] }) {
  const t = useT()
  const nameId = `${idPrefix}-${kind}`
  const field = PACK_FIELDS[kind]
  return (
    <div className={separate ? 'productPackaging-line separate' : 'productPackaging-line'} role={separate ? 'group' : undefined} aria-labelledby={separate ? nameId : undefined}>
      {separate && (
        <p id={nameId} className="productPackaging-name">
          {t(`${K}.kinds.${kind}`)}
        </p>
      )}
      <Field name={field.uom} label={t('warehouse.products.editor.packUom')} help={isPerUnit(pack) ? t(`${K}.perUnit`) : undefined}>
        <ComboSelectInput options={options} placeholder={t('warehouse.products.fields.none')} />
      </Field>
      <Field name={field.qty} label={t('warehouse.products.editor.packQty')} tip={separate ? undefined : t('warehouse.products.editor.packHelp')}>
        <NumberInput className="mono" min={0} />
      </Field>
    </div>
  )
}
