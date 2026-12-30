# 71 — Recibo: lotes con vencimiento obligatorio y recibo repartido en varias posiciones y lotes

<!-- kemi:staff -->

Lote 262 (2026-12-09). Dos cambios en la recepción del almacén (capítulo [06](06-inventario-y-almacen.md), recepción, y [09](09-app-almacen.md), app de almacén):

1. Un producto **por lote** ya **no se recibe** sin su **número de lote** ni sin su **fecha de vencimiento**: el servidor lo bloquea (no es un aviso).
2. En un recibo contra **orden de compra** o **aviso de llegada**, el mismo producto se puede recibir en **varias posiciones** y en **varios lotes**: la línea del documento se reparte en varias líneas «hermanas» y lo esperado se reparte entre ellas, así el recibo y la orden de compra cuentan el **total** y no marcan una diferencia falsa.

## 1. Qué es y para quién

- **El receptor** (web y app de almacén): captura el lote con su vencimiento y, si la mercancía llega en dos lotes o se guarda en dos posiciones, **reparte** la línea.
- **El cliente 3PL** (portal) y quien da de alta un **aviso de llegada**: el lote sigue siendo opcional en el aviso, pero si lo pone debe poner su vencimiento.
- **Compras**: una orden de compra de 100 recibida como 60 del lote A y 40 del lote B queda **Recibida** sin diferencia.
- **Soporte**: las secciones 7 y 8 dicen qué mensaje sale y qué hacer.

Todo es del módulo **Almacén, lotes y series** (`WMS_LOTSERIAL`); recibir contra una orden de compra pide además el módulo **Compras** (`PURCHASING`) y el permiso `purchasing.receive`, como siempre.

## 2. Permisos y módulo

| Qué | Permiso | Módulo |
|---|---|---|
| Capturar lote y vencimiento en una línea, agregar, quitar y repartir líneas, confirmar | `warehouse.receive` | `WMS_LOTSERIAL` |
| Ver el recibo con sus líneas hermanas | `inventory.view` | `WMS_LOTSERIAL` |
| Recibir contra una orden de compra | `warehouse.receive` + `purchasing.receive` | `WMS_LOTSERIAL` + `PURCHASING` |
| Dar de alta o editar un aviso de llegada | los de siempre (capítulo 06) | `WMS_LOTSERIAL` |

**No hay permisos nuevos** en este lote. Sin el permiso, el API responde 403 «No tiene permiso para esta acción.» aunque el botón no se vea.

## 3. Lote y vencimiento obligatorios

### 3.1 Cuándo se exige

| Momento | Qué se revisa | Si falta |
|---|---|---|
| Al **capturar** un lote en una línea (alta del recibo, agregar línea, editar la línea, una parte del reparto, una parte desde el aparato) | Que el lote tenga vencimiento: el que se escribe o el que ya tenía el lote guardado | 400 «El producto {sku} se controla por lote: indique la fecha de vencimiento del lote.» en la clave del lote (`lot`, `line.lot`, `lines[i].lot` o `parts[i].lot`) |
| Al **confirmar** el recibo o una **tanda** | Cada línea de un producto por lote que recibe algo nuevo: que tenga lote y que su lote tenga vencimiento | Sin lote: 400 «El producto {sku} se controla por lote: indique el lote.»; con un lote sin fecha: 400 «El lote {lote} de {sku} no tiene fecha de vencimiento; indíquela para poder recibirlo.» (clave `lines[i]`) |
| Al dar de alta o editar un **aviso de llegada** | Si la línea trae lote, que traiga vencimiento | 400 «Indique el vencimiento del lote.» (clave `lines[i].expiryDate`) |

