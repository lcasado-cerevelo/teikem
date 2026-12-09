# Lote 262 — Recibo: lotes con vencimiento obligatorio y recibo repartido (servidor): qué se construyó y decisiones a revisar

Fecha: 2026-12-09. Diseño aprobado: `docs/lote262-diseno.md`. Pedido de Luis: (1) un producto por lote **no se recibe** sin número de lote **ni** vencimiento (se bloquea); (2) en el recibo contra orden de compra o aviso, el mismo producto se puede recibir en **varias posiciones y varios lotes**; (3) probarlo con el almacén de Solutions (simulación fuera de Git). Este documento cubre **solo la parte de servidor** (API, base, pruebas, humo, manual); la web (`web-app`) y la app de almacén (`app-almacen`) las hacen otros agentes sobre este contrato.

## Mapa de lo construido

| Capa | Qué | Dónde |
|---|---|---|
| Base de datos | Sección **2026-12-09 — Lote 262** al final de `Diseño/logistica-db-update.sql` (idempotente; los dos SQL congelados no se tocaron): índice filtrado `IX_ReceiptLine_AsnLine ON dbo.ReceiptLine(AsnLineId) INCLUDE (ReceivedQty, PostedQty) WHERE AsnLineId IS NOT NULL` con `IF NOT EXISTS (sys.indexes)`. Sin columnas, permisos ni datos nuevos | `Diseño/logistica-db-update.sql`, `Persistence/Configurations/WmsDocumentConfigurations.cs` (`HasIndex(...).HasFilter(...).IncludeProperties(...)`) |
| Dominio | `ReceiptRules`: `LotExpiryRequired(sku)`, `LotWithoutExpiry(sku, lot)`, `AsnLotExpiryRequired`, `ExpiryWarningDays` (30), `ExpiryRequired(tracking, isReturn, lotIsNew)`, `ExpiresSoon`, `FillsMissingExpiry`; `ValidateCapture(..., lotHasExpiry)` y `ValidateTracking(..., lotHasExpiry, lotNumber)` (parámetros opcionales al final). **`ReceiptSplitRules`** nuevo: `DistributeExpected` (3 pasos), `ValidatePartCount`, `MaxParts` = 20, `SplitPartsRequired`, `SplitTooManyParts`, `SplitSerialNotAllowed(sku)`. Se retiró **H11** (`ReceivingModeRules.SameProductOtherTarget`) | `Domain/Wms/ReceiptRules.cs`, `ReceiptSplitRules.cs`, `ReceivingModeRules.cs` |
| Infraestructura | `InventoryQueries.EnsureLotDetailedAsync` (devuelve `EnsuredLot(LotId, Created, ExpiryDate)`) y `EnsureLotAsync(..., fillMissingExpiry)`: con `fillMissingExpiry` (solo el recibo, vía `ReceivingSupport.EnsureReceiptLotAsync`) un lote existente **sin** vencimiento toma el capturado; otra fecha distinta sigue en 409 (D34). `ReceiptService`: `CaptureLotAsync` (vencimiento obligatorio al capturar; en `RETURN` solo si el lote nace), `RebalanceDocumentLinesAsync` (lo esperado de cada línea del documento entre sus hermanas) llamado en UpdateLine, AddLine, RemoveLine, AddPartLines, alta (después de `ApplyRequestLinesToAsn`), Split y al inicio de Confirm/ConfirmBatch; **líneas hermanas** en `ApplyRequestLinesToAsnAsync`, `AddPartLinesAsync` y `AddLineAsync` (`DocumentLineFor`: la línea del documento del mismo producto con más pendiente); **`SplitLineAsync`**; `RemoveLineAsync` deja quitar una hermana; `ConfirmCore`/`ConfirmBatchCore` exigen el vencimiento (`LotExpiryOf`). `LinesAsync` arma `DocumentExpectedQty` y `SplitCount`. `AsnService`: línea con lote y sin vencimiento → 400. `SyncService`: `SyncAsnLineDto.ExpiryDate` | `Wms/InventoryQueries.cs`, `Services/ReceiptService.cs`, `Services/AsnService.cs` (incluye `ReceivingSupport`), `Services/SyncService.cs` |
| Contrato (API) | `POST /api/v1/receipts/{publicId}/lines/{lineId}/split` (`warehouse.receive`, módulo `WMS_LOTSERIAL` del controlador) con `ReceiptLineSplitRequest { parts: ReceiptLineSplitPart[] { receivedQty, lot?, targetBinId?, targetBinCode?, stagingBinId? }, rowVersion? }` → `ReceiptDetailDto`. `ReceiptLineDto` + `documentExpectedQty` (decimal?, al final) y `splitCount` (int, 1 por omisión). `SyncAsnLineDto` + `expiryDate`. Todo retrocompatible (campos nuevos al final de las firmas; sin permiso nuevo) | `Contracts/ReceivingContracts.cs`, `Api/Controllers/ReceiptsController.cs`, `web-app/openapi.json` |
| Mensajes en inglés | `Localization/en/recibo-lotes.json` con los 6 mensajes nuevos; se quitó la traducción de H11 de `wms-b.json` | `src/Teikem.Infrastructure/Localization/en/` |
| Pruebas | Puras: `ReceiptRulesTests` (mensajes, captura, confirmación, devoluciones, aviso de 30 días, completar fecha), `ReceiptSplitRulesTests` (reparto exacto, faltante, sobrante, lo asentado primero, suma = esperado). Servicio (InMemory): `ReceiptLotsAndSplitTests` (PO de 100 = 60 lote A + 40 lote B → RECEIVED sin diferencia, PO recibe 100, dos RECEIPT con su lote y sin ajuste; reparto paso a paso por lote y posición, quitar hermana sí / única 409, volver a repartir, tareas de acomodo por lote; directo sin documento en dos posiciones; parte del aparato con otro lote = hermana; partes 400, rowVersion 409, tandas 409, cruce 409, confirmado 422; serie 400; sin vencimiento 400 al capturar (alta, línea, edición, parte) y al confirmar y en la tanda; lote viejo completado y otra fecha 409; devoluciones; aviso con lote sin vencimiento 400 y lote completado al abrir el recibo). Actualizadas: `ReceivingModeRulesTests` (H11), `ReceiptDirectModeTests` (dos destinos = dos hermanas), `ReceiptServiceTests` y `ReceiptLifecycleTests` (agregar un producto del documento = hermana que se puede quitar; lotes con vencimiento), `CrossDockServiceTests` (lote con vencimiento), `WmsContractsTests` (firmas), `WmsControllerSecurityTests` (mapa de permisos: 197 acciones). SQL real: `Lote262ReceiptLotsSqlTests` (sección dos veces + índice filtrado con sus columnas incluidas; aviso de cliente en dos lotes sin diferencia y lote viejo completado bajo el candado real; reparto por lote y posición en directo, 400 sin vencimiento sin efecto, FEFO al recolectar la venta = lote A, despacho y empaque conservan el `LotId`) | `tests/Teikem.Tests/` |
| Humo | `scripts/smoke-recibo-lotes.sh` (sin correo, X-Lang: es), agregado a `.github/workflows/ci.yml` después del de la confirmación del pedido | `scripts/`, `.github/workflows/ci.yml` |
| Documentación | Capítulo **71** nuevo (es y en), capítulo 06 (es y en: fila «Cantidad de la línea», fila de H11, aviso con lote, línea con lote), capítulo 09 (es y en: el paso 2, el párrafo de H11, la fila del mensaje local), FAQ «Lote 262» (es y en) y las tres respuestas viejas de H11, README (es y en), índices de Kemi regenerados (`npm run help:index`), este documento | `docs/manual/`, `docs/manual/en/`, `web-app/src/features/notifications/helpIndex*.json` |

