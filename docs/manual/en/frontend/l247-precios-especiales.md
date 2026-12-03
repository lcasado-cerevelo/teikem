# L247 — Special prices and offers by client and by chain (staff web)

Batch 247 (2026-11-26). Six screens change: the **chain record** (Lists → Chains: “Special prices” and “Offers” panels), the **client record** (Lists → Clients & contracts: “Special prices” panel), **Accounting → Prices and offers** (the “Also show special prices” switch, the dedicated list and the offer editor with “Include” and “Exclude”) and the **sales order** and the **guided order** (the origin of each price). Rules, permissions and messages: [chapter 55](../55-precios-especiales-y-ofertas.md). Each error message: [FAQ](../faq.md).

Screenshots of the walkthrough `web-app/e2e/lote247-precios-especiales.spec.ts` with the test API **without email**; they are in `img/l247-*.png` (24 images: 6 screens × 4 aspects). The data is what the walkthrough itself creates: the chain “Walgreens SPX” with two clients (“FARMACIA SPX UNO” and “FARMACIA SPX DOS”), three products (SPX-A, SPX-B, SPX-C), the “Lista general SPX” (A = 10, B = 14, C = 18), special prices of the chain (A = 8, B = 15, C = 17 until 11/30/2026), one of client DOS (A = 7.50), the offer “Verano SPX” (C = 16, only for the chain) and a draft order of client UNO. Four runs: **1440 px in Spanish with light theme** (`escritorio-es-light`), **1440 px in English with dark theme** (`escritorio-en-dark`), **390 px in Spanish with dark theme** (`movil-es-dark`) and **390 px in English with light theme** (`movil-en-light`). Each run checks that there is no horizontal page scroll, that table rows are 56 px or less (where the table is a table) and that the panels do not overflow. **The screenshots of this document are the desktop ones in English with dark theme; the other three variants of each screen have the same name with their suffix** (for example `l247-cadena-movil-es-dark.png`).

> **Texts in the interface language.** In the English screenshots the price warning, the name of the dedicated list (“Special price — Walgreens SPX (from 10/26/2026 to 11/30/2026)”) and the offer validity (“from 10/26/2026, no end date”) appear in English and with the company's dates (MM/DD/YYYY). The server keeps Spanish only as a fallback.

## 1. Chain record: “Special prices” and “Offers”

**Who can.** See: `sales.view` or `sales.pricelist` (and `sales.chain` / `clients.read` / `sales.view` to open Chains). Add, change and remove: `sales.pricelist`. `SALES_ORDERS` module.

**How it is used.** Lists → **Chains** → the chain. Under “Chain clients”, “Add by name” and “Sales” there are two new panels.

![Record of the chain “Walgreens SPX”, dark theme, 1440 px: under “Sales”, the “Special prices” panel (3) with the add row, the warnings box, three prices and the “Offers” panel (1) with “Verano SPX”](img/l247-cadena-escritorio-en-dark.png)

