# Lote 256 — Ruta del vendedor en campo (diseño)

Pedido de Luis (2026-12-04): un gerente de ventas le exige a su vendedor un informe de a qué sitios fue a visitar. Se hace en la **app móvil** (`app-movil`, la que ya usa el vendedor) y el informe va en **Análisis → Análisis de ventas**. Luis pasará después el informe que ellos usan para sincronizarlo; este es un informe inventado, detallado.

## Cómo funciona (la idea de Luis)
El vendedor abre una **jornada** y escoge uno de dos modos:
- **Persígueme (TRACK):** la app registra los puntos por donde pasa (cada ~5 min o 100 m) mientras la jornada esté abierta, hasta que él la apague. Además puede pulsar «Llegué a un cliente».
- **Solo llegadas (CHECKIN):** no se sigue el camino; el vendedor pulsa «Llegué a un cliente» y la app toma su ubicación en ese momento.

«Llegué a un cliente»: la app pregunta **a qué cliente** (buscador de clientes) y registra una **visita**. En ese momento (llegada manual) **se actualiza la geolocalización del cliente** con el punto donde está el vendedor (decisión: se guarda el punto anterior en la visita por si se equivocó de cliente).

Con la jornada en modo TRACK, si el vendedor **se queda parado** (≥ 3 min dentro de ~50 m) cerca de un cliente con ubicación conocida (≤ 75 m), la app le dice «Llegaste a {cliente}. ¿Registrar la visita?» (Sí / No). Si dice Sí, se registra con `source = SUGGESTED` (y NO se cambia la ubicación del cliente, que ya era conocida). Si dice No, no se vuelve a preguntar por ese cliente durante 2 horas.

## Decisiones (a revisar por Luis)
1. **Ubicación del cliente = columnas nuevas en `dbo.Client`** (`GeoLatitude`, `GeoLongitude`, `GeoUpdatedAtUtc`, `GeoUpdatedBy`, `GeoSource`), NO el `GeoPoint` de `dbo.Location` (esas son direcciones de recogida/entrega y de consignatarios; mezclarlas confunde). Latitud/longitud como `DECIMAL(9,6)`; sin SQL crudo ni GEOGRAPHY.
2. **Puntos y visitas con decimales** (`DECIMAL(9,6)`) en tablas propias.
3. **Una sola jornada abierta por usuario.** Iniciar otra cierra la anterior con `EndReason = 'AUTO_CLOSED'`.
4. **Retención:** los puntos del camino (`SalesFieldPing`) se borran a los 60 días (`SalesField:RetentionDays`); jornadas y visitas se quedan (son el registro del informe).
5. **Permiso nuevo `sales.fieldtrack`** («Registrar la ruta de visitas desde la app»), categoría `BILLING`, módulo `SALES_ORDERS`. Se propaga a los roles YA clonados que tienen `sales.create` o `sales.analysis.manage` (solo agregar). **El informe usa `sales.analysis.view`** (el que ya tiene el gerente).
6. **Solo se registra con la jornada abierta**; fuera de ella la app no manda nada. Aviso de privacidad previo en la app (se pide una vez) y borrador de aviso para vendedores en `docs/aviso-privacidad-vendedor-borrador.md`.
7. El tiempo en cada visita: si el vendedor no marca salida, se estima (último punto consecutivo dentro de 150 m en TRACK; si no, la llegada de la siguiente visita o el cierre de la jornada) y el informe lo marca «estimado».

## Datos (sección nueva al final de `Diseño/logistica-db-update.sql`, 2026-12-04, Lote 256; idempotente)
- `dbo.Client`: `GeoLatitude DECIMAL(9,6) NULL`, `GeoLongitude DECIMAL(9,6) NULL`, `GeoUpdatedAtUtc DATETIME2 NULL`, `GeoUpdatedBy INT NULL`, `GeoSource NVARCHAR(20) NULL` (`FIELD_VISIT`).
- `dbo.SalesFieldSession`: `SalesFieldSessionId` PK, `PublicId` UNIQUEIDENTIFIER, `TenantId`, `UserId`, `SalesRepId NULL` (el representante ligado al usuario, si hay), `Mode` ('TRACK'/'CHECKIN'), `StartedAtUtc`, `EndedAtUtc NULL`, `EndReason NVARCHAR(20) NULL` ('USER','AUTO_CLOSED'), `StartLat/StartLng NULL`, `EndLat/EndLng NULL`, `IsActive`.
- `dbo.SalesFieldPing`: `SalesFieldPingId` BIGINT PK, `TenantId`, `SalesFieldSessionId`, `CapturedAtUtc`, `Latitude`, `Longitude`, `AccuracyM DECIMAL(8,1) NULL`, `SpeedMps DECIMAL(8,2) NULL`. Índice por (sesión, CapturedAtUtc).
- `dbo.SalesFieldVisit`: `SalesFieldVisitId` PK, `PublicId`, `TenantId`, `SalesFieldSessionId`, `ClientId`, `ArrivedAtUtc`, `LeftAtUtc NULL`, `Latitude`, `Longitude`, `AccuracyM NULL`, `Source` ('MANUAL'/'SUGGESTED'), `DistanceToClientM INT NULL` (a la ubicación que tenía el cliente antes), `ClientLocationUpdated BIT`, `PrevClientLat/PrevClientLng NULL`, `Note NVARCHAR(500) NULL`, `IsActive`.
- Evento de auditoría: `[AuditEntity("SALES_FIELD")]` en sesión y visita (sembrar el `EntityType` en la sección). Los pings no se auditan.
- Permiso `sales.fieldtrack` + propagación (ver decisión 5) en la misma sección. Las entidades se mapean 1:1 en `Persistence/Configurations`. Todas con `TenantId` (`ITenantScoped`) y filtro global.

