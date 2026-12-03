# 60 — Preferred language: each person reads their emails and notices in their own language

<!-- kemi:staff -->

> **English edition.** Translation of the Spanish chapter [`../60-idioma-preferido.md`](../60-idioma-preferido.md) (Phases F2 and F2b of the bilingual messages plan, 2026-12-02). The Spanish manual is the reference. Email subjects are quoted in both languages.

Phases F2 and F2b of the bilingual messages plan (2026-12-02). The system **remembers each person's language** (Spanish or English) and uses it for what that person reads without having the screen open: the emails about access to their account, summaries and notices. An email or a notice comes out **in the language of the person who will read it**, not in the language of the person who triggered it. What is sent to a client comes out in the **client's** language («Language of notices»), even if a portal person with another language reads it: for example, the «{consignee} wrote to you» email (section 4).

> **Since F2b nobody is left without a language** (Luis's decision, 2026-12-02). Every person (staff, portal or driver), every client and every company always has a language: `es` or `en`. When a person, a client or a driver is created without stating a language, it takes **the company's** (in the portal invitation, the client's); a new company with no language is born in Spanish. Whoever has the permission can change a client's language from the client record (section 5).
>
> *Chapter audited against the code on 2026-12-02.* What F2 said that clashes with this is corrected in this chapter.

> **What did not change.** On screen, **what you chose in that browser or device** always rules. What the system remembers does not override it. Server errors already came out in the language of the screen since phase F1: see [chapter 59](59-idioma-de-los-mensajes.md).

> **What is not in this phase.** Announcements (notices a person sends) were done in phase F6: see [chapter 64](64-anuncios-bilingues.md). Kemi and the FAQ in English were done in phase F7 ([chapter 65](65-kemi-y-faq-en-ingles.md)) and the es/en parity of the screens in phase F8 ([chapter 66](66-paridad-de-idiomas-del-frontend.md)). The seeded names of reports, indicators, charts and roles were done in phase F5: see [chapter 63](63-nombres-de-sistema-bilingues.md). Scheduled reports, CSV files, job results and notice skip reasons were done in phase F3: see [chapter 61](61-informes-csv-y-resultados-bilingues.md). Driver notices, status history comments and import results were done in phase F4: see [chapter 62](62-avisos-al-chofer-historial-e-importaciones-bilingues.md). Emails and notices **already saved** stay in the language in which they were written.

Every error message is in the [FAQ](faq.md#preferred-language-f2). Decisions and tests of the batch: [mensajes-f2-decisiones.md](../../mensajes-f2-decisiones.md) (Spanish).

## 1. What it does and who can

- **What it does:** saves the person's language on the server when they choose a language with the screen selector. Every person is born with one (the one given when they are created or, if none, the company's). With that data, what is sent to them by email is written in their language.
- **Who can / permission:**
  - **Their own language:** anyone with a session: company staff, client portal users, drivers and people using the warehouse devices. No special permission. **Nobody else changes another person's (user's) language**; it can only be given when the person is created (section 2b).
  - **A client's language** («Language of the notices» in the portal, «Language of notices» on the staff web):
    - **From the portal:** only the client's people with portal role **Client admin** (`CLIENT_ADMIN`) or **Operator** (`CLIENT_OPERATOR`). Those with role **Read only** see the read-only screen, with the notice «Your role is read-only: you can see the notices but not change them.» and the buttons disabled; if they call the API, it answers 403 (section 7). The consignee with their own access does not see the «My consignees» card.
    - **From the staff web:** whoever has permission `clients.update` (module `CATALOG`). Among the role templates, the **company administrator** (TenantAdmin) and the **Sales supervisor** have it; so does the platform administrator, and any role that is given that permission.
  - **The company's language** («Default language»): whoever has `admin.tenant`; when creating a new company, the platform administrator.
  - **No new permission and no new module** in F2b: those of each screen are used.
- **Where you see it:** in the language selector of each screen (section 2) and in the language of the emails you receive (section 4).

## 2. How to choose the language

| Screen | Where the selector is |
|---|---|
| Staff web | **Language** in the header (shows `ES` or `EN`): choose **Español** or **English** |
| Client portal (client app) | **Settings → Language**: **Español** or **English** |
| Mobile app (drivers and staff) | **Profile → Language** screen |
| Warehouse devices | **ES** and **EN** buttons on the sign-in screen (when choosing the company and when choosing the user) and at the bottom of the home screen, above «Sign out». Before this phase these devices had no selector |

When you choose the language, the screen changes **right then**, it is remembered in that browser or device and, if a session is open, it is also saved in your account. If you have not signed in yet, it is saved when you do. If there is no network at that moment no notice appears: the change stays pending and is sent on the next change or the next time you sign in.

### Which language a newly created person has

Since F2b signing in **no longer saves** the screen's language: the person already has one from the moment they were created. A new account takes, in this order:

1. The language chosen in the **Language** field of the sign-up form (section 2b).
2. If none was chosen: the **client's** (only a new portal account); otherwise **the company's** it is created for.
3. If there is no valid company: Spanish.

When you sign in (and when the session is renewed) the saved language is returned. **Only as a safety net**, if inconsistent data left the account without a valid `es`/`en`, it is repaired with the language of the session's company; if there is none either, with the browser's (when the request carries it); otherwise Spanish. A valid language is never changed.

On screen, **the language chosen in that browser or device** still rules (section 3).

## 2b. Where the language is given when creating

The **Language** field (Español / English) comes **already chosen with the company's** (in the portal invitation, with the client's; in «New company» the field is called **Default language** and comes set to Español). If you do not touch it, the server sets that same one; if you change it, the one you chose is saved.

