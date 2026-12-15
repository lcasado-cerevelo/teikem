// 2026-12-15 (requerimiento 13 del plan de ventas y rutas) — reglas puras del PDF de la orden en «Mis pedidos»: la ruta del API con el idioma, el nombre del
// archivo temporal, qué mensaje mostrar ante un error y la intención de Android para abrirlo en el visor. Sin React ni módulos nativos: se prueban con
// `npm run test:salespdf` (Node).

/** Android Intent.FLAG_GRANT_READ_URI_PERMISSION: el visor puede leer el archivo de la app por su content:// (sin esto lo abre vacío). */
export const GRANT_READ_URI = 1;

/** Android Intent.ACTION_VIEW. */
export const ACTION_VIEW = 'android.intent.action.VIEW';

export const PDF_MIME = 'application/pdf';

/** Identificador de tipo de iOS para la hoja de compartir. */
export const PDF_UTI = 'com.adobe.pdf';

/** El idioma del documento: el de la app ('en' o, cualquier otro, 'es'). */
export function pdfLang(lng: string | null | undefined): 'es' | 'en' {
  return (lng ?? '').toLowerCase().startsWith('en') ? 'en' : 'es';
}

/** GET relativo a la base del API: `sales-orders/{id}/pdf?lang=es`. */
export function pdfPath(orderPublicId: string, lng: string | null | undefined): string {
  return `sales-orders/${encodeURIComponent(orderPublicId)}/pdf?lang=${pdfLang(lng)}`;
}

/** «OV-00012.pdf» (el mismo nombre que da el servidor): solo letras, números, guion y guion bajo. */
export function pdfFileName(orderNumber: string | null | undefined): string {
  const clean = (orderNumber ?? '').trim().replace(/[^\p{L}\p{N}_-]/gu, '-').replace(/^-+|-+$/g, '');
  return `${clean || 'orden'}.pdf`;
}

export type PdfErrorKey = 'SALES_PDF.NO_SIGNAL' | 'SALES_PDF.NOT_FOUND' | 'SALES_PDF.FORBIDDEN' | 'SALES_PDF.NO_SHARE' | 'SALES_PDF.ERROR';

/** La clave del mensaje para un error al bajar, abrir o compartir: sin respuesta = sin señal; 404, 403; el teléfono sin compartir; lo demás, genérico. */
export function pdfErrorKey(err: { network?: boolean; status?: number; noShare?: boolean } | null | undefined): PdfErrorKey {
  if (!err) return 'SALES_PDF.ERROR';
  if (err.noShare) return 'SALES_PDF.NO_SHARE';
  if (err.network) return 'SALES_PDF.NO_SIGNAL';
  if (err.status === 404) return 'SALES_PDF.NOT_FOUND';
  if (err.status === 403) return 'SALES_PDF.FORBIDDEN';
  return 'SALES_PDF.ERROR';
}

/** Los datos del intent de Android para abrir el PDF en el visor que tenga el teléfono. */
export function viewIntent(contentUri: string): { data: string; type: string; flags: number } {
  return { data: contentUri, type: PDF_MIME, flags: GRANT_READ_URI };
}

/** ¿Los bytes son un PDF? (la respuesta empieza con «%PDF»); así un error que llegue como 200 no se guarda como documento. */
export function looksLikePdf(bytes: Uint8Array | null | undefined): boolean {
  return !!bytes && bytes.length > 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;
}