## Servidor (`SalesFieldController`, ruta `api/v1/sales-field`, `[RequireModule(ModuleKeys.SalesOrders)]`)
Para la app (permiso `sales.fieldtrack`; solo ve y toca SUS jornadas):
| Método y ruta | Qué hace |
|---|---|
| `GET /config` | `{pingEverySeconds:300, minDistanceMeters:100, uploadEverySeconds:300, nearbyRadiusMeters:75, stopMinutes:3, stopRadiusMeters:50}` (de `SalesField` en appsettings) |
| `GET /sessions/current` | `{active, session}` con la jornada abierta del usuario (con sus visitas de hoy) |
| `POST /sessions` | `{mode, lat?, lng?}` abre jornada; cierra la abierta anterior (AUTO_CLOSED) |
| `POST /sessions/{id}/pings` | `{points:[{capturedAtUtc, lat, lng, accuracyM?, speedMps?}]}`, máx. 200; acepta lotes tardíos de una jornada cerrada hace ≤ 24 h; descarta lo inválido (rangos) y repetidos |
| `POST /sessions/{id}/visits` | `{clientId (publicId), lat, lng, accuracyM?, source, arrivedAtUtc?, note?}`; calcula `DistanceToClientM`; si `source = MANUAL` actualiza la ubicación del cliente (guarda la anterior en la visita) |
| `POST /sessions/{id}/visits/{visitId}/leave` | `{leftAtUtc?}` marca la salida |
| `POST /sessions/{id}/end` | `{lat?, lng?}` cierra la jornada |
| `GET /sessions?take=` | historial propio |
| `GET /nearby?lat=&lng=` | hasta 5 clientes con ubicación conocida dentro del radio (`code`, `name`, `publicId`, `distanceM`) |

Para el informe (en `SalesAnalysisController` o uno nuevo `SalesFieldReportController`; permiso `sales.analysis.view`, módulo `SALES_ORDERS`):
| Método y ruta | Qué devuelve |
|---|---|
| `GET /api/v1/sales-analysis/field/days?from=&to=&userId=&salesRouteId=` | una fila por jornada: fecha, vendedor, ruta, modo, inicio, fin (o «abierta»), visitas, clientes distintos, ubicaciones de cliente actualizadas, km recorridos, minutos en campo, minutos en visitas, minutos de traslado, órdenes de venta del vendedor ese día y su total; más totales |
| `GET /api/v1/sales-analysis/field/sessions/{publicId}` | encabezado + visitas (orden, cliente con código y nombre, cadena, ruta, llegada, salida, duración y si es estimada, distancia a la ubicación que tenía, origen, ubicación actualizada, km y minutos desde la visita anterior, órdenes del vendedor a ese cliente ese día y su total, nota) + puntos del camino (máx. 1500, reducidos) |
| `GET /api/v1/sales-analysis/field/coverage?from=&to=&userId=` | cobertura: clientes asignados al vendedor (por `Client.SalesRepId` → `SalesRep.UserId`) con visitas en el período, cuántos faltan, y la lista de los no visitados con su última visita |

Reglas puras en `Teikem.Domain/Sales/SalesFieldRules.cs` (probadas con xunit): validar coordenadas, distancia haversine, km del camino (ignora saltos > 150 km/h), estimar salida y duración, reducir puntos, parar/«radio de cliente cercano». Mensajes de error con mensaje exacto en español y su traducción en `Localization/en/` (`MessageCoverageTests`). Paridad es/en de los textos.

Kilometraje y tiempos: «minutos en campo» = inicio a fin de la jornada; «en visitas» = suma de duraciones; «traslado» = resto.

## App (`app-movil`)
Pantalla nueva «Ruta de visitas» en el menú del vendedor (visible con `sales.fieldtrack`): estado (jornada abierta/cerrada y modo), botones «Iniciar jornada» (elige modo), «Llegué a un cliente» (buscador de clientes ya existente en la app), lista de las visitas de hoy con «Marcar salida», «Terminar jornada». En TRACK corre una tarea de ubicación en segundo plano (misma técnica que el seguimiento del chofer, con otro nombre de tarea y su propio almacén local; el del chofer no se toca). Detección de parada y pregunta «¿Registrar la visita?» (lógica pura probada con los scripts `node --experimental-strip-types` de la app). Aviso de privacidad antes del primer uso. Textos en español e inglés (`src/lang`), claro y oscuro.

## Web (`web-app`)
Pestaña nueva **«Ruta del vendedor»** en Análisis de ventas (`?tab=field`, permiso `sales.analysis.view`): filtros (período, vendedor, ruta), tarjetas de totales, tabla de jornadas, detalle de una jornada (mapa con el camino y los puntos de las visitas, tabla de visitas con todos los datos) y cobertura de clientes (no visitados). Exportar a Excel (patrón de `salesAnalysisExcel.ts`). Tablas paginadas por el servidor con `exportRows` si aplica; textos con `t()` en es/en; claro/oscuro; sin scroll horizontal a 360 px.

## Pruebas
xunit (reglas puras, servicio con SQL real, permiso y propagación, fuga entre compañías, jornada ajena 404/403, ubicación del cliente actualizada, cobertura), vitest de la pestaña, node de la lógica de la app, recorrido Playwright con API de pruebas SIN correo (`web-app/e2e/lote256-ruta-vendedor.spec.ts`; el API se llena con puntos y visitas por el API) mirando las capturas, y `scripts/smoke-ruta-vendedor.sh`. Manual: capítulo `docs/manual/68-ruta-del-vendedor.md` (+ en inglés), FAQ (es y en), Libreto 17 en `docs/pruebas/libreto-solutions-proceso-y-nuevo.md`, `docs/lote256-decisiones.md`.
