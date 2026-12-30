# 81 — An offer's shopper (flyer)

<!-- kemi:staff -->

Requested by Luis (2026-12-23). From an offer you can produce its **shopper**: the sheet with the photos, the prices and the fine print, ready to print or to send to the designer. It comes as a **PDF** (to print), and as **Excel** and **CSV** (to lay it out in another program). The offer itself (prices, dates, who it applies to) is in chapter [47](47-precios-y-ofertas.md#4-offers).

## 1. Who can do it

| What | Permission | Module |
|---|---|---|
| View and download the shopper | `sales.view` | `SALES_ORDERS` |
| Write the shopper texts and the company fine print | `sales.pricelist` | `SALES_ORDERS` |

The shopper has the same access as the offer: an offer from another company returns 404.

## 2. What you write

**House rule: it prints what you write and nothing else.** The system does not calculate, complete or add texts. Every field is optional.

![The offer: the “Shopper” button at the top, the “Shopper” section with the headline and the fine print, and the “Shopper texts” column on each line](frontend/img/ofl-ficha.png)

**For the offer** (**Shopper** section; saved with **Save details**):

| Field | What it is | Limit |
|---|---|---|
| Headline | The large title of the sheet. If blank, the offer's name is used | 120 characters |
| Fine print | The conditions at the bottom of **every** page. You can use several lines | 1000 characters |

**For each product** (**Shopper texts** column: **Add texts** or the pencil):

![The window with a product's three texts](frontend/img/ofl-textos.png)

| Field | What it is | Example | Limit |
|---|---|---|---|
| Price text | What goes next to the price, on one line | `3 x $6`, `each`, `lb` | 60 characters |
| Product fine print | A note below the price. You can use several lines (with Enter) and they print that way | `$2.00 each`, `Limit 6 per customer` | 300 characters |
| Highlight | A yellow label over the photo | `New`, `This week only` | 40 characters |

- The **large price** is always the line's **offer price**, the same one the order charges. The price text **does not change what is charged**: with an offer price of $2.00 and the text “3 x $6”, an order for a single unit charges $2.00.
- **Company fine print…** saves the text every **new** offer starts with. Existing offers do not change, and each offer can change it or remove it.

## 3. Getting the shopper

![The “Shopper” window: layout, language, departments, the preview and the download buttons](frontend/img/ofl-vista-previa.png)

1. Open the offer in **Accounting → Prices and offers** and click **Shopper**.
2. Choose the **Layout** (three columns, two large columns or compact list) and the **Language**. The language changes the labels (“Valid from…”, “Save…”); what you wrote prints as it is.
3. Leave **Group by department** on so each department has its own heading, or turn it off for a single list. Under **Departments to include**, check the ones you want: that is how you produce, for example, only the meat department's.
4. Look at the preview and click **Download PDF**, **Download Excel** or **Download CSV**.

![The shopper for a single department as a compact list](frontend/img/ofl-departamento.png)

- The shopper uses what is **saved**. If some offer details are not saved, the window says so.
- **The department is the product's top-level category.** A product in “Meat › Beef” appears under Meat. Departments go by name, and products without a category go last, under “Other”. The category is set on the product.
- When you add products to the offer, the **Category** field limits the search to that category and the ones below it.

## 4. What the PDF contains

![A page of the shopper: company logo or name, headline, dates, products by department and the fine print at the bottom](frontend/img/ofl-pdf.png)

There is a complete example in [ofl-shopper-ejemplo.pdf](frontend/img/ofl-shopper-ejemplo.pdf).

| Part | What it shows |
|---|---|
| Header | The company logo (or its name), the headline and the dates: “Valid from … to …”, “Valid only on …” or “Valid from …” when there is no end date |
| Product | The photo (the line's; if it has none, the product's; if there is none, a gray box), the name, the brand and model (or the kit's pieces) and the presentation (“Box of 24 units”; since Batch 274 it comes from the product's **dispatch** pack; since Batch 277, if **the offer** sells the line by pack only, it announces the units of the offer pack: [section 9](#9-sold-by-the-now-comes-from-the-offer-batch-277-2026-12-30)) |
| Price | The offer price, large, with its price text next to it (below it if it is long) |
| Regular price and saving | “Reg. $2.75 Save $0.75”, only if the product is in the current general list at a **higher** price than the offer's |
| Product fine print | Exactly as written. 4 lines fit in three columns, 6 in two columns and 3 in the list; anything beyond that is cut with “…” |
| Bottom of every page | The offer's fine print (complete), the dates, the company and “Page 1 of 2” |

- It is letter size, portrait. A very long name is cut with “…” so it does not cover the price.
- If the company does not use product photos, the cards have no photo space.

## 5. What the Excel and CSV files contain

One row per product, with these columns: Department, Category (the full path), SKU, Barcode, Name, Description, Presentation, Price, Price text, Regular price, Savings, Fine print, Highlight, Valid from, Valid to, Headline, Offer fine print and Photo (file). Line breaks are kept inside the cell. They follow the chosen language, order and departments; the layout only matters for the PDF.

## 6. The API

| Action | Call | Permission |
|---|---|---|
| The shopper | `GET /api/v1/offers/{publicId}/flyer?format=pdf\|xlsx\|csv&lang=es\|en&layout=grid3\|grid2\|list&grouped=true&departments=3&departments=0` | `sales.view` |
| The company fine print | `GET /api/v1/offers/flyer-settings` · `PUT /api/v1/offers/flyer-settings` `{ "finePrintDefault": "…" }` | `sales.view` · `sales.pricelist` |
| The offer's headline and fine print | `POST /api/v1/offers` · `PATCH /api/v1/offers/{publicId}` `{ "flyerTitle": "…", "finePrint": "…" }` | `sales.pricelist` |
| A line's texts | `POST …/items` · `PATCH …/items/{itemId}` `{ "priceText": "3 x $6", "finePrint": "$2.00 each\nLimit 6", "highlight": "New" }` | `sales.pricelist` |

- With no parameters you get the PDF in three columns, by department and with every product. `departments` is the id of the top-level category and can be repeated; `0` = no category.
- In the texts, whatever is not sent does not change, and `""` removes it. Creating an offer without `finePrint` uses the company's; with `""`, none.

## 7. Messages and what to do

| Message | When (HTTP) | What to do |
|---|---|---|
| `The price text cannot be longer than 60 characters.` | 400 (`priceText`) | Shorten it; longer notes go in the fine print |
| `The line's fine print cannot be longer than 300 characters.` | 400 (`finePrint`) | Shorten it |
| `The highlight cannot be longer than 40 characters.` | 400 (`highlight`) | Shorten it |
| `The fine print cannot be longer than 1000 characters.` | 400 (`finePrint`, `finePrintDefault`) | Shorten it |
| `The shopper headline cannot be longer than 120 characters.` | 400 (`flyerTitle`) | Shorten it |
| `The offer has no products in the chosen departments.` | 400 (`departments`) | Choose another department |
| `The shopper format must be pdf, xlsx or csv.` | 400 (`format`), API only | Fix the call |
| `The shopper layout must be grid3 (three columns), grid2 (two columns) or list (list).` | 400 (`layout`), API only | Fix the call |
| `Offer not found.` | 404 | The offer belongs to another company or no longer exists |

The screen does not let you type past the limit, and “Choose at least one department.” appears if you clear them all.

## 8. Common cases

- **I want it to say “3 x $6”**: set the offer price to $2.00 and write “3 x $6” in **Price text**. If you also want “$2.00 each”, write it in the product fine print.
- **“Reg.” and “Save” do not appear**: the product is not in the current general list, or it costs the same or less there than in the offer.
- **A product appears under “Other”**: it has no category; set it on the product.
- **My fine print is cut with “…”**: it does not fit in that layout; use two large columns or shorten it.
- **The photo is gray**: neither the line nor the product has a photo; upload it in the offer or on the product.

## 9. “Sold by the…” now comes from the offer (Batch 277, 2026-12-30)

Where the product presentation on the shopper comes from has changed:

| The offer line… | What the shopper announces |
|---|---|
| Is sold **by pack only** | “Sold by the {pack} of {N} units”, with the units of the **offer pack**. The pack is named like the product's pack that has those same units (dispatch or receiving); if none matches, “pack” |
| Is sold loose, or loose or by the pack | The presentation of the product's **dispatch** pack (“Box of 24 units”), for information only |

- **The “Sold by pack only” checkbox on the product record no longer counts for the shopper**: it is the rule of another price. Before (Batch 276) the shopper could announce “sold by the pack” even though the offer sold loose.
- **The “3 x $5” is not written by itself.** The shopper texts are still free text: the pack price of the line ([47 §12](47-precios-y-ofertas.md#12-pack-price-on-the-offer-batch-277-2026-12-30)) does not fill in “Price text (next to the price)”. Type it by hand in **Shopper texts** if you want it to appear.
