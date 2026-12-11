# Lote 269 — Fecha del documento en el recibo y en la orden de compra (diseño)

Pedido de Luis: «me senté hoy a registrar los recibos de ayer». El recibo y la orden de compra llevan una **fecha del documento** editable,
distinta del momento en que se captura. Rama: `master`. Este documento solo diseña; nada se ha construido.

## 1. Lo que hay hoy (archivo:línea)
| Pieza | Fechas | Notas |
|---|---|---|
| `PurchaseOrder` (`src/Teikem.Domain/Wms/Purchasing.cs:41-47`) | `OrderDate` DATE, `ExpectedDate` DATE?, `CreatedAtUtc` | Líneas sin fecha. |
| `Asn` / `AsnLine` (`Receiving.cs:28,52`) | `ExpectedDate`; `AsnLine.ExpiryDate` (vencimiento del lote) | |
| `ReceiptHeader` (`Receiving.cs:76-79`) | `ReceivedAtUtc` = **momento de la confirmación** (`ReceiptService.cs:1042`, `DateTime.UtcNow`), `CreatedAtUtc` | `ReceivedAtUtc == null` se usa como «abierto» (`ReceiptGroupService.cs:104,121,142`). Líneas sin fecha. |
| `ReceiptBatch` (tandas, `Receiving.cs:152`) | `ConfirmedAtUtc` = ahora (`ReceiptService.cs:1232`) | Las tandas asientan en el ledger antes del cierre; `ReceivedAtUtc` se pone hasta la confirmación final. |
| Ledger `InventoryTransaction` (`Stock.cs:55`; SQL `estructura.sql:1461`) | **Solo `CreatedAtUtc`** = `now` (`InventoryLedger.cs:188,249`) | No existe `EntryDate` en el ledger: «EntryDate» es la función local que fija la primera entrada del saldo (`InventoryLedger.cs:191-202`). Índice `IX_InvTxn_Product(ProductId, CreatedAtUtc)`. |
| `StockBalance.FirstReceivedAtUtc` (`Stock.cs:27`) | `now` al crearse o rellenarse desde 0; en una transferencia, la del origen (`InventoryLedger.cs:191-217`); al reconstruir, el `MIN(CreatedAtUtc)` (`:395-398`) | Clave FIFO `RotationRules.FifoKey` (`RotationRules.cs:146`). **FEFO usa `InventoryLot.ExpiryDate`** (`Product.cs:113`), así que la fecha de recepción no lo cambia. |
| Capa de costo (`ReceiptLine.UnitCost/CostSource`, `ReceiptService.cs:944-962`) | Sin fecha propia: ordenada por `h.ReceivedAtUtc` (`ValuationService.cs:31-41`) | Costo congelado al confirmar. |
| Contabilización de compras (`AccountingRunService.cs:43-69`) | Toma las líneas con `ReceivedAtUtc` en el periodo; `DocDate = clock.DayOf(ReceivedAtUtc)` | **No existe un «periodo cerrado».** Lo único que hay son corridas CMP con `PeriodStart/End` y estatus GENERATED/ACCEPTED/EXPORTED/CANCELLED (`update.sql:5818-5871`); una línea no entra en dos corridas vivas. Un recibo que se confirma con una fecha que ya cubre una corrida viva **no entra en esa corrida** y queda suelto hasta que alguien genere otra para esas fechas. |
| Otros lectores de `ReceivedAtUtc` | `ReceiptDataSource.cs:31,58,73` (DateField, etiqueta «Confirmado el»), `SalesAnalysisLineReader.cs:271`, Kárdex «documento» `InventoryReadService.cs:540` | Kárdex y fuente INVENTORY_TRANSACTION filtran por `CreatedAtUtc` (`InventoryReadService.cs:256`, `InventoryTransactionDataSource.cs:35,82`). La lista de recibos filtra por `CreatedAtUtc` en días **UTC**, no de la compañía (`ReceiptService.cs:114-124`). Se deja tal cual. |