## Cómo funciona (resumen)

- **Vencimiento al capturar** (alta del recibo, agregar línea, editar la línea, parte del reparto, parte del aparato): si el producto es **LOT** y el lote (el capturado o el ya guardado) no tiene vencimiento → 400 `El producto {sku} se controla por lote: indique la fecha de vencimiento del lote.` en la clave del lote (`lines[i].lot`, `line.lot`, `lot`, `parts[i].lot`). Una línea LOT sin lote todavía se guarda (para ir contando).
- **Vencimiento al confirmar** y en la **tanda**: línea LOT que recibe algo nuevo (`ReceivedQty > PostedQty`) sin lote → `…indique el lote.` (de siempre); con lote sin vencimiento → `El lote {lote} de {sku} no tiene fecha de vencimiento; indíquela para poder recibirlo.` en `lines[i]`. Lo asentado en tandas anteriores no se revisa.
- **Devoluciones** (`RETURN`): al capturar solo se exige si el lote **nace** en esa captura; al confirmar no se revisa (decisión 2).
- **Completar la fecha**: `EnsureLotDetailedAsync(fillMissingExpiry: true)` toma la fila tracked del lote y le pone el vencimiento (lo audita el interceptor: `InventoryLot` es `[AuditEntity(PRODUCT)]`). Volver a mandar **el mismo** lote en una línea con tandas ya no es 409 (antes cualquier `lot` con tandas lo era): solo cambiar a otro lote lo es.
- **Hermanas**: líneas del recibo con el mismo `AsnLineId`. `DistributeExpected(E, [(recibido, asentado)])`: (1) cada una toma lo asentado; (2) se llena hasta lo recibido en orden; (3) el sobrante de lo esperado (faltante) a la última. Suma = E; si lo recibido no pasa de E ninguna queda con sobrante (así el estatus DISCREPANCY y RECEIVED_VARIANCE solo salen con sobrante real). La PO ya sumaba por línea de PO (`GroupBy`), así que 60 + 40 aplica 100.
- **Dónde nacen**: el mismo producto del documento con **otro lote u otro destino** en `ApplyRequestLinesToAsnAsync` (alta atómica del aparato) y `AddPartLinesAsync` (partes); y **todo** `AddLineAsync` de un producto que está en el documento. Un producto fuera del documento sigue como **extra** (sin `AsnLineId`, ajuste de entrada, no cuenta contra la PO).
- **Split**: transacción con `LockOpenAsync` (422) + `EnsureRowVersion` (409); 2..20 partes (400 `parts`); cada parte por `BuildLineAsync` (claves `parts[i].…`; lo que no indica lo hereda de la línea: lote, destino, recepción); serie 400; cruce 409 `LineHasCrossDock`; tandas: parte 0 ≥ asentado y mismo lote o 409 `LineHasBatches`; > 200 líneas 400; daño en la parte 0. Sin documento, lo esperado capturado a mano se reparte una vez con la misma regla.
- **Sin estatus nuevos**: todo cambio de estatus sigue por `StatusService` (`SyncOpenStatusAsync`).

