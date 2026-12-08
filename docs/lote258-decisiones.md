# Lote 258 — Autorización de ventas a clientes con facturas vencidas: qué se construyó y decisiones a revisar

Fecha: 2026-12-08. Continúa el Lote 257 (cuentas por cobrar y morosidad). Pedido de Luis: cuando el bloqueo por vencido detiene una orden, el vendedor debe poder **pedir autorización** (con una nota), la orden debe quedar «Pendiente de autorización» (bloqueada para editar y sin reservar inventario), a quienes autorizan les debe llegar un **aviso**, y ellos **autorizan o rechazan** desde una cola; si nadie decide, la solicitud **caduca a las 48 horas**. Además, una **promesa de pago** (autorizar a un cliente a vender hasta una fecha y un monto) y un **tope de autorización por persona**. Diseño y decisiones de Luis: `docs/lote258-diseno.md`. Manual: capítulo 70 (es y en) con `<!-- kemi:staff -->` (no se ve en el portal del cliente); FAQ «Autorización de ventas con vencido (Lote 258)» (es y en); libreto 21; el capítulo 69 (sección 13 y sección 12) apunta al 70.

## Mapa de lo construido

| Capa | Qué | Dónde |
|---|---|---|
| Base de datos | Sección **2026-12-08 — Lote 258** de `Diseño/logistica-db-update.sql` (idempotente; los dos SQL congelados no se tocaron): `dbo.SalesOrderAuthRequest` (solicitud: estado `PENDING`/`APPROVED`/`REJECTED`/`EXPIRED`/`WITHDRAWN`, foto del vencido y del total al pedirla, cuándo caduca, quién decidió y la nota; índice único `UX_SalesOrderAuthRequest_Pending`: una sola pendiente por orden), `dbo.ClientOverdueAuthorization` (promesa: fecha, **monto obligatorio > 0**, usado, nota, revocada; `UX_ClientOverdueAuthorization_Open`: una sola abierta por cliente), `dbo.UserOverdueAuthLimit` (tope por persona; sin fila activa = sin tope), `dbo.Tenant.AuthRequestExpiryHours` (48; de 1 a 720) y el `EntityType` `SALES_AUTH`. **No hay permiso nuevo** (se usa `orders.overdue_override` del Lote 257); los eventos de aviso y el trabajo viven en el código | `Diseño/logistica-db-update.sql` |
| Dominio | Constantes y entidades de la solicitud, la promesa y el tope; **reglas puras** (`SalesAuthRules`): caducidad, notas (500), tope **por autorización** (no acumulado), promesa (fecha y monto obligatorios, vigencia, cobertura de una orden, estado), destinatarios sin repetir usuarios ni correos, mensajes exactos en español | `src/Teikem.Domain/Sales/SalesAuthEntities.cs`, `SalesAuthRules.cs` |
| Infraestructura | `SalesAuthorizationService` (pedir, retirar, cola, detalle, autorizar —la orden se solicita sola en la misma transacción—, rechazar, caducar, promesas, topes), `SalesAuthQueries` (consultas compartidas y el 422 `overdue_authorization_limit_exceeded`), `SalesOrderService.Authorization.cs` (orden bloqueada para editar, consumo atómico de la promesa, retirar al cancelar, estado de autorización en la lista y el detalle), eventos de aviso `SALES_AUTH_REQUESTED` / `SALES_AUTH_DECIDED` con destinatarios calculados en código y contenido por idioma, trabajo programado `SALES_AUTH_EXPIRY` (cada 15 minutos), traducción al inglés de los mensajes | `src/Teikem.Infrastructure/Services/SalesAuth*.cs`, `SalesOrderService.Authorization.cs`, `Notifications/SalesAuth*.cs`, `Jobs/SalesAuthExpiryJob.cs`, `Localization/en/autorizacion-de-ventas.json` |
| API | `SalesAuthorizationsController` (pedir y retirar, cola, detalle, autorizar, rechazar), `ClientOverdueAuthorizationsController` (promesas: ver, dar, revocar) y `UserOverdueAuthLimitController` (tope: ver, poner, quitar); todos con `[RequireModule(SALES_ORDERS)]`; el 422 `overdue_blocked` agrega `canRequestAuthorization`, `pendingRequestId` y la promesa vigente; el campo `authRequestExpiryHours` en los ajustes de la compañía | `src/Teikem.Api/Controllers/SalesAuthorizationsController.cs`, `TenantService.cs` |
| Web | Pestaña **«Pendientes de autorización»** (cola, detalle, autorizar con la casilla de la promesa, rechazar), «Pedir autorización» tras el bloqueo, chip y aviso de bloqueo en la orden, panel **«Promesa de pago»** en la ficha del cliente, botón **«Autorizar a vender»** en Morosidad, **tope** en la ficha del usuario, **horas de caducidad** en Ajustes; textos `salesAuth.*` en es y en | `web-app/src/features/sales/authorizations/*`, `features/clients/ClientPromisePanel.tsx`, `features/system/UserAuthLimitSection.tsx`, `features/sales/overdue/*`, `features/system/settings/SettingsOverdueSection.tsx` |
| App móvil | «Pedir autorización» con nota tras el bloqueo, chip «Pendiente de autorización», motivo del rechazo, «Solicitud vencida», «Retirar solicitud»; textos `SALES_AUTH` en es y en. **Autorizar desde la app no está** | `app-movil/src/components/sales/AuthRequestSlot.tsx`, `AuthStatus.tsx`, `src/lang/{es,en}.json` |
| Documentación | Capítulo 70 (es y en), FAQ «Autorización de ventas con vencido (Lote 258)» (es y en), README (es y en), capítulo 69 (secciones 12 y 13), libreto 21 (con mapa, portada y anexos B, D, E y F), este documento | `docs/manual/70-…`, `docs/manual/en/70-…`, `docs/manual/faq.md`, `docs/manual/en/faq.md`, `docs/pruebas/libreto-solutions-proceso-y-nuevo.md` |

