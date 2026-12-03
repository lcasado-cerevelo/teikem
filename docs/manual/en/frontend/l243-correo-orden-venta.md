# L243 — Email with the complete sales order when it is requested (staff web)

Batch 243 (2026-11-25). Three screens change: **System → Notification rules** (“From the event” recipient, block variable and **Preview**), the **client record** (“Receives email notices” checkbox) and **Settings → Operations → Sales** (a help line). Backend and rules: [14 — Notices §3.1 bis](../14-avisos.md#31-bis-the-email-with-the-complete-sales-order-batch-243-2026-11-25), [02 §1.5](../02-clientes-y-contratos.md#15-contact-persons) and [18 §29](../18-ordenes-de-venta.md#29-email-with-the-order-when-it-is-requested-batch-243). Decisions: `docs/lote243-decisiones.md`.

Screenshots of the walkthrough `web-app/e2e/lote243-correo-orden-venta.spec.ts`, with the test API **without email** (that is why the Log shows the “Bell” channel; the real email with Mailpit remains to be verified, see the batch decisions). They are in `img/l243-*.png`.

## 1. Notification rules: “Preview”

**Who can.** Permission **`notifications.manage`** (System module). To see the email with the data of **a real order** you also need `sales.view` and the **Sales orders** module on; without them the server answers with the error (for example “Missing permission 'sales.view'.”, HTTP 403).

**How it is used.**
1. System → **Notification rules** → open or create the rule of the event “Sales order requested”. The new rule already carries the **“Order's sales rep”** recipient and the email text with the variable `{orderDetail}` (marked “block · only in the email text”).
2. In recipients, the type **“From the event”** offers “Order's sales rep” and “Order's customer”.
3. In the EMAIL channel, press **“Preview”**. The **“Email preview”** window opens with three controls: **Language** (Spanish or English), **For whom** (Staff or Customer) and **Order number** (optional; without it an example is used). Press **“Refresh”** to build it again.
4. The window says whether it used the example (“With example data.”) or the order (“With the data of order OV-00006.”), shows **Subject** and **Attachments**, and below the email as it will arrive, in a separate frame with a light background (also with the dark theme). **“Close”** closes it. It sends nothing and writes nothing to the Log.

![Email preview, staff version: subject, attachments and the order with its table and the “Open the order in Teikem” button](img/l243-vista-previa-correo.png)

In the **staff** version the notes are seen (in the screenshot, the note `<b>prueba</b>` appears as text, not as formatting) and the blue **“Open the order in Teikem”** button.

![Email preview, copy to the client: the same order without notes or button](img/l243-vista-previa-cliente.png)

The **copy to the client** is the same order without the notes, without the button and without internal marks.

![Preview in English with the dark theme: the window follows the theme and the email keeps its light background](img/l243-vista-previa-oscuro-en.png)

In **English** the email's labels change (“Sales order”, “Order date”, “Sales rep”, “Customer”, “Delivery”, “Amount”, “Total”); the order's data (warehouse name, product) appear as saved. The dark theme changes the window, not the email.

![Preview on a phone screen: the controls in one column and the email below](img/l243-vista-previa-movil.png)

On the **phone** the controls stack in one column and the window fits the screen width; the email scrolls down inside the window.

**Messages you may see here** (each one explained in the [FAQ](../faq.md)):

| Situation | Exact message | HTTP |
|---|---|---|
| Block variable in the subject | `The variable {orderDetail} is a block and can only go in the text, not in the subject.` | 400 |
| Order number that does not exist | `Sales order 'OV-X' not found.` | 404 |
| Cancelled or draft order | `Sales order OV-00012 was cancelled before the notice was sent.` / `Sales order OV-00012 is still a draft.` | 400 |
| Without `sales.view` | `Missing permission 'sales.view'.` | 403 |
| Module off | `The 'SALES_ORDERS' module is not enabled for this company.` | 403 |
| The event's recipient does not exist | `This event does not have the recipient 'X'.` | 400 |

## 2. Notice log

Notification rules → **Log** tab. Each email, bell or SMS stays with its rule, event, channel, recipient, status and detail. What could not be sent appears as `SKIPPED` with the reason in “Detail” (for example `The client has no main email and no contacts marked with email.`).

![Notice log: three “Sales order requested” sends through the bell, status “Sent”](img/l243-registro.png)

## 3. Client record: “Receives email notices”

**Who can.** `clients.update` to tick the checkbox; `contacts.manage` (besides `clients.update`) to add or change the person's email.

**How it is used.** Lists → Clients → record → **Contact people** → Add or Edit. The checkbox **“Receives email notices”** appeared (off by default) with its help: “It receives by email the notices sent to the client (for example, a copy of the sales order when it is requested). It needs an email.” In the list of people, the ticked ones carry the **“Email notices”** chip.

If someone without an email is ticked, the form warns **“Marked for notices but has no email: add an email address.”** and the chip in the list appears in a warning tone. It can be saved anyway; that person receives nothing until they have an email.

![Edit contact: the “Receives email notices” checkbox on and the warning for having no email](img/l243-contacto-avisos.png)

## 4. Settings → Operations → Sales

Under the shipping charge, whoever has `notifications.manage` sees a help line: “The email with the order when it is requested is turned on in System → Notification rules (event “Sales order requested”).” with the link **“Open Notification rules”**. There is no new switch: the email is turned on in the rule.

![Settings → Operations → Sales with the help line and the link to Notification rules](img/l243-ajustes-ventas-ayuda.png)

## 5. Frequently asked questions of these screens

- **The “Preview” button tells me “Missing permission 'sales.view'.”** It only happens when entering an order number. Without a number an example is used and that permission is not needed.
- **The preview in English leaves the warehouse name in Spanish.** It is the name as saved; only the email's labels change language.
- **I do not see the help line in Settings → Sales.** Only whoever has `notifications.manage` sees it.
- **I ticked “Receives email notices” and the client received nothing.** Check that the person is active and has an email, and that the rule has the recipient “Order's customer” and the EMAIL channel on.