## Antes de desplegar en Depot (o cualquier compañía con datos) — consulta de diagnóstico

Correr en la base de producción (solo lectura) **antes** de publicar. Dice qué se va a encontrar el almacén al día siguiente:

```sql
-- Lote 262 — diagnóstico previo (solo lectura). Productos por lote (TrackingType = LOT).
DECLARE @lot INT = (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = N'TrackingType' AND InternalCode = N'LOT');

-- 1) Lotes SIN vencimiento con existencia: se siguen vendiendo igual (FEFO los deja al final), pero la próxima vez que llegue ese lote el recibo pedirá la fecha.
SELECT t.Name AS Compania, p.Sku, l.LotNumber, SUM(b.QtyOnHand) AS Existencia
FROM dbo.InventoryLot l
JOIN dbo.Product p ON p.ProductId = l.ProductId AND p.TrackingTypeLookupId = @lot
JOIN dbo.Tenant t ON t.TenantId = p.TenantId
JOIN dbo.StockBalance b ON b.LotId = l.LotId AND b.QtyOnHand <> 0
WHERE l.ExpiryDate IS NULL
GROUP BY t.Name, p.Sku, l.LotNumber
ORDER BY t.Name, p.Sku, l.LotNumber;

-- 2) Recibos ABIERTOS con líneas por lote que ya no se podrán confirmar así (sin lote, o con un lote sin vencimiento, y con algo por asentar).
SELECT t.Name AS Compania, r.Number AS Recibo, s.InternalCode AS Estatus, p.Sku, l.LotNumber, rl.ReceivedQty, rl.PostedQty,
       CASE WHEN rl.LotId IS NULL THEN 'SIN LOTE' ELSE 'LOTE SIN VENCIMIENTO' END AS Falta
FROM dbo.ReceiptLine rl
JOIN dbo.ReceiptHeader r ON r.ReceiptHeaderId = rl.ReceiptHeaderId AND r.IsActive = 1
JOIN dbo.StatusCode s ON s.StatusCodeId = r.StatusCodeId AND s.Entity = N'ReceiptStatus' AND s.InternalCode IN (N'EXPECTED', N'RECEIVING', N'DISCREPANCY')
JOIN dbo.Product p ON p.ProductId = rl.ProductId AND p.TrackingTypeLookupId = @lot
JOIN dbo.Tenant t ON t.TenantId = r.TenantId
LEFT JOIN dbo.InventoryLot l ON l.LotId = rl.LotId
WHERE rl.ReceivedQty > rl.PostedQty AND (rl.LotId IS NULL OR l.ExpiryDate IS NULL)
ORDER BY t.Name, r.Number;

-- 3) Avisos de llegada ESPERADOS con lote y sin vencimiento: se reciben igual, pero el recibo pedirá la fecha al confirmar.
SELECT t.Name AS Compania, a.Number AS Aviso, p.Sku, al.LotNumber, al.ExpectedQty
FROM dbo.AsnLine al
JOIN dbo.Asn a ON a.AsnId = al.AsnId AND a.IsActive = 1
JOIN dbo.StatusCode s ON s.StatusCodeId = a.StatusCodeId AND s.Entity = N'AsnStatus' AND s.InternalCode = N'EXPECTED'
JOIN dbo.Product p ON p.ProductId = al.ProductId
JOIN dbo.Tenant t ON t.TenantId = a.TenantId
WHERE al.LotNumber IS NOT NULL AND al.ExpiryDate IS NULL
ORDER BY t.Name, a.Number;
```

