# 77 — The sales order PDF (sales rep app and server)

<!-- kemi:staff -->

Requirement 13 of the sales and routes plan (2026-12-15). The sales rep **generates, views and shares** the document of a sales order as a PDF right from the app, to send it to the customer by WhatsApp, email or any other app on the phone. The **server** builds the document (always with the current data of the order) and the app downloads it, opens it and offers to share it.

Sales orders in general are in chapter [18](18-ordenes-de-venta.md), ordering from the phone in [48](48-pedido-guiado.md) and the app in [45](45-app-movil.md).

## 1. What it is and who it is for

- **The sales rep**: out in the field, opens the order in «My orders» and sends the customer the PDF with what they ordered, the prices and the total.
- **The office**: can request the same PDF through the API (for example, to attach it to an email by hand).
- **Support**: section 6 lists each message, its HTTP code and what to do.

## 2. Permissions and module

| What | Permission | Module |
|---|---|---|
| View and share the PDF of an order | `sales.view` | `SALES_ORDERS` |
| See the «My orders» list in the app | `sales.create` and `sales.view` | `SALES_ORDERS` |

- The PDF has **the same access as the order detail** (`GET /api/v1/sales-orders/{id}`): if a person cannot see the order (another company, outside their warehouse or client scope, or any «see only mine» rule the detail applies), they cannot download its PDF either and get **404**.
- The customer's address and phone only appear in the document if the requester has **`clients.read`** (the same rule as the order email preview). Without it, the customer's name and code appear.

## 3. What the document carries

![The PDF of a requested order: company, number, dates, customer, delivery, sales rep, order medium, payment method and term, lines with their price type, totals and notes](frontend/img/r13-pdf-documento.png)

