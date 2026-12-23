// 2026-12-23 — dibuja las páginas de un PDF en la pantalla (vista previa del shopper de una oferta) con pdfjs, que solo se carga al usarlo.

/** Pinta cada página en un `canvas` y la va entregando; `cancelled` corta el trabajo si la vista previa cambió. */
export async function renderPdfPages(pdf: Blob, onPage: (canvas: HTMLCanvasElement, page: number, total: number) => void, cancelled: () => boolean): Promise<void> {
  const pdfjs = await import('pdfjs-dist')
  pdfjs.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
  const task = pdfjs.getDocument({ data: new Uint8Array(await pdf.arrayBuffer()) })
  try {
    const doc = await task.promise
    for (let n = 1; n <= doc.numPages && !cancelled(); n++) {
      const page = await doc.getPage(n)
      const viewport = page.getViewport({ scale: 1.5 })
      const canvas = document.createElement('canvas')
      canvas.width = Math.ceil(viewport.width)
      canvas.height = Math.ceil(viewport.height)
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('canvas')
      await page.render({ canvas, canvasContext: ctx, viewport }).promise
      page.cleanup()
      if (!cancelled()) onPage(canvas, n, doc.numPages)
    }
  } finally {
    void task.destroy()
  }
}
