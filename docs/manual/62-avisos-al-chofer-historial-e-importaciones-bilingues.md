# 62 — Avisos al chofer, historial de estatus e importaciones: cada uno en el idioma de quien lo lee

<!-- kemi:staff -->

Fase F4 del plan de mensajes bilingües (2026-12-03). Tres cosas que el sistema guarda en español y que hasta ahora se leían siempre en español:

1. los **avisos al chofer** (la bandeja de su app y el aviso emergente al teléfono) y los **mensajes de la estación de escaneo**;
2. los **comentarios del historial de estatus** que escribe el sistema («Crédito excedido autorizado por…», «Recogido desde la app por…»);
3. el **resultado de las importaciones**: los errores y avisos por fila y el motivo completo de la bandeja de integraciones.

La regla es la de siempre: **¿quién va a leer esto?**

| Qué | Lo lee | Idioma |
|---|---|---|
| Bandeja de avisos de la app del chofer | El chofer | El de la **petición**, si la app lo manda; si no, el **guardado del chofer** (su usuario, si no su ficha, si no la compañía) |
| Aviso emergente (push) al teléfono | El chofer, sin la app abierta | El **guardado del chofer** |
| Aviso que escribe la oficina a un chofer | El chofer | **No se traduce**: sale como se escribió |
| Mensajes de la estación de escaneo, del cierre del conteo y de «asignar en la calle» | Quien escanea o asigna | El de la **petición** |
| Comentarios del sistema en el historial de estatus | Quien mira el historial | El de la **petición** |
| Errores y avisos por fila de una importación (vista previa, resultado y lote ya guardado) | Quien hace la petición | El de la **petición** |
| Motivo de la bandeja de integraciones (pantalla y CSV) | Quien mira | El de la **petición** |
| Lo que escribió una persona (aviso de la oficina, comentario libre, nombre de variante, valores del archivo) | Quien lo abre | **Nunca cambia** |

> **Cómo funciona.** El sistema sigue **guardando** estos textos en español y los **traduce al mostrarlos** (o al mandar el push) cuando conoce el mensaje. Por eso sirve también para lo que ya estaba guardado antes de esta fase: **no se migró nada**. Un texto que el sistema no conoce sale **tal cual**, nunca vacío ni con error.

> **Qué no cambió.** Los **códigos** (`MANIFEST_DISPATCHED`, `STOP_ADDED`, `VALIDATED`…) y el campo `code` de los errores son iguales en los dos idiomas. No hay `db-update`, ni permisos, módulos o estatus nuevos. Los valores que usted escribió y los nombres de archivo no se traducen. El nombre de campo del motivo de la bandeja sale con su etiqueta (corrección posterior a la F4; sección 2.5), pero lo guardado en la base sigue con la llave.

> **Qué no está en esta fase.** Los nombres sembrados de informes y roles se hicieron en la fase F5 ([capítulo 63](63-nombres-de-sistema-bilingues.md)); los anuncios se hicieron en la fase F6 ([capítulo 64](64-anuncios-bilingues.md)); Kemi y la FAQ en inglés se hicieron en la fase F7 ([capítulo 65](65-kemi-y-faq-en-ingles.md)) y la paridad es/en de las pantallas en la fase F8 ([capítulo 66](66-paridad-de-idiomas-del-frontend.md)). Ver «Qué queda fuera» en [mensajes-f4-decisiones.md](../mensajes-f4-decisiones.md).

