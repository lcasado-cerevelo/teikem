# 73 — Despacho por orden: tablero, documento de despacho y aviso al almacén

<!-- kemi:staff -->

Lote 264 (2026-12-09). Segunda parte del **despacho por orden** (Lotes 263 a 265). Este capítulo cubre lo del servidor:

1. El **tablero de despacho**: «Sale hoy», «Sale después» y «Despachados», con un mismo filtro para las tres listas (y, desde 2026-12-11, «Despachados» con sus días y su buscador propios).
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
| **Sale hoy** (`today`) | Órdenes **solicitadas** o **despachadas en parte** con algo reservado, que **no son de un cliente nuevo pendiente de aprobación**, cuyo día de despacho es hoy o ya pasó (o no tiene) | Urgentes primero; luego el día de despacho; luego la hora de solicitud; luego el número |
| **Sale después** (`later`) | Las mismas órdenes, con día de despacho de mañana en adelante | Igual |
| **Despachados** (`dispatched`) | Órdenes con alguna **recolección activa** hecha en el rango de días (por omisión **hoy**) | La recolección más reciente primero; paginada |

- Una orden **despachada en parte** que todavía tiene algo reservado aparece en «Sale hoy» **y** en «Despachados».
- Las órdenes que **son de un cliente nuevo pendiente de aprobación** (`awaitingClientApproval`, capítulo 18) **no salen en el tablero** (ni en «Sale hoy» ni en «Sale después»): lo que espera autorización no sale a despacho. Aparecen solas en cuanto aprueban al cliente. La pistola tampoco las lista (capítulo 74).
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
| `dispatchedSearch` | (2026-12-11) Buscador **propio** de «Despachados»: número de la orden, nombre o número del cliente, consignatario. Solo filtra «Despachados» (no las columnas) y se **suma** a `search` (entra la orden que cumpla los dos) |

«Sale hoy» y «Sale después» traen **todas** las órdenes abiertas que pasan el filtro (sin paginar).

### 3.3 Qué trae cada orden

Número, estatus, cliente (nombre y número), almacén, entrega o recogida (`deliveryMode`), consignatario y su pueblo, zona y nivel, día de despacho, `dispatchDay` (`TODAY` / `LATER`, solo abiertas), «Después del corte», urgente, cliente nuevo pendiente de aprobación, fecha de solicitud y requerida, número de líneas, cantidad reservada y despachada, si tiene backorder, total, a quién está asignada, el **número del documento de despacho** y cuántas veces se imprimió (vacío si nunca), y sus recolecciones activas (números y la última hora de recolección).

## 4. El documento de despacho

### 4.1 Cómo se imprime

`POST /api/v1/sales-dispatch/documents` con `{ "orderPublicIds": [ … ] }`: de **1 a 100** órdenes (si una se repite, cuenta una vez). La respuesta trae el contenido de cada documento **en el orden pedido** y la web arma el PDF en el navegador. «Imprimir todas» manda **todas** las órdenes de las dos columnas con el filtro actual: si son más de 100, la web las pide en **tandas de 100** (una tras otra, en el orden del tablero) y arma **un solo PDF** con todas.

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
| Líneas | SKU, nombre, **lote(s)** con vencimiento y cantidad, cantidad y, debajo, su **equivalente en el empaque de despacho** (Lote 276), precio, importe e IVU de la línea |
| IVU | Renglones por componente (estatal, municipal…) con el mismo desglose del correo de la orden; «IVU (sin desglose)» o «IVU del envío» cuando aplica (también cuando un período de exención parcial cubre productos de la orden: el envío paga su IVU completo, en su renglón; Lote 275) |
| Totales | Subtotal, IVU (líneas más envío), envío y total, en dólares y centavos (los decimales de la moneda de la compañía) |

