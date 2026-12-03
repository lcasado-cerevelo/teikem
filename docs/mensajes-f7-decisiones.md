# Mensajes bilingües, Fase F7 — Kemi y la FAQ completos en inglés: qué se construyó y decisiones a revisar

Fecha: 2026-12-03. Alcance: Kemi (web del personal y portal del cliente) y el generador de sus índices de ayuda. **Sin SQL, sin endpoints, sin permisos, módulos ni estatus nuevos, y sin correo**: todo ocurre en la pantalla con un índice ya armado. Fuente funcional: `docs/plan-mensajes-bilingues.md` (6.2-11 y decisión 7: «Kemi y la FAQ completos en inglés, el índice se carga según el idioma de la pantalla, los marcadores se respetan en los dos idiomas, el manual en inglés de `docs/manual/en` es la fuente»).

> Este documento lo escribió el agente de la pieza de documentación. **Leyó el diff de la F7** (`build-help-index.mjs`, `helpSearch.ts`, `brain.ts`, `KemiAsk.tsx` de la web y del portal, `portalBrain.ts`, las pruebas, el recorrido `web-app/e2e/f7-kemi-ingles.spec.ts`, `check-manual-parity.mjs`) y **corrió** solo lo que dice «Cómo se prueba».

> **Qué cambia para quien lo ponga en producción.**
> 1. **No hay nada que aplicar en la base** (`db-update` no cambia) ni nada que configurar.
> 2. **Cada pantalla (web del personal y portal del cliente) trae ahora dos índices de ayuda**, uno por idioma, cada uno en su propio archivo que solo se descarga la primera vez que se pregunta con la pantalla en ese idioma. Con la pantalla en español nada cambia.
> 3. **Con la pantalla en inglés desapareció la nota «Respondo en español»** (la llave `askSpanishNote` se quitó de `es.json` y `en.json` de la web y del portal).
> 4. **Lo que se ve en el repositorio:** los índices `helpIndex.en.json` son archivos nuevos que se versionan junto a los de español, y `npm run check` ahora corre también `check:parity`.

## Mapa de lo construido

| Capa | Código principal |
|---|---|
| Generador | `web-app/scripts/build-help-index.mjs`: `IDIOMAS` (`es` y `en`) con carpeta de origen, archivo de salida, archivos que se omiten (en inglés: `README.md`, `translation-notes.md`, `captures-pending.md`), cómo se le quita al título del capítulo su número y sus lotes, y cómo se quita «Lote N — » / «Batch N — » del contexto de la FAQ. `construir(lang)` e `indexarFaq/indexarManual(md, lang)`. Escribe **cuatro** archivos: `helpIndex.json` y `helpIndex.en.json` del personal (`web-app/src/features/notifications/`) y los dos del portal (`app-cliente/src/features/kemi/`). El español quedó con las mismas expresiones de antes |
| Marcadores | Igual en los dos idiomas. Novedad: en la FAQ en inglés, un marcador portal que quede justo **antes** de un «## » (con solo líneas en blanco de por medio) se toma para esa sección y no para la última pregunta de la anterior |
| Motor de búsqueda | `shared/kemi/helpSearch.ts`: `helpLang` (todo lo que no es inglés es `es`), `palabras(s, lang)` con palabras vacías (`VACIAS_EN`) y raíz (`raizEn`) del inglés, `intentOf(q, lang)` con las formas de fallo y de procedimiento en inglés (`BLOCKED_EN`, `HOW_EN`), `buildIndex(entries, lang)`, y los temas de pantalla (`SCREEN_TOPICS`, `PORTAL_SCREEN_TOPICS`) con los nombres de los capítulos en inglés. El glosario inglés a español se usa **solo** con el índice en español |
| Cerebro | `shared/kemi/brain.ts`: `createSearchBrain(audience, load)` recibe el idioma en cada pregunta y guarda un índice por idioma (se carga una vez cada uno) |
| Pantallas | `web-app/src/features/notifications/KemiAsk.tsx` y `app-cliente/src/features/kemi/KemiAsk.tsx` + `portalBrain.ts`: import dinámico del índice del idioma (un chunk por idioma); se quitó la nota «Respondo en español» |
| Pruebas | `helpIndexBuild.test.ts` (generador, ambos idiomas), `helpSearch.test.ts` (inglés), `shared/kemi/rules.test.ts` (cerebro, cambio de idioma), `portalIndex.test.ts` de `app-cliente` (portal en inglés); recorrido `web-app/e2e/f7-kemi-ingles.spec.ts` |
| Compuerta | `web-app/scripts/check-manual-parity.mjs` y `npm run check:parity` (ya dentro de `npm run check`) |
| Manual | Capítulo 65 (español e inglés), capítulo 46 (español e inglés) ajustado, `README.md` y FAQ «Mensajes bilingües (F7)» (español e inglés), viñeta en `CLAUDE.md` |

