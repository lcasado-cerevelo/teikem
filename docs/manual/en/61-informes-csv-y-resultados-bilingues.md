# 61 — Reports, CSV files and stored results: each one in the language of whoever reads it

<!-- kemi:staff -->

> **English edition.** Translation of the Spanish chapter [`../61-informes-csv-y-resultados-bilingues.md`](../61-informes-csv-y-resultados-bilingues.md) (Phase F3 of the bilingual messages plan, 2026-12-02). The Spanish manual is the reference. What the system **stores** is in Spanish (that is the text in the code), so each message below is quoted in both languages.

Phase F3 of the bilingual messages plan (2026-12-02). Four things the server builds or stores that until now always came out in Spanish:

1. the **scheduled report email**;
2. the **CSV files** the server builds (Activity and the integrations inbox);
3. the **stored result** of scheduled jobs, integration runs and the report sent, and the **skip reasons** of the Notice log;
4. the **status label** in what an outbound integration sends to another system.

There is a single rule: **who is going to read this?**

| What | Read by | Language |
|---|---|---|
| Scheduled report email | Each recipient | The **person's language** if the email belongs to someone with a user in Teikem; if it is a loose email, the **report owner's** |
| Result of «Send now» and last delivery of the report | Whoever looks at the screen | The **request's** (their screen's) |
| Activity CSV and integrations inbox CSV | Whoever downloads it | The **request's** |
| Result of scheduled jobs and integrations, Notice log reasons, inbox reason and outbound delivery reason | Whoever looks at the screen | The **request's** |
| Status label (`statusLabel`) of an integration output | Another system, with nobody signed in | The **company's** («Default language») |
| Column headers you wrote in an export template or an output | A third party | **Never change** (they are a contract with the other system) |

> **What did not change.** The **codes** (`SENT`, `SKIPPED`, `FAILED`, `PENDING`…) and the `code` field of errors are the same in both languages. With the screen in Spanish everything comes out as always, except what each section says. **What is already stored is not migrated**: it stays in Spanish in the database and is translated when shown.

> **What is not in this phase.** Driver notices, status history comments and import results were done in phase F4 ([chapter 62](62-avisos-al-chofer-historial-e-importaciones-bilingues.md)); with it, inbox reasons built from several parts are now translated part by part (section 3). The seeded names of reports and roles were done in phase F5 ([chapter 63](63-nombres-de-sistema-bilingues.md)); announcements were done in phase F6 ([chapter 64](64-anuncios-bilingues.md)); Kemi and the FAQ in English were done in phase F7 ([chapter 65](65-kemi-y-faq-en-ingles.md)) and the es/en parity of the screens in phase F8 ([chapter 66](66-paridad-de-idiomas-del-frontend.md)).

