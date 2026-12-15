# 70 — Authorizing sales to clients with overdue invoices: ask, authorize, reject, payment promise and limit

<!-- kemi:staff -->

Batch 258 (2026-12-08). Continues [chapter 69](69-cuentas-por-cobrar-y-morosidad.md). There, the company decides whether, when a client has overdue invoices, a new sales order **only warns** or **is blocked**. This chapter explains what the sales rep does when the order is blocked and who can **authorize** it: the rep **asks for authorization** (with a note), the order becomes **«Pending authorization»**, the people who authorize **receive a notice**, review it in a **queue** and **authorize** it (the order is requested automatically) or **reject** it (it goes back to draft with the reason). If nobody decides in time, it **expires** after 48 hours. Also: the **payment promise** (authorizing a client to buy up to a date and an amount) and each person's **authorization limit**.

## 1. What it is and who it is for

- **The sales rep** (web and mobile app): builds the order; if the client is blocked for overdue invoices and the rep has no permission to authorize, they press **«Ask for authorization»**. They can withdraw their request and see how it ended.
- **Whoever authorizes** (supervision, management, administration; `orders.overdue_override` permission): receives the notice, looks at the **«Pending authorization»** queue and decides. They can also give a client a **payment promise**.
- **The people on the client's route** (primary and backup): receive the notice even without the permission (4). It is only a notice: deciding takes the permission.
- **The company administrator:** sets each person's **authorization limit** (System → Roles & users) and the **expiry hours** (Settings).
- **Support:** sections 10 and 11 say which message appears and what to do.

Everything belongs to the **Sales orders** module (`SALES_ORDERS`). If the company does not have it turned on, none of this appears (403 `module_disabled`).

## 2. Permissions and module

| What | Permission | Who has it by default |
|---|---|---|
| Ask for authorization for an order, and see and withdraw **their own** requests | `sales.create` (the sales rep, order owner or with scope) | Sales, supervision, office |
| See the whole queue, open someone else's request, **authorize** and **reject** | `orders.overdue_override` («Authorize sales orders for clients with overdue invoices», from Batch 257) | The administrator and the roles that already had `orders.credit_override` |
| Withdraw another person's request | `orders.overdue_override` | Same as above |
| See a client's payment promises | `orders.overdue_override`, `sales.analysis.view` or `sales.analysis.manage` | Whoever already sees sales analysis |
| Give or revoke a payment promise | `orders.overdue_override` | Same as above |
| Set, change or remove a person's **limit** | `admin.users` | The company administrator |
| Change the expiry hours | `admin.tenant` | The company administrator |

- **There are no new permissions** in this batch: it uses those from Batch 257 and the usual ones.
- The **«Pending authorization»** tab is shown to whoever has `orders.overdue_override` **or** `sales.create`. Without `orders.overdue_override` only **their own** requests are visible.
- A user without the permission who calls the API gets 403 «You do not have permission for this action.»; the server checks the permission again even if the button is not visible.

## 3. The whole flow, step by step

### 3.1 The block and «Ask for authorization»

1. The sales rep builds the order and presses **«Request and reserve»**. If the client is blocked (chapter 69, section 9.2), the window **«Request order OV-…»** appears with the overdue amount and the message «The client has 345.00 overdue (the oldest invoice is 90 days past due).» (422 `overdue_blocked`). Since the rep does not have the permission, there is **no** «Authorize and request» button; **«Ask for authorization»** appears instead.

![The order stopped for overdue invoices: the sales rep can ask for authorization](frontend/img/l258-web-bloqueo-pedir.png)

2. Pressing it opens **«Ask for authorization for order OV-…»**, with a **«Note for the authorizer (optional)»** (up to 500 characters; for example «The client pays on Friday») and the **«Ask for authorization»** button.

![The window to ask for authorization, with the note](frontend/img/l258-web-pedir-dialogo.png)

3. On sending: «Authorization requested for order OV-….» The order:
   - **stays as a draft** and **does not reserve inventory**;
   - carries the **«Pending authorization»** chip in the lists and in its window;
   - is **locked for editing and for requesting**: any attempt gives 409 «The order is awaiting authorization for overdue invoices: withdraw the request to edit or request it.»;
   - shows when it expires («Expires in 2 d 0 h»), who asked, when, the total and the note.

![The order pending authorization, with «Withdraw request»](frontend/img/l258-web-orden-pendiente.png)

- Authorization can only be requested if **the client is really blocked today** (409 «The client is not blocked for overdue invoices: request the order directly.» if not) and the order is a **draft with products** that is not an **addition** and has no pending request already.
- A **current payment promise** that **has enough room** for the order avoids the block (7): there is nothing to ask for. If the promise **does not have enough**, the block notice says so («The client has a current payment promise until …; $… is left, which is not enough for this order.») and authorization can be requested.
- If the sales rep presses «Request» again while the request is pending and the client is still blocked, the same 422 appears with a «Review the request» link (only for whoever authorizes); if the client is no longer blocked, the 409 above appears (the request must be withdrawn to be able to request the order).

