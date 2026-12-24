# 80 — Offer suggestions

<!-- kemi:staff -->

Requested by Luis (2026-12-23). The system reviews sales, stock and expiry dates and **suggests which products are worth putting on offer, why, and at what price**. It works with rules and numbers the company can change, not with artificial intelligence. **A person decides**: nothing is published on its own. The offer itself is in chapter [47](47-precios-y-ofertas.md).

## 1. Who can do it

| What | Permission | Module |
|---|---|---|
| View, dismiss and restore suggestions, create the offer and change the criteria | `sales.pricelist` | `SALES_ORDERS` |

It is the same permission as for making offers. There is no new permission. To publish the offer you also need what chapter 47 says.

## 2. How to use it

1. Go to **Accounting → Prices and offers** and click **Offer suggestions**. The same button is in **Analytics → Sales analysis**.
2. Choose the department in **Department or category** (it includes its subcategories) or click a reason, for example **Expiring soon**.
3. Check the products and click **Create draft offer**. Check the name, the dates and the prices, and click **Create draft**.
4. The offer's detail opens. Finish it there and click **Publish** when you are ready.

![Offer suggestions](frontend/img/sugerencias-de-ofertas-lista.png)

Each row shows the product, its department (the top-level category), its full category, the reasons, the stock, the nearest expiry date, what it sold in 30 and 90 days, today's price and the suggested price. With more than two reasons, **See N more** shows the rest. The table sorts by any column and exports to Excel, CSV or PDF with each fact in its own column. Products without a category appear as **No category** and can be filtered. To work by department, filter it or sort by the **Department** column.

## 3. The 12 reasons

The numbers are the defaults; they are changed under **Criteria** (section 7).

| Reason | When it appears | For whom | Code |
|---|---|---|---|
| **Expiring soon** | There are lots in stock that expire in the next 60 days. | Everyone | `EXPIRING` |
| **No movement** | There is stock and it has not sold for 60 days or more. | Everyone | `NO_MOVEMENT` |
| **Overstock** | The stock is enough for more than 6 months at the sales pace of the last 90 days. | Everyone | `OVERSTOCK` |
| **Falling sales** | The last 30 days fell more than 40% against the monthly average of the 90 days before (which must be 10 units or more). | Everyone | `SALES_DROP` |
| **High margin, slow sales** | It leaves more than 50% over cost and sells 10 units per month or fewer. | Everyone | `HIGH_MARGIN_SLOW` |
| **New, not taking off** | It has existed for between 14 and 90 days —the older date counts: its creation or its first sale, imported history included— and 3 clients or fewer have bought it. | Everyone | `NEW_NO_TRACTION` |
| **Stopped buying it** | Active clients who bought it on 3 different days or more and are past one and a half times (150%) their usual time, and at least 7 days. | Only those clients | `LAPSED_BUYERS` |
| **Inactive clients** | It is among the 5 products bought most by a client who has ordered nothing for 60 days or more. | Only those clients | `INACTIVE_CLIENTS` |
| **Bought together** | It goes with another product in 5 orders or more, in half or more of the orders of one of the two, and more than chance would give. | Everyone | `BOUGHT_TOGETHER` |
| **Some clients lack it** | In a chain or route with 4 active clients or more, 60% or more buy it, but not all. | Only those clients | `LOW_PENETRATION` |
| **Seasonal** | Last year, in the 6 weeks ahead, it sold 50% or more over the usual of the year. | Everyone | `SEASONAL` |
| **Offer that worked** | An earlier offer raised its sales by 30% or more against the equal period before. | Everyone | `REPEAT_OFFER` |

All of them except **Seasonal** and **Offer that worked** require stock. A product with several reasons appears only once, with all of them. At most 200 products of each reason are shown, the heaviest ones; the screen says so when there are more.

**Offers not worth repeating** is a separate table: past offers that sold the same or less than before. It is only a fact.

## 4. How it is calculated

