# Lote 257 — Cuentas por cobrar y morosidad (diseño)

Pedido de Luis (2026-12-08): si un cliente debe y se pasó de sus días de crédito, el vendedor no debe poder meterle órdenes nuevas (con un ajuste para decidirlo, parecido a las cadenas), y debe haber un informe de morosidad en Análisis de ventas (por ruta, cliente, cadena…). Los cobros viven en QuickBooks: Teikem los **importa** del reporte «Facturas abiertas» (Open Invoices) y los **concilia** con las facturas de Teikem por número, con una **simulación y una confirmación humana** antes de cambiar nada.

## Lo que ya existe (no se rehace)
- `Invoice` (Teikem) con `InvoiceNumber`, `DueDate`, `QuickBooksAt` (la marca «ya está en QuickBooks»), y `Payment` (pagos a mano, anulables). La exportación IIF manda `DOCNUM` = número de factura de Teikem y `DUEDATE`.
- Crédito: `SalesOrderService.Request.cs → EvaluateCreditAsync` (límite contra lo en curso), 422 `credit_exceeded`, `overrideCredit` + permiso `orders.credit_override`, comentario en el historial y evento de auditoría. **El bloqueo por vencido sigue ese mismo patrón.**
- Catálogo `PaymentTerm` con códigos `COD, CHEQUE, CASH, ACH, NET15, NET20, NET30, NET45, NET60, CONSIGNMENT, PK_BY_REP` (`LegacyImportRules.PaymentTermMap`).
- Importar historial de QuickBooks con simulación y emparejar clientes (`SalesHistoryImportService`: enlace a mano → «Código QuickBooks» → nombre normalizado → razón social): **se reutiliza el emparejador de clientes**.
- Pestañas de Análisis de ventas (`SalesAnalysisScreen`), ficha del cliente, ajustes por compañía con excepción por cliente (patrón de las cadenas / «Avisar al cliente»).

## El reporte de QuickBooks (formato real, `Solutions Open Invoices.CSV`)
CSV Windows-1252, primera columna vacía, encabezado `,"Type","Date","Num","P. O. #","Name","Terms","Due Date","Class","Aging","Open Balance"`. Filas: nombre de cliente solo (encabezado de grupo), filas con `Type` = `Invoice` | `Payment` | `Credit Memo` | `General Journal`, filas `Total <cliente>` y `TOTAL` al final. Fechas `MM/DD/AAAA`; `Aging` = días de vencida (vacío si no vence aún); `Open Balance` negativo en pagos sin aplicar, notas de crédito y asientos. Números de factura tipo `2025-6210`. Términos de QuickBooks: `CHEQUE, ACH, CASH, Net 15/20/30/45, Consignment`, a veces vacío. **Los datos reales NO se copian al repositorio**: para pruebas se sintetiza un archivo con el mismo formato y nombres inventados (el archivo real está en el scratchpad solo para leer el formato).

## Decisiones
1. **QuickBooks es la fuente de verdad del dinero cobrado.** Teikem guarda una «foto» de las facturas abiertas del último reporte confirmado (`ArOpenItem`), no una contabilidad propia. Los pagos a mano de Teikem siguen existiendo; en un conflicto, al confirmar, gana QuickBooks (queda el historial).
2. **Importar = simulación → confirmar.** Con `dryRun=true` (por omisión) no se escribe nada y se devuelve el reporte de lo que pasaría; confirmar aplica. Quién confirma y cuándo queda guardado, con la huella del archivo (SHA-256). El mismo archivo otra vez reemplaza su propio lote.
3. **Clasificación por número de factura** (cada factura `Invoice` del reporte):
   - Está en el reporte y en Teikem (`InvoiceNumber` igual): **conciliada**; toma el saldo (abono parcial si difiere del total) y se compara el vencimiento.
   - Está en el reporte y no en Teikem: **externa** (hecha directo en QuickBooks o anterior a Teikem); se empareja el cliente con el emparejador de clientes; cuenta para la morosidad; sin cliente emparejado queda «sin emparejar» (se enlaza a mano como en el análisis).
   - Está en Teikem **marcada en QuickBooks** (`QuickBooksAt` anterior a la fecha de corte del reporte) y **no** está en el reporte: **por confirmar** (puede estar cobrada, anulada o nunca importada). **NO se marca cobrada sola.** Al confirmar el lote, una persona decide con la lista (por omisión se confirman como «cobrada según QuickBooks» solo las que ella marque en la simulación; hay botón «Marcar todas»).
   - Está en Teikem marcada **después** de la fecha de corte, o nunca exportada: no se espera en el reporte; se muestra aparte («sin pasar a QuickBooks» / «posterior al corte»); no cuentan como mora de QuickBooks.
   - Fecha de corte del reporte = la que escribe quien importa (por omisión, la fecha más reciente que traiga el archivo).
   - Líneas `Payment`, `Credit Memo` y `General Journal` = **créditos a favor del cliente** (saldo negativo). Reducen el vencido del cliente empezando por lo más viejo; se muestran aparte.
