# 59 — Language of the server messages: errors come out in the language of the screen

<!-- kemi:staff -->

> **English edition.** Translation of the Spanish chapter [`../59-idioma-de-los-mensajes.md`](../59-idioma-de-los-mensajes.md) (Phase F1 of the bilingual messages plan, 2026-12-02). The Spanish manual is the reference. Unlike earlier chapters, **the API now answers its errors in English too** when the request asks for it, so each message below is quoted in both languages.

Phase F1 of the bilingual messages plan (2026-12-02). Every error the server shows a person (the red text of a form, the «you do not have permission» notice, a «not found») now comes out **in the language in which you are viewing the application**: Spanish by default, English if you set the interface to English with the language selector. Languages are never mixed inside one sentence.

> **What did not change.** The `code` field of every error (`validation`, `not_found`, `forbidden`…) is the same in both languages: it is the contract with the web and with integrations. What changes is the text (`title` and the message of each field in `errors`).

> **What is not in this phase.** This is only for **server errors**. Authentication emails, the client summary and notices in the language of whoever reads them were done in phase F2 (see [chapter 60](60-idioma-preferido.md)). Scheduled reports, CSV files, job results and notice skip reasons were done in phase F3 (see [chapter 61](61-informes-csv-y-resultados-bilingues.md)). Driver notices, status history comments and import results were done in phase F4 (see [chapter 62](62-avisos-al-chofer-historial-e-importaciones-bilingues.md)). The seeded names of reports, indicators, charts and roles, and the «Formato estándar» template, were done in phase F5 (see [chapter 63](63-nombres-de-sistema-bilingues.md)). Announcements with a Spanish and English version were done in phase F6 (see [chapter 64](64-anuncios-bilingues.md)). Anything already saved in Spanish **stays as it was** (it is translated when shown, if the system knows it); Kemi and the FAQ in English were done in phase F7 (see [chapter 65](65-kemi-y-faq-en-ingles.md)) and the es/en parity of the screens in phase F8 (see [chapter 66](66-paridad-de-idiomas-del-frontend.md)). With F8 the bilingual messages plan is complete. See section 6.

