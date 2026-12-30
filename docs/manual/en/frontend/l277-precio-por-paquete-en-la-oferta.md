# Pack price on the offer and discount per line (screens, Batch 277)

For staff. The rules, the API and the exact error messages are in [47 §12 — Pack price on the offer](../47-precios-y-ofertas.md#12-pack-price-on-the-offer-batch-277-2026-12-30), [18 §35](../18-ordenes-de-venta.md#35-pack-price-of-the-offer-the-discount-of-the-line-batch-277-2026-12-30), [48 §15](../48-pedido-guiado.md#15-pack-price-of-the-offer-on-the-order-batch-277-2026-12-30), [19 §7](../19-facturacion.md#7-pack-discount-on-the-invoice-and-on-the-credit-note-batch-277-2026-12-30), [20 §6](../20-devoluciones-de-venta.md#6-returning-a-line-with-a-pack-discount-batch-277-2026-12-30) and [49 §11](../49-quickbooks.md#11-the-pack-discount-in-the-file-batch-277-2026-12-30); here you see where each thing is on the web. The screens were walked on desktop and at 360 px, in light and dark theme, without sideways scrolling. The data in the screenshots is test data. The usual example: unit at $2.00, pack of 3 for $5.00.

## Prices and offers › offer window › Lines

Accounting → Prices and offers → Offers → an offer. Requires `sales.pricelist`.

- The lines table has the new **“Pack price”** column, between **Offer price** and **Shopper texts**.
- Line without a pack: **Add pack** button. Line with a pack: **“Pack of 3 = $5.00”**, below it “16.67% off; regularly $6.00”, the **pencil** to change it and, if it applies, the **“By pack only”** chip.
- A kit says **“Kit: by unit only”**.
- The **Pick a product** row has its own **Add pack**, between **Offer price** and **Add**.

![Offer lines: a kit “Kit: by unit only”, two lines “Pack of 3 = $5.00” and one “Pack of 3 = $4.96” with the “By pack only” chip](img/precio-paquete-oferta-ficha-en-escritorio.png)

## The “Pack price: {SKU}” window

It opens with **Add pack** or with the pencil of the line.

- **Unit price**, and in one row **Pack of**, **Pack price**, **Discount %** and the **By pack only** checkbox.
- Entering the price calculates the percentage, and the other way around. The price is what is saved.
- Below, in bold, the result: “Pack of 3 = $5.00; without the discount it would be $6.00 (16.67% off).”, followed by how it is sold.
- **Cancel** and **Save**. On a line that already has a pack there is also **Remove pack**.
- An error is marked in red under its field, with the same text as the server.

![The window with Unit price 2, Pack of 3, Pack price 5 and Discount % 16.67; below “Sold as loose units at $2.00 each or by the pack.”](img/precio-paquete-oferta-renglon-en-escritorio.png)

![The same window at 360 px: the fields stacked](img/precio-paquete-oferta-renglon-en-movil.png)

## “Add several products to the offer”

Each checked product has, next to its offer price, **Add pack**. Pressing it unfolds the same four fields below and the button changes to **Remove pack**. **Add (N)** adds all the lines with their pack.

![Three checked products: one with a pack of 3 for $5.00, another with 15% and “By pack only” ($5.10), and one without a pack](img/precio-paquete-oferta-varios-en-escritorio.png)

## The warning that a list beats the offer

In the **“Warnings (they do not block saving)”** box, at the top of the offer window: “The unit price of {SKU} in the offer does not beat the one on these lists. Their clients are charged the list price and the pack does not apply:” and below it each list with its price.

![Offer warnings: the product is at $2.00, the general list has it at $1.90; below “General list … · $1.90” (screenshot in Spanish)](img/precio-paquete-oferta-aviso-es-escritorio.png)

## Guided order › step 2 “Products”, cart and summary

- Under the name: **“Pack of 3 for $5.00”** or **“Packs only: 3 for $5.00”**.
- With a quantity: “7 × $2.00 = $14.00”, **Pack discount −$2.00 (2 packs)** and **Net $12.00**.
- The “by pack only” product has **Packs** and **Units**; the other one, its single box.

![Step 2: the first product with 7 units and net $12.00; the second, packs only, with Packs 2, Units 6 and net $10.00](img/precio-paquete-pedido-guiado-en-escritorio.png)

![The first product at 360 px, dark theme: the math stacked under the quantity and the price (screenshot in Spanish)](img/precio-paquete-pedido-guiado-es-movil-oscuro.png)

The **cart** bar says **“Saves $4.00”** next to the total, and the amount of each line is the net.

![Cart: “Saves $4.00 · $22.00” on the bar and the two lines with their math (screenshot in Spanish)](img/precio-paquete-pedido-carrito-es-escritorio.png)

The **Summary** separates **Amount**, **Pack discount** and **Subtotal**.

![Summary: Amount $26.00, Pack discount −$4.00, Subtotal $22.00, sales tax $2.53, Total $24.53 (screenshot in Spanish)](img/precio-paquete-pedido-resumen-es-escritorio.png)

## Sales order › form, order window and “Modify order”

The **order form** shows the same under each line and, at the bottom, **“Pack savings: $3.00”** above the Subtotal.

![Form: line 1 with 7 units and net $12.00; line 2, packs only, with Packs 1 and Units 3; at the bottom “Pack savings: $3.00” (screenshot in Spanish)](img/precio-paquete-pedido-formulario-es-escritorio.png)

The **order window** adds the **Amount**, **Discount** (with “2 packs” below) and **Net** columns, and the line “Amount $14.00 · Pack discount −$2.00” above the totals. Below, under “Invoices and QuickBooks”, the two partial invoices.

![Window of the order dispatched in two parts: Amount $14.00, Discount −$2.00, Net $12.00 and Total $13.38 (screenshot in Spanish)](img/precio-paquete-pedido-orden-es-escritorio.png)

In **“Modify order”**, the preview shows how the discount changes.

![Preview of the change: Quantity 7 → 9, Pack discount $2.00 → $3.00, sales tax $1.38 → $1.73 (screenshot in Spanish)](img/precio-paquete-pedido-modificar-es-escritorio.png)

## Billing › invoice and credit note

The **invoice** with any line with a discount replaces the “Subtotal” column with **Amount**, **Discount** and **Net**.

![Partial invoice of 4 units: Amount $8.00, Discount −$1.00, Net $7.00; “Amount $8.00 · Pack discount −$1.00”](img/precio-paquete-pedido-factura-en-escritorio.png)

The **credit note** shows the same columns: the discount is what is subtracted from the credit.

![Draft note for one returned unit: Amount $2.00, Discount −$1.00, Net $1.00 (screenshot in Spanish)](img/precio-paquete-pedido-nota-es-escritorio.png)

In **“New credit note”**, the line says how much discount it has and how much was charged, and the window warns that the system calculates the exact amount when you save.

![“New credit note” at 360 px: “Pack discount −$1.00 · charged $7.00” and the notice under the value of the lines (screenshot in Spanish)](img/precio-paquete-pedido-nota-nueva-es-movil.png)

## Sales returns › “Credit”

If a draft invoice has part of the same order line, **Credit** shows the server's rejection in red.

![“Credit DV-…” at 360 px: “Issue or cancel draft invoice FAC-… before crediting the return…” (screenshot in Spanish)](img/precio-paquete-pedido-devolucion-aviso-es-movil.png)

## Settings › Operation › QuickBooks

In the **Items** block, two new fields: **Discount item** and **Discount account**, with their help below. Requires `admin.tenant`.

![Items block: IVU item, Shipping item, Discount item “Discount” and Discount account “Sales” (screenshot in Spanish)](img/precio-paquete-pedido-quickbooks-es-escritorio.png)

## Printed dispatch document

With any line with a discount, the PDF adds the **Discount** and **Net** columns and, in the totals, **Amount** and **Pack discount**. There is no screenshot: the PDF is built in the browser and was tested through its rules ([73 §13](../73-tablero-y-documento-de-despacho.md#13-pack-discount-on-the-dispatch-document-batch-277-2026-12-30)).

## Screen texts

| Where | Text |
|---|---|
| Offer column and window | “Pack price” · “Pack price: {sku}” · “Unit price” · “Pack of” · “Pack price” · “Discount %” · “By pack only” |
| Offer buttons | “Add pack” · “Remove pack” · “Save” |
| Offer line | “Pack of {n} = {price}” · “{pct}% off; regularly {regular}” · “No discount” · “Kit: by unit only” |
| Result in the window | “Pack of {n} = {price}; without the discount it would be {regular} ({pct}% off).” · “Sold as loose units at {price} each or by the pack.” · “Sold by pack only: on orders it is ordered {n} at a time.” |
| Offer notices | “Pack price saved.” · “Pack removed: the product is sold as loose units.” · “Check the pack of: {skus}.” |
| Order | “Pack of {n} for {price}” · “Packs only: {n} for {price}” · “Pack discount” · “Net” · “Saves {amount}” · “Pack savings: {amount}” · “{n} units complete a pack and lower the price.” |
| Order, invoice and note | “Amount” · “Discount” · “Net” · “Amount {amount} · Pack discount −{discount}” |
| Invoice and credit note | “This line already has a pack discount of {amount}: it stays when you change the unit amount.” · “Pack discount −{discount} · charged {net}” · “The credit note was recalculated on approval: it went from {before} to {total}.” |
| QuickBooks settings | “Discount item” · “Discount account” |
