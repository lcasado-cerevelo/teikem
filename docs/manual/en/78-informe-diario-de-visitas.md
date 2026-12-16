# 78 — Daily visit report (sales rep app, server and the supervisor's review on the web)

<!-- kemi:staff -->

Requirements 1, 12 and 14 of the sales and routes plan (2026-12-15). It is the **“SUMMARY TEMPLATE – DAILY SALES REPORT”** the sales reps used to fill in by hand in Excel (the visit report and the template are the same report). The sales rep **taps, does not type**: what the system already knows (visits, times, duration, orders, payment term, town, purchase frequency) is filled in by itself; for each visit they answer a few tap questions and at the end they **submit** the day, which notifies the supervisor. The supervisor reviews it in **Sales analysis › Visit reports**.

The sales rep route (workdays, visits, duration) is in chapter [68](68-ruta-del-vendedor.md) and sales orders in [18](18-ordenes-de-venta.md). The phone form is in section 7 (mobile app: Home › Visit report or Visit route › Daily report).

## 1. What it is and who it is for

- **The sales rep** (mobile app): for each visit of the day they tap what they did, who they spoke with, why there was no order, the stock the pharmacy has and the competitor brands; it saves by itself (draft) and at the end of the day they **submit**.
- **The sales supervisor, the office and the administrator** (web): see the list of reports by date, sales rep and status (with the pending visits), open the full report, download it as PDF or Excel and, if needed, **reopen** it with a reason.
- **Support**: section 9 has each message with its HTTP code and what to do.

## 2. Permissions and module

| What | Permission | Module |
|---|---|---|
| Fill in, save, delete records and submit one's own report (app) | `sales.fieldtrack` | `SALES_ORDERS` |
| See the list, the detail and the PDF of the reports; reopen | `sales.visitreport.review` (“Review visit reports”) | `SALES_ORDERS` |
| Set up the inventory categories and the competitor brands | `sales.analysis.manage` | `SALES_ORDERS` |

- `sales.visitreport.review` is **new**: the **Sales supervisor**, **Sales office** and **Administrator** templates carry it, and it was given to the already cloned roles with those names or with `sales.analysis.manage`. The **Sales** role (the sales rep) does not carry it. There are 176 permissions in total.
- The tab lives in **Sales analysis**, which needs `sales.analysis.view` or `sales.analysis.manage` to enter; without `sales.visitreport.review` the tab does not show.
- Each sales rep only sees and touches **their own**: another rep's visit or another company's gives **404**.

## 3. What fills in by itself

| Data | Where it comes from |
|---|---|
| Date, sales rep and route | The company day, the session and the route of the rep's sales representative |
| Visits, arrival and departure time, duration | The visit route (with or without GPS); the duration is **Measured**, **Estimated** or **Adjusted by hand** (chapter 68) |
| Town | The city of the client's address (physical, mailing or the first active one) |
| Orders of the day | The sales orders the rep requested that day and those linked to their visits (no drafts or cancelled), with products, quantities, payment method and term and medium |
| Purchase frequency | The client's over 3, 6 or 12 months (chapter 68) |
| Initial values | What was said at **the last visit** to that client (who they spoke with, inventory and competition), and “Took an order” if the visit has a linked order |

## 4. The questions of each visit