- **Cantidad de la línea** = lo ya despachado más lo que sigue reservado. Lo que está en **backorder no va** en el documento (no sale con esta orden hasta que se surta); por eso, con backorder, el subtotal es menor que el de la orden. El IVU de la línea va en proporción.
- **Lotes**: antes de recolectar salen los de la **reserva**; lo ya recolectado sale con los lotes de las **líneas de la recolección**. En un kit, cada lote dice de qué pieza es (SKU). Un producto sin lote no lleva lotes.
- El documento lleva el **número de la orden** y el DSP-##### para imprimirlos en código de barras: la pistola los escanea (Lote 265).
- **Equivalente en empaque (Lote 276, 2026-12-30).** Si el producto tiene **empaque de despacho** ([06 — Empaque del producto](06-inventario-y-almacen.md#empaque-del-producto-2026-10-09)), bajo la cantidad de la línea el documento impreso dice cuántos empaques son: «= 3 × Paquete de 6» y, si sobran unidades, en otro renglón «+ 2 sueltas». No sale nada si el producto va por unidad o si la cantidad no llega a un empaque completo. La cantidad sigue en unidades. Cada línea del contenido trae `dispatchPackUomName` y `dispatchPackQty`, así que quien imprime **no necesita `inventory.view`**.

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
| «Se pueden imprimir como máximo 100 documentos a la vez.» | 400 | Imprimir documentos, `errors.orderPublicIds` | Solo con una llamada directa al API: la web pide de a 100. Mande la lista en partes de 100 o menos |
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
- (Resuelto en el Lote 276.) El documento de despacho impreso (PDF) **ya muestra** el equivalente en el empaque de despacho del producto bajo la cantidad: ver la [sección 4.2](#42-qué-lleva). El Lote 274 lo había dejado pendiente.

## 12. En pantalla (web)

Lote 264 (web, 2026-12-09). El tablero vive en **Almacén → Recolección y empaque** (`/warehouse/pick-batches`), pestaña **Recolecciones**, y solo aparece cuando la compañía trabaja **por orden** (**Sistema → Ajustes de la compañía → Operación → Modo de despacho = Por orden**, capítulo 72). En el modo **por lotes** la pantalla queda exactamente como siempre. Textos en español y en inglés, tema claro y oscuro, y todo cabe a 360 px sin desplazamiento de lado.

### 12.1 Cómo se ve la pantalla

Al entrar se ve **abierto el tablero de despacho**; la lista de arriba y «Despachados» salen **plegados** (pedido de Luis, 2026-12-11). De arriba abajo:

1. **«Documentos y movimientos»** (plegado): la lista de recolecciones con las pestañas **Por documento** (abre con 10 filas por página) y **Por movimiento**, cada una con su buscador libre por número de orden o cliente y sus filtros de siempre. Plegado muestra un resumen de una línea: «Las recolecciones por documento y por movimiento. Ábralo para ver la lista.» mientras no se ha abierto (la lista **no se pide al servidor** hasta abrirla), y «Documentos: n» / «Movimientos: n» una vez cargada. En **Por documento**, **«Solo con pendiente por sacar» sale marcado** (solo en el modo por orden); se puede desmarcar y queda desmarcado mientras siga en la pantalla, aunque pliegue y vuelva a abrir el panel. En el modo por orden **no** están la recolección libre (el panel «Recolección» de la izquierda), la pestaña **Cargas** (maestras), **«Recolectar juntos»** ni **Empacar** / **Unir al envío** (el empaque y el label se hacen en otro programa). Despachar desde la ficha de un documento tampoco hace la pregunta «¿Qué sigue con lo despachado?».
2. **«Despacho manual»**: un botón dentro de «Documentos y movimientos», a la derecha de las pestañas (hay que abrir el panel), que abre el despacho manual (sin documento) en una ventana. Solo aparece con `warehouse.issue` y si la compañía **no** exige documento para despachar (**Exigencia de despacho = Libre**); con cualquier otra exigencia no se ve (el servidor también lo bloquea, capítulo 72). Al terminar, el panel se abre en **Por movimiento** con el despacho nuevo resaltado.
3. **El tablero de despacho** (abierto, no se pliega; pide `sales.view` y el módulo de órdenes de venta; sin ellos solo se ve la lista de arriba): el filtro, **«Imprimir todas»** y las columnas **«Sale hoy»** y **«Sale después»**.
4. **«Despachados»** (plegado): la tabla de lo ya recolectado, con su propio filtro de días y su buscador. Plegado dice «Órdenes despachadas hoy: n» (o «… el {fecha}: n», «… del {desde} al {hasta}: n»), con lo que el tablero ya trajo: abrirlo no pide nada de más.

**Abrir y plegar**: con la flecha (›) a la izquierda del título o con un clic en la cabecera del panel; con el teclado, Tab hasta la flecha e Intro o Espacio. La pantalla **no recuerda** lo abierto entre visitas (al volver a entrar, los dos salen plegados), pero un panel abierto **sigue abierto** mientras la persona trabaja en la pantalla: al recolectar, al cambiar el filtro, al pasar a «Reabasto» y volver. El filtro del tablero aplica a «Despachados» aunque esté plegado: al abrirlo ya viene filtrado.

![Recolección y empaque en el modo por orden, como se ve al entrar: el tablero abierto; «Documentos y movimientos» y «Despachados» plegados con su resumen](frontend/img/l264-web-pantalla.png)

![«Documentos y movimientos» abierto: Por documento con «Solo con pendiente por sacar» marcado y «Despacho manual»](frontend/img/l264-web-arriba.png)

![La pantalla al entrar, en tema oscuro](frontend/img/l264-web-pantalla-oscuro.png)

![A 360 px, al entrar: los paneles plegados y el tablero](frontend/img/l264-web-movil-pantalla.png)

![A 360 px, «Documentos y movimientos» abierto: la lista pasa a tarjetas](frontend/img/l264-web-movil-arriba.png)

### 12.2 El filtro del tablero

Aplica a **«Sale hoy»**, **«Sale después»** y **«Despachados»** (2026-12-11: Desde/Hasta pasó al panel «Despachados»).

| Filtro | Qué hace |
|---|---|
| Buscador | Número de la orden, nombre o número del cliente o consignatario (va al servidor) |
| Nivel | Niveles de zona y la opción **«Sin zona»** |
| Zona | Zonas de despacho (con `fleet.view`) |
| Solo urgentes | Solo las órdenes urgentes |
| Almacén | Solo si la compañía tiene más de un almacén |

**Limpiar** quita estos filtros (no toca los días ni el buscador de «Despachados»). Cambiar el filtro vuelve «Despachados» a la página 1.

![El filtro «Solo urgentes»: en las columnas queda solo la orden urgente](frontend/img/l264-web-filtro.png)

### 12.3 Las columnas «Sale hoy» y «Sale después»

Una tarjeta por orden, en el orden del servidor (urgentes primero, luego el día de despacho, la hora de solicitud y el número):

- **Número** de la orden (abre la orden), **Urgente** y el **total**.
- **Cliente** (con su número y el pueblo del consignatario).
- **A dónde va**: «ZONA · NIVEL», **Sin zona** o **Recoge**; en «Sale después» además «Sale jue, 10 dic» y «Entró después del corte»; en «Sale hoy», **«Salía {fecha}»** si su día ya pasó.
- **Líneas: n** y, si ya se imprimió, **«DSP-00012 · impreso 2»**.
- El ícono de **imprimir** (el documento de esa orden) y **«Recolectar»** (con `warehouse.pick`): abre el despacho de la orden (lo reservado por línea, se puede cambiar la cantidad) y, al despachar, **termina ahí** (sin la pregunta de retiro o entrega). La orden sale de su columna y entra en «Despachados» sin recargar.
- Las órdenes que **son de un cliente nuevo pendiente de aprobación** no están en las columnas (sección 3).

Cada columna se desplaza por dentro cuando es larga; bajo 900 px las columnas van una debajo de la otra.

![Las dos columnas: la urgente primero y la de recogida (la de un cliente nuevo pendiente de aprobación no sale); a la derecha, la que entró después del corte](frontend/img/l264-web-tablero.png)

![«Recolectar»: el despacho de la orden con lo reservado por línea](frontend/img/l264-web-recolectar.png)

![El tablero en tema oscuro](frontend/img/l264-web-tablero-oscuro.png)

![A 360 px: el filtro, «Imprimir todas» y las columnas una debajo de la otra](frontend/img/l264-web-movil-tablero.png)

### 12.4 «Despachados»

Sale **plegado**; se abre con la flecha o un clic en su cabecera. Arriba de la tabla lleva **su propio filtro**, que **no** cambia las columnas:

| Filtro | Qué hace |
|---|---|
| Recolectadas | Días de «Despachados» (**Hoy** por omisión, Ayer, Últimos 7 días…, Personalizado con Desde/Hasta) |
| Buscador («Buscar orden o cliente…») | Número de la orden, nombre o número del cliente o consignatario; se suma al buscador del tablero (entra la orden que cumpla los dos) |

Su **Limpiar** vuelve a hoy y quita su búsqueda (no toca el filtro del tablero).

Tabla paginada por el servidor (25 por página): Orden (con su estatus), Cliente, Zona, Recolectada, Recolecciones, Documento («Sin imprimir» o «DSP-… · impreso n») y Total, con la acción **«Reimprimir el documento de despacho»**. Ordenar por una columna o **Exportar** leen **todo** lo que dice el filtro, no solo la página. En el teléfono la tabla pasa a tarjetas.

![«Despachados» abierto: su filtro (Recolectadas y buscador) y la reimpresión](frontend/img/l264-web-despachados.png)

![«Despachados» a 360 px, en tarjetas](frontend/img/l264-web-movil-despachados.png)

### 12.5 El documento de despacho impreso

El ícono de imprimir, **«Imprimir todas»** y **«Reimprimir»** piden el contenido al servidor (`POST /api/v1/sales-dispatch/documents`, que asigna el DSP-##### en la primera impresión) y el navegador arma el PDF en **carta**:

**Orden de «Imprimir todas».** Imprime **todas** las órdenes que se ven en las dos columnas (con el filtro actual), en el **mismo orden** en que se ven en el tablero y en la pistola (primero las de «Sale hoy», luego «Sale después», urgentes primero dentro de cada columna). El botón dice el total real («Imprimir todas (n)»).

- banda con el logo de la compañía (o «TEIKEM») y el nombre de la compañía;
- el **DSP-#####** en grande, la **orden de venta**, su estatus y **URGENTE** si lo es;
- **dos códigos de barras** (Code 128): el de la **orden** (lo que escanea la pistola para abrirla, Lote 265) y el del **documento**;
- recuadros **Cliente**, **Entregar en** (la dirección del consignatario) o **Recoge**, y **Despacho** (zona, nivel, día de salida y almacén); la fecha de solicitud y la requerida, y las notas;
- las **líneas**: SKU, producto con sus **lotes** (lote, vencimiento y cantidad; en un kit, el SKU de la pieza), cantidad, precio, importe e IVU («Exento» si aplica);
- los **totales** en dólares y centavos: Subtotal, cada componente del IVU con su %, IVU total, Envío (si hay) y Total;
- al pie de cada hoja: cuándo se imprimió, la impresión n.º y **«DSP-… · OV-… — Página X de Y»** (contada por documento).

**«Imprimir todas»** manda las órdenes de las dos columnas con el filtro actual en **un solo PDF** (cada documento en hoja nueva). El servidor acepta hasta **100** por llamada, así que con más de 100 la web primero pregunta **«¿Imprimir las {n} órdenes?»** con el aviso «Son {n} órdenes: se imprimen todas en {tandas} tandas de hasta 100, en el mismo orden del tablero, y salen en un solo PDF. Puede tardar un poco.» y los botones **«Imprimir las {n}»** y **«Cancelar»**; al confirmar pide las tandas una tras otra y arma un solo PDF con todas (si una tanda falla, sale el error y no se imprime nada, pero las órdenes de las tandas anteriores ya quedaron numeradas). Con 100 o menos imprime sin preguntar. Sale por la **impresora de documentos de esta estación** (QZ Tray directo si está configurada; si no, el diálogo de impresión del navegador; en un teléfono se descarga el PDF), con el aviso «Documento DSP-00012.» o «4 documentos.» y por dónde salió. Los errores del servidor (sección 9) salen tal cual en un aviso rojo.

![El documento de despacho de una orden con lote: el número, los dos códigos de barras, a dónde va y los totales](frontend/img/l264-web-documento.png)

### 12.6 Reglas de aviso: «Un solo correo para todos los destinatarios»

En **Sistema → Reglas de aviso**, dentro del canal **Correo** (cuando el correo está configurado en Teikem) está la casilla **«Un solo correo para todos los destinatarios»** con su explicación. Solo existe en el canal Correo; si el servidor la rechaza, su mensaje (sección 9: «"Un solo correo para todos" solo vale para el canal correo.») sale tal cual debajo de la ventana. La regla **«Almacén: orden nueva (correo al grupo)»** la trae marcada. El evento **«Orden de venta por despachar (almacén)»** está en la lista de eventos de **Nueva regla** (grupo Ventas) y prellena **«Personal del almacén (quienes pueden recolectar)»**.

![El canal Correo de la regla del correo al grupo con la casilla marcada](frontend/img/l264-web-regla.png)

## 13. Descuento por paquete en el documento de despacho (Lote 277, 2026-12-30)

Si alguna línea del documento lleva **descuento por paquete** de una oferta ([18 §35](18-ordenes-de-venta.md#35-precio-por-paquete-de-la-oferta-el-descuento-del-renglón-lote-277-2026-12-30)), el documento impreso lo muestra:

| Parte | Qué cambia |
|---|---|
| Tabla de líneas | Dos columnas más, **Descuento** y **Neto**, después del importe. Una línea sin descuento dice «—» en Descuento |
| Totales | Antes del Subtotal salen **Importe** y **Descuento por paquete**. El Subtotal ya es el neto |
| IVU de la línea | En proporción al neto de lo que sale, no a la cantidad |

- **Despacho parcial.** Si sale todo lo pedido, el descuento es el de la línea de la orden. Si sale una parte, es el de esa cantidad con la copia del paquete: **lo mismo que costará al facturarla**.
- Un documento sin ninguna línea con descuento se imprime como siempre, con sus siete columnas.
- Por el API, cada línea del documento trae `lineAmount` (cantidad × precio), `discountAmount` y `amount` (el neto, lo que suma el subtotal).

No hay captura: el PDF se arma en el navegador y se probó por sus reglas.
