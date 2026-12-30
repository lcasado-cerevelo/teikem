// Foco que pone la PANTALLA y no la persona (un `Modal` que se abre lleva el foco a su primer campo, y al cerrarse lo devuelve): los controles que se
// despliegan solos al entrar (el calendario de `DateField`) no deben abrirse con él, porque taparían el diálogo recién abierto (en 360 px, hasta sus botones).
let quiet = false

/** `el.focus()` marcado como puesto por la pantalla (los eventos de foco son síncronos: la marca dura solo mientras se reparten). */
export function focusQuietly(el: HTMLElement | null | undefined, options?: FocusOptions): void {
  if (!el) return
  quiet = true
  try {
    el.focus(options)
  } finally {
    quiet = false
  }
}

/** true mientras se reparte el evento de un `focusQuietly`. */
export function isQuietFocus(): boolean {
  return quiet
}
