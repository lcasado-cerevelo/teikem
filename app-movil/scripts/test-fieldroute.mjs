// Prueba de las reglas puras de la ruta del VENDEDOR (Lote 256): puntos que se guardan, subida por lotes, muestras, detección de parada, sugerencia y
// normalizadores del contrato con el servidor. Uso: npm run test:fieldroute (Node 22+).
import assert from 'node:assert/strict';
import {
  shouldKeepPing, makePoint, pushBounded, uploadBatches, withoutSent, isPermanentFailure, pushSample, validCoords, MAX_FIELD_BUFFER, MAX_ACCURACY_M,
  SAMPLE_MAX_AGE_MS,
} from '../src/fieldroute/fieldCore.ts';
import {
  detectStop, needsNearbyCheck, pickSuggestion, decline, isDeclined, pruneDeclined, suggestionAlive, distanceMeters, DECLINE_HOLD_MS, SUGGESTION_TTL_MS,
} from '../src/fieldroute/stopCore.ts';
import {
  toConfig, toCurrent, toSession, toVisit, toNearby, pingsBody, visitBody, startBody, endBody, leaveBody, FIELD_API, DEFAULT_FIELD_CONFIG as C,
  untrackedVisitBody, toVisits, ARRIVED_AGO_MINUTES,
} from '../src/fieldroute/fieldTypes.ts';

const MIN = 60_000;
const t0 = Date.parse('2026-12-04T13:00:00Z');
const iso = (ms) => new Date(ms).toISOString();
// ~1 m de latitud = 0.000009°
const north = (lat, m) => lat + m * 0.000009;
const LAT = 18.4655;
const LNG = -66.1057;

// ---------------------------------------------------------------- fieldCore: qué punto se guarda
{
  const last = { lat: LAT, lng: LNG, capturedAtUtc: iso(t0) };
  assert.equal(shouldKeepPing(null, LAT, LNG, t0, 10, C), true, 'el primero siempre');
  assert.equal(shouldKeepPing(last, north(LAT, 30), LNG, t0 + 60_000, 10, C), false, '30 m en 1 min: nada');
  assert.equal(shouldKeepPing(last, north(LAT, 120), LNG, t0 + 30_000, 10, C), true, '120 m: por distancia');
  assert.equal(shouldKeepPing(last, LAT, LNG, t0 + 5 * MIN, 10, C), true, 'quieto 5 min: por reloj (el informe estima la visita con estos puntos)');
  assert.equal(shouldKeepPing(last, LAT, LNG, t0 + 4 * MIN, 10, C), false, 'quieto 4 min: todavía no');
  assert.equal(shouldKeepPing(last, north(LAT, 500), LNG, t0 + MIN, MAX_ACCURACY_M + 1, C), false, 'impreciso: nunca');
  assert.equal(shouldKeepPing(null, 0, 0, t0, 5, C), false, '0,0 no es un lugar');
  assert.equal(shouldKeepPing(null, 91, 0, t0, 5, C), false, 'fuera de rango');
  assert.equal(shouldKeepPing(last, north(LAT, 300), LNG, t0, 5, C), false, 'misma hora (repetido)');
  assert.equal(validCoords(LAT, LNG), true);
  const p = makePoint(1, 's-1', 18.12345678, -66.98765432, t0, 12.345, -1);
  assert.deepEqual(p, { tenantId: 1, sessionId: 's-1', capturedAtUtc: iso(t0), lat: 18.123457, lng: -66.987654, accuracyM: 12.3, speedMps: null });
  assert.equal(makePoint(1, 's', LAT, LNG, t0, null, 1.239).speedMps, 1.24);
}