- Una línea de un producto por lote se puede **guardar sin lote** mientras el recibo está abierto (por ejemplo, para ir contando); lo que no se puede es **confirmarla** así si recibió algo.
- Una línea en **0** no mueve inventario: no pide ni lote ni vencimiento.
- Los productos **por serie** no cambian: su lote sigue siendo opcional y, si lo traen, el vencimiento también.
- Lo ya asentado en **tandas** anteriores no se vuelve a revisar: al cerrar un recibo con tandas solo se revisan las líneas con unidades nuevas.

### 3.2 Devoluciones

En un recibo de **devolución** (tipo `RETURN`, incluidas las devoluciones de venta del capítulo 20) el vencimiento **solo se exige si el lote es nuevo**. Un lote que ya existía sin fecha (de antes de este lote) se acepta tal cual: la mercancía que regresa no siempre trae la fecha a la vista.

### 3.3 Un lote viejo sin fecha se completa

Si el lote ya existe y **no tiene vencimiento** (por ejemplo, entró antes de este cambio o por un ajuste), al recibirlo de nuevo se escribe la fecha y el lote **queda completado** con ella. El cambio queda en la bitácora del producto.

- Si el lote **ya tiene** vencimiento, no hace falta escribirlo otra vez: basta el número.
- Si se escribe una fecha **distinta** a la que ya tiene, sigue siendo el 409 de siempre: «El lote {lote} ya existe con otras fechas; corrija las fechas o use otro número de lote.». La fecha de fabricación no se completa.
- Un recibo con **tandas** cuya línea tiene un lote sin fecha: se puede volver a mandar **el mismo** lote con su fecha (no cuenta como cambiar el lote); cambiarlo por otro sigue siendo 409 «La línea ya tiene unidades confirmadas en tandas: no se puede cambiar su producto ni su lote, ni quitarla del recibo.».

### 3.4 Vencimiento cercano: solo aviso

Un vencimiento **ya pasado** o a **30 días o menos** no bloquea: la pantalla lo avisa al lado de la fecha para que el receptor lo revise (puede ser un error de captura o mercancía que hay que apartar).

## 4. El recibo repartido: varias posiciones y varios lotes

### 4.1 Líneas hermanas

Cada línea del documento (orden de compra o aviso de llegada) puede recibirse en **varias líneas del recibo**: las **hermanas**. Comparten la misma línea del documento (`asnLineId`) y cada una lleva su cantidad, su lote, su posición destino y su posición de recepción.

- Lo **esperado** de la línea del documento se **reparte** entre sus hermanas: primero se cubre lo que cada una ya asentó en tandas, luego se llena cada una hasta lo que recibió, en orden, y lo que sobre (el faltante) va a la **última**. La suma siempre es lo esperado del documento.
- Por eso 100 esperados recibidos como 60 + 40 quedan **sin diferencia** (60 esperados y 60 recibidos; 40 y 40), el recibo pasa a **Recibido** y la orden de compra recibe **100** de su línea.
- Si llega de más, la diferencia sale en la hermana que recibió de más y el recibo queda **Recibido con diferencia**, como siempre. Si llega de menos, el faltante sale en la última.
- En la ficha, cada línea trae `documentExpectedQty` (lo esperado de la línea del documento) y `splitCount` (cuántas hermanas tiene). La web las agrupa bajo la línea del documento.

### 4.2 Cómo nacen las hermanas

| Cómo | Qué pasa |
|---|---|
| **Repartir** una línea (sección 4.3) | La parte 0 se queda en la línea; las demás nacen como hermanas |
| Capturar desde el aparato el mismo producto del documento con **otro lote** u **otra posición destino** | Nace una hermana (antes: 400 «Ya se capturó {sku} con destino…» o una línea extra que no contaba contra la orden) |
| **Agregar línea** con un producto que ya está en el documento | Entra como hermana de su línea del documento (cuenta contra la orden de compra) |
| Agregar un producto que **no** está en el documento | Línea **extra**, como siempre (no cuenta contra la orden de compra; entra como ajuste de entrada) |

Si el producto aparece en **varias** líneas del documento, la hermana se une a la que tiene **más pendiente**.

