# 73 — Dispatch by order: board, dispatch document and warehouse notice

<!-- kemi:staff -->

Batch 264 (2026-12-09). Second part of **dispatch by order** (Batches 263 to 265). This chapter covers the server side:

1. The **dispatch board**: “Ships today”, “Ships later” and “Dispatched”, with a single filter for the three lists (and, since 2026-12-11, «Dispatched» with its own days and search).
2. The **dispatch document** of each order (number **DSP-#####**), which the browser prints as a PDF.
3. The **warehouse notice** when an order is ready to dispatch (bell always; group email turned off).
4. **“One email for everyone”** in notification rules: one email for the group instead of one per person.

The zone, the dispatch day and “Ships today” / “Ships later” of each order come from Batch 263 (chapter [72](72-despacho-por-orden-zonas-y-corte.md)); the scanner in by-order mode is Batch 265. Sales orders are in chapter [18](18-ordenes-de-venta.md), picking and packing in [06](06-inventario-y-almacen.md) and notification rules in [14](14-avisos.md).

## 1. What it is and who it is for

- **The warehouse**: sees on a single screen which orders ship today, which ship later and which were already dispatched; prints the dispatch document of each order (one or all the ones in the filter) and takes it with the goods.
- **Warehouse supervision**: gets the notice of each new order to dispatch in the bell and, if turned on, a single email to the group mailbox.
- **Administration**: decides whether the group email is turned on and which mailbox it goes to (System → Notification rules).
- **Support**: sections 9 and 10 say which message appears and what to do.

The board and the notice work in **both dispatch modes** (in batches and by order); the by-order mode is the one that uses them every day.

## 2. Permissions and modules

| What | Permission | Module |
|---|---|---|
| See the board (`GET /api/v1/sales-dispatch/board`) | `pickbatches.view` **and** `sales.view` | `SALES_ORDERS` **and** `WMS_LOTSERIAL` |
| Print dispatch documents (`POST /api/v1/sales-dispatch/documents`) | `pickbatches.view` **and** `sales.view` | `SALES_ORDERS` **and** `WMS_LOTSERIAL` |
| Get the warehouse notice in the bell | `warehouse.pick` (recipient “Warehouse staff”) | `SALES_ORDERS` |
| Turn on the group email or “One email for everyone” | `notifications.manage` | (System) |

`pickbatches.view` is the **Picking & packing** menu entry (Batch 185). Without one of the two permissions the API answers 403 «No tiene permiso para esta acción.» (“You do not have permission for this action.”); without one of the two modules, 403 «El módulo '{module}' no está habilitado para esta compañía.» (“The module '{module}' is not enabled for this company.”). **There are no new permissions** or new statuses in this batch.

## 3. The dispatch board

### 3.1 The three lists

| List | What it brings | Order |
|---|---|---|
| **Ships today** (`today`) | **Requested** or **partially dispatched** orders with something reserved, **not from a new client pending approval**, whose dispatch day is today or already passed (or has none) | Urgent first; then the dispatch day; then the request time; then the number |
| **Ships later** (`later`) | The same orders, with a dispatch day from tomorrow on | Same |
| **Dispatched** (`dispatched`) | Orders with some **active pick** made within the range of days (by default **today**) | The most recent pick first; paged |

- A **partially dispatched** order that still has something reserved appears in “Ships today” **and** in “Dispatched”.
- Orders **from a new client pending approval** (`awaitingClientApproval`, chapter 18) **do not show on the board** (neither in “Ships today” nor in “Ships later”): what awaits authorization does not go to dispatch. They show up on their own as soon as the client is approved. The handheld does not list them either (chapter 74).
- A pick that was **undone** no longer counts in “Dispatched”.
- `companyToday` is the company's today (with its time zone): “today” and “later” were classified with it.

### 3.2 The filters (one for the three lists)

| Parameter | What it filters |
|---|---|
| `warehousePublicId` | The warehouse (404 «Almacén no encontrado.», “Warehouse not found.”, if it is not the company's) |
| `search` | Order number, client name or number, consignee name (up to 100 characters) |
| `zoneGroupIds`, `zoneIds`, `noZone` | Where it goes: level, zone or “no zone”; the three are **a single** filter (any of them matches), as in the order list of chapter 72 |
| `urgentOnly` | Urgent only |
| `from`, `to` | Local days of “Dispatched” (by default today; with only `from`, from that day to today). 400 if `from` is after `to` or the range is longer than 366 days |
| `skip`, `take` | Page of “Dispatched” (by default 50, at most 200) |
| `dispatchedSearch` | (2026-12-11) **Own** search of “Dispatched”: order number, customer name or number, consignee. It only filters “Dispatched” (not the columns) and **adds up** with `search` (an order must match both) |

“Ships today” and “Ships later” bring **all** the open orders that pass the filter (not paged).

### 3.3 What each order brings

Number, status, client (name and number), warehouse, delivery or pickup (`deliveryMode`), consignee and its town, zone and level, dispatch day, `dispatchDay` (`TODAY` / `LATER`, open ones only), “After cutoff”, urgent, from a new client pending approval, request and required dates, number of lines, reserved and dispatched quantity, whether it has backorder, total, who it is assigned to, the **dispatch document number** and how many times it was printed (empty if never), and its active picks (numbers and the last pick time).

## 4. The dispatch document

### 4.1 How it is printed

`POST /api/v1/sales-dispatch/documents` with `{ "orderPublicIds": [ … ] }`: from **1 to 100** orders (a repeated one counts once). The answer brings the content of each document **in the order requested** and the web builds the PDF in the browser. “Print all” sends **all** the orders of both columns with the current filter: if there are more than 100, the web asks for them in **batches of 100** (one after another, in board order) and builds **one single PDF** with all of them.

- The **DSP-##### number** is assigned on the **first print** and is **only one per order**: reprinting gives the same number. Two people printing the same order at the same time get the same number (the order is locked while it is numbered).
- Each print increases **`printCount`** and stores who printed last and when.
- The `DISPATCHDOC` counter belongs to the company; its pattern is changed in **Company settings → Numbering** (“Dispatch document”, Sales group; factory `DSP-#####`; accepts `{client}`).
- **All** the orders are checked before numbering any: if one is not valid, none is numbered or counted.

| Order status | Does it have a document? |
|---|---|
| Draft | No: 422 |
| Requested | Yes |
| Partially dispatched | Yes |
| Dispatched | Yes (reprint the one of an already dispatched order) |
| Cancelled | No: 422 |

### 4.2 What it carries

| Part | Content |
|---|---|
| Header | DSP-##### number, order number, status, request and required dates, urgent, notes, warehouse |
| Client | Name and number |
| Where it goes | Consignee address (name, line 1 and 2, town, state, postal code) or **“Pickup”** if it is a pickup (`deliveryMode` = `PICKUP`, no address) |
| Zone and day | Zone, level, dispatch day and “Ships today” / “Ships later” (open ones only) |
| Lines | SKU, name, **lot(s)** with expiration date and quantity, quantity and, below it, its **equivalent in the dispatch pack** (Batch 276), price, amount and line sales tax |
| Sales tax | Rows per component (state, municipal…) with the same breakdown as the order email; “Sales tax (not itemized)” or “Shipping tax” when it applies (also when a partial exemption period covers products of the order: shipping pays its full tax, on its own row; Batch 275) |
| Totals | Subtotal, sales tax (lines plus shipping), shipping and total, in dollars and cents (the decimals of the company's currency) |

- **Line quantity** = what was already dispatched plus what is still reserved. What is on **backorder is not included** in the document (it does not ship with this order until it is fulfilled); that is why, with backorder, the subtotal is lower than the order's. The line sales tax is proportional.
- **Lots**: before picking, the ones of the **reservation** appear; what was already picked appears with the lots of the **pick lines**. In a kit, each lot says which piece it belongs to (SKU). A product without a lot carries no lots.
- The document carries the **order number** and the DSP-##### so they can be printed as barcodes: the scanner reads them (Batch 265).
- **Equivalent in packs (Batch 276, 2026-12-30).** If the product has a **dispatch pack** ([06 — Product packaging](06-inventario-y-almacen.md#product-packaging-2026-10-09)), under the line quantity the printed document says how many packs that is: “= 3 × Pack of 6” and, if units are left over, on another row “+ 2 loose”. Nothing is shown if the product goes per unit or if the quantity does not reach a full pack. The quantity stays in units. Each line of the content carries `dispatchPackUomName` and `dispatchPackQty`, so whoever prints **does not need `inventory.view`**.

## 5. The warehouse notice

### 5.1 When it is sent

When an order is **requested** (or when an order held for overdue invoices is **authorized**) the notice **“Sales order to dispatch (warehouse)”** (`SALES_ORDER_TO_DISPATCH`) is sent, together with the order requested notice. It is sent **only once per order** and in **both** dispatch modes. If by the time it is sent the order was already cancelled, it is not sent (it stays SKIPPED in the Notification log with «La orden {número} se canceló antes de enviar el aviso.», “Order {number} was cancelled before the notice was sent.”).

Variables: `orderNumber`, `client`, `warehouse`, `zone` (zone; “No zone” or “Pickup (no truck)”), `zoneGroup` (level or “—”), `dispatchDay` (“Ships today” or “Ships on {date}”), `total`, `urgent` (“URGENT” or empty), `orderLink` and `orderPublicId`. The event recipient is **“Warehouse staff (who can pick)”** (`WAREHOUSE_STAFF`): the company's active people with `warehouse.pick`, without repeats. The bell opens the order.

### 5.2 The two rules Teikem creates

With the first order requested in the company, Teikem creates two rules on its own (if they already exist it does not touch them):

| Rule | State | Channel | Recipients |
|---|---|---|---|
| «Almacén: orden nueva (campana)» (“Warehouse: new order (bell)”) | **Active** | Bell (APP) | Warehouse staff |
| «Almacén: orden nueva (correo al grupo)» (“Warehouse: new order (group email)”) | **Off** | Email, with “One email for everyone” | None (whoever administers sets them) |

To turn on the group email: in **System → Notification rules**, open «Almacén: orden nueva (correo al grupo)», add the group mailbox (loose email) or “Warehouse staff”, and activate it. Each person can mute the notice in their bell (it is optional). If a rule with the same name already existed, Teikem's carries “(Teikem)” at the end.

## 6. “One email for everyone”

The **Email** channel of any rule has a new switch, **“One email for everyone”** (`singleMessage` in `PATCH /api/v1/notifications/rules/{id}`, inside `channels`):

- Off (as always): one email per person and one row per person in the Notification log.
- On: **a single email** per language group with all the people in “To”, and **a single row** in the log: «grupo (3): ana@…, beto@…, caro@…» (up to 200 characters).
- **Clients** never go in the group email: they keep getting their own, one by one.
- In the testing environment (TEST) the whole group email is redirected to the testing mailbox, like every email.
- It only applies to email: turning it on in the bell, SMS or push gives 400.

The email provider's quota may count each recipient even if they go in a single message; that is why the warehouse rule starts **off**.

## 7. Data source and audit log

The dispatch document has no audit log of its own: `printCount`, the issue date and the last print (with who) stay in the `SalesDispatchDocument` table. The board adds no fields to the `SALES_ORDER` source (the zone and the day are there since Batch 263).

## 8. Statuses and transitions

There are no new statuses. Printing the document **does not change** the order status. The order moves from “Ships today” to “Dispatched” when it is picked (dispatching from the order, from the scanner or in a master pick), with the usual transitions (requested → partially dispatched → dispatched, chapter 18).

## 9. Error messages

| Message | HTTP | Where | What to do |
|---|---|---|---|
| «Indique al menos una orden.» (“Indicate at least one order.”) | 400 | Print documents, `errors.orderPublicIds` | Choose at least one order |
| «Se pueden imprimir como máximo 100 documentos a la vez.» (“You can print at most 100 documents at a time.”) | 400 | Print documents, `errors.orderPublicIds` | Only with a direct API call: the web asks 100 at a time. Send the list in parts of 100 or fewer |
| «La orden {número} no está solicitada: no tiene documento de despacho.» (“Order {number} is not requested: it has no dispatch document.”) | 422 | Print documents | The order is a draft or cancelled: request it first, or remove it from the list |
| «Orden de venta '{id}' no encontrada.» (“Sales order '{id}' not found.”) | 404 | Print documents | The order does not belong to the company (or is outside your scope); reload the board |
| «La fecha inicial de «Despachados» no puede ser posterior a la final.» (“The start date of «Dispatched» cannot be after the end date.”) | 400 | Board, `errors.from` | Fix the range of days |
| «El rango de «Despachados» no puede pasar de 366 días.» (“The «Dispatched» range cannot exceed 366 days.”) | 400 | Board, `errors.to` | Use a range of one year or less |
| «Almacén no encontrado.» (“Warehouse not found.”) | 404 | Board | The chosen warehouse does not belong to the company; reload |
| «"Un solo correo para todos" solo vale para el canal correo.» (“"One email for everyone" only applies to the email channel.”) | 400 | Notification rules, `errors.channels` | Turn on the switch only in the Email channel |
| «El documento de despacho cambió mientras se imprimía. Vuelva a intentarlo.» (“The dispatch document changed while it was being printed. Try again.”) | 409 | Print documents | Print again (very rare: two prints collided) |
| «No tiene permiso para esta acción.» (“You do not have permission for this action.”) | 403 | Board and print | Ask for `pickbatches.view` and `sales.view` |
| «El módulo 'WMS_LOTSERIAL' no está habilitado para esta compañía.» (“The module 'WMS_LOTSERIAL' is not enabled for this company.”) | 403 | Board and print | Ask for the warehouse module to be turned on |
| «Nadie en la compañía tiene el permiso para recolectar (warehouse.pick).» (“Nobody in the company has the permission to pick (warehouse.pick).”) | — | Notification log (SKIPPED) | Give `warehouse.pick` to someone in the warehouse or change the rule's recipients |

## 10. Frequent cases

- **I reprinted the document and got the same number.** Correct: the number is one per order; each print only increases the print counter.
- **The document shows less than the order.** The order has backorder: the document only carries what ships (dispatched plus reserved).
- **The order is in “Ships today” and in “Dispatched”.** It was partially dispatched and still has something reserved.
- **The order does not appear on the board.** It is a draft, has nothing reserved (all on backorder), was dispatched on another day (change the “Dispatched” range) or the filter leaves it out.
- **I did not get the notice in the bell.** You need `warehouse.pick`, an active membership and not having muted the notice; check the Notification log.
- **No email of the notice arrives.** By default the notice only goes to the bell; the group email rule starts off and without recipients.

## 11. What it does not do (yet)

- There is no manual “move day”.
- The PDF is built by the browser (web part of the batch); the server only provides the content.
- In by-order mode dispatching does not create a delivery or a transport order (decision D-9 of Batch 263, to be confirmed with Luis).
- (Solved in Batch 276.) The printed dispatch document (PDF) **now shows** the equivalent in the product's dispatch pack under the quantity: see [section 4.2](#42-what-it-carries). Batch 274 had left it pending.

## 12. On screen (web)

Batch 264 (web, 2026-12-09). The board lives in **Warehouse → Picking & packing** (`/warehouse/pick-batches`), **Picks** tab, and only appears when the company works **by order** (**System → Company settings → Operations → Dispatch mode = By order**, chapter 72). In **by batch** mode the screen stays exactly as always. Texts in Spanish and English, light and dark theme, and everything fits at 360 px without sideways scrolling.

### 12.1 What the screen looks like

On entering, the **dispatch board is open**; the list above and «Dispatched» come **folded** (Luis's request, 2026-12-11). From top to bottom:

1. **«Documents and moves»** (folded): the pick list with the **By document** tab (opens with 10 rows per page) and **By movement**, each with its free search by order number or customer and its usual filters. Folded, it shows a one-line summary: «Picks by document and by move. Open it to see the list.» while it has not been opened (the list is **not requested from the server** until it is opened), and «Documents: n» / «Moves: n» once loaded. In **By document**, **«Only with pending to collect» comes checked** (only in by-order mode); it can be unchecked and stays unchecked while the person stays on the screen, even if the panel is folded and opened again. In by-order mode there is **no** free picking (the left «Picking» panel), no **Loads** tab (masters), no **«Collect together»** and no **Pack** / **Join the shipment** (packing and the label are done in another program). Dispatching from a document's card does not ask «What's next with what was dispatched?» either.
2. **«Manual dispatch»**: a button inside «Documents and moves», to the right of the tabs (the panel must be opened), that opens the manual dispatch (no document) in a window. It only appears with `warehouse.issue` and if the company does **not** require a document to dispatch (**Dispatch requirement = Free**); with any other requirement it is hidden (the server also blocks it, chapter 72). When done, the panel opens on **By movement** with the new dispatch highlighted.
3. **The dispatch board** (open, it does not fold; requires `sales.view` and the sales orders module; without them only the list above is shown): the filter, **«Print all»** and the **«Ships today»** and **«Ships later»** columns.
4. **«Dispatched»** (folded): the table of what was already collected, with its own days filter and search. Folded it says «Orders dispatched today: n» (or «… on {date}: n», «… from {from} to {to}: n»), with what the board already brought: opening it requests nothing more.

**Opening and folding**: with the arrow (›) to the left of the title or with a click on the panel header; with the keyboard, Tab to the arrow and Enter or Space. The screen does **not remember** what was open between visits (on coming back, both come folded), but an open panel **stays open** while the person works on the screen: when collecting, changing the filter, going to «Replenishment» and back. The board filter applies to «Dispatched» even when it is folded: when opened it is already filtered.

![Picking & packing in by-order mode, as seen on entering: the board open; «Documents and moves» and «Dispatched» folded with their summary](frontend/img/l264-web-pantalla.png)

![«Documents and moves» open: By document with «Only with pending to collect» checked and «Manual dispatch»](frontend/img/l264-web-arriba.png)

![The screen on entering, in dark theme](frontend/img/l264-web-pantalla-oscuro.png)

![At 360 px, on entering: the folded panels and the board](frontend/img/l264-web-movil-pantalla.png)

![At 360 px, «Documents and moves» open: the list turns into cards](frontend/img/l264-web-movil-arriba.png)

### 12.2 The board filter

It applies to **«Ships today»**, **«Ships later»** and **«Dispatched»** (2026-12-11: From/To moved to the «Dispatched» panel).

| Filter | What it does |
|---|---|
| Search | Order number, customer or consignee name or number (goes to the server) |
| Level | Zone levels and the **«No zone»** option |
| Zone | Dispatch zones (with `fleet.view`) |
| Urgent only | Only urgent orders |
| Warehouse | Only if the company has more than one warehouse |

**Clear** removes these filters (it does not touch the days or the search of «Dispatched»). Changing the filter takes «Dispatched» back to page 1.

![The «Urgent only» filter: only the urgent order remains in the columns](frontend/img/l264-web-filtro.png)

### 12.3 The «Ships today» and «Ships later» columns

One card per order, in the server's order (urgent first, then the dispatch day, the request time and the number):

- Order **number** (opens the order), **Urgent** and the **total**.
- **Customer** (with its number and the consignee's town).
- **Where it goes**: «ZONE · LEVEL», **No zone** or **Pickup**; in «Ships later» also «Ships Thu, Dec 10» and «Came in after the cutoff»; in «Ships today», **«Was due {date}»** if its day already passed.
- **Lines: n** and, if already printed, **«DSP-00012 · printed 2»**.
- The **print** icon (that order's document) and **«Collect»** (with `warehouse.pick`): opens the order's dispatch (what is reserved per line; the quantity can be changed) and, when dispatched, **ends there** (no pickup or delivery question). The order leaves its column and enters «Dispatched» without reloading.
- Orders **from a new customer pending approval** are not in the columns (section 3).

Each column scrolls inside itself when it is long; below 900 px the columns go one below the other.

![The two columns: the urgent one first and the pickup one (the one awaiting customer approval does not show); on the right, the one that came in after the cutoff](frontend/img/l264-web-tablero.png)

![«Collect»: the order's dispatch with what is reserved per line](frontend/img/l264-web-recolectar.png)

![The board in dark theme](frontend/img/l264-web-tablero-oscuro.png)

![At 360 px: the filter, «Print all» and the columns one below the other](frontend/img/l264-web-movil-tablero.png)

### 12.4 «Dispatched»

It comes **folded**; it opens with the arrow or a click on its header. Above the table it has **its own filter**, which does **not** change the columns:

| Filter | What it does |
|---|---|
| Collected | Days of «Dispatched» (**Today** by default, Yesterday, Last 7 days…, Custom with From/To) |
| Search («Search order or client…») | Order number, customer or consignee name or number; it adds up with the board search (an order must match both) |

Its **Clear** goes back to today and removes its search (it does not touch the board filter).

Server-paginated table (25 per page): Order (with its status), Customer, Zone, Collected, Picks, Document («Not printed» or «DSP-… · printed n») and Total, with the **«Reprint the dispatch document»** action. Sorting by a column or **Export** read **everything** the filter says, not just the page. On a phone the table turns into cards.

![«Dispatched» open: its filter (Collected and search) and the reprint](frontend/img/l264-web-despachados.png)

![«Dispatched» at 360 px, as cards](frontend/img/l264-web-movil-despachados.png)

### 12.5 The printed dispatch document

The print icon, **«Print all»** and **«Reprint»** ask the server for the content (`POST /api/v1/sales-dispatch/documents`, which assigns the DSP-##### on the first print) and the browser builds the PDF in **letter** size:

**Order of «Print all».** It prints **all** the orders shown in the two columns (with the current filter), in the **same order** they appear on the board and on the handheld (first those in «Ships today», then «Ships later», urgent ones first within each column). The button says the real total («Print all (n)»).

- band with the company logo (or «TEIKEM») and the company name;
- the **DSP-#####** in large type, the **sales order**, its status and **URGENT** when it is;
- **two barcodes** (Code 128): the **order** one (what the scanner reads to open it, Batch 265) and the **document** one;
- **Customer**, **Ship to** (the consignee's address) or **Pickup**, and **Dispatch** boxes (zone, level, ship day and warehouse); the requested and required dates, and the notes;
- the **lines**: SKU, product with its **lots** (lot, expiry and quantity; in a kit, the piece's SKU), quantity, price, amount and IVU («Exempt» when it applies);
- the **totals** in dollars and cents: Subtotal, each IVU component with its %, Total IVU, Shipping (if any) and Total;
- at the foot of each sheet: when it was printed, the print number and **«DSP-… · OV-… — Page X of Y»** (counted per document).

**«Print all»** sends the orders of both columns with the current filter in **one single PDF** (each document on a new sheet). The server accepts up to **100** per call, so with more than 100 the web first asks **«Print all {n} orders?»** with the notice «There are {n} orders: all of them are printed in {batches} batches of up to 100, in the same order as the board, in a single PDF. It may take a moment.» and the **«Print all {n}»** and **«Cancel»** buttons; on confirming it asks for the batches one after another and builds a single PDF with all of them (if a batch fails, the error shows and nothing is printed, but the orders of the earlier batches were already numbered). With 100 or fewer it prints without asking. It goes to **this station's document printer** (QZ Tray directly if configured; otherwise the browser's print dialog; on a phone the PDF is downloaded), with the notice «Document DSP-00012.» or «4 documents.» and where it went. Server errors (section 9) appear as they are in a red notice.

![The dispatch document of an order with a lot: the number, the two barcodes, where it goes and the totals](frontend/img/l264-web-documento.png)

### 12.6 Notification rules: «One single email for all recipients»

In **System → Notification rules**, inside the **Email** channel (when email is configured in Teikem) there is the **«One single email for all recipients»** checkbox with its explanation. It only exists in the Email channel; if the server rejects it, its message (section 9: «"One email for everyone" only applies to the email channel.») appears as is at the bottom of the window. The **«Almacén: orden nueva (correo al grupo)»** rule comes with it checked. The **«Sales order to dispatch (warehouse)»** event is in the event list of **New rule** (Sales group) and pre-fills **«Warehouse staff (those who can pick)»**.

![The Email channel of the group email rule with the checkbox checked](frontend/img/l264-web-regla.png)

## 13. Pack discount on the dispatch document (Batch 277, 2026-12-30)

If any line of the document has a **pack discount** from an offer ([18 §35](18-ordenes-de-venta.md#35-pack-price-of-the-offer-the-discount-of-the-line-batch-277-2026-12-30)), the printed document shows it:

| Part | What changes |
|---|---|
| Lines table | Two more columns, **Discount** and **Net**, after the amount. A line without a discount says “—” under Discount |
| Totals | Before the Subtotal come **Amount** and **Pack discount**. The Subtotal is already the net |
| Sales tax of the line | In proportion to the net of what goes out, not to the quantity |

- **Partial dispatch.** If everything ordered goes out, the discount is that of the order line. If a part goes out, it is that of that quantity with the copy of the pack: **the same it will cost when it is invoiced**.
- A document with no line with a discount prints as always, with its seven columns.
- Through the API, each document line carries `lineAmount` (quantity × price), `discountAmount` and `amount` (the net, what the subtotal adds up).

There is no screenshot: the PDF is built in the browser and was tested through its rules.