**Dónde se edita `OrderDate` hoy:** API alta sí (`PurchaseOrderCreateRequest.OrderDate`, por omisión `_clock.Today` = hoy en la zona de la compañía, `PurchaseOrderService.cs:199`), **sin validar que no sea futura**; PATCH **no** (`ImmutableOnPatch`, `:63` → 400 «El campo orderDate de la orden de compra no se puede cambiar.»). Web: el alta (`PurchaseOrderListScreen.tsx:135,173,191`) y la edición (`PurchaseOrderDetailScreen.tsx:128,154,185,227`) solo tienen `expectedDate`; `orderDate` solo se muestra (`:410`, columna `List:342`). App de almacén: no crea ni edita órdenes (solo asigna y toma, `assignApi.ts:53`, `myTasksApi.ts:17`). `ExpectedDate` se edita en el alta y en el PATCH (≥ `OrderDate`, `:327-331`), pero **no se puede borrar** (null = sin cambio).
**Importación (verificado):** usa la fecha del archivo (`PurchaseOrderImportService.cs:395` plantilla, `:317` QuickBooks) y la pasa al alta (`:262`); si falta, `PrepareCreateAsync` pone hoy (`:199`) = fecha de importación. Hueco menor: un archivo **sin fecha y con fecha esperada pasada** sale READY en la vista previa (la comparación de `:238` exige las dos fechas) y falla al confirmar con 400 «La fecha esperada no puede ser anterior a la fecha de la orden.» (DOC ERROR). Se corrige comparando contra hoy en la vista previa.

## 2. Diseño — recibo
**Idea central:** `ReceivedAtUtc` pasa a ser la **fecha efectiva de recepción**, y el momento real de la captura se guarda en una columna nueva, `ConfirmedAtUtc`. Así los lectores (contabilización, capas y valuación, análisis, fuente RECEIPT, Kárdex documento) toman la fecha del documento **sin cambiar su código**.
- `ReceiptHeader.ReceivedDate DATE NULL`: la fecha que se eligió. NULL = «el día en que se confirme», que es lo de hoy: un recibo abierto varios días que nadie toca se sigue fechando el día en que se confirma. Se fija al crear (`ReceiptCreateRequest.ReceivedDate`), con el PATCH del encabezado (`ReceivedDate`/`ClearReceivedDate`) o al confirmar (`ReceiptConfirmRequest.ReceivedDate`). Al confirmar: `ReceivedDate ??= hoy`.
- `ReceiptHeader.ConfirmedAtUtc DATETIME2 NULL` = ahora (se respalda con `ReceivedAtUtc` en los recibos ya confirmados).
- `ReceivedAtUtc` = ahora si `ReceivedDate == hoy`; si es anterior, **23:59:59 hora de la compañía de ese día** (`ReceiptDateRules.EffectiveInstant`). Con eso `DayOf` da ese día, queda después de los movimientos reales de ese día y antes de todo lo de hoy (FIFO).
  DECISIÓN: fin del día. Alternativa: la hora real de la captura trasladada a ese día.