### 4.3 Repartir una línea

`POST /api/v1/receipts/{publicId}/lines/{lineId}/split` (permiso `warehouse.receive`) con `{ "parts": [ … ], "rowVersion": "…" }`. Cada parte:

| Campo | Regla |
|---|---|
| `receivedQty` | Obligatoria, 0 o más, hasta 3 decimales |
| `lot` | `{ number, manufactureDate?, expiryDate }`; en productos por lote el vencimiento es obligatorio (sección 3). Sin `lot`, la parte toma el lote de la línea |
| `targetBinId` o `targetBinCode` | Posición destino (de guardado, del almacén, activa). Sin ella, la parte toma la de la línea |
| `stagingBinId` | Posición de recepción. Sin ella, la de la línea |

- De **2 a 20** partes. La parte 0 reescribe la línea; las demás nacen como hermanas (en un recibo con documento, de la misma línea del documento; en uno ciego o de devolución, como líneas nuevas y lo esperado capturado a mano se reparte entre ellas).
- Funciona en **todo recibo abierto**: con o sin documento, con acomodo o directo a posición.
- Cada parte se valida igual que una línea nueva (mismos mensajes, con la clave `parts[i].…`).
- Todo o nada: si una parte tiene un error, no cambia nada.
- **No se reparte**: un producto **por serie** (sus series se capturan en una sola línea), una línea con **cruce de plataforma** asignado, una línea de un recibo **confirmado**.
- Con **tandas**: lo ya asentado se queda en la línea; la parte 0 debe conservar el lote de la línea y no bajar de lo asentado.
- El daño declarado de la línea se queda en la parte 0.

### 4.4 Quitar una hermana

`DELETE /api/v1/receipts/{publicId}/lines/{lineId}` quita una hermana mientras quede **otra** de la misma línea del documento; lo esperado vuelve a repartirse entre las que quedan. La **única** línea de una línea del documento sigue sin quitarse: 409 «Las líneas del aviso de llegada no se eliminan; capture 0 como recibido.».

### 4.5 En la app de almacén

- Al escanear un producto por lote, la app pide el **lote y su vencimiento** (los dos obligatorios: sin ellos «Agregar»/«Siguiente» se queda apagado y dice qué falta); si la línea del aviso ya trae lote y vencimiento, los propone (el de la primera línea de ese producto con algo pendiente). Vencido o a 30 días o menos: solo un aviso en naranja.
- El mismo producto del documento se puede dejar en **dos posiciones** o en **dos lotes**: ya no sale «No se puede enviar así»; el servidor crea las hermanas al recibir. El reparto por posición del recibo directo también vale contra el documento; dos lotes se capturan por separado (escaneando el producto otra vez). Detalle en el [capítulo 09](09-app-almacen.md).
- La app de almacén vieja **se actualiza junto con el servidor** (ver `docs/lote262-decisiones.md`): una app que mande un lote sin vencimiento recibiría el 400 en la cola.
- Lote 269: el recibo repartido lleva **una sola fecha de recepción** (la del encabezado): las partes y las hermanas no tienen fecha propia, y con tandas la fecha queda fija desde la primera. Ver el capítulo [76](76-fecha-del-documento.md).

## 5. Estatus y transiciones

No hay estatus nuevos. El recibo sigue **Esperado → Recibiendo ↔ Con diferencia → Recibido / Recibido con diferencia → Acomodado** (capítulo 06), siempre por el mismo motor de estatus. Repartir, agregar o quitar hermanas vuelve a calcular si hay sobrante (Con diferencia) con lo esperado ya repartido.

| De | A | Quién | Efecto del Lote 262 |
|---|---|---|---|
| Recibiendo | Con diferencia | El sistema, al guardar líneas | Solo si la **suma** de las hermanas pasa lo esperado del documento |
| Recibiendo | Recibido | Quien confirma (`warehouse.receive`) | Bloqueado si una línea por lote no tiene lote o su lote no tiene vencimiento (400) |
| Con diferencia | Recibido con diferencia | Quien confirma | Igual: el vencimiento se exige antes de asentar |

