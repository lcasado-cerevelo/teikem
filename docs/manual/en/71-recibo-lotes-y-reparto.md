# 71 — Receiving: lots with a mandatory expiration date and a receipt split across several bins and lots

<!-- kemi:staff -->

Batch 262 (2026-12-09). Two changes in warehouse receiving (chapter [06](06-inventario-y-almacen.md), receiving, and [09](09-app-almacen.md), warehouse app):

1. A **lot-tracked** product is **no longer received** without its **lot number** or without its **expiration date**: the server blocks it (it is not a warning).
2. On a receipt against a **purchase order** or an **arrival notice**, the same product can be received into **several bins** and **several lots**: the document line is split into several “sibling” lines and the expected quantity is shared among them, so the receipt and the purchase order count the **total** and do not show a false variance.

## 1. What it is and who it is for

- **The receiver** (web and warehouse app): captures the lot with its expiration date and, if the goods arrive in two lots or are stored in two bins, **splits** the line.
- **The 3PL client** (portal) and whoever creates an **arrival notice**: the lot is still optional on the notice, but if it is given, its expiration date must be given too.
- **Purchasing**: a purchase order of 100 received as 60 of lot A and 40 of lot B ends up **Received** with no variance.
- **Support**: sections 7 and 8 say which message appears and what to do.

Everything belongs to the **Warehouse, lots and serials** module (`WMS_LOTSERIAL`); receiving against a purchase order also needs the **Purchasing** module (`PURCHASING`) and the `purchasing.receive` permission, as always.

## 2. Permissions and module

| What | Permission | Module |
|---|---|---|
| Capture lot and expiration date on a line, add, remove and split lines, confirm | `warehouse.receive` | `WMS_LOTSERIAL` |
| See the receipt with its sibling lines | `inventory.view` | `WMS_LOTSERIAL` |
| Receive against a purchase order | `warehouse.receive` + `purchasing.receive` | `WMS_LOTSERIAL` + `PURCHASING` |
| Create or edit an arrival notice | the usual ones (chapter 06) | `WMS_LOTSERIAL` |

There are **no new permissions** in this batch. Without the permission, the API answers 403 «You do not have permission for this action.» even if the button is not shown.

## 3. Mandatory lot and expiration date

### 3.1 When it is required

| Moment | What is checked | If it is missing |
|---|---|---|
| When **capturing** a lot on a line (creating the receipt, adding a line, editing the line, a part of a split, a part from the device) | That the lot has an expiration date: the one typed or the one the saved lot already had | 400 «Product {sku} is lot-tracked: specify the lot's expiration date.» on the lot's key (`lot`, `line.lot`, `lines[i].lot` or `parts[i].lot`) |
| When **confirming** the receipt or a **batch** | Every line of a lot-tracked product that receives something new: that it has a lot and that its lot has an expiration date | Without a lot: 400 «Product {sku} is lot-tracked: specify the lot.»; with a lot without a date: 400 «Lot {lot} of {sku} has no expiration date; enter it to be able to receive it.» (key `lines[i]`) |
| When creating or editing an **arrival notice** | If the line carries a lot, that it carries an expiration date | 400 «Enter the lot's expiration date.» (key `lines[i].expiryDate`) |

- A line of a lot-tracked product can be **saved without a lot** while the receipt is open (for example, to keep counting); what cannot be done is **confirming** it that way if it received something.
- A line at **0** moves no inventory: it asks for neither lot nor expiration date.
- **Serial**-tracked products do not change: their lot is still optional and, if they carry one, so is the expiration date.
- What was already posted in previous **batches** is not checked again: when closing a receipt with batches only the lines with new units are checked.

### 3.2 Returns

On a **return** receipt (`RETURN` type, including the sales returns of chapter 20) the expiration date is **only required if the lot is new**. A lot that already existed without a date (from before this batch) is accepted as is: goods that come back do not always show the date.

### 3.3 An old lot without a date gets completed

If the lot already exists and **has no expiration date** (for example, it came in before this change or through an adjustment), when it is received again the date is typed and the lot **is completed** with it. The change stays in the product's audit log.

- If the lot **already has** an expiration date, there is no need to type it again: the number is enough.
- If a date **different** from the one it already has is typed, it is still the usual 409: «Lot {lot} already exists with different dates; correct the dates or use another lot number.». The manufacturing date is not completed.
- A receipt with **batches** whose line has a lot without a date: the **same** lot can be sent again with its date (it does not count as changing the lot); changing it for another one is still 409 «The line already has units confirmed in batches: its product or lot cannot be changed, and it cannot be removed from the receipt.».

### 3.4 Expiration date close by: warning only

An expiration date **already past** or **30 days or fewer** away does not block: the screen warns next to the date so the receiver checks it (it may be a typing error or goods that need to be set aside).

