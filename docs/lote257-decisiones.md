# Lote 257 — Cuentas por cobrar y morosidad: qué se construyó y decisiones a revisar

Fecha: 2026-12-08. Pedido de Luis: si un cliente debe y se pasó de sus días de crédito, el vendedor no debe poder meterle órdenes nuevas (con un ajuste para decidirlo, parecido a las cadenas) y debe haber un informe de morosidad en Análisis de ventas (por ruta, cliente, cadena…). Los cobros viven en QuickBooks: Teikem **importa** el reporte «Facturas abiertas» (Open Invoices) y lo **concilia** con sus facturas por número, con **simulación y confirmación humana** antes de cambiar nada. Diseño: `docs/lote257-diseno.md`. Manual: capítulo 69 (es y en) con `<!-- kemi:staff -->` (no se ve en el portal del cliente); FAQ «Lote 257»; libreto 20. El Lote 258 (autorización de ventas: solicitud, cola, promesa de pago, tope) se construye en paralelo y se documenta aparte; este lote solo lo menciona en una línea («Qué viene»).

## Mapa de lo construido

| Capa | Qué | Dónde |
|---|---|---|
| Base de datos | Sección **2026-12-08 — Lote 257** de `Diseño/logistica-db-update.sql` (idempotente; los dos SQL congelados no se tocaron): tablas `ArImportBatch` (reportes confirmados) y `ArOpenItem` (filas de la foto), `ArInvoiceEvent` (historial de cobro); columnas de cobro en `dbo.Invoice` (`CollectionState`, `CollectionAtUtc`, `CollectionBatchId`, `CollectionBy`); ajustes `Overdue*` en `dbo.Tenant` y `OverdueGuard` en `dbo.Client`; `EntityType` `AR_ITEM`; permisos `sales.receivables.import` y `orders.overdue_override` (categoría `BILLING`) propagados **una vez** (marca `L257_RECEIVABLES_PERMS`, solo agrega) a los roles ya clonados | `Diseño/logistica-db-update.sql` |
| Dominio | Constantes (`ArCodes`), **reglas puras** (`ReceivableRules`: días del término y vencimiento, tipo y origen de las filas, antigüedad, vencido con gracia y créditos, modo efectivo del bloqueo, decisión, cambio grande, mensajes exactos en español), el **lector del CSV** de QuickBooks (`QuickBooksOpenInvoicesParser`), entidades y permisos | `src/Teikem.Domain/Sales/Receivable*.cs`, `QuickBooksOpenInvoices.cs`, `Constants/PermissionCatalog.cs` |
| Infraestructura | `ReceivableImportService` (simular y confirmar en transacción, conciliar, conflictos, por confirmar, cambio grande, mismo archivo, lotes, enlazar nombres), `ReceivableReportService` (informe, detalle, pendientes, resumen del cliente), `ReceivableQueries` (foto vigente, posición y decisión del bloqueo), bloqueo y autorización en `SalesOrderService.Request.cs`, vencimiento por término en `BillingService`, **traducción al inglés** de los mensajes | `src/Teikem.Infrastructure/Services/Receivable*.cs`, `Localization/en/cuentas-por-cobrar.json` |
| API | `ReceivablesController` (`POST /receivables/import`, `GET /receivables/batches`, `POST /receivables/link`), `ReceivablesReportController` (`GET /sales-analysis/receivables`, `…/clients/{id}`, `…/pending`) y `ClientReceivableController` (`GET /clients/{id}/receivable`); todos con `[RequireModule(SALES_ORDERS)]` | `src/Teikem.Api/Controllers/ReceivablesController.cs` |
| Web | Pestaña **Morosidad** (informe, pendientes, importar con simulación y confirmación), panel **Cuentas por cobrar** y «Bloqueo por vencido» en la ficha del cliente, sección **«Clientes con facturas vencidas»** en Ajustes, aviso y bloqueo (con «Autorizar y solicitar») en el asistente de la orden; textos `salesAnalysis.ar.*`, `clients.receivable.*`, `system.settings.overdue.*`, `sales.overdue.*` en es y en | `web-app/src/features/salesAnalysis/Receivables*.tsx`, `features/sales/overdue/*`, `features/clients/ClientReceivablePanel.tsx`, `features/system/settings/SettingsOverdueSection.tsx` |
| App móvil | Chip «Vencido $X · la más vieja N días» y bloqueo con autorización en «Nuevo pedido»; textos `SALES_ORDER.OVERDUE` en es y en | `app-movil/src/components/sales/Overdue*.tsx`, `src/lang/{es,en}.json` |
| Documentación | Capítulo 69 (es y en), FAQ «Lote 257» (es y en), README (es y en), libreto 20 y el archivo de prueba, este documento | `docs/manual/69-…`, `docs/manual/en/69-…`, `docs/pruebas/libreto-solutions-proceso-y-nuevo.md`, `docs/pruebas/datos-libreto/PRUEBA-facturas-abiertas.csv` |

