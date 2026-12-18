# 79 — Emails sent: counting, limits with alerts and the Brevo account (platform)

<!-- kemi:staff -->

Requested by Luis (2026-12-17). The platform **counts every email that goes out** (per recipient), the **platform administrator** sets **limits** (for the whole platform, for one company or for one Brevo account; per day, week or month) and gets an **alert at 80% and another at 100%** in the bell and by email. The administrator also chooses the **name of the environment variable** that holds the Brevo key (a global one and, optionally, one per company). The key is **never** stored in the database or shown.

The screen is **Emails sent** (`/platform/email-usage`), in the staff web app. It opens from **System › Company settings** (the **Emails sent** button, platform administrator only) or by tapping the alert in the bell.

## 1. What it is and who it is for

- **The platform administrator** (the Teikem super administrator, not a company administrator): sees the usage of every company, creates the limits, gets the alerts and changes the name of the key variable.
- **Companies** see none of this: their administrators have no access, even with every permission of their company.
- **Support**: section 9 lists every message with its HTTP code and what to do.

## 2. Who can

| What | Who | Module |
|---|---|---|
| See the usage, the limits, the alerts and the Brevo account | Platform administrator (`PlatformAdmin` policy; a user marked “platform administrator”) | None (it belongs to the platform) |
| Create, change, turn on, turn off and delete limits | Platform administrator | None |
| Change or remove the name of the Brevo key variable | Platform administrator | None |

- There is no new company permission: it is the same rule as **New company**. Any other session gets **403**.
- The screen is not drawn either for someone who is not a platform administrator (“No permission” shows).

## 3. How it counts

| Rule | Detail |
|---|---|
| Per recipient | An email to 5 people adds **5 recipients** and **1 email**. Repeated or empty addresses do not count. |
| Which emails | **All** of the ones the platform sends: verification and password codes, portal invitations, rule notifications, client and consignee notices, consignee messages, portal notices, scheduled reports, trusted computers and networks, and the limit alert itself. |
| Type | It comes from the service that sent the email (**Type** column). One that is not recognized shows as **Other**. |
| Company | The one of the session or of the notification being processed; if there is none, the one of the sender name when that name belongs to a single company; otherwise **No company** (for example, the first sign-in code). |
| Brevo account | The name of the variable the key came from (section 7); **Brevo:ApiKey** if it came from the configuration; **SMTP** the local development mailbox. |
| What counts against the cap | Only what went out through **Brevo** (the real provider). |
| What does not count | The local development mailbox (Mailpit) and what did not go out for lack of a key: it is recorded apart under **Not counted**. |
| Failed | A send the provider rejects is recorded under **Failed** and does **not** add to the cap (the error still reaches the service that sent it, as always). |
| Test environment (TEST) | The TEST redirect (`Email:RedirectTo`) counts normally: it goes out through Brevo. The original recipients are counted. |
| What is stored | Only daily totals: no content, no addresses, no key. |
| Transparent | If counting fails, it is written to the server log and the email goes out anyway. No service changed the way it sends. |

Days follow the **UTC calendar** (the day starts at midnight UTC, which is 8:00 p.m. of the previous day in Puerto Rico).

## 4. The “Usage” tab

- **Filters**: **Dates** (Today, Yesterday, Last 7 days, This week, Last week, This month —the default—, Last month, This year or Custom with a calendar), **Group** (By day or By month), **Company** (or “No company”), **Type** and **Brevo account**. Plus the free search box.
- **Period totals**: Recipients (the ones that count), Emails, Failed and Not counted.
- **Table**: Period, Company, Account, Type, Recipients, Emails, Failed and Not counted. It sorts by any column and exports to Excel, CSV or PDF.
- The date range can be up to **400 days**.

![Usage](frontend/img/correos-enviados-consumo.png)

## 5. The “Limits” tab

Each limit has:

| Field | Values | Rule |
|---|---|---|
| Name | Text | Required, up to 100 characters, unique among the limits that were not deleted. |
| Scope | **Whole platform** (`PLATFORM`), **One company** (`TENANT`) or **One Brevo account** (`BREVO_ACCOUNT`) | Whole platform adds every company and the emails without a company. One company adds only its own. One Brevo account adds what went out with that variable, from any company. |
| Company | One of the companies | Only with “One company”. |
| Brevo account | The variable name or `Brevo:ApiKey` | Only with “One Brevo account”. |
| Period | **Day**, **Week** (Monday to Sunday) or **Month** | UTC calendar. Usage goes back to zero when the next period starts (“Resets on …” column). |
| Cap (recipients) | Whole number from 1 to 10,000,000 | For example 300 for the free Brevo plan (300 a day). |
| Status | Active or off | A limit that is off neither counts nor alerts (usage is still recorded). |

