# Document numbering: the “Numbering” tab and the client's numbering panel (screens, Batches 251 and 252)

For staff. The rules, wildcards and exact error messages are in [chapter 58](../58-numeracion-documentos.md); here you see where each thing is. The screens were checked in light and dark, in Spanish and English, at 1440 px and at 360 px, without horizontal scroll. The `l251-*` and `l252-*` screenshots are in the `img/` folder of this folder (those of Batch 252 were copied here from `docs/frontend/lote252-capturas/`); the ones that say `-en-` were taken with the interface in English. The data in the screenshots is test data.

## System › Tenant settings › “Numbering”

The tab comes after “Operations”. At the top, the notice “Documents already created keep their number; the change applies to new ones.” with “Saving, raising the next number or restoring asks you to confirm your identity.”; below, the collapsible **“Pattern wildcards”** panel (each wildcard with its example for right now: `{yyyy}` 2026, `{yy}` 26, `{MM}` 12, `{dd}` 02, `{HH}`, `{mm}`, `{ss}`, `{client}` CLIENTE1 and `{consignee}` C0457) and one table per group, with the number of documents to the right of the title.

![The Numbering tab, desktop dark, English](img/l251-pestana-escritorio-en-dark.png)

Each row carries the **Document** (name and “Factory: PO-#####”; those that accept people say “accepts {client}”; “Pick and pack” adds “It is also the shipment's packing number.”), the **Pattern** with its “?”, the **Example** in bold fixed-width, **Restart the sequence** (Never, Every year, Every month, Every day), **Next number** and **Actions**. On the desktop the rows are 52 px tall (69 px the Pick and pack one, because of its notice).

On the phone (360 px) each document is a **card** with the same labels (Pattern, Example, Restart the sequence, Next number, Actions), an “Order by” above each group, and the wildcard explanation starts collapsed.

![The tab on the phone, light, English](img/l251-pestana-movil-en-light.png)

### The last groups: Transport and Claims

At the end of the page are Rentals, Transport (with “Route”, “Driver settlement”, “COD remittance”, “Shipment number” and “Client invoice (shipment)”), Accounting and Claims, and the note “Each company keeps its own settings…”.

![End of the tab](img/l251-pestana-fin-escritorio-en-dark.png)

> **Note on this screenshot.** It was taken **before** the adjustment that makes, in “Shipment number” and “Client invoice (shipment)”, the “Next number” column say **“Per client: each client keeps its own count.”** instead of showing an editable number (here they still show “1”). See [chapter 58, section 8](../58-numeracion-documentos.md#8-per-client-numbers-shipment-client-invoice-and-package). No new screenshot was taken.

### Typing a pattern

While typing, the **Example** updates by itself and the row shows **“Save”** and **“Discard”**. In the screenshot, “Purchase order” with `OC-{yyyy}-#####` and “Every year” gives `OC-2026-00001`.

![Editing a pattern](img/l251-editando-escritorio-en-dark.png)

### A deliberate error

With `OC-#####` and “Every year”, the message appears **under “Restart the sequence”** (“To reset every year, the pattern must include {yyyy} or {yy}.”) with the **“Use “Never””** button; the pattern field stays highlighted, “Save” and “Discard” remain in view and the example keeps showing the next number (`OC-00041`).

![The restart error](img/l251-error-escritorio-en-dark.png)

### Saved and “Restore”

After saving and confirming identity, the row carries the **“Custom”** label, the example with the next number (here `OC-2026-00046`, because the counter was raised to 46) and the **“Restore”** button in “Actions”.

![Customized purchase order](img/l251-guardado-escritorio-en-dark.png)

The Spanish versions: [tab](img/l251-pestana-escritorio-es-light.png), [editing](img/l251-editando-escritorio-es-light.png), [error](img/l251-error-escritorio-es-light.png) and [saved](img/l251-guardado-escritorio-es-light.png); on the phone, [light in English](img/l251-guardado-movil-en-light.png) and [dark in Spanish](img/l251-guardado-movil-es-dark.png).

## Lists › Clients & contracts › the record › “Numbering”

The record's panel carries “Who assigns the shipment number?” and “Who assigns the invoice number?” (“Teikem (automatic)”), the help on what `#` and `@` mean, **“Accepted wildcards:”** (year, short year, month, day, hour, minute, second and the consignee's code; `{client}` not) with the note “{client} is not used here: the sequence already belongs to this client.”, and three fields: **“Shipment number”**, **“Client invoice”** and **“Package number”**.

Under each field comes the next number the server would build. In the screenshot, the client has the format `AX-{consignee}-{yyyy}-###` and the example is `AX-C0457-2026-001` (“with consignee C0457”); the invoice, without its own format, says “Uses the company pattern: FCL-#####” with `FCL-00001`; and the package, without a format, “No own format: system number (client + consignee + date and time + piece).”.

![Panel with an own format](img/l252-formato-escritorio-en-dark.png)

### `{client}` rejected

With `AX-{client}-###` the message appears under the field and in red: “The client format cannot include {client}: the number already carries this client's own sequence.” (the same text the server gives with 400 when saving).

![{client} rejected, desktop](img/l252-client-rechazado-escritorio-en-dark.png)

![{client} rejected, phone light](img/l252-client-rechazado-movil-en-light.png)

> These two screenshots also show the notice “Changes saved.”: it belongs to the previous save of the same walkthrough (another field); the field with the error was not saved. (We could not take them again; it is the reading of whoever wrote this.)

### The shipment with its own format

With that format, a new shipment of the client appears in the **Shipments** list with its shipment number `AX-C0457-2026-001` under the waybill (the waybill does not change: it is built as always, see [chapter 58, section 9](../58-numeracion-documentos.md#9-the-waybill-stays-as-it-is)).

![Shipments list with the client's number](img/l252-envio-escritorio-en-dark.png)

The Spanish versions (screen names in Spanish): [format](img/l252-formato-escritorio-es-light.png), [rejected](img/l252-client-rechazado-escritorio-es-light.png) and [shipment](img/l252-envio-escritorio-es-light.png); on the phone, [format](img/l252-formato-movil-es-dark.png) and [shipment](img/l252-envio-movil-en-light.png).
