# Modifying a sales order, addition, “To approve”, reopening the pack and joining the shipment (screens, Batch 249)

For staff. The rules and the exact error messages are in [chapter 57](../57-modificaciones-ordenes-venta.md); here you see where each thing is. All screens were checked in light and dark, in Spanish and English, at 1440 px and at 390 px, without horizontal scroll. The English and phone screenshots are in `img/` with the same name and the `-movil-` or `-en-` suffix (for example `l249-lineas-escritorio-en-dark.png` and `l249-lineas-movil-es-dark.png`).

## Operations › Sales orders › the order record
A requested, partial or dispatched order shows the **“Modify order”** and **“Internal addition order”** buttons (with the `sales.modify` permission), the **“Order pick batches”** panel with the stage of each one and the **“Modifications”** panel (the history). An order that is an addition carries the **“Addition”** label and “Addition to OV-…”; an order with a modification waiting for the second approval, **“Pending modification”**.

![Order record](img/l249-ficha-escritorio-en-dark.png)

## “Modify order”: step 1, Lines
Each line shows Ordered, Collected, Packed, Shipped and Invoiced; the quantity with its **“Minimum”**, the price with the “List price”, and the **“Manual tax”** and **“Remove line”** buttons. At the top the stage of the pick batches appears (“Collected: can be undone”, “Packed: can be reopened” or “Already left”). A quantity of zero shows “Type a quantity greater than 0 (or the minimum the line allows).” and stops “Next”.

![Lines](img/l249-lineas-escritorio-en-dark.png)

**“Manual tax”** opens the percentage and the reason of that line (permission `sales.tax`); with the tax set the button says “Change manual tax” and “Remove manual tax” appears.

![Manual tax on a line](img/l249-lineas-iv-escritorio-en-dark.png)

## Step 2, Terms
Payment method, term, delivery or pickup, consignee and notes. If there is a pack that can be reopened, the **“Reopen the pack …”** switch appears; without the `warehouse.reopen-pack` permission the program says so and suggests the internal addition order.

![Terms](img/l249-terminos-escritorio-en-dark.png)

## Step 3, Authorization
Name of who authorized (required), job title, client contact (optional), how they authorized, date and time (by default, now), reason and evidence (image or PDF; required if the client or the company demands it). Without a name, “Next” shows “Enter who authorized the change at the client.”.

![Authorization with the error](img/l249-autorizacion-error-escritorio-en-dark.png)
![Authorization](img/l249-autorizacion-escritorio-en-dark.png)

## Step 4, Preview
“Total before → Total after”, the line-by-line difference (Added, Removed, Changes), what happens in the warehouse (the pick batch that is undone and the pack that is reopened), the credit and whether a second approval is requested. The blocks appear in a list with the server's exact text. **“Save the modification”** applies the change (or leaves it to be approved). In the difference, the tax reason appears with its code (for example `TAXABLE`) and “Manual tax”.

![Preview](img/l249-vista-previa-escritorio-en-dark.png)

## The history and the detail
The record's **“Modifications”** panel lists No., type, when, who registered, who authorized (client) and the change in the total; each row is at most 56 px tall. A click opens **“Modification #N of OV-…”**: who authorized, how, the reason, the evidence, the effects in the warehouse and the difference. When it is pending, the detail carries **“Approve and apply”**, **“Reject”** (with a required note) and **“Withdraw”**.

![History](img/l249-historial-escritorio-en-dark.png)
![Detail of a modification](img/l249-detalle-escritorio-en-dark.png)

## A modification waiting for the second approval
The record shows the notice “pending second approval”, which says that another person approves it, and nothing has been applied yet.

![Pending](img/l249-pendiente-escritorio-en-dark.png)

### The second approval, seen by the other person
Whoever has `sales.modify.approve` (for example the “Sales supervisor” role) and is **not** the one who registered the modification sees in the order record the box “Modification #N pending second approval”: who registered it, who authorized it at the client, “Total before → Total after”, the **“See the before and after”** button, the **“Note”** field (“Required to reject.”) and the **“Approve and apply”**, **“Reject”** and **“Withdraw”** buttons.

