# 74 — Dispatch by order on the scanner

<!-- kemi:staff -->

Batch 265 (2026-12-09). Third part of **dispatch by order** (Batches 263 to 265). This chapter covers the **scanner** (the warehouse app) when the company dispatches **by order**:

1. The dispatch screen shows **only the sales orders ready to dispatch**, in two sections, **“Today”** and **“Later”**, in the same order as the web board.
2. The order is **found** by scanning its number (or the number of the dispatch document **DSP-#####**) or by typing part of the number or the customer.
3. When the order is opened its **items** appear (SKU, name, quantity to take, lot, location and progress) and it is dispatched in three ways that can be mixed: **scan the product**, **tap the item** or **“All dispatched”**.
4. On the server, the device heartbeat brings the **dispatch mode** and the order sync brings the **zone**, the **dispatch day** and the **place on the board**.

The dispatch mode, the zone and the dispatch day come from Batch 263 (chapter [72](72-despacho-por-orden-zonas-y-corte.md)); the board and the dispatch document, from Batch 264 (chapter [73](73-tablero-y-documento-de-despacho.md)). The warehouse app in general is in chapter [09](09-app-almacen.md) and sales orders in [18](18-ordenes-de-venta.md).

## 1. What it is and who it is for

- **The warehouse operator**: sees which orders leave today and which later, picks one (or scans it from the paper) and dispatches it item by item or all at once, even without signal.
- **Supervisors**: the order on the scanner is the same as on the web board (urgent first), so everyone works the same priority.
- **Support**: sections 8 and 9 say which message appears and what to do.

In the **batch** mode (`BATCH`, the usual one) the scanner does not change: exit notices and orders in a single list, “Select several” and, when finishing, “Pickup”, “Delivery” or “Leave for later”.

## 2. Permissions and modules

| What | Permission | Module |
|---|---|---|
| See and dispatch sales orders on the scanner | `warehouse.pick` and `sales.view` (download the orders) | `SALES_ORDERS` and `WMS_LOTSERIAL` |
| Also see orders assigned to other people | `warehouse.app.viewall` | `WMS_LOTSERIAL` |
| Change the company's dispatch mode (web, Settings → Operations) | `admin.tenant` | (System) |

No new permissions or statuses. No new SQL: everything comes from the columns of Batches 263 and 264.

## 3. When the scanner works by order

- The scanner works by order when the company has the **dispatch mode `ORDER`** (Settings → Operations, chapter [72 §3](72-despacho-por-orden-zonas-y-corte.md)).
- The mode reaches the device when it is **enrolled** and on **every heartbeat** (`POST /api/v1/devices/heartbeat` returns `salesDispatchMode`: `BATCH` or `ORDER`). Without signal the last one received is used. A device that has not received the heartbeat yet works in batches.
- If the company **requires exit notices** (`DispatchRequirement = EXIT_NOTICE`), the scanner keeps the usual list even if the mode is `ORDER` (sales orders are not dispatched from the device with that requirement).

## 4. The order list: “Today” and “Later”

![By-order list at 360 px: “Today” with the urgent one first and its DSP, “Later” with the Ponce order and the date it leaves, and the line for those waiting for approval](frontend/img/l265-app-lista.png)

- Go in with **Dispatch** on the menu. The title is **“Orders to dispatch”**.
- **Only sales orders with something reserved** in the warehouse the device works with appear. Exit notices and the “Select several” button (“Pick together”) do **not** appear.
- **“Today”**: orders whose dispatch day has arrived or passed (or have no day: orders from before Batch 263). **“Later”**: those that leave on a later day. It is compared with the **device's local date**; what was not dispatched moves to “Today” by itself the next day.
- The order is the **web board's**: urgent first, then the dispatch day, then the moment it was requested and finally the number. The server sends it already calculated (`boardRank`).
- Each card shows: number, **URGENT** (amber border), customer and consignee, zone and level (or “No zone”), “leaves on …” if it is in “Later”, what is left to dispatch and the **DSP-#####** if the document was already printed.
- Orders **from a new customer pending approval** are not listed (the server does not allow dispatching them and they do not show on the web board either); at the end it says how many there are.
- With a company without a document requirement (`FREE`) the **“Dispatch without a document”** button stays.

## 5. Find the order

![Search at 360 px: typing “coquí” leaves only that customer's order and says how many match](frontend/img/l265-app-buscar.png)

- The **“Find the order”** field is for **scanning** or **typing**.
- **Scanning** the order number (OV-#####) or the **dispatch document** number (DSP-#####) **opens the order right away**. The end of the number alone also works if it is a single order (for example, “00021”).
- **Typing** (with the ⌨ button) **filters the list while typing**: by order number, document number, customer or consignee, regardless of capitals or accents. Below it says how many match.
- Typing and tapping **OK** is like scanning: if it is an order on the list, it opens.
- An order that is not on the list gives the message in section 8; one from a new customer pending approval, its own.

## 6. The order items

![Order items at 360 px: progress at the top, product field, “All dispatched” and each item with what to take, from where, the lot and confirmed/pending](frontend/img/l265-app-items.png)

When the order is opened you see:

- At the top, the number (with **URGENT** if it is), the customer and the **progress**: “N of M items complete · X of Y pieces”.
- The **“Product to pick”** field and the **“All dispatched”** button.
- **“Order items”**: each reserved part is an item with **SKU · name**, “**Take** N **from** location”, the **lot** if it has one and its progress: “Confirmed X · Missing Y” (amber when halfway) or “✓ Complete” (green). A kit piece says which kit it belongs to and how many each kit takes.

It is dispatched in **three ways**, which can be mixed in the same order:

### 6.1 Scan the product

![Confirm the quantity: reserved location, the suggested pending quantity and the Confirm, “I took it from another location” and Back buttons](frontend/img/l265-app-confirmar.png)

1. Scan the product (or type its SKU and tap OK).
2. The scanner looks for the **first pending item** of that product and **suggests the pending quantity** (what is reserved minus what was already confirmed), with the reserved location.
3. Tap **Confirm** or **change the quantity** (less than what is pending: the rest stays pending and can be confirmed later; more is not allowed).
4. If you took it from **another location**, tap “I took it from another location” and read it: the reservation moves there if it has stock (the server confirms it when syncing).

If the product **is not part of the order** or **is already complete**, a clear error appears and **nothing is added**.

![Halfway progress (Confirmed 2 · Missing 3, in amber) and the error of a product that is not part of the order](frontend/img/l265-app-avance-error.png)

### 6.2 Tap the item

Tapping an item on the list opens the **same quantity confirmation**. On an item already confirmed (fully or partly) there is also **“Undo what was confirmed”**, which makes it pending again.

### 6.3 “All dispatched”

![“All dispatched” confirmation: how many items and with what they are confirmed](frontend/img/l265-app-todo-confirmar.png)

1. Tap **“All dispatched”**. The scanner **asks for confirmation** and says how many items are confirmed.
2. With **“Yes, confirm all”** what is pending in each item is confirmed with the **quantity, location and lot the system reserved**.
3. **Left out**: **serial-numbered** products and **kits that do not make complete kits** with what is reserved. The confirmation says so; those are confirmed one by one (scanning or tapping).
4. “Back” confirms nothing.

![Everything confirmed: 3 of 3 items complete, each item with “✓ Complete”](frontend/img/l265-app-todo-hecho.png)

## 7. Finish and send

![Finish with everything confirmed: only “Send the dispatch” and Back (no Pickup or Delivery)](frontend/img/l265-app-terminar.png)

- **Finish** (enabled with at least one confirmation) leads to the summary: locations and pieces.
- **Everything confirmed**: “The whole order is confirmed.” appears with the **“Send the dispatch”** button.
- **With missing items**: “Items not confirmed: N. What is confirmed is sent and the rest stays reserved for later.” appears with the **“Leave for later”** button.
- In by-order mode “Pickup” and “Delivery” do **not** appear: packing and delivery are not done from the scanner (design decision D-9).
- The dispatch goes through the **local queue** as always (`POST /api/v1/sales-orders/{id}/dispatch`): with signal it is sent right away and says “Dispatch sent: EMP-#####.”; without signal it stays saved (“Dispatch saved: it is sent when there is signal.”) and the local stock has already gone down. **The server validates when syncing** that no more than what is reserved is taken and that the location has stock.
- After sending it goes back to the list; a fully dispatched order no longer appears.

![Back on the list with the notice “Dispatch sent: EMP-00031.” and without the dispatched order](frontend/img/l265-app-enviado.png)

**Cancel** (red) leaves the order without sending anything and goes back to the list.

## 8. Messages

Scanner messages (not from the server: they appear on the device, also without signal):

| Message | When | What to do |
|---|---|---|
| “X” is not an order ready to dispatch in this warehouse. If it is new, tap Sync now. | Something that is not an order on the list (nor its DSP) was scanned or accepted. | Check the number; if the order is new, sync. |
| Order OV-##### belongs to a new customer pending approval: it cannot be dispatched until the customer is approved. | An order of an unapproved new customer was scanned or tapped. | Sales approves the customer; then it appears in “Today”. |
| “X” is not a product of this order. Nothing was added. | The scanned product is not among the items. | Check the product; scan one from the list. |
| SKU is already complete in this order. Nothing was added. | The product is part of the order but everything was already confirmed. | Continue with another item or tap the item to undo. |
| You cannot confirm more than what is pending (N). | The typed quantity is more than what is pending for the item. | Type N or less. |
| Enter a quantity greater than 0. | Empty, 0 or non-numeric quantity. | Type the quantity. |
| That bin does not exist in this warehouse. | “I took it from another location” with an unknown location. | Read another location or sync. |
| What you picked does not complete any KIT kit. Pick the missing pieces or remove them. | Sending was attempted with pieces of a kit that do not make even one kit. | Confirm the missing pieces or undo the kit's pieces. |

Server messages when syncing (the usual ones of dispatching against the order; the scanner shows them as they are and the row does not stay in the queue):

| Message | Code | What to do |
|---|---|---|
| Cannot dispatch more than what is reserved: SKU has N reserved. | 409 | Another dispatch took part of the reservation; sync and open the order again. |
| The order belongs to a new client pending approval: it cannot be dispatched until the client is approved. | 422 | Same as above: have the customer approved. |

## 9. Frequent cases

- **I do not see “Today” and “Later”, I see the usual list.** The company is in batch mode, the device has not received the heartbeat (sync with signal) or the company requires exit notices.
- **Yesterday's Isla order now appears in “Today”.** That is correct: what was not dispatched moves to “Today” by itself the next day.
- **I scan the DSP and it is not found.** The document was printed after the last sync: sync. The order number printed on the same paper also works.
- **I confirmed too much.** Tap the item and “Undo what was confirmed”; confirm the right quantity again.
- **“All dispatched” did not confirm an item.** It is a serial-numbered product or a kit that does not close: confirm it separately.

## 10. What it does not do (yet)

- It does not create the delivery or the transport order (D-9, to be confirmed with Luis).
- It does not reassign orders from the by-order list (done from the web or in batch mode).
- It does not ask for serial numbers when dispatching against the order (as before the batch).
- It is not entered by packs (Batch 274): if the product has a dispatch pack, under the quantity only the equivalent is shown (“= 3 Pack + 2 loose”, or “Packaging: Pack of 6” if it does not reach one) and the quantity is typed in units ([09 — Product packs on the device](09-app-almacen.md#product-packs-on-the-device-batch-274-2026-12-30)).

## 11. Server (for support)

- `POST /api/v1/devices/enroll` and `POST /api/v1/devices/heartbeat` add `salesDispatchMode` (`BATCH` | `ORDER`; a stored value that is not recognized goes as `BATCH`).
- `GET /api/v1/sync/sales-orders` adds to each order, at the end and optional: `dispatchZoneCode`, `zoneGroupCode`, `dispatchDate`, `boardRank` (1 = the first; counted among **all** open orders of the warehouse even when requested by pages; `null` if the order is no longer open or if it is from a new customer pending approval, because it is not on the board) and `dispatchDocumentNumber` (DSP-##### if it was already printed). `isUrgent` and `awaitingClientApproval` were already there (Batch 222).
- The device's local database goes to **version 24** (`sales_order` adds `dispatch_date`, `zone_code`, `zone_group_code`, `board_rank`, `is_urgent`, `awaiting_client_approval` and `dispatch_doc_number`); orders are replaced in full on every sync.