## 6. Rotación y salidas (no cambia)

La recolección, la reserva y las salidas ya respetan **FEFO** (sale primero lo que vence antes) o **FIFO** según la compañía y el producto (capítulo 06 §2.2), y el empaque y el despacho conservan el lote. Con el vencimiento obligatorio, FEFO ya no tiene lotes «sin fecha» al final de la fila.

## 7. Mensajes de error

| Caso | Mensaje exacto | HTTP |
|---|---|---|
| Lote capturado sin vencimiento en un producto por lote (o lote existente sin fecha y sin escribirla) | `El producto {sku} se controla por lote: indique la fecha de vencimiento del lote.` | 400 |
| Confirmar (o confirmar una tanda) una línea por lote cuyo lote no tiene vencimiento | `El lote {lote} de {sku} no tiene fecha de vencimiento; indíquela para poder recibirlo.` | 400 |
| Confirmar una línea por lote que recibió algo sin lote | `El producto {sku} se controla por lote: indique el lote.` | 400 |
| Aviso de llegada: línea con lote y sin vencimiento (`lines[i].expiryDate`) | `Indique el vencimiento del lote.` | 400 |
| Lote existente con otro vencimiento u otra fabricación | `El lote {lote} ya existe con otras fechas; corrija las fechas o use otro número de lote.` | 409 |
| Repartir con menos de dos partes (`parts`) | `Indique al menos dos partes para repartir la línea.` | 400 |
| Repartir en más de 20 partes (`parts`) | `Una línea se reparte en como máximo 20 partes.` | 400 |
| Repartir un producto por serie (`parts`) | `El producto {sku} se controla por serie: sus series se capturan en una sola línea.` | 400 |
| Parte sin cantidad (`parts[i].receivedQty`) | `Indique la cantidad recibida.` | 400 |
| El reparto dejaría el recibo con más de 200 líneas (`parts`) | `El recibo admite como máximo 200 líneas.` | 400 |
| Repartir una línea con cruce de plataforma asignado | `La línea tiene asignaciones de cruce de plataforma; cancélelas antes de eliminarla.` | 409 |
| Repartir una línea con tandas cambiando su lote o bajando de lo asentado | `La línea ya tiene unidades confirmadas en tandas: no se puede cambiar su producto ni su lote, ni quitarla del recibo.` | 409 |
| Repartir con un `rowVersion` que ya no es el del recibo | `El registro fue modificado por otro usuario; recargue e intente de nuevo.` | 409 |
| Repartir, agregar o quitar en un recibo confirmado | `El recibo {n} ya fue confirmado; no se puede modificar.` | 422 |
| Quitar la única línea de una línea del documento | `Las líneas del aviso de llegada no se eliminan; capture 0 como recibido.` | 409 |

## 8. Casos frecuentes y para soporte

- **«Llegaron 100 de la orden en dos lotes»**: capture la línea con el primer lote y la cantidad que vino de él; con **Repartir** agregue la segunda parte con el otro lote (y su vencimiento). Confirme: queda Recibido y la orden de compra recibe 100.
- **«No cabe todo en una posición»**: reparta la línea en dos partes con su posición destino cada una (directo a posición) o déjelas con su destino para el acomodo.
- **«Me dice que el lote no tiene fecha y el lote ya existe»**: es un lote viejo sin vencimiento. Escriba la fecha del empaque: el lote queda completado y ya se confirma.
- **«Escribí otra fecha y me dice que ya existe con otras fechas»**: ese lote ya tiene vencimiento y es distinto; revise la etiqueta (quizá es otro lote) o use otro número.
- **«Agregué una línea del mismo producto y ahora es parte de la línea de la orden»**: es lo correcto desde el Lote 262; si fue un error, quítela (la hermana sí se quita).
- **Antes de desplegar en una compañía con datos** (Depot): correr la consulta de diagnóstico de `docs/lote262-decisiones.md` para ver lotes sin vencimiento con existencia, recibos abiertos que ya no se podrán confirmar sin fecha y avisos con lote sin vencimiento.

