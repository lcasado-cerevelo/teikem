# Lote 259 — IIF de QuickBooks con el IVU por componente: qué se construyó y decisiones a revisar

Fecha: 2026-12-08. Pedido de Luis: el archivo IIF de facturas para QuickBooks Desktop (Lote 225) ponía el IVU de cada factura en **una sola línea** con un solo ítem de impuesto («IVU»). Teikem ya calcula el IVU por componente (estatal `STATE` 10.5 % y municipal `CITY` 1 % en su compañía) y Luis quiere que la factura en QuickBooks traiga **las dos líneas de impuesto**, cada una con su ítem («Sales Tax Estatal», «Sales Tax Municipal»; «Out of State» 0 % no genera línea), y que cuadre igual que en Teikem. Manual: capítulo 49 §4, §4.1, §5, §6, §7, §9 y §10 (es y en); FAQ «Lote 259» (es y en); Libreto 6, paso 6.14 y nuevo 6.14b.

## Mapa de lo construido

| Capa | Qué | Dónde |
|---|---|---|
| Base de datos | Sección **2026-12-08 — Lote 259** al final de `Diseño/logistica-db-update.sql` (idempotente, solo agrega; los dos SQL congelados no se tocaron): `dbo.Tenant.QuickBooksTaxItemsJson NVARCHAR(2000) NULL` (JSON código del componente → ítem de impuesto; NULL = sin mapa). Mismo patrón que `QuickBooksTermsJson` (Lote 225). Sin permiso nuevo ni datos | `Diseño/logistica-db-update.sql` |
| Dominio | `Tenant.QuickBooksTaxItemsJson`; en `QuickBooksRules` los mensajes nuevos (`UnknownTaxComponent`, `TaxItemsTooLong`, aviso `UnsplitTax`) y el tope de 2000; `QuickBooksTaxLine(Item, Amount)`; `QuickBooksInvoice.TaxLines` (opcional, al final: los `new(...)` viejos compilan igual); `QuickBooksIifWriter.TaxLines` (una SPL por ítem; ítems con el mismo nombre sin distinguir mayúsculas se suman; la diferencia con el IVU de la factura va al ítem de siempre; IVU 0 = ninguna) | `src/Teikem.Domain/Sales/QuickBooks.cs`, `Tenancy/Tenant.cs` |
| Infraestructura | **Reglas puras** del reparto `QuickBooksTaxSplitRules.Split` (sobre `TaxBreakdownRules.UniqueExemptSubset`, `TaxRules.Allocate` y `TaxBreakdownRules.LargestRemainder` del Lote 243); `QuickBooksService`: el mapa en los ajustes (catálogo de componentes de la compañía, validación, guardado), las tasas de las líneas y las líneas con IVU manual en el paquete, `TaxLines` en cada factura (solo con mapa) y el aviso de la lista; mapeo EF 1:1 (`HasMaxLength(2000)`); traducción al inglés en un archivo nuevo | `src/Teikem.Infrastructure/Tax/QuickBooksTaxSplitRules.cs`, `Services/QuickBooksService.cs`, `Persistence/Configurations/TenancyConfigurations.cs`, `Localization/en/quickbooks-ivu-por-componente.json` |
| API | Los mismos `GET` / `PATCH /api/v1/sales-orders/quickbooks/settings` (no hay ruta nueva; el PATCH ya existía, no hay PUT). Campo nuevo **`taxComponentItems`**: en la respuesta (`QuickBooksSettingsDto`) una lista de `QuickBooksTaxComponentItemDto { code, name, percent, quickBooksItem }`; en el cambio (`QuickBooksSettingsRequest`) un objeto `{ "STATE": "Sales Tax Estatal", "CITY": "" }` (null o "" quita la fila; los códigos que no vienen no cambian; sin el campo, nada cambia). Retrocompatible: solo agrega | `src/Teikem.Infrastructure/Contracts/QuickBooksContracts.cs`, `src/Teikem.Api/Controllers/QuickBooksController.cs` |
| Web | Ajustes → Operación → QuickBooks: bloque **«Ítem de impuesto por componente»** (tabla: componente con nombre, porcentaje y código → campo de 31 caracteres con el ejemplo «p. ej. Sales Tax Estatal»), ayuda en lenguaje de negocio, aviso si la compañía no tiene componentes; se manda solo lo que cambió; textos `system.settings.quickbooks.tax*` en es y en. De paso, los campos de las tablas del panel (términos e ítems) toman los colores del tema (antes salían blancos en el tema oscuro) | `web-app/src/features/system/settings/SettingsQuickBooksSection.tsx`, `features/sales/quickBooksRules.ts`, `features/sales/quickbooks.css`, `src/kernel/i18n/{es,en}.json` |
| Tipos | `web-app/openapi.json` bajado del swagger del API de pruebas (solo agrega 37 renglones, `git diff --histogram`), `schema.d.ts` regenerado en `web-app` y `app-cliente` | |
| Pruebas | xunit `QuickBooksTaxSplitTests` (puras), `QuickBooksTaxByComponentSqlTests` (SQL Server real), ajuste de `QuickBooksExportTests`; vitest de la sección; Playwright `e2e/lote259-quickbooks-ivu-componentes.spec.ts`; humo en `scripts/smoke-compras-quickbooks.sh` | |
| Documentación | Capítulo 49 (es y en) con capturas `l259-ajustes-qb-ivu*.png`, FAQ «Lote 259» (es y en), Libreto 6, este documento, índices de Kemi regenerados | |

