# 63 — System names: reports, indicators, charts, roles and «Formato estándar» in the language of the screen

<!-- kemi:staff -->

> **English edition.** Translation of the Spanish chapter [`../63-nombres-de-sistema-bilingues.md`](../63-nombres-de-sistema-bilingues.md) (Phase F5 of the bilingual messages plan, 2026-12-03). The Spanish manual is the reference. What the system **stores** is in Spanish (that is the text in the code), so the stored names are quoted in Spanish and what you see in English next to them.

Phase F5 of the bilingual messages plan (2026-12-03). Some names are **not written by a person: the platform seeds them** in every company. Until now they always came out in Spanish, even with the screen in English. This phase shows them in the language of whoever is looking:

1. the **reports** (Views), **indicators** and **charts** that come from the factory («Actividad reciente», «Usuarios activos», «Envíos por estatus»…), also on the **Day pulse**;
2. the **template roles** every company receives when it is created («Despachador», «Facturación», «Admin de compañía»…), in the role list, in the selectors and in each user's chips;
3. the export template **«Formato estándar»** that every company gets by itself.

The rule is the usual one: **who is going to read this?** Whoever makes the request reads it, so it comes out in the language of **their screen**.

| What | Read by | Language |
|---|---|---|
| Name of a system report, indicator or chart (lists, record, value, Pulse) | Whoever looks at the screen | The **request's** |
| Seeded company chart (the two with a seed key) while it keeps its name | Whoever looks at the screen | The **request's** |
| Name of a template role (role list, selectors, chips, change log, recipients of notification rules, history of sent notices) | Whoever looks at the screen | The **request's** |
| Name of the «Formato estándar» template (list, record and the template name every export returns) | Whoever exports | The **request's** |
| What a person created or **renamed** (an own report, an own role, a renamed template) | Whoever opens it | **Never changes** |

> **How it works.** The system keeps **storing** the name in Spanish and **translates it when showing it**. No row of the database was changed: the stored name is the key the reseeding, the corrections by name and the propagation of permissions use to find each thing. That is why a template role is stored with its internal key (`Dispatcher`) and shown as «Despachador» or «Dispatcher» depending on the language. **In Spanish nothing changes**: the only thing translated is the screen in English.

> **Only what was seeded and left untouched.** An element is translated only if **(a)** the platform seeded it and it keeps **exactly** its name and **(b)** the dictionary has that exact phrase. If someone renamed it, even to another known phrase, it comes out **as is**. A name without a translation comes out in Spanish, never empty and never as an error. A name is **never** translated halfway (templates with blanks are not used).

> **What did not change.** There is no `db-update`, and no new permissions, modules or statuses. The **column headers** of export templates and of outbound integrations are **not touched**: they are a contract with third parties (QuickBooks and other systems). The role name sent when assigning roles is still the stored one (`Dispatcher`).

> **What is not in this phase.** Kemi and the FAQ in English were done in phase F7 ([chapter 65](65-kemi-y-faq-en-ingles.md)) and the es/en parity of the screens in phase F8 ([chapter 66](66-paridad-de-idiomas-del-frontend.md)). Announcements in Spanish and English were done in phase F6 ([chapter 64](64-anuncios-bilingues.md)). See «What is left out of this batch» in [mensajes-f5-decisiones.md](../../mensajes-f5-decisiones.md) (Spanish).

