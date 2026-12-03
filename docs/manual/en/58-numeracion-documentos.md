# 58 — Company document numbering: patterns with date, client and consignee

<!-- kemi:staff -->

> **English edition.** Translation of the Spanish chapter [`../58-numeracion-documentos.md`](../58-numeracion-documentos.md) (Batches 250 to 253, 2026-12-02). The Spanish manual is the reference. **The API answers its error messages in the language of the screen** (Spanish by default; English when the interface is in English). The messages below are quoted in Spanish, the text the system keeps as the key of each message (the error `code` never changes), with their English meaning; the English wording on screen may differ slightly. Screen names follow `en.json`.

Batches 250 to 253 (2026-12-02). Each company decides **what the number of its documents looks like** (purchase order, sales order, receipt, arrival notice, invoice, route, claim…) in one place: **System → Tenant settings → «Numbering» tab**. The pattern can carry the date and time, the client code and the consignee code, and the sequence can go back to 1 every year, month or day. The per-client numbers (shipment and client invoice) have a company pattern and, besides, each client's own format on its record.

> **With the factory configuration everything is numbered as before** (same prefixes, same zero padding, same sequence). Two differences on purpose: the **claim** no longer uses its id as its number, it has its own counter (it still reads `RCL-#####` and continues after the company's last claim), and the **client invoice** with no format of its own now reads `FCL-#####` instead of `FAC-#####` (the Billing invoice stays `FAC-#####`).

> **Documents already created keep their number; the change applies to new ones.** Changing a pattern never renumbers anything and **does not move the counter**: the sequence continues where it was.

Screens with captures: [L253](frontend/l253-numeracion.md) (the captures `l251-*-en-*.png` and `l252-*-en-*.png` in that folder were taken in English). Every error message is in the [FAQ](faq.md). It complements [02 — Clients and contracts](02-clientes-y-contratos.md) (per-client numbering, section 1.4) and [03 — Transport orders](03-ordenes-de-transporte.md).

## 1. Where it is and who can

- **Where (company):** **System → Tenant settings** → **«Numbering»** tab (web: `/system/settings?tab=numbering`, after «Operations»).
- **Where (per client):** **Lists → Clients & contracts** → open the client → **«Numbering»** panel of the record.
- **Module:** System (`SYSTEM`) for the tab; Lists (`CATALOG`) for the client record. Each document in the table only shows if **its module is on** for the company.
- **Permissions:**

| Action | Permission | Asks to confirm identity? |
|---|---|---|
| See the «Numbering» tab | `settings.view` or `admin.tenant` (the one that already opens Tenant settings) | No |
| See the live example while typing a pattern | `admin.tenant` | No |
| **Save** a pattern and its restart | `admin.tenant` | **Yes** |
| **Raise** the «Next number» | `admin.tenant` | **Yes** |
| **Restore** the factory pattern | `admin.tenant` | **Yes** |
| See the client record's «Numbering» panel and its example | `clients.read` | No |
| Save the client's own format | `clients.update` | No |

Someone with only `settings.view` sees the table **read-only** (disabled fields, no «Save», no «Restore», no live example). «Confirm identity» is the **«Confirm your identity»** dialog: it asks for the password (or second factor) and, once confirmed, the action repeats itself. Through the API, without that recent verification the server answers **403 «Esta acción requiere reautenticación reciente (AAL2).»** (code `aal2_required`).

## 2. The «Numbering» screen (company)

From top to bottom:

1. **Fixed notice:** «Documents already created keep their number; the change applies to new ones.» and «Saving, raising the next number or restoring asks you to confirm your identity.»
2. **«Pattern wildcards»** (collapsible; on the phone it starts collapsed): each wildcard with its **example for right now** in the company's time.
3. **One table per group** (Purchasing, Warehouse, Rentals, Sales, Billing, Transport, Accounting, Claims), with a count at the right of the title. Columns:
   - **Document:** the name, «Factory: …» (the factory pattern), which person wildcards it accepts («accepts {client}», «accepts {consignee}» or «accepts {client} and {consignee}») and the **«Custom»** label if it is no longer the factory one. «Pick and pack» adds «It is also the shipment's packing number.»
   - **Pattern:** the editable field, with a **«?»** that lists **only** the wildcards that document accepts.
   - **Example:** how the **next number would look right now** with what is typed (it refreshes about 350 milliseconds after the last keystroke). If the pattern has `{client}` or `{consignee}` it is drawn with sample codes (`CLIENTE1`, `C0457`) and sequence 1, and says **«With sample codes»**.
   - **Restart the sequence:** «Never», «Every year», «Every month» or «Every day». If the typed wildcards suggest another restart, a **«Use «Every year»»** button (or the matching one) appears.
   - **Next number:** the company counter; it can be **raised** (**«Raise»** button), never lowered. With `{client}` in the pattern it says **«Per client: each client keeps its own count.»** and is not editable. **The shipment number and the client invoice also say «Per client: each client keeps its own count.»**, because their counter always belongs to each client (see section 8).
   - **Actions:** **«Save»** and **«Discard»** (only when there are changes; otherwise «No changes to save.») and **«Restore»** (only when the document is customized).

On saving: «Numbering of «Purchase order» saved.»; on raising the counter, «The next number of «Purchase order» is now 46.»; on restoring, ««Purchase order» went back to the factory pattern.»

### Through the API

| What | Call | Permission | AAL2 |
|---|---|---|---|
| List (name in the request's language) | `GET /api/v1/tenant/numbering` | `settings.view` or `admin.tenant` | No |
| Preview without saving (200 with `isValid` and the error, not 400) | `POST /api/v1/tenant/numbering/preview` with `{kind, pattern, resetPeriod}` | `admin.tenant` | No |
| Change pattern and restart | `PUT /api/v1/tenant/numbering/{kind}` with `{pattern, resetPeriod}` | `admin.tenant` | Yes |
| Raise the next number | `PUT /api/v1/tenant/numbering/{kind}/next-number` with `{nextValue}` | `admin.tenant` | Yes |
| Restore | `POST /api/v1/tenant/numbering/{kind}/reset` | `admin.tenant` | Yes |

`resetPeriod` is `NEVER`, `YEAR`, `MONTH` or `DAY` (empty = `NEVER`). `{kind}` is the document key (table in section 3). Errors come as 400 with the field (`pattern`, `resetPeriod` or `nextValue`) so the screen puts the message under the control.

## 3. The documents and their factory patterns

«Counter» says where the sequence comes from: **company** = one count for the whole company; **company; per client with `{client}`** = one count, unless the pattern has `{client}` (then each client keeps its own); **client** = always one count per client.

| Module (key) | Document (key) | Factory pattern | `{client}` | `{consignee}` | Counter |
|---|---|---|---|---|---|
| **Purchasing** (`PURCHASING`) | Purchase order (`PURCHASE`) | `PO-#####` | No | No | company |
| Lot & serial (`WMS_LOTSERIAL`) | Arrival notice (`ASN`) | `LLE-#####` | Yes | No | company; per client with `{client}` |
| **Warehouse** (`WMS_LOTSERIAL`) | Receipt (`RECEIPT`) | `REC-#####` | No | No | company |
| | Received load (`RECEIPTGROUP`) | `RCM-#####` | Yes | No | company; per client with `{client}` |
| | Exit notice (`EXITNOTICE`) | `SAL-#####` | Yes | No | company; per client with `{client}` |
| | Pick and pack (`PACKBATCH`; no module of its own) | `EMP-#####` | Yes | No | company; per client with `{client}` |
| | Manual issue (`MANUALISSUE`) | `DMA-#####` | No | No | company |
| | Cycle count (`CYCLECOUNT`) | `CC-#####` | No | No | company |
| | Cross-dock (`CROSSDOCK`; module `CROSSDOCK`) | `XD-#####` | No | No | company |
| | Multi-adjustment (`MULTIADJUST`) | `AJM-######` | No | No | company |
| | Kit assembly (`KITASSEMBLY`) | `ARM-#####` | No | No | company |
| | Kit disassembly (`KITDISASSEMBLY`) | `DES-#####` | No | No | company |
| | Work order, maintenance (`WORKORDER`; module `CATALOG`) | `OT-#####` | No | No | company |
| **Rentals** (`RENTAL_EQUIPMENT`) | Rental (`RENTAL`) | `REN-#####` | Yes | No | company; per client with `{client}` |
| | Rental return (`RENTALRETURN`) | `DRN-#####` | Yes | No | company; per client with `{client}` |
| **Sales** (`SALES_ORDERS`) | Sales order (`SALESORDER`) | `OV-#####` | Yes | Yes, only with «Delivery» | company; per client with `{client}` |
| | Sales return (`SALESRETURN`) | `DV-#####` | Yes | No | company; per client with `{client}` |
| **Billing** (`BILLING`) | Invoice (`BILLINVOICE`) | `FAC-#####` | Yes | No | company; per client with `{client}` |
| | Credit note (`CREDITNOTE`) | `NC-#####` | Yes | No | company; per client with `{client}` |
| **Transport** (`LTL_GROUND`) | Route (`TRIP`) | `{yyyy}-####` (year of the route's plan + sequence, never restarts) | No | No | company |
| | Driver settlement (`DRIVERSETTLE`) | `LIQ-#####` | No | No | company |
| | COD remittance (`CODREMIT`; module `COD`) | `REM-#####` | Yes | No | company; per client with `{client}` |
| | Shipment number (`ORDER`) | `ORD-#####` | No | Yes | **client** |
| | Client invoice, of the shipment (`INVOICE`) | `FCL-#####` | No | Yes | **client** |
| **Accounting** | Purchases accounting run (`ACCTPURCH`; module `PURCHASING`) | `CMP-#####` | No | No | company |
| | Dispatches accounting run (`ACCTDISP`; module `WMS_LOTSERIAL`) | `DSP-#####` | No | No | company |
| **Claims** (`LTL_GROUND`) | Claim (`CLAIM`) | `RCL-#####` | Yes | Yes (the order's, if it has one) | company; per client with `{client}` |

Good to know:
- **Pick and pack (`EMP-`) is also the shipment's «packing number».** If you change it, the packing number of new shipments changes (the company decides; it is no longer fixed). It is configured at company level only, not per client.
- **The route** keeps taking the **year of the route's plan date** (not the moment of creation): with the factory pattern, a route created on December 31 for January 2 still reads `2027-####`.
- **The manual issue** is no longer recognized by the `DMA-` prefix but by its reason, so you can change its prefix without the movement ledger losing track of it.
- **The package (piece) and the waybill are not in this table** on purpose (sections 8 and 9).
- If the company has a module off, its documents do not show; they appear by themselves when it is turned on.

## 4. The wildcards

They are written **between braces** and are **case-sensitive** (like .NET date formats). Everything else in the pattern is copied as is: letters, digits and `- _ / .`.

| Wildcard | What it is | Example (December 2, 2026, 14:05:09) |
|---|---|---|
| `{yyyy}` | 4-digit year | `2026` |
| `{yy}` | 2-digit year | `26` |
| `{MM}` | 2-digit **month** | `12` |
| `{dd}` | 2-digit day | `02` |
| `{HH}` | Hour 00 to 23 | `14` |
| `{mm}` | 2-digit **minute** | `05` |
| `{ss}` | 2-digit second | `09` |
| `{client}` | Client code (up to 10 characters, the one generated from the name) | `AXISCARE` |
| `{consignee}` | Consignee code (the «consignee number» of its location; optional) | `C0457` |
| `#` | One digit of the sequence; zero-padded on the left and **never cut** (if the sequence is longer, the extra digits go before the first `#`) | `###` with 7 → `007`; with 1234 → `1234` |
| `@` | Series letter | — |

Rules to remember:
- **`MM` is the month and `mm` is the minute.** Without braces, `MM-` is just text: `MM-#####` gives `MM-00023`.
- **The date and time are those of the moment the document is created, in the company's time zone** (not the server's or the browser's). December 31 at 23:59:59 is still the year that ends; at 00:00:00 on January 1 it is the new one.
- **The code is taken as it is at that moment.** If the client's code changes later, documents already created do not change.
- **Every pattern has at least one `#`** (the sequence) and only letters, digits and `- _ / . # @` outside the braces.
- **`{client}` makes the sequence per client**: each client keeps its own count (`OV-AXISCARE-00023` and `OV-OTRO-00001`). Without `{client}` the count belongs to the whole company.
- **`{consignee}` does not change the sequence** (it follows the client's if there is `{client}`, otherwise the company's). If the consignee has no code, the wildcard stays empty and **the leftover separator is joined**: `ORD-AXISCARE--001` comes out `ORD-AXISCARE-001`; the number is still unique thanks to the sequence.
- **The 40-character maximum is measured already resolved** (wildcards filled in). On saving, the system tests the **worst case** (client of 10 characters, consignee of 20) and warns if it would exceed. The pattern as typed, with its braces, cannot exceed **80** characters.

### Full examples (sequence 23, December 2, 2026, 14:05:09)

| Document | Pattern | Restart | Number it gives |
|---|---|---|---|
| Purchase order | `OC-{yyyy}-#####` | Every year | `OC-2026-00023` |
| Sales order | `OV-{yyyy}{MM}-#####` | Every month | `OV-202612-00023` |
| Receipt | `REC-{yy}{MM}{dd}-###` | Every day | `REC-261202-023` |
| Arrival notice | `LLE-{yyyy}{MM}{dd}{HH}{mm}{ss}-##` | Every day | `LLE-20261202140509-23` |
| Sales order | `OV-{client}-#####` | Never | `OV-AXISCARE-00023` (client AXISCARE; another client starts at `OV-OTRO-00001`) |
| Sales order with «Delivery» | `OV-{client}-{consignee}-###` | Never | `OV-AXISCARE-C0457-023`; with no consignee code, `OV-AXISCARE-023` |
| Invoice | `FAC-{yyyy}-{client}-#####` | Every year | `FAC-2026-AXISCARE-00023` |
| Sales order | `MM-#####` | Never | `MM-00023` (without braces `MM` is text) |
| Receipt | `R{MM}{mm}-#####` | Never | `R1205-00023` (12 = month, 05 = minute) |
| Route (factory) | `{yyyy}-####` | Never | `2026-0023` |

## 5. Restarting the sequence

With the date in the pattern, the natural thing is for the sequence to **go back to 1** when the period changes. Each document has its «Restart the sequence»: **Never** (default, as always), **Every year**, **Every month** or **Every day**.

**The pattern must cover the period**, so that a number is never repeated:

| Restart | The pattern must have |
|---|---|
| Never | nothing special |
| Every year | `{yyyy}` or `{yy}` |
| Every month | the year (`{yyyy}` or `{yy}`) **and** `{MM}` |
| Every day | the year (`{yyyy}` or `{yy}`), `{MM}` **and** `{dd}` |

If it does not, it will not save and the screen puts the message under the control (exact texts in section 10). The screen **suggests** the restart from the typed wildcards: with a year it suggests «Every year», with year and month «Every month», with year, month and day «Every day»; the **«Use «Every year»»** button (or the matching one) applies it. If the error is about the restart and not the pattern, **«Use «Never»»** removes it.

What happens to the sequence:
- **The first number of a new period is 1.** With `OV-{yyyy}-#####` and a yearly restart, the first number of 2027 is `OV-2027-00001`, even if the last of 2026 was `OV-2026-00380`. The 2026 counter stays stored apart.
- **With `{client}` the restart also runs per client:** each client starts at 1 in its own period.
- **The «Next number» acts on today's period** (and, with `{client}`, it is not edited on this screen). Raising it today does not affect the next period, which starts at 1.
- **Changing the restart does not touch the counters that already exist, but the new period starts at 1.** Going from «Never» to «Every year», the old counter (say, at 41) stays stored apart and the current year's starts at 1. If you want to continue where it was, raise the «Next number» to 42 (from 1 to 42 is «upwards»).

## 6. Next number and Restore

**Next number** (upwards only). Useful, for instance, to **start at an agreed number** when migrating from another system.
1. Type the number in the «Next number» column (digits only, a whole number of 1 or more).
2. Press **«Raise»** (it only appears if the number is greater than the current one).
3. Confirm your identity. You get «The next number of «…» is now N.»

Rules: never below the **last issued number** (the server answers 409, section 10); if you type one lower than the current, the screen warns before sending: «It cannot be lower than the current next number (N).»; if the field is not a whole number of 1 or more: «Enter a whole number of 1 or more.»

**Restore** goes back to the **factory pattern and restart** (with confirmation: «Restore «Purchase order»?» — «It goes back to the factory pattern PO-##### and to restart «Never». The sequence continues where it was and documents already created keep their number.»). It does not touch the counter. The row stays saved with the factory values (it is not deleted: the audit log keeps the change). If, with the factory pattern, the next number already existed, it answers 409 just like saving.

**Audit:** every change is recorded in the audit log with who did it and when (entity type `TENANT_NUMBERING`).

## 7. What is checked on saving

The server validates, in this order, and answers with the first error it finds (exact texts and HTTP code in section 10):
1. Valid restart (`NEVER`, `YEAR`, `MONTH`, `DAY`).
2. Pattern not empty, with no forbidden characters, no unclosed braces, no unknown wildcards and at least one `#`.
3. Pattern as typed of at most 80 characters.
4. `{client}` and `{consignee}` only in the documents that accept them.
5. Resolved length of at most 40 (worst case).
6. Restart covered by the pattern.
7. **That the next number the pattern would give does not already exist** (409). Only checked on patterns without `{client}` (company counter, today's period, empty consignee). With `{client}` each client keeps its own count and its code goes in the number; each document's unique index remains the last barrier.

If a saved pattern ever stopped being valid (it should not happen), the company is **not left without numbering**: the system uses the factory one.

## 8. Per-client numbers: shipment, client invoice and package

Clients already had their numbering (client record → **«Numbering»** panel). Since Batch 252 it accepts date and consignee, and the company sets the pattern used by the client **that has none of its own**.

**What is on the record:**
- **«Who assigns the shipment number?»** and **«Who assigns the invoice number?»**: «The client» (the client brings its number) or «Teikem (automatic)».
- Three formats: **«Shipment number»**, **«Client invoice»** (formerly «Invoice number») and **«Package number»**. Empty = the company pattern for that number.
- Under each field, the **next number** as the server would build it now (without using the counter): «Next number: AX-C0457-2026-001 (with consignee C0457)».
- If the field is empty: «Uses the company pattern: FCL-#####». For a package without its own format: «No own format: system number (client + consignee + date and time + piece).» and, under the field, «Example: …».
- If the company restarts that number, the panel says it: «The sequence restarts at 1 every year (company reset).»

**Wildcards the client's format accepts:** `{yyyy}` `{yy}` `{MM}` `{dd}` `{HH}` `{mm}` `{ss}` and `{consignee}`. **`{client}` is not accepted in the shipment number or the client invoice** (the sequence already belongs to this client; on-screen note: «{client} is not used in the shipment number or the invoice: the sequence already belongs to this client. The package does use {client}.»). **In the package `{client}` is required** (see below). Same rules as section 4: up to 40 characters as typed (with braces) and up to 40 resolved with the worst case (consignee of 20).

**Which pattern each client uses:**
1. If the client has **its own format** (valid), that one.
2. Otherwise, the **company pattern** for that document («Numbering» tab: «Shipment number» `ORD-#####`, «Client invoice (shipment)» `FCL-#####`).
3. The counter is **always the client's** (and its period's).

**Restart:** the client does not choose its own restart. It inherits the company's for that document, **reduced to what its format covers**: a client with `AX-#####` does not restart even if the company restarts every year (it would repeat `AX-00001`); with `AX-{yy}{MM}-###` and the company on «Every day», it restarts every month.

**Client invoice `FCL-` and `FAC-`:** the shipment's invoice (built when packing) and the Billing one were called the same (`FAC-#####`) and got mixed up. Now the **client invoice with no own format reads `FCL-#####`**, following its same sequence (after `FAC-00041` comes `FCL-00042`). Clients **with their own format do not change**, nor do numbers already issued, and the **Billing** invoice stays `FAC-#####`. That is why the «Numbering» tab calls it **«Client invoice (shipment)»**.

**Shipment number and client invoice in the company tab:** they are in the Transport group, accept `{consignee}` and the date (not `{client}`), and under «Next number» they say **«Per client: each client keeps its own count.»** (there is no company counter to raise; each client's runs by itself).

**The package (piece)** is not in the company table: with no own format of the client, the piece carries the **system number** (client + consignee + date and time + piece number), unique across the whole company; a company pattern with a per-client sequence would repeat numbers between clients. It does accept the client's own format (date, `{consignee}` and **`{client}`, which is required**), which never restarts.

**Package number: how it never repeats (Lot 254).** The package number is unique across the whole company (the label is scanned in the warehouse and on the road without knowing whose it is). So:
- **The package's own format must include `{client}`** (the client code, which is unique): `PQT-{client}-#####` gives `PQT-AXISCARE-00001` and, with another client and the same format, `PQT-OTHER-00001`; never the same number. Without it, **400** on the `packageNumberFormat` field: «The package format must include {client}: it is what prevents two clients from repeating the same package number.» A format the client already had saved **without** `{client}` keeps working as it is (and the record warns: «The saved package format does not include {client}…»), but you should add it.
- **Number typed by the client** (or imported): if the line has several pieces they get **a hyphen and the piece number**: «A» ×3 → `A-1`, `A-2`, `A-3` (before: `A1`, `A2`, `A3`, which clashed with an «A1» typed on another shipment). If another shipment's piece already has the number, **409** with «Package number {number} is already on shipment {shipment}.»; if it is repeated on two lines of the same shipment, **409** with «Package number {number} is repeated in this shipment.»
- **Numbers generated by the system skip the ones already in use** (typed by hand, imported or a counter moved backwards): instead of failing, the counter takes the next one. It applies to the package and to every document with a unique number (purchase order, receipt, invoice, credit note, etc.). If 25 numbers in a row are in use, **409** with «No free number was found for "…" after 25 attempts: they are already in use. Raise the "Next number" in the numbering settings.»

**A consignee without a code:** `{consignee}` stays empty and the leftover separator is joined. If the consignee's code is very long and the number exceeds 40, creating the shipment answers **422** (with the company pattern) or **409** (with the client's own format; see section 10).

**Consignee in the preview:** to draw `{consignee}` in the example, the panel uses **the client's first active delivery-type consignee that has a code** (by code order) and says so («with consignee C0457»). If the client has none, the wildcard comes out empty.

**Through the API:** `PATCH /api/v1/clients/{publicId}/number-settings` (`clients.update`; 400 errors carry the field `orderNumberFormat`, `invoiceNumberFormat` or `packageNumberFormat`) and `GET /api/v1/clients/{publicId}/numbering/preview?kind=ORDER|INVOICE|PACKAGE&pattern=…` (`clients.read`; empty = the one used today; returns the client's next sequence without using it). The old `GET /api/v1/clients/number-format/preview` remains and validates the same.

## 9. The waybill stays as it is

The waybill (the **conduce**, the one with the shipment's barcode) is **not configurable** and is not in the table. Since Batch 110 it does not use a `CND-` counter: it is built from the client's code, the consignee's code, the date (yymmdd) and a **daily sequence of that consignee**. Wildcards cannot give the same result: its sequence is per day and per consignee (the only per-person scope of the engine is the client); with no code it uses the client's or the consignee's **id**; and codes are trimmed to 10 characters. `CND-#######` is kept only by old orders. More in chapter [03](03-ordenes-de-transporte.md).

## 10. Exact error messages

All messages come from the server **in the language of the screen** (Spanish by default, English when the interface is in English); they are quoted here in Spanish, which is the key of each message. 400 = `ValidationException` (with the field), 404 = not found, 409 = conflict, 422 = business rule. The English translation is given in parentheses.

### «Numbering» tab of the company

| When | Message | HTTP | Field |
|---|---|---|---|
| Empty pattern | `El patrón es obligatorio.` (the pattern is required) | 400 | `pattern` |
| Forbidden character (e.g. a space or `$`) | `Carácter no permitido en el patrón: '$'. Use letras, dígitos y - _ / . # @.` | 400 | `pattern` |
| An unclosed brace | `Falta cerrar una llave del patrón.` | 400 | `pattern` |
| Unknown wildcard (e.g. `{zz}`) | `El comodín {zz} no existe. Use {yyyy}, {yy}, {MM}, {dd}, {HH}, {mm}, {ss}, {client} o {consignee}.` | 400 | `pattern` |
| No `#` | `El patrón debe incluir al menos un '#' para el consecutivo.` | 400 | `pattern` |
| Pattern as typed over 80 characters | `El patrón no puede exceder 80 caracteres.` | 400 | `pattern` |
| `{client}` in a document with no client (e.g. purchase order) | `El documento «Orden de compra» no tiene cliente; no puede llevar {client}.` | 400 | `pattern` |
| `{consignee}` in a document with no consignee | `El documento «Aviso de salida» no tiene consignatario; no puede llevar {consignee}.` | 400 | `pattern` |
| `{client}` in a per-client document (shipment, client invoice) | `El documento «Número de envío» ya lleva el consecutivo de cada cliente; no puede llevar {client}.` (for the invoice: «Factura del cliente (del envío)») | 400 | `pattern` |
| Resolved over 40 (worst case) | `Con ese patrón el número queda de 41 caracteres (resuelto: COMPRAS-DEL-ALMACEN1-20261202140509-00001); el máximo es 40.` (number and example vary) | 400 | `pattern` |
| Yearly restart with no year | `Para reiniciar cada año el patrón debe llevar {yyyy} o {yy}.` | 400 | `resetPeriod` |
| Monthly restart with no year and month | `Para reiniciar cada mes el patrón debe llevar el año ({yyyy} o {yy}) y {MM}.` | 400 | `resetPeriod` |
| Daily restart with no year, month and day | `Para reiniciar cada día el patrón debe llevar el año ({yyyy} o {yy}), {MM} y {dd}.` | 400 | `resetPeriod` |
| Unknown restart (API only) | `El reinicio debe ser NEVER, YEAR, MONTH o DAY.` | 400 | `resetPeriod` |
| Next number is not 1 or more (API; the screen already warns) | `El siguiente número debe ser 1 o más.` | 400 | `nextValue` |
| Document that does not exist | `Documento con número 'XXXX' no encontrado.` | 404 | — |
| The pattern would give a next number that already exists | `Con ese patrón el siguiente número (OC-00023) ya existe; suba el siguiente número.` | **409** | — |
| Raising the next number below the last issued | `El siguiente número no puede ser menor que el último emitido (OC-00031).` | **409** | — |
| On creating a document: resolved number over 40 (very long consignee code) | `El número resultante pasa de 40 caracteres; acorte el código del consignatario.` | **422** | — |
| Missing permission | `Falta el permiso 'admin.tenant'.` | 403 | — |
| Saving, raising or restoring without recent verification | `Esta acción requiere reautenticación reciente (AAL2).` (the web opens «Confirm your identity» and retries by itself) | 403 | — |

On screen, the «Next number» field also warns without going to the server: «It cannot be lower than the current next number (N).» and «Enter a whole number of 1 or more.»

### «Numbering» panel of the client record

| When | Message | HTTP | Field |
|---|---|---|---|
| The format has `{client}` | `El formato del cliente no puede llevar {client}: el número ya lleva el consecutivo propio de este cliente.` | 400 | `orderNumberFormat` / `invoiceNumberFormat` / `packageNumberFormat` |
| Unknown wildcard | `El comodín {x} no existe. Use {yyyy}, {yy}, {MM}, {dd}, {HH}, {mm}, {ss} o {consignee}.` | 400 | same |
| Unclosed brace | `Falta cerrar una llave del patrón.` | 400 | same |
| No `#` | `El patrón debe incluir al menos un '#' para el consecutivo.` | 400 | same |
| Forbidden character | `Carácter no permitido en el patrón: '$'. Use letras, dígitos y - _ / . # @.` | 400 | same |
| Over 40 as typed, with braces | `El formato no puede exceder 40 caracteres tal como se escribe (con las llaves de los comodines).` | 400 | same |
| Over 40 as typed, no braces | `El patrón no puede exceder 40 caracteres.` | 400 | same |
| Resolved over 40 with the worst case | `Con ese patrón el número queda de 52 caracteres (resuelto: ORDEN-DE-VENTA-CCCCCCCCCC-NNNNNNNNNNNNNNNNNNNN-00001); el máximo es 40.` | 400 | same |
| Preview with another kind | `El tipo debe ser ORDER, INVOICE o PACKAGE.` | 400 | `kind` |
| Preview of a client that does not exist | `Cliente no encontrado.` | 404 | — |
| On creating the shipment, the own format overflows and there is no consignee code | `El número de envío generado con el patrón del cliente excede 40 caracteres; acorte el patrón en la ficha del cliente.` | **409** | — |
| On creating the shipment, it overflows because of the consignee code | `El número resultante pasa de 40 caracteres; acorte el código del consignatario.` | **422** | — |
| Without `clients.update` | `Falta el permiso 'clients.update'.` | 403 | — |

(An **empty** format is not an error: it means «use the company pattern».)

## 11. Frequent cases

- **Going from `FAC-` to a format with the year.** System → Tenant settings → «Numbering» → Billing group → «Invoice»: pattern `FAC-{yyyy}-#####`, restart «Every year», «Save» and confirm identity. Old invoices stay as they are. The year's counter starts at 1 (`FAC-2026-00001`) even if with the old pattern it was at 41; to continue at 42, raise the «Next number» to 42 (it can only be raised). The first number of 2027 is `FAC-2027-00001`.
- **Starting at an agreed number when migrating from another system.** Type the number in «Next number» and «Raise». Upwards only and never below the last issued.
- **Putting the client in the sales order number.** In the Sales group, «Sales order»: `OV-{client}-#####`. From then on each client keeps its own count (each client's first number is `OV-CODE-00001`) and the company's «Next number» says «Per client: each client keeps its own count.».
- **Putting the consignee too.** Only the sales order with «Delivery» and the claim accept it: `OV-{client}-{consignee}-###`.
- **Two different documents with the same prefix.** The system allows it (each document has its counter and its table, and the «already exists» 409 is checked within each document), but they get confused when searching and reading. Use different prefixes.
- **Year change.** With a yearly restart and `{yyyy}`, the first document of the new year (in the company's time) comes out as 1 with nothing to do. With the factory pattern (no date) nothing changes.
- **The example does not match the number that came out.** The example is computed with today's date and counter; if another user created a document in between, the counter moved. With `{client}` or `{consignee}` the example uses sample codes (`CLIENTE1`, `C0457`).
- **I changed the pattern and the old documents stay the same.** Expected: they are never renumbered.
- **I want to remove the custom numbering.** «Restore» on the document's row.
- **I do not see a document in the table.** Its module is off for the company (Settings → Modules).

## 12. Out of scope

- Renumbering documents already created.
- Numbering per warehouse or branch.
- Month or day names as text (`{MMM}`, `{dddd}`): they depend on the language.
- The package configurable by the company and the configurable waybill (sections 8 and 9).