## Cómo funciona el reparto (resumen)

- **Mapa vacío = como siempre**: `TaxLines` = null y el archivo sale **idéntico byte por byte** al de antes del lote (una SPL con el ítem del IVU de Ajustes).
- Con mapa: las líneas de la factura con IVU se agrupan por (tasa, porcentaje cobrado). Tasa completa → el IVU se reparte entre todos los componentes; porcentaje menor → se deduce el subconjunto ÚNICO de componentes exentos (exención parcial del Lote 237); ambiguo, inexistente o mayor que la tasa → «sin desglose».
- **IVU del envío**: la línea del envío no guarda tasa; se suma al grupo de los productos **solo si** todas las líneas de producto con IVU (sin contar las de IVU manual) usan una sola (tasa, porcentaje). Si no, va al ítem de siempre (sin desglose). Es la misma regla del desglose del correo del Lote 243.
- **IVU manual** (línea de la orden con `TaxReason = MANUAL_OVERRIDE`), línea sin tasa, tasa sin componentes o que no se encontró → completo al ítem de siempre, con el aviso no bloqueante «La factura … lleva IVU sin desglose por componente…». Si el IVU de las líneas no suma el de la factura (factura armada a mano o vieja), TODO va al ítem de siempre.
- Un componente sin ítem va al ítem de siempre (no es «sin desglose», no avisa). Componentes con el mismo ítem (o con el nombre del ítem de siempre) se suman en una línea. Un componente al 0 % no lleva monto y no genera línea.
- **Centavos**: el reparto se hace a 6 decimales y se redondea a centavos con **residuo mayor** sobre el IVU de la factura (los centavos que sobran van a los ítems de mayor fracción). La suma de las líneas de impuesto es exactamente el IVU de la factura y cada TRNS cuadra a 0.00. Además, el escritor manda cualquier diferencia residual al ítem de siempre (defensa).
- Todas las líneas de impuesto van a la **cuenta de impuesto** de Ajustes, con MEMO = INVITEM = el ítem, `TAXABLE` N y `EXTRA` `AUTOSTAX`.

## Cómo se probó

Resultados reales de esta tarea:

| Qué | Resultado |
|---|---|
| `dotnet build Teikem.sln -m:1` | Build succeeded, 0 errores |
| Suite completa `dotnet test Teikem.sln -m:1` (con `TEIKEM_TEST_SQLSERVER`, SQL Server local) | **Passed! Failed: 0, Passed: 7466, Skipped: 0, Total: 7466** (6 m 13 s), corrida después del último cambio de C# |
| Pruebas nuevas | 17 puras (`QuickBooksTaxSplitTests`: solo estatal, estatal + municipal, exento total, mapa parcial, sin mapa, IVU del envío con una tasa y con varias, kit, redondeo con centavos en juego y barrido de 429 montos, dos tasas con el mismo código, IVU manual y sin desglose, líneas que no suman, mismo ítem para dos componentes, archivo exacto con dos SPL, regresión «sin mapa idéntico» contra el texto del Lote 225, fusión y diferencia en el escritor, kit + envío cuadrado) y 4 con SQL real (`QuickBooksTaxByComponentSqlTests`: la sección corre dos veces y la columna queda NVARCHAR(2000) y mapeada; ajustes con catálogo, mensajes exactos, mayúsculas, "" quita, mapa vacío = NULL y bitácora `TENANT`; exportación de punta a punta con orden de venta, envío con IVU, factura emitida por BillingService: 4.03 → 3.68 + 0.35, TRNS y líneas de producto iguales, mapa parcial, y sin mapa el archivo idéntico byte por byte; IVU manual → 4.20 + 0.40 + IVU 0.30 y el aviso) — todas pasan |
| Humo `scripts/smoke-compras-quickbooks.sh http://localhost:5090` (API de pruebas sin Brevo, base `Teikem_l259`) | **exit 0** dos veces; la parte del Lote 259: «factura FAC-00003 emitida con IVU 2.42: sin mapa una línea IVU; con el mapa «Sales Tax Estatal=2.21 Sales Tax Municipal=0.21» que suman su IVU; todas las transacciones cuadran; 400 componente inexistente y nombre de 32; sin mapa el IIF es idéntico; ajustes restaurados» |
| `web-app`: `npm run check` | Primera corrida completa: pasa, **412 archivos, 4 286 pruebas**, build bien. Después del último ajuste de pantalla (bloque `qb-taxblock` y colores de los campos): tipos, paridad, índices, `tsc` y `oxlint` bien; vitest **4 285 pasan y 1 falla**: la conocida inestable `NewOrderScreen.test.tsx` («cuatro pasos con borrador…»), que **aislada pasa (7 de 7)**; `npm run build` bien |
| Playwright `lote259-quickbooks-ivu-componentes` (escritorio y móvil 360 px, API de pruebas sin correo) | **2 passed**; capturas miradas: filas de ~45 px, sin scroll horizontal a 360 px, claro y oscuro, es y en |
| Manual | `npm run check:parity` OK (171 archivos); `npm run help:index` regenerado; `helpIndexBuild.test.ts` pasa |

