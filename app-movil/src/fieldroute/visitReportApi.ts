import { api } from '@config/axios';
import { postUntrackedVisit } from './fieldApi';
import { toCatalog, toDailyReport, toVisitContext, VR_API, type DailyReport, type VisitCatalog, type VisitContext, type VisitFormBody } from './visitReportTypes';

// 2026-12-15 (requerimiento 1) — llamadas del INFORME DIARIO DE VISITAS (`api/v1/sales-field/visit-report`, permiso sales.fieldtrack, módulo SALES_ORDERS).
// Cada una dice su compañía (`tenantId`: decide el token) y el idioma de la app (cabecera X-Lang: las etiquetas del catálogo y los mensajes de error llegan en
// ese idioma). `silentForbidden`: un 403 lo muestra la pantalla. Los nombres de campos y rutas viven en visitReportTypes.ts.

const opts = (tenantId: number, lang: string, extra?: Record<string, unknown>) => ({ tenantId, silentForbidden: true, headers: { 'X-Lang': lang.toLowerCase().startsWith('en') ? 'en' : 'es' }, ...extra });

export async function fetchVisitCatalog(tenantId: number, lang: string): Promise<VisitCatalog> {
  const { data } = await api.get<unknown>(VR_API.catalog, opts(tenantId, lang));
  return toCatalog(data);
}

/** El informe del día propio (date «AAAA-MM-DD»; months = ventana de la frecuencia). */
export async function fetchDailyReport(tenantId: number, lang: string, date: string, months?: number): Promise<DailyReport> {
  const { data } = await api.get<unknown>(VR_API.day, opts(tenantId, lang, { params: { date, months } }));
  return toDailyReport(data);
}

export async function fetchVisitContext(tenantId: number, lang: string, visitId: string, months?: number): Promise<VisitContext> {
  const { data } = await api.get<unknown>(VR_API.visit(visitId), opts(tenantId, lang, { params: { months } }));
  return toVisitContext(data);
}

/** Guarda el formulario como borrador (idempotente: reemplaza todo). */
export async function saveVisitForm(tenantId: number, lang: string, visitId: string, body: VisitFormBody, months?: number): Promise<VisitContext> {
  const { data } = await api.put<unknown>(VR_API.visit(visitId), body, opts(tenantId, lang, { params: { months } }));
  return toVisitContext(data);
}

/** Borra el registro de una visita (204; 409 si el día está sometido o la visita tiene pedido). */
export async function deleteReportVisit(tenantId: number, lang: string, visitId: string): Promise<void> {
  await api.delete(VR_API.visit(visitId), opts(tenantId, lang));
}

/** Guarda la ruta / pueblos y las acciones para mañana (borrador). */
export async function saveDayHeader(tenantId: number, lang: string, date: string, routeNote: string, conclusion: string): Promise<DailyReport> {
  const { data } = await api.put<unknown>(VR_API.dayHeader, { date, routeNote: routeNote.trim() || null, conclusion: conclusion.trim() || null }, opts(tenantId, lang));
  return toDailyReport(data);
}

/** Somete el día (avisa al supervisor). 400 con errors.visits = las pendientes; 409 ya sometido. */
export async function submitDailyReport(tenantId: number, lang: string, date: string, routeNote: string, conclusion: string): Promise<DailyReport> {
  const { data } = await api.post<unknown>(VR_API.submit, { date, routeNote: routeNote.trim() || null, conclusion: conclusion.trim() || null }, opts(tenantId, lang));
  return toDailyReport(data);
}

/** «Agregar visita» desde el informe: el mismo registro sin GPS de «Ruta de visitas» (POST /sales-field/visits). Devuelve el PublicId de la visita. */
export async function addReportVisit(tenantId: number, clientPublicId: string, arrivedAgoMinutes: number, alreadyLeft: boolean): Promise<{ visitPublicId: string; clientName: string; arrivedAtUtc: string }> {
  const v = await postUntrackedVisit(tenantId, clientPublicId, arrivedAgoMinutes, alreadyLeft);
  return { visitPublicId: v.publicId, clientName: v.clientName, arrivedAtUtc: v.arrivedAtUtc };
}
