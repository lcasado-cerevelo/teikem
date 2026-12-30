# Lote 276 — Venta por paquete en los precios y precio propio por cliente y cadena

Fecha: 2026-12-30. Pedido de Luis. Es la **Parte 2** de `docs/empaques-y-venta-por-paquete-diseno.md` (secciones 4, 8.2 y 9.2). La parte 1 (empaques del producto) fue el Lote 274 y la parte 4 (exención temporal del IVU) el Lote 275; la parte 3 (precio por paquete en la oferta) **no** es de este lote. Se trabajó en `master`, en cuatro entregas: servidor (`92220af`), app del vendedor (`f182cae`) y web (`87118f9` y `542967c`); el contrato del API y los tipos se regeneraron en `2990c24`.

## 1. Qué se construyó

**«Se vende solo por paquete» dejó de ser un dato del empaque y pasó a ser una regla del precio**, con su propia cantidad («un paquete son 6 unidades»). Vive donde vive el precio: en la ficha del producto, junto al precio de venta, y en cada renglón de lista de precios y de precio especial. Al pedir, **la regla sale de donde sale el precio**.

**El cliente y la cadena tienen un ajuste nuevo**: **«Precio más bajo»** (por omisión, como siempre) o **«Precio del cliente»** / **«Precio de la cadena»**. Con el segundo, lo que está en su lista se cobra a ese precio aunque haya otro más bajo o una oferta.

Ejemplo de la regla: la lista del cliente trae el producto a $2.00 sin regla y la lista general a $1.80 con paquete de 6. Gana la general: $1.80 y se pide de 6 en 6. Si la del cliente baja a $1.70, gana la del cliente: $1.70 y se pide suelto.

**Base de datos** (sección «2026-12-30 — Venta por paquete en los precios y «precio propio»» al final de `Diseño/logistica-db-update.sql`; idempotente):
- `dbo.Product.SalePackQty`: unidades del paquete de venta de la ficha. `CK_Product_SellByPack` se reemplaza conservando el nombre: antes exigía el empaque, ahora exige la cantidad de venta.
- `dbo.PriceListItem.SellByPack` y `SalePackQty`, con `CK_PriceListItem_SalePack`.
- `dbo.Client.PricePolicy` y `dbo.ClientChain.PricePolicy` (`LOWEST` por omisión, u `OWN`), con sus `CHECK`.
- Paso de los datos, **una sola vez** al crear las columnas: los productos que ya se vendían por paquete quedan con la cantidad de su empaque, y sus renglones de lista heredan esa regla. Todos los clientes y cadenas quedan en `LOWEST`: **ningún precio cambia**.
- Sin permisos nuevos.

**Servidor:**
- La resolución del precio aplica el mismo orden en `OfferRules` y en `PriceListRules` (sección 4.5 del diseño): precio propio del cliente, precio propio de la cadena, el más bajo de los que apliquen y, si no hay ninguno, el precio de la ficha. El precio resuelto lleva su regla de venta.
- El pedido, las modificaciones, la adición, lo «por confirmar», el catálogo y la descarga sin conexión leen la regla del precio resuelto; ya no leen el empaque del producto.
- API: `sellByPack` y `salePackQty` en productos, renglones de lista y precios especiales; `pricePolicy` en el perfil del cliente y en la cadena; `sellByPack` y `salePackQty` en el catálogo del pedido, en `linePrices` y en la descarga del vendedor.
- Avisos nuevos (no bloquean): `OWN_ABOVE_GENERAL` (el precio propio sale más caro que la lista general y se cobra igual) y `OWN_PRICE_POLICY` (en la ficha de la oferta: a qué clientes y cadenas no les aplica).
- Importación y exportación de productos con el campo `salePackQty`.
- El shopper de la oferta usa la cantidad de la regla de venta de la ficha.
- Las líneas de recibo, conteo, aviso de salida, recolección y documento de despacho traen su empaque en la respuesta: la ayuda de empaque de esas pantallas ya no necesita `inventory.view`.
- Se eliminó el mensaje «Para venderse solo por paquete, el producto debe tener un empaque con sus unidades (mayor que 0).». Mensajes nuevos, con su inglés en `Localization/en/venta-por-paquete.json`.

