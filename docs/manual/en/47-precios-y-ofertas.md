# 47 — Price lists and offers

<!-- kemi:staff -->

> **English edition.** Translation of the Spanish chapter `docs/manual/47-precios-y-ofertas.md`. The server only answers in Spanish, so every "Exact message" column keeps the **exact Spanish text** the screen shows, followed by its English meaning.

Batch 221 (2026-11-07) — salespeople's order, part P1; **redone in Batch 229 (2026-11-09)**. The **price of what is sold** is no longer typed: it comes from a **price list** set up by the sales supervisor or from an **offer** in effect. Since Batch 229 the **offer is a separate thing** from price lists and kits, like a store's weekly flyer («valid from … to …»): it has a name, a photo, validity dates and its own list of products or kits with an offer price. It is **no longer** a kit marked as a promotion. Since **Batch 231 (2026-11-10)** the kits that are assembled when ordered live in an **offer kit library**: they are created once and **reused** from one offer to another («Use a previous kit»). This chapter is for the sales supervisor, the office and support. The order that uses these prices is described in [48 — Guided order](48-pedido-guiado.md) and the order itself in [18 — Sales orders](18-ordenes-de-venta.md).

The three concepts, kept apart:

| Concept | What it is | Carries offers |
|---|---|---|
| **Product** | What is sold, with its sale price. A **kit is just another product**, made of other products, with its normal price; it is also sold loose. | No |
| **Price list** | The usual prices (or prices negotiated per client or per chain), with validity dates. One or several can be kept. When adding a line you choose a product or a kit. | **No** |
| **Offer** | Name, photo, validity and a list of products or kits, each with its offer price. It applies to all clients, only to chosen clients and chains, or to all except the chosen ones. | — |

The screen is in **Accounting → Prices and offers** (`/money/prices`), right before «Sales». The menu item only shows with `sales.pricelist` (Company admin and Sales supervisor; a salesperson with only `sales.view` does not see it). It has **two sections**: **Offers** (on top, with the **New offer** button) and **Price lists** (with the **New price list** button). The old link `/warehouse/products?tab=prices` redirects to this screen.

> **Screenshots pending (Batch 229).** The screenshots below are from the batch 228 walkthrough (2026-11-07, demo data), when the offer was a kit marked as a promotion. The screen now has the two sections, and the offer window (details, photo, clients, lines, «Create a kit for this offer» and warnings) has no screenshot yet. They will be retaken with the Playwright walkthrough; the screenshot `l228-kit-promocion.png` (the old kit editor with the promotion mark) no longer corresponds to anything and is no longer cited. **Batch 231:** the offer kit window («Use a previous kit» with the library and «Create a new kit») has no screenshot yet either.

![«Prices and offers» screen (screenshot from before Batch 229): the offer as a card with its photo and the list of lists](frontend/img/l228-precios-ofertas.png)
![The same screen in the dark theme (screenshot from before Batch 229)](frontend/img/l228-precios-ofertas-oscuro.png)

## 1. Who can and where