Menu and button names are quoted as shown with the interface in English; the Spanish name is in parentheses the first time. The [FAQ](faq.md#bilingual-messages-f5) has this chapter's questions. Decisions and tests of the batch: [mensajes-f5-decisiones.md](../../mensajes-f5-decisiones.md). How a request's language is resolved: [chapter 59](59-idioma-de-los-mensajes.md). Each person's saved language: [chapter 60](60-idioma-preferido.md). Scheduled reports and CSV files: [chapter 61](61-informes-csv-y-resultados-bilingues.md). Imports and the inbox: [chapter 62](62-avisos-al-chofer-historial-e-importaciones-bilingues.md).

## 1. What it does and who can

There is **no new permission and no new module**: each screen uses its own. The language is applied by itself; it is not switched on or configured.

| Feature | Permission | Module | Where |
|---|---|---|---|
| Reports with their name in the language of the screen | `analytics.view` (create and edit: `analytics.manage`) | `ANALYTICS` | Analytics → **Views & reports**; `GET /api/v1/analytics/reports` and `…/reports/{id}` |
| Indicators | `analytics.view` | `ANALYTICS` | Analytics → **Indicators**; `GET /api/v1/analytics/indicators` and its value |
| Charts | `analytics.view` | `ANALYTICS` | Analytics → **Charts**; `GET /api/v1/analytics/charts` and its data |
| Indicators and charts on the Pulse | `pulse.indicators` and `pulse.charts` (each panel has its own) | No module of its own on the controller | **Day pulse**; `GET /api/v1/analytics/pulse` |
| Role list | Any signed-in person (create, edit and delete: `admin.roles`) | No module of its own | System → **Roles & users** → Roles tab; `GET /api/v1/roles`, field `displayName` |
| Each user's roles (chips and selector) | `admin.users` | No module of its own | Roles & users → Users tab; `GET /api/v1/users`, field `roleLabels` |
| Export templates | View: `billing.view`, `cod.view`, `driverpay.view` or `purchasing.view`; create, change and deactivate: `billing.export` or `purchasing.manage` | Any of `BILLING`, `COD`, `LTL_GROUND`, `PURCHASING`, `WMS_LOTSERIAL` | The «Export» window of each run and its «Configure…»; `GET /api/v1/export-templates` |
| Name of the template every export returns | `billing.export` (billing and dispatches), `purchasing.manage` (purchases), `cod.remit` (COD remittance), `driverpay.export` (settlement) | `BILLING`, `PURCHASING`, `WMS_LOTSERIAL`, `COD`, `LTL_GROUND` | Accounting → Billing, Purchase accounting, Dispatch accounting, Process deliveries and Driver settlement; field `templateName` |

## 2. How it is used

### 2.1 Reports, indicators and charts

With the screen in English, in Analytics → **Views & reports** the report «Actividad reciente» shows as **Recent activity**, «Kárdex de movimientos» as **Movement ledger** and «Clientes» as **Clients**. In **Indicators**, «Usuarios activos» shows as **Active users**; in **Charts**, «Valor de inventario por categoría» shows as **Inventory value by category** (captures `frontend/img/f5-informes-en.png`, `f5-indicadores-en.png` and `f5-graficos-en.png`; in Spanish, the `-es` ones).

What is translated:

- The **name** in the list, in a report's record, in an indicator's value and in a chart's data.
- The same name on the **Day pulse** (captures `f5-pulso-en.png` and `f5-pulso-en-oscuro.png`).
- The **report list** is sorted by the name you see: in English, system ones first and then alphabetically by the English name. The indicator and chart lists **keep their usual order** (the list order and, within it, the name stored in Spanish): in English, within one group, it may not come out alphabetical.

What is **not** translated:

- A report, indicator or chart **a person created**, even if it has the same name as a factory one.
- A system indicator or chart whose name someone changed directly in the database.
- Names that already came translated before (sales, rentals and finance): they stay the same.
- **Descriptions**: they were already bilingual and do not change.

**The two seeded charts of the company.** «Valor de inventario por categoría» and «Movimientos de inventario por tipo» are not system ones: the company has them and can edit them. They are translated **while they keep their seeded name**. If a person renames them (even to another phrase of the dictionary), from then on they come out as is in both languages. If you open one with the screen in English and **save it without touching the name**, the stored name stays in Spanish and keeps being translated: opening and saving in English does not rename it.

The names this dictionary translates are in section 8.

### 2.2 Template roles

Every company receives the roles of the system templates when it is created. The database stores them with an **internal key** and the screen shows them with their label:

| Stored key | Spanish | English |
|---|---|---|
| `TenantAdmin` | Admin de compañía | Tenant admin |
| `Dispatcher` | Despachador | Dispatcher |
| `Billing` | Facturación | Billing |
| `Sales` | Ventas | Sales |
| `SalesSupervisor` | Supervisor de ventas | Sales supervisor |
| `SalesOffice` | Oficina de ventas | Sales office |
| `WarehouseOperator` | Operador de almacén | Warehouse operator |
| `CustomerService` | Servicio al cliente | Customer service |
| `Driver` | Chofer | Driver |
| `ReadOnly` | Solo lectura | Read only |

Where the label shows:

- The **role list** (Roles & users → **Roles** tab), the edit window and the delete window. The list is sorted on screen by the name you see.
- Each user's **role chips** (**Users** tab) and the **role selector** when creating a user or changing their roles (captures `frontend/img/f5-lista-roles-en.png`, `f5-lista-roles-en-oscuro.png` and `f5-nuevo-usuario-roles-en.png`).
- The roles offered to **share** a report, indicator or chart (**Who sees it**) and as **recipients of a notification rule**.
- In **Send notices**, the summary of who it was sent to (it is stored with the text in the language of whoever sends; it is not translated again) and, in chat, the list of roles and the title of a group created from a role (also stored in the language of whoever creates it).
- In **Security & audit**, the change row of a role names the role in the language of the screen. The rows of a role's permissions do not change.
- In the roles column of the users data (for example, the «Usuarios de la compañía» report).

What does **not** change: a role the company **renamed** or **created** comes out as is in both languages. What is sent when assigning roles (`PUT /api/v1/users/{id}/roles`) is still the stored name (`Dispatcher`); the screen does it by itself.

**When saving a role.** The editor shows «Despachador». If you open it and save without touching the name, the name does not change and the key `Dispatcher` is kept (the propagation of new permissions and the update scripts depend on it). If you type another name, it is renamed and from then on it comes out as is.

### 2.3 Export template «Formato estándar»

The first time a company consults a scope (billing, COD remittance, driver settlement, purchase accounting or dispatch accounting) it receives a template with all the columns, stored as «Formato estándar». With the screen in English it shows as **Standard format** in the template list, in the «Export» window (selector **Template**, capture `frontend/img/f5-plantilla-exportacion-en.png`) and in the template name each export returns (`templateName`).

- It is translated only if the stored name is **exactly** «Formato estándar». Renamed («Formato QuickBooks», «formato estándar»), it comes out as is.
- **Column headers are not translated.** The file (CSV or TXT) comes out the same in both languages: headers, delimiter, dates and file name.
- When you edit the template with the screen in English and save without touching the name, the stored name is kept.
- **Repeated name.** You cannot create (or rename to) a template with the name another one is **shown** with. With the screen in English, creating «Standard format» next to an unrenamed «Formato estándar» gives the 409 «Ya existe una plantilla con ese nombre.» (section 4).

### 2.4 Scheduled report by email

The code that sends the report passes the name through the same translator, with the language of each recipient group. **Today nothing changes in practice**: a system report cannot be scheduled or sent («Send now» rejects it and the scheduled sending only takes own reports), and an own report comes out as is.

### 2.5 What was already stored

Nothing was migrated. Everything is translated **when shown**, also what was seeded before this phase. A new company seeds the names in Spanish, as always.

### 2.6 Field label in the integrations inbox reason

A related change, **outside the F5 plan**, is in the same working tree and is documented in [chapter 62](62-avisos-al-chofer-historial-e-importaciones-bilingues.md), section 2.5: in the inbox reason the field name of the file (`pieceNumber`) comes out with the label of the import screen, in the language of whoever looks («N.º de pieza (label)» / «Piece no. (label)»). In Spanish it changes too. What is stored keeps the key. It is noted here only so that whoever compares F4 with F5 is not surprised.

## 3. What is translated and what is not

| Translated | Not translated |
|---|---|
| Name of the system reports, indicators and charts, with the exact phrase in the dictionary | What a person created or renamed |
| The two seeded charts of the company, while they keep their name | Those same charts once renamed |
| Label of the 10 template roles | A renamed or own role; the stored name sent to the server (`Dispatcher`) |
| «Formato estándar» while it is not renamed | The column headers of any export or integration template |
| Field label in the inbox reason (chapter 62, section 2.5) | File names and the values in the file |
| The name in the language of the **request** | The recipients summary of a sent notice and the title of an already created group (they stay in the language of whoever created them) |

## 4. Validations and messages

This phase **adds no new error messages** and no new fields. With the screen in English each message comes out in English; `code` does not change. These are the ones that touch this chapter's names (the exact text comes from the code):

| Field / case | Rule | Message in Spanish | English | HTTP |
|---|---|---|---|---|
| `name` of an export template | Not repeated among the active ones of the scope, ignoring case and accents; **since F5 neither** the name the unrenamed «Formato estándar» is shown with | Ya existe una plantilla con ese nombre. | A template with that name already exists. | 409 |
| `publicId` of the template | Must exist and be active | Plantilla de exportación no encontrada. | Export template not found. | 404 |
| `name` of a role | Required | El nombre es obligatorio. | The name is required. | 400 (`errors.name`) |
| `name` of a new role | Not repeated in the company (compares the **stored** name) | Ya existe el rol '{name}'. | The role '{0}' already exists. | 409 |
| Role with users | Not deleted while it has users | El rol tiene usuarios asignados; reasígnelos antes de eliminarlo. | The role has assigned users; reassign them before deleting it. | 409 |
| `name` of a new report, indicator or chart | Required | El nombre es obligatorio. | The name is required. | 400 (`errors.name`) |
| `name` of a report | Not repeated among the active ones of the same source (compares the **stored** name) | Ya existe una vista '{name}' para {source}. | A view '{0}' already exists for {1}. | 409 |
| `name` of an indicator | Not repeated among the active ones (compares the **stored** name) | Ya existe el indicador '{name}'. | The indicator '{0}' already exists. | 409 |
| `name` of a chart | Not repeated among the active ones (compares the **stored** name) | Ya existe el gráfico '{name}'. | The chart '{0}' already exists. | 409 |
| Not signed in | — | No autenticado. | Not authenticated. | 401 |
| Without the permission in section 1 | — | No tiene permiso para esta acción. | You do not have permission for this action. | 403 |
| The module is not switched on | — | El módulo '{module}' no está habilitado para esta compañía. | The '{module}' module is not enabled for this company. | 403 |

> **Beware of repeated names.** Only export templates also compare the name that is **shown**. For roles, reports, indicators and charts the comparison is with the **stored** name (in Spanish): with the screen in English you can create, for example, an own indicator «Active users» next to the system one «Usuarios activos» (which shows as «Active users»). It gives no error; the list will show two equal ones. If it happens, rename the own one.

## 5. Statuses and transitions

This phase **adds no statuses or transitions** and blocks no action: it only changes the text some names are shown with. Actions on these elements stay as they were: **system** reports, indicators and charts are not edited or deleted («Los elementos por default de la plataforma no se editan ni se eliminan.», 403; in English «Platform default items cannot be edited or deleted.»); a role is not deleted while it has users; an export template is deactivated, not deleted, and the last one of the scope is not deactivated.

## 6. Frequently asked questions

**With the screen in English, a report is still in Spanish.**
Either a person created it (it is not translated), or someone renamed the factory one, or its name is not in the dictionary. Copy the full name and report it to support: if it is a factory one, it gets added.

**Why does the role show as «Dispatcher» in English but the system uses the same name when assigning it?**
Because `Dispatcher` is the stored key and also the English label. In Spanish it shows as «Despachador» and `Dispatcher` is still what is sent. It is normal.

**I renamed a role to «Despachador» and now there are two equal ones.**
Creating a role compares the stored name, which is not «Despachador» but `Dispatcher`: it does not warn. Rename the own role to tell them apart. The same happens with reports, indicators and charts (section 4).

**I saved the «Standard format» template and the file came out with the same headers as always.**
It is expected: the name is translated, the column headers are not (they are a contract with QuickBooks or other systems).

**The indicator has a different name on the Pulse than in the list.**
It should not: both use the same translator. If you see it, reload the screen; if it persists, report it with a screenshot.

**Was what was already stored translated?**
It is **shown** translated; the database did not change.

## 7. For support

How to check a case (test API, never production):

1. **Reports:** `GET /api/v1/analytics/reports` with `Accept-Language: en` and with `es`; compare `name`. System ones change; own ones do not.
2. **Roles:** `GET /api/v1/roles` with both languages; `name` is always the key and `displayName` is the one shown. `GET /api/v1/users`: `roles` and `roleLabels` come in the same order.
3. **Template:** `GET /api/v1/export-templates?scope=BILLING` with both languages; `name` changes; the columns do not.
4. **In the database:** `ReportDefinition.Name`, `IndicatorDefinition.Name`, `ChartDefinition.Name`, `Role.Name` and `ExportTemplate.Name` do not change language.

| Data | In the database | In the response |
|---|---|---|
| `ReportDefinition.Name` / `IndicatorDefinition.Name` (`IsSystem = 1`) | Spanish | Language of the request |
| `ChartDefinition.Name` (system, or with an unrenamed `SeedKey`) | Spanish | Language of the request |
| `Role.Name` of a template | Internal key (`Dispatcher`) | `name` = the key; `displayName` = label in the language of the request |
| `ExportTemplate.Name` = «Formato estándar» | Spanish | Language of the request |
| `Announcement.AudienceText` | Text in the language of whoever sent | As is |

## 8. Factory names the dictionary translates

These are the exact phrases (Spanish as stored → English). Reports, indicators and charts of sales, rentals and finance that already had a translation before are not repeated here. «Accesos fallidos» and «Documentos por vencer» are both a report and an indicator.

**Views & reports** (17 names in this dictionary)

| Spanish (as stored) | English |
|---|---|
| Actividad reciente | Recent activity |
| Accesos fallidos | Failed access attempts |
| Usuarios de la compañía | Company users |
| Cambios por usuario y acción | Changes by user and action |
| Clientes | Clients |
| Envíos | Shipments |
| Vehículos | Vehicles |
| Documentos por vencer | Expiring documents |
| Rutas | Routes |
| Inventario | Inventory |
| Inventario bajo mínimo | Inventory below minimum |
| Productos por cliente dueño | Products by owning client |
| Kárdex de movimientos | Movement ledger |
| Movimientos por tipo y producto | Movements by type and product |
| Ajustes de inventario | Inventory adjustments |
| Próximos a vencer | Expiring soon |
| Recepciones con diferencia | Receipts with variance |

**Indicators** (23 names in this dictionary)

| Spanish (as stored) | English |
|---|---|
| Cambios registrados | Recorded changes |
| Permisos denegados | Permissions denied |
| Usuarios activos | Active users |
| Usuarios sin MFA | Users without MFA |
| Clientes activos | Active clients |
| Envíos en curso | Shipments in progress |
| COD por cobrar | COD to collect |
| Órdenes de trabajo abiertas | Open work orders |
| Envíos sin chofer asignado | Shipments without an assigned driver |
| Envíos en excepción | Shipments in exception |
| Envíos con SLA en riesgo | Shipments with SLA at risk |
| Entregas dentro del SLA | Deliveries within SLA |
| Rutas sobre el máximo de paradas | Routes over the stop limit |
| Productos activos | Active products |
| Inventario disponible | Available inventory |
| Movimientos registrados | Recorded movements |
| Valor de inventario a costo | Inventory value at cost |
| Productos bajo mínimo | Products below minimum |
| Valor de inventario a venta | Inventory value at sale price |
| Tareas de almacén pendientes | Pending warehouse tasks |
| Unidades recibidas | Units received |
| Conteos con diferencia | Counts with variance |
| Descuadres pendientes | Pending discrepancies |

**Charts** (15 names in this dictionary)

| Spanish (as stored) | English |
|---|---|
| Cambios por acción | Changes by action |
| Cambios por usuario | Changes by user |
| Eventos de seguridad por día | Security events per day |
| Usuarios por rol | Users by role |
| Contratos por estatus | Contracts by status |
| Envíos por estatus | Shipments by status |
| Envíos por estado del SLA | Shipments by SLA state |
| Rutas por estatus | Routes by status |
| Valor de inventario por categoría | Inventory value by category |
| Disponible por categoría | Available by category |
| Movimientos por tipo | Movements by type |
| Movimientos por usuario | Movements by user |
| Productos por categoría | Products by category |
| Movimientos por día | Movements per day |
| Movimientos de inventario por tipo | Inventory movements by type |

## 9. For developers

- **Reports, indicators and charts:** `SeededNameText` (`src/Teikem.Infrastructure/Localization/SeededNameText.cs`): `IsSeeded(…)` decides whether the name is the seeded one (`IsSystem`, or a chart with a `SeedKey` that keeps the name from `SystemAnalyticsSeeder`), `Show(…)` / `ShowName(…)` translates **only with the exact phrase** of the dictionary and only in English, and `KeepStoredIfShown(…)` keeps the stored name when the screen returns the translated one. `AnalyticsService` applies it when building the DTOs (`ReportDto`, `AnalyticsDefinitionDto`, `IndicatorValueDto`, `ChartDataDto`) and when saving. The dictionary is `Localization/en/nombres-analisis.json`; the names in `SalesAnalyticsRules`, `RentalAnalyticsRules` and `FinanceAnalyticsRules` have their translation in `sales.json`, `wms-a.json`, `wms-b.json` and `system-analytics.json`.
- **Roles and «Formato estándar»:** `TemplateNameText` (`Localization/TemplateNameText.cs`): `Role(name, lang)` uses `PermissionCatalog.RoleTemplateLabels` (es/en) and returns the name as is if it is not a template; `IsShownRoleName(…)` avoids renaming a role when the editor returns the shown label; `ExportTemplate(…)` and `IsShownExportTemplateName(…)` do the same with «Formato estándar» (`Localization/en/nombres-plantillas.json`). `RoleDto.DisplayName` and `UserSummaryDto.RoleLabels` are new (optional) API fields: the web's generated client (`schema.d.ts`) carries them and the web uses `displayName || name`.
- **A new place that shows a role name** must go through `TemplateNameText.Role(name, tenant.Lang)`; one that shows the name of a report, indicator or chart, through `ShowName`. What is **stored** (the summary of a notice, the title of a group) stays in the language of whoever creates it.
- **Coverage:** the class `TemplateNameTexts` (ends in «Texts») and the `name` arguments of the local functions `Report`, `Indicator` and `Chart` of `SystemAnalyticsSeeder` are harvested by `MessageHarvester` (region «F5 (K1)»); `MessageCoverageTests` demands their English version. It **does not watch** a seeded name that arrives some other way.
- **Field label in the inbox:** `ImportResultText.FieldLabel(field, lang)` (table `FieldLabels`); see chapter 62, section 2.5.