## Lo que NO se probó

- **Importar en un QuickBooks Desktop real** una factura con dos líneas de impuesto `AUTOSTAX`. No hay copia de la compañía en este entorno (pendiente igual que F-15 de las órdenes de compra). Ver la decisión 1.
- El humo `scripts/smoke-modificaciones-orden.sh` (el otro que exporta el IIF de facturas) **falla antes de llegar a QuickBooks**, en su paso «reversa mínima», con `422 «No se puede bajar MO1… a 3: ya salieron 4.»` contra una base recién creada; es ajeno a este lote (la regla `q < QtyShipped` es del Lote 249) y no se tocó. Por eso el caso del lote se puso, completo y autosuficiente, en `smoke-compras-quickbooks.sh`.
- No se corrió nada contra TEST ni producción, ni sobre las bases de la simulación; no se usó Brevo y el lote no manda correos.

## Decisiones a revisar (Luis)

1. **Dos líneas `AUTOSTAX` en la misma factura.** QuickBooks Desktop suele tener UN ítem de impuesto por factura (o un «Sales Tax Group» que agrupa varios). El archivo lleva una SPL por ítem, cada una con `EXTRA = AUTOSTAX`, como pidió Luis. Si al importarlo QuickBooks rechaza o recalcula, las alternativas (solo se cambia `QuickBooksIifWriter.TaxLines`/`WriteInvoice`) son: `AUTOSTAX` solo en la última línea, o crear en QuickBooks un grupo «Sales Tax PR» con los dos ítems. Hay que probarlo con la copia de la compañía.
2. **Redondeo por residuo mayor** (el mismo del desglose del correo del Lote 243) en lugar de «el último componente absorbe la diferencia»: reparte los centavos sobrantes a quien tiene la fracción mayor. Nunca pierde ni inventa centavos.
3. **IVU del envío**: se reparte con la tasa de los productos solo cuando hay una sola (tasa, porcentaje); con varias va completo al ítem de siempre y la lista avisa. Alternativa: repartirlo con la tasa por omisión vigente el día de la factura.
4. **El IVU manual nunca se reparte**, aunque su porcentaje sea igual al de la tasa (decisión del encargo: lo manual va a la línea única).
5. **Factura cuyas líneas no suman su IVU** → todo a la línea de siempre (como antes), con aviso.
6. **El catálogo de componentes** son los códigos de TODAS las tasas de la compañía (vigentes o cerradas), con el nombre y porcentaje de la tasa más reciente: una factura vieja con una tasa cerrada también se reparte.
7. **Sin aviso por componente sin ítem** (mapa parcial): se tomó como configuración deliberada; solo se avisa lo «sin desglose».
8. **El mismo permiso de siempre**: leer con `sales.quickbooks.view` o `admin.tenant`, cambiar con `admin.tenant`. Auditoría automática de `Tenant` (`AuditLog` con `QuickBooksTaxItemsJson`).
9. **Estilo de los campos de las tablas** del panel de QuickBooks: ahora usan los colores del tema (en oscuro salían blancos también en la tabla de términos, que es del Lote 225).

## Cómo se aplica

`dotnet run --project src/Teikem.Api -- db-update` (con simulación y respaldo, como siempre) aplica la sección «2026-12-08 — Lote 259» del final de `Diseño/logistica-db-update.sql`:

```sql
IF COL_LENGTH(N'dbo.Tenant', N'QuickBooksTaxItemsJson') IS NULL
    ALTER TABLE dbo.Tenant ADD QuickBooksTaxItemsJson NVARCHAR(2000) NULL;
GO
```

Sin datos: cada compañía queda sin mapa (IIF idéntico al de hoy) hasta que el administrador llene «Ítem de impuesto por componente».
