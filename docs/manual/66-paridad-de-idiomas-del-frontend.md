# 66 — Paridad de idiomas del frontend: todo texto de pantalla existe en español e inglés

<!-- kemi:staff -->

Fase F8 del plan de mensajes bilingües (2026-12-03), la última. Las fases anteriores resolvieron lo que dice el **servidor** (errores, correos, informes, avisos, nombres sembrados, anuncios, Kemi). Esta fase resuelve lo que dice **la propia pantalla**: la web del personal, el portal del cliente, los aparatos de almacén y la app móvil. Se revisó que todo texto visible salga de un diccionario con su versión en español y en inglés, se corrigieron los huecos que se encontraron, y se dejaron **pruebas que fallan** si alguien vuelve a escribir un texto en un solo idioma.

Los nombres de menús y botones se citan como los ve quien tiene la interfaz en inglés; el nombre en español va entre paréntesis la primera vez. La [FAQ](faq.md#mensajes-bilingües-f8) tiene las preguntas de este capítulo. Decisiones y pruebas: [mensajes-f8-decisiones.md](../mensajes-f8-decisiones.md). Resumen de las ocho fases: [mensajes-bilingues-cierre.md](../mensajes-bilingues-cierre.md).

## 1. Qué garantiza el sistema

| Qué | Dónde se vigila | Cómo falla |
|---|---|---|
| Toda clave de `es.json` existe en `en.json` y al revés | Web del personal, portal del cliente, aparatos de almacén, app móvil | La prueba lista las claves que faltan |
| Los marcadores de un texto (`{nombre}`) son los mismos en los dos idiomas | Las cuatro apps | La prueba lista la clave y los marcadores de cada idioma |
| Ningún texto largo (más de 12 caracteres) en inglés quedó idéntico al español | Las cuatro apps | La prueba lista la clave; si de verdad se escribe igual en los dos idiomas (solo marcadores, nombres propios, términos de uso común), se declara en la lista de excepciones con su porqué |
| Ningún texto visible en español escrito **directo en el código** (texto de pantalla, `placeholder`, `title`, `aria-label`, avisos, diálogos, texto de un PDF) | Las cuatro apps (el escáner de literales) | La prueba lista archivo y texto |
| Con la interfaz en inglés, **ninguna pantalla del personal muestra español** que no sea un dato de la base ni un nombre propio | Recorrido de Playwright «barrido en inglés» | El recorrido lista (pantalla, texto) |

Las listas de excepciones se vigilan solas: si una excepción ya no hace falta, la prueba lo dice, para que no se acumulen entradas viejas.

## 2. Dónde están las pruebas

| App | Archivo | Cómo se corre |
|---|---|---|
| Web del personal (`web-app`) | `src/kernel/i18n/parity.test.ts` (paridad) y `src/kernel/i18n/literals.test.ts` (escáner de literales) | `npm run test` (y `npm run check`) |
| Portal del cliente (`app-cliente`) | `src/kernel/i18n/i18n.test.ts` (paridad, marcadores y textos idénticos) y `src/kernel/i18n/literals.test.ts` (escáner de literales) | `npm test` |
| Aparatos de almacén (`app-almacen`) | `src/kernel/i18n/i18nParity.test.ts` (paridad y literales) | `npm test` |
| App móvil (`app-movil`) | `scripts/test-i18n.mjs` (paridad y literales) | `npm run test:i18n` (ya va dentro de `npm test`) |
| Barrido en inglés | `web-app/e2e/f8-barrido-ingles.spec.ts` | Playwright contra el API de pruebas (**sin correo**); recorre las rutas de `routes.tsx` con sus pestañas, el portal y el aparato de almacén |
| Ejemplos de campos | `web-app/e2e/f8-paridad.spec.ts` | Playwright: integraciones e impresoras en español y en inglés |

El escáner de literales lee el código con el analizador de TypeScript, así que **los comentarios nunca cuentan**. Reconoce como texto en español lo que lleva tilde, ñ, signos de apertura (¿ ¡), o palabras que solo existen en español. Las pruebas no revisan los archivos de prueba ni los datos simulados.

## 3. Qué se corrigió en esta fase

Los huecos eran pocos, porque el sistema ya venía casi todo con `t('clave')`. Lo que se encontró y se pasó al diccionario:

- **Ejemplos escritos en los campos** (`placeholder`) de **System → Integrations / API** (asunto del correo, nombre del adjunto, servidor SFTP/FTP, carpeta remota, direcciones web, rutas del registro, nombre de la comprobación), de **System → Printers & labels** (nombre de la impresora) y de **Tenant settings** (dominio y subdominio de una compañía nueva). Con la pantalla en inglés se ven en inglés; en español siguen igual.
- **Nombres de los lectores de correo** que se arman al convertir una configuración antigua (archivos de datos, cuerpo del correo, PDF adjuntos): ahora salen en el idioma de la pantalla.
- **Nombres de archivo por omisión** de la exportación de facturación y de la bandeja de integraciones (solo cuando el servidor no manda el suyo).
- **Mensajes de error internos de la pantalla de acceso** (respuesta sin tokens, sin código MFA pendiente, sin sesión), los avisos de los códigos de recuperación y los textos que armaban reglas de la web (reglas de consignatarios, validación de variantes de integración, el código de barras).
- Ajustes equivalentes en el portal del cliente, los aparatos de almacén y la app móvil (pantalla de acceso, aviso de ambiente, teclado numérico, compartir archivos, marca del portal).

Lo que **no** se tocó, a propósito:

- **Datos que se guardan**: p. ej. «Dirección física» y «Dirección postal», nombres internos de las localizaciones; no son texto de pantalla.
- **Patrones que reconocen texto que devuelve el servidor** (p. ej. certificaciones vencidas): la traducción se hace al mostrarlo.
- **El nombre de cada idioma**: «Español» se escribe en español en las dos interfaces.
- **Los encabezados que define quien configura** una plantilla de exportación o una integración de salida: son un contrato con terceros y no se traducen.
- **Datos de la compañía** (clientes, productos, nombres sembrados por compañía, mensajes que la persona escribe): se muestran como se guardaron.

## 4. Qué hacer al agregar un texto nuevo

1. Escriba el texto con `t('clave')` (web, portal y almacén) o `t('MODULO.CLAVE')` en la app móvil (allí los marcadores son `{{nombre}}`). **Nunca** directo en el código, ni en `placeholder`, `title`, `aria-label`, avisos, diálogos o PDF.
2. Agregue la clave en **los dos** diccionarios (`es.json` y `en.json` de esa app) con los mismos marcadores.
3. Escriba la traducción de verdad. Si el inglés queda igual al español y no es un texto que se escribe igual en los dos idiomas, la prueba de paridad lo rechaza.
4. Si el texto es de una **validación o regla escrita en un archivo `.ts`** (no en un componente), pida el texto al llamador (como hacen las reglas de consignatarios) en vez de escribirlo en la regla.
5. Corra las pruebas de su app (tabla de la sección 2). Antes de revisar una pantalla, corra el barrido en inglés si la tocó.
6. Si una excepción es legítima (dato que se guarda, nombre propio, espejo del validador del servidor), agréguela a la lista de excepciones de la prueba **con su porqué**.

## 5. Casos frecuentes

- **La prueba de paridad dice que una clave falta en `en.json`.** Se agregó en un idioma y no en el otro: agréguela en el que falta.
- **La prueba dice «idéntico al español».** El texto en inglés se dejó en español. Tradúzcalo; solo si de verdad se escribe igual (por ejemplo solo marcadores) va a la lista de excepciones.
- **El escáner de literales reporta un archivo y un texto.** Ese texto está escrito directo en el código. Páselo al diccionario; si es un dato que se guarda o un nombre propio, declare la excepción con su porqué.
- **Una excepción «ya no hace falta».** Quite la entrada vieja de la lista.
- **El barrido en inglés lista un texto de una celda de tabla.** Las celdas de datos son datos de la base de pruebas y el barrido solo las lista como información; lo que cuenta son los textos fuera de las celdas.

## 6. Capturas del barrido en inglés

Seis pantallas del personal en inglés, en tema claro y oscuro (sin datos reales: es la compañía de pruebas).

![Shipments en inglés, tema claro](frontend/img/f8-barrido-orders-en.png)

![Tenant settings en inglés, tema oscuro](frontend/img/f8-barrido-settings-en-dark.png)

Las demás están en `frontend/img/` con el prefijo `f8-barrido-` (`pulse`, `products`, `users`, `clients`, cada una en claro y en oscuro).

## 7. Dónde está cada cosa

- Diccionarios: `web-app/src/kernel/i18n/{es,en}.json`, `app-cliente/src/kernel/i18n/`, `app-almacen/src/kernel/i18n/`, `app-movil/src/lang/{es,en}.json`.
- Pruebas: tabla de la sección 2.
- Recorridos de pantalla: `web-app/e2e/f8-barrido-ingles.spec.ts` y `web-app/e2e/f8-paridad.spec.ts`.
