# Lote 262 — Recibo: lotes obligatorios y recibo repartido en varias posiciones (diseño aprobado, 2026-12-09)

Pedido de Luis: (1) producto por lote **no se recibe** sin número de lote **ni** vencimiento (se bloquea, no se avisa); (2) en el recibo contra orden/aviso, el mismo producto se puede recibir en **varias posiciones y varios lotes**; (3) probarlo con el almacén, recibo y despacho de Solutions (inventando lotes).

## Estado actual (hallazgos del lector)
- Producto por lote = `Product.TrackingTypeLookupId` LOT. Hoy el lote ya es obligatorio al confirmar si se recibió algo (`ReceiptRules.ValidateTracking`, RR:244-251; ReceiptService RS:788-809 y tanda RS:1051): 400 «El producto {sku} se controla por lote: indique el lote.». **El vencimiento nunca es obligatorio** (hueco). `InventoryLedger` no exige lote (no se toca).
- `EnsureLotAsync` (Wms/InventoryQueries.cs:396-430) no deja completar el vencimiento de un lote ya existente sin fecha (409 D34).
- FEFO/FIFO ya funcionan en recolección, reserva y salidas (StockAllocator); empaque y despacho conservan `LotId`. No cambia.
- `ReceiptLine.AsnLineId` no es único: varias líneas de recibo por una del aviso ya caben en la BD. El servidor hoy: regla H11 (`SameProductOtherTarget`, 400) y «otro lote → línea extra sin AsnLineId» (no cuenta contra la orden de compra, RECEIVED_VARIANCE falso).
- Web: `ReceiptSplitModal` solo en recibo directo sin documento y sin lote/serie; llamadas sueltas. App de almacén: reparto con `findTargetConflict` frena si hay documento.

## Decisiones tomadas (Luis delegó: «tú eres el que va a hacer el trabajo»; son revisables)
1. Vencimiento obligatorio en **todo** producto por lote (sin bandera por producto).
2. En **devoluciones** el vencimiento solo se exige si el lote es nuevo.
3. Si el lote existe sin vencimiento, al recibir se **completa** (excepción a D34; con otra fecha distinta sigue el 409).
4. Vencimiento ya pasado o a ≤30 días: **solo aviso** en pantalla (no bloquea).
5. El aviso de llegada (ASN): el lote sigue opcional, pero si trae lote **exige vencimiento** (400 `lines[i].expiryDate`).
6. Sobre-recibo como hoy (DISCREPANCY → RECEIVED_VARIANCE).
7. Productos por **serie** quedan fuera del reparto.
8. **52800 NO se marca por lote** (está en el kit OFERTA1 y en las facturas del ensayo; no se cambia esa demo). Se marcan: 53310, 53350, 24-081028, MPR-30212, 30221, 30244, 30453, 30503, 30255, ARC573775, ARC609513, FOB-AB885961, NECH-1001 a 1004.
9. Riesgo Depot: lotes existentes sin vencimiento → el doc de decisiones lleva la consulta de diagnóstico a correr ANTES de desplegar.
10. App de almacén vieja: se publica junto con el servidor (anotarlo).
11. El ledger sigue sin exigir lote.

