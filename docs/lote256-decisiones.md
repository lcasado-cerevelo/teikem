# Lote 256 — Ruta del vendedor en campo: qué se construyó y decisiones a revisar

Fecha: 2026-12-04 (documentación: 2026-12-06). Pedido de Luis: un gerente de ventas le exige a su vendedor un informe de **a qué sitios fue a visitar**. Se hace en la **app móvil** (`app-movil`, la que ya usa el vendedor) y el informe va en **Análisis → Análisis de ventas → «Ruta del vendedor»**. El informe que se construyó es **uno inventado y detallado**: Luis pasará después el informe que ellos usan de verdad para sincronizarlo. Diseño: `docs/lote256-diseno.md`. Manual: capítulo 67 (es y en) con `<!-- kemi:staff -->` (no se ve en el portal del cliente); FAQ «Lote 256»; libreto 19; borrador del aviso de privacidad `docs/aviso-privacidad-vendedor-borrador.md`.

## Mapa de lo construido

| Capa | Qué | Dónde |
|---|---|---|
| Base de datos | Sección **2026-12-04 — Lote 256** de `Diseño/logistica-db-update.sql` (idempotente; los dos SQL congelados no se tocaron): columnas `GeoLatitude`, `GeoLongitude`, `GeoUpdatedAtUtc`, `GeoUpdatedBy`, `GeoSource` en `dbo.Client`; tablas `SalesFieldSession`, `SalesFieldPing` y `SalesFieldVisit`; `EntityType` `SALES_FIELD`; permiso `sales.fieldtrack` (categoría `BILLING`) propagado **una vez** (marca `L256_SALES_FIELDTRACK_PERMS`, solo agrega) a los roles ya clonados con `sales.create` o `sales.analysis.manage` y a `TenantAdmin` | `Diseño/logistica-db-update.sql` |
| Dominio | Entidades (`ITenantScoped`; sesión y visita con `[AuditEntity("SALES_FIELD")]`), constantes de modo, origen y motivo de cierre, y las **reglas puras** (validar coordenadas y jornada, haversine, km del camino que ignora saltos de más de 150 km/h, estimar la salida, reducir los puntos, detectar parada y clientes cercanos, rango del informe) con los mensajes exactos en español; `PermissionCatalog.SalesFieldTrack` y su espejo en los roles de plantilla (Ventas, Supervisor de ventas, Oficina de ventas) | `src/Teikem.Domain/Sales/SalesFieldEntities.cs`, `SalesFieldRules.cs`, `Constants/PermissionCatalog.cs`, `Clients/Client.cs` |
| Infraestructura | `SalesFieldService` (jornada, puntos, visitas, salida, cierre, historial propio, cercanos, **retención**), `SalesFieldReportService` (jornadas del período, detalle de una jornada, cobertura), contratos, mapeos 1:1 en `Persistence/Configurations`, opciones `SalesField` en `appsettings.json` (cada cuánto, distancia, parada, radio, retención de 60 días) y la **traducción al inglés** de los mensajes | `src/Teikem.Infrastructure/Services/SalesField*.cs`, `Contracts/SalesFieldContracts.cs`, `Localization/en/ruta-vendedor.json` |
| API | `SalesFieldController` (`api/v1/sales-field`, `[RequireModule(SALES_ORDERS)]` + `sales.fieldtrack`; solo ve y toca sus jornadas) y `SalesFieldReportController` (`api/v1/sales-analysis/field/days`, `sessions/{id}`, `coverage`; `sales.analysis.view` o `sales.analysis.manage`) | `src/Teikem.Api/Controllers/SalesField*Controller.cs` |
| Contrato web | `openapi.json` regenerado y los `schema.d.ts` de `web-app` y `app-cliente` | `web-app/openapi.json` |
| App móvil | Pantalla **Ruta de visitas** (puerta del Inicio con `sales.fieldtrack`), modos **Persígueme** y **Solo llegadas**, «Llegué a un cliente», sugerencia «¿Registrar la visita?», salida, terminar, aviso de privacidad la primera vez, tarea de ubicación en segundo plano propia (no toca la del chofer), almacén local de puntos y subida por lotes, cierre de la jornada al cerrar sesión; textos en español e inglés | `app-movil/src/fieldroute/`, `app-movil/src/app/(auth)/FieldRoute/index.tsx`, `src/components/fieldroute/`, `src/lang/{es,en}.json` |
| Web | Pestaña **Ruta del vendedor** en Análisis de ventas (`?tab=field`): filtros, totales, tabla de jornadas, detalle con mapa (`RouteMap`) y visitas, cobertura, Excel e imprimir; textos `salesAnalysis.field.*` en es y en | `web-app/src/features/salesAnalysis/FieldRouteTab.tsx` y afines |
| Pruebas y CI | xunit (reglas, servicio con SQL real, seguridad del controlador, permiso), vitest de la pestaña, scripts `node` de la app, recorrido Playwright, `scripts/smoke-ruta-vendedor.sh` (agregado a `.github/workflows/ci.yml`) | `tests/Teikem.Tests/SalesField*Tests.cs`, `web-app/e2e/lote256-ruta-vendedor.spec.ts` |
| Documentación | Capítulo 68 (es y en), FAQ «Lote 256» (es y en), README (es y en), libreto 19, aviso de privacidad (borrador), este documento, índices de Kemi regenerados | `docs/manual/68-ruta-del-vendedor.md`, `docs/manual/en/…`, `docs/pruebas/libreto-solutions-proceso-y-nuevo.md` |

