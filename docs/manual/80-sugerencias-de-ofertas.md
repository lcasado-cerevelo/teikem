# 80 — Sugerencias de ofertas

<!-- kemi:staff -->

Pedido de Luis (2026-12-23). El sistema revisa las ventas, la existencia y los vencimientos y **sugiere qué productos conviene ofertar, por qué y a qué precio**. Trabaja con reglas y con números que la compañía puede cambiar, no con inteligencia artificial. **Una persona decide**: nada se publica solo. La oferta en sí está en el capítulo [47](47-precios-y-ofertas.md).

## 1. Quién puede

| Qué | Permiso | Módulo |
|---|---|---|
| Ver, descartar y restaurar sugerencias, crear la oferta y cambiar los criterios | `sales.pricelist` | `SALES_ORDERS` |

Es el mismo permiso de hacer ofertas. No hay permiso nuevo. Para publicar la oferta hace falta además lo que dice el capítulo 47.

## 2. Cómo se usa

1. Vaya a **Contabilidad → Precios y ofertas** y toque **Sugerencias de ofertas**. El mismo botón está en **Análisis → Análisis de ventas**.
2. Escoja el departamento en **Departamento o categoría** (trae también sus subcategorías) o toque un motivo, por ejemplo **Por vencer**.
3. Marque los productos y toque **Crear oferta en borrador**. Revise el nombre, las fechas y los precios, y toque **Crear borrador**.
4. Se abre la ficha de la oferta. Termínela ahí y toque **Publicar** cuando esté lista.

![Sugerencias de ofertas](frontend/img/sugerencias-de-ofertas-lista.png)

Cada fila trae el producto, su departamento (la categoría de más arriba), su categoría completa, los motivos, la existencia, la fecha de vencimiento más cercana, lo vendido en 30 y 90 días, el precio de hoy y el precio sugerido. Con más de dos motivos, **Ver N más** enseña los demás. La tabla se ordena por cualquier columna y se exporta en Excel, CSV o PDF con cada dato en su columna. Lo que no tiene categoría sale como **Sin categoría** y se puede filtrar. Para trabajar por departamento, fíltrelo u ordene por la columna **Departamento**.

## 3. Los 12 motivos

Los números son los de por omisión; se cambian en **Criterios** (sección 7).

| Motivo | Cuándo sale | Para quién | Código |
|---|---|---|---|
| **Por vencer** | Hay lotes con existencia que vencen en los próximos 60 días. | Todos | `EXPIRING` |
| **Sin movimiento** | Hay existencia y no se vende hace 60 días o más. | Todos | `NO_MOVEMENT` |
| **Sobreinventario** | La existencia alcanza para más de 6 meses, al ritmo de venta de los últimos 90 días. | Todos | `OVERSTOCK` |
| **Venta en caída** | Los últimos 30 días bajaron más de 40 % contra el promedio mensual de los 90 días anteriores (que tiene que ser de 10 unidades o más). | Todos | `SALES_DROP` |
| **Margen alto, poca venta** | Deja más de 50 % sobre el costo y vende 10 unidades al mes o menos. | Todos | `HIGH_MARGIN_SLOW` |
| **Nuevo sin arrancar** | Existe desde hace entre 14 y 90 días —se cuenta la fecha más vieja entre su alta y su primera venta, incluido el historial importado— y lo han comprado 3 clientes o menos. | Todos | `NEW_NO_TRACTION` |
| **Dejaron de comprarlo** | Clientes activos que lo compraron 3 días distintos o más y ya pasaron vez y media (150 %) de su tiempo normal, y al menos 7 días. | Solo esos clientes | `LAPSED_BUYERS` |
| **Clientes inactivos** | Está entre los 5 productos que más compraba un cliente que lleva 60 días o más sin pedir nada. | Solo esos clientes | `INACTIVE_CLIENTS` |
| **Se compran juntos** | Va con otro producto en 5 pedidos o más, en la mitad o más de los pedidos de uno de los dos, y más de lo que saldría por casualidad. | Todos | `BOUGHT_TOGETHER` |
| **Les falta a clientes** | En una cadena o ruta con 4 clientes activos o más, lo compra el 60 % o más, pero no todos. | Solo esos clientes | `LOW_PENETRATION` |
| **De temporada** | El año pasado, en las 6 semanas que vienen, vendió 50 % o más sobre lo normal del año. | Todos | `SEASONAL` |
| **Oferta que funcionó** | Una oferta anterior subió su venta 30 % o más contra el período igual de antes. | Todos | `REPEAT_OFFER` |

