# 75 — Offline sales: the seller's download and order upload (server)

<!-- kemi:staff -->

Batch 266 (2026-12-09). First part of the **offline sales order** (Batches 266 to 268, design in `docs/lote266-267-268-diseno.md`). This chapter covers the **server**: what the seller's app downloads to take orders without signal and how the server receives those orders when the signal comes back. The app screens (download, “Pending to send”, “Sync”) arrive with Batches 267 and 268; today the app does not change.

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
