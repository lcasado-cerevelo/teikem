# 64 — Announcements in Spanish and English: each person receives the notice in their own language

<!-- kemi:staff -->

> **English edition.** Translation of the Spanish chapter [`../64-anuncios-bilingues.md`](../64-anuncios-bilingues.md) (Phase F6 of the bilingual messages plan, 2026-12-03). The Spanish manual is the reference. Error messages are quoted in both languages.

Phase F6 of the bilingual messages plan (2026-12-03). An **announcement** is the manual notice a person sends to others from **System → Send notices** (chapter [16](16-enviar-avisos.md)). A person writes it, so the system **does not translate it**: until now it came out in the language it was written in, for everyone. From this phase on, whoever sends it can **also write the English version** (optional) and each recipient receives the version in **their** language.

The rule is the usual one: **who is going to read this?** It is read by **another person** (not by whoever sends it), so the **saved language of each recipient** is used ([chapter 60](60-idioma-preferido.md)), never the language of the sender's screen.

| What the sender writes | What each recipient receives |
|---|---|
| Only the main title (and text) | **Everyone** receives that one, even if they read in English |
| Main title and text **and** their English version | Whoever has English as their saved language receives **English**; the rest, the main one |

> **How it works.** The notice stores the main text (`Title`, `Body`) and, if written, the English version (`TitleEn`, `BodyEn`). When it is sent, the system decides **once per recipient** which version applies and stores it **already in their language** in that person's bell. That is why the bell shows the text as it was stored when sent: if the person changes language later, the notices already received **do not change**.

> **What did not change.** There are no new permissions, modules or statuses, and no new endpoints: `POST /api/v1/announcements` and `GET /api/v1/announcements` gained optional fields. Notices sent before this phase are **not migrated**: they stay without an English version and look as always. The automatic notices from the rules (chapter [14](14-avisos.md)) were already bilingual and do not change.

> **What is not in this phase.** Kemi and the FAQ in English were done in phase F7 ([chapter 65](65-kemi-y-faq-en-ingles.md)) and the es/en parity of the screens in phase F8 ([chapter 66](66-paridad-de-idiomas-del-frontend.md)). See «What is left out» in [mensajes-f6-decisiones.md](../../mensajes-f6-decisiones.md) (Spanish).