Todos menos **De temporada** y **Oferta que funcionó** piden que haya existencia. Un producto con varios motivos sale una sola vez, con todos. De cada motivo salen como máximo 200 productos, los de más peso; la pantalla lo dice cuando hay más.

**Ofertas que no conviene repetir** es una tabla aparte: ofertas pasadas en que se vendió igual o menos que antes. Es solo un dato.

## 4. Cómo se calcula

| Dato | De dónde sale |
|---|---|
| Ventas | Lo **pedido** en Teikem (menos lo devuelto) en los últimos 12 meses, más el historial importado de QuickBooks. No es lo facturado, así que puede no coincidir con Análisis de ventas. Un kit cuenta como sus piezas. |
| Existencia | Lo disponible para vender. Lo **vencido no cuenta**. |
| Precio de hoy | La lista de precios general vigente o, si no hay, el precio de venta del producto. |
| Margen | La ganancia **sobre el costo**: a $5.00 con costo de $4.00, 25 %. |
| Producto nuevo | Por la fecha **más vieja** entre su creación en Teikem y su primera venta (cuenta todo el historial importado, sin límite de fecha). Un producto migrado que ya se vendía no sale como nuevo; los migrados sin fecha de creación tampoco. |
| Lo que no sale | Lo que ya está en una oferta publicada y vigente (aunque sea para pocos clientes), lo inactivo, lo que es de un cliente y los kits. |

**El precio sugerido** baja el de hoy 10 %, 15 % o 25 %, según lo que apure el motivo más fuerte. Nunca baja del mayor de estos dos: el costo más el margen mínimo (5 %) y el precio mínimo del producto. Si eso recorta el descuento, la fila dice **Descuento recortado por el mínimo**.

Sin precio, sin costo o sin espacio para descontar, la fila dice por qué y el producto no se puede marcar.

## 5. Crear la oferta

![Crear oferta en borrador](frontend/img/sugerencias-de-ofertas-crear.png)

| Campo | Qué propone | Regla |
|---|---|---|
| Nombre | «Ofertas de {departamento} — semana del {fecha}» si todos son del mismo departamento; si no, «Ofertas sugeridas — semana del {fecha}» | Obligatorio |
| Desde / Hasta | Hoy y 14 días en total | La final no puede ser antes de la inicial; en blanco = sin fecha de fin |
| Para quién | Solo los clientes de las sugerencias, si todos los motivos son dirigidos; si no, todos los clientes | Sale solo cuando hay sugerencias dirigidas |
| Precio de oferta | El sugerido | Entre el mínimo y menos que el precio de hoy |
| Notas | «Creada desde Sugerencias de ofertas el {fecha}.» | Opcional |

Si un producto se compra junto con otro, la ventana ofrece **Agregarlo también**. La oferta queda en **borrador**: ni clientes ni vendedores la ven y ningún precio cambia hasta publicarla.

Mientras está en borrador o programada, el producto sigue saliendo y dice en qué oferta está.

## 6. Descartar y restaurar

**Descartar** (un producto, con el ícono de su fila, o los marcados) esconde la sugerencia 30 días, o los que usted escriba, con un motivo opcional. Esconde el producto **por los motivos que tiene hoy**: si después cae en otro, vuelve a salir. La pestaña **Descartadas** dice quién lo hizo, cuándo y hasta cuándo; **Restaurar** la devuelve.

