# Lote 258 — Autorización de ventas a clientes con facturas vencidas (diseño)

Continúa el Lote 257 (cuentas por cobrar y morosidad; `docs/lote257-diseno.md`). Decisiones de Luis (2026-12-08):
1. **Quien tiene el permiso `orders.overdue_override` se puede autorizar a sí mismo** (ya lo cubre la autorización inmediata del Lote 257: no hay solicitud; queda el comentario y la auditoría de quién autorizó).
2. **Una orden pendiente de autorización caduca a las 48 horas**: vuelve a borrador y se avisa al vendedor.
3. **El aviso de «hay una orden por autorizar» le llega a todo el que tenga el permiso `orders.overdue_override` Y a las personas de la ruta del cliente (titular y apoyo), tengan o no el permiso; sin duplicar**: una persona que está en los dos grupos recibe UN solo aviso (y UN solo correo, deduplicando por usuario y por dirección de correo sin distinguir mayúsculas).
4. **Promesa de pago:** quien tiene el permiso puede autorizar a un cliente a vender hasta una fecha (y, si quiere, hasta un monto) aunque tenga vencido.
5. Un tope por monto para quien autoriza queda **fuera** por ahora.

## Flujo
1. El vendedor sin permiso arma la orden y pulsa «Solicitar». Si el cliente está bloqueado (modo BLOCK del Lote 257) el servidor responde 422 `overdue_blocked` con `canRequestAuthorization = true`.
2. La app/web ofrece **«Pedir autorización»** (con una nota opcional para quien autoriza, p. ej. «el cliente paga el viernes») → `POST /sales-orders/{id}/request-authorization`. La orden **sigue en borrador**, queda **bloqueada para editar** (409 con mensaje claro) y **no reserva inventario**; en las listas lleva el chip «Pendiente de autorización». El vendedor puede **retirar** la solicitud (vuelve a ser editable).
3. Se avisa (decisión 3). Los autorizadores ven la cola **«Pendientes de autorización»** con la orden, el vencido del cliente por antigüedad, las facturas más viejas, el límite de crédito, la nota del vendedor y el total de la orden.
4. **Autorizar** (con comentario; casilla opcional «Autorizar también a este cliente hasta [fecha] / hasta [monto]») → la orden se **solicita sola** (reserva inventario, mismas reglas de siempre; si falta inventario responde como cualquier solicitud y el vendedor decide) y queda en el historial «Vencido autorizado por … (solicitado por …)». **Rechazar** (comentario obligatorio) → la orden vuelve a borrador editable y el vendedor recibe el motivo.
5. **Caducidad:** el trabajo programado de la plataforma marca `EXPIRED` las solicitudes pendientes con más de `Tenant.AuthRequestExpiryHours` (48 por omisión; ajuste) y avisa al vendedor; la orden vuelve a ser editable.
6. **Promesa de pago:** `ClientOverdueAuthorization` (cliente, válida hasta una fecha, monto máximo opcional, nota, quién y cuándo). Mientras esté vigente y no revocada, el bloqueo no aplica a ese cliente (si hay monto máximo, solo mientras lo usado + el total de la orden no lo pase; se descuenta al solicitar). Se crea desde la ficha del cliente, desde el informe de morosidad («Autorizar a vender») o marcando la casilla al autorizar una orden. Se puede revocar. Cada orden que pasa gracias a ella lleva el comentario «Autorizada por promesa de pago de …» en su historial.

## Datos (una sección al final de `Diseño/logistica-db-update.sql`, 2026-12-08, Lote 258; idempotente; NO tocar estructura.sql ni seed.sql)
- `dbo.SalesOrderAuthRequest`: `SalesOrderAuthRequestId`, `PublicId`, `TenantId`, `SalesOrderId`, `ClientId`, `Kind` (`OVERDUE`), `Status` (`PENDING`,`APPROVED`,`REJECTED`,`EXPIRED`,`WITHDRAWN`) con CHECK, `RequestedBy`, `RequestedAtUtc`, `RequestNote`, `OverdueAmount`, `OldestDaysOverdue`, `OrderTotal` (fotos al pedir), `ExpiresAtUtc`, `DecidedBy`, `DecidedAtUtc`, `DecisionNote`, `ClientAuthorizationId NULL`. Índice único filtrado: una sola `PENDING` por orden.
- `dbo.ClientOverdueAuthorization`: `ClientOverdueAuthorizationId`, `PublicId`, `TenantId`, `ClientId`, `ValidUntil DATE`, `MaxAmount DECIMAL(18,2) NULL`, `UsedAmount DECIMAL(18,2) DEFAULT 0`, `Note`, `GrantedBy`, `GrantedAtUtc`, `RevokedAtUtc NULL`, `RevokedBy NULL`, `IsActive` (+ CHECKs de rango).
- `dbo.Tenant.AuthRequestExpiryHours INT NOT NULL DEFAULT 48` (1–720).
- EntityType de auditoría (`SALES_AUTH`) y evento de actividad/avisos: `SALES_AUTH_REQUESTED` y `SALES_AUTH_DECIDED` (sembrar con el patrón de los eventos de aviso existentes). El permiso `orders.overdue_override` ya lo crea el Lote 257; **no hay permiso nuevo** (ver la cola y autorizar = `orders.overdue_override`; el vendedor ve y retira SUS solicitudes con `sales.create`).

