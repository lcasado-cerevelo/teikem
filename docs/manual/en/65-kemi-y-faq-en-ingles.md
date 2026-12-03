# 65 — Kemi and the FAQ in English: complete help in the language of the screen

<!-- kemi:staff -->

Phase F7 of the bilingual messages plan (2026-12-03). **Kemi** (the assistant of chapter [46](46-kemi.md)) looks for the answer in the manual and in the FAQ. She used to search only in Spanish; with the screen in English she used a glossary and warned “I answer in Spanish”. Now **the manual and the FAQ exist in full in English** (`docs/manual/en`) and Kemi searches and answers **in the language of the screen**, on both the **staff web** and the **client portal**.

Menu and button names are quoted as seen by someone with the interface in English; the Spanish name goes in parentheses the first time. The [FAQ](faq.md#bilingual-messages-f7) has the questions of this chapter. Decisions and tests: [mensajes-f7-decisiones.md](../../mensajes-f7-decisiones.md).

## 1. What it does and who can

| Feature | Permission | Module | Where |
|---|---|---|---|
| Ask Kemi and get the answer in the language of the screen | None: Kemi belongs to every signed-in person on the staff web or the portal | — | Floating Kemi → **Ask me how to use the system** (Pregúntame cómo usar el sistema); on the portal, **Ask me how to use the portal** |
| Change the language and keep asking without reloading | None | — | Language selector in the bar (web) or **Settings** (Ajustes) on the portal |
| Keep the manual and the FAQ in English up to date | Whoever edits the repository | — | `docs/manual/en`; `npm run check:parity` and `npm run help:index` in `web-app` |

There are no new endpoints, permissions, modules or statuses: everything happens on the screen with an index that is already built. **No e-mail is sent.**

## 2. How Kemi chooses the language

- **The language of the screen** at the moment of **each question** is used. If the person changes the language with the selector, the **next** question already searches the other index, **without reloading**. Kemi's panel closes when the selector is tapped, as before.
- The index of each language is downloaded **the first time a question is asked with the screen in that language** and stays in memory; the other language is not downloaded if nobody uses it.
- Any language that is not English searches the Spanish index (the default language).
- With the screen in English, the **note** “I answer in Spanish” **is gone**. The text of the answer, the chapter and the section Kemi shows come out in English.
- What the person types is not translated: typing in Spanish with the screen in English searches the English index and finds much less. The normal thing is to ask in the language of the screen.

![Staff web Kemi with the screen in English](../frontend/img/f7-kemi-personal-en-lista.png)

![Client portal Kemi with the screen in English](../frontend/img/f7-kemi-portal-en.png)

## 3. What is in each index

There are **four** indexes, two per audience (staff and portal) and two per language. `npm run help:index` in `web-app` builds them and they are versioned.

| Index | Source | File | Entries | Size |
|---|---|---|---|---|
| Staff, Spanish | `docs/manual` | `web-app/src/features/notifications/helpIndex.json` | 4466 (3382 from the FAQ, 1084 from the manual) | 2393 KB |
| Staff, English | `docs/manual/en` | `web-app/src/features/notifications/helpIndex.en.json` | 4457 (3373 from the FAQ, 1084 from the manual) | 2312 KB |
| Portal, Spanish | `docs/manual` (only what is marked) | `app-cliente/src/features/kemi/helpIndex.json` | 136 (71 from the FAQ, 65 from the manual) | 80 KB |
| Portal, English | `docs/manual/en` (only what is marked) | `app-cliente/src/features/kemi/helpIndex.en.json` | 136 (71 from the FAQ, 65 from the manual) | 79 KB |

Figures of 2026-12-03, as reported by `npm run help:index`. The staff one is large (over 2 MB per language), so it lives in its own file and is downloaded only when someone asks.

## 4. The markers work the same in both languages

- The portal and staff markers (the `kemi:portal` and `kemi:staff` comments, chapter [46](46-kemi.md)) are respected **the same** in English and in Spanish. **What is not marked does not reach the client**, in any language.
- In the FAQ, the portal marker goes **right below** the «## » and the staff one **below the question**, in both editions. If in English the portal marker ended up right **before** a «## », the generator takes it for that section and not for the last question of the previous one; even so, `npm run check:parity` reports it as misplaced: leave it where it is in Spanish.
- A test (`helpIndexBuild.test.ts`) checks, in Spanish and in English, that the portal index carries **only** what is marked portal and **nothing** marked staff, and that the versioned files are exactly what comes out of today's manual.

## 5. For whoever writes a new chapter

1. Write the chapter in Spanish (`docs/manual/NN-….md`) and its English version **with the same name** in `docs/manual/en/`. Same «##» and «###» headings, same number of table rows, code blocks, images and markers.
2. In the FAQ (both), the question goes **entirely in bold and alone on its line**; the gloss or translation does **not** go after the closing of the bold, because then the generator does not recognize it as a question.
3. Add the chapter to the `README.md` index of each edition and its questions to the FAQ of each edition.
4. Run `cd web-app && npm run check:parity` (it must say “Paridad del manual OK”) and then `npm run help:index`. Keep the four regenerated indexes together with the manual: if the manual is edited without regenerating them, `helpIndexBuild.test.ts` fails.
5. `npm run check` already runs `check:parity` and `help:index`.

## 6. Frequently asked questions

- **I ask in English and nothing from my current screen comes up.** What is documented for the screen goes up in the options only if Kemi knows the route; new screens do not go up until they are added to its topics (`shared/kemi/helpSearch.ts`).
- **I switched to Spanish and Kemi is still in English.** Ask again: each question reads the language at that moment and there is no need to reload. If it persists in English, tell support.
- **A question of the English FAQ does not show up.** Check that the question takes its own line in bold (see step 2 of the previous section).

## 7. Where everything is

- Index generator: `web-app/scripts/build-help-index.mjs` (`IDIOMAS`).
- Parity gate: `web-app/scripts/check-manual-parity.mjs`.
- Search engine with the rules of each language: `shared/kemi/helpSearch.ts`; brain: `shared/kemi/brain.ts`.
- Staff web: `web-app/src/features/notifications/KemiAsk.tsx`; portal: `app-cliente/src/features/kemi/KemiAsk.tsx` and `portalBrain.ts`.
- Screen walkthrough: `web-app/e2e/f7-kemi-ingles.spec.ts`.