// ---------------------------------------------------------------- fieldCore: buffer y subida
{
  let b = [];
  for (let i = 0; i < MAX_FIELD_BUFFER + 3; i++) b = pushBounded(b, i);
  assert.equal(b.length, MAX_FIELD_BUFFER);
  assert.equal(b[0], 3, 'se descartan los más viejos');

  const pts = [];
  for (let i = 0; i < 450; i++) pts.push(makePoint(1, 'A', LAT, LNG, t0 + i * 1000, 5, 0));
  for (let i = 0; i < 3; i++) pts.push(makePoint(2, 'B', LAT, LNG, t0 + i * 1000, 5, 0));
  const batches = uploadBatches(pts);
  assert.deepEqual(batches.map((x) => [x.tenantId, x.sessionId, x.points.length]), [[1, 'A', 200], [1, 'A', 200], [1, 'A', 50], [2, 'B', 3]], 'por compañía y jornada, de a 200');
  assert.equal(batches[1].points[0].capturedAtUtc, iso(t0 + 200_000), 'en orden de captura');

  const extra = makePoint(1, 'A', LAT, LNG, t0 + 999_999, 5, 0);
  const left = withoutSent([...pts, extra], batches[0].points);
  assert.equal(left.length, pts.length + 1 - 200, 'quita solo lo enviado');
  assert.ok(left.includes(extra), 'lo que llegó mientras se enviaba se queda');
  assert.equal(withoutSent(pts, []).length, pts.length);

  assert.equal(isPermanentFailure(400), true);
  assert.equal(isPermanentFailure(404), true);
  assert.equal(isPermanentFailure(401), false, '401: se renueva y se reintenta');
  assert.equal(isPermanentFailure(429), false);
  assert.equal(isPermanentFailure(500), false);
  assert.equal(isPermanentFailure(undefined), false, 'sin red: se reintenta');
}

// ---------------------------------------------------------------- fieldCore: muestras recientes
{
  let s = [];
  s = pushSample(s, { lat: LAT, lng: LNG, atMs: t0, accuracyM: 5 });
  s = pushSample(s, { lat: LAT, lng: LNG, atMs: t0 + 10_000, accuracyM: 5 });
  assert.equal(s.length, 1, 'a menos de 20 s no aporta');
  s = pushSample(s, { lat: LAT, lng: LNG, atMs: t0 + 30_000, accuracyM: 5 });
  assert.equal(s.length, 2);
  s = pushSample(s, { lat: LAT, lng: LNG, atMs: t0 + 20_000, accuracyM: 5 });
  assert.equal(s.length, 2, 'fuera de orden: no');
  s = pushSample(s, { lat: 0, lng: 0, atMs: t0 + 90_000, accuracyM: 5 });
  assert.equal(s.length, 2, '0,0: no');
  s = pushSample(s, { lat: LAT, lng: LNG, atMs: t0 + SAMPLE_MAX_AGE_MS + 31_000, accuracyM: 5 });
  assert.equal(s.length, 1, 'se olvidan las de hace más de 30 min');
}