4. **Conflictos:** una factura que Teikem tiene como pagada (pagos a mano que cubren el total o confirmada antes) y el reporte dice abierta → aparece en la simulación con las dos versiones, quién y cuándo; al confirmar, QuickBooks gana y vuelve a abierta, y queda un evento en `ArInvoiceEvent`. Diferencia de vencimiento entre Teikem y QuickBooks: **prevalece la de Teikem** para facturas de Teikem; para externas, la de QuickBooks. Siempre se muestra como diferencia.
5. **Protección contra un reporte incompleto:** si la confirmación pasaría a «por confirmar»/cobradas más de 20 facturas **y** más del 30 % de las que Teikem tenía abiertas y conciliadas, el servidor exige `confirmLargeChange = true` (la pantalla lo pide con un aviso fuerte). Un archivo sin encabezado esperado, sin filas o con fechas imposibles se rechaza con su mensaje.
6. **Vencimiento de las facturas de Teikem = fecha de emisión + días del término del cliente.** Días: `COD`=0, `CHEQUE`=0, `CASH`=0, `ACH`=0, `CONSIGNMENT`=90 (así lo vence QuickBooks en el reporte real), `PK_BY_REP`=0, `NET15`=15, `NET20`=20, `NET30`=30, `NET45`=45, `NET60`=60; cliente sin término → `Tenant.InvoiceDueDays` (hoy 30). Hoy `BillingService` (≈ línea 609) usa solo `InvoiceDueDays`: se cambia a la regla nueva (regla pura en Domain, probada). Los términos inmediatos NO deben bloquear al día siguiente: ver 7.
7. **Regla del bloqueo** (solo órdenes de venta; no toca transporte):
   - Ajustes de la compañía (nueva sección en Ajustes → Operación → Ventas): `OverdueGuardMode` = `OFF` (por omisión) | `WARN` | `BLOCK`; `OverdueGraceDays` = días de gracia para términos con días (por omisión 5); `OverdueGraceDaysImmediate` = días de gracia para términos inmediatos (por omisión 30); `OverdueMinAmount` = monto vencido mínimo que cuenta (por omisión 25.00); `OverdueMaxStaleDays` = días que puede tener de viejo el último reporte confirmado antes de que NO se bloquee (por omisión 7; solo avisa «datos de cobros desactualizados»).
   - Excepción por cliente en su ficha: `OverdueGuard` = `INHERIT` (por omisión) | `WARN` | `BLOCK` | `NEVER` (nunca bloquear ni avisar). `NEVER` y `WARN` no pueden estar por encima del modo de la compañía: el cliente manda (si la compañía está en OFF y el cliente en BLOCK, bloquea a ese cliente).
   - Vencido del cliente = suma del saldo abierto de sus facturas con (vencimiento + gracia) < hoy, menos los créditos (sin bajar de 0). Si es menor que `OverdueMinAmount`, no cuenta. Usa solo el último reporte confirmado; si es más viejo que `OverdueMaxStaleDays`, no bloquea (avisa).
   - Al solicitar una orden de venta (y en `availability`, vista previa): `BLOCK` → 422 `overdue_blocked` con «El cliente tiene {monto} vencido (la factura más vieja lleva {n} días).»; `WARN` → la respuesta trae el aviso y la orden sigue. Se autoriza con `overrideOverdue = true` y el permiso nuevo `orders.overdue_override` (comentario «Vencido autorizado por …» en el historial y evento de auditoría, igual que el crédito). El mensaje y su traducción al inglés en `Localization/en/`.
   - Debe poder ver el estado ANTES: `GET /api/v1/clients/{id}/receivable` (resumen: vencido, por vencer, créditos, antigüedad, última foto, modo efectivo del bloqueo) para el asistente de la orden (web y app) y la ficha del cliente.