| Fact | Where it comes from |
|---|---|
| Sales | What was **ordered** in Teikem (minus returns) in the last 12 months, plus the imported QuickBooks history. It is not what was invoiced, so it may differ from Sales analysis. A kit counts as its pieces. |
| Stock | What is available to sell. What has **expired is not counted**. |
| Today's price | The general price list in effect or, without one, the product's sale price. |
| Margin | The gain **over cost**: at $5.00 with a cost of $4.00, 25%. |
| New product | By the **older** date between its creation in Teikem and its first sale (all the imported history counts, with no date limit). A migrated product that was already selling does not come out as new; neither do migrated products with no creation date. |
| What does not appear | Products already in a published offer in effect (even for a few clients), inactive ones, those owned by a client and kits. |

**The suggested price** takes 10%, 15% or 25% off today's price depending on how pressing the strongest reason is. It never goes below the highest of these two: the cost plus the minimum margin (5%) and the product's minimum price. If that cuts the discount, the row says **Discount limited by the minimum**.

Without a price, without a cost or without room for a discount, the row says why and the product cannot be checked.

## 5. Create the offer

![Create draft offer](frontend/img/sugerencias-de-ofertas-crear.png)

| Field | What it proposes | Rule |
|---|---|---|
| Name | “{department} offers — week of {date}” if they are all from the same department; otherwise “Suggested offers — week of {date}” | Required |
| From / To | Today and 14 days in total | The end cannot be before the start; blank = no end date |
| Who it is for | Only the clients in the suggestions, if all the reasons are aimed at clients; otherwise all clients | It appears only when there are aimed suggestions |
| Offer price | The suggested one | Between the minimum and less than today's price |
| Notes | “Created from Offer suggestions on {date}.” | Optional |

If a product is usually bought together with another one, the window offers **Add it too**. The offer stays as a **draft**: clients and sellers do not see it and no price changes until it is published.

While it is a draft or scheduled, the product keeps appearing and says which offer it is already in.

## 6. Dismiss and restore

**Dismiss** (for one product, with the icon in its row, or for the checked ones) hides the suggestion for 30 days, or for the days you enter, with an optional reason. It hides the product **for the reasons it has today**: if it later falls under another one, it shows again. The **Dismissed** tab says who did it, when and until when; **Restore** brings it back.

![Dismissed suggestions](frontend/img/sugerencias-de-ofertas-descartadas.png)

## 7. The criteria

In the **Criteria** tab. They apply to the whole company as soon as they are saved, and each change is audited. **Use the defaults** fills in the original numbers; you still have to save.

| Criterion | Default | Limits | What it does |
|---|---|---|---|
| Expiring soon: days | 60 | 1 to 365 | Suggests what has lots in stock that expire within these days. |
| No movement: days without a sale | 60 | 7 to 365 | Suggests what has stock and has not sold for these days or more. |
| Overstock: months | 6 | 1 to 60 | Suggests what has stock for more than these months, at the pace of the last 90 days. |
| Falling sales: % drop | 40 | 5 to 100 | Suggests it if the last 30 days fell more than this percentage against the average of the three months before. |
| Minimum sales to compare | 10 | 1 to 1,000,000 | Below these units nothing is compared: a drop from 2 to 1 means nothing. It also applies to season and earlier offers. |
| High margin: % over cost | 50 | 1 to 1,000 | Suggests what leaves more than this percentage over cost and sells slowly. |
| Slow sales: units per month | 10 | 1 to 1,000,000 | Slow means selling these units per month or fewer. |
| New product: days | 90 | 15 to 365 | A product is new if it has existed for these days or less. The older date counts: its creation or its first sale (imported history included). |
| New product: clients | 3 | 0 to 1,000 | A new product has not taken off if this many clients or fewer have bought it. |
| Stopped buying it: % of their time | 150 | 100 to 1,000 | 150 means one and a half times: if they bought it every 10 days, it is suggested after 15. |
| Inactive client: days without ordering | 60 | 7 to 365 | A client is inactive if they have ordered nothing for these days or more. |
| Bought together: orders | 5 | 2 to 10,000 | Two products must go together in at least this many orders. |
| Bought together: % of the time | 50 | 1 to 100 | And in at least this percentage of the orders of one of the two. |
| Some clients lack it: % who buy it | 60 | 1 to 99 | Suggests it if this percentage or more of the active clients of a chain or route buy it, for the ones missing. |
| Season: weeks | 6 | 1 to 12 | How many weeks ahead are reviewed, on the same dates of last year. |
| Season: % over the usual | 50 | 5 to 1,000 | Suggests it if in those weeks it sold this percentage or more over the usual of the year. |
| Offer that worked: % increase | 30 | 5 to 1,000 | Suggests repeating an offer if it raised sales by this percentage or more against the equal period before. |
| Low discount (%) | 10 | 1 to 90 | For mild reasons. |
| Medium discount (%) | 15 | 1 to 90 | For reasons to watch. |
| High discount (%) | 25 | 1 to 90 | For urgent reasons, such as what is about to expire. |
| Minimum margin (% over cost) | 5 | 0 to 500 | The suggested price never goes below cost plus this percentage. |
| Days when dismissing | 30 | 1 to 365 | The period proposed when dismissing a suggestion. |
| Offer length in days | 14 | 1 to 365 | How long the proposed offer lasts. |

