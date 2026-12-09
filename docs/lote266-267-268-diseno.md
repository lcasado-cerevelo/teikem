# Lotes 266-268 — Pedido de venta SIN CONEXIÓN en la app del vendedor (diseño)

Fecha: 2026-12-09. Pedido de Luis: la app móvil del vendedor (`app-movil/`, Expo 56) toma la orden de venta completa sin señal (cliente, productos, precios, forma de pago,
firma), descarga lo que necesita, sincroniza sola y con «Sincronizar», muestra «Pendientes de enviar» con el estado de cada pedido y el aviso «Tiene N pedidos sin enviar», y el
servidor evalúa cada pedido con las reglas de HOY. Estado: **diseño, sin código**. Rama: `master`. SQL congelado intacto (todo va en una sección nueva de
`Diseño/logistica-db-update.sql`). Ningún paso usa Brevo. Las marcas **DECISIÓN** son para Luis (cada una con su alternativa, §8).

## 0. La propuesta en cinco líneas
1. **El servidor sigue siendo el único que decide** (precios, inventario, crédito, vencido, forma de pago, firma). El teléfono baja **resultados ya calculados** por el servidor (precio
   por cliente incluido) y nunca recalcula reglas: así no hay dos lógicas que se separen.
2. **Pedido local con clave propia** (`clientOrderKey`, UUID creado en el teléfono) y **revisión** (sube en cada edición). El servidor guarda la clave en la orden
   (índice único por compañía): repetir el envío nunca duplica la orden.
3. **Dos modos de subida**: `CHECK` (automático, sin confirmación: sube el pedido como BORRADOR y devuelve los problemas; no reserva, no solicita, no manda correo) y `SUBMIT`
   (con la confirmación del Lote 261: solicita con `SalesOrderService.RequestAsync`, que reserva y manda el correo como hoy).
4. **La confirmación (contraseña / huella / sesión) se pide al sincronizar**, una vez por envío de varios pedidos; nunca se guarda la contraseña.
5. Tres lotes: **266** servidor + contrato; **267** app: descarga y pedido local; **268** app: «Pendientes de enviar», sincronización y resolución de conflictos.

## 1. Lo que ya existe en `app-movil/src/offline` (a)
| Pieza | Qué hace hoy | Cómo se extiende |
|---|---|---|
| `types.ts:4,38-67` | `OutboxStatus = pending\|done\|failed`; contrato `OfflineStorage` (cola, descarga del escaneo, kv) | Sumar métodos de catálogo de ventas y de pedidos locales al contrato (nativo y web) |
| `outbox.ts:16-33` | `enqueue` con `Crypto.randomUUID()` como clave de idempotencia | Reusar el patrón de UUID para `clientOrderKey` |
| `outbox.ts:73-86` | `pendingClosedShipmentIds` solo mira `deliver`/`fail`/`pickup` (`:77`); el escaneo (`scan`, Lote 216) usa la misma cola (`scanStore.ts:14-26`) | **No** meter los pedidos en esta cola: es FIFO, se detiene en el primer fallo de red (`syncEngine.ts:65-66`), marca `failed` en cualquier 4xx (`:57-63`) y no tiene «requiere atención», ni edición, ni confirmación por lote |
| `syncEngine.ts:19-35,88,97` | `drainOutbox` con coalescencia, encabezado `Idempotency-Key`, tiempo 120 s | Motor nuevo `salesSync.ts` con el mismo patrón de coalescencia; **sin** `Idempotency-Key` (la idempotencia es por pedido, §3) |
| `db.ts:13-57,58-60` | SQLite `colavora.db`: `outbox`, `kv`, `scan_order`, `scan_piece`; migración por `PRAGMA table_info` | Tablas nuevas `sales_*` con el mismo `CREATE TABLE IF NOT EXISTS` y la misma migración |
| `db.ts:179-217`, `scanStore.ts:32-60` | Descarga por **generación**: se baja a una generación nueva y solo al completarla reemplaza a la anterior | Mismo mecanismo para el catálogo de ventas (una descarga a medias nunca deja el teléfono sin datos) |
| `db.web.ts:8-12` | En memoria para la web (prueba visual) | Implementación en memoria de las tablas nuevas (la usa la prueba visual) |
| `netStatus.ts:4-11` | NetInfo → `onlineManager` | Sin cambio |
| `OfflineProvider.tsx:29-40` | `catchUp` al arrancar, al volver la señal y al volver la app al frente: `drainOutbox` y luego invalidar | Llamar también a `salesSync.run('auto')` después de `drainOutbox` + temporizador en primer plano |
| `persister.ts:6-19`, `OfflineProvider.tsx:9,54` | Caché de react-query en `kv`, `maxAge` 1 día | **No** sirve para el catálogo (demasiado grande y vence en un día): tablas propias |
| `reset.ts:13-17` + `hooks/AuthContext.tsx:199` | Cerrar sesión **borra la cola** | Riesgo: borraría pedidos sin enviar. Cerrar sesión con pedidos pendientes se bloquea como en `(tabs)/profile.tsx:63-81` |

