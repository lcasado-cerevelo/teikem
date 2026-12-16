import { Platform } from 'react-native';
import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import * as IntentLauncher from 'expo-intent-launcher';
import { api } from '@config/axios';
import { toApiError } from '@utils/salesOrderRules';
import { ACTION_VIEW, PDF_MIME, PDF_UTI, looksLikePdf, pdfFileName, pdfPath, viewIntent } from '@utils/salesPdfRules';

// 2026-12-15 (requerimiento 13) — el PDF de la orden de venta en el teléfono del vendedor: se baja con la firma de la compañía (GET /sales-orders/{id}/pdf, el
// mismo acceso que el detalle) a un archivo TEMPORAL de la app (caché: el sistema lo puede borrar) y se abre en el visor del teléfono o se comparte con la hoja
// del sistema (WhatsApp, correo…). Cada vez se baja de nuevo: el documento siempre trae los datos vigentes de la orden. Sin señal no hay PDF (lo arma el servidor).
// Módulos nativos: expo-file-system, expo-sharing y expo-intent-launcher (exigen un APK construido con ellos).

/** Error con lo que la pantalla necesita para escoger el mensaje (ver pdfErrorKey). */
export class PdfError extends Error {
  constructor(public readonly network: boolean, public readonly status?: number, public readonly noShare = false) {
    super('pdf');
  }
}

function folder(): Directory {
  const dir = new Directory(Paths.cache, 'pedidos-pdf');
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

async function fetchBytes(tenantId: number, path: string): Promise<Uint8Array> {
  let bytes: Uint8Array;
  try {
    const { data } = await api.get<ArrayBuffer>(path, { tenantId, silentForbidden: true, responseType: 'arraybuffer', timeout: 60_000 });
    bytes = new Uint8Array(data);
  } catch (e) {
    const err = toApiError(e);
    throw new PdfError(err.network, err.status);
  }
  if (!looksLikePdf(bytes)) throw new PdfError(false, 500);
  return bytes;
}

/**
 * Solo la app exportada a web (verificación visual): no hay archivos ni hoja de compartir del teléfono; el PDF se abre en una pestaña nueva del navegador.
 * Devuelve true si lo atendió.
 */
async function openOnWeb(tenantId: number, path: string): Promise<boolean> {
  if (Platform.OS !== 'web') return false;
  const bytes = await fetchBytes(tenantId, path);
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: PDF_MIME }));
  window.open(url, '_blank');
  return true;
}

/**
 * Baja el PDF y lo abre (what = VIEW) o lo comparte (SHARE). En el teléfono: archivo temporal + visor u hoja de compartir; en la web exportada, pestaña nueva.
 */
export async function openOrderPdf(what: 'VIEW' | 'SHARE', tenantId: number, orderPublicId: string, orderNumber: string, lng: string | null | undefined, title: string): Promise<void> {
  await openPdfAt(what, tenantId, pdfPath(orderPublicId, lng), pdfFileName(orderNumber), title);
}

/**
 * 2026-12-15 (informe diario de visitas): lo mismo para cualquier PDF del API (path relativo a la base, con su idioma) que se guarda como `fileName`.
 * Lo usa «Ver PDF» / «Compartir PDF» del informe del día.
 */
export async function openPdfAt(what: 'VIEW' | 'SHARE', tenantId: number, path: string, fileName: string, title: string): Promise<void> {
  if (await openOnWeb(tenantId, path)) return;
  const file = await downloadPdfAt(tenantId, path, fileName);
  if (what === 'VIEW') await viewOrderPdf(file, title);
  else await shareOrderPdf(file, title);
}

/** Baja el PDF de la orden y lo deja en la caché de la app. Devuelve el archivo. */
export async function downloadOrderPdf(tenantId: number, orderPublicId: string, orderNumber: string, lng: string | null | undefined): Promise<File> {
  return downloadPdfAt(tenantId, pdfPath(orderPublicId, lng), pdfFileName(orderNumber));
}

async function downloadPdfAt(tenantId: number, path: string, fileName: string): Promise<File> {
  const bytes = await fetchBytes(tenantId, path);
  const file = new File(folder(), fileName);
  if (file.exists) file.delete();
  file.create();
  file.write(bytes);
  return file;
}

/** Abre el PDF: en Android, en el visor del teléfono (y si no hay visor, la hoja de compartir); en iOS, la hoja de compartir trae la vista previa. */
export async function viewOrderPdf(file: File, title: string): Promise<void> {
  if (Platform.OS === 'android') {
    try {
      await IntentLauncher.startActivityAsync(ACTION_VIEW, viewIntent(file.contentUri));
      return;
    } catch {
      // sin aplicación que abra PDF: se ofrece compartir (Drive, correo… lo pueden abrir)
    }
  }
  await shareOrderPdf(file, title);
}

/** La hoja de compartir del sistema con el PDF (WhatsApp, correo, Drive…). */
export async function shareOrderPdf(file: File, title: string): Promise<void> {
  if (!(await Sharing.isAvailableAsync())) throw new PdfError(false, undefined, true);
  await Sharing.shareAsync(file.uri, { mimeType: PDF_MIME, UTI: PDF_UTI, dialogTitle: title });
}
