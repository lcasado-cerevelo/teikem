# 68 — Seller field route: the workday in the app and the visit report

<!-- kemi:staff -->

Batch 256 (2026-12-04). The seller opens a **workday** in the mobile app, records which customers they visit and, if they want, lets the app save their path. Sales management reviews it in **Analysis → Sales analysis → «Seller route»**: which customers each seller visited, how long they stayed at each one, how many kilometers they traveled, what they sold that day and which assigned customers they have not been to. It is **staff only**: the customer portal neither shows it nor knows about it.

## 1. What it is and who it is for

- **The seller** (the person who goes out to visit customers) uses the staff mobile app, in the **Visit route** door on the Home screen.
- **Sales management** (supervisor, sales office, administration) uses the web, in the **Seller route** tab of Sales analysis.
- **A workday** is the time the seller is «out»: they open it when they leave and end it when they finish. **The app records the location only while the workday is open.** Outside the workday it sends nothing, not even in the background.
- **A visit** is a customer the seller arrived at during the workday, with the arrival time, the departure time and the spot where they were.

## 2. Permissions and module

| What | Permission | Module | Who has it by default |
|---|---|---|---|
| Open the workday, record arrivals and departures, end the workday (mobile app) | `sales.fieldtrack` («Record the visit route from the app») | Sales orders (`SALES_ORDERS`) | The Sales, Sales supervisor and Sales office roles, and the administrator. Roles already created in each company got it if they already had `sales.create` or `sales.analysis.manage` (the change only adds permissions) |
| See the «Seller route» report (web) | `sales.analysis.view` («Sales analysis: view»); `sales.analysis.manage` also works | Sales orders (`SALES_ORDERS`) | Those who already see the sales analysis (supervisor, office, administration) |

- Without `sales.fieldtrack` the **Visit route** door does **not** appear on the app Home screen, and the server answers 403 to any workday call.
- Without `sales.analysis.view` the **Seller route** tab does not appear and, if someone opens the direct link, they see «Your user can't see the seller route report. Ask your administrator (permission "Sales analysis: view").»
- The seller **only sees and touches their own workdays**: someone else's workday (or another company's) answers «Field session '…' not found.» (404), just like one that does not exist.
- The permission to use the mobile app (`mobile.use`) is also needed, as for any other door of the app.

## 3. In the app: the workday

![The app Home screen with the «Visit route» door](frontend/img/l256-app-inicio-en-light.png)

### 3.1 The two modes

When you tap **Start workday** the app asks «How do you want to record your trip?» and offers two modes:

| Mode | What the app does | When it fits |
|---|---|---|
| **Follow me** | Saves the path you travel (one point every 5 minutes or every 100 meters, whichever happens first), even with the screen off, while the workday is open. You can also tap «I arrived at a customer», and the app lets you know when you stop next to a customer. | When management wants to see the route and the real kilometers. |
| **Arrivals only** | Does not follow the path. Takes the location only when the seller taps «I arrived at a customer». | When it is enough to know which customers they went to and at what time. |

The numbers (5 minutes, 100 meters, 75 meters, 3 minutes, 50 meters) are set by the server and the app reads them on opening; today they are the ones given in this chapter.

### 3.2 First time: the privacy notice and the phone permission

![The «Your location during the workday» notice](frontend/img/l256-app-aviso-en-light.png)

- The **first time** the app shows «Your location during the workday»: what is collected, what for, when and for how long. You have to tap **Accept** to continue; with **No** the workday does not start («The workday does not start unless you accept the privacy notice.»).
- Then the phone asks for the location permission. For **Follow me** with the screen off you must choose **«Allow all the time»**. If only the permission «while the app is open» is given, the app warns «Without “Allow all the time”, your path is recorded only while the app is open.» and saves the path only while it is on screen.
- If the seller gives no permission at all: «Without location permission the workday cannot be recorded. Turn it on in the phone settings.» If they withdraw it while the workday is open, the screen says «The app has no location permission: your path is not being recorded.» with the **Grant permission** button.

### 3.3 Opening the workday

1. On the Home screen, tap **Visit route**.
2. Pick the mode and tap **Start workday**.
3. The card at the top says **Workday open**, the mode and «Since 8:05 AM». In Follow me you also see the permanent phone notice «Visit workday open» («Recording your visit route.»): it is normal and cannot be removed while the workday lasts.