### Tamaño de los índices (2026-12-03, salida de `npm run help:index` al cerrar la pieza, con el capítulo 65 y la FAQ F7 ya dentro)

| Índice | Entradas | Tamaño |
|---|---|---|
| Personal, español | 4466 (3382 FAQ, 1084 manual) | 2393 KB |
| Personal, inglés | 4457 (3373 FAQ, 1084 manual) | 2312 KB |
| Portal, español | 136 (71 FAQ, 65 manual) | 80 KB |
| Portal, inglés | 136 (71 FAQ, 65 manual) | 79 KB |

El plan (6.7) temía «duplicar el mantenimiento y la carga (2.3 MB por idioma)». La carga no se duplica: cada idioma es un chunk aparte y la pantalla baja solo el suyo, la primera vez que se pregunta. El mantenimiento sí se duplica en lo humano (hay que escribir el capítulo en los dos idiomas), pero la parte mecánica la cubre la compuerta de paridad.

## Decisiones (a revisar)

1. **El manual en inglés es la fuente del índice en inglés.** No se traduce nada al vuelo ni se mezcla con el español: `docs/manual/en` entra al generador tal cual. (Decisión 7 de Luis.)
2. **El idioma lo manda la pantalla, en cada pregunta.** No la preferencia guardada en el servidor ni la del navegador al arrancar: lo que se ve. Por eso cambiar el idioma con el selector funciona en la siguiente pregunta sin recargar. Es la regla 1 de 6.4 («lo lee quien hace la petición»).
3. **Cualquier idioma que no sea inglés busca en el índice en español.** Hoy la aplicación solo tiene español e inglés.
4. **Cuatro índices, no dos con campo de idioma.** Un índice por público y por idioma, cada uno en su archivo, para que la pantalla baje solo lo que va a usar y para que el del portal siga siendo un archivo distinto al del personal (lo del cliente nunca comparte archivo con lo interno).
5. **Los marcadores se respetan en los dos idiomas y se vigilan en los dos.** El índice del portal en inglés lleva solo lo marcado portal y nada marcado staff (lo fija `helpIndexBuild.test.ts` y `portalIndex.test.ts`); la compuerta de paridad vigila además la **posición** de los marcadores en la FAQ.
6. **El inglés tiene sus propias reglas de búsqueda** (palabras vacías, raíces, formas de pregunta) y **no usa el glosario** inglés a español: el glosario solo ayuda cuando se busca en español con palabras en inglés. El español no cambia.
7. **Se quitó la nota «Respondo en español».** Ya no es cierta.
8. **Todo capítulo nuevo lleva su versión en `docs/manual/en` y `npm run check:parity` lo vigila** (viñeta en `CLAUDE.md`).
9. **Los capítulos y secciones que hablan de los marcadores no pueden escribir el comentario completo.** El generador busca el comentario en **cualquier** línea de un capítulo y lo toma como marca: el capítulo 46 lo escribía literal en dos frases y por eso **el capítulo entero (4 entradas del manual en cada índice del portal, con rutas de archivos del código; el portal pasó de 140 a 136 entradas) se colaba al índice del portal**. Se reescribieron esas frases en los capítulos 46 y 65 (español e inglés), de modo que el 46 (que no está en la lista de capítulos marcados) deje de llegar al cliente. Está anotado como corrección, no como decisión de producto: si Luis quiere que el 46 se vea en el portal, hay que marcarlo a propósito.

