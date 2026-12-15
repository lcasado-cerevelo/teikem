// Selector nativo del navegador (`<input type="time">`): regla del dueño de FECHAS (2026-12-11) — tocar el campo VACÍO abre el selector, no solo su ícono.
// `showPicker()` existe en Chrome/Edge 99+, Firefox 101+ y Safari 16+; donde no existe (o el navegador lo niega) no pasa nada: el ícono sigue abriéndolo.

/** Abre el selector del navegador si el campo está vacío (con valor, el clic deja el cursor para corregir un dígito). */
export function openPickerIfEmpty(el: HTMLInputElement | null | undefined): void {
  if (!el || el.value !== '' || el.disabled || el.readOnly) return
  openPicker(el)
}

/** Abre el selector del navegador del campo (sin error si no se puede). */
export function openPicker(el: HTMLInputElement | null | undefined): void {
  if (!el || typeof el.showPicker !== 'function') return
  try {
    el.showPicker()
  } catch {
    // sin gesto del usuario o campo oculto: el navegador lo rechaza; se queda el ícono
  }
}
