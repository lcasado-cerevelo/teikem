// Selector «Idioma» de los formularios de alta (usuario, chofer, invitación al portal) y de «Idioma de los avisos» del cliente.
// Siempre hay un idioma: se muestra preseleccionado el de la compañía (o el del cliente) y, si la persona no lo toca, NO se manda
// nada y el servidor pone ese mismo. Idiomas: 'es' y 'en' (los del API, PreferredLanguageRules).
import { useState } from 'react'
import { useT } from '../i18n'

export type LangCode = 'es' | 'en'

/** Normaliza lo que manda el API: solo 'es' o 'en'; cualquier otra cosa → null. */
export function asLangCode(v: string | null | undefined): LangCode | null {
  const s = (v ?? '').trim().toLowerCase()
  return s === 'es' || s === 'en' ? s : null
}

/** Estado del selector: `value` es lo que se ve (elegido o el de por omisión) y `request` lo que se manda (null si no lo tocaron). */
export function useLangChoice(defaultLang: string | null | undefined) {
  const [chosen, setChosen] = useState<LangCode | null>(null)
  const value: LangCode = chosen ?? asLangCode(defaultLang) ?? 'es'
  return { value, request: chosen, setChosen, reset: () => setChosen(null) }
}

export interface LangChoiceProps {
  id: string
  label: string
  value: string
  onChange: (lang: LangCode) => void
  disabled?: boolean
  help?: string
}

export function LangChoice({ id, label, value, onChange, disabled, help }: LangChoiceProps) {
  const t = useT()
  return (
    <div className="f">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={asLangCode(value) ?? 'es'} disabled={disabled} onChange={(e) => onChange(e.target.value === 'en' ? 'en' : 'es')}>
        <option value="es">{t('ui.lang.es')}</option>
        <option value="en">{t('ui.lang.en')}</option>
      </select>
      {help && <p className="help">{help}</p>}
    </div>
  )
}