**Web:**
- **Ficha del producto**: la casilla «Se vende solo por paquete» salió del bloque **Empaque** y está en **Precios**, junto al precio de venta, con el campo **«Unidades del paquete de venta»**.
- **Listas de precios**: columna **«Por paquete»** en cada renglón (casilla y cantidad) y los mismos dos campos al agregar un renglón. Al escoger el producto se propone la regla de su ficha.
- **Precios especiales** (ficha del cliente y de la cadena): los mismos campos al agregar y al cambiar, y la columna «Por paquete» («Paquete de 6» o «—»).
- **Ficha del cliente y de la cadena**: arriba del panel «Precios especiales», **«Precio que se le da al cliente»** / **«Precio que se les da a los clientes de la cadena»**, con su botón **Guardar**.
- **Ficha de la oferta**: el aviso de a quién no le aplica, con cada cliente o cadena y el precio que se le cobra.
- **Pedido** (pedido guiado, formulario de la orden, «Modificar la orden», adición y «Confirmar» lo pendiente): casillas **Paquetes** y **Unidades** amarradas, con + y − de paquete en paquete.
- **Documento de despacho impreso**: bajo la cantidad, el equivalente en el empaque de despacho («= 3 × Paquete de 6», «+ 2 sueltas»).

**App del vendedor (`app-movil`):**
- Las mismas casillas **Paquetes** y **Unidades** en el paso de productos, la tarjeta de oferta, el carrito y «Cambiar el pedido».
- La regla por cliente con y sin conexión: la descarga trae la regla de cada precio del cliente.
- Al actualizar la app, el catálogo descargado se baja **completo** otra vez en cuanto hay señal.

## 2. Cómo se probó

| Qué | Resultado |
|---|---|
| Suite completa del servidor (`dotnet test`) | **8 570 pasan y 8 fallan.** Las 8 son las de la línea base, anteriores al lote y sin tocar: 4 de `OfferFlyerPdfTests`, 3 de `SalesOrderPdfTests` y 1 de `Lote263DispatchZonesSqlTests` |
| Casos V1 a V11 y P1 a P8 del diseño | En `SalePackPricingRulesTests`, `SalePackPricingSqlTests` y las pruebas adaptadas (`SalesPackRulesTests`, `SalesPackSqlTests`, `Lote266SalesOfflineSqlTests` y otras). P8 en el portal **no aplica**: el portal no toma pedidos |
| Web: `npm run check` | Completo en verde: 452 archivos de prueba, 4 636 pruebas y build |
| Web: recorrido `web-app/e2e/venta-por-paquete-precios.spec.ts` (V12, V13, P9 y P10) | 12 de 12 |
| Web: recorrido `web-app/e2e/venta-por-paquete.spec.ts` (V3, V4, V5, V5b, V14 y V15) | 10 de 10 |
| Web: recorrido `web-app/e2e/empaques-en-almacen.spec.ts` | 10 de 10 |
| Capturas `docs/manual/frontend/img/venta-paquete-precios-*.png` y `venta-paquete-pedido-*.png` | Miradas |
| App del vendedor: tipos, pruebas y paridad de idiomas | Tipos sin errores, 22 suites de pruebas pasan y la paridad de idiomas pasa |
| App del vendedor: recorrido visual a 360 px | Hecho con un API simulado |

Los recorridos de la web se corrieron contra un API de pruebas sin correo.

**No se probó:**
- La app del vendedor en un **teléfono** ni en un **emulador** (caso V16). El modo sin conexión en pantalla y la sincronización real quedan para el dueño.

## 3. Decisiones a revisar por Luis

