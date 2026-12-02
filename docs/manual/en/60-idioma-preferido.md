# 60 — Preferred language: each person reads their emails and notices in their own language

<!-- kemi:staff -->

> **English edition.** Translation of the Spanish chapter [`../60-idioma-preferido.md`](../60-idioma-preferido.md) (Phase F2 of the bilingual messages plan, 2026-12-02). The Spanish manual is the reference. Email subjects are quoted in both languages.

Phase F2 of the bilingual messages plan (2026-12-02). The system **remembers each person's language** (Spanish or English) and uses it for what that person reads without having the screen open: the emails about access to their account, summaries and notices. An email or a notice comes out **in the language of the person who will read it**, not in the language of the person who triggered it.

> **What did not change.** On screen, **what you chose in that browser or device** always rules. What the system remembers does not override it. Server errors already came out in the language of the screen since phase F1: see [chapter 59](59-idioma-de-los-mensajes.md).

> **What is not in this phase.** Scheduled reports, CSV files, driver notices, announcements, Kemi and the seeded names of reports and roles stay as they were; the plan covers them in phases F3 to F8. Emails and notices **already saved** stay in the language in which they were written.

Every error message is in the [FAQ](faq.md#preferred-language-f2). Decisions and tests of the batch: [mensajes-f2-decisiones.md](../../mensajes-f2-decisiones.md) (Spanish).

## 1. What it does and who can

- **What it does:** saves the person's language on the server when they choose a language with the screen selector (and the first time they sign in, if there is none yet). With that data, what is sent to them by email is written in their language.
- **Who can / permission:** anyone with a session: company staff, client portal users, drivers and people using the warehouse devices. **There is no new permission and no new module**: it is the person's own preference; nobody can change another person's language.
- **Where you see it:** in the language selector of each screen (section 2) and in the language of the emails you receive (section 4).

## 2. How to choose the language

| Screen | Where the selector is |
|---|---|
| Staff web | **Language** in the header (shows `ES` or `EN`): choose **Español** or **English** |
| Client portal (client app) | **Settings → Language**: **Español** or **English** |
| Mobile app (drivers and staff) | **Profile → Language** screen |
| Warehouse devices | **ES** and **EN** buttons on the sign-in screen (when choosing the company and when choosing the user) and at the bottom of the home screen, above «Sign out». Before this phase these devices had no selector |

When you choose the language, the screen changes **right then**, it is remembered in that browser or device and, if a session is open, it is also saved in your account. If you have not signed in yet, it is saved when you do. If there is no network at that moment no notice appears: the change stays pending and is sent on the next change or the next time you sign in.

### Which language is saved the first time

When you sign in (and when the session is renewed), **if your account has no saved language yet**, the language of the screen you signed in with (the browser's) is saved. If it already had one, **it does not change**. An account that signs in without the screen saying its language saves nothing.

## 3. New computer or device, and several devices

This is the rule that raises the most questions:

| Situation | Which language you see on screen |
|---|---|
| This browser **already has** a chosen language (you chose it here before) | **This browser's.** What is saved in the account does not change it |
| This browser **has no** choice (new computer, new browser, cleared data) | **The one saved in your account**, from the moment you sign in |
| The account has no saved language and the browser has none either | The browser's (Spanish if it says nothing else) |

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
| **Client summary** (COD remittances, invoices, daily summary) | The **client's**: the one on their record as «Language of the notices» (`Client.NoticeLang`); if none, the company's; otherwise Spanish. No longer the company's alone nor that of whoever triggered the facts |
| **Notices to users** (bell, email, push) from notice rules | **Each user's own language** (the one their account saved); if none, the company's. Two users of the same notice can each receive it in their language |
| Notices to **loose emails or phone numbers** of a rule | The company's |
| Notices to the **client** (from notice rules: documents about to expire, sales order) | The client's (like the summary) |
| **Consignee sign-up** notice and notices to the consignee | The client's; if none, **the company's** (it used to always fall back to Spanish) |
| Public page «How is my order doing?» | The one the page asks for; if it asks for none, the client's |

A notice rule that has variables built by the system (for example, documents about to expire) builds them again in the language of each recipient group. If in some notice you see a variable in the company's language inside a text in the other language, report it to support with the rule name and the notice.

### How the client's and the company's language are changed

| What | Where |
|---|---|
| A **user's** language | **They** change it themselves with the selector of their screen (section 2). Nobody changes it for another person |
| The **client's** language (for their notices and summaries) | The client changes it in the portal: **Settings → Notices to my consignees → Set up notices → «Language of the notices»** (Español / English). Staff have no screen to change it |
| The **company's** language | **System → Tenant settings → General → «Default language»** (Español / English). It is the language of whatever has no owner with a language (loose emails, clients with no language, users who have not chosen yet) |

## 6. For support

### The API

| What | How |
|---|---|
| Save the language | `PUT /api/v1/me/language` with body `{ "lang": "en" }`. Response 200 `{ "lang": "en" }`. No special permission; any session (staff, portal, driver, device) |
| See the saved language | `preferredLang` in `GET /api/v1/me` (staff), `GET /api/v1/portal/me` (portal), in the sign-in and session-renewal response, and in the driver session. `null` = not chosen yet |
| When it fills itself | When signing in or renewing the session, **only if it was empty** and the request carries a language (`X-Lang`, `?lang=` or `Accept-Language`) |

Body example (the value is accepted in any case without extra spaces, and saved in lower case):

```json
{ "lang": "en" }
```

### Users who already existed

Users and drivers who existed before this phase are left **without a saved language**. Meanwhile their emails and notices come out in their client's or the company's language. As soon as they sign in (or the session is renewed) with a screen that states its language, it fills itself. Nothing needs to be done.

### A driver without a user

The language of a driver without an account is stored on the driver record, but **there is no screen to change it yet**: it is empty and a driver without a user falls back to the company's language. Driver notices come in phase F4.

### How to check a case

1. Look at `preferredLang` in that person's `GET /api/v1/me`: it is what the system remembers.
2. If it is `null`, the email comes out in the client's or the company's language: check the client's «Language of the notices» and the company's «Default language».
3. If the email is one the **person requests for themselves** (reset, code), look at the language of their screen at that moment: it rules.
4. If it is one an administrator triggers (invitation, verification reset), the language of the person receiving it rules, not the administrator's.

## 7. Validations and messages

The only error of this module is saving a language that does not exist.

| Field | Rule | Exact message | HTTP code |
|---|---|---|---|
| `lang` | Only `es` or `en` (upper case and surrounding spaces are accepted). Empty, `fr`, `en-US`, etc. are rejected | `El idioma debe ser «es» (español) o «en» (inglés).` (in English: `The language must be "es" (Spanish) or "en" (English).`) | 400 (`code` `validation`, the text goes in `errors.lang`) |
| Session | An open session is required | `No autenticado.` (English: `Not authenticated.`) | 401 (`code` `unauthorized`) |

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
With the client's «Language of the notices» (the client changes it in the portal, section 5). If it is empty, the company's applies.

**A user who already existed received a notice in the company's language.**
They have not signed in since this phase, so they have no saved language. It fills itself the next time they sign in.

**I chose a language and nothing happened in my account.**
If there is no network when choosing, the change stays pending and is sent by itself when there is network and on the next change or sign-in. The screen already changed, there is nothing to repeat.

**Are emails already sent or notices already saved translated?**
No: what is saved stays in the language in which it was written.