## Cómo funciona (resumen)

- **Importar = simular → confirmar.** La simulación no escribe nada; confirmar guarda en una transacción quién, cuándo, el archivo y su huella SHA-256. La foto vigente es el último lote confirmado; los anteriores quedan inactivos y se conservan. El mismo archivo otra vez reemplaza su propio lote.
- **Conciliación por número de factura.** En el reporte y en Teikem = conciliada; en el reporte y no en Teikem = externa (cliente por el emparejador del análisis de ventas) o sin emparejar; en Teikem marcada en QuickBooks antes del corte y no en el reporte = **por confirmar** (no se marca cobrada sola); pagos sin aplicar, notas de crédito y asientos = créditos a favor.
- **Conflictos y vencimiento.** Si Teikem la tenía pagada, anulada o confirmada cobrada y QuickBooks la trae abierta, al confirmar **gana QuickBooks** (queda un evento en `ArInvoiceEvent`). Para las facturas de Teikem prevalece el vencimiento de Teikem; para las externas, el de QuickBooks.
- **Vencimiento de las facturas de Teikem** = emisión + días del término del cliente (`COD`, `CHEQUE`, `CASH`, `ACH`, `PK_BY_REP` = 0; `NET15/20/30/45/60`; `CONSIGNMENT` = 90); sin término, `Tenant.InvoiceDueDays`.
- **Bloqueo.** Modo de la compañía `OFF` (por omisión) / `WARN` / `BLOCK`, excepción por cliente `INHERIT` / `WARN` / `BLOCK` / `NEVER` (el cliente manda). Vencido que cuenta = saldo de lo vencido con gracia (5 días; 30 para términos inmediatos), menos créditos, y solo si llega al mínimo (25.00). Reporte más viejo que 7 días: no bloquea, avisa. Al solicitar una orden de venta nueva: `BLOCK` → 422 `overdue_blocked`; se autoriza con `overrideOverdue` y `orders.overdue_override` (comentario en el historial y evento de seguridad).

## Cómo se probó

Solo lo que está en los reportes del lote:

| Qué | Resultado |
|---|---|
| Servidor, **suite completa** | **7 412 pruebas pasan, 0 fallan**, tras la corrección de consignación a 90 días; las **127 pruebas relacionadas** (cuentas por cobrar, vencimiento, facturación, bloqueo) pasan |
| `app-movil` | `tsc` limpio; `npm test` pasa, con **851 claves en paridad** es/en y **28 capturas** |
| `web-app` | `npm run check` pasa: **410 archivos, 4 254 pruebas** |
| Playwright (escritorio y móvil, API de pruebas sin correo) | **4 pasan** (las capturas del manual salen de este recorrido) |
| Humo `scripts/smoke-cuentas-por-cobrar.sh` | **exit 0** |
| Documentación (esta tarea) | ver el resultado de `npm run check:parity`, `npm run help:index` y `helpIndexBuild.test.ts` en el informe de la tarea |

## Lo que NO se probó

- En un **teléfono real** (la app solo se probó con `tsc`, los scripts de lógica y las capturas del recorrido).
- El **cambio grande** (409 `large_change`) solo se probó en pruebas automáticas (vitest y xunit), no en un recorrido con un reporte real.
- **«Por confirmar» por API**: no se puede forzar sin SQL (hace falta una factura de Teikem marcada en QuickBooks antes del corte); en el recorrido salió con facturas sembradas.
- El **archivo real de QuickBooks** de Solutions: no está en el repositorio; el formato se tomó de él y las pruebas usan archivos inventados con el mismo formato.
- No se corrió nada contra TEST ni producción, no se usó Brevo, y el lote **no manda correos**.

