# 75 — Offline sales: the seller's download and order upload (server and app)

<!-- kemi:staff -->

Batch 266 (2026-12-09). First part of the **offline sales order** (Batches 266 to 268, design in `docs/lote266-267-268-diseno.md`). This chapter covers the **server**: what the seller's app downloads to take orders without signal and how the server receives those orders when the signal comes back. The **seller's app** with the download and the order taken offline (Batch 267) is in [section 10](#10-the-sellers-app-download-and-offline-order-batch-267); “Pending to send”, “Sync” and resolving reasons (Batch 268) are in [section 11](#11-pending-to-send-sync-and-resolution-batch-268); and what the phone does so that orders upload by themselves (best-effort background sync, local reminder and notices, Batch 270) is in [section 12](#12-orders-that-upload-by-themselves-background-reminder-and-notices-batch-270).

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
| Choose a payment method different from the client's ("Change payment terms" permission; Batch 271: without it, the client's stays fixed) | `sales.payment.loosen` | `SALES_ORDERS` |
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
- **The portfolio** (changed on 2026-12-11): **every active client of the company**, regardless of the seller's route and **with no cap** (a seller can sell to any client), with their prices, consignees, credit and overdue.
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
- `auth` only with **SUBMIT**, **only once** for all the orders of the upload, with the Batch 261 rules (password and MFA code, password only from the trusted network, or `SESSION` in WINDOW mode). The password is never stored on the phone. **Batch 278:** an order can also carry `deviceSignature` (the registered phone's signature); that order is requested **without** `auth` ([section 14](#14-the-phone-key-offline-orders-that-upload-and-are-requested-on-their-own-batch-278-2026-12-30)).
- `expectedUnitPrice` = the price the phone showed; it is used to warn if it changed (section 6). `unitPrice` only with `sales.price`.
- `serverUpdatedAtUtc` = the order time the phone last saw (each result returns it); it is used to know whether the office changed it.
- `localConfirmation` = what the phone asked for when saving the order (`BIOMETRIC` or `NONE`); it stays in the security log.
- The phone **does not send** `Idempotency-Key` to this endpoint: idempotency is per order (key and revision).
- The response is **200** with `serverTimeUtc` and one result per order, in the order they arrived: `clientOrderKey`, `revision`, `outcome`, `order` (number, status, total, backorder, new client pending approval, awaiting authorization, overdue, `updatedAtUtc`) and `problems` (code, message, field, line, product, ordered and available, old and new price, actions).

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
| `payment_not_allowed` | The Batch 260 explanation (Batch 271: payment method different from the client's, without the "Change payment terms" permission; happens with a download from before the batch) | Change payment method |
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
- **Why does it download so many clients?** The download brings every active client of the company (no cap): the seller can sell to anyone, even clients of another route.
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
| “Estimated sales tax” with a partial exemption: “the actual tax may be lower” | The client's downloaded exemption (`ALL` / `PARTIAL`). The app **does not know the seasonal exemption periods** (neither the full ones nor the partial ones of Batch 275) | The server calculates the actual tax, with the exemption periods |

None of them prevents saving the order.

### 10.6 Order states on the phone

Each order has its **key** (a UUID created on the phone) and its **revision**: it starts at 1 and goes up every time its content changes (what travels to the server; only changing step does not raise it).

| State | What it means | Who sets it |
|---|---|---|
| Draft on the phone | Halfway: a step was saved but “Save to send” was not tapped | The wizard |
| Pending to send | Complete and confirmed; waiting to be sent | “Save to send” or correcting one with reasons |
| Sending · Sent · Awaiting authorization · Needs confirmation · Needs attention | What happened when it was sent (section 11.5) | Syncing (Batch 268) |
| Discarded | The seller discarded it (section 11.7) | “Pending to send” (Batch 268) |

“Draft on the phone”, “Pending to send”, “Sending”, “Needs confirmation” and “Needs attention” count as **unsent**.

### 10.7 “Orders”, Home and logging out

- **“Orders”** shows at the top the download status, the **“You have N unsent orders”** notice and the **“Pending to send (N unsent)”** entry (Batch 268: it replaced Batch 267's minimal “Saved on the phone” list). There each order is shown with its state and it is fixed, sent or discarded (section 11).
- **Home** shows the same notice; tapping it opens “Pending to send” (Batch 268).
- **Logging out from Profile** with unsent orders warns: “You have N unsent order(s). If you log out they will be lost.”. “Log out anyway” **deletes those orders** from the phone. An automatic logout (the session expired or the server closed it) does **not** delete them: they stay saved for when the same person logs in again on that phone (another person does not see them).

![“Orders” with the notice and the entry to “Pending to send”](frontend/img/l268-app-mis-pedidos-en-light.png)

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

### 10.10 What arrived with Batch 268

“Pending to send” with each order's state, automatic upload in CHECK mode when the signal comes back, “Sync” with a single confirmation (Batch 261) to send several orders, the sheets to resolve each reason in section 6 and discarding an order: all in [section 11](#11-pending-to-send-sync-and-resolution-batch-268).

## 11. Pending to send, sync and resolution (Batch 268)

Batch 268 (2026-12-10). Third part of the offline sales order: the orders saved on the phone **are uploaded to the server**, the seller sees **what happened with each one** and **fixes** what failed without calling the office. Everything is in the seller's app (`app-movil`); the server is Batch 266's (sections 4 to 9), unchanged.

1. **By itself, asking nothing**: with signal the app uploads the orders in **CHECK** mode. They become a **draft** on the server (no inventory reserved, no email) and the server says whether they have a problem: the order becomes “Needs confirmation” or “Needs attention”.
2. **With a single confirmation**: “Sync” asks for **one** confirmation (the session, the fingerprint or the password of Batch 261) for **all the company's ready orders** and **requests** them (SUBMIT mode): they reserve and the order email is sent **only once**.
3. **Fix**: each order with a problem says **what failed** (title, the server's exact message and a suggestion) and **what can be done** (buttons). Fixing raises the revision and the order is checked again by itself.

### 11.1 Who can

| What | Permission | Module |
|---|---|---|
| See “Pending to send”, sync, fix and discard your own orders taken offline | `sales.create` **and** `sales.offline` | `SALES_ORDERS` |
| “Authorize the credit when sending” | also `orders.credit_override` | `SALES_ORDERS` |
| “Authorize the overdue when sending” | also `orders.overdue_override` | `SALES_ORDERS` |
| See the sent order (“See the order”) | also `sales.view` and signal | `SALES_ORDERS` |

Without the permission to authorize, the button does not appear (the server requires it too). Each person only sees **their own** phone orders, per company (with several companies, the chips at the top switch between them).

### 11.2 The “Pending to send” screen

It opens from **“Orders” → “Pending to send (N unsent)”**, by tapping the **“You have N unsent orders”** notice (Home and “Orders”) or with **“See pending to send”** after saving an order.

At the top, the sync box: **“Online” / “Offline”**, what happens with the orders, **“Ready to send: N · $X (estimated)”**, the **last sync** (“X ago” since Batch 270, section 12.6; and how many were sent, await authorization, need confirmation, need attention, were discarded or could not be sent), the progress while it runs (“Syncing… 3 of 5”) and the **“Sync”** button (off without signal).

Below, the orders by section (empty ones are hidden):

| Section | What it has | Order |
|---|---|---|
| Need attention | The server could not request them: red border, the reason and “See what happened and fix it ›” | As they were taken |
| To confirm | Already on the server as a **draft** without problems: “Sync” is missing to request them | As they were taken |
| Pending to send | Saved on the phone, not yet on the server | As they were taken |
| Sending | Being sent right now | As they were taken |
| Drafts on the phone | Halfway (“Save to send” was not tapped): they do not leave the phone | As they were taken |
| Awaiting authorization | Client with overdue and “Request authorization”: requested by themselves once authorized | As they were taken |
| Sent (last 7 days) | Requested, with their **OV-#####** | Most recent first |
| Discarded (last 7 days) | Discarded by the seller | Most recent first |

Each card shows the client, the state, when it was taken, the lines and the total (estimated or, if the server already calculated it, the real one), the draft number on the server if it has one, the **first reason** with the server's message (and “and N more reason(s)”) and, if the last attempt did not arrive, “It did not reach the server (no signal): it will retry by itself.”. Tapping it opens its **sheet** (section 11.6). Sent and discarded orders are deleted from the phone after **7 days** (the order is still in “My orders”).

![“Orders” with the notice and the entry to “Pending to send”](frontend/img/l268-app-mis-pedidos-en-light.png)

![“Pending to send” without signal: the orders wait on the phone](frontend/img/l268-app-pendientes-sin-senal-en-light.png)

![When the signal comes back: two need attention (shortage and price) and two need confirmation](frontend/img/l268-app-pendientes-revisados-en-light.png)

![Home with the notice: “Some orders need attention”](frontend/img/l268-app-inicio-atencion-en-light.png)

### 11.3 Automatic sync (CHECK mode)

- **When**: on opening the app (and on signing in), when the **signal comes back**, when the app comes **to the foreground**, every **15 minutes** with the app open, on “Save to send” with signal and after fixing an order with signal. With the app closed, since Batch 270, the phone **tries** to sync in the background (CHECK only, best effort and **with no guarantee on iPhone**) and schedules a **local reminder**: [section 12](#12-orders-that-upload-by-themselves-background-reminder-and-notices-batch-270).
- **What it uploads**: “Pending to send” orders and “Needs confirmation” orders that were fixed (new revision); pending discards; and it asks about the ones “Awaiting authorization” (every 15 minutes). Those that “Need attention” wait for the seller to fix them; drafts on the phone do not leave.
- **How**: **CHECK** mode, without confirmation: the server creates or updates the **draft** (with the order's key and revision), checks shortage, credit, overdue, price, signature and payment method **without reserving, requesting or sending email**, and returns the reasons.
- **Exception**: if the company confirms sending in **WINDOW** mode and the session is verified (Batch 261), the automatic sync **requests** (SUBMIT with `SESSION`) without asking anything. If the server no longer accepts the session, it uploads in CHECK as usual.
- **If it does not arrive** (no signal, the server does not respond): it retries **twice** right away and then waits longer each time (30 s, 1, 2, 5, 15 and 30 minutes) before the next automatic attempt. “Sync” by hand does not wait. Since Batch 270, **when the signal comes back** the wait restarts: the orders are tried right away and, if it fails again, the wait starts over at 30 s. The order stays as it was and the card says it will retry.
- It goes in **batches of 1 to 20** orders (the server's limit), in the order they were taken. The phone does **not** send `Idempotency-Key`: idempotency is the server's by **key + revision**, so an interrupted upload is repeated as is **without duplicating** the order.

### 11.4 “Sync”: a single confirmation for all ready orders (SUBMIT mode)

1. Without signal: “No signal: the orders will be sent when the signal comes back.”.
2. Without ready orders (“Pending to send” or “Needs confirmation”): it only checks (CHECK) discards, authorizations and orders to check.
3. With ready orders, the app asks the server how to confirm (`GET /api/v1/sales-orders/submit-auth`, Batch 261) and asks **only once**:
   - WINDOW mode with the session verified → nothing (`SESSION`);
   - the phone's **fingerprint or face**, with the text **“Send N order(s) · $X”** (if not confirmed, the password);
   - the **password** (and the MFA code if the account asks for it; from the trusted network, without the code), in a sheet that says **“You are about to send N order(s) · $X (estimated). You confirm once for all of them.”**.
4. It sends that company's ready orders in **SUBMIT** mode with that confirmation (20 at a time if there are more; the same confirmation for all batches of that sync). **The password only lives in memory while the upload lasts: it is never saved on the phone.**
5. Wrong password: the sheet stays open with the server's message (“Incorrect password.”, 400; the attempt counts toward the account lockout) and **nothing is sent**. Expired verification (403 `aal2_required`) or the company changed mode: it asks for the password (“the verification expired”).

![The password sheet with the upload summary](frontend/img/l268-app-confirmar-contrasena-en-light.png)

![Wrong password: the server's message and nothing was sent](frontend/img/l268-app-contrasena-mal-en-light.png)

![After “Sync”: three sent and one awaiting authorization](frontend/img/l268-app-sincronizado-en-light.png)

![The details of a sent order with “See the order”](frontend/img/l268-app-enviado-detalle-en-light.png)

### 11.5 What happens with each order when syncing

| What the server answers (`outcome`) | State on the phone | What the seller sees |
|---|---|---|
| `ACCEPTED` | Sent | “Sent · OV-#####”, the real total; “See the order” |
| `AWAITING_AUTHORIZATION` | Awaiting authorization | Requested by itself once authorized (the app asks how it is going) |
| `CHECKED` | Needs confirmation | Draft on the server without problems: “Sync” is missing |
| `NEEDS_ATTENTION` | Needs attention | The reason and the actions (section 11.6) |
| `CANCELLED` | Needs attention | “The office cancelled the order”: only discard |
| `DISCARDED` | Discarded | — |
| (no answer for that order) | As it was | It retries; “It did not reach the server …” |

- If the seller **fixed the order while it was being sent** (new revision on the phone), a “Needs confirmation” or “Needs attention” for the old revision does not count: the order goes back to “Pending to send” to send the new one. What already happened on the server (requested, awaiting authorization, cancelled) always wins.
- Informational notices (`price_lowered`, `overdue_warning`) are shown in the sheet as **“Notices”**; they do not stop the order.
- When the result is saved, the number, the `publicId` and the time of the order on the server (`updatedAtUtc`) are kept; it travels as `serverUpdatedAtUtc` in the next revision so the office's change is not overwritten (D12).

### 11.6 Fixing an order: what failed and what can be done

The order's sheet shows the state with its explanation, when it was taken, the lines, the number and the total; in **“What happened”** each reason with its **title**, the **server's exact message** (in the person's language), the data (ordered and available; old and new price) and a **suggestion**; and in **“What you can do”** the buttons according to the actions the server sends and the permissions. At the bottom, the **order key and its revision** (for support).

| Reason (`code`) | Title in the app | Buttons |
|---|---|---|
| `insufficient_stock` | Not enough inventory | “Keep N of SKU (what is available)” · “Remove SKU from the order” · “Backorder what is missing” · “Fix the products” · “Retry” |
| `credit_exceeded` | The client goes over the credit limit | “Authorize the credit when sending” (with `orders.credit_override`) · “Fix the products” · “Retry” |
| `overdue_blocked` | The client has overdue invoices | “Request authorization when sending” (with a note) · “Authorize the overdue when sending” (with `orders.overdue_override`) · “Retry” |
| `price_changed` | A price went up since the download | “Accept the new prices” · “Fix the products” · “Discard the order” |
| `product_unavailable` | A product is no longer sold | “Remove SKU from the order” (if it is the only one, “Fix the products”) |
| `client_inactive` / `client_suspended` | The client is inactive / suspended | “Discard the order” |
| `payment_not_allowed` | Payment method not allowed | “Fix in «Client» (payment method)” |
| `signature_required` | Name or signature missing | “Fix name and signature” |
| `order_locked` | The order awaits authorization | “See the order” |
| `edited_elsewhere` | The office changed the order | “Use the office's version” · “Discard the order” |
| `order_cancelled` | The office cancelled the order | “Discard the order” |
| `key_conflict` | The order belongs to another user | “Discard the order” |
| `validation` / `not_found` | Some data is missing or wrong / Some order data was not found | “Fix …” in the field's step |
| `conflict` | Another change happened at the same time | “Retry” |
| `too_large` (from the phone) | The order is too large | “Fix the order” (sign again) |

What each button does:

- **Fix** opens the order in the wizard **at the right step** (Products, Delivery, Client or Authorization). On “Save to send”, the **revision goes up** and the order returns to “Pending to send” without the old reasons.
- **Keep N (what is available)**, **Remove SKU**, **Backorder**, **Accept the new prices**, **Authorize the credit / the overdue** and **Request authorization** change the order **without opening the wizard**: the revision goes up, the estimated total is recalculated if the cart changed and the order becomes “Pending to send” (“Done: it is «Pending to send» again and goes out in the next sync.”). With signal, it is checked right away (CHECK).
- **Retry** leaves it “Pending to send” **without changing the revision** (the server checks today's inventory, credit or overdue again).
- **Use the office's version** (D12, needs signal) closes the phone order (“Office version”) and opens the server order in the online order, to continue from there. **Fix is not offered** when it does not help: the office changed or cancelled the order, it belongs to another user or it awaits authorization.
- **See the order** opens its details in “My orders” (needs signal).

![Shortage: what happened, the server's message and what you can do](frontend/img/l268-app-resolver-faltante-en-light.png)

![A price went up: “Accept the new prices”](frontend/img/l268-app-resolver-precio-en-light.png)

![The office changed the order: “Use the office's version” or discard](frontend/img/l268-app-resolver-oficina-en-light.png)

### 11.7 Discarding an order

“Discard the order” asks for confirmation: **“Discard this order? If it is already on the server as a draft, it is cancelled («Discarded by the seller from the app»). This cannot be undone.”**

- If it **never left the phone**, it is discarded right there (“Order discarded.”).
- If it already left (even if the answer did not come back), it becomes **“Discarding”** and in the next sync the server **cancels the seller's own draft** (D15, `discard = true`): “Discarded: the server will be told when syncing.”.
- If the order **was already requested**, the server does not cancel it (“Order OV-##### has already been requested; it cannot be discarded from the app.”): the order stays “Sent” with that notice. If it belonged to another person or was never created, it is closed on the phone.
- Sent orders and those awaiting authorization are not discarded (they are withdrawn in “My orders”, Batch 258).

![Confirming the discard](frontend/img/l268-app-descartar-en-light.png)

![Discarded: the server cancelled the draft](frontend/img/l268-app-descartado-en-light.png)

### 11.8 When the whole upload does not go through (what the seller sees)

| Situation | What they see | What happens with the orders |
|---|---|---|
| No signal or timeout | “No signal: could not send. The orders stay on the phone and it will retry by itself.” | As they were; two retries and then backoff |
| Server error (5xx, 408, 429) or an answer missing some order | “The server did not respond properly. The orders stay on the phone and it will retry.” | As they were; backoff |
| 400 in `orders[i].…` (one invalid order) | That order “Needs attention” with the exact message (“The date the order was taken cannot be in the future.”, …) | **The others are sent again** right away |
| 400 in `password` / `mfaCode` | The server's message in the password sheet | Nothing is sent; as they were (does not count as an attempt) |
| 403 `aal2_required` or 400 in `authMethod` | It asks for the password (“the verification expired”) | As they were |
| 403 (no permission or module off) | “The server did not allow sending: …” with the message | As they were |
| 401 without being able to renew | “Your session expired: sign in again to send the orders (they are still saved on the phone).” | As they were (they survive the automatic logout) |
| 413 (signature or order too large) | The batch is split in two; a single one that does not fit becomes “Needs attention” (“The order is too large”) | The others go on |
| Another 400 for the whole upload | “The server rejected the upload: …” | Each order “Needs attention” with “Retry” |

The phone never moves the capture date beyond the server's time (it uses the clock difference from the last answer), so a phone with its clock ahead does not get “… cannot be in the future.”.

### 11.9 Logging out with unsent orders

Logging out from **Profile** with unsent orders **warns** (“You have N unsent order(s). If you log out they will be lost.”) with three ways out: **“Cancel”**, **“See pending”** (opens “Pending to send” to sync them) and **“Log out anyway”** (deletes those orders from the phone; those already on the server as a draft stay there for the office). An automatic logout (expired session) does **not** delete them.

### 11.10 App messages (Batch 268, on the phone)

| Message | When |
|---|---|
| “You have N unsent orders” + “Some orders need attention: tap to see what failed and what to do.” | Home and “Orders”, with some needing attention |
| “… They are already on the server as drafts: confirm with «Sync» to send them.” | With some “Needs confirmation” |
| “Ready to send: N · $X (estimated)” / “No orders are ready to send.” | Sync box |
| “Send N order(s) · $X” | Fingerprint text when syncing |
| “You are about to send N order(s) · $X (estimated). You confirm once for all of them.” | Password sheet when syncing |
| “No signal: the orders will be sent when the signal comes back.” | “Sync” without signal |
| “Done: it is «Pending to send» again and goes out in the next sync.” | After a fix in the sheet |
| “Order discarded.” / “Discarded: the server will be told when syncing.” | After discarding |
| “You need signal to open the office's order.” / “You need signal for this.” | “Use the office's version” or “See the order” without signal |
| “The change could not be saved on the phone. Try again.” | Saving the fix failed |
| “With signal it uploads by itself as a draft so the server can check it; to request it, confirm in «Pending to send».” | “Order saved on the phone” screen |
| Those in section 11.8 | The whole upload did not go through |

### 11.11 Frequent cases (Batch 268)

- **The signal came back and the order says “Needs confirmation”**: that is fine: it is already a draft on the server (the office sees it) without problems. Tap “Sync” and confirm once to request it.
- **“Needs attention” because of inventory**: “Keep N (what is available)”, remove the product, backorder what is missing or “Retry” later.
- **The price went up**: check it with the client; “Accept the new prices” or fix the order.
- **The signal dropped in the middle of the upload**: nothing happens; the order is sent again with the same key and revision and the server returns the same order (no duplicate, no second email).
- **The office changed the draft**: “Use the office's version” (the server order opens) or discard yours; the phone does not overwrite the change.
- **I synced and it did not ask me anything**: the company is in WINDOW mode and the session was verified (Batch 261): it was sent with the session.
- **I have more than 20 ready orders**: they are sent 20 at a time with the same confirmation. In ALWAYS mode with an MFA code, if the code expired between one batch and the next, the app asks for the password again for the remaining ones.
- **Support needs to identify an order**: the sheet shows the **key** (UUID) and the **revision**; on the server it is `SalesOrder.ClientOrderKey` / `ClientRevision`.

## 12. Orders that upload by themselves: background, reminder and notices (Batch 270)

Batch 270 (2026-12-10). What the phone does so that orders taken offline **reach the server without the seller having to remember**, said honestly: sellers use **iPhone** (and also Android), and **iOS does not guarantee** that an app runs while it is closed. Everything is in the seller's app (`app-movil`); the server did not change.

1. **With the app open, or when opening it**: always. It uploads orders on opening, on coming back to the foreground, when the signal comes back and every 15 minutes (section 12.5).
2. **With the app closed**: **best effort**. The phone leaves a background task requested that uploads orders in **CHECK** mode (draft, no reservation, no email). On Android it usually runs; on iPhone it **may take hours or never run** (section 12.2).
3. **The local reminder is reliable**: the phone itself schedules it and it rings **even without signal and with the app closed**: “You have N unsent orders: open the app to send them.” (section 12.3).
4. **The practical rule**: **before ending the day, open the app where there is signal** and check “Pending to send” (section 12.7).

### 12.1 Who can

| What | Permission | Module |
|---|---|---|
| Background sync, reminder and “needs attention” notice for one's own orders | `sales.create` **and** `sales.offline` (the same as section 11.1) | `SALES_ORDERS` |
| For the phone to show the reminder and the notice | The phone's **notifications** permission for the app | — |

Without the notifications permission the background sync still tries, but no notice rings; “Pending to send” says so (section 12.6).

### 12.2 Background sync (best effort)

**What it does when the system wakes it up**: the same as the automatic sync of Batch 268 (section 11.3), but **in CHECK mode only**: it uploads “Pending to send” and fixed orders as **drafts** (the server checks shortage, credit, overdue, price, signature and payment method **without reserving, without requesting and without sending email**), reports discards and asks about the ones awaiting authorization. Before uploading, it **restarts the wait** of the ones that did not arrive for lack of signal (the system only launches it with network). When it finishes, if an order was left “Needs attention” the notice in section 12.4 rings and the reminder is recalculated.

**What it does NOT do**:

- It **never requests** the order (SUBMIT): requesting needs the seller's confirmation (session, fingerprint or password, Batch 261). Even if the company is in WINDOW mode with the session verified, in the background it does **not** request; in the foreground it does (section 11.3). **Exception (Batch 278):** orders **signed with the phone key** are requested in the background, because the signature is the seller's confirmation ([section 14](#14-the-phone-key-offline-orders-that-upload-and-are-requested-on-their-own-batch-278-2026-12-30)).
- It does not ask for fingerprint or password, does not download the portfolio or prices, and does not log out (if the server rejects the session, it does nothing and the app decides when it opens).
- It does not run without network, without a seller session, or when there is nothing to upload (the task is registered only while there are orders to upload and the app unregisters it on opening when there are none).

| | iPhone (iOS) | Android |
|---|---|---|
| Who decides when it runs | The system (BGTaskScheduler), based on battery, network and **how much the person uses the app**; the app only asks for “not before 15 min” | The system (WorkManager): every 15 minutes or more, only with network |
| How often it runs in practice | No guarantee: sometimes in minutes, often hours later (at night, while charging) and sometimes **never** | It usually runs every 15-30 min with network; some manufacturers' battery saving delays it |
| If the seller closes the app by hand | Swiping it away in the app switcher **turns it off** until it is opened again | “Force stop” turns it off until it is opened; removing it from recents usually does not (depends on the manufacturer) |
| Low power mode / battery saver | It almost never runs | It may not run |
| With the phone locked | It may run (the session is saved so it can be read after the first unlock) | It may run |
| Guarantee? | **No** | **No** (best effort) |

That is why the phone **also** schedules the local reminder (12.3): that one rings even if the task does not run.

### 12.3 The “You have N unsent orders” reminder

- **What counts**: orders “Pending to send”, “Sending”, “Needs confirmation” and “Needs attention”. Half-done drafts (opening the app does not send them: they need to be finished), orders awaiting authorization, sent, discarded or being discarded do **not** count.
- **When it rings**: **2 hours** after there were unsent orders (from the oldest one) and then **every 2 hours**, **only from 8:00 a.m. to 8:00 p.m.** (phone time). An order saved at 7:00 p.m. reminds at 8:00 a.m. the next day. **Never more than one every 2 hours**, and the first one never earlier than 30 minutes after it is scheduled.
- **Scheduled in advance**: the phone leaves scheduled the ones for the **next 3 days** (21 notices), so they ring even with the app closed and no signal. They are recalculated every time an order changes, on syncing, on opening the app and on changing the language; if the app is not opened in 3 days, the series ends (it comes back when opened).
- **It is cancelled** as soon as there are no unsent orders.
- **With the app in the foreground it does not appear** (the app already shows “You have N unsent orders”).
- **Tapping it** opens “Pending to send” (after the fingerprint, if the app asks for it).
- On Android it arrives through the **“Unsent orders”** channel (it can be muted in the phone's settings).

**The permission**: the **first time an order is saved offline** (“Save to send”), if the phone still allows asking, the app explains: **“If an order stays on the phone, the app will remind you to send it (every 2 hours, from 8:00 a.m. to 8:00 p.m.) and will let you know if one needs your attention. The reminder works even without signal. Allow notifications?”** with **“Not now”** and **“Allow notifications”** (and then the system asks). It is explained only once.

### 12.4 “An order needs your attention”

- **When**: when an automatic sync (with the app in the foreground or in the background) leaves an order “Needs attention”: not enough inventory at the office, a price that went up, the client blocked or with overdue invoices, the office edited or cancelled the order, etc.
- **Text**: **“An order needs your attention”** — “{client}: {reason}. Tap to see what happened and what to do.” (with several: “N orders need your attention” — “Tap to see what happened with each one and what to do.”).
- **Only once per order and revision**: if it is fixed and the new revision fails again, it notifies again; “Retry” without changing anything that fails the same way does **not** repeat the notice.
- **It does not ring** if the seller is looking at “Pending to send” or if they tapped “Sync” (they are already looking at it).
- **Tapping it** opens that company's “Pending to send”; the reason and options are those in section 11.6 (for example, inventory: “Keep N (what is available)”, “Leave the missing amount on backorder” or “Remove SKU from the order”).

### 12.5 When it syncs (summary)

| Moment | What it does |
|---|---|
| On opening the app and on signing in | Uploads what is pending (CHECK; or SUBMIT with `SESSION` in WINDOW) and recalculates the reminder |
| When the app comes back to the foreground | Same as on opening |
| When the signal comes back | **Restarts the wait** (backoff) of the ones that did not arrive and uploads right away |
| Every 15 minutes with the app in the foreground | Uploads what is due, respecting the wait |
| “Save to send” and after fixing, with signal | Uploads that order so the server checks it |
| “Sync” | One confirmation for all ready orders (SUBMIT, section 11.4) |
| With the app closed | Whatever the system allows: background task, **CHECK only** (section 12.2); since Batch 278, orders signed with the phone are requested (section 14) |

The wait between automatic attempts is that of Batch 268 (30 s, 1, 2, 5, 15 and 30 minutes); when the signal comes back it starts over.

### 12.6 “Last sync: X ago” and the more-than-6-hours notice

In the “Pending to send” box:

- **“Last sync: X ago (date and time)”**: the last time the server **answered** (it is saved on the phone: it shows even if the app was closed). If the background task did it, below it says **“Done by the phone in the background, with the app closed.”**. If never: “Last sync: not yet (no orders have reached the server from this phone).”.
- **“Last attempt: time”** with the result and the reason, when the last attempt did not arrive (for example, without signal).
- **More-than-6-hours notice** (amber border): if there are orders waiting for signal (“Pending to send” or “Needs confirmation”) and **more than 6 hours** passed since the last good sync (or since the oldest one was taken, if that was later): **“Some orders have been unsent for more than 6 h”** — “Open the app with signal to send them. With the app closed the phone does not always upload them (on iPhone almost never): before ending the day, open the app where there is signal.”. Orders that “Need attention” do not count for this notice (they wait for the seller, not for the signal).
- **Notifications turned off**: if the phone does not allow the app's notifications and there are unsent orders: “The app notifications are turned off: you will not get the unsent orders reminder or the notice when an order needs your attention.” with **“Turn on notifications”** (if the system still allows asking) or **“Open phone settings”**.

![No signal for 8 hours: “7 h ago”, done in the background, and the more-than-6-hours notice](frontend/img/l270-app-pendientes-atrasados-en-light.png)

![The signal came back: one “Needs attention” for inventory (and the local notice) and “just now”](frontend/img/l270-app-pendientes-atencion-en-light.png)

### 12.7 The practical rule of the day

1. During the day, take orders as usual; with signal they upload by themselves.
2. If **“You have N unsent orders”** rings, open the app **where there is signal** (nothing else is needed: when opened they upload by themselves in CHECK).
3. If **“An order needs your attention”** rings, tap it and fix it (section 11.6).
4. **Before ending the day**: open the app with signal, go to “Pending to send”, tap **“Sync”** and confirm once to **request** the ones that say “Needs confirmation”. The background never requests. Orders signed with the registered phone (Batch 278) do not need this step: they upload and are requested on their own, but it is worth opening the app with signal to check that they went out.

### 12.8 App messages (Batch 270)

| Message | Where and when |
|---|---|
| “Unsent orders” — “You have N unsent orders: open the app to send them.” (with one: “You have 1 unsent order: open the app to send it.”) | Local reminder, every 2 h from 8:00 to 20:00 |
| “An order needs your attention” — “{client}: {reason}. Tap to see what happened and what to do.” | Local notice after an automatic sync |
| “N orders need your attention” — “Tap to see what happened with each one and what to do.” | Same, with several orders at once |
| “Unsent order notifications” — “If an order stays on the phone, …” with “Not now” / “Allow notifications” | The first time an order is saved offline |
| “Last sync: X ago (date)” / “… not yet …” / “Done by the phone in the background, with the app closed.” | “Pending to send” box |
| “Last attempt: time” | Box, when the last attempt did not arrive |
| “Some orders have been unsent for more than 6 h” — “Open the app with signal to send them. …” | “Pending to send”, more than 6 h without syncing with orders waiting for signal |
| “The app notifications are turned off: …” with “Turn on notifications” / “Open phone settings” | “Pending to send”, without notifications permission |

### 12.9 Frequent cases (Batch 270)

- **I have an iPhone and the orders did not upload by themselves with the app closed**: that is normal; iOS decides whether and when the task runs and may not run it. Open the app with signal: they upload by themselves on opening.
- **I closed the app by swiping it away and nothing runs in the background anymore**: on iPhone, closing the app by hand turns the task off until it is opened again. The already scheduled reminder **does** ring.
- **The reminder does not reach me**: check that the app's notifications are allowed (“Pending to send” shows the notice with “Open phone settings”) and that it is not night time (only from 8:00 to 20:00). With the app in the foreground it does not appear.
- **I got “An order needs your attention” and I had already fixed it in the app**: the notice is from the sync that left it that way; open “Pending to send” to see its current state.
- **The order says “Needs confirmation” since the morning**: the background only uploads drafts; to request it tap “Sync” and confirm.
- **“Last sync: 7 h ago” but I had signal**: with the app closed the phone does not always sync; open the app with signal and it catches up.
- **Does the background use battery?**: very little: it is only requested while there are orders to upload, the system runs it when it suits it and with nothing to upload it finishes right away.
- **Support wants to know whether the background ran on a phone**: “Pending to send” says “Done by the phone in the background” when the last good one was from the task; the server does not store per device when the last sync was.

**Sale by pack per client (Batch 276, 2026-12-30).** The “Sold by pack only” rule goes with the price, so the download carries it resolved: each product in `products` carries the rule of the **general** price (`sellByPack`, `salePackQty`; `packQty` is the units of the sale pack or, without a rule, those of the dispatch pack) and each row of `prices` carries the rule of **that client's** price, which replaces the product's. A product whose rule for a client differs from the general one downloads its row even if the price is the same. The new app stores the version of what was downloaded: what was downloaded before this date is downloaded again **in full** as soon as there is signal; meanwhile the product's rule applies. An **earlier APK** does not know the per-client rule and uses the general one: if it does not match, the server rejects the order on sync with “The quantity of {SKU} must be a multiple of {N} (pack of {N} units). For example: {N}, {2N}, {3N}.” and the quantity is corrected in “Pending to send”.

## 13. Pack price of the offer, offline (Batch 277, 2026-12-30)

**What goes down to the phone.** The catalog download carries, with each price, the pack of the offer that gave it:

| Datum | Where it comes | What it is |
|---|---|---|
| `packQty` | Products and prices per client | The units of the offer pack (when there is a `packPrice`) |
| `packPrice` | Products and prices per client | The total price of the pack (empty = no pack price) |
| `packOnly` | Products and prices per client | It is sold by pack only |

The ones on the price per client replace those of the product: each client sees the pack of **the offer that won for it**.

**What the app does offline.** It calculates the pack discount and the net with the same math as the server, and the sales tax on the net. The order saved on the phone shows amount, pack savings and total.

**What happens on sync.** The server **calculates the order again** with the offer in effect at that moment. The app sends the pack it calculated with (`expectedPackQty`, `expectedPackPrice`) and the server compares the **net** of each line:

| Situation on sync | Result |
|---|---|
| The offer is still the same | The same net the app showed |
| The offer pack changed or the offer ended | The order goes in at today's price and the usual price-change notice appears (went up or down), comparing the net. It does not stop the order |
| The app is an earlier version (it does not send its pack) and the server applies the discount | The line “went down”: a notice that does not stop it |
| The product is “by pack only” and the quantity is not a multiple | 400 with the multiples message, as in [section 8](#8-messages-and-http-codes) |

**When the app is updated**, the downloaded catalog is downloaded in full again (the version of the stored catalog changed), so that it brings the packs.

**What was tested.** The app's math against the server's, through its rules (same net online and offline). **It was not tested on a phone or an emulator**: the real sync is still to be tested.

## 14. The phone key: offline orders that upload and are requested on their own (Batch 278, 2026-12-30)

Batch 278 (2026-12-30), Luis's request: orders taken without signal should **upload on their own**, without the seller having to open the app and tap “Sync”. Until now they uploaded as drafts and **requesting** them needed the seller's confirmation in “Pending to send” (section 11.4).

**In one sentence:** the seller **registers their phone once** with their password; from then on, every order saved offline is **signed on the phone** with their fingerprint (or with an app PIN if the phone has no fingerprint), and the server accepts that signature as the confirmation: the order **uploads and is requested on its own** when there is signal.

### 14.1 Who can

| What | Permission | Module |
|---|---|---|
| Register the phone, view and remove your own phones | `sales.create` **and** `sales.offline` | `SALES_ORDERS` |
| View and remove the phones of another person of the company (user record on the web) | `admin.users` | `SALES_ORDERS` |

There are no new permissions. Registration is **per company**: whoever takes offline orders in two companies registers the phone in both, with the same password and in a single step.

### 14.2 Registering the phone (once)

- **Where**: **Profile → “This phone” → “Register this phone”**. The app also offers it a few seconds after signing in, with signal, if the registration is missing: **“Register this phone to sign orders”**, with **“Not now”** (it does not offer it again for 7 days) and **“Register”**. “Pending to send” reminds you: “Register this phone so your orders upload on their own, without confirming here.”
- **What it asks for**: the **password** you sign in to Teikem with (and the MFA code, if the company or the membership require it). It needs **signal**.
- **Phone with fingerprint or face**: “It is protected with this phone's fingerprint or face: you will be asked for it when you save each order.” Before registering, the app asks for the fingerprint once to check that it works.
- **Phone without fingerprint or face**: “This phone has no fingerprint or face set up: choose an app PIN of 4 to 6 digits. You will be asked for it when you save each order.” The PIN is typed twice. It belongs **only to this app and this phone**: it is not the phone's PIN or the Teikem password.
- **When it finishes**: “Done: this phone now signs your orders. The ones you save offline will upload on their own.”

![The offer after signing in: “Register this phone to sign orders”](frontend/img/l278-app-oferta.png)

![Registering a phone with fingerprint: only the password](frontend/img/l278-app-registro-huella.png)

![Registering a phone without fingerprint: the password and the app PIN, twice](frontend/img/l278-app-registro-pin.png)

**What is stored and where.** The phone creates a **key** with two parts. The private part stays in the phone's secure storage (Keychain on iPhone, Keystore on Android) and **never leaves it**; the public part goes to the server. The password **is not stored**. Of the PIN only a derived value is kept, which does not let anyone read it.

### 14.3 Taking an offline order with the phone registered

1. The order is taken as always (section 10.4).
2. On tapping **“Save to send”**, the app asks for the **fingerprint** (or face) or opens **“Sign the order with your PIN”**.
3. The order is left **“Signed with this phone”**: “It uploads and is requested on its own when there is signal; there is no need to open "Pending to send". If you edit it, you will be asked to sign it again.”
4. When there is signal, the app uploads it and the server **requests** it: it reserves, sends the order email only once and leaves in the history “Requested with the signature of the phone {phone name}.”. The phone notifies **“Order {number} sent”** — “{client}: it was requested on its own with this phone's signature.”

- **The signature does not expire.** An order signed on Monday without signal is requested on Wednesday, when the phone has signal again, as long as the key is still registered.
- **If the order is edited**, the signature stops being valid and the app asks you to sign again.
- **Unsigned orders** (taken before registering the phone, or the fingerprint was not confirmed): “Pending to send” shows **“Sign N order(s) so they upload on their own”**. They can also be requested as before, with “Sync” and one confirmation.
- **The server still decides everything else.** A signed order that lacks stock, credit, the client's drawn signature or has a price that went up is left “Needs attention”, just like an unsigned one (section 11.6).

![“Sign the order with your PIN”](frontend/img/l278-app-pin-firmar.png)

![Wrong PIN: “Wrong PIN. You have 4 attempt(s) left.”](frontend/img/l278-app-pin-incorrecto.png)

![“Pending to send” after it uploaded on its own: “Sent · OV-…”](frontend/img/l278-app-pendientes-enviado.png)

![An unsigned order: “Sign 1 order(s) so they upload on their own”](frontend/img/l278-app-pendientes-sin-firmar.png)

### 14.4 The PIN, “Change PIN” and “Remove registration”

- **5 wrong PINs in a row erase the registration**: “You got the PIN wrong 5 times: this phone's registration was erased. Tap "Save to send" again: the order will be saved and confirmed in "Pending to send". To have them upload on their own again, register the phone in Profile.” The order **is not lost**. A correct PIN sets the counter back to zero.
- **“Change PIN”** (Profile → “This phone”): it asks for the password and the new PIN. “Orders already signed remain valid.”
- **“Remove registration”**: “This phone will stop signing orders: the pending ones will have to be confirmed in "Pending to send".” Without signal it is removed on the phone and, on the server, as soon as there is signal.
- **I forgot the PIN**: it cannot be recovered, but “Change PIN” asks for the password, not the previous PIN. If you already got it wrong 5 times, register the phone again.

![Profile → “This phone”, registered with fingerprint](frontend/img/l278-app-panel-huella.png)

![Profile → “This phone”, registered with PIN: “Change PIN” and “Remove registration”](frontend/img/l278-app-panel-pin.png)

### 14.5 When the registration stops being valid

The registration **does not expire**. It stops being valid when:

| What happens | Who | What the seller sees |
|---|---|---|
| The person's **password** is changed or reset | Automatic (all their phones, in all their companies) | Their pending signed orders do not go in: “This phone's key is no longer valid” |
| The person's account is **deactivated** | Automatic (all their companies) | Same |
| The person **stops being an active member** of the company | Automatic (that company only) | Same |
| “Remove registration” on the phone | The seller | The phone stops signing |
| “Remove” in the user record (web) | Whoever has `admin.users` | Same as when the password changes |
| The same phone is registered again | The seller | The previous registration is replaced |
| 5 wrong PINs in a row | The phone | Section 14.4 |

The server never deletes the registration: it marks it as removed, with the reason and the date, and it stays in the audit log (entity “Phone registered to sign orders”) and in the security activity (`sales_device_key_registered`, `sales_device_key_revoked`).

**On the web — “Phones that sign orders”.** System → Roles and users → Users → **Edit** the person. The block lists each phone with its name, the protection (**Fingerprint** or **PIN**) and “Since {date}”, with the **Remove** button. With no phones it says “No registered phones.”. A phone can only be registered **from the phone**. It is shown with `admin.users` and the Sales orders module.

![The user record on the web with its registered phone and “Remove”](frontend/img/l278-web-telefonos.png)

### 14.6 When the server does not accept the signature

The order **is not lost**: it stays as a draft “Needs confirmation” and the app says “The server did not accept this phone's signature, so the order did not upload on its own. Confirm it with your password or fingerprint to send it.” with **“Confirm and send”** and, if needed, **“Register this phone”**.

| Code | Server message | What to do |
|---|---|---|
| `device_signature_invalid` | “The phone's signature does not match this order: confirm it with your password or fingerprint.” | “Confirm and send” |
| `device_key_revoked` | “This phone's key is no longer valid: register it again or confirm the order with your password or fingerprint.” | Register the phone again (it happens when the password changes or the office removed the registration) or “Confirm and send” |
| `device_key_not_registered` | “This phone is not registered to sign your orders: register it or confirm the order with your password or fingerprint.” | Register the phone or “Confirm and send” |
| `confirmation_required` | “Confirm sending this order with your password or fingerprint.” | “Confirm and send” (the order went unsigned in an upload without confirmation) |

![“Pending to send”: the order the server did not accept, with the reason](frontend/img/l278-app-rechazo-lista.png)

![The detail: “Confirm and send” or “Register this phone”](frontend/img/l278-app-rechazo-hoja.png)

### 14.7 Limits you need to know

1. **With the app fully closed, the upload is not guaranteed.** It is done by the background task of section 12.2: on Android the system runs it every 15 minutes or more, and battery saving can hold it back; on iPhone the system decides whether and when to run it, and may not run it. **With the app open, or on opening it with signal, it always uploads.** The “You have N unsent orders” reminder still sounds.
2. **The app's session must be alive.** The key does not expire, but the app needs its session to talk to the server. If the session expired or was closed, the orders wait on the phone until the seller signs in again.
3. **The signature covers the client, the products and the quantities** (also what is “pending confirmation”), plus the company, the person and the order's revision. **It does not cover** the payment method, the delivery, the notes or the prices: that data travels with the order and the server validates it as always, but it is not part of what is signed.
4. **If the phone is lost or changes hands, it must be removed from the list** (user record on the web, or change the person's password). While it stays on the list, whoever has the phone and passes the fingerprint or knows the PIN can send orders in that person's name.
5. **The server cannot check how the phone protects its key.** “Fingerprint” or “PIN” is what the phone declares when it registers.
6. **None of this has been tested on a real phone yet.** The server, the app's rules and the screens in a visual walkthrough with a simulated server were tested. Still to be tested on iPhone and on Android: the registration, the fingerprint, the secure storage and the background upload.

### 14.8 How to use it (API)

| Action | Call | Permission |
|---|---|---|
| Register the phone | `POST /api/v1/sales-orders/device-keys` `{ "password": "…", "mfaCode": "123456", "deviceId": "…", "deviceName": "…", "publicKey": "…", "protection": "BIOMETRIC" }` → 200 `{ publicId, deviceId, deviceName, protection, createdAtUtc }` | `sales.create` and `sales.offline` |
| My active phones | `GET /api/v1/sales-orders/device-keys` | `sales.create` and `sales.offline` |
| Remove one of mine | `DELETE /api/v1/sales-orders/device-keys/{publicId}` → 204 | `sales.create` and `sales.offline` |
| A user's phones | `GET /api/v1/users/{userId}/sales-device-keys` | `admin.users` |
| Remove a user's phone | `DELETE /api/v1/users/{userId}/sales-device-keys/{publicId}` → 204 | `admin.users` |
| Upload a signed order | `POST /api/v1/sync/sales/orders` with `deviceSignature: { deviceId, signedAtUtc, signature }` on the order | `sales.create` and `sales.offline` |

- `publicKey`: ECDSA P-256, SPKI in base64. `protection`: `BIOMETRIC` or `PIN`. Registering the same `deviceId` again removes the previous registration.
- With a valid signature the order is requested in SUBMIT mode without `auth`; in CHECK mode the signature is ignored. The order is left with `submittedWithAuth = DEVICE_KEY`.
- Resending an order that was already requested answers `ACCEPTED` without duplicating it. An upload with a wrong `auth` fails as a whole, as before.
- The signature is ECDSA P-256 with SHA-256, IEEE P1363 format (64 bytes) in base64, over this text (one `line:` line per product, in the order's sequence; quantities with three decimals). The server builds the text with **what was saved** on the order, not with what arrived in the request:

```
TEIKEM-SALES-ORDER-V1
tenant:{company id}
user:{person id}
order:{clientOrderKey}
revision:{revision}
client:{clientPublicId}
line:{productPublicId}:{quantity}:{pending confirmation}
signedAt:{signedAtUtc}
```

### 14.9 Messages and HTTP codes

| Situation | Exact message | HTTP |
|---|---|---|
| Registering without a password | `Enter your password to register the phone.` | 400 (`password`) |
| Registering with the wrong password (counts toward the account lockout) | `Incorrect password.` | 400 (`password`) |
| Registering with the wrong MFA code or without it (when it is asked) | `Invalid MFA code.` | 400 (`mfaCode`) |
| No phone identifier, or longer than 100 characters | `Enter the phone identifier (up to 100 characters).` | 400 (`deviceId`) |
| No phone name, or longer than 100 characters | `Enter the phone name (up to 100 characters).` | 400 (`deviceName`) |
| The public key is not valid | `The phone's public key is not valid: ECDSA P-256 is expected (SPKI in base64).` | 400 (`publicKey`) |
| Unknown protection | `The key protection must be BIOMETRIC or PIN.` | 400 (`protection`) |
| Two registrations of the same phone at once | `The phone was registered from somewhere else at the same time: try again.` | 409 |
| Removing a phone that does not exist, is not yours or was already removed | `Phone key not found.` | 404 |

App messages (on the phone, no HTTP code):

| Message | When |
|---|---|
| “Enter your password.” | Registering or changing the PIN without typing the password |
| “The PIN must have 4 to 6 digits.” / “The PIN only takes numbers.” / “The two PINs do not match.” | When choosing the PIN |
| “The fingerprint was not confirmed: the phone was not registered.” | The fingerprint was cancelled when registering |
| “No signal: registering the phone needs a connection.” | Registering without signal |
| “The key could not be saved on this phone. Try again.” | The phone's secure storage failed |
| “The phone could not be registered. Try again.” | Another error when registering |
| “Wrong PIN. You have N attempt(s) left.” | Wrong PIN when signing |
| “You got the PIN wrong 5 times: this phone's registration was erased. …” | Fifth wrong PIN in a row |
| “It is not registered in one of your companies yet: orders for those companies are confirmed in "Pending to send".” | Profile, with the phone registered only in some companies (“Register in the missing companies”) |
| “Registration removed: this phone no longer signs orders.” / “Registration removed on the phone; it will be removed on the server as soon as there is signal.” | After “Remove registration” |

### 14.10 Frequent cases

- **I registered the phone and an order is still “Needs confirmation”**: it was saved before registering, or the fingerprint was not confirmed. Tap “Sign N order(s) so they upload on their own”.
- **I changed my password and the orders stopped uploading on their own**: changing the password removes all your phones. Register it again; the pending orders are confirmed with “Confirm and send”.
- **I had a fingerprint on the phone and removed it**: the phone can no longer sign. The order is saved unsigned and the app offers to register again (it will use a PIN).
- **I changed phones**: register the new one and ask for the old one to be removed from your record.
- **Another person signed in to the app on my phone**: the registration belongs to one person. For them the phone counts as not registered, and if they register it, it replaces yours.
- **For support.** Table `SalesDeviceKey` (one active per company, person and phone: `UX_SalesDeviceKey_Active`; `RevokedReason`: `REPLACED`, `USER`, `ADMIN`, `PASSWORD_CHANGED`, `USER_DISABLED`, `MEMBERSHIP`). Rules in `SalesDeviceKeyRules`; the signature check in `SalesOfflinePushService`.
