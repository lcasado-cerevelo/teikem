# Lote 277 — Precio por paquete en la oferta y descuento por renglón

Fecha: 2026-12-30. Pedido de Luis. Es la **Parte 3** de `docs/empaques-y-venta-por-paquete-diseno.md` (secciones 5, 8.3 y 9.3), la última del diseño: la parte 1 fue el Lote 274, la parte 4 el Lote 275 y la parte 2 el Lote 276. Se trabajó en `master`, en cinco entregas: servidor (`61f549b` y los arreglos de la revisión, `78947fd`), app del vendedor y portal del cliente (`b94d706`) y web (`e3ee518` y `99e4315`); el contrato del API y los tipos se regeneraron en `e2634fb`.

## 1. Qué se construyó

**Cada renglón de una oferta dice cómo se vende.** Hay tres formas:

| Forma | Qué se escribe | Cómo se vende |
|---|---|---|
| Suelto | Solo el precio por unidad | Cualquier cantidad a ese precio |
| Suelto o por paquete | Precio por unidad y «Paquete de» N con su precio | Las sueltas al precio por unidad; cada paquete completo al precio del paquete |
| Solo por paquete | Lo mismo, con la casilla «Solo por paquete» | De N en N |

**El renglón del pedido es uno solo.** Va al precio por unidad y el ahorro sale como **descuento por paquete** del renglón completo. Ejemplo (unidad a $2.00, paquete de 3 por $5.00): 7 unidades = 7 × $2.00 = $14.00, descuento −$2.00 (2 paquetes), **neto $12.00**. El impuesto se calcula sobre el neto. La factura, la nota de crédito, la devolución, el documento de despacho, el PDF y el correo del pedido, el portal del cliente y el archivo de QuickBooks llevan el mismo descuento.

**Base de datos** (sección «2026-12-30 — Precio por paquete en la oferta, con descuento por renglón» al final de `Diseño/logistica-db-update.sql`; idempotente):
- `dbo.OfferItem.PackQty`, `PackPrice` (el precio **total** del paquete) y `PackOnly`, con `CK_OfferItem_Pack` y `CK_OfferItem_PackOnly`. El porcentaje no se guarda.
- `dbo.SalesOrderLine.DiscountAmount` y la **copia** del paquete con que se calculó (`PackQty`, `PackPrice`, `PackOnly`): la oferta puede cambiar o vencer y el pedido, su factura y su devolución siguen con la copia.
- `dbo.InvoiceLine.DiscountAmount` y `OriginalDiscountAmount`; `dbo.CreditNoteLine.DiscountAmount`. `InvoiceLine.LineTotal` pasa a restar el descuento.
- `dbo.Tenant.QuickBooksDiscountItem` y `QuickBooksDiscountAccount`; `dbo.Invoice.QuickBooksDiscountItem`.
- Paso de los datos, **una sola vez**: los productos «solo por paquete» que ya estaban en una oferta (también vencida o desactivada) quedan «solo por paquete» en esa oferta, con las mismas unidades y al mismo precio.
- Todo lo que ya existía queda con descuento 0: **ningún total cambia**. Sin permisos nuevos.

**Servidor:**
- Reglas puras nuevas en `PackPriceRules`: lo que cuestan *q* unidades, el descuento del renglón, el amarre precio y porcentaje, las validaciones, la factura parcial y la devolución.
- **Se compara siempre el precio por unidad.** Si gana la oferta, manda su forma de venta aunque la lista exija otra; si gana una lista, la oferta no interviene. Un precio escrito a mano, un kit y un precio propio del cliente o de la cadena no llevan descuento por paquete.
- Todas las sumas de cantidad por precio restan el descuento: pedido, factura, nota de crédito, cuentas por cobrar, análisis de ventas, consignación, portal, PDF y correo del pedido y documento de despacho.
- **Factura parcial**: cada factura cobra lo que cuesta lo facturado hasta ahora menos lo ya cobrado. **Devolución**: se acredita lo pagado menos lo que cuesta lo que el cliente se queda.
- API: `packQty`, `packPrice`, `packOnly` y `clearPack` en los renglones de la oferta; `lineAmount`, `discountAmount`, `packQty` y `packPrice` en las líneas del pedido; `lineAmount` y `discountAmount` en las líneas de factura, de nota de crédito, del portal y del documento de despacho.
- Aviso nuevo en la ficha de la oferta (no bloquea): `OFFER_PACK_LOSES_TO_LIST`.
- **QuickBooks**: el descuento sale como un renglón aparte, con el ítem y la cuenta de Ajustes. Una factura sin descuento sale idéntica a antes.
- Exportación de facturación: columna opcional `LINE_DISCOUNT`.
- El shopper de la oferta anuncia «Se vende por … de N unidades» cuando **la oferta** vende el renglón solo por paquete, no cuando lo dice la ficha del producto.
- Mensajes nuevos, con su inglés en `Localization/en/venta-por-paquete.json`.