## 4. The split receipt: several bins and several lots

### 4.1 Sibling lines

Each document line (purchase order or arrival notice) can be received into **several receipt lines**: the **siblings**. They share the same document line (`asnLineId`) and each one carries its quantity, its lot, its target bin and its receiving bin.

- The **expected** quantity of the document line is **shared** among its siblings: first what each one already posted in batches is covered, then each one is filled up to what it received, in order, and whatever is left (the shortage) goes to the **last** one. The sum is always what the document expects.
- That is why 100 expected received as 60 + 40 end up **with no variance** (60 expected and 60 received; 40 and 40), the receipt becomes **Received** and the purchase order receives **100** on its line.
- If more arrives, the variance shows on the sibling that received more and the receipt ends **Received with variance**, as always. If less arrives, the shortage shows on the last one.
- In the detail, each line carries `documentExpectedQty` (what the document line expects) and `splitCount` (how many siblings it has). The web groups them under the document line.

### 4.2 How siblings are born

| How | What happens |
|---|---|
| **Splitting** a line (section 4.3) | Part 0 stays on the line; the others are born as siblings |
| Capturing from the device the same document product with **another lot** or **another target bin** | A sibling is born (before: 400 «{sku} was already captured with destination…» or an extra line that did not count against the order) |
| **Adding a line** with a product that is already on the document | It goes in as a sibling of its document line (it counts against the purchase order) |
| Adding a product that is **not** on the document | **Extra** line, as always (it does not count against the purchase order; it goes in as an inbound adjustment) |

If the product appears on **several** document lines, the sibling joins the one with **the most pending**.

### 4.3 Splitting a line

`POST /api/v1/receipts/{publicId}/lines/{lineId}/split` (`warehouse.receive` permission) with `{ "parts": [ … ], "rowVersion": "…" }`. Each part:

| Field | Rule |
|---|---|
| `receivedQty` | Required, 0 or more, up to 3 decimals |
| `lot` | `{ number, manufactureDate?, expiryDate }`; on lot-tracked products the expiration date is required (section 3). Without `lot`, the part takes the line's lot |
| `targetBinId` or `targetBinCode` | Target bin (a storage bin of the warehouse, active). Without it, the part takes the line's |
| `stagingBinId` | Receiving bin. Without it, the line's |

- From **2 to 20** parts. Part 0 rewrites the line; the others are born as siblings (on a receipt with a document, of the same document line; on a blind or return receipt, as new lines and the expected quantity typed by hand is shared among them).
- It works on **every open receipt**: with or without a document, with putaway or direct to bin.
- Each part is validated like a new line (same messages, with the key `parts[i].…`).
- All or nothing: if a part has an error, nothing changes.
- **Not split**: a **serial**-tracked product (its serial numbers are captured on a single line), a line with **cross-dock** assigned, a line of a **confirmed** receipt.
- With **batches**: what was already posted stays on the line; part 0 must keep the line's lot and not go below what was posted.
- The line's declared damage stays on part 0.

### 4.4 Removing a sibling

`DELETE /api/v1/receipts/{publicId}/lines/{lineId}` removes a sibling while **another** one of the same document line remains; the expected quantity is shared again among the remaining ones. The **only** line of a document line still cannot be removed: 409 «Arrival notice lines are not deleted; capture 0 as received.».

### 4.5 In the warehouse app