8. **Permisos nuevos** (BILLING, módulo `SALES_ORDERS`, propagados a los roles YA clonados en la misma sección de `logistica-db-update.sql`; solo agregar): `sales.receivables.import` (importar/confirmar el reporte y enlazar a mano) a los roles con `sales.analysis.manage` y TenantAdmin; `orders.overdue_override` a los roles con `orders.credit_override` y TenantAdmin. Ver el informe y el saldo del cliente: `sales.analysis.view` (o `.manage`).
9. **Informe de morosidad:** pestaña **«Morosidad»** en Análisis de ventas: fecha de corte del último reporte siempre visible («Cobros al {fecha}» y aviso si está vencido el dato), filtros (ruta, vendedor/representante, cadena, cliente, vencido mínimo, solo vencido), agrupar por cliente / ruta / cadena / representante, antigüedad (al día, 1–30, 31–60, 61–90, +90), totales, créditos, detalle por cliente (sus facturas con vencimiento, días, origen conciliada/externa/por confirmar), listas «Por confirmar», «Externas sin emparejar» y «Sin pasar a QuickBooks», exportar a Excel. Sub-sección «Importar reporte» (permiso de importar) con la simulación.
10. **App móvil (vendedor):** en el asistente de «Nueva orden de venta» (`app-movil`), al elegir cliente se consulta `GET /clients/{id}/receivable` y se ve el chip «Vencido $X» (y el bloqueo con su mensaje); con 422 `overdue_blocked` se muestra el mensaje y, si el usuario tiene `orders.overdue_override`, la opción de autorizar.
11. Auditoría: `[AuditEntity]` con EntityType nuevo `AR_ITEM` (sembrado en la sección SQL) para lotes e historial; `Invoice` ya audita.

## Datos (una sección al final de `Diseño/logistica-db-update.sql`, 2026-12-08, Lote 257; idempotente; NO tocar estructura.sql ni seed.sql)
- `dbo.ArImportBatch`: `ArImportBatchId`, `PublicId`, `TenantId`, `FileName`, `Sha256`, `CutoffDate DATE`, `ImportedAtUtc`, `ImportedBy`, contadores (conciliadas, externas, por confirmar, créditos, total abierto, total vencido), `IsActive` (la foto vigente = el último confirmado; los anteriores quedan inactivos y se conservan).
- `dbo.ArOpenItem`: `ArOpenItemId`, `TenantId`, `ArImportBatchId`, `ItemType` (`INVOICE`,`PAYMENT`,`CREDIT_MEMO`,`OTHER`), `DocNumber`, `DocDate`, `DueDate NULL`, `NameRaw`, `ClientId NULL`, `TermsRaw NULL`, `OpenBalance DECIMAL(18,2)`, `InvoiceId NULL` (conciliada), `Origin` (`MATCHED`,`EXTERNAL`,`UNMATCHED`), `DueDateTeikem NULL`, `DueDateDiff BIT`. Índices por (TenantId, batch), (TenantId, ClientId), (TenantId, DocNumber).
- `dbo.Invoice`: `CollectionState NVARCHAR(20) NULL` (`OPEN`,`PAID_QB`,`TO_CONFIRM`; NULL = sin conciliar), `CollectionAtUtc NULL`, `CollectionBatchId NULL`, `CollectionBy NULL`.
- `dbo.ArInvoiceEvent`: `ArInvoiceEventId`, `TenantId`, `InvoiceId`, `FromState`, `ToState`, `ArImportBatchId NULL`, `Note NVARCHAR(500)`, `AtUtc`, `By`.
- `dbo.Tenant`: `OverdueGuardMode NVARCHAR(10) NOT NULL DEFAULT 'OFF'` (+CHECK), `OverdueGraceDays INT DEFAULT 5`, `OverdueGraceDaysImmediate INT DEFAULT 30`, `OverdueMinAmount DECIMAL(18,2) DEFAULT 25`, `OverdueMaxStaleDays INT DEFAULT 7` (+ CHECK de rangos).
- `dbo.Client`: `OverdueGuard NVARCHAR(10) NOT NULL DEFAULT 'INHERIT'` (+CHECK).
- Permisos, EntityType `AR_ITEM` y propagación a roles clonados (marca única; solo agregar).