## 9. Lo que NO hace

- No exige lote en los **ajustes** ni en el Kárdex (el registro de inventario sigue sin exigir lote; decisión del lote).
- No reparte productos **por serie**.
- No vuelve obligatorio el lote en el **aviso de llegada**: solo exige el vencimiento cuando el aviso trae lote.

## 10. En pantalla (web)

Pantalla **Almacén → Recibo**, ficha del recibo a la derecha (permiso `warehouse.receive`, módulo `WMS_LOTSERIAL`).

### 10.1 Lote y vencimiento en la rejilla

- Al escoger un producto **por lote** en una línea nueva, el lote y el vencimiento se piden ahí mismo: los dos llevan asterisco (`Lote *`, `Vencimiento *`). Sin el vencimiento la línea no se guarda y debajo sale el mensaje exacto del servidor: «El producto {sku} se controla por lote: indique la fecha de vencimiento del lote.», con la fecha marcada en rojo (`aria-invalid`). En un recibo de **devolución** la pantalla no lo exige (el servidor lo pide solo si el lote es nuevo).
- En **Lote y series** (ícono de etiqueta de la fila) el vencimiento también lleva asterisco y el mismo mensaje.
- Cada línea guardada muestra debajo del producto su lote y su vencimiento («Lote A-1 · vence 12/29/2026») y, en un recibo con acomodo, su posición destino («Destino P-01»).
- Vencido o a **30 días o menos**: un aviso en ámbar («Este lote vence en 20 días.») o en rojo («Este lote ya venció hace 3 días: revise la fecha o aparte la mercancía.»). Solo avisa: no impide guardar ni confirmar.
- Una línea por lote que recibió algo **sin lote** o con un lote **sin vencimiento** dice «Falta el lote: indíquelo con «Lote y series».» (o «Falta el vencimiento del lote…») y **Confirmar recibo** (y **Confirmar tanda**) quedan apagados con el motivo «Falta el lote o su vencimiento en {n} línea(s) por lote.».

![Recibo contra orden de compra: la línea por lote recibió 60 sin lote; «Falta el lote» en la fila y Confirmar apagado con su motivo](frontend/img/l262-web-falta-lote.png)

### 10.2 Repartir una línea

El ícono **Repartir en varias posiciones o lotes** (cuadrícula) sale en toda línea guardada de un recibo **abierto**, con o sin orden de compra o aviso, directo a posición o con acomodo. No sale en productos por serie ni en líneas con cruce de plataforma. Con algo tecleado sin guardar en la fila, el ícono queda apagado hasta guardar.

- La ventana «Repartir {sku}» trae dos partes: la **parte 1** con lo recibido de la línea («se queda en esta línea») y la **parte 2** con lo que falta para lo esperado; las dos con el lote, el vencimiento y la posición de la línea, para cambiar solo lo que haga falta.
- Cada parte: **Cantidad \***, **Posición destino** (vacía = la de la línea) y, en productos por lote, **Lote \*** y **Vencimiento \*** (con el aviso de vencido o a 30 días). **Agregar parte** suma otra (hasta 20, y sin pasar de 200 líneas en el recibo); la ✕ de una parte la quita (mínimo dos).
- Abajo, «Suma de las partes: {total} · esperado de la línea: {n}».
- **Repartir** manda todo de una vez (`POST …/split`): o se guarda todo o nada. Los errores de una parte salen bajo su campo (`parts[i].…`, mensaje exacto del servidor); los demás (409 «El registro fue modificado por otro usuario…», tandas, cruce de plataforma, 422 recibo confirmado) salen arriba en la ventana.
- Si la línea ya tiene unidades confirmadas en **tandas**, la parte 1 conserva su lote (no se puede cambiar) y no baja de lo ya confirmado: «La parte 1 no puede bajar de lo ya confirmado en tandas ({n}).».