- When scanning a lot-tracked product, the app asks for the **lot and its expiration date** (both required: without them “Add”/“Next” stays off and it says what is missing); if the notice line already carries a lot and an expiration date, it proposes them (those of the first line of that product with something pending). Expired or 30 days or less away: only an orange warning.
- The same document product can be left in **two bins** or in **two lots**: “Can't send it like this” no longer appears; the server creates the siblings when receiving. The split per bin of the direct receipt also works against the document; two lots are captured separately (scanning the product again). Details in [chapter 09](09-app-almacen.md).
- The old warehouse app **is updated together with the server** (see `docs/lote262-decisiones.md`): an app that sends a lot without an expiration date would get the 400 in the queue.
- Batch 269: the split receipt carries **a single receipt date** (the header's): parts and siblings have no date of their own, and with batches the date is fixed from the first one. See chapter [76](76-fecha-del-documento.md).

## 5. Statuses and transitions

There are no new statuses. The receipt is still **Expected → Receiving ↔ With variance → Received / Received with variance → Put away** (chapter 06), always through the same status engine. Splitting, adding or removing siblings recalculates whether there is an overage (With variance) with the expected quantity already shared.

| From | To | Who | Effect of Batch 262 |
|---|---|---|---|
| Receiving | With variance | The system, when saving lines | Only if the **sum** of the siblings exceeds what the document expects |
| Receiving | Received | Whoever confirms (`warehouse.receive`) | Blocked if a lot-tracked line has no lot or its lot has no expiration date (400) |
| With variance | Received with variance | Whoever confirms | Same: the expiration date is required before posting |

## 6. Rotation and outbound (unchanged)

Picking, reservation and outbound already follow **FEFO** (what expires first goes out first) or **FIFO** depending on the company and the product (chapter 06 §2.2), and packing and dispatch keep the lot. With the mandatory expiration date, FEFO no longer has “undated” lots at the end of the queue.

## 7. Error messages

| Case | Exact message | HTTP |
|---|---|---|
| Lot captured without an expiration date on a lot-tracked product (or an existing lot without a date and without typing it) | `Product {sku} is lot-tracked: specify the lot's expiration date.` | 400 |
| Confirming (or confirming a batch) a lot-tracked line whose lot has no expiration date | `Lot {lot} of {sku} has no expiration date; enter it to be able to receive it.` | 400 |
| Confirming a lot-tracked line that received something without a lot | `Product {sku} is lot-tracked: specify the lot.` | 400 |
| Arrival notice: line with a lot and no expiration date (`lines[i].expiryDate`) | `Enter the lot's expiration date.` | 400 |
| Existing lot with another expiration or manufacturing date | `Lot {lot} already exists with different dates; correct the dates or use another lot number.` | 409 |
| Splitting with fewer than two parts (`parts`) | `Enter at least two parts to split the line.` | 400 |
| Splitting into more than 20 parts (`parts`) | `A line can be split into at most 20 parts.` | 400 |
| Splitting a serial-tracked product (`parts`) | `Product {sku} is serial-tracked: its serial numbers are captured on a single line.` | 400 |
| Part without a quantity (`parts[i].receivedQty`) | `Specify the quantity received.` | 400 |
| The split would leave the receipt with more than 200 lines (`parts`) | `The receipt can have at most 200 lines.` | 400 |
| Splitting a line with cross-dock assigned | `The line has cross-dock assignments; cancel them before deleting it.` | 409 |
| Splitting a line with batches changing its lot or going below what was posted | `The line already has units confirmed in batches: its product or lot cannot be changed, and it cannot be removed from the receipt.` | 409 |
| Splitting with a `rowVersion` that is no longer the receipt's | `The record was modified by another user; reload and try again.` | 409 |
| Splitting, adding or removing on a confirmed receipt | `Receipt {n} has already been confirmed; it cannot be modified.` | 422 |
| Removing the only line of a document line | `Arrival notice lines are not deleted; capture 0 as received.` | 409 |

## 8. Frequent cases and for support

- **“100 of the order arrived in two lots”**: capture the line with the first lot and the quantity that came from it; with **Split** add the second part with the other lot (and its expiration date). Confirm: it ends Received and the purchase order receives 100.
- **“It does not all fit in one bin”**: split the line into two parts, each with its target bin (direct to bin), or leave them with their target for the putaway.
- **“It says the lot has no date and the lot already exists”**: it is an old lot without an expiration date. Type the date from the package: the lot is completed and can be confirmed.
- **“I typed another date and it says it already exists with different dates”**: that lot already has an expiration date and it is different; check the label (maybe it is another lot) or use another number.
- **“I added a line of the same product and now it is part of the order line”**: that is correct since Batch 262; if it was a mistake, remove it (the sibling can be removed).
- **Before deploying in a company with data** (Depot): run the diagnostic query in `docs/lote262-decisiones.md` to see lots without an expiration date that have stock, open receipts that can no longer be confirmed without a date and notices with a lot without an expiration date.

## 9. What it does NOT do

- It does not require a lot on **adjustments** nor in the Kardex (the inventory ledger still does not require a lot; a batch decision).
- It does not split **serial**-tracked products.
- It does not make the lot mandatory on the **arrival notice**: it only requires the expiration date when the notice carries a lot.

## 10. On screen (web)

**Warehouse → Receiving** screen, receipt record on the right (permission `warehouse.receive`, module `WMS_LOTSERIAL`).

### 10.1 Lot and expiration date in the grid

- When a **lot-tracked** product is picked on a new line, the lot and the expiration date are asked right there: both carry an asterisk (`Lot *`, `Expiration *`). Without the expiration date the line is not saved and the server's exact message appears below: “Product {sku} is lot-tracked: specify the lot's expiration date.”, with the date marked in red (`aria-invalid`). On a **return** receipt the screen does not require it (the server asks for it only if the lot is new).
- In **Lot and serials** (tag icon of the row) the expiration date also carries an asterisk and the same message.
- Each saved line shows its lot and expiration date under the product (“Lot A-1 · expires 12/29/2026”) and, on a receipt with putaway, its target bin (“Target P-01”).
- Expired or **30 days or less** away: an amber warning (“This lot expires in 20 days.”) or a red one (“This lot expired 3 days ago: check the date or set the goods aside.”). It only warns: it does not prevent saving or confirming.
- A lot-tracked line that received something **without a lot** or with a lot **without an expiration date** says “The lot is missing: enter it with “Lot and serials”.” (or “The lot's expiration date is missing…”) and **Confirm receipt** (and **Confirm batch**) stay off with the reason “The lot or its expiration date is missing on {n} lot-tracked line(s).”.

![Receipt against a purchase order: the lot-tracked line received 60 without a lot; “The lot is missing” on the row and Confirm off with its reason](frontend/img/l262-web-falta-lote.png)

### 10.2 Splitting a line

The **Split across bins or lots** icon (grid) appears on every saved line of an **open** receipt, with or without a purchase order or notice, direct to bin or with putaway. It does not appear on serial-tracked products nor on lines with cross-dock. With something typed and not saved on the row, the icon stays off until it is saved.

- The “Split {sku}” window brings two parts: **part 1** with what the line received (“stays on this line”) and **part 2** with what is missing for the expected quantity; both with the line's lot, expiration date and bin, so only what is needed is changed.
- Each part: **Quantity \***, **Target bin** (empty = the line's) and, for lot-tracked products, **Lot \*** and **Expiry \*** (with the expired or 30-day warning). **Add part** adds another one (up to 20, and without going over 200 lines on the receipt); the ✕ of a part removes it (minimum two).
- Below, “Sum of the parts: {total} · line expected: {n}”.
- **Split** sends everything at once (`POST …/split`): either everything is saved or nothing is. A part's errors appear under its field (`parts[i].…`, the server's exact message); the rest (409 “The record was modified by another user…”, batches, cross-dock, 422 confirmed receipt) appear at the top of the window.
- If the line already has units confirmed in **batches**, part 1 keeps its lot (it cannot be changed) and cannot go below what was already confirmed: “Part 1 cannot go below what was already confirmed in batches ({n}).”.

![Split: part 1 with 60 of lot A (expires in 20 days: warning) and part 2 with 40 of lot B without an expiration date: the server's exact message under the date](frontend/img/l262-web-reparto-sin-vencimiento.png)

![Split with both parts complete: the sum is 100, equal to the line's expected quantity](frontend/img/l262-web-reparto.png)

### 10.3 Sibling lines grouped

Receipt lines that share the same document line go together: first a **main row** (SKU, product, “Document line in {n} parts”, the **document's expected quantity**, the sum received and its variance) and below each sibling as **“↳ part n”** with its share of the expected quantity, its lot, its expiration date and its bin. Sorting by a column moves the whole group (the parts stay under their main row).

- The **✕** (Remove this part) of a sibling removes it after confirming “Remove the part”; the expected quantity is split again among the remaining ones. The only line of a document line has no ✕ (capture 0).
- At 360 px each line is a card and the parts are indented under the main card; nothing causes horizontal scrolling.

![Grouped siblings: main row with 100 from the document and “↳ part 1” (lot A, P-01, 20-day warning) and “↳ part 2” (lot B, P-02)](frontend/img/l262-web-hermanas.png)

![The same record at 360 px in dark theme: main card and the indented parts](frontend/img/l262-web-hermanas-movil.png)

### 10.4 Arrival notice

In **New arrival notice** (and when editing an expected one), a line of a lot-tracked product with a lot number asks for the expiration date (`Expiration *`); without it, “Enter the lot's expiration date.” under the date. The lot remains optional.

### 10.5 Entry by receiving pack (Batch 274, 2026-12-30)

If the product has a **receiving pack** (Edit product → **Packaging** block; [06 — Product packaging](06-inventario-y-almacen.md#product-packaging-2026-10-09)), under **Received** on the line the **By pack** button and the equivalent (“= 3 × Pallet of 480”) are shown. The button opens **“Quantity by pack: Pallet of 480”**: enter **How many packs** and, if any, the **Loose units**, and **Use the total (1440)** puts 1440 in *Received*. **Units come in**: the receipt, the inventory and the movement ledger do not change. In **Split**, each part has the same button under its *Quantity*.

A product without a receiving pack is entered in units, even if it has a storage or dispatch pack. Since Batch 276 each receipt line carries its receiving pack: **`inventory.view` is not needed** to see **By pack** and the equivalent. Only a line that was just chosen and is not saved yet reads the pack from the product with that permission; without it, units are entered as always. There are no new error messages from the server; in the window, something that is not a number gives `Enter whole numbers in packs, rows, columns and depth (depth 1 or more) and a number in loose units.`

![Receipt: “By pack” and “= 3 × Pallet of 480” under Received](frontend/img/empaques-almacen-e21-recibo-equivalente.png)

![The “Quantity by pack: Pallet of 480” window: 3 pallets are 1440 units](frontend/img/empaques-almacen-e21-recibo-por-tarima.png)