### 3.2 The notice

When authorization is requested, the server notifies the people who authorize and the people on the client's route (4): «Order OV-… to authorize: {client} has overdue invoices», with who asked, the total, the overdue amount, the days of the oldest invoice, the note and when it expires. The notice carries a direct link to the request in the queue.

### 3.3 The «Pending authorization» queue

Whoever authorizes opens **Accounting → Sales → «Pending authorization»** (next to «Pending approval»). See section 5.

![The authorizer's queue](frontend/img/l258-web-cola-en-claro.png)

### 3.4 Authorizing

1. The authorizer taps the row (or **«Review»**): **«Authorization request · order OV-…»** opens with the request data, the client's overdue amount by age and its oldest overdue invoices (see 5.2).

![The request detail](frontend/img/l258-web-detalle.png)

2. They press **«Authorize»**. **«Authorize order OV-…»** opens: a **«Comment (optional)»** (it goes into the order history and the sales rep sees it), the checkbox **«Reserve what is available and leave the rest on backorder»** (if inventory is short) and the switch **«Also authorize {client} to sell until a date and an amount (payment promise)»** (7.4).
3. **«Continue»** → confirmation «Authorize and request order OV-…?»: «The $25.00 order for {client} will be requested even though it has $345.00 overdue.» (and, if the promise was selected, «Also, the client will be authorized to sell until 12/18/2026 for $900.00.»). **«Yes, authorize and request»**.

![The authorize and request confirmation](frontend/img/l258-web-autorizar-confirmar.png)

4. Result: «Order OV-… was authorized and requested.» The order **is requested automatically** with the usual rules (it **reserves inventory**), the request becomes **«Authorized»** and the order history says **«Overdue authorized by {authorizer} (requested by {sales rep}; overdue 345.00, the oldest invoice is 90 days past due)»**, followed by their comment if they wrote one. The sales rep receives the «authorized» notice.

![The order already requested, with who authorized it and their comment](frontend/img/l258-web-orden-autorizada.png)

- **If inventory is short** or the client's credit is exceeded, the order answers like any request (409 for shortage, or 422 for credit) and **nothing is written**: the request **stays pending**. The authorizer can select «Reserve what is available and leave the rest on backorder», or the sales rep can adjust the order by withdrawing the request.
- **If the order total exceeds the authorizer's limit**, they cannot authorize it (6): the **«Authorize»** button is greyed out, the row says **«Requires a higher limit»** and the request **stays pending for someone else**. They **can** reject it.

![A request over the viewer's limit: Authorize greyed out, Reject available](frontend/img/l258-web-tope-mayor.png)

- If the request **expired** in the meantime, 409 «The authorization request expired: the sales rep can ask for it again.» and the request becomes «Expired» (3.6).
- If someone else already decided it, 409 «The authorization request is no longer pending.»

### 3.5 Rejecting

1. In the detail, **«Reject»** opens **«Reject the authorization of order OV-…»** with **«Reason for the rejection»**: it is **required** (400 «Write the reason for the rejection.») and the sales rep receives it.

![Rejecting with its reason](frontend/img/l258-web-rechazar.png)

2. Result: «The request for order OV-… was rejected.» The request becomes **«Rejected»**; the order **goes back to an editable draft** and, in its window, the sales rep sees **«Authorization rejected by {name} on …»**, **«Reason: …»** and «The order is an editable draft again: fix it if needed and ask for authorization again when you request it.» They also receive the «rejected» notice.

![The sales rep sees the reason for the rejection](frontend/img/l258-web-orden-rechazada.png)

### 3.6 Withdrawing

- **The sales rep** presses **«Withdraw request»** on the order (web: «Withdraw the authorization request for order OV-…?»; app: «Withdraw the request?»). The request becomes **«Withdrawn»** and the order is editable again. To request it they will have to ask for authorization again (or the client must catch up).
- It can be withdrawn by **whoever asked** or **whoever authorizes** (`orders.overdue_override`). Anyone else: 403 «Only whoever asked for the authorization (or an authorizer) can withdraw it.»
- **Cancelling the order** also withdraws its pending request (it records «The order was cancelled.»).
- Withdrawing **sends no notice**.

### 3.7 Expiry: after 48 hours (configurable)

- A pending request **expires** **48 hours** after it was asked for (the company adjusts it from 1 to 720 hours, section 8). The expiry date is **fixed when the request is made** with the hours the setting has at that moment: changing the setting later does **not** move requests that are already pending.
- A **scheduled job** (**System → Scheduled jobs → «Expire overdue authorization requests»**, every 15 minutes) marks the overdue pending requests as **«Expired»** and notifies the sales rep: «Nobody resolved it in time. The order is back to draft: you can edit it or ask for the authorization again.» The job can be run by hand with «Run now», but it only expires what has already passed its deadline.
- If the job is off or the company does not have the sales module, nothing expires (the job answers «The sales orders module is off; nothing was done.»).
- Between the deadline and the job's run (up to about 15 minutes), an overdue request still looks «Pending», but whoever tries to **authorize it** gets the «expired» 409 and it is marked «Expired» at that moment.
- The order goes back to **an editable draft**; the sales rep can ask for authorization **again** (a new request is created).

![The expired order](frontend/img/l258-web-caducada.png)

### 3.8 Authorizing yourself (immediate authorization)

Whoever has `orders.overdue_override` **does not need to ask for authorization**: when their own order is blocked, they see **«Authorize and request»** (chapter 69, 9.2) and the order **is requested instantly**. **There is no request and no queue**: the comment stays in the history («Overdue authorized by {name} (overdue …, the oldest invoice is … days past due)», with their note) and the event in the security log, as always. What **does** change in this batch: the **order total is compared with their limit** (6); if it exceeds it, 422 `overdue_authorization_limit_exceeded` and the order stays as a draft.

## 4. Who receives the notice and through which channel

**«There is an order to authorize»** goes to:

1. **All active people of the company with the `orders.overdue_override` permission** (through their role or a direct permission); **and**
2. **The people on the client's route** (primary and backup of the client's effective route and its preferred sales rep), **whether or not they have the permission**.

- **No duplicates:** a person who is in both groups receives **one notice**, and two users with the **same email address** (ignoring upper/lower case and spaces) do not get the email twice either: the first one wins (the authorizers go first). A person without an email gets only the bell notice.
- **Channel:** the **bell** (notice inside Teikem) and **email**, through the usual notices mechanism. The first time, Teikem creates one rule per event in **System → Notification rules** («Sales: order to authorize (overdue)» and «Sales: overdue authorization resolved»), with the bell and email on; the administrator can adjust them (for example, turn email off). They are notices of a request or its answer: they cannot be muted.
- **The text comes out in each person's language** (Spanish or English) and with the company's money and date format.
- **The notice is not sent** if, when it goes out, the request is no longer pending (for example, it was withdrawn right away).
- **The sales rep** receives a notice when their request is **authorized**, **rejected** or **expired**, with the reason or what comes next. If the sales rep is no longer an active person of the company, no notice is sent.
- **The client is never notified.** In TEST, every email to an address that is not `@cerevelo.com` is redirected to `teikem@cerevelo.com` by design (it is not an error).
- If nobody has the permission and the client has no route people with an active user, the notice is logged as not sent («Nobody has the permission to authorize overdue invoices and the client has no route people with an active user.»): the request exists anyway and shows in the queue of whoever has the permission.

## 5. The «Pending authorization» queue

It opens in **Accounting → Sales → «Pending authorization» tab** (also from the notice link). At the top it says **«Your authorization limit: $500.00»** or **«You have no authorization limit (no cap).»**

### 5.1 The table

| Column | What it shows |
|---|---|
| **Order** | The order number (OV-…). |
| **Client** | The client name. |
| **Total** | The order total (with shipping and IVU) when it was asked for. |
| **Overdue** | What the client had overdue (the amount that counts, chapter 69) **when asked for**. |
| **Age** | The days of the oldest overdue invoice when asked for. |
| **Sales rep note** | The note they wrote when asking. |
| **Requested by** | Who asked and when. |
| **Expires in** | How long until it expires (for example «2 d 0 h», «5 h 30 min»); «Expired» if it has passed. |
| **Status** | **Pending**, **Authorized**, **Rejected**, **Expired** or **Withdrawn**; and, on the pending ones, **«You can authorize it»** (the total is within your limit) or **«Requires a higher limit»** (the total exceeds your limit: someone with a higher limit must authorize it). Whoever lacks the permission sees **«Awaiting authorization»** on their own. |

- **Filters:** the search box «Search by order or client», **Status** («Pending» by default, «All» and each status) and the **«Only the ones I asked for»** switch; **«Clear»**.
- **Order:** pending ones first, then the most recent.
- **«Export»** downloads the whole query (not just the page).
- Whoever lacks `orders.overdue_override` sees the same place but with **only their requests** and the text «Here you see the authorization requests you asked for and how they ended.» (screenshot: a sales rep's view).

![The queue as seen by a sales rep: only what they asked for](frontend/img/l258-web-cola-vendedora.png)

### 5.2 The detail

**Request data:** status and «Expires in», **Order** (link to its window), **Client**, **Order total** (today's; «When requested: …» if it changed), **Overdue when requested** and the days of the oldest, **Credit limit** («No limit» if none), **Your limit** (if you have one), **Requested by**, **Sales rep note**, and, once decided, **Decided by** and **Decision comment**. Below: the **«Client overdue today by age»** bar (current, 1–30, 31–60, 61–90, over 90 days), the **«Oldest overdue invoices»** with due date, days and balance (and their source: Reconciled, External), and the client's **current payment promise**, if any. Buttons: **Close**, **Reject**, **Authorize** (greyed out if over the limit).

## 6. The authorization limit per person

Each person with `orders.overdue_override` can have a **limit**: the maximum amount they can authorize.

- **Where it is set:** **System → Roles & users** → open the user («Edit user») → section **«Authorization limit for sales with overdue invoices»**: type the amount in **«New limit»** and press **«Save limit»** («Authorization limit saved.»), or **«Remove the limit»** («The limit was removed: the person has no cap.»). The section says «Current limit: $500.00» (or «No limit») and «Changed by {name} on …». The `admin.users` permission is required.

![The limit on the user's record](frontend/img/l258-web-usuario-tope.png)

- **No limit = no cap.** Whoever has no limit row can authorize any amount (so what was done in Batch 257 does not change).
- **The limit applies to each authorization, it is NOT a running total.** It is compared with **one** order or **one** promise at a time. It is not a budget that gets spent: authorizing many orders or promises for different clients **does not use it up**.
- **What is compared:**
  - when **authorizing an order** (approving a request or with «Authorize and request»): the **order total** (with shipping and IVU) against their limit;
  - when **giving a payment promise** (from the client record, the report or the checkbox when authorizing): the **promise amount** against their limit.
- **If it is exceeded:** 422 `overdue_authorization_limit_exceeded`: «The order total (750.00) exceeds your authorization limit (500.00). Ask someone with a higher limit.» (or «The promise total (900.00) exceeds …»). The amount comes out without a currency symbol. The request **stays pending** for someone else.
- **Orders that go through a current promise** are already authorized within its amount: they are **not** compared with any limit again; they only use up the promise.
- **An amount equal to the limit does go through** (only what is greater is rejected).
- Allowed values: greater than 0, up to 100,000,000, with two decimals (400 «The authorization limit must be greater than 0, up to 100,000,000, with two decimals.»). Changing and removing it is logged.
- The **viewer's own limit** appears in the queue, in the detail and in the promise dialogs.

## 7. The payment promise

A **payment promise** authorizes a client to buy **up to a date and up to an amount**, even with overdue invoices. While it is **current and has room**, that client's orders **go through without asking for authorization** and **use up** the amount.

### 7.1 The rules

- **The date and the amount are required** (there is no promise without an amount).
  - **Date («Until the date (inclusive)»):** from **today** and up to **365 days**. It is valid until the end of that day.
  - **Amount («Up to the amount»):** greater than 0, up to 100,000,000, with two decimals; **it cannot exceed the limit** of whoever gives it.
  - **Note (optional):** up to 500 characters.
- **Only one current promise per client.** Giving another promise **revokes the previous one** (it records «Replaced by another payment promise.») and the new one is compared with the full limit of whoever gives it. Everything is logged.
- **How it is used up:** an order goes through the promise if it is **current** and **what was already used + the order total does not exceed the amount**. When the order is requested, its total is **deducted** (atomically: if another order used the amount at that moment, the order stays blocked and reserves nothing). The order history says **«Authorized by the payment promise from {who gave it} (until 2026-12-18; used 25.00 of 300.00)»**. That client's orders that do not fit in what is left are blocked as usual (and authorization can be requested).
- **Cancelling the order does not give back** what was used up of the promise.
- **The promise given when authorizing a request is not used up by that order** (that order is already authorized by the request): it starts with $0 used.
- Statuses: **Current**, **Expired** (its date passed) and **Revoked**.
- A promise only covers **that client**: only that client's orders use it up.

### 7.2 From the client record

The client record has a collapsible **«Payment promise»** panel (closed it says «Current until …: … left» or «No current payment promise»). Open it shows the current promise (date, amount, used, left, who gave it and when, note), the **promise history** (Until, Status, Amount, Used, Given by, Note, Revoked by) and the **«Authorize selling until…»** and **«Revoke»** buttons.

![The «Payment promise» panel on the client record](frontend/img/l258-web-promesa.png)

**«Authorize selling until…»** opens «Authorize selling to {client}» with the date, the amount and the note. If the client already had a current one, it warns: «It already has a promise current until … for … (… left): the new one replaces it.» If the amount exceeds your limit, the window says so («exceeds your limit of $500.00»). On saving: «{client} is now authorized to sell with the payment promise.»

![Giving a payment promise](frontend/img/l258-web-promesa-dar.png)

### 7.3 From the Receivables report

In **Analysis → Sales analysis → Receivables**, when opening a client's detail, whoever has `orders.overdue_override` sees the **«Authorize selling»** button, which opens the same window; if the client already has a current promise, the detail shows it («Payment promise current until … for …; … left.»).

![Authorize selling from the Receivables report (the current promise warning that the new one replaces it)](frontend/img/l258-web-morosidad-autorizar.png)

### 7.4 When authorizing an order (the checkbox)

In the authorize dialog (3.4) the switch **«Also authorize {client} to sell until a date and an amount (payment promise)»** opens the date and the amount (required; the amount against your limit). It is created in the **same operation** that authorizes the order: if anything fails (for example, the promise exceeds the limit), **nothing is authorized** and the request stays pending.

![Authorizing with the payment promise selected; the amount exceeds the limit](frontend/img/l258-web-autorizar-tope.png)

### 7.5 Revoking

**«Revoke»** opens «Revoke the payment promise?»: «The promise current until … (… left) stops counting now: the client's new orders need authorization again.» The **«Reason (optional)»** is saved. On revoking: «The payment promise was revoked.» Revoking it again: 409 «The payment promise was already revoked.» Orders already requested with that promise do not change.

## 8. Settings: hours for a request to expire

**System → Settings → Operations → Sales → «Clients with overdue invoices» → «Hours for an authorization request to expire»** (`admin.tenant` permission): from **1 to 720** hours, **48** by default. Out of range: the screen says «Enter a whole number of hours between 1 and 720.» and the server 400 «The hours for an authorization request to expire go from 1 to 720.» It applies to requests **asked for from then on** (3.7).

![The expiry hours setting](frontend/img/l258-web-ajustes-caducidad.png)

## 9. In the mobile app

In **New order** (step 4, «Authorization»), if the server stops the order for overdue invoices and the person does **not** have the permission to authorize:

1. **«Client with overdue invoices»** appears with the server message and, if the client has a promise that is not enough, its notice («The client has a payment promise valid until …; … is left, which is not enough for this order.»). With the explanation: «You can ask someone who authorizes overdue balances to approve it. While you wait, the order stays as a draft: it does not reserve stock and cannot be edited (you can withdraw the request).»

![In the app: the order stopped, with «Request authorization»](frontend/img/l258-app-bloqueo-pedir-en-light.png)

2. **«Request authorization»** opens the **«Note for the approver (optional)»** (up to 500 characters) with **«Send»** and **«Cancel»**.

![The note when asking for authorization in the app](frontend/img/l258-app-nota-en-light.png)

3. On sending: **«Request sent; we will let you know when it is authorized.»** («Order OV-…: it stays as a draft, without reserving stock, until it is authorized or rejected.»; **«Got it»**).

![The request sent](frontend/img/l258-app-enviada-en-light.png)

4. In **Orders** (the list) each order shows its state: **«Awaiting authorization · Expires in 20 h»** with **«View the request ›»**; **«Authorization rejected»** with the **«Reason: …»** and **«Continue this order ›»**; or **«Request expired»** («It expired without an answer.»).

![The order list with the three states](frontend/img/l258-app-lista-en-light.png)

5. Opening a pending order: «It cannot be edited while it awaits authorization: that way the approver reviews exactly this order. If you need to change it, withdraw the request.», **«Your note: …»** and **«Withdraw request»** (it confirms with «Withdraw the request?» and **«Yes, withdraw»**; then «Request withdrawn: you can edit the order now.»).

![The pending order in the app](frontend/img/l258-app-detalle-pendiente-en-light.png)

6. If it is rejected, when the order is picked up again it shows **«Authorization rejected»**, **«Reason: …»**, «Rejected by {name}.» and «The order is back to draft: fix it if needed and send it again (or request authorization again).»

![The rejection in the app](frontend/img/l258-app-rechazada-en-light.png)

- If there is already a pending request: «There is already a pending request for this order.» («Someone who authorizes overdue balances will review it. If you need to change the order, withdraw the request from “My orders”.»)
- **Authorizing or rejecting from the app is NOT included** in this batch: it is done on the web. Whoever has the permission sees in the app the **«Authorize and request»** button from Batch 257 (immediate authorization, with their limit).
- The app texts come out in Spanish or English according to the phone's language, in light and dark theme.

## 10. Error messages

Messages come out in the screen's language; here they are in English (the exact text). The HTTP code is not shown on screen: it is seen in the browser tools or given by the API. The amounts in server messages come **without a currency symbol**.

**Asking for and withdrawing an order's authorization**

| Message | HTTP | When and what to do |
|---|---|---|
| «The note can have up to 500 characters.» | 400 | The note (the requester's, the decider's or the promise's) is too long. Shorten it. |
| «Authorization can only be requested for a draft order.» | 409 | The order is already requested, cancelled or in another status. |
| «The internal addition order does not need an overdue authorization.» | 409 | Additions are not blocked (chapter 69, 9.2). |
| «The order has no products: add them before asking for authorization.» | 409 | Add at least one product. |
| «The order already has a pending authorization request.» | 409 | It was already asked for. Wait for the decision or withdraw it. |
| «The client is not blocked for overdue invoices: request the order directly.» | 409 | The client is no longer blocked (it caught up, or a current payment promise has room for the order). Request the order normally. |
| «The order is awaiting authorization for overdue invoices: withdraw the request to edit or request it.» | 409 | You tried to edit or request an order with a pending request. Withdraw the request (3.6) or wait for the decision. |
| «The client has {amount} overdue (the oldest invoice is {n} days past due).» | 422 (`overdue_blocked`) | The block (chapter 69). It carries `canRequestAuthorization`, `pendingRequestId` (if a request exists) and the current promise. Ask for authorization or have someone with the permission authorize it. |
| «The order has no pending authorization request.» | 409 | You tried to withdraw a request that is no longer pending (it was decided, expired or withdrawn). |
| «Only whoever asked for the authorization (or an authorizer) can withdraw it.» | 403 | Someone else tried to withdraw the request. |
| «Sales order not found.» | 404 | The order does not exist or belongs to another company. |
| «You do not have permission for this action.» | 403 | `sales.create` is missing (asking or withdrawing). |

**The queue, the detail, authorizing and rejecting**

| Message | HTTP | When and what to do |
|---|---|---|
| «The status must be PENDING, APPROVED, REJECTED, EXPIRED or WITHDRAWN.» | 400 | (API only) invalid status filter. |
| «You can only see your own authorization requests.» | 403 | Without `orders.overdue_override`, you tried to open someone else's request. |
| «Authorization request not found.» | 404 | The request does not exist or belongs to another company. |
| «Missing permission 'orders.overdue_override'.» / «You do not have permission for this action.» | 403 | You tried to authorize or reject without the permission. Ask the administrator for it. |
| «The authorization request is no longer pending.» | 409 | Someone else authorized, rejected or withdrew it, or it expired. Reload the queue. |
| «The authorization request expired: the sales rep can ask for it again.» | 409 | You tried to authorize an overdue request. The sales rep asks again. |
| «The order total ({amount}) exceeds your authorization limit ({limit}). Ask someone with a higher limit.» | 422 (`overdue_authorization_limit_exceeded`, `kind` = `ORDER`) | The order total exceeds your limit (6). The request stays pending: someone with a higher limit authorizes it, or you reject it. |
| «The promise total ({amount}) exceeds your authorization limit ({limit}). Ask someone with a higher limit.» | 422 (`overdue_authorization_limit_exceeded`, `kind` = `PROMISE`) | The promise amount exceeds your limit. Lower the amount or ask someone with a higher limit. If it was when authorizing an order, the request stays pending. |
| «Write the reason for the rejection.» | 400 | Rejecting without a reason. |
| Those of requesting an order: inventory shortage or credit exceeded | 409 / 422 | When authorizing, the order is requested with the usual rules. The request **stays pending**; select «Reserve what is available and leave the rest on backorder» or fix the shortage. |
| «The record was modified by another user; reload and try again.» | 409 | Two people decided at the same time. Reload. |

**Payment promise**

| Message | HTTP | When and what to do |
|---|---|---|
| «Enter the date until which the client is authorized.» | 400 | The date is missing. (When authorizing an order with the checkbox, the field is `grantClient.validUntil`.) |
| «The payment promise date cannot be earlier than today.» | 400 | Choose today or a future date. |
| «The payment promise can reach up to 365 days after today.» | 400 | Choose a closer date. |
| «Enter the amount up to which the client is authorized.» | 400 | The amount is missing (it is required). |
| «The payment promise amount must be greater than 0, up to 100,000,000, with two decimals.» | 400 | Fix the amount. |
| «The promise total ({amount}) exceeds your authorization limit ({limit}). Ask someone with a higher limit.» | 422 | See above. |
| «Client '…' not found.» | 404 | The client does not exist or belongs to another company. |
| «Payment promise not found.» | 404 | The promise is not that client's. |
| «The payment promise was already revoked.» | 409 | It was already revoked (or replaced). |
| «The client already has another current payment promise; reload and try again.» | 409 | Two people gave a promise at the same time. Reload. |

**Limit, settings and others**

| Message | HTTP | When and what to do |
|---|---|---|
| «Enter the authorization limit.» | 400 | The limit amount is missing. |
| «The authorization limit must be greater than 0, up to 100,000,000, with two decimals.» | 400 | Fix the amount. |
| «User not found.» | 404 | The person does not belong to this company. |
| «You do not have permission for this action.» | 403 | `admin.users` (limit) or `admin.tenant` (hours) is missing. |
| «The hours for an authorization request to expire go from 1 to 720.» | 400 | Fix the hours in Settings. |
| «The order has an overdue authorization history: cancel it instead of deleting it.» | 409 | You tried to delete an empty draft that once had a request. It is cancelled, not deleted. |
| «The module 'SALES_ORDERS' is not enabled for this company.» | 403 (`module_disabled`) | The company does not have the sales orders module. |

## 11. Frequent cases and support

- **«The sales rep does not see the “Ask for authorization” button.»** (1) Is the client really blocked today? Look at the client record › Receivables › «Overdue block». (2) Does a current promise cover the order? Then it is not blocked. (3) Does it already have a pending request? «There is already a pending request» appears. (4) Does the person have `orders.overdue_override`? Then they see «Authorize and request», not «Ask for authorization».
- **«The order is locked and I cannot edit it.»** It has a pending request (chip «Pending authorization»). Withdraw the request, or wait for the decision or the expiry.
- **«The notice did not reach me.»** Check: (1) does the person have the permission or are they on the client's route (client record › route)? (2) The rule in **System → Notification rules** («Sales: order to authorize (overdue)») must be active; (3) in the notice log, if it says «Nobody has the permission…» there are no recipients; (4) in TEST, emails outside `@cerevelo.com` are redirected to the team mailbox; (5) a repeated person (same user or same email) receives one notice, it is not an error.
- **«I authorize and it says it exceeds my limit.»** The total of **that order** (with shipping and IVU) is greater than your limit. Ask the administrator to change your limit (System › Roles & users), or have someone with a higher limit authorize it. It is **not** that you «already spent» your limit: the limit is not a running total.
- **«I authorize and it says inventory shortage.»** Authorizing requests the order with the usual rules; if inventory is short, nothing is written and the request stays pending. Select «Reserve what is available and leave the rest on backorder» or ask the sales rep to withdraw and adjust.
- **«The request expired but I see it “Pending”.»** The job runs every 15 minutes; in that meantime it looks pending. When trying to authorize it, the «expired» 409 appears and it becomes «Expired». In **System › Scheduled jobs** you can run «Expire overdue authorization requests» with «Run now».
- **«I changed the expiry hours and nothing happened to the pending ones.»** That is expected: it applies to new requests.
- **«The promise does not have enough.»** What was already used + the order total exceeds the amount. Give a new promise (it replaces the previous one) or ask for authorization for that order.
- **«I cancelled an order but the promise did not get the amount back.»** That is expected: cancelling does not give back what was used up. Give a new promise if needed.
- **«I want to see who authorized an order.»** In the order history («Overdue authorized by … (requested by …)» or «Authorized by the payment promise from …») and in the audit log (entity `SALES_AUTH`: requests, promises and limits) and the security log.
- **«Can it be authorized from the app?»** No. From the app you only ask and withdraw; whoever authorizes does it on the web.
- **What to look at in general:** the queue with «All» and the status filter to see an order's request history; the client record › «Payment promise» for its history; the user › «Authorization limit» for their limit.

## 12. What it does NOT do

- **It does not authorize from the mobile app** (it only asks, shows the status and withdraws).
- **It is not a budget:** the limit is compared with each authorization separately, it is not a running total.
- **It does not give back** what was used up of a promise when cancelling an order, or when revoking it.
- **It does not change orders already requested** when a promise is revoked or expires.
- **It does not block or ask for authorization** for order changes, additions or transport (chapter 69, 9.2).
- **It does not notify the client** of any of this, neither the request nor the promise.
- **It does not delete** requests, promises or limits: they stay in the audit log (a «removed» limit stays inactive).
- **It does not create new permissions** or change the Batch 257 block.

## 13. Payment term change approval (2026-12-15)

**What it does.** When a sales rep changes an order's payment term to one **different from the client's profile** and **sends** it, the order **is sent anyway** (it is **Requested**, complete and with its inventory reserved), but it stays **pending approval of the term change**: **it is not dispatched or invoiced** until someone with the permission approves it. The request shows up in the **same** «Pending authorization» queue, with the type **Payment term**.

### 13.1 Permissions

| What | Permission | Who has it |
|---|---|---|
| Change an order's payment term (with a reason) | `sales.payment.loosen` «Change payment terms» | Sales supervisor and Tenant admin (a sales rep gets it by hand) |
| Approve or reject the term change (and see all those requests) | `sales.payment.approve` «Approve payment term changes» | Sales supervisor, Sales office and Tenant admin |

- **Without «Change payment terms»** the sales rep cannot change the term: the field is fixed to the client's and the server answers **403** `Missing permission 'sales.payment.loosen'.`
- **With «Change payment terms» but without «Approve…»**: they can change it (with a reason) and, when they send the order, the request is opened. On screen, under the payment method: «When you send the order, this change stays pending approval…».
- **With «Approve…»** (supervisor, office, admin): a change they make themselves asks for nothing (as before).
- Module: **Sales orders** (`SALES_ORDERS`).

### 13.2 The flow

1. The sales rep picks the different term, writes the reason and sends the order (web, guided order, app online and offline). At the end they see: «Approval was requested to change the payment term to Credit (60 days); the order moves on and will stay pending until approved.».
2. The order is **Requested** with the chip **«Payment term change pending approval»** (list, order and «My orders» in the app) and the notice with the requested term, the client's and the reason.
3. Approvers get the notice **«Order OV-…: payment term change to approve»** (bell and email; managed notification rule «Ventas: cambio de término de pago por aprobar»).
4. In **Sales → Pending authorization** the row shows the type **Payment term** and «Asks for Credit (60 days) · client: 30 days». The **Type** filter separates Overdue and Payment term.
5. **Approve** (optional comment): the order keeps the requested term and **can now be dispatched and invoiced**. **Reject** (reason required): the order **goes back to the client's profile payment method** and moves on; the order's audit log says «Payment term change to … rejected by …: … The order goes back to the client's payment method (…).».
6. The sales rep gets **«Payment term of order OV-…: approved / rejected / expired»**.

![The order pending the term change](frontend/img/termino-pago-orden-pendiente.png)

![The queue with the «Payment term» type](frontend/img/termino-pago-cola.png)

![The detail of the term change request](frontend/img/termino-pago-detalle.png)

![The order with the change rejected](frontend/img/termino-pago-rechazado.png)

### 13.3 What it blocks while pending

| Action | What happens |
|---|---|
| Dispatch (picking) | 422 `The order is awaiting approval of the payment term change: it is not dispatched or invoiced until it is approved or rejected.` |
| Dispatch board and the scanner | The order does not show until it is resolved |
| Invoice on request (ON_REQUEST basis) | It is not invoiced until it is resolved |
| Cancel the order | Allowed; the request is withdrawn |
| Modify the order | Allowed; if the term changes again the request is replaced, if it goes back to the client's it is withdrawn |

### 13.4 Expiry, withdrawing and both requests at once

- It expires after the same hours as the overdue one (Settings, 48 by default). **Expired = back to the client's payment method** (it never stays stuck).
- The person who asked or an approver can withdraw it: the order goes back to the client's payment method.
- An order can have at the same time an **overdue** request and a **payment term** request (for example, the overdue one is authorized and the order has a different term: the term one is opened in the sales rep's name).

### 13.5 API

| What | Endpoint | Permission |
|---|---|---|
| The queue (type filter) | `GET /api/v1/sales-orders/authorizations?kind=PAYMENT_TERM` | `sales.create`, `orders.overdue_override` or `sales.payment.approve` |
| Approve | `POST /api/v1/sales-orders/authorizations/{id}/approve` | `sales.payment.approve` (for this type) |
| Reject | `POST /api/v1/sales-orders/authorizations/{id}/reject` | `sales.payment.approve` (for this type) |
| Withdraw | `POST /api/v1/sales-orders/{id}/request-authorization/withdraw?kind=PAYMENT_TERM` | `sales.create` (your own) or `sales.payment.approve` |

The order has `awaitingPaymentTermAuthorization` and `paymentTermAuthorization` (with `requestedPaymentLabel` and `clientPaymentLabel`); the list has `awaitingPaymentTermAuthorization`.

### 13.6 Messages

| When | Message | HTTP |
|---|---|---|
| Approve or reject without the permission | `Missing permission 'sales.payment.approve'.` | 403 |
| Change the term without the permission | `Missing permission 'sales.payment.loosen'.` | 403 |
| Dispatch with the change pending | `The order is awaiting approval of the payment term change: it is not dispatched or invoiced until it is approved or rejected.` | 422 |
| Unknown type in the queue or when withdrawing | `The authorization type must be OVERDUE or PAYMENT_TERM.` | 400 |
| Reject without a reason | `Write the reason for the rejection.` | 400 |
| No longer pending | `The authorization request is no longer pending.` | 409 |
| Expired when trying to approve it | `The authorization request expired: the sales rep can ask for it again.` | 409 |
