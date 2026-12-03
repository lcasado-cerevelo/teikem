# Mensajes bilingües, Fase F8 — Revisión de paridad es/en del frontend: qué se construyó y decisiones a revisar

Fecha: 2026-12-03. Alcance: las cuatro apps de pantalla (`web-app`, `app-cliente`, `app-almacen`, `app-movil`). **Sin SQL, sin endpoints, sin permisos, módulos ni estatus nuevos y sin correo.** Fuente funcional: `docs/plan-mensajes-bilingues.md`, sección 6.6 («PDF y exportaciones de pantalla»: una revisión de huecos, con una prueba que falle si una clave de `es.json` no existe en `en.json`) y el último punto de 6.8. Es la **última fase** del plan: el resumen de las ocho está en [mensajes-bilingues-cierre.md](mensajes-bilingues-cierre.md).

> Este documento lo escribió el agente de la pieza de documentación. **Leyó el diff de las piezas de código de la F8** (pruebas nuevas, recorridos de Playwright, cambios en pantallas y diccionarios) y **corrió** solo lo que dice «Cómo se prueba». Lo que no aparece ahí **no lo probé**. El trabajo está en el árbol de trabajo, sin commit.

> **Qué cambia para quien lo ponga en producción.**
> 1. **No hay nada que aplicar en la base** (`db-update` no cambia) ni nada que configurar.
> 2. **Con la pantalla en español nada cambia a la vista**; con la pantalla en inglés desaparecen los ejemplos de campo que seguían en español (integraciones, impresoras, compañía nueva) y los demás huecos del capítulo 66, sección 3.
> 3. **Lo que se ve en el repositorio:** pruebas nuevas de paridad y de literales en las cuatro apps, dos recorridos de Playwright nuevos y doce capturas en `docs/manual/frontend/img/f8-barrido-*.png`. `npm run test:i18n` de `app-movil` entra en su `npm test`.

## Mapa de lo construido

| Capa | Código principal |
|---|---|
| Paridad de diccionarios, web | `web-app/src/kernel/i18n/parity.test.ts`: claves en los dos sentidos, mismos marcadores `{nombre}`, ningún inglés idéntico al español de más de 12 caracteres fuera de la lista `SAME_IN_BOTH`, y excepciones vigentes |
| Escáner de literales, web | `web-app/src/kernel/i18n/literals.test.ts`: recorre los `.ts`/`.tsx` de producción con el analizador de TypeScript (los comentarios no cuentan); atrapa texto JSX, atributos visibles (`title`, `placeholder`, `aria-label`, `alt`, `label`…), argumentos de `toast`/`alert`/`confirm`/`doc.text` y frases en español claras; lista `EXCEPTIONS` con el porqué de cada una; falla si una excepción ya no hace falta; prueba su propio reconocimiento con casos que debe atrapar y casos que debe dejar pasar |
| Portal del cliente | `app-cliente/src/kernel/i18n/i18n.test.ts` (prueba nueva: ningún inglés idéntico de más de 12 caracteres) y `literals.test.ts` (escáner nuevo) |
| Aparatos de almacén | `app-almacen/src/kernel/i18n/i18nParity.test.ts`: paridad, marcadores, idénticos y escáner de literales en un solo archivo |
| App móvil | `app-movil/scripts/test-i18n.mjs` y `npm run test:i18n` (ya dentro de `npm test`): paridad, marcadores `{{nombre}}`, idénticos (`SAME_OK`) y literales (`LITERAL_OK`) |
| Barrido en inglés | `web-app/e2e/f8-barrido-ingles.spec.ts`: con la pantalla en inglés abre **todas las rutas fijas de `routes.tsx`** (las lee del propio archivo, así sigue a las rutas nuevas) con sus pestañas y su pantalla de alta, más el portal del cliente y el aparato de almacén (exportaciones web con el API simulado de sus `visual-check`), extrae el texto visible, `placeholder`, `title`, `aria-label` y `alt`, y **falla listando (pantalla, texto)**; toma capturas en inglés, claro y oscuro |
| Ejemplos de campos | `web-app/e2e/f8-paridad.spec.ts`: alta de integración (correo y SFTP) y alta de impresora, en inglés y en español |
| Huecos corregidos | Ejemplos de campo (integraciones, impresoras, compañía nueva), nombres de los lectores heredados, nombres de archivo por omisión, errores internos de acceso, avisos de códigos de recuperación, textos de reglas de la web y ajustes equivalentes en las otras tres apps (capítulo 66, sección 3) |
| Manual | Capítulo 66 (español e inglés), nota de «qué no está en esta fase» de los capítulos 59 a 64 corregida, `README.md` y FAQ «Mensajes bilingües (F8)» (español e inglés), viñeta en `CLAUDE.md` |