## Servidor (rutas bajo `api/v1`, `[RequireModule(ModuleKeys.SalesOrders)]`)
| Ruta | Permiso | Qué hace |
|---|---|---|
| `POST /sales-orders/{publicId}/request-authorization` `{note?}` | `sales.create` (dueño de la orden o con alcance) | crea la solicitud `PENDING` (409 si ya hay una, si el cliente no está bloqueado, si la orden no es borrador o está vacía) |
| `POST /sales-orders/{publicId}/request-authorization/withdraw` | `sales.create` | retira la solicitud pendiente |
| `GET /sales-orders/authorizations?status=&mine=` | `orders.overdue_override` (cola) / `sales.create` con `mine=true` | lista paginada con orden, cliente, vencido, antigüedad, nota, solicitante, vence en |
| `GET /sales-orders/authorizations/{id}` | ídem | detalle con las facturas vencidas del cliente (del Lote 257) |
| `POST /sales-orders/authorizations/{id}/approve` `{note?, grantClient?: {validUntil, maxAmount?}}` | `orders.overdue_override` | aprueba y solicita la orden en la misma transacción lógica; crea la promesa si se pidió |
| `POST /sales-orders/authorizations/{id}/reject` `{note}` | `orders.overdue_override` | rechaza |
| `GET/POST /clients/{publicId}/overdue-authorizations`, `POST …/{authId}/revoke` | `orders.overdue_override` (ver: también `sales.analysis.view`) | promesas de pago |
| `GET /tenant/settings` / `PATCH` campo `authRequestExpiryHours` | el de Ajustes | caducidad |
El 422 `overdue_blocked` agrega `canRequestAuthorization`, `pendingRequestId?` y `activeAuthorization?`. El resumen `GET /clients/{id}/receivable` agrega la promesa vigente. Mensajes exactos en español y su traducción en un `Localization/en/*.json` nuevo.

**Avisos:** los destinatarios los calcula el código (no una regla manual): permisos `orders.overdue_override` activos del tenant ∪ personas de la ruta del cliente (`SalesRoutePerson`, titular y apoyo, mira cómo lo hace `SalesSellerQueries.NoticeUsersAsync`), **sin repetir usuarios ni correos**; canal APP siempre y correo por el mecanismo de avisos existente (con su desvío en TEST: nada de Brevo en pruebas; usa el buzón local o inspección por API como el Lote 243). Al vendedor: aviso de autorizada / rechazada / caducada. Idioma de cada destinatario (`ILanguageResolver`, F2).
**Caducidad:** un trabajo programado (mira cómo está hecho `DriverTrackingPurgeJob`/trabajos programados) cada 15 minutos.

## Web
Cola **«Pendientes de autorización»** (pestaña en Ventas junto a «Pendientes de aprobar»); chip y bloqueo de edición en la orden; diálogo «Pedir autorización» tras el 422; detalle de la solicitud con autorizar/rechazar; ficha del cliente: panel «Promesa de pago» (vigente, historial, «Autorizar a vender hasta…», revocar); botón «Autorizar a vender» en el informe de morosidad; Ajustes: horas de caducidad. Textos es/en, claro/oscuro, 360 px, Playwright con capturas miradas, API SIN correo.
## App móvil
Tras el 422: «Pedir autorización» con nota; chip «Pendiente de autorización» y aviso en la lista de órdenes; el vendedor ve el motivo si la rechazan. (Autorizar desde la app queda fuera por ahora.)
## Pruebas, manual y libreto
xunit con SQL real (solicitud, doble solicitud, edición bloqueada, retirar, autorizar → orden solicitada, falta de inventario al autorizar, rechazar, caducidad, destinatarios sin duplicados con usuario en ambos grupos y con correo repetido, promesa con fecha y con monto, revocar, vence, fuga entre compañías, permisos), vitest, node, Playwright, `scripts/smoke-autorizacion-ventas.sh`. Manual: ampliar el capítulo 69 (o capítulo 70 si el 69 ya está cerrado), FAQ es/en, Libreto 21, `docs/lote258-decisiones.md`.
