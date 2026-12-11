// Reglas puras de «leer hasta el final» del documento legal (Política de privacidad y términos de uso): «Acepto» se enciende al llegar al final.
// En Android el desplazamiento se detiene a décimas o a unos píxeles del final y el último evento `onScroll` puede perderse (se descarta
// por `scrollEventThrottle` cuando el dedo o la inercia se detienen justo ahí); por eso se compara con tolerancia y la pantalla vuelve a
// evaluar también al soltar (`onScrollEndDrag`), al terminar la inercia (`onMomentumScrollEnd`) y cuando cambia el tamaño del contenido o
// del recuadro (`onContentSizeChange`/`onLayout`): un texto que cabe sin desplazar cuenta como leído.

/** Margen (px) para dar por leído el final del texto. */
export const LEGAL_END_TOLERANCE = 24;

export type ScrollMetrics = {
  contentOffset: { y: number };
  layoutMeasurement: { height: number };
  contentSize: { height: number };
};

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : NaN);

/** ¿El texto cabe en el recuadro sin desplazar? (sin medir todavía —alto 0— no cuenta). */
export function fitsWithoutScroll(contentHeight: number, viewportHeight: number, margin = LEGAL_END_TOLERANCE): boolean {
  const c = num(contentHeight);
  const v = num(viewportHeight);
  if (!(c > 0) || !(v > 0)) return false;
  return c <= v + margin;
}

/** ¿Llegó el lector al final del texto? (con tolerancia; un texto que cabe sin desplazar cuenta como leído). */
export function reachedEnd(m: ScrollMetrics | null | undefined, margin = LEGAL_END_TOLERANCE): boolean {
  if (!m) return false;
  const y = num(m.contentOffset?.y);
  const view = num(m.layoutMeasurement?.height);
  const content = num(m.contentSize?.height);
  if (!(view > 0) || !(content > 0)) return false;
  if (fitsWithoutScroll(content, view, margin)) return true;
  if (Number.isNaN(y)) return false;
  return y + view >= content - margin;
}

/** Junta lo último que se sabe del recuadro (desplazamiento, alto visible y alto del contenido) para reevaluar con cualquier evento. */
export function mergeMetrics(
  prev: ScrollMetrics,
  next: { y?: number; viewport?: number; content?: number },
): ScrollMetrics {
  return {
    contentOffset: { y: next.y ?? prev.contentOffset.y },
    layoutMeasurement: { height: next.viewport ?? prev.layoutMeasurement.height },
    contentSize: { height: next.content ?? prev.contentSize.height },
  };
}

export const EMPTY_METRICS: ScrollMetrics = { contentOffset: { y: 0 }, layoutMeasurement: { height: 0 }, contentSize: { height: 0 } };
