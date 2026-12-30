# Venta por paquete en los precios y precio propio por cliente y cadena (pantallas, Lote 276)

Para el personal. Las reglas, el API y los mensajes de error exactos están en [47 §11 — Venta por paquete en los precios y precio propio](../47-precios-y-ofertas.md#11-venta-por-paquete-en-los-precios-y-precio-propio-lote-276-2026-12-30), [55 §14](../55-precios-especiales-y-ofertas.md#14-precio-propio-y-venta-por-paquete-en-los-precios-especiales-lote-276-2026-12-30), [53 §12](../53-cadenas.md#12-precio-de-la-cadena-lote-276-2026-12-30) y [48 §14](../48-pedido-guiado.md#14-paquetes-y-unidades-productos-que-se-venden-solo-por-paquete-lote-276-2026-12-30); aquí se ve dónde está cada cosa en la web. Las pantallas se recorrieron en escritorio y a 360 px, en español e inglés y en tema claro y oscuro, sin desplazamiento de lado. Las capturas `venta-paquete-precios-*` y `venta-paquete-pedido-*` están en la carpeta `img/`; los nombres de productos, clientes y cadenas que se ven son datos de prueba.

## Productos e inventario › Nuevo / Editar producto › bloque «Precios»

**«Se vende solo por paquete» ya no está en el bloque Empaque.** Está en **Precios**, junto a **Precio de venta**. Necesita `inventory.manage`.

- La casilla **«Se vende solo por paquete»** y, a su lado, **«Unidades del paquete de venta»**.
- El campo de las unidades se habilita al marcar la casilla; al desmarcarla se vacía.
- Con una cantidad válida, debajo dice **«En los pedidos se pide de 6 en 6.»**.
- Marcada sin unidades, al guardar sale bajo el campo «Indique cuántas unidades trae el paquete de venta.».
- No depende del bloque Empaque: se puede marcar en un producto sin ningún empaque.

![Bloque Precios: Costo de compra, Precio de venta 15, «Se vende solo por paquete» marcada y «Unidades del paquete de venta» 6](img/venta-paquete-precios-producto-es-escritorio.png)

![Lo mismo a 360 px, tema oscuro: los campos apilados](img/venta-paquete-precios-producto-es-movil-oscuro.png)

## Precios y ofertas › lista de precios › Renglones

Contabilidad → Precios y ofertas → una lista. Necesita `sales.pricelist`.

- La tabla de renglones tiene la columna nueva **«Por paquete»**, entre **Precio** y **Foto**: una casilla y, al lado, la cantidad del paquete.
- Marcar la casilla habilita la cantidad; se guarda al salir del campo o con Enter. Desmarcarla guarda en seguida.

![Lista general con dos renglones: uno con paquete de 12 y otro con paquete de 6 en la columna «Por paquete»](img/venta-paquete-precios-lista-es-escritorio.png)

- Para agregar un renglón, debajo de **Producto o kit** y **Precio** están **«Se vende solo por paquete»** y **«Unidades del paquete de venta»**.
- Al escoger el producto se propone la regla de su ficha y debajo dice **«En los pedidos se pide de 6 en 6. Es la regla de la ficha del producto; puede cambiarla.»**.

![Agregar un renglón: el producto escogido trae su regla de la ficha, paquete de 6](img/venta-paquete-precios-lista-agregar-es-escritorio.png)

A 360 px cada renglón pasa a tarjeta y «Por paquete» queda entre «Precio» y «Foto».

![La lista a 360 px: cada renglón como tarjeta, con «Por paquete» y su cantidad](img/venta-paquete-precios-lista-es-movil.png)

## Clientes y contratos › ficha del cliente › panel «Precios especiales»

Listas → Clientes y contratos → el cliente → panel **«Precios especiales»** (se abre con su título).

**Arriba del panel: «Precio que se le da al cliente».** Tiene dos opciones, **«Precio más bajo»** y **«Precio del cliente»**, y el botón **Guardar**, apagado mientras no haya cambio. Debajo, la ayuda de la opción escogida. Lo cambia quien tiene `clients.update`; los demás lo leen.

**Fila para agregar.** A **Producto o kit**, **Precio**, **Permitir ajuste del vendedor**, **Desde** y **Hasta** se suman **«Se vende solo por paquete»** y **«Unidades del paquete de venta»**. Al escoger el producto se propone la regla de su ficha.

![Cliente en «Precio más bajo»: al escoger el producto, la fila de alta trae «Se vende solo por paquete» con 6 unidades](img/venta-paquete-precios-cliente-agregar-es-escritorio.png)

**Con «Precio del cliente».** El subtítulo del panel pasa a «Precios propios de este cliente, antes del IVU. Se cobran aunque haya otro más bajo o una oferta.». La tabla tiene la columna **«Por paquete»** («Paquete de 6» o «—»). Si un precio especial es más caro que la lista general, el recuadro **«Avisos de precios especiales»** dice que se cobra el precio propio, y **«Se cobra hoy»** muestra ese precio con el chip «Precio especial».

![Cliente en «Precio del cliente»: el aviso «Precio propio más caro que la lista general…», la columna «Por paquete» con «Paquete de 6» y «Se cobra hoy» $12.00](img/venta-paquete-precios-cliente-tabla-es-escritorio.png)

**Cambiar precio** (lápiz) abre «Cambiar el precio especial de {SKU}», con los mismos dos campos. Marcada sin unidades, al guardar sale el aviso en rojo.

![La ventana «Cambiar el precio especial de…» con la casilla marcada, las unidades vacías y «Indique cuántas unidades trae el paquete de venta.»](img/venta-paquete-precios-cliente-cambiar-es-escritorio.png)

## Cadenas › ficha de la cadena › panel «Precios especiales»

Listas → Cadenas → la cadena. Es el mismo panel, con **«Precio que se les da a los clientes de la cadena»** y las opciones **«Precio más bajo»** y **«Precio de la cadena»**. Lo cambia quien tiene `sales.chain`. La ventana «Nueva cadena» no lo pide.

En una ficha angosta o en el celular cada precio pasa a tarjeta, con su renglón «Por paquete».

![Cadena en «Precio de la cadena»: la ayuda, el aviso de precio propio más caro y el precio especial en tarjeta, con «Se cobra hoy» de la cadena](img/venta-paquete-precios-cadena-es-escritorio.png)

## Precios y ofertas › ventana de la oferta

Si la oferta trae un producto que algún cliente o cadena en precio propio tiene en su lista, el recuadro **«Avisos (no impiden guardar)»** lo dice y nombra a cada uno con el precio que se le cobra: «Cliente {nombre} · {precio}» o «Cadena {nombre} · {precio}».

![Ventana de la oferta: «La oferta no les aplica en … a estos clientes o cadenas…» y debajo un cliente y una cadena con $12.00](img/venta-paquete-precios-oferta-es-escritorio.png)

## Pedido guiado › paso 2 «Productos»

Un producto que **a ese cliente** se le vende solo por paquete dice **«Paquete de 6»** y lleva dos casillas, **Paquetes** y **Unidades**, entre el **−** y el **+**. El producto sin regla conserva su casilla única.

![Paso 2: «Guantes de nitrilo talla M» con Paquetes 3 y Unidades 18; «Vendas elásticas» con una sola casilla](img/venta-paquete-pedido-lista-es-escritorio.png)

Con unas unidades que no son múltiplo, **Paquetes** queda vacío, **Unidades** se marca en rojo y debajo sale el mensaje.

![7 unidades: Paquetes vacío y «La cantidad de … debe ser múltiplo de 6 (paquete de 6 unidades). Por ejemplo: 6, 12, 18.»](img/venta-paquete-pedido-error-es-escritorio.png)

La **tarjeta de oferta** lleva las mismas casillas cuando el precio que se cobra tiene la regla (en la captura, la oferta es más cara que el precio negociado del cliente, que es el que se cobra).

![Tarjeta de oferta con «Paquete de 6», el precio que se cobra y Paquetes / Unidades abajo](img/venta-paquete-pedido-oferta-es-escritorio.png)

En el **carrito**, el − no baja de un paquete; para sacar el producto está **Quitar**.

![Carrito: la línea de paquete con Paquetes 3, Unidades 18 y $36.00; la línea suelta con 5 y $7.50](img/venta-paquete-pedido-carrito-es-escritorio.png)

![El paso 2 a 360 px, tema oscuro: Paquetes y Unidades bajo el nombre del producto](img/venta-paquete-pedido-lista-es-movil-oscuro.png)

## Orden de venta › formulario y «Modificar la orden»

En el **formulario de la orden**, la línea de un producto de paquete cambia «Cantidad de la línea N» por **Paquetes** y **Unidades** (sin + ni −). Al escoger el producto arranca en 1 paquete.

![Formulario: Paquetes vacío y Unidades 7 en rojo, con el mensaje de múltiplos y los demás avisos de la línea](img/venta-paquete-pedido-formulario-es-escritorio.png)

En **«Modificar la orden»** (paso 1, Líneas) cada línea de paquete lleva las dos casillas, y un producto que se agrega arranca en 1 paquete. Lo mismo en la orden de adición y al **Confirmar** lo que estaba por confirmar.

![«Modificar la orden OV-…»: la línea que ya estaba con 7 unidades y el mensaje en rojo; la agregada con Paquetes 1 y Unidades 12](img/venta-paquete-pedido-modificar-es-escritorio.png)

## Documento de despacho impreso

El PDF del documento de despacho imprime, bajo la cantidad de cada línea, su equivalente en el **empaque de despacho** del producto: «= 3 × Paquete de 6» y, si sobran, «+ 2 sueltas». No hay captura: el PDF se arma en el navegador y se probó por sus reglas ([73 §4.2](../73-tablero-y-documento-de-despacho.md#42-qué-lleva)).

## Textos de la pantalla

| Dónde | Texto |
|---|---|
| Ficha del producto, listas y precios especiales | «Se vende solo por paquete» · «Unidades del paquete de venta» · «En los pedidos se pide de {n} en {n}.» · «Es la regla de la ficha del producto; puede cambiarla.» |
| Columna de listas y precios especiales | «Por paquete» · «Paquete de {n}» |
| Ficha del cliente | «Precio que se le da al cliente» · «Precio más bajo» · «Precio del cliente» · «Guardar» · «Precio que se le da guardado.» |
| Ficha de la cadena | «Precio que se les da a los clientes de la cadena» · «Precio más bajo» · «Precio de la cadena» |
| Pedido | «Paquetes» · «Unidades» · «Paquete de {n}» |
| Avisos de la pantalla | «Indique cuántas unidades trae el paquete de venta.» · «Las unidades del paquete de venta deben ser un número mayor que 0 (hasta 3 decimales).» |
