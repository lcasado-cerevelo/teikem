# L246 — Purchases: import template and QuickBooks (staff web)

Batch 246 (2026-11-25). Four screens change: **System → Templates** (new “Purchase orders” tab), **Purchases → Import** (new source “Template (user-defined)”), **Accounting → Purchases** (“Origin” and “QuickBooks” columns and filters, “QuickBooks” button) and the **purchase order record** (origin and QuickBooks-status strip). **Settings → Operations → QuickBooks** also changes (one more field, “Purchase orders account”; no screenshot). Rules, permissions and messages: [chapter 54](../54-compras-plantilla-quickbooks.md). Each error message: [FAQ](../faq.md).

Screenshots of the walkthrough `web-app/e2e/lote246-compras-plantilla-quickbooks.spec.ts` with the test API **without email**; they are in `img/l246-*.png`. The data is what the walkthrough itself creates: suppliers “Proveedor L246 …”, their products “L246A-…”, templates “Compras semanales …” and 18 purchase orders (some from “Teikem” and others from “Excel / file”). The walkthrough has 7 desktop tests and 1 phone test (360 px) and checks that there is no horizontal page scroll, that the template and list rows are 64 px or less and that the window texts exist. **The screenshots of this document are desktop ones, in Spanish, in light and dark theme; there are no screenshots in English or on the phone in the manual** (the phone test ran green).

> **The purchase orders IIF file has not yet been tested against a real QuickBooks Desktop.** The screens work and the file is consistent, but the test in the Solutions company's copy is missing.

## 1. System → Templates: the “Purchase orders” tab

**Who can.** See: `purchasing.view` (and `integrations.view` to open the screen). Create and edit: `purchasing.manage`. Purchasing and Integrations modules; on a new database, only the platform administrator turns Integrations on.

**How it is used.** System → Templates → **“Purchase orders”** tab (the last one, after “Bins”).

![System → Templates, “Purchase orders” tab, light theme: eight “Compras semanales …” templates with their column summary, 6 columns, “Active” state and the Edit and Deactivate buttons](img/l246-plantillas-compras.png)

What is seen:
- The title “Templates”, the sentence “How the files of each entity are read (column → field)…” and the **“+ New template”** button.
- The tabs Shipments, Consignees, Products, Suppliers, Warehouses, Bins and **Purchase orders** (chosen).
- The table with **Name** (sortable), **Columns → Fields** (for example “1. Supplier · 2. Document number · 3. Order date · 4. SKU · 5. Quantity · 6. Unit cost”), **Columns** (how many), **Status** and the **Edit** and **Deactivate** buttons. **There is no “Client” column**: purchasing templates carry no client. Each row is two lines of text tall (about 49 px between rows in the screenshot). Below, the pagination and **“Export”**.

![The same tab with the same templates, light theme, lower screenshot](img/l246-plantillas-light.png)

> In this screenshot, the notice “You received 34 notices” (a passing notification of the test) covers part of the buttons of two rows. It is not part of the screen.

## 2. The template window

**How it is used.** “+ New template” (or **Edit** on one). The same window used by the product, supplier, warehouse and bin templates opens: **Name**, **Delimiter**, the **“The first row is the header”** switch, the table “Column N → Target field” (with “— do not import —”), “Add column” and “Default values”. The fields of the dropdown are the purchasing ones: Supplier, Document number, Order date, Expected date, SKU, Description, Quantity and Unit cost. **Only the Supplier** accepts a default value. Saving without columns, or without a required column, shows the message in red over the help text (“Enter at least one column.” in the screenshot; the others are “The template must include the documentNumber / sku / quantity column.” and “The template must state the supplier…”).

![New purchase order template, light theme: name “Incompleta …”, delimiter Comma, header on, five columns without a field and the error “Enter at least one column.”](img/l246-plantilla-editor.png)

> **Corrected after Batch 247 (not committed): the screenshot below is earlier and still shows the old text.** Now the title is “New purchase orders import template” and the helps speak of order number, SKU, quantity and supplier (chapter 54 §2). What follows describes what the screenshot showed. Before, the title of this window said **“New shipment import template”** and the columns help text spoke of “the consignee (their name or their directory number) and the package”. They were the texts of the shipment templates: the editor did not change them according to the type. For purchasing what counts are the four required ones of chapter 54 (document number, SKU, quantity and supplier). See decision 32 of [`lote246-decisiones.md`](../../../lote246-decisiones.md).

## 3. Purchases → Import with the template

**Who can.** `purchasing.manage`, Purchasing module. **“New template”** and **“Edit”** also need `purchasing.manage` and do **not** need the Integrations module.