| Screen | Field | Preselected | Permission |
|---|---|---|---|
| System → Roles & users → Users tab → **New user** | **Language** | The active company's | `admin.users` |
| Client record → Portal users → **Invite user** | **Language** | The client's | `portalusers.manage` (module `CLIENT_PORTAL`) |
| Lists → Drivers & rates → **New driver** | **Language** | The company's | `fleet.manage` (module `LTL_GROUND`) |
| System → Tenant settings, **New company** button (platform administrator) | **Default language** | Español | Platform administrator (with a recent two-step verification) |
| Lists → Clients & contracts (the client list), **New client** button | No field on screen: the client is born with the company's language | — | `clients.create` |

If the user's or invitation's email **already belongs to an existing person**, **their language is not touched**: the field only counts for a new account.

![New user: the Language field comes with the company's language](../frontend/img/f2b-usuario-nuevo-light.png)

The service user created with an integration is born with its company's language.

## 3. New computer or device, and several devices

This is the rule that raises the most questions:

| Situation | Which language you see on screen |
|---|---|
| This browser **already has** a chosen language (you chose it here before) | **This browser's.** What is saved in the account does not change it |
| This browser **has no** choice (new computer, new browser, cleared data) | **The one saved in your account**, from the moment you sign in |
| Rare case: inconsistent data left the account without a valid language | It is repaired on sign-in (section 2): with the company's, otherwise the browser's, otherwise Spanish. **What was chosen on the device always wins on screen** |

Someone who uses one computer in Spanish and another in English keeps doing so: each one keeps its choice. The account saves **the last language chosen** and that is the one used for emails.

When the saved language is applied in a new browser or device:
- **Staff web:** it is fixed as the browser's own choice **only if it differs** from the language the browser already had. If they match (for example, the account saves Spanish and the browser already started in Spanish), nothing is saved and that browser **still has no choice of its own**: next time it signs in it will again take the account's language.
- **Client app (portal):** it **always** fixes it as that device's own choice.
- **Mobile app and warehouse devices:** it is applied without fixing it: it still counts as a device with no choice.

![New browser: it signs in and the screen starts in English because the account saves English](../frontend/img/p4-idioma-navegador-nuevo-en.png)

![Browser with Spanish chosen: the account saves English but the screen stays in Spanish](../frontend/img/p4-idioma-eleccion-local-es.png)

## 4. Which language each email uses

Each email comes out **entirely in one language**, with the same content, the same links and the same validity periods in both. Who triggers it decides which:

| Email (subject in Spanish / in English) | Who triggers it | Language |
|---|---|---|
| First-sign-in verification code («Su código de verificación de Teikem» / «Your Teikem verification code») | You, when signing in for the first time | The language of your screen at that moment |
| Reset password («Restablecer su contraseña de Teikem» / «Reset your Teikem password») | You, with «Forgot your password?» | The language of your screen at that moment |
| Account locked («Su cuenta se bloqueó temporalmente» / «Your account was temporarily locked») | Whoever tried to sign in with that account and failed several times | That request's |
| Confirm this computer («Confirme esta computadora para entrar» / «Confirm this computer to sign in») | Whoever signed in with the password from a computer that is not recognized | That request's |
| Two-step verification reset («Su verificación en dos pasos de Teikem fue reiniciada» / «Your Teikem two-step verification was reset») | A staff administrator who resets the verification of **another staff person** (System → Roles & users; `DELETE /api/v1/users/{id}/mfa`, permission `admin.users`). **This email is sent only in that case**: resetting the verification of a **portal** person (client record → Portal users; `POST /api/v1/clients/{publicId}/portal-users/{id}/reset-mfa`) **sends no email** | **The language of the person whose verification was reset** (their saved language; if none, the company's). Never the administrator's |
| Portal invitation («Lo invitaron al portal de clientes» / «You were invited to the client portal») | An administrator, or the client | **The invitee's** (their saved language); if they have none yet, the client's; otherwise the company's. Never the language of whoever invites |
| A consignee wrote to the client («{consignatario} le escribió» / «{consignee} wrote to you») | A consignee with their own access who sends a message to the client. It goes to the portal people with role **Client admin** or **Operator** (active) | **The client's** («Language of notices», `Client.NoticeLang`), **not** each person's: all recipients get it in the same language even if one of them has another saved in their account |

Details worth knowing:
- If **someone else** triggers the email (an administrator invites or resets verification), their language is **never** used: the recipient's is (in «{consignee} wrote to you», the recipient is the client and its language rules).
- The «Confirm this computer» email in English names the browser in English («Chrome on Windows», «Browser»). What the list of trusted computers shows on screen does not change.
- Proper names and numbers (the company, the client, the code, the address) come out the same in both languages.
- If you request the email from an integration or with `curl`, without sending a language, the email comes out in Spanish even if your account saves English. From the screens this does not happen: they always send their language.

## 5. Notices and summaries: the recipient's language

| What | Language |
|---|---|
| **Client summary** (COD remittances, invoices, daily summary) | The **client's**: the one on their record as «Language of notices» (`Client.NoticeLang`, it always has one). No longer the company's alone nor that of whoever triggered the facts |
| **Notices to users** (bell, email, push) from notice rules | **Each user's own language** (the one their account saves; it always has one). Two users of the same notice can each receive it in their language |
| Notices to **loose emails or phone numbers** of a rule | The company's |
| Notices to the **client** (from notice rules: documents about to expire, sales order) | The client's (like the summary) |
| **Consignee sign-up** notice and notices to the consignee | The client's (before F2 it always fell back to Spanish) |
| Public page «How is my order doing?» | The API uses the language it is asked for (`?lang=`) and, if none is asked for, the client's. But the page **always asks for the language of its own screen**, so in practice it comes out in the screen language of whoever opens it (and changes if that person switches the language with the selector). The client's language only applies to someone calling the API directly without `lang` |

A notice rule that has variables built by the system (for example, documents about to expire) builds them again in the language of each recipient group. If in some notice you see a variable in the company's language inside a text in the other language, report it to support with the rule name and the notice.

### How the client's and the company's language are changed

| What | Where | Who |
|---|---|---|
| A **user's** language | **They** change it themselves with the selector of their screen (section 2). Nobody changes it for another person; one is given when the person is created (section 2b) | The person themselves |
| The **client's** language (for their notices and summaries), from the portal | **Settings → «My consignees» card → «View my consignees» button → «My consignees» screen → «Language of the notices»** (**Español** / **English** buttons). It is saved when the button is pressed (`PUT /api/v1/portal/consignee-notices`) | The client's people with portal role **Client admin** or **Operator**. Those with **Read only** see the buttons disabled and the notice «Your role is read-only: you can see the notices but not change them.»; the API answers them 403 (section 7). The consignee with their own access does not see the card |
| The **client's** language, from staff | **Client record → «Client notifications» panel → «Language of notices» selector**. **It is saved as you choose it**, with no save button, and the notice «Notice language saved.» appears. The change creates an **audit record** for the client, which is viewed in **System → Security & audit** (permission `admin.audit`); the client record has no audit-log panel | Whoever has `clients.update`: by template, the company administrator and the Sales supervisor; also the platform administrator. Someone who can only read clients sees the selector disabled |
| The **company's** language | **System → Tenant settings → General → «Default language»** (Español / English) and **Save changes**. When creating the company, the **Default language** field of «New company» | `admin.tenant` / platform administrator |

It is the language of whatever has no owner with its own language (loose emails) and the one taken by **new** people, drivers and clients who are not given another. **Changing the company's language does not change that of what already exists.**

![Client record, Client notifications panel, Language of notices selector](../frontend/img/f2b-cliente-ui-en-light.png)

![Client portal: Settings with the Language selector](../frontend/img/f2b-cliente-ajustes-en.png)

![Warehouse device: ES and EN buttons at the bottom of the home screen](../frontend/img/f2b-almacen-inicio-en.png)

## 6. For support

### The API

| What | How |
|---|---|
| Save the language | `PUT /api/v1/me/language` with body `{ "lang": "en" }`. Response 200 `{ "lang": "en" }`. No special permission; any session (staff, portal, driver, device) |
| See the saved language | `preferredLang` in `GET /api/v1/me` (staff), `GET /api/v1/portal/me` (portal), in the sign-in and session-renewal response, and in the driver session. Since F2b it **always carries `es` or `en`** |
| Give the language when creating | Optional field `preferredLang` in `POST /api/v1/users`, `POST /api/v1/clients/{publicId}/portal-users/invite` and `POST /api/v1/drivers`; `noticeLang` in `POST /api/v1/clients`; `defaultLangCode` in `POST /api/v1/platform/tenants`. Empty or absent: user, driver and client = the company's; portal invitation = the client's; new company = `es` |
| Change the client's language (staff) | `PATCH /api/v1/clients/{publicId}/profile` with `{ "noticeLang": "en" }` (`clients.update`, module `CATALOG`). Empty or absent = no change. `GET /api/v1/clients/{publicId}` returns `noticeLang` |
| Change the client's language (portal) | `PUT /api/v1/portal/consignee-notices` with `{ "lang": "en" }` (portal session, module `CLIENT_PORTAL`, role `CLIENT_ADMIN` or `CLIENT_OPERATOR`; with another role, 403). The same body accepts `enabled` (turn on consignee notices); what is not sent does not change. `GET /api/v1/portal/consignee-notices` returns `lang` and `canEdit` |
| Change the company's language | `PUT /api/v1/tenant/settings` with `{ "defaultLangCode": "en" }` (`admin.tenant`). Empty = no change |
| When it repairs itself | When signing in or renewing the session, only if inconsistent data left the account without a valid `es`/`en` (section 2) |

Body example (the value is accepted in any case without extra spaces, and saved in lower case):

```json
{ "lang": "en" }
```

Example to give a language to a new user (`POST /api/v1/users`):

```json
{ "email": "ana@empresa.com", "fullName": "Ana Pérez", "preferredLang": "en" }
```

### Users who already existed (F2b)

`db-update` fills the language of everything that had none, **without overriding any already chosen**, and makes the columns mandatory (`NOT NULL DEFAULT 'es'` with a `CHECK` of `es`/`en`):

| What | Takes, in this order |
|---|---|
| Company (`Tenant.DefaultLangCode`) | A value in capitals or with spaces is lower-cased; any other that is not `es`/`en` becomes `es` |
| Client (`Client.NoticeLang`) | Its company's |
| Person with a user (`AspNetUsers.PreferredLang`) | 1) the client's of their portal access; 2) their default company's; 3) the company of their first membership; 4) `es` |
| Driver (`Driver.PreferredLang`) | Its company's |