![Repartir: parte 1 con 60 del lote A (vence en 20 días: aviso) y parte 2 con 40 del lote B sin vencimiento: el mensaje exacto del servidor bajo la fecha](frontend/img/l262-web-reparto-sin-vencimiento.png)

![Repartir con las dos partes completas: suma 100, igual a lo esperado de la línea](frontend/img/l262-web-reparto.png)

### 10.3 Líneas hermanas agrupadas

Las líneas del recibo que comparten una misma línea del documento van juntas: primero una **fila principal** (SKU, producto, «Línea del documento en {n} partes», lo **esperado del documento**, la suma de lo recibido y su diferencia) y debajo cada hermana como **«↳ parte n»** con su parte de lo esperado, su lote, su vencimiento y su posición. Ordenar por una columna mueve el grupo entero (las partes siguen debajo de su fila principal).

- La **✕** (Quitar esta parte) de una hermana la quita después de confirmar «Quitar la parte»; lo esperado se vuelve a repartir entre las que quedan. La única línea de una línea del documento no tiene ✕ (se captura 0).
- A 360 px cada línea es una tarjeta y las partes van con sangría debajo de la tarjeta principal; nada genera scroll horizontal.

![Hermanas agrupadas: fila principal con 100 del documento y «↳ parte 1» (lote A, P-01, aviso de 20 días) y «↳ parte 2» (lote B, P-02)](frontend/img/l262-web-hermanas.png)

![La misma ficha a 360 px en tema oscuro: tarjeta principal y las partes con sangría](frontend/img/l262-web-hermanas-movil.png)

### 10.4 Aviso de llegada

En **Nuevo aviso de llegada** (y al editar uno esperado), una línea de un producto por lote con número de lote pide el vencimiento (`Vencimiento *`); sin él, «Indique el vencimiento del lote.» bajo la fecha. El lote sigue siendo opcional.

### 10.5 Captura por empaque de recibo (Lote 274, 2026-12-30)

Si el producto tiene **empaque de recibo** (Editar producto → bloque **Empaque**; [06 — Empaque del producto](06-inventario-y-almacen.md#empaque-del-producto-2026-10-09)), bajo **Recibido** de la línea sale el botón **Por empaque** y el equivalente («= 3 × Tarima de 480»). El botón abre **«Cantidad por empaque: Tarima de 480»**: se escribe **Cuántos empaques** y, si hay, las **Unidades sueltas**, y **Usar el total (1440)** pone 1440 en *Recibido*. **Entran unidades**: el recibo, el inventario y el Kárdex no cambian. En **Repartir**, cada parte trae el mismo botón bajo su *Cantidad*.

Un producto sin empaque de recibo se captura en unidades, aunque tenga empaque de almacenaje o de despacho. Desde el Lote 276 cada línea del recibo trae su empaque de recibo: **no hace falta `inventory.view`** para ver **Por empaque** y el equivalente. Solo una línea que se acaba de escoger y todavía no se guardó lee el empaque del producto con ese permiso; sin él se captura en unidades, como siempre. No hay mensajes de error nuevos del servidor; en la ventana, algo que no es un número da `Escriba números enteros en empaques, filas, columnas y fondo (el fondo, 1 o más) y un número en unidades sueltas.`

![Recibo: «Por empaque» y «= 3 × Tarima de 480» bajo Recibido](frontend/img/empaques-almacen-e21-recibo-equivalente.png)

![La ventana «Cantidad por empaque: Tarima de 480»: 3 tarimas son 1440 unidades](frontend/img/empaques-almacen-e21-recibo-por-tarima.png)