## 2. Cómo crea hoy la orden `NewSalesOrder` (b)
Todo exige conexión: la cabecera lo dice (`NewSalesOrder/index.tsx:48-49`, `salesApi.ts:10`) y sin respuesta muestra `SALES_ORDER.NO_SIGNAL` (`index.tsx:200`). Solo son locales el estado
del asistente y la huella del teléfono.
| Paso | Llamada (archivo:línea) | Con red |
|---|---|---|
| Compañía | `access.companiesWith('sales.create')` (`index.tsx:80`) | No (sesión guardada) |
| Retomar borrador | `fetchSalesOrder` (`salesApi.ts:344`; `index.tsx:117`) | Sí |
| Cliente | buscar `searchClientsForOrder` (`salesApi.ts:257`; `ClientStep.tsx:57-59`), ficha `fetchClientForOrder` (`:262`; `index.tsx:118`), vencido `fetchClientReceivable` (`:274`; `index.tsx:134`), catálogos `fetchLookups` (`:284`; `index.tsx:124-125`), formas de pago del Lote 260 dentro de `fetchCatalog` (`:252`; `index.tsx:141`) | Sí |
| Cliente nuevo | `createBasicClient` + `uploadClientDocument` (`salesApi.ts:441,450`; `NewClientModal.tsx:66,73`) | Sí |
| Productos | `fetchCatalog` (`ProductsStep.tsx:36-38`), existencias `fetchSalesStock` (`salesApi.ts:307`; `index.tsx:127`), fotos con token `fileSource` (`salesApi.ts:459`; `ProductsStep.tsx:133,141`) | Sí |
| Cada «Siguiente» | `createDraft`/`updateDraft` (`salesApi.ts:351,356`; `index.tsx:225-236,246-264`): el **precio lo pone el servidor** (`withServerPrices`, `index.tsx:232`) | Sí |
| Entrega | consignatarios `fetchClientConsignees` (`salesApi.ts:317`; `DeliveryStep.tsx:34-36`); recalcular envío guardando (`index.tsx:273-287`) | Sí |
| Firma | `uploadSignature`/`removeSignature` (`salesApi.ts:373,380`; `index.tsx:290-295`) | Sí |
| Enviar (Lote 261) | `fetchSubmitAuth` (`salesApi.ts:395`; `index.tsx:130,434,488`) → `planSubmit` (`submitAuthRules.ts`) → SESSION / huella (`index.tsx:455-470`) / contraseña (`:522-526`) → `submitOrder` (`salesApi.ts:404`; `index.tsx:298-311`) | Sí (verifica el servidor) |
| Faltante / crédito | `checkAvailability` (`salesApi.ts:385`; `index.tsx:340-353`) y repetir con `allowBackorder`/`overrideCredit` | Sí |
| Vencido (Lotes 257/258) | `overdue_blocked` → «Autorizar y solicitar» (`overrideOverdue`, `index.tsx:386-389`) o «Pedir autorización» `requestAuthorization` (`salesApi.ts:415`; `index.tsx:392-407`) | Sí |
| Mis pedidos | `listSalesOrders`, `listMyAuthRequests` (`salesApi.ts:336,430`); «la lista es en vivo» | Sí |

En el servidor, enviar = `SalesDraftService.SubmitAsync` (`SalesDraftService.cs:78-129`: valida, confirma según el modo `:100-113`, llama `RequestAsync` `:115`, bitácora `:117-127`) y
solicitar = `SalesOrderService.RequestAsync` (`SalesOrderService.Request.cs:67-255`: crédito `:97-109` con aviso `:104`, vencido `:116-143`, reserva con candado `:186-228`, correo
de la orden `NotifyRequestedAsync` `:223`). Autorizar el vencido llama al mismo `RequestAsync` (`approval`, `:62-66`): **el correo ya sale solo al solicitar o al autorizar.**

## 3. Servidor: qué falta (c)
`SyncController` (`SyncController.cs:30-34`) exige el módulo `WMS_LOTSERIAL` en la clase: los recursos del vendedor van en **otro controlador**. Se reusa el formato
`SyncPage<T>`/`SyncQuery`/`SyncRules` (`Contracts/SyncContracts.cs:13,19`; `SyncService.cs:117-180`: cursor opaco, `take` ≤ 500) pero **sin `since`**: la cartera, los precios y el
estado de crédito cambian sin bitácora (pedidos nuevos, importación de cobros), así que cada descarga es **completa por generación**, como el escaneo (`ScanSnapshotService.cs:21-26`).