## Cómo se prueba

Lo que **de verdad se corrió** al cerrar esta pieza (2026-12-03), sin API, sin correo y sin Brevo (ninguna de estas pruebas manda correo ni levanta un API):

| Qué | Resultado |
|---|---|
| `cd web-app && npx vitest run src/features/notifications ../shared/kemi` | **12 archivos, 138 pruebas pasan**, 0 fallan (corrida dos veces: antes y después de reescribir los capítulos 46 y 65, agregar la FAQ F7 y regenerar los índices; `helpIndexBuild.test.ts` confirma que lo versionado coincide con el manual) |
| `cd web-app && npm run check:parity` | «Paridad del manual OK», **166 archivos**, con los capítulos 65 y las dos FAQ nuevas (hubo un tropiezo intermedio, ya corregido: una frase de la FAQ con el comentario completo se tomaba como marca y la compuerta lo reportó) |
| `cd web-app && npm run help:index` | Las cifras de la tabla de tamaños (la corrida final reescribió los cuatro índices por el capítulo 65, la FAQ F7 y la corrección de la decisión 9) |

Qué fijan las pruebas nuevas (por su nombre y contenido, sin haberlas corrido una por una):

| Clase / prueba | Qué fija |
|---|---|
| `helpIndexBuild.test.ts` | Para es y en: lo versionado es exactamente lo que sale del manual de hoy; el portal lleva **solo** lo marcado portal, ninguna entrada staff, sin endpoints y sin marcadores en el texto; el personal no lleva marcas internas; el generador en inglés lee `docs/manual/en`, omite las notas de la traducción y las capturas pendientes y `limpiar` quita el formato igual |
| `helpSearch.test.ts` (inglés) | `helpLang`; sin palabras vacías y con plurales, gerundios y participios en una misma raíz; fallo = FAQ y procedimiento = manual en inglés; el índice en inglés no mezcla glosario; temas de pantalla en inglés; con el índice real en inglés (más de 2000 entradas, capítulos con nombre en inglés) |
| `rules.test.ts` | Busca en el índice del idioma de la pantalla y, si la persona cambia, la siguiente pregunta usa el otro: cada índice se carga **una** vez (`['en', 'es']`); temas de pantalla del portal en inglés |
| `portalIndex.test.ts` (app-cliente) | El portal en inglés: solo lo del cliente, encuentra cancelar un aviso de llegada, el idioma, la huella y los mensajes, y no trae lo interno del personal. **Esta prueba es de `jest` en `app-cliente`: no la corrí** |

El recorrido `web-app/e2e/f7-kemi-ingles.spec.ts` cubre, por su código: Kemi del personal con la pantalla en inglés responde en inglés (sin tildes ni «ñ» ni palabras vacías del español en las opciones y la respuesta, y con su fuente), cambia a español **sin recargar** (con una marca en `window` que sobrevive) y la siguiente respuesta sale en español; y Kemi del portal (app del cliente exportada a web, con el API simulado) en inglés y en español, sin términos del personal. Deja diez capturas `f7-kemi-*` (personal en inglés y español, portal en inglés y español, cada una en claro y oscuro) en `docs/manual/frontend/img/`.

**Sigue acotado** (qué no demuestran, o no se corrió):
- **No corrí el recorrido de Playwright ni levanté ningún API.** Que ya corrió lo indican las diez capturas (generadas el 2026-12-03 a las 04:18); no afirmo que pase hoy. **Miré con Read tres:** `f7-kemi-personal-en-lista` (la lista de opciones en inglés, con la fuente de cada una, se ve completa y legible), `f7-kemi-personal-es` (una respuesta en español con la pantalla en español) y `f7-kemi-portal-en` (la respuesta en inglés en el portal en un celular de 390 px, sin desbordes). **No miré** las versiones oscuras ni `f7-kemi-portal-es`, `f7-kemi-personal-en` ni `f7-kemi-personal-en-lista-dark`.
- **No corrí** `npm run check`, la prueba de `app-cliente` (`jest`), ni las de .NET: la fase no toca .NET.
- Las capturas del capítulo 65 son las del recorrido; no se tomaron aparte capturas del selector de idioma.
- **No se probó con cientos de preguntas la calidad del ranking en inglés**; solo las pruebas de arriba (preguntas de ejemplo con el índice real) y el recorrido.
- **No se midió el tiempo de la primera pregunta** (descarga del índice de más de 2 MB) ni el tamaño del chunk de un build nuevo; en un `web-app/dist` ya existente hay un archivo por idioma (`helpIndex-*.js` y `helpIndex.en-*.js`), de un build que yo no hice.
- **No se probó en celular real** el portal en inglés; el recorrido usa una vista de 390 px de ancho.