// ---------------------------------------------------------------- stopCore: parada
const series = (fromMs, minutes, stepS, jitterM = 0, lat = LAT) =>
  Array.from({ length: Math.floor((minutes * 60) / stepS) + 1 }, (_, i) => ({ lat: north(lat, (i % 2 ? 1 : -1) * jitterM), lng: LNG, atMs: fromMs + i * stepS * 1000, accuracyM: 8 }));
{
  // manejando 10 min (un punto cada 30 s, 300 m entre puntos) y luego parado 4 min con el GPS temblando 15 m
  const driving = Array.from({ length: 20 }, (_, i) => ({ lat: north(LAT, -6000 + i * 300), lng: LNG, atMs: t0 + i * 30_000, accuracyM: 10 }));
  const parkedFrom = t0 + 10 * MIN;
  const parked = series(parkedFrom, 4, 30, 15);
  const all = [...driving, ...parked];
  const now = parkedFrom + 4 * MIN;
  const stop = detectStop(all, now, 3, 50);
  assert.ok(stop, 'parado 4 min dentro de 50 m: parada');
  assert.equal(stop.sinceMs, parkedFrom, 'desde que llegó');
  assert.ok(distanceMeters(stop.lat, stop.lng, LAT, LNG) < 10, 'centro de la parada');

  assert.equal(detectStop([...driving, ...series(parkedFrom, 2, 30, 15)], parkedFrom + 2 * MIN, 3, 50), null, 'parado 2 min: todavía no');
  assert.equal(detectStop(driving, t0 + 10 * MIN, 3, 50), null, 'manejando: no');
  assert.equal(detectStop(all, now + 20 * MIN, 3, 50), null, 'la última muestra es vieja: no se sabe dónde está');
  assert.equal(detectStop(series(t0, 5, 30, 80), t0 + 5 * MIN, 3, 50), null, 'temblor de 160 m: no es parada');
  const noisy = parked.map((x, i) => (i === 3 ? { ...x, lat: north(LAT, 900), accuracyM: 400 } : x));
  assert.ok(detectStop([...driving, ...noisy], now, 3, 50), 'una muestra imprecisa no rompe la parada');
  assert.equal(detectStop([], now, 3, 50), null);
  assert.equal(detectStop([parked[0]], now, 3, 50), null);
  // en desorden da lo mismo
  assert.deepEqual(detectStop([...all].reverse(), now, 3, 50), stop);

  // ¿se consulta al servidor?
  assert.equal(needsNearbyCheck(stop, null, 50), true);
  const check = { lat: stop.lat, lng: stop.lng, atMs: now };
  const later = { ...stop, untilMs: now + 5 * MIN };
  assert.equal(needsNearbyCheck(later, check, 50), false, 'la misma parada: una sola consulta');
  assert.equal(needsNearbyCheck({ ...stop, lat: north(stop.lat, 400), sinceMs: now + 10 * MIN }, check, 50), true, 'otra parada en otro lugar');
  assert.equal(needsNearbyCheck({ ...stop, sinceMs: now + 30 * MIN }, check, 50), true, 'volvió al mismo lugar más tarde: otra parada');
}

// ---------------------------------------------------------------- stopCore: sugerencia y rechazos de 2 horas
{
  const now = t0 + 60 * MIN;
  const stop = { lat: LAT, lng: LNG, sinceMs: now - 4 * MIN, untilMs: now };
  const near = [
    { publicId: 'c-far', code: '200', name: 'Lejos', distanceM: 70 },
    { publicId: 'c-1', code: '100', name: 'Farmacia Norte', distanceM: 20 },
    { publicId: 'c-out', code: '300', name: 'Fuera', distanceM: 120 },
  ];
  const base = { declined: {}, visits: [], nowMs: now, radiusM: 75, stop };
  assert.equal(pickSuggestion(near, base)?.publicId, 'c-1', 'el más cercano');
  assert.equal(pickSuggestion([near[2]], base), null, 'fuera del radio: nada');
  assert.equal(pickSuggestion([], base), null);

  let declined = decline({}, 'c-1', now);
  assert.equal(isDeclined(declined, 'c-1', now + DECLINE_HOLD_MS - 1), true);
  assert.equal(isDeclined(declined, 'c-1', now + DECLINE_HOLD_MS), false, 'a las 2 h se puede volver a preguntar');
  assert.equal(pickSuggestion(near, { ...base, declined })?.publicId, 'c-far', 'dijo que no a c-1: se ofrece el siguiente');
  assert.equal(pickSuggestion(near, { ...base, declined, nowMs: now + DECLINE_HOLD_MS + 1 })?.publicId, 'c-1');
  declined = decline(declined, 'c-far', now + DECLINE_HOLD_MS + 5);
  assert.deepEqual(Object.keys(declined), ['c-far'], 'decline limpia los vencidos');
  assert.deepEqual(pruneDeclined({ a: now - DECLINE_HOLD_MS, b: now - 1 }, now), { b: now - 1 });
  // espera configurable (suggestCooldownMinutes del servidor)
  const d90 = decline({}, 'c-1', now, 90 * MIN);
  assert.equal(isDeclined(d90, 'c-1', now + 89 * MIN, 90 * MIN), true);
  assert.equal(isDeclined(d90, 'c-1', now + 90 * MIN, 90 * MIN), false);
  assert.equal(pickSuggestion(near, { ...base, declined: d90, nowMs: now + 91 * MIN, holdMs: 90 * MIN })?.publicId, 'c-1', 'con 90 min de espera ya se puede preguntar');
  assert.equal(pickSuggestion(near, { ...base, declined: d90, nowMs: now + 91 * MIN })?.publicId, 'c-far', 'con la espera por omisión (2 h) todavía no');

  const visitedEarlier = [{ clientPublicId: 'c-1', arrivedAtUtc: iso(now - 30 * MIN) }];
  assert.equal(pickSuggestion(near, { ...base, visits: visitedEarlier })?.publicId, 'c-far', 'visitado hace 30 min: no se sugiere');
  assert.equal(pickSuggestion(near, { ...base, visits: [{ clientPublicId: 'c-1', arrivedAtUtc: iso(now - 3 * 60 * MIN) }] })?.publicId, 'c-1', 'visitado hace 3 h: sí');
  assert.equal(pickSuggestion(near, { ...base, visits: [{ clientPublicId: 'otro', arrivedAtUtc: iso(now - 2 * MIN) }] }), null, 'ya registró una visita en esta parada: nada');

  const s = { createdAtMs: now, sessionId: 'S' };
  assert.equal(suggestionAlive(s, 'S', now + SUGGESTION_TTL_MS - 1), true);
  assert.equal(suggestionAlive(s, 'S', now + SUGGESTION_TTL_MS), false, 'caduca a los 30 min');
  assert.equal(suggestionAlive(s, 'OTRA', now), false, 'otra jornada');
  assert.equal(suggestionAlive(null, 'S', now), false);
}

