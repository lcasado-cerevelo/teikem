# 60 — Preferred language: each person reads their emails and notices in their own language

<!-- kemi:staff -->

> **English edition.** Translation of the Spanish chapter [`../60-idioma-preferido.md`](../60-idioma-preferido.md) (Phases F2 and F2b of the bilingual messages plan, 2026-12-02). The Spanish manual is the reference. Email subjects are quoted in both languages.

Phases F2 and F2b of the bilingual messages plan (2026-12-02). The system **remembers each person's language** (Spanish or English) and uses it for what that person reads without having the screen open: the emails about access to their account, summaries and notices. An email or a notice comes out **in the language of the person who will read it**, not in the language of the person who triggered it.

> **Since F2b nobody is left without a language** (Luis's decision, 2026-12-02). Every person (staff, portal or driver), every client and every company always has a language: `es` or `en`. When a person, a client or a driver is created without stating a language, it takes **the company's** (in the portal, the client's). Whoever has the permission can change a client's language from the client record (section 5). What F2 said that clashes with this is corrected in this chapter.

> **What did not change.** On screen, **what you chose in that browser or device** always rules. What the system remembers does not override it. Server errors already came out in the language of the screen since phase F1: see [chapter 59](59-idioma-de-los-mensajes.md).

> **What is not in this phase.** Scheduled reports, CSV files, driver notices, announcements, Kemi and the seeded names of reports and roles stay as they were; the plan covers them in phases F3 to F8. Emails and notices **already saved** stay in the language in which they were written.

Every error message is in the [FAQ](faq.md#preferred-language-f2). Decisions and tests of the batch: [mensajes-f2-decisiones.md](../../mensajes-f2-decisiones.md) (Spanish).

## 1. What it does and who can

- **What it does:** saves the person's language on the server when they choose a language with the screen selector. Every person is born with one (the one given when they are created or, if none, the company's). With that data, what is sent to them by email is written in their language.
- **Who can / permission:**
  - **Their own language:** anyone with a session: company staff, client portal users, drivers and people using the warehouse devices. No special permission. **Nobody else changes another person's (user's) language**; it can only be given when the person is created (section 2b).
  - **A client's language** («Language of notices»): the client itself in their portal, and staff with permission `clients.update` (module `CATALOG`): the company administrator or the platform administrator.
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

The **Language** field (Español / English) comes **already chosen with the company's** (in the portal invitation, with the client's). If you do not touch it, the server sets that same one; if you change it, the one you chose is saved.

| Screen | Field | Preselected | Permission |
|---|---|---|---|
| System → Roles & users → Users tab → **New user** | **Language** | The active company's | `admin.users` |
| Client record → Portal users → **Invite user** | **Language** | The client's | `portalusers.manage` (module `CLIENT_PORTAL`) |
| Lists → Drivers & rates → **New driver** | **Language** | The company's | `fleet.manage` (module `LTL_GROUND`) |
| System → Tenant settings, **New company** button (platform administrator) | **Language** | Español | Platform administrator (with a recent two-step verification) |
| Client record, **New client** | No field on screen: the client is born with the company's language | — | `clients.create` |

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

When the saved language is applied in a new browser, that browser **remembers it as its own choice** (web and client app). In the mobile app and on the warehouse devices it is applied without fixing it: it still counts as a device with no choice.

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
| Two-step verification reset («Su verificación en dos pasos de Teikem fue reiniciada» / «Your Teikem two-step verification was reset») | An administrator | **The language of the person whose verification was reset** (their saved language; if none, the company's). Never the administrator's |
| Portal invitation («Lo invitaron al portal de clientes» / «You were invited to the client portal») | An administrator, or the client | **The invitee's** (their saved language); if they have none yet, the client's; otherwise the company's. Never the language of whoever invites |

Details worth knowing:
- If **someone else** triggers the email (an administrator invites or resets verification), their language is **never** used: the recipient's is.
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
| Public page «How is my order doing?» | The one the page asks for; if it asks for none, the client's |

A notice rule that has variables built by the system (for example, documents about to expire) builds them again in the language of each recipient group. If in some notice you see a variable in the company's language inside a text in the other language, report it to support with the rule name and the notice.

### How the client's and the company's language are changed

| What | Where | Who |
|---|---|---|
| A **user's** language | **They** change it themselves with the selector of their screen (section 2). Nobody changes it for another person; one is given when the person is created (section 2b) | The person themselves |
| The **client's** language (for their notices and summaries), from the portal | **Settings → Notices to my consignees → Set up notices → «Language of the notices»** (Español / English) | The client itself |
| The **client's** language, from staff | **Client record → «Client notifications» panel → «Language of notices» selector**. **It is saved as you choose it**, with no save button, and the notice «Notice language saved.» appears. It stays in the client's audit log | Company or platform administrator, with `clients.update`. Someone who can only read clients sees the selector disabled |
| The **company's** language | **System → Tenant settings → General → «Default language»** (Español / English) and **Save**. When creating the company, the **Language** field of «New company» | `admin.tenant` / platform administrator |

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
| Give the language when creating | Optional field `preferredLang` in `POST /api/v1/users`, `POST /api/v1/clients/{publicId}/portal-users/invite` and `POST /api/v1/drivers`; `noticeLang` in `POST /api/v1/clients`; `defaultLangCode` in `POST /api/v1/platform/tenants`. Empty or absent = the company's (in the invitation, the client's) |
| Change the client's language | `PATCH /api/v1/clients/{publicId}/profile` with `{ "noticeLang": "en" }` (`clients.update`). Empty or absent = no change. `GET /api/v1/clients/{publicId}` returns `noticeLang` |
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

The language of a driver without an account is stored on the driver record (`Driver.PreferredLang`, now always with a value). It is given when creating them in **New driver** (**Language** field; otherwise the company's). **There is still no screen or endpoint to change it afterwards.** Driver notices come in phase F4.

### How to check a case

1. Look at `preferredLang` in that person's `GET /api/v1/me`: it is what the system remembers.
2. For summaries and notices to the client, check «Language of notices» on the client record («Client notifications» panel); for loose emails, the company's «Default language».
3. If the email is one the **person requests for themselves** (reset, code), look at the language of their screen at that moment: it rules.
4. If it is one an administrator triggers (invitation, verification reset), the language of the person receiving it rules, not the administrator's.

## 7. Validations and messages

The only error of this module is giving or saving a language that does not exist. The text is the same in every field; only the field it comes out in changes (`errors.<field>`).

| Field | Where | Rule | Exact message | HTTP code |
|---|---|---|---|---|
| `lang` | `PUT /api/v1/me/language` | Only `es` or `en` (upper case and surrounding spaces are accepted). Empty, `fr`, `en-US`, etc. are rejected | `El idioma debe ser «es» (español) o «en» (inglés).` (in English: `The language must be "es" (Spanish) or "en" (English).`) | 400 (`code` `validation`, the text goes in `errors.lang`) |
| `preferredLang` | User sign-up, portal invitation, driver sign-up | Empty or absent = the company's (or the client's). Any other value that is not `es`/`en` is rejected | The same | 400 (`errors.preferredLang`) |
| `noticeLang` | Client sign-up, `PATCH` of the client profile | Empty or absent = the company's (sign-up) or no change (profile). Any other value is rejected | The same | 400 (`errors.noticeLang`) |
| `defaultLangCode` | Company settings, company sign-up | Empty or absent = no change (settings) or `es` (sign-up). Any other value is rejected. **No longer comes out:** «2-letter language code.» | The same | 400 (`errors.defaultLangCode`) |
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
