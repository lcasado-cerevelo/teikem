# Sale by pack on prices and own price by client and chain (screens, Batch 276)

For staff. The rules, the API and the exact error messages are in [47 §11 — Sale by pack on prices and own price](../47-precios-y-ofertas.md#11-sale-by-pack-on-prices-and-own-price-batch-276-2026-12-30), [55 §14](../55-precios-especiales-y-ofertas.md#14-own-price-and-sale-by-pack-on-special-prices-batch-276-2026-12-30), [53 §12](../53-cadenas.md#12-chain-price-batch-276-2026-12-30) and [48 §14](../48-pedido-guiado.md#14-packs-and-units-products-sold-by-pack-only-batch-276-2026-12-30); here you see where each thing is on the web. The screens were walked through on desktop and at 360 px, in Spanish and English and in light and dark theme, with no sideways scrolling. The `venta-paquete-precios-*` and `venta-paquete-pedido-*` screenshots are in the `img/` folder; the product, client and chain names in them are test data.

## Products & inventory › New / Edit product › “Prices” block

**“Sold by pack only” is no longer in the Packaging block.** It is in **Prices**, next to **Sale price**. It requires `inventory.manage`.

- The checkbox **“Sold by pack only”** and, next to it, **“Units per sale pack”**.
- The units field is enabled by checking the box; unchecking it clears the field.
- With a valid quantity, below it says **“On orders it is ordered 6 at a time.”**.
- Checked without units, on saving the field shows “Specify how many units the sale pack contains.”.
- It does not depend on the Packaging block: it can be checked on a product with no pack at all.

![Prices block: Purchase cost, Sale price 15, “Sold by pack only” checked and “Units per sale pack” 6](img/venta-paquete-precios-producto-en-escritorio.png)

![The same at 360 px, dark theme: the fields stacked](img/venta-paquete-precios-producto-en-movil-oscuro.png)

## Prices and offers › price list › Lines

Accounting → Prices and offers → a list. It requires `sales.pricelist`.

- The lines table has the new **“By pack”** column, between **Price** and **Photo**: a checkbox and, next to it, the pack quantity.
- Checking the box enables the quantity; it is saved when you leave the field or press Enter. Unchecking it saves right away.

![General list with two lines: one with a pack of 12 and another with a pack of 6 in the “By pack” column](img/venta-paquete-precios-lista-en-escritorio.png)

- To add a line, below **Product or kit** and **Price** are **“Sold by pack only”** and **“Units per sale pack”**.
- When you choose the product the rule on its record is proposed and below it says **“On orders it is ordered 6 at a time. This is the rule on the product's page; you can change it.”**.

![Adding a line: the chosen product brings the rule of its record, pack of 6](img/venta-paquete-precios-lista-agregar-en-escritorio.png)

At 360 px each line becomes a card and “By pack” sits between “Price” and “Photo”.

![The list at 360 px: each line as a card, with “By pack” and its quantity](img/venta-paquete-precios-lista-en-movil.png)

## Clients and contracts › client record › “Special prices” panel

Lists → Clients and contracts → the client → **“Special prices”** panel (it opens with its title).

**At the top of the panel: “Price given to the client”.** It has two options, **“Lowest price”** and **“Client price”**, and the **Save** button, off while there is no change. Below, the help of the chosen option. Whoever has `clients.update` changes it; the rest read it.

**Add row.** **Product or kit**, **Price**, **Allow seller adjustment**, **From** and **To** are joined by **“Sold by pack only”** and **“Units per sale pack”**. When you choose the product the rule on its record is proposed.

![Client on “Lowest price”: on choosing the product, the add row brings “Sold by pack only” with 6 units](img/venta-paquete-precios-cliente-agregar-en-escritorio.png)

**With “Client price”.** The panel's subtitle becomes “This client's own prices, before IVU. They are charged even if there is a lower one or an offer.”. The table has the **“By pack”** column (“Pack of 6” or “—”). If a special price is higher than the general list, the **“Special price warnings”** box says the own price is charged, and **“Charged today”** shows that price with the “Special price” chip.

![Client on “Client price”: the warning “Own price higher than the general list…”, the “By pack” column with “Pack of 6” and “Charged today” $12.00](img/venta-paquete-precios-cliente-tabla-en-escritorio.png)

**Change price** (pencil) opens “Change the special price of {SKU}”, with the same two fields. Checked without units, on saving the red notice shows.

![The “Change the special price of…” window with the box checked, the units empty and “Specify how many units the sale pack contains.”](img/venta-paquete-precios-cliente-cambiar-en-escritorio.png)

## Chains › chain record › “Special prices” panel

Lists → Chains → the chain. It is the same panel, with **“Price given to the chain's clients”** and the options **“Lowest price”** and **“Chain price”**. Whoever has `sales.chain` changes it. The “New chain” window does not ask for it.

On a narrow record or on the phone each price becomes a card, with its “By pack” row.

![Chain on “Chain price”: the help, the warning of a higher own price and the special price as a card, with the chain's “Charged today”](img/venta-paquete-precios-cadena-en-escritorio.png)

## Prices and offers › offer window

If the offer carries a product that some client or chain on own price has on its list, the **“Warnings (they do not block saving)”** box says so and names each one with the price it is charged: “Client {name} · {price}” or “Chain {name} · {price}”.

![Offer window: “The offer does not apply on … to these clients or chains…” and below a client and a chain with $12.00](img/venta-paquete-precios-oferta-en-escritorio.png)

## Guided order › step 2 “Products”

A product that is sold by pack only **to that client** says **“Pack of 6”** and has two boxes, **Packs** and **Units**, between **−** and **+**. The product without a rule keeps its single box.

![Step 2: “Nitrile gloves size M” with Packs 3 and Units 18; “Elastic bandages” with a single box](img/venta-paquete-pedido-lista-en-escritorio.png)

With units that are not a multiple, **Packs** stays empty, **Units** is marked in red and the message shows below.

![7 units: Packs empty and “The quantity of … must be a multiple of 6 (pack of 6 units). For example: 6, 12, 18.”](img/venta-paquete-pedido-error-en-escritorio.png)

The **offer card** has the same boxes when the price charged has the rule (in the screenshot, the offer is higher than the client's negotiated price, which is the one charged).

![Offer card with “Pack of 6”, the price charged and Packs / Units at the bottom (screenshot in Spanish)](img/venta-paquete-pedido-oferta-es-escritorio.png)

In the **cart**, − does not go below one pack; to take the product out there is **Remove**.

![Cart: the pack line with Packs 3, Units 18 and $36.00; the loose line with 5 and $7.50](img/venta-paquete-pedido-carrito-en-escritorio.png)

![Step 2 at 360 px, dark theme: Packs and Units under the product name](img/venta-paquete-pedido-lista-en-movil-oscuro.png)

## Sales order › form and “Modify order”

In the **order form**, the line of a pack product replaces “Line N quantity” with **Packs** and **Units** (without + or −). On choosing the product it starts at 1 pack.

![Form: Packs empty and Units 7 in red, with the multiples message and the other notices of the line (screenshot in Spanish)](img/venta-paquete-pedido-formulario-es-escritorio.png)

In **“Modify order”** (step 1, Lines) each pack line has the two boxes, and a product that is added starts at 1 pack. The same goes for the addition order and for **Confirm** on what was pending confirmation.

![“Modify order OV-…”: the line that was already there with 7 units and the red message; the added one with Packs 1 and Units 12 (screenshot in Spanish)](img/venta-paquete-pedido-modificar-es-escritorio.png)

## Printed dispatch document

The dispatch document PDF prints, under the quantity of each line, its equivalent in the product's **dispatch pack**: “= 3 × Pack of 6” and, if some are left over, “+ 2 loose”. There is no screenshot: the PDF is built in the browser and was tested through its rules ([73 §4.2](../73-tablero-y-documento-de-despacho.md#42-what-it-carries)).

## Screen texts

| Where | Text |
|---|---|
| Product record, lists and special prices | “Sold by pack only” · “Units per sale pack” · “On orders it is ordered {n} at a time.” · “This is the rule on the product's page; you can change it.” |
| Column of lists and special prices | “By pack” · “Pack of {n}” |
| Client record | “Price given to the client” · “Lowest price” · “Client price” · “Save” · “Price setting saved.” |
| Chain record | “Price given to the chain's clients” · “Lowest price” · “Chain price” |
| Order | “Packs” · “Units” · “Pack of {n}” |
| Screen notices | “Specify how many units the sale pack contains.” · “Units per sale pack must be a number greater than 0 (up to 3 decimals).” |