![Company criteria](frontend/img/sugerencias-de-ofertas-criterios.png)

## 8. API

| Method and route | What it does |
|---|---|
| `GET /api/v1/offer-suggestions?type&q&brand&categoryId` | The list. `categoryId` includes its subcategories; `0` = no category. |
| `GET /api/v1/offer-suggestions/settings` | The criteria with their limits and defaults. |
| `PUT /api/v1/offer-suggestions/settings` | Changes the criteria (what is not sent does not change). |
| `GET /api/v1/offer-suggestions/dismissed` | What is dismissed and has not run out. |
| `POST /api/v1/offer-suggestions/dismiss` | Dismisses (`items`, `days`, `reason`). |
| `POST /api/v1/offer-suggestions/restore` | Restores (`ids`). |
| `POST /api/v1/offer-suggestions/create-offer` | Creates the draft offer; all or nothing. |

## 9. Messages and codes

| Message | Code | What to do |
|---|---|---|
| “This criterion must be a whole number between {min} and {max}.” | 400 | Enter a whole number within the limits in section 7. |
| “Discounts go from lowest to highest: the medium one cannot be lower than the low one, nor the high one lower than the medium one.” | 400 | Correct the three discounts. |
| “Choose at least one suggestion.” | 400 | Check a product before creating or dismissing. |
| “At most 500 products are allowed at a time.” | 400 | Make two offers, or dismiss in two rounds. |
| “The days to postpone must be a whole number between 1 and 365.” | 400 | Enter 1 to 365. |
| “The reason cannot be longer than 300 characters.” | 400 | Shorten it. |
| “Choose at least one dismissed suggestion to restore it.” | 400 | API only: send `ids`. |
| “That suggestion type does not exist.” | 400 | API only: use one of the 12 codes in section 3. |
| “The offer price of {SKU} cannot be lower than {minimum} (cost plus the minimum margin, or the minimum price).” | 400 | Raise the price. If the minimum is wrong, correct the cost, the minimum price or the **Minimum margin** criterion. |
| “The offer price of {SKU} must be lower than today's price ({price}).” | 400 | Lower the price or remove the product. |
| “Product {SKU} has no price in the general list and no sale price: give it one before creating the offer.” | 422 | Give it a price in the general list or on the product. |
| “Product {SKU} has no cost: enter it before creating the offer, so as not to sell below it.” | 422 | Enter the cost on the product. |
| “Product {SKU} has no room for a discount: today's price is already at the minimum allowed.” | 422 | Leave it out of the offer. |
| “Product {SKU} is already in the offer in effect “{offer}”.” | 422 | Someone put it in an offer while you were choosing: remove it. |
| “Kits are not suggested: add them in the offer's detail.” | 422 | API only: add the kit afterwards, in the detail. |
| “Dismissed suggestion not found.” | 404 | It was already restored or it ran out: reload. |
| (no message) | 403 | You lack the `sales.pricelist` permission or the company does not have the Sales orders module. |

The offer's own messages (dates, name, inactive product) are in chapter [47](47-precios-y-ofertas.md).

## 10. Common cases

- **No suggestions appear**: no product meets the criteria, or sales and costs are missing. Lower the numbers under **Criteria**.
- **I want to make the Meat department's offers**: choose it in **Department or category**, click **Choose the N in the list** and create the draft; the name already mentions the department.
- **I checked suggestions for everyone and others aimed at clients**: the window warns you. Make two offers if you want both.
- **A product I just created does not appear**: it needs 14 days before the system says it is overstocked, slow or not taking off.
