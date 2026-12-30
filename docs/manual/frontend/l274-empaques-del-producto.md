# Empaques del producto: recibo, almacenaje y despacho (pantallas, Lote 274)

Para el personal. Las reglas, el API y los mensajes de error exactos están en el [capítulo 06 — Empaque del producto](../06-inventario-y-almacen.md#empaque-del-producto-2026-10-09); aquí se ve dónde está cada cosa en la web. Las pantallas de almacén se recorrieron en escritorio (tema claro) y a 360 px (tema oscuro), sin desplazamiento de lado; la ficha del producto y la lista, además, en español e inglés y en claro y oscuro. Las capturas `empaques-almacen-*` están en la carpeta `img/` de esta carpeta y las generó el recorrido `web-app/e2e/empaques-en-almacen.spec.ts` con datos de prueba (productos «Guantes», «Vendas», «Agua» y «Jabón»). Las de la ficha del producto y la lista (`empaques-producto-*`) las generó `web-app/e2e/empaques-del-producto.spec.ts`.

## Productos e inventario › Nuevo / Editar producto › bloque «Empaque»

El bloque **Empaque** va aparte, entre **Inventario** y **Precios**. Necesita `inventory.manage` (sin él la ficha se abre en solo lectura).

- Arriba, la casilla **«Mismo empaque para recibo, almacenaje y despacho»**, marcada en un producto nuevo, con la nota «Lo que escriba vale para los tres.».
- **Marcada**: un solo renglón con **Empaque (opcional)** y **Unidades por empaque**. Vacío, bajo el empaque dice **«Por unidad»**.

![Producto nuevo: el bloque «Empaque» entre Inventario y Precios, con la casilla marcada, un solo renglón vacío y «Por unidad»](img/empaques-producto-e15-nuevo-ventana-es-escritorio-claro.png)

- **Desmarcada**: tres renglones rotulados **Recibo**, **Almacenaje** y **Despacho**, cada uno con sus dos campos; arrancan con lo que tenía el renglón único. La nota cambia a «Cada renglón va por su cuenta: cómo se recibe, cómo se guarda y se cuenta, y cómo se despacha.». El renglón que se vacía dice «Por unidad».

![Casilla desmarcada: Recibo «Caja» de 12, Almacenaje vacío con «Por unidad» y Despacho «Caja» de 12](img/empaques-producto-e16-almacenaje-vacio-es-escritorio-claro.png)

![Lo mismo a 360 px, tema oscuro: los tres renglones apilados](img/empaques-producto-e16-almacenaje-vacio-es-movil-oscuro.png)

![Tres empaques distintos: Recibo «Tarima» de 480, Almacenaje «Caja» de 12 y Despacho «Caja» de 6](img/empaques-producto-e17-tres-distintos-es-escritorio-claro.png)

- **Volver a marcarla con renglones distintos** abre **«¿Usar el mismo empaque para los tres?»** con «Almacenaje y despacho quedarán con el empaque de recibo (Tarima de 480).» y los botones **Cancelar** y **Usar el de recibo**.

![La pregunta «¿Usar el mismo empaque para los tres?» con «Cancelar» y «Usar el de recibo»](img/empaques-producto-e17-confirmar-es-escritorio-claro.png)

- **«Se vende solo por paquete» ya no está en este bloque** (Lote 276): pasó al bloque **Precios**, con sus propias unidades ([L276](l276-venta-por-paquete-en-los-precios.md)). Las capturas de este capítulo son anteriores a ese cambio: algunas todavía la muestran al final del bloque.
- Un error del servidor o de la pantalla cae en el renglón que falla (los mensajes, en el capítulo 06).

| Renglón | Qué pantallas lo usan |
|---|---|
| Recibo | Recibo (línea y Repartir) |
| Almacenaje | Conteo cíclico, y la columna Empaque y el Disponible de la lista de productos |
| Despacho | Recolección, aviso de salida y despacho de la orden de venta |

## Productos e inventario › lista

La columna **Empaque** dice «Caja de 12» con el empaque de **almacenaje**, y el *Disponible* muestra al pasar el cursor el equivalente («= 3 Caja + 4» para 40 unidades). Un producto con empaque de recibo pero sin empaque de almacenaje deja la columna vacía.

![Lista de productos: «Tres empaques» con «Caja de 12» en la columna Empaque y «Se guarda suelto» con la columna vacía](img/empaques-producto-e18-lista-es-escritorio-claro.png)

## El botón «Por empaque» y el equivalente

Son los mismos en todas las pantallas de almacén. El botón **Por empaque** sale junto a la cantidad solo si el producto tiene el empaque de esa pantalla; bajo la cantidad, en gris, el equivalente («= 3 × Tarima de 480», «= 3 × Paquete de 6 + 2 sueltas»). El botón abre la ventana **«Cantidad por empaque: …»** con **Cuántos empaques**, **Unidades sueltas**, el plegable **Contar por filas y columnas**, el **Total** y **Usar el total (N)**, que devuelve la cantidad en unidades.

![La ventana «Cantidad por empaque: Tarima de 480» con 3 empaques: Total 1440 y «Usar el total (1440)»](img/empaques-almacen-e21-recibo-por-tarima.png)

Quien no tiene `inventory.view` no ve el botón ni el equivalente en recibo, recolección, avisos de salida y despacho: captura en unidades.

## Almacén › Recibo: empaque de recibo

En la ficha del recibo, bajo **Recibido**, **Por empaque** y el equivalente. La fila no crece más de lo necesario y «Confirmar tanda» sigue contando unidades («1,440 unidades nuevas por confirmar»).

![Detalle del recibo: Esperado 1440, Recibido 1440, «Por empaque» y «= 3 × Tarima de 480»](img/empaques-almacen-e21-recibo-equivalente.png)

En **Repartir**, cada parte trae **Por empaque** bajo su *Cantidad*.

![Repartir: la parte 1 con 1440 y «= 3 × Tarima de 480»; la parte 2 con «Por empaque»](img/empaques-almacen-e21-repartir.png)

## Almacén › Conteo cíclico: empaque de almacenaje

Un producto **sin** empaque de almacenaje (aunque se reciba y se despache por caja) se cuenta solo en unidades: la calculadora no trae «Contar en».

![Calculadora del conteo de un producto que se guarda suelto: filas, columnas, fondo y Sueltas; Total 24](img/empaques-almacen-e19-conteo-unidades.png)

Con empaque de almacenaje aparecen **Contar en** (Unidades o «Caja (de 12)») y **Sueltas (Caja)**; debajo, «Empaque: Caja de 12. El inventario sigue en unidades.».

![Calculadora del conteo en cajas: (2 × 3) × 12 + 5 = Total 77](img/empaques-almacen-e20-conteo-cajas.png)

En **Agregar lo encontrado**, bajo *Cantidad contada*, **Por empaque** y el equivalente.

![Agregar lo encontrado: 26 unidades, «Por empaque» y «= 2 × Caja de 12 + 2 sueltas»](img/empaques-almacen-e20-agregar-encontrado.png)

## Almacén › Recolección y empaque: empaque de despacho

En el panel **Recolección**, bajo la cantidad de cada línea, **Por empaque** y el equivalente; en una columna angosta el equivalente se parte en dos renglones sin cortar un número.

![Panel Recolección: 26 unidades, «Por empaque» y «= 2 × Caja de 12 + 2 sueltas»](img/empaques-almacen-e22-recolectar.png)

En el detalle de la recolección, el equivalente va bajo la **Cantidad** de cada línea (también en la recolección por documento, bajo **Pedido**, **Sacado** y **Por sacar**, y en la recolección por grupo).

![Detalle de la recolección: Cantidad 18 y «= 3 × Paquete de 6»](img/empaques-almacen-e22-recoleccion.png)

## Almacén › Recibo › Avisos de salida: empaque de despacho

En **Nuevo aviso de salida**, **Por empaque** y el equivalente bajo la cantidad de cada línea.

![Nuevo aviso de salida: 20 unidades y «= 3 × Paquete de 6 + 2 sueltas»](img/empaques-almacen-e22-nuevo-aviso.png)

En la ficha del aviso, el equivalente bajo **Pedido**, **Reservado** y **Despachado**.

![Ficha del aviso de salida con el equivalente bajo Pedido y Reservado](img/empaques-almacen-e22-aviso-de-salida.png)

En **Cambiar la cantidad**, lo mismo bajo *Cantidad pedida*.

![Cambiar la cantidad: 20 y «= 3 × Paquete de 6 + 2 sueltas»](img/empaques-almacen-e22-cambiar-cantidad.png)

En **Despachar contra el aviso**, **Por empaque** bajo la cantidad a despachar.

![Despachar contra el aviso: 18 y «= 3 × Paquete de 6»](img/empaques-almacen-e22-despacho.png)

A 480 px o menos esa tabla se apila: cada línea es una tarjeta con Lote, Reservado y Despachar.

![Despachar contra el aviso a 360 px, tema oscuro: la línea apilada con «Por empaque» y «= 3 × Paquete de 6»](img/empaques-almacen-e22-despacho-movil.png)

## Órdenes de venta › «Despachar la orden»: empaque de despacho

La ventana **«Despachar la orden {número}»** muestra el equivalente bajo **Reservado** y **Por empaque** con el equivalente en **Despachar ahora**; a 480 px o menos la tabla también se apila.

![Despachar la orden: Reservado 26 con «= 2 × Caja de 12 + 2 sueltas»; Despachar ahora 24, «Por empaque» y «= 2 × Caja de 12»](img/empaques-almacen-e22-despacho-orden-de-venta.png)

![Despachar la orden a 360 px, tema oscuro: la línea apilada con Reservado, Despachar ahora y «Por empaque»](img/empaques-almacen-e22-despacho-orden-de-venta-movil.png)

## Lo que no muestra empaque todavía

Transferencias y ajustes de la web, y el documento de despacho impreso (PDF). En el aparato de almacén, ver [09 — Empaques del producto en el aparato](../09-app-almacen.md#empaques-del-producto-en-el-aparato-lote-274-2026-12-30).