Tamaño de los diccionarios al cerrar la pieza (claves, contadas con un script): web 12 692 en cada idioma, portal 745, almacén 855; la app móvil informa 773 en su prueba.

## Decisiones (a revisar)

1. **Una prueba por app, con la misma idea y su propia herramienta.** Cada app ya tenía su corredor de pruebas (vitest, jest, un script de Node en la app móvil); no se unificaron. Lo común son las reglas, no el código.
2. **Texto «idéntico al español» se rechaza a partir de 12 caracteres.** Lo corto («OK», «Total») suele escribirse igual; lo largo casi siempre es un olvido. Las excepciones se declaran con su porqué y la prueba falla si una ya no hace falta.
3. **Escáner por análisis del código, no por búsqueda de texto.** Así un comentario en español nunca cuenta y se distingue un texto visible de un identificador. Detecta por tilde, ñ, signos ¿ ¡, palabras funcionales del español y vocabulario que solo existe en español; en lugares visibles (`placeholder`, `title`…) basta menos evidencia.
4. **Los mensajes de las reglas se piden al llamador.** Las reglas escritas en archivos `.ts` (consignatarios, variantes de integración, lectores heredados) ya no llevan el texto: lo pasa quien las llama con `t()`. El texto de respaldo en español que tenían se quitó.
5. **El barrido en inglés lee las rutas del propio `routes.tsx`.** Una pantalla nueva entra al barrido sin tocar el recorrido. El barrido separa lo que sale de una **celda de tabla** (dato de la base de pruebas, solo informativo) de lo que sale fuera de ella (falla).
6. **Se queda en español, a propósito:** el nombre del idioma («Español»), datos que se guardan (los nombres internos «Dirección física» y «Dirección postal»), los patrones que reconocen el texto que devuelve el servidor (la traducción se hace al mostrarlo, F1/F4), los espejos del validador del servidor (marca) y los **encabezados definidos por el usuario** (`ExportColumn.Header`, `OutputColumn.Header`: contrato con terceros, plan 6.3).
7. **Las capturas del barrido son de la web del personal, en inglés, claro y oscuro.** Del portal y del almacén el barrido revisa el texto pero no se guardan capturas en el manual. `app-almacen` sigue solo en tema claro (decisión de Luis, 2026-10-17).
8. **Lo ya guardado no cambia** (plan 6.5): la F8 solo cubre los textos que escribe la propia pantalla.

## Cómo se prueba

Lo que **de verdad se corrió** al cerrar esta pieza (2026-12-03), sin API, sin correo y sin Brevo (ninguna de estas pruebas manda correo ni levanta un API):

| Qué | Resultado |
|---|---|
| `cd web-app && npx vitest run src/kernel/i18n` | **4 archivos, 18 pruebas pasan** (paridad, literales, `t()` y sincronización del idioma) |
| `cd app-almacen && npx jest src/kernel/i18n` | **3 suites, 16 pruebas pasan** (incluye `i18nParity.test.ts`) |
| `cd app-cliente && npx jest src/kernel/i18n` | **3 suites, 13 pruebas pasan** (incluye `literals.test.ts` e `i18n.test.ts`) |
| `cd app-movil && npm run test:i18n` | «paridad: 773 claves, 3 iguales declaradas» y «literales: sin texto en español escrito directo» |
| `cd web-app && npm run check:parity` | «Paridad del manual OK», 167 archivos (con el capítulo 66 y la FAQ F8 en las dos ediciones) |
| `cd web-app && npm run help:index` y `npx vitest run src/features/notifications/helpIndexBuild.test.ts` | Índices regenerados (personal es 4481 entradas / 2402 KB, personal en 4472 / 2320 KB; los del portal sin cambios); `helpIndexBuild.test.ts`: 12 pruebas pasan |