## Cómo funciona (resumen)

- **Pedir.** Con el bloqueo en `BLOCK` (Lote 257), el vendedor sin permiso pulsa «Pedir autorización» (nota opcional de hasta 500 caracteres): `POST /sales-orders/{id}/request-authorization`. La orden **sigue en borrador**, queda **bloqueada para editar y para solicitar** (409) y **no reserva inventario**; lleva el chip «Pendiente de autorización». Solo si el cliente está de verdad bloqueado hoy y la orden es un borrador con productos que no es una adición.
- **Avisar.** Reciben «hay una orden por autorizar» las personas activas con `orders.overdue_override` **y** las personas de la ruta del cliente (titular, apoyo y vendedor preferido), tengan o no el permiso, **sin duplicar usuarios ni correos** (sin distinguir mayúsculas). Canal: campana y correo, por una regla por evento que Teikem crea sola la primera vez en Reglas de aviso. Al vendedor le llega autorizada, rechazada o caducada.
- **Decidir.** La cola «Pendientes de autorización» muestra por fila orden, cliente, total, vencido, antigüedad, nota, quién la pidió, cuándo vence y si quien mira «Puede autorizarla» o «Requiere un tope mayor». **Autorizar** compara el total de la orden con el tope de quien autoriza y **solicita la orden en la misma transacción** (reserva con las reglas de siempre; si falta inventario o el crédito se pasa, no se escribe nada y la solicitud sigue pendiente); opcionalmente crea una promesa de pago. **Rechazar** exige el motivo y la orden vuelve a borrador. **Retirar** puede quien pidió o quien autoriza.
- **Caducar.** El trabajo `SALES_AUTH_EXPIRY` (cada 15 minutos) marca «Caducada» lo pendiente que ya pasó su plazo (48 horas por omisión; ajuste de 1 a 720; el plazo se fija al pedirla) y avisa al vendedor.
- **Promesa de pago.** Fecha (de hoy a 365 días) y monto **obligatorios**; una sola vigente por cliente (otra nueva revoca la anterior); se consume al solicitar cada orden que cubre (UPDATE atómico); cancelar no devuelve lo consumido; se da desde la ficha, desde Morosidad o con la casilla al autorizar; se revoca.
- **Tope.** Por persona (`admin.users`); sin fila = sin tope. Se compara **por autorización** con el total de **una** orden o el monto de **una** promesa; **no es un acumulado**. Un monto igual al tope pasa. Las órdenes que pasan por una promesa vigente no se comparan con ningún tope. Vale también para la autorización inmediata del Lote 257.

## Cómo se probó

Solo lo que está en los reportes del lote:

| Qué | Resultado |
|---|---|
| Servidor, **suite completa** | **7 440 pruebas pasan**; **4 fallaron** por el **puerto 5000 ocupado** (había un API de pruebas del orquestador levantado) y **luego pasaron aisladas: 65 de 65** |
| `app-movil` | `tsc` limpio; `npm test` pasa, con **888 claves en paridad** es/en y **40 capturas** |
| `web-app` | `npm run check` pasa: **412 archivos, 4 284 pruebas** |
| Humo `scripts/smoke-autorizacion-ventas.sh` | **exit 0** («Humo de la autorización de ventas con vencido (Lote 258): todo en orden»), contra un API de pruebas sin correo y base nueva |
| Playwright (escritorio y móvil, API de pruebas sin correo) | **10 pasan**: 8 en la corrida normal y los 2 de caducidad con acceso SQL (`E2E_SQL_DB`, `E2E_SQL_USER`, `E2E_SQL_PASSWORD` y `E2E_SQLCMD`), que sin esas variables se saltan. De ese recorrido salen las capturas `l258-web-*`; las `l258-app-*` salen del recorrido visual de la app |
| Documentación (esta tarea) | `npm run check:parity`: **OK (171 archivos)**; `npm run help:index`: los **cuatro índices** de Kemi se regeneraron (personal es 4 664 entradas y en 4 655; portal es y en 154, **sin cambios**: el capítulo 70 y su FAQ son solo del personal); `helpIndexBuild.test.ts`: **13 pruebas pasan** |