Nothing needs to be done. If an existing user receives something in a language that is not theirs, they change it with their selector.

### A driver without a user

The language of a driver without an account is stored on the driver record (`Driver.PreferredLang`, now always with a value). It is given when creating them in **New driver** (**Language** field; otherwise the company's) and changed afterwards in the **Driver profile** (**Language** field, with **Save changes**; requires `fleet.manage`; API: `PATCH /api/v1/drivers/{publicId}` with `preferredLang` "es" or "en"; any other value answers 400 and it cannot be cleared). A removed driver is read-only. Driver notices (the inbox in their app and the push notification) come out in their language: their user's, otherwise their record's, otherwise the company's ([chapter 62](62-avisos-al-chofer-historial-e-importaciones-bilingues.md)).

### How to check a case

1. Look at `preferredLang` in that person's `GET /api/v1/me`: it is what the system remembers.
2. For summaries and notices to the client, check «Language of notices» on the client record («Client notifications» panel); for loose emails, the company's «Default language».
3. If the email is one the **person requests for themselves** (reset, code), look at the language of their screen at that moment: it rules.
4. If it is one an administrator triggers (invitation, verification reset), the language of the person receiving it rules, not the administrator's.

## 7. Validations and messages

This module's own error is giving or saving a language that does not exist. For the person's language, a new user's, a client's from staff and the company's, the text is the same and only the field it comes out in changes (`errors.<field>`). **The exception is the portal's «My consignees» screen** (`PUT /api/v1/portal/consignee-notices`), which has its own text. That route also rejects people with a read-only portal role.

| Field | Where | Rule | Exact message | HTTP code |
|---|---|---|---|---|
| `lang` | `PUT /api/v1/me/language` | Only `es` or `en` (upper case and surrounding spaces are accepted). Empty, `fr`, `en-US`, etc. are rejected | `El idioma debe ser «es» (español) o «en» (inglés).` (in English: `The language must be "es" (Spanish) or "en" (English).`) | 400 (`code` `validation`, the text goes in `errors.lang`) |
| `preferredLang` | User sign-up, portal invitation, driver sign-up | Empty or absent = the company's (or the client's). Any other value that is not `es`/`en` is rejected | The same | 400 (`errors.preferredLang`) |
| `noticeLang` | Client sign-up, `PATCH` of the client profile | Empty or absent = the company's (sign-up) or no change (profile). Any other value is rejected | The same | 400 (`errors.noticeLang`) |
| `defaultLangCode` | Company settings, company sign-up | Empty or absent = no change (settings) or `es` (sign-up). Any other value is rejected. **No longer comes out:** «2-letter language code.» | The same | 400 (`errors.defaultLangCode`) |
| `lang` | `PUT /api/v1/portal/consignee-notices` (portal, «My consignees» screen) | Only `es` or `en` (upper case and surrounding spaces are accepted). Absent = no change | `Indique el idioma de los avisos: español (es) o inglés (en).` (in English: `Specify the language of the notices: Spanish (es) or English (en).`) | 400 (`errors.lang`) |
| Portal role | `PUT /api/v1/portal/consignee-notices` | Only roles `CLIENT_ADMIN` (Client admin) and `CLIENT_OPERATOR` (Operator) change the client's language from the portal; nothing changes | `Su rol en el portal es de solo consulta: no puede cambiar los avisos al consignatario.` (in English: `Your portal role is read-only: you cannot change the consignee notices.`) | 403 |
| Session | `PUT /api/v1/me/language` | An open session is required | `No autenticado.` (English: `Not authenticated.`) | 401 (`code` `unauthorized`) |
| Permission | Changing the client's `noticeLang` without `clients.update` | Without the permission the `PATCH` is rejected and nothing changes | The platform's standard «no permission» message ([chapter 59](59-idioma-de-los-mensajes.md#7-validations-and-messages)) | 403 |

The platform messages that may come out of the screens (no permission, module off, etc.) are in [chapter 59](59-idioma-de-los-mensajes.md#7-validations-and-messages).

## 8. Statuses and transitions

This module **has no statuses or transitions**: it stores a preference, it does not change the state of any document. Nothing is blocked by the chosen language.

## 9. Frequently asked questions

**I changed the language on my computer and on the phone it is still the other one.**
That is expected: each device remembers what was chosen on it. Change the language on the phone too. The account saves the last language chosen and that is the one emails use.

**I signed in from a new computer and the screen came out in English, and I had it in Spanish.**
The computer had no saved choice, so it started with your account's language (the last one you chose on another device). Choose **Español** with the selector: from then on that computer remembers it.

**The email arrived in English and my screen is in Spanish.**
Check which email it is (section 4). If an administrator triggered it (invitation, verification reset), it comes out in the language **saved in your account**, which may differ from the screen you use today. Choose the language with the selector and the next ones will come out in that one.

**I am an administrator, I invited someone and the email came out in a language different from mine.**
That is on purpose: the invitation comes out in the language of whoever receives it (their saved language; if none, the client's or the company's), not that of whoever invites.

**How do I make a client's summaries come out in English?**
Open the client record, «Client notifications» panel, and choose **English** in «Language of notices» (needs `clients.update`; it is saved as you choose it). The client can also change it in their portal (section 5). A new client starts with the company's language.

**The «Language of notices» selector is disabled.**
Your role does not have `clients.update`. Ask the company administrator to change it or to give you the permission.

**In the portal, the «Language of the notices» buttons are disabled.**
The person has the portal role **Read only**: they see the notice «Your role is read-only: you can see the notices but not change them.». Only **Client admin** and **Operator** change the client's language. Have one of those people change it, or have the company staff change it from the client record.

**A consignee wrote and the notice email arrived in a language that is not mine.**
The «{consignee} wrote to you» email comes out in the **client's** language («Language of notices»), not in each portal person's. If it should come out in the other language, change the client's language (section 5).

**Can users, drivers or clients be left without a language?**
No. Since F2b all of them have `es` or `en`: what already existed was filled by `db-update` (section 6) and what is new is born with the one given or the company's.

**I created a user and I do not know which language they have.**
The one you left in the **Language** field of the sign-up form. If you did not touch it, the company's (the field came already chosen). The person changes it afterwards with their selector.

**I changed the company's «Default language» and the earlier users stay the same.**
That is expected: that language is taken only by **new** people, drivers and clients. Each person keeps their own.

**An existing user received a notice in a language that is not theirs.**
`db-update` gave them their client's or their company's language (section 6) because they had none chosen. They change it with their selector.

**I chose a language and nothing happened in my account.**
If there is no network when choosing, the change stays pending and is sent by itself when there is network and on the next change or sign-in. The screen already changed, there is nothing to repeat.

**Are emails already sent or notices already saved translated?**
No: what is saved stays in the language in which it was written.