Los nombres de menús y botones se citan como los ve quien tiene la interfaz en inglés; el nombre en español va entre paréntesis la primera vez. Cada mensaje de este capítulo está en la [FAQ](faq.md#mensajes-bilingües-f4). Decisiones y pruebas del lote: [mensajes-f4-decisiones.md](../mensajes-f4-decisiones.md). Cómo se resuelve el idioma de una petición: [capítulo 59](59-idioma-de-los-mensajes.md). El idioma guardado de cada persona: [capítulo 60](60-idioma-preferido.md). Lo mismo para informes, CSV y resultados de trabajos: [capítulo 61](61-informes-csv-y-resultados-bilingues.md).

## 1. Qué hace y quién puede

No hay **permiso nuevo ni módulo nuevo**: cada funcionalidad usa el de su pantalla. El idioma se aplica solo; no se enciende ni se configura.

| Funcionalidad | Permiso | Módulo | Dónde |
|---|---|---|---|
| Bandeja de avisos del chofer | `driverapp.use` (el usuario debe estar vinculado a un chofer) | `LTL_GROUND` | App móvil del chofer → avisos (**Notices**); `GET /api/v1/driver-app/notices` |
| Aviso emergente (push) al teléfono | Trabajo programado, sin persona. El teléfono se registra con `POST /api/v1/driver-app/device` (`driverapp.use`) | `LTL_GROUND` | System → Scheduled jobs (Sistema → Trabajos programados) → «Driver push notifications» («Avisos emergentes a los choferes»), cada minuto; necesita Firebase configurado |
| Aviso que escribe la oficina | `trips.dispatch` | `LTL_GROUND` | `POST /api/v1/driver-notices` (cuerpo `{"driverPublicId", "title", "body"}`) |
| Estación de escaneo (escanear una pieza, cerrar el conteo) | `trips.scan` | `LTL_GROUND` | Transport → Scan station (Transporte → Estación de escaneo); `POST /api/v1/scan/action`, `POST /api/v1/scan/close-count` |
| Asignar en la calle (motivo por el que una orden no se puede mover) | `mobile.use` y `trips.streetassign` | `LTL_GROUND` | App móvil; `GET /api/v1/mobile/street/orders/{publicId}/targets`, campo `reason` |
| Historial de estatus | Cualquier persona con sesión (sin permiso propio); solo ve lo de su compañía | Sin módulo propio | Detalle de un envío → **History** (Historial) y las demás pantallas con historial; `GET /api/v1/status/history/{entityType}/{entityId}` |
| Rastro de una serie (historial de estatus de la serie) | `inventory.view` | `WMS_LOTSERIAL` | `GET /api/v1/inventory/serials/trace` |
| Importar envíos (órdenes) | Validar, confirmar y descartar: `orders.create`; consultar el lote: `orders.view` | `LTL_GROUND` | Transport → Shipments → **Import** (Transporte → Envíos → Importar); `POST /api/v1/orders/import/validate`, `GET /api/v1/orders/import/{batchPublicId}`, `POST …/confirm`, `POST …/discard` |
| Importar consignatarios | Validar, confirmar y descartar: `locations.create`; consultar: `locations.read` | `CATALOG` | Lists → Consignees → **Import** (Listas → Consignatarios → Importar); `POST /api/v1/locations/import/validate`, `…/validate-file`, `GET /api/v1/locations/import/{batchPublicId}`, `POST …/confirm`, `POST …/discard` |
| Importar productos, almacenes y posiciones | `inventory.manage` (productos) o `warehouse.manage` (almacenes y posiciones) | `WMS_LOTSERIAL` | `POST /api/v1/products/import`, `POST /api/v1/warehouses/import`, `POST /api/v1/bins/import` (multipart: `templatePublicId`, `file`, `commit`) |
| Importar proveedores y órdenes de compra | `purchasing.manage` | `PURCHASING` | `POST /api/v1/suppliers/import`, `POST /api/v1/purchase-orders/import` (multipart; `commit=false` simula) |
| Motivo de la bandeja de integraciones | `integrations.inbox` | `INTEGRATIONS` | System → Integrations / API → **Inbox** (Sistema → Integraciones / API → Bandeja); `GET /api/v1/integrations/inbox` y el CSV `GET /api/v1/integrations/inbox/export` (capítulo 61) |

## 2. Cómo se usa

### 2.1 Avisos al chofer

El sistema le deja al chofer un aviso cuando le despachan una ruta y cuando la oficina le agrega o le quita una parada. Se guardan en español, ya armados, y se traducen al mostrarlos o mandarlos:

| Tipo (`kind`) | Cuándo | Título y texto en español | Inglés |
|---|---|---|---|
| `MANIFEST_DISPATCHED` | Le despachan una ruta de entrega | «Nuevo manifiesto 2026-0042» / «Se le despachó un manifiesto. Ábralo en la app y acéptelo para salir.» | «New manifest 2026-0042» / «A manifest was dispatched to you. Open it in the app and accept it to leave.» |
| `MANIFEST_DISPATCHED` | Le despachan una ruta de recogida | «Nueva ruta de recogida P-1» / «Se le despachó una ruta de recogida. Ábrala en la app y acéptela para salir.» | «New pickup route P-1» / «A pickup route was dispatched to you. Open it in the app and accept it to leave.» |
| `STOP_ADDED` | La oficina agrega un envío a su ruta ya despachada | «Nueva parada en 2026-0042» / «Se agregó el envío ORD-7 (Farmacia (Ponce)) a su ruta. Revísela en la app.» | «New stop in 2026-0042» / «Shipment ORD-7 (Farmacia (Ponce)) was added to your route. Review it in the app.» |
| `STOP_REMOVED` | La oficina saca un envío de su ruta | «Parada quitada de R-9» / «Se sacó el envío ORD-1 de su ruta. Ya no tiene que atenderlo.» | «Stop removed from R-9» / «Shipment ORD-1 was removed from your route. You no longer have to handle it.» |
| `MESSAGE` | La oficina le escribe (`POST /api/v1/driver-notices`) | Lo que escribió la oficina | **Igual**: no se traduce |

**Idioma de la bandeja.** Si la petición trae idioma (`X-Lang`, `?lang=` o `Accept-Language`), ese. Si no trae ninguno, el **idioma guardado del chofer**: el de su usuario; si no, el de su ficha (`Driver.PreferredLang`); si no, el de la compañía; si no, español. Por el código de la app móvil, la app manda el idioma al iniciar sesión pero no al pedir los avisos: en la práctica el chofer lee su bandeja en el idioma que tiene guardado (el que elige con el selector, [capítulo 60](60-idioma-preferido.md)).

**Idioma del aviso emergente.** Siempre el guardado del chofer. El trabajo busca el idioma de cada chofer una vez por pasada y traduce título y texto antes de mandarlos a todos sus teléfonos. El aviso de la oficina sale tal cual.

**Lo ya guardado** no se cambia: en la base el aviso sigue en español (`DriverNotice.Title` y `Body`). Un aviso de oficina que por casualidad empieza con «Nuevo manifiesto…» **no** se traduce: el sistema mira el tipo (`kind`), no el texto.

**Canal de Android.** El nombre del canal de avisos de la app («Avisos» / «Notices») se toma del idioma de la app cuando el teléfono se registra para recibir avisos. Esto se hizo en el código; no se probó en un teléfono.

### 2.2 Mensajes de la estación de escaneo y de «asignar en la calle»

Quien escanea ve el mensaje del resultado en el idioma de su pantalla. Los mensajes armados con varias frases se traducen **frase por frase** y luego se juntan, para que no queden a medias:

| Español (como se arma) | Inglés |
|---|---|
| Asignado a la ruta 2026-0001. (brincó 2 estatus) | Assigned to route 2026-0001. (skipped 2 status(es)) |
| Va a cerrar el conteo del envío {0}. | You are about to close the count of shipment {0}. |
| No se escanearon {0} pieza(s) y quedarán «Por verificar»: {1}. | {0} piece(s) were not scanned and will be "To verify": {1}. |
| Aparecieron {0} pieza(s) y se creará un envío nuevo con ellas (mismo cliente y consignatario, estatus «{1}»). | {0} piece(s) turned up and a new shipment will be created with them (same client and consignee, status "{1}"). |
| Conteo cerrado: el envío {0} está completo. | Count closed: shipment {0} is complete. |
| Conteo cerrado: al envío {0} le faltan {1} de {2} piezas («Por verificar»). | Count closed: shipment {0} is missing {1} of {2} pieces ("To verify"). |

La primera fila es un ejemplo de lo compuesto: el mensaje de la ruta más la nota «(brincó N estatus)» (inglés: «(skipped N status(es))»). Con la pantalla en español todo sale exactamente como antes. El resto de los mensajes del escaneo ya salía en el idioma de la pantalla desde la F1.

En **asignar en la calle**, el motivo por el que una orden no se puede mover (`reason` de `GET /api/v1/mobile/street/orders/{publicId}/targets`) también sale en el idioma de la petición.

### 2.3 Comentarios del historial de estatus

Cuando el sistema cambia un estatus escribe, a veces, un comentario («Despacho DSP-1», «Pagada por completo»). Se guarda en español; al pedir el historial se traduce al idioma de la petición. Una persona que escribe su propio comentario (por ejemplo, el de una aprobación) lo ve **como lo escribió**.

El historial se lee con `GET /api/v1/status/history/{entityType}/{entityId}` (por ejemplo, en el detalle de un envío, tarjeta **History**) y, para las series de inventario, en el rastro de la serie. Ejemplos con la pantalla en inglés:

| Se guardó en español | Se muestra en inglés |
|---|---|
| Crédito excedido autorizado por Ana Rivera (límite 5,000.00, en curso 4,800.00, esta orden 450.00) | Credit limit exceeded, authorized by Ana Rivera (limit 5,000.00, outstanding 4,800.00, this order 450.00) |
| Modificación n.º 4 | Modification #4 |
| Aprobado por Ana Ruiz: límite de crédito sin límite, término Net 30. | Approved by Ana Ruiz: no credit limit, term Net 30. |
| Recogido desde la app por Juan (lo entregó Pedro). | Picked up from the app by Juan (delivered by Pedro). |
| Envío ORD-9 cancelado | Shipment ORD-9 cancelled |
| Pagada por completo | Paid in full |
| Cierre automático: el conteo cuadra. | Automatic close: the count matches. |

Lo que se tradujo, por área: órdenes de venta (crédito excedido, modificaciones, adiciones, despacho y devolución), clientes y portal (aprobación y rechazo de un prospecto, reinvitación), facturación y liquidaciones, envíos (cancelado, recogido o no recogido desde la app, reasignado, devuelto, importaciones), flota (vehículo según su orden de trabajo) y almacén (compras, recibos, conteos, citas y cruce de plataforma). Los comentarios de rutas y despacho que ya tenían traducción desde la F1 también se muestran en inglés.

Dos detalles:

- **Crédito excedido y precios.** Quien no tiene `orders.view_price` ve el comentario **sin las cifras** («Crédito excedido autorizado por Ana Rivera»); la versión sin cifras también se traduce («Credit limit exceeded, authorized by Ana Rivera»).
- **Una frase completa por caso.** Los comentarios con partes opcionales (aprobar con o sin límite, término o nota; recoger con o sin quien lo entregó y distancia) se escriben como frases completas distintas, y cada una tiene su traducción. El texto en español es el mismo de antes.

### 2.4 Resultado de una importación

Importar envíos: **Transport → Shipments → Import** (Transporte → Envíos → Importar). Elija la plantilla y el cliente, suba el archivo y mire la vista previa: la columna **Remarks** (Observaciones) trae los errores y avisos de cada fila **en el idioma de su pantalla**. Con la pantalla en inglés se ve, por ejemplo, «Package type: Unknown package type: XYZ.» y «Pieces: The number of pieces must be a whole number.» (captura `frontend/img/f4-importacion-en.png`; en español, `f4-importacion-es.png`).

Qué se traduce:

- El **error de cada campo** y los **avisos** de cada fila (vista previa, resultado de confirmar y lote ya guardado).
- El **error de crear una fila** al confirmar.
- El **detalle de las líneas** de un envío con varias líneas.
- El nombre que el sistema le pone a una variante sin nombre en el importador de consignatarios: «Variante 2» → «Variant 2». Una variante a la que usted le puso nombre se queda con su nombre.
- El resultado de las importaciones que no guardan lote (productos, proveedores, almacenes, posiciones y órdenes de compra): errores por fila y avisos de cada orden de compra.

El lote **se guarda en español** (`ImportBatch.RowsJson`). Cambiar el idioma de la pantalla y volver a abrir el mismo lote (`GET …/import/{batchPublicId}`) lo muestra en el idioma nuevo, sin volver a validar el archivo. Los **valores del archivo** (lo que usted escribió en cada celda) no se tocan. El nombre de campo del motivo de la bandeja sí sale con su etiqueta (sección 2.5).

Los mensajes de esta fase están en la sección 4.3 y, uno por uno, en la [FAQ](faq.md#mensajes-bilingües-f4).

### 2.5 Motivo de la bandeja de integraciones

Cuando una integración lee un archivo con envíos que no se pudieron crear, deja cada uno en la **Bandeja** con su motivo. El lector corre sin nadie conectado y guarda el motivo en español, en un solo texto con tramos separados por « | ». Al mostrarlo (pantalla, lista del API y CSV) cada tramo se traduce **por separado**:

| Forma del tramo | Ejemplo guardado | Con la pantalla en inglés |
|---|---|---|
| Un mensaje solo | El envío no se pudo procesar. | The shipment could not be processed. |
| Fila y campo | Fila 3 · pieceNumber: El número de pieza PCS-1 se repite en la fila 1 del archivo. | Row 3 · Piece no. (label): Piece number PCS-1 is repeated in row 1 of the file. |
| Campo | consigneeCode: No existe un consignatario con el código 'X9' para este cliente. | Consignee (number): There is no consignee with code 'X9' for this client. |
| Archivo | Archivo pedidos.csv: El archivo no tiene filas de datos. | File pedidos.csv: The file has no data rows. |

Un motivo completo queda así: «There are lines with errors; review the shipment detail. | Row 3 · Piece no. (label): Piece number PCS-1 is repeated in row 1 of the file.» (captura `frontend/img/f4-bandeja-en.png`; con la pantalla en español sale «Fila 3 · N.º de pieza (label): …», captura `frontend/img/f4-bandeja-es.png`). **Desde la corrección posterior a la F4** el nombre del campo sale con su etiqueta, la misma de «Mapeo» en la pantalla de importar (`pieceNumber` → «N.º de pieza (label)» en español y «Piece no. (label)» en inglés; el campo que el sistema no conoce sale como está). **Lo guardado en la base sigue con la llave** (`pieceNumber`); la etiqueta se pone al mostrar. Los nombres de archivo (`pedidos.csv`) no se traducen. Un tramo cuyo mensaje el sistema no conoce sale tal cual, pero su prefijo («Row N ·», «File X:») y el nombre del campo sí se traducen.

**Llave y etiqueta de cada campo** (`ImportResultText.FieldLabel`; la misma palabra que en «Mapeo» de la pantalla de importar):

| Llave (lo guardado) | Español | Inglés |
|---|---|---|
| `orderNumber` | N.º de envío | Shipment no. |
| `waybillNumber` | Conduce (número de envío) | Waybill (shipment number) |
| `clientInvoiceNumber` | N.º de factura | Invoice no. |
| `serviceType` | Servicio | Service |
| `consigneeName` | Consignatario (nombre) | Consignee (name) |
| `consigneeCode` | Consignatario (número) | Consignee (number) |
| `line1` | Dirección | Address |
| `line2` | Dirección (línea 2) | Address (line 2) |
| `city` | Pueblo | Town |
| `state` | Estado o región | State or region |
| `postalCode` | ZIP | ZIP |
| `country` | País | Country |
| `contactPhone` | Teléfono de contacto | Contact phone |
| `packageType` | Tipo de paquete | Package type |
| `pieces` | Piezas | Pieces |
| `weightKg` | Peso (kg) | Weight (kg) |
| `volumeM3` | Volumen (m³) | Volume (m³) |
| `description` | Descripción | Description |
| `codAmount` | Monto COD | COD amount |
| `requestedDate` | Fecha solicitada | Requested date |
| `notes` | Notas | Notes |
| `reference` | Referencia | Reference |
| `pieceNumber` | N.º de pieza (label) | Piece no. (label) |
| `pickupName` | Recogida (nombre) | Pickup (name) |
| `pickupLine1` | Recogida (dirección) | Pickup (address) |
| `pickupLine2` | Recogida (línea 2) | Pickup (line 2) |
| `pickupCity` | Recogida (pueblo) | Pickup (city) |
| `pickupState` | Recogida (estado o región) | Pickup (state or region) |
| `pickupPostalCode` | Recogida (ZIP) | Pickup (ZIP) |
| `zone` | Zona o ruta | Zone or route |
| `lines` | Líneas | Lines |

Esto resuelve el límite que la F3 dejó anotado en el [capítulo 61](61-informes-csv-y-resultados-bilingues.md#3-qué-se-traduce-y-qué-no).

## 3. Qué se traduce y qué no

| Se traduce | No se traduce |
|---|---|
| Título y texto de los avisos que escribe el sistema al chofer (bandeja y push) | El aviso que escribe la oficina |
| Los mensajes de la estación de escaneo y del cierre del conteo, frase por frase | Los números de envío y de pieza, los nombres de consignatario |
| Los comentarios que el sistema escribe en el historial de estatus | El comentario que escribe una persona; un comentario viejo que el sistema no conoce |
| Errores y avisos por fila de las importaciones, y el prefijo «Fila N · campo:» / «Archivo X:» | Los valores de las celdas y los nombres de archivo (el nombre de campo del motivo de la bandeja sale con su etiqueta) |
| El nombre «Variante N» de una variante sin nombre | El nombre de variante que escribió el usuario |
| Cada tramo del motivo de la bandeja que el sistema conoce | El tramo que no conoce (sale tal cual) |

**Lo ya guardado** no se cambia. Un registro viejo se traduce al mostrarlo si su texto coincide con un mensaje conocido; si no, sale como está.

## 4. Validaciones y mensajes

Esta fase **no agrega validaciones nuevas**: no hay campos nuevos ni reglas nuevas. Con la pantalla en inglés cada mensaje sale en inglés; `code` no cambia. Aquí van los mensajes de las funciones que toca.

### 4.1 Aviso de la oficina al chofer (`POST /api/v1/driver-notices`)

| Campo | Regla | Mensaje en español | Inglés | HTTP |
|---|---|---|---|---|
| `title` | Obligatorio | Indique el título del aviso. | Specify the notice title. | 400 (`errors.title`) |
| `title` | Hasta 120 caracteres | El título no puede pasar de 120 caracteres. | The title cannot exceed 120 characters. | 400 (`errors.title`) |
| `body` | Hasta 1000 caracteres | El texto no puede pasar de 1000 caracteres. | The text cannot exceed 1000 characters. | 400 (`errors.body`) |
| `driverPublicId` | Debe ser un chofer activo | Chofer '{id}' no encontrado. | Driver '{id}' not found. | 404 |

### 4.2 Archivos y lotes de importación

| Campo / caso | Regla | Mensaje en español | Inglés | HTTP |
|---|---|---|---|---|
| `file` (productos, proveedores, almacenes, posiciones, órdenes de compra) | Debe traer archivo | Elija el archivo a importar. | Choose the file to import. | 400 (`errors.file`) |
| `content` (JSON) o `file` (consignatarios) | Debe traer el contenido | Indique el contenido del archivo CSV. | Provide the content of the CSV file. | 400 (`errors.content` o `errors.file`) |
| `file` o `content` | Hasta 5.000 filas y 2 MB | El archivo supera el límite de 5.000 filas o 2 MB. | The file exceeds the limit of 5,000 rows or 2 MB. | 400 |
| Archivo de envíos o de consignatarios | Debe traer filas de datos | El archivo no tiene filas de datos. | The file has no data rows. | 400 (`errors.content` o `errors.file`) |
| Archivo de productos, proveedores, almacenes o posiciones | Debe traer filas | El archivo no trae filas. | The file has no rows. | 400 (`errors.file`) |
| Lote ya confirmado (confirmar de nuevo) | Se confirma una sola vez | El lote ya fue confirmado; valide un archivo nuevo para importar más envíos. (consignatarios: «…más consignatarios.») | The batch has already been confirmed; validate a new file to import more shipments. (consignees: «…more consignees.») | 409 |
| Lote descartado (confirmar) | No se confirma un lote descartado | El lote fue descartado; valide el archivo de nuevo. | The batch was discarded; validate the file again. | 409 |
| Lote en confirmación (confirmar o descartar a la vez) | Una sola confirmación a la vez | El lote ya se está confirmando o fue confirmado; consulte su resultado. | The batch is already being confirmed or was confirmed; check its result. | 409 |
| Lote que ya no está pendiente (descartar) | Solo se descarta uno pendiente | Solo se descarta un lote pendiente de confirmar. | Only a batch pending confirmation can be discarded. | 422 |

### 4.3 Resultado por fila (no son errores HTTP: el API responde 200)

El servidor revisa el archivo fila por fila y devuelve, por cada una, sus errores (`errors`, por campo) y avisos (`warnings`). Las filas con errores no se crean. En la primera columna va la llave del campo y, tras el «·», su etiqueta en español / inglés (la de «Mapeo» de la pantalla de importar). Estos son los mensajes que esta fase tradujo; los demás de cada importador ya tenían traducción desde la F1. El prefijo de un tramo de la bandeja y el nombre de variante son los tres últimos.

| Campo | Mensaje en español | Inglés |
|---|---|---|
| `pieces` · Piezas / Pieces | La cantidad de piezas debe ser un número entero. | The number of pieces must be a whole number. |
| `weightKg` · Peso (kg) / Weight (kg) | El peso debe ser un número. | The weight must be a number. |
| `volumeM3` · Volumen (m³) / Volume (m³) | El volumen debe ser un número. | The volume must be a number. |
| `codAmount` · Monto COD / COD amount | El monto COD debe ser un número. | The COD amount must be a number. |
| `requestedDate` · Fecha solicitada / Requested date | La fecha solicitada no es válida; use yyyy-MM-dd. | The requested date is not valid; use yyyy-MM-dd. |
| (varios campos de texto) | Máximo 20 caracteres. | Maximum 20 characters. |
| (varios campos de texto) | Máximo 100 caracteres. | Maximum 100 characters. |
| (varios campos de texto) | Máximo 200 caracteres. | Maximum 200 characters. |
| `consigneeCode` · Consignatario (número) / Consignee (number) | No existe un consignatario con el código '{0}' para este cliente. | There is no consignee with code '{0}' for this client. |
| `consigneeCode` · Consignatario (número) / Consignee (number) | El consignatario '{0}' está inactivo; reactívelo o elija otro. | Consignee '{0}' is inactive; reactivate it or choose another one. |
| `line1` · Dirección / Address | La dirección (línea 1) es obligatoria para crear el consignatario. | The address (line 1) is required to create the consignee. |
| `city` · Pueblo / Town | La ciudad es obligatoria para crear el consignatario. | The city is required to create the consignee. |
| `orderNumber` · N.º de envío / Shipment no. | El número de envío {0} se repite en la fila {1} del archivo. | Shipment number {0} is repeated in row {1} of the file. |
| `waybill` (sale como está: sin etiqueta) | El conduce {0} se repite en la fila {1} del archivo. | Waybill {0} is repeated in row {1} of the file. |
| (aviso) | La factura {0} se repite en la fila {1} del archivo para el mismo consignatario. | Invoice {0} is repeated in row {1} of the file for the same consignee. |
| (aviso) | El envío trae más de una factura; se usa la primera ({0}). | The shipment has more than one invoice; the first one is used ({0}). |
| (aviso) | El consignatario '{0}' ya tiene la factura {1} en el envío {2}; la fila se creará solo si confirma facturas repetidas (confirmDuplicateInvoice). | Consignee '{0}' already has invoice {1} on shipment {2}; the row will be created only if you confirm repeated invoices (confirmDuplicateInvoice). |
| (aviso) | El consignatario '{0}' ya tiene la factura {1}; la fila se creará solo si confirma facturas repetidas (confirmDuplicateInvoice). | Consignee '{0}' already has invoice {1}; the row will be created only if you confirm repeated invoices (confirmDuplicateInvoice). |
| `pickupName` · Recogida (nombre) / Pickup (name) | Para crear el punto de recogida falta el nombre. | To create the pickup point, the name is missing. |
| `pickupLine1` · Recogida (dirección) / Pickup (address) | Para crear el punto de recogida falta la dirección (línea 1). | To create the pickup point, the address (line 1) is missing. |
| `pickupCity` · Recogida (pueblo) / Pickup (city) | Para crear el punto de recogida falta el pueblo. | To create the pickup point, the town is missing. |
| (productos y similares) | El costo admite como máximo 4 decimales. | The cost allows at most 4 decimals. |
| (aviso, consignatarios) | Pueblo tomado del código postal {0}: {1}. | Town taken from ZIP code {0}: {1}. |
| (aviso, consignatarios) | Estado tomado de la lista de códigos postales: {0}. | State taken from the ZIP code list: {0}. |
| (aviso, consignatarios) | Código postal asignado: {0}, el primero de entrega de {1}. | ZIP code assigned: {0}, the first delivery ZIP code of {1}. |
| (aviso, consignatarios) | Código postal ajustado: {0} es de {1}; se usó {2}, de entrega en {3}. | ZIP code adjusted: {0} is a {1} ZIP code; {2} was used, a delivery ZIP code in {3}. |
| (aviso, consignatarios) | Código postal ajustado: {0} es de apartados postales (P.O. Box); se usó {1}, de entrega en {2}. | ZIP code adjusted: {0} is a P.O. Box ZIP code; {1} was used, a delivery ZIP code in {2}. |
| (aviso, consignatarios) | Código postal ajustado: {0} es de correo militar (APO/FPO); se usó {1}, de entrega en {2}. | ZIP code adjusted: {0} is a military mail (APO/FPO) ZIP code; {1} was used, a delivery ZIP code in {2}. |
| (aviso, consignatarios) | El código postal {0} es de {1}, no de {2}; se guardan los dos como vienen. | The ZIP code {0} belongs to {1}, not to {2}; both are saved as they come. |
| (aviso, consignatarios) | El estado {0} no coincide con el del código postal ({1}); se guarda como viene. | The state {0} does not match the ZIP code's state ({1}); it is saved as it comes. |
| (aviso, consignatarios) | La celda del teléfono trae más de un número; se tomó el primero ({0}). | The phone cell has more than one number; the first one was taken ({0}). |
| (prefijo, bandeja) | Fila {0} · {1}: {2} | Row {0} · {1}: {2} |
| (prefijo, bandeja) | Archivo {0}: {1} | File {0}: {1} |
| (nombre de variante) | Variante {0} | Variant {0} |

### 4.4 De plataforma

| Cuándo | Mensaje en español | Inglés | HTTP |
|---|---|---|---|
| Sin sesión | No autenticado. | Not authenticated. | 401 |
| Sin el permiso de la sección 1 | No tiene permiso para esta acción. | You do not have permission for this action. | 403 |
| El módulo no está encendido | El módulo '{módulo}' no está habilitado para esta compañía. | The '{módulo}' module is not enabled for this company. | 403 |

## 5. Estatus y transiciones

Esta fase **no agrega estatus ni transiciones** y no bloquea ninguna acción: los avisos, el historial y los resultados de importación solo se **leen** en otro idioma. Lo único con estatus es el **lote de importación**, que ya existía:

| De → a | Quién | Qué valida | Efectos | Qué queda bloqueado después |
|---|---|---|---|---|
| (nuevo) → `VALIDATED` | `orders.create` / `locations.create` | Que el archivo tenga filas y no pase de 5.000 filas ni 2 MB | Guarda el lote con el resultado por fila (en español). **No crea nada** | — |
| `VALIDATED` → `CONFIRMED` | `orders.create` / `locations.create` (con crédito excedido: `orders.credit_override`) | Que el lote no esté confirmado ni descartado | Crea las filas válidas, una transacción por fila | Confirmar otra vez (409); descartar (422) |
| `VALIDATED` → `DISCARDED` | `orders.create` / `locations.create` | Que el lote siga pendiente | No se crea nada | Confirmar (409); descartar otra vez (422) |

Consultar un lote (`GET …/{batchPublicId}`) sirve en cualquier estatus y lo muestra en el idioma de la petición.

## 6. Preguntas frecuentes

**El chofer ve sus avisos en español y su pantalla está en inglés.**
La bandeja usa el idioma guardado del chofer cuando la app no manda idioma (sección 2.1). Que cambie el idioma con el selector de la app: el servidor lo guarda y los avisos nuevos y los viejos salen en el idioma nuevo.

**Escribí un aviso en inglés a un chofer cuyo idioma es español.**
Es lo esperado: el aviso de la oficina es texto libre y sale como lo escribió. Escríbalo en el idioma del chofer.

**El aviso emergente salió en un idioma y la bandeja en otro.**
El aviso emergente usa siempre el idioma guardado del chofer; la bandeja usa el de la petición si la app lo manda. Si el chofer eligió otro idioma en el aparato, el servidor lo guarda al cambiarlo (capítulo 60).

**El historial muestra un comentario en español con la pantalla en inglés.**
O lo escribió una persona (no se traduce), o es un comentario del sistema que el código ya no escribe o que el diccionario no conoce. Copie el texto completo y repórtelo a soporte: si es del sistema, se agrega.

**El historial de una orden no muestra las cifras del crédito excedido.**
Es lo esperado si no tiene el permiso `orders.view_price`: el comentario sale sin cifras.

**Cambié el idioma y la importación que ya validé sigue igual.**
Vuelva a abrir el lote o consulte `GET …/import/{batchPublicId}`: se muestra en el idioma actual. Si la pantalla ya estaba abierta, ciérrela y ábrala otra vez.

**Un error de la importación sigue en español con la pantalla en inglés.**
Es un mensaje que el sistema no conoce: sale tal cual. Copie el mensaje completo y repórtelo a soporte.

**El motivo de la bandeja dice «N.º de pieza (label)» en vez de `pieceNumber`.**
Es lo esperado: el nombre del campo sale con su etiqueta de la pantalla de importar, en su idioma («Piece no. (label)» en inglés). La base guarda la llave; solo cambia lo que usted lee. Un campo que no está en la tabla de la sección 2.5 (por ejemplo `waybill`) sale con su llave.

**El motivo de la bandeja trae un tramo en español y los demás en inglés.**
Ese tramo no tiene traducción (un texto viejo o de otro programa). Los demás se tradujeron por separado (sección 2.5).

**¿Se tradujo lo que ya estaba guardado?**
Se **muestra** traducido si su texto coincide con un mensaje conocido. La base no cambió: sigue en español.

## 7. Para soporte

Cómo comprobar un caso:

1. **Avisos al chofer:** con un chofer de prueba, despache una ruta y pida `GET /api/v1/driver-app/notices` con `Accept-Language: en` y con `es`; compare `title` y `body`. Sin cabecera de idioma sale el guardado del chofer. **No pruebe con teléfonos ni correos reales de clientes**; el push solo sale si Firebase está configurado.
2. **Historial:** repita `GET /api/v1/status/history/{entityType}/{entityId}` con los dos idiomas; cambia `comment`. En la base (`EntityStatusHistory.Comment`) el texto no cambia.
3. **Importación:** valide el mismo archivo con `Accept-Language: es` y `en`; compare `errors`. Consulte el lote con `GET …/import/{batchPublicId}` en el otro idioma.
4. **Bandeja:** `GET /api/v1/integrations/inbox` con los dos idiomas; compare `reason`.

Qué se guarda y qué se muestra:

| Dato | En la base | En la respuesta |
|---|---|---|
| `DriverNotice.Title` / `Body` (avisos del sistema) | Español | Idioma de la petición o, sin él, el guardado del chofer; el push, el del chofer |
| `DriverNotice.Title` / `Body` (aviso de la oficina) | Como se escribió | Tal cual |
| `EntityStatusHistory.Comment` | Español (o lo que escribió la persona) | Idioma de la petición |
| `ImportBatch.RowsJson` | Español | Idioma de la petición |
| `IntegrationInboxItem.Reason` | Español | Idioma de la petición, tramo por tramo |

## 8. Para desarrolladores

- **Avisos al chofer:** `DriverNoticeText.Show(localizer, kind, title, body, lang)` (`src/Teikem.Infrastructure/Localization/DriverNoticeText.cs`); solo traduce lo que no es `MESSAGE`. `DriverNoticeService` elige el idioma con `tenant.LangFromRequest` o `ILanguageResolver.ForDriverAsync`; `DriverPushService` siempre con `ForDriverAsync`. Un aviso nuevo del sistema necesita sus plantillas en `Localization/en/fleet-trips.json`.
- **Escaneo:** `ScanActionService` arma cada frase en español (constantes y funciones `…Message`) y la traduce con `L(…)`; las llaves nuevas están en `Localization/en/avisos-chofer.json`.
- **Historial:** `StatusService.GetHistoryAsync` y `TraceabilityService` traducen con `StoredResultText.Show`. Un comentario nuevo que llegue a `StatusService.TransitionAsync`, `StartAtAsync`, `AdvanceSkippingAsync` o `StepBackAsync` necesita su llave en `Localization/en/historial-estatus.json` (u otro): lo exige `MessageCoverageTests`. Los comentarios con partes opcionales se escriben como una frase completa por caso.
- **Importaciones:** `ImportResultText` (`Localization/ImportResultText.cs`): `ShowImport(…)` para cada resultado, `Reason(…)` para el motivo de la bandeja y `FileReason(…)` / `RowFieldReason(…)` para armarlo en español. Los controladores de envíos y consignatarios traducen **al responder**, no en el servicio: `IntegrationRunner` usa el mismo servicio sin nadie conectado y debe guardar en español. Las llaves nuevas están en `Localization/en/importaciones.json`.
- **Resultado guardado en general:** `StoredResultText.Show` envía todo texto con « | » a `ImportResultText.Reason`.
- **Cobertura:** `MessageHarvester` cosecha además los comentarios de historial, los avisos al chofer, los mensajes del escaneo y los errores y avisos de importación; `MessageCoverageTests` exige su versión en inglés.