Each person has **only one workday open at a time**. If they open another without ending the previous one (for example, from another phone), the previous one closes by itself at that moment and the report shows «Closed automatically».

### 3.4 «I arrived at a customer»

![Searching for the customer you arrived at](frontend/img/l256-app-llegue-en-light.png)

1. Tap **I arrived at a customer**. The app takes the seller's location at that moment.
2. In «Which customer did you arrive at?» search by number, name or phone («Number, name or phone») and **tap the customer**. Tapping it records the visit with the location of that moment.
3. The app confirms «Visit to Farmacia Norte recorded.» and the visit appears in **Today's visits**, with «Customer 1042» and the arrival time.

**The customer's location is updated.** In a manual arrival, the spot where the seller was **becomes the customer's location** (the one the app uses to suggest stops and the one the report shows). The app then says «Visit to … recorded. The customer's location was updated with the spot where you are.» and the visit carries the **Customer location updated** mark. If the customer already had a location, the app adds «You were 35 m from the customer's previous location.» and **the previous location is saved in the visit**, in case the seller picked the wrong customer or was not standing in front of the store. A customer with no location gets it with the first visit.

**Important:** today a visit **cannot be deleted or corrected from the app or from the web**. If the seller picked the wrong customer, the visit stays recorded and the customer's location was changed; the previous spot is saved in the visit («Distance to the previous location» column of the report) and whoever needs it asks the technical team. See the FAQ.

### 3.5 The «Record the visit?» suggestion (Follow me only)

