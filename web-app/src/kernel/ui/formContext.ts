// Contextos internos de Form/Field: el campo actual (nombre, id, error) y el registro de nombres que pinta el
// formulario (para saber qué errores del servidor no tienen campo y mostrarlos arriba).
import { createContext, useContext, useEffect } from 'react'

export interface FieldInfo {
  name: string
  id: string
  invalid: boolean
  required: boolean
  describedBy?: string
}

export const FieldContext = createContext<FieldInfo | null>(null)

/** Datos del <Field> que envuelve al control. Los inputs del kit lo usan para registrarse. */
export function useFieldInfo(component: string): FieldInfo {
  const info = useContext(FieldContext)
  if (!info) throw new Error(`${component} debe ir dentro de <Field name="…">`)
  return info
}

export interface FieldRegistry {
  add: (name: string) => void
  remove: (name: string) => void
}

export const FieldRegistryContext = createContext<FieldRegistry | null>(null)

/**
 * Lote 261: un control propio (p. ej. un grupo de opciones `<fieldset>` con `register`) que pinta él mismo el error de su campo se anota aquí, para que
 * `<Form>` no repita arriba el error del servidor de ese nombre como «sin campo». `useFormFieldName('salesSubmitReauthMode')`.
 */
export function useFormFieldName(name: string): void {
  const registry = useContext(FieldRegistryContext)
  useEffect(() => {
    registry?.add(name)
    return () => registry?.remove(name)
  }, [registry, name])
}