![Sugerencias descartadas](frontend/img/sugerencias-de-ofertas-descartadas.png)

## 7. Los criterios

En la pestaña **Criterios**. Valen para toda la compañía al guardar, y cada cambio queda en la auditoría. **Poner los de por omisión** llena los números originales; falta guardar.

| Criterio | Por omisión | Límites | Qué hace |
|---|---|---|---|
| Por vencer: días | 60 | 1 a 365 | Se sugiere lo que tiene lotes con existencia que vencen dentro de estos días. |
| Sin movimiento: días sin venta | 60 | 7 a 365 | Se sugiere lo que tiene existencia y no se vende hace estos días o más. |
| Sobreinventario: meses | 6 | 1 a 60 | Se sugiere lo que tiene existencia para más de estos meses, al ritmo de los últimos 90 días. |
| Venta en caída: % de baja | 40 | 5 a 100 | Se sugiere si los últimos 30 días bajaron más de este por ciento contra el promedio de los tres meses anteriores. |
| Venta mínima para comparar | 10 | 1 a 1,000,000 | Con menos unidades que estas no se compara: una caída de 2 a 1 no dice nada. Vale también para temporada y ofertas anteriores. |
| Margen alto: % sobre el costo | 50 | 1 a 1,000 | Se sugiere lo que deja más de este por ciento sobre el costo y se vende poco. |
| Poca venta: unidades al mes | 10 | 1 a 1,000,000 | Poca venta es vender estas unidades al mes o menos. |
| Producto nuevo: días | 90 | 15 a 365 | Un producto es nuevo si existe desde hace estos días o menos. Cuenta la fecha más vieja entre su alta y su primera venta (también la del historial importado). |
| Producto nuevo: clientes | 3 | 0 a 1,000 | Un producto nuevo no ha arrancado si lo han comprado estos clientes o menos. |
| Dejaron de comprarlo: % de su tiempo | 150 | 100 a 1,000 | 150 quiere decir vez y media: si lo compraba cada 10 días, se sugiere al pasar de 15. |
| Cliente inactivo: días sin pedir | 60 | 7 a 365 | Un cliente está inactivo si no pide nada hace estos días o más. |
| Se compran juntos: pedidos | 5 | 2 a 10,000 | Dos productos tienen que ir juntos en al menos estos pedidos. |
| Se compran juntos: % de las veces | 50 | 1 a 100 | Y en al menos este por ciento de los pedidos de uno de los dos. |
| Les falta a clientes: % que lo compra | 60 | 1 a 99 | Se sugiere si lo compra este por ciento o más de los clientes activos de una cadena o ruta, para los que faltan. |
| Temporada: semanas | 6 | 1 a 12 | Cuántas semanas hacia adelante se miran, en las mismas fechas del año pasado. |
| Temporada: % sobre lo normal | 50 | 5 a 1,000 | Se sugiere si en esas semanas vendió este por ciento o más sobre lo normal del año. |
| Oferta que funcionó: % de subida | 30 | 5 a 1,000 | Se sugiere repetir una oferta si subió la venta este por ciento o más contra el período igual de antes. |
| Descuento bajo (%) | 10 | 1 a 90 | Para los motivos leves. |
| Descuento mediano (%) | 15 | 1 a 90 | Para los motivos de cuidado. |
| Descuento alto (%) | 25 | 1 a 90 | Para los motivos urgentes, como lo que está por vencer. |
| Margen mínimo (% sobre el costo) | 5 | 0 a 500 | El precio sugerido nunca baja del costo más este por ciento. |
| Días al descartar | 30 | 1 a 365 | El plazo que se propone al descartar una sugerencia. |
| Días de la oferta | 14 | 1 a 365 | Cuánto dura la oferta que se propone. |

![Criterios de la compañía](frontend/img/sugerencias-de-ofertas-criterios.png)

## 8. API