Every error message is in the [FAQ](faq.md#bilingual-messages-f1). Decisions and tests of the batch: [mensajes-f1-decisiones.md](../../mensajes-f1-decisiones.md) (Spanish).

## 1. What it does and who can

- **What it does:** translates into the language of the screen the text of the errors the API returns (400, 401, 403, 404, 409, 413, 422, 429 and 500). It is automatic: it is not switched on or configured.
- **Who can / permission:** nobody needs a permission; it applies to every person and every API key. There is no new permission or module: it works the same in every module.
- **Where you see it:** on any screen where an action fails. The language is the one chosen with the language selector in the header (remembered in that browser).

## 2. How it is used

### People (screen)

1. Choose the language with the header selector: **Español** or **English**.
2. Do what you would normally do. If the server rejects the action, the message comes out in that language.

Example, with the interface in English: opening a client that does not exist shows **Client 'C-1' not found.**; with the interface in Spanish, **Cliente 'C-1' no encontrado.**

### Integrations and support (API)

Each request asks for its language (what a person saved in their account, chapter 60, does not change the language of errors: the request's rules). The server resolves it in this order:

| Priority | Where | Example |
|---|---|---|
| 1 | `X-Lang` header | `X-Lang: en` |
| 2 | `lang` address parameter | `/api/v1/clients?lang=en` |
| 3 | `Accept-Language` header (only the **first** tag; `q` is ignored) | `Accept-Language: en-US,en;q=0.9` |

If the value **starts with `en`** (any capitalization), the language is English. **Any other value, or none, is Spanish.** The web already sends `Accept-Language` on every request with the interface language; an integration that sends nothing receives Spanish, as always.

Body of a business error, in English (the same error in Spanish changes only `title`):

```json
{
  "type": "https://teikem.app/errors/not_found",
  "title": "Client 'C-1' not found.",
  "status": 404,
  "code": "not_found",
  "correlationId": "5b0c0a52-0e1d-4c52-8f0e-5f9e8f3f6a11"
}
```

With field errors, each message in `errors` is translated too; the field names are not:

```json
{
  "type": "https://teikem.app/errors/validation",
  "title": "Invalid data.",
  "status": 400,
  "code": "validation",
  "errors": { "<field>": [ "The dispatch zone is inactive." ] },
  "correlationId": "5b0c0a52-0e1d-4c52-8f0e-5f9e8f3f6a11"
}
```

## 3. What is translated and what is not

| Translated | Not translated |
|---|---|
| The text of server errors (`title` and the messages in `errors`) | The `code` field, `type` and `status` |
| The entity name in a «not found» (Cliente → Client) | **What you typed**: names, codes, SKUs, document numbers, notes. If the message says «El cliente 'Ana' no existe», in English it comes out «Client 'Ana' does not exist.»: `Ana` passes through as is |
| Permission, module-off and session errors | A status, catalog or field name that the system puts inside the sentence: it comes out as the system has it |
| Automatic validation errors (required field, malformed JSON) | Text that comes from an external system (for example, a QuickBooks message): it comes out as it arrives |
| A repeated idempotent response (section 5) | **What was already saved**: history, logs, import results and notices saved earlier stay in the language they were written in |

If a message does not have its English version yet, the server returns **Spanish** (never an error or an empty text). An automatic test prevents a new message from going out without its English version (section 10).

## 4. If you see a message in Spanish with the interface in English

1. **Write down the full message** (copy it exactly) and the screen or action where it came out.
2. Check that the interface is really in English (the header selector) and reload the page once.
3. **Report it to support.** It is a text missing from the dictionary: it is added and from then on it comes out in English. There is nothing to fix in your account.
4. If the message carries the name of something you typed, it is normal for that name to stay as you typed it (section 3).

Known cases that **come out in Spanish** even with the screen in English:
- The «not found» messages for contacts, attached files and custom fields now say the entity's name («Cliente '12' no encontrado.» in Spanish, «Client '12' not found.» in English; a type with no name of its own is called «Record»), not its technical code, and they are translated.
- A 404 for a **route that does not exist** and a 405 have no body: there is no text to translate.

## 5. For support

### What changes and what does not in the response

| Field | Does it change with the language? |
|---|---|
| `title` | **Yes** |
| `errors` (messages per field) | **Yes** the messages; the keys (field names) do not |
| `code` | **Never.** Integrations must decide by `code`, not by the text |
| `type`, `status`, `correlationId` | No |

Never base integration logic on the text of `title`: it now depends on the language of the request.

### Which responses now carry a body or change format

- **401 and 403 from authorization** (`[Authorize]`, permissions): they used to come out **with no body**; now they carry the usual error, «No autenticado.» (`unauthorized`) or «No tiene permiso para esta acción.» (`forbidden`), translated.
- **Automatic validation 400** (required field, a number that is not a number, unreadable JSON): it used to come out in the .NET format; now it uses the API format: `title` «Datos inválidos.» («Invalid data.»), `code` `validation` and `errors` per field. The texts are in the table of section 7.
- **404 and 405 for routes that do not exist:** they remain **without a body**.

### Repeated idempotent responses

A request with `Idempotency-Key` that the server rejects for business reasons is **saved in Spanish** and **sent** in the language of that request. If the same client repeats it with the same key and the same body, the saved response is **translated with the language of the request that repeats it**: a retry in English receives the rejection in English even if the first one was in Spanish, and the other way around. Only error responses are translated; a saved success response is repeated as is.

### How to check a case

1. Repeat the request with `Accept-Language: es` and with `Accept-Language: en` (or with `X-Lang`).
2. Compare `code`: it must be the same. The `title` must change.
3. If in English the `title` is still in Spanish, it is an untranslated text (section 4): note the exact message and the `correlationId` and report it.

## 6. What this phase does not cover

| What | Plan phase |
|---|---|
| Authentication emails, client summary, language saved per user, driver and portal | F2 (**done**: see [chapter 60](60-idioma-preferido.md)) |
| Scheduled reports, CSV files, notice skip reasons, job results | F3 (**done**: see [chapter 61](61-informes-csv-y-resultados-bilingues.md)) |
| Driver notices, status history comments and import results | F4 (**done**: see [chapter 62](62-avisos-al-chofer-historial-e-importaciones-bilingues.md)) |
| Seeded names of reports, indicators, charts and roles, and the «Formato estándar» template | F5 (**done**: see [chapter 63](63-nombres-de-sistema-bilingues.md)) |
| Announcements in Spanish and English | F6 (**done**: see [chapter 64](64-anuncios-bilingues.md)) |
| Kemi and the FAQ in English | F7 (**done**: see [chapter 65](65-kemi-y-faq-en-ingles.md)) |
| Spanish/English parity review of the screens | F8 (**done**: see [chapter 66](66-paridad-de-idiomas-del-frontend.md)) |

## 7. Validations and messages

The errors of **each module** are documented in that module's chapter and in the FAQ (with the exact message and HTTP code); the English of each one is in the dictionary. Here are the messages that **belong to the platform** and that this phase made bilingual.

### Automatic request validation errors

All answer **400**, `code` `validation`, `title` «Datos inválidos.» (English: «Invalid data.»); the text goes inside `errors` under the field.

| What fails | Message in Spanish | English |
|---|---|---|
| The field is required and missing | El campo {campo} es obligatorio. | The {field} field is required. |
| A required body property is missing | Falta un valor para la propiedad '{propiedad}'. | A value for the '{property}' property was not provided. |
| A JSON field value is not of the expected type | El valor del campo '{campo}' no tiene el formato esperado. | The value of the '{field}' field does not have the expected format. |
| The body is not valid JSON | El cuerpo de la petición no es un JSON válido. | The request body is not valid JSON. |
| No body was sent | Falta el cuerpo de la petición. | A non-empty request body is required. |
| A number was expected | El campo {campo} debe ser un número. / El campo debe ser un número. | The field {field} must be a number. / The field must be a number. |
| A value is not valid | El valor '{valor}' no es válido. / El valor '{valor}' no es válido para {campo}. | The value '{value}' is invalid. / The value '{value}' is not valid for {field}. |
| A bound value is not valid | El valor proporcionado no es válido para {campo}. / El valor proporcionado no es válido. / Se requiere un valor. | The supplied value is invalid for {field}. / The supplied value is invalid. / A value is required. |

### Platform messages (not from a module)

| When | Message in Spanish | English | HTTP | `code` |
|---|---|---|---|---|
| No session or session expired | No autenticado. | Not authenticated. | 401 | `unauthorized` |
| The person lacks the action's permission | No tiene permiso para esta acción. | You do not have permission for this action. | 403 | `forbidden` |
| The module is not on for the company | El módulo '{módulo}' no está habilitado para esta compañía. | The '{module}' module is not enabled for this company. | 403 | `module_disabled` |
| Sensitive action without recent verification | Esta acción requiere reautenticación reciente (AAL2). | This action requires recent re-authentication (AAL2). | 403 | `aal2_required` |
| The company was deactivated by the platform | La compañía está inactiva. | The company is inactive. | 403 | `forbidden` |
| A portal user calls a staff route | Esta ruta no está disponible para usuarios del portal. | This route is not available to portal users. | 403 | `portal_scope` |
| A staff person calls a portal-only route | Esta ruta es solo para usuarios del portal. | This route is only for portal users. | 403 | `portal_scope` |
| The privacy policy and terms have not been accepted | Debe aceptar la política de privacidad y los términos de uso para continuar. | You must accept the privacy policy and the terms of use to continue. | 403 | `legal_acceptance_required` |
| API key with invalid credentials | Credenciales inválidas. | Invalid credentials. | 401 | `unauthorized` |
| API key over its limit | Superó el límite de uso de la llave; vuelva a intentar en {n} s. | The key exceeded its usage limit; try again in {n} s. | 429 | `rate_limited` |
| API key on a route outside the integrations API | Esta llave de API no puede usar esta ruta: no forma parte de la API de integraciones. | This API key cannot use this route: it is not part of the integrations API. | 403 | `api_scope` |
| API key without the route's scope | Esta llave de API no tiene el alcance «{alcance}» que pide esta ruta. | This API key does not have the «{scope}» scope that this route requires. | 403 | `api_scope` |
| Too many attempts on a rate-limited anonymous route (sign-in, password reset, device enrollment, public tracking) | Demasiados intentos; espere un minuto e intente de nuevo. | Too many attempts; wait a minute and try again. | 429 | `rate_limited` |
| File or body too large | El archivo supera el tamaño máximo permitido. | The file exceeds the maximum allowed size. | 413 | `payload_too_large` |
| Two people save the same thing at once (route) | Otra persona está modificando esta ruta al mismo tiempo; vuelva a intentarlo. | Someone else is changing this route at the same time; please try again. | 409 | `concurrent_edit` |
| Two people save the same thing at once (other data) | Otra persona está modificando estos datos al mismo tiempo; vuelva a intentarlo. | Someone else is changing this data at the same time; please try again. | 409 | `concurrent_edit` |
| Unexpected server failure | Error interno. | Internal error. | 500 | `internal` |
| «Not found» (any entity) | {Entidad} no encontrado. / {Entidad} '{clave}' no encontrado. (feminine: «encontrada») | {Entity} not found. / {Entity} '{key}' not found. | 404 | `not_found` |
| Malformed idempotency key | La clave de idempotencia no es válida. | The idempotency key is not valid. | 400 | `validation` |
| The key was already used with another body | La clave de idempotencia ya se usó con otro contenido. | The idempotency key was already used with different content. | 409 | `conflict` |
| The operation with that key is still running | La operación con esta clave todavía se está procesando. | The operation with this key is still being processed. | 409 | `conflict` |
| Permissions changed and the repetition no longer applies | La operación con esta clave ya no puede repetirse con los permisos actuales. | The operation with this key can no longer be repeated with the current permissions. | 409 | `conflict` |

The exact text of each one is in the code (`ExceptionHandlingMiddleware`, `ProblemAuthorizationResultHandler`, `ModelStateMessages`, `IdempotencyRules`, `PortalScopeRules`, `LegalRules`, `ApiAccessRules`, `DeviceRateLimits`, `DeadlockRules`, `TenantStatusGuard`).

## 8. Statuses and transitions

This module **has no statuses or transitions**: it saves nothing and changes the state of no document. It only changes the text an error is answered with.

## 9. Frequently asked questions

**I set the interface to English and a message came out in Spanish.**
It is a text missing from the dictionary or a known case (section 4). Write down the exact message and report it.

**Does the message change if I change the language after the error?**
No: the message already on screen stays as it came out. The next error comes out in the new language.

**My integration compares the error text and stopped matching.**
Compare by `code` (it never changes), not by `title`. If the integration sends `Accept-Language: en` or `X-Lang: en`, the text comes out in English; without those headers it comes out in Spanish, as always.

**My integration used to get an empty 401 or 403 and now it has a body.**
It is on purpose (section 5). The status and the `WWW-Authenticate` header are the same.

**Why «Client 'Ana' does not exist» and not «Cliente»?**
What is between quotes was typed by you (or comes from your data) and is not translated. The sentence is.

**The response repeated with the same `Idempotency-Key` came out in another language than the first one.**
That is expected: a repeated response follows the language of the request that repeats it.

## 10. For developers

**Adding a new message = adding its key in the exact Spanish in `src/Teikem.Infrastructure/Localization/en/<module>.json`.** The `MessageCoverageTests` test requires it: if you throw a domain exception with a text that has no English version, it fails and prints the file and the line.

1. Write the exception as always: `throw new ValidationException($"El SKU '{sku}' ya existe.")`. Nothing else has to change at the call site.
2. Add to the module's file the **Spanish key with positional placeholders** and its English version, with the **same placeholders**:

```json
"El SKU '{0}' ya existe.": "SKU '{0}' already exists."
```

3. Key rules: the **exact** Spanish of the code; each interpolated value is `{0}`, `{1}`… in order of appearance; no format or alignment (`{x:N2}` becomes `{0}`); literal braces are doubled (`{{` and `}}`) only when the text has values; a key that starts with `$` is a comment; an empty value counts as pending.
4. The file is the module's (`wms-a`, `wms-b`, `sales`, `orders-clients`, `billing-purchasing`, `fleet-trips`, `integrations-notifications`, `system-analytics`, `auth-portal`); what belongs to the API itself goes in `_semilla.json`. There are several files so people can translate in parallel without clashing.
5. Use the names the English interface already uses (`web-app/src/kernel/i18n/en.json`).
6. Run `dotnet test tests/Teikem.Tests --filter "FullyQualifiedName~MessageCoverage"`. Three things are checked: that every message has its version, that there are no repeated keys with different translations or overlapping templates, and that the placeholders are the same in Spanish and English.

Things to watch:
- A message built with a direct `$"…"` is translated through the template the exception captures; one built with `string.Format(constant, …)` or with a `Rules.Xxx(...)` helper is translated by matching against the template (the most specific one wins). Do **not** glue fragments with `+` if you can avoid it: each fragment would become a hole.
- In `NotFoundException(what, key)`, `what` must be **the entity name in Spanish** («Cliente»), with its translation in the dictionary; **not** an `EntityType` code (`CLIENT`). If the entity has no translation, the whole message comes out in Spanish.
- Values that go into the sentence are not translated: do not put system text there that must be seen in English.
- A message that comes from another exception (`ex.Message`) or from an external system is not harvested; give it its own text.
- A text that is **not** an error (notice, email, CSV) does not go through this translator.
