// Lote 264 — imprimir documentos de despacho (uno, o «Imprimir todas» en UN solo PDF): pide el contenido al servidor (`POST /sales-dispatch/documents`, que asigna el
// DSP-##### en la primera impresión), arma el PDF en el navegador (`kernel/ui/dispatchDocPdf`) y lo manda con `printPdf` por la impresora de DOCUMENTOS de esta estación
// (QZ Tray directo si corresponde; si no, el diálogo del navegador o la descarga en un teléfono). Después refresca el tablero (número y veces impreso).
// Más de 100 órdenes (el máximo del servidor por llamada): se piden en tandas de 100, una tras otra y en el orden dado, y se arma UN solo PDF con todas.
import { useQueryClient } from '@tanstack/react-query'
import { useContext, useState } from 'react'
import { SessionContext } from '../../../app/session'
import { ApiError, applyProblemDetails } from '../../../kernel/api/problem'
import { useLang, useT } from '../../../kernel/i18n'
import { toast } from '../../../kernel/ui'
import { dispatchDocFileName, renderDispatchDocsPdf } from '../../../kernel/ui/dispatchDocPdf'
import { hasCompanyLogo, loadCompanyPdfLogo } from '../../../kernel/ui/pdfLogo'
import { outcomeMessage, printWith } from '../../printing/printActions'
import { useStationOptions } from '../../printing/printingApi'
import { readStationConfig, resolvePrinter } from '../../printing/stationConfig'
import { printBatches } from './boardRules'
import { DISPATCH_BOARD_PREFIX, fetchDispatchDocuments, type SalesDispatchDocumentDto } from './dispatchBoardApi'

export function useDispatchDocPrint() {
  const t = useT()
  const lang = useLang()
  const qc = useQueryClient()
  const session = useContext(SessionContext)
  const options = useStationOptions()
  const [busy, setBusy] = useState(false)

  /** Imprime los documentos de esas órdenes (todas, en ese orden, en un solo PDF). Devuelve cuántos se imprimieron (0 si falló). */
  async function print(orderPublicIds: readonly string[]): Promise<number> {
    if (orderPublicIds.length === 0) return 0
    setBusy(true)
    try {
      // una tanda tras otra (no en paralelo): el servidor numera cada orden con su candado y así el PDF queda en el orden pedido
      const docs: SalesDispatchDocumentDto[] = []
      for (const batch of printBatches(orderPublicIds)) docs.push(...(await fetchDispatchDocuments(batch)))
      const printer = resolvePrinter('doc', readStationConfig(session?.tenantId ?? null), options.data)
      const logo = hasCompanyLogo() ? await loadCompanyPdfLogo('dark') : null
      const printedAt = new Date()
      const company = session?.me?.tenantName ?? ''
      const outcome = await printWith(printer, () => renderDispatchDocsPdf({ docs, company, locale: lang, printedAt }, { logo }), dispatchDocFileName(docs, printedAt))
      const m = outcomeMessage(outcome, t)
      const head = docs.length === 1 ? t('dispatchBoard.print.doneOne', { number: docs[0].number ?? '' }) : t('dispatchBoard.print.doneMany', { n: docs.length })
      if (m.tone === 'success') toast.success(`${head} ${m.text}`)
      else toast.info(`${head} ${m.text}`)
      return docs.length
    } catch (e) {
      toast.error(e instanceof ApiError || !(e instanceof Error) ? applyProblemDetails(e).title : t('printing.jobs.failed', { reason: e.message }))
      return 0
    } finally {
      setBusy(false)
      // el número y las veces impreso cambian (también si falló a medias: el servidor ya numeró)
      void qc.invalidateQueries({ queryKey: DISPATCH_BOARD_PREFIX })
    }
  }

  return { print, busy }
}