// ---------------------------------------------------------------- fieldTypes: contrato con el servidor
{
  assert.deepEqual(toConfig({ pingEverySeconds: 300, minDistanceMeters: 100, uploadEverySeconds: 300, nearbyRadiusMeters: 75, stopMinutes: 3, stopRadiusMeters: 50 }), C);
  assert.deepEqual(toConfig({ stopMinutes: 5, pingEverySeconds: 0, minDistanceMeters: 'x' }), { ...C, stopMinutes: 5 }, 'lo inválido toma el de antes');
  assert.deepEqual(toConfig(null), C);
  // SalesFieldConfigDto completo del servidor (Lote 256)
  const full = toConfig({ pingEverySeconds: 240, minDistanceMeters: 80, uploadEverySeconds: 120, nearbyRadiusMeters: 60, stopMinutes: 4, stopRadiusMeters: 40, suggestCooldownMinutes: 90, maxPointsPerBatch: 500, retentionDays: 30 });
  assert.deepEqual(full, { pingEverySeconds: 240, minDistanceMeters: 80, uploadEverySeconds: 120, nearbyRadiusMeters: 60, stopMinutes: 4, stopRadiusMeters: 40, suggestCooldownMinutes: 90, maxPointsPerBatch: 200, retentionDays: 30 }, 'el lote nunca pasa de 200');
  assert.equal(C.suggestCooldownMinutes, 120);

  const visitDto = { publicId: 'v1', clientPublicId: 'c1', clientCode: '100', clientName: 'Farmacia', arrivedAtUtc: iso(t0), leftAtUtc: null, source: 'SUGGESTED', distanceToClientM: 12, clientLocationUpdated: false, note: null, untracked: false, durationMinutes: null, durationSource: null, timesEdited: false };
  assert.deepEqual(toVisit(visitDto), visitDto);
  const nested = toVisit({ id: 'v2', client: { publicId: 'c2', code: '7', name: 'Colmado' }, arrivedAtUtc: iso(t0), source: 'manual', clientLocationUpdated: true });
  assert.deepEqual([nested.publicId, nested.clientPublicId, nested.clientCode, nested.clientName, nested.source, nested.clientLocationUpdated, nested.leftAtUtc, nested.distanceToClientM], ['v2', 'c2', '7', 'Colmado', 'MANUAL', true, null, null], 'cliente anidado e id');

  const sess = { publicId: 's1', mode: 'CHECKIN', startedAtUtc: iso(t0), endedAtUtc: null, visits: [visitDto] };
  assert.deepEqual(toCurrent({ active: true, session: sess }), { active: true, session: { ...sess, visits: [visitDto] } });
  assert.deepEqual(toCurrent({ active: false, session: null }), { active: false, session: null });
  assert.deepEqual(toCurrent(''), { active: false, session: null }, 'respuesta vacía (204)');
  assert.equal(toCurrent(sess).active, true, 'la jornada sola, sin el sobre');
  assert.equal(toCurrent({ ...sess, endedAtUtc: iso(t0 + MIN) }).active, false, 'cerrada = sin jornada');
  assert.equal(toSession({ mode: 'TRACK' }), null, 'sin id no hay jornada');
  assert.equal(toSession({ publicId: 'x', mode: 'loquesea' }).mode, 'TRACK');

  assert.deepEqual(toNearby([{ publicId: 'c1', code: '1', name: 'A', distanceM: 20 }]), [{ publicId: 'c1', code: '1', name: 'A', distanceM: 20 }]);
  assert.deepEqual(toNearby({ items: [{ clientPublicId: 'c2', clientCode: '2', clientName: 'B', distanceMeters: 30 }] }), [{ publicId: 'c2', code: '2', name: 'B', distanceM: 30 }]);
  assert.deepEqual(toNearby(null), []);

  const pt = makePoint(1, 's1', LAT, LNG, t0, 5, 1);
  assert.deepEqual(pingsBody([pt]), { points: [{ capturedAtUtc: iso(t0), lat: LAT, lng: LNG, accuracyM: 5, speedMps: 1 }] }, 'sin tenantId ni sessionId en el cuerpo');
  assert.deepEqual(visitBody('c1', { lat: 1, lng: 2, accuracyM: 7 }, 'MANUAL'), { clientId: 'c1', lat: 1, lng: 2, accuracyM: 7, source: 'MANUAL', arrivedAtUtc: null, note: null });
  assert.equal(visitBody('c1', { lat: 1, lng: 2 }, 'SUGGESTED', iso(t0), '  hola ').note, 'hola');
  assert.deepEqual(startBody('TRACK', null), { mode: 'TRACK', lat: null, lng: null });
  assert.deepEqual(endBody({ lat: 1, lng: 2 }), { lat: 1, lng: 2 });
  assert.deepEqual(leaveBody(), { leftAtUtc: null });
  assert.equal(FIELD_API.leave('s 1', 'v/2'), 'sales-field/sessions/s%201/visits/v%2F2/leave');
}

