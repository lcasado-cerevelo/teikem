# 74 — Despacho por orden en la pistola

<!-- kemi:staff -->

Lote 265 (2026-12-09). Tercera parte del **despacho por orden** (Lotes 263 a 265). Este capítulo cubre la **pistola** (la app de almacén) cuando la compañía despacha **por orden**:

1. La pantalla de despacho muestra **solo las órdenes de venta listas para despachar**, en dos secciones, **«Hoy»** y **«Más tarde»**, en el mismo orden que el tablero de la web.
2. La orden se **busca** escaneando su número (o el del documento de despacho **DSP-#####**) o escribiendo parte del número o del cliente.
3. Al abrir la orden salen sus **ítems** (SKU, nombre, cantidad a sacar, lote, posición y avance) y se despacha de tres maneras que se pueden mezclar: **escanear el producto**, **tocar el ítem** o **«Todo despachado»**.
4. En el servidor, el latido del aparato trae el **modo de despacho** y la sincronización de órdenes trae la **zona**, el **día de despacho** y el **lugar en el tablero**.

El modo de despacho, la zona y el día de despacho son del Lote 263 (capítulo [72](72-despacho-por-orden-zonas-y-corte.md)); el tablero y el documento de despacho, del Lote 264 (capítulo [73](73-tablero-y-documento-de-despacho.md)). La app de almacén en general está en el capítulo [09](09-app-almacen.md) y las órdenes de venta en el [18](18-ordenes-de-venta.md).

## 1. Qué es y para quién

- **El operario del almacén**: ve qué órdenes salen hoy y cuáles después, escoge una (o la escanea del papel) y la despacha ítem por ítem o de una vez, aunque no haya señal.
- **La supervisión**: el orden de la pistola es el mismo del tablero de la web (urgente primero), así que todos trabajan la misma prioridad.
- **Soporte**: las secciones 8 y 9 dicen qué mensaje sale y qué hacer.

En el modo **por lotes** (`BATCH`, el de siempre) la pistola no cambia: avisos de salida y órdenes en una sola lista, «Seleccionar varios» y, al terminar, «Retiro», «Entrega» o «Dejar para después».

## 2. Permisos y módulos

| Qué | Permiso | Módulo |
|---|---|---|
| Ver y despachar órdenes de venta en la pistola | `warehouse.pick` y `sales.view` (bajar las órdenes) | `SALES_ORDERS` y `WMS_LOTSERIAL` |
| Ver también las órdenes asignadas a otras personas | `warehouse.app.viewall` | `WMS_LOTSERIAL` |
| Cambiar el modo de despacho de la compañía (web, Ajustes → Operación) | `admin.tenant` | (Sistema) |

Sin permisos ni estatus nuevos. Sin SQL nuevo: todo sale de las columnas de los Lotes 263 y 264.

## 3. Cuándo trabaja por orden la pistola

- La pistola trabaja por orden cuando la compañía tiene el **modo de despacho `ORDER`** (Ajustes → Operación, capítulo [72 §3](72-despacho-por-orden-zonas-y-corte.md)).
- El modo llega al aparato al **registrarlo** y en **cada latido** (`POST /api/v1/devices/heartbeat` devuelve `salesDispatchMode`: `BATCH` u `ORDER`). Sin señal se usa el último que llegó. Un aparato que todavía no recibió el latido trabaja por lotes.
- Si la compañía **exige avisos de salida** (`DispatchRequirement = EXIT_NOTICE`), la pistola se queda con la lista de siempre aunque el modo sea `ORDER` (las órdenes de venta no se despachan desde el aparato con esa exigencia).

## 4. El listado de órdenes: «Hoy» y «Más tarde»

![Listado por orden a 360 px: «Hoy» con la urgente primero y su DSP, «Más tarde» con la de Ponce y la fecha en que sale, y la línea de las de clientes nuevos pendientes de aprobación](frontend/img/l265-app-lista.png)

- Entra con **Despacho** en el menú. El título es **«Órdenes por despachar»**.
- Salen **solo las órdenes de venta con algo reservado** del almacén con que trabaja el aparato. **No** salen los avisos de salida ni el botón «Seleccionar varios» («Recolectar juntos»).
- **«Hoy»**: las órdenes cuyo día de despacho ya llegó o pasó (o no tienen día: órdenes de antes del Lote 263). **«Más tarde»**: las que salen un día después. Se compara con la **fecha local del aparato**; lo que no se despachó pasa solo a «Hoy» al día siguiente.
- El orden es el del **tablero de la web**: urgente primero, luego el día de despacho, luego el momento en que se solicitó y por último el número. El servidor lo manda ya calculado (`boardRank`).
- Cada tarjeta muestra: número, **URGENTE** (borde ámbar), cliente y consignatario, zona y nivel (o «Sin zona»), «sale el …» si es de «Más tarde», lo que hay por despachar y el **DSP-#####** si ya se imprimió el documento.
- Las órdenes que **son de un cliente nuevo pendiente de aprobación** no se listan (el servidor no deja despacharlas y tampoco salen en el tablero de la web); al final sale cuántas son.
- Con la compañía sin exigencia de documento (`FREE`) sigue el botón **«Despachar sin documento»**.

## 5. Buscar la orden

![Búsqueda a 360 px: escribir «coquí» deja solo la orden de ese cliente y dice cuántas coinciden](frontend/img/l265-app-buscar.png)

- El campo **«Buscar la orden»** sirve para **escanear** o **escribir**.
- **Escanear** el número de la orden (OV-#####) o el del **documento de despacho** (DSP-#####) **abre la orden directo**. También vale solo el final del número si es una sola orden (por ejemplo, «00021»).
- **Escribir** (con el botón ⌨) **filtra la lista mientras se escribe**: por número de la orden, número del documento, cliente o consignatario, sin importar mayúsculas ni tildes. Debajo dice cuántas coinciden.
- Escribir y tocar **Aceptar** es como escanear: si es una orden de la lista, se abre.
- Una orden que no está en la lista da el mensaje de la sección 8; una de un cliente nuevo pendiente de aprobación, el suyo.

## 6. Los ítems de la orden

![Ítems de la orden a 360 px: avance arriba, campo del producto, «Todo despachado» y cada ítem con lo que hay que sacar, de dónde, el lote y lo confirmado/pendiente](frontend/img/l265-app-items.png)

Al abrir la orden sale:

- Arriba, el número (con **URGENTE** si lo es), el cliente y el **avance**: «N de M ítems completos · X de Y piezas».
- El campo **«Producto a sacar»** y el botón **«Todo despachado»**.
- **«Ítems de la orden»**: cada parte reservada es un ítem con **SKU · nombre**, «**Sacar** N **de** posición», el **lote** si lo tiene y su avance: «Confirmado X · Falta Y» (ámbar si va a medias) o «✓ Completo» (verde). Una pieza de un kit dice de qué kit es y cuántas lleva cada kit.

Se despacha de **tres maneras**, que se pueden mezclar en la misma orden:

### 6.1 Escanear el producto

![Confirmar la cantidad: posición reservada, lo pendiente sugerido y los botones Confirmar, «Lo saqué de otra posición» y Volver](frontend/img/l265-app-confirmar.png)

1. Escanee el producto (o escriba su SKU y toque Aceptar).
2. La pistola busca el **primer ítem pendiente** de ese producto y **sugiere la cantidad pendiente** (lo reservado menos lo ya confirmado), con la posición reservada.
3. Toque **Confirmar** o **cambie la cantidad** (menos de lo pendiente: el resto queda pendiente y se puede confirmar después; más, no se puede).
4. Si sacó de **otra posición**, toque «Lo saqué de otra posición» y léala: la reserva se mueve ahí si tiene existencia (el servidor lo confirma al sincronizar).

Si el producto **no es de la orden** o **ya está completo**, sale un error claro y **no se suma nada**.

![Avance a medias (Confirmado 2 · Falta 3, en ámbar) y el error de un producto que no es de la orden](frontend/img/l265-app-avance-error.png)

### 6.2 Tocar el ítem

Tocar un ítem de la lista abre la **misma confirmación** de cantidad. En un ítem ya confirmado (del todo o en parte) sale además **«Deshacer lo confirmado»**, que lo deja pendiente otra vez.

### 6.3 «Todo despachado»

![Confirmación de «Todo despachado»: cuántos ítems y con qué se confirman](frontend/img/l265-app-todo-confirmar.png)

1. Toque **«Todo despachado»**. La pistola **pide confirmación** y dice cuántos ítems se confirman.
2. Con **«Sí, confirmar todo»** se confirma lo pendiente de cada ítem con la **cantidad, la posición y el lote que reservó el sistema**.
3. **No entran**: los productos **por número de serie** y los **kits que no cierran en kits completos** con lo reservado. La confirmación lo dice; esos se confirman uno por uno (escaneando o tocando).
4. «Volver» no confirma nada.

![Todo confirmado: 3 de 3 ítems completos, cada ítem con «✓ Completo»](frontend/img/l265-app-todo-hecho.png)

## 7. Terminar y enviar

![Terminar con todo confirmado: solo «Enviar el despacho» y Volver (sin Retiro ni Entrega)](frontend/img/l265-app-terminar.png)

- **Terminar** (se enciende con al menos una confirmación) lleva al resumen: posiciones y piezas.
- **Todo confirmado**: sale «Toda la orden está confirmada.» y el botón **«Enviar el despacho»**.
- **Con faltantes**: sale «Ítems sin confirmar: N. Se envía lo confirmado y lo que falta queda reservado para después.» y el botón **«Dejar para después»**.
- En el modo por orden **no** salen «Retiro» ni «Entrega»: el empaque y la entrega no se hacen desde la pistola (decisión D-9 del diseño).
- El despacho va por la **cola local** igual que siempre (`POST /api/v1/sales-orders/{id}/dispatch`): con señal se envía al momento y dice «Despacho enviado: EMP-#####.»; sin señal queda guardado («Despacho guardado: se envía cuando haya señal.») y la existencia local ya bajó. **El servidor valida al sincronizar** que no se saque más de lo reservado y que la posición tenga existencia.
- Después de enviar vuelve al listado; la orden despachada completa ya no sale.

![De vuelta en el listado con el aviso «Despacho enviado: EMP-00031.» y sin la orden despachada](frontend/img/l265-app-enviado.png)

**Cancelar** (rojo) sale de la orden sin enviar nada y vuelve al listado.

## 8. Mensajes

Mensajes de la pistola (no son del servidor: salen en el aparato, también sin señal):

| Mensaje | Cuándo | Qué hacer |
|---|---|---|
| «X» no es una orden lista para despachar en este almacén. Si es nueva, toca Sincronizar ahora. | Se escaneó o aceptó algo que no es una orden de la lista (ni su DSP). | Revise el número; si la orden es nueva, sincronice. |
| La orden OV-##### es de un cliente nuevo pendiente de aprobación: no se puede despachar hasta que lo aprueben. | Se escaneó o tocó una orden de un cliente nuevo sin aprobar. | Que Ventas apruebe al cliente; después sale en «Hoy». |
| «X» no es un producto de esta orden. No se sumó nada. | El producto escaneado no está entre los ítems. | Revise el producto; escanee uno de la lista. |
| SKU ya está completo en esta orden. No se sumó nada. | El producto es de la orden pero ya se confirmó todo. | Siga con otro ítem o toque el ítem para deshacer. |
| No puedes confirmar más de lo pendiente (N). | La cantidad escrita pasa de lo pendiente del ítem. | Escriba N o menos. |
| Escribe una cantidad mayor que 0. | Cantidad vacía, 0 o no numérica. | Escriba la cantidad. |
| Esa posición no existe en este almacén. | «Lo saqué de otra posición» con una posición desconocida. | Lea otra posición o sincronice. |
| Con lo recogido no se completa ningún kit KIT. Recoge las piezas que faltan o quítalas. | Se quiso enviar con piezas de un kit que no forman ni un kit. | Confirme las piezas que faltan o deshaga las del kit. |

Mensajes del servidor al sincronizar (los de siempre del despacho contra la orden; la pistola los muestra tal cual y la fila no se queda en la cola):

| Mensaje | Código | Qué hacer |
|---|---|---|
| No se puede despachar más de lo reservado: SKU tiene N reservadas. | 409 | Otro despacho tomó parte de la reserva; sincronice y vuelva a abrir la orden. |
| La orden es de un cliente nuevo pendiente de aprobación: no se puede despachar hasta que lo aprueben. | 422 | Igual que arriba: que aprueben al cliente. |

## 9. Casos frecuentes

- **No veo «Hoy» y «Más tarde», veo la lista de siempre.** La compañía está en modo por lotes, el aparato no ha recibido el latido (sincronice con señal) o la compañía exige avisos de salida.
- **La orden de Isla de ayer ahora sale en «Hoy».** Es correcto: lo no despachado pasa solo a «Hoy» al día siguiente.
- **Escaneo el DSP y no la encuentra.** El documento se imprimió después de la última sincronización: sincronice. El número de la orden impreso en el mismo papel también sirve.
- **Confirmé de más.** Toque el ítem y «Deshacer lo confirmado»; vuelva a confirmar la cantidad correcta.
- **«Todo despachado» no confirmó un ítem.** Es un producto por serie o un kit que no cierra: confírmelo aparte.

## 10. Lo que no hace (todavía)

- No crea la entrega ni la orden de transporte (D-9, a confirmar con Luis).
- No reasigna órdenes desde el listado por orden (se hace desde la web o en el modo por lotes).
- No pide números de serie al despachar contra la orden (como antes del lote).
- No captura por paquetes (Lote 274): si el producto tiene empaque de despacho, bajo la cantidad sale solo el equivalente («= 3 Paquete + 2 sueltas», o «Empaque: Paquete de 6» si no llega a uno) y la cantidad se escribe en unidades ([09 — Empaques del producto en el aparato](09-app-almacen.md#empaques-del-producto-en-el-aparato-lote-274-2026-12-30)).

## 11. Servidor (para soporte)

- `POST /api/v1/devices/enroll` y `POST /api/v1/devices/heartbeat` agregan `salesDispatchMode` (`BATCH` | `ORDER`; un valor guardado que no se reconoce va como `BATCH`).
- `GET /api/v1/sync/sales-orders` agrega a cada orden, al final y opcionales: `dispatchZoneCode`, `zoneGroupCode`, `dispatchDate`, `boardRank` (1 = la primera; contado entre **todas** las órdenes abiertas del almacén aunque se pida por páginas; `null` si la orden ya no está abierta o si es de un cliente nuevo pendiente de aprobación, porque no está en el tablero) y `dispatchDocumentNumber` (DSP-##### si ya se imprimió). `isUrgent` y `awaitingClientApproval` ya venían (Lote 222).
- La base local del aparato pasa a la **versión 24** (`sales_order` agrega `dispatch_date`, `zone_code`, `zone_group_code`, `board_rank`, `is_urgent`, `awaiting_client_approval` y `dispatch_doc_number`); las órdenes se reemplazan completas en cada sincronización.