Qué hacer con lo que salga: (1) nada urgente (si se quiere, completar las fechas con un recibo o pedirlas al cliente); (2) confirmar esos recibos **antes** de publicar, o avisar al almacén que al confirmarlos tendrán que escribir el vencimiento (la línea con tandas admite el **mismo** lote con su fecha); (3) avisar a los clientes o completar la fecha al recibir.

## Publicación: la app de almacén va junto con el servidor

**La app de almacén (`app-almacen`) se publica en el mismo despliegue que este servidor** (decisión 10). Una app vieja: (a) deja capturar un lote sin vencimiento y el envío se rechaza **en la cola** con el 400 (y un envío rechazado en la cola ya no se edita: hay que recapturar); (b) sigue frenando localmente el mismo producto con dos destinos (`findTargetConflict`, «No se puede enviar así»), aunque el servidor ya lo admite. La web también debe ir en el mismo despliegue (el modal de reparto usa `POST …/split` y el vencimiento obligatorio). El servidor nuevo con una web vieja funciona, pero la web vieja no marca el vencimiento como obligatorio y el usuario verá el 400.

## Cómo se probó

(Resultados reales en este contenedor: SQL Server 2022 local, .NET 8.0.428.)

- `dotnet build Teikem.sln`: 0 errores.
- Pruebas del lote y de recepción (filtro `Receipt|Asn|CrossDock|SalesReturn|Receiving|WmsContracts|CostLayer|Valuation|PurchaseOrder|Damage|Sync`) en InMemory: verdes; `Lote262*` y `FrozenSql*` con `TEIKEM_TEST_SQLSERVER`: verdes.
- Suite completa y humo: ver «Resultados» al final.

## Lo que NO se probó

- La web y la app de almacén (no se tocaron; las hacen otros agentes). Tampoco Playwright.
- La simulación de Solutions (`simulacion-local/2-simulacion/07-lotes-y-vencimientos.sql`), fuera de Git, no es parte de esta pieza.
- Correo: ninguno (por regla, nunca Brevo).

