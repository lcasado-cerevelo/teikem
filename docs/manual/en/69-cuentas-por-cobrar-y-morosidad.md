# 69 — Receivables and overdue balances: importing QuickBooks collections and protecting client credit

<!-- kemi:staff -->

Batch 257 (2026-12-08). Teikem does not keep the books for collections: **QuickBooks is the source of what each client has already paid**. This batch teaches Teikem to **read the QuickBooks «Open Invoices» report**, compare it with its own invoices, show **who owes and since when** in an **Overdue** report and, if the company decides so, **warn or block** the sales rep who wants to create a new sales order for a client with overdue invoices.

## 1. What it is and who it is for

- **Whoever imports the report** (office, accounting, administration): runs «Open Invoices» in QuickBooks, uploads it to Teikem, looks at the **simulation** and, if everything is fine, **confirms** it. The `sales.receivables.import` permission is required.
- **Sales and collections management** (supervisor, office, administration): looks at the **Receivables** report in **Analysis → Sales analysis → «Receivables»** and at the **«Receivables»** panel of each client's record.
- **The sales rep** (web and mobile app): when picking the client on a sales order sees the «Overdue $X» warning and, if the company blocks, cannot request it without authorization.
- **Whoever decides the rule** (company administrator): in **Settings → Operations → Sales → «Clients with overdue invoices»** chooses whether nothing is checked, only a warning is shown or the order is blocked, and the grace days.

How it fits together, in one sentence: **Teikem keeps a «snapshot»** of the open invoices of the last confirmed report, **reconciles it by invoice number** with the invoices Teikem issued, and the report, the client record and the block all come from that snapshot. Payments entered by hand in Teikem still exist, but **if Teikem and QuickBooks disagree, QuickBooks wins on confirm** (the history is kept).

## 2. Permissions and module

Everything belongs to the **Sales orders** module (`SALES_ORDERS`); if the company does not have it turned on, none of this appears (403 `module_disabled`).

| What | Permission | Who has it by default |
|---|---|---|
| Import the report (simulate and confirm) and manually link a QuickBooks name to a client | `sales.receivables.import` («Import the QuickBooks collections report and link its names») | The company administrator and the roles that already had `sales.analysis.manage` |
| See the Receivables report, a client's detail, the pending lists and the list of confirmed reports | `sales.analysis.view` or `sales.analysis.manage` | Those who already see the sales analysis |
| See a client's receivables summary (the record and the warning when creating the order) | `clients.read` or `sales.view` | Sales, supervision, office |
| Change the client's rule («Overdue block») | `clients.update` (the same one that edits the client) | Whoever edits clients |
| Change the company's rule (Settings) | `admin.tenant` | The company administrator |
| Authorize an order the block stops | `orders.overdue_override` («Authorize sales orders for clients with overdue invoices») | The administrator and the roles that already had `orders.credit_override` |

- The new permissions were **propagated to the roles that already existed** in each company (only added, never removed). If someone is missing one, the administrator adds it in **System → Roles and users**.
- Without `sales.receivables.import` the **«Import QuickBooks report»** section does not appear and the server answers 403 («You do not have permission for this action.»).

## 3. Where collections come from: the QuickBooks «Open Invoices» report

### 3.1 How to run it in QuickBooks

1. In QuickBooks Desktop open **Reports → Customers & Receivables → Open Invoices**.
2. Use **all dates** (do not filter by client or by range): an incomplete report makes Teikem believe that many invoices were already collected (see 4.6).
3. Check that it has the columns **Num**, **Name**, **Date**, **Due Date** and **Open Balance**. Teikem also reads Type, Terms, P. O. # and Aging when they are present.
4. Export to CSV: **Excel → Create New Worksheet → CSV** (the file can be up to 10 MB and have up to 50,000 rows).
5. Write down **the day you ran the report**: it is the **cutoff date**.

### 3.2 The format Teikem reads

It is the CSV exactly as QuickBooks Desktop exports it: the first column is empty in data rows, the client name opens a group, «Total <client>» closes it and «TOTAL» ends the report. Dates are `MM/DD/YYYY`. A negative balance is a credit in the client's favor. Example (invented names and numbers):

