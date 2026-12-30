# 67 — Client portal: My orders (sales orders)
<!-- kemi:portal -->

> Batch 255 (2026-12-04). This is what the client's person sees in their portal (app and web): the list of **their orders** (the sales orders the company's staff registers for them) and the detail of each one. It belongs to the portal of **every** company: it shows for the portal user of any company that has the **Sales orders** module (`SALES_ORDERS`) in addition to **Client portal** (`CLIENT_PORTAL`). Everything is **for the session's client** and it is **read-only**: the client views, and does not create or change orders from here.

## 1. Where it is and who sees it

- **My orders** appears in the portal bar (on the phone, the **Orders** tab, next to Home, Shipments, Warehouse, Reports, Notices, Messages and Settings). If the company does not have the sales orders module, the section does not appear.
- If the company only has sales orders (no shipments or warehouse), the portal opens straight on **My orders**.
- **Any client access** sees it, including the **read-only** one. The **consignee with their own access** does not see it (they only have Shipments, Notices, Messages and Settings).
- It shows **only the orders of their client**. If the person has access to several clients, they switch client in Settings and the list changes. An order of another client or of another company answers «not found», just like one that does not exist.

## 2. The «My orders» list

| Field | What it shows |
|---|---|
| Order | The order number (for example OV-00012) |
| Date | The day the order was placed |
| Required | The date the client needs it, if one was given |
| Lines | How many different products it carries |
| Total | Subtotal, tax and shipping (with its tax), all together |
| Status | Requested, Partially shipped, Shipped or Cancelled |

- **Search box:** by order number or by the SKU or name of a product it carries. It waits until you stop typing.
- **Status:** All, Requested, Partially shipped, Shipped, Cancelled.
- **Date:** the same date filter as the rest of the portal (Today, Yesterday, Last 7 days, This week, Last week, Last 30 days, This month, Last month, This year, Custom with From and To); it filters by the order date.
- The newest come first. «Load more» brings 20 more. The table footer says how many are shown out of how many there are.
- **Export** (Excel, CSV and PDF on the web; CSV on the phone) downloads **everything that meets the filter**, not just what is on screen, and the file says which search, status and dates were applied.
- **Drafts** (the order the salesperson is still putting together) are **never** shown.

![The «My orders» list](frontend/img/l255-portal-mis-pedidos-lista.png)

## 3. The order detail

It opens when you tap an order. It brings:

- The **number**, the **status** and, if there are products left to supply, the «Items on backorder» mark.
- The order and required dates, and the consignee («Deliver to») if the order is for delivery.
- If the order is an **addition** to another (a complementary order), «Addition to order OV-…».
- **Products:** SKU, product, **Ordered**, **Shipped** and **To ship** (what has already left and what is missing), the price and the amount of each line. A line closed short no longer waits: it says 0 to ship. Lines that a modification removed do not appear.
- **Totals:** subtotal, tax, shipping (if any, with its tax) and total.
- **Order history:** each status it went through and when. The draft does not count; internal comments and who made the change are never shown.
- **Invoices for this order:** the **issued** invoices that include something from the order; tapping one opens it in **My invoices**. It only appears if the company has the Billing module. Invoice drafts are not shown.

![An order detail](frontend/img/l255-portal-mis-pedidos-ficha.png)

### Statuses the client sees

| Status | What it means for the client | How it advances (staff does it) |
|---|---|---|
| Requested | The order is validated and the stock reserved; the warehouse is preparing it | The salesperson requests it |
| Partially shipped | Part of it has left; the rest is still to be supplied | The warehouse dispatches part of the lines |
| Shipped | Everything left (or what was missing was closed) | The warehouse dispatches what is missing |
| Cancelled | The order was cancelled | The company cancels it |

The portal **does not change** any status: all it does is show today's state and its history.

### What the client never sees

The salesperson, the sales route, the warehouse, internal notes, the comments on status changes, the origin of the price (lists, offers or chains), lots and positions, kit components, whether the order is urgent or from a new client pending approval, and modifications in progress.

## 4. Frequent cases

- **I just placed the order and it does not show.** If the salesperson left it as a draft, the client does not see it until it is **requested**.
- **A product of my order is missing.** A line removed by a modification is not shown. If that is not the case, write to the team in Messages with the order number.
- **The total is not the sum of the lines.** The total includes tax and the shipping charge (with its tax); the detail shows them separately.
- **«To ship» says 0 but not everything arrived.** The line was closed short: the company considered what was missing finished. Ask the team through Messages.
- **I do not see «My orders» in the menu.** Your company does not have sales orders turned on, or you signed in with a consignee access.

## 5. For staff: endpoints, security and what was tested
<!-- kemi:staff -->

| What | Route | Who | Detail |
|---|---|---|---|
| List | `GET /api/v1/portal/sales-orders` | portal session with active access to a client; modules `CLIENT_PORTAL` and `SALES_ORDERS` | `search`, `status` (REQUESTED, PARTIAL, SHIPPED, CANCELLED), `from`/`to` (order date, inclusive), `sort` (date, number, status, total) and `desc` (yes by default), `skip`/`take` (maximum 100) |
| Detail | `GET /api/v1/portal/sales-orders/{publicId}` | same | lines, totals, history and issued invoices |
| Menu | `GET /api/v1/portal/me` → `capabilities.salesOrders` | same | `true` if the session's company has `SALES_ORDERS` |

- The client **always** comes from the session (claim `cid`); never from the request. In addition to the global company and client filter, every read requires `ClientId` and `TenantId` again.
- There is no permission of its own: it is read-only and any client role sees it (ADMIN, OPERATOR and READ-ONLY). A staff session or a consignee with their own access gets 403 `portal_scope`. There is no POST, PUT or DELETE (405).
- Errors: 404 «Sales order not found.» (of another client, of another company, a draft or nonexistent: the **same** answer); 403 «The 'SALES_ORDERS' module is not enabled for this company.» (`module_disabled`); 403 «The user does not have active access to the portal.» (session without a client); 401 without a session.
- Tests: `PortalSalesOrderServiceTests` (logic), `PortalSalesOrderSqlTests` (real SQL Server: isolation between clients and between companies, hidden draft, module off, case-insensitive search) and, in `app-cliente`, `SalesOrders.test.tsx` and `capabilities.test.ts`.

## 6. The pack discount on my order

Some products have a special price when bought by the pack (for example, 3 for $5.00 instead of $2.00 each). If your order has any, the order detail shows it:

- **Products:** besides the price and the **Amount** (quantity × price), the **Pack discount** and **Net** columns appear. The net is what you pay for that product, before tax.
- On the phone, each product says “7 × $2.00 = $14.00” and below it “Pack discount −$2.00 · Net $12.00”.
- **Totals:** before the subtotal come **Amount** and **Pack discount**. The subtotal already has the discount subtracted and tax is calculated on it.

| Quantity | Amount | Pack discount | Net |
|---|---|---|---|
| 7 at $2.00, with 3 for $5.00 | $14.00 | −$2.00 (2 packs) | $12.00 |

- The discount is for **full packs**: the units left over go at the regular price. That is why 7 units cost $12.00 and not $14.00.
- An order without a discount looks as always.
- The discount shows the same on the invoice: [My invoices](37-portal-facturas-avisos-comprobante.md#8-the-pack-discount-on-my-invoice).