Controlador nuevo `src/Teikem.Api/Controllers/SalesOfflineSyncController.cs`, ruta `api/v1/sync/sales`, `[Authorize]`, `[RequireModule(ModuleKeys.SalesOrders)]`,
`[RequirePermission(SalesCreate)]` en la clase y `[RequirePermission(SalesOffline)]` en cada acción (dos atributos = se exigen los dos):
| Endpoint | Devuelve |
|---|---|
| `GET meta` | `SalesOfflineMetaDto`: `serverTimeUtc`, `generatedAtUtc`, `maxAgeHours`, `photosEnabled`, política del Lote 261 (`mode`, `windowMinutes`), formas de pago y términos con etiqueta, almacenes (principal marcado), permisos útiles (`sales.price`, `sales.payment.loosen`, `orders.credit_override`, `orders.overdue_override`), conteos para la barra de progreso y el espacio |
| `GET clients?cursor&take` | `SyncSalesClientDto`: la **cartera** (§8 D9) con código, nombre, estatus (ACTIVE/PROSPECT/SUSPENDED), término de pago, `requireOrderSignature`, cadena, dirección física y consignatarios de entrega (propios y compartidos), **crédito** (límite, en curso, disponible), **vencido** (decisión NONE/WARN/BLOCK, monto, días, foto vieja, fecha de corte, promesa vigente), formas de pago del Lote 260 (`allowedPaymentOptions`, `paymentOptions`, `canLoosenPayment`: la misma forma que `SalesCatalogDto`, así `paymentOptionsRules.ts` se usa sin cambios) y si está exento de IVU |
| `GET products?cursor&take` | `SyncSalesProductDto`: los mismos productos que `SalesCatalogService.CatalogAsync` (`SalesCatalogService.cs:115`: propios, activos, sin serie), marca, kit, foto (`imagePublicId` + `imageUpdatedAtUtc`), **precio general resuelto**, tasa de IVU |
| `GET prices?cursor&take` | `SyncSalesPriceDto`: solo las **excepciones** por cliente (lista del cliente, de su cadena, oferta) frente al precio general: `clientPublicId, productPublicId, price, priceSource, offerPublicId, offerName, validFrom, validTo, isPromotion`; también los kits de oferta que solo ese cliente puede comprar |
| existencias | se reusa `GET /sales-orders/stock` (`SalesStockController.cs:21-22`, `SalesStockService.GetAsync` `:20`): ya es una sola consulta por producto y almacén |
| `POST orders` | `SalesOfflinePushRequest { mode: CHECK\|SUBMIT, auth?: {authMethod, password, mfaCode}, orders[1..20] }`; cada pedido: `clientOrderKey, revision, capturedAtUtc, catalogGeneratedAtUtc, serverUpdatedAtUtc?, clientPublicId, warehousePublicId, isUrgent, notes, paymentMethod, paymentTerm, paymentChangeNote, isConsignment, deliveryMode, consigneePublicId, requiredDate, authorizedByName, signaturePngBase64?, lines[{productPublicId, quantity, unitPrice? (solo con sales.price), expectedUnitPrice}], expectedTotal, allowBackorder, overrideCredit, overrideOverdue, acceptNewPrices, requestAuthorization?{note}, discard?, localConfirmation (BIOMETRIC\|NONE)`. Respuesta `200 { serverTimeUtc, results[] }` con, por pedido: `clientOrderKey, revision, outcome (ACCEPTED\|AWAITING_AUTHORIZATION\|CHECKED\|NEEDS_ATTENTION\|CANCELLED\|DISCARDED), order{publicId, number, status, total, hasBackorder, awaitingClientApproval, overdue, updatedAtUtc}, problems[{code, message, field?, lineNo?, productPublicId?, ordered?, available?, oldPrice?, newPrice?, actions[]}]`. `[RequestSizeLimit(32 MB)]` (firmas) |