## Servidor (rutas bajo `api/v1`, `[RequireModule(ModuleKeys.SalesOrders)]`)
| Ruta | Permiso | Qué hace |
|---|---|---|
| `POST /receivables/import` (multipart: `file`, `cutoffDate?`, `dryRun` por omisión `true`, `confirmLargeChange`, `markToConfirmAsPaid` = lista de `docNumber` que la persona decidió marcar cobradas) | `sales.receivables.import` | simulación o aplicación; devuelve el reporte (conteos, listas por clasificación, conflictos, diferencias de vencimiento, sin emparejar, rechazos con mensaje exacto) |
| `GET /receivables/batches` | `sales.analysis.view` | lotes (el vigente marcado) |
| `POST /receivables/link` | `sales.receivables.import` | enlaza a mano un nombre de QuickBooks a un cliente (como el emparejador del análisis) |
| `GET /sales-analysis/receivables` (`groupBy`, `routeId`, `repId`, `chainId`, `clientId`, `onlyOverdue`, `minOverdue`) | `sales.analysis.view` | informe: encabezado con la fecha de corte y su antigüedad, totales por antigüedad, filas por agrupación, créditos |
| `GET /sales-analysis/receivables/clients/{clientPublicId}` | `sales.analysis.view` | detalle del cliente: facturas (número, fecha, vencimiento, días vencida, saldo, origen), créditos |
| `GET /sales-analysis/receivables/pending` | `sales.analysis.view` | listas «por confirmar», «externas sin emparejar» y «sin pasar a QuickBooks» |
| `GET /clients/{publicId}/receivable` | `clients.read` o `sales.view` | resumen para la orden y la ficha (ver decisión 7) |
| `PATCH /clients/{publicId}` (campo `overdueGuard`) | el que ya edita el cliente | excepción por cliente |
| `GET/PATCH /tenant/settings` (campos `overdueGuardMode`, `overdueGraceDays`, `overdueGraceDaysImmediate`, `overdueMinAmount`, `overdueMaxStaleDays`) | el de Ajustes | ajuste de la compañía |

Reglas puras en `Teikem.Domain` (xunit): días del término y vencimiento, clasificación de filas, cálculo de vencido con gracia y créditos, modo efectivo del bloqueo, umbral de cambio grande, lector del CSV de QuickBooks (encabezados, grupos, totales, fechas, signos). Mensajes exactos en español, traducción en `Localization/en/`.

## Web
- Pestaña **«Morosidad»** en Análisis de ventas (`?tab=receivables`), con el importador (simulación y confirmación) para quien tiene `sales.receivables.import`.
- Ficha del cliente: panel **«Cuentas por cobrar»** (vencido, por vencer, créditos, antigüedad, facturas) y el campo «Bloqueo por vencido» (Usar el de la compañía / Avisar / Bloquear / Nunca).
- Ajustes → Operación → Ventas: sección «Clientes con facturas vencidas» (modo, días de gracia, gracia de términos inmediatos, monto mínimo, edad máxima del reporte).
- Asistente de la orden de venta: chip/aviso de vencido al elegir cliente; mensaje de bloqueo y autorización con `orders.overdue_override`.
- Textos es/en con `t()`, claro/oscuro, 360 px, Playwright mirando capturas (API sin correo).

## App móvil
Aviso y bloqueo de vencido en «Nueva orden de venta» (decisión 10). Textos es/en; pruebas de lógica con los scripts de `node`.

## Pruebas, manual y libreto
xunit (reglas y servicio con SQL real: clasificación, conflicto, por confirmar, créditos, protección de cambio grande, huella repetida, fuga entre compañías, permisos y su propagación, bloqueo con y sin autorización, modos OFF/WARN/BLOCK, excepción por cliente, reporte viejo, gracia de términos inmediatos, vencimiento por término), vitest, node, Playwright, `scripts/smoke-cuentas-por-cobrar.sh`. Manual: capítulo `docs/manual/69-cuentas-por-cobrar-y-morosidad.md` (+ en), FAQ es/en, Libreto 20 en `docs/pruebas/libreto-solutions-proceso-y-nuevo.md`, `docs/lote257-decisiones.md`.