// ---------------------------------------------------------------- visita sin rastreo (2026-12-15): sin ubicación ni jornada
{
  const now = t0 + 90 * MIN;
  assert.deepEqual(untrackedVisitBody('c1', 0, false, now), { clientId: 'c1', arrivedAtUtc: iso(now), leftAtUtc: null, note: null }, 'ahora, sigo aquí: sin lat/lng');
  assert.deepEqual(untrackedVisitBody('c1', 30, true, now, '  Sin señal '), { clientId: 'c1', arrivedAtUtc: iso(now - 30 * MIN), leftAtUtc: iso(now), note: 'Sin señal' }, 'hace 30 min y ya salí');
  assert.equal(untrackedVisitBody('c1', -5, false, now).arrivedAtUtc, iso(now), 'nunca en el futuro');
  assert.ok(!('lat' in untrackedVisitBody('c1', 0, false, now)), 'el cuerpo no lleva ubicación');
  assert.deepEqual([...ARRIVED_AGO_MINUTES], [0, 15, 30, 60]);
  assert.equal(FIELD_API.untrackedVisit, 'sales-field/visits');
  assert.equal(FIELD_API.untrackedToday, 'sales-field/visits/untracked');
  assert.equal(FIELD_API.leaveVisit('v/1'), 'sales-field/visits/v%2F1/leave');
  // el servidor la marca con untracked y sin coordenadas; una respuesta vieja sin el campo y con latitude null también cuenta
  assert.equal(toVisit({ publicId: 'v9', untracked: true, latitude: null, longitude: null }).untracked, true);
  assert.equal(toVisit({ publicId: 'v9', latitude: null, longitude: null }).untracked, true);
  assert.equal(toVisit({ publicId: 'v9', latitude: 18.4, longitude: -66.1 }).untracked, false);
  assert.deepEqual(toVisits([{ publicId: 'a', untracked: true }, { clientName: 'sin id' }]).map((v) => [v.publicId, v.untracked]), [['a', true]]);
  assert.deepEqual(toVisits({ items: [{ publicId: 'b' }] }).map((v) => v.publicId), ['b']);
}

