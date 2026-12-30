# Product packs: receiving, storage and dispatch (screens, Batch 274)

For staff. The rules, the API and the exact error messages are in [chapter 06 — Product packaging](../06-inventario-y-almacen.md#product-packaging-2026-10-09); here you see where each thing is on the web. The warehouse screens were walked on desktop (light theme) and at 360 px (dark theme), without sideways scrolling; the product record and the list, in addition, in Spanish and English and in light and dark. The `empaques-almacen-*` screenshots are in the `img/` folder of this folder and were produced by the walkthrough `web-app/e2e/empaques-en-almacen.spec.ts` with test data (products “Guantes”, “Vendas”, “Agua” and “Jabón”); they are still the Spanish captures (see [captures-pending.md](../captures-pending.md)). **There are no screenshots of the product record or the list in the manual yet**: the walkthrough `empaques-del-producto.spec.ts` leaves them outside the repository; those two screens are described here with their exact texts.

## Products & inventory › New / Edit product › “Packaging” block

The **Packaging** block stands apart, between **Inventory** and **Prices**. It needs `inventory.manage` (without it the record opens read-only).

- At the top, the checkbox **“Same packaging for receiving, storage and dispatch”**, checked on a new product, with the note “What you enter applies to all three.”.
- **Checked**: a single row with **Packaging (optional)** and **Units per pack**. Empty, under the pack it says **“Per unit”**.
- **Unchecked**: three rows labelled **Receiving**, **Storage** and **Dispatch**, each with its two fields; they start with what the single row had. The note changes to “Each row stands on its own: how it is received, how it is stored and counted, and how it is dispatched.”. The row that is emptied says “Per unit”.
- **Checking it again with different rows** opens **“Use the same packaging for all three?”** with “Storage and dispatch will take the receiving packaging (Pallet of 480).” and the buttons **Cancel** and **Use receiving**.
- At the end of the block **“Sold by pack only”** remains, referring to the receiving pack.
- An error from the server or from the screen lands on the row that fails (the messages are in chapter 06).

| Row | Which screens use it |
|---|---|
| Receiving | Receiving (line and Split) |
| Storage | Cycle count, and the Pack column and Available in the product list |
| Dispatch | Picking, exit notice and sales order dispatch |

## Products & inventory › list

The **Pack** column says “Box of 12” with the **storage** pack, and *Available* shows the equivalent on hover (“= 3 Box + 4” for 40 units). A product with a receiving pack but no storage pack leaves the column empty.

## The “By pack” button and the equivalent

They are the same on every warehouse screen. The **By pack** button appears next to the quantity only if the product has the pack of that screen; under the quantity, in grey, the equivalent (“= 3 × Pallet of 480”, “= 3 × Pack of 6 + 2 loose”). The button opens the window **“Quantity by pack: …”** with **How many packs**, **Loose units**, the collapsible **Count by rows and columns**, the **Total** and **Use the total (N)**, which returns the quantity in units.

![The “Quantity by pack: Pallet of 480” window with 3 packs: Total 1440 and “Use the total (1440)”](img/empaques-almacen-e21-recibo-por-tarima.png)

Whoever lacks `inventory.view` does not see the button or the equivalent in receiving, picking, exit notices and dispatch: they enter units.

## Warehouse › Receiving: receiving pack

On the receipt record, under **Received**, **By pack** and the equivalent. The row does not grow more than needed and “Confirm batch” keeps counting units (“1,440 new units to confirm”).

![Receipt detail: Expected 1440, Received 1440, “By pack” and “= 3 × Pallet of 480”](img/empaques-almacen-e21-recibo-equivalente.png)

In **Split**, each part has **By pack** under its *Quantity*.

![Split: part 1 with 1440 and “= 3 × Pallet of 480”; part 2 with “By pack”](img/empaques-almacen-e21-repartir.png)

## Warehouse › Cycle count: storage pack

A product **without** a storage pack (even if it is received and dispatched per box) is counted in units only: the calculator has no “Count in”.

![Count calculator of a product that is stored loose: rows, columns, depth and Loose; Total 24](img/empaques-almacen-e19-conteo-unidades.png)

With a storage pack, **Count in** (Units or “Box (of 12)”) and **Loose Box** appear; below, “Packaging: Box of 12. Inventory stays in units.”.

![Count calculator in boxes: (2 × 3) × 12 + 5 = Total 77](img/empaques-almacen-e20-conteo-cajas.png)

In **Add what was found**, under *Counted quantity*, **By pack** and the equivalent.

![Add what was found: 26 units, “By pack” and “= 2 × Box of 12 + 2 loose”](img/empaques-almacen-e20-agregar-encontrado.png)

## Warehouse › Picking & packing: dispatch pack

In the **Picking** panel, under the quantity of each line, **By pack** and the equivalent; in a narrow column the equivalent breaks into two lines without splitting a number.

![Picking panel: 26 units, “By pack” and “= 2 × Box of 12 + 2 loose”](img/empaques-almacen-e22-recolectar.png)

In the pick batch detail, the equivalent goes under the **Quantity** of each line (also in picking by document, under **Ordered**, **Picked** and **To collect**, and in picking by group).

![Pick batch detail: Quantity 18 and “= 3 × Pack of 6”](img/empaques-almacen-e22-recoleccion.png)

## Warehouse › Receiving › Exit notices: dispatch pack

In **New exit notice**, **By pack** and the equivalent under the quantity of each line.

![New exit notice: 20 units and “= 3 × Pack of 6 + 2 loose”](img/empaques-almacen-e22-nuevo-aviso.png)

On the notice record, the equivalent under **Ordered**, **Reserved** and **Shipped**.

![Exit notice record with the equivalent under Ordered and Reserved](img/empaques-almacen-e22-aviso-de-salida.png)

In **Change the quantity**, the same under *Quantity requested*.

![Change the quantity: 20 and “= 3 × Pack of 6 + 2 loose”](img/empaques-almacen-e22-cambiar-cantidad.png)

In **Dispatch against the notice**, **By pack** under the quantity to dispatch.

![Dispatch against the notice: 18 and “= 3 × Pack of 6”](img/empaques-almacen-e22-despacho.png)

At 480 px or less that table stacks: each line is a card with Lot, Reserved and Dispatch.

![Dispatch against the notice at 360 px, dark theme: the stacked line with “By pack” and “= 3 × Pack of 6”](img/empaques-almacen-e22-despacho-movil.png)

## Sales orders › “Dispatch order”: dispatch pack

The window **“Dispatch order {number}”** shows the equivalent under **Reserved** and **By pack** with the equivalent on **Dispatch now**; at 480 px or less the table also stacks. There is no screenshot: in the test database the sales orders module was off and this case was only checked with simulated responses.

## What does not show the pack yet

Transfers and adjustments on the web, and the printed dispatch document (PDF). On the warehouse device, see [09 — Product packs on the device](../09-app-almacen.md#product-packs-on-the-device-batch-274-2026-12-30).