The table shows the **period usage** with a bar (green, amber from 80%, red from 100%), “X of Y”, the percentage, when it resets and the period alerts (“Alerted 80%”, “Alerted 100%”). It is changed with the pencil, turned off with the switch and deleted with the trash can (it stops showing and alerting; its alerts stay in the history; the name can be used again).

![New limit](frontend/img/correos-enviados-limite.png)

![Limits](frontend/img/correos-enviados-limites.png)

## 6. The alerts (80% and 100%)

| Rule | Detail |
|---|---|
| When | On reaching **80%** and on reaching **100%** of the cap, **only once per threshold and per period**. |
| Checked | With every email that goes out through Brevo and when a limit is **created, changed or turned on** (if a threshold is already passed when you save, the alert goes out right then). |
| Changing the cap | Recalculates without repeating or losing: if the 80% alert already went out and the cap is raised, the 80% does not go out again in the same period; if it is lowered below the usage, whatever is missing goes out. |
| Both at once | If one send crosses 80% and 100% (for example a group email), **a single alert** goes out, the 100% one; the 80% is marked **Covered**. |
| To whom | To **every active platform administrator**. |
| Through | **The bell** (in any company the administrator is in; it leads to this screen) **and an email**. |
| The email | Best effort: it uses one of the counted emails, and if Brevo has no quota left and it fails, it is recorded (“Failed”) and the bell still goes out. Without a Brevo key it shows “No email”. The alert email is counted (type “Email limit alert”) but **never** triggers another alert. |
| Language | The administrator's (Spanish or English). |
| What it says | The limit, **which company** (or “the whole platform”, or “Brevo account” and the variable name), the percentage, “is at X of Y recipients”, the period (from … to …), when it resets (UTC) and, if the limit is not for one company, **the 3 companies that sent the most** in the period. At 100% it adds that emails may stop going out if the provider runs out of quota. |

Example (English): “Emails: “Brevo diario” reached 80% (the whole platform)” — “The limit “Brevo diario” (the whole platform) is at 240 of 300 recipients (80%) this day, from 2026-12-17 to 2026-12-17. It resets on 2026-12-18 (UTC). Companies that sent the most: Advance Solutions (150), Advance Depot (60), Colavora (30).”

The **Alerts** tab lists the alerts (newest first): date, limit and what it applies to, threshold, usage at that moment, period, how many bells went out and how the email ended (**Sent**, **Failed**, **No email** or **Covered**).

![Alerts](frontend/img/correos-enviados-avisos.png)

## 7. The Brevo account (name of the key variable)

The Brevo key lives in a **server environment variable** (as always). This tab only shows and changes the **name** of that variable; never the key, never any part of it, and never whether the variable exists.

| What | Detail |
|---|---|
| Global variable | Used by every company that has no variable of its own. Empty = `Brevo:ApiKey` from the server configuration is used, as until now. |
| Variable per company | Optional: overrides the global one for that company (so a company can use another Brevo account). Empty = uses the global one. |
| Valid name | Only `Brevo__` followed by 1 to 60 letters, digits or underscores (for example `Brevo__ApiKey` or `Brevo__ApiKey_Compania2`). That way it cannot point at other server variables (`ConnectionStrings__…`, `PATH`, …). |
| When it applies | On saving, if the variable **already exists** on the server, it applies at once. A **new** variable set on the server needs the **site restarted (IIS)** for the application to see it. |
| If the variable is empty | The email goes out with `Brevo:ApiKey` from the configuration (nothing breaks). |
| Audit log | Every change of the name is recorded in the audit (only the name, never a value). |
| In the count | Every send records which account it went out with (the variable name or `Brevo:ApiKey`): that enables the limit per Brevo account. |

![Brevo account](frontend/img/correos-enviados-cuenta.png)

To set a new variable on the server: in Windows, **System Properties › Environment Variables**, under **System variables** with **New…** (name, for example `Brevo__ApiKey_Compania2`, and the key as the value); then restart the site in **IIS Manager** (or the machine). After that, in this tab, type that name on the company that will use it.