**Sigue acotado** (qué no demuestran, o no se corrió):
- **No corrí los recorridos de Playwright** (`f8-barrido-ingles.spec.ts`, `f8-paridad.spec.ts`) ni levanté ningún API. Que el barrido ya corrió lo indican las doce capturas `f8-barrido-*.png` (las que listan `git status` como archivos nuevos); no afirmo que pase hoy. **Miré con Read dos:** `f8-barrido-orders-en.png` (la lista «Shipments» en inglés, claro: menú, filtros, vacío y botones en inglés, sin scroll horizontal visible) y `f8-barrido-settings-en-dark.png` («Tenant settings» en inglés, oscuro; el selector de idioma por omisión muestra «Español», que es el nombre del idioma). Las otras diez no las abrí.
- **No corrí** `npm run check` de `web-app` completo, ni `tsc`, `oxlint`, el build, ni la suite entera de ninguna app: solo las carpetas `i18n` de arriba.
- **No corrí pruebas de .NET.** Vi en el árbol de trabajo un cambio en `src/Teikem.Infrastructure/Trips/TripIssueBuilder.cs` (los avisos de la ruta se traducen al idioma de la pantalla con `IMessageLocalizer`); no es de esta pieza, no lo probé y no lo describo en el capítulo 66: quien lo integró debe confirmar su archivo de traducciones y `MessageCoverageTests`.
- Las capturas del capítulo 66 son dos de las doce; no se tomaron capturas del portal ni del almacén en inglés para el manual.
- **No medí cuántos huecos había antes** (no hay una corrida «antes» de las pruebas nuevas); el capítulo 66, sección 3, lista por categoría lo que se corrigió según el diff.

## Lo que queda fuera

- **El Lote E del paquete** (decisión de Luis, sección 2-4 del plan) lo hace otra sesión; no es de esta fase.
- **Un tercer idioma:** habría que agregar un diccionario a cada app, sus reglas de paridad y su entrada en los índices de Kemi (F7).
- **Datos de la compañía** y textos que escribe una persona: no se traducen (plan 6.3).
- **Textos que arma el servidor** y se guardan: son de las fases F1 a F6.
- **La app móvil y el portal no tienen recorrido de inglés propio guardado como captura del manual:** se vigilan con la prueba de paridad y de literales; el barrido del portal y del almacén revisa texto pero no guarda capturas.
- **Pruebas de contraste o de longitud del texto en inglés** (que un texto más largo no rompa un botón): no se midió en esta fase; la regla de pantallas del dueño (mirar la captura) sigue siendo la revisión visual.

## Cómo no volver a romper la paridad

1. Todo texto visible va con `t('clave')` y la clave en los **dos** diccionarios con los mismos marcadores. Nunca directo en el código (tampoco `placeholder`, `title`, `aria-label`, avisos, diálogos ni PDF). Hay una viñeta en `CLAUDE.md`.
2. Correr las pruebas de la app que se toca (tabla de la sección 2 del capítulo 66). En la web, `npm run check` ya las incluye.
3. Una excepción legítima se declara en la lista de la prueba con su porqué; la prueba avisa cuando una ya no hace falta.
4. Si se toca una pantalla, correr el barrido en inglés (Playwright, API de pruebas **sin correo**) y mirar la captura.
5. Un capítulo nuevo del manual lleva su versión en `docs/manual/en` (compuerta `npm run check:parity`, F7).

## Manual

Capítulo [66](manual/66-paridad-de-idiomas-del-frontend.md) (y su versión en inglés, `docs/manual/en/66-paridad-de-idiomas-del-frontend.md`), capítulos 59 a 64 con su nota de «qué no está en esta fase» corregida, FAQ «Mensajes bilingües (F8)» en `docs/manual/faq.md` y `docs/manual/en/faq.md`, índices `README.md` de las dos ediciones.