| Part | What it shows |
|---|---|
| Header | The company logo (the one in Settings → Brand, light-background version; PNG, JPG or WebP), its name, address and phone; on the right «SALES ORDER», the number (OV-#####), the order date and the required date |
| Customer | Name with its code and, with `clients.read`, the address and phone |
| Delivery | «Deliver to:» with the consignee and its address, or «Pickup at the warehouse:» with the warehouse |
| Sale data | Sales rep, order medium, payment method (with «Consignment» when it applies) and payment term; anything not given shows «—» |
| Lines | #, SKU, product (with the kit pieces below it and «(exempt)» when it carries no tax), price type (Offer, Special price or Chain price; the regular price has no label), quantity, price and amount |
| Totals | Subtotal, shipping charge (with its reason), the tax broken down by component (state and municipal IVU) and the total, **exactly as the system saved them** (nothing is recalculated). If a partial exemption period covers products of the order (Batch 275), the shipping IVU is not split by component: it goes on its own row «IVU del envío» |
| Notes | The order notes, if any |
| Footer of every page | Company, order number, when it was generated and «Page X of Y» |

- A long order is split into several pages and the table header repeats on each one; the totals and notes go at the end.
- **It carries no internal data**: no reserved quantities, no backorder, no costs, no margins, no price list name, no approver, no payment-change note. Lines removed by a modification do not appear either.
- **Status**: any order can be printed. A **draft** carries the «DRAFT» mark and the note «This order is a draft: it has not been sent yet.»; a **cancelled** one, «CANCELLED» and «This order was cancelled.».
- **Language**: the app's (or the request's: `?lang=es|en`, `X-Lang` or `Accept-Language`; if none, the company's). The document labels are translated on the server; product, customer and catalog names appear as stored.
- The file is named after the order: `OV-00012.pdf`. It weighs about 50 KB (the font travels inside the PDF so it looks the same on any phone).

## 4. In the app: «View PDF» and «Share PDF»

![Order detail in «My orders» with «View PDF» and «Share PDF»](frontend/img/r13-app-pdf-detalle.png)

![The same detail in the dark theme](frontend/img/r13-app-pdf-detalle-oscuro.png)

1. In **Orders → My orders**, tap the order to open its detail. A draft continues in the order (it does not open the detail); a draft awaiting authorization does open it, and its PDF carries the «DRAFT» mark.
2. **View PDF** downloads the document and opens it in the phone's PDF viewer to review it. If the phone has no viewer, the share sheet opens (Drive, email… can open it).
3. **Share PDF** downloads the document and opens the system share sheet: WhatsApp, email, messages, Drive, etc. The sheet title is «Order OV-#####».
4. Every tap downloads the PDF **again**, so the customer always gets the current data. The file stays in the app's temporary storage (the phone cleans it on its own).

**Without signal** both buttons turn off and say «The PDF is prepared on the server: it needs signal.». An order saved offline has no PDF yet: it must be sent first (chapter [75](75-ventas-sin-conexion.md)).

![Without signal: the buttons turned off and the notice](frontend/img/r13-app-pdf-sin-senal.png)

## 5. The API

`GET /api/v1/sales-orders/{publicId}/pdf?lang=es|en` — permission `sales.view`, module `SALES_ORDERS`.

- **200** with `application/pdf` and `Content-Disposition: attachment; filename=OV-#####.pdf`; `Cache-Control: private, no-store` (not kept in intermediate caches).
- **404** «Sales order not found.» if it does not exist in the company or the person cannot see it.
- **403** if the `sales.view` permission is missing or the module is off.

## 6. Messages and what to do

![An order that can no longer be seen: the message below the buttons](frontend/img/r13-app-pdf-no-existe.png)

| Message in the app | When (HTTP) | What to do |
|---|---|---|
| «The PDF is prepared on the server: it needs signal.» | The phone has no connection (no request) | Find signal and tap the button again |
| «No signal: the PDF could not be prepared. Try again when you are connected.» | The connection dropped during the download | Retry when there is signal |
| «The order was not found or you no longer have access to it.» | 404 «Sales order not found.» | The order belongs to another company, is no longer in your scope or the link is old: refresh the list |
| «You do not have permission to view this order.» | 403 | Ask an administrator for the `sales.view` permission |
| «This phone does not allow sharing files from the app.» | The share sheet is not available (no request) | Use «View PDF» and share from the viewer |
| «The PDF could not be prepared. Try again.» | Any other error (500, a response that is not a PDF) | Retry; if it persists, tell support the order number |

## 7. Frequent cases

- **The customer says the total does not match**: the PDF shows the amounts saved in the order; if the order was modified later, share the PDF again (every tap brings the current data).
- **I want to send it in English**: switch the app language to English (Profile) and tap the button again; the document comes out in English.
- **The logo does not show**: the logo must be uploaded in Settings → Brand (light-background version) as PNG, JPG or WebP; an SVG logo is not drawn in the PDF.
- **The customer's address does not show**: the person lacks `clients.read`, or the customer has no physical or mailing address.

## 8. Technical notes

- The document is drawn with SkiaSharp (the same library that makes the photo thumbnails) in letter size, with the «Teikem Doc Sans» font embedded (a Latin subset of Lato, SIL Open Font License; see `src/Teikem.Infrastructure/Documents/Fonts/LEEME.txt`).
- The app uses `expo-file-system`, `expo-sharing` and `expo-intent-launcher`: **it needs an APK built with them** (`construir-apk`); an older APK does not have these modules.
- Tests: `SalesOrderPdfTests` (content, language, draft and cancelled, pages, odd characters, nothing internal), `SalesOrderPdfSqlTests` (against real SQL Server), `npm run test:salespdf` in `app-movil` and the visual check `scripts/visual-sales-pdf.cjs`.

## 9. Pack discount (Batch 277, 2026-12-30)

If a line of the order has a **pack discount** from an offer ([18 §35](18-ordenes-de-venta.md#35-pack-price-of-the-offer-the-discount-of-the-line-batch-277-2026-12-30)), the PDF shows it:

| Part | What it shows |
|---|---|
| Line | The unit price and the **amount** (quantity × price). Below, at the foot of the line, **“Pack discount”** with the amount as a negative number and **“Net”** in bold |
| Totals | Before the Subtotal, **“Amount”** and **“Pack discount”**. The Subtotal is already the net |

- The total of the PDF matches the one on screen: nothing is recalculated.
- An order without a discount comes out the same as before.
- In Spanish the labels are «Descuento por paquete» and «Neto».
- The email with the order ([18 §29](18-ordenes-de-venta.md#29-email-with-the-order-when-it-is-requested-batch-243)) carries the same rows.
