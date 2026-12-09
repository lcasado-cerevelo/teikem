# 73 — Despacho por orden: tablero, documento de despacho y aviso al almacén

<!-- kemi:staff -->

Lote 264 (2026-12-09). Segunda parte del **despacho por orden** (Lotes 263 a 265). Este capítulo cubre lo del servidor:

1. El **tablero de despacho**: «Sale hoy», «Sale después» y «Despachados», con un mismo filtro para las tres listas.
2. El **documento de despacho** de cada orden (número **DSP-#####**), que el navegador imprime en PDF.
3. El **aviso al almacén** cuando una orden queda lista para despachar (campana siempre; correo al grupo apagado).
4. **«Un solo correo para todos»** en las reglas de aviso: un correo para el grupo en vez de uno por persona.

La zona, el día de despacho y «Sale hoy» / «Sale después» de cada orden son del Lote 263 (capítulo [72](72-despacho-por-orden-zonas-y-corte.md)); la pistola en modo por orden es del Lote 265. Las órdenes de venta están en el capítulo [18](18-ordenes-de-venta.md), la recolección y el empaque en el [06](06-inventario-y-almacen.md) y las reglas de aviso en el [14](14-avisos.md).

## 1. Qué es y para quién

- **El almacén**: ve en una sola pantalla qué órdenes salen hoy, cuáles después y cuáles ya se despacharon; imprime el documento de despacho de cada orden (una o todas las del filtro) y lo lleva con la mercancía.
- **La supervisión del almacén**: recibe en la campana el aviso de cada orden nueva por despachar y, si lo enciende, un solo correo al buzón del grupo.
- **La administración**: decide si el correo al grupo se enciende y a qué buzón va (Sistema → Reglas de aviso).
- **Soporte**: las secciones 9 y 10 dicen qué mensaje sale y qué hacer.

El tablero y el aviso funcionan en los **dos modos de despacho** (por lotes y por orden); el modo por orden es el que los usa a diario.

## 2. Permisos y módulos

| Qué | Permiso | Módulo |
|---|---|---|
| Ver el tablero (`GET /api/v1/sales-dispatch/board`) | `pickbatches.view` **y** `sales.view` | `SALES_ORDERS` **y** `WMS_LOTSERIAL` |
| Imprimir documentos de despacho (`POST /api/v1/sales-dispatch/documents`) | `pickbatches.view` **y** `sales.view` | `SALES_ORDERS` **y** `WMS_LOTSERIAL` |
| Recibir el aviso al almacén en la campana | `warehouse.pick` (destinatario «Personal del almacén») | `SALES_ORDERS` |
| Encender el correo al grupo o «Un solo correo para todos» | `notifications.manage` | (Sistema) |

`pickbatches.view` es la entrada de **Recolección y empaque** del menú (Lote 185). Sin uno de los dos permisos el API responde 403 «No tiene permiso para esta acción.»; sin uno de los dos módulos, 403 «El módulo '{módulo}' no está habilitado para esta compañía.». **No hay permisos nuevos** ni estatus nuevos en este lote.

## 3. El tablero de despacho

### 3.1 Las tres listas

| Lista | Qué trae | Orden |
|---|---|---|
| **Sale hoy** (`today`) | Órdenes **solicitadas** o **despachadas en parte** con algo reservado cuyo día de despacho es hoy o ya pasó (o no tiene) | Urgentes primero; luego el día de despacho; luego la hora de solicitud; luego el número |
| **Sale después** (`later`) | Las mismas órdenes, con día de despacho de mañana en adelante | Igual |
| **Despachados** (`dispatched`) | Órdenes con alguna **recolección activa** hecha en el rango de días (por omisión **hoy**) | La recolección más reciente primero; paginada |

- Una orden **despachada en parte** que todavía tiene algo reservado aparece en «Sale hoy» **y** en «Despachados».
- Las órdenes que **esperan la aprobación del cliente nuevo** aparecen con su distintivo (`awaitingClientApproval`), pero **no se pueden recolectar** hasta que aprueben al cliente (capítulo 18).
- Una recolección que se **deshizo** ya no cuenta en «Despachados».
- `companyToday` es el día de hoy de la compañía (con su zona horaria): con él se clasificó «hoy» y «después».

### 3.2 Los filtros (uno solo para las tres listas)

| Parámetro | Qué filtra |
|---|---|
| `warehousePublicId` | El almacén (404 «Almacén no encontrado.» si no es de la compañía) |
| `search` | Número de la orden, nombre o número del cliente, nombre del consignatario (hasta 100 caracteres) |
| `zoneGroupIds`, `zoneIds`, `noZone` | A dónde va: nivel, zona o «sin zona»; los tres son **un solo** filtro (entra la que cumpla cualquiera), como en la lista de órdenes del capítulo 72 |
| `urgentOnly` | Solo urgentes |
| `from`, `to` | Días locales de «Despachados» (por omisión hoy; con solo `from`, de ese día a hoy). 400 si `from` es después de `to` o el rango pasa de 366 días |
| `skip`, `take` | Página de «Despachados» (por omisión 50, máximo 200) |

«Sale hoy» y «Sale después» traen **todas** las órdenes abiertas que pasan el filtro (sin paginar).

### 3.3 Qué trae cada orden

Número, estatus, cliente (nombre y número), almacén, entrega o recogida (`deliveryMode`), consignatario y su pueblo, zona y nivel, día de despacho, `dispatchDay` (`TODAY` / `LATER`, solo abiertas), «Después del corte», urgente, espera aprobación del cliente, fecha de solicitud y requerida, número de líneas, cantidad reservada y despachada, si tiene backorder, total, a quién está asignada, el **número del documento de despacho** y cuántas veces se imprimió (vacío si nunca), y sus recolecciones activas (números y la última hora de recolección).

## 4. El documento de despacho

### 4.1 Cómo se imprime

`POST /api/v1/sales-dispatch/documents` con `{ "orderPublicIds": [ … ] }`: de **1 a 100** órdenes (si una se repite, cuenta una vez). La respuesta trae el contenido de cada documento **en el orden pedido** y la web arma el PDF en el navegador. «Imprimir todas» manda las órdenes de las dos columnas con el filtro actual (máximo 100).

- El **número DSP-#####** se asigna en la **primera impresión** y es **uno solo por orden**: reimprimir da el mismo número. Dos personas que imprimen la misma orden a la vez reciben el mismo número (la orden se bloquea mientras se numera).
- Cada impresión sube **`printCount`** y guarda quién y cuándo imprimió por última vez.
- El contador `DISPATCHDOC` es de la compañía; su patrón se cambia en **Ajustes de la compañía → Numeración** («Documento de despacho», grupo Ventas; de fábrica `DSP-#####`; admite `{client}`).
- Se revisan **todas** las órdenes antes de numerar ninguna: si una no sirve, no se numera ni se cuenta ninguna.

| Estatus de la orden | ¿Tiene documento? |
|---|---|
| Borrador | No: 422 |
| Solicitada | Sí |
| Despachada en parte | Sí |
| Despachada | Sí (reimprimir el de una orden ya despachada) |
| Cancelada | No: 422 |

### 4.2 Qué lleva

| Parte | Contenido |
|---|---|
| Encabezado | Número DSP-#####, número de la orden, estatus, fecha de solicitud y requerida, urgente, notas, almacén |
| Cliente | Nombre y número |
| A dónde va | Dirección del consignatario (nombre, línea 1 y 2, pueblo, estado, código postal) o **«Recoge»** si es de recogida (`deliveryMode` = `PICKUP`, sin dirección) |
| Zona y día | Zona, nivel, día de despacho y «Sale hoy» / «Sale después» (solo abiertas) |
| Líneas | SKU, nombre, **lote(s)** con vencimiento y cantidad, cantidad, precio, importe e IVU de la línea |
| IVU | Renglones por componente (estatal, municipal…) con el mismo desglose del correo de la orden; «IVU (sin desglose)» o «IVU del envío» cuando aplica |
| Totales | Subtotal, IVU (líneas más envío), envío y total, en dólares y centavos (los decimales de la moneda de la compañía) |

- **Cantidad de la línea** = lo ya despachado más lo que sigue reservado. Lo que está en **backorder no va** en el documento (no sale con esta orden hasta que se surta); por eso, con backorder, el subtotal es menor que el de la orden. El IVU de la línea va en proporción.
- **Lotes**: antes de recolectar salen los de la **reserva**; lo ya recolectado sale con los lotes de las **líneas de la recolección**. En un kit, cada lote dice de qué pieza es (SKU). Un producto sin lote no lleva lotes.
- El documento lleva el **número de la orden** y el DSP-##### para imprimirlos en código de barras: la pistola los escanea (Lote 265).

## 5. El aviso al almacén

### 5.1 Cuándo sale

Al **solicitar** una orden (o al **autorizar** una orden detenida por vencido) sale el aviso **«Orden de venta por despachar (almacén)»** (`SALES_ORDER_TO_DISPATCH`), junto al aviso de orden solicitada. Sale **una sola vez por orden** y en los **dos modos** de despacho. Si cuando se envía la orden ya se canceló, no se manda (queda SKIPPED en el Registro de avisos con «La orden {número} se canceló antes de enviar el aviso.»).

Variables: `orderNumber`, `client`, `warehouse`, `zone` (zona; «Sin zona» o «Recoge (no sale camión)»), `zoneGroup` (nivel o «—»), `dispatchDay` («Sale hoy» o «Sale el {fecha}»), `total`, `urgent` («URGENTE» o vacío), `orderLink` y `orderPublicId`. El destinatario del evento es **«Personal del almacén (quienes pueden recolectar)»** (`WAREHOUSE_STAFF`): las personas activas de la compañía con `warehouse.pick`, sin repetir. La campana abre la orden.

### 5.2 Las dos reglas que crea Teikem

Con la primera orden que se solicita en la compañía, Teikem crea solas dos reglas (si ya existen no las toca):

| Regla | Estado | Canal | Destinatarios |
|---|---|---|---|
| «Almacén: orden nueva (campana)» | **Activa** | Campana (APP) | Personal del almacén |
| «Almacén: orden nueva (correo al grupo)» | **Apagada** | Correo, con «Un solo correo para todos» | Ninguno (los pone quien administra) |

Para encender el correo al grupo: en **Sistema → Reglas de aviso**, abra «Almacén: orden nueva (correo al grupo)», agregue el buzón del grupo (correo suelto) o «Personal del almacén», y actívela. Cada persona puede silenciar el aviso en su campana (es opcional). Si ya había una regla con el mismo nombre, la de Teikem lleva «(Teikem)» al final.

## 6. «Un solo correo para todos»

En el canal **Correo** de cualquier regla hay un interruptor nuevo, **«Un solo correo para todos»** (`singleMessage` en `PATCH /api/v1/notifications/rules/{id}`, dentro de `channels`):

- Apagado (como siempre): un correo por persona y un renglón por persona en el Registro de avisos.
- Encendido: **un solo correo** por grupo de idioma con todas las personas en «Para», y **un solo renglón** en el registro: «grupo (3): ana@…, beto@…, caro@…» (hasta 200 caracteres).
- Los **clientes** nunca van en el correo de grupo: siguen recibiendo el suyo, uno por uno.
- En el ambiente de pruebas (TEST) el correo de grupo entero se desvía al buzón de pruebas, como todo correo.
- Solo vale para el correo: encenderlo en la campana, SMS o push da 400.

La cuota de correos del proveedor puede contar cada destinatario aunque vayan en un solo mensaje; por eso la regla del almacén nace **apagada**.

## 7. Fuente de datos y bitácora

El documento de despacho no tiene bitácora propia: `printCount`, la fecha de emisión y la última impresión (con quién) quedan en la tabla `SalesDispatchDocument`. El tablero no agrega campos a la fuente `SALES_ORDER` (la zona y el día ya están desde el Lote 263).

## 8. Estatus y transiciones

No hay estatus nuevos. Imprimir el documento **no cambia** el estatus de la orden. La orden pasa de «Sale hoy» a «Despachados» al recolectarla (despachar desde la orden, desde la pistola o en una recolección maestra), con las transiciones de siempre (solicitada → despachada en parte → despachada, capítulo 18).

## 9. Mensajes de error

| Mensaje | HTTP | Dónde | Qué hacer |
|---|---|---|---|
| «Indique al menos una orden.» | 400 | Imprimir documentos, `errors.orderPublicIds` | Escoja al menos una orden |
| «Se pueden imprimir como máximo 100 documentos a la vez.» | 400 | Imprimir documentos, `errors.orderPublicIds` | Filtre más (almacén, zona, buscador) o imprima por partes |
| «La orden {número} no está solicitada: no tiene documento de despacho.» | 422 | Imprimir documentos | La orden está en borrador o cancelada: solicítela primero, o quítela de la lista |
| «Orden de venta '{id}' no encontrada.» | 404 | Imprimir documentos | La orden no es de la compañía (o la borraron de su alcance); recargue el tablero |
| «La fecha inicial de «Despachados» no puede ser posterior a la final.» | 400 | Tablero, `errors.from` | Corrija el rango de días |
| «El rango de «Despachados» no puede pasar de 366 días.» | 400 | Tablero, `errors.to` | Use un rango de un año o menos |
| «Almacén no encontrado.» | 404 | Tablero | El almacén escogido no es de la compañía; recargue |
| «"Un solo correo para todos" solo vale para el canal correo.» | 400 | Reglas de aviso, `errors.channels` | Encienda el interruptor solo en el canal Correo |
| «El documento de despacho cambió mientras se imprimía. Vuelva a intentarlo.» | 409 | Imprimir documentos | Vuelva a imprimir (muy raro: dos impresiones chocaron) |
| «No tiene permiso para esta acción.» | 403 | Tablero e imprimir | Pida `pickbatches.view` y `sales.view` |
| «El módulo 'WMS_LOTSERIAL' no está habilitado para esta compañía.» | 403 | Tablero e imprimir | Pida que enciendan el módulo de almacén |
| «Nadie en la compañía tiene el permiso para recolectar (warehouse.pick).» | — | Registro de avisos (SKIPPED) | Dé `warehouse.pick` a alguien del almacén o cambie los destinatarios de la regla |

## 10. Casos frecuentes

- **Reimprimí el documento y salió el mismo número.** Correcto: el número es uno por orden; cada impresión solo sube el contador de impresiones.
- **El documento dice menos que la orden.** La orden tiene backorder: el documento lleva solo lo que sale (despachado más reservado).
- **La orden está en «Sale hoy» y en «Despachados».** Se despachó en parte y todavía tiene algo reservado.
- **La orden no aparece en el tablero.** Está en borrador, no tiene nada reservado (todo en backorder), ya se despachó en otro día (cambie el rango de «Despachados») o el filtro la deja fuera.
- **No me llegó el aviso a la campana.** Necesita `warehouse.pick`, membresía activa y no haber silenciado el aviso; revise el Registro de avisos.
- **No llega ningún correo del aviso.** Por omisión el aviso solo va a la campana; la regla del correo al grupo nace apagada y sin destinatarios.

## 11. Lo que no hace (todavía)

- No hay «mover de día» manual.
- El PDF lo arma el navegador (parte web del lote); el servidor solo da el contenido.
- En modo por orden el despacho no crea entrega ni orden de transporte (decisión D-9 del Lote 263, a confirmar con Luis).