Every message in this chapter is in the [FAQ](faq.md#bilingual-messages-f3). Decisions and tests of the batch: [mensajes-f3-decisiones.md](../../mensajes-f3-decisiones.md). How a request's language is resolved: [chapter 59](59-idioma-de-los-mensajes.md). Each person's saved language: [chapter 60](60-idioma-preferido.md).

## 1. What it does and who can

There is **no new permission and no new module**: each feature uses its screen's. The language is applied on its own; nothing is turned on or configured.

| Feature | Permission | Module | Where |
|---|---|---|---|
| Scheduled report email and «Send now» | `analytics.manage` | `ANALYTICS` | Analytics → Views & reports → **Send by email** block; `POST /api/v1/analytics/reports/{id}/deliver` |
| Last delivery of the report (`lastDeliveryMessage`) | The one that already lets you see the view | `ANALYTICS` | The same block; `GET /api/v1/analytics/reports/{id}` |
| Notice log reasons | `notifications.manage` **or** `notifications.view` | `SYSTEM` | System → Notification rules → **Log** tab; `GET /api/v1/notifications/log` |
| Scheduled jobs result | `jobs.manage` **and** `jobs.view` | `SYSTEM` | System → Scheduled jobs; `GET /api/v1/jobs`, `/jobs/{key}`, `/jobs/{key}/runs` |
| Activity CSV | `admin.audit` | No module of its own | `GET /api/v1/audit/activity/export.csv` |
| Integrations inbox CSV | `integrations.inbox` | `INTEGRATIONS` | System → Integrations / API → **Inbox** tab → **Download pending (CSV)**; `GET /api/v1/integrations/inbox/export` |
| Inbox reason, and reason of the last attempt of an outbound delivery | `integrations.inbox` | `INTEGRATIONS` | **Inbox** and **Outbox** tabs; `GET /api/v1/integrations/inbox`, `/integrations/outputs` |
| Result of an integration's runs | `integrations.view` | `INTEGRATIONS` | **Integrations** tab and its history; `GET /api/v1/integrations`, `/{publicId}/runs`; the response of «Run now» (`POST /{publicId}/run`) requires `integrations.manage` |
| Status of an integration output | `integrations.manage` for the preview (`POST /api/v1/integrations/{publicId}/output/preview`); the automatic send runs with no person | `INTEGRATIONS` | Output preview and automatic send; **Status (name)** field (`statusLabel`) |

## 2. How it is used

### 2.1 Scheduled report email

A view of your own is scheduled in the view builder, **Send by email** block (fields and validations in detail: [chapter 01, §8.2.1](01-plataforma-y-seguridad.md)). What is new is **which language it arrives in**.

When it is due (or when someone presses **Send now**) the system splits the recipients by language:

1. If the email belongs to a person with a **user in Teikem** (compared ignoring upper/lower case; if several accounts have that email the active one is taken, and if several are active, the oldest), they receive the report in **their language** (chapter 60). The person does not have to belong to the same company.
2. If the email is **loose** (nobody with that email has a user), it receives the report in the **report owner's** language.
3. The report is run **once per language** (not once per person) and each group receives its email. Everyone gets **the same subject**: `{Company} · {Report} · {date}`; the subject carries no words and does not change.

What comes out in the reader's language and what does not:

| Changes | Does not change |
|---|---|
| The period («Últimos 7 días» / «Last 7 days», «Últimos 30 días» / «Last 30 days», «Este mes» / «This month», «Todo el historial» / «All history») | The report name and the company name (you wrote them) |
| The «Sí» / «Yes» of yes/no fields («No» is the same) | The format of amounts (two decimals) and dates (company time): the same in both languages |
| The text «No hay datos en el período.» / «There is no data for the period.» | The data people wrote (names, codes, notes) |
| The note «Se muestran {n} de {total} filas. Vea el resto en Teikem.» / «Showing {n} of {total} rows. See the rest in Teikem.» | |
| The column labels and catalog values, which the system already has in both languages | |

One email comes out **complete in a single language**: nothing is mixed.

**The result of the delivery** (`lastDeliveryMessage`) is stored in Spanish and shown in the language of **whoever is looking**. Example with the screen in English, after **Send now**: «Sent now: Sent to 3 recipient(s) with 12 row(s).» (in the database it stays «Manual: Enviado a 3 destinatario(s) con 12 fila(s).»). In «Send now» the response (`message`) comes out in the language of whoever pressed the button, even if the recipients read in another.

### 2.2 Activity CSV (API)

`GET /api/v1/audit/activity/export.csv` (same filters as the activity: `kind`, `text`, `from`, `to`; up to 2000 rows; UTF-8 with BOM). It comes out in the request's language:

| | Spanish (as always) | English |
|---|---|---|
| Headers | `Cuando,Tipo,Usuario,Detalle,IP,Correlacion` | `When,Type,User,Detail,IP,Correlation` |
| File name | `actividad-YYYYMMDD-HHmm.csv` | `activity-YYYYMMDD-HHmm.csv` |
| «Type» column | `Seguridad · Inicio de sesión · Éxito` / `Cambio · Modificación · Compañía` | `Security · Sign-in · Success` / `Change · Update · Company` |

The Type column used to start with the code `security` or `change`; now it starts with the label («Seguridad»/«Cambio» or «Security»/«Change»). **If an integration read that code, it must be adjusted.** The detail (JSON) is not translated.

The **Export CSV** button of the **Activity** tab (System → Security & audit) **does not use this endpoint**: it builds its own file in the browser, with the screen's language since before this phase.

### 2.3 Integrations inbox CSV

**Download pending (CSV)** in System → Integrations / API → **Inbox** downloads the **Pending** items (up to 200; with the integration filter if there is one). The server builds the file and names it in the language of the screen; the web uses that name.

| | Spanish (as always) | English |
|---|---|---|
| Headers | `integracion,archivo,fila,referencia,motivo,fecha` | `integration,file,row,reference,reason,date` |
| File name | `bandeja-integraciones.csv` | `integrations-inbox.csv` |
| «reason» column | The stored reason | The reason translated, if the system knows it (section 3) |

The date is UTC (`YYYY-MM-DD HH:mm`). With the API: send `Accept-Language: en` (or `X-Lang: en`, or `?lang=en`); the name travels in `Content-Disposition`, which the API lets the web read.

### 2.4 Stored results and skip reasons

All of them are stored in Spanish (what is stored is not migrated) and **are translated when shown** if the system knows the message. If it does not, it comes out as is; never empty and never an error.

| Where it is seen | API fields | Example Spanish → English |
|---|---|---|
| System → Scheduled jobs (last result and **View history**) | `lastMessage`, `lastError`; in the history `message`, `error` | «Nada que limpiar.» → «Nothing to clean up.»; «3 enviados, 1 sin teléfono, 0 por reintentar.» → «3 sent, 1 without a phone, 0 to retry.» |
| System → Notification rules → **Log**, Detail column | `error` | «El usuario silenció este aviso.» → «The user muted this notice.» |
| System → Integrations / API → **Integrations** and its history | `lastMessage`; in the history and in each file `message`; the response of «Run now» | «2 archivo(s): 10 envío(s) creado(s), 1 a la bandeja.» → «2 file(s): 10 shipment(s) created, 1 to the inbox.» |
| **Inbox** tab, Reason column | `reason` | «El envío no se pudo procesar.» → «The shipment could not be processed.» |
| **Outbox** tab | `error` | «El servidor respondió 503.» → «The server responded 503.» |
| **Send by email** block of a view | `lastDeliveryMessage` | «Enviado a 3 destinatario(s) con 12 fila(s).» → «Sent to 3 recipient(s) with 12 row(s).» |

Notice log skip reasons that this phase translated (the notice stays «Skipped»; it is not an error):

| Spanish | English |
|---|---|
| El cliente no tiene ruta de venta ni vendedor preferido con usuario activo. | The client has no sales route or preferred seller with an active user. |
| La compañía no tiene encendido «Avisar al cliente» (Ajustes → Avisos de vencimiento). | The company does not have «Notify the client» turned on (Settings → Expiry notices). |
| El cliente tiene apagado el aviso de documentos por vencer. | The client has the expiring documents notice turned off. |
| El cliente no tiene correo principal ni contactos marcados «Recibe avisos por correo». | The client has no main email and no contacts marked «Receives email notices». |
| La orden no tiene un encargado del almacén con usuario activo en la compañía. | The order has no warehouse assignee with an active user in the company. |
| Quien registró la modificación ya no es una persona activa de la compañía. | The person who registered the change is no longer an active member of the company. |
| La modificación se aplicó al registrarla: quien la registró ya lo sabe. | The change was applied when it was registered: the person who registered it already knows. |
| La orden no tiene un vendedor con usuario activo en la compañía. | The order has no seller with an active user in the company. |
| El cliente no tiene correo principal ni contactos marcados con correo. | The client has no main email and no contacts marked with email. |
| Ningún cliente activo de la cadena tiene ruta de venta ni vendedor preferido con usuario activo. | No active client of the chain has a sales route or preferred seller with an active user. |

The other Log reasons (for example «El destinatario no tiene correo.» → «The recipient has no email.», or «La orden OV-00012 se canceló antes de enviar el aviso.» → «Sales order OV-00012 was cancelled before the notice was sent.») already came out translated since F1.

### 2.5 Status of an integration output

An outbound integration builds files or calls for **another system**, with nobody signed in. The **Status (name)** field (`statusLabel`) comes out in the **company's language** (System → Tenant settings → **Default language**), never in the language of whoever looks at the preview: with the company in English it reads «Delivered»; in Spanish, «Entregada». The **Status** field (`status`, the code) does not change. `statusLabel` used to always come out in Spanish. It applies to the preview, to **Send now** and to the automatic send.

The **headers** you wrote in the output columns are never touched.

A delivery that was already built keeps its content as it was built: it is not rebuilt when the company's language changes.

## 3. What is translated and what is not

| Translated | Not translated |
|---|---|
| The fixed text of the report email (period, «no data», yes/no, rows note) | The report name, the company name and the data |
| The headers, the type and the file name of both CSV files | The detail (JSON) of the Activity CSV |
| The results and reasons the system knows (template in the dictionary) | **A reason the system does not know**: an old text the code no longer writes, or the error text of another program (for example «550 mailbox unavailable» from an email provider). It comes out as is |
| The status label of an output, in the company's language | Column headers defined by the user |

**Inbox reasons built from several parts (an F3 limit, solved in F4).** A reason that joins several messages («Hay líneas con errores; revise el detalle del envío. | Fila 3 · pieceNumber: El número de pieza PCS-1 se repite en la fila 1 del archivo.») is translated **part by part** (the parts are separated by « | »), including the «Fila N · field:» prefix («Row N · field:»). In F3 it came out entirely in Spanish (capture `frontend/img/f3-bandeja-en.png`); with F4 it comes out in English (capture `frontend/img/f4-bandeja-en.png`). What **is still not translated** is a part whose message the system does not know, which comes out as is, and file names (`pedidos.csv`); the field name (`pieceNumber`) comes out with its label («Row 3 · Piece no. (label): …» / «Fila 3 · N.º de pieza (label): …»; what is stored keeps the key). Full detail in [chapter 62](62-avisos-al-chofer-historial-e-importaciones-bilingues.md), section 2.5.

**Known limit: the recipient's name inside a Notice log reason.** The name between « » (for example, in `«Vendedor de la orden» has no email.` the name is «Vendedor de la orden») comes out in the **company's** language, not the request's: the rest of the sentence does follow the screen.

**What is already stored** is not changed: an old result is translated when shown if its text matches a known message; if not, it comes out as it is.

## 4. Validations and messages

This phase **adds no new validations**: there are no new fields and no new errors. The only errors touching these features are those of **Send now** and the platform ones. With the screen in English each message comes out in English; `code` does not change.

### Send now (`POST /api/v1/analytics/reports/{id}/deliver`)

| Field / case | Rule | Message in Spanish | English | HTTP |
|---|---|---|---|---|
| View (`id`) | Must exist and be active | Vista '{id}' no encontrado. | View '{id}' not found. | 404 |
| View | Cannot be a system view | Los informes de sistema no se programan; guarde una copia propia. | System reports cannot be scheduled; save your own copy. | 400 (`errors.report`) |
| Caller | Must be the owner or have the view shared with edit permission | No tiene permiso para enviar este informe. | You do not have permission to send this report. | 403 |
| View | Must have an owner | El informe no tiene dueño para correrlo. | The report has no owner to run it. | 400 (`errors.report`) |
| `deliveryEmails` | There must be recipients (and a schedule) | El informe no tiene programación ni correos destinatarios. | The report has no schedule or recipient emails. | 400 (`errors.deliveryEmails`) |

### Result of a delivery (not errors: the API answers 200)

The result carries `status` (`SENT`, `SKIPPED` or `FAILED`) and `message`. In the scheduled job it is stored in the report; in «Send now» it is also returned.

| `status` | When | Message in Spanish | English |
|---|---|---|---|
| `SENT` | It went out to everyone | Enviado a {n} destinatario(s) con {filas} fila(s). | Sent to {n} recipient(s) with {rows} row(s). |
| `SKIPPED` | The platform has no email configured | El envío de correo no está configurado. | Email sending is not configured. |
| `SKIPPED` | The owner is no longer active | El dueño del informe ya no está activo. | The report owner is no longer active. |
| `FAILED` | The report could not be run (for example, the owner lost the permission to read the source); **no email goes out** | No se pudo correr el informe: {motivo} | The report could not be run: {reason} |
| `FAILED` | Someone could not be reached | No se pudo enviar a: {correos} | Could not send to: {emails} |

With **Send now** the result stored in the report carries the prefix «Manual: » (in English it is shown as «Sent now: »). In the view's block, with the screen in English, a skipped or failed delivery reads «Not sent: {reason}» or «Could not send: {reason}», and the {reason} comes out in English.

### Platform (CSV and result screens)

| When | Message in Spanish | English | HTTP |
|---|---|---|---|
| No session | No autenticado. | Not authenticated. | 401 |
| Without the permission in section 1 | No tiene permiso para esta acción. | You do not have permission for this action. | 403 |
| The module is not turned on | El módulo '{módulo}' no está habilitado para esta compañía. | The '{module}' module is not enabled for this company. | 403 |

## 5. Statuses and transitions

This phase **has no statuses and no transitions**: it changes the state of no document. The only similar thing is the **status of the last delivery** of a report (`SENT`, `SKIPPED`, `FAILED`), which is **overwritten** on each delivery; it is not a flow with step rules. It is written by the `REPORT_DELIVERY` job (every 5 minutes) or **Send now**. It blocks no action: a `FAILED` or `SKIPPED` report is tried again on its next occurrence, and **Send now** can be pressed again whenever you want.

## 6. Frequently asked questions

**One recipient got the report in English and another in Spanish.**
That is expected: each email comes out in its recipient's language (section 2.1). If the email is loose, it comes out in the report owner's language.

**I want a person to receive the report in another language.**
A person's language is changed by them with the language selector on their screen (chapter 60). It cannot be chosen per report.

**The report subject did not change language.**
That is expected: it is `{Company} · {Report} · {date}` and carries no system words.

**Amounts and dates in the English email use the same format as in Spanish.**
That is expected: only the text changes; the format of amounts and dates is the same in both languages.

**The delivery result came out in Spanish on the English screen.**
If it is a text the system does not know (old, cut to 400 characters or from another program), it comes out as is. Note the full message and report it to support: if it is the system's, it is added to the dictionary.

**The inbox reason is still in Spanish with the screen in English.**
Since F4, reasons made of several parts are translated part by part (section 3). If something still comes out in Spanish, it is a part the system does not know (an old text or one from another program): it comes out as is. Write down the full reason and report it to support.

**The Activity CSV no longer has `change` or `security` in the Type column.**
It now carries the label in the request's language. Adjust the integration's reading, or ask for the CSV with the `Accept-Language: es` header if you need the labels in Spanish.

**My output's status label changed from «Entregada» to «Delivered».**
That is expected if the company's language is English: `statusLabel` follows the company's **Default language**. The code (`status`) does not change; if the other system decides by the code, it is not affected.

**I changed the company's language and the deliveries already built did not change.**
That is expected: a delivery keeps its content when it is built. The next ones come out in the new language.

## 7. For support

How to check a case:

1. **Report:** in a test database, set a person's language to English (chapter 60) and use their email as a recipient, together with another email of a person in Spanish. **Send now** sends one email to each group. Do not test against someone else's real email.
2. **CSV:** repeat the download with `Accept-Language: es` and with `Accept-Language: en`; the headers and the file name change.
3. **Stored result:** repeat the `GET` with both languages; in the database the text does not change.

What is stored and what is shown:

| Data | In the database | In the response |
|---|---|---|
| `ReportDefinition.LastDeliveryMessage` | Spanish («Manual: …» if manual) | Request's language |
| `ScheduledJob.LastMessage` / `LastError` and the runs | Spanish | Request's language |
| Result of integration runs and inbox reasons | Spanish | Request's language |
| `NotificationLog.Error` | Spanish | Request's language |
| `IntegrationOutput.Content` | Built with the company's language at that moment | As is |

## 8. For developers

- **Server CSV:** `LocalizedCsv` (`src/Teikem.Infrastructure/Localization/LocalizedCsv.cs`): `HeaderLine`, `FileName`, `Escape`, `Utf8WithBom`; a column with a fixed header is a `CsvColumn(es, en)`. The language is `TenantContext.Lang`. It is not used for `ExportColumn.Header` or `OutputColumn.Header`.
- **Stored result:** `StoredResultText.Show(localizer, text, lang)`; what is stored stays in Spanish. A new result needs its key in `Localization/en/*.json` (`informes-y-avisos.json`, `integraciones-y-jobs.json`).
- **Result of a report delivery:** `ReportDeliveryMessages` (text in Spanish) and `ReportDeliveryDisplay.Localize` (translates when shown, with «Manual: » and «No se pudo correr el informe: » by parts).
- **Report by language:** `ReportDeliveryService.LanguageGroupsAsync` groups the recipients with `ILanguageResolver.ForUserAsync` and runs the report with each group's `TenantContext.Lang`.
- **Output:** `OutputBuilder.BuildAsync(integration, …)` uses `ILanguageResolver.ForTenantAsync(integration.TenantId)`.
- **Coverage test:** `MessageCoverageTests` requires the English version of every exception message and of the notice skip reasons, including those of `NotificationContextResolution.Empty`.
