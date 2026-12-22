# 72 — Dispatch by order: zones with a cutoff time and dispatch day

<!-- kemi:staff -->

Batch 263 (2026-12-09). It is the foundation of **dispatch by order** (Batches 263 to 265). This batch brings the server side:

1. The company's **dispatch mode**: **in batches** (as until today) or **by order**.
2. The **cutoff time** of each zone level (Island at 11:00; Metro without a cutoff).
3. The client's **forced dispatch zone**.
4. The **zone** and the **dispatch day** of each sales order, with “Ships today” / “Ships later”.
5. With the **document requirement** turned on, free picking is blocked too.

The dispatch board and the dispatch document belong to Batch 264; the scanner in by-order mode, to Batch 265. Dispatch zones are in chapter [05](05-trips-y-rutas.md), zone levels (Batch 129) in [04](04-flota-choferes-mantenimiento.md) and sales orders in [18](18-ordenes-de-venta.md).

## 1. What it is and who it is for

- **The company's administration**: chooses the dispatch mode and the cutoff time of each level.
- **Sales and the office**: see on each order which zone it goes to and which day it ships, and filter the list by level or zone.
- **Clients with a fixed zone** (for example, one always sent with the Island route): they get a **forced zone** on their record.
- **The warehouse**: in by-order mode it works first on what **ships today** (Batches 264 and 265).
- **Support**: sections 11 and 12 say which message appears and what to do.

The zone and the day are **always** calculated, in both dispatch modes: switching modes does not recalculate anything.

## 2. Permissions and module

| What | Permission | Module |
|---|---|---|
| Change the dispatch mode (`PUT /api/v1/tenant/settings`) | `admin.tenant` | (Company settings) |
| Set or remove a level's cutoff time (`PATCH /api/v1/zone-groups/{id}`) | `fleet.manage` | `CATALOG` |
| Set or remove the client's forced zone (`PATCH /api/v1/clients/{id}/profile`) | `clients.update` | (Clients) |
| See the zone and the day in the list and on the order record | `sales.view` | `SALES_ORDERS` |
| “Assign zone” (`POST /api/v1/dispatch-zones/assign-orders`) | `fleet.manage` | `LTL_GROUND` |

**There are no new permissions** nor new statuses in this batch. Without the permission, the API answers 403 «You do not have permission for this action.» even if the button is hidden.

## 3. The company's dispatch mode

### 3.1 How to change it

In **Company settings → Operations → Sales**, “Dispatch mode” (`salesDispatchMode` in `PUT /api/v1/tenant/settings`):

| Value | What it means |
|---|---|
| `BATCH` (in batches) | As until today: the warehouse picks several orders together. It is the **default** value for every company. |
| `ORDER` (by order) | The warehouse works on each order separately, in the board's order (section 6.3). |

- Upper or lower case is accepted (` order ` is saved as `ORDER`). Any other value gives 400 «The dispatch mode must be BATCH (in batches) or ORDER (by order).» in `errors.salesDispatchMode`.
- Saving other settings without the field does not change it. The change is recorded in the company's log.

### 3.2 What changes in each mode

In this batch the mode is only **saved and shown** (`GET /api/v1/tenant/settings` → `salesDispatchMode`). The “Ships today” / “Ships later” board (Batch 264) and the scanner that shows only the orders ready to dispatch (Batch 265) read it. The zone, the dispatch day and the document requirement work the same in both modes.

## 4. Levels with a cutoff time

### 4.1 How to set it

In **Fleet → Dispatch zones**, **Zone levels** panel (or `PATCH /api/v1/zone-groups/{id}`):

- `cutoffTime`: the cutoff time in **HH:mm** format (from 00:00 to 23:59; `9:30` is accepted too). Any other format gives 400 «The cutoff time must use the HH:mm format (from 00:00 to 23:59).» in `errors.cutoffTime`. It can also be sent when **creating** the level.
- `clearCutoff: true`: removes the cutoff time (the level is left **without a cutoff**, like Metro).
- Without either of them, the time does not change. The response carries `cutoffTime` (“11:00” or `null`).

Changing the cutoff time **does not move** the day of orders already requested: it applies to the ones requested afterwards.

