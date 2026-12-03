# 65 — Kemi y la FAQ en inglés: la ayuda completa en el idioma de la pantalla

<!-- kemi:staff -->

Fase F7 del plan de mensajes bilingües (2026-12-03). **Kemi** (la asistente del capítulo [46](46-kemi.md)) busca la respuesta en el manual y en la FAQ. Antes buscaba solo en español; con la pantalla en inglés usaba un glosario y avisaba «respondo en español». Ahora **el manual y la FAQ existen completos en inglés** (`docs/manual/en`) y Kemi busca y responde **en el idioma de la pantalla**, tanto en la **web del personal** como en el **portal del cliente**.

Los nombres de menús y botones se citan como los ve quien tiene la interfaz en inglés; el nombre en español va entre paréntesis la primera vez. La [FAQ](faq.md#mensajes-bilingües-f7) tiene las preguntas de este capítulo. Decisiones y pruebas: [mensajes-f7-decisiones.md](../mensajes-f7-decisiones.md).

## 1. Qué hace y quién puede

| Funcionalidad | Permiso | Módulo | Dónde |
|---|---|---|---|
| Preguntarle a Kemi y recibir la respuesta en el idioma de la pantalla | Ninguno: Kemi es de toda persona con sesión en la web del personal o en el portal | — | Kemi flotante → **Ask me how to use the system** (Pregúntame cómo usar el sistema); en el portal, **Ask me how to use the portal** |
| Cambiar el idioma y seguir preguntando sin recargar | Ninguno | — | Selector de idioma de la barra (web) o **Settings** (Ajustes) del portal |
| Mantener el manual y la FAQ en inglés al día | Quien edita el repositorio | — | `docs/manual/en`; `npm run check:parity` y `npm run help:index` en `web-app` |

No hay endpoints, permisos, módulos ni estatus nuevos: todo ocurre en la pantalla con un índice ya armado. **No se manda ningún correo.**

## 2. Cómo escoge Kemi el idioma

- Se usa **el idioma de la pantalla** en el momento de **cada pregunta**. Si la persona cambia el idioma con el selector, la **siguiente** pregunta ya busca en el otro índice, **sin recargar**. El panel de Kemi se cierra al tocar el selector, como antes.
- El índice de cada idioma se descarga **la primera vez que se pregunta con la pantalla en ese idioma** y se queda en memoria; el otro idioma no se descarga si nadie lo usa.
- Cualquier idioma que no sea inglés busca en el índice en español (el idioma por omisión).
- Con la pantalla en inglés, **desapareció la nota** «Respondo en español». El texto de la respuesta, el capítulo y la sección que Kemi muestra salen en inglés.
- Lo que la persona escribe no se traduce: escribir en español con la pantalla en inglés busca en el índice en inglés y encuentra mucho menos. Lo normal es preguntar en el idioma de la pantalla.

![Kemi de la web del personal con la pantalla en español](frontend/img/f7-kemi-personal-es.png)

![Kemi del portal del cliente con la pantalla en inglés](frontend/img/f7-kemi-portal-en.png)

## 3. Qué hay en cada índice

Hay **cuatro** índices, dos por público (personal y portal) y dos por idioma. Los arma `npm run help:index` en `web-app` y se versionan.

| Índice | Fuente | Archivo | Entradas | Tamaño |
|---|---|---|---|---|
| Personal, español | `docs/manual` | `web-app/src/features/notifications/helpIndex.json` | 4466 (3382 de la FAQ, 1084 del manual) | 2393 KB |
| Personal, inglés | `docs/manual/en` | `web-app/src/features/notifications/helpIndex.en.json` | 4457 (3373 de la FAQ, 1084 del manual) | 2312 KB |
| Portal, español | `docs/manual` (solo lo marcado) | `app-cliente/src/features/kemi/helpIndex.json` | 136 (71 de la FAQ, 65 del manual) | 80 KB |
| Portal, inglés | `docs/manual/en` (solo lo marcado) | `app-cliente/src/features/kemi/helpIndex.en.json` | 136 (71 de la FAQ, 65 del manual) | 79 KB |

Cifras del 2026-12-03, tal como las informa `npm run help:index`. El del personal es grande (más de 2 MB por idioma), por eso va en su propio archivo y solo se baja al preguntar.

## 4. Los marcadores valen igual en los dos idiomas

- Los marcadores del portal y del personal (los comentarios `kemi:portal` y `kemi:staff`, capítulo [46](46-kemi.md)) se respetan **igual** en inglés y en español. **Lo que no se marca no le llega al cliente**, en ningún idioma.
- En la FAQ, el marcador del portal va **justo debajo** del «## » y el del personal **debajo de la pregunta**, en las dos ediciones. Si en inglés el marcador portal quedara justo **antes** de un «## », el generador lo toma para esa sección y no para la última pregunta de la anterior; aun así, `npm run check:parity` lo reporta como mal puesto: hay que dejarlo en el mismo lugar que en español.
- Una prueba (`helpIndexBuild.test.ts`) comprueba, en español y en inglés, que el índice del portal trae **solo** lo marcado portal y **nada** marcado staff, y que los archivos versionados son exactamente lo que sale del manual de hoy.

## 5. Para quien escribe un capítulo nuevo

1. Escriba el capítulo en español (`docs/manual/NN-….md`) y su versión en inglés **con el mismo nombre** en `docs/manual/en/`. Mismos encabezados «##» y «###», mismo número de filas de tabla, bloques de código, imágenes y marcadores.
2. En la FAQ (las dos), la pregunta va **entera en negritas y sola en su línea**; la glosa o traducción **no** va después del cierre de las negritas, porque entonces el generador no la reconoce como pregunta.
3. Agregue el capítulo al índice `README.md` de cada edición y sus preguntas a la FAQ de cada edición.
4. Corra `cd web-app && npm run check:parity` (debe decir «Paridad del manual OK») y después `npm run help:index`. Guarde juntos los cuatro índices regenerados con el manual: si se edita el manual sin regenerarlos, falla `helpIndexBuild.test.ts`.
5. `npm run check` ya corre `check:parity` y `help:index`.

## 6. Casos frecuentes

- **Pregunto en inglés y no sale nada de mi pantalla actual.** Lo documentado de la pantalla sube en las opciones solo si Kemi conoce la ruta; las pantallas nuevas no suben hasta que se agreguen a sus temas (`shared/kemi/helpSearch.ts`).
- **Cambié a español y Kemi sigue en inglés.** Pregunte de nuevo: cada pregunta lee el idioma en ese momento y no hace falta recargar. Si sigue en inglés, avise a soporte.
- **Una pregunta de la FAQ en inglés no aparece.** Revise que la pregunta ocupe sola su línea en negritas (ver el paso 2 de la sección anterior).

## 7. Dónde está cada cosa

- Generador de los índices: `web-app/scripts/build-help-index.mjs` (`IDIOMAS`).
- Compuerta de paridad: `web-app/scripts/check-manual-parity.mjs`.
- Motor de búsqueda con las reglas de cada idioma: `shared/kemi/helpSearch.ts`; cerebro: `shared/kemi/brain.ts`.
- Web del personal: `web-app/src/features/notifications/KemiAsk.tsx`; portal: `app-cliente/src/features/kemi/KemiAsk.tsx` y `portalBrain.ts`.
- Recorrido de pantalla: `web-app/e2e/f7-kemi-ingles.spec.ts`.
