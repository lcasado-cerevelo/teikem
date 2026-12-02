# Document numbering: the «Numbering» tab and the client's numbering panel (screens, Batches 251 and 252)

> **English edition.** Short translation of the Spanish screen chapter [`../../frontend/l253-numeracion.md`](../../frontend/l253-numeracion.md). The captures in this folder's `img/` are the ones taken with the interface in English (`-en-`); the Spanish ones are in the Spanish manual's `frontend/img/`. Test data only.

For staff. The rules, wildcards and exact error messages are in [chapter 58](../58-numeracion-documentos.md).

## System › Tenant settings › «Numbering»

The tab comes after «Operations». At the top, the notice «Documents already created keep their number; the change applies to new ones.» with «Saving, raising the next number or restoring asks you to confirm your identity.»; below it, the collapsible **«Pattern wildcards»** panel (each wildcard with its example for right now) and one table per group (Purchasing, Warehouse, Rentals, Sales, Billing, Transport, Accounting, Claims). Each row has **Document** (name and «Factory: PO-#####»; those that accept people say «accepts {client}»; «Pick and pack» adds «It is also the shipment's packing number.»), **Pattern** with its «?», **Example**, **Restart the sequence** (Never, Every year, Every month, Every day), **Next number** and **Actions** (Save, Discard, Restore; custom documents carry the **«Custom»** label). On the phone (360 px) each document is a card.

![The Numbering tab (English, dark)](img/l251-pestana-escritorio-en-dark.png)

Typing a pattern refreshes the example and shows Save and Discard:

![Editing a pattern](img/l251-editando-escritorio-en-dark.png)

A deliberate error (a yearly restart without a year) shows its message under «Restart the sequence» with the **«Use «Never»»** button:

![The restart error](img/l251-error-escritorio-en-dark.png)

After saving and confirming identity, the row is «Custom», the example shows the next number and **«Restore»** appears:

![Saved](img/l251-guardado-escritorio-en-dark.png)

Phone, light: [the tab](img/l251-pestana-movil-en-light.png), [editing](img/l251-editando-movil-en-light.png), [error](img/l251-error-movil-en-light.png), [saved](img/l251-guardado-movil-en-light.png).

> The captures of the end of the tab (Transport group) were taken **before** the adjustment that makes «Shipment number» and «Client invoice (shipment)» say **«Per client: each client keeps its own count.»** under «Next number» instead of an editable number. No new capture was taken.

## Lists › Clients & contracts › the record › «Numbering»

The panel has «Who assigns the shipment number?» and «Who assigns the invoice number?», the help for `#` and `@`, **«Accepted wildcards:»** (year, short year, month, day, hour, minute, second and the consignee's code; not `{client}`) and three fields: **«Shipment number»**, **«Client invoice»** and **«Package number»**. Under each field comes the next number the server would build: «Next number: AX-C0457-2026-001 (with consignee C0457)»; if empty, «Uses the company pattern: FCL-#####»; for a package with no format, «No own format: system number (client + consignee + date and time + piece).».

![Panel with an own format (English, dark)](img/l252-formato-escritorio-en-dark.png)

With `AX-{client}-###` the message appears under the field: «El formato del cliente no puede llevar {client}: el número ya lleva el consecutivo propio de este cliente.» (Spanish only, as the server sends it).

![{client} rejected](img/l252-client-rechazado-escritorio-en-dark.png)

The shipment created with that format shows in the **Shipments** list as `AX-C0457-2026-001` under the waybill:

![Shipments list](img/l252-envio-escritorio-en-dark.png)

Phone, light: [panel](img/l252-formato-movil-en-light.png), [rejected](img/l252-client-rechazado-movil-en-light.png), [shipments](img/l252-envio-movil-en-light.png).
