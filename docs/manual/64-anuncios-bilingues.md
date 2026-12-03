# 64 — Anuncios en español e inglés: cada persona recibe el aviso en su idioma

<!-- kemi:staff -->

Fase F6 del plan de mensajes bilingües (2026-12-03). Un **anuncio** es el aviso manual que una persona envía a otras desde **System → Send notices** (Sistema → Enviar avisos; capítulo [16](16-enviar-avisos.md)). Lo escribe una persona, así que el sistema **no lo traduce**: hasta ahora salía en el idioma en que se escribió, para todos. Desde esta fase quien lo envía puede escribir **también la versión en inglés** (opcional) y cada destinatario recibe la versión de **su** idioma.

La regla es la de siempre: **¿quién va a leer esto?** Lo lee **otra persona** (no quien lo envía), así que se usa el **idioma guardado de cada destinatario** ([capítulo 60](60-idioma-preferido.md)), nunca el de la pantalla de quien lo envía.

| Qué escribe quien envía | Qué recibe cada destinatario |
|---|---|
| Solo el título (y el texto) principal | **Todos** reciben ese, aunque lean en inglés |
| Título y texto principal **y** su versión en inglés | Quien tiene el inglés como idioma guardado recibe el **inglés**; los demás, el principal |

> **Cómo funciona.** El aviso guarda el texto principal (`Title`, `Body`) y, si se escribió, la versión en inglés (`TitleEn`, `BodyEn`). Al enviarlo, el sistema decide **una vez por destinatario** qué versión le toca y la guarda **ya en su idioma** en la campanita de esa persona. Por eso la campanita muestra el texto tal como se guardó al enviar: si la persona cambia de idioma después, los avisos que ya recibió **no cambian**.

> **Qué no cambió.** No hay permisos, módulos ni estatus nuevos, ni endpoints nuevos: `POST /api/v1/announcements` y `GET /api/v1/announcements` ganaron campos opcionales. Los avisos enviados antes de esta fase **no se migran**: quedan sin versión en inglés y se ven como siempre. Los avisos automáticos de las reglas (capítulo [14](14-avisos.md)) ya eran bilingües y no cambian.

> **Qué no está en esta fase.** Kemi y la FAQ en inglés se hicieron en la fase F7 ([capítulo 65](65-kemi-y-faq-en-ingles.md)) y la paridad es/en de las pantallas en la fase F8 ([capítulo 66](66-paridad-de-idiomas-del-frontend.md)). Ver «Lo que queda fuera» en [mensajes-f6-decisiones.md](../mensajes-f6-decisiones.md).