```
,"Type","Date","Num","P. O. #","Name","Terms","Due Date","Class","Aging","Open Balance"
"FARMACIA PRUEBA UNO",,,,,,,,,,
,"Invoice","08/15/2026","2026-9001",,"FARMACIA PRUEBA UNO","Net 30","09/14/2026",,"87","300.00"
,"Payment","11/15/2026","CHK-5001",,"FARMACIA PRUEBA UNO",,,,,"-20.00"
"Total FARMACIA PRUEBA UNO",,,,,,,,,,"280.00"
"TOTAL",,,,,,,,,,"280.00"
```

- Columns are looked up **by name** (the order may change). Type, Date, Num, Name, Due Date and Open Balance are required.
- Type can be **Invoice**, **Payment** (unapplied payment), **Credit Memo** or anything else (for example **General Journal**): whatever is not an invoice is treated as a credit when the balance is negative.
- QuickBooks terms (`CHEQUE`, `ACH`, `CASH`, `Net 15`, `Net 20`, `Net 30`, `Net 45`, `Net 60`, `Consignment`, or empty) are read and matched to Teikem's payment terms.
- Rows with a 0 balance are skipped. If the **TOTAL** line (or a client total) does not match the sum of the rows, Teikem says so as a **warning** and goes on.

## 4. Importing the report, step by step

### 4.1 Simulate, review, confirm

Go to **Analysis → Sales analysis → «Receivables»** and open the **«Import QuickBooks report»** section (only visible to whoever has `sales.receivables.import`).

![Importing the report: simulation with counts and lists](frontend/img/l257-web-importar-simulacion.png)

1. **Choose the file** (QuickBooks CSV, up to 10 MB).
2. If you want, type the **Cutoff date** (the day you ran the report). Empty, Teikem uses the most recent date in the file. **It cannot be in the future.**
3. Press **«Simulate»**. **Nothing is saved**: the «Nothing was saved» label, the counts and the lists from 4.2 appear.
4. Review the lists. In **«To confirm»** check, one by one (or with **«Check all»**), the invoices you know were already collected (4.4).
5. Press **«Confirm»**. The screen asks «Confirm the collections report?» and summarizes how many are reconciled, external and to confirm. On accepting, the snapshot becomes the **current** one: «Collections report confirmed (cutoff …).»

- If you change the file or the date, **simulate again** (the screen reminds you: «Simulate the file first; if you change the file or the date, simulate again.»).
- Who confirmed, when, the file name and its fingerprint (SHA-256) are saved. Below, **«Confirmed reports»** lists the earlier ones: the current one says «Current»; replaced ones say «Replaced». Earlier ones **are kept**.
- Importing **sends no email** and notifies no client.

### 4.2 The simulation lists

