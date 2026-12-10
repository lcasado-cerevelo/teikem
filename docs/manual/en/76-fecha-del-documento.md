# 76 — Document date on the receipt and on the purchase order (server)

<!-- kemi:staff -->

Batch 269 (2026-12-10). Luis's request: “today I sat down to record yesterday's receipts”. The **receipt** and the **purchase order** carry a **document date** that can be chosen, different from the moment it is captured. Sections 1 to 9 cover the **server** (database, API and rules; design in `docs/lote269-diseno.md`); section 10 describes the web and scanner **screens**.

1. A receipt's **document date** is the day the goods arrived. Everything that comes out of the receipt is dated with it: the Kardex movement, the cost layer, purchase accounting and the analyses.
2. The **real moment** someone confirmed the receipt is still saved separately (“Recorded at”), together with who did it.
3. With no date chosen, the receipt is dated **the day it is confirmed**, the same as before this batch.

The receipt in general is in chapter [06](06-inventario-y-almacen.md), receipts with lots and splitting in [71](71-recibo-lotes-y-reparto.md) and the warehouse app in [09](09-app-almacen.md).

## 1. What it is and who it is for

- **The warehouse**: records today what arrived yesterday (or a few days ago) without the inventory, cost and accounting being left with today's date.
- **Purchasing**: corrects the date of a purchase order captured after the day it was ordered.
- **Accounting**: a purchase accounting run already generated does not get “old” receipts through the back door: the server does not let a receipt be dated inside a live run.
- **Support**: sections 7 and 8 say which message appears, with which HTTP code and what to do.

## 2. Permissions, module and company setting

| What | Permission | Module |
|---|---|---|
| Create, edit and confirm receipts with a document date | `warehouse.receive` | `WMS_LOTSERIAL` |
| Date a receipt before the company's limit | `warehouse.receive_backdate` | `WMS_LOTSERIAL` |
| Change the date of a purchase order | `purchasing.manage` | `PURCHASING` |
| Change the days back for recording receipts (Settings → Operations → Warehouse) | `admin.tenant` | (System) |

- The new permission **`warehouse.receive_backdate`** (“Receive with a date before the limit”) comes with the **Warehouse operator** (`WarehouseOperator`) and **Company administrator** templates. When the database was updated it was added, once, to each company's roles that already had `warehouse.manage` and to those named `TenantAdmin` (nothing was ever removed). The permission catalog is now 173.
- **Days back for recording receipts** (`receiptBackdateDays` in `PUT /api/v1/tenant/settings`): from 0 to 365, **7** by default (0 = today only). Without the new permission a receipt cannot be dated before “today − N”. The warehouse device receives the same number at enrollment and in the heartbeat (`receiptBackdateDays`); whether the person has the permission is told by `GET /api/v1/me`.

## 3. The document date on the receipt

| Where | Field | What it does |
|---|---|---|
| Creation (`POST /api/v1/receipts`) | `receivedDate` | Sets the receipt's document date (also with `confirm = true`) |
| Header (`PATCH /api/v1/receipts/{id}`) | `receivedDate` / `clearReceivedDate` | Changes the date of the open receipt or removes it (back to “the day it is confirmed”) |
| Confirm (`POST /api/v1/receipts/{id}/confirm`) | `receivedDate` | Confirms with that date (without it: the one the receipt already has, or today) |
| Device part (`POST /api/v1/receipts/part`) | `receivedDate`, `capturedAtUtc` | The date the person chose on the scanner and when it was captured on the device |
| Master receiving (`POST /api/v1/receipts/groups/{id}/confirm`) | `receivedDate` | The same date for all the receipts of the master |

What the receipt record and list return:

| Field | What it is |
|---|---|
| `receivedDate` | The document date (on a receipt confirmed before this batch, the day it was confirmed) |
| `receivedAtUtc` | “Received at”: the **effective** instant of the receipt |
| `confirmedAtUtc` | “Recorded at”: the real moment of the confirmation |
| `isBackdated` | “Backdated”: the document date is earlier than the day it was recorded |

