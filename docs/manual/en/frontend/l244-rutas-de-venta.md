# L244 — Sales routes: “By route”, client record and order seller (staff web)

Batch 244 (2026-11-25). Four screens change: **Analytics → Sales analysis** (the **“By route”** tab becomes the default one and “Charts” measures against the quota per route), the **client record** (**“Sales”** panel), the **sales order** (**“Seller”** field, columns and filters) and **Setup → Routes** (people on the route, “Pass routes from representatives”). Rules, permissions and messages: [chapter 52](../52-rutas-de-venta.md). Each error message: [FAQ](../faq.md).

Screenshots of the `web-app/e2e` walkthrough (`lote244-*.spec.ts`) with the test API **without email**; they are in `img/l244-*.png`, taken against a clean database created only for the screenshots (the routes “E2E”, “P7D” and “aviso” are the ones the walkthroughs themselves create).

## 1. Sales analysis → “By route”

**Who can.** `sales.analysis.view` or `sales.analysis.manage`, Sales orders module.

**How it is used.** Analytics menu → Sales analysis. It opens on **“By route”**; **“By representative”** remains in the next tab (without `?tab=` it opens “By route”; with `?tab=rep`, “By representative”). At the top, **Month** and **Compare with** (by default the previous month) and **“Export to Excel”**.

![By route, Spanish, light theme, with the routes expanded: Chains and Metro with their people](img/l244-por-ruta-desplegado-es-light.png)

What is seen, from top to bottom:
- The notice **“For the analysis to add up:”** with links (“Assign sales routes”, “Routes”, …).
- Three cards: **Sales of October 2026**, **Change vs September 2026** and **Quota attainment** (in the screenshot, 67.8 % of a quota of $2,300.00), and the line “Quota is measured per sales route”.
- **Comparison by sales route**: one row per route with its **Primary** (the amber label “No primary” when there is none), September, October, Change $, Change %, Quota $ and Attainment. The triangle on the left expands the people of the route; **“Expand all” / “Collapse all”** does it all at once. “Chains” and “Metro” bring their people: the primary carries the “Primary” label and the sales that have no person appear under “No seller” **without a role label** (in “Metro”: the primary comes in on October 20, the earlier sales belong to nobody).
- **Totals and reconciliation**: Total of the routes + “No route or seller” + “Shipping and other charges” = Month total (in the screenshot $1,560.00 + $100.00 + $0.00 = $1,660.00).
- Further down: “Sales versus quota by sales route”.

![By route in English and dark theme, with the routes collapsed](img/l244-por-ruta-plegado-en-dark.png)

In **English** and **dark theme** they are the same screens (“By route”, “Sales route”, “No primary”, “Comparison by sales route”, “Totals and reconciliation”). Collapsed, each route takes **a single row** (the walkthrough requires it not to exceed 48 px) and there is no horizontal page scroll.

On the **phone (360 px)** the page has no horizontal scroll; the table scrolls inside its own box.

![By route on the phone, Spanish, light theme, with the routes expanded](img/l244-movil-por-ruta-es-light.png)

With quota per route, the people rows show no quota (the route has it), which is why they appear as “—”.

## 2. Charts