**Web:**
- **Ficha de la oferta**: columna **«Precio por paquete»** en los renglones, con el botón **Poner paquete** o el lápiz, que abren la ventana **«Precio por paquete: {SKU}»** (Precio por unidad, Paquete de, Precio del paquete, % de descuento y Solo por paquete). La misma entrada en la fila para agregar un producto y en **Agregar varios productos**.
- **Pedido** (pedido guiado, formulario, «Modificar la orden», adición y lo «por confirmar»): bajo cada renglón, «7 × $2.00 = $14.00 · Descuento por paquete −$2.00 (2 paquetes) · Neto $12.00». El carrito dice **«Ahorra $4.00»** y el resumen separa **Importe**, **Descuento por paquete** y **Subtotal**.
- **Orden, factura y nota de crédito**: columnas **Importe**, **Descuento** y **Neto** cuando algún renglón lleva descuento.
- **Nota de crédito a mano**: avisa que el sistema calcula el monto exacto al guardar, y al aprobar dice si el total cambió.
- **Documento de despacho impreso**: columnas Descuento y Neto y, en los totales, Importe y Descuento por paquete.
- **Ajustes → Operación → QuickBooks**: **Ítem de descuento** y **Cuenta de descuentos**.

**App del vendedor (`app-movil`):** bajo el precio, «3 por $5.00»; en el renglón, Importe, Descuento por paquete (con «Paquetes completos: 2») y Neto; en el resumen, **Importe** y **Ahorro por paquete**. Calcula el mismo neto que el servidor, con y sin conexión.

**Portal del cliente (`app-cliente`):** el cliente ve el descuento en su pedido (columnas **Descuento por paquete** y **Neto**) y en su factura.

## 2. Cómo se probó

| Qué | Resultado |
|---|---|
| Suite completa del servidor (`dotnet test`) | **8 627 pasan y 8 fallan.** Las 8 son las de la línea base, anteriores al lote y sin tocar: 4 de `OfferFlyerPdfTests`, 3 de `SalesOrderPdfTests` y 1 de `Lote263DispatchZonesSqlTests` |
| Casos O1 a O21 del diseño | En `PackPriceRulesTests`, `PackPriceSqlTests` y `Lote266SalesOfflineSqlTests` |
| Regresión de la revisión | 13 pruebas en `PackPriceReviewSqlTests` |
| Pruebas de propiedad al azar | Facturas parciales y devoluciones, con precios de 2, 3 y 4 decimales |
| Web: `npm run check` | Completo en verde: 455 archivos de prueba, 4 689 pruebas y build |
| Web: recorrido `web-app/e2e/precio-por-paquete-oferta.spec.ts` (O22, O23 y O16d) | 12 de 12 |
| Web: recorrido `web-app/e2e/precio-por-paquete-pedido.spec.ts` (O1, O3, O9, O10, O11, O14, O15, O16, O24 y el 422 de la factura en borrador) | 10 de 10 |
| Web: recorrido `web-app/e2e/venta-por-paquete.spec.ts` | 10 de 10 |
| Capturas `docs/manual/frontend/img/precio-paquete-oferta-*.png` y `precio-paquete-pedido-*.png` | Miradas |
| App del vendedor: tipos, pruebas y paridad de idiomas | En verde. Mismo neto que el servidor con y sin conexión, probado por sus reglas |
| App del vendedor: recorrido visual a 360 px | Hecho con un API simulado |
| Portal del cliente (`app-cliente`): tipos y pruebas | Tipos sin errores y 342 pruebas pasan (5 nuevas, caso O26) |

Los recorridos de la web se corrieron contra un API de pruebas sin correo.

**Revisión.** Dos revisores independientes miraron el lote: uno el dinero y otro la conformidad con el diseño y los datos en producción. **No hallaron defectos graves.** Hallaron 7 medios y 11 menores, que se corrigieron en `78947fd` (la lista está en ese commit). Sus comprobaciones al azar:
- 200 000 casos de resolución de precio contra una versión aparte del orden de la sección 4.5 del diseño: 0 diferencias.
- 200 000 documentos de impuesto sin períodos parciales: iguales que antes.

**No se probó:**
- La app del vendedor y el portal en un **teléfono** ni en un **emulador**. La sincronización real (caso O25, «al sincronizar») queda para el dueño.
- **Importar el archivo IIF** con el renglón de descuento en un QuickBooks real.
- El **PDF de la factura**: no existe, ni en el servidor ni en la web (caso O19 solo se cumple para el PDF del pedido).
- El error «Acredite primero la devolución en la factura {n}…» no se provocó en pantalla; está cubierto por las pruebas del servidor.

## 3. Decisiones a revisar por Luis