Menu and button names are quoted as seen by whoever has the interface in English. The [FAQ](faq.md#bilingual-messages-f6) has the questions of this chapter. Decisions and tests of the batch: [mensajes-f6-decisiones.md](../../mensajes-f6-decisiones.md) (Spanish). How the language of a request is resolved: [chapter 59](59-idioma-de-los-mensajes.md). Each person's saved language: [chapter 60](60-idioma-preferido.md).

## 1. What it does and who can

| Feature | Permission | Module | Where |
|---|---|---|---|
| Write and send a notice with an optional English version | `notifications.send` (“Send notices to other people”) | `SYSTEM` (always on) | System → **Send notices**; `POST /api/v1/announcements` |
| See both versions in the history | `notifications.send` | `SYSTEM` | System → Send notices → **Sent notices**; `GET /api/v1/announcements` |
| Search for people and roles to notify | `notifications.send` | `SYSTEM` | `GET /api/v1/announcements/people` and `GET /api/v1/announcements/roles` (unchanged) |
| Receive the notice in one's own language | None: it belongs to each person's bell | — | Bell (**Notices**) and Kemi's live notification |

The `notifications.send` permission comes by template with the **Company admin**; it is not given to other roles by default (chapter 16, section 1). Each recipient's language is chosen with their own language selector; it is not configured here.

## 2. How to use it

### 2.1 On the screen

1. Go to System → **Send notices**. Choose whom (**To**), or the switch **Send to everyone in the company**.
2. Write the **Title** and, if you want, the **Text** (“Text (optional)”). It is the **main** text: by custom, Spanish (the screen says so: “Above, Spanish; here, English”).
3. If you want those who read in English to receive it in English, fill in the box **Version in the other language (optional)**: **Title in English** and **Text in English**. If you leave it empty, everyone receives what is above.
4. Press **Send notice**. If it is for everyone, it asks for confirmation with the count.
5. If something is missing or extra between the two versions, the message appears **under the field** and **what you typed is not lost** (section 4). When sent successfully, the form is cleared and says how many people it reached.

![Send notices with the other-version box](../frontend/img/f6-formulario-en-light.png)

![Error under “Texto en inglés” (screen in Spanish) with what was typed kept](../frontend/img/f6-formulario-error-es-light.png)

The `-dark` captures are the dark-theme ones.

### 2.2 Through the API

`POST /api/v1/announcements` (permission `notifications.send`). The new fields are `titleEn` and `textEn`; the rest already existed.

```json
{
  "userIds": [12, 15],
  "roleIds": [5],
  "all": null,
  "title": "Cierre de inventario",
  "text": "Cerramos el inventario el viernes.",
  "titleEn": "Inventory closing",
  "textEn": "We close the inventory on Friday."
}
```

The response (200) is the notice sent, with `title`, `body`, `titleEn`, `bodyEn` (the last two are `null` if no English version was written), `recipientCount` and `readCount` at 0.

### 2.3 Fields

| Field (API) | Screen | Required | Rules |
|---|---|---|---|
| `title` | Title | Yes | Up to 150 characters, no leading or trailing spaces |
| `text` | Text (optional) | No | Up to 1000 characters |
| `titleEn` | Title in English | No | Up to 150 characters. Only spaces = empty |
| `textEn` | Text in English | No | Up to 1000 characters. Only spaces = empty |
| `userIds`, `roleIds`, `all` | To and the switch | One of the three | Unchanged (chapter 16) |

**Both versions say the same thing.** If there is an English version, both must have a title and, if one has text, the other must too:

| `title` | `text` | `titleEn` | `textEn` | Result |
|---|---|---|---|---|
| Yes | — | — | — | Only the main one is sent; everyone receives it |
| Yes | Yes | — | — | Same: everyone receives the main one |
| Yes | — | Yes | — | Sent with a title in both languages, no text |
| Yes | Yes | Yes | Yes | Sent with both versions complete |
| Yes | Yes | Yes | — | **400** `Escriba también el texto del aviso en inglés.` (“Also enter the notice text in English.”) |
| Yes | — | Yes | Yes | **400** `Escriba también el texto del aviso en español.` (“Also enter the notice text in Spanish.”) |
| Yes | any | — | Yes | **400** `Escriba el título del aviso en inglés.` (“Enter the notice title in English.”) |

## 3. What each person receives

| Recipient | Receives | Why |
|---|---|---|
| Saved language `en`, notice with an English version | The English version (title and text) | Rule «who is going to read this?» |
| Saved language `es`, notice with an English version | The main one | Same |
| Anyone, notice **without** an English version | The main one | There is no other version |
| A saved language that is neither `es` nor `en` (broken data, which the mandatory columns of F2b should no longer allow) | The company's language; if that is not valid either, Spanish | The same chain the rest of the system uses (chapter 60) |
| The sender | Does not receive the notice (never notifies themselves) | Unchanged |

Details:

- **The person's saved language counts**, not the language of the sender's screen. An administrator with the screen in English who writes only in Spanish: everyone receives Spanish. And a person with English saved and the browser screen in Spanish receives the notice **in English** (a test fixes this).
- **Live notification.** Whoever has Teikem open sees it instantly and Kemi notifies with the **title** in that person's language. The system makes one live push per version, not one per person.
- **Sender's history.** The **Sent notices** table shows the main title and text and, below, the title and text in English with the **EN** mark. A notice without an English version looks as always. **Export** includes the English version at the end of the notice cell, separated with “ | EN: ” (by reading the code; the exported file was not opened).

![A person's bell with English saved](../frontend/img/f6-campanita-en-light.png)

![The history with both versions](../frontend/img/f6-historial-es-light.png)

## 4. Validations and messages

All errors of this send are **400**, `code` `validation`; the text goes in `errors` under the field indicated and also as `title`. With the screen in English (`Accept-Language: en`) the message comes out in English ([chapter 59](59-idioma-de-los-mensajes.md)). The order of checks is: main title, length of the main text, English version, recipients.

| Field | Rule | Message (Spanish) | Message (English) | HTTP |
|---|---|---|---|---|
| `title` | Required | Escriba el título del aviso. | Enter the notice title. | 400 (`title`) |
| `title` | Up to 150 characters | El título del aviso no puede pasar de 150 caracteres. | The notice title cannot be longer than 150 characters. | 400 (`title`) |
| `text` | Up to 1000 characters | El texto del aviso no puede pasar de 1000 caracteres. | The notice text cannot be longer than 1000 characters. | 400 (`text`) |
| `titleEn` | Up to 150 characters | El título del aviso en inglés no puede pasar de 150 caracteres. | The notice title in English cannot exceed 150 characters. | 400 (`titleEn`) |
| `textEn` | Up to 1000 characters | El texto del aviso en inglés no puede pasar de 1000 caracteres. | The notice text in English cannot exceed 1000 characters. | 400 (`textEn`) |
| `titleEn` | The English text was written without the English title | Escriba el título del aviso en inglés. | Enter the notice title in English. | 400 (`titleEn`) |
| `textEn` | There is an English title, the main one has text and the English one does not | Escriba también el texto del aviso en inglés. | Also enter the notice text in English. | 400 (`textEn`) |
| `text` | There is an English title and text and the main one has no text | Escriba también el texto del aviso en español. | Also enter the notice text in Spanish. | 400 (`text`) |
| `userIds` / `roleIds` | Recipients | The usual ones: see chapter 16, section 4 | — | 400 |
| No session | — | No autenticado. | Not authenticated. | 401 |
| Without the permission | — | No tiene permiso para esta acción. | You do not have permission for this action. | 403 |

If the send fails, **nothing is saved**: neither the notice nor the bell rows (a test fixes this).

> **Known defect when F6 was closed (seen by reading the code, not reproduced).** The screen shows under their field the errors of `title`, `text`, `titleEn` and `textEn`, but **not** those of `userIds` or `roleIds` (“No hay personas a quienes enviar el aviso.”, “Usuario no encontrado en esta compañía.”, “Rol no encontrado.”): when the server returns them, the screen shows no message and the notice was **not sent**. If you pressed **Send notice** and nothing happened, check **To**: there must be at least one active person other than you (a role with no other active people has nobody to reach). Through the API the message does arrive. Details in decision 13 of [mensajes-f6-decisiones.md](../../mensajes-f6-decisiones.md) (Spanish); if it is fixed, this paragraph and the FAQ entry are removed.

## 5. Statuses and transitions

Announcements **have no statuses or transitions**. What is blocked after sending them:

| Action | Allowed? |
|---|---|
| Edit the notice or add the English version later | No: a sent notice is not edited (there is no `PUT` or `PATCH`) |
| Delete it | No: there is no `DELETE` |
| The person replies to it | No: it is a notice, not a message |
| The person mutes it | No: manual notices cannot be muted |
| Change the language of what was already received | No: the bell stores the text in the language of when it was sent |

To correct it, send another notice.

## 6. Frequently asked questions

**I wrote the notice in Spanish and a person received it in Spanish even though they read in English.**
That is expected: without an English version, everyone receives the main one. Send another notice with **Title in English** and **Text in English**.

**I wrote both versions and someone received the one above.**
Their saved language is not English (or it is Spanish). The saved language is the last one that person chose with the language selector; it is not the browser's at that moment. Each person sees theirs in `preferredLang` of `GET /api/v1/me`; support sees it in the column `AspNetUsers.PreferredLang`. Changing it is up to the person themselves (their language selector, chapter 60).

**Can I write only the English version?**
Yes, but then it goes in the fields above (Title and Text): it is the main one and everyone receives it. The “in English” box is for the second version; it cannot be filled in without the main title.

**I pressed “Send notice” and it says “Escriba también el texto del aviso en inglés.”**
The main notice has text and the English version only has a title. Write the English text or clear the English title (then only the main one is sent). What you typed is not lost.

**I want a title in both languages and no text.**
You can: fill in **Title** and **Title in English** and leave both texts empty.

**A person changed their language and their bell is still in the previous language.**
That is expected: notices already received keep the text they were sent with. New notices arrive in the new language.

**Notices from before this phase have no English version.**
That is expected: they are not migrated and cannot be edited.

**The history shows “EN” under the notice.**
It is the English version. A notice without that mark was sent with a single language.

**I pressed “Send notice” and nothing happened.**
See the known defect in section 4: check that **To** has at least one active person other than you.

## 7. For support

How to check a case (test API **without email**, never production):

1. With a session that has `notifications.send`, `POST /api/v1/announcements` with the English version and recipients whose saved language is `es` and `en` (`PUT /api/v1/me/language` changes it for one's own session).
2. With each recipient, `GET /api/v1/inbox` (the bell): `title` and `body` come out in that person's language, with “From {sender}”.
3. `GET /api/v1/announcements`: the notice carries `titleEn` and `bodyEn`.
4. The same `POST` without `textEn` but with `text` and `titleEn`: 400 with `errors.textEn`.

| Data | In the database | In the response |
|---|---|---|
| `Announcement.Title` / `Body` | The main text, as written | `title` / `body` |
| `Announcement.TitleEn` / `BodyEn` (since F6, `NULL` if there is no English version) | English version, no leading or trailing spaces | `titleEn` / `bodyEn` |
| `UserNotification.Title` / `Body` of a manual notice | The version that applied to that person, already chosen | The bell, as is |
| `AspNetUsers.PreferredLang` | `es` or `en` | Decides which version each person receives |
| `Announcement.AudienceText` | Text in the sender's language | As is |

- **Going to production:** section **2026-12-03 «Mensajes bilingües F6 (M1)»** at the end of `Diseño/logistica-db-update.sql` adds `Announcement.TitleEn NVARCHAR(150) NULL` and `Announcement.BodyEn NVARCHAR(1000) NULL`. It only adds, changes no data and is idempotent. **Run `db-update` (with simulation and backup) before putting the new API**: the API already reads those columns in the history and when sending.
- A send “to all people” builds every recipient's language with **a single query** and writes the bell rows in batches of 500, as before.
- The recipients summary (`AudienceText`, for example “Todas las personas”) is stored with the sender's text and is not translated afterwards.

## 8. For developers

- `AnnouncementService` (`src/Teikem.Infrastructure/Services/AnnouncementService.cs`): `EnglishVersion(titleEn, textEn, body)` validates and cleans the English version; `TextFor(announcement, lang)` picks the version; `RecipientLanguagesAsync` reads `PreferredLang` of all recipients in one query and completes with `ILanguageResolver.ForTenantAsync` and `PreferredLanguageRules.Pick`.
- Contracts: `AnnouncementRequest(…, TitleEn, TextEn)` and `AnnouncementDto(…, TitleEn, BodyEn)`, optional fields at the end. `web-app/openapi.json` and the `schema.d.ts` of `web-app`, `app-cliente` and `app-almacen` were regenerated.
- The five new messages are constants of `AnnouncementService` and their English is in `Localization/en/anuncios.json`; `MessageCoverageTests` requires it.
- Screen: `web-app/src/features/notifications/AnnouncementsScreen.tsx`; texts `announcements.otherLang`, `otherLangHelp`, `titleEn`, `textEn` and `langEn` in `es.json` and `en.json`.
