# 66 — Frontend language parity: every screen text exists in Spanish and English

<!-- kemi:staff -->

Phase F8 of the bilingual messages plan (2026-12-03), the last one. The earlier phases solved what the **server** says (errors, emails, reports, notices, seeded names, announcements, Kemi). This phase solves what **the screen itself** says: the staff web, the client portal, the warehouse devices and the mobile app. We checked that every visible text comes from a dictionary with its Spanish and English version, fixed the gaps that were found, and left **tests that fail** if someone writes a text in only one language again.

Menu and button names are quoted as seen by someone with the interface in English; the Spanish name goes in parentheses the first time. The [FAQ](faq.md#bilingual-messages-f8) has the questions of this chapter. Decisions and tests: [mensajes-f8-decisiones.md](../../mensajes-f8-decisiones.md) (Spanish). Summary of the eight phases: [mensajes-bilingues-cierre.md](../../mensajes-bilingues-cierre.md) (Spanish).

## 1. What the system guarantees

| What | Where it is watched | How it fails |
|---|---|---|
| Every key of `es.json` exists in `en.json` and the other way round | Staff web, client portal, warehouse devices, mobile app | The test lists the missing keys |
| The placeholders of a text (`{name}`) are the same in both languages | The four apps | The test lists the key and the placeholders of each language |
| No long text (more than 12 characters) in English was left identical to the Spanish | The four apps | The test lists the key; if it is truly written the same in both languages (only placeholders, proper names, common-use terms), it is declared in the exceptions list with its reason |
| No visible text in Spanish written **directly in the code** (screen text, `placeholder`, `title`, `aria-label`, notices, dialogs, the text of a PDF) | The four apps (the literals scanner) | The test lists file and text |
| With the interface in English, **no staff screen shows Spanish** that is not data from the database or a proper name | Playwright “English sweep” walkthrough | The walkthrough lists (screen, text) |

The exceptions lists watch themselves: if an exception is no longer needed, the test says so, so old entries do not pile up.

## 2. Where the tests are

| App | File | How to run it |
|---|---|---|
| Staff web (`web-app`) | `src/kernel/i18n/parity.test.ts` (parity) and `src/kernel/i18n/literals.test.ts` (literals scanner) | `npm run test` (and `npm run check`) |
| Client portal (`app-cliente`) | `src/kernel/i18n/i18n.test.ts` (parity, placeholders and identical texts) and `src/kernel/i18n/literals.test.ts` (literals scanner) | `npm test` |
| Warehouse devices (`app-almacen`) | `src/kernel/i18n/i18nParity.test.ts` (parity and literals) | `npm test` |
| Mobile app (`app-movil`) | `scripts/test-i18n.mjs` (parity and literals) | `npm run test:i18n` (already inside `npm test`) |
| English sweep | `web-app/e2e/f8-barrido-ingles.spec.ts` | Playwright against the test API (**no email**); walks the routes of `routes.tsx` with their tabs, the portal and the warehouse device |
| Field examples | `web-app/e2e/f8-paridad.spec.ts` | Playwright: integrations and printers in Spanish and in English |

The literals scanner reads the code with the TypeScript parser, so **comments never count**. It takes as Spanish text anything with an accent, ñ, opening marks (¿ ¡), or words that only exist in Spanish. The tests do not check test files or simulated data.

## 3. What was fixed in this phase

There were few gaps, because the system already used `t('key')` almost everywhere. What was found and moved to the dictionary:

- **Examples written in the fields** (`placeholder`) of **System → Integrations / API** (email subject, attachment name, SFTP/FTP server, remote folder, web addresses, record paths, check name), of **System → Printers & labels** (printer name) and of **Tenant settings** (domain and subdomain of a new company). With the screen in English they are seen in English; in Spanish they stay the same.
- **Names of the email readers** built when converting an old configuration (data files, email body, PDF attachments): they now come out in the language of the screen.
- **Default file names** of the billing export and of the integrations inbox (only when the server does not send its own).
- **Internal error messages of the sign-in screen** (response without tokens, no pending MFA challenge, no session), the recovery-code notices and the texts that web rules built (consignee rules, integration variant validation, the barcode).
- Equivalent adjustments in the client portal, the warehouse devices and the mobile app (sign-in screen, environment banner, numeric keypad, sharing files, portal branding).

What was **not** touched, on purpose:

- **Data that is stored**: e.g. “Dirección física” and “Dirección postal”, internal names of the locations; they are not screen text.
- **Patterns that recognize text returned by the server** (e.g. expired certifications): the translation is done when it is shown.
- **The name of each language**: “Español” is written in Spanish in both interfaces.
- **The headers defined by whoever configures** an export template or an outgoing integration: they are a contract with third parties and are not translated.
- **Company data** (clients, products, names seeded per company, messages a person types): shown as they were stored.

## 4. What to do when adding a new text

1. Write the text with `t('key')` (web, portal and warehouse) or `t('MODULE.KEY')` in the mobile app (there the placeholders are `{{name}}`). **Never** directly in the code, nor in `placeholder`, `title`, `aria-label`, notices, dialogs or PDFs.
2. Add the key to **both** dictionaries (`es.json` and `en.json` of that app) with the same placeholders.
3. Write a real translation. If the English is left equal to the Spanish and it is not a text written the same in both languages, the parity test rejects it.
4. If the text belongs to a **validation or rule written in a `.ts` file** (not in a component), ask the caller for the text (as the consignee rules do) instead of writing it in the rule.
5. Run the tests of your app (table in section 2). Before reviewing a screen, run the English sweep if you touched it.
6. If an exception is legitimate (stored data, proper name, mirror of the server validator), add it to the exceptions list of the test **with its reason**.

## 5. Frequent cases

- **The parity test says a key is missing from `en.json`.** It was added in one language and not the other: add it where it is missing.
- **The test says “identical to the Spanish”.** The English text was left in Spanish. Translate it; only if it is truly written the same (for example only placeholders) does it go in the exceptions list.
- **The literals scanner reports a file and a text.** That text is written directly in the code. Move it to the dictionary; if it is stored data or a proper name, declare the exception with its reason.
- **An exception “is no longer needed”.** Remove the old entry from the list.
- **The English sweep lists a text from a table cell.** Data cells are data of the test database and the sweep only lists them as information; what counts are the texts outside the cells.

## 6. English sweep captures

Six staff screens in English, in light and dark theme (no real data: it is the test company).

![Shipments in English, light theme](../frontend/img/f8-barrido-orders-en.png)

![Tenant settings in English, dark theme](../frontend/img/f8-barrido-settings-en-dark.png)

The others are in `frontend/img/` with the `f8-barrido-` prefix (`pulse`, `products`, `users`, `clients`, each in light and dark).

## 7. Where everything is

- Dictionaries: `web-app/src/kernel/i18n/{es,en}.json`, `app-cliente/src/kernel/i18n/`, `app-almacen/src/kernel/i18n/`, `app-movil/src/lang/{es,en}.json`.
- Tests: table in section 2.
- Screen walkthroughs: `web-app/e2e/f8-barrido-ingles.spec.ts` and `web-app/e2e/f8-paridad.spec.ts`.
