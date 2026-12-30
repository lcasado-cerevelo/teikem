# Precio por paquete en la oferta y descuento por renglón (pantallas, Lote 277)

Para el personal. Las reglas, el API y los mensajes de error exactos están en [47 §12 — Precio por paquete en la oferta](../47-precios-y-ofertas.md#12-precio-por-paquete-en-la-oferta-lote-277-2026-12-30), [18 §35](../18-ordenes-de-venta.md#35-precio-por-paquete-de-la-oferta-el-descuento-del-renglón-lote-277-2026-12-30), [48 §15](../48-pedido-guiado.md#15-precio-por-paquete-de-la-oferta-en-el-pedido-lote-277-2026-12-30), [19 §7](../19-facturacion.md#7-descuento-por-paquete-en-la-factura-y-en-la-nota-de-crédito-lote-277-2026-12-30), [20 §6](../20-devoluciones-de-venta.md#6-devolver-un-renglón-con-descuento-por-paquete-lote-277-2026-12-30) y [49 §11](../49-quickbooks.md#11-el-descuento-por-paquete-en-el-archivo-lote-277-2026-12-30); aquí se ve dónde está cada cosa en la web. Las pantallas se recorrieron en escritorio y a 360 px, en tema claro y oscuro, sin desplazamiento de lado. Los datos de las capturas son de prueba. El ejemplo de siempre: unidad a $2.00, paquete de 3 por $5.00.

## Precios y ofertas › ventana de la oferta › Renglones

Contabilidad → Precios y ofertas → Ofertas → una oferta. Necesita `sales.pricelist`.

- La tabla de renglones tiene la columna nueva **«Precio por paquete»**, entre **Precio de oferta** y **Textos del shopper**.
- Renglón sin paquete: botón **Poner paquete**. Renglón con paquete: **«Paquete de 3 = $5.00»**, debajo «16.67 % menos; sin descuento serían $6.00», el **lápiz** para cambiarlo y, si aplica, el chip **«Solo por paquete»**.
- Un kit dice **«Kit: solo por unidad»**.
- La fila **Escoger un producto** tiene su propio **Poner paquete**, entre **Precio de oferta** y **Agregar**.

![Renglones de la oferta: un kit «Kit: solo por unidad», dos renglones «Paquete de 3 = $5.00» y uno «Paquete de 3 = $4.96» con el chip «Solo por paquete»](img/precio-paquete-oferta-ficha-es-escritorio.png)

## La ventana «Precio por paquete: {SKU}»

Se abre con **Poner paquete** o con el lápiz del renglón.

- **Precio por unidad**, y en una fila **Paquete de**, **Precio del paquete**, **% de descuento** y la casilla **Solo por paquete**.
- Escribir el precio calcula el porcentaje, y al revés. Se guarda el precio.
- Debajo, en negritas, el resultado: «Paquete de 3 = $5.00; sin descuento serían $6.00 (16.67 % menos).», seguido de cómo se vende.
- **Cancelar** y **Guardar**. En un renglón que ya tiene paquete sale además **Quitar paquete**.
- Un error se marca en rojo bajo su campo, con el mismo texto del servidor.

![La ventana con Precio por unidad 2, Paquete de 3, Precio del paquete 5 y % de descuento 16.67; debajo «Se vende suelto a $2.00 la unidad o por paquete.»](img/precio-paquete-oferta-renglon-es-escritorio.png)

![La misma ventana a 360 px, tema oscuro: los campos apilados](img/precio-paquete-oferta-renglon-es-movil-oscuro.png)

## «Agregar varios productos a la oferta»

Cada producto marcado tiene, junto a su precio de oferta, **Poner paquete**. Al tocarlo se despliegan debajo los mismos cuatro campos y el botón cambia a **Quitar paquete**. **Agregar (N)** pone todos los renglones con su paquete.

![Tres productos marcados: uno con paquete de 3 por $5.00, otro con 15 % y «Solo por paquete» ($5.10), y uno sin paquete](img/precio-paquete-oferta-varios-es-escritorio.png)

## El aviso de que una lista le gana a la oferta

En el recuadro **«Avisos (no impiden guardar)»**, arriba de la ventana de la oferta: «El precio por unidad de {SKU} en la oferta no le gana al de estas listas. A sus clientes se les cobra el precio de la lista y el paquete no se aplica:» y debajo cada lista con su precio.

![Avisos de la oferta: el producto sale a $2.00, la lista general lo tiene a $1.90; debajo «Lista general … · $1.90»](img/precio-paquete-oferta-aviso-es-escritorio.png)

## Pedido guiado › paso 2 «Productos», carrito y resumen

- Bajo el nombre: **«Paquete de 3 por $5.00»** o **«Solo por paquete: 3 por $5.00»**.
- Con cantidad: «7 × $2.00 = $14.00», **Descuento por paquete −$2.00 (2 paquetes)** y **Neto $12.00**.
- El producto «solo por paquete» lleva **Paquetes** y **Unidades**; el otro, su casilla única.

![Paso 2: el primer producto con 7 unidades y neto $12.00; el segundo, solo por paquete, con Paquetes 2, Unidades 6 y neto $10.00](img/precio-paquete-pedido-guiado-es-escritorio.png)

![El primer producto a 360 px, tema oscuro: la cuenta apilada bajo la cantidad y el precio](img/precio-paquete-pedido-guiado-es-movil-oscuro.png)

La barra del **carrito** dice **«Ahorra $4.00»** junto al total, y el monto de cada línea es el neto.

![Carrito: «Ahorra $4.00 · $22.00» en la barra y las dos líneas con su cuenta](img/precio-paquete-pedido-carrito-es-escritorio.png)

El **Resumen** separa **Importe**, **Descuento por paquete** y **Subtotal**.

![Resumen: Importe $26.00, Descuento por paquete −$4.00, Subtotal $22.00, IVU $2.53, Total $24.53](img/precio-paquete-pedido-resumen-es-escritorio.png)

## Orden de venta › formulario, ficha y «Modificar la orden»

El **formulario de la orden** muestra lo mismo bajo cada línea y, al pie, **«Ahorro por paquete: $3.00»** encima del Subtotal.

![Formulario: la línea 1 con 7 unidades y neto $12.00; la línea 2, solo por paquete, con Paquetes 1 y Unidades 3; al pie «Ahorro por paquete: $3.00»](img/precio-paquete-pedido-formulario-es-escritorio.png)

La **ficha de la orden** agrega las columnas **Importe**, **Descuento** (con «2 paquetes» debajo) y **Neto**, y la línea «Importe $14.00 · Descuento por paquete −$2.00» sobre los totales. Abajo, en «Facturas y QuickBooks», las dos facturas parciales.

![Ficha de la orden despachada en dos partes: Importe $14.00, Descuento −$2.00, Neto $12.00 y Total $13.38](img/precio-paquete-pedido-orden-es-escritorio.png)

En **«Modificar la orden»**, la vista previa muestra cómo cambia el descuento.

![Vista previa del cambio: Cantidad 7 → 9, Descuento por paquete $2.00 → $3.00, IVU $1.38 → $1.73](img/precio-paquete-pedido-modificar-es-escritorio.png)

## Facturación › factura y nota de crédito

La **factura** con algún renglón con descuento cambia la columna «Subtotal» por **Importe**, **Descuento** y **Neto**.

![Factura parcial de 4 unidades: Importe $8.00, Descuento −$1.00, Neto $7.00; «Importe $8.00 · Descuento por paquete −$1.00»](img/precio-paquete-pedido-factura-es-escritorio.png)

La **nota de crédito** muestra las mismas columnas: el descuento es lo que se le resta al crédito.

![Nota en borrador de una unidad devuelta: Importe $2.00, Descuento −$1.00, Neto $1.00](img/precio-paquete-pedido-nota-es-escritorio.png)

En **«Nueva nota de crédito»**, la línea dice cuánto descuento lleva y cuánto se cobró, y la ventana avisa que el sistema calcula el monto exacto al guardar.

![«Nueva nota de crédito» a 360 px: «Descuento por paquete −$1.00 · se cobró $7.00» y el aviso bajo el valor de las líneas](img/precio-paquete-pedido-nota-nueva-es-movil.png)

## Devoluciones de venta › «Acreditar»

Si una factura en borrador tiene parte del mismo renglón, **Acreditar** muestra el rechazo del servidor en rojo.

![«Acreditar DV-…» a 360 px: «Emita o cancele la factura en borrador FAC-… antes de acreditar la devolución…»](img/precio-paquete-pedido-devolucion-aviso-es-movil.png)

## Ajustes › Operación › QuickBooks

En el bloque **Ítems**, dos campos nuevos: **Ítem de descuento** y **Cuenta de descuentos**, con su ayuda debajo. Necesita `admin.tenant`.

![Bloque Ítems: Ítem del IVU, Ítem del envío, Ítem de descuento «Discount» y Cuenta de descuentos «Sales»](img/precio-paquete-pedido-quickbooks-es-escritorio.png)

## Documento de despacho impreso

Con algún renglón con descuento, el PDF agrega las columnas **Descuento** y **Neto** y, en los totales, **Importe** y **Descuento por paquete**. No hay captura: el PDF se arma en el navegador y se probó por sus reglas ([73 §13](../73-tablero-y-documento-de-despacho.md#13-descuento-por-paquete-en-el-documento-de-despacho-lote-277-2026-12-30)).

## Textos de la pantalla

| Dónde | Texto |
|---|---|
| Columna y ventana de la oferta | «Precio por paquete» · «Precio por paquete: {sku}» · «Precio por unidad» · «Paquete de» · «Precio del paquete» · «% de descuento» · «Solo por paquete» |
| Botones de la oferta | «Poner paquete» · «Quitar paquete» · «Guardar» |
| Renglón de la oferta | «Paquete de {n} = {price}» · «{pct} % menos; sin descuento serían {regular}» · «Sin descuento» · «Kit: solo por unidad» |
| Resultado en la ventana | «Paquete de {n} = {price}; sin descuento serían {regular} ({pct} % menos).» · «Se vende suelto a {price} la unidad o por paquete.» · «Se vende solo por paquete: en los pedidos se pide de {n} en {n}.» |
| Avisos de la oferta | «Precio por paquete guardado.» · «Paquete quitado: el producto se vende suelto.» · «Revise el paquete de: {skus}.» |
| Pedido | «Paquete de {n} por {price}» · «Solo por paquete: {n} por {price}» · «Descuento por paquete» · «Neto» · «Ahorra {amount}» · «Ahorro por paquete: {amount}» · «Con {n} unidades se completa un paquete y baja el precio.» |
| Orden, factura y nota | «Importe» · «Descuento» · «Neto» · «Importe {amount} · Descuento por paquete −{discount}» |
| Factura y nota de crédito | «Esta línea ya lleva un descuento por paquete de {amount}: se mantiene al cambiar el monto unitario.» · «Descuento por paquete −{discount} · se cobró {net}» · «La nota se volvió a calcular al aprobarla: de {before} pasó a {total}.» |
| Ajustes de QuickBooks | «Ítem de descuento» · «Cuenta de descuentos» |