## Lo que queda fuera

- **Nueve preguntas de la FAQ en inglés no están en el índice.** En la sección «Batches 250 to 253» (español «Lotes 250 a 253», capítulo 58) la traducción dejó una glosa **después** del cierre de las negritas («**What does «…» mean? (HTTP 400)** (the pattern is required)»). El generador solo reconoce como pregunta una línea entera en negritas y sola, así que esas nueve se pegan a la respuesta anterior. Por eso el índice en inglés tiene **3373** entradas de FAQ y el español **3382** (diferencia de 9) (en las demás secciones el conteo coincide; lo comprobé comparando por sección lo que indexa el generador). La compuerta de paridad no lo detecta: cuenta las líneas que empiezan en negritas, que sí son 41 en cada edición. Corrección pendiente (de quien mantiene la traducción): dejar la glosa dentro de las negritas o en la línea de abajo; o enseñarle al generador y a la compuerta a aceptarla.
- **Revisión de paridad de las pantallas (F8)**: textos escritos directo en español en pantallas y PDF.
- **IA en Kemi:** sigue siendo búsqueda sin IA; la interfaz única (`KemiBrain`) no cambió.
- **Traducir lo que la persona escribe en la pregunta:** Kemi no lo traduce; busca en el índice del idioma de la pantalla.
- **Un tercer idioma:** habría que agregar una entrada a `IDIOMAS`, un índice por público y sus reglas en `helpSearch.ts`.
- **Hallazgo aparte, sin tocar:** en la captura del portal en inglés la respuesta «4. Tracking and unsubscribe link» (capítulo del cliente) muestra detalle técnico del API («404 “We could not find that tracking link.”»). Es el mismo texto que ya salía en español; no es de la F7, pero conviene que Luis decida si ese detalle debe estar en lo que ve el cliente.

## Cómo se mantiene la paridad al escribir un capítulo nuevo

1. Escribir `docs/manual/NN-<modulo>.md` y su gemelo `docs/manual/en/NN-<modulo>.md` (**mismo nombre de archivo**) con los mismos «##» y «###», el mismo número de filas de tabla, bloques de código, imágenes y marcadores. Las imágenes del inglés van a `../frontend/img/…`.
2. FAQ en las dos ediciones: cada pregunta **entera en negritas y sola en su línea**, sin glosa después; el marcador portal justo **debajo** del «## » y el staff **debajo** de la pregunta. Sin los comentarios completos dentro de un texto explicativo (se toman como marca).
3. Agregar el capítulo al `README.md` de cada edición.
4. `cd web-app && npm run check:parity` (debe decir «Paridad del manual OK») y después `npm run help:index`; guardar los cuatro índices regenerados con el manual. `npm run check` corre las dos cosas y `helpIndexBuild.test.ts` falla si un índice quedó viejo.
5. Si el capítulo es del portal del cliente, marcarlo (`kemi:portal`) en **los dos** idiomas.

## Manual

Capítulo [65](manual/65-kemi-y-faq-en-ingles.md) (y su versión en inglés, `docs/manual/en/65-kemi-y-faq-en-ingles.md`), capítulo [46](manual/46-kemi.md) ajustado, FAQ «Mensajes bilingües (F7)» en `docs/manual/faq.md` y `docs/manual/en/faq.md`, índices `README.md` de las dos ediciones.