## 8. API (platform administrator only)

| Method and route | What it does |
|---|---|
| `GET /api/v1/platform/email-usage?from&to&groupBy&tenant&kind&account` | Usage (`groupBy` DAY or MONTH; `tenant` = PublicId or `none`). By default, the current month by day. |
| `GET /api/v1/platform/email-usage/limits` | Limits with their period usage, percentage, first day, reset and alerts. |
| `POST /api/v1/platform/email-usage/limits` | Create (`name`, `scope`, `tenantPublicId`, `accountKey`, `period`, `cap`, `isActive`). |
| `PUT /api/v1/platform/email-usage/limits/{publicId}` | Change (same fields). |
| `PUT /api/v1/platform/email-usage/limits/{publicId}/active` | Turn on or off (`isActive`). |
| `DELETE /api/v1/platform/email-usage/limits/{publicId}` | Delete (204). |
| `GET /api/v1/platform/email-usage/alerts?take` | Alert history (up to 500; 200 by default). |
| `GET /api/v1/platform/email-accounts` | Global name, the name of each company and the account each one uses. |
| `PUT /api/v1/platform/email-accounts/global` | Change the global name (`variable`; empty = remove). |
| `PUT /api/v1/platform/email-accounts/tenants/{publicId}` | Change a company's (empty = remove). |
| `DELETE /api/v1/platform/email-accounts/tenants/{publicId}` | Remove a company's (it goes back to the global one). |

## 9. Messages and codes

| Message | Code | When and what to do |
|---|---|---|
| “The limit name is required.” | 400 | Type a name. |
| “The limit name can have at most 100 characters.” | 400 | Shorten it. |
| “The scope is not valid: use PLATFORM (the whole platform), TENANT (one company) or BREVO_ACCOUNT (one Brevo account).” | 400 | Through the API: use one of those three. |
| “Choose the company of the limit.” | 400 | With “One company”, choose the company. |
| “Only a company limit takes a company.” | 400 | Through the API: do not send `tenantPublicId` with another scope. |
| “Enter the Brevo account of the limit (the variable name, or Brevo:ApiKey).” | 400 | With “One Brevo account”, choose the account. |
| “Only a Brevo account limit takes an account.” | 400 | Through the API: do not send `accountKey` with another scope. |
| “The period is not valid: use DAY, WEEK or MONTH.” | 400 | Through the API: use one of those three. |
| “The cap must be a whole number greater than 0.” | 400 | Type a whole number, 1 or more. |
| “The cap can be at most 10,000,000 recipients.” | 400 | Lower it. |
| “There is already a limit with that name.” | 409 | Use another name (or change the existing one). |
| “Company '…' not found.” | 404 | The company does not exist. |
| “Email limit '…' not found.” | 404 | The limit was deleted or the link is old: reload. |
| “The "from" date cannot be later than "to".” | 400 | Fix the dates. |
| “The date range can be at most 400 days.” | 400 | Use a shorter range. |
| “The grouping is not valid: use DAY (by day) or MONTH (by month).” | 400 | Through the API: use DAY or MONTH. |
| “The variable name is not valid: it must start with Brevo__ followed by 1 to 60 letters, digits or underscores (for example Brevo__ApiKey_Compania2).” | 400 | Fix the name; the screen warns before saving. |
| (no message) | 403 | You are not a platform administrator. |

## 10. Frequent cases

- **I want an alert before using up Brevo's 300 a day**: create a limit “Brevo daily”, Whole platform, Day, cap 300. It alerts at 240 and at 300.
- **Each company has its own Brevo account**: set each company's variable in the Brevo account tab and create one limit per account (scope “One Brevo account”).
- **One account for every company, but I want to know which one spends the most**: a Whole platform limit; the alert names the 3 companies that sent the most, and Usage filters by company.
- **I raised the cap after the 80% alert**: the 80% does not repeat in that period; the 100% goes out on reaching the new cap.
- **The alert says “No email”**: the server has no Brevo key (for example, the test API): only the bell went out.
- **The alert says “Failed”**: Brevo rejected the email (often because it has no quota left): the bell did go out.
- **I do not see the “Emails sent” button**: only the platform administrator sees it.
- **I changed the variable name and emails still go out with the old account**: if the variable is new on the server, the site (IIS) must be restarted. Meanwhile `Brevo:ApiKey` is used (the Account column in Usage shows it).
