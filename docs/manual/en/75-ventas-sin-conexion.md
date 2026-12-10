# 75 — Offline sales: the seller's download and order upload (server and app)

<!-- kemi:staff -->

Batch 266 (2026-12-09). First part of the **offline sales order** (Batches 266 to 268, design in `docs/lote266-267-268-diseno.md`). This chapter covers the **server**: what the seller's app downloads to take orders without signal and how the server receives those orders when the signal comes back. The **seller's app** with the download and the order taken offline (Batch 267) is in [section 10](#10-the-sellers-app-download-and-offline-order-batch-267); “Pending to send”, “Sync” and resolving reasons arrive with Batch 268.

1. The server **is still the only one that decides**: prices, inventory, credit, overdue, payment method and signature. The phone downloads **results already calculated** (each client's price included) and never recalculates rules.
2. Each phone order carries its **key** (a UUID created on the phone) and its **revision** (it goes up with every edit). Repeating the upload **never duplicates** the order.
3. Two upload modes: **CHECK** (uploads the order as a **draft** and returns the problems; it does not reserve, does not request, does not send email) and **SUBMIT** (with the Batch 261 confirmation: it **requests** the order, which reserves and sends the email as always).

Sales orders in general are in chapter [18](18-ordenes-de-venta.md), the app's guided order in [48](48-pedido-guiado.md), the submit confirmation in Batch 261 and the overdue rules in chapters [69](69-cuentas-por-cobrar-y-morosidad.md) and [70](70-autorizacion-de-ventas-a-clientes-con-vencido.md).

## 1. What it is and who it is for

- **The seller on the road**: with the day's download takes complete orders even without signal; when the signal comes back the app sends them.
- **The sales office**: sees the orders uploaded as drafts (CHECK mode) before the seller confirms them, and the requested orders as always.
- **Support**: sections 8 and 9 say which message appears, with which HTTP code, and what to do.

## 2. Permissions, module and company setting

| What | Permission | Module |
|---|---|---|
| Download and send offline orders (`/api/v1/sync/sales/*`) | `sales.create` **and** `sales.offline` (both) | `SALES_ORDERS` |
| Type a different price on a line | `sales.price` | `SALES_ORDERS` |
| Choose a payment method more flexible than the client's | `sales.payment.loosen` | `SALES_ORDERS` |
| Authorize exceeded credit or overdue when sending | `orders.credit_override` / `orders.overdue_override` | `SALES_ORDERS` |
| Change how many hours the download is valid (Settings → Operation → Sales) | `admin.tenant` | (System) |

- The new permission **`sales.offline`** (“Take orders offline”) comes in the templates **Sales**, **Sales office**, **Sales supervisor** and **Tenant admin**. When the database was updated it was added, only once, to each company's roles with those names and to **every active role that already had `sales.create`** (nothing was ever removed).
- **Hours the download is valid** (`salesOfflineMaxAgeHours` in `PUT /api/v1/tenant/settings`): from 1 to 720, **72** by default. After that time the app does not take new orders until it syncs; it warns from **12 hours**. The server re-evaluates everything anyway when it receives the order.

## 3. The download (complete, by generation)

The app downloads everything every time (not “only what changed”): the portfolio, the prices and the credit change without a log (new orders, imported collections). It downloads into a **new generation** and only when it is complete does it replace the previous one, so a half-done download never leaves the phone without data.

| Endpoint | What it brings |
|---|---|
| `GET /api/v1/sync/sales/meta` | Server time and generation time (`generatedAtUtc`), hours the download is valid (`maxAgeHours`) and when to warn (`warnAgeHours`), whether there are photos, the company's submit confirmation (`submitMode`, `submitWindowMinutes`), payment methods and terms with their label, warehouses (the main one marked), shared consignees, useful permissions, how the portfolio was built (`portfolioMode`) and counts for the progress bar |
| `GET /api/v1/sync/sales/clients` | The portfolio: code, name, status (`ACTIVE`, `PROSPECT`, `SUSPENDED`), payment term, whether it requires a signature, sales tax exemption (`NONE`, `ALL`, `PARTIAL`), chain, physical address, own consignees, **credit** (limit, in progress, available), **overdue** (decision, amount, days, old snapshot, cutoff date, current payment promise) and the Batch 260 **payment methods** |
| `GET /api/v1/sync/sales/products` | The sellable products (the same as the order catalog) with the **general price** already resolved, the offer that presents them, the photo and the sales tax rate |
| `GET /api/v1/sync/sales/prices` | Only each client's price **exceptions** against the general one (client's list, its chain's list, offer only for it, offer kits only it buys or that are not sold to it) |
| `GET /api/v1/sync/sales/stock` | What is available to sell per product and warehouse: the same as `GET /api/v1/sales-orders/stock` |

- **Pages**: `clients`, `products` and `prices` come in pages of up to **500** (`take`); the response brings `nextCursor` and the next page is requested with `cursor` equal to that value (without interpreting it) until it comes empty.
- **The portfolio** (decision D9): the active clients of the routes where the seller is the **current primary or support** (the client's route or, if it has none, its sales rep's route) plus those that have the seller as **preferred seller** (`portfolioMode = ROUTE`). If there are none, all active clients up to **3,000** (`portfolioMode = ALL`; `counts.clientsCapped` says whether there were more).
- **A client's price** = its row in `prices` or, if it has none, the general price from `products`. A product with `soldToAll = false` is only sold to whoever has its row with `available = true`; a row with `available = false` says that product is not sold to that client. It is exactly what the online order catalog would give (a test compares it client by client).
- Fields without a value (for example, the credit limit of a client without a limit) **do not come** in the response.

## 4. Sending orders

`POST /api/v1/sync/sales/orders` with:

```json
{
  "mode": "CHECK",
  "auth": { "authMethod": "PASSWORD", "password": "…", "mfaCode": "123456" },
  "orders": [
    {
      "clientOrderKey": "7b0c…", "revision": 1, "capturedAtUtc": "2026-12-09T14:05:00Z", "catalogGeneratedAtUtc": "2026-12-09T11:00:00Z",
      "clientPublicId": "…", "warehousePublicId": "…", "deliveryMode": "DELIVERY", "consigneePublicId": "…",
      "paymentMethod": "CREDIT", "paymentTerm": "NET30", "authorizedByName": "María", "signaturePngBase64": "iVBOR…",
      "lines": [ { "productPublicId": "…", "quantity": 2, "expectedUnitPrice": 7.00 } ],
      "allowBackorder": false, "overrideCredit": false, "overrideOverdue": false, "acceptNewPrices": false,
      "requestAuthorization": { "note": "Long-time client" }, "discard": false, "localConfirmation": "BIOMETRIC"
    }
  ]
}
```

- From **1 to 20** orders per upload; they are processed in the order they were taken, **each on its own** (the error of one does not stop the others).
- `auth` only with **SUBMIT**, **only once** for all the orders of the upload, with the Batch 261 rules (password and MFA code, password only from the trusted network, or `SESSION` in WINDOW mode). The password is never stored on the phone.
- `expectedUnitPrice` = the price the phone showed; it is used to warn if it changed (section 6). `unitPrice` only with `sales.price`.
- `serverUpdatedAtUtc` = the order time the phone last saw (each result returns it); it is used to know whether the office changed it.
- `localConfirmation` = what the phone asked for when saving the order (`BIOMETRIC` or `NONE`); it stays in the security log.
- The phone **does not send** `Idempotency-Key` to this endpoint: idempotency is per order (key and revision).
- The response is **200** with `serverTimeUtc` and one result per order, in the order they arrived: `clientOrderKey`, `revision`, `outcome`, `order` (number, status, total, backorder, awaiting client approval, awaiting authorization, overdue, `updatedAtUtc`) and `problems` (code, message, field, line, product, ordered and available, old and new price, actions).

## 5. What happens with each order

| Situation | What the server does | `outcome` |
|---|---|---|
| New key | Creates the draft with the usual rules (server price, Batch 260 payment method, shipping, zone) and the signature | depends on the mode |
| Same key and **same revision** | It is a repeat: it does not apply the content again; in SUBMIT it tries to request if it is still a draft | depends on the mode |
| **Lower** revision | It is an old upload: it touches nothing and returns how the order is | `CHECKED` |
| **Higher** revision with the order in draft | Replaces the draft with the new one | depends on the mode |
| The office changed the draft after what the phone saw | Does not overwrite it (decision D12) | `NEEDS_ATTENTION` (`edited_elsewhere`) |
| The order is already requested | Returns the same order with its number; it does not touch or duplicate it; the email was sent only once | `ACCEPTED` |
| The order awaits authorization for overdue invoices | Does not edit it | `AWAITING_AUTHORIZATION` (or `order_locked` with a higher revision) |
| The order was cancelled at the office | It is no longer sent | `CANCELLED` |
| `discard = true` | Cancels the own draft (“Discarded by the seller from the app”); one already requested, no | `DISCARDED` |
| The key belongs to another person | Touches nothing | `NEEDS_ATTENTION` (`key_conflict`) |

**CHECK**: after creating or updating the draft, it checks what would happen when requesting today (shortage, credit, overdue) **without reserving or sending email**. No problems = `CHECKED`; with any that stops it = `NEEDS_ATTENTION`.

**SUBMIT**: requests the order like “Send order” (reserves and leaves the requested-order notice, which sends the email only once). It ends `ACCEPTED`, stores the confirmation method on the order and writes the REAUTH `sales_submit` security event with `offline = true`, the date it was taken, the key and the phone's confirmation. With **“Request authorization when syncing”** (`requestAuthorization`) and the client blocked for overdue invoices, it creates the Batch 258 request and ends `AWAITING_AUTHORIZATION`: the order email is sent when it is authorized.

Two simultaneous uploads with the same key create **a single** order (the database's unique index stops the second one, which returns the same order).

## 6. Per-order reasons and actions

| Code | Message | Actions the app offers |
|---|---|---|
| `insufficient_stock` | «There is not enough inventory of {sku}: ordered {n}, available {m}, short {f}.» (the usual one, per line, with `ordered` and `available`) | Change quantity · Remove product · Leave on backorder · Retry |
| `credit_exceeded` | «The client exceeds its credit limit: limit …, outstanding …, this order ….» | Change quantities · Authorize credit · Retry |
| `overdue_blocked` | The Batch 257 overdue invoices notice | Request authorization · Authorize and request · Retry |
| `price_changed` | «The price of {n} product(s) changed since the download: the total goes from {before} to {now}.» | Accept new prices · Edit · Discard |
| `price_lowered` (informative) | «The price of {n} product(s) went down since the download: the new price was used and the total goes from {before} to {now}.» | — |
| `product_unavailable` | «Product {sku} is no longer sold (deactivated or no longer on offer).» | Remove product |
| `client_inactive` / `client_suspended` | «The client is inactive; you cannot sell to it.» / «The client is suspended: an order cannot be requested for it.» | Discard |
| `payment_not_allowed` | The Batch 260 explanation (payment method more flexible than the client's) | Change payment method |
| `signature_required` | «This client requires the name and signature of the person authorizing the order.» | Sign |
| `order_locked` | «The order is awaiting authorization for overdue invoices: withdraw the request to edit or request it.» | View in “My orders” |
| `edited_elsewhere` | «Order {number} was modified at the office; review it before sending.» | Bring the server version · Discard |
| `order_cancelled` | «Order {number} was cancelled at the office; this order can no longer be sent.» | Discard |
| `key_conflict` | «That order belongs to another user.» | Discard |
| `overdue_warning` (informative) | The overdue notice (“Warn only” mode or already resolved by the order) | — |
| `validation` / `not_found` / `forbidden` / `conflict` | The server's exact message | Edit · Retry |

**Prices (decision D5)**: if any price **went up** since the download, the order needs attention until the seller accepts the new prices (`acceptNewPrices`), because the client signed a different total. If it **went down**, the new price is used and a notice is given.

## 7. Upload validation

Before touching any order, the whole upload is rejected with **400** if:

- `mode` is neither `CHECK` nor `SUBMIT`: «The mode must be CHECK or SUBMIT.»
- it does not bring from 1 to 20 orders: «Send between 1 and 20 orders per sync.»
- an order has no key or repeats it in the same upload: «Each order needs its key and it cannot be repeated in the same upload.» (field `orders[i].clientOrderKey`)
- the revision is lower than 1: «The order revision must be 1 or greater.»
- the date it was taken is in the future (more than 10 minutes): «The date the order was taken cannot be in the future.»
- `localConfirmation` is neither `BIOMETRIC` nor `NONE`: «The confirmation on the phone must be BIOMETRIC or NONE.»

With **SUBMIT**, the usual Batch 261 ones: 400 on `authMethod` without a method or with an unknown one, 400 «Enter your password to submit the order.» and «Incorrect password.» on `password` (the attempt counts for the account lockout), 400 on `mfaCode`, and **403 `aal2_required`** if the fingerprint or the session is used without a recent verification.

## 8. Messages and HTTP codes

| Message | HTTP | Where |
|---|---|---|
| «The mode must be CHECK or SUBMIT.» | 400 | `POST orders`, field `mode` |
| «Send between 1 and 20 orders per sync.» | 400 | `POST orders`, field `orders` |
| «Each order needs its key and it cannot be repeated in the same upload.» | 400 | `orders[i].clientOrderKey` |
| «The order revision must be 1 or greater.» | 400 | `orders[i].revision` |
| «The date the order was taken cannot be in the future.» | 400 | `orders[i].capturedAtUtc` |
| «The confirmation on the phone must be BIOMETRIC or NONE.» | 400 | `orders[i].localConfirmation` |
| «Incorrect password.» | 400 | `password` (SUBMIT) |
| «This action requires recent re-authentication (AAL2).» | 403 | SUBMIT with fingerprint or session without a recent verification |
| (no body of its own: permission policy) | 403 | Without `sales.create` or without `sales.offline` |
| «The 'SALES_ORDERS' module is not enabled for this company.» | 403 | Module turned off |
| «The maximum per page is 500.» | 400 | `take` greater than 500 |
| «The cursor is not valid.» | 400 | `cursor` that did not come from this API |
| «The maximum age of the sales download must be between 1 and 720 hours.» | 400 | `PUT /tenant/settings`, field `salesOfflineMaxAgeHours` |

The per-order reasons (section 6) are not HTTP errors: they come inside the **200** response, in the person's language.

## 9. Frequent cases

- **The seller sent the same order twice** (the signal dropped halfway): the second time the server returns the same order with its number; there is no repeated order and no second email.
- **The office corrected the draft the seller uploaded**: the phone receives `edited_elsewhere` and does not overwrite the change. The seller brings the server version (the app sends its `updatedAtUtc` as `serverUpdatedAtUtc`) or discards the order.
- **The order ended “Needs attention” because of price**: the price went up since the download. The seller checks with the client and accepts the new prices or edits the order.
- **The client is blocked for overdue invoices**: if the order came with “Request authorization when syncing”, it waits for authorization and is requested by itself when authorized (with its email). If not, the seller requests it or, with `orders.overdue_override`, authorizes and requests.
- **The download is older than 72 hours**: the app does not take new orders until it syncs. The company can change the hours in Settings → Operation → Sales.
- **A seller without a route sees many clients**: without a route or preferred clients, the portfolio is all active clients (up to 3,000). Assigning the seller's route in Sales analysis reduces it.
- **CHECK mode never sends email** nor reserves: the order stays in draft, visible to the office, until the seller confirms (SUBMIT).

## 10. The seller's app: download and offline order (Batch 267)

Batch 267 (2026-12-09). The seller's mobile app (`app-movil`) **downloads** what it needs to sell without a signal and **takes the complete order on the phone**: portfolio client, products with that client's price, quantities, delivery, payment method, name and signature. The order stays **saved on the phone** as “Pending to send”. Sending it to the server, the notice when the signal comes back, “Sync” and resolving reasons (shortage, price, credit, overdue) belong to **Batch 268**: in this version the order waits on the phone.

With a signal the app works as always: “New order” saves the draft on the server and “Send order” requests it right away (Batches 226 and 261).

### 10.1 Who can

| What | Permission | Module |
|---|---|---|
| Download the portfolio and take orders offline in the app | `sales.create` **and** `sales.offline` | `SALES_ORDERS` |
| Choose a consignee other than the physical address | also `locations.read` (as with a signal) | `SALES_ORDERS` |
| Add a new client | Not possible offline (decision D11): a signal is needed | — |

Without `sales.offline`, the app behaves as before: without a signal no order can be placed and the box at the top says so (“Your user does not have permission to take orders offline: you need a signal to place an order.”).

### 10.2 The download on the phone

- **When**: by itself, when the app opens, when the signal comes back, when the app returns to the foreground and every 15 minutes with the app open, **if there is no data or it is 4 hours old or more**; and when the seller taps **“Update data”** (in “Orders” and in the order's Client step). There is no download with the app closed (the app has no background task for this).
- **What it downloads**: `meta` → `clients` (500 at a time, with its cursor) → `products` → `prices` → stock (`GET /api/v1/sync/sales/stock`, the same as `GET /sales-orders/stock`). Only for the companies where the person has `sales.create` and `sales.offline`.
- **By generation**: it downloads everything into a new copy and only replaces the previous one when it finishes. If it is cut off (no signal, server error), **the previous data stays** and the box says so.
- **Progress**: “Downloading… 65 % · prices” with its bar. When it finishes: “Data from 09/12 10:30 (0 h ago)” (phone date and time).
- **Where it is stored**: in the phone's database (SQLite), not encrypted (decision D13: the app lock protects it). **Logging out deletes the downloaded portfolio and prices**; saved orders are handled separately (section 10.7).
- **Photos**: this version does not download product photos; without a signal the offer card shows “No photo”.

![Download in progress in “Orders”](frontend/img/l267-app-descarga-en-light.png)

![Download finished: “Data from … (0 h ago)” and “Update data”](frontend/img/l267-app-descargado-en-light.png)

### 10.3 Age of the download (decision D4)

| Age (phone clock) | What happens |
|---|---|
| Less than 12 hours | Normal: orders are taken offline |
| From 12 hours to the limit | Warning: “The data is more than 12 hours old: update it when you have a signal.”; orders are still taken |
| The limit or more (`salesOfflineMaxAgeHours`, **72** by default) | New offline orders cannot be started: “The download is more than 72 hours old: sync to take new orders.”. Orders already saved can still be corrected |
| Never downloaded | “There is no downloaded data yet to take orders offline.”: it needs to connect once |

The company sets the limit (section 2) and it arrives with `meta.maxAgeHours`; the warning with `meta.warnAgeHours`. If the phone clock goes backwards, it counts as 0 hours. The server checks everything again when it receives the order, whatever its age.

![The 12-hour warning](frontend/img/l267-app-aviso-12h-en-light.png)

![With more than 72 hours a new order cannot be started](frontend/img/l267-app-bloqueo-72h-en-light.png)

### 10.4 Taking an order offline

The order is taken **on the phone** when there is no signal or when the seller, with a signal, turns on **“Take this order offline”** in the Client step (only before starting). The top shows “Offline” and “Order on the phone”. They are the same four steps as always:

1. **Client**: searches the downloaded portfolio by number, name or chain (accents ignored; without typing it shows the first ones by name). The **overdue** chip (Batch 257, with the downloaded data) and the **estimated available credit** are shown. The payment method comes from the client's options (Batch 260: short list without `sales.payment.loosen`, all of them and the “Reason” with the permission). “New client” is not offered: “You need a connection to add a new client.”.
2. **Products**: the usual ones with **that client's price** (their list, their chain or an offer; otherwise the general one). What is not sold to that client does not appear. “Available: N” and the backorder come from the downloaded stock: “Stock as of 09/12 10:30: it only warns; the server checks inventory when it is sent.”.
3. **Delivery**: delivery or pickup; where to (the client's physical address; with `locations.read`, their consignees and the company's shared ones). The summary is the **“Estimated total”** = subtotal + **estimated sales tax** per product (with the client's exemption) and **“Shipping is calculated when sending”** (decision D14).
4. **Authorization**: name and signature (required if the client demands them), the notices in section 10.5 and **“Save to send”**. If the phone has a fingerprint (or PIN), it is requested to confirm: it stays as the phone's confirmation (`localConfirmation = BIOMETRIC`). If it is not confirmed: “It was not confirmed on the phone: the order stays as a draft.”.

Each “Next” saves the order **on the phone** (“Offline: each step is saved on the phone.”): if the app closes, it is resumed from “Orders”. At the end: “Order saved on the phone — It stays “Pending to send”: the server will check prices, inventory and credit when it is sent.”.

![Offline Client step: the downloaded portfolio](frontend/img/l267-app-cliente-buscar-en-light.png)

![The client with their overdue and estimated credit](frontend/img/l267-app-cliente-en-light.png)

![Products with the client's price and the backorder according to the downloaded stock](frontend/img/l267-app-productos-en-light.png)

![Delivery with the estimated total](frontend/img/l267-app-entrega-en-light.png)

![Authorization: notices, “Request authorization when syncing”, signature and “Save to send”](frontend/img/l267-app-autorizacion-en-light.png)

![Order saved on the phone](frontend/img/l267-app-guardado-en-light.png)

### 10.5 Notices (they only warn; the server decides when it receives the order)

| Notice | Where it comes from | What happens when it is sent (Batch 268) |
|---|---|---|
| Overdue chip (red = it will be stopped, amber = it only warns) | The client's downloaded overdue (NONE/WARN/BLOCK decision) | The server evaluates today's overdue again |
| “Request authorization when syncing” with its note (only with the red chip) | The seller chooses it (decision D8) | If it is still blocked, the server creates the authorization request |
| “Estimated available credit: $X (limit $Y)” and “This order would exceed the credit by $Z…” | Downloaded available credit **minus the other unsent orders of the same client** (decision D7) | The server checks today's credit |
| “Products short according to the downloaded stock: N.” and “If short, leave it on backorder” | Downloaded stock (decision D6) | With the switch, what is short goes on backorder; without it, the order needs attention |
| “Estimated sales tax” with a partial exemption: “the actual tax may be lower” | The client's downloaded exemption (`ALL` / `PARTIAL`) | The server calculates the actual tax |

None of them prevents saving the order.

### 10.6 Order states on the phone

Each order has its **key** (a UUID created on the phone) and its **revision**: it starts at 1 and goes up every time its content changes (what travels to the server; only changing step does not raise it).

| State | What it means | Who sets it |
|---|---|---|
| Draft on the phone | Halfway: a step was saved but “Save to send” was not tapped | The wizard |
| Pending to send | Complete and confirmed; waiting to be sent | “Save to send” or correcting one with reasons |
| Sending · Sent · Awaiting authorization · Needs confirmation · Needs attention | What happened when it was sent | Syncing (Batch 268) |
| Discarded | The seller discarded it | Batch 268 |

“Draft on the phone”, “Pending to send”, “Sending”, “Needs confirmation” and “Needs attention” count as **unsent**.

### 10.7 “Orders”, Home and logging out

- **“Orders”** shows at the top the download status, the **“You have N unsent orders”** notice and the **“Saved on the phone”** list (client, state, date, lines and estimated total). Tapping one opens it to correct it: a draft where it was left; a pending one in Authorization.
- **Home** shows the same notice; tapping it opens “Orders”.
- **Logging out from Profile** with unsent orders warns: “You have N unsent order(s). If you log out they will be lost.”. “Log out anyway” **deletes those orders** from the phone. An automatic logout (the session expired or the server closed it) does **not** delete them: they stay saved for when the same person logs in again on that phone (another person does not see them).

![“Orders” with the notice and the order saved on the phone](frontend/img/l267-app-mis-pedidos-en-light.png)

![Resuming the order: it opens in Authorization as “Pending to send”](frontend/img/l267-app-retomar-en-light.png)

![Home with “You have 1 unsent order”](frontend/img/l267-app-inicio-en-light.png)

### 10.8 App messages (on the phone, no HTTP code)

| Message | When |
|---|---|
| “Your user does not have permission to take orders offline: you need a signal to place an order.” | No signal and no `sales.offline` |
| “There is no downloaded data to take orders offline. Connect to download your portfolio.” | No signal and it never downloaded |
| “The download is more than 72 hours old: sync to take new orders.” | New order with an expired download (the number is the company's limit) |
| “The data is more than 12 hours old: update it when you have a signal.” | Download 12 hours old or more |
| “Could not download: no signal. The previous data stays.” | The download was cut off by the signal |
| “Could not download: your user does not have the offline sales permission.” | The server answered 403 to the download |
| “Could not download. The previous data stays; try again.” | Another server error in the download |
| “You need a connection to add a new client.” | Client step offline |
| “Could not read the data on the phone. Update the data with a signal.” | The phone's database did not respond |
| “Could not save the order on the phone. Try again.” | Saving locally failed |
| “It was not confirmed on the phone: the order stays as a draft.” | The fingerprint was cancelled on “Save to send” |
| “That order can no longer be corrected on the phone.” | An order that is no longer editable or belongs to someone else was opened |
| “You have N unsent order(s). If you log out they will be lost.” | Logging out from Profile with unsent orders |

### 10.9 Frequent cases (app)

- **“There is no downloaded data” in the field**: the app never downloaded with a signal (or the session was closed). Connect to a network, open “Orders” and wait for “Data from …” or tap “Update data”.
- **The price on the phone differs from the web**: the phone shows the client's price at download time. Update the data; when sending, the server compares and warns if it went up (Batch 266, `price_changed`).
- **The estimated credit says it is exceeded**: it is an estimate (it subtracts the other unsent orders of the same client). It can be saved; the server decides when it is sent.
- **I want to take the order on the phone even with a signal** (intermittent signal): turn on “Take this order offline” before choosing the client.
- **I started an order with a signal and it dropped**: a draft already on the server stays online and needs a signal to move forward. Phone orders are the ones started without a signal or with the switch.
- **I logged out by mistake**: if it was from Profile and you accepted “Log out anyway”, the unsent orders were deleted. If the session expired by itself, they are still on the phone when you log in again.

### 10.10 What arrives with Batch 268

“Pending to send” with each order's state, automatic upload in CHECK mode when the signal comes back, “Sync” with a single confirmation (Batch 261) to send several orders, the sheets to resolve each reason in section 6 and discarding an order.
