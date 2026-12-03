# L245 — Client chains: list and record, “Add by name”, filters and “By chain” (staff web)

Batch 245 (2026-11-25). Four screens change: **Lists → Chains** (new), **Lists → Clients & contracts** (“Chain” filter and label, “Chain” panel in the record), **Accounting → Sales / Sales orders** (“Chain” filter and column) and **Analytics → Sales analysis** (**“By chain”** tab). Rules, permissions and messages: [chapter 53](../53-cadenas.md). Each error message: [FAQ](../faq.md).

Screenshots of the walkthrough `web-app/e2e/lote245-cadenas.spec.ts` with the test API **without email**; they are in `img/l245-*.png`. The data is what the walkthrough itself creates: the chains “Walgreens P7B” and “CVS P7B”, their clients “WALGREENS P7B 101…104” and “CVS P7B CENTRO”, and a history of September and October 2026. The walkthrough is run in four combinations: desktop 1440 px in Spanish/light and in English/dark, and phone 390 px in Spanish/dark and in English/light; it checks that there is no horizontal page scroll, that the rows of the chains list are 56 px or less and that the record does not overflow.

## 1. Lists → Chains: list and record

**Who can.** See: `sales.chain`, `clients.read` or `sales.view` (to enter the menu: `sales.chain` or `clients.read`). Manage: `sales.chain`. Sales orders module.

**How it is used.** The **Lists → Chains** menu sits right under “Clients & contracts”. Choose a chain in the list: its record opens on the right.

![Chains, Spanish, light theme: the list on the left and the record of “Walgreens P7B” on the right](img/l245-lista-ficha-escritorio-es-light.png)

What is seen, from top to bottom:
- Title **“Chains”**, the sentence that reminds that “a chain is not a route and does not change the client's route” and, on the right, the **“+ New chain”** button (only with `sales.chain`).
- **List (left):** search box “Search chain…”, the **“Show inactive”** switch and the table with **Name** (sortable), **Clients**, **Notes** and **Active**. In the screenshot there are two chains, “CVS P7B” (1 client) and “Walgreens P7B” (2); the chosen one is highlighted. Each row is one line tall. Below, the pagination and **“Export”**.
- **Record (right),** in independent panels:
  - **Data:** header with the name, the “Active” label and the summary “2 active clients · 0 inactive · 2 in total”; the fields **Name** (with the help “Unique among active chains (ignores case, accents, periods and commas).”) and **Notes**; and the buttons **“Save”** (off while there are no changes) and **“Deactivate”**.
  - **Chain clients:** “Add clients” with the “Pick clients…” selector and the **“Add 0”** button (it turns on when clients are chosen); the search box “Search chain clients…”, **“Show inactive”** and **“Remove 0”**; and the table with checkbox, **Code**, **Client**, **Status** and **Representative** (in the screenshot, “—”). It has its own pagination and “Export”.
  - **Add by name** and **Sales:** collapsed when opened; they expand with the arrow.

Without `sales.chain` the record looks the same but without write buttons. With the Sales orders module off, the screen is not available.

## 2. “Add by name”: simulation with an excluded client

**Who can.** `sales.chain`, Sales orders module.

**How it is used.** Chain record → **Add by name** → type the text → **“Simulate”** → untick whoever you do not want → **“Apply to N clients”**.

![Add by name in English and dark theme: “Walgreens P7B” simulated, with 104 excluded](img/l245-simulacion-escritorio-en-dark.png)

The screenshot is in **English and dark theme** (in Spanish it is the same screen). It is the record scrolled to that panel. What is seen:
- The **“Name starts with”** field with “Walgreens P7B” and its help (“At least 3 letters; ignores case, accents, periods and commas.”).
- The **“Whole word”** switch on (green) and **“Also move those in another chain”** off, and the **“Simulate”** button.
- The summary: “4 matches · 1 to assign · 0 to move · 2 already in · 0 in another chain (skipped) · 1 excluded”.
- The table with **Include**, **Code**, **Client**, **Current chain** and **Action**:
  - “WALGREENS P7B 101” and “102” are already in “Walgreens P7B”: action **“Already in”**, with the checkbox gray and off (there is nothing to decide).
  - “WALGREENS P7B 103” has no chain (“No chain”): action **“Assign”**, with the checkbox ticked.
  - “WALGREENS P7B 104” has the checkbox **unticked** and its row changed to **“Excluded”** (red label), without simulating again.