## Cómo funciona (resumen)

- **Jornada** (una abierta por usuario): `TRACK` guarda el camino cada 5 min o 100 m, **solo con la jornada abierta**; `CHECKIN` solo toma la ubicación en cada llegada.
- **Llegué a un cliente** (`MANUAL`): registra la visita y **actualiza la ubicación del cliente** con el punto del vendedor, guardando la anterior en la visita. **Sugerida** (`SUGGESTED`): parado 3 min dentro de 50 m a 75 m o menos de un cliente con ubicación; «Sí» registra sin cambiar la ubicación del cliente; «No» no vuelve a preguntar por ese cliente por 2 horas.
- **Sin señal:** los puntos quedan en el teléfono y se suben por lotes; el servidor acepta lotes tardíos de una jornada cerrada hace 24 horas o menos y descarta repetidos y lo inválido.
- **Informe:** km (del camino, o en línea recta y «aprox.» si no hay camino), minutos en campo, en visitas y de traslado, salida **estimada** si no se marcó, órdenes del vendedor ese día (por `RequestedBy`, sin borradores ni canceladas) y cobertura de los clientes asignados (`Client.SalesRepId` → `SalesRep.UserId`).
- **Privacidad:** puntos del camino se borran a los 60 días (`SalesField:RetentionDays`, dentro del trabajo de retención que ya corría para el seguimiento del chofer); jornadas y visitas se quedan.

## Cómo se probó

Solo lo que está en los reportes del lote:

| Qué | Resultado |
|---|---|
| Servidor, **suite completa** | **7 360 pruebas pasan, 0 fallan** (corrida antes de un arreglo menor posterior; después del arreglo, las **27 pruebas `SalesField`** pasan) |
| `app-movil` | `tsc` limpio; `npm test` pasa, con **831 claves en paridad** es/en |
| `web-app` | `npm run check` pasa, **salvo la prueba inestable conocida de `NewOrderScreen`**, que pasa si se corre aislada |
| Playwright (`web-app/e2e/lote256-ruta-vendedor.spec.ts`, escritorio y celular, API de pruebas sin correo) | **2 pasan** (las capturas del manual salen de este recorrido) |
| Humo `scripts/smoke-ruta-vendedor.sh` | **exit 0** |
| Documentación (esta tarea) | `npm run check:parity` OK (169 archivos); `npm run help:index` regeneró los índices de Kemi (el del portal quedó **sin cambios**: el capítulo es solo del personal); `helpIndexBuild.test.ts` pasa (13 pruebas) |