a. **Los renglones de lista que ya existían heredaron la regla.** Si el producto se vendía «solo por paquete», todos sus renglones de lista quedaron con la regla y el mismo múltiplo. Sin eso, esos productos habrían empezado a venderse sueltos cuando el precio saliera de una lista.
b. **Un renglón de lista nuevo nace suelto.** La web propone la regla de la ficha del producto al escogerlo y se puede cambiar antes de agregar; por el API, sin `sellByPack` el renglón queda suelto.
c. **Precio escrito a mano: manda la regla del precio que habría ganado.** Escribir otro precio en la línea no cambia cómo se pide.
d. **A un cliente en precio propio no se le anuncia la oferta como promoción en el catálogo**, en los productos que están en su lista. La oferta no le aplica, así que no se le muestra.
e. **El ajuste del cliente se cambia con `clients.update` y el de la cadena con `sales.chain`**, no con `sales.pricelist`. La ventana «Nueva cadena» no lo pide: la cadena nace en «Precio más bajo» y se cambia en su ficha.
f. **En la app y en el pedido guiado la línea arranca vacía** y el primer «+» pone 1 paquete. El diseño decía «arranca en 1 paquete»; así no se agrega nada al carrito sin que el vendedor lo pida. En el formulario de la orden, al escoger el producto sí arranca en un paquete.
g. **La oferta vendía suelto: resuelto en el Lote 277.** Al cerrar este lote, un producto «solo por paquete» cuya oferta ganaba se pedía suelto, porque la oferta no tenía forma de venta, y el shopper podía anunciar «se vende por paquete». Desde la parte 3 ([Lote 277](lote277-decisiones.md)) cada renglón de la oferta dice cómo se vende (suelto, suelto o por paquete, o solo por paquete), y los productos «solo por paquete» que ya estaban en una oferta quedaron «solo por paquete» en ella, al mismo precio.
h. **Un APK anterior del vendedor, sin conexión, usa la regla general**, no la del cliente. Si no coincide, el servidor rechaza el pedido al sincronizar con el mensaje de múltiplos. Se corrige al instalar la versión nueva.
i. **Confirmar lo «por confirmar»: corregido en el Lote 277.** Al cerrar este lote usaba la regla de hoy, no la del día del pedido. Desde la corrección de la revisión de la parte 3 ([Lote 277](lote277-decisiones.md)) la línea confirmada conserva el paquete (unidades, precio y «solo por paquete») con que se pidió.
j. **Importar y exportar listas de precios no existe en el API**: no se construyó. El diseño lo mencionaba para la casilla.
k. **El despacho desde la orden de venta todavía lee el empaque del producto** (`inventory.view`). Recibo, conteo, aviso de salida y recolección ya no lo necesitan.
l. **Se eliminó el mensaje «Para venderse solo por paquete, el producto debe tener un empaque…»**: la regla ya no depende del empaque. Un programa anterior que manda `sellByPack` sin `salePackQty` usa las unidades del empaque de recibo; si el producto no tiene empaque, recibe «Indique cuántas unidades trae el paquete de venta.».

## 4. Qué quedó fuera

- La parte 3 del diseño (precio por paquete en la oferta y descuentos por renglón): se construyó después, en el [Lote 277](lote277-decisiones.md).
- La prueba de la app del vendedor en un teléfono o emulador, con y sin conexión.
- Importar y exportar listas de precios (decisión j).
- El empaque en la línea del despacho desde la orden de venta (decisión k).
- El caso P8 en el portal del cliente: el portal no toma pedidos.
- Las 8 pruebas del servidor que ya fallaban: no son de este lote.
- Capturas en inglés de tres pantallas del pedido (formulario de la orden, «Modificar la orden» y tarjeta de oferta): el recorrido las sacó solo en español (anotadas en `docs/manual/en/captures-pending.md`).
- Las capturas de la ficha del producto del Lote 274 (`empaques-producto-*`) eran anteriores a este lote y mostraban la casilla al final del bloque Empaque: se volvieron a sacar el 2026-12-30 (cierre del Lote 277) y ya no la muestran.

## 5. Documentación

- Manual: [06 — Se vende solo por paquete](manual/06-inventario-y-almacen.md#empaque-del-producto-2026-10-09) (la casilla en Precios, con sus unidades), [47 §11](manual/47-precios-y-ofertas.md) (la columna «Por paquete», el precio propio, el orden en que se resuelve el precio, ejemplos y avisos), [55 §14](manual/55-precios-especiales-y-ofertas.md) (precios especiales y el ajuste en la ficha), [53 §12](manual/53-cadenas.md) (el ajuste de la cadena), [18 §34](manual/18-ordenes-de-venta.md) (de dónde sale la regla en la orden), [48 §14](manual/48-pedido-guiado.md) (Paquetes y Unidades), [45](manual/45-app-movil.md), [73](manual/73-tablero-y-documento-de-despacho.md) (el equivalente en el documento impreso) y notas en los capítulos 02, 40, 71, 75 y 81.
- Pantallas: [L276](manual/frontend/l276-venta-por-paquete-en-los-precios.md).
- FAQ: sección «Lote 276 — Venta por paquete en los precios y precio propio por cliente y cadena» en `docs/manual/faq.md`.
- Todo con su versión en `docs/manual/en` y los índices de Kemi regenerados.
