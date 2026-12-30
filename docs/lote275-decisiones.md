# Lote 275 — Exención temporal del IVU por componente: estatal o municipal

Fecha: 2026-12-30. Pedido de Luis. Es la **Parte 4** de `docs/empaques-y-venta-por-paquete-diseno.md` (secciones «5 bis», 8.4 y «9.3 bis»). La parte 1 (empaques del producto) fue el Lote 274; las partes 2 (venta por paquete en los precios) y 3 (precio por paquete en la oferta) **no** son de este lote. Se trabajó en `master`, en dos entregas: servidor (`ba77df3`) y web (`6d6ef02`).

## 1. Qué se construyó

**Un período de exención por temporada puede eximir todo el IVU o solo una parte** (el estatal o el municipal). Lo demás del período ya existía desde el Lote 248: vigencia entre dos fechas, todos los productos o categorías y productos escogidos, pantalla **Contabilidad → Impuestos → «Exención por temporada»**, permiso `tax.manage` y módulo `TAX`.

Ejemplo, con la tasa IVU 11.5 % = Estatal 10.5 % + Municipal 1 % y una línea de $100.00: con el estatal exento paga **$1.00** (1 %); con el municipal exento paga **$10.50** (10.5 %).

**Base de datos** (sección «2026-12-30 — Exención temporal del IVU por componente» al final de `Diseño/logistica-db-update.sql`; solo agrega, idempotente):
- `dbo.TaxExemptionPeriod.TaxScope` (`ALL` por omisión, o `COMPONENTS`) y `ComponentCodes` (códigos de componente en mayúsculas, ordenados y separados por coma; el mismo formato de la exención del cliente), con `CK_TaxExemptionPeriod_TaxScope`.
- Los períodos que ya existían quedan en `ALL`: **ningún impuesto cambia**.
- Sin columnas nuevas en la línea de la orden: ya guardaba el motivo y el porcentaje cobrado. Sin permisos nuevos.

**Servidor:**
- El cálculo lleva los componentes exentos **por línea** y los une con la exención parcial del cliente. Si la unión es toda la tasa, la línea sale sin IVU; si es una parte, paga el resto.
- Motivo nuevo de la línea: `EXEMPT_PRODUCT_PERIOD_PARTIAL`. En el desglose, el componente exento va en 0.
- Con redondeo por documento, el reparto por componente se hace por grupo de líneas con los mismos exentos: la suma de los componentes es exactamente el IVU del documento.
- API de períodos: `taxScope` y `componentCodes` en el alta, la edición y la respuesta. Validaciones con los mensajes de la exención del cliente, más uno nuevo: `La tasa por omisión ({tasa}) no tiene el componente «{código}».` Aviso nuevo del cálculo: `El período de exención «{nombre}» nombra el componente {código}, que la tasa vigente no tiene: no cambió el impuesto.` Los dos con su inglés en `Localization/en/exencion-temporal-por-componente.json`.
- El IVU del envío no se mezcla con el componente que queda: va en su renglón «IVU del envío» en el PDF, el correo y el documento de despacho, y sin desglose en QuickBooks.
- `openapi.json` y los tipos de la web, el aparato y el portal regenerados.

**Web:**
- Ventana del período: bloque **«Qué se exime»** con **«Todo el IVU»** (por omisión) o **«Solo estos componentes»**, con una casilla por componente de la tasa por omisión y su porcentaje («Estatal (10.5 %)», «Municipal (1 %)»). Un período ya empezado lo muestra en solo lectura.
- Lista de períodos: columna **«Qué se exime»** («Todo el IVU» o «Solo: Estatal»).
- **Simulador**: campo **«Producto de la línea N (opcional)»**; con el producto, el resultado dice «Exención temporal parcial», «Se cobró el 1 %», «Período: {nombre}» y «Estatal: exento (período de exención) · Municipal: $1.00».
- **Orden de venta**: la línea lleva la etiqueta **«Exención temporal parcial»** y la columna Impuesto muestra el porcentaje cobrado bajo el monto. **Factura**: el porcentaje bajo el impuesto de cada línea.
- De paso: las casillas de componentes de la exención del cliente y las del período comparten un solo componente (`ComponentChecks`), y el recorrido de empaques en almacén da precio de venta a sus productos, con lo que el despacho de la orden de venta del Lote 274 ya corre contra el API real.

## 2. Cómo se probó

