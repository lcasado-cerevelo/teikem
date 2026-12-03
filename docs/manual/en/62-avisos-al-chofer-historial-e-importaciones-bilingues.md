# 62 — Driver notices, status history and imports: each one in the language of whoever reads it

<!-- kemi:staff -->

> **English edition.** Translation of the Spanish chapter [`../62-avisos-al-chofer-historial-e-importaciones-bilingues.md`](../62-avisos-al-chofer-historial-e-importaciones-bilingues.md) (Phase F4 of the bilingual messages plan, 2026-12-03). The Spanish manual is the reference. What the system **stores** is in Spanish (that is the text in the code), so each message below is quoted in both languages.

Phase F4 of the bilingual messages plan (2026-12-03). Three things the system stores in Spanish and that until now were always read in Spanish:

1. the **driver notices** (the inbox in their app and the push notification to the phone) and the **messages of the scan station**;
2. the **status history comments** the system writes («Crédito excedido autorizado por…», «Recogido desde la app por…»);
3. the **result of imports**: the errors and warnings per row and the full reason of the integrations inbox.

The rule is the usual one: **who is going to read this?**

| What | Read by | Language |
|---|---|---|
| Inbox of notices in the driver's app | The driver | The **request's**, if the app sends it; otherwise the **driver's saved one** (their user's, otherwise their record's, otherwise the company's) |
| Push notification to the phone | The driver, with the app closed | The **driver's saved one** |
| Notice the office writes to a driver | The driver | **Not translated**: it comes out as written |
| Messages of the scan station, of closing the count and of «assign on the street» | Whoever scans or assigns | The **request's** |
| System comments in the status history | Whoever looks at the history | The **request's** |
| Errors and warnings per row of an import (preview, result and an already stored batch) | Whoever makes the request | The **request's** |
| Reason in the integrations inbox (screen and CSV) | Whoever looks | The **request's** |
| What a person wrote (office notice, free comment, variant name, file values) | Whoever opens it | **Never changes** |

> **How it works.** The system keeps **storing** these texts in Spanish and **translates them when showing them** (or when sending the push) if it knows the message. That is why it also works for what was already stored before this phase: **nothing was migrated**. A text the system does not know comes out **as is**, never empty and never as an error.

> **What did not change.** The **codes** (`MANIFEST_DISPATCHED`, `STOP_ADDED`, `VALIDATED`…) and the `code` field of errors are the same in both languages. There is no `db-update`, and no new permissions, modules or statuses. The values you wrote and file names are not translated. The field name in the inbox reason comes out with its label (later correction to F4; section 2.5), but what is stored in the database keeps the key.

> **What is not in this phase.** The seeded names of reports and roles were done in phase F5 ([chapter 63](63-nombres-de-sistema-bilingues.md)); announcements were done in phase F6 ([chapter 64](64-anuncios-bilingues.md)); Kemi and the FAQ in English were done in phase F7 ([chapter 65](65-kemi-y-faq-en-ingles.md)) and the es/en parity of the screens in phase F8 ([chapter 66](66-paridad-de-idiomas-del-frontend.md)). See «What is left out» in [mensajes-f4-decisiones.md](../../mensajes-f4-decisiones.md) (Spanish).