- Module **Sales orders (`SALES_ORDERS`)**. With the module off, the whole lists-and-offers API answers 403. The product photo follows the inventory module (`WMS_LOTSERIAL`).
- Permissions:
  - **`sales.view`** — view offers, lists, the guided-order catalog and **product photos** (even without `inventory.view`). The «Prices and offers» screen itself requires `sales.pricelist`.
  - **`sales.pricelist`** — create, publish, change and deactivate lists **and offers**; add or remove the photo of the offer and of its lines; choose the clients and chains; create, reuse or change offer kits (the library). Implies `sales.view`. Held by the **Sales supervisor** role (`SalesSupervisor`) and the **Company admin**.
  - **`inventory.manage`** — upload, change or remove the **product photo** (in the product editor; see [06 §2.5](06-inventario-y-almacen.md#25-product-photo-and-category-with-subcategory-batch-229-2026-11-09)).
  - **`sales.price`** — remains the exception: writing on an order line a price different from the one that came from the list or the offer. Only the Company admin, or whoever they designate.
- Batches 229, 231 and 247 **added no new permissions**: offers and the offer kit library use `sales.view` and `sales.pricelist`.
- Permission `sales.pricelist` in companies that already existed: it was added to the already-cloned Company admin roles; the «Sales supervisor» role is created by the administrator in System → Roles if the company does not have it.

## 2. Where the price of a line comes from

> **Rule in force since Batch 247 (2026-11-26): the lowest price always wins.** The details, the special prices by client and by chain, the «Include» / «Exclude» boxes of the offer and the new messages are in [chapter 55](55-precios-especiales-y-ofertas.md). This section summarizes the rule; if something does not match, chapter 55 rules.

> **Since Batch 276 (2026-12-30) there is one exception: the “own price”.** A client set to **“Client price”**, or of a chain set to **“Chain price”**, pays the price on **its** list for the products that are on it, even if there is a lower one or an offer. And with the price goes its **“Sold by pack only”** rule. Everything is in [section 11](#11-sale-by-pack-on-prices-and-own-price-batch-276-2026-12-30). By default everyone is on **“Lowest price”** and this section holds as is.

When an order line is created or edited (and in the guided order, and in the catalog), the server compares up to **four candidates** and keeps the **lowest**:

| # | Candidate | Applies if… |
|---|---|---|
| 1 | **The client's price**: from a list that is **published and in effect today** and includes the client (a list of chosen clients, or its special price) | the list has the product (or kit) |
| 2 | **Its chain's price**: from a published, in-effect list that includes the client's chain (a chain list, or the chain's special price) | the client has an **active** chain and the list has the product |
| 3 | **Offer**: the cheapest in-effect offer that applies to the client or its chain | the offer (published, active and in effect today) has the product or kit |
| 4 | **General list**: the published, in-effect list for all clients | it has the product |

1. **The lowest price wins**, wherever it comes from. There is no hierarchy: the client's price does **not** win just for being the client's. If a negotiated or special price is **higher** than the general list, the general list price is charged and the system warns.
2. **On a tie**, the order of preference is: client, chain, offer, general list.
3. **Inside the same level the lowest also wins.** If a client has two in-effect lists with the same product (say its special price and a group list), the lower is charged; on a tie, the list that started later and, on the same date, the newer one.
4. **The product's sale price (`Product.SalePrice`) does not compete.** It is used only if none of the four has the product.
5. If there is no sale price either: the product **has no price** and the line is rejected (see section 7).

**The price is before IVU.** Lists, offers and special prices are written **without tax**; IVU is calculated on the price that is charged and the client's exemptions are applied **afterwards** (see [55 §7](55-precios-especiales-y-ofertas.md)).

`priceSource` says where it came from: `CLIENT_LIST` (the client's price), `CHAIN_LIST` (its chain's), `OFFER`, `GENERAL_LIST`, `PRODUCT` or `NONE`.

Rules worth knowing:
- The salesperson **does not type prices**. A price different from the resolved one requires `sales.price` (403), unless it is the one the line already had in the draft.
- The price date is **today**, when the line is created or edited (not the delivery date). An order already placed **does not change** if the list or the offer changes later: the line keeps its price and its source.
- A **deactivated chain** counts as «no chain»: its clients stop getting its prices and offers.
- If the client of a draft is changed, the lines are **re-priced**: a line that had the previous client's resolved price takes the new client's; one that had a manual price (with `sales.price`) keeps it. If a client changes chain, drafts keep their lines' price until the draft's client is changed.
- A **regular product** that is in an offer is worth the offer price (if it is the lowest) in the order, even when it is ordered from its brand's list.

### Price warnings (they are not errors)

When two prices clash, **the lowest is always charged** and the system warns. Warnings do not stop saving, publishing or sending the order: they arrive with code 200.

| Warning (code) | When | Where it shows | Text (example with SKU and prices; the server sends it in Spanish) |
|---|---|---|---|
| Two offers at once (`TWO_OFFERS`) | A product is in two offers in effect for the same client | Guided order and order (next to the product, on the cart line and in the «Price warnings» box of the delivery step) | `El producto GM está en dos ofertas a la vez: «A» a $9.00 y «B» a $11.00. Se aplica la más barata («A»).` (Product GM is in two offers at once: «A» at $9.00 and «B» at $11.00. The cheapest applies («A»).) The cheapest wins; at equal price, the one that started later. |
| Offer more expensive than the general list (`OFFER_ABOVE_GENERAL`, in the order) | The offer price is higher than the general list in effect | Same as above | `La oferta «A» pone GM a $12.00, más caro que la lista general ($10.00): se aplica el precio más bajo.` (Offer «A» puts GM at $12.00, more than the general list ($10.00): the lowest price applies.) |
| Offer more expensive than the general list (`OFFER_ABOVE_GENERAL`, when building the offer) | When creating, changing or publishing the offer, a line is more expensive than the general list (in effect when the offer starts, or today if it already started) | In the offer window, box «Warnings (they do not block saving)» | `El producto GM sale en esta oferta a $12.00, más caro que en la lista general ($10.00): se aplicará el precio más bajo.` (Product GM is in this offer at $12.00, more than in the general list ($10.00): the lowest price will apply.) |
| Clash with a cheaper offer (`CHEAPER_OFFER`, when building the offer) | Another **published**, active offer, with overlapping dates and audience (an «all clients» offer overlaps with any; chains and exclusions now count too), carries the same product **at the same price or cheaper** | In the offer window, same box | `El producto GM también está en la oferta «B» (del 01/11/2026 al 30/11/2026) a $9.00, igual o más barata que aquí ($10.00): mientras las dos estén vigentes se aplica el precio más bajo.` (Product GM is also in offer «B» (from … to …) at $9.00, equal or cheaper than here ($10.00): while both are in effect the lowest price applies.) |
| Special or negotiated price higher than the general list (`SPECIAL_ABOVE_GENERAL`) | A line of a list that is not general, or the client's or its chain's price when pricing, is higher than the general list | The list's page, the «Special prices» panel, catalog, guided order and draft (on the desktop, the order window shows them next to each line) | The texts are in [55 §2](55-precios-especiales-y-ofertas.md) |

Notes on warnings:
- The offer's own (`CHEAPER_OFFER`, `OFFER_ABOVE_GENERAL`) are calculated **when the offer is read**, in every response (create, change, publish, add a line, open it). A **deactivated** offer generates no warnings in others. `CHEAPER_OFFER` is a conservative estimate: when in doubt it warns.
- **Language:** the server sends the text in Spanish (with day/month/year dates) as a fallback; the staff web builds the price notices, the dedicated list's name and an offer's validity **in the interface language and with the company's dates** (details in [chapter 55 §2](55-precios-especiales-y-ofertas.md)). The notices in the offer window still come from the server, in Spanish.
- The order's show in the catalog (when picking the product) and when the draft is saved. When a draft is reopened only the catalog's remain, because the order's are not stored.
- If what the order charges is a price **of the client** (or of its chain) lower than the offer, the offer card says so: «Offer: $9.00. The client's negotiated price is charged because it is lower.» (with the offer's price).

## 3. Price lists

**What it does.** A list has a name, validity (**from** required, **until** optional: empty = no end), notes (up to 500 characters), the **lines** (product or kit → price, with an optional photo) and whom it **applies to**: all clients (general list) or only chosen clients and chains (negotiated prices: gloves, boxes, monitor, test strips). A chain list reaches the chain's clients **while the chain is active**. **A list carries no offers**: promotions with validity, photo and special price go in an offer (section 4).

**Who can.** View: `sales.view`. Everything else: `sales.pricelist`. Module `SALES_ORDERS`.

**How to use it (screen).** **Accounting → Prices and offers** → **Price lists** section.
1. **New price list**: name, «Valid from», «Until (optional)», notes and the «Applies to all clients» checkbox. **Create list** leaves it as a **draft**.
2. In the list window: **Save details**; **Lines** (choose a **product or kit**, type the price, **Add**; each line can have its price changed, be removed or get a photo; since Batch 276 each line also carries its **“By pack”** rule, [section 11.2](#112-the-by-pack-column-of-the-price-list)); **Clients** and **Chains** of the list (**Add client**, **Add a chain**; only if it is not general).
3. **Publish**: from then on the list gives prices within its dates. **Back to draft** takes it out of use. **Deactivate** / **Reactivate** withdraw or return it (it is never deleted).
4. The list of lists shows name, validity, status (Draft / Scheduled / In effect / Expired), «Applies to» and number of lines; filter by status, search by name and **Show deactivated** (the filter applies to offers and lists). The **dedicated lists** («Special price of …», created by the «Special prices» screen of the client's or chain's page) are **hidden by default**: the **«Also show special prices»** switch shows them.

**How to use it (API).** `/api/v1/price-lists`:

| Action | Call | Permission |
|---|---|---|
| View lists (`q`, `state`, `includeInactive`) / one list | `GET /price-lists` · `GET /price-lists/{publicId}` | `sales.view` |
| Create as draft | `POST /price-lists` `{ "name": "Negotiated prices: gloves", "validFrom": "2026-11-10", "validTo": null, "appliesToAll": false, "notes": "…" }` | `sales.pricelist` |
| Edit (what is not sent does not change; `clearValidTo: true` removes the end date) | `PATCH /price-lists/{publicId}` | `sales.pricelist` |
| Publish / back to draft | `POST …/publish` · `POST …/unpublish` | `sales.pricelist` |
| Deactivate / reactivate | `POST …/deactivate` · `POST …/reactivate` | `sales.pricelist` |
| Add or change lines (`sellByPack` and `salePackQty` optional, Batch 276) | `POST …/items` `{ "items": [ { "productPublicId": "…", "price": 12.5, "sellByPack": true, "salePackQty": 6 } ] }` | `sales.pricelist` |
| Change the price or the pack rule (at least one value) / remove a line | `PATCH …/items/{itemId}` `{ "price": 11 }` or `{ "sellByPack": true, "salePackQty": 6 }` · `DELETE …/items/{itemId}` | `sales.pricelist` |
| Line photo (JPG, PNG, WEBP or GIF) | `POST …/items/{itemId}/image` (multipart `file`) · `DELETE …/items/{itemId}/image` | `sales.pricelist` |
| Add / remove clients | `POST …/clients` `{ "clientPublicIds": ["…"] }` · `DELETE …/clients/{clientPublicId}` | `sales.pricelist` |
| Add / remove chains | `POST …/chains` `{ "chainPublicIds": ["…"] }` · `DELETE …/chains/{chainPublicId}` | `sales.pricelist` |

To also see the dedicated lists: `GET /price-lists?includeSpecial=true`.

**Fields and rules.**

| Field | Rule |
|---|---|
| Name | Required, up to 120 characters. |
| Valid from | Required. |
| Until | Optional; cannot be earlier than «from». Both ends count as in effect. |
| Notes | Up to 500 characters. |
| Applies to all clients | A general list carries no chosen clients or chains; a list that is not general needs at least one client **or** one chain to be published, and a published list is never left with none (move it back to draft first). |
| Lines | Up to 2000; only the company's **own** active products or kits; no repeats; price from 0 up with up to 4 decimals. **An offer kit cannot go** in a list (its price goes in an offer). |
| Clients | Up to 2000; must be active clients. |
| Chains | Up to 500; must be active chains; repeated ones are ignored. |
| Line photo | JPG, PNG, WEBP or GIF (checked by content), up to the file store limit. By default the line shows the product photo; if another is set, that one wins. Removing it only unlinks it: the file is not deleted. |

**List overlaps.** Two **published** lists of the same audience (two general ones, two client lists that share a client, or two chain lists that share a chain) cannot give a price to the same product on overlapping dates: the server rejects it with 409 and cites up to 5 SKUs. Lists of a different audience **can** carry the same product: a general list and a client or chain list, or a client list and a chain list even when the client belongs to that chain. Among them **the lowest price wins** (section 2). A **dedicated list** («Special price of …») does not clash with a normal list that includes the same client either. Overlaps are checked when publishing and on every change of a published list (dates, lines, clients, chains, reactivate). A seasonal list on top of the base one is allowed if it does not repeat products. (**Offers** do not overlap with lists or with each other as an error: their clashes are warnings, section 2.)

**Dedicated lists («Special price of …»).** They are created by the «Special prices» screen of the client's or chain's page (one per owner and validity). From Prices and offers you can change their prices, add or remove lines, set photos, publish, move back to draft and deactivate; you **cannot** change their name, dates, «applies to all», or their clients or chains (422: that is done on the page of the client or chain). Details in [chapter 55](55-precios-especiales-y-ofertas.md).

![Window of a price list for chosen clients: data, clients of the list and lines](frontend/img/l228-lista-precios.png)

## 4. Offers

### 4.1 What an offer is

An **offer** is a separate entity with: **name** (up to 120 characters), **photo**, **validity** («Valid from» required, «Until» optional), **notes** (up to 500), whom it **applies to** (all clients; only the chosen clients and chains; or all except the chosen ones: see 4.3 and [chapter 55 §5](55-precios-especiales-y-ofertas.md)) and its **lines** (up to 500). Each line is an **existing product or kit** with its offer price, a **previous offer kit** from the library («Use a previous kit») or a **new offer kit** («Create a new kit») (4.4). It is **born published** (Lote 234: offers have no draft) and gives prices while it is active and in effect.

**No end date.** If «Until» is left blank, **the offer does not expire**: it is valid until someone deactivates it. The screen says so in two places: on the card («No end date: valid until you deactivate it») and in the window, under the field («“Until” is blank: the offer has no end date and is valid until you deactivate it.»). Check this when creating a seasonal offer.

### 4.2 Who can

View offers: `sales.view`. Create, change, publish, deactivate, add photos, choose clients and chains, and create, reuse or change offer kits: `sales.pricelist`. Module `SALES_ORDERS`. Batches 229 and 231 added no permissions.

### 4.3 How to use it (screen)

**Accounting → Prices and offers → Offers.** Each offer is a card with its photo, name, status, validity, whom it applies to and number of lines. It opens with a click.

1. **New offer** → window with **Offer name**, **Notes**, **Valid from**, **Until (blank = no end date)** and the **Applies to all clients** checkbox. **Create offer** leaves it **published from that moment** (Lote 234: **offers have no draft**): it applies according to its dates as soon as it has lines («Offer created: it already applies according to its dates. Add its photo and lines.»). If it should not apply yet, give it a future «Valid from».
2. **Offer photo**: upload, change or remove (section 5).
3. **Whom it applies to** (the offer's audience). There are three modes: **all clients** (`ALL`, both boxes empty); **Include** (`INCLUDE`: «Only these clients and chains get the offer.») and **Exclude** (`EXCLUDE`: «Everyone gets the offer except these clients and chains.»). Each box accepts clients (**Add client**) and chains (**Add a chain**). Filling one box disables the other («Remove what is chosen in the other box to use this one.»). The **last** client or chain of «Include» **cannot be removed**: its × does not show, the window says «An offer «only for» the chosen ones needs at least one client or chain: add another one before removing the last, or deactivate the offer.» and through the API it gives 409. An «Include» offer stays «Include» (to turn it into «everyone except some», deactivate it and create another). The last one of «Exclude» can be removed: it asks for confirmation («The offer will be for all clients.») and the offer becomes `ALL` (this **replaces** what Batch 234 said: «removing the last client is no longer rejected»). An `INCLUDE` offer with no one chosen (just created, or from before this fix) **applies to no one** and the window says so: «This offer does not apply to anyone yet: choose at least one client.» An `EXCLUDE` offer with no one chosen is valid for everyone. Details and API in [chapter 55 §5](55-precios-especiales-y-ofertas.md).
4. **Lines** (three ways, and the screen explains it: «Add an existing product with its offer price, or an offer kit: use a previous one from the library (at the price you want) or create a new one.»):
   - **Pick a product**: search by SKU or name (with **Category**, only products from that category and the ones below it appear) and type the **offer price**; the line shows the general list price next to it for comparison. The price is changed in its cell (when leaving the field) and the line is removed with its button. This search **no longer offers offer kits**: those are added with the next two buttons.
   - **Add several products** (2026-12-24): opens a window to choose many at once, without depending on the suggestions. Filter by **Category** (its subcategories are included) or by **SKU or name**; each product shows its sale price. Check the ones you want —**Check the N on the list** checks them all— and type the **offer price** of each one (typing the price checks the product). What you checked is kept when you change the filter; the bottom says «Checked: N». **Add (N)** adds them all together as lines. Products already in the offer and kits are not listed in the window. Up to 200 are shown per search («The first 200 are shown. Narrow it down with the category or the search to see the rest.»). If nothing is checked: «Check at least one product.»; if a checked one has no price or it is not a number: «Type a valid offer price for: SKU, SKU.» (both notices come from the screen; nothing is sent). If the server rejects any of them (inactive, owned by a client, already in the offer), none is added and its message is shown.

     ![The «Add several products to the offer» window: category, search, the checked products with their offer price and the notice for the one with no price](frontend/img/ofl-varios.png)

   - **Use a previous kit**: opens the **offer kit library** (4.4). Search by SKU or name; each kit shows its photo, SKU, name, its pieces and «Last offer: «…» at $…» (or «Not used in any offer yet»). When you pick one, **the pieces appear read-only** («The composition of a previous kit does not change; for a different composition, create a new kit.») and the **offer price comes pre-filled with the last one** («Last price: $41.94 (offer «January»). You can set another.»): **the price can be changed**. **Add to the offer** puts the line. If the kit is already a line of this offer, it shows «Already in this offer» and cannot be picked again.
   - **Create a new kit**: window with **Kit SKU**, **Kit name**, **Kit offer price**, **Kit pieces** (product and quantity; **Add piece**; each piece has the **Not substitutable** checkbox) and the **Adjustable when ordering** checkbox (born unchecked). The window shows «Pieces at their sale price», «Client saves» (or «Careful: the offer costs … more than the loose pieces.»). **Create kit** creates the product, its pieces and the line in a single step, and the kit **stays saved in the library**: «Kit … created, saved in the library and added to the offer.». From «Use a previous kit», **«Create a new kit with these pieces»** goes to this tab with the pieces, name and price already filled in (SKU blank), for the case «November's, but with another piece».
   - The two ways of adding a kit are tabs of the same window («How to add the kit»): you can switch from one to the other without closing it.
   - Example: the normal kit is monitor + needles; the offer's kit is monitor + needles + test strips, «at the price of the two» (or the strips at half price). To repeat November's offer in January: create the January offer and use **Use a previous kit**; the pieces are not typed again.
5. **Photo per line**: by default the line shows the product photo; **Use another photo** changes it and **Back to the product photo** removes it. Each line's **Shopper texts** and the **Shopper** button (the flyer as PDF, Excel or CSV) are in [chapter 81](81-shopper-de-la-oferta.md).
6. **Deactivate** (asks for confirmation: «The offer stops applying to new orders; an offer kit is only still sold if it is in another offer in effect. Orders already placed do not change and it can be reactivated.») and **Reactivate**. There is no «Publish» or «Back to draft» (Lote 234): to take an offer out of use, **deactivate** it. Only an offer that was left as a draft before Lote 234 shows a single **Publish** button to take it out of there (the update script already published the active ones).
7. **Warnings** (section 2) appear in the «Warnings (they do not block saving)» box. They are not errors.

The status shows on the card: **Scheduled (not started yet)**, **In effect**, **Expired** or **Deactivated**, and, separately, the **Applies today** chip when the offer is giving prices.

### 4.4 Offer kits and the library (Batch 231)

An **offer kit** is a kit that is **assembled when ordered**: it has no stock of its own; when a client orders it, the system reserves and ships **its pieces**. Inside, it is a product, but marked as an offer kit: it **is not shown in Warehouse → Products & inventory** and **is not created there** (for a kit with stock, an **assembled kit**, see [06 §8b](06-inventario-y-almacen.md#8b-kits-assembled-and-offer-batches-68-231-and-232-2026-11-10)).

**The offer kit library.** Every offer kit that is created is **saved** in the library (the composition; the price is not, although the last one is remembered). **It is no longer tied to a single offer**: an offer uses it with a normal line (its price), and the same kit can be in several offers at once. There is no separate library screen: it is seen from the offer window, in **Use a previous kit**. The kits that Batch 229 had tied to an offer moved to the library.

- **Use a previous kit.** The **composition does not change** (pieces, quantities, «Not substitutable» and «Adjustable when ordering»): if you want another, **create a new kit** (there is a shortcut that copies the pieces). The **price can** be changed in each offer, and the screen suggests the **last** one: that of the most recent line still placed in an active offer; if none is left, the most recent of all. A kit that was never used has no previous price: it has to be typed.
- **Create a new kit.** SKU, name, price, pieces and «Adjustable when ordering». The SKU is not repeated for the same owner. The category and tax category come from the first piece (the category only if none is given); the kit's sale price is the one given (otherwise, the offer price it was created with).
- **It is sold only while it is in some published offer in effect** for the client: an offer that is **published, active and in effect today** (both ends count; without «until» it does not expire) that applies to the client (to all; to him, or to his chain, among the included ones; or to all except him and his chain) with an active line of that kit. Outside that it does not show in the order catalog and ordering it gives the 422 error of section 7. If the kit is in two offers in effect, the cheapest is charged and the `TWO_OFFERS` warning appears.
- **A kit sold permanently is an offer with no end date**: put the kit in an offer with «Until» blank.
- **The kit is not deleted or deactivated.** When no offer holds it, it is simply not sold; the orders and invoices that used it still see it (the line keeps its copy). If an offer is **extended** (its end date is changed or removed), reactivated or published again, the kit **becomes available again** by itself. When an offer is deactivated or sent back to draft, its kits leave the sale unless they are in another offer in effect.
- **The composition is fixed once used.** The kit counts as **used** from the moment it has a line in any offer (even if removed or the offer is deactivated) or a line in any sales order. From the screen, a kit is born with its line: that is why **«Change kit»** (on the line) changes **the name** and leaves the pieces read-only with the note «The composition of a previous kit does not change…». The SKU does not change and the price is changed on the line. Only through the API can a kit be created in the library without putting it in an offer and its pieces corrected while it has never been used. Sending the same composition (even in another order) does not count as a change.
- **Piece substitution and «Adjustable when ordering»: only here.** The pieces of an offer kit can be **substituted** when ordering, except those marked «Not substitutable» (see [18 §17.1](18-ordenes-de-venta.md#171-swapping-a-kit-piece-when-ordering-batch-230)); the mark is set when creating the kit in the offer window. «Adjustable when ordering» is born unchecked. Neither exists on an assembled kit or a normal product.
- **It does not go in a price list.** Its price goes in an offer (422).
- **It does not show in Products & inventory** (nor in its counts, filters or export, nor in the import, nor in what is sent to integrations). Its record by identifier still answers and orders and invoices name it.

### 4.5 How to use it (API)

`/api/v1/offers` (module `SALES_ORDERS`):

| Action | Call | Permission |
|---|---|---|
| View offers (`q`, `state`, `includeInactive`, `chainPublicId` = only the ones in effect that apply to that chain) / one offer | `GET /offers` · `GET /offers/{publicId}` | `sales.view` |
| Create (born **published**, Lote 234) | `POST /offers` `{ "name": "November flyer", "validFrom": "2026-11-10", "validTo": null, "appliesToAll": true, "notes": "…" }` (the audience can also be sent as `"audienceMode": "ALL" \| "INCLUDE" \| "EXCLUDE"`) | `sales.pricelist` |
| Edit (what is not sent does not change; `clearValidTo: true` removes the end date; `audienceMode` changes the audience) | `PATCH /offers/{publicId}` | `sales.pricelist` |
| Publish an offer left as a draft (from before Lote 234) · back to draft (compatibility only; the screen does not offer it) | `POST …/publish` · `POST …/unpublish` | `sales.pricelist` |
| Deactivate / reactivate | `POST …/deactivate` · `POST …/reactivate` | `sales.pricelist` |
| Offer photo (JPG, PNG or WEBP) | `POST …/image` (multipart `file`) · `DELETE …/image` | `sales.pricelist` |
| Add or change lines («Use a previous kit» = a line with the kit's `productPublicId`; with an offer kit already used the `price` may be left empty and the last one is used) | `POST …/items` `{ "items": [ { "productPublicId": "…", "price": 9.5 } ] }` | `sales.pricelist` |
| Change a price / remove a line | `PATCH …/items/{itemId}` `{ "price": 9 }` · `DELETE …/items/{itemId}` | `sales.pricelist` |
| Line photo | `POST …/items/{itemId}/image` (multipart) · `DELETE …/items/{itemId}/image` | `sales.pricelist` |
| The offer's shopper and its texts ([chapter 81](81-shopper-de-la-oferta.md)) | `GET /offers/{publicId}/flyer?format=pdf` · `PATCH …/items/{itemId}` `{ "priceText": "3 x $6", "finePrint": "…", "highlight": "New" }` | `sales.view` · `sales.pricelist` |
| Add / remove clients | `POST …/clients` `{ "clientPublicIds": ["…"] }` · `DELETE …/clients/{clientPublicId}` | `sales.pricelist` |
| Add / remove chains | `POST …/chains` `{ "chainPublicIds": ["…"] }` · `DELETE …/chains/{chainPublicId}` | `sales.pricelist` |
| «Create a new kit» and put it in this offer right away (it stays in the library) | `POST …/kits` `{ "sku": "OFERTA1", "name": "Monitor + needles + strips", "price": 41.94, "adjustable": false, "components": [ { "productPublicId": "…", "quantity": 1, "notSubstitutable": false } ] }` → `{ productPublicId, sku, offer }` | `sales.pricelist` |
| View the offer kit library (`q` = the SKU or name contains; `includeInactive`; up to 500) | `GET /offers/kits?q=` → per kit: pieces, `lastPrice`, `lastOfferName`, `offerCount` (in how many active offers it is today), `compositionLocked`, `effectiveImagePublicId` | `sales.view` |
| View a library kit | `GET /offers/kits/{productPublicId}` (404 if it is not an offer kit) | `sales.view` |
| Create a kit in the library without putting it in an offer | `POST /offers/kits` `{ "sku": "…", "name": "…", "components": [ … ], "adjustable": false, "salePrice": 41.94 }` | `sales.pricelist` |
| Change a library kit (the name always; pieces and «adjustable» only if never used) | `PATCH /offers/kits/{productPublicId}` `{ "name": "…" }` | `sales.pricelist` |
| Change a kit from an offer (compatibility; prefer the library `PATCH`) | `PUT …/kits/{productPublicId}` `{ "name": "…", "components": [ … ] }` (the kit must be in that offer) | `sales.pricelist` |

Keys of an offer's response: `hasEndDate` (false = no end date) and `validityText` («desde el 09/11/2026, sin fecha de fin» or «del … al …»; it is the Spanish fallback: the web builds it from `validFrom` and `validTo` in the interface language and with the company's date format); `state` (`DRAFT`, `SCHEDULED`, `ACTIVE`, `EXPIRED`); `inEffect` (applies today); `warnings[]` (the warnings); and, per line, `isOfferKit` (the line is an offer kit; the same kit can be in several offers), `generalListPrice`, `imagePublicId` (the line's own photo) and `effectiveImagePublicId` (the one shown).

### 4.6 Offer fields and rules

| Field | Rule |
|---|---|
| Name | Required, up to 120 characters. |
| Valid from | Required. |
| Until | Optional; blank = does not expire. Cannot be earlier than «from». Both ends count as in effect. |
| Notes | Up to 500 characters. |
| Shopper headline and fine print (`flyerTitle`, `finePrint`) | Optional, up to 120 and 1000 characters ([chapter 81](81-shopper-de-la-oferta.md)). |
| A line's shopper texts (`priceText`, `finePrint`, `highlight`) | Optional free text, up to 60, 300 and 40 characters. They do not change the price charged. |
| Applies to all clients / audience (`audienceMode`: `ALL`, `INCLUDE`, `EXCLUDE`) | An all-clients (`ALL`) offer carries no chosen clients or chains; an `INCLUDE` offer applies to no one while it has no client or chain; an `EXCLUDE` offer with no one chosen is valid for everyone. It cannot be changed to `ALL`, or between `INCLUDE` and `EXCLUDE`, with chosen ones: remove them first. |
| Lines | Up to 500; the company's **own** active products or kits; no repeats; price from 0 up with up to 4 decimals. If the product is already in the offer, its price is changed. An offer kit from the library can go in any offer (also in several at once); without a price, it takes the last one it was used with. |
| Clients | Up to 2000; must be active clients. |
| Chains | Up to 500; must be active chains; repeated ones are ignored. |
| Photo | JPG, PNG or WEBP (section 5). |

## 5. Photos: of the product, of the line and of the kit

**The photo is stored on the product** (kits and offer kits included) and is set in the product editor, **Photo** block ([06 §2.5](06-inventario-y-almacen.md#25-product-photo-and-category-with-subcategory-batch-229-2026-11-09)). Lines of lists and offers carry **the product photo by default**, and another can be set on them.

**Which one is shown** (in the prices and offers screen, in the guided-order catalog and in the product thumbnail), in this order:
1. The photo of the **line** (of the list or the offer), if one was set.
2. The photo of the **product**.
3. If it is a **kit without a photo**, that of the **first piece (by order) that has a photo**.
4. None: the thumbnail is empty.

Removing a line's photo makes the product's show again.

| Who | What they can do |
|---|---|
| `sales.view` | **See** the photo of any product (also that of lines and offers), **even without `inventory.view`**. Other files of the product still require `inventory.view`. |
| `inventory.manage` | Upload, change or remove the **product photo** (the same person who edits the product). |
| `sales.pricelist` | Upload, change or remove the photo of the **offer**, that of its **lines** and that of the **list** lines. |

Photo rules: **JPG, PNG or WEBP** (checked by content, not by extension; price lists still also accept GIF on their line). The size limit is the file store's (10 MB by default). A photo whose longer side is over **1200 px** is **reduced to 1200 px** in its same format; if it cannot be read or reduced, it is saved as is. Removing a photo only unlinks it: the file is not deleted. Promotion photos that existed before Batch 229 were copied to the product photo where it was missing. Product import has no photo column.

The photo content is downloaded with `GET /files/{imagePublicId}`. `GET /api/v1/products/{publicId}/image` (`inventory.view` or `sales.view`) says which is the product's own photo (`imagePublicId`) and which is shown (`effectiveImagePublicId`); `POST` / `DELETE` on the same resource (`inventory.manage`) set or remove it.

## 6. The order catalog

`GET /api/v1/sales-orders/catalog?clientPublicId=<client>` (`sales.view`) feeds the guided order: the **brands** (`Product.Brand`) with active products, and per brand its **offers in effect** (cards with photo) and the **full list** of products and kits, each with the price already resolved for the client. Without `clientPublicId`, the prices of the general list and the offers that are valid without choosing a client (the all-clients ones and the `EXCLUDE` ones; see [chapter 55 §5](55-precios-especiales-y-ofertas.md)).

- Only own, active products **without a serial number**.
- Brands are grouped ignoring case; products without a brand go last (`brand = null`).
- **Offers of a brand** = the lines of published offers in effect that apply to the client (or to its chain), **one per product** (the one from the cheapest offer). An **offer kit only shows as a card**, and only while it is in some published offer in effect for the client. A **regular product in an offer** shows as a card **and also** in its brand's list, with the resolved price.
- `isPromotion` = the product is in an offer in effect for the client; `price` and `priceSource` = what will be charged (the lowest of the four candidates of section 2: `CLIENT_LIST`, `CHAIN_LIST`, `OFFER` or `GENERAL_LIST`; `chainPublicId` / `chainName` give the chain when it comes from `CHAIN_LIST`); `offerPrice` = the offer's price; `offerName`, `offerValidFrom`, `offerValidTo` = which offer and until when; `imagePublicId` = the photo already resolved (section 5); `notices[]` = the warnings (section 2) with their text ready.
- `priceSource` `NONE` = **no price**: it cannot be ordered without `sales.price`.
- **«New order» offers the same offer kits as the guided order** (Lote 234): in the classic order window, the product picker of each line brings, besides the products, the offer kits of **this catalog** for the chosen client (those of offers in effect that apply to them today), at the offer price. With no client chosen it offers no offer kit. Before, it listed any offer kit and the server rejected on save those that were not on sale. Since an offer is born published, a kit just put in an offer in effect shows in both places right away.
- Client does not exist: 404 `Cliente no encontrado.` (Client not found.); inactive client: 422 `El cliente está inactivo; no se le puede vender.` (The client is inactive; nothing can be sold to it.)
- On the order, the response of creating or editing the draft with lines carries `linePrices[]` (where each price came from and its warnings); it is not stored in the database.

## 7. Validations and messages

**Price lists.**

| Field / situation | Rule | Exact message (Spanish, as sent) | Meaning | HTTP |
|---|---|---|---|---|
| Body | Required | `El cuerpo de la solicitud es obligatorio.` | The request body is required. | 400 |
| List name | Required | `Indique el nombre de la lista de precios.` | Give the price list a name. | 400 (`name`) |
| List name | Up to 120 | `El nombre de la lista no puede pasar de 120 caracteres.` | The list name cannot exceed 120 characters. | 400 |
| Valid from | Required | `Indique desde qué fecha vale la lista.` | Say from which date the list is valid. | 400 (`validFrom`) |
| Until | Not before «from» | `La fecha «hasta» no puede ser anterior a la fecha «desde».` | «Until» cannot be earlier than «from». | 400 (`validTo`) |
| Notes | Up to 500 | `Las notas no pueden pasar de 500 caracteres.` | Notes cannot exceed 500 characters. | 400 |
| List does not exist | — | `Lista de precios no encontrada.` | Price list not found. | 404 |
| Line does not exist | — | `Renglón de la lista no encontrado.` | List line not found. | 404 |
| Deactivated list | Cannot be changed | `La lista de precios está desactivada: reactívela para cambiarla.` | The price list is deactivated: reactivate it to change it. | 422 |
| Lines | At least one | `Indique los productos y sus precios.` | Give the products and their prices. | 400 (`items`) |
| Lines | Up to 2000 | `Una lista admite como máximo 2000 renglones.` | A list admits at most 2000 lines. | 400 |
| Line without product | — | `Escoja el producto o kit de cada renglón.` | Choose the product or kit of each line. | 400 |
| Line without price | — | `Indique el precio de cada renglón.` | Give the price of each line. | 400 |
| Price | 0 or more; up to 4 decimals | `El precio no es válido.` / `El precio admite como máximo 4 decimales.` | The price is not valid. / The price admits at most 4 decimals. | 400 |
| Repeated product | — | `El producto {SKU} viene repetido.` | Product {SKU} comes repeated. | 400 |
| Pass-through client's product | Own products only | `Solo se ponen en una lista productos propios de la compañía.` | Only the company's own products go in a list. | 422 |
| Inactive product | — | `El producto {SKU} está inactivo: no se puede poner en la lista.` | Product {SKU} is inactive: it cannot go in the list. | 422 |
| Offer kit | Its price goes in an offer | `El kit {SKU} es un kit de oferta: su precio va en una oferta, no en una lista de precios.` | The kit {SKU} is an offer kit: its price goes in an offer, not in a price list. | 422 |
| Product does not exist | — | `Producto no encontrado.` | Product not found. | 404 |
| Clients | At least one when adding | `Escoja los clientes de la lista.` | Choose the clients of the list. | 400 (`clientPublicIds`) |
| Clients | Up to 2000 | `Una lista admite como máximo 2000 clientes.` | A list admits at most 2000 clients. | 400 |
| Client does not exist | — | `Cliente no encontrado.` | Client not found. | 404 |
| Inactive client | — | `El cliente está inactivo; no se le puede vender.` | The client is inactive; nothing can be sold to it. | 422 |
| Client not in the list | — | `Cliente de la lista no encontrado.` | List client not found. | 404 |
| Clients on a general list | — | `La lista aplica a todos los clientes: no lleva clientes escogidos. Desmarque «aplica a todos» para escogerlos.` | The list applies to all clients: it carries no chosen clients. Uncheck «applies to all» to choose them. | 422 |
| Making a list with clients or chains general | — | `La lista tiene clientes o cadenas escogidos: quítelos antes de hacerla general (aplica a todos).` | The list has chosen clients or chains: remove them before making it general (applies to all). | 422 |
| Chains on a general list | — | `La lista aplica a todos los clientes: no lleva cadenas escogidas. Desmarque «aplica a todos» para escogerlas.` | The list applies to all clients: it carries no chosen chains. Uncheck «applies to all» to choose them. | 422 |
| Chains | At least one when adding | `Escoja las cadenas de la lista.` | Choose the list's chains. | 400 (`chainPublicIds`) |
| Chains | Up to 500 | `Una lista admite como máximo 500 cadenas.` | A list admits at most 500 chains. | 400 |
| Chain does not exist / is not in the list | — | `Cadena no encontrada.` / `Cadena de la lista no encontrada.` | Chain not found. / List chain not found. | 404 |
| Deactivated chain | — | `La cadena está desactivada: actívela o escoja otra.` | The chain is deactivated: activate it or choose another. | 422 |
| Changing name, dates, «applies to all», clients or chains of a dedicated list | They are changed in «Special prices» on the page of the client or chain | `Esta lista es el precio especial de «{dueño}»: el nombre, las fechas y a quién aplica se cambian en «Precios especiales» de su ficha.` | This list is the special price of «{owner}»: its name, dates and whom it applies to are changed in «Special prices» on its page. | 422 |
| Publish without lines | — | `Agregue al menos un renglón antes de publicar la lista.` | Add at least one line before publishing the list. | 422 |
| Publish without clients or chains (not general) / remove the last client or chain of a published list | — | `Escoja al menos un cliente o una cadena, o marque que la lista aplica a todos los clientes.` | Choose at least one client or one chain, or mark that the list applies to all clients. | 422 |
| Publish a published list | — | `La lista ya está publicada.` | The list is already published. | 422 |
| Back to draft a draft | — | `La lista ya está en borrador.` | The list is already a draft. | 422 |
| Deactivate / reactivate what is already so | — | `La lista ya está desactivada.` / `La lista ya está activa.` | The list is already deactivated / active. | 422 |
| Overlap with another published list | No double prices | `La lista se cruza con «{otra}» en las mismas fechas y para los mismos clientes en: {SKU, …} y N más. Cambie las fechas o quite esos productos de una de las dos.` | The list overlaps with «{other}» on the same dates and for the same clients in: {SKUs} and N more. Change the dates or remove those products from one of the two. | 409 |
| Two people save at once | — | `La lista cambió al mismo tiempo. Recárguela e intente de nuevo.` | The list changed at the same time. Reload it and try again. | 409 |
| Photo without file | — | `Adjunte la foto.` | Attach the photo. | 400 (`file`) |
| List-line photo that is not an image | — | `La foto debe ser una imagen (JPG, PNG, WEBP o GIF).` | The photo must be an image (JPG, PNG, WEBP or GIF). | 400 |
| Photo too large | — | `El archivo no puede pasar de {n} MB.` | The file cannot exceed {n} MB. | 400 |

**Offers.**

| Field / situation | Rule | Exact message (Spanish, as sent) | Meaning | HTTP |
|---|---|---|---|---|
| Body | Required | `El cuerpo de la solicitud es obligatorio.` | The request body is required. | 400 |
| Offer name | Required | `Indique el nombre de la oferta.` | Give the offer a name. | 400 (`name`) |
| Offer name | Up to 120 | `El nombre de la oferta no puede pasar de 120 caracteres.` | The offer name cannot exceed 120 characters. | 400 (`name`) |
| Valid from | Required | `Indique desde qué fecha vale la oferta.` | Say from which date the offer is valid. | 400 (`validFrom`) |
| Until | Not before «from» | `La fecha «hasta» de la oferta no puede ser anterior a la fecha «desde».` | The offer's «until» date cannot be earlier than its «from» date. | 400 (`validTo`) |
| Notes | Up to 500 | `Las notas no pueden pasar de 500 caracteres.` | Notes cannot exceed 500 characters. | 400 (`notes`) |
| Shopper texts | Up to their limit | See [chapter 81 §7](81-shopper-de-la-oferta.md#7-messages-and-what-to-do) | — | 400 |
| Offer does not exist | — | `Oferta no encontrada.` | Offer not found. | 404 |
| Line does not exist | — | `Renglón de la oferta no encontrado.` | Offer line not found. | 404 |
| Client not in the offer | — | `Cliente de la oferta no encontrado.` | Offer client not found. | 404 |
| Kit does not exist (when changing it from an offer) | — | `Kit de la oferta no encontrado.` | Offer kit not found. | 404 |
| Library kit does not exist, or is not an offer kit | — | `Kit de oferta no encontrado.` | Offer kit not found. | 404 |
| Deactivated offer | Cannot be changed | `La oferta está desactivada: reactívela para cambiarla.` | The offer is deactivated: reactivate it to change it. | 422 |
| Lines | At least one | `Indique los productos y sus precios de oferta.` | Give the products and their offer prices. | 400 (`items`) |
| Lines | Up to 500 | `Una oferta admite como máximo 500 renglones.` | An offer admits at most 500 lines. | 400 (`items`) |
| Line without product | — | `Escoja el producto o kit de cada renglón.` | Choose the product or kit of each line. | 400 |
| Line without price | Required; only an offer kit that was already used may go without a price (it takes the last one) | `Indique el precio de oferta de cada renglón.` | Give the offer price of each line. | 400 |
| Price | 0 or more; up to 4 decimals | `El precio no es válido.` / `El precio admite como máximo 4 decimales.` | The price is not valid. / The price admits at most 4 decimals. | 400 (`price`) |
| Repeated product | — | `El producto {SKU} viene repetido.` | Product {SKU} comes repeated. | 400 |
| Pass-through client's product | Own products only | `Solo se ponen en una oferta productos propios de la compañía.` | Only the company's own products go in an offer. | 422 |
| Inactive product | — | `El producto {SKU} está inactivo: no se puede poner en la oferta.` | Product {SKU} is inactive: it cannot go in the offer. | 422 |
| Product does not exist | — | `Producto no encontrado.` | Product not found. | 404 |
| Clients | At least one when adding | `Escoja los clientes de la oferta.` | Choose the clients of the offer. | 400 (`clientPublicIds`) |
| Clients | Up to 2000 | `Una oferta admite como máximo 2000 clientes.` | An offer admits at most 2000 clients. | 400 |
| Client does not exist | — | `Cliente no encontrado.` | Client not found. | 404 |
| Inactive client | — | `El cliente está inactivo; no se le puede vender.` | The client is inactive; nothing can be sold to it. | 422 |
| Clients on an all-clients offer | — | `La oferta aplica a todos los clientes: no lleva clientes escogidos. Desmarque «aplica a todos» para escogerlos.` | The offer applies to all clients: it carries no chosen clients. Uncheck «applies to all» to choose them. | 422 |
| Making an offer with clients or chains «for all» | — | `La oferta tiene clientes o cadenas escogidos: quítelos antes de hacerla para todos.` | The offer has chosen clients or chains: remove them before making it for all. | 422 |
| Chains on an all-clients offer | — | `La oferta aplica a todos los clientes: no lleva cadenas escogidas. Desmarque «aplica a todos» para escogerlas.` | The offer applies to all clients: it carries no chosen chains. Uncheck «applies to all» to choose them. | 422 |
| Chains | At least one when adding | `Escoja las cadenas de la oferta.` | Choose the offer's chains. | 400 (`chainPublicIds`) |
| Chains | Up to 500 | `Una oferta admite como máximo 500 cadenas.` | An offer admits at most 500 chains. | 400 |
| Chain does not exist / is not in the offer | — | `Cadena no encontrada.` / `Cadena de la oferta no encontrada.` | Chain not found. / Offer chain not found. | 404 |
| Deactivated chain | — | `La cadena está desactivada: actívela o escoja otra.` | The chain is deactivated: activate it or choose another. | 422 |
| Offer audience | `ALL`, `INCLUDE` or `EXCLUDE` | `El público de la oferta debe ser ALL (todos), INCLUDE (solo los escogidos) o EXCLUDE (todos menos los escogidos).` | The offer's audience must be ALL (everyone), INCLUDE (only the chosen ones) or EXCLUDE (everyone except the chosen ones). | 400 |
| `appliesToAll` and `audienceMode` that do not match | — | `“Aplica a todos” no coincide con el público escogido: indique solo el público (todos, solo los escogidos o todos menos los escogidos).` | «Applies to all» does not match the chosen audience: give only the audience (everyone, only the chosen ones, or everyone except the chosen ones). | 400 |
| Changing between `INCLUDE` and `EXCLUDE` with chosen ones | — | `Quite los clientes y cadenas de la oferta antes de cambiar entre incluir y excluir.` | Remove the offer's clients and chains before switching between include and exclude. | 422 |
| Publish without lines (only an offer left as a draft before Lote 234, `POST …/publish`) | — | `Agregue al menos un renglón antes de publicar la oferta.` | Add at least one line before publishing the offer. | 422 |
| Publish an `INCLUDE` offer without clients or chains (only an offer left as a draft before Lote 234). Since Lote 234 unchecking «applies to all» is **no longer** rejected: the offer applies to no one until a client or chain is chosen (removing the last one of an `INCLUDE` is no longer allowed: next row) | — | `Escoja al menos un cliente o una cadena, o marque que la oferta aplica a todos los clientes.` | Choose at least one client or one chain, or mark that the offer applies to all clients. | 422 |
| Remove the last client or chain of an `INCLUDE` offer (`DELETE …/clients/{id}` or `…/chains/{id}`) | It would be left with no clients or chains | `Una oferta «solo para» los escogidos necesita al menos un cliente o una cadena: agregue otro antes de quitar el último, o desactive la oferta.` | An «only for» offer needs at least one client or chain: add another before removing the last, or deactivate the offer. | 409 |
| Publish a published offer | — | Not an error (Lote 234): `POST …/publish` answers the offer as it is | — | 200 |
| Back to draft a draft (`POST …/unpublish`, kept only for compatibility: the screen does not offer it) | — | `La oferta ya está en borrador.` | The offer is already a draft. | 422 |
| Deactivate / reactivate what is already so | — | `La oferta ya está desactivada.` / `La oferta ya está activa.` | The offer is already deactivated / active. | 422 |
| Two people save at once | — | `La oferta cambió al mismo tiempo. Recárguela e intente de nuevo.` | The offer changed at the same time. Reload it and try again. | 409 |
| Offer kit without price | — | `Indique el precio de oferta del kit.` | Give the kit's offer price. | 400 (`price`) |
| Offer kit without pieces | — | `Un kit necesita al menos un componente.` | A kit needs at least one component. | 400 (`components`) |
| Offer kit with a repeated SKU | — | `Ya existe un producto con ese SKU para ese dueño.` | A product with that SKU already exists for that owner. | 409 |
| Invalid kit pieces | The usual kit ones | See [06 §8b.3](06-inventario-y-almacen.md#8b3-rules-and-messages) | | 400 |
| Changing the pieces, quantities, «Not substitutable» or «Adjustable when ordering» of a kit already used in an offer (even if removed) or in an order | The composition does not change; the name does | `La composición del kit {SKU} ya no se puede cambiar porque ya se usó en una oferta o en un pedido: cree un kit nuevo con las piezas que quiera.` | The composition of kit {SKU} can no longer be changed because it was already used in an offer or an order: create a new kit with the pieces you want. | 422 |
| Changing with `PUT /offers/{id}/kits/{kit}` a kit that is not in that offer | — | `Ese kit no está en esta oferta: cámbielo desde la biblioteca de kits de oferta.` | That kit is not in this offer: change it from the offer kit library. | 422 |
| Importing products with the SKU of an offer kit | The kit is changed in the offer | `Ese SKU es un kit de oferta: no se cambia por la importación de productos, sino en Contabilidad → Precios y ofertas.` | That SKU is an offer kit: it is not changed by the product import but in Accounting → Prices and offers. | row with error (`sku`) |
| Offer or line photo without file | — | `Adjunte la foto.` | Attach the photo. | 400 (`file`) |
| Photo that is not JPG, PNG or WEBP | — | `La foto debe ser una imagen JPG, PNG o WEBP.` | The photo must be a JPG, PNG or WEBP image. | 400 (`file`) |
| Photo too large | — | `El archivo no puede pasar de {n} MB.` | The file cannot exceed {n} MB. | 400 |
| File store not configured | — | `El almacén de archivos no está configurado (Files:MasterKey); avise a soporte.` | The file store is not configured (Files:MasterKey); tell support. | 422 |

The messages of the **special prices** (`/api/v1/special-prices/…`), of the offer's audience and of deactivating a chain are complete in [chapter 55 §9](55-precios-especiales-y-ofertas.md).

**Order and permissions.**

| Field / situation | Rule | Exact message (Spanish, as sent) | Meaning | HTTP |
|---|---|---|---|---|
| Ordering an offer kit that is in no published offer in effect for the client | Only sold while it is in some published, active offer in effect that applies to the client | `El kit de oferta {SKU} no está en ninguna oferta publicada y vigente para este cliente: no se puede vender.` | The offer kit {SKU} is in no published offer in effect for this client: it cannot be sold. | 422 |
| Changing or adjusting the pieces of a kit that is not an offer kit | Substitution and «Adjustable when ordering» only apply to an offer kit | `El kit {SKU} no admite cambiar ni ajustar sus piezas al pedir: eso solo se puede en un kit de oferta.` | The kit {SKU} does not allow changing or adjusting its pieces when ordering: that is only possible on an offer kit. | 400 |
| Product with no price at all | — | `El producto {SKU} no tiene precio de venta: escriba el precio.` | Product {SKU} has no sale price: type the price. | 400 |
| Price different from the resolved one without `sales.price` | — | `Cambiar el precio exige el permiso de precios (sales.price).` | Changing the price requires the price permission (sales.price). | 403 |
| Without the permission | — | `Falta el permiso 'sales.pricelist'.` | Permission 'sales.pricelist' is missing. | 403 |
| Module off | — | `El módulo 'SALES_ORDERS' no está habilitado para esta compañía.` | Module 'SALES_ORDERS' is not enabled for this company. | 403 |

The product-photo messages (`Adjunte la foto.`, `La foto debe ser una imagen JPG, PNG o WEBP.`) also appear when uploading it from the product editor.

## 8. Statuses and transitions

**Lote 234 — offers have no draft.** An offer is born published and applies according to its dates; it is taken out of use with **Deactivate**. The «Draft» state and the Draft ↔ Published transitions in the tables below are for **price lists**; an offer is only a «Draft» if it came from before the lote (it is published with its **Publish** button).

Neither the list nor the offer **uses the status engine**: their state comes from «published» and the dates, and only publish, back to draft and deactivate are audited (logs `PRICE_LIST` and `OFFER`).

| State shown | When | Gives prices on new orders? |
|---|---|---|
| **Draft** | Not published | No |
| **Scheduled** (on the offer: «Scheduled (not started yet)») | Published, «from» is in the future | No (not yet) |
| **In effect** | Published and today falls between «from» and «until» (without «until»: from «from» onward) | Yes |
| **Expired** | Published and «until» has passed (an offer without «until» never expires) | No |
| **Deactivated** | `IsActive = 0` (any of the above) | No; cannot be changed |

Transitions of the **list** and the **offer** (the same, with the messages of section 7):

| From → to | Who | What it validates | Effect |
|---|---|---|---|
| Draft → Published | `sales.pricelist` | At least one line; chosen clients or chains if not for all (on an offer, if it is `INCLUDE`). On the list, also no overlaps with other published ones | Starts giving prices within its validity. On the offer, its offer kits can be sold (if the client receives it) |
| Published → Draft | `sales.pricelist` | That it is published | Stops giving prices to new orders; orders already placed do not change. Its offer kits leave the sale, except those that are in another offer in effect |
| Any → Deactivated | `sales.pricelist` | That it is active | Same as draft, and it cannot be edited |
| Deactivated → Active | `sales.pricelist` | That it is deactivated; on the list, if it was published, that it does not overlap with another | Returns to its previous state |

What each state blocks: a **deactivated** list or offer cannot be edited (lines, clients and chains, photos, kits) until reactivated; a **published** one can be edited (on the list, every change re-checks overlaps; on the offer, clashes only warn); draft, scheduled and expired ones do not affect prices. An **offer kit** is only sold if it is in **some** published, active offer in effect that applies to the client.

## 9. Frequently asked questions of the module

- **The salesperson sees the product as «No price» in the order.** There is no in-effect list (the client's, its chain's or the general one) or offer that carries it, and the product has no sale price. Put it in a published, in-effect list, or give the product a sale price.
- **I published the list and the order still has the old price.** Check the validity (does it start later?), that it is not draft or deactivated, and that the client is in the list if it is not general. An order already placed does not change.
- **Two prices for the same product.** The lowest always wins among the client's price, its chain's price, the offer and the general list (section 2); a special price higher than the general list is not charged and the system warns. Two lists of the same audience cannot coexist: the server rejects it with the overlap 409.
- **The offer does not show in the order.** It must be **published**, **active**, in effect today and apply to the client (all clients; the client or its chain among the included ones; or neither the client nor its chain among the excluded ones). An offer's kit only shows while the offer is valid.
- **I left «Until» blank.** The offer does not expire. Deactivate it or set a date when the promotion ends.
- **A yellow warning appeared on the offer.** It is a price warning, not an error: another offer at the same price or cheaper overlaps, or the price is higher than the general list. The lowest is charged; check it is what you wanted.
- **Removing a client (or a chain) from a published list fails.** It is the last one and the list is not general: add another or move it to draft first. On an **offer** the screen asks for confirmation («The offer will be for all clients.»): if you confirm, the offer becomes «for all»; an «only for» offer whose only chain is removed ends up for **all clients**, not for no one.
- **I cannot find the offer's kit in the order.** Check that the kit is in a published, active offer in effect that applies to the client (an offer kit is not sold outside the validity, and it does not show in Products & inventory either).
- **Where do I create a kit?** If it is assembled when ordered, in an offer: **Create a new kit**. If it must have stock in the warehouse, in Products & inventory → **New product** → «Is what you are creating a kit?» → Yes ([06 §8b](06-inventario-y-almacen.md#8b-kits-assembled-and-offer-batches-68-231-and-232-2026-11-10)).
- **How do I repeat November's offer in January?** Create the January offer and, in **Lines**, use **Use a previous kit**: pick the kit and confirm the price (the last one is suggested). The pieces are not typed again.
- **Can I change the pieces of a previous kit?** No: the composition of a kit already used does not change (what past offers and orders saw would be lost). Use **Create a new kit with these pieces** and change what you need. The price can be changed in each offer.
- **I want to sell a kit all the time.** Put it in an offer with «Until» blank (no end date).
- **The kit does not show in Products & inventory.** That is normal: an offer kit lives in the offer kit library, not in inventory. A kit with stock is an assembled kit.

All the messages above are in the [Batch 221 FAQ](faq.md#batch-221--price-lists-and-offers) (lists) , in the [Batch 229 FAQ](faq.md#batch-229--offers-as-a-separate-entity-offer-kits-and-the-product-photo) (offers, warnings and photos) and in the [Batch 231 FAQ](faq.md#batch-231--offer-kit-with-library) (offer kits and their library).

## 10. For support

- Lists: tables `PriceList`, `PriceListItem` and `PriceListClient`; EntityType `PRICE_LIST` and the permission `sales.pricelist` (section «2026-11-07 — Lote 221» of `Diseño/logistica-db-update.sql`; propagation to cloned roles with the mark `L221_SALES_PRICELIST`).
- Offers (Batch 229): tables `Offer`, `OfferItem` and `OfferClient`; EntityType `OFFER`; columns `Product.ImageFileId` (product photo) and `Product.OfferId` (kit created for an offer, with a filtered index; no longer used since Batch 231); section «2026-11-09 — Lote 229» of the same file (idempotent). No new permissions.
- Offer kits (Batch 231): column `Product.IsOfferKit` (BIT, 0 by default) and filtered index `IX_Product_OfferKit`; the section «2026-11-10 — Lote 231» of `Diseño/logistica-db-update.sql` (idempotent, no new permissions) marked the kits that had `OfferId`. `Product.OfferId` is **no longer read or written** (the column stays). The kit is still stored as a product of type `KIT`; its validity is **calculated** (see below).
- Chains and special prices (Batch 247): tables `PriceListChain` and `OfferChain`, columns `PriceList.SpecialClientId` / `SpecialChainId` (dedicated list) and `Offer.AudienceMode`; the source of each line's price is stored in `SalesOrderLine.PriceSource` and related columns. Details in [chapter 55 §12](55-precios-especiales-y-ofertas.md).
- The columns `Product.IsPromotion`, `PromoFrom`, `PromoTo` and `PromoImageFileId` are **no longer read**: they stay in the database unused (the promotion photo was copied to `ImageFileId` where it was missing). An expired «promotion» no longer blocks sales.
- Lists and offers are exposed by `PublicId` and are never deleted. Changes go to the audit log (entities `PRICE_LIST` and `OFFER`).
- Photos are files (class DOCUMENT) encrypted in the file store; they are seen with `GET /files/{publicId}`. The product photo is a file of the product; the offer's and its lines' photos are owned by the offer (`OFFER`).
- The reduction to 1200 px uses SkiaSharp; on a Linux server without its native library the photo is saved as is (not reduced).
- An offer kit "out of sale" is **calculated** (the product keeps `IsActive = 1`): it is sold while it is in some published, active offer in effect for the client, and it comes back by itself when the offer is extended or reactivated. The library (`GET /offers/kits`) lists the kits by SKU; `offerCount` says in how many active offers it is today.
- Solutions scripts: `02-kit-oferta1.sql` creates the library kit «OFERTA1» and the offer «OFERTA1» (published, for all clients, from today in Puerto Rico time, with no end date, at $41.94); `06-lista-precios-inicial.sql` no longer puts OFERTA1 in the general list. Detail in `docs/lote229-decisiones.md`.

## 11. Sale by pack on prices and own price (Batch 276, 2026-12-30)

Two new things, which go together because both depend on **which price wins**:

1. **“Sold by pack only” is a rule of the price.** Each price carries its own: the one on the product record and the one on each line of a price list or special price.
2. **The client and the chain choose which price they are given:** “Lowest price” (default) or the one on their own list.

There are no new permissions. Module `SALES_ORDERS`.

### 11.1 The rule comes from where the price comes from

- The rule says: “this product, at this price, is ordered in multiples of N units”. N is **“Units per sale pack”** and does not depend on any pack of the product.
- **The price is still per unit.** Pack of 6 at $2.00 per unit = $12.00 per pack.
- When ordering, **the rule of the winning price applies**:

| The price comes from… | Rule that applies |
|---|---|
| A line of the general list | That line's rule |
| A line of a list of the client or of its special price | That line's rule |
| A line of a list of the chain or of its special price | That line's rule |
| An offer | The one on the offer line: loose, loose or by the pack, or by pack only (since Batch 277: [section 12](#12-pack-price-on-the-offer-batch-277-2026-12-30)) |
| The product record (it is on no list) | The one on the record ([06 — Sold by pack only](06-inventario-y-almacen.md#product-packaging-2026-10-09)) |

- No exceptions: if the general list wins and that line requires a pack of 6, it is ordered 6 at a time even if the client's list does not require it. If the client's list wins and its line has no rule, it is ordered loose.
- **A price typed by hand** (with `sales.price`) does not change the rule: the rule of the price that would have won applies.
- It applies only to **sales**. An **exit notice** of that product goes out in any quantity.
- **Data that already existed.** Products that were already sold “by pack only” kept the rule with the units of their pack, and **their list lines inherited it** with the same multiple. Nobody notices the change.

### 11.2 The “By pack” column of the price list

**What it does.** It says, line by line, whether that price is sold by pack only and how many units the pack has.

**Who can.** View: `sales.view`. Change: `sales.pricelist`.

**How to use it (screen).** Accounting → Prices and offers → a list → **Lines**.
- **When adding a line**: below *Product or kit* and *Price* are the checkbox **“Sold by pack only”** and the field **“Units per sale pack”**. The field is enabled by the checkbox. When you choose the product **the rule on its record is proposed** and below it says “On orders it is ordered 6 at a time. This is the rule on the product's page; you can change it.”. You can change it or turn it off before **Add**.
- **On each line**: the **“By pack”** column has the checkbox and its quantity. Checking the box enables the quantity; it is saved when you leave the field or press Enter. Unchecking it saves right away and clears the quantity.
- On a list that cannot be edited (deactivated), the column says “Pack of 6” or “—”.
- **Export** puts the pack quantity in its column (empty if the line is sold loose).

**How to use it (API).** `sellByPack` and `salePackQty` in `POST /price-lists/{publicId}/items` and in `PATCH …/items/{itemId}`.
- What is not sent does not change. A **new** line without `sellByPack` is sold **loose**: through the API it does not inherit the rule of the record (the screen proposes that).
- `sellByPack: false` clears the quantity.
- The `PATCH` accepts the rule alone, without a price.
- Reading the list returns `sellByPack` and `salePackQty` on each line.
- **Importing and exporting price lists does not exist in the API.**

| Field | Rule | Message | In English | HTTP |
|---|---|---|---|---|
| `items[i].salePackQty` (create) or `salePackQty` (change) | With the checkbox, the quantity is required | `Indique cuántas unidades trae el paquete de venta.` | Specify how many units the sale pack contains. | 400 |
| `items[i].salePackQty` or `salePackQty` | Greater than 0, up to 3 decimals | `Las unidades del paquete de venta deben ser un número mayor que 0 (hasta 3 decimales).` | Units per sale pack must be a number greater than 0 (up to 3 decimals). | 400 |
| `items[i].sellByPack` or `sellByPack` | The quantity arrives without the checkbox, on a line sold loose (API only) | `Marque «Se vende solo por paquete» para indicar las unidades del paquete de venta.` | Check "Sold by pack only" to specify the units per sale pack. | 400 |
| `price` | The `PATCH` carries neither price nor rule | `Indique el precio de cada renglón.` | Give the price of each line. | 400 |

The screen warns about the first two before sending, with the same text, under the quantity.

![Price list: the “By pack” column with the checkbox and the quantity of each line](frontend/img/venta-paquete-precios-lista-en-escritorio.png)

### 11.3 “Lowest price” or own price

**What it does.** It is a setting on the **client** and another on the **chain**. It says which price they are given:

| Setting | What it does |
|---|---|
| **Lowest price** (default) | As always: among its list, the chain's, the offer in effect and the general list, the lowest wins (section 2) |
| **Client price** (on the client) / **Chain price** (on the chain) | If the product is on **its** list in effect, that price is charged, with its pack rule, **even if there is a lower one or an offer** |

“Its list” is any list published and in effect today that includes it: its special price or a list of chosen clients (or chains).

**Order in which the price of a product is resolved for a client:**

1. The **client** is on “Client price” and the product is on its list in effect → that price. Done.
2. Otherwise, its (active) **chain** is on “Chain price” and the product is on the chain's list in effect → that price. Done.
3. Otherwise → the **lowest** of those that apply: client list, chain list, best offer and general list. On a tie, in that order.
4. If it is on none → the price on the product record.

- The setting only changes something for products that **are** on the own list. The rest still go by the lowest.
- An expired, draft or deactivated list **does not count**: that product is resolved by the lowest.
- The origin of the price (`priceSource`) is still stored on the line: `CLIENT_LIST` or `CHAIN_LIST` when it comes from the own price.
- Clients and chains that already existed stayed on “Lowest price”: no price changed.

**Examples.** The same product, with these prices per unit:

| Case | Situation | Charged | How it is ordered |
|---|---|---|---|
| V5 | Lowest price. Client list $2.00 without a rule; general list $1.80 with a pack of 6 | $1.80, from the general list | 6 at a time |
| V5b | The same, with the client list at $1.70 | $1.70, from the client list | Loose |
| P1 | Lowest price. Its list $2.00, general $1.80, offer $1.60 | $1.60, from the offer | Loose |
| P2 | Client price, with the same prices | $2.00, from the client list. The offer does not apply to it | As its line says |
| P3 | Client price, but the product is **not** on its list | $1.60, the lowest of the rest | As the winning price says |
| P4 | Client on Lowest price, its chain on Chain price, product on the chain's list | The chain's | As the chain's line says |
| P5 | Client on Client price and chain on Chain price, product on both lists | The client's | As the client's line says |
| P6 | Client price, with its list expired or unpublished | The lowest of those that apply | As the winning price says |

**Where it is changed.** On the client record and on the chain record, at the top of the **“Special prices”** panel: [55 §14](55-precios-especiales-y-ofertas.md#14-own-price-and-sale-by-pack-on-special-prices-batch-276-2026-12-30) (client) and [53 §12](53-cadenas.md#12-chain-price-batch-276-2026-12-30) (chain). The client's requires `clients.update`; the chain's, `sales.chain`. It is **not** changed with `sales.pricelist`.

### 11.4 New warnings (they are not errors)

They arrive with code 200 and do not block saving, publishing or sending.

| Warning (code) | When | Where it shows | Text |
|---|---|---|---|
| Own price higher than the general list, on the list (`OWN_ABOVE_GENERAL`) | The client or chain that owns a special price is on own price and a line costs more than the general list in effect. It replaces `SPECIAL_ABOVE_GENERAL`, because here the higher one **is charged** | “Special prices” panel and the window of its dedicated list “Special price of …” (“List warnings”). A normal list of chosen clients or chains still warns with `SPECIAL_ABOVE_GENERAL` | `Own price higher than the general list: {SKU} at {price} and on the general list at {general}. The own price is charged, as the record says.` |
| Own price higher than the general list, on the order (`OWN_ABOVE_GENERAL`) | When quoting a product charged by own price that comes out higher than the general list | Catalog, guided order and draft | `Own price “{list}” puts {SKU} at {price}, higher than the general list ({general}): the own price is charged because the client's or chain's record says so.` |
| The offer does not apply to them (`OWN_PRICE_POLICY`) | When opening or changing an offer: there are clients or chains on own price, reached by the offer, with that product on a published list of theirs whose dates overlap what is left of the offer. One per product | Offer window, “Warnings (they do not block saving)” box | On screen: `The offer does not apply on {SKU} to these clients or chains: they are charged the price on their list, as their record says.` and below each one: “Client {name} · {price}” or “Chain {name} · {price}”. Through the API: `The offer does not apply on {SKU} to: {names}. They are charged their own price (from their list), as their record says.` (it names up to 5 and “and N more”) |

- `OWN_PRICE_POLICY` carries all of them in `ownPriceOwners[]`: `ownerKind` (`CLIENT` or `CHAIN`), `ownerPublicId`, `ownerName` and `price` (the one on their list; with several, the lowest).
- An offer that has already expired does not produce this warning.
- With own price, the order does **not** show the `TWO_OFFERS`, `OFFER_ABOVE_GENERAL` or `SPECIAL_ABOVE_GENERAL` warnings for that product: the only possible one is `OWN_ABOVE_GENERAL`.

![Offer window: the warning with the client and the chain it does not apply to and the price they are charged](frontend/img/venta-paquete-precios-oferta-en-escritorio.png)

### 11.5 The order catalog

`GET /api/v1/sales-orders/catalog?clientPublicId=…` returns the rule **already resolved for that client**, next to the price:

- `sellByPack` and `salePackQty`: the rule of the winning price (`salePackQty` empty = sold loose).
- `packQty`: with the rule, the units of the sale pack; without it, those of the product's **dispatch** pack, only as a help.
- A client that pays its own price **is not shown the offer** for that product: neither the card nor “on offer”, because it does not apply.
- The response of creating or editing the draft carries the rule in `linePrices[]` too.

How it looks when ordering: [48 §14](48-pedido-guiado.md#14-packs-and-units-products-sold-by-pack-only-batch-276-2026-12-30).

### 11.6 Frequently asked questions

- **Why does this client have to order 6 at a time and another one does not?** Because a different price wins for each, and the rule goes with the price. Look at the origin of the price on the line and at the “By pack” column of that line.
- **I set the rule on the product record and the order lets it be ordered loose.** The price is coming from a list whose line does not have the rule, or from an offer. Check “By pack” on that line.
- **Why does the offer not apply?** The client (or its chain) is on own price and has the product on its list. The offer window warns about it. For it to apply: change it to “Lowest price” or remove the product from its list.
- **The client is on “Client price” and was still charged the general list.** The product is not on its list in effect (or the list expired or is a draft). The setting only holds for what is on its list.

### 11.7 For support

- Columns `PriceListItem.SellByPack` / `SalePackQty` (`CK_PriceListItem_SalePack`), `Product.SalePackQty` (`CK_Product_SellByPack`), `Client.PricePolicy` and `ClientChain.PricePolicy` (`LOWEST` or `OWN`); section «2026-12-30 — Venta por paquete en los precios y «precio propio»» of `Diseño/logistica-db-update.sql`.
- Rules in `PriceListRules.Resolve`, `OfferRules.Resolve` (same order in both), `PricePolicyCodes` and `SalesPackRules`. The resolved price (`ResolvedPrice`) carries `SalePackQty` and `ByOwnPolicy`.
- Messages in English: `Localization/en/venta-por-paquete.json`.

## 12. Pack price on the offer (Batch 277, 2026-12-30)

Each **line** of an offer now says **how it is sold**: loose, loose or by the pack, or by pack only. The pack has its own price (“3 for $5.00”). The pack price belongs **only to offers**: price lists carry only the simple rule of [section 11](#11-sale-by-pack-on-prices-and-own-price-batch-276-2026-12-30).

There are no new permissions: view with `sales.view`, change with `sales.pricelist`. Module `SALES_ORDERS`.

### 12.1 The three ways a line is sold

| Way | What is entered | How it is sold |
|---|---|---|
| **Loose** | Only the unit price | Any quantity at that price |
| **Loose or by the pack** | Unit price and **“Pack of”** N with its price | Loose units at the unit price; **each full pack** at the pack price |
| **By pack only** | The same, with the **“By pack only”** checkbox | N at a time, at the pack price |

- **The remainder goes at the loose price.** With the unit at $2.00 and a pack of 3 for $5.00, an order of 7 is 2 packs ($10.00) and 1 loose unit ($2.00): $12.00.
- **On the order the line is a single one**, at the unit price, and the saving shows as a **pack discount**: [18 §35](18-ordenes-de-venta.md#35-pack-price-of-the-offer-the-discount-of-the-line-batch-277-2026-12-30).
- **The total price of the pack is what is stored**, to the cent. No per-unit price of the pack is stored: 3 for $5.00 gives $1.6667 per unit, and 300 × $1.6667 would be $500.01 instead of $500.00.
- **“Pack of” accepts decimals** (up to 3). Units that do not complete a pack, fractions included, go at the loose price.
- **A kit cannot have a pack price**: in an offer a kit is sold by unit only.

### 12.2 How to use it (screen)

**Accounting → Prices and offers → Offers** → an offer → **Lines**. The table has the new **“Pack price”** column, after **Offer price**:

- A line without a pack shows the **Add pack** button.
- A line with a pack says **“Pack of 3 = $5.00”** and below it “16.67% off; regularly $6.00” (or “No discount”), with a **pencil** to change it. If it is sold only that way, it has the **“By pack only”** chip.
- A kit says **“Kit: by unit only”** and has no button.

![Offer lines: the “Pack price” column with a kit, two lines “Pack of 3 = $5.00” and one “By pack only”](frontend/img/precio-paquete-oferta-ficha-en-escritorio.png)

**Add pack** or the pencil open the **“Pack price: {SKU}”** window:

1. **Unit price**: the offer price of the line. It can be changed right here.
2. **Pack of**: how many units the pack contains.
3. **Pack price** and **Discount %**: you enter one and the other is calculated for you (12.3).
4. **By pack only**: check it so that it is ordered N at a time.
5. Below, the result: “Pack of 3 = $5.00; without the discount it would be $6.00 (16.67% off).” and how it is sold: “Sold as loose units at $2.00 each or by the pack.” or “Sold by pack only: on orders it is ordered 3 at a time.”.
6. **Save** (“Pack price saved.”). **Remove pack** deletes it and the product is sold loose again (“Pack removed: the product is sold as loose units.”). Leaving the pack fields blank and saving does the same.

![The “Pack price” window with Unit price 2, Pack of 3, Pack price 5, Discount % 16.67 and the result below](frontend/img/precio-paquete-oferta-renglon-en-escritorio.png)

**When adding a product**, the **Pick a product** row has the **Add pack** button next to **Offer price**: it opens the same fields before **Add**.

**Add several products**: each checked product has its **Add pack** (or **Remove pack**) button, which unfolds **Pack of**, **Pack price**, **Discount %** and **By pack only** under its price. **Add (N)** adds the lines with their pack. If any pack is wrong, nothing is added and it says “Check the pack of: {SKU, SKU}.”.

![“Add several products to the offer”: three checked products, two with a pack of 3 (one “By pack only”) and one without a pack](frontend/img/precio-paquete-oferta-varios-en-escritorio.png)

### 12.3 Price and percentage tied together

The **discount % is a typing aid**; what is stored is the **pack price**. Entering one calculates the other:

| Case | What is entered | Result |
|---|---|---|
| O5 | Unit $2.00, pack of 3, pack price $5.00 | Discount % = 16.67 |
| O6 | Unit $2.00, pack of 3, 15% | Pack price = $5.10 |
| O7 | Unit $1.99, pack of 3, 17% | Pack price = $4.96 and the % comes back as 16.92 |

- In O7 the exact 17% would give $4.9551. The price is rounded to the cent ($4.96) and the percentage is shown again with its real value (16.92).
- If the **unit price** of a line that already has a pack changes, the pack price **does not change** (the percentage does). The only exception: a pack without a discount (at its regular price) follows the unit price.
- Without a unit price it cannot be calculated: “Enter the unit price first to calculate the pack.”.

### 12.4 How to use it (API)

The same line endpoints ([4.5](#45-how-to-use-it-api)), with new fields:

| Action | Call |
|---|---|
| Add lines with a pack | `POST /offers/{publicId}/items` `{ "items": [ { "productPublicId": "…", "price": 2, "packQty": 3, "packPrice": 5, "packOnly": false } ] }` |
| Set or change the pack of a line | `PATCH /offers/{publicId}/items/{itemId}` `{ "packQty": 3, "packPrice": 5 }` |
| Check or uncheck “By pack only” | `PATCH …/items/{itemId}` `{ "packOnly": true }` |
| Remove the pack (sold loose again) | `PATCH …/items/{itemId}` `{ "clearPack": true }` |

- What is not sent does not change. `packPrice` is the **total** price of the pack and is stored to the cent.
- The read returns, per line, `packQty`, `packPrice`, `packOnly` and, read-only, `packRegularPrice` (what those units would cost loose) and `packDiscountPct` (the real %). Without a pack they are empty.
- The order catalog (`GET /sales-orders/catalog`) and `linePrices[]` carry `packQty`, `packPrice` and `packOnly` when the winning price is that of an offer with a pack.

### 12.5 Validations and messages

All are **400**. When adding several lines the field has the `items[i].` prefix.

| Field | Rule | Message |
|---|---|---|
| `packQty` | The pack price arrives without its units | `Specify how many units the offer pack contains.` |
| `packQty` | Greater than 0, up to 3 decimals | `Units per offer pack must be a number greater than 0 (up to 3 decimals).` |
| `packPrice` | The units arrive without the pack price | `Specify the price of the offer pack.` |
| `packPrice` | Greater than 0 (also after rounding to the cent) | `The pack price must be greater than 0.` |
| `packPrice` | It cannot be higher than what its units cost loose | `The pack price ({price}) cannot be higher than the price of its {N} loose units ({regular}).` |
| `packOnly` | “By pack only” without a pack | `To sell by pack only, specify the units and the price of the pack.` |
| `packQty` | The line is a kit | `Kit {SKU} cannot have a pack price: in an offer a kit is sold by unit only.` |
| `price` | The `PATCH` carries no data at all | `Indicate the price of each line.` |

The screen warns about the first six before sending, with the same text, under the field. It also checks the percentage: “The discount % must be a number from 0 to less than 100.”.

### 12.6 The warning that a list beats the offer

**To decide which price wins, the unit price is always compared**, never the pack price. An offer with the unit at $2.00 and 3 for $5.00 **loses** against a list at $1.90 per unit, even though by the pack it would come to $1.67. Those clients are charged $1.90 and the pack does not apply.

The offer window says so in the **“Warnings (they do not block saving)”** box. It is not an error: it arrives with code 200.

| Warning (code) | When | Text |
|---|---|---|
| A list beats the unit price (`OFFER_PACK_LOSES_TO_LIST`) | A line with a pack has a unit price that does not beat the one on a published list, with dates that overlap what is left of the offer and belonging to someone the offer reaches, even though by the pack it would be cheaper. One per product | On screen: `The unit price of {SKU} in the offer does not beat the one on these lists. Their clients are charged the list price and the pack does not apply:` and below it each list: “General list {name} · {price}” or “List {name} · {price}”. Through the API: `The unit price of {SKU} in the offer ({price}) does not beat the one on: {lists}. With those lists the list price is charged and the pack of {N} for {pack price} does not apply, even though it comes to {per unit} per unit.` (it names up to 5 and “and N more”) |

- The warning carries in `lists[]` all the lists, from cheapest to most expensive: `priceListPublicId`, `name`, `isGeneral` and `price`.
- At the same price the client's or the chain's list also wins (not the general one).
- An offer that has already expired does not produce this warning.
- What to do: lower the unit price of the offer below the list's, or accept that it does not apply to those clients.

![Offer window: the warning “The unit price of … does not beat the one on these lists…” and below it “General list … · $1.90” (screenshot in Spanish)](frontend/img/precio-paquete-oferta-aviso-es-escritorio.png)

### 12.7 Which price wins: edge cases

The order of [section 11.3](#113-lowest-price-or-own-price) does not change. What is new is what happens to the pack in each case:

| Case | Situation | Result |
|---|---|---|
| O16b | Offer at $2.00 with 3 for $5.00 against a client list at $1.90 | The list wins: $1.90, **without** a pack discount. The offer window warns about it (12.6) |
| O16c | The list requires a pack of 6; an offer that sells loose wins | It is ordered loose, at the offer price. **If the offer wins, its way of selling applies** |
| — | The list wins | The list's rule applies; the offer does not take part |
| — | Two offers in effect for the same product | As always: the one with the lower unit price wins and the `TWO_OFFERS` warning appears |
| O16e | Client or chain on own price, with the product on its list, and a cheaper pack offer | The price of its list, without a discount. The offer does not apply to it (`OWN_PRICE_POLICY`) |
| O16 | Price typed by hand on the order (`sales.price` or the sales rep's adjustment) | The manual price is the price: **no** pack discount on that line |
| O16d | Offer kit | The window does not offer a pack price |
| O15 | The offer changes its pack or expires after the order | The order, its invoice and its return use the **copy** the line stored |

The table in 11.1 now reads like this for the offer: **if the price comes from an offer, the rule is that of the offer line** (loose, with a pack or by pack only).

### 12.8 Data that already existed

- Products that had **“Sold by pack only”** on their record and were in an offer (in effect, future, expired or deactivated) became **“By pack only”** in that offer, with the same units and **at the same price** (a pack without a discount). Without this they would have started to be sold loose when the offer won.
- The other lines stayed loose, as they were.
- No price or total changed.

### 12.9 Frequently asked questions

- **Why does the offer pack not apply to this client?** Because its price does not come from the offer. Three possible reasons: one of its lists or the general one has an equal or lower unit price (12.6); the client or its chain is on own price and has the product on its list; or the price of the line was typed by hand.
- **Can I enter only the percentage?** Yes: enter the % and the pack price is calculated. What is stored is the price, rounded to the cent, and the % may come back with another value (O7).
- **I checked “Sold by pack only” on the product and the offer sells it loose.** The product record no longer rules when the offer wins. Check **By pack only** on the offer line.
- **Can I give a kit a pack?** No. A kit is sold by unit only.
- **I changed the offer's pack. Do orders already placed change?** No. Each line stored the copy of the pack it was sold with.

### 12.10 For support

- Columns `OfferItem.PackQty`, `PackPrice` and `PackOnly` (`CK_OfferItem_Pack`, `CK_OfferItem_PackOnly`); section «2026-12-30 — Precio por paquete en la oferta, con descuento por renglón» of `Diseño/logistica-db-update.sql`.
- Rules in `PackPriceRules` (`FinalPack`, `PercentOf`, `PriceFromPercent`, `NoSaving`) and `OfferRules.Resolve` (`FromOffer`, `PackLosesToListMessage`). The resolved price (`ResolvedPrice`) carries `Pack`.
- Messages in English: `Localization/en/venta-por-paquete.json`.
- Batch decisions: `docs/lote277-decisiones.md`.