**Servicio de subida** `SalesOfflinePushService.PushAsync(req, sessionId, ct)`, por pedido y en orden de captura (FIFO), cada uno aislado (`ChangeTracker.Clear()` entre pedidos):
1. Validar el lote (400). Con `SUBMIT`, confirmar **una vez** con la lógica extraída de `SalesDraftService.cs:80-113` a `ConfirmSubmitterAsync(req, sessionId)` (mismos 400 `authMethod`/`password`/`mfaCode`, 403 `aal2_required`, bloqueo por cuenta).
2. Buscar la orden por `(TenantId, ClientOrderKey)`. Otra persona → problema `key_conflict`. `SalesOfflineRules.DecideRevision(guardada, entrante)`: menor = vieja (no toca nada, devuelve el estado actual); igual = repetición (no reaplica contenido); mayor = reaplicar si sigue en borrador y sin solicitud pendiente.
3. Crear con `SalesOrderService.CreateAsync` (`SalesOrderService.cs:138`) o reemplazar con `UpdateAsync` (`:207`) — **mismas reglas del Lote 260, 247, 222** —; guardar `ClientOrderKey`, `ClientRevision`, `CapturedOfflineAtUtc`; firma con `SalesDraftService.SetSignatureAsync` (`SalesDraftService.cs:38`). Carrera de dos envíos con la misma clave: el índice único corta el segundo (violación de índice → releer y seguir).
4. Comparar precios (`expectedUnitPrice` vs el precio que resolvió el servidor) con `SalesOfflineRules.PriceDrift` (D5).
5. `CHECK`: además `SalesOrderService.CheckAsync` (`SalesOrderService.Request.cs:38-57`) para avisar faltante/crédito/vencido sin reservar. `SUBMIT`: `RequestAsync(publicId, new(allowBackorder, overrideCredit, comment, overrideOverdue), ct, method)`; con `requestAuthorization` y bloqueo → `SalesAuthorizationService.RequestAsync` (`SalesAuthorizationService.cs:54`).
6. Traducir excepciones a problemas (§5.4) y escribir el evento REAUTH `sales_submit` por pedido aceptado con `offline = true, capturedAtUtc, clientOrderKey, localConfirmation` (extraer `SalesDraftService.cs:117-127`).

**Idempotencia**: por pedido (`ClientOrderKey` + `ClientRevision`), no por el middleware (`IdempotencyMiddleware.cs:52`): este guarda la respuesta y la repetiría vieja, y con la
misma clave y otra revisión respondería 409 «otro contenido». El teléfono **no manda** `Idempotency-Key` a este endpoint (así no hace falta `[SkipIdempotency]` ni tocar
`IdempotencyOptOutTests`). Una orden ya solicitada responde `ACCEPTED` con su número; el correo sale una sola vez (aviso con clave de no repetición, `SalesOrderService.Notifications.cs:31-38`).

**Parecido con el aparato de almacén**: mismo `SyncPage`, cursor y tope de 500; mismo FIFO en la subida (`app-almacen/src/kernel/sync/outbox.ts:1-7`). Diferencias: descarga completa y
no por `since`, subida por lote con resultado **por pedido** (el aparato manda una llamada atómica por operación) e idempotencia en la entidad.

## 4. Reautenticación sin conexión (d)
La contraseña y el MFA solo los verifica el servidor (`AuthService.SalesSubmit.cs:20-37`); la huella vale solo con una verificación AAL2 reciente de la sesión
(`SalesDraftService.cs:104-105,161-169`). Sin red no hay forma de validarlas. Propuesta:
- **Al tomar el pedido (sin red)**: «Guardar para enviar» pide la huella o el PIN del teléfono (`biometricAuth.ts:79`) si lo tiene. Es intención del vendedor, **no** la confirmación del servidor; viaja como `localConfirmation` y queda en la bitácora.
- **Al sincronizar**: `GET submit-auth` + `planSubmit` sin cambios. WINDOW con la sesión verificada → `SESSION`, se envía solo (también en la sincronización automática). Si hace falta huella o contraseña, la sincronización automática sube en `CHECK` (borrador, sin reservar ni correo) y el aviso dice «Tiene N pedidos sin enviar · Confirme para enviarlos»; al tocar «Sincronizar» se pide **una** confirmación para todos los pedidos listos de esa compañía («Enviar 3 pedidos · $4,210.50»). La contraseña renueva la verificación (`SalesDraftService.cs:175-190`): en WINDOW los siguientes salen con `SESSION`.
- **Descartado**: guardar la contraseña cifrada para mandarla después (es guardar un secreto en el teléfono, se salta el bloqueo en el momento del pedido y el código MFA vence a los 30 s). **DECISIÓN D1** propone una alternativa fuerte para el futuro (firma con llave del teléfono).
- `SubmittedWithAuth` guarda el método usado al sincronizar (PASSWORD/BIOMETRIC/SESSION; sin tocar el CHECK del Lote 261); `CapturedOfflineAtUtc` dice que se tomó sin conexión.