## Decisiones a revisar (Luis)

1. **QuickBooks es la fuente de verdad del dinero cobrado.** Teikem guarda una foto de las facturas abiertas del último reporte confirmado, no una contabilidad propia; los pagos a mano de Teikem siguen existiendo.
2. **Clasificación por número de factura** (`Num` del reporte contra el número de factura de Teikem). Depende de que QuickBooks conserve el número de Teikem (la exportación IIF ya lo manda como número de documento).
3. **«Por confirmar» no se marca cobrada sola:** una persona marca en la simulación cuáles ya se cobraron. Más seguro pero más trabajo manual; la alternativa (dar por cobrada toda factura ausente) puede dejar sin bloqueo a quien sí debe.
4. **En un conflicto gana QuickBooks** (la factura que Teikem tenía pagada vuelve a abierta, con su evento).
5. **Vencimiento por término de pago del cliente**, con **consignación a 90 días** (así la vence QuickBooks en el reporte real), en lugar del ajuste único «Días para vencer». Aplica a las facturas que se emitan desde ahora.
6. **Gracia de términos inmediatos: 30 días** (cheque, ACH, efectivo, contra entrega, «pago al recoger»), para no bloquear al cliente al día siguiente; la de términos con días es de 5.
7. **El bloqueo solo aplica a órdenes de venta nuevas** (al solicitarlas): no detiene las modificaciones de órdenes ya solicitadas, las adiciones internas ni el transporte.
8. **Un reporte viejo no bloquea** (más de 7 días de edad: solo avisa «datos de cobros desactualizados»), para no frenar ventas con cobros viejos.
9. **El mensaje del servidor lleva el importe sin símbolo de moneda** («El cliente tiene 345.00 vencido…»), porque el servidor no conoce la moneda de pantalla; las pantallas muestran `$`.
10. **Las facturas en borrador no se concilian** (solo las emitidas); una factura anulada que QuickBooks trae abierta sale como conflicto.
11. **La lista «Sin pasar a QuickBooks» no se pagina en el servidor** (trae todas las facturas abiertas de Teikem que no se esperaban en el reporte). Con mucho volumen habría que paginarla.
12. **Efecto en el aviso de «facturas vencidas» de transporte:** como las facturas de clientes con términos inmediatos ahora vencen el día de la emisión (antes, 30 días), el aviso de facturas vencidas del transporte las verá vencidas antes. Está dicho en el manual (sección 5); conviene que Luis confirme que es lo que quiere.
13. **Interruptores a 360 px en Ajustes:** al construir la sección «Clientes con facturas vencidas» se encontró que algunos interruptores de Ajustes **ya se salían** del ancho a 360 px y se corrigieron; revisar que no cambió nada más en esa pantalla.
14. **Permisos nuevos** `sales.receivables.import` (a los roles con `sales.analysis.manage`) y `orders.overdue_override` (a los roles con `orders.credit_override`), propagados a los roles ya clonados, y el modo `OFF` por omisión: **no cambia nada hasta que la compañía lo encienda**.

## Pendientes

- **Probar con el reporte real** «Facturas abiertas» de Solutions (en simulación, en una copia) y confirmar que se concilian los números y se emparejan los clientes.
- **Empezar en «Solo avisar»** unas semanas antes de pasar a «Bloquear la orden».
- **Lote 258** (autorización de ventas: solicitud, cola, promesa de pago, tope): se documenta aparte.
- Capturas ya tomadas en `docs/manual/frontend/img/l257-*.png`; el capítulo 69 usa las de escritorio y la de la app, y no se escribió un capítulo de pantallas aparte. Las capturas usan datos inventados del recorrido de Playwright (nombres como «Farmacia Alfa Cobro …»), sin datos reales.
- **Numeración:** el capítulo es el **69** (el 68 es la ruta del vendedor) y el libreto es el **20** (el 19 es el de la ruta del vendedor).
