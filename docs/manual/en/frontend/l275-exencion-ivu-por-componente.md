# Temporary IVU exemption by component: state or municipal (screens, Batch 275)

For staff. The rules, the API and the exact error messages are in [chapter 56 §5 — Seasonal product exemption](../56-documentos-vigencia-ivu.md#5-seasonal-product-exemption); here you see where each thing is on the web. Everything is in **Accounting → Taxes** (permission `tax.manage`, module `TAX`) and on the sales order record. The `ivu-componente-*` screenshots were produced by the walkthrough `web-app/e2e/ivu-exencion-por-componente.spec.ts` with test data (an 11.5% rate = Estatal (state) 10.5% + Municipal 1%; products “Generador portátil” and “Cafetera”; periods “Emergencia …” and “Hurricane …”; client “Ferretería …”). It was walked on desktop and at 360 px, in Spanish and English and in light and dark theme, without sideways scrolling.

## Taxes › Seasonal exemption: the list

The list has the new column **“What is exempt”**, between **Valid until** and **Products**: it says **“All sales tax”** or **“Only: Estatal”** (the names of the components the period exempts). The note at the top explains that the period can exempt all sales tax, or only the state or municipal part, and that the client's partial exemption is added to it.

![List of periods with the “What is exempt” column: two scheduled periods and “Emergencia …” in effect, all with “Only: Estatal”](img/ivu-componente-lista-escritorio-en-dark.png)

## New period: the “What is exempt” block

Between the dates and **Products** is the block **“What is exempt”**, with two options:

- **“All sales tax”** (checked by default). Below it says “Covered products pay no sales tax.”.
- **“Only these components”**. A checkbox appears for each component of the default rate, with its percentage: **“Estatal (10.5%)”** and **“Municipal (1%)”**. Below it says “Only what is checked stops being charged; the rest of the rate is charged. Example: with the state part exempt (State 10.5% + Municipal 1%), 1% is charged.”.

If you choose “Only these components” and save without checking any box, the window says **“Check at least one tax component that the exemption covers.”**; the notice goes away when you correct it. The dates **Valid from** and **Valid until (required)** have their calendar icon, and tapping the empty date opens it.

![New period: “Only these components” with “Estatal (10.5%)” checked and “Municipal (1%)” unchecked; under Products, one chosen product](img/ivu-componente-periodo-escritorio-en-dark.png)

At 360 px the options and the checkboxes go one under the other.

![New period at 360 px, light theme](img/ivu-componente-periodo-movil-en-light.png)

## A period that has already started: read-only

When editing a period **In effect**, the notice **“The period has already started: only its end date can be changed, or it can be deactivated.”** shows at the top. “What is exempt” and “Products” are visible but cannot be touched; the only active field is **Valid until (required)**.

![Edit a period already started: the notice at the top, “Only these components” and “Estatal (10.5%)” greyed out, and the end date active](img/ivu-componente-empezado-escritorio-en-dark.png)

## Taxes › Simulator: the line's product

Each line of type “Product sale (taxable)” now has the field **“Line 1 product (optional)”** (seen by whoever has `inventory.view`). Only with the product chosen does the simulator look at the exemption periods. With a product covered by a period that exempts the state part, the result says:

- under **Reason**, the label **“Temporary partial exemption”**, “1% was charged” and “Period: Emergencia …”;
- at the bottom, **“Estatal: exempt (exemption period) · Municipal: $1.00”**.

![Simulator: a $100.00 line with the product chosen; Tax $1.00, Total $101.00, “Temporary partial exemption”, “1% was charged” and the period's name](img/ivu-componente-simulador-escritorio-en-dark.png)

## Sales orders: the line with a partial exemption

On the order record, the line of the covered product carries the label **“Temporary partial exemption”** next to the SKU, and the **Tax** column shows the amount with the **percentage charged** underneath (“$1.00” and “1%”). The line that is not in the period shows its full rate (“$11.50” and “11.5%”) and carries no label. The order does not show the period's name: to see it, use the Simulator.

![Order with two lines: “Generador portátil” with “Temporary partial exemption”, $1.00 and 1%; “Cafetera” with $11.50 and 11.5%; Tax $12.50](img/ivu-componente-pedido-escritorio-en-dark.png)

At 360 px each line is a card, with the label under the SKU and the percentage under the tax.

![The same order at 360 px, light theme](img/ivu-componente-pedido-movil-en-light.png)

The **invoice** record also shows the percentage charged under each line's tax (no label). There is no screenshot of the invoice.

## What does not change on screen

There are no new screens. The order's PDF and e-mail and the dispatch document use the usual breakdown; when a partial period covers products of the order, the shipping tax goes on its own row «IVU del envío» (see chapter 56). There are no screenshots of those documents with the new reason.