console.log('test-fieldroute: ok');

// ---------------------------------------------------------------- 2026-12-15 (requerimiento 12): duración y corregir horas de una visita
{
  const { toVisit: tv, localParts, formatTypedTime, timeMinutes, localToIso, visitTimesBody, durationParts, toDurationSource, FIELD_API: API } = await import('../src/fieldroute/fieldTypes.ts');
  const v = tv({ publicId: 'v9', clientPublicId: 'c', arrivedAtUtc: '2026-12-15T13:00:00Z', leftAtUtc: '2026-12-15T13:25:00Z', durationMinutes: 25, durationSource: 'manual', timesEdited: true });
  assert.deepEqual([v.durationMinutes, v.durationSource, v.timesEdited], [25, 'MANUAL', true], 'la duración y su origen llegan normalizados');
  assert.deepEqual([tv({}).durationMinutes, tv({}).durationSource, tv({}).timesEdited], [null, null, false], 'sin duración: null');
  assert.equal(toDurationSource('GPS'), null);
  assert.equal(API.editVisit('a/b'), 'sales-field/visits/a%2Fb');
  assert.deepEqual(durationParts(65), { h: 1, m: 5 });
  assert.equal(durationParts(null), null);
  // horas escritas y su validación
  assert.equal(formatTypedTime('930'), '9:30');
  assert.equal(formatTypedTime('0930'), '09:30');
  assert.equal(timeMinutes('9:30'), 570);
  assert.equal(timeMinutes('24:00'), null);
  assert.equal(timeMinutes('12:60'), null);
  // ida y vuelta en la hora local del teléfono
  const iso2 = localToIso('2026-12-15', '09:05');
  assert.deepEqual(localParts(iso2), { date: '2026-12-15', time: '09:05' });
  assert.equal(localToIso('2026-02-30', '09:00'), null, 'día que no existe');
  assert.deepEqual(localParts(null), { date: '', time: '' });
  const now = new Date(2026, 11, 15, 18, 0).getTime();
  const ok = visitTimesBody('2026-12-15', '09:00', '09:40', now);
  assert.equal(ok.issue, null);
  assert.equal(Date.parse(ok.body.leftAtUtc) - Date.parse(ok.body.arrivedAtUtc), 40 * MIN);
  assert.equal(visitTimesBody('2026-12-15', '09:00', '', now).body.leftAtUtc, null, 'sin salida');
  assert.equal(visitTimesBody('', '09:00', '', now).issue, 'DATE');
  assert.equal(visitTimesBody('2026-12-15', '9', '', now).issue, 'ARRIVED');
  assert.equal(visitTimesBody('2026-12-15', '09:00', '99:00', now).issue, 'LEFT');
  assert.equal(visitTimesBody('2026-12-15', '10:00', '09:00', now).issue, 'LEFT_BEFORE');
  assert.equal(visitTimesBody('2026-12-15', '19:00', '', now).issue, 'FUTURE');
  // cruzó la medianoche: la salida es del día siguiente
  const night = visitTimesBody('2026-12-14', '23:50', '00:10', now);
  assert.equal(night.issue, null);
  assert.equal(Date.parse(night.body.leftAtUtc) - Date.parse(night.body.arrivedAtUtc), 20 * MIN);
}
console.log('test-fieldroute: duración y corregir horas OK');