Los nombres de menús y botones se citan como los ve quien tiene la interfaz en inglés; el nombre en español va entre paréntesis la primera vez. La [FAQ](faq.md#mensajes-bilingües-f6) tiene las preguntas de este capítulo. Decisiones y pruebas del lote: [mensajes-f6-decisiones.md](../mensajes-f6-decisiones.md). Cómo se resuelve el idioma de una petición: [capítulo 59](59-idioma-de-los-mensajes.md). El idioma guardado de cada persona: [capítulo 60](60-idioma-preferido.md).

## 1. Qué hace y quién puede

| Funcionalidad | Permiso | Módulo | Dónde |
|---|---|---|---|
| Escribir y enviar un aviso con versión en inglés opcional | `notifications.send` («Enviar avisos a otras personas») | `SYSTEM` (siempre encendido) | System → **Send notices** (Sistema → Enviar avisos); `POST /api/v1/announcements` |
| Ver en el historial las dos versiones | `notifications.send` | `SYSTEM` | System → Send notices → **Sent notices** (Avisos enviados); `GET /api/v1/announcements` |
| Buscar personas y roles a quienes avisar | `notifications.send` | `SYSTEM` | `GET /api/v1/announcements/people` y `GET /api/v1/announcements/roles` (sin cambios) |
| Recibir el aviso en el idioma propio | Ninguno: es de la campanita de cada persona | — | Campanita (**Notices**) y aviso en vivo de Kemi |

El permiso `notifications.send` lo trae por plantilla el **Admin de compañía**; no se da a otros roles por omisión (capítulo 16, sección 1). El idioma de cada destinatario se elige en su propio selector de idioma; no se configura aquí.

## 2. Cómo se usa

### 2.1 En la pantalla

1. Entre a System → **Send notices**. Escoja a quién (**To** / «Para»), o el interruptor **Send to everyone in the company**.
2. Escriba el **Title** («Título») y, si quiere, el **Text** («Texto (opcional)»). Es el texto **principal**: por costumbre, el español (la pantalla lo dice: «Arriba, el español; aquí, el inglés»).
3. Si quiere que quienes leen en inglés lo reciban en inglés, llene el recuadro **Version in the other language (optional)** («Versión en el otro idioma (opcional)»): **Title in English** («Título en inglés») y **Text in English** («Texto en inglés»). Si lo deja vacío, todos reciben lo de arriba.
4. Pulse **Send notice** («Enviar aviso»). Si es a todas las personas, pide confirmación con la cantidad.
5. Si falta o sobra algo en las dos versiones, el mensaje sale **bajo el campo** y **no se pierde lo escrito** (sección 4). Al enviarse bien, el formulario queda limpio y dice a cuántas personas llegó.

![Enviar avisos con el recuadro de la otra versión](frontend/img/f6-formulario-es-light.png)

![Error bajo «Texto en inglés» y lo escrito conservado](frontend/img/f6-formulario-error-es-light.png)

La captura `frontend/img/f6-formulario-en-light.png` es la misma pantalla con la interfaz en inglés. Las capturas `-dark` son las del tema oscuro.

### 2.2 Por el API

`POST /api/v1/announcements` (permiso `notifications.send`). Los campos nuevos son `titleEn` y `textEn`; los demás ya existían.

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

La respuesta (200) es el aviso enviado, con `title`, `body`, `titleEn`, `bodyEn` (los dos últimos son `null` si no se escribió la versión en inglés), `recipientCount` y `readCount` en 0.

### 2.3 Campos

| Campo (API) | Pantalla | Obligatorio | Reglas |
|---|---|---|---|
| `title` | Title / Título | Sí | Hasta 150 caracteres, sin espacios al inicio ni al final |
| `text` | Text / Texto (opcional) | No | Hasta 1000 caracteres |
| `titleEn` | Title in English / Título en inglés | No | Hasta 150 caracteres. Solo espacios = vacío |
| `textEn` | Text in English / Texto en inglés | No | Hasta 1000 caracteres. Solo espacios = vacío |
| `userIds`, `roleIds`, `all` | To / Para y el interruptor | Uno de los tres | Sin cambios (capítulo 16) |

**Las dos versiones dicen lo mismo.** Si hay versión en inglés, las dos tienen que tener título y, si una tiene texto, la otra también:

| `title` | `text` | `titleEn` | `textEn` | Resultado |
|---|---|---|---|---|
| Sí | — | — | — | Se envía solo el principal; todos lo reciben |
| Sí | Sí | — | — | Igual: todos reciben el principal |
| Sí | — | Sí | — | Se envía con título en los dos idiomas, sin texto |
| Sí | Sí | Sí | Sí | Se envía con las dos versiones completas |
| Sí | Sí | Sí | — | **400** `Escriba también el texto del aviso en inglés.` |
| Sí | — | Sí | Sí | **400** `Escriba también el texto del aviso en español.` |
| Sí | cualquiera | — | Sí | **400** `Escriba el título del aviso en inglés.` |

## 3. Qué recibe cada persona

| Destinatario | Recibe | Por qué |
|---|---|---|
| Idioma guardado `en`, aviso con versión en inglés | La versión en inglés (título y texto) | Regla «¿quién va a leer esto?» |
| Idioma guardado `es`, aviso con versión en inglés | El principal | Ídem |
| Cualquiera, aviso **sin** versión en inglés | El principal | No hay otra versión |
| Un idioma guardado que no sea `es` ni `en` (un dato roto, que las columnas obligatorias de la F2b ya no deberían permitir) | El idioma de la compañía; si tampoco sirve, el español | La misma cadena que usa el resto del sistema (capítulo 60) |
| Quien envía | No recibe el aviso (nunca se avisa a sí mismo) | Sin cambios |

Detalles:

- **Cuenta el idioma guardado de la persona**, no el de la pantalla de quien envía. Un administrador con la pantalla en inglés que escribe solo en español: todos reciben español. Y una persona con el inglés guardado y la pantalla del navegador en español recibe el aviso **en inglés** (así lo fija la prueba).
- **Aviso en vivo.** Quien tiene Teikem abierto lo ve al instante y Kemi avisa con el **título** en el idioma de esa persona. El sistema hace un envío en vivo por cada versión, no uno por persona.
- **Historial de quien envía.** La tabla **Sent notices** muestra el título y el texto principal y, debajo, el título y el texto en inglés con la marca **EN**. Un aviso sin versión en inglés se ve como siempre. **Export** incluye la versión en inglés al final de la celda del aviso, separada con « | EN: » (por lectura del código; no se abrió el archivo exportado).

![La campanita de una persona con el inglés guardado](frontend/img/f6-campanita-en-light.png)

![El historial con las dos versiones](frontend/img/f6-historial-es-light.png)

## 4. Validaciones y mensajes

Todos los errores de este envío son **400**, `code` `validation`; el texto va en `errors` bajo el campo que se indica y también como `title`. Con la pantalla en inglés (`Accept-Language: en`) el mensaje sale en inglés ([capítulo 59](59-idioma-de-los-mensajes.md)). El orden de revisión es: título principal, largo del texto principal, versión en inglés, destinatarios.

| Campo | Regla | Mensaje (español) | Mensaje (inglés) | HTTP |
|---|---|---|---|---|
| `title` | Obligatorio | Escriba el título del aviso. | Enter the notice title. | 400 (`title`) |
| `title` | Hasta 150 caracteres | El título del aviso no puede pasar de 150 caracteres. | The notice title cannot be longer than 150 characters. | 400 (`title`) |
| `text` | Hasta 1000 caracteres | El texto del aviso no puede pasar de 1000 caracteres. | The notice text cannot be longer than 1000 characters. | 400 (`text`) |
| `titleEn` | Hasta 150 caracteres | El título del aviso en inglés no puede pasar de 150 caracteres. | The notice title in English cannot exceed 150 characters. | 400 (`titleEn`) |
| `textEn` | Hasta 1000 caracteres | El texto del aviso en inglés no puede pasar de 1000 caracteres. | The notice text in English cannot exceed 1000 characters. | 400 (`textEn`) |
| `titleEn` | Se escribió el texto en inglés sin el título en inglés | Escriba el título del aviso en inglés. | Enter the notice title in English. | 400 (`titleEn`) |
| `textEn` | Hay título en inglés, el principal tiene texto y el inglés no | Escriba también el texto del aviso en inglés. | Also enter the notice text in English. | 400 (`textEn`) |
| `text` | Hay título y texto en inglés y el principal no tiene texto | Escriba también el texto del aviso en español. | Also enter the notice text in Spanish. | 400 (`text`) |
| `userIds` / `roleIds` | Destinatarios | Los de siempre: ver capítulo 16, sección 4 | — | 400 |
| Sin sesión | — | No autenticado. | Not authenticated. | 401 |
| Sin el permiso | — | No tiene permiso para esta acción. | You do not have permission for this action. | 403 |

Si el envío falla, **no se guarda nada**: ni el aviso ni las filas de las campanitas (lo fija una prueba).

> **Defecto conocido al cerrar la F6 (visto leyendo el código, no reproducido).** La pantalla muestra bajo su campo los errores de `title`, `text`, `titleEn` y `textEn`, pero **no** los de `userIds` ni `roleIds` («No hay personas a quienes enviar el aviso.», «Usuario no encontrado en esta compañía.», «Rol no encontrado.»): cuando el servidor los devuelve, la pantalla no muestra ningún mensaje y el aviso **no se envió**. Si pulsó **Send notice** y no pasó nada, revise **To**: que haya al menos una persona activa distinta de usted (un rol sin otras personas activas no tiene a quién llegar). Por el API el mensaje sí llega. Detalle en la decisión 13 de [mensajes-f6-decisiones.md](../mensajes-f6-decisiones.md); si se corrige, este párrafo y la FAQ se quitan.

## 5. Estatus y transiciones

Los anuncios **no tienen estatus ni transiciones**. Lo que queda bloqueado después de enviarlos:

| Acción | ¿Se puede? |
|---|---|
| Editar el aviso o agregarle después la versión en inglés | No: un aviso enviado no se edita (no existe `PUT` ni `PATCH`) |
| Borrarlo | No: no existe `DELETE` |
| Que la persona lo conteste | No: es un aviso, no un mensaje |
| Que la persona lo silencie | No: los avisos manuales no se silencian |
| Que cambie de idioma lo ya recibido | No: la campanita guarda el texto en el idioma de cuando se envió |

Para corregirlo hay que enviar otro aviso.

## 6. Preguntas frecuentes

**Escribí el aviso en español y una persona lo recibió en español aunque lee en inglés.**
Es lo esperado: sin versión en inglés, todos reciben el principal. Envíe otro aviso con **Title in English** y **Text in English**.

**Escribí las dos versiones y alguien recibió la de arriba.**
Su idioma guardado no es el inglés (o es el español). El idioma guardado es el último que esa persona eligió con el selector de idioma; no es el del navegador en ese momento. Cada persona ve el suyo en `preferredLang` de `GET /api/v1/me`; soporte lo ve en la columna `AspNetUsers.PreferredLang`. Cambiarlo es cosa de la propia persona (su selector de idioma, capítulo 60).

**¿Puedo escribir solo la versión en inglés?**
Sí, pero entonces va en los campos de arriba (Title y Text): es el principal y lo reciben todos. El recuadro «en inglés» es para la segunda versión; no se puede llenar sin el título principal.

**Pulsé «Enviar aviso» y me dice «Escriba también el texto del aviso en inglés.»**
El aviso principal tiene texto y la versión en inglés solo tiene título. Escriba el texto en inglés o borre el título en inglés (entonces se envía solo el principal). Lo escrito no se pierde.

**Quiero un título en los dos idiomas y sin texto.**
Se puede: llene **Title** y **Title in English** y deje los dos textos vacíos.

**Una persona cambió su idioma y su campanita sigue en el idioma anterior.**
Es lo esperado: los avisos ya recibidos conservan el texto con que se enviaron. Los avisos nuevos llegan en el idioma nuevo.

**Los avisos de antes de esta fase no tienen versión en inglés.**
Es lo esperado: no se migran y no se pueden editar.

**El historial muestra «EN» debajo del aviso.**
Es la versión en inglés. Un aviso sin esa marca se envió con un solo idioma.

**Pulsé «Enviar aviso» y no pasó nada.**
Ver el defecto conocido de la sección 4: revise que **To** tenga al menos una persona activa distinta de usted.

## 7. Para soporte

Cómo comprobar un caso (API de pruebas **sin correo**, nunca producción):

1. Con una sesión con `notifications.send`, `POST /api/v1/announcements` con la versión en inglés y destinatarios cuyo idioma guardado sea `es` y `en` (`PUT /api/v1/me/language` lo cambia para la propia sesión).
2. Con cada destinatario, `GET /api/v1/inbox` (la campanita): `title` y `body` salen en el idioma de esa persona, con «De {quien envió}».
3. `GET /api/v1/announcements`: el aviso trae `titleEn` y `bodyEn`.
4. El mismo `POST` sin `textEn` pero con `text` y `titleEn`: 400 con `errors.textEn`.

| Dato | En la base | En la respuesta |
|---|---|---|
| `Announcement.Title` / `Body` | El texto principal, tal como se escribió | `title` / `body` |
| `Announcement.TitleEn` / `BodyEn` (desde la F6, `NULL` si no hay versión en inglés) | Versión en inglés, sin espacios al inicio ni al final | `titleEn` / `bodyEn` |
| `UserNotification.Title` / `Body` de un aviso manual | La versión que le tocó a esa persona, ya elegida | La campanita, tal cual |
| `AspNetUsers.PreferredLang` | `es` o `en` | Decide qué versión recibe cada persona |
| `Announcement.AudienceText` | Texto en el idioma de quien envió | Tal cual |

- **Poner en producción:** la sección **2026-12-03 «Mensajes bilingües F6 (M1)»** al final de `Diseño/logistica-db-update.sql` agrega `Announcement.TitleEn NVARCHAR(150) NULL` y `Announcement.BodyEn NVARCHAR(1000) NULL`. Solo agrega, no cambia datos y es idempotente. **Hay que correr `db-update` (con simulación y respaldo) antes de poner el API nuevo**: el API ya lee esas columnas en el historial y al enviar.
- Un envío «a todas las personas» arma el idioma de todos los destinatarios con **una sola consulta** y escribe las filas de la campanita en tandas de 500, como antes.
- El resumen de destinatarios (`AudienceText`, por ejemplo «Todas las personas») se guarda con el texto de quien envía y no se traduce después.

## 8. Para desarrolladores

- `AnnouncementService` (`src/Teikem.Infrastructure/Services/AnnouncementService.cs`): `EnglishVersion(titleEn, textEn, body)` valida y limpia la versión en inglés; `TextFor(announcement, lang)` elige la versión; `RecipientLanguagesAsync` lee `PreferredLang` de todos los destinatarios en una consulta y completa con `ILanguageResolver.ForTenantAsync` y `PreferredLanguageRules.Pick`.
- Contratos: `AnnouncementRequest(…, TitleEn, TextEn)` y `AnnouncementDto(…, TitleEn, BodyEn)`, campos opcionales al final. `web-app/openapi.json` y los `schema.d.ts` de `web-app`, `app-cliente` y `app-almacen` se regeneraron.
- Los cinco mensajes nuevos son constantes de `AnnouncementService` y su inglés está en `Localization/en/anuncios.json`; `MessageCoverageTests` lo exige.
- Pantalla: `web-app/src/features/notifications/AnnouncementsScreen.tsx`; textos `announcements.otherLang`, `otherLangHelp`, `titleEn`, `textEn` y `langEn` en `es.json` y `en.json`.