## 5. Plan por piezas (e)
### 5.1 SQL — sección nueva al final de `Diseño/logistica-db-update.sql` («2026-12-xx — Lote 266: pedido de venta sin conexión», solo agrega, idempotente)
- `dbo.SalesOrder.ClientOrderKey UNIQUEIDENTIFIER NULL`, `ClientRevision INT NULL`, `CapturedOfflineAtUtc DATETIME2 NULL` (cada una con `COL_LENGTH`).
- `UX_SalesOrder_ClientOrderKey` UNIQUE sobre `(TenantId, ClientOrderKey) WHERE ClientOrderKey IS NOT NULL` (con `sys.indexes`, en su propio `GO` después de la columna).
- `dbo.Tenant.SalesOfflineMaxAgeHours INT NOT NULL DEFAULT 72` + `CK_Tenant_SalesOfflineMaxAgeHours` (1 a 720) (D4).
- Permiso `sales.offline` (BILLING) «Tomar pedidos sin conexión» / «Take orders offline» con `IF NOT EXISTS`, y a las plantillas `Sales`, `SalesOffice`, `SalesSupervisor`, `TenantAdmin` **y a los roles ya clonados** con esos nombres, una sola vez (marca `L266_SALES_OFFLINE_PERM` en `dbo.AppliedMigration`, como `L260_PAYMENT_LOOSEN_PERM`) (D3).
### 5.2 Servidor (Lote 266) — archivos
- Dominio: `Sales/SalesEntities.cs` (3 propiedades), `Tenancy/Tenant.cs`, `Sales/SalesOfflineRules.cs` (puro: lote 1-20, revisión, deriva de precio, fecha de captura con 10 min de tolerancia, edad del catálogo, mensajes), `Constants/PermissionCatalog.cs` (`SalesOffline`, definición es/en, plantillas `:1310-1330`).
- Persistencia: `Configurations/SalesConfigurations.cs` (columnas + índice filtrado), `TenancyConfigurations.cs`.
- Servicios: `SalesOfflineSyncService.cs` (meta, clients, products, prices), `SalesOfflinePushService.cs` (§3), `SalesSellerQueries.PortfolioClientIdsAsync` (ruta efectiva con titular/apoyo vigente + vendedor preferido; reusa `EffectiveRouteAsync` `SalesSellerQueries.cs:160`), `SalesCatalogService.ResolvePricesForClientsAsync` (sacar de `CatalogAsync` la resolución por cliente y agrupar por listas/cadena; `CatalogAsync` la sigue usando sin cambiar su salida), crédito y vencido en lote (`ReceivableQueries.EvaluateAsync` `:167` por cliente con tope, o versión en lote), `SalesDraftService` (extraer confirmación y evento). Registrar en `DependencyInjection.cs`. Ajuste `salesOfflineMaxAgeHours` en `TenantSettingsDto`/`UpdateRequest` (admin.tenant).
- Contratos: `Contracts/SalesOfflineContracts.cs`. API: `SalesOfflineSyncController.cs`. Traducciones: `Localization/en/sales.json`. `web-app/openapi.json` + `schema.d.ts` regenerados. `scripts/smoke.sh` (pasos de §5.6).
### 5.3 App (Lotes 267-268) — archivos
- `src/offline/salesStore.ts` + tablas en `db.ts`/`db.web.ts`: `sales_client`, `sales_consignee`, `sales_product`, `sales_price`, `sales_stock` (con `tenant`, `gen`), `sales_meta` en `kv`; `sales_order_local` (`key, tenant, user, revision, state, payload, problems_json, server_public_id, number, server_updated_at, captured_at, updated_at`) y `sales_photo` (archivo local por `imagePublicId`).
- `src/offline/salesDownload.ts` (meta → clients → products → prices → stock por generación, con progreso; fotos aparte, D10), `src/offline/salesSync.ts` (motor: CHECK automático, SUBMIT con confirmación, coalescencia, temporizador cada 15 min en primer plano + `OfflineProvider`), `src/services/salesOfflineApi.ts`.
- `src/utils/offlineSalesRules.ts` (puro): máquina de estados, problema → acciones, aviso «N sin enviar», edad del catálogo, crédito estimado (resta los pedidos pendientes del mismo cliente), precio por cliente (general + excepción), total estimado con IVU, armado del pedido para el servidor y mezcla de resultados.
- `NewSalesOrder/index.tsx` + pasos: una fuente de datos (`SalesDataSource`: en línea = `salesApi.ts`, sin conexión = `salesStore.ts`) para que `ClientStep`, `ProductsStep`, `DeliveryStep` no cambien su forma; «Siguiente» guarda en SQLite; la firma se guarda como PNG local; «Guardar para enviar» en lugar de «Enviar pedido» cuando no hay señal o el vendedor trabaja en modo sin conexión.
- Pantallas: `app/(auth)/SalesPending/index.tsx` («Pendientes de enviar»), aviso en Inicio y en «Mis pedidos» (`(tabs)/index.tsx:94`, `SalesOrders/index.tsx`), hoja de resolución por motivo, bloqueo de cierre de sesión (`profile.tsx:63-81`, `reset.ts`). Textos en `src/lang` es/en.
### 5.4 Estados en el teléfono y motivos
Estados: `LOCAL_DRAFT` (borrador) → `PENDING` «Pendiente» → `SENDING` «Enviando» → `SENT` «Enviada · OV-#####» | `AWAITING_AUTH` «Esperando autorización» | `NEEDS_CONFIRM` «Falta confirmar» |
`NEEDS_ATTENTION` «Requiere atención» (con el motivo) | `DISCARDED`. Editar un pedido en atención sube la revisión y lo vuelve `PENDING`.
| Código (servidor) | Mensaje que se muestra | Acciones |
|---|---|---|
| `insufficient_stock` | el del servidor por línea (`InsufficientStockException`) | Cambiar cantidad · Quitar producto · Dejar en backorder · Reintentar |
| `credit_exceeded` | `CreditRules.Message` | Cambiar cantidades · Autorizar crédito (con `orders.credit_override`) · Reintentar |
| `overdue_blocked` | `ReceivableRules.OverdueMessage` | Pedir autorización (nota) · Autorizar y solicitar (con `orders.overdue_override`) · Reintentar |
| `price_changed` (nuevo) | «Cambió el precio de {n} producto(s) desde la descarga: el total pasa de {old} a {new}.» | Aceptar precios nuevos · Editar · Descartar |
| `product_unavailable` (nuevo) | «El producto {sku} ya no se vende (dado de baja o fuera de oferta).» | Quitar producto |
| `client_inactive` / `client_suspended` | «El cliente está inactivo; no se le puede vender.» / «El cliente está suspendido: no se le puede solicitar una orden.» | Descartar |
| `payment_not_allowed` | el 403 del Lote 260 tal cual | Cambiar forma de pago |
| `signature_required` | «Este cliente exige el nombre y la firma de quien autoriza el pedido.» | Firmar |
| `order_locked` | «La orden espera autorización por facturas vencidas: retire la solicitud para editarla o solicitarla.» | Ver en «Mis pedidos» |
| `edited_elsewhere` (nuevo) | «La orden {number} se modificó en la oficina; revise antes de enviar.» | Traer la versión del servidor · Descartar (D12) |
| `order_cancelled` (nuevo) | «La orden {number} se canceló en la oficina; este pedido ya no se puede enviar.» | Descartar |
| `key_conflict` (nuevo) | «Ese pedido pertenece a otro usuario.» | Descartar |
| `validation` | el mensaje del campo | Editar |
### 5.5 Mensajes nuevos con código HTTP (en `SalesOfflineRules`, traducidos en `en/sales.json`)
- 400 `orders`: «Mande entre 1 y 20 pedidos por sincronización.» · 400 `orders[i].clientOrderKey`: «Cada pedido necesita su clave y no se puede repetir en el mismo envío.» · 400 `orders[i].revision`: «La revisión del pedido debe ser 1 o mayor.» · 400 `orders[i].capturedAtUtc`: «La fecha en que se tomó el pedido no puede ser futura.» · 400 `mode`: «El modo debe ser CHECK o SUBMIT.»
- Con `SUBMIT`, los de siempre: 400 `authMethod` (`SalesDraftStepRules.SubmitAuthRequired`), 400 `password` «Escriba su contraseña para enviar el pedido.» / «Contraseña incorrecta.», 400 `mfaCode`, 403 `aal2_required`. Sin `sales.offline` o `sales.create`: 403 de la política; módulo apagado: 403 «El módulo 'SALES_ORDERS' no está habilitado para esta compañía.».
- En la app (es/en): «Tiene {{count}} pedidos sin enviar» / «Tiene 1 pedido sin enviar»; «Sincronizar»; «Sin conexión: el pedido se guardó en el teléfono y se enviará cuando haya señal.»; «Datos del {{date}} (hace {{hours}} h)»; «La descarga tiene más de {{hours}} horas: sincronice para tomar pedidos nuevos.»; «Para dar de alta un cliente necesita conexión.»; «Tiene pedidos sin enviar. Si cierra la sesión se perderán.».
### 5.6 Pruebas
- **xunit puras** `tests/Teikem.Tests/SalesOfflineRulesTests.cs`: lote, revisión (vieja/repetida/nueva), deriva de precio (sube/baja/igual), fecha de captura, edad, mapeo excepción → problema.
- **xunit con SQL real** `Lote266SalesOfflineSqlTests.cs` (`TEIKEM_TEST_SQLSERVER`): sección dos veces; permiso propagado a roles clonados; cartera por titular, apoyo, preferido y sin ruta; **precios descargados = `CatalogAsync` por cliente** (prueba dorada con lista del cliente, de cadena y oferta); CHECK crea borrador sin reserva ni aviso de correo; SUBMIT solicita, reserva y deja **un** aviso `OrderRequested`; repetir misma clave y revisión → misma orden, un solo aviso; dos envíos simultáneos (`Task.WhenAll`) → una orden; revisión nueva edita el borrador; faltante, crédito, vencido con `requestAuthorization` → solicitud PENDING sin correo al cliente y, al autorizar, REQUESTED con correo; precio cambiado; producto dado de baja; clave de otro usuario; otra compañía; contraseña mala cuenta para el bloqueo; SESSION en WINDOW; huella sin AAL2 → 403; evento de seguridad con `offline = true`. Más `MessageCoverage`, `FrozenSqlTests` (sin tocar), `IdempotencyOptOutTests` (sin cambio).
- **Humo** `scripts/smoke.sh` (API sin llave de Brevo): meta/clients/products/prices, CHECK, SUBMIT con contraseña, repetición sin duplicar.
- **App, lógica pura** (convención de `app-movil`: `node --experimental-strip-types`, no jest): `scripts/test-offline-sales.mjs` → `npm run test:offlinesales` dentro de `npm test`; `test:i18n` para la paridad es/en.
- **App, visual con API simulado** `scripts/visual-offline-sales.cjs` (patrón de `visual-submitauth.cjs`): descarga con progreso, pedido sin señal (el API simulado corta la red), aviso «Tiene 2 pedidos sin enviar», «Pendientes de enviar» con cada estado, hojas de faltante, vencido y precio, confirmación al sincronizar; 360 px, claro y oscuro, es y en; capturas en `docs/manual/frontend/img/l267-*`, `l268-*`, abiertas con Read.
### 5.7 Manual, FAQ y libreto
Capítulo nuevo `docs/manual/75-pedido-sin-conexion.md` y `docs/manual/en/75-…` (con `<!-- kemi:staff -->`); notas en `48-pedido-guiado.md` §6 y `18-ordenes-de-venta.md`; FAQ «Pedido sin
conexión (Lotes 266-268)» es/en con cada mensaje de §5.5; `README.md` es/en; `npm run check:parity` y `npm run help:index`; capítulo de pantallas en `docs/manual/frontend/`;
**Libreto 22** en `docs/pruebas/libreto-solutions-proceso-y-nuevo.md` (modo avión, tres pedidos, uno con faltante, uno con vencido, uno con precio cambiado; volver la señal;
confirmar; repetir el envío sin duplicar); `docs/lote266-decisiones.md`, `lote267-…`, `lote268-…`.

