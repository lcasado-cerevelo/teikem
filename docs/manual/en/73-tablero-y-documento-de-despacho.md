# 73 — Dispatch by order: board, dispatch document and warehouse notice

<!-- kemi:staff -->

Batch 264 (2026-12-09). Second part of **dispatch by order** (Batches 263 to 265). This chapter covers the server side:

1. The **dispatch board**: “Ships today”, “Ships later” and “Dispatched”, with a single filter for the three lists.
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
| **Ships today** (`today`) | **Requested** or **partially dispatched** orders with something reserved whose dispatch day is today or already passed (or has none) | Urgent first; then the dispatch day; then the request time; then the number |
| **Ships later** (`later`) | The same orders, with a dispatch day from tomorrow on | Same |
| **Dispatched** (`dispatched`) | Orders with some **active pick** made within the range of days (by default **today**) | The most recent pick first; paged |

- A **partially dispatched** order that still has something reserved appears in “Ships today” **and** in “Dispatched”.
- Orders **waiting for the new client's approval** appear with their badge (`awaitingClientApproval`), but **cannot be picked** until the client is approved (chapter 18).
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

“Ships today” and “Ships later” bring **all** the open orders that pass the filter (not paged).

### 3.3 What each order brings

Number, status, client (name and number), warehouse, delivery or pickup (`deliveryMode`), consignee and its town, zone and level, dispatch day, `dispatchDay` (`TODAY` / `LATER`, open ones only), “After cutoff”, urgent, waiting for the client's approval, request and required dates, number of lines, reserved and dispatched quantity, whether it has backorder, total, who it is assigned to, the **dispatch document number** and how many times it was printed (empty if never), and its active picks (numbers and the last pick time).

## 4. The dispatch document

### 4.1 How it is printed

`POST /api/v1/sales-dispatch/documents` with `{ "orderPublicIds": [ … ] }`: from **1 to 100** orders (a repeated one counts once). The answer brings the content of each document **in the order requested** and the web builds the PDF in the browser. “Print all” sends the orders of both columns with the current filter (at most 100).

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
| Lines | SKU, name, **lot(s)** with expiration date and quantity, quantity, price, amount and line sales tax |
| Sales tax | Rows per component (state, municipal…) with the same breakdown as the order email; “Sales tax (not itemized)” or “Shipping tax” when it applies |
| Totals | Subtotal, sales tax (lines plus shipping), shipping and total, in dollars and cents (the decimals of the company's currency) |

- **Line quantity** = what was already dispatched plus what is still reserved. What is on **backorder is not included** in the document (it does not ship with this order until it is fulfilled); that is why, with backorder, the subtotal is lower than the order's. The line sales tax is proportional.
- **Lots**: before picking, the ones of the **reservation** appear; what was already picked appears with the lots of the **pick lines**. In a kit, each lot says which piece it belongs to (SKU). A product without a lot carries no lots.
- The document carries the **order number** and the DSP-##### so they can be printed as barcodes: the scanner reads them (Batch 265).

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
| «Se pueden imprimir como máximo 100 documentos a la vez.» (“You can print at most 100 documents at a time.”) | 400 | Print documents, `errors.orderPublicIds` | Filter more (warehouse, zone, search) or print in parts |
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
