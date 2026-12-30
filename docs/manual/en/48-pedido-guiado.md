# 48 — Guided order (web and mobile app)

<!-- kemi:staff -->

> **English edition.** Translation of the Spanish chapter `docs/manual/48-pedido-guiado.md`. The server only answers in Spanish, so every "Exact message" column keeps the **exact Spanish text** the screen shows, followed by its English meaning.

Batches 223 and 226 (2026-11-07) — salespeople's order, parts P3 (web) and P4 (mobile app). The **guided order** is another door to the **same sales order** of [chapter 18](18-ordenes-de-venta.md): the salesperson builds the order in **four steps** (client, products, delivery, authorization), it is saved as a **draft** at every step and at the end they **send** it confirming who they are. The «New order» window stays as it always was, for the office. Prices come from the lists and the offers ([47](47-precios-y-ofertas.md)); the new client is born as a prospect ([02 §1.8](02-clientes-y-contratos.md#18-prospect-client-minimal-sign-up-and-approval-batch-222)).

> **Batch 238 (2026-11-11) — one way to create the order, with two modes.** The wizard in this chapter and the «New order» window are **two modes of the same entry**: **Wizard** (step by step, full screen, meant for tablet and phone) and **Form** (the usual window, everything in view, for desktop). There is **a single «New order» button**: it opens the **last mode that person used** (per person and company, stored on the server: the same from any device); if they never chose, the wizard on narrow screens (up to 900 px) and the form on desktop. Details in [18 §27](18-ordenes-de-venta.md#27-entry-mode-wizard-or-form-batch-238).

> **Screenshots pending (Batches 229, 230, 231 and 232).** Step 2 changed: offer cards with the offer's name and validity, a photo square on every product that has a photo, price warnings and «Change» on the pieces of an offer kit in the cart (Batches 231 and 232: the offer kit shows only as a card and only if it is in an offer in effect; the assembled kit shows as one more product). The step 2, cart and step 3 screenshots below are older (batch 228) and do not show that; they must be retaken with the Playwright walkthrough.
>
> Screenshots from the batch 228 walkthrough (2026-11-07, demo data): web on desktop (light and dark) and at 360 px. Still pending: the **mobile app** ones (Orders → My orders, the steps and the fingerprint; the Playwright walkthrough does not run the app) and the **shortage dialog** (it is the same as in [18 §6](18-ordenes-de-venta.md)).

## 1. Who can and where

- Module **Sales orders (`SALES_ORDERS`)**.
- Permissions: **`sales.create`** builds, saves and sends the order (**Sales** role, **Sales office** and Company admin). Seeing the catalog and the list uses `sales.view`. Creating a new client from step 1 uses **`clients.create_basic`** (Sales role) or `clients.create`. Choosing another delivery address of the client in the app uses `locations.read`.
- **Web**: Accounting → **Sales orders** → **New order** button (opens the wizard if that is the person's mode) or the small **With wizard** button (switches mode and opens the wizard), route `/sales-orders/new-order`. No menu item of its own.
- **Mobile app**: **Home → Orders** (Spanish «Pedidos»; shown with `sales.create`; a «driver only» person does not see it). Inside: **My orders** and **New order**. App details in [section 6](#6-in-the-mobile-app).

## 2. The four steps (web and app: the same sequence)

Progress bar on top («Step 2 of 4: Products»). **Next** saves the draft of the step being left; **Back** does not save, and the bar only lets you go back to earlier steps. What is changed when going back is saved with the next «Next».

### Step 1 — Client
- **Search client** by number, name or phone; the list shows name, town and number. A prospect client shows marked «Prospect: pending approval». The search box takes the focus on entry and the client list opens when it is focused (even with nothing typed); it closes when leaving the field.
- **A single client:** if the company has just one active client, the order brings it chosen by default (only once; if «Change» is tapped it is not chosen again by itself).
- **New client** opens the minimal sign-up (business, DBA, contact, 10-digit phone and extension, phone 2, email, SURI, physical address, optional mailing address, the client's payment method and photos of the merchant registration and the reseller certificate, with camera or file). The client **is born as a prospect**: the order is sent anyway, but it is not dispatched until they approve it. Rules and messages in [02 §1.8](02-clientes-y-contratos.md#18-prospect-client-minimal-sign-up-and-approval-batch-222).
- **Warehouse (Batch 235)**: the order ships from **one** warehouse. With **a single active warehouse** it is neither asked nor shown (that one is used). With **more than one**, the **Warehouse** field comes **already selected with the company's main warehouse** (it says “(main)”); you can change it, it is not an empty required field. The main warehouse is marked in Warehouse → Warehouses ([06 §1.7](06-inventario-y-almacen.md#17-main-warehouse-batch-235)). The “Available” of step 2 comes from that warehouse.
- **Order data**: **Urgent order** and **Order note** (up to 500 characters); **Payment method** prefilled with the client's and editable (if it changes, the «Payment method changed» mark remains); **Credit term** if the method is Credit. Payment methods in detail in [18 §19](18-ordenes-de-venta.md#19-payment-method-and-consignment-batch-222).
- «Next» creates the draft (`POST /sales-orders` with `step = CLIENT`): still **without products**.

![Step 1: the chosen new client (prospect), urgent order with a note and the prefilled payment method](frontend/img/l228-paso1-cliente.png)
![Step 1 in the dark theme](frontend/img/l228-paso1-cliente-oscuro.png)

![«New client»: the minimal sign-up with physical address, payment method and the document photos](frontend/img/l228-cliente-nuevo.png)

### Step 2 — Products
- Tabs by **brand**; brands without an active product do not show; those without a brand go last («No brand»).
- Above each brand, its **offers in effect** as **cards with a photo**, with **+** and **−**. Each card carries the **offer's name**, until when it is valid («Valid until {date}») or, if the offer has no end date, **«No end date»**, and the price with the **Offer** chip (hovering says «Price from the offer «{name}»»). Only offers that are **published**, active, in effect today and apply to that client show ([47 §4](47-precios-y-ofertas.md#4-offers)). An **offer kit** shows **only as a card** (not in the brand's list) and only while it is in some published offer in effect for that client ([47 §4.4](47-precios-y-ofertas.md#44-offer-kits-and-the-library-batch-231)); an **assembled kit** (with stock) shows in its brand's list like any product.
- If the price to be charged is the **client's negotiated** one because it is lower than the offer's, the card says so: «Offer: $9.00. The client's negotiated price is charged because it is lower.» (with the offer's price). Between the negotiated price and the offer the lowest always wins ([47 §2](47-precios-y-ofertas.md#2-where-the-price-of-a-line-comes-from)).
- Below, the brand's **full list**: a **photo square** of the product (44 px, the height of the row; hovering, focusing or tapping it shows it large), SKU, name, a **quantity** box (whole numbers only; typing it adds the line) and the **price**. **The square shows for every product that has a photo**, not only offers: the one shown is that of the offer or list line, if it has one; otherwise the product's; if it is a kit without a photo, that of its first piece with a photo; if there is none, it stays empty ([47 §5](47-precios-y-ofertas.md#5-photos-of-the-product-of-the-line-and-of-the-kit)). A salesperson with `sales.view` sees the photos even without `inventory.view`. A **regular product that is in an offer** also shows in its brand's list, with the offer price and the **Offer** chip.
- **Price warnings** (small text next to the product, on the cart line with «Offer «{name}»» and in the «Price warnings» box of step 3): «Product … is in two offers at once…» and «Offer … puts … higher than the general list…» (the server sends them in Spanish; exact texts in [47 §2](47-precios-y-ofertas.md#2-where-the-price-of-a-line-comes-from)). They only inform: **the lowest price is charged** and they do not stop continuing or sending the order.
- The **search box** by SKU or name takes the focus when the step opens. With text it searches **all brands** (products and offers); without text it shows the chosen brand.
- **Cart** fixed at the bottom with the count and the subtotal; tapping it shows the lines to fix or remove.
- The salesperson **does not type prices**: lines travel without a price and the server puts the resolved one (chapter [47](47-precios-y-ofertas.md)). A product shown «No price» cannot be ordered, **except by whoever has `sales.price`** (the company Admin): that row shows a **Price** box (with the `$` sign, up to 4 decimals), to the right of the quantity, enabled once a quantity is typed. That price travels as an exception in every save of the order (steps 2, 3 and 4) and is not stored on the product or in any list. Without `sales.price`: `El producto {SKU} no tiene precio de venta: escriba el precio.` (400).
- An offer kit is ordered in whole pieces. On the web, an offer kit that is **«Adjustable when ordering»** lets you change the **quantities** of the pieces of this order (unchanged: the kit price does not change); in the app not yet (they are ordered with the catalog's pieces).
- **Swapping a kit piece (Batch 230; offer kits only since Batch 231).** In the cart, an offer kit shows its pieces (any salesperson with `sales.create` sees them, even without `inventory.view`); each piece with valid substitutes has **«Change»**: the list offers only products of the **exact same category** and the **same sale price**, in the same quantity. Picking one makes the piece say «instead of {SKU}» and it can be **«Undone»**. The kit price does not change, there is no separate permission and «Not substitutable» pieces have no button. Rules and messages in [18 §17.1](18-ordenes-de-venta.md#171-swapping-a-kit-piece-when-ordering-batch-230).
- **Assembled kit (Batch 232).** It is a product with stock: it is ordered like any product (quantity, price, photo), it **shows no pieces, no «Change» and no «Adjustable»** and the kit itself is reserved and dispatched. If there are not enough kits, the same happens as with any product: when sending, the system warns about the shortage (`No alcanza el inventario de {SKU}: pedido {n}, disponible {n}, faltante {n}.`, 409) and, if you decide to leave it, the shortage goes to **backorder** ([18 §6](18-ordenes-de-venta.md#6-requesting-the-order-validate-and-reserve-batch-58)). How the kit is assembled: [06 §8b.2](06-inventario-y-almacen.md#8b2-assembled-kit-how-it-is-used-batch-232).
- **Available (Batch 235).** Every row of the list, every offer card and every cart line say **“Available: N”**: what can be sold **in the order's warehouse** (the same count Request uses: on hand minus reserved, without quarantine, cross-dock or rental; [18 §6](18-ordenes-de-venta.md#6-requesting-the-order-validate-and-reserve-batch-58)). For an **offer kit** it is how many **complete** kits can be built with its pieces in that warehouse; for an **assembled kit**, its own stock.
- **A kit's availability, broken down by piece (Batch 236).** The card of an **offer kit** (and its cart line) says **“Can build: N”** (whole kits in the order's warehouse) and, below, a short list with every piece: SKU, name, **× how many each kit takes** and **“N avail.”** (what is available of that piece in that warehouse); the **limiting** piece (the one that yields the fewest kits) is highlighted with the **“Limiting”** badge (on a tie, all tied pieces). Example: “52800 Strips × 6 — 14,022 avail. · Limiting” and “070120 Meter × 1 — 5,000 avail.” → 2,337 can be built. With **more than 3 pieces** the list is folded: “Show pieces (N) · limited by {SKU}” (tap to open). If a piece was **substituted** in the cart, the breakdown and the count use the order's **actual piece**. The “Backorder: N” badge and the “Available in {warehouse}” note keep working, counted with the pieces. An **assembled kit** (it has its own stock) is **not broken down**: it says “Available: N” like any product.
- **The fixed cart no longer shows the list behind it (Batch 236).** On a phone (under 720 px) the bottom block (cart, Back / Next and the draft note) sticks to the bottom edge of the screen with an opaque background from side to side: the list is no longer seen passing under it or at its sides, and at the end of the scroll the last row sits fully above the block. The Kemi mascot and, in a test environment, the red “TEST · …” ribbon stay **on top** of the block (the ribbon is always visible; Kemi can be dragged to another corner).
- **Ordering more than what is available is allowed (backorder).** It is not blocked: the seller may know a purchase is on its way. The row is **marked in red** with the **“Backorder: N”** badge and the text “Only X available in {warehouse}; N go on backorder.” (with 1: “Only 1 available in {warehouse}; …”; with none: “None available in {warehouse}; N go on backorder.”). The same notice shows in the **cart** and in the **step 3 summary**. The step moves on and the draft is saved with the full quantity.
- **Other warehouses note.** If the product is available in **another** active warehouse, an informative note shows under the row: “Available in {warehouse}: N” or, if several, “Available in: {warehouse A} N · {warehouse B} M”. It only informs (the order still ships from its warehouse; to sell from the other one, change the warehouse in step 1). With a single warehouse nothing shows.
- **Products sold by pack only (2026-12-15; changed with Batch 276).** The rule no longer comes from the product's pack: it comes **from the price that client gets** ([47 §11](47-precios-y-ofertas.md#11-sale-by-pack-on-prices-and-own-price-batch-276-2026-12-30)). If that price has the rule, the row says in small type **“Pack of N”** (also on the offer card and in the cart) and the quantity is entered in two tied boxes, **Packs** and **Units**, with **+** and **−** going pack by pack: see [section 14](#14-packs-and-units-products-sold-by-pack-only-batch-276-2026-12-30). The quantity must be a **multiple of N**: pack of 6 → 6, 12, 18… but not 2. If units that are not a multiple are typed, under the row it shows in red “The quantity of {SKU} must be a multiple of {N} (pack of {N} units). For example: {N}, {2N}, {3N}.” and **you cannot go on or send** until it is corrected (“Some quantities are not a multiple of their pack: correct them (the detail shows in red under each product).”). The server checks it the same way (400) in the draft, the offline order, the addition and the modification. A product **without** the rule is ordered one by one, with a single box. In a kit the kit is checked if its price has the rule, never its pieces.
- «Next» saves with `step = PRODUCTS`: from here the order needs at least one product.

![Step 2: a product sold by pack only with 2 units: «Pack of 6» and the red notice under the row](frontend/img/paquete-error.png)
![The same row in the dark theme](frontend/img/paquete-error-oscuro.png)
![At 360 px: the full notice above the fixed cart](frontend/img/paquete-error-movil.png)
![In the cart: the pack in small type and the same notice](frontend/img/paquete-carrito.png)

![Step 2: tabs by brand, the offer with its photo and the brand list with the list price](frontend/img/l228-paso2-productos.png)
![Step 2 in the dark theme](frontend/img/l228-paso2-productos-oscuro.png)

![The open cart: the lines to correct or remove, with the subtotal](frontend/img/l228-carrito.png)

### Step 3 — Delivery
- **Delivery** (taken to the client) or **Pickup** (the client picks it up: no shipping charge). With «Delivery», the default destination is the client's **physical address**; another client address (consignee) can be chosen or created (on the web).
- **On consignment**: only if the payment method is Consignment.
- **Order medium** (2026-12-15, optional): how the order came in, as chips: **In-person visit**, **Phone call**, **Text message / WhatsApp**, **Email** or **Other**. In the app «In-person visit» comes chosen; on the web none does. Tapping the chosen one clears it. It shows on the order's detail («Order medium»), it stays in its history like any other change, and additions and changes keep the order's. It also travels with orders taken offline.
- **Required date** (optional). In the app it is typed as `YYYY-MM-DD` (the dashes are added for you) or picked with the **Calendar** button, which opens the phone's calendar from **today** (it does not let you pick a day that has passed; if one is typed, the field warns «That date has passed: pick today or a later day.»). **Clear date** leaves it empty. A badly written date does not let you go on: «Write the date as year-month-day (2026-11-20) or leave it empty.». The calendar needs the updated app (new APK); in an older app the button opens nothing and the date can still be typed.
- **Price warnings**: if any product in the cart has a warning (two offers at once, or an offer more expensive than the general list), the step shows the «Price warnings» box with the SKU and the text, and the note «These warnings are for your information and do not block sending the order.» (until Batch 276 it started with «The lowest price is always charged;», which is no longer true for a client on own price). Those of the saved order are only in the response of saving the draft; when it is reopened the catalog's remain.
- **Summary**: subtotal, IVU, **shipping charge** (with its «Why») and **total**. The server calculates it with the company's and the client's rule ([18 §20](18-ordenes-de-venta.md#20-shipping-charge-batch-222)); changing delivery/pickup or the destination saves the draft at once to recalculate.
- **Products going on backorder (Batch 235)**: under the summary, the list of lines asking for more than what is available in the order's warehouse, with “Backorder: N” and “Only X available in {warehouse}; N go on backorder.”, and the note “You can send the order as is: what is available gets reserved and the rest stays on backorder until stock arrives.”. It does not stop you.

![Step 3: delivery to the physical address and the summary with the $12 shipping charge and its reason](frontend/img/l228-paso3-entrega.png)
![Step 3 in the dark theme](frontend/img/l228-paso3-entrega-oscuro.png)
![Step 3: «Order medium» with «Phone call» chosen](frontend/img/medio-pedido-paso3.png)
![«Order medium» on the order's detail](frontend/img/medio-pedido-ficha.png)

### Step 4 — Authorization and sending
- **Backorder already seen (Batch 235).** If, when sending, a line asks for more than what is available (the seller already saw “Backorder: N” while capturing), the order is sent **accepting the backorder** (`allowBackorder`), without the shortage dialog: what is available gets reserved and the rest stays on backorder. The usual shortage dialog only shows if stock changed between capture and sending (another sale took it).
- **Name of who authorizes** (up to 150 characters) and **drawn signature** (with the mouse or the finger; uploaded as a PNG image). They are **required only if the client requires the signature of whoever authorizes the order**; otherwise they are optional.
- **Send order**:
  - **Web** (since Batch 278, 2026-12-30): **asks for no password**. The order goes out when the button is pressed. Luis's decision: on the web the client is not there to sign; the detail is in [18 §30](18-ordenes-de-venta.md#30-confirming-the-order-submission-always-with-the-session-window-or-from-the-preferred-network-batch-261).
  - **App**: asks to confirm who is sending, with **fingerprint or face**; if the phone has none or it is not confirmed, it asks for the **password** (plus the MFA code if needed).
- Then the server **requests** the order: it checks stock and credit and reserves (same as «Request» in [18 §6](18-ordenes-de-venta.md#6-requesting-the-order-validate-and-reserve-batch-58)). If there is a shortage or the credit is exceeded, the usual **shortage dialog** appears: the sending is repeated with backorder, or with the credit authorization (`orders.credit_override`).
- **Final screen**: number `OV-#####`, total, and **New guided order**. If the client is a prospect: «The client is new and pending approval by the company: the order is reserved, but it cannot be dispatched yet.»

![Step 4: name of who authorizes and the drawn signature](frontend/img/l228-paso4-firma.png)
![Step 4 in the dark theme](frontend/img/l228-paso4-firma-oscuro.png)

![Step 4 on the web since Batch 278: “Send order” no longer opens the password window](frontend/img/l278-web-enviar.png)

![Final screen for a prospect client: the number, the total and «new client pending approval»](frontend/img/l228-enviado.png)
![Final screen in the dark theme](frontend/img/l228-enviado-oscuro.png)

**At 360 px** (phone browser): the same steps, with no horizontal page scroll.

![Step 1 at 360 px](frontend/img/l228-movil-paso1.png) ![Step 2 at 360 px](frontend/img/l228-movil-paso2.png) ![Cart at 360 px](frontend/img/l228-movil-carrito.png) ![Step 3 at 360 px](frontend/img/l228-movil-paso3.png) ![Step 4 at 360 px](frontend/img/l228-movil-paso4.png) ![Order sent at 360 px](frontend/img/l228-movil-enviado.png)

**After sending** (full walkthrough): the sales supervisor approves the client in its record ([02 §1.8](02-clientes-y-contratos.md)) and the office dispatches from the order, invoices ([19](19-facturacion.md)) and passes it to QuickBooks ([49](49-quickbooks.md)).

![The sent order: urgent, delivery, 30-day credit, who authorizes with the signature, the kit with its pieces and the shipping charge](frontend/img/l228-orden.png)

**Consignment order**: with the Consignment payment method and «Pickup», no shipping charge; the client negotiated price wins over the general list.

![Step 3 of a consignment order: Pickup, «On consignment» and no shipping charge](frontend/img/l228-consignacion-entrega.png)

## 3. The draft

- Every «Next» leaves the order as a **draft** in Sales orders (`DRAFT`). If the browser closes or the phone dies, the draft is there; there is **no offline mode** (without signal you cannot move on and the app warns you).
- **Web**: after the first save the address becomes `?order=<publicId>`; opening it resumes the draft at the first pending step. An order that is no longer a draft is not edited there: «Order {number} is no longer a draft: open it in Sales orders.»
- **App**: a draft in «My orders» opens in the order where it was left; anything else shows in a read-only sheet.
- The step is **not stored** in the database: it only says what to validate when saving.
- **Batch 238 — continue in the other mode.** While the order is a draft: in the wizard, the **Switch to full form** button (top right) opens **that same draft** in the window (if nothing was saved yet, it opens a new window); in the window, **Switch to wizard** (top right) saves what was typed **if it is complete** and resumes the draft in the wizard; if it is incomplete (e.g. a product is missing) it **does not block**: the wizard resumes the last saved state and you finish step by step there. Switching mode **leaves that mode as the person's mode**.
- **Batch 238 — opening a draft from the list.** In Sales orders, tapping a row in **draft** opens the **wizard** (at the step where it was) if that is the person's mode, and the window if it is the form. An order that is no longer a draft always opens in the detail window.

## 4. How to use it (API)

| Action | Call | Permission |
|---|---|---|
| Client catalog | `GET /api/v1/sales-orders/catalog?clientPublicId=…` | `sales.view` |
| Create the draft (step 1) | `POST /api/v1/sales-orders` `{ "clientPublicId": "…", "isUrgent": true, "notes": "…", "paymentMethod": "CREDIT", "paymentTerm": "NET30", "step": "CLIENT" }` | `sales.create` |
| Save another step | `PATCH /api/v1/sales-orders/{publicId}` `{ "lines": [ { "productPublicId": "…", "quantity": 2 } ], "step": "PRODUCTS" }`; `{ "deliveryMode": "DELIVERY", "consigneePublicId": "…", "step": "DELIVERY" }`; `{ "authorizedByName": "Ana Pérez", "step": "AUTHORIZATION" }` | `sales.create` |
| Upload the signature (PNG or JPG) and the name | `POST /api/v1/sales-orders/{publicId}/signature` (multipart: `file`, optional `authorizedByName`) | `sales.create` |
| Remove the signature | `POST /api/v1/sales-orders/{publicId}/signature/remove` | `sales.create` |
| Send the order | `POST /api/v1/sales-orders/{publicId}/submit` `{ "authMethod": "PASSWORD", "password": "…", "mfaCode": "123456", "allowBackorder": false }` | `sales.create` |

- **Order medium** (2026-12-15): `orderMedium` in the POST and the PATCH (`IN_PERSON`, `PHONE`, `MESSAGE`, `EMAIL`, `OTHER`; absent = no change; `""` = clear it; also in `POST /sync/sales/orders`). The order returns it in `terms.orderMedium` and `terms.orderMediumLabel` (catalog `SalesOrderMedium`).
- The signature is seen with `GET /files/{terms.signatureFilePublicId}` (permission `sales.view`). Uploading another **replaces** the previous one; removing or replacing **unlinks** it, the file is not deleted. `authorizedByName` absent = no change; `""` = remove it.
- `authMethod`: **`PASSWORD`** (the user's own password, and `mfaCode` if they have a confirmed MFA; renews the session's recent verification) or **`BIOMETRIC`** (the app already validated fingerprint or face; the server requires the session to have a recent verification —password and MFA at sign-in or when re-authenticating— within the company window, 30 minutes if none other; otherwise 403 `aal2_required` and the app asks for the password). The fingerprint never skips MFA.
- Sending validates the order **before** the password (draft, products, destination, required signature): a password attempt is not spent on an order that cannot be sent. A wrong password or MFA code answers **400** (not 401) and **counts toward the account lockout**.
- **Batch 278 — the web sends `{ "authMethod": "WEB" }`**, without a password or a recent verification: it is the same path as `/request`, it confirms nothing and the order is left **without** `terms.submittedWithAuth`. The app still uses `PASSWORD`, `BIOMETRIC` or `SESSION`. `WEB` is only valid in `/submit`: neither the offline upload, nor the edit signature, nor the phone registration accept it.
- **Batch 278 — another seller's order**: `/submit`, the `PATCH`, the signature and the other writes answer **404** to whoever does not see the order and **403** to whoever sees it without the `sales.editothers` permission or without signing with their password ([18 §36](18-ordenes-de-venta.md#36-other-sellers-orders-the-permission-and-the-password-signature-batch-278-2026-12-30)).
- With `PASSWORD` or `BIOMETRIC` it leaves `terms.submittedWithAuth` and a REAUTH event in the security log (method, order and session).
- **Batch 261 — the company chooses how it is confirmed** (`ALWAYS` by default, as above; `WINDOW`: the following submissions within the reauthentication window are confirmed with `authMethod = SESSION` asking for nothing; `TRUSTED_NETWORK`: from the preferred network only the password). What to ask is said by `GET /api/v1/sales-orders/submit-auth`; `terms.submittedWithAuth` can also be `SESSION`. Details, fields and messages in [18 §30](18-ordenes-de-venta.md#30-confirming-the-order-submission-always-with-the-session-window-or-from-the-preferred-network-batch-261).
- `POST /sales-orders/{id}/request` still exists **without** re-authentication (the office with «New order»): the guided order uses `/submit`.

## 5. Validations and messages

| Field / step | Rule | Exact message (Spanish, as sent) | Meaning | HTTP |
|---|---|---|---|---|
| `step` | CLIENT, PRODUCTS, DELIVERY or AUTHORIZATION (case-insensitive) | `El paso del pedido debe ser CLIENT, PRODUCTS, DELIVERY o AUTHORIZATION.` | The order step must be CLIENT, PRODUCTS, DELIVERY or AUTHORIZATION. | 400 (`step`) |
| Products (from PRODUCTS; and when sending) | At least one | `Agregue al menos un producto a la orden.` | Add at least one product to the order. | 400 (`lines`) |
| Delivery (DELIVERY and AUTHORIZATION, and when sending) | «Delivery» needs a destination | `Escoja a dónde se entrega el pedido o márquelo como recogido.` | Choose where the order is delivered or mark it as pickup. | 400 (`consigneePublicId`) |
| Delivery | DELIVERY or PICKUP | `La entrega debe ser DELIVERY (entrega) o PICKUP (recogido).` | Delivery must be DELIVERY or PICKUP. | 400 (`deliveryMode`) |
| Client | Required | `Escoja el cliente que compra.` | Choose the buying client. | 400 (`clientPublicId`) |
| Client | Active | `El cliente está inactivo; no se le puede vender.` | The client is inactive; nothing can be sold to it. | 422 |
| Suspended client | Cannot request | `El cliente está suspendido: no se le puede solicitar una orden.` | The client is suspended: an order cannot be requested for it. | 422 |
| Warehouse | Several and none given | — | No longer an error (Batch 235): the **main warehouse** is taken. `Almacén no encontrado.` / `El almacén está inactivo.` still apply to a bad one. | 404 / 422 |
| Quantity above what is available | — | — | Not an error: on-screen notice “Only X available in {warehouse}; N go on backorder.” (does not block). When sending without accepting the backorder: `No alcanza el inventario de {SKU}: pedido {n}, disponible {n}, faltante {n}.` | — / 409 |
| Quantity of a product sold by pack only (2026-12-15) | Multiple of the units of the sale pack of the price the client gets (3 decimals; Batch 276); draft, offline order, addition and modification (QTY and ADD; in the preview it shows as a blocker) | `La cantidad de {SKU} debe ser múltiplo de {N} (paquete de {N} unidades). Por ejemplo: {N}, {2N}, {3N}.` | The quantity of {SKU} must be a multiple of {N} (pack of {N} units). For example: {N}, {2N}, {3N}. | 400 (`lines[i].quantity` or `quantity`) |
| Note | Up to 500 | `Las notas no pueden pasar de 500 caracteres.` | Notes cannot exceed 500 characters. | 400 |
| Payment method, term, consignment | See [18 §19](18-ordenes-de-venta.md#19-payment-method-and-consignment-batch-222) | — | — | 400 |
| Signature | File required | `Dibuje la firma de quien autoriza el pedido.` | Draw the signature of whoever authorizes the order. | 400 (`file`) |
| Signature | PNG or JPG only (by content) | `La firma debe ser una imagen PNG o JPG.` | The signature must be a PNG or JPG image. | 400 (`file`) |
| Signature or name on an order that is no longer a draft | Drafts only | `Solo se puede editar una orden en borrador.` | Only a draft order can be edited. | 422 |
| Name of who authorizes | Up to 150 | `El nombre de quien autoriza no puede pasar de 150 caracteres.` | The name of who authorizes cannot exceed 150 characters. | 400 (`authorizedByName`) |
| Order medium (2026-12-15) | IN_PERSON, PHONE, MESSAGE, EMAIL or OTHER (case-insensitive); empty clears it | `El medio del pedido no es válido: use IN_PERSON, PHONE, MESSAGE, EMAIL u OTHER.` | The order medium is not valid: use IN_PERSON, PHONE, MESSAGE, EMAIL or OTHER. | 400 (`orderMedium`) |
| Sending: client requires signature | Name and signature | `Este cliente exige el nombre y la firma de quien autoriza el pedido.` | This client requires the name and signature of whoever authorizes the order. | 400 (`signature`) |
| Sending: method | PASSWORD or BIOMETRIC | `La reautenticación debe ser BIOMETRIC o PASSWORD.` | Re-authentication must be BIOMETRIC or PASSWORD. | 400 (`authMethod`) |
| Sending: no method | Required | `Indique cómo se confirmó el envío del pedido: PASSWORD (contraseña) o BIOMETRIC (huella o rostro en la app).` | Say how the sending was confirmed: PASSWORD or BIOMETRIC (fingerprint or face in the app). | 400 (`authMethod`) |
| Sending: no password | Required with PASSWORD | `Escriba su contraseña para enviar el pedido.` | Type your password to send the order. | 400 (`password`) |
| Sending: wrong password | — | `Contraseña incorrecta.` | Wrong password. | 400 (`password`) |
| Sending: wrong MFA code | — | `Código MFA inválido.` | Invalid MFA code. | 400 (`mfaCode`) |
| Sending with BIOMETRIC without a recent verification | — | `Esta acción requiere reautenticación reciente (AAL2).` | This action requires recent re-authentication (AAL2). | 403 (`aal2_required`) |
| Sending an order that is not a draft | — | `Solo se puede solicitar una orden en borrador.` | Only a draft order can be requested. | 422 |
| Stock shortage | See [18 §8](18-ordenes-de-venta.md#8-new-messages-batch-58) | `No alcanza el inventario de {SKU}: pedido {n}, disponible {n}, faltante {n}.` | Not enough inventory of {SKU}: ordered {n}, available {n}, short {n}. | 409 |
| Credit exceeded | See [18 §8](18-ordenes-de-venta.md#8-new-messages-batch-58) | `El cliente excede su límite de crédito: límite {n}, en curso {n}, esta orden {n}.` | The client exceeds its credit limit: limit {n}, outstanding {n}, this order {n}. | 422 |
| Offer kit no longer in an offer in effect | Only sold while it is in some published, active offer in effect that applies to the client | `El kit de oferta {SKU} no está en ninguna oferta publicada y vigente para este cliente: no se puede vender.` ([47 §7](47-precios-y-ofertas.md#7-validations-and-messages)) | The offer kit {SKU} is in no published offer in effect for this client: it cannot be sold. | 422 |
| Swapping a kit piece | Offer kit only; same category, same price, same quantity, substitutable piece | See [18 §17.1](18-ordenes-de-venta.md#171-swapping-a-kit-piece-when-ordering-batch-230) (e.g. `GXL no tiene el mismo precio de venta que GM: solo se sustituye por un producto del mismo precio.`) | GXL does not have the same sale price as GM: it is only replaced by a product of the same price. | 400 |
| Order does not exist | — | `Orden de venta no encontrada.` | Sales order not found. | 404 |
| Without the permission | — | `Falta el permiso 'sales.create'.` | Permission 'sales.create' is missing. | 403 |

Messages of a new client's sign-up: [02 §1.8](02-clientes-y-contratos.md#18-prospect-client-minimal-sign-up-and-approval-batch-222). Price and offer messages: [47 §7](47-precios-y-ofertas.md#7-validations-and-messages). Messages of swapping pieces: [18 §17.1](18-ordenes-de-venta.md#171-swapping-a-kit-piece-when-ordering-batch-230). On screen, the notices next to the field repeat these same texts.

## 6. In the mobile app

- **Orders** (Spanish «Pedidos») shows on Home only with `sales.create`. With several companies, the screen uses the first one where the person has `sales.create` (or the one chosen with the company buttons, only before the first save).
- **My orders**: status (All, Drafts, Requested, Partial, Shipped, Cancelled), search by number, client or product, and badges (Urgent, Client pending approval, On consignment, Pickup, Backordered). Seeing the list also requires `sales.view`; without it the screen says so and still lets you place the new order. The list shows the orders whose requester matches the session's name or email, over the 200 newest of the filter; two people with the same name would appear together.
- **New order**: the four steps of section 2, with the signature made with the finger in the box («Sign again» if one is already saved) and photos with camera or gallery in the new-client sign-up (if a photo fails, the client is still created: «The client was created, but a photo could not be uploaded. Upload it later from the client record on the web.»).
- **Send order**: fingerprint or face («Confirm sending the order»); the password is asked if the phone has no fingerprint («This phone has no fingerprint or face enrolled: enter your password to send the order.»), if it was not confirmed («The fingerprint or face was not confirmed: enter your password to send the order.») or if the session verification expired («For security your password is needed (the session verification expired).»).
- **Registered phone (Batch 278)**: with the phone registered to sign orders, the order saved offline is signed with the fingerprint or the app PIN and **uploads and is requested on its own** when there is signal ([75 §14](75-ventas-sin-conexion.md#14-the-phone-key-offline-orders-that-upload-and-are-requested-on-their-own-batch-278-2026-12-30)).
- **Without signal**: without `sales.offline` you cannot move on («Could not load. A connection is needed.»); what is already saved stays as a draft on the server. **With `sales.offline` (Batches 266 to 268)** the order is taken **on the phone** with the downloaded portfolio and stays “Pending to send”; with signal it uploads by itself as a draft (CHECK mode, no reservation, no email) and is requested with “Sync” in **“Pending to send”**, with a single confirmation for all ready orders; there you also see what failed in each one and fix or discard it. All in chapter [75](75-ventas-sin-conexion.md) (sections 10 and 11).
- **Batches 229 to 232 in the app.** The mobile app was not changed in those batches: it still reads the offers by brand and the price the server resolves (what is charged is correct), but it **does not show** the offer's name, «No end date», the price warnings or «Change» on kit pieces; those are web only. How the offer cards look on a phone with the new data was not tested.
- **Batch 235 in the app.** Same as the web: with several warehouses step 1 comes with the **main warehouse selected** (you can change it); every product, offer and cart line says “Available: N”; ordering more is marked “Backorder: N” with its text (does not block) and also shows in the delivery summary; the “Available in …” note for other warehouses; and when sending, if any line was marked, the order goes accepting the backorder without asking again.
- **Batch 236 in the app.** The offer kit says “Can build: N” with its breakdown by piece (“52800 Strips × 6”, “14,022 avail. · limiting”); with more than 3 pieces it opens with “Show pieces (N) · limited by {SKU}” and closes with “Hide pieces (N)”. An assembled kit says “Available: N”.
- **What the app does not do yet** (done on the web): adjust the pieces of an adjustable kit, create a new delivery address, choose the town from a list (it is typed) and modify an order already requested beyond what «Change» in «My orders» allows (adding products, prices, tax, payment method, attached evidence). **Since 2026-12-15** the sales rep changes and deletes their own orders while they are not picked: [section 10](#10-changing-and-deleting-my-orders-from-the-app-2026-12-15).
- The app's own text is informal; the messages that repeat the server's are formal, as in the Spanish messages of section 5.

## 7. Statuses and transitions of the order

The guided order uses the sales order statuses (`SalesOrderStatuses`) with the status engine.

| From → to | Who | What it validates | Effects | What stays blocked afterwards |
|---|---|---|---|---|
| (new) → Draft | `sales.create` | Active client, warehouse, note ≤ 500, coherent payment method | Number `OV-#####`; prices resolved; shipping calculated | — |
| Draft → Draft (each step) | `sales.create` | What belongs to the step (products, destination) | Prices, tax and shipping are recalculated | — |
| Draft → Requested («Send order») | `sales.create` + password or fingerprint | Complete order, required signature, stock, credit | Reserves inventory; `submittedWithAuth`; «Urgent order» notice if urgent; prospect → `awaitingClientApproval` | It can no longer be edited nor the signature changed («Solo se puede editar una orden en borrador.»); only lines are modified ([18 §7](18-ordenes-de-venta.md#7-cancelling-and-modifying-a-requested-order-batch-58)) |
| Draft or Requested → Cancelled | `sales.cancel` | That nothing has been dispatched | Releases what was reserved | Everything |
| Draft or Requested → Cancelled (from «My orders», 2026-12-15) | `sales.create` and having taken the order | That nothing has been picked or invoiced | Releases what was reserved; the empty draft is deleted ([section 10](#10-changing-and-deleting-my-orders-from-the-app-2026-12-15)) | Everything |
| Requested → Partially dispatched / Dispatched | `warehouse.pick` | That the client is not «new client pending approval» | Lowers inventory | With the client not approved: `La orden es de un cliente nuevo pendiente de aprobación: no se puede despachar hasta que lo aprueben.` (422) |

## 8. Frequently asked questions of the module

- **I do not see «Guided order» or «Orders».** `sales.create` and the Sales orders module turned on are needed.
- **“Send order” asks me for the password again.** Only in the **app**: it is the seller's signature, and with the fingerprint it only asks if the session verification expired. On the **web** it is no longer asked (Batch 278).
- **I opened another seller's order and it asks me to sign.** It is the Batch 278 rule: only whoever has `sales.editothers` changes another seller's order, and by signing with their password ([18 §36](18-ordenes-de-venta.md#36-other-sellers-orders-the-permission-and-the-password-signature-batch-278-2026-12-30)).
- **I typed the wrong password several times.** It counts toward the account lockout, as when signing in.
- **The client is new and the order is «new client pending approval».** It is reserved, not dispatched. Whoever has `sales.approve_client` approves it on the client's record.
- **«Change» does not show on a kit piece.** The piece is marked «Not substitutable», has no category or sale price, or there is no other active product of the exact same category and same sale price (or it is already another piece of the kit). Whoever manages the products (category and price) or the kit (the mark) fixes it.
- **The offer card says the negotiated price is charged.** The client has a list price lower than the offer's: between the two the lowest wins.
- **A price warning showed in the cart.** Two offers at once, or an offer more expensive than the general list. It is informational: the lowest price is charged and the order can be sent.
- **The offer's kit no longer shows.** It is no longer in any published offer in effect for that client: its offer ended, was deactivated or went back to draft ([47 §4.4](47-precios-y-ofertas.md#44-offer-kits-and-the-library-batch-231)); if extended, it returns. Ordering it outside its validity gives the 422 error of [47 §7](47-precios-y-ofertas.md#7-validations-and-messages).
- **I ordered an assembled kit and it says there is not enough.** There are not enough assembled kits (stock minus reserved). Whoever has `inventory.adjust` can assemble more from the kit record (“Assemblies” tab); otherwise the shortage is left in backorder until there are kits.
- **The assembled kit does not let me change pieces.** That is normal: an assembled kit already has its pieces inside. Changing pieces only exists on offer kits.
- **A draft was left unfinished.** It is in Sales orders (or «My orders»); open it to continue or cancel it.
- **I started in the wizard and the window opened when I opened the draft (or the other way round).** It opens in the person's **last mode**, not the one used when starting (the order does not store the mode). Use **Switch to wizard** / **Switch to full form** or the small **With wizard** / **With form** button in the list.
- **«Switch to wizard» did nothing.** Before 2026-11-11 it required the order to be complete (a product on every line); now it always switches. If you still see it, the version needs updating.

The messages are in the [FAQ](faq.md#batches-223-and-226--guided-order-web-and-mobile-app), in [Batch 238](faq.md#batch-238--entry-mode-per-person-last-company-and-what-to-pick), in [Batch 229](faq.md#batch-229--offers-as-a-separate-entity-offer-kits-and-the-product-photo), in [Batch 230](faq.md#batch-230--product-dimensions-and-weight-not-substitutable-and-swapping-kit-pieces), in [Batch 231](faq.md#batch-231--offer-kit-with-library) and in [Batch 232](faq.md#batch-232--assembled-kit-with-inventory-assemble-and-disassemble).

## 9. For support

- There are no new tables for the step: it is the same `SalesOrder`. The columns `AuthorizedByName`, `SignatureFileId` and `SubmittedWithAuth` were added by Batch 222; the signature is a `StoredFile` of class SIGNATURE (owner `SALES_ORDER`), encrypted.
- The REAUTH event with `stage = sales_submit` (method, order number, session) says who sent and from which session or phone (System → Audit and security).
- Web: `web-app/src/features/sales/wizard/*`. App: `app-movil/src/app/(auth)/NewSalesOrder` and `SalesOrders`. The cart and step rules are **copied** in the app (`salesOrderRules.ts`): a change on the web must be repeated there.

## 10. Changing and deleting my orders from the app (2026-12-15)

Requirement 10 of the sales reps meeting and pending item of 2026-12-11 («Delete my order from the mobile app»). In **Orders → My orders** every order **you took** has its buttons while the warehouse **has not picked it**: a draft is edited or deleted; an order already sent (requested) is **changed** or **deleted** (cancelled). Once picked it can no longer be changed or deleted from the app: the row says why and the sales office makes the change on the web.

### 10.1 Who can and what «picked» means

- Module **Sales orders (`SALES_ORDERS`)** and permission **`sales.create`** (the one for taking orders; roles Sales, Sales supervisor and Sales office have it). **Neither** `sales.cancel` **nor** `sales.modify` is needed: it is an **ownership rule** applied by the server, without a new permission. It only works for orders **entered by the same person** (in the app, on the web or offline); someone else's order answers **403** «Solo puede cambiar o borrar los pedidos que usted tomó.» (“You can only change or delete the orders you took.”).
- **Picked** = the warehouse already took something out for the order: status **Partially shipped** or **Shipped**, a line with something dispatched or an active pick (picked or packed). An **invoiced** or **cancelled** order is not touched either.
- The office and the supervisor stay the same on the web: **Cancel** (`sales.cancel`) and **Modify** (`sales.modify`, [chapter 57](57-modificaciones-ordenes-venta.md)) for any order.

### 10.2 The buttons of «My orders»

| Order status | Buttons | What they do |
|---|---|---|
| Draft | **Edit** and **Delete** | Edit continues the guided order where it was left. Delete discards it (see 10.3). |
| Draft awaiting an overdue authorization | **Delete** | It is not edited until the request is withdrawn ([chapter 70](70-autorizacion-de-ventas-a-clientes-con-vencido.md)). Delete withdraws the request and discards it. |
| Requested | **Change** and **Delete** | Change opens «Change order» (10.4). Delete cancels it (10.3). |
| Requested with a change awaiting approval | **Delete** | The row says «It has a change awaiting approval: you can change it once it is decided.». |
| Partially shipped or shipped | none | The row says «Already picked at the warehouse: it cannot be changed or deleted.». |
| Cancelled | none | — |

**Without signal** the buttons turn off and at the top it says «No signal: changing or deleting an order needs a connection.» (there is no queue: it is done when the signal comes back). Orders saved on the phone and not sent are discarded in «Pending to send» ([75](75-ventas-sin-conexion.md)).

![My orders: Edit and Delete on the draft, Change and Delete on the requested one, the change awaiting approval and the picked one](frontend/img/own-app-lista-abajo-en-claro.png)

### 10.3 Delete

Delete asks for confirmation saying what will happen:

- **Draft**: «Delete draft OV-…? The draft is discarded and never reaches the warehouse. If it already had products, it stays in «Cancelled» with a note that you discarded it. This cannot be undone.». Without products it is **deleted** (like the empty draft on the web); with products it becomes **Cancelled** with the comment «Draft discarded by the sales rep from the app.» (nothing with history is deleted).
- **Requested**: «Delete order OV-…? The order is cancelled: the warehouse no longer prepares it and the inventory it had set aside is released. It stays in «Cancelled» with a note that you cancelled it. This cannot be undone.». It is the **usual cancellation**: it releases exactly what was reserved, deletes the backorder, withdraws the pending change or authorization and sends the «Sales order cancelled» notice; the history says «Order cancelled by the sales rep from the app, before it was picked.».
- When done, above the list: «Draft OV-… was deleted.», «Draft OV-… was discarded: it stays in «Cancelled».» or «Order OV-… was cancelled and the inventory was released.».

![The confirmation to delete a requested order](frontend/img/own-app-borrar-pedido-en-claro.png)

### 10.4 Changing a requested order

**Change** opens «Change order OV-…» with:

- **Products**: each line with − / + and the quantity (if the product is sold by pack only it says «Pack of N», it has the **Packs** and **Units** boxes since Batch 276 and − / + go pack by pack; it never goes below one pack: to take it out use **Remove**, undone with **Order again**). Below, «Products (without tax or shipping)» as a guide; the server calculates the real total.
- **Delivery**: «Pickup (the client collects it)» or one of the client's consignees (with `locations.read`; without it, the order's consignee).
- **Who asked for it at the client?** (required; filled with who authorized the order), **How did they ask?** (In person, By phone, By message, By email) and **Reason for the change** (required, up to 500).

**Save changes** records a **modification** of [chapter 57](57-modificaciones-ordenes-venta.md) in the sales rep's name: it stays in the order's modification history with who authorized at the client, how and the reason, and follows its rules: pack multiples, price (not changed from here), client credit, payment method and the **second approval** of the company or the client (if they require it, the change waits and the app says «The change to order OV-… is awaiting approval: it applies once approved.»). Without approval it applies right away: «The change to order OV-… was saved.». Raising a quantity reserves what there is; if inventory is missing the server's message shows with the button **Leave what is missing on backorder**. It never reopens a pack or undoes a pick: if the warehouse picks while you edit, the server answers «El pedido ya se recolectó en el almacén…».

What the sheet does not do (done on the web): add new products, change prices or the tax, the payment method and attach the evidence (if the client or the company require evidence, the server answers «Adjunte la evidencia de la autorización del cliente…» and the change is made on the web).

![Change order: + pack by pack, a removed product, the delivery, who asked, how and the reason](frontend/img/own-app-cambiar-listo-en-claro.png)

### 10.5 How to use it (API)

| Method and route | Permission | What it does |
|---|---|---|
| `GET /api/v1/sales-orders/{id}/own-options` | `sales.create` | If the order is yours, what Delete (`DISCARD` or `CANCEL`) and Edit (`EDIT_DRAFT` or `MODIFY`) do or why not (`deleteBlockedReason`, `modifyBlockedReason`), who authorized the order, the live lines with their pack and the `rowVersion`. |
| `POST /api/v1/sales-orders/{id}/own-delete` | `sales.create` | Deletes your own order: `result` = `DELETED` (empty draft), `DISCARDED` (draft cancelled) or `CANCELLED` (requested cancelled), with the order. |
| `POST /api/v1/sales-orders/{id}/own-changes` | `sales.create` | Records the owner's change: the same body as `POST /changes` ([57](57-modificaciones-ordenes-venta.md)) — `ops` (`QTY`, `REMOVE`, `ADD`, `TERMS`…), `authorizedByName`, `authorizationChannel`, `reason`, `terms`, `allowBackorder`, `rowVersion`; `reopenPack` is ignored. |

### 10.6 Messages

| Message | HTTP | When |
|---|---|---|
| `Solo puede cambiar o borrar los pedidos que usted tomó.` (“You can only change or delete the orders you took.”) | 403 | The order was entered by someone else. |
| `El pedido ya se recolectó en el almacén: ya no lo puede cambiar ni borrar. Si hace falta un cambio, pídaselo a la oficina de ventas.` (“The order has already been picked at the warehouse…”) | 422 | Something was already dispatched (also if it happened while editing). |
| `El pedido ya está facturado: ya no lo puede cambiar ni borrar. Si hace falta un cambio, pídaselo a la oficina de ventas.` (“The order has already been invoiced…”) | 422 | Something is invoiced. |
| `El pedido está cancelado: ya no se puede cambiar ni borrar.` (“The order is cancelled…”) | 422 | It was already cancelled. |
| `El pedido tiene un cambio esperando aprobación: espere la decisión antes de cambiarlo otra vez.` (“The order has a change awaiting approval…”) | 409 | Change with a modification awaiting approval. |
| `El pedido está en borrador: siga editándolo en el pedido.` (“The order is a draft: keep editing it in the order.”) | 422 | `own-changes` on a draft (it is edited in the guided order). |
| `La orden espera autorización por facturas vencidas: retire la solicitud para editarla o solicitarla.` | 409 | Changing a draft awaiting authorization. |
| `La orden cambió mientras se modificaba; vuelva a intentar.` | 409 | Someone else changed the order while you edited: close the sheet and open it again. |
| `Indique quién autorizó el cambio en el cliente.` / `Indique el motivo de la modificación.` | 400 | Who asked or the reason is missing (the app does not let you save without them). |
| `La cantidad de {SKU} debe ser múltiplo de {N} (paquete de {N} unidades). Por ejemplo: …` | 400 | The quantity is not a multiple of the pack. |

The questions and answers are in the [FAQ](faq.md#changing-and-deleting-my-orders-from-the-app-2026-12-15).

### 10.7 For support

- Pure rules in `SalesOwnOrderRules` (domain); service in `SalesOrderService.Own.cs` (options and delete) and `SalesOrderChangeService.CreateOwnAsync` (change; it checks «picked» again after the order lock). Controller `SalesOrderOwnController`. In the app: `ownOrderRules.ts`, `salesOwnApi.ts` and `components/sales/OwnOrderActions.tsx`.
- The owner is whoever entered the order (`SalesOrder.RequestedBy` or `CreatedBy`). The assigned sales rep (`SellerUserId`) who did not enter it cannot change or delete it from the app.
- What the sales rep did stays in the status history (comments above) and in the order's modification history; there are no new tables or scripts.

## 11. Adjusted price down to the minimum (2026-12-15)

On the products the office set up for the client with **Allow seller adjustment** (see chapter 55, section 13), the **Products** step shows the price as editable even if the sales rep does not have `sales.price`, with **Minimum: $X** under the name. The price can be lowered down to the minimum; never raised above the list price.

![Price below the minimum in the guided order](frontend/img/minimo-web-menor.png)

- Below the minimum, red text under the row says «The price of {SKU} cannot be lower than the minimum allowed for this client ($X).» and **Next** does not move on: «A price is below the minimum allowed for this client: fix it to continue.».
- Above the list price (without `sales.price`): «The price of {SKU} can only be lowered: it cannot go above the list price ($X).» and **Next** does not move on.
- With a valid price the line says **Adjusted price**; the order keeps the adjusted price and the list price for auditing.

![Adjusted price in the guided order](frontend/img/minimo-web-ajustado.png)

In the **mobile app** the row has a price field (numeric keypad) with «List: $X · Minimum: $Y», the same red warning and the same **Next** block; also offline (the minimum comes down with the download). The server is the authority: if anything slips through, it returns 400 with the minimum message.

![The adjusted price in the app](frontend/img/minimo-app-menor.png)

## 12. Payment term change pending approval (2026-12-15)

If the sales rep has **«Change payment terms»** but not **«Approve payment term changes»** and picks a term different from the client's, under the payment method it says «When you send the order, this change stays pending approval…». When they **send** it, the order is sent complete (it is **Requested** and reserves), and the final screen says «Approval was requested to change the payment term to {term}; the order moves on and will stay pending until approved.». Meanwhile it is not dispatched or invoiced. In the app, **My orders** shows the chip **«Payment term change pending approval»** and the detail explains what was requested; if rejected, the order goes back to the client's term. Full detail in chapter 70, section 13.

![The term change pending in the app's «My orders»](frontend/img/termino-pago-app-lista.png)

## 13. Partial confirmation: what the client still has to check (2026-12-15)

By default the order is confirmed **in full**. When the client confirms only part of it and has to check the rest, the seller opens the cart and turns on **Partial confirmation** (the exception: off by default). Each line then shows the **Pending confirmation** box: enter how much of that line is pending (all, part or nothing); the line shows **Confirmed: N** and the amount still **Pending**. The confirmed part is processed as always; the pending part stays **in the same order** until the client answers.

![The cart with «Partial confirmation»: what is pending on each line, what is confirmed and the amount apart](frontend/img/parcial-carrito.png)
![The same cart in the dark theme](frontend/img/parcial-carrito-oscuro.png)

**What happens to the pending part.** It does not reserve stock, is not picked or shipped, is not invoiced, does not add to the subtotal, tax or total, and does not count as sold in the analysis. The summary shows it apart, **Pending confirmation (not charged yet)**. It is not the backorder: the backorder is the confirmed part the warehouse is missing.

![The summary: the total is the confirmed part and the pending part goes apart](frontend/img/parcial-resumen.png)

- **Who can:** whoever builds orders (`sales.create`, Sales orders module). There is no new permission.
- **Validations (400, on `lines[i].pendingQuantity`):** «The quantity pending confirmation cannot be negative.», «The quantity pending confirmation cannot exceed the line quantity.», «The quantity pending confirmation can have up to 3 decimals.»; if the product is sold by pack only, the pending part also goes in multiples («The quantity of {SKU} must be a multiple of …»); in a kit, in whole units. The screen warns in red under the line and **Next** does not move on.
- **Everything pending:** on sending, 400 «The whole order is pending confirmation: confirm at least one product to send it.» (the screen says it first).
- **Turning «Partial confirmation» off** clears the pending part of every line: the order goes in full again.
- **Offline:** the order saved on the phone carries the pending part and travels to the server when sent; the estimated total is the confirmed part.

In the **mobile app**, the cart has the **Partial confirmation** button (and, when on, **Confirm the whole order** to turn it off) and, per line, the **Pending** box with **Confirmed: N**; at the bottom, the subtotal of the confirmed part and **Pending: $X**.

![The app cart with «Partial confirmation»](frontend/img/parcial-app-carrito-en-claro.png)

Confirming or discarding the pending part later is done from the order sheet (web) or from **My orders** (app): chapter 18, section 33.

## 14. Packs and Units: products sold by pack only (Batch 276, 2026-12-30)

**What it does.** When the client gets a price with the “Sold by pack only” rule, the quantity is entered in **two tied boxes**, **Packs** and **Units**. What is saved and sent to the server is always **units**; the packs are worked out from there. The price is still per unit.

**Where the rule comes from.** From the price that won **for that client** (general list, list or special price of the client or of its chain, or the product record): [47 §11.1](47-precios-y-ofertas.md#111-the-rule-comes-from-where-the-price-comes-from). That is why the same product may have the two boxes with one client and a single one with another. If the price comes from an **offer**, the way of selling of the offer line applies (Batch 277: [section 15](#15-pack-price-of-the-offer-on-the-order-batch-277-2026-12-30)).

**Who can.** Whoever takes the order (`sales.create`); there is no new permission.

**How to use it.**

| Action | Result (pack of 6) |
|---|---|
| Press **+** with the line empty | Packs 1 · Units 6 |
| Type 2 in **Packs** | Units 12 |
| Type 18 in **Units** | Packs 3 |
| Type 7 in **Units** | Packs stays empty and the red notice shows |
| Press **+** / **−** | Goes up or down one pack (from 7, + gives 12 and − gives 6) |

- **Packs** only accepts whole numbers. **Units** accepts the quantity as typed; if it is not a multiple, it is marked in red.
- In the **guided order** (web and app) the line **starts empty**: the first **+** puts 1 pack. In the **order form** and when **adding a product** in “Modify order”, choosing the product starts the quantity at 1 pack.
- In the **cart**, **−** does not go below one pack: to take the product out use **Remove**.
- A product **without** the rule has a single quantity box, as always. If it has a dispatch pack, “Pack of N” does **not** show: that pack is only a warehouse help.
- **If the client** of the order is changed, each line takes the price, the origin and the rule of the new client. The quantity typed is not touched: if it stops being a multiple, the step marks it in red.

**Where it appears.**

| Screen | What you see |
|---|---|
| Guided order, step 2: product list and offer card | “Pack of N”, **Packs** and **Units** between − and + |
| Guided order: cart | The same; − does not go below one pack |
| Order form (form mode) | **Packs** and **Units** instead of “Line N quantity”, without + or − |
| “Modify order” and addition order | **Packs** and **Units** on each line and on the products being added |
| “Confirm” what was pending confirmation | **Packs** and **Units**; **Discard** does not require it |
| Seller app | The same two boxes in the list, the offer, the cart and “Change the order” |

**Messages.**

| Case | Message | In English | HTTP |
|---|---|---|---|
| The quantity is not a multiple of the pack (screen and server, same text) | `La cantidad de {SKU} debe ser múltiplo de {N} (paquete de {N} unidades). Por ejemplo: {N}, {2N}, {3N}.` | The quantity of {SKU} must be a multiple of {N} (pack of {N} units). For example: {N}, {2N}, {3N}. | 400 (`lines[i].quantity` or `quantity`) |
| Trying to go on or send with such a quantity (screen) | `Hay cantidades que no son múltiplo de su paquete: corríjalas (el detalle sale en rojo bajo cada producto).` | Some quantities are not a multiple of their pack: correct them (the detail shows in red under each product). | — |
| The pending part is not a multiple (screen) | `Lo por confirmar también va en múltiplos del paquete.` | The pending quantity must also be a multiple of the pack. | — |
| “Change the order” in the app with a quantity that is not a multiple | `Una cantidad no es múltiplo de su paquete: use − y + para ir de paquete en paquete.` | A quantity is not a multiple of its pack: use − and + to go pack by pack. | — |

**Frequent cases.**
- **One client has to order 6 at a time and another one does not.** A different price wins for each, and the rule goes with the price.
- **I modify something else on an old order and a line has 4 units of a pack-of-6 product.** It is not blocked: a line that was already there and is not touched is not checked. Only the quantity that is changed or added is checked.
- **I confirm what was “pending” and now it asks for multiples.** The rule of **today's** price is used, not the one of the day of the order.
- **I typed another price by hand and it still asks for multiples.** A price typed by hand does not change the rule: the rule of the price that would have won applies.

![Step 2: the pack product with “Packs” 3 and “Units” 18, and the loose product with its single box](frontend/img/venta-paquete-pedido-lista-en-escritorio.png)

![With 7 units, “Packs” stays empty and the red notice shows](frontend/img/venta-paquete-pedido-error-en-escritorio.png)

More screenshots (cart, form, modify, 360 px): [L276](frontend/l276-venta-por-paquete-en-los-precios.md).

## 15. Pack price of the offer on the order (Batch 277, 2026-12-30)

When the price of a product comes from an **offer with a pack price** ([47 §12](47-precios-y-ofertas.md#12-pack-price-on-the-offer-batch-277-2026-12-30)), the order says so and shows the math. The sales rep types nothing: only the quantity.

**Step 2 “Products”.** Under the product name:

- **“Pack of 3 for $5.00”**: it is sold loose or by the pack. It has its single quantity box.
- **“Packs only: 3 for $5.00”**: it is ordered 3 at a time, with the **Packs** and **Units** boxes of [section 14](#14-packs-and-units-products-sold-by-pack-only-batch-276-2026-12-30).
- With a quantity entered, the math of the line: **“7 × $2.00 = $14.00 · Pack discount −$2.00 (2 packs) · Net $12.00”**.
- While the quantity does not reach a pack: “3 units complete a pack and lower the price.”.

![Step 2: a product “Pack of 3 for $5.00” with 7 units and another “Packs only: 3 for $5.00” with Packs 2 and Units 6, each with its discount and its net](frontend/img/precio-paquete-pedido-guiado-en-escritorio.png)

**Cart.** The cart bar says **“Saves $4.00”** next to the total. Each line repeats its pack and its math, and the amount of the line is the **net**.

![Cart: “Saves $4.00” on the bar and the two lines with their pack discount and their net (screenshot in Spanish)](frontend/img/precio-paquete-pedido-carrito-es-escritorio.png)

**Summary** (delivery and authorization steps). Before the Subtotal there are two rows: **Amount** and **Pack discount**. The **Subtotal** is already the net and the **sales tax** is calculated on it.

![Summary: Amount $26.00, Pack discount −$4.00, Subtotal $22.00, sales tax $2.53 and Total $24.53 (screenshot in Spanish)](frontend/img/precio-paquete-pedido-resumen-es-escritorio.png)

**Rules worth knowing:**

| Situation | What happens |
|---|---|
| 7 are ordered with a pack of 3 | 2 packs with a discount and 1 loose unit at the regular price. A single line |
| **Other price** is typed on the line | No pack discount: the manual price is the price |
| The product is “by pack only” and 7 are ordered | The server rejects it (400) with the multiples message |
| The client's price comes from its list, not from the offer | The pack is not shown and there is no discount |

**Order form, “Modify order” and addition.** They show the same under each line. The form says at the bottom **“Pack savings: $3.00”** above the Subtotal. In “Modify order”, the preview of the change shows “Pack discount $2.00 → $3.00” when the quantity goes from 7 to 9.

The screen preview uses the same math as the server; the amount that counts is the one the server stores. Rules and API: [18 §35](18-ordenes-de-venta.md#35-pack-price-of-the-offer-the-discount-of-the-line-batch-277-2026-12-30).
