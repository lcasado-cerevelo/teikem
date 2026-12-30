# Exención temporal del IVU por componente: estatal o municipal (pantallas, Lote 275)

Para el personal. Las reglas, el API y los mensajes de error exactos están en el [capítulo 56 §5 — Exención de producto por temporada](../56-documentos-vigencia-ivu.md#5-exención-de-producto-por-temporada); aquí se ve dónde está cada cosa en la web. Todo está en **Contabilidad → Impuestos** (permiso `tax.manage`, módulo `TAX`) y en la ficha de la orden de venta. Las capturas `ivu-componente-*` las generó el recorrido `web-app/e2e/ivu-exencion-por-componente.spec.ts` con datos de prueba (tasa de 11.5 % = Estatal 10.5 % + Municipal 1 %; productos «Generador portátil» y «Cafetera»; períodos «Emergencia …» y «Huracán …»; cliente «Ferretería …»). Se recorrió en escritorio y a 360 px, en español e inglés y en tema claro y oscuro, sin desplazamiento de lado.

## Impuestos › Exención por temporada: la lista

La lista tiene la columna nueva **«Qué se exime»**, entre **Vale hasta** y **Productos**: dice **«Todo el IVU»** o **«Solo: Estatal»** (los nombres de los componentes que el período exime). La nota de arriba explica que el período puede eximir todo el IVU, o solo el estatal o el municipal, y que la exención parcial del cliente se suma.

![Lista de períodos con la columna «Qué se exime»: «Huracán …» programado y «Emergencia …» vigente, los dos con «Solo: Estatal»](img/ivu-componente-lista-escritorio-es-light.png)

## Nuevo período: el bloque «Qué se exime»

Entre las fechas y **Productos** está el bloque **«Qué se exime»**, con dos opciones:

- **«Todo el IVU»** (viene marcada). Debajo dice «Los productos cubiertos no pagan IVU.».
- **«Solo estos componentes»**. Aparece una casilla por componente de la tasa por omisión, con su porcentaje: **«Estatal (10.5 %)»** y **«Municipal (1 %)»**. Debajo dice «Solo se deja de cobrar lo marcado; el resto de la tasa se cobra. Ejemplo: con el estatal exento (Estatal 10.5 % + Municipal 1 %) se cobra el 1 %.».

Si escoge «Solo estos componentes» y guarda sin marcar ninguna casilla, la ventana dice **«Marque al menos un componente del impuesto que la exención cubre.»**; el aviso se quita al corregir. Las fechas **Vale desde** y **Vale hasta (obligatorio)** tienen su ícono de calendario, y tocar la fecha vacía lo abre.

![Nuevo período: «Solo estos componentes» con «Estatal (10.5 %)» marcada y «Municipal (1 %)» sin marcar; en Productos, un producto escogido](img/ivu-componente-periodo-escritorio-es-light.png)

A 360 px las opciones y las casillas van una debajo de otra.

![Nuevo período a 360 px, tema oscuro](img/ivu-componente-periodo-movil-es-dark.png)

## Un período ya empezado: solo lectura

Al editar un período **Vigente**, arriba sale el aviso **«El período ya empezó: solo se le puede cambiar la fecha final o darlo de baja.»**. «Qué se exime» y «Productos» se ven, pero no se pueden tocar; el único campo activo es **Vale hasta (obligatorio)**.

![Editar período ya empezado: el aviso arriba, «Solo estos componentes» y «Estatal (10.5 %)» en gris, y la fecha final activa](img/ivu-componente-empezado-escritorio-es-light.png)

## Impuestos › Simulador: el producto de la línea

Cada línea de tipo «Venta de producto (gravable)» tiene ahora el campo **«Producto de la línea 1 (opcional)»** (lo ve quien tiene `inventory.view`). Solo con el producto escogido el simulador mira los períodos de exención. Con un producto cubierto por un período que exime el estatal, el resultado dice:

- en **Motivo**, la etiqueta **«Exención temporal parcial»**, «Se cobró el 1 %» y «Período: Emergencia …»;
- al pie, **«Estatal: exento (período de exención) · Municipal: $1.00»**.

![Simulador: línea de $100.00 con el producto escogido; Impuesto $1.00, Total $101.00, «Exención temporal parcial», «Se cobró el 1 %» y el nombre del período](img/ivu-componente-simulador-escritorio-es-light.png)

## Órdenes de venta: la línea con exención parcial

En la ficha de la orden, la línea del producto cubierto lleva la etiqueta **«Exención temporal parcial»** junto al SKU, y la columna **Impuesto** muestra el monto con el **porcentaje cobrado** debajo («$1.00» y «1 %»). La línea que no está en el período muestra su tasa completa («$11.50» y «11.5 %») y no lleva etiqueta. La orden no muestra el nombre del período: para verlo, use el Simulador.

![Orden con dos líneas: «Generador portátil» con «Exención temporal parcial», $1.00 y 1 %; «Cafetera» con $11.50 y 11.5 %; Impuesto $12.50](img/ivu-componente-pedido-escritorio-es-light.png)

A 360 px cada línea es una tarjeta, con la etiqueta bajo el SKU y el porcentaje bajo el impuesto.

![La misma orden a 360 px, tema oscuro](img/ivu-componente-pedido-movil-es-dark.png)

La ficha de la **factura** muestra también el porcentaje cobrado bajo el impuesto de cada línea (sin etiqueta). No hay captura de la factura.

## Lo que no cambia de pantalla

No hay pantallas nuevas. El PDF y el correo de la orden y el documento de despacho usan el desglose de siempre; cuando un período parcial cubre productos de la orden, el IVU del envío va en su renglón «IVU del envío» (ver el capítulo 56). No hay capturas de esos documentos con el motivo nuevo.