| Método y ruta | Qué hace |
|---|---|
| `GET /api/v1/offer-suggestions?type&q&brand&categoryId` | La lista. `categoryId` trae sus subcategorías; `0` = sin categoría. |
| `GET /api/v1/offer-suggestions/settings` | Los criterios con sus límites y los de por omisión. |
| `PUT /api/v1/offer-suggestions/settings` | Cambia los criterios (lo que no se manda no cambia). |
| `GET /api/v1/offer-suggestions/dismissed` | Lo descartado que no ha vencido. |
| `POST /api/v1/offer-suggestions/dismiss` | Descarta (`items`, `days`, `reason`). |
| `POST /api/v1/offer-suggestions/restore` | Restaura (`ids`). |
| `POST /api/v1/offer-suggestions/create-offer` | Crea la oferta en borrador; todo o nada. |

## 9. Mensajes y códigos

| Mensaje | Código | Qué hacer |
|---|---|---|
| «Este criterio debe ser un número entero entre {mín} y {máx}.» | 400 | Escriba un entero dentro de los límites de la sección 7. |
| «Los descuentos van de menor a mayor: el mediano no puede ser menor que el bajo ni el alto menor que el mediano.» | 400 | Corrija los tres descuentos. |
| «Escoja al menos una sugerencia.» | 400 | Marque un producto antes de crear o descartar. |
| «Se admiten como máximo 500 productos a la vez.» | 400 | Haga dos ofertas, o descarte en dos veces. |
| «Los días para posponer deben ser un número entero entre 1 y 365.» | 400 | Escriba de 1 a 365. |
| «El motivo no puede pasar de 300 caracteres.» | 400 | Acórtelo. |
| «Escoja al menos una sugerencia descartada para restaurarla.» | 400 | Solo por el API: mande `ids`. |
| «Ese tipo de sugerencia no existe.» | 400 | Solo por el API: use uno de los 12 códigos de la sección 3. |
| «El precio de oferta de {SKU} no puede ser menor que {mínimo} (el costo más el margen mínimo, o el precio mínimo).» | 400 | Suba el precio. Si el mínimo está mal, corrija el costo, el precio mínimo o el criterio **Margen mínimo**. |
| «El precio de oferta de {SKU} tiene que ser menor que el precio de hoy ({precio}).» | 400 | Baje el precio o quite el producto. |
| «El producto {SKU} no tiene precio en la lista general ni precio de venta: póngale uno antes de crear la oferta.» | 422 | Póngale precio en la lista general o en su ficha. |
| «El producto {SKU} no tiene costo: póngaselo antes de crear la oferta, para no vender por debajo de él.» | 422 | Ponga el costo en la ficha del producto. |
| «El producto {SKU} no tiene espacio para descontar: su precio de hoy ya está en el mínimo permitido.» | 422 | Déjelo fuera de la oferta. |
| «El producto {SKU} ya está en la oferta vigente «{oferta}».» | 422 | Alguien lo puso en una oferta mientras usted escogía: quítelo. |
| «Los kits no se sugieren: agréguelos en la ficha de la oferta.» | 422 | Solo por el API: agregue el kit después, en la ficha. |
| «Sugerencia descartada no encontrada.» | 404 | Ya la restauraron o venció: recargue. |
| (sin mensaje) | 403 | Le falta el permiso `sales.pricelist` o la compañía no tiene el módulo de Órdenes de venta. |

Los mensajes propios de la oferta (fechas, nombre, producto inactivo) están en el capítulo [47](47-precios-y-ofertas.md).

## 10. Casos frecuentes

- **No sale ninguna sugerencia**: ningún producto cumple los criterios, o faltan ventas y costos. Baje los números en **Criterios**.
- **Quiero hacer las ofertas de Carnicería**: escójala en **Departamento o categoría**, toque **Escoger los N de la lista** y cree el borrador; el nombre ya menciona el departamento.
- **Marqué sugerencias para todos y otras dirigidas a clientes**: la ventana lo avisa. Haga dos ofertas si quiere las dos cosas.
- **Un producto recién creado no sale**: necesita 14 días antes de que el sistema diga que sobra, que se vende poco o que no arranca.
