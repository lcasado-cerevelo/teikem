import { api } from '@config/axios';
import {
  endBody, FIELD_API, leaveBody, visitTimesBody, nearbyParams, pingsBody, startBody, toConfig, toCurrent, toNearby, toSession, toVisit, toVisits, untrackedVisitBody, visitBody,
  type FieldConfig, type FieldCurrent, type FieldMode, type FieldSession, type FieldVisit, type Fix, type NearbyClient, type PingDto, type VisitSource,
} from './fieldTypes';

// Lote 256 — llamadas a `api/v1/sales-field/*` (permiso sales.fieldtrack, módulo SALES_ORDERS). Cada una dice de qué compañía es (`tenantId`: decide el token)
// y `silentForbidden`: un 403 lo muestra la pantalla, sin el aviso general. Los nombres de campos y rutas viven en fieldTypes.ts.

const opts = (tenantId: number) => ({ tenantId, silentForbidden: true });

export async function fetchFieldConfig(tenantId: number, previous?: FieldConfig): Promise<FieldConfig> {
  const { data } = await api.get<unknown>(FIELD_API.config, opts(tenantId));
  return toConfig(data, previous);
}

export async function fetchCurrentSession(tenantId: number): Promise<FieldCurrent> {
  const { data } = await api.get<unknown>(FIELD_API.current, opts(tenantId));
  return toCurrent(data);
}

export async function startFieldSession(tenantId: number, mode: FieldMode, fix: Fix | null): Promise<FieldSession> {
  const { data } = await api.post<unknown>(FIELD_API.sessions, startBody(mode, fix), opts(tenantId));
  const s = toSession(data);
  if (!s) throw new Error('sales-field: start without session');
  return s;
}

export async function postFieldPings(tenantId: number, sessionId: string, points: PingDto[]): Promise<void> {
  await api.post(FIELD_API.pings(sessionId), pingsBody(points), { ...opts(tenantId), timeout: 30_000 });
}

export async function postFieldVisit(tenantId: number, sessionId: string, clientPublicId: string, fix: Fix, source: VisitSource, arrivedAtUtc?: string | null): Promise<FieldVisit> {
  const { data } = await api.post<unknown>(FIELD_API.visits(sessionId), visitBody(clientPublicId, fix, source, arrivedAtUtc), opts(tenantId));
  return toVisit(data);
}

export async function leaveFieldVisit(tenantId: number, sessionId: string, visitId: string): Promise<void> {
  await api.post(FIELD_API.leave(sessionId, visitId), leaveBody(new Date().toISOString()), opts(tenantId));
}

export async function endFieldSession(tenantId: number, sessionId: string, fix: Fix | null): Promise<void> {
  await api.post(FIELD_API.end(sessionId), endBody(fix), opts(tenantId));
}

/** «Registrar visita» sin rastreo (2026-12-15): sin ubicación ni jornada; el servidor la pone en la jornada abierta o en la «Sin rastreo» del día. */
export async function postUntrackedVisit(tenantId: number, clientPublicId: string, arrivedAgoMinutes: number, alreadyLeft: boolean, note?: string | null): Promise<FieldVisit> {
  const { data } = await api.post<unknown>(FIELD_API.untrackedVisit, untrackedVisitBody(clientPublicId, arrivedAgoMinutes, alreadyLeft, Date.now(), note), opts(tenantId));
  return toVisit(data);
}

/** Las visitas sin rastreo de hoy del vendedor (para verlas y marcarles la salida sin jornada abierta). */
export async function fetchUntrackedToday(tenantId: number): Promise<FieldVisit[]> {
  const { data } = await api.get<unknown>(FIELD_API.untrackedToday, opts(tenantId));
  return toVisits(data);
}

/** Salida de una visita propia sin decir la jornada (la de «Registrar visita»). */
export async function leaveVisitById(tenantId: number, visitId: string): Promise<void> {
  await api.post(FIELD_API.leaveVisit(visitId), leaveBody(new Date().toISOString()), opts(tenantId));
}

export async function fetchNearbyClients(tenantId: number, lat: number, lng: number): Promise<NearbyClient[]> {
  const { data } = await api.get<unknown>(FIELD_API.nearby, { ...opts(tenantId), params: nearbyParams(lat, lng) });
  return toNearby(data);
}

/** 2026-12-15 (requerimiento 12): corrige la fecha y las horas de una visita propia; la visita queda «Ajustada a mano». */
export async function editVisitTimes(tenantId: number, visitId: string, body: NonNullable<ReturnType<typeof visitTimesBody>['body']>): Promise<FieldVisit> {
  const { data } = await api.patch<unknown>(FIELD_API.editVisit(visitId), body, opts(tenantId));
  return toVisit(data);
}