## Lo que NO se probó

- La **tarea en segundo plano real** con la pantalla apagada y los **permisos del sistema** en el teléfono («Permitir todo el tiempo», el aviso permanente).
- La **detección de parada con GPS real** (la lógica pura está probada; el comportamiento caminando no).
- **iPhone en segundo plano** (pendiente; el lote se configuró para Android).
- No se corrió nada contra TEST ni producción, no se usó Brevo, y la jornada **no manda correos**.

## Decisiones a revisar (Luis)

1. **Ubicación del cliente en columnas `Geo*` de `Client`**, no en el `GeoPoint` de `dbo.Location` (esas son direcciones de recogida, entrega y consignatarios; mezclarlas confunde). `DECIMAL(9,6)`, sin SQL crudo.
2. **Actualizar la ubicación del cliente en cada llegada manual**, guardando la anterior en la visita. Riesgo: si el vendedor se equivoca de cliente o llega lejos del local, la ubicación del cliente queda mal; **hoy no hay pantalla para corregir ni borrar una visita** (lo corrige el equipo técnico con lo guardado). ¿Se agrega «Deshacer la visita» o una confirmación?
3. **Retención de 60 días** de los puntos del camino (jornadas y visitas se quedan). Es un valor de configuración (`SalesField:RetentionDays`).
4. **Una jornada abierta por usuario:** abrir otra cierra la anterior (`AUTO_CLOSED`, «Se cerró sola»).
5. **Tuteo en «Llegaste a {cliente}»:** la sugerencia dice «Llegaste a…» y «¿Registrar la visita?» (tú), mientras el resto de la pantalla trata de usted («Inicie la jornada…», «¿Cómo quiere registrar su recorrido?»). Unificar es cambiar un texto.
6. **Salida estimada** cuando el vendedor no la marca (último punto seguido a 150 m o menos, o la llegada de la siguiente visita, o el cierre) y rotulada «estimada» en el informe.
7. **Órdenes del vendedor por `RequestedBy`** (quien capturó la orden) el mismo día de la compañía; cada orden cuenta en una sola jornada y una sola visita. Es una referencia, no prueba que la orden se hiciera en la visita.
8. **Cerrar sesión en la app cierra la jornada** (sube lo pendiente y la cierra; sin señal no bloquea el cierre de sesión).
9. **Permiso nuevo `sales.fieldtrack`** (categoría `BILLING`, módulo `SALES_ORDERS`), propagado a los roles ya clonados con `sales.create` o `sales.analysis.manage`; el informe usa el `sales.analysis.view` que ya tiene el gerente.
10. **Número del capítulo y del libreto.** Ya existían un capítulo **67** (`67-portal-mis-pedidos.md`, Lote 255) y los libretos **17 y 18**; el capítulo nuevo se llamó `68-ruta-del-vendedor.md` (pedido así) y quedaron **dos «67»** en el índice del manual, y el libreto se numeró **19**. Si se prefiere, se renumera el capítulo a 68.

## Pendientes

- **El informe real** que Luis pasará para sincronizarlo con este.
- **Aviso de privacidad para vendedores:** `docs/aviso-privacidad-vendedor-borrador.md` es un borrador que debe revisar el abogado; la app ya muestra un resumen antes de pedir el permiso.
- **iPhone** en segundo plano.
- **Datos del libreto:** el script `scripts/pruebas/preparar-datos-libreto.sql` **no se modificó**. Propuesta: (a) comprobar que Ventas 1 y Supervisor de ventas tengan `sales.fieldtrack` (los roles clonados lo reciben con `db-update`); (b) opcional, crear un representante activo ligado al usuario Ventas 1 y asignarle `PRUEBA-FARM 1` y `PRUEBA-FARM 2`, de forma idempotente, para que la cobertura del libreto tenga datos.
- Capturas ya tomadas en `docs/manual/frontend/img/l256-*.png`; no se escribió un capítulo `docs/manual/frontend/l256-*.md` aparte (el capítulo 67 las usa directamente).