## Servidor
1. `ReceiptRules` (Domain/Wms): mensajes nuevos 400: `LotExpiryRequired(sku)` «El producto {sku} se controla por lote: indique la fecha de vencimiento del lote.» (claves `lot`, `lines[i].lot`, `parts[i].lot`); `LotWithoutExpiry(sku, lot)` «El lote {lot} de {sku} no tiene fecha de vencimiento; indíquela para poder recibirlo.» (al confirmar/tanda, clave `lines[i]`). `ValidateCapture` y `ValidateTracking` reciben `lotHasExpiry`. Decisión 2: en RETURN solo si el lote es nuevo.
2. `ReceiptSplitRules.cs` nuevo: `DistributeExpected(expected, [(received, posted)])` en 3 pasos (cada hermana toma primero lo ya asentado; luego se llena hasta lo recibido en orden; el sobrante a la última). Mensajes 400: `SplitPartsRequired` «Indique al menos dos partes para repartir la línea.» (clave `parts`), `SplitTooManyParts` «Una línea se reparte en como máximo 20 partes.», `SplitSerialNotAllowed(sku)` «El producto {sku} se controla por serie: sus series se capturan en una sola línea.». Se retira H11 (`SameProductOtherTarget` deja de usarse).
3. `EnsureLotAsync(..., fillMissingExpiry: true)` (solo recibo): completa el vencimiento faltante (queda en la auditoría).
4. `ReceiptService`: helper `RebalanceDocumentLinesAsync` (ExpectedQty por línea hermana) llamado en UpdateLine, AddLine, RemoveLine, AddPartLines, ApplyRequestLinesToAsn, Split y al inicio de Confirm/ConfirmBatch. Un mismo producto del documento con otro lote u otro destino crea **línea hermana** (mismo `AsnLineId`), no extra ni 400; un producto que no está en el documento sigue como extra. `SplitLineAsync` en una transacción (`LockOpenAsync` + RowVersion): cada parte validada como `BuildLineAsync`; parte 0 reescribe la línea (si ya tiene tandas, parte 0 ≥ PostedQty y mismo lote, si no 409 `LineHasBatches`); las demás son hermanas; cruce de muelle 409 `LineHasCrossDock`; recibo confirmado 422 `ReceiptNotOpen`; más de 200 líneas 400 `TooManyLines`. `RemoveLineAsync`: deja quitar una hermana si queda otra con el mismo `AsnLineId`; la única sigue 409 `AsnLineNotRemovable`. `ConfirmCore`/`ConfirmBatchCore` leen el vencimiento de los lotes y validan con `lotHasExpiry`. Sin estatus nuevos (siempre `StatusService`).
5. Contratos (`ReceivingContracts.cs`, al final de las firmas): `ReceiptLineSplitPart(decimal? ReceivedQty, LotInput? Lot=null, int? TargetBinId=null, string? TargetBinCode=null, int? StagingBinId=null)`, `ReceiptLineSplitRequest(IReadOnlyList<ReceiptLineSplitPart>? Parts, string? RowVersion=null)`, `ReceiptLineDto` + `decimal? DocumentExpectedQty=null, int SplitCount=1`, `SyncAsnLineDto` + `DateOnly? ExpiryDate=null`.
6. Endpoint `POST /api/v1/receipts/{publicId}/lines/{lineId}/split` → `ReceiptDetailDto`, `[RequirePermission(PermissionCatalog.WarehouseReceive)]`, módulo del controlador. Sin permiso nuevo.
7. `AsnService`: línea con lote y sin vencimiento → 400 `lines[i].expiryDate` «Indique el vencimiento del lote.».
8. SQL: sección nueva al final de `Diseño/logistica-db-update.sql`: índice filtrado `IX_ReceiptLine_AsnLine ON dbo.ReceiptLine(AsnLineId) INCLUDE (ReceivedQty, PostedQty) WHERE AsnLineId IS NOT NULL` con `IF NOT EXISTS (sys.indexes)`; `HasIndex(...).HasFilter` en `WmsDocumentConfigurations.cs`. Sin datos.
9. Docs: capítulo `docs/manual/71-recibo-lotes-y-reparto.md` + `docs/manual/en/`, actualizar caps 06 y 09 (quitar H11), FAQ con cada mensaje, índice, `npm run help:index`, `docs/lote262-decisiones.md` (con la consulta de diagnóstico para Depot).

## Web (web-app) y app de almacén (app-almacen)
- Web: `npm run api:types`; vencimiento obligatorio con asterisco y `aria-invalid` (ReceiptLinesEditor, `lineRules.receiptLineIssues`, `ReceiptLineCaptureModal`, AsnCreateModal); aviso (sin bloquear) de vencido o ≤30 días; `ReceiptSplitModal` usa `POST …/split` y se ofrece en todo recibo abierto (con o sin documento, directo o con acomodo; no serie); cada parte: cantidad, posición, lote y vencimiento; hermanas agrupadas por `asnLineId` («↳ parte n», ✕, fila principal con `documentExpectedQty`); quitar las condiciones `manual`/`direct` (ReceiptLinesEditor.tsx:415,425). Textos `t()` es/en, tema claro/oscuro, 360 px.
- App de almacén: `receiveLogic.ts` exige vencimiento válido en lote; prellenar lote y vencimiento si la línea del documento los trae (`localLookup.ts`, columna local `expiry_date`); quitar `findTargetConflict` (receive.tsx 419-423, 431-437, 446-452, 477-484); textos `receive.expiryRequired` es/en; solo tema claro.

## Simulación Solutions (fuera de Git, `simulacion-local/`)
`2-simulacion/07-lotes-y-vencimientos.sql` (mismo encabezado de los otros seis; `@ConfirmoQueEsTest`, rechazo de base de producción, `XACT_ABORT`, TRY/CATCH, idempotente). Detenerse si los productos tienen recibos/órdenes/reservas abiertas; marcar LOT por código de catálogo; lotes `SIM-<SKU>-A/B/C` (A vence en ~25 días y FEFO lo toma primero, B ~9 meses, C ~18); convertir la existencia sin lote a lotes con ADJUSTMENT (−sin lote, +30/70 en A y B, nota «Conversión a lotes (simulación)»); escalonar `FirstReceivedAtUtc` con un producto donde FIFO≠FEFO (excepción FIFO); conciliación 0; actualizar DATOS-INVENTADOS.md y el Libreto 3 (recibir en dos lotes y dos posiciones; intentar confirmar sin vencimiento).

## Pruebas
xunit puras (`ReceiptRulesTests`, `ReceiptSplitRulesTests` nuevo, actualizar `ReceivingModeRulesTests`:98 y `ReceiptDirectModeTests`:276); xunit de servicio (PO de 100 = 60 lote A + 40 lote B → PO y recibo RECEIVED sin diferencia, dos RECEIPT con su lote; directo en 2 posiciones; tanda con otro lote crea hermana; quitar hermana ok / única 409; split con cruce 409; confirmado 422; RowVersion vieja 409; sin vencimiento 400 al capturar y confirmar; lote sin fecha se completa); `Lote262ReceiptLotsSqlTests` con SQL real (sección dos veces; recolección propone lote A; despacho conserva LotId; `FrozenSqlTests` verde); vitest web y app; Playwright `lote262-recibo-lotes-reparto.spec.ts` mirando capturas; `scripts/smoke-recibo-lotes.sh` (sin correo) y a CI.