- **Validaciones** (puras, en `src/Teikem.Domain/Wms/ReceiptDateRules.cs`), en el orden en que se revisan:
  1. Futura → 400 `receivedDate` «La fecha de recepción no puede ser posterior a hoy ({hoy}).»
  2. Más de 365 días atrás (tope duro, aunque se tenga el permiso) → 400 «La fecha de recepción no puede ser de hace más de 365 días.»
  3. Anterior a `díaDeCaptura − Tenant.ReceiptBackdateDays` sin el permiso `warehouse.receive_backdate` → 422 «La compañía permite registrar recibos de hasta {N} días atrás (desde el {fecha}). Para una fecha anterior, pídaselo a quien tenga el permiso «Recibir con fecha anterior al límite».»
  4. Cae en una contabilización de compras viva: corrida CMP no CANCELLED con `PeriodStart ≤ fecha ≤ PeriodEnd`, y solo si el recibo no es una devolución y tiene al menos una línea de producto propio → 422 «La fecha {fecha} cae en la contabilización de compras {CMP-#####} ({desde} a {hasta}), que está {estatus}. Use una fecha posterior o cancele esa corrida.» Se revisa al fijar la fecha y **otra vez al confirmar, dentro de la transacción**. No aplica cuando la fecha es hoy (hoy se comporta igual que ahora).
     DECISIÓN: «cerrado» = corrida viva que cubre el día (también GENERATED). Alternativa: solo ACCEPTED/EXPORTED, o una fecha nueva `Tenant.PurchasesClosedThrough` («compras cerradas hasta»).
  5. Recibo confirmado → 422, el que ya existe (`LockOpenAsync`). Recibo con tandas confirmadas y fecha distinta a la que ya tiene → 422 «El recibo ya tiene tandas confirmadas: la fecha de recepción ya no se puede cambiar.»
- **Ledger:** `InventoryTransaction.EffectiveAtUtc DATETIME2 NULL` (NULL = `CreatedAtUtc`). `InventoryPosting` suma `EffectiveAtUtc` al final, con valor por omisión; las tandas y la confirmación pasan el instante efectivo cuando la fecha es anterior a hoy. `CreatedAtUtc` y `CreatedBy` siguen siendo el momento y la persona **reales**. Kárdex: «Fecha» = `EffectiveAtUtc ?? CreatedAtUtc` y columna nueva «Registrado»; el filtro de fechas se reescribe sargable `(Eff IS NULL AND Created en rango) OR (Eff en rango)` en un helper de `InventoryQueries`. Lo mismo en la fuente INVENTORY_TRANSACTION: campo «EffectiveAtUtc», que pasa a ser su `DateField`.
  DECISIÓN: Kárdex y fuente filtran por la fecha efectiva. Alternativa: seguir con la de captura y agregar el filtro efectivo aparte.
- **FIFO:** `EntryDate` (`InventoryLedger.cs:201`): `carried ?? MIN(posting.EffectiveAtUtc) ?? now`, con la misma regla de hoy (solo al crear el saldo o rellenarlo desde 0). `RebuildBalanceAsync:398` usa `EffectiveAtUtc ?? CreatedAtUtc`.
  DECISIÓN: no bajar la fecha de un saldo que ya tiene existencia. Alternativa: `FirstReceivedAtUtc = MIN(actual, efectiva)`.
- **Costo:** sin cambios de código. La capa queda ordenada por la fecha efectiva; el costo de las salidas ya congeladas no se recalcula, y la valuación por capas se recalcula sola en la siguiente lectura.
- **Auditoría:** `ReceiptHeader` ya es `[AuditEntity]`, así que el cambio de `ReceivedDate` deja en el AuditLog quién y cuándo. Al confirmar con una fecha anterior se agrega al historial de estatus el comentario del sistema «Fecha de recepción {fecha}; registrado el {hoy}», además del comentario del usuario.
- **Recepción maestra (grupo):** `ReceiptGroupConfirmRequest.ReceivedDate` se aplica a todos los recibos del grupo.

## 3. Diseño — orden de compra
- Alta manual (`CreateAsync`): `OrderDate` por omisión hoy. Si es futura → 400 `orderDate` «La fecha de la orden no puede ser posterior a hoy.» Sin límite hacia atrás (no toca inventario ni contabilidad).
  DECISIÓN: no permitir futuras. Alternativa: permitirlas.
- PATCH: `PurchaseOrderPatchRequest` suma al final `OrderDate` y `ClearExpectedDate`, y `orderDate` sale de `ImmutableOnPatch`. Con la misma capacidad EDIT_PURCHASE_ORDER (DRAFT por omisión), se valida `Expected ≥ Order` con los valores resultantes. `ImportKey` y las marcas de QuickBooks no cambian.
  DECISIÓN: se permite aunque la orden esté marcada «en QuickBooks». Alternativa: 409 si `QuickBooksAt != null`.
- Importación: **sin cambios** (las validaciones nuevas solo van en `CreateAsync`, no en `CreateImportedAsync`), más la corrección de la vista previa de la §1.

## 4. Lo que ya existe y la app sin conexión
- **No se reescribe historia:** no se tocan movimientos, saldos, lotes ni capas ya creados. Los recibos viejos se quedan con `ReceivedDate` NULL (el DTO muestra `DayOf(ReceivedAtUtc)`) y `ConfirmedAtUtc` = `ReceivedAtUtc` (respaldo en SQL, sin conversión de zona).
- **Conciliación:** `InventoryReconciler` suma cantidades por clave, sin fechas, así que no cambia: después de un recibo con fecha anterior el descuadre sigue en 0 (prueba).
- **App de almacén:** `buildReceiptBody`/`buildReceiptPartBody` (`receiveLogic.ts:352,399`) **siempre** mandan `receivedDate` (la fecha que se eligió o la local de la captura, `todayIso()`) y `capturedAtUtc` (el `created_at_utc` de la fila de la cola, `outbox.ts`). Lo capturado sin señal ayer y subido hoy queda con fecha de ayer. El servidor mide el límite desde `DayOf(clamp(capturedAtUtc, ahora−7 días, ahora))`; el periodo contable no se puede saltar. Un rechazo deja la fila «fallida» con el mensaje exacto (como hoy). Una app vieja, que no manda nada, sigue con «hoy».
  DECISIÓN: 7 días de tolerancia sin señal. Alternativa: medir siempre desde hoy.

## 5. Piezas
- **SQL** — sección nueva al final de `Diseño/logistica-db-update.sql`, «2026-12-10 (Lote 269) — Fecha del documento en recibo y orden de compra», que solo agrega y es idempotente:
  - `COL_LENGTH` → `ReceiptHeader.ReceivedDate DATE NULL`, `ReceiptHeader.ConfirmedAtUtc DATETIME2 NULL` + `UPDATE … SET ConfirmedAtUtc = ReceivedAtUtc WHERE ReceivedAtUtc IS NOT NULL AND ConfirmedAtUtc IS NULL`.
  - `InventoryTransaction.EffectiveAtUtc DATETIME2 NULL` + índice filtrado `IX_InvTxn_Effective(ProductId, EffectiveAtUtc) WHERE EffectiveAtUtc IS NOT NULL`.
  - `Tenant.ReceiptBackdateDays INT NOT NULL DF 7` + `CK_Tenant_ReceiptBackdateDays (0..365)`.
  - Permiso `warehouse.receive_backdate` (WAREHOUSE, «Recibir con fecha anterior al límite» / «Receive with a date before the limit») con `IF NOT EXISTS`; propagación una sola vez (marca `L269_RECEIVE_BACKDATE_PERM`) a las plantillas y a los roles **ya clonados** que tengan `warehouse.manage`, más `TenantAdmin`. Solo agrega.
  - Sin estatus nuevos. Estructura y seed no se tocan.
- **Dominio/EF:** propiedades en `Receiving.cs`, `Stock.cs` y `Tenant.cs`; mapeo en `WmsDocumentConfigurations.cs`, `InventoryConfigurations.cs` y `TenancyConfigurations.cs`; `PermissionCatalog` (constante, `All` y plantillas); `ReceiptDateRules.cs`; `PurchaseOrderRules.OrderDateInFuture`. Mensajes en inglés en `src/Teikem.Infrastructure/Localization/en/fecha-del-documento.json`.
- **Servicio:** `ReceiptService` (inyectar `ITenantClock?`; `CreateCoreAsync`, `UpdateHeaderAsync`, `ConfirmCoreAsync:1042`, `ConfirmBatchCoreAsync`, `ReceivePartAsync`; `EnsureReceivedDateAsync`). `InventoryLedger`, `WmsSeams.InventoryPosting`, `InventoryReadService` (Kárdex), `ReceiptDataSource` (etiquetas «Recibido el» y nuevo «Registrado el» = `ConfirmedAtUtc`), `InventoryTransactionDataSource`, `TenantService` + `TenantContracts` (`ReceiptBackdateDays`), `DeviceService`/`DeviceContracts` (`ReceiptBackdateDays` y `CanBackdate` en el alta y el latido del aparato), `PurchaseOrderService`, `PurchaseOrderImportService:238`.
- **Contratos** (campos al final, con valor por omisión): `ReceiptCreateRequest`, `ReceiptHeaderUpdateRequest`, `ReceiptConfirmRequest`, `ReceiptPartRequest` (`ReceivedDate`, `CapturedAtUtc`), `ReceiptGroupConfirmRequest`; `ReceiptListItemDto` (`ReceivedDate`, `ConfirmedAtUtc`, `IsBackdated`); `KardexRowDto` (`EffectiveAtUtc`).
- **Endpoints:** no hay rutas nuevas. `POST/PATCH /api/v1/receipts`, `/confirm`, `/confirm-batch`, `/part`, `/groups/{id}/confirm` siguen con `warehouse.receive` + `WMS_LOT_SERIAL`; el permiso nuevo lo revisa el servicio (`PermissionService.HasAsync`, sin escribir PERMISSION_DENIED dentro de la transacción, como en `ReceiptService.cs:228-234`). `PATCH /api/v1/purchase-orders/{id}` sigue con `purchasing.manage` + `PURCHASING`. Se regenera `web-app/openapi.json` y el esquema de app-almacen.
- **Web** (`web-app/src/features/warehouse`): campo «Fecha de recepción» en `ReceiptHeaderModal` y en la confirmación (`ReceiptDetailPanel`); los límites salen de `tenantToday()` (`kernel/api/tenantZone.ts:74`), `ReceiptBackdateDays` y `<Can perm="warehouse.receive_backdate">`. Ficha: «Fecha de recepción», «Registrado el» y una marca «Con fecha anterior»; columna en la lista (con `exportRows`). Orden de compra: `orderDate` en el alta (`PurchaseOrderListScreen`) y en la edición (`PurchaseOrderDetailScreen`), más «Quitar fecha esperada». Ajustes → Operación → Almacén: «Días hacia atrás para registrar recibos». Textos con `t()` en es/en, tema claro y oscuro, 360 px.
- **app-almacen:** en `src/app/receive.tsx` (`:462-479`), fila «Fecha de recepción: Hoy» con un selector [hoy−N (o sin límite con el permiso), hoy]; el recibo en curso guarda `receivedDate`; `receiveLogic.ts` arma los cuerpos; `kernel/auth/session.ts`/`deviceAuth.ts` guardan `receiptBackdateDays` y `canBackdate`; i18n es/en; solo tema claro.

## 6. Pruebas y smoke
- **Unitarias:**
  - `tests/Teikem.Tests/ReceiptDateRulesTests.cs`: futura, tope de 365, límite con y sin permiso, recorte de `capturedAtUtc`, instante 23:59:59 en America/Puerto_Rico, hoy → `ReceivedAtUtc` = ahora.
  - `PurchaseOrderDateTests.cs` (InMemory): alta con fecha pasada; futura 400; PATCH de `orderDate` en DRAFT; fuera de DRAFT 422; esperada menor que la nueva fecha 400; importación con fecha la conserva; sin fecha usa hoy; vista previa sin fecha y con esperada pasada sale con aviso.
  - `ReceiptDataSource` (etiquetas). `FrozenSqlTests` y `WmsWriteConfinementTests` siguen verdes.
- **SQL real:** `tests/Teikem.Tests/Lote269ReceiptDateSqlTests.cs` con `RealOrdersFixture`, patrón de `Lote262ReceiptLotsSqlTests`:
  - (a) la sección corre dos veces sin cambiar nada.
  - (b) recibo contra orden de compra con fecha de ayer: `ReceivedAtUtc` = ayer 23:59:59 local, `ConfirmedAtUtc` ≈ ahora, movimiento RECEIPT con `EffectiveAtUtc` = ayer y `CreatedAtUtc` = hoy, `FirstReceivedAtUtc` = ayer, `UnitCost` congelado y la capa antes que la de un recibo confirmado hoy más temprano.
  - (c) vista previa CMP de ayer incluye la línea con `DocDate` = ayer y la de hoy no.
  - (d) Kárdex filtrado por ayer la trae.
  - (e) corrida CMP ACCEPTED que cubre ayer → 422 con el mensaje exacto; cancelada → pasa.
  - (f) más allá de N días sin permiso 422, con permiso pasa.
  - (g) `/receipts/part` repetido con el mismo `ClientKey` y fecha: no suma dos veces.
  - (h) `InventoryReconciler` devuelve 0 descuadres.
  - (i) los roles clonados que tienen `warehouse.manage` reciben el permiso.
- **Frontend:**
  - vitest de los límites de fecha y de los cuerpos (web y app; `receiveLogic.test.ts`).
  - Paridad i18n.
  - `npm run check` y Playwright (recibo con fecha de ayer y orden con fecha editada), **abriendo y midiendo las capturas**.
  - API de pruebas `scripts/api-para-pruebas.ps1`, **sin la llave de Brevo** y con `Auth__Onboarding__Enabled=false`.
- **Smoke** (API sin correo):
  1. Crear una orden con `orderDate` = ayer → 201 y la ficha muestra ayer; con `orderDate` = mañana → 400.
  2. PATCH `orderDate` en DRAFT → 200.
  3. Recibo contra la orden con `receivedDate` = ayer y `confirm:true` → 201: Kárdex del día de ayer y conciliación en 0.
  4. Generar y aceptar CMP de ayer; otro recibo con `receivedDate` = ayer → 422.
  5. `receivedDate` = hoy−(N+1) con un usuario sin el permiso → 422.

## 7. Manual, FAQ y libreto
- Capítulo `docs/manual/76-fecha-del-documento-recibo-y-orden-de-compra.md` y su versión en `docs/manual/en/76-…` (qué hace, permisos y módulo, reglas, mensajes con su HTTP, efectos en ledger, FIFO, costo y contabilización, sin conexión, casos frecuentes). Se marca `<!-- kemi:staff -->` porque el cliente no ve recibos.
- Ajustes en el 06 (Recibo y Compras), el 09 (app de almacén) y el 71.
- FAQ «Lote 269» en es/en, con cada mensaje y qué hacer. README es/en. `npm run help:index`.
- **Libreto 26** en `docs/pruebas/libreto-solutions-proceso-y-nuevo.md`, más el paso de la pistola en `libreto-almacen-depot.md`.
- Cierre: `docs/lote269-decisiones.md` y el capítulo de pantallas en `docs/manual/frontend/`.

## 8. Riesgos y decisiones para Luis
1. Cambia el **significado de `ReceivedAtUtc`** (de «cuándo se confirmó» a «fecha efectiva»): una vista guardada que lo lea como hora de captura verá la fecha del documento. Se mitiga con la etiqueta «Recibido el» y el campo nuevo «Registrado el».
   DECISIÓN: Alternativa: dejar `ReceivedAtUtc` como está y cambiar cada lector a `ReceivedDate`. Son unos 7 lugares, con más riesgo de que se escape uno.
2. **Permiso nuevo** `warehouse.receive_backdate`.
   DECISIÓN: Alternativa: sin permiso, con un límite N igual para todos.
3. **N por omisión = 7 días** para todas las compañías existentes.
   DECISIÓN: Alternativa: 0 (solo hoy) hasta que cada compañía lo encienda.
4. **Tandas:** la fecha queda fija desde la primera tanda, y todo el recibo (tandas y cierre) se fecha con ella.
   DECISIÓN: Alternativa: una fecha por tanda (`ReceiptBatch.ReceivedDate`), con la contabilización por tanda.
5. La valuación **FIFO por capas cambia hacia atrás** cuando entra una capa con fecha anterior (las salidas ya congeladas no cambian). Es lo correcto para «llegó ayer», pero el reporte de valuación de hoy puede diferir del de ayer.
6. Un aparato con la **fecha mal puesta** puede mandar fechas futuras (400, fila fallida) o pasadas; la tolerancia de 7 días sin señal está acotada.
7. Una corrida CMP **ya EXPORTED** con un recibo fechado antes de ella queda protegida por la regla 4. Un recibo de **hoy** sigue sin revisarse, como ahora.

## Decisiones tomadas (Luis delegó; revisables)
Se adoptan las recomendaciones de la §8 para las decisiones 1 a 9 y 11: (1) `ReceivedAtUtc` pasa a ser la fecha efectiva y el momento real va a `ConfirmedAtUtc`; (2) permiso `warehouse.receive_backdate` para pasar el límite; (3) N = 7 días por omisión (`Tenant.ReceiptBackdateDays`); (4) «cerrado» = cualquier corrida CMP viva; (5) instante efectivo 23:59:59 de la compañía de ese día; (6) una sola fecha por recibo, fija desde la primera tanda; (7) si el saldo ya tiene existencia no se baja `FirstReceivedAtUtc`; (8) Kárdex por fecha efectiva; (9) la orden de compra no admite fechas futuras; (11) 7 días de tolerancia sin señal. Decisión 10: editar la fecha de una orden de compra ya marcada «en QuickBooks» responde 409 con mensaje claro. Se arregla además el hueco de la importación (archivo sin fecha de orden y con fecha esperada pasada: la vista previa debe avisarlo igual que la confirmación).