a. **Cerrar con faltante: la orden sigue mostrando lo pedido.** Un pedido de 7 que se cierra en 5 se factura en el neto correcto ($9.00), pero la orden sigue mostrando 7 con su descuento, porque una línea cerrada conserva su cantidad.
b. **Cuando completar el paquete cuesta menos que llevarlo incompleto, la fórmula se recorta.** Ejemplo: 12 por $21.60 con la unidad a $2.00 (11 sueltas costarían $22.00). Para que ningún renglón salga negativo, una devolución puede acreditar $0.00, y facturar antes de cerrar con faltante cobra menos que cerrar primero.
c. **Ajuste manual del monto en una factura: conserva el descuento calculado.** Bajar el monto y volverlo a subir deja la línea como estaba; el descuento nunca pasa del importe.
d. **Nota de crédito a mano sobre un renglón con descuento.** Se rechaza (422) si el descuento que se pierde está en otra factura; y la devolución se rechaza (422) si hay una factura en borrador del mismo renglón.
e. **La nota en borrador se recalcula al aprobarla.** Quien aprueba puede ver un total distinto del que vio quien la guardó (la pantalla lo avisa).
f. **Decimales del descuento.** El de la factura y el de la nota van con 4 decimales; el del pedido, con 2.
g. **Lo «por confirmar» conserva la copia de su paquete**, y confirmar todo lo pendiente no revisa los múltiplos de hoy. Un **borrador** que se vuelve a guardar sí se reprecia con lo de hoy. Esto cambia la decisión i del Lote 276.
h. **Kits de oferta sin precio por paquete.** Un kit «solo por paquete» no puede exigir múltiplos en una oferta nueva; los que ya estaban en una oferta sí, por el paso de datos.
i. **Paso de datos.** Los productos «solo por paquete» que estaban en ofertas (también vencidas) quedan «solo por paquete» en ellas, al mismo precio.
j. **El paquete se edita en una ventana por renglón**, no en la tabla.
k. **`lineSubtotal` del API es ahora el neto**; el importe es `lineAmount`. Sin descuento los dos son iguales.
l. **El formato estándar de exportación de facturación no trae el descuento.** La columna `LINE_DISCOUNT` es opcional; `LINE_SUBTOTAL` ya va con el descuento restado.
m. **QuickBooks: ítem «Discount» y cuenta de descuentos configurables.** El archivo crea el ítem cuando hace falta.
n. **La cuenta del descuento está copiada** en el servidor, en la web y tres veces en la app del vendedor. Un cambio en la fórmula hay que hacerlo en los cinco sitios.

## 4. Problemas anteriores al lote que la revisión destapó

No son de este lote y **no se tocaron**. Quedan anotados para decidir aparte:

- **Con «los precios incluyen impuesto», la factura suma el IVU otra vez.** Un pedido de $14.00 se factura en $15.44. El ajuste viene apagado.
- **`BillingRules`: lo devuelto y acreditado se vuelve a restar de lo facturable.** En un pedido de 7: se facturan 4, se devuelve 1 y se despachan 3 más; solo deja facturar 2.
- **Una línea facturada a $0.00 no se puede acreditar.**

## 5. Para el despliegue

- **Antes de actualizar**, contar en producción los productos con unidad de empaque y `PackQty` vacío.
- **Detener el API antes de `db-update`.** El API anterior sobre la base nueva viola `CK_Product_SellByPack`.
- Las secciones del 2026-12-30 de `Diseño/logistica-db-update.sql` se aplican **solo con `db-update`**, que corre el archivo entero en una transacción. No se corren a mano, lote por lote.

## 6. Qué quedó fuera

- La prueba en teléfono o emulador, con y sin conexión.
- La importación del archivo en un QuickBooks real.
- El PDF de la factura (no existe).
- Precio por paquete en los kits de oferta (decisión del diseño, 5.5).
- Los textos del shopper siguen siendo libres: el «3 x $5» se escribe a mano en los textos del renglón.
- Las 8 pruebas del servidor que ya fallaban y los tres problemas de la sección 4.

## 7. Documentación

- Manual: [47 §12](manual/47-precios-y-ofertas.md) (las tres formas de venta, validaciones, aviso y casos de borde), [18 §35](manual/18-ordenes-de-venta.md) (el descuento en la orden), [48 §15](manual/48-pedido-guiado.md) (el pedido guiado), [45 §5](manual/45-app-movil.md) y [75 §13](manual/75-ventas-sin-conexion.md) (app del vendedor), [19 §7](manual/19-facturacion.md) (factura, ajuste manual y notas de crédito), [20 §6](manual/20-devoluciones-de-venta.md) (devoluciones), [49 §11](manual/49-quickbooks.md), [73 §13](manual/73-tablero-y-documento-de-despacho.md), [77 §9](manual/77-pdf-de-la-orden-de-venta.md), [81 §9](manual/81-shopper-de-la-oferta.md) y, para el cliente, [67 §6](manual/67-portal-mis-pedidos.md) y [37 §8](manual/37-portal-facturas-avisos-comprobante.md).
- Pantallas: [L277](manual/frontend/l277-precio-por-paquete-en-la-oferta.md).
- FAQ: secciones «Lote 277 — Precio por paquete en la oferta y descuento por renglón» y «Lote 277 — El descuento por paquete en mi pedido y mi factura» en `docs/manual/faq.md`.
- Todo con su versión en `docs/manual/en` y los índices de Kemi regenerados.