| Question | How it is answered | Codes |
|---|---|---|
| What was done? | Several | `ORDER` Took an order, `OFFER` Presented the offer, `FOLLOWUP` Follow-up, `COLLECTION` Collected a check/payment, `INFO_SENT` Sent information, `PHONE_CLOSE` Phone close, `PROPOSAL_SENT` Proposal sent |
| Who did I speak with? | One, plus the name (optional, with the client's contacts to pick from) | `BUYER` Buyer, `PHARMACY_COUNTER` Pharmacy counter, `FLOOR` Store floor, `OWNER` Owner, `MANAGER` Manager, `NOBODY` Nobody available |
| If there was no order, why? | One (only without an order) | `HAS_STOCK` Has stock, `NO_SPACE` No shelf space, `OTHER_SUPPLIER` Buys from another supplier, `INVENTORY_CLOSE` Inventory close, `NO_AUTHORIZED` Nobody authorized, `EVALUATING` Evaluating the offer, `COME_BACK` Come back another day |
| Follow-up date | Calendar (from the visit day up to one year later) | — |
| Pharmacy stock | One row per category with its quantity (0 to 99999) | Meters `M`, Test strips `T`, Lancets `L`, Lancing devices `LD` and those the company sets up |
| Competition | Brands to tap in two groups, pharmacy counter and floor, plus a typed “Other” | QC, Leader, Cardinal Health, Good Neighbor, Lucky, McPrice, Qyusi, U and those the company sets up |
| Payment collected | Only the amount, if they checked “Collected a check/payment” | — |
| Short note | Optional, up to 1000 characters | — |

- Each visit **saves by itself as a draft**: it can be saved half done.
- A visit is **pending completion** while it has no form or is missing what was done, who they spoke with or, without an order, why. If the visit has a linked order, “Took an order” is checked by itself and the reason is not asked.
- **Creating** a manual visit record is “Record visit” (no GPS, chapter 68); **fixing** its times, “Fix times”; **deleting** a record leaves the visit and its form inactive (they are never deleted from the database). A visit with a linked order is not deleted.

## 5. Submitting the day and reopening

- The sales rep **submits** the day when no pending visits are left (also a day with only phone orders). They can type the route or towns covered and the **actions for tomorrow**.
- When submitted, the report goes from **Draft** to **Submitted** and a bell notice reaches those with `sales.visitreport.review` (except the rep): “Ana Pérez submitted the visit report for 12/15/2026…”. The “Sales: visit report submitted” rule is created by itself with the bell only; the administrator can add email in System → Notification rules.
- Submitted is **read only** for the sales rep: they cannot change forms, delete records or fix the times of that day (409). New visits of that day are still recorded and show as pending in the report.
- The supervisor **reopens** it with a reason: it goes back to Draft (the reason stays in the history and in the report) and the rep gets the notice “Your visit report for … was reopened”.

| From | To | Who | Effect |
|---|---|---|---|
| (new) | Draft | The sales rep, when saving the first visit or the route | The day's report is created |
| Draft | Submitted | The sales rep (`sales.fieldtrack`) | Notice to the reviewers; read only for the rep |
| Submitted | Draft | Supervisor (`sales.visitreport.review`), with a reason | Notice to the rep; they can fix it and submit again |

## 6. On the web: “Visit reports”

![The list of visit reports with the status, the visits and the pending ones](../frontend/img/vrd-lista-en-claro.png)

- **Filters**: period (the last 7 days by default; up to 93), sales rep and status (Draft / Submitted); the **search box** filters by rep, route or date.
- **Tiles**: reports, submitted, drafts, visits and pending visits.
- **Table** (sortable; exports CSV, PDF and Excel with the table menu): date, sales rep, route, status (with “Reopened” if it was ever reopened), submitted on, visits, complete, pending, orders, total and follow-ups. A day with visits nobody filled in shows as Draft.
- Opening a report shows the **detail** with the three sections of the template:

![A day's report: summary, orders of the day, visits and follow-up and the narrative text](../frontend/img/vrd-detalle-en-claro.png)

| Section | What it brings |
|---|---|
| 1. Day summary | Visits (with and without an order), orders (and those without a visit), sales, collections (count and amount), phone closes, proposals sent, time at clients and average per visit, follow-ups; sales by payment term, **barriers** (how many times each no-order reason) and **follow-up opportunities** (client and date) |
| 2. Orders of the day | Client (with “Phone call” or another medium if not linked to a visit), town, product / offer, quantity, payment, number and total |
| 3. Visits and follow-up | #, client and town, time with the duration and its source, purchase frequency (3/6/12 months window), inventory (“M4, T25”), order or reason, contact, short note (with the actions, the competition and the follow-up) and whether the form is complete |
| Narrative summary | The day's text built with a template (no artificial intelligence), in the screen language, like the reports that used to be emailed |

- Buttons: **Download PDF** (the report in landscape letter), **Export to Excel** (Summary, Orders of the day and Visits and follow-up sheets, with the narrative text), **Reopen** (only if submitted) and **Close**.

## 7. On the phone: “Daily report”

It opens from **Home › Visit report** or **Visit route › Daily report** (permission `sales.fieldtrack`, Sales orders module). Everything is tapped; what the system already knows comes filled in.

![The daily report on the phone: the day with its calendar, the counts and the visits with “Complete” or “Pending”](../frontend/img/vrd-movil-dia-en-claro.png)

- **Report day**: today by default; the calendar icon (or tapping the field) picks another day, up to 93 days back. Below, the status (**Draft** / **Submitted**) and the route.
- **Counts**: visits, pending, orders and sales; below complete, collections, phone closes, proposals, follow-ups and towns.
- **Visits of the day**: each row with number, client, town, arrival–departure and duration, the linked order and the **Complete** or **Pending** badge with what is missing (“Missing: who I talked to”). Tapping it opens its form. A day without visits says “No visits on this day”.
- **Add visit** (today only): the same “Record visit (no GPS)” of Visit route (chapter 68): any client of the company is searched by number, name or phone, the rep says when they arrived and whether they already left, and its form opens.
- **Orders of the day**: number, client, payment term and total (“No visit” if it was taken by phone or another medium).
- **End of day**: the route or towns covered and the actions for tomorrow (optional; saved when leaving the field and sent with the report when submitting).
- **View PDF** / **Share PDF**: the same report PDF the supervisor sees, in the app language (needs a signal).
- **Submit daily report**: if there are pending visits, the “Visits still to complete” sheet says which ones and what they miss, and **Go to the first one** opens that visit; otherwise it asks for confirmation and submits. If the server finds a new pending one (for example, a visit that came in through the GPS suggestion), its message shows in the same sheet.

![Submitting with pending visits: the sheet says which ones and lets you go to the first one](../frontend/img/vrd-movil-pendientes-en-claro.png)

### The form of a visit

![The form: client, times, duration, purchase frequency and the tap questions](../frontend/img/vrd-movil-visita-en-claro.png)

| Part | How it is used |
|---|---|
| Header | Client, number, town, date, arrival, departure and duration with its source; **Fix times** opens the Visit route sheet (date with calendar and times with clock; the duration becomes “Adjusted by hand”) |
| Purchase frequency | **3 / 6 / 12 months** chips: “Buys every N days · last one N days ago”, “Not enough data” or “Has not bought yet”; below, the linked order (number and total) |
| What was done? | Chips, several (the chosen ones carry a check mark) |
| Who did I talk to? | Chips, one; the name is optional and the client's contacts show as chips to pick it |
| If there was no order, why? | Chips, one; only if the visit has no order and “Took an order” is not marked |
| Follow-up date | Only with “Follow-up”: calendar as an icon (tapping the empty field opens it), from the day of the visit |
| Inventory | One row per category with **−** / **+** and the quantity (it can also be typed); empty = not answered |
| Competition | Two groups, **At the pharmacy counter** and **On the floor**, with the catalog brands; **+ Other** opens a short field and the typed brand stays as a chip with ✕ to remove it |
| Amount collected | Only with “Collected check/payment”; optional |
| Short note | Optional, up to 1000 characters |
| Delete visit | Asks for confirmation; a visit with an order is not deleted (the server message shows) |

- The first time (no saved form) who they talked to, the inventory and the competition come **as last time** from the previous visit to that client, plus “Took an order” if it has an order: only what is different is changed.
- **It saves by itself** as a draft 0.8 seconds after the last tap and when leaving the screen; it can be left half done. At the top, the indicator says **Saves by itself as you tap**, **Saving…**, **Saved**, **Offline: it will be saved when the signal returns** or **Not saved: check the red message**.
- A server error (400) shows **under its question** with the exact message of section 9.
- At the end, **Visit complete** or **Missing: …** with what is missing.

![The questions answered with taps](../frontend/img/vrd-movil-contestada-1-en-claro.png)

![The inventory with − / + and the competition at the counter and on the floor](../frontend/img/vrd-movil-contestada-2-en-claro.png)

![A server 400 under the follow-up date](../frontend/img/vrd-movil-error-campo-en-claro.png)

### Submitted and offline

- A **Submitted** day is read-only: at the top the “Report submitted” notice with the time and no “Submit”; in each visit the lock “Report submitted: read-only” and the chips turned off. New visits of that day are still recorded and show as pending.
- **Offline** there is no queue for the report: what was marked stays on the screen and is saved by itself when the signal returns (if the send failed, it retries every 10 seconds). If the rep tries to leave before that, the app warns “The last things you marked in this visit are not saved yet. If you leave now, they are lost.” with **Stay** / **Leave without saving**. Opening the report, adding visits, submitting and the PDF need a signal.

![The submitted report: read-only, with the PDF](../frontend/img/vrd-movil-sometido-en-claro.png)

![Offline: the indicator says so and what was marked is saved when the signal returns](../frontend/img/vrd-movil-sin-conexion-en-claro.png)

## 8. The API

| Action | Route | Permission |
|---|---|---|
| Catalog of what is tapped | `GET /api/v1/sales-field/visit-report/catalog` | `sales.fieldtrack` |
| Own day report | `GET /api/v1/sales-field/visit-report?date=&months=` | `sales.fieldtrack` |
| Save route and actions for tomorrow | `PUT /api/v1/sales-field/visit-report/day` | `sales.fieldtrack` |
| Submit | `POST /api/v1/sales-field/visit-report/submit` | `sales.fieldtrack` |
| Own PDF | `GET /api/v1/sales-field/visit-report/pdf?date=` | `sales.fieldtrack` |
| A visit's form (with initial values) | `GET /api/v1/sales-field/visit-report/visits/{visitId}` | `sales.fieldtrack` |
| Save the form (replaces everything) | `PUT /api/v1/sales-field/visit-report/visits/{visitId}` | `sales.fieldtrack` |
| Delete a visit record | `DELETE /api/v1/sales-field/visit-report/visits/{visitId}` | `sales.fieldtrack` |
| Last visit to a client | `GET /api/v1/sales-field/visit-report/clients/{clientId}/last` | `sales.fieldtrack` |
| Supervisor list | `GET /api/v1/sales-analysis/visit-reports?from=&to=&userId=&status=` | `sales.visitreport.review` |
| Report of a rep and day | `GET /api/v1/sales-analysis/visit-reports/day?userId=&date=&months=` | `sales.visitreport.review` |
| Supervisor PDF | `GET /api/v1/sales-analysis/visit-reports/pdf?userId=&date=` | `sales.visitreport.review` |
| Reopen | `POST /api/v1/sales-analysis/visit-reports/reopen` | `sales.visitreport.review` |
| Catalogs with the inactive ones | `GET /api/v1/sales-analysis/visit-report-catalog` | `sales.visitreport.review` or `sales.analysis.manage` |
| Create or change inventory categories | `POST`/`PATCH /api/v1/sales-analysis/visit-report-catalog/inventory-categories` | `sales.analysis.manage` |
| Create or change competitor brands | `POST`/`PATCH /api/v1/sales-analysis/visit-report-catalog/competitor-brands` | `sales.analysis.manage` |

## 9. Messages and what to do

| Message | HTTP | What to do |
|---|---|---|
| “There are visits left to complete (n): clients.” | 400 | Complete those visits (what was done, who they spoke with and, without an order, why) and submit again |
| “This day has no visits or orders: there is nothing to submit.” | 400 | That day does not need to be submitted |
| “You cannot submit a day that has not come yet.” | 400 | Check the date |
| “The report for this day is already submitted.” | 409 | It is already sent; if it must change, ask to reopen it |
| “The report for this day was already submitted: ask your supervisor to reopen it to change it.” | 409 | Ask the supervisor to reopen it |
| “The no-order reason only applies when there was no order.” | 400 | Remove the reason (the visit has an order) |
| “The collected amount only applies if you checked "Collected a check/payment".” | 400 | Check “Collected a check/payment” or remove the amount |
| “The collected amount must be greater than or equal to 0 and less than 1,000,000.” | 400 | Fix the amount |
| “The follow-up date cannot be before the day of the visit.” | 400 | Pick a date from the visit day on |
| “The follow-up date can be at most one year after the visit.” | 400 | Pick a closer date |
| “The inventory quantity must be a whole number between 0 and 99999.” | 400 | Fix the quantity |
| “Each inventory category goes only once.” | 400 | Put the quantities in a single row |
| “The inventory category does not exist or is inactive.” | 400 | Refresh the catalog in the app |
| “The competitor brand does not exist or is inactive.” | 400 | Refresh the catalog or type it in “Other” |
| “Enter the competitor brand: from the list or typed in "Other".” | 400 | Pick a brand or type it |
| “The visit has linked orders: it cannot be deleted.” | 409 | It is not deleted: the visit has a sale |
| “Enter the reason to reopen the report.” | 400 | Type the reason |
| “Only a submitted report can be reopened.” | 409 | The report is already a draft |
| “The period is not valid: "From" must be before or equal to "To" and span at most 93 days.” | 400 | Shorten the period |
| “Visit report not found.” | 404 | That rep has no saved report that day |

## 10. Frequent cases

- **The sales rep cannot submit**: they have pending visits; the message says which ones. A visit recorded by mistake is deleted (if it has no order).
- **The visit has an order but the reason shows**: the order was taken after filling in the form; the reason does not count as a barrier when there is an order.
- **I want to add “Gloves” to the inventory**: setup through the catalogs API (section 8) with `sales.analysis.manage`; the app shows it when the catalog is opened again.
- **The rep leaves a visit without a signal**: the app warns that the last things marked were not saved; if they stay on the screen, it saves by itself when the signal returns.
- **“Add visit” does not show**: visits are only added on today's date; for another day record it today and fix the date with “Fix times”.
- **The supervisor does not see the tab**: they are missing “Review visit reports” (`sales.visitreport.review`).
- **The email notice did not arrive**: the rule is born with the bell only; add email in System → Notification rules.

## 11. Technical notes

- New tables (section “2026-12-15 — Informe diario de visitas” of `logistica-db-update.sql`): `SalesDailyVisitReport` (one per rep, day and company; status `SalesDailyVisitReportStatus` DRAFT/SUBMITTED with StatusService and history), `SalesVisitReport` (1:1 with the active visit) and its lists `SalesVisitReportAction`, `SalesVisitReportInventory` and `SalesVisitReportCompetitor`, and the per-company catalogs `VisitInventoryCategory` and `CompetitorBrand`. EntityType `SALES_VISIT_REPORT` (audit log).
- The PDFs are drawn with SkiaSharp and the embedded font of the sales order PDF.
- Tests: `SalesVisitReportRulesTests`, `SalesVisitReportSqlTests` (real SQL Server), `SalesVisitReportControllerSecurityTests`, `VisitReportsTab.test.tsx`, `visitReportsRules.test.ts` and the `e2e/ventas-informe-visitas.spec.ts` walkthrough. Mobile app: pure rules in `app-movil/src/fieldroute/visitReportTypes.ts` (`npm run test:visitreport`) and the visual check `app-movil/scripts/visual-visit-report.cjs` (simulated API, es/en, light/dark, 360 px).