- The **“Apply to 1 clients”** button (on): it applies only to client 103. In this screenshot it **was not applied**: the walkthrough only simulates, so it can be repeated.

If the text or a switch changes, the simulation is no longer valid and “Apply” turns off until simulated again. When pressing “Apply” it asks for confirmation (“N clients will be added to "{name}" (N of them move from another chain).”).

## 3. Clients & contracts: “Chain” filter and label

**Who can.** Whoever sees the client list; the filter and the labels only appear with the Sales orders module on.

**How it is used.** Above the client list is the **“Chain”** select (options: “All chains”, “No chain” and each active chain).

![Clients & contracts filtered by “Walgreens P7B”](img/l245-clientes-filtro-escritorio-es-light.png)

In the screenshot, the filter is on “Walgreens P7B” and the list shows the **2** clients of that chain. Each row carries, besides the status (“Active”, in green), an **orange label with the chain's name**. On the right the open record of “WALGREENS P7B 101” is seen, with the **“Chain”** panel (collapsed, with the chain “Walgreens P7B” as summary) between “Tax profile” and “Client documents”. When expanded, with `sales.chain` another chain is chosen or removed; the help text reminds that changing it does not change the sales route.

## 4. Sales orders: “Chain” filter

**Who can.** Whoever sees the sales orders, with the module on.

![Sales orders with the filter row: Sales route, Seller and Chain](img/l245-ordenes-filtro-escritorio-es-light.png)

In the second filter row, after “Sales route” and “Seller”, is **“Chain”** (multiple selector: “All” by default; any of the chosen ones counts). The order list also has the **“Chain”** column (the client's **current** chain; “—” if it has none).

> The screenshot is taken with the rows already loaded: the “Chain” filter and the “Chain” column are seen (empty on these orders, whose clients have no chain). The walkthrough checks the column and that there are rows.

## 5. Sales analysis → “By chain”

**Who can.** `sales.analysis.view` or `sales.analysis.manage`, Sales orders module.

**How it is used.** Analytics menu → Sales analysis → **“By chain”** tab (with `?tab=chain`). At the top, **Month** and **Compare with** (by default the previous month).

![By chain, Spanish, light theme, with “Walgreens P7B” expanded](img/l245-por-cadena-escritorio-es-light.png)

What is seen, from top to bottom:
- The notice “For the analysis to add up:” and the six tabs: **By route**, **By representative**, **By chain** (active), **Product movement**, **Charts** and **Setup**.
- Three cards: **Sales of October 2026** ($2,260.00), **Change vs September 2026** (+$1,660.00, +276.7 %, “was $600.00”) and **Chains** (2, with “No chain: $100.00”), and the line “Sales are attributed to the client's CURRENT chain. A chain is not a route.”.
- **Comparison by chain:** one row per chain with September, October, **Change $**, **Change %** and **Share**. “Walgreens P7B” is expanded (triangle pointing down) and shows its clients: “WALGREENS P7B 101” ($400.00 → $1,200.00, +200.0 %, 66.7 % of the chain) and “WALGREENS P7B 102” ($0.00 → $600.00, 33.3 %). “CVS P7B” and “No chain” are collapsed; **“Expand all”** opens the three. Each row says “N of M clients with sales” (on “No chain”: “1 of 31”).
- **Reconciliation:** Sum of the chains $2,160.00 + No chain $100.00 = Net sales of October 2026 $2,260.00; **Difference $0.00**.
- Further down, the chart **“Sales by chain”**.

![By chain on the phone, Spanish, dark theme, with “Walgreens P7B” expanded](img/l245-por-cadena-movil-es-dark.png)

On the **phone (390 px)** and dark theme the page has no horizontal scroll: the cards stack one under the other and the comparison table **scrolls inside its own box** (in the screenshot the October column is cut at the edge, on purpose; you reach it with your finger). The chain names wrap onto two lines (“2 of 2 clients with sales” drops under the name). The reconciliation is seen complete, with Difference $0.00.

## 6. What the screenshots cover and what they do not

- They cover: list and record (Spanish/light), simulation with one excluded (English/dark), Clients filter (Spanish/light), Orders filter (Spanish/light, without rows), and “By chain” on desktop (Spanish/light) and on the phone (Spanish/dark).
- The walkthrough also took the other combinations of language, theme and width (the four runs), but they were **not copied into the manual**. Record on the phone, simulation in Spanish, expanded “Chain” panel, the “+ New chain” window, “Remove” and the “move them to this one?” question **have no screenshot**.