| Qué | Resultado |
|---|---|
| Pruebas nuevas del servidor (casos I1 a I19 del diseño) | **28 pasan**: `TaxPeriodComponentRulesTests`, `TaxPeriodComponentServiceTests` y `TaxPeriodComponentSqlTests` |
| Suite completa del servidor (`dotnet test`) | Fallan solo las **8 de la línea base**, anteriores al lote y sin tocar: 4 de `OfferFlyerPdfTests`, 3 de `SalesOrderPdfTests` y 1 de `Lote263DispatchZonesSqlTests` |
| Web: `npm run check` | Completo en verde: 451 archivos de prueba, 4 617 pruebas y build |
| Web: recorrido `web-app/e2e/ivu-exencion-por-componente.spec.ts` (I20 e I21) | Pasa en escritorio y a 360 px, en español e inglés, en claro y oscuro, contra un API de pruebas sin correo |
| Capturas `docs/manual/frontend/img/ivu-componente-*.png` | Miradas: lista, período nuevo, período ya empezado, simulador y pedido |
| Web: recorrido `web-app/e2e/empaques-en-almacen.spec.ts` (pendiente del Lote 274) | 10 de 10, con el despacho de la orden de venta |

**No se probó de punta a punta:**
- El **PDF** de la orden, el **correo** y el **documento de despacho** con el motivo nuevo. Solo se probó la regla del desglose.
- El archivo de **QuickBooks**. Solo se probó por regla y por SQL.

## 3. Decisiones a revisar por Luis

a. **El período y la exención parcial del cliente se suman.** Período que exime el estatal + cliente con exento el municipal = la línea no paga IVU. Dos períodos traslapados con componentes distintos también se suman.
b. **El pedido no muestra el nombre del período.** Muestra «Exención temporal parcial» y el porcentaje cobrado; la línea no guarda el nombre. El nombre sale en el Simulador.
c. **El IVU del envío no se reparte entre estatal y municipal** cuando un período parcial cubre productos del pedido. Va en su renglón «IVU del envío», y en QuickBooks con el ítem de IVU de siempre (sin desglose).
d. **La factura no recalcula.** Un pedido hecho dentro del período conserva su exención aunque se facture después: vale la fecha en que se creó el pedido.
e. **Ya empezado el período, no se puede cambiar lo que se exime** (409). Solo la fecha final, o darlo de baja.
f. **Cada componente debe existir en la tasa por omisión** de la compañía. Si no, el período no se guarda (400).
g. **Un cliente con exención total dentro de un período parcial queda como exento del cliente**, con su certificado.
h. **El Simulador ganó un producto opcional por línea**, para que mire los períodos. Sin producto, el simulador calcula como antes.
i. **Las notas de crédito no muestran el porcentaje cobrado.**
j. **La app del vendedor sin conexión no conoce los períodos.** El IVU que muestra es estimado; el definitivo lo pone el servidor.

## 4. Qué quedó fuera

- Las partes 2 y 3 del diseño (venta por paquete en los precios y precio por paquete en la oferta).
- La prueba de punta a punta del PDF, el correo, el documento de despacho y QuickBooks con el motivo nuevo.
- El nombre del período en el pedido, el PDF y el correo (el diseño lo proponía; ver la decisión b).
- El porcentaje cobrado en las notas de crédito.
- Los períodos en la app del vendedor sin conexión.
- Las 8 pruebas del servidor que ya fallaban: no son de este lote.
- Capturas de la factura y de los documentos (PDF, correo, despacho) con la exención parcial.

## 5. Documentación

- Manual: [56 §5 — Exención de producto por temporada](manual/56-documentos-vigencia-ivu.md#5-exención-de-producto-por-temporada) (apartado «Qué se exime», cálculo con ejemplos, suma con el cliente, envío, factura y QuickBooks, validaciones y preguntas), [17 — Impuestos](manual/17-impuestos.md) (qué paga impuesto, simulador y aviso del cálculo), y notas en los capítulos 18, 19, 49, 73, 75 y 77.
- Pantallas: [L275](manual/frontend/l275-exencion-ivu-por-componente.md). Además se completó [L274](manual/frontend/l274-empaques-del-producto.md) con las capturas de la ficha del producto, la lista y el despacho de la orden de venta.
- FAQ: sección «Lote 275 — Exención temporal del IVU por componente: estatal o municipal» en `docs/manual/faq.md`.
- Todo con su versión en `docs/manual/en` y los índices de Kemi regenerados.
