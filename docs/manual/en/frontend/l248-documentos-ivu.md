# Documents with validity, IVU exemption and expiry notices (screens, Batch 248)

For staff. The rules and the exact error messages are in the batch's functional chapter; here you see where each thing is.

## Client record › Client documents
Each document shows type, number, dates (from → to), days left and the state: Valid, Expiring, Expired, Renewed, Missing «until» or No validity. The “Backs exemption” mark appears on the document that supports an IVU exemption. Actions per row: open the file, edit (number, dates and note) and remove. A document that backs a valid exemption cannot be removed (the server's message appears in the dialog) and changing its number or dates requires the taxes permission.

When uploading, “Until” is required if the type carries a validity. If the type is “a tax one” and the person has the taxes permission and the module is on, the program asks “Apply the IVU exemption?” and opens the exemption capture with that document.

![Client documents](img/l248-documentos-escritorio-en-dark.png)

## Client record › Taxes
The client's exemptions with the document that backs them. “New exemption” uploads the certificate and creates the exemption in a single step (scope: the whole tax or only the ticked components, for example the municipal one). “Renew” does the same starting from the previous scope. An old exemption without a document remains valid and appears with “Document missing”.

![Client taxes](img/l248-cliente-impuestos-escritorio-en-dark.png)
![Single capture](img/l248-captura-escritorio-en-dark.png)

## Lists › Expiring documents
Documents that expire within the window (by default, the company's first notice), expired ones and ones without “until”; without the renewed ones. Free search box, days filter and switches. The client's name leads to its record.

![Expiring documents](img/l248-por-vencer-escritorio-en-dark.png)

## Accounting › Taxes
- **Exemptions**: document column, “Document missing” chip and “Link document” action. “New exemption” is the single capture.
- **Seasonal exemption**: periods with status (Scheduled, In effect, Ended, Deactivated). A scheduled period is edited in full; one in effect only allows changing the end date or deactivating it.

![Seasonal exemption](img/l248-temporada-escritorio-en-dark.png)
![New period](img/l248-periodo-escritorio-en-dark.png)

## Settings › Operations › Expiry notices
Thresholds in days (by default 30, 15 and 5), “Notify daily after expiry” and “Notify the client”. Who each notice reaches is adjusted in System → Notification rules.

![Expiry notices](img/l248-ajustes-escritorio-en-dark.png)

## Value catalogs › Client document types
“Has a validity period” and “Is a tax document” switches on each type.

## Client record › Client notices
“Expiring documents” only goes out by email (inbox and SMS off) and follows the company; the client can turn it off.

## When selling
A notice that does not block, in the Client step of the guided order, in the summary and in the order: “This client's IVU exemption certificate expires on … (in N days): IVU will be charged afterwards.” or “expired on …: IVU will be charged.”. The text is built on the web in the interface language.

![Notice when selling](img/l248-aviso-pedido-escritorio-en-dark.png)

All screens were checked in light and dark, in Spanish and English, at 1440 px and at 390 px, without horizontal scroll.