![Charts with the quotas' month selector and “Sales versus quota by sales route”](img/l244-graficos-es-light.png)

The **Charts** tab keeps its sheet to print (“Print presentation or save PDF”) and changes “Sales vs quota” to **“Sales versus quota by sales route”** when the setting says the quota is measured per route (per person, “Sales vs quota by sales rep”). The red bar is the sales; the vertical dark mark is the quota; a route without a quota has no mark (“Norte” in the screenshot).

## 3. Client record: “Sales” panel

**Who can.** See: `sales.analysis.view|manage`. Change the route and the preferred seller: `sales.analysis.manage`.

**How it is used.** Lists → Clients and contracts → the client → **Sales** section (it expands with a click). It shows **Sales route** (with “Own route” or “Inherited from representative {rep}”), **Primary**, **Supports**, **Preferred seller**, **Proposed seller** (with “client's preferred”, “route primary” or “route support”) and **Representative**. Below, the two selectors and **Save**.

![Client record, Spanish, dark theme: Sales panel expanded with own route, primary, supports, preferred and proposed](img/l244-ficha-es-dark.png)

- **Sales route** (“This is the client's sales route, not the delivery one. Without its own route it uses its representative's.”) and **Preferred seller** (“Must be an active person on the client's route; it is the seller proposed on its orders.”).
- Without a route, the preferred seller cannot be assigned: “The client needs a route before a preferred seller can be assigned.”. With a person who is not on the route: “The preferred seller must be an active person on the client's route.”.
- If the preferred seller is no longer on the route, the panel is not blocked: it shows the label **“The preferred seller no longer belongs to the client's route.”** and the help “Nothing is blocked: pick another seller or leave it as it is.”. This is how it looks when the preferred person is no longer on the route (their assignment was voided):

![Record with the notice of a preferred seller outside the route, Spanish, light theme](img/l244-ficha-aviso-es-light.png)

![The same record in English and dark theme](img/l244-ficha-aviso-en-dark.png)

On the phone the panel stays in a single column:

![Sales panel on the phone, Spanish, light theme, with the notice](img/l244-movil-ficha-aviso-es-light.png)

![Sales panel on the phone, English, dark theme](img/l244-movil-ficha-aviso-en-dark.png)
- “Remove own route” and “Remove the preferred seller” undo each field. When saving: “The client's sales data was saved.”.

## 4. Sales order: “Seller” field, columns and filters

**Who can.** The “Seller” field appears to whoever creates or edits the draft (`sales.create`). The **Sales route** and **Seller** filters appear to whoever has `sales.analysis.view|manage`.

**How it is used.** Sales → Sales orders → open a draft. The **Seller** field lists the people of the client's route (primary and supports) and the preferred one, marks the proposed one with **“Proposed”** and shows the route below (“Sales route: …. Who sells this order; it is saved when requested. By default, the one the client's route proposes.”). When **requesting**, the order saves route and seller.

![Draft order, in English and light theme: Seller field with “Carlos Rivera · Proposed (route support)” and the route below](img/l244-orden-en-light.png)

- The list has two new columns, **Sales route** and **Seller**; on a draft they show “—” because the copy is taken when requesting. Orders from before the batch do not have it either.
- In the screenshot, the option says “(route support)” although that person is also the client's **preferred** one (that is how the record proposes it). The label says where the option comes from on the route, not why it is proposed: it is noted in the batch decisions.
- Without options: “There are no sellers to choose from.”; without a route: “The client has no sales route”.
- A person who is neither the preferred seller nor on the route is rejected with “The seller must be the client's preferred seller or a current person on its route.” (400). On an order already requested the seller cannot be changed (“Only a draft order can be edited.”, 422).
- The walkthrough checks that the field fits inside the window and that the list row does not exceed 64 px.

## 5. Setup → Routes, people and “Pass routes from representatives”

**Who can.** See: `sales.analysis.view|manage`. Add, close, void and pass routes: `sales.analysis.manage`.

**How it is used.**
- Setup → **Routes**: the list brings **Primary** (“No primary” / “Inactive primary”), **Supports**, **Clients** and **Current quota**. The **“People”** button of each row opens **“People on {route}”** (add a person with the Primary or Support role and “From”; **Close** with “Closing date”; **Void**; “Show history” and “Show voided”).
- The **“Pass routes from representatives”** button opens “Create the routes from the representatives”: **“Simulate”** shows the counts without saving and **“Apply”** asks for confirmation.
- Setup → **Clients without a representative** carries at the top the **“Clients without a sales route”** panel to assign a route in bulk.
- Setup → **Representatives**: the user is required, there is a “Representatives without a user” filter and a “No user” label on the rows.
- Setup → **Settings**: **“Quota is measured per”**. Setup → **Quotas**: “Quotas by sales route” / “Quotas by person”.

![Setup → Routes, Spanish, light theme: primary, supports, clients, current quota, “No primary” in amber](img/l244-rutas-es-light.png)

![Setup → Routes in English and dark theme (“Primary”, “No primary”, “Pass routes from representatives”)](img/l244-rutas-en-dark.png)

![“People on {route}”: current primary, form to add a person and “Show history”](img/l244-personas-es-light.png)

![“Create the routes from the representatives” after “Simulate”: “Clients with their own route: 1”; nothing was saved](img/l244-desde-representantes-es-light.png)

![“Clients without a sales route” panel with a client chosen and the route picked to assign in bulk](img/l244-clientes-sin-ruta-es-light.png)

![“New representative”: the user is required (“The user is required.”)](img/l244-representante-es-light.png)

![Quotas by sales route, Spanish, dark theme](img/l244-cuotas-es-dark.png)

![Needs your attention: sales route without a primary](img/l244-atencion-es-light.png)

## 6. Messages seen here

| Situation | Exact message | HTTP |
|---|---|---|
| Preferred seller on a client without a route | `The client needs a route before a preferred seller can be assigned.` | 400 |
| Preferred seller who is not on the route | `The preferred seller must be an active person on the client's route.` | 400 |
| Order seller not allowed | `The seller must be the client's preferred seller or a current person on its route.` | 400 |
| Representative without a user | `Choose the sales rep's user: the seller is always a Teikem user.` | 400 |
| Primary being set as support | `The person is the primary of this route: close their assignment before making them support.` | 409 |
| Two people edit the route at the same time | `Another person changed the route's people at the same time: reload and try again.` | 409 |
| Deactivating a route with clients | `The route has assigned clients: move them to another route before deactivating it.` | 409 |
| Quota by a value that is neither ROUTE nor REP | `The quota is tracked by route (ROUTE) or by person (REP).` | 400 |

The full list, with its cause and what to do, is in the [FAQ](../faq.md) (section “Batch 244”) and in [chapter 52 §12](../52-rutas-de-venta.md#12-validations-and-messages).

## 7. How it was checked

Playwright walkthroughs with the test API without email and without Brevo, in light and dark theme and in Spanish and English. They check: route row ≤ 48 px, collapsible people without overflow, no horizontal page scroll, the “Seller” field inside the window and the order row ≤ 64 px. The screenshots are desktop ones, except those marked “phone” (360 px). Each one was looked at and it was measured that there is no horizontal page scroll.