![The visit suggestion and today's visits](frontend/img/l256-app-jornada-en-light.png)

If the seller **stays still** (at least 3 minutes within about 50 meters) near a customer with a known location (75 meters or less), the app asks on screen: «You arrived at Farmacia Norte. Record the visit?» with **Yes, record** and **No**.

- **Yes, record:** the visit is recorded with the source **Suggested**. It **does not change the customer's location**, which was already known. If it could not be recorded: «The visit could not be recorded. Record it with “I arrived at a customer”.»
- **No:** the app **does not ask again about that customer for 2 hours**.
- With the app open the question appears on screen; with the app in the background the phone shows a notice and, when tapped, «Visit route» opens with the question. It only works with customers that **already have a location** (so the first visit to a customer is always manual).

### 3.6 Marking the departure

In **Today's visits**, each visit without a departure has **Mark departure**. Tapping it saves the departure time (the visit shows «Arrived 9:32 AM · Left 10:05 AM»). **It is optional:** if the seller does not mark it, the report **estimates** the departure (see section 5.4) and labels it «estimated».

### 3.7 Ending the workday

Tap **End workday** and confirm in «End the workday»: «The app stops recording your location and sends anything still pending. Confirm?» (buttons **End** and **Cancel**). The app uploads what it had saved, stops recording and says «Workday ended. The app no longer records your location.»

- **Signing out of the app also ends the workday** (it uploads what is pending and closes it on the server; with no signal the sign-out is not blocked).
- If the seller **forgets to end it**, the workday stays open: the report shows it as «Open» and its minutes keep running until they end it or open another one (which closes the previous one). While it stays open, the phone keeps recording.

### 3.8 With no signal

- Path points are **saved on the phone** and uploaded in batches (every 5 minutes, when the app is opened again and when the workday ends). The screen shows «Saved points waiting to be sent: N». A batch that arrives half-way is not duplicated.
- The server **keeps accepting points and visits for a workday already closed up to 24 hours after it closed**; after that it answers «The field session was closed more than 24 hours ago: it no longer accepts points or visits.»
- Tapping **I arrived at a customer** or **Start workday** with no signal gives «No signal. Try again when you have a connection.» (with **Try again**). If the phone cannot locate the seller: «Your location could not be obtained. Step into an open area and try again.»
- If the company removed the `sales.fieldtrack` permission: «You are not allowed to record the visit route in this company.»

### 3.9 Privacy: what is saved, when and for how long

- **What:** latitude, longitude, accuracy, speed and time of each point, and the location of each arrival.
- **When:** **only while the workday is open.** When it ends (or on sign-out) the app stops recording. In «Arrivals only», only at the instant of each arrival.
- **How often:** in Follow me, one point every 5 minutes or every 100 meters (points with accuracy worse than 200 meters are discarded).
- **How long:** **path points are deleted after 60 days.** Workdays and visits **stay**: they are the record behind the report.
- **Who sees it:** whoever has `sales.analysis.view` in the company. The draft notice for sellers is in `docs/aviso-privacidad-vendedor-borrador.md` (pending legal review).

### 3.10 «Record visit (no GPS)»: a visit without tracking

To note that the seller was at a pharmacy **without turning on GPS or opening a workday** (for example, with no location signal, or because they don't want to be followed). Same permission (`sales.fieldtrack`) and module as the rest of the route. **It doesn't ask for location permission, doesn't start tracking and doesn't change the customer's location.**

![«Record visit»: the customer, when they arrived and whether they left](frontend/img/l5sr-app-registrar-hace-30-en-claro.png)

1. In **Visit route** tap **Record visit (no GPS)** (it shows with or without an open workday; with none, under «Visits without tracking»).
2. Search for and tap the customer (the same search as «I arrived at a customer»).
3. **When did you arrive?** Now, 15 min ago, 30 min ago or 60 min ago (Now by default). **Have you left?** «I'm still here» (default; the departure is marked later with **Mark departure**) or «I left (now)» (only if the arrival was not «Now»).
4. **Record.** The app says «Visit to {customer} recorded without tracking.» and the visit shows the **No tracking** badge.

Where the visit goes:

- **With an open workday** (Follow me or Arrivals only): to that workday, without a location (it doesn't cut the path or count in the km).
- **With no open workday:** to the seller's **«No tracking»** workday for that day, which the system creates already closed (it never opens or records anything) and which runs from the first arrival to the last departure (or arrival) of that day. With no open workday, the screen lists **today's visits without tracking** with their **Mark departure**.

The arrival can be up to 24 hours ago. Retrying the same visit (same customer and same time) doesn't duplicate it. Endpoints: `POST api/v1/sales-field/visits` (`{clientId, arrivedAtUtc?, leftAtUtc?, note?}`), `GET api/v1/sales-field/visits/untracked` (today's) and `POST api/v1/sales-field/visits/{visitId}/leave` (the departure without naming the workday). The date and times are corrected with **Fix times** (3.11).

### 3.11 Visit duration and «Fix times»

Each of today's visits shows its **duration** and where it comes from: **Measured** (the seller marked the arrival and the departure), **Estimated** (the departure was not marked: the system estimated it, see 5.4) or **Adjusted by hand** (the seller corrected the times). A visit with no departure and nothing to estimate it with shows no duration.

![«Fix date and times» of a visit](frontend/img/vr-app-corregir-en-claro.png)

If the date or the times are wrong (they arrived before opening the app, forgot to mark the departure, the phone had another time), on the visit card tap **Fix times**:

1. The sheet comes **filled in** with what was recorded: **Visit date** (with the calendar icon; tapping the empty field opens the calendar), **Arrival time** and **Departure time** (with the clock icon; they can also be typed as HH:MM). If the visit is still open, the departure comes empty: leave it empty if you are still at the client.
2. Change only what is needed and tap **Save times**. The app says «Visit times corrected.» and the visit becomes **Adjusted by hand** (the before and after stay in the audit log).

Rules: the departure cannot be before the arrival, neither can be in the future and a visit lasts at most **24 hours**. In a tracked workday (Follow me or Arrivals only) the arrival must fall within the workday; in an **untracked** visit the day can change (it moves to that day's «No tracking» workday). Only **your own** visits can be corrected. Endpoint: `PATCH api/v1/sales-field/visits/{visitId}` (`{arrivedAtUtc?, leftAtUtc?}`).

**The order linked to the visit:** the order the seller takes during a visit is **linked to it**. If the app does not say which one, when the order is requested it links itself to that day's visit to **that client** that had already started (first the one still open; if not, the most recent one). A phone or office order, with no visit, stays without a visit. This way the report counts **visits with and without a sale** and the duration per order.

## 4. On the web: the «Seller route» report

**Where:** menu **Analysis → Sales analysis**, tab **Seller route** (direct link `?tab=field`). It is read-only.

![The «Seller route» tab](frontend/img/l256-web-en-claro.png)

### 4.1 Filters and buttons

| Filter or button | What it does |
|---|---|
| **Period** | By default, the last 7 days. It can be up to 366 days. «Choose both dates of the period.» if one is missing; «The "from" date can't be later than "to".» if they are reversed |
| **Seller** | «All sellers» or one (the ones who had workdays in the last year appear) |
| **Sales route** | «All routes» or one sales route |
| **Clear** | Goes back to the last 7 days and to «all» |
| **Export to Excel** | A file «Seller route {from} to {to}» with three sheets: «Workdays», «Visits in the period» and «Coverage» |
| **Print** | Prints the tab with the title «Seller route» and the period |

### 4.2 Period totals

A row of cards with: **Workdays**, **Sellers**, **Visits**, **Distinct clients** (a client visited in two workdays counts once), **Client locations updated**, **Km traveled**, **Time in the field**, **Time in visits**, **Travel time**, **Sales orders** and **Total sold**.

### 4.3 «Workdays» table

One row per workday the seller opened. Tap a row (or the arrow) to open its detail.

| Column | What it says |
|---|---|
| Date | The company day the workday started |
| Seller | Who opened it |
| Route | The seller's sales route |
| Mode | «Follow me», «Arrivals only» or «No tracking» (the day's workday with the visits recorded without GPS or an open workday) |
| Start | Time it was opened |
| End | Time it was ended, or **Open** if it is still open |
| Visits | How many visits it has |
| Clients | Distinct clients visited |
| Locations updated | In how many visits the client's location was updated |
| Km | Kilometers traveled (with «approx.» when no path was recorded) |
| In the field | Minutes from the start to the end of the workday |
| In visits | Sum of how long each visit lasted (with the «estimated» mark if any departure was not marked) |
| Travel | What is left: minutes in the field minus minutes in visits |
| Orders | How many sales orders the seller captured that day |
| Total sold | The total of those orders |

**The table adapts to the screen width (Batch 278, 2026-12-30).** With all its columns the table needs about 1,320 px and on a laptop it ran off the screen. It now has three shapes, depending on the panel width:

| Shape | When | What you see |
|---|---|---|
| **Full** | Panel of 1,400 px or more | All the columns above |
| **Compact** | Panel of 860 to 1,399 px (a laptop) | The start and end time go **under the date** and the route **under the seller**. **Clients**, **Locations updated** and **Travel** are not in the table: you see them when you open the workday |
| **Cards** | Panel under 860 px (phone) | One card per workday, with all the data |

- **Export** always carries every column, in any of the three shapes.
- The **visits** table in the workday detail (section 4.4) does the same: in the compact shape, the chain and the route go under the client, the duration source under the duration, the minutes since the previous one under the kilometers and the order numbers under the order count.

### 4.4 Workday detail

![The workday detail, with the map and the visits](frontend/img/l256-web-detalle.png)

- **Summary:** mode, route, start, end (with «Closed by the seller» or «Closed automatically»), visits and clients, locations updated, km, minutes in the field, in visits and of travel, and the day's orders.
- **Map:** the path traveled (line) and the visits numbered in order of arrival. If the path has more than 1,500 points, the map shows a selection («The map shows N of the M path points.»). An «Arrivals only» workday has no path («"Arrivals only" workday: the path isn't recorded, only the location of each visit.»); a Follow me one with no points says «This workday has no path points: the app didn't send them or they were already deleted (they are kept 60 days).»
- **Visits without tracking:** they have no location, so they **aren't shown on the map**; they are listed in the table with **No tracking** in the Source column, without distance or km, and their **duration only appears if the departure was marked** (it is never estimated). Below the map: «Visits without tracking not shown on the map: N.» A «No tracking» workday shows no map: «"No tracking" workday: the visits were recorded without GPS; there is no path or location to draw.»

![A «No tracking» workday in the report](frontend/img/l5sr-web-sin-rastreo-en-claro.png)

- **Visits:** one row per visit.

| Column | What it says |
|---|---|
| # | The order of arrival |
| Client | Code and name |
| Chain | The client's chain, if any |
| Client route | The client's sales route |
| Arrival | Arrival time |
| Departure | Departure time (with «estimated» if the seller did not mark it) |
| Duration | Minutes between arrival and departure |
| Distance to the previous location | How many meters from the location the client had the seller was on arriving; «-» if the client had no location |
| Source | «Manual» (the seller tapped «I arrived at a customer»), «Suggested» (the app suggested it and the seller said Yes) or «No tracking» (recorded without GPS) |
| Location updated | «Yes» if the visit changed the client's location (the manual ones), «No» if not (the suggested ones) |
| Km from the previous one | Kilometers since the previous visit (or since the start) |
| Min from the previous one | Minutes since the previous visit |
| Orders | The seller's orders to that client that day |
| Total | The total of those orders |
| Note | The visit note, if any |

### 4.5 Client coverage

![The client coverage](frontend/img/l256-web-cobertura.png)

For each seller, how many clients they **have assigned** (through their sales rep: the client with that rep) and how many of them they **visited** in the period, how many are **missing** and the **coverage** percentage; «Other clients visited» are visits to clients that are not in their portfolio. Below, **Clients not visited** lists the assigned ones they did not visit, with their **last visit** (never visited first) and whether they have a **known location**. Coverage is **not filtered by route**. If nobody has assigned clients or visits: «No seller has assigned clients or visits in the period.»

### 4.6 Duration, orders and visits with and without a sale

In the period cards: **Average per visit**, **Visits with a sale** and **Visits without a sale** (besides «Time in visits», which is the time at clients). In the «Workdays» table: **Average per visit**, **With sale** and **No sale**. In the workday detail, each visit has its **Duration**, the **Duration source** (Measured, Estimated or Adjusted by hand, with its explanation when hovering), the **Orders** («No sale» if there were none) and the **Order numbers**. The Excel file has the same: in «Workdays» the columns «Visits with a sale», «Visits without a sale» and «Average min per visit»; in «Period visits», «Duration source» and «Order numbers».

![Workday detail with the duration, its source and the orders of each visit](frontend/img/vr-duracion-en-claro.png)

### 4.7 Purchase frequency

**Where:** **Analysis → Sales analysis**, tab **Purchase frequency** (`?tab=frequency`; the window in `?months=`). Permission `sales.analysis.view` (or `.manage`) and the sales orders module.

For each active client with some purchase: **Purchases** in the window, **Average between purchases** («Every N days»; **Not enough data** if they bought on fewer than two different days in the window), **Last purchase** (of any date), **Days since last purchase** (with **Due** if it has gone longer without buying than its average), **Total purchased (before tax)** and **Where they come from** (Teikem or «N in Teikem · M from history»). At the top, the **Window** (3, 6 or 12 months; 6 by default) and the **Route**; the search box filters by code or name; the cards add up the clients, those with an average, those **due to buy** and the total. Those that have gone longest without buying come first. The table can be exported (CSV, PDF and Excel). Whoever does not have `sales.viewall` only sees their clients (assigned to their rep or with orders of theirs) and the screen says so.

![The «Purchase frequency» tab](frontend/img/vr-frecuencia-en-claro.png)

**On the client record** (Catalog → Clients) there is the **Purchase frequency** panel, for information only, with the same 3, 6 or 12 months selector. Whoever has `sales.view` or Sales analysis sees it. Endpoints: `GET api/v1/clients/{id}/purchase-frequency?months=3|6|12`, `POST api/v1/sales-analysis/purchase-frequency` (several clients: `{clientIds, months}`) and `GET api/v1/sales-analysis/purchase-frequency?months=&salesRouteId=` (the list).

![The «Purchase frequency» panel on the client record](frontend/img/vr-frecuencia-ficha-en-claro.png)

## 5. Definitions: how each number is calculated

### 5.1 Kilometers

- **With a recorded path (Follow me):** the legs between points are added up. A leg that would require more than 150 km/h is taken as a GPS jump and is **not counted**.
- **Without a path (Arrivals only, or a workday with no points):** the kilometers are **approximate**: the straight line between the start point, each visit (in order) and the end point. It shows the «approx.» mark and, on hover, «No recorded path: straight-line kilometers between the start, the visits and the end.» With fewer than two known points there are no km («-»).

### 5.2 Minutes

- **In the field:** from the start to the end of the workday (if still open, until now).
- **In visits:** the sum of how long each visit lasted (arrival to departure), never above the minutes in the field.
- **Travel:** minutes in the field minus minutes in visits.

### 5.3 The seller's orders that day

These are the **sales orders that person captured** (the person listed as who requested the order) and that were requested **on the same company day** as the workday. **Drafts and cancelled orders do not count.** The total is subtotal + tax + shipping + shipping tax. If the seller had two workdays that day, each order counts **only once**, in the workday that had already started at the time of the order. In the detail, each order goes to the visit to **that client** that had already started. It is a reference for management: it does not prove the order was made during that visit.

### 5.4 «Estimated» duration

If the seller does not mark the departure, the system **estimates** it:

- **With a path (Follow me):** the last consecutive point, after the arrival, that was within 150 meters of the visit point; if the first point is already far, the time of that point.
- **Without a path:** the arrival time of the next visit or, if there is none, the end of the workday.
- Never before the arrival nor after the next arrival or the end. If there is nothing to estimate with, the visit stays without departure or duration.

In the report the **estimated** mark appears (in Excel, «Estimated departure» and «With estimated departures»).

### 5.5 Duration source

One single rule for the app, the report and the Excel file: **Measured** = there is a marked departure and the times were not corrected; **Adjusted by hand** = the seller corrected the times and the visit has a departure; **Estimated** = no marked departure, with the rule in 5.4 (if they corrected only the arrival and the departure is still estimated, it shows «Estimated»). The arrival is marked by the seller («I arrived at a customer») or suggested by the app when it detects a 3-minute stop within 50 meters near a client with a location (within 75 meters) and the seller says Yes. The duration is not stored: it is always calculated when queried.

### 5.6 Purchase frequency: what counts

- **Teikem orders:** the requested ones (Requested, Partial or Shipped; not drafts or cancelled orders), by the day they were requested. An **addition** (complementary order of a modification) adds to the total but is not another purchase. Amount: subtotal + shipping, before tax.
- **History imported from QuickBooks** (the one in Sales analysis): each sales document (date and number; not credit memos) with a positive amount is a purchase. To avoid counting the same thing twice, the history counts **only before** the analysis cutoff date and never from the client's **first order in Teikem** (whichever comes first).
- **Window:** the last 3, 6 or 12 months including today. **Average between purchases** = days between the first and the last purchase of the window divided by the purchases minus one, counting **different days** (two orders the same day are one day). **Days since last purchase** = from the last purchase of any date to today.
- **Who sees what:** the frequency is a **client** figure: per client and per batch it counts all its orders, from any seller, for whoever has `sales.view` or Sales analysis (it does not show other people's orders, only the totals). The Sales analysis list respects `sales.viewall`.

## 6. Error messages and notices

Server messages appear in the language of the screen (in English they are translated). Each line gives the exact message in Spanish and its HTTP code.

### 6.1 For the seller (app and `api/v1/sales-field`)

| Message | HTTP code | When |
|---|---|---|
| `El modo de la jornada debe ser TRACK (persígueme) o CHECKIN (solo llegadas).` | 400 | Opening the workday with a mode that is neither of the two |
| `La ubicación no es válida: la latitud va de -90 a 90 y la longitud de -180 a 180.` | 400 | Coordinates out of range, not numeric or (0, 0) |
| `La ubicación es obligatoria (latitud y longitud).` | 400 | Latitude or longitude missing (in the visit, or only one of the two when opening or closing) |
| `Máximo 200 puntos por envío.` | 400 | A batch of points with more than 200 |
| `El origen de la visita debe ser MANUAL o SUGGESTED.` | 400 | Visit source other than the two |
| `La nota de la visita admite hasta 500 caracteres.` | 400 | Note longer than 500 characters |
| `Escoge el cliente de la visita.` | 400 | The visit arrives without a client |
| `La hora de llegada no puede ser futura.` | 400 | Arrival time more than 5 minutes ahead (phone clock set wrong) |
| `La hora de llegada debe caer dentro de la jornada.` | 400 | Arrival before the start or after the end of the workday |
| `La hora de llegada de una visita sin rastreo puede ser de hasta 24 horas atrás.` | 400 | «Record visit» (no GPS) with an arrival more than 24 hours ago |
| `La hora de salida no puede ser anterior a la llegada.` | 400 | Departure marked before the arrival |
| `La hora de salida no puede ser futura.` | 400 | Departure time more than 5 minutes ahead |
| `La jornada ya está cerrada.` | 409 | Recording an arrival «now» in a workday already ended |
| `La jornada se cerró hace más de 24 horas: ya no recibe puntos ni visitas.` | 409 | Uploading points, visits or departures to a workday closed more than 24 hours ago |
| `Ya se marcó la salida de esta visita.` | 409 | Marking the departure of a visit that already has one |
| `Ya tienes una jornada abierta. Vuelve a intentarlo.` | 409 | Two devices opened a workday at the same time; repeating is enough |
| `Jornada '…' no encontrada.` | 404 | The workday does not exist or is not that person's |
| `Visita '…' no encontrada.` | 404 | The visit does not exist in that workday |
| `Cliente '…' no encontrado.` | 404 | The visit's client does not exist or is deactivated |
| `Una visita puede durar a lo sumo 24 horas: revisa la fecha y las horas de llegada y salida.` | 400 | «Fix times» with more than 24 hours between arrival and departure |
| `Indica la nueva hora de llegada o de salida de la visita.` | 400 | «Fix times» with neither of the two times |
| `La visita indicada no es de este cliente o no es tuya.` | 400 | The app sent with the order a visit of another client or another person |
| `No tiene permiso para esta acción.` | 403 | The `sales.fieldtrack` permission is missing |
| `El módulo 'SALES_ORDERS' no está habilitado para esta compañía.` | 403 | The company does not have the sales orders module (`module_disabled`) |

The app's own notices (not from the server): «No signal. Try again when you have a connection.», «Your location could not be obtained. Step into an open area and try again.», «Without location permission the workday cannot be recorded. Turn it on in the phone settings.», «The app has no location permission: your path is not being recorded.», «You are not allowed to record the visit route in this company.», «The visit could not be recorded. Record it with “I arrived at a customer”.» and «The workday does not start unless you accept the privacy notice.»

### 6.2 For management (report, `api/v1/sales-analysis/field/*`)

| Message | HTTP code | When |
|---|---|---|
| `La fecha «desde» no puede ser posterior a «hasta».` | 400 | Period with the dates reversed |
| `El período del informe puede ser de hasta 366 días.` | 400 | Period longer than 366 days |
| `La ventana de la frecuencia de compra debe ser de 3, 6 o 12 meses.` | 400 | Purchase frequency with another window |
| `Se pueden consultar hasta 500 clientes a la vez.` | 400 | Frequency of several clients with more than 500 |
| `Indica al menos un cliente.` | 400 | Frequency of several clients with none |
| `Jornada '…' no encontrada.` | 404 | The detail of a workday that does not exist or belongs to another company |
| `No tiene permiso para esta acción.` | 403 | `sales.analysis.view` (or `sales.analysis.manage`) is missing |
| `El módulo 'SALES_ORDERS' no está habilitado para esta compañía.` | 403 | The company does not have the module (`module_disabled`) |

## 7. Common cases

- **«Visit route» does not appear on the app Home screen:** `sales.fieldtrack` (or `mobile.use`) is missing, or the company does not have the sales orders module. Ask the administrator for the permission.
- **The «Seller route» tab does not appear on the web:** `sales.analysis.view` is missing.
- **The seller's workday shows «Open» from yesterday:** they forgot to end it. It closes when they end it, when they open another or when they sign out of the app.
- **The report has no path although it was Follow me:** the phone did not give the «all the time» permission and the app was closed, or there was no signal and the points will be uploaded when the app is opened, or 60 days have already passed.
- **A client appears in a strange place on the map:** its location is updated on every manual arrival; if the seller recorded the arrival far from the store, the location stayed there. The previous one is saved in the visit.
- **The sum of orders does not match Sales:** the report counts the ones the seller captured that day, without drafts or cancelled ones; see 5.3.

## 8. What it does not do

- **There is no tracking outside the workday.** With no workday open, no location is saved.
- **There is no deleting visits** from the screen (today the technical team does it). The times can be corrected (3.11).
- **It shows nothing of this to customers or the portal:** it is staff only.
- **iPhone in the background:** recording with the screen off on iPhone is pending; the batch configuration is the Android one.
- **The report is an invented, detailed one:** the real report management uses will be synchronized once it is received (pending).
- **It sends no emails or notices:** the workday generates no email.