### 4.2 Island at 11:00 (only once)

When the database update was applied, the level with code **`ISLA`** of each company that had no cutoff time was set to **11:00**. This is done **only once** (marker `L263_ISLA_CUTOFF`): if someone later removes or changes the ISLA cutoff, the update does not put it back. Metro and the other levels are left without a cutoff.

## 5. The sales order's zone

### 5.1 How it is calculated

It is checked in this order and the first one that applies wins:

| Step | Rule | Zone |
|---|---|---|
| 1 | The order is a **pickup** (the client picks it up) | No zone (no truck leaves) |
| 2 | The client has a **forced zone** and that zone is active | The forced zone |
| 3 | The order has a **consignee** | The one for the consignee's postal code and, if there is none, the one for its town (the same resolution as shipments, chapter 05) |
| 4 | No consignee, an ambiguous postal code or town (two zones cover it) or no zone covers it | No zone |

The order saves the zone (`dispatchZoneCode`, `dispatchZoneName`); the **level** (`zoneGroupCode`) and its cutoff time (`zoneGroupCutoffTime`) are read live from the zone. `dispatchZoneForced` says whether the zone came from the client's forced zone.

### 5.2 When it is calculated

| Moment | What happens to the zone | And the dispatch day? |
|---|---|---|
| Creating the order (draft) | It is calculated | It has none (it is set when requesting) |
| Editing the draft (client, consignee, delivery or pickup) | It is recalculated | It has none |
| **Requesting** (or authorizing an order held for overdue invoices) | It is recalculated with the zones at that moment | **It is set** (section 6) |
| A modification of a requested order that changes the consignee or delivery/pickup (chapter 57) | It is recalculated | **It does not move** |
| “Assign zone” in Dispatch zones (section 8) | It is recalculated on requested and partially dispatched orders | **It does not move** |

### 5.3 The client's forced zone

On the client record, data panel (`PATCH /api/v1/clients/{id}/profile`):