## 6. División en lotes (f)
- **266 — servidor y contrato**: §5.1, §5.2, pruebas xunit, humo, openapi, capítulo 75 (parte API) y FAQ. Cierra con CI verde. La app actual no cambia.
- **267 — app: descarga y pedido local**: tablas, descarga por generación con progreso y espacio, fotos (D10), fuente de datos sin conexión, asistente que guarda local, firma local, «Guardar para enviar» con huella local, aviso «Tiene N pedidos sin enviar», edad del catálogo, bloqueo de cierre de sesión. Los pedidos quedan `PENDING` (todavía no se suben).
- **268 — app: pendientes y conflictos**: motor `salesSync` (CHECK automático, SUBMIT confirmado), «Pendientes de enviar», hojas de resolución, pedidos sin enviar en «Mis pedidos», capítulo de pantallas, Libreto 22. Opcional: chip «Tomado sin conexión» en la web (con Playwright).

## 7. Riesgos
- **Dos lógicas de precio**: mitigado bajando precios ya resueltos y la prueba dorada; el teléfono nunca calcula ofertas.
- **Pedidos perdidos al cerrar sesión** (`reset.ts:13-17`, `AuthContext.tsx:199`) o al reinstalar: bloquear el cierre con pendientes; los pedidos van por `user` y `tenant` y sobreviven a un nuevo inicio de la misma persona.
- **Sesión vencida**: la de la app dura 30 días (`appsettings.json` `DriverApp:MaxSessionMinutes = 43200`); después hay que entrar otra vez y los pedidos esperan.
- **Datos sensibles en el teléfono** (cartera con crédito y vencido) sin cifrar en SQLite (D13).
- **Crédito contado dos veces**: dos pedidos sin señal al mismo cliente; el teléfono resta lo pendiente y el servidor evalúa en orden de captura.
- **Números OV consumidos** por borradores de CHECK que luego se descartan (ya pasa con los borradores del pedido guiado).
- **Tiempo del lote**: 20 pedidos × `RequestAsync` con reintentos; la app ya usa 120 s (`syncEngine.ts:97`).
- **Expo 56** (`app-movil/AGENTS.md`): leer la documentación de la versión; `expo-file-system` solo está como dependencia transitiva (hay que instalarlo directo); no hay tarea en segundo plano instalada (solo `expo-task-manager` para el rastreo): la sincronización corre en primer plano, al volver la señal y al abrir la app.
- **Correo**: CHECK nunca manda correo; el aviso interno de crédito (`SalesOrderService.Request.cs:104`) sale como hoy, una vez por orden y situación. Ninguna prueba usa Brevo.