What is seen:
- On the left the list of chains (just one, “Walgreens SPX”, with 2 clients); on the right the record, in one column: name and notes, “Chain clients”, “Add by name” (collapsed), “Sales” (collapsed), **“Special prices”** and **“Offers”** (both open).
- **“Special prices”** (counter 3): “The chain's prices, before IVU: every client of the chain gets them unless it has a lower price of its own.” A row to add with **Product or kit**, **Price**, **From** (today) and **To**, the orange **“Add special price”** button and the help “The price is before IVU. The client's exemptions are applied afterwards, on the price charged.” On the right, the **“Also show expired”** switch (off).
- The amber box **“Special price warnings”**: “Special price higher than the general list: SPX-B at $15.00 and in the general list at $14.00. The lower price is charged; please fix the special price.”
- The three prices, **as cards** (the record is narrow for a seven-column table): each with **Price**, **From**, **To**, **Status**, **General list** and **Charged today**, and the pencil and trash buttons.
  - **SPX-A**: $8.00, in effect, no end date; general list $10.00; **charged today $8.00 with the green chip “Chain Walgreens SPX”**.
  - **SPX-B**: $15.00 with an **amber triangle** (higher than the general list); general list $14.00; **charged today $14.00 with the gray chip “General list”**.
  - **SPX-C**: $17.00, “To” in amber “11/30/2026 · Expires in 5 d”; general list $18.00; **charged today $16.00 with the chip “Offer Verano SPX”** (the offer is cheaper than the chain's price).
- Below, the “Sort by” button and the pagination with “Export”.
- **“Offers”** (counter 1), read only: “The current offers that apply to this chain (read only).” A table with **Offer**, **Validity**, **How it applies** and **Lines**: “Verano SPX”, “From 10/26/2026, no end date”, chip **“Included”**, 1. Below, the link “See all offers in Prices and offers”.

> On the desktop the prices appear as cards, not as a table, because the panel is narrower than the table's minimum width. The walkthrough measures the rows only when there is a table.

The same screens in Spanish with light theme (`l247-cadena-escritorio-es-light.png`) and on the phone (`l247-cadena-movil-en-light.png`, 390 px): the panel takes the full width and each price is a card, with no horizontal scroll.

## 2. Client record: “Special prices”

**Who can.** Same as above. `SALES_ORDERS` module.

**How it is used.** Lists → **Clients & contracts** → the client → **“Special prices”** panel (the record starts with the panels collapsed; open it with its title).

![Record of “FARMACIA SPX DOS”, dark theme: “Special prices” panel (1) with its own price of $7.50 and, below, “From its chain "Walgreens SPX"” read only with the three prices of the chain](img/l247-cliente-escritorio-en-dark.png)

What is seen:
- The client list on the left (with the “Chain” filter and the orange chip “Walgreens SPX” on each client) and the record on the right: “Addresses”, “Tax profile”, “Sales”, “Chain” (says “Walgreens SPX”) and **“Special prices”** (counter 1).
- “This client's own prices, before IVU. They win over the general list when they are lower.” The add row, the IVU help and “Also show expired”.
- **Its own price:** SPX-A **$7.50**, in effect, no end date, general list $10.00, **charged today $7.50 with the chip “Special price”**. It beats the chain's ($8.00) for being lower.
- **“From its chain "Walgreens SPX"”** with the link **“Open the chain”** and the help “Read only: change them on the chain's page. A lower price of its own wins over the chain's.” Below, the three prices of the chain, **without pencil or trash**. What is charged today **to this client**: SPX-A $7.50 “Special price” (its own, not the chain's), SPX-B $14.00 “General list” and SPX-C $16.00 “Offer Verano SPX”.
- Further down “Client documents”, “Printing and portal”, “Phones and emails”, etc. continue as always. In this screenshot no normal list includes the client, which is why “Price lists that include it” does not appear.

On the phone (`l247-cliente-movil-en-light.png`, 390 px, light theme) the record is one column: the add row becomes one field per line and each price is a card with “Charged today” and its chip; there is no horizontal scroll.

## 3. Prices and offers: the switch and the dedicated lists

**Who can.** `sales.pricelist` (the screen). `SALES_ORDERS` module.

**How it is used.** Accounting → **Prices and offers**. The filter carries the new **“Also show special prices”** switch (off by default; it is remembered).

![Prices and offers, dark theme, with the “Also show special prices” switch on: four lists (three “Special price of …” and “Lista general SPX”) and the offer “Verano SPX” as a card](img/l247-listas-escritorio-en-dark.png)

What is seen:
- At the top, **Search**, **Status**, **Show deactivated**, **Also show special prices** (on, green) and **Clear**; on the right **New price list** and **New offer**.
- **Price lists** (4), a table with **Name**, **Validity**, **Status**, **Applies to** and **Lines**. The dedicated ones carry the name as a gray chip **“Special price of FARMACIA SPX DOS”** (Applies to “Only that client”) and **“Special price of Walgreens SPX”** (two, with different validities: “10/26/2026 – 11/30/2026” and “10/26/2026 – no end”; “Only that chain”). “Lista general SPX” appears with its normal name and “All clients”. With the switch off only the latter appears. The rows are one line tall.
- **Offers** (1): the “Verano SPX” card with “In effect”, “Applies today”, “From 10/26/2026”, the amber box “No end date: valid until you deactivate it”, the chip **“Chosen only: 1”** and “Open offer”.

![The dedicated list “Special price — Walgreens SPX (from 10/26/2026 to 11/30/2026)” open: chips “In effect” and “Special price of Walgreens SPX”, the note with “Open the page”, name and date fields, one line SPX-C at 17 and the buttons “Back to draft” and “Deactivate”](img/l247-lista-dedicada-escritorio-en-dark.png)

When opening a dedicated list:
- The chips “In effect” and **“Special price of Walgreens SPX”**.
- The note: “This list is the special price of "Walgreens SPX": its name, dates and who it applies to are changed in "Special prices" on its page. Here you can change prices, publish or deactivate.” with the link **“Open the page”**.
- **Name**, **Valid from**, **Until** and “Applies to all clients” (unticked), which **cannot be changed** (the walkthrough checks that the name is disabled). The name says “from 10/26/2026 to 11/30/2026” while the “Until” field says 11/30/2026: the server builds it like that.
- The line (SPX-C, sale price $20.00, **price 17**, “Add photo”, remove) is still editable, and below **“Back to draft”** and **“Deactivate”**. There are no client or chain sections.

## 4. The offer editor: “Include” and “Exclude”

**Who can.** `sales.pricelist`. `SALES_ORDERS` module.

**How it is used.** Prices and offers → “Open offer” on the card (or “New offer”).

![“Verano SPX” window, dark theme: “Who it applies to” section with the “Include” box (chip “Chain Walgreens SPX”, “Add client” and “Add a chain”) and the “Exclude” box off with “Remove what is chosen in the other box to use this one.”](img/l247-oferta-escritorio-en-dark.png)

What is seen:
- The state chips: “In effect”, “Applies today” and “Chosen only: 1”. Then, name, notes, “Valid from” and “Until (blank = no end date)” with the amber notice “"Until" is blank: the offer has no end date and is valid until you deactivate it.” and the photo.
- **“Who it applies to”**: “The offer is only for the chosen clients and chains.” and two boxes side by side.
  - **“Include”** (“Only these clients and chains receive the offer.”): the chip **“Chain Walgreens SPX”** with its ×, the **“Add client”** search box and the **“Add a chain”** dropdown (“Choose a chain…”).
  - **“Exclude”** (“Everyone receives the offer except these clients and chains.”): in gray, with “Nobody chosen yet.” and **“Remove what is chosen in the other box to use this one.”** It is disabled while “Include” has someone.
- **Lines:** the product SPX-C with sale price $20.00, **general list $18.00** and offer price 16, “Use a previous kit” and “Create a new kit”. Below “Deactivate”.
- The **“Include”** box shows the chip “Chain Walgreens SPX” **without ×** (it is the last one: it cannot be removed) and below the message “An offer «only for» the chosen ones needs at least one client or chain: add another one before removing the last, or deactivate the offer.” (through the API it gives 409). The **“Exclude”** box stays disabled with “This offer is only for the chosen ones and cannot be left without them: to make it for everyone except some, deactivate it and create another.”

On the phone (`l247-oferta-movil-en-light.png`) the two boxes go one under the other and the window uses the full height, with the same “Who it applies to” section (“Include” and “Exclude”).

## 5. The order and the guided order: the origin of each price

**Who can.** See the order: `sales.view`. Write a price different from the one that came out (manual price): `sales.price`. `SALES_ORDERS` module.

**How it is used.** Accounting → **Sales** → a draft order (“Form” mode). On the desktop, the order window shows the origin under each line.

![Order OV-00002 (draft), dark theme, form mode: three lines with their price and origin: SPX-A at 8 with the chip “Chain Walgreens SPX”, SPX-B at 14 without a chip and SPX-C at 16 with the chip “Offer "Verano SPX"”](img/l247-orden-escritorio-en-dark.png)

What is seen:
- The client “FARMACIA-S · FARMACIA SPX UNO”, the date, the order (urgent, delivery, payment, authorization) and the **Products** list.
- Line 1: SPX-A, quantity 2, price 8 (amount $16.00), green chip **“Chain Walgreens SPX”**. Line 2: SPX-B, quantity 1, price 14 ($14.00), **no chip** (it comes from the general list). Line 3: SPX-C, quantity 1, price 16 ($16.00), gray chip **“Offer "Verano SPX"”**.
- Each line also says “Available: 0” and the red backorder warning of the test warehouse; it has nothing to do with the batch.
- Line 2 (SPX-B, $14.00, no chip) shows the amber notice “Special price "Special price — Walgreens SPX (from 10/26/2026, no end date)" puts SPX-B at $15.00, higher than the general list ($14.00): the general list price applies. Please fix the special price.” next to the line (list “Price warnings for {SKU}”), just like in the guided order.

![Guided order on the phone, 390 px, interface in English, light theme: “Products” step, the SPX-C offer, and in “All products of the brand” SPX-A with $8.00, SPX-B with the amber notice and SPX-C with the chip “Offer”](img/l247-orden-movil-en-light.png)

On the phone, the draft opens the **guided order** (step 2 of 4, “Products”). It shows:
- The card of the offer “Monitor SPX” at $16.00, “Verano SPX”, “No end date”.
- In “All products of the brand”: SPX-A at $8.00 with the chip “Chain Walgreens SPX” complete under the quantity, SPX-B at $14.00 with the amber **notice** in English (“Special price “Special price — Walgreens SPX (from 10/26/2026, no end date)” puts SPX-B at $15.00, higher than the general list ($14.00)…”; the test `ProductsStep.offers.test.tsx` fixes it), and SPX-C at $16.00 with the chip “Offer”.
- The cart: “Cart: 3 product(s), 4 unit(s)”, $46.00.

> **Fixed in this batch.** The origin chip of SPX-A (“Chain Walgreens SPX”) and the price stay complete under the quantity; before, the chip was cut on the left on the phone (the mobile rule of `wizard.css` did not send the price to the wide column).

An already **requested** order keeps showing the saved origin of its lines even if the list changes later; the lines of orders from before the batch have no chip (there is no screenshot of that case). If a line has a manual price, the screen shows “Manual price” and, beside it, “List: {price}” (covered by component tests; there is no screenshot).

## 6. What the screenshots do not cover

- **Removing and editing a special price** (the dialog “Change the special price of {SKU}”, the confirmation “Remove the special price?”), the empty state (“No special prices”), an **inactive** client (“It is inactive: it does not accept new prices.”), “Also show expired” on and the server errors on screen: they have no screenshot (component tests and service tests cover them).
- **“Price lists that include it”** (the chips “by the client” and “by its chain”): there is no screenshot because the test does not create normal lists for the clients.
- **Price list editor with the “Chains” section:** there is no screenshot (the screenshot of the open list is of a dedicated one, which does not show it).
- **Notice on the order in form mode:** see above; the walkthrough does not check it.