- `forcedDispatchZoneCode`: the code of an **active** dispatch zone of the company (case-insensitive). If it does not exist or is inactive: 400 «The dispatch zone «{code}» does not exist or is inactive.» in `errors.forcedDispatchZoneCode`.
- `clearForcedDispatchZone: true` or an empty code: removes it (its orders go back to taking the consignee's zone).
- The record (`GET /api/v1/clients/{id}`) carries `forcedDispatchZoneCode`, `forcedDispatchZoneName` and `forcedDispatchZoneIsActive`.
- If the forced zone is **deactivated** later, it is ignored when calculating (the consignee's applies) and saving the profile with the same zone does not fail.
- Orders already requested keep their zone until “Assign zone”. The change is recorded in the client's log.

## 6. The dispatch day

### 6.1 The rule

The day is measured against the moment the order is **requested** (or **authorized**, section 6.4), in the **company's time zone**:

| Case | Ships |
|---|---|
| Order without a zone (pickup, no consignee or no zone covering it) | The same day as the request |
| Zone of a level **without a cutoff time** (Metro) | The same day as the request, even if it is late or a weekend |
| Level with a cutoff (Island, 11:00) and requested **up to 11:00:00 inclusive** on a work day | That same day |
| Level with a cutoff and requested **after** the cutoff (11:00:01 onwards) | The **next work day** |
| Level with a cutoff and requested on a **non-work day** (Saturday, Sunday or holiday), even before the cutoff | The next work day |

The **work days** are the company's (Company settings: working days of the week and holidays, including the ones that repeat every year). Examples with Island at 11:00 and Monday to Friday: Wednesday 10:59 → Wednesday; Wednesday 11:30 → Thursday; Friday 12:00 → Monday; Thursday 15:00 with Friday a holiday → Monday.

The order saves the date (`dispatchDate`). `afterCutoff` is true when the order ships a day **after** the one it was requested (it passed the cutoff, or it was requested on a non-work day).

### 6.2 “Ships today” and “Ships later”

Only on **requested** or **partially dispatched** orders, `dispatchDay` says which column they go in:

- `TODAY` (“Ships today”): its dispatch day is today or already passed (or it has none: orders from before this batch).
- `LATER` (“Ships later”): its day is tomorrow onwards.

What was not dispatched moves **by itself** to “Ships today” the next day: there are no scheduled jobs and nothing has to be moved. On drafts, dispatched and cancelled orders `dispatchDay` comes empty. There is no manual “move to another day”.

### 6.3 Board order

The board (Batch 264) and the scanner (Batch 265) sort like this: **urgent** first; then the **dispatch day** (oldest first; the ones from before the batch, without a day, at the beginning); then the **request time**; then the order **number**.

### 6.4 Orders held for overdue invoices

An order held for overdue invoices (chapter 70) has no day while it waits. When someone **authorizes** it, the order is requested at that moment and the day counts **from the authorization**, not from when it was created: an order built on Monday and authorized on Wednesday at 10:00 ships on Wednesday (with Island at 11:00).

## 7. Sales order list: columns and filters

`GET /api/v1/sales-orders` carries on each row `dispatchZoneCode`, `zoneGroupCode`, `dispatchDate`, `dispatchDay` and `afterCutoff`; the record (`GET /api/v1/sales-orders/{id}`) also carries `dispatchZoneName`, `zoneGroupCutoffTime` and `dispatchZoneForced`.

New filters (repeatable):

| Filter | What it brings |
|---|---|
| `zoneGroupIds` | Orders whose zone belongs to those levels |
| `zoneIds` | Orders of those zones |
| `noZone=true` | Orders without a zone |

The three are **a single** “where it goes” filter: an order that meets **any** of them comes in (for example, “Metro or no zone”). With the other filters (status, client, dates…) they combine with “and”. The level is the zone's **today**.

## 8. “Assign zone” for sales orders too

In **Fleet → Dispatch zones → Zone levels → Recalculate zones** (formerly “Assign zone to shipments”; the “Shipments without a zone” panel keeps that button, which does the same) (`POST /api/v1/dispatch-zones/assign-orders`, with `all=true` for all of them), besides shipments the zone of **requested** and **partially dispatched** sales orders is recalculated (without a zone, or all of them with `all=true`), with the same rule as section 5.1. **The dispatch day is not touched.** The response adds `salesOrdersExamined`, `salesOrdersAssigned` and `salesOrdersUnresolved`. It is useful after creating a new zone or changing its members, and to give a zone to orders from before this batch.

## 9. The document requirement blocks free picking

With “Dispatch requires a document” (Settings → Operations, chapter 06) at any value other than **Free**, besides manual dispatch now **free picking** (`POST /api/v1/pick-batches`) and **pick and pack** (`POST /api/v1/pick-batches/collect-and-pack`) are blocked too, with 409 and a message per value:

| Requirement | Message (409) |
|---|---|
| `SALES_ORDER` (sales order) | «The company requires dispatching against a sales order. Dispatch from the order; you cannot pick without a document. Company-owned products (with no client) do not need a document.» |
| `EXIT_NOTICE` (exit notice) | «The company requires dispatching against an exit notice. Dispatch from the notice; you cannot pick without a document. Company-owned products (with no client) do not need a document.» |
| `ANY_DOCUMENT` (any document) | «The company requires dispatching against a document (exit notice or sales order). Dispatch from it; you cannot pick without a document. Company-owned products (with no client) do not need a document.» |

No inventory is taken out and no number is consumed.  **Exception:** if every line is a company-owned product (no owning client), no document is required, because a product with no client cannot go into an exit notice or a sales order; as soon as one line belongs to a client, the requirement applies.Dispatching from the sales order or the exit notice (and the master picking of those documents) stays the same.

## 10. Data source

The **Sales orders** source (`SALES_ORDER`) of Views, Indicators and Charts adds the fields `DispatchZoneId`, `DispatchZoneCode` (Dispatch zone), `ZoneGroupId`, `ZoneGroupCode` (Zone level), `DispatchDate` (Dispatch day), `DispatchDay` (Ships: `TODAY` / `LATER`, open orders only) and `AfterCutoff` (After cutoff).

## 11. Error messages

| Message | HTTP | Where | What to do |
|---|---|---|---|
| «The dispatch mode must be BATCH (in batches) or ORDER (by order).» | 400 | `PUT /tenant/settings`, `errors.salesDispatchMode` | Send `BATCH` or `ORDER` |
| «The cutoff time must use the HH:mm format (from 00:00 to 23:59).» | 400 | Zone levels, `errors.cutoffTime` | Type the time as 11:00 (without seconds); to remove it use `clearCutoff` |
| «The dispatch zone «{code}» does not exist or is inactive.» | 400 | Client profile, `errors.forcedDispatchZoneCode` | Check the code in Dispatch zones or reactivate the zone |
| «The company requires dispatching against a sales order. Dispatch from the order; you cannot pick without a document. Company-owned products (with no client) do not need a document.» | 409 | Pick / pick and pack | Dispatch from the sales order |
| «The company requires dispatching against an exit notice. Dispatch from the notice; you cannot pick without a document. Company-owned products (with no client) do not need a document.» | 409 | Pick / pick and pack | Dispatch from the exit notice |
| «The company requires dispatching against a document (exit notice or sales order). Dispatch from it; you cannot pick without a document. Company-owned products (with no client) do not need a document.» | 409 | Pick / pick and pack | Create the document and dispatch from it |

## 12. Frequent cases

- **I requested at exactly 11:00 and it ships today.** Correct: the cutoff is inclusive up to 11:00:00. At 11:00:01 it already ships the next work day.
- **A Metro order requested on Saturday says it ships on Saturday.** Metro has no cutoff: it ships on the request day. On Monday it shows up in “Ships today” with the rest.
- **I changed the cutoff time and yesterday's orders did not change day.** The day is set when requesting; the new cutoff applies to what is requested afterwards.
- **The order has no zone.** It is a pickup, it has no consignee, or its postal code and town are not covered by any zone (or two cover them). Add the postal code or town to the right zone and use “Assign zone”.
- **I set a forced zone on the client and its old orders still have the other zone.** Requested orders keep their zone: use “Assign zone” with “all” to recalculate them (the day does not change).
- **I can no longer pick without a document.** The company has the document requirement turned on: dispatch from the sales order or the exit notice, or ask for it to be set to Free.

## 13. What it does not do (yet)

- There is no manual “move to another day” nor a permission to do it.
- The dispatch board, the dispatch document and the warehouse notice belong to Batch 264; the scanner in by-order mode, to Batch 265.
- In by-order mode, dispatching does not create a delivery or a transport order (a decision to confirm with Luis).

## 14. On screen (web)

Batch 263 (web, 2026-12-09). Everything in this chapter is seen and changed on the web; the texts are in Spanish and English and in light and dark theme, and every screen fits at 360 px without sideways scrolling.

### 14.1 Dispatch mode (Settings → Operations)

In **System → Company settings → Operations**, with the sales orders module, the **“Dispatch mode”** panel has the **In batches** / **By order** selector with the explanation of each one below it, and **Save changes** / **Discard changes** (permission `admin.tenant`; without it the selector shows disabled and there are no buttons). Saving shows “Dispatch mode saved.”; the server's 400 (section 11) shows under the selector, as is.

![Settings → Operations: “Dispatch mode” panel with “By order” chosen and its explanation](frontend/img/l263-web-modo.png)

![The same panel in dark theme](frontend/img/l263-web-modo-oscuro.png)

### 14.2 Level cutoff time (Fleet → Dispatch zones → Zone levels)

- The levels table has the **Cutoff** column: the time in the company's format (for example “11:00 AM”) or **“No cutoff”**.
- In **Edit** (or **New level**) there is **“Cutoff time”**: the **“No cutoff”** switch and, when it is turned off, the **“Cutoff time (HH:mm)”** field (the browser's time picker). Checking “No cutoff” on a level that had a time removes it (`clearCutoff`); if the time did not change, it is not sent.
- With “No cutoff” off and no time, the window says **“Enter the cutoff time (HH:mm) or check “No cutoff”.”** and does not save (a screen message, not a server one). A badly written time is rejected with the server message from section 11, under the field.

![Edit level: “No cutoff” off and the cutoff time typed](frontend/img/l263-web-corte.png)

![Zone levels with the “Cutoff” column: Island with its time and Metro “No cutoff”](frontend/img/l263-web-niveles.png)

### 14.3 Recalculate zones

The “Zone levels” panel button is now called **“Recalculate zones”** (permission `fleet.manage`). It opens a window that explains what it does (active shipments and requested or partially dispatched sales orders; **the dispatch day does not change**) with the **“Also recalculate the ones that already have a zone (all)”** switch (`all=true`). When it finishes, the result of both parts stays under the panel's help: “Shipments checked: 5; with zone: 3; without zone: 2. Sales orders checked: 4; with zone: 4; without zone: 0.”. The “Assign zone to shipments” button of the “Shipments without a zone” panel shows the same result.

![Recalculate zones: the explanation and the “all” switch](frontend/img/l263-web-recalcular.png)

![The result with the shipments part and the sales orders part](frontend/img/l263-web-recalcular-resultado.png)

### 14.4 Forced dispatch zone (client record)

In the client record, **Tax profile → Sales** panel (with the sales orders module), the **“Forced dispatch zone”** field: a selector with the active zones (“Z-SUR · Sur”) and the **“No forced zone (the consignee's)”** option to remove it. Whoever lacks `fleet.view` types the zone code. It is saved with the panel's **Save** (permission `clients.update`). If the saved zone was deactivated, it shows marked “(inactive)” with the notice “The forced zone “…” is inactive: it is not used and their orders take the consignee's zone. Pick another one or reactivate the zone.”. The server's 400 shows under the field, as is.

![Client profile with “Forced dispatch zone” chosen](frontend/img/l263-web-zona-forzada.png)

### 14.5 Sales order list: “Zone and day” and filters

- **“Zone and day”** column: a chip with the zone and the level (“Z-SUR · ISLA”), **“Ships today”** (green) or **“Ships Thu, Dec 10”** (blue) and, if the order missed the cutoff or was requested on a non-working day, **“Came in after the cutoff”** (amber). An order from a day that already passed and not dispatched says “Ships today” (the chip's help says which day it was due). A draft without a zone, or a dispatched or cancelled one without a zone, only shows “—”. The column sorts by dispatch day and then by zone, and it goes into Export.
- **“Zone level”** and **“Dispatch zone”** filters (the latter with the **“No zone”** option), multi-value; they are the “where it goes” filter of section 7 (level **or** zone **or** no zone) and combine with the others. They need the `fleet.view` permission (without it they do not appear; the column does). Sorting or exporting reads everything filtered.

![Sales orders filtered by the Island level, a Metro zone and “No zone”](frontend/img/l263-web-lista.png)

![The list in dark theme](frontend/img/l263-web-lista-oscuro.png)

### 14.6 Sales order record

In the record (requested, dispatched or cancelled order) the **“Dispatch”** fact shows the zone with its name (or “No zone”), the level with its cutoff time (“ISLA · cutoff 11:00 AM” or “METRO · no cutoff”), **“Forced by the client”** if the zone came from the forced zone, and the day chips; **“Dispatch day”** gives the full date (“Thursday, December 10”).

![Record of an Island order that came in after the cutoff](frontend/img/l263-web-ficha.png)

![Record of an order with the zone forced by the client: ships today](frontend/img/l263-web-ficha-forzada.png)

### 14.7 Free picking with the document requirement

In **Warehouse → Pick & pack**, with “Dispatch requires a document” other than Free, the picking form warns at the top with **the same 409 message** from section 9 and a link (**“Go to Sales orders”** or “Go to Exit notices”), and the **“Pick (take out of inventory)”** button stays off. If the settings on screen were stale and the server answers 409, its message shows as is at the top of the form.

![Picking with the “Sales order” requirement: the notice and the button off](frontend/img/l263-web-recolectar-bloqueado.png)

### 14.8 On the phone (360 px)

Tables turn into cards (the sales orders one with “Zone and day” as one more fact; the chips wrap without spilling over), filters go one under the other and windows use the full width. Captures of the mobile run: `l263-web-movil-*.png` in `docs/manual/en/frontend/img/`.

![Card of an Island order on the phone: zone and level, “Ships Thu, Dec 10” and “Came in after the cutoff”](frontend/img/l263-web-movil-lista.png)