## 8. Decisiones para Luis
- **DECISIÓN D1 — confirmación**: una confirmación al sincronizar por lote de pedidos (recomendada). *Alternativas*: una por pedido; o en un lote futuro, «huella sin conexión» con una llave del teléfono registrada en línea que firma el pedido al tomarlo (nuevo valor `OFFLINE_BIOMETRIC` en `SubmittedWithAuth`, tabla de llaves).
- **DECISIÓN D2 — subir como borrador sin confirmar (CHECK automático)**: así la oficina ve el pedido y el vendedor conoce los problemas antes de confirmar. *Alternativa*: nada sale del teléfono hasta la confirmación.
- **DECISIÓN D3 — permiso nuevo `sales.offline`** (Ventas, Oficina de ventas, Supervisor, Administrador). *Alternativa*: basta `sales.create`.
- **DECISIÓN D4 — antigüedad**: aviso a las 12 h y no se toman pedidos nuevos con una descarga de más de 72 h (ajustable por compañía). *Alternativas*: fijo en código; o solo avisar sin bloquear (el servidor vuelve a evaluar todo igual).
- **DECISIÓN D5 — precios que cambiaron**: si sube algún precio, «Requiere atención» con «Aceptar precios nuevos» (el cliente firmó otro total); si baja, se acepta con el precio nuevo y una nota. *Alternativas*: respetar el precio del día de captura (hasta N días); o una tolerancia en %.
- **DECISIÓN D6 — faltante**: «Requiere atención»; al tomar el pedido se puede escoger «Si falta, dejar en backorder». *Alternativa*: backorder automático siempre.
- **DECISIÓN D7 — crédito**: el teléfono avisa con el disponible estimado y deja tomar el pedido; el servidor decide. *Alternativa*: no dejar guardar si el estimado no alcanza.
- **DECISIÓN D8 — vencido conocido al tomar el pedido**: el pedido lleva «Pedir autorización al sincronizar» con su nota y el servidor crea la solicitud solo. *Alternativa*: siempre un toque manual después de sincronizar.
- **DECISIÓN D9 — cartera**: clientes de las rutas donde la persona es titular o apoyo vigente + los que la tienen de vendedor preferido; sin ruta, todos los activos (tope 3 000). *Alternativas*: todos los clientes siempre; o solo la cartera, sin respaldo.
- **DECISIÓN D10 — fotos**: solo las de ofertas por omisión; «Descargar fotos de todos los productos» solo con Wi-Fi, reducidas a 256 px en el teléfono. Estimado: ofertas ≈ 3 MB; todas ≈ 75 MB (3 000 × 25 KB). *Alternativas*: miniaturas hechas por el servidor (endpoint nuevo); o sin fotos.
- **DECISIÓN D11 — cliente nuevo sin conexión**: no en esta versión. *Alternativa*: prospecto local que se sube antes que su pedido.
- **DECISIÓN D12 — editado en la oficina**: si el borrador subido se cambió en la web, el teléfono no lo pisa (`edited_elsewhere`). *Alternativa*: gana la última versión del vendedor.
- **DECISIÓN D13 — cifrado**: tablas de ventas en SQLite cifrado (SQLCipher de `expo-sqlite`). *Alternativa*: confiar en el bloqueo de la app y el borrado al cerrar sesión.
- **DECISIÓN D14 — total sin conexión**: «Total estimado» (subtotal + IVU por producto y exención del cliente) y «El envío se calcula al enviar». *Alternativa*: copiar las reglas de envío al teléfono.
- **DECISIÓN D15 — descartar un pedido ya subido**: cancelar el borrador («Descartado por el vendedor desde la app») con `sales.create`, solo los propios tomados sin conexión. *Alternativa*: dejar el borrador para la oficina.
- **DECISIÓN D16 — espacio**: estimado de 3-8 MB sin fotos (500 clientes, 3 000 productos, hasta 60 000 precios especiales); `meta` devuelve los conteos y la app avisa antes de bajar las fotos. *Alternativa*: limitar los precios especiales a la cartera de la semana.

## Decisiones tomadas (Luis delegó: «tú eres el que va a hacer el trabajo»; revisables)
Se adoptan las recomendaciones D1–D16 del plan, con una excepción: **D13 (cifrado)** — en estas versiones no se agrega SQLCipher (dependencia nativa y riesgo de compilación); se protege con el bloqueo de la app, el borrado al cerrar sesión (bloqueado si hay pedidos pendientes) y se deja anotado como mejora futura. Orden de construcción: 266 (servidor y contrato) → 267 (app: descarga y pedido local) → 268 (app: pendientes, sincronización y conflictos). El correo de la orden (vendedor y cliente) sale cuando el servidor SOLICITA la orden o cuando se autoriza, nunca al guardarla en el teléfono.