## Decisiones a revisar (Luis)

1. **`AddLine` de un producto que ya está en el documento siempre crea una hermana**, aunque traiga el mismo lote y el mismo destino (antes era una línea extra que no contaba contra la orden). Así lo de más cuenta contra la orden de compra (sobre-recibo visible en la PO, como cuando el aparato escanea de más). Si se prefiere que «Agregar línea» siga siendo extra cuando no cambia lote ni destino, es un ajuste de una línea en `AddLineAsync`.
2. **Un producto que aparece en varias líneas del documento**: la hermana se une a la línea con **más pendiente** (empate → la primera). El reparto de lo esperado es por línea del documento, no entre líneas del documento.
3. **Lo que una parte del reparto no indica lo hereda de la línea** (lote, destino, posición de recepción). Así «repartir por posición» no obliga a repetir el lote y «repartir por lote» no obliga a repetir el destino. No hay forma de dejar una parte **sin** destino si la línea lo tenía (se quita después en la línea).
4. **El 409 de cruce de plataforma al repartir reutiliza el mensaje de siempre** (`…cancélelas antes de eliminarla.`), como pidió el diseño; dice «eliminarla» aunque la acción sea repartir. Si se quiere un texto propio, es un mensaje nuevo (con su inglés).
5. **Línea con tandas y lote sin vencimiento**: se relajó el 409 del Lote 174 para admitir el **mismo** lote (completar la fecha); cambiar a otro lote sigue en 409. Sin esto, un recibo abierto con tandas de antes del despliegue no se podría cerrar.
6. **Al confirmar no se revisa el vencimiento de lo ya asentado en tandas**: solo las líneas con unidades nuevas (`ReceivedQty > PostedQty`). Mismo motivo que el punto 5.
7. **Devoluciones al confirmar**: no se revisa el vencimiento (se exigió al capturar si el lote nació ahí). Una devolución con un lote viejo sin fecha entra sin fecha (decisión 2 del diseño).
8. **Las líneas que nacen del aviso** (`LinesFromAsnAsync`) también completan el vencimiento del lote existente con el del aviso (antes: 409 al abrir el recibo si el lote existía sin fecha y el aviso traía una).
9. **Se quitó la traducción de H11** del catálogo del servidor (`wms-b.json`); el texto de la app de almacén vieja es propio de la app.

## Resultados

- **Suite completa** `dotnet test Teikem.sln -m:1` con `TEIKEM_TEST_SQLSERVER` (SQL Server 2022 local): **7936 de 7936 pasan, 0 fallan, 0 omitidas** (7 min 45 s). La primera corrida dio 2 fallas esperadas (el mapa de permisos de `WmsControllerSecurityTests` sin `SplitLine` y `MessageCoverageTests` sin el inglés de los mensajes nuevos): se corrigieron y la segunda corrida quedó verde.
- **Humo** `scripts/smoke-recibo-lotes.sh http://localhost:5262` contra un API propio SIN correo (`Brevo__ApiKey=` vacío, `Auth__Onboarding__Enabled=false`, `Legal__RequireAcceptance=false`, Development, base temporal `Teikem_l262smoke` recién creada con `db-init` y borrada al terminar): **exit 0** («SMOKE RECIBO CON LOTES OK»). Además, `X-Lang: en` por HTTP devolvió `Enter at least two parts to split the line.` en `title` y en `errors.parts`. La consulta de diagnóstico de arriba se corrió contra esa base (sintaxis válida; 0 filas, como corresponde).
- **Contrato**: swagger bajado a `web-app/openapi.json` (formato conservado: `git diff --histogram` = **127 líneas agregadas, 0 quitadas**; 17 `"additionalProperties": { }` como antes; salto final). Los `schema.d.ts` (`npm run api:types`) los regenera el agente de la web.
- **Manual**: `npm run check:parity` → «Paridad del manual OK (172 archivos)»; `npm run help:index` (personal es y en regenerados, portal sin cambios); `npx vitest run src/features/notifications/helpIndexBuild.test.ts` → 13 de 13.