![Approve and apply, seen by another person](img/l249-aprobar-pendiente-escritorio-en-dark.png)

**“See the before and after”** opens the modification's detail with the same decision buttons.

![Detail before approving](img/l249-aprobar-detalle-escritorio-en-dark.png)

When **“Approve and apply”** is pressed the change is applied, the box disappears and the modification stays in the history with its authorized by (client).

![Record after approving](img/l249-aprobar-aplicada-escritorio-en-dark.png)

The same screens in Spanish and on the phone are in `img/` with the suffixes `-es-light` (desktop), `-movil-es-dark` and `-movil-en-light` (for example `l249-aprobar-pendiente-movil-es-dark.png`).

## “To approve” tab
The second-approval inbox (`sales.modify.approve`): order, client, who authorized, reason and difference in the total. Paginated by the server, with a free search box and sorting by column.

![To approve](img/l249-bandeja-escritorio-en-dark.png)

## The order that only admits an addition
An invoiced order, or one that already left in full, shows that it “can only be added to” and offers the **“Internal addition order”**. The original order lists its additions with their status and total.

![Record with the addition](img/l249-ficha-con-adicion-escritorio-en-dark.png)
![Only addition](img/l249-solo-adicion-escritorio-en-dark.png)
![Internal addition order](img/l249-adicion-escritorio-en-dark.png)

### An already invoiced order with the “When the user decides” basis
With the billing basis `ON_REQUEST`, an order that was **only requested** can already be invoiced (it is invoiced without waiting for the dispatch). The record then shows the **“Invoices and QuickBooks”** panel with the invoice number, its state (“Issued”) and whether it is “Pending export to QuickBooks”, even though the order can still be modified. **“Modify order”** warns “The order is already invoiced: it can only be added to. Removing or lowering is done with a credit note.” and offers the **“Internal addition order”**.

![Record of an invoiced order](img/l249-facturada-ficha-escritorio-en-dark.png)
![Modifying an invoiced order](img/l249-facturada-modificar-escritorio-en-dark.png)

The Spanish and phone versions follow the same naming pattern (`l249-facturada-ficha-escritorio-es-light.png`, `l249-facturada-modificar-movil-es-dark.png`, `l249-facturada-modificar-movil-en-light.png`).

The basis is chosen in Accounting › Billing › “Settings” tab (“Billing settings” panel), in **“When the sold product is billed”**: **“On dispatch (pickup)”**, **“On delivery”** or **“When the user decides (approved order)”**, with its help text below. It is changed with the usual billing-settings permission.

## Warehouse › Pick & pack
- **“Reopen the pack”** (a packed pick batch or master; `warehouse.reopen-pack`): asks for the reason and warns that the shipment is cancelled and that it is not reopened if the freight or the products are already invoiced.
- **“Join the shipment of OV-…”** (a collected pick batch of a sales order): the “Join with” selector, the “Reopen the pack of …” switch if the target is already packed, and the reason.

![Join the shipment](img/l249-unir-envio-escritorio-en-dark.png)

## System › Settings › Operations › “Order modifications”
**Second approval** (“Not required”, “Always” or “Above an amount”, with its amount) and **“The evidence of the authorization is required”**. They are changed with `admin.tenant`.

![Company settings](img/l249-ajustes-escritorio-en-dark.png)

## Client record › Profile › “Order modifications”
The same settings per client (“Same as the company” inherits), with the line “In force for this client: …”. They are changed with `clients.update`.

![Client settings](img/l249-cliente-escritorio-en-dark.png)

## Guided order
Whoever has `sales.price` can type the price of any line, also of products with a list price; the list price stays beside it and the line is marked as a manual price. The salesperson's app (`app-movil`) does not change.
