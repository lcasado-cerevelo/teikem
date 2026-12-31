// Guardar un formulario que sigue abierto: mientras la petición viaja, la persona puede seguir escribiendo. `form.reset(guardado)` a secas borraba eso (la
// fecha recién vaciada volvía sola y «Guardar» quedaba apagado). `keepEditsWhileSaving` toma una foto al enviar y devuelve la función que, con la respuesta,
// deja lo guardado como punto de partida y vuelve a poner encima SOLO lo que se cambió después de enviar.
import type { FieldValues, Path, PathValue, UseFormReturn } from 'react-hook-form'

/** Rutas de los valores que cambiaron entre dos fotos («endDate», «levels.0.maxTransitHours»); una lista que cambió de largo va entera. */
export function changedPaths(before: unknown, after: unknown, base = ''): string[] {
  if (Object.is(before, after)) return []
  const walk =
    (Array.isArray(before) && Array.isArray(after) && before.length === after.length) || (isPlain(before) && isPlain(after))
  if (!walk) return base ? [base] : []
  const a = before as Record<string, unknown>
  const b = after as Record<string, unknown>
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap((k) => changedPaths(a[k], b[k], base ? `${base}.${k}` : k))
}

function isPlain(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && Object.getPrototypeOf(v) === Object.prototype
}

/**
 * Se llama al EMPEZAR `onSubmit`; la función que devuelve se llama con los valores guardados, en lugar de `form.reset`.
 * ```ts
 * const settle = keepEditsWhileSaving(form)
 * const updated = await save.mutateAsync(body)
 * settle(valuesOf(updated))
 * ```
 */
export function keepEditsWhileSaving<T extends FieldValues, C, O>(form: UseFormReturn<T, C, O>): (saved: T) => void {
  const sent = structuredClone(form.getValues())
  return (saved) => {
    const now = structuredClone(form.getValues())
    const edited = changedPaths(sent, now)
    form.reset(saved, { keepDirtyValues: false })
    for (const path of edited) {
      const value = path.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], now)
      form.setValue(path as Path<T>, value as PathValue<T, Path<T>>, { shouldDirty: true })
    }
  }
}