## Lo que NO se probó

- En un **teléfono real** (la app solo se probó con `tsc`, los scripts de lógica y las capturas del recorrido).
- **Notificaciones push reales**: los avisos van por campana y correo; no se probó la entrega push a un aparato.
- **Carreras entre aprobar y caducar** (y entre dos personas que deciden a la vez): el diseño usa un candado de fila y revisa el estado dentro de la transacción, pero no hay una prueba con dos sesiones reales a la vez.
- **Dos usuarios con el mismo correo en un recorrido real**: el no repetir correos solo lo cubren las pruebas automáticas.
- **La caducidad sin esperar** (no hay forma de adelantar el reloj desde la pantalla; el plazo mínimo es de 1 hora): el libreto 21 (paso 21.33) lo deja como «no probado: requiere esperar 1 hora» si no se puede esperar.
- No se corrió nada contra TEST ni producción y **no se usó Brevo**. Ojo: este lote **sí manda correo** al pedir y decidir (a quienes autorizan y a las personas de la ruta, y al vendedor); en las pruebas se hizo con el API sin llave de correo. El libreto 21 pide apagar el correo de las dos reglas después del primer envío.

## Decisiones a revisar (Luis)

1. **Autorizarse a sí mismo.** Quien tiene `orders.overdue_override` no pide autorización: usa la autorización inmediata del Lote 257 (no hay solicitud ni cola; queda el comentario en el historial y el evento de seguridad). Lo nuevo es que el total de la orden se compara con su tope.
2. **Caducidad a las 48 horas** (ajustable de 1 a 720 en Ajustes). El plazo se fija al pedir la solicitud: cambiar el ajuste no mueve las pendientes.
3. **A quién se avisa:** todo el que tenga `orders.overdue_override` **y** las personas de la ruta del cliente (titular, apoyo y vendedor preferido), tengan o no el permiso, sin duplicar. Consecuencia a confirmar: **quien pidió la autorización también recibe el aviso si es titular o apoyo de la ruta** (no se la excluye). Y las personas de la ruta que no tienen el permiso reciben el aviso pero no pueden decidir.
4. **Promesa de pago con monto obligatorio y una sola vigente por cliente:** dar otra revoca la anterior (queda «Reemplazada por otra promesa de pago.»). Evita burlar el tope sumando promesas.
5. **Tope por autorización, no acumulado, y sin fila = sin tope** (así lo hecho en el Lote 257 no cambia). Un monto igual al tope pasa. Las órdenes que pasan por una promesa vigente no se comparan con ningún tope.
6. **Cancelar una orden no devuelve lo consumido de la promesa** (ni revocarla). Si hace falta margen, se da una promesa nueva.
7. **Retirar una solicitud: puede quien la pidió o quien tiene `orders.overdue_override`.** Retirar no manda aviso.
8. **Autorizar desde la app móvil queda fuera por ahora** (la app pide, ve el estado y retira; autorizar y rechazar son de la web).
9. **Borrar un borrador con historial de autorización da 409** («La orden tiene historial de autorización por vencido: cancélela en lugar de borrarla.»): la solicitud referencia la orden.
10. **La promesa que se da al autorizar una solicitud no se consume con esa orden** (esa orden ya está autorizada por la solicitud): empieza con $0 usado.
11. **Las reglas de aviso se crean solas con el correo encendido.** El administrador las puede ajustar en Reglas de aviso (por ejemplo, apagar el correo); son una petición y su respuesta, así que no se pueden silenciar por persona.
12. **Teikem avisa por correo al personal desde este lote** (el Lote 257 no mandaba ninguno): se actualizó el capítulo 69 para decirlo.

## Pendientes

- **Humo y Playwright:** confirmar su resultado (los reporta el orquestador) y anotarlo en la tabla de arriba.
- **Probar en un teléfono real** la solicitud, el estado y el retiro, y el aviso push.
- **Correr el libreto 21** en TEST (la caducidad exige esperar 1 hora).
- **Decidir** si quien pidió la autorización debe recibir también el aviso de «hay una orden por autorizar» cuando es de la ruta (decisión 3).
- **Autorizar desde la app móvil** si Luis lo quiere (decisión 8).
- **Numeración:** el capítulo es el **70** (el 69 es el del Lote 257) y el libreto es el **21** (el 20 es el del Lote 257). No se escribió un capítulo de pantallas aparte; las capturas `docs/manual/frontend/img/l258-*.png` usan datos inventados del recorrido de Playwright (por ejemplo «Farmacia Alfa Autoriza …»), sin datos reales.