Menu and button names are quoted as shown with the interface in English. Every message in this chapter is in the [FAQ](faq.md#bilingual-messages-f4). Decisions and tests of the batch: [mensajes-f4-decisiones.md](../../mensajes-f4-decisiones.md). How a request's language is resolved: [chapter 59](59-idioma-de-los-mensajes.md). Each person's saved language: [chapter 60](60-idioma-preferido.md). The same for reports, CSV files and job results: [chapter 61](61-informes-csv-y-resultados-bilingues.md).

## 1. What it does and who can

There is **no new permission and no new module**: each feature uses that of its screen. The language is applied by itself; it is not switched on or configured.

| Feature | Permission | Module | Where |
|---|---|---|---|
| Driver notices inbox | `driverapp.use` (the user must be linked to a driver) | `LTL_GROUND` | Driver mobile app → **Notices**; `GET /api/v1/driver-app/notices` |
| Push notification to the phone | Scheduled job, no person. The phone is registered with `POST /api/v1/driver-app/device` (`driverapp.use`) | `LTL_GROUND` | System → Scheduled jobs → «Driver push notifications», every minute; needs Firebase configured |
| Notice the office writes | `trips.dispatch` | `LTL_GROUND` | `POST /api/v1/driver-notices` (body `{"driverPublicId", "title", "body"}`) |
| Scan station (scan a piece, close the count) | `trips.scan` | `LTL_GROUND` | Transport → Scan station; `POST /api/v1/scan/action`, `POST /api/v1/scan/close-count` |
| Assign on the street (reason why a shipment cannot be moved) | `mobile.use` and `trips.streetassign` | `LTL_GROUND` | Mobile app; `GET /api/v1/mobile/street/orders/{publicId}/targets`, field `reason` |
| Status history | Any signed-in person (no permission of its own); sees only their company's | No module of its own | Shipment detail → **History** and the other screens with history; `GET /api/v1/status/history/{entityType}/{entityId}` |
| Serial trace (status history of the serial) | `inventory.view` | `WMS_LOTSERIAL` | `GET /api/v1/inventory/serials/trace` |
| Import shipments (orders) | Validate, confirm and discard: `orders.create`; read the batch: `orders.view` | `LTL_GROUND` | Transport → Shipments → **Import**; `POST /api/v1/orders/import/validate`, `GET /api/v1/orders/import/{batchPublicId}`, `POST …/confirm`, `POST …/discard` |
| Import consignees | Validate, confirm and discard: `locations.create`; read: `locations.read` | `CATALOG` | Lists → Consignees → **Import**; `POST /api/v1/locations/import/validate`, `…/validate-file`, `GET /api/v1/locations/import/{batchPublicId}`, `POST …/confirm`, `POST …/discard` |
| Import products, warehouses and bins | `inventory.manage` (products) or `warehouse.manage` (warehouses and bins) | `WMS_LOTSERIAL` | `POST /api/v1/products/import`, `POST /api/v1/warehouses/import`, `POST /api/v1/bins/import` (multipart: `templatePublicId`, `file`, `commit`) |
| Import suppliers and purchase orders | `purchasing.manage` | `PURCHASING` | `POST /api/v1/suppliers/import`, `POST /api/v1/purchase-orders/import` (multipart; `commit=false` simulates) |
| Reason in the integrations inbox | `integrations.inbox` | `INTEGRATIONS` | System → Integrations / API → **Inbox**; `GET /api/v1/integrations/inbox` and the CSV `GET /api/v1/integrations/inbox/export` (chapter 61) |

## 2. How it is used

### 2.1 Driver notices

The system leaves the driver a notice when a route is dispatched to them and when the office adds or removes a stop. They are stored in Spanish, already built, and translated when shown or sent:

| Type (`kind`) | When | Title and text in Spanish | English |
|---|---|---|---|
| `MANIFEST_DISPATCHED` | A delivery route is dispatched to them | «Nuevo manifiesto 2026-0042» / «Se le despachó un manifiesto. Ábralo en la app y acéptelo para salir.» | «New manifest 2026-0042» / «A manifest was dispatched to you. Open it in the app and accept it to leave.» |
| `MANIFEST_DISPATCHED` | A pickup route is dispatched to them | «Nueva ruta de recogida P-1» / «Se le despachó una ruta de recogida. Ábrala en la app y acéptela para salir.» | «New pickup route P-1» / «A pickup route was dispatched to you. Open it in the app and accept it to leave.» |
| `STOP_ADDED` | The office adds a shipment to their already dispatched route | «Nueva parada en 2026-0042» / «Se agregó el envío ORD-7 (Farmacia (Ponce)) a su ruta. Revísela en la app.» | «New stop in 2026-0042» / «Shipment ORD-7 (Farmacia (Ponce)) was added to your route. Review it in the app.» |
| `STOP_REMOVED` | The office removes a shipment from their route | «Parada quitada de R-9» / «Se sacó el envío ORD-1 de su ruta. Ya no tiene que atenderlo.» | «Stop removed from R-9» / «Shipment ORD-1 was removed from your route. You no longer have to handle it.» |
| `MESSAGE` | The office writes to them (`POST /api/v1/driver-notices`) | What the office wrote | **The same**: not translated |

**Inbox language.** If the request carries a language (`X-Lang`, `?lang=` or `Accept-Language`), that one. If it carries none, the driver's **saved language**: their user's; otherwise their record's (`Driver.PreferredLang`); otherwise the company's; otherwise Spanish. According to the mobile app's code, the app sends the language when signing in but not when asking for the notices: in practice the driver reads their inbox in the language they have saved (the one they choose with the selector, [chapter 60](60-idioma-preferido.md)).

**Push notification language.** Always the driver's saved one. The job looks up each driver's language once per pass and translates title and text before sending them to all of that driver's phones. The office's notice goes out as written.

**What is already stored** is not changed: in the database the notice stays in Spanish (`DriverNotice.Title` and `Body`). An office notice that happens to start with «Nuevo manifiesto…» is **not** translated: the system looks at the type (`kind`), not at the text.

**Android channel.** The name of the app's notices channel («Avisos» / «Notices») is taken from the app's language when the phone registers to receive notices. This was done in the code; it was not tested on a phone.

### 2.2 Messages of the scan station and of «assign on the street»

Whoever scans sees the result message in the language of their screen. Messages built from several sentences are translated **sentence by sentence** and then joined, so they do not end up half translated:

| Spanish (as built) | English |
|---|---|
| Asignado a la ruta 2026-0001. (brincó 2 estatus) | Assigned to route 2026-0001. (skipped 2 status(es)) |
| Va a cerrar el conteo del envío {0}. | You are about to close the count of shipment {0}. |
| No se escanearon {0} pieza(s) y quedarán «Por verificar»: {1}. | {0} piece(s) were not scanned and will be "To verify": {1}. |
| Aparecieron {0} pieza(s) y se creará un envío nuevo con ellas (mismo cliente y consignatario, estatus «{1}»). | {0} piece(s) turned up and a new shipment will be created with them (same client and consignee, status "{1}"). |
| Conteo cerrado: el envío {0} está completo. | Count closed: shipment {0} is complete. |
| Conteo cerrado: al envío {0} le faltan {1} de {2} piezas («Por verificar»). | Count closed: shipment {0} is missing {1} of {2} pieces ("To verify"). |

The first row is an example of a composed message: the route message plus the note «(brincó N estatus)» (English: «(skipped N status(es))»). With the screen in Spanish everything comes out exactly as before. The rest of the scan messages already came out in the language of the screen since F1.

In **assign on the street**, the reason why a shipment cannot be moved (`reason` of `GET /api/v1/mobile/street/orders/{publicId}/targets`) also comes out in the request's language.

### 2.3 Status history comments

When the system changes a status it sometimes writes a comment («Despacho DSP-1», «Pagada por completo»). It is stored in Spanish; when the history is requested it is translated into the request's language. A person who writes their own comment (for example, in an approval) sees it **as written**.

The history is read with `GET /api/v1/status/history/{entityType}/{entityId}` (for example, in a shipment's detail, **History** card) and, for inventory serials, in the serial trace. Examples with the screen in English:

| Stored in Spanish | Shown in English |
|---|---|
| Crédito excedido autorizado por Ana Rivera (límite 5,000.00, en curso 4,800.00, esta orden 450.00) | Credit limit exceeded, authorized by Ana Rivera (limit 5,000.00, outstanding 4,800.00, this order 450.00) |
| Modificación n.º 4 | Modification #4 |
| Aprobado por Ana Ruiz: límite de crédito sin límite, término Net 30. | Approved by Ana Ruiz: no credit limit, term Net 30. |
| Recogido desde la app por Juan (lo entregó Pedro). | Picked up from the app by Juan (delivered by Pedro). |
| Envío ORD-9 cancelado | Shipment ORD-9 cancelled |
| Pagada por completo | Paid in full |
| Cierre automático: el conteo cuadra. | Automatic close: the count matches. |

What was translated, by area: sales orders (credit exceeded, modifications, additions, dispatch and return), clients and portal (approving and rejecting a prospect, re-invitation), billing and settlements, shipments (cancelled, picked up or not picked up from the app, reassigned, returned, imports), fleet (vehicle according to its work order) and warehouse (purchases, receipts, counts, appointments and cross-dock). The route and dispatch comments that already had a translation since F1 are also shown in English.

Two details:

- **Credit exceeded and prices.** Whoever does not have `orders.view_price` sees the comment **without the figures** («Crédito excedido autorizado por Ana Rivera»); the version without figures is also translated («Credit limit exceeded, authorized by Ana Rivera»).
- **One whole sentence per case.** Comments with optional parts (approving with or without a limit, term or note; picking up with or without who handed it over and distance) are written as different whole sentences, and each has its translation. The Spanish text is the same as before.

### 2.4 Result of an import

Import shipments: **Transport → Shipments → Import**. Choose the template and the client, upload the file and look at the preview: the **Remarks** column carries the errors and warnings of each row **in the language of your screen**. With the screen in English you see, for example, «Package type: Unknown package type: XYZ.» and «Pieces: The number of pieces must be a whole number.» (capture `frontend/img/f4-importacion-en.png`; in Spanish, `f4-importacion-es.png`).

What is translated:

- The **error of each field** and the **warnings** of each row (preview, result of confirming and an already stored batch).
- The **error of creating a row** when confirming.
- The **detail of the lines** of a shipment with several lines.
- The name the system gives to an unnamed variant in the consignee importer: «Variante 2» → «Variant 2». A variant you named keeps its name.
- The result of imports that do not store a batch (products, suppliers, warehouses, bins and purchase orders): errors per row and warnings of each purchase order.

The batch **is stored in Spanish** (`ImportBatch.RowsJson`). Changing the screen language and reopening the same batch (`GET …/import/{batchPublicId}`) shows it in the new language, without validating the file again. The **file values** (what you wrote in each cell) are not touched. The field name in the inbox reason does come out with its label (section 2.5).

The messages of this phase are in section 4.3 and, one by one, in the [FAQ](faq.md#bilingual-messages-f4).

### 2.5 Reason in the integrations inbox

When an integration reads a file with shipments that could not be created, it leaves each one in the **Inbox** with its reason. The reader runs with nobody signed in and stores the reason in Spanish, as one text with parts separated by « | ». When shown (screen, API list and CSV) each part is translated **separately**:

| Shape of the part | Stored example | With the screen in English |
|---|---|---|
| A single message | El envío no se pudo procesar. | The shipment could not be processed. |
| Row and field | Fila 3 · pieceNumber: El número de pieza PCS-1 se repite en la fila 1 del archivo. | Row 3 · Piece no. (label): Piece number PCS-1 is repeated in row 1 of the file. |
| Field | consigneeCode: No existe un consignatario con el código 'X9' para este cliente. | Consignee (number): There is no consignee with code 'X9' for this client. |
| File | Archivo pedidos.csv: El archivo no tiene filas de datos. | File pedidos.csv: The file has no data rows. |

A whole reason ends up like this: «There are lines with errors; review the shipment detail. | Row 3 · Piece no. (label): Piece number PCS-1 is repeated in row 1 of the file.» (capture `frontend/img/f4-bandeja-en.png`; with the screen in Spanish it reads «Fila 3 · N.º de pieza (label): …», capture `frontend/img/f4-bandeja-es.png`). **Since the later correction to F4** the field name comes out with its label, the same one as «Mapping» on the import screen (`pieceNumber` → «N.º de pieza (label)» in Spanish and «Piece no. (label)» in English; a field the system does not know comes out as is). **What is stored in the database keeps the key** (`pieceNumber`); the label is applied when shown. File names (`pedidos.csv`) are not translated. A part whose message the system does not know comes out as is, but its prefix («Row N ·», «File X:») and the field name are translated.

**Key and label of each field** (`ImportResultText.FieldLabel`; the same word as «Mapping» on the import screen):

| Key (what is stored) | Spanish | English |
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

This solves the limit that F3 left noted in [chapter 61](61-informes-csv-y-resultados-bilingues.md).

## 3. What is translated and what is not

| Translated | Not translated |
|---|---|
| Title and text of the notices the system writes to the driver (inbox and push) | The notice the office writes |
| The messages of the scan station and of closing the count, sentence by sentence | Shipment and piece numbers, consignee names |
| The comments the system writes in the status history | A comment a person writes; an old comment the system does not know |
| Errors and warnings per row of imports, and the «Fila N · campo:» / «Archivo X:» prefix | Cell values and file names (the field name in the inbox reason comes out with its label) |
| The name «Variante N» of an unnamed variant | A variant name the user wrote |
| Each part of the inbox reason that the system knows | A part it does not know (comes out as is) |

**What is already stored** is not changed. An old record is translated when shown if its text matches a known message; if not, it comes out as it is.

## 4. Validations and messages

This phase **adds no new validations**: there are no new fields and no new rules. With the screen in English each message comes out in English; `code` does not change. Here are the messages of the features it touches.

### 4.1 Office notice to the driver (`POST /api/v1/driver-notices`)

| Field | Rule | Message in Spanish | English | HTTP |
|---|---|---|---|---|
| `title` | Required | Indique el título del aviso. | Specify the notice title. | 400 (`errors.title`) |
| `title` | Up to 120 characters | El título no puede pasar de 120 caracteres. | The title cannot exceed 120 characters. | 400 (`errors.title`) |
| `body` | Up to 1000 characters | El texto no puede pasar de 1000 caracteres. | The text cannot exceed 1000 characters. | 400 (`errors.body`) |
| `driverPublicId` | Must be an active driver | Chofer '{id}' no encontrado. | Driver '{id}' not found. | 404 |

### 4.2 Import files and batches

| Field / case | Rule | Message in Spanish | English | HTTP |
|---|---|---|---|---|
| `file` (products, suppliers, warehouses, bins, purchase orders) | Must carry a file | Elija el archivo a importar. | Choose the file to import. | 400 (`errors.file`) |
| `content` (JSON) or `file` (consignees) | Must carry the content | Indique el contenido del archivo CSV. | Provide the content of the CSV file. | 400 (`errors.content` or `errors.file`) |
| `file` or `content` | Up to 5,000 rows and 2 MB | El archivo supera el límite de 5.000 filas o 2 MB. | The file exceeds the limit of 5,000 rows or 2 MB. | 400 |
| Shipments or consignees file | Must carry data rows | El archivo no tiene filas de datos. | The file has no data rows. | 400 (`errors.content` or `errors.file`) |
| Products, suppliers, warehouses or bins file | Must carry rows | El archivo no trae filas. | The file has no rows. | 400 (`errors.file`) |
| Batch already confirmed (confirm again) | Confirmed only once | El lote ya fue confirmado; valide un archivo nuevo para importar más envíos. (consignees: «…más consignatarios.») | The batch has already been confirmed; validate a new file to import more shipments. (consignees: «…more consignees.») | 409 |
| Discarded batch (confirm) | A discarded batch is not confirmed | El lote fue descartado; valide el archivo de nuevo. | The batch was discarded; validate the file again. | 409 |
| Batch being confirmed (confirm or discard at the same time) | One confirmation at a time | El lote ya se está confirmando o fue confirmado; consulte su resultado. | The batch is already being confirmed or was confirmed; check its result. | 409 |
| Batch no longer pending (discard) | Only a pending one is discarded | Solo se descarta un lote pendiente de confirmar. | Only a batch pending confirmation can be discarded. | 422 |

### 4.3 Result per row (not HTTP errors: the API answers 200)

The server checks the file row by row and returns, for each one, its errors (`errors`, per field) and warnings (`warnings`). Rows with errors are not created. The first column shows the field key and, after the «·», its label in Spanish / English (the one from «Mapping» on the import screen). These are the messages this phase translated; the other messages of each importer already had a translation since F1. The prefix of an inbox part and the variant name are the last three.

| Field | Message in Spanish | English |
|---|---|---|
| `pieces` · Piezas / Pieces | La cantidad de piezas debe ser un número entero. | The number of pieces must be a whole number. |
| `weightKg` · Peso (kg) / Weight (kg) | El peso debe ser un número. | The weight must be a number. |
| `volumeM3` · Volumen (m³) / Volume (m³) | El volumen debe ser un número. | The volume must be a number. |
| `codAmount` · Monto COD / COD amount | El monto COD debe ser un número. | The COD amount must be a number. |
| `requestedDate` · Fecha solicitada / Requested date | La fecha solicitada no es válida; use yyyy-MM-dd. | The requested date is not valid; use yyyy-MM-dd. |
| (several text fields) | Máximo 20 caracteres. | Maximum 20 characters. |
| (several text fields) | Máximo 100 caracteres. | Maximum 100 characters. |
| (several text fields) | Máximo 200 caracteres. | Maximum 200 characters. |
| `consigneeCode` · Consignatario (número) / Consignee (number) | No existe un consignatario con el código '{0}' para este cliente. | There is no consignee with code '{0}' for this client. |
| `consigneeCode` · Consignatario (número) / Consignee (number) | El consignatario '{0}' está inactivo; reactívelo o elija otro. | Consignee '{0}' is inactive; reactivate it or choose another one. |
| `line1` · Dirección / Address | La dirección (línea 1) es obligatoria para crear el consignatario. | The address (line 1) is required to create the consignee. |
| `city` · Pueblo / Town | La ciudad es obligatoria para crear el consignatario. | The city is required to create the consignee. |
| `orderNumber` · N.º de envío / Shipment no. | El número de envío {0} se repite en la fila {1} del archivo. | Shipment number {0} is repeated in row {1} of the file. |
| `waybill` (comes out as is: no label) | El conduce {0} se repite en la fila {1} del archivo. | Waybill {0} is repeated in row {1} of the file. |
| (warning) | La factura {0} se repite en la fila {1} del archivo para el mismo consignatario. | Invoice {0} is repeated in row {1} of the file for the same consignee. |
| (warning) | El envío trae más de una factura; se usa la primera ({0}). | The shipment has more than one invoice; the first one is used ({0}). |
| (warning) | El consignatario '{0}' ya tiene la factura {1} en el envío {2}; la fila se creará solo si confirma facturas repetidas (confirmDuplicateInvoice). | Consignee '{0}' already has invoice {1} on shipment {2}; the row will be created only if you confirm repeated invoices (confirmDuplicateInvoice). |
| (warning) | El consignatario '{0}' ya tiene la factura {1}; la fila se creará solo si confirma facturas repetidas (confirmDuplicateInvoice). | Consignee '{0}' already has invoice {1}; the row will be created only if you confirm repeated invoices (confirmDuplicateInvoice). |
| `pickupName` · Recogida (nombre) / Pickup (name) | Para crear el punto de recogida falta el nombre. | To create the pickup point, the name is missing. |
| `pickupLine1` · Recogida (dirección) / Pickup (address) | Para crear el punto de recogida falta la dirección (línea 1). | To create the pickup point, the address (line 1) is missing. |
| `pickupCity` · Recogida (pueblo) / Pickup (city) | Para crear el punto de recogida falta el pueblo. | To create the pickup point, the town is missing. |
| (products and similar) | El costo admite como máximo 4 decimales. | The cost allows at most 4 decimals. |
| (warning, consignees) | Pueblo tomado del código postal {0}: {1}. | Town taken from ZIP code {0}: {1}. |
| (warning, consignees) | Estado tomado de la lista de códigos postales: {0}. | State taken from the ZIP code list: {0}. |
| (warning, consignees) | Código postal asignado: {0}, el primero de entrega de {1}. | ZIP code assigned: {0}, the first delivery ZIP code of {1}. |
| (warning, consignees) | Código postal ajustado: {0} es de {1}; se usó {2}, de entrega en {3}. | ZIP code adjusted: {0} is a {1} ZIP code; {2} was used, a delivery ZIP code in {3}. |
| (warning, consignees) | Código postal ajustado: {0} es de apartados postales (P.O. Box); se usó {1}, de entrega en {2}. | ZIP code adjusted: {0} is a P.O. Box ZIP code; {1} was used, a delivery ZIP code in {2}. |
| (warning, consignees) | Código postal ajustado: {0} es de correo militar (APO/FPO); se usó {1}, de entrega en {2}. | ZIP code adjusted: {0} is a military mail (APO/FPO) ZIP code; {1} was used, a delivery ZIP code in {2}. |
| (warning, consignees) | El código postal {0} es de {1}, no de {2}; se guardan los dos como vienen. | The ZIP code {0} belongs to {1}, not to {2}; both are saved as they come. |
| (warning, consignees) | El estado {0} no coincide con el del código postal ({1}); se guarda como viene. | The state {0} does not match the ZIP code's state ({1}); it is saved as it comes. |
| (warning, consignees) | La celda del teléfono trae más de un número; se tomó el primero ({0}). | The phone cell has more than one number; the first one was taken ({0}). |
| (prefix, inbox) | Fila {0} · {1}: {2} | Row {0} · {1}: {2} |
| (prefix, inbox) | Archivo {0}: {1} | File {0}: {1} |
| (variant name) | Variante {0} | Variant {0} |

### 4.4 Platform

| When | Message in Spanish | English | HTTP |
|---|---|---|---|
| No session | No autenticado. | Not authenticated. | 401 |
| Without the permission of section 1 | No tiene permiso para esta acción. | You do not have permission for this action. | 403 |
| The module is not switched on | El módulo '{módulo}' no está habilitado para esta compañía. | The '{module}' module is not enabled for this company. | 403 |

## 5. Statuses and transitions

This phase **adds no statuses or transitions** and blocks no action: notices, history and import results are only **read** in another language. The only thing with a status is the **import batch**, which already existed:

| From → to | Who | What it validates | Effects | What stays blocked afterwards |
|---|---|---|---|---|
| (new) → `VALIDATED` | `orders.create` / `locations.create` | That the file has rows and does not exceed 5,000 rows or 2 MB | Stores the batch with the result per row (in Spanish). **Creates nothing** | — |
| `VALIDATED` → `CONFIRMED` | `orders.create` / `locations.create` (with credit exceeded: `orders.credit_override`) | That the batch is neither confirmed nor discarded | Creates the valid rows, one transaction per row | Confirming again (409); discarding (422) |
| `VALIDATED` → `DISCARDED` | `orders.create` / `locations.create` | That the batch is still pending | Nothing is created | Confirming (409); discarding again (422) |

Reading a batch (`GET …/{batchPublicId}`) works in any status and shows it in the request's language.

## 6. Frequently asked questions

**The driver sees their notices in Spanish and their screen is in English.**
The inbox uses the driver's saved language when the app sends none (section 2.1). Have them change the language with the app's selector: the server saves it and new and old notices come out in the new language.

**I wrote a notice in English to a driver whose language is Spanish.**
That is expected: the office's notice is free text and comes out as written. Write it in the driver's language.

**The push notification came out in one language and the inbox in another.**
The push always uses the driver's saved language; the inbox uses the request's if the app sends it. If the driver chose another language on the device, the server saves it when they change it (chapter 60).

**The history shows a comment in Spanish with the screen in English.**
Either a person wrote it (not translated), or it is a system comment the code no longer writes or the dictionary does not know. Copy the full text and report it to support: if it is the system's, it is added.

**A shipment's history does not show the credit figures.**
That is expected if you do not have the `orders.view_price` permission: the comment comes out without figures.

**I changed the language and the import I already validated looks the same.**
Reopen the batch or request `GET …/import/{batchPublicId}`: it is shown in the current language. If the screen was already open, close it and open it again.

**An import error is still in Spanish with the screen in English.**
It is a message the system does not know: it comes out as is. Copy the full message and report it to support.

**The inbox reason says «Piece no. (label)» instead of `pieceNumber`.**
That is expected: the field name comes out with its label from the import screen, in your language («N.º de pieza (label)» in Spanish). The database stores the key; only what you read changes. A field that is not in the table of section 2.5 (for example `waybill`) comes out with its key.

**The inbox reason has one part in Spanish and the others in English.**
That part has no translation (an old text or one from another program). The others were translated separately (section 2.5).

**Was what was already stored translated?**
It is **shown** translated if its text matches a known message. The database did not change: it stays in Spanish.

## 7. For support

How to check a case:

1. **Driver notices:** with a test driver, dispatch a route and request `GET /api/v1/driver-app/notices` with `Accept-Language: en` and with `es`; compare `title` and `body`. With no language header the driver's saved one comes out. **Do not test with real phones or real clients' emails**; the push only goes out if Firebase is configured.
2. **History:** repeat `GET /api/v1/status/history/{entityType}/{entityId}` with both languages; `comment` changes. In the database (`EntityStatusHistory.Comment`) the text does not change.
3. **Import:** validate the same file with `Accept-Language: es` and `en`; compare `errors`. Read the batch with `GET …/import/{batchPublicId}` in the other language.
4. **Inbox:** `GET /api/v1/integrations/inbox` with both languages; compare `reason`.

What is stored and what is shown:

| Data | In the database | In the response |
|---|---|---|
| `DriverNotice.Title` / `Body` (system notices) | Spanish | Request's language or, without one, the driver's saved one; the push, the driver's |
| `DriverNotice.Title` / `Body` (office notice) | As written | As is |
| `EntityStatusHistory.Comment` | Spanish (or what the person wrote) | Request's language |
| `ImportBatch.RowsJson` | Spanish | Request's language |
| `IntegrationInboxItem.Reason` | Spanish | Request's language, part by part |

## 8. For developers

- **Driver notices:** `DriverNoticeText.Show(localizer, kind, title, body, lang)` (`src/Teikem.Infrastructure/Localization/DriverNoticeText.cs`); it only translates what is not `MESSAGE`. `DriverNoticeService` picks the language with `tenant.LangFromRequest` or `ILanguageResolver.ForDriverAsync`; `DriverPushService` always with `ForDriverAsync`. A new system notice needs its templates in `Localization/en/fleet-trips.json`.
- **Scan:** `ScanActionService` builds each sentence in Spanish (`…Message` constants and functions) and translates it with `L(…)`; the new keys are in `Localization/en/avisos-chofer.json`.
- **History:** `StatusService.GetHistoryAsync` and `TraceabilityService` translate with `StoredResultText.Show`. A new comment that reaches `StatusService.TransitionAsync`, `StartAtAsync`, `AdvanceSkippingAsync` or `StepBackAsync` needs its key in `Localization/en/historial-estatus.json` (or another): `MessageCoverageTests` requires it. Comments with optional parts are written as one whole sentence per case.
- **Imports:** `ImportResultText` (`Localization/ImportResultText.cs`): `ShowImport(…)` for each result, `Reason(…)` for the inbox reason and `FileReason(…)` / `RowFieldReason(…)` to build it in Spanish. The shipment and consignee controllers translate **when answering**, not in the service: `IntegrationRunner` uses the same service with nobody signed in and must store in Spanish. The new keys are in `Localization/en/importaciones.json`.
- **Stored result in general:** `StoredResultText.Show` sends any text containing « | » to `ImportResultText.Reason`.
- **Coverage:** `MessageHarvester` also harvests the history comments, the driver notices, the scan messages and the import errors and warnings; `MessageCoverageTests` requires their English version.