The simulation first shows the file card (name, cutoff date, open balance, credits in favor, overdue today without grace, and the report's TOTAL line with «Matches the rows» or «Does not match») and then the counts and the lists. Each list is an accordion; «To confirm» is the only one where you decide something.

| List | What it has | What happens on confirm |
|---|---|---|
| **Reconciled** | Teikem invoices that are **also open in QuickBooks** (same number). Shows the Teikem total, the QuickBooks balance and the «partial payment» mark when the balance is lower than the total. | They take the QuickBooks balance and stay «Open». |
| **External** | QuickBooks invoices that **Teikem did not issue** (made directly in QuickBooks or before Teikem) and whose client could be matched. | They count toward the client's overdue balance. |
| **Unmatched names** | QuickBooks names for which no Teikem client was found, with their balance and oldest date. | They **do not count** toward overdue or the block until they are linked (6.4). |
| **Credits in favor** | Unapplied payments, credit memos and journal entries (negative balance). | They reduce the client's overdue balance, oldest first. |
| **To confirm** | Teikem invoices that were in QuickBooks **before the cutoff** and **did not appear** in this report (4.4). | Only the ones you checked become «Collected per QuickBooks»; the rest stay «To confirm». |
| **Paid in Teikem** | Invoices that Teikem has as paid and that no longer appear open in QuickBooks. | They close on their own as «Collected per QuickBooks». |
| **Conflicts** | Invoices that Teikem has as paid, voided or already confirmed collected and that **QuickBooks shows open**. Shows both versions, who and when. | **QuickBooks wins**: the invoice goes back to «Open» and an event is recorded in its history. |
| **Due date differences** | Reconciled invoices whose due date in Teikem and in QuickBooks is not the same. | For Teikem's invoices **the Teikem date prevails**; for external ones, the QuickBooks date. The difference is only shown. |
| **Not expected in the report** | Open Teikem invoices that were **never sent to QuickBooks** or that were sent on the cutoff day or later. | They do not count as QuickBooks overdue; they appear in «Pending › Not exported to QuickBooks». |

### 4.3 How it reconciles: by invoice number

- Each **Invoice** row of the report is looked up in Teikem by its **number** (`Num` against the Teikem invoice number, ignoring case and spaces at the ends). That is why it matters that the number QuickBooks has is Teikem's: the QuickBooks export (IIF) already sends it as the document number.
- If found: **reconciled**; the client is the Teikem invoice's client. If **not** found: **external**, and the client is looked up with the same matcher as the sales analysis (manual link, «QuickBooks code», normalized name or legal name). If there is no client either: **unmatched**.
- It also learns from the reconciled ones: if every reconciled invoice with the name «X» belongs to a single client, the other rows with the name «X» are assigned to it.
- Teikem **draft** invoices **are not reconciled**. An invoice **voided** in Teikem that QuickBooks shows open appears as a conflict and is **not** reconciled.

### 4.4 «To confirm»: why it is not marked collected on its own

A Teikem invoice that had already been sent to QuickBooks **before the cutoff** and **does not appear** in «Open Invoices» may be **collected**, **voided in QuickBooks** or **never have been imported** there. Teikem cannot know which; if it assumed it was collected, a client who still owes would be free of the block. Therefore:

- It stays **«To confirm»** and counts neither as collected nor as overdue.
- **A person decides** in the simulation: checks the **«Collected»** column of the ones they know were collected (**«Check all»** and **«Uncheck all»** help). On confirm, those become **«Collected per QuickBooks»**; the ones not checked stay «To confirm» and show up again in the next report.
- The complete list of the ones still to confirm is in **Receivables › Pending › «To confirm»**.

### 4.5 Cutoff date and out-of-date report

- The **cutoff date** is the day of the report. An invoice is «expected» in the report if it was sent to QuickBooks **before** that day; those sent on the cutoff day or later are not expected.
- At the top of the **Receivables** tab you always see **«Collections as of {date}»**, how old it is («from today», «1 day ago», «N days ago»), when it was imported and by whom.
- What was collected **after** the cutoff does not appear until the next report.
- If the last confirmed report is **older** than the **maximum age** in Settings (7 days by default), the screen warns «The collections data is out of date» and **the block stops blocking**: it only warns, until a new report is imported (9.1). That way an old report does not stop sales.
- While no report has been confirmed: «No QuickBooks collections report has been confirmed yet: there are no receivables to show and nobody is blocked.»

### 4.6 Large change, same file and conflicts

- **Large change.** If on confirm **more than 20** invoices that Teikem had as open and reconciled would stop being so (they would become to confirm or collected) **and** they are **more than 30 %** of them, the server **does not confirm** until you accept: the screen shows «Large change: check that the report is complete» and the checkbox «I understand that many invoices will no longer be open». It is almost always an incomplete report (filtered by date or by client): check it before accepting. Without accepting, the server answers 409 (section 10).
- **The same file again.** If you upload the same file (same fingerprint) that you already confirmed, the screen warns «The same file had already been confirmed: its batch is replaced» and the confirmation **replaces that batch** (it is not duplicated). A different file leaves the previous one inactive and it is kept.
- **Conflicts.** They are shown with both versions before confirming; on confirm QuickBooks wins.

## 5. When a Teikem invoice is due

Starting with this batch, a Teikem invoice is due **on the issue date plus the days of the client's payment term** (before, the billing setting «Days until due» was always used; it still applies to a client with no term).

| Client's payment term | Days | Immediate term? |
|---|---|---|
| `COD`, `CHEQUE`, `CASH`, `ACH`, `PK_BY_REP` | 0 (due on the issue day) | Yes |
| `NET15` | 15 | No |
| `NET20` | 20 | No |
| `NET30` | 30 | No |
| `NET45` | 45 | No |
| `NET60` | 60 | No |
| `CONSIGNMENT` (consignment) | 90 (that is how QuickBooks dates it in its report) | No |
| No term | The company's (**Days until due** in Accounting → Billing → Settings; 30 by default) | Depends on its days |

- The rule applies to invoices **issued from now on**; invoices already issued do not change date.
- A client paying by check, ACH or cash is due the same day. **So they are not blocked the next day**, immediate terms have their own **grace** (30 days by default, see 8). This also applies to the transport «overdue invoices» notice: invoices of an immediate-term client are now due on the issue day.
- For an **external** invoice the due date QuickBooks brings is used; without it, it is computed from the date and its term.

## 6. The Receivables report

Go to **Analysis → Sales analysis → «Receivables»** (between «Seller route» and «Charts»). It has three sections: **Report**, **Pending** and **Import QuickBooks report**.

![The Receivables report](frontend/img/l257-web-informe-en-claro.png)

### 6.1 Filters and grouping

- **Group by**: **Client** (default), **Route**, **Chain** or **Sales rep**. Tapping a group row opens its clients. Whatever has no route, chain or rep shows as «No route», «No chain» or «No sales rep».
- **Filters**: **Route**, **Sales rep**, **Chain**, **Client**, **Minimum overdue** (an amount) and the **«Overdue only»** switch. A client's route is its own or, if it has none, its rep's.
- Clients whose name is **not** matched do not appear here until they are linked (6.4).

### 6.2 Totals and aging

- **Totals**: Open balance, Not yet due, Overdue, Credits in favor, Net balance and «Clients with overdue» («2 of 3»).
- **Balance aging**: current (not due yet), 1–30, 31–60, 61–90 and over 90 days, **counted from each invoice's due date and without counting grace**.
- **The clients table** shows, per client: open balance, overdue, the days of the oldest invoice, credits, net balance and **«New order»**: **Goes ahead**, **Warns** or **Blocks**.
- **Mind the difference:** the report's **Overdue** is what is overdue **without grace**. The **«New order»** column and the block use the overdue that **counts**: with the company's grace, subtracting credits and only if it reaches the minimum amount (8). That is why a client can show overdue and at the same time «Goes ahead».

### 6.3 A client's detail

Tap a client to see its invoices with a balance.

![A client's detail: balances, aging, block and invoices](frontend/img/l257-web-detalle.png)

- Per invoice: **Number**, **Type** (Invoice), **Date**, **Due**, **Days overdue** (or «Not due yet»), **Balance**, **Origin** (**Reconciled**, **External**, **Unmatched**) and **Terms**. If the Teikem and QuickBooks due dates differ it shows «due date differs» with both dates on hover.
- **Credits in favor**: unapplied payments, credit memos and journal entries.
- **Teikem invoices outside the report**: the client's invoices that are to confirm, not exported to QuickBooks or exported after the cutoff.
- The footnote reminds: «Balances from the QuickBooks report with cutoff date …. What was collected after that date does not appear until the next report.»

### 6.4 Pending and linking names

![Pending: to confirm, unmatched external names and not exported to QuickBooks](frontend/img/l257-web-pendientes.png)

- **To confirm**: Teikem invoices that were in QuickBooks and did not appear in the last report (4.4).
- **Unmatched external names**: QuickBooks names without a client. Their balance **does not count** toward overdue or the block. With `sales.receivables.import`, the **«Link to a client»** button opens a window: search for the Teikem client and press **«Link»**: «{name}» is now linked to {client} ({n} items in the current report).» The link **stays for future reports and for the sales history** (it is the same matcher). Without the permission, the list is read-only.
- **Not exported to QuickBooks**: open Teikem invoices that were not expected in the report (never exported or exported after the cutoff). **They do not count as QuickBooks overdue.** This list is not split into server pages: it brings all of them.

### 6.5 Excel and print

- **«Export to Excel»** downloads «Receivables {date}» with the sheets **Summary**, **Groups**, **Clients**, **Invoices**, **Credits** and **Pending**, with what is filtered on screen.
- **«Print»** opens the print dialog with the title «Receivables» and without the buttons. Each table also has its own **«Export»** button.

## 7. The client record

The client record has a collapsible **«Receivables»** panel. Closed, its title says, for example, «Overdue 345.00 · balance 500.00 · collections as of 12/08/2026» (or «No QuickBooks collections report»).

![The «Receivables» panel in the client record](frontend/img/l257-web-ficha.png)

Open, it shows: **Overdue**, **Not yet due**, **Credits in favor**, **Net balance**, **Oldest**, the aging bar, the **invoices with a balance**, the credits and the «See it in Sales analysis › Receivables» link (only with `sales.analysis.view`).

The **«Overdue block»** box says which rule applies to this client («company: …; client: …»), what would happen today to a new order («Goes ahead», «Warns» or «Blocks») and how much counts. In addition, whoever can edit clients (`clients.update`) chooses the **client's exception**:

| Option | What it does |
|---|---|
| **Use the company's** (default) | Follows the company setting (8). |
| **Warn** | Creating an order warns about the overdue balance, but the order goes ahead (even if the company blocks). |
| **Block** | With an overdue balance, its new orders cannot be requested without authorization, **even if the company is «Off»**. |
| **Never** | Never blocked and never warned about overdue balances. |

The client wins: company «Off» and client «Block» blocks that client; company «Block» and client «Warn» only warns. On saving: «Client overdue block saved.»

## 8. Settings: «Clients with overdue invoices»

The company's rule is chosen in **System → Settings → Operations → Sales → «Clients with overdue invoices»** (`admin.tenant` permission; Sales orders module).

![The «Clients with overdue invoices» section in Settings](frontend/img/l257-web-ajustes.png)

| Setting | Values | Default | What it does |
|---|---|---|---|
| **When creating a new order** | **Off: not checked** · **Warn only** · **Block the order** | Off | Off: nobody's overdue balance is checked (except clients whose record says «Warn» or «Block»). Warn only: the rep sees «Overdue $X» and the order goes ahead. Block: the order cannot be requested without authorization. |
| **Grace days (terms with credit days)** | 0 to 365 | 5 | Days to wait after the due date before counting the invoice as overdue. With Net 30 and 5 grace days, it counts from day 36. |
| **Grace days (immediate payment: check, ACH, cash)** | 0 to 365 | 30 | The same, for terms that are due on the issue day; keeps the client from being blocked the next day. |
| **Minimum overdue amount** | 0 to 1,000,000, up to two decimals | 25.00 | A smaller overdue balance (after subtracting credits in favor) does not count: it ignores cents and small differences. |
| **Maximum age of the collections report (days)** | 1 to 365 | 7 | If the last confirmed report is older, **nobody is blocked** (only «collections data out of date» is shown). |

- **Recommendation to start:** leave **«Warn only»** for a few weeks, watch the report and check the lists before moving to **«Block the order»**.
- Each client can have its exception in its record (7).
- On saving: «Clients with overdue invoices setting saved.»

## 9. What happens when requesting a sales order

**A client's overdue that counts** is the sum of the balance of its invoices whose **due date plus grace** has already passed, **minus credits in favor** (applied to the oldest first, never below 0). If it is below the **minimum amount**, it does not count. It is computed only from the **snapshot of the last confirmed report**.

### 9.1 Warning (Warn only)

- When picking the client on the order (web and app), the rep sees the chip **«Overdue $345.00 (oldest invoice is 90 days past due)»** and, below, «This is a warning, but the order can be requested.»
- On requesting, the order **goes ahead** and the response carries the warning («This is only a warning: the order goes ahead.»).
- If the report is **out of date** (older than the maximum age), the warning says «The collections data is from {date} and is out of date: nothing is blocked until a new report is imported.» and **never blocks**, not even in «Block» mode.

![Receivables warning when picking the client on the order](frontend/img/l257-web-asistente-aviso.png)

### 9.2 Block and immediate authorization

With the mode (or the client's exception) on **Block** and an overdue balance that counts, when **requesting** the order the server stops it with the error **422 `overdue_blocked`**: «The client has 345.00 overdue (the oldest invoice is 90 days past due).» The amount comes **without a currency symbol**. The order stays as a **draft**: nothing is reserved.

![The order stopped by overdue, with «Authorize and request» for whoever has the permission](frontend/img/l257-web-asistente-bloqueo.png)

- **Whoever has `orders.overdue_override`** sees the **«Authorize and request»** button; the screen asks «Authorize the overdue balance and request the order?» and, on accepting, the order **is requested right away**.
- The authorization is recorded in the **order history** («Overdue authorized by {name} (overdue 345.00, the oldest invoice is 90 days past due)», with the note typed) and in the **security log**, just like the credit authorization.
- **Whoever does not have the permission** does not see the button: «The order cannot be requested. Ask someone with the «Authorize sales orders for clients with overdue invoices» permission to request it, or have the client catch up.» If they try through the API with `overrideOverdue = true`, the server answers 403 «Missing permission 'orders.overdue_override'.»
- **A client catches up** when a new report is imported that no longer shows it overdue (or with a «Never» or «Warn» exception in its record).
- The block is checked **only when requesting a new sales order**. It does **not** stop modifications to an already requested order or internal addition orders, and it does **not** touch transport orders.

### 9.3 In the mobile app

In **New order**, the app checks the client's status when it is picked and shows the chip **«Overdue $2,410.50 · oldest 47 days»** with the explanation («This is only a warning: the order can be sent.», or «When you send it, the order will be stopped…»). If the server stops it, **«Client with overdue invoices»** appears with the message; with the permission, **«Authorize and request»** (and «Authorize the overdue balance?»); without it, «To send it, someone with permission to authorize overdue balances must authorize it. The order stays saved as a draft in «My orders».»

![In the app: the order stopped by overdue, with the option to authorize](frontend/img/l257-app-bloqueo-con-permiso-en-light.png)

## 10. Error messages

Messages come in the language of the screen; here they are in English (the exact text). The HTTP code is not shown on screen: it is seen in the browser tools or given by the API.

| Message | HTTP | When and what to do |
|---|---|---|
| «Upload the QuickBooks "Open Invoices" report as CSV.» | 400 | No file chosen (or it is empty). Choose the CSV. |
| «The report can be up to 10 MB.» | 400 | The file is too large. Upload it complete but without extra columns or sheets. |
| «The file is not the QuickBooks "Open Invoices" report: the Type, Date, Num, Name, Due Date and Open Balance header is missing.» | 400 | You uploaded another report (sales, purchases, other). Run **Open Invoices** (3.1). |
| «The report has no open invoice or credit.» | 400 | The report came out empty (for example with a filter). Run it with all dates. |
| «The report has more than 50,000 rows.» | 400 | Report too large; ask the technical team for help. |
| «Line {n}: the date "{text}" is not valid.» | 400 | A date in the file is impossible (not `MM/DD/YYYY`, or outside 2000 to 2099). The whole file is rejected: fix it in the CSV and upload it again. |
| «Line {n}: the balance "{text}" is not a number.» | 400 | A balance has letters or another format. Fix it in the CSV. |
| «The cutoff date cannot be in the future.» | 400 | Type the date you ran the report (today or earlier). |
| «The cutoff date cannot be earlier than the year 2000.» | 400 | Fix the cutoff date. |
| «The report would leave {n} invoices that were open as collected or to be confirmed (out of {total} open and reconciled). Check that the report is complete and confirm the large change.» | 409 (`large_change`) | The report looks incomplete. Check it (3.1, step 2); if it really is complete, check «I understand that many invoices will no longer be open» and confirm. |
| «Enter the QuickBooks name to link.» | 400 | When linking, the name is missing. |
| «Choose the Teikem client the name is linked to.» | 400 | When linking, the client was not chosen. |
| «Client '…' not found.» | 404 | The client does not exist or belongs to another company. |
| «Group by CLIENT, ROUTE, CHAIN or REP.» | 400 | (API only) invalid grouping; the screen does not allow it. |
| «The minimum overdue amount cannot be negative.» | 400 | Type an amount of 0 or more in «Minimum overdue». |
| «The company's overdue block must be OFF, WARN or BLOCK.» | 400 | (API only) invalid mode. |
| «The client's overdue block must be INHERIT, WARN, BLOCK or NEVER.» | 400 | (API only) invalid exception. |
| «Grace days go from 0 to 365.» | 400 | Fix the grace days in Settings (the screen: «Enter a whole number of days between 0 and 365.»). |
| «The minimum overdue amount goes from 0 to 1,000,000 with two decimals.» | 400 | Fix the minimum amount (the screen: «Enter an amount between 0 and 1,000,000 with up to two decimals.»). |
| «The maximum report age goes from 1 to 365 days.» | 400 | Fix the maximum age (the screen: «Enter a whole number of days between 1 and 365.»). |
| «The client has {amount} overdue (the oldest invoice is {n} days past due).» | 422 (`overdue_blocked`) | The block stopped the order (9.2). Have the client catch up, or whoever has `orders.overdue_override` authorizes it. |
| «Missing permission 'orders.overdue_override'.» | 403 | You tried to authorize the overdue balance without the permission. Ask whoever has it to request the order. |
| «You do not have permission for this action.» | 403 | `sales.receivables.import` (import or link) or `sales.analysis.view` (report) is missing. Ask the administrator. |
| «The 'SALES_ORDERS' module is not enabled for this company.» | 403 (`module_disabled`) | The company does not have the sales orders module turned on. |

**Warnings that are not errors** (shown in the simulation, they do not stop it): «The report TOTAL says {x} and the sum of its rows is {y}.», «Line {n}: the total of "{client}" says {x} and the sum of its rows is {y}.» and «Line {n}: transaction outside a client; it is skipped.» And, on screens: «The collections data is out of date: nothing is blocked until a new report is imported.»

## 11. Frequent cases and support

- **«I collected the invoice and it still shows overdue.»** The report is a snapshot of the last confirmed report. If it was collected after the cutoff, it does not appear until the next report. If it was already imported and it is still overdue, check in QuickBooks that the payment is **applied to the invoice** (an unapplied payment shows as a credit, not as a paid invoice).
- **«A Teikem invoice does not appear in the report.»** Look at where it is: was it sent to QuickBooks? If not, it is in «Not exported to QuickBooks». If it was sent before the cutoff and did not appear in the report, it is in «To confirm». If it belongs to a client that was not matched, it is in «Unmatched external names».
- **«Clients who pay by check show overdue the next day.»** That is expected in the report (they are due on the issue day), but it **does not block them**: they have 30 days of grace by default (8).
- **«I uploaded the wrong report.»** If it is still in the simulation, nothing happens: nothing was saved. If you already confirmed it, upload the right report and confirm it: the current snapshot is the **last** one confirmed, and the previous one is kept (not deleted).
- **«The report shows as out of date.»** Import a new one. Meanwhile, nobody is blocked.
- **«A client showed up with a strange name in “unmatched”.»** Link it by hand (6.4); the link works for future reports.
- **What to check if a rep says they cannot request:** (1) client record › «Receivables › Overdue block», which says the rule and what happens today; (2) the «Collections as of …» date (is it out of date?); (3) the client's invoices and credits; (4) the client's exception in its record.
- **An invoice's history:** every change of collection state (open, to confirm, collected per QuickBooks) is kept with its date, its batch and who did it in the audit history (`AR_ITEM`).

## 12. What it does NOT do

- **It does not collect or record payments** and **does not connect to QuickBooks**: it only reads the CSV you upload.
- **It does not mark an invoice as collected on its own** when it is missing from the report: it leaves it «To confirm» until a person decides.
- **It sends no emails** to clients: importing the report, the report and the block send none. The notices to staff for asking authorization (bell and email) belong to [chapter 70](70-autorizacion-de-ventas-a-clientes-con-vencido.md).
- **It does not block** order modifications, additions or transport, nor anything when the report is out of date.
- **It does not count** as overdue what is in «Unmatched names» or in «Not exported to QuickBooks».
- **It does not delete** earlier reports or the history.

## 13. What comes next: sales authorization (Batch 258)

When the block stops an order, the sales rep can **ask for authorization** (the order becomes «Pending authorization», without reserving inventory), the people who authorize receive a notice and **authorize or reject** it from the «Pending authorization» queue; if nobody decides, it **expires after 48 hours**. There are also the **payment promise** (authorizing a client to buy up to a date and an amount) and each person's **authorization limit**. It is all in [chapter 70 — Authorizing sales to clients with overdue invoices](70-autorizacion-de-ventas-a-clientes-con-vencido.md).