**How it is used.** Purchases → **Import** → **File source: “Template (user-defined)”**. The **Template** list appears (only the active ones, with **“New template”** and **“Edit”** beside it) and, below, the status, the warehouse and the file. “Review” saves nothing.

![Import purchase orders, light theme: source “Template (user-defined)”, template “Compras semanales …”, status Draft, warehouse ALM-01, file compras.csv and the review result with a blocked order and an “Already imported” one](img/l246-importar-plantilla.png)

What is seen, from top to bottom:
- The help: “A purchase order says something was bought; it does not move inventory…”, and under the source, the source's help: “The file is read with a template you define (System → Templates → Purchase orders)…”.
- The **Template**, with “New template” and “Edit”; **Status of the imported orders** (Draft or “Completed (sent, ready to receive)”); **Warehouse**; **File** (here “Change file” and `compras.csv`).
- The summary: “2 orders in the file: 0 ready, 1 blocked, 1 already imported, 0 skipped.” and, below, “Template: Compras semanales …” (the name of the template used).
- The red note: “1 orders are NOT imported: a product or supplier is missing, or the file has an unreadable value or different costs for the same product…”.
- The table **Supplier / Number / Date / Lines / Status / Detail**: the order `L246-…-X` appears **“Blocked”** with “Product … comes on several lines of the order with different costs (2.5, 3); correct the file so that all carry the same cost.”, and the order `PO-00016` appears **“Already imported”** with “Already imported (purchase order PO-00016); it is not created again.”.
- The buttons **Cancel**, **Review** and **“Import 0”** (off: no order is ready).

![The import window with the “Template” source, light theme, cropped at the top (over the background of the Purchases list)](img/l246-importar-light.png)

> “1 orders” and “1 blocked” are the usual texts of this window (they do not distinguish singular from plural).

## 4. Purchases: the list with “Origin” and “QuickBooks”

**Who can.** See: `purchasing.view`. The **“QuickBooks”** button only appears with `purchasing.quickbooks`.

**How it is used.** Accounting → **Purchases**. The button bar carries **“QuickBooks”**, **“Import”** and **“New purchase order”**. The new filters are **“Origin”** and **“QuickBooks”**; **“Clear”** removes them.

![Purchases, light theme: buttons QuickBooks, Import and New purchase order; filters Status, Supplier, Warehouse, Product, Date, Origin and QuickBooks; columns Number, Supplier, Warehouse, Status, Expected date, Origin, QuickBooks, Assigned to and Date](img/l246-ordenes-compra.png)

What is seen:
- The columns **“Origin”** (“Teikem” chip in gray, “Excel / file” in purple) and **“QuickBooks”** (“To pass” chip in amber, “In QuickBooks” in green). The chips do not wrap.
- Each row is one line tall (about 41 px between rows in the screenshot). The list in the screenshot has 18 orders; the visible rows are “Sent” and one of them is “In QuickBooks” (the `PO-00010` row).
- On the row of an “In QuickBooks” order the action **“Remove the mark”** also appears (with `purchasing.quickbooks`).

![The Purchases list in light theme, cropped to the browser window](img/l246-lista-light.png)

![The Purchases list in dark theme: the same buttons, filters, columns and chips](img/l246-lista-dark.png)

> In the list screenshots, the notice “You received 34 notices” covers part of the “Assigned to” column. It is a passing notification of the test.

## 5. The “Pass purchase orders to QuickBooks” window

**Who can.** `purchasing.quickbooks`, Purchasing module.

**How it is used.** Purchases → **“QuickBooks”**.

![Pass purchase orders to QuickBooks, light theme: warning about the NET30 term, search box, “All in view (17)”, “Mark all”, “Include new suppliers and products” and the table of 17 orders to pass with their “New supplier” and “N new products” chips](img/l246-quickbooks-pendientes.png)

What is seen, from top to bottom:
- The help: “Sent, partly received or received purchase orders still to be passed to QuickBooks Desktop. «Export» downloads an .iif file (purchase orders) and marks nothing: you are then asked whether it was imported. Orders that came from QuickBooks do not appear here.”.
- A **“Warnings (they do not stop the export)”** box with a dotted border. In the screenshot: “The term «NET30» has no name in QuickBooks (Settings → Operations → QuickBooks): the new supplier goes out without a term.”.
- The search box, the **“All in view (17)”** checkbox and **“Mark all”**; the **“Include new suppliers and products”** checkbox (on) with its explanation (“5 suppliers and 10 products have not been sent to QuickBooks yet…”).
- The table **Select / Date / Number / Supplier / Total / New in QuickBooks / File**: chips “New supplier” and “2 new products” (or “New product”) with the **“see data”** link; an order with nothing new shows “—”. The “File” column shows “—” because none has been exported.
- Below: **Close**, **“Mark 17 as in QuickBooks”** and **“Export 17”**.