- **Today's date**: the receipt behaves exactly as before (`receivedAtUtc` = the moment of the confirmation).
- **Earlier date**: `receivedAtUtc` = **23:59:59 company time** of that day. That way it falls on that day in every report, comes after that day's real movements and before everything of today.
- **Batches**: the first batch leaves the date **fixed** for the whole receipt; the following batches and the closing are dated with it.
- **History**: when confirming with an earlier date, the status history saves the system comment “Receipt date YYYY-MM-DD; recorded on YYYY-MM-DD” (with the person's comment after it). Each change of the date is also in the audit log (who and when).

## 4. The rules, in the order they are checked

| # | Rule | HTTP |
|---|---|---|
| 1 | The date cannot be later than today (company day) | 400 |
| 2 | It cannot be more than 365 days ago, even with the permission | 400 |
| 3 | It cannot be earlier than “capture day − N days” without `warehouse.receive_backdate` | 422 |
| 4 | It cannot fall in a live purchase accounting run | 422 |
| 5 | With batches already confirmed the date does not change | 422 |

- **Rule 3**: the capture day is today; from the device without signal, the day it was captured (`capturedAtUtc`), but never more than **7 days** back nor after now. The permission is checked without writing “permission denied” in the security log.
- **Rule 4**: a purchase accounting run (CMP) that is **not cancelled** (generated, accepted or exported) and whose period covers the date. It only counts if the receipt would go into a purchase accounting run: it is not a sales return and it has at least one own-product line with something received. It is checked when the date is set and **again when confirming**, inside the same transaction. A date of **today** is not checked (as before).
- **Rule 5**: from the web, changing the date of a receipt with batches gives 422. From the device, the receipt's date (that of the first batch) prevails and the one the part brings is ignored.

## 5. What happens in inventory, cost and accounting

| Piece | With the document date |
|---|---|
| Kardex (`GET /api/v1/inventory/transactions`) | Each movement brings `effectiveAtUtc` (“Date”) and `createdAtUtc` (“Recorded”). The date filter and the order go by the effective date |
| “Inventory transactions” data source | The activity date field is `EffectiveAtUtc`; `CreatedAtUtc` stays as “Recorded at” |
| FIFO (first-entry date of the balance) | A balance that is born (or refilled from 0) with the receipt takes the effective date; one that **already had stock** does not lower it |
| Cost layer | The cost is frozen when confirming, as always; the layer is ordered by the effective date. Layer valuation recalculates by itself on the next read; issues already frozen do not change |
| Purchase accounting | The receipt goes into the run for the period of its document date, with `DocDate` = that date |
| “Receipts” data source | “Received at” (`ReceivedAtUtc`), “Recorded at” (`ConfirmedAtUtc`), “Receipt date” (`ReceivedDate`) and “Backdated” (`IsBackdated`) |
| Inventory reconciliation | It does not change: it adds quantities without dates, so it stays at 0 |

- **History is not rewritten**: existing movements, balances, lots and layers are not touched. Receipts confirmed before this batch keep `confirmedAtUtc` = `receivedAtUtc`.
- A **saved view** that read `ReceivedAtUtc` as “when it was confirmed” now sees the document date: for the real moment use “Recorded at”.

## 6. The purchase order date

| Where | What changes |
|---|---|
| Creation (`POST /api/v1/purchase-orders`) | `orderDate` is today by default; a future date gives 400. No limit going back |
| Edit (`PATCH /api/v1/purchase-orders/{id}`) | `orderDate` **can now be changed** (before it gave 400 “cannot be changed”) with the same capability as the rest of the edit (in draft by default); future 400; order marked “in QuickBooks” 409; `clearExpectedDate = true` removes the expected date |
| Import | No rule changes: the order takes the file's date (even if it is old) or, without one, today |

- The expected date is validated against the **resulting** values: it cannot end up before the order date (400 in `expectedDate`).
- **Import (fix)**: a file with no order date and a past expected date came out “Ready” in the preview and failed when confirming. Now the preview warns about it (“The delivery date … is earlier than the order's …; it was left without an expected date.”) and the confirmation creates the order without an expected date, just as the preview says.

## 7. Receipt messages (with their HTTP code)

| Message | HTTP | What to do |
|---|---|---|
| “The receipt date cannot be later than today (YYYY-MM-DD).” | 400 (`receivedDate`) | Choose today or an earlier day. From the device, check it has automatic date and time |
| “The receipt date cannot be more than 365 days ago.” | 400 (`receivedDate`) | A receipt from more than a year ago cannot be recorded; talk to accounting |
| “The company allows recording receipts up to N days back (from YYYY-MM-DD). For an earlier date, ask someone with the "Receive with a date before the limit" permission.” | 422 | Ask someone with `warehouse.receive_backdate` to record the receipt, or the administrator to raise the days in Settings |
| “The date YYYY-MM-DD falls in purchase accounting run CMP-##### (YYYY-MM-DD to YYYY-MM-DD), which is generated/accepted/exported. Use a later date or cancel that run.” | 422 | Use a date after the period, or have accounting cancel the run (if still possible) and generate it again |
| “The receipt already has confirmed batches: the receipt date can no longer be changed.” | 422 | The date was fixed with the first batch; confirm the rest with that date |
| “The days back for recording receipts must be between 0 and 365.” | 400 (`receiptBackdateDays`) | Enter a number from 0 to 365 in Settings → Operations → Warehouse |

## 8. Purchase order messages (with their HTTP code)

| Message | HTTP | What to do |
|---|---|---|
| “The order date cannot be later than today.” | 400 (`orderDate`) | Choose today or an earlier day |
| “Purchase order PO-##### is already marked as in QuickBooks: its date can no longer be changed here. Remove the mark, change the date and pass it again.” | 409 | Remove the “in QuickBooks” mark, change the date and pass the order to QuickBooks again |
| “The expected date cannot be earlier than the order date.” | 400 (`expectedDate`) | Move the expected date or remove it with “Remove expected date” |

## 9. Frequent cases

- **“It arrived yesterday and I record it today”**: put yesterday's date when creating or confirming the receipt. Yesterday's Kardex shows it, yesterday's purchase accounting brings it and the cost is left with yesterday's date.
- **“I received it without signal on the scanner yesterday and it went up today”**: the scanner sends the date it was captured; the receipt keeps yesterday's date and the days limit is measured from that day (up to 7 days without signal).
- **“I get 422 from purchase accounting”**: that day is already in a live run. Use a date after the period or ask accounting to cancel the run, record the receipt and generate it again.
- **“I give it today's date and nothing changes”**: correct, today behaves the same as before the batch.
- **“Why doesn't today's valuation match yesterday's?”**: a layer with an earlier date came in; layer valuation recalculates. What already went out keeps its cost.
- **“I cannot change the date of a purchase order”**: outside draft the edit is closed by default (422), or the order is already marked “in QuickBooks” (409).

## 10. On screen

Batch 269 (screens). The web and the scanner ask for the date **before** sending and repeat rules 1 to 3 with the **same message** as the server; rule 4 (live purchase accounting run) and rule 5 (batches) are only known by the server, and its 422 shows as is. Texts in Spanish and English; light and dark theme on the web; 360 px without horizontal scrolling.

### 10.1 Receipt (web)

| Where | What is there |
|---|---|
| Receipt header (New receipt and pencil) | **Receipt date**: company today by default, calendar without future days and, without the permission, without days before the limit. The help states the limit ("You can go back up to N days (from …).") or that you have the permission |
| Header with confirmed batches | The date is read-only: "The receipt already has confirmed batches: the receipt date was fixed by the first batch." |
| Receipt data (record) | Open: **Receipt date** (or "Today (the day it is confirmed)"). Confirmed the same day: **Received on** with the time. Confirmed with an earlier date: **Receipt date**, **Recorded on** and the **Backdated** badge next to the status |
| Confirm receipt and Confirm batch | The dialog adds "It will be recorded with receipt date …". A date that was already set is not checked again on confirming (as on the server): even if days went by, the receipt is confirmed with it; only a live purchase accounting run (rule 4) stops it |
| Receipt list | "Received …" with the document date and the **Backdated** badge; Export adds Received on, Receipt date, Recorded on and Backdated |

- Leaving the date on **today** sends nothing: the receipt is dated the day it is confirmed (as before). Setting a receipt that had another date back to today clears it (`clearReceivedDate`).
- Future date: "The receipt date cannot be later than today (YYYY-MM-DD)." under the field. Before the limit without the permission: the 422 message of section 7, under the field, and nothing is sent.

![Receipt header with the Receipt date set to yesterday](frontend/img/l269-web-recibo-encabezado.png)

![Confirm receipt: "It will be recorded with receipt date …"](frontend/img/l269-web-recibo-confirmar.png)

![Record and list: Receipt date, Recorded on and Backdated](frontend/img/l269-web-recibo-ficha.png)

![Someone who receives without the permission: the server's exact message under the date (360 px, dark theme)](frontend/img/l269-web-recibo-limite-movil.png)

### 10.2 Purchase order (web)

| Where | What is there |
|---|---|
| New purchase order | **Order date** (required), today by default, no future days: "The order date cannot be later than today." |
| Order record (Lines tab) | **Order date** editable with the same capability as the rest; **Remove expected date** (on save it sends `clearExpectedDate`; the help says "The expected date will be removed when you save.") |
| Order marked "in QuickBooks" | Notice "The order is marked "in QuickBooks": to change its date, remove the mark first." and, if attempted, the 409 of section 8 in the form notice |

![New purchase order with the Order date](frontend/img/l269-web-oc-alta.png)

![Order record: date changed and the expected date removed](frontend/img/l269-web-oc-ficha.png)

![Order in QuickBooks: the 409 as is](frontend/img/l269-web-oc-quickbooks.png)

### 10.3 Kardex, views and Settings (web)

- **Kardex**: Date and Time are the effective ones; the **Recorded** column (and "Recorded on" in the movement detail) appears when it was recorded on another day.
- **Views and reports**: the "Receipts" and "Inventory movements" sources carry the new fields with their labels ("Received on", "Recorded on", "Receipt date", "Backdated"). The system views keep running. **Since Lote 272** the system views "Movement ledger" and "Inventory adjustments" show as their first column and sort by the **effective date** ("Date and time", the document date; for the same date, the one recorded later comes first) and keep "Recorded at" (when it was captured) as a secondary column, at the end; the date range already used the effective date. Existing companies are updated automatically by `db-update` (only the system views that still have their original definition; each company's own views do not change). The movement indicators and charts and "Receipts with a difference" (which sorts by "Received at", already the effective date) did not change.
- **Settings → Operations → Backdated receipts** (`admin.tenant`): "Days back for recording receipts", from 0 to 365; out of range, "The days back for recording receipts must be between 0 and 365." under the field (the server's 400 shows the same).

![Kardex with the effective date and the Recorded column](frontend/img/l269-web-kardex.png)

![Settings → Operations: Backdated receipts](frontend/img/l269-web-ajustes.png)

### 10.4 Scanner (warehouse app)

When starting **Receive**, the **Receipt date** row (Today by default) opens the list of allowed days; the receipt in progress says which date it is recorded with, and each receipt and part uploads with `receivedDate` and `capturedAtUtc`. Details in chapter [09](09-app-almacen.md).

![Scanner: Receipt date · Today](frontend/img/l269-pistola-fecha-hoy.png)

![Scanner: list of days](frontend/img/l269-pistola-fecha-lista.png)