![The same window in light theme, over the Purchases list, showing only the first six rows](img/l246-qb-pendientes-light.png)

> **To review.** In both screenshots of this window, the **“Export 17”** button appears gray, as if off, although 17 orders are chosen and the walkthrough presses it without problem. The class of that button (`btn money`) is the same as the sales export button and the “Yes, they are in” one, which does appear in orange. It may be a frame taken in the middle of the color transition, but it **was not checked**. The same happens with **“Pass to QuickBooks…”** in the record (section 6).

**Export and answer.** “Export N” downloads the file `teikem-quickbooks-compras-YYYYMMDD-HHMM.iif` and the window changes to the question:

![Did you import them in QuickBooks? (3), light theme: file teikem-quickbooks-compras-20261125-1743.iif, 3 orders for $63.50, with 1 new suppliers and 2 new products, the term warning, the list PO-00016, PO-00017 and PO-00018 with checkboxes and the buttons Download again, Not yet, It did not go through (3) and Yes, they are in (3)](img/l246-quickbooks-ya-importaste.png)

- **Title:** “Did you import them in QuickBooks? (3)”. Below, the file name, “3 orders for $63.50” and “with 1 new suppliers and 2 new products” (or “without new suppliers or products”).
- The warnings, the help “Import the file in QuickBooks (File → Utilities → Import → IIF Files) and answer. Only checked orders count; unchecked ones do not change.”, the “All (3)” checkbox and the list of the file's orders with checkbox, number, supplier and total.
- The buttons: **“Download again”**, **“Not yet”** (closes without changing anything), **“It did not go through (3)”** (in red with border: they go back to “To pass”) and **“Yes, they are in (3)”** (orange, with a check mark: they become “In QuickBooks”).

![The same question in dark theme](img/l246-qb-pregunta-dark.png)

## 6. The purchase order record

**How it is used.** Purchases → click on an order. Under the title, the origin and status strip:

![Record of an “Excel / file” order marked “In QuickBooks”, light theme: “Marked on 11/25/2026 5:43 p. m. by Administrador Advance”, “Remove the mark” button, the notice that editing or cancelling it changes nothing in QuickBooks, and the notes with the import mark](img/l246-orden-ficha.png)

- **Origin and state:** chips “Excel / file” and “In QuickBooks”, “Marked on {date} by {name}” and **“Remove the mark”**.
- **Notice:** “This order already went to QuickBooks: editing or cancelling it here changes nothing there. Close or correct it in QuickBooks.” (it appears on “In QuickBooks” and on “Exported, to confirm”).
- **Notes:** an imported order carries “Imported with the template «Compras semanales …» L246-2998242-2.” followed by the import mark in square brackets (`[IMP:…]`).

![The same record in light theme, lower screenshot](img/l246-ficha-light.png)

An order **“To pass”** shows its buttons:

![Record of a “Teikem” and “To pass” order, light theme, with the buttons “Pass to QuickBooks…” and “Mark as in QuickBooks”, and the notice “Order PO-00018 goes back to «to pass».” after pressing “It did not go through”](img/l246-ficha-por-pasar.png)

- Record states and buttons: **To pass** → “Pass to QuickBooks…” and “Mark as in QuickBooks”; **Exported, to confirm** → “Pass to QuickBooks…”, “Yes, it is in” and “It did not go through” (with “Exported on {date} by {name}; still to confirm it was imported”); **In QuickBooks** → “Remove the mark”; **Came from QuickBooks** and **Not passed** → no buttons.
- “Pass to QuickBooks…” opens the same window of section 5 with **only that order**.

## 7. What was measured and what was not

- **Measured in the walkthrough (with the test API without email):** no horizontal page scroll in the template, the list and (on the phone) the list, the importer and the QuickBooks window; template and list rows of 64 px or less; chips without wrapping (seen in the screenshots); the window texts exist.
- **Seen in the screenshots:** light and dark theme of the list and of the question “Did you import them…?” (the rest of the screenshots are only in light theme); the chips read well in both themes.
- **There are no screenshots** in English or on the phone inside the manual.
- **Pending from the screenshots** (see the “To review” and “Pending text” notes above): the shipment texts of the template editor, and the “Export” / “Pass to QuickBooks…” button that appears gray.
- **The IIF file was not tested** against a real QuickBooks.
