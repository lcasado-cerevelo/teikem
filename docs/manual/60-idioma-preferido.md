# 60 — Idioma preferido: cada persona lee sus correos y avisos en su idioma

<!-- kemi:staff -->

Fases F2 y F2b del plan de mensajes bilingües (2026-12-02). El sistema **recuerda el idioma de cada persona** (español o inglés) y lo usa para lo que esa persona lee sin tener la pantalla abierta: los correos de acceso a su cuenta, los resúmenes y avisos. Un correo o un aviso sale **en el idioma de quien lo va a leer**, no en el de quien lo disparó. Lo que se le manda a un cliente sale en el idioma **del cliente** («Idioma de los avisos»), aunque lo lea una persona del portal que tenga otro idioma: por ejemplo, el correo «{consignatario} le escribió» (sección 4).

> **Desde la F2b nadie se queda sin idioma** (decisión de Luis, 2026-12-02). Cada persona (personal, portal o chofer), cada cliente y cada compañía tienen siempre un idioma: `es` o `en`. Al crear una persona, un cliente o un chofer sin indicar idioma, toma **el de la compañía** (en la invitación al portal, el del cliente); una compañía nueva sin idioma nace en español. Quien tiene permiso puede cambiar el idioma del cliente desde su ficha (sección 5).
>
> *Capítulo auditado contra el código el 2026-12-02.* Lo de la F2 que choca con esto quedó corregido en este capítulo.

> **Qué no cambió.** En pantalla manda siempre **lo que usted eligió en ese navegador o aparato**. Lo que el sistema recuerda no se lo cambia. Los errores del servidor ya salían en el idioma de la pantalla desde la fase F1: ver el [capítulo 59](59-idioma-de-los-mensajes.md).

> **Qué no está en esta fase.** Los anuncios (avisos que envía una persona) se hicieron en la fase F6: ver el [capítulo 64](64-anuncios-bilingues.md). Kemi y la FAQ en inglés se hicieron en la fase F7 ([capítulo 65](65-kemi-y-faq-en-ingles.md)) y la paridad es/en de las pantallas en la fase F8 ([capítulo 66](66-paridad-de-idiomas-del-frontend.md)). Los nombres sembrados de informes, indicadores, gráficos y roles se hicieron en la fase F5: ver el [capítulo 63](63-nombres-de-sistema-bilingues.md). Los informes programados, los archivos CSV, los resultados de trabajos y los motivos de omisión de avisos se hicieron en la fase F3: ver el [capítulo 61](61-informes-csv-y-resultados-bilingues.md). Los avisos al chofer, los comentarios del historial de estatus y los resultados de importación se hicieron en la fase F4: ver el [capítulo 62](62-avisos-al-chofer-historial-e-importaciones-bilingues.md). Los correos y avisos **ya guardados** se quedan en el idioma en que se escribieron.

Cada mensaje de error está en la [FAQ](faq.md#idioma-preferido-f2). Decisiones y pruebas del lote: [mensajes-f2-decisiones.md](../mensajes-f2-decisiones.md).

## 1. Qué hace y quién puede

- **Qué hace:** guarda el idioma de la persona en el servidor cuando elige idioma con el selector de la pantalla. Toda persona nace con uno (el que se le dé al crearla o, si no, el de la compañía). Con ese dato se escribe en su idioma lo que se le manda por correo.
- **Quién puede / permiso:**
  - **Su propio idioma:** cualquier persona con sesión: personal de la compañía, usuarios del portal del cliente, choferes y quienes usan los aparatos de almacén. Sin permiso especial. **El idioma de otra persona (su usuario) no lo cambia nadie más**; solo se puede darle uno al crearla (sección 2b).
  - **El idioma de un cliente** («Idioma de los avisos»):
    - **Desde el portal:** solo las personas del cliente con rol de portal **Admin cliente** (`CLIENT_ADMIN`) u **Operador** (`CLIENT_OPERATOR`). Las de rol **Solo lectura** ven la pantalla de consulta, con el aviso «Su rol es de solo consulta: puede ver los avisos, no cambiarlos.» y los botones apagados; si llaman al API, responde 403 (sección 7). El consignatario con acceso propio no ve la tarjeta «Mis consignatarios».
    - **Desde la web del personal:** quien tenga el permiso `clients.update` (módulo `CATALOG`). En las plantillas de rol lo traen el **administrador de la compañía** y el **Supervisor de ventas**; también el administrador de la plataforma, y cualquier rol al que se le dé ese permiso.
  - **El idioma de la compañía** («Idioma por defecto»): quien tiene `admin.tenant`; al crear una compañía nueva, el administrador de la plataforma.
  - **No hay permiso nuevo ni módulo nuevo** en F2b: se usan los de cada pantalla.
- **Dónde se ve:** en el selector de idioma de cada pantalla (sección 2) y en el idioma de los correos que le llegan (sección 4).

## 2. Cómo se elige el idioma

| Pantalla | Dónde está el selector |
|---|---|
| Web del personal | **Idioma** en la cabecera (muestra `ES` o `EN`): elija **Español** o **English** |
| Portal del cliente (app del cliente) | **Ajustes → Idioma**: **Español** o **English** |
| App móvil (choferes y personal) | Pantalla **Perfil → Idioma** |
| Aparatos de almacén | Botones **ES** y **EN** en la pantalla de entrada (al elegir compañía y al elegir usuario) y al pie de la pantalla de inicio, sobre «Cerrar sesión». Antes de esta fase estos aparatos no tenían selector |

Al elegir el idioma, la pantalla cambia **en ese momento**, se recuerda en ese navegador o aparato y, si hay sesión abierta, se guarda también en su cuenta. Si todavía no ha entrado, se guarda al entrar. Si no hay red en ese momento no sale ningún aviso: el cambio queda pendiente y se manda en el siguiente cambio o la próxima vez que entre.

### Qué idioma tiene una persona recién creada

Desde la F2b el inicio de sesión **ya no guarda** el idioma de la pantalla: la persona ya tiene uno desde que se creó. Una cuenta nueva toma, en este orden:

1. El idioma que se escogió en el campo **Idioma** del alta (sección 2b).
2. Si no se escogió: el del **cliente** (solo una cuenta nueva del portal); si no, el de **la compañía** para la que se crea.
3. Si no hay compañía válida: español.

Al iniciar sesión (y al renovar la sesión) se devuelve el idioma guardado. **Solo como seguro**, si un dato inconsistente dejara a la cuenta sin un `es`/`en` válido, se repara con el de la compañía de la sesión; si tampoco hay, con el del navegador (cuando la petición lo trae); si no, español. Nunca se cambia un idioma válido.

En la pantalla sigue mandando **el idioma elegido en ese navegador o aparato** (sección 3).

## 2b. Dónde se da el idioma al crear

El campo **Idioma** (Español / English) sale **ya escogido con el de la compañía** (en la invitación al portal, con el del cliente; en «Nueva compañía» el campo se llama **Idioma por defecto** y sale en Español). Si no lo toca, el servidor pone ese mismo; si lo cambia, se guarda el que eligió.

| Pantalla | Campo | Preseleccionado | Permiso |
|---|---|---|---|
| Sistema → Roles y usuarios → pestaña Usuarios → **Nuevo usuario** | **Idioma** | El de la compañía activa | `admin.users` |
| Ficha del cliente → Usuarios de portal → **Invitar usuario** | **Idioma** | El del cliente | `portalusers.manage` (módulo `CLIENT_PORTAL`) |
| Listas → Choferes y tarifas → **Nuevo chofer** | **Idioma** | El de la compañía | `fleet.manage` (módulo `LTL_GROUND`) |
| Sistema → Ajustes de la compañía, botón **Nueva compañía** (administrador de la plataforma) | **Idioma por defecto** | Español | Administrador de la plataforma (con verificación en dos pasos reciente) |
| Listas → Clientes y contratos (la lista de clientes), botón **Nuevo cliente** | Sin campo en pantalla: el cliente nace con el idioma de la compañía | — | `clients.create` |

Si el correo del usuario o de la invitación **ya es de una persona** que existe, **su idioma no se toca**: el campo solo cuenta para una cuenta nueva.

![Nuevo usuario: el campo Idioma sale con el de la compañía](frontend/img/f2b-usuario-nuevo-light.png)

El usuario de servicio que se crea con una integración nace con el idioma de su compañía.

## 3. Computadora o aparato nuevo, y varios aparatos

Esta es la regla que más preguntas genera:

| Situación | Qué idioma ve en pantalla |
|---|---|
| Este navegador **ya tiene** un idioma elegido (lo eligió antes aquí) | **El de este navegador.** Lo guardado en la cuenta no lo cambia |
| Este navegador **no tiene** ninguna elección (computadora nueva, navegador nuevo, datos borrados) | **El guardado en su cuenta**, desde que entra |
| Caso raro: un dato inconsistente dejó a la cuenta sin idioma válido | Al entrar se repara (sección 2): con el de la compañía, si no el del navegador, si no español. **Lo elegido en el dispositivo siempre gana en pantalla** |

Quien usa una computadora en español y otra en inglés lo sigue haciendo: cada una conserva su elección. La cuenta guarda **el último idioma que se eligió** y es el que se usa para los correos.

Cuando el idioma guardado se aplica en un navegador o aparato nuevo:
- **Web del personal:** se fija como elección propia **solo si es distinto** del idioma con el que ya estaba el navegador. Si coinciden (por ejemplo, la cuenta guarda español y el navegador ya arrancó en español), no se guarda nada y ese navegador **sigue sin elección propia**: la próxima vez que entre seguirá tomando el idioma de la cuenta.
- **App del cliente (portal):** lo fija **siempre** como elección propia de ese aparato.
- **App móvil y aparatos de almacén:** se aplica sin fijarlo: sigue contando como aparato sin elección.

![Navegador nuevo: entra y la pantalla arranca en inglés porque la cuenta guarda inglés](frontend/img/p4-idioma-navegador-nuevo-en.png)

![Navegador con español elegido: la cuenta guarda inglés pero la pantalla se queda en español](frontend/img/p4-idioma-eleccion-local-es.png)

## 4. Qué idioma usa cada correo

Cada correo sale **entero en un solo idioma**, con el mismo contenido, los mismos enlaces y las mismas vigencias en los dos. Quién lo provoca decide cuál:

| Correo (asunto en español / en inglés) | Quién lo provoca | Idioma |
|---|---|---|
| Código de verificación del primer ingreso («Su código de verificación de Teikem» / «Your Teikem verification code») | Usted, al entrar por primera vez | El de su pantalla en ese momento |
| Restablecer contraseña («Restablecer su contraseña de Teikem» / «Reset your Teikem password») | Usted, con «¿Olvidó su contraseña?» | El de su pantalla en ese momento |
| Cuenta bloqueada («Su cuenta se bloqueó temporalmente» / «Your account was temporarily locked») | Quien intentó entrar con esa cuenta y falló varias veces | El de esa petición |
| Confirmar esta computadora («Confirme esta computadora para entrar» / «Confirm this computer to sign in») | Quien entró con la contraseña desde una computadora que no se reconoce | El de esa petición |
| Verificación en dos pasos reiniciada («Su verificación en dos pasos de Teikem fue reiniciada» / «Your Teikem two-step verification was reset») | Un administrador del personal que le reinicia la verificación a **otra persona del personal** (Sistema → Roles y usuarios; `DELETE /api/v1/users/{id}/mfa`, permiso `admin.users`). **Solo en ese caso sale este correo**: reiniciar la verificación de una persona **del portal** (ficha del cliente → Usuarios de portal; `POST /api/v1/clients/{publicId}/portal-users/{id}/reset-mfa`) **no manda ningún correo** | **El de la persona a quien se le reinició** (su idioma guardado; si no tiene, el de la compañía). Nunca el del administrador |
| Invitación al portal («Lo invitaron al portal de clientes» / «You were invited to the client portal») | Un administrador, o el cliente | **El del invitado** (su idioma guardado); si todavía no tiene, el del cliente; si no, el de la compañía. Nunca el de quien invita |
| Un consignatario le escribió al cliente («{consignatario} le escribió» / «{consignee} wrote to you») | Un consignatario con acceso propio que manda un mensaje al cliente. Le llega a las personas del portal con rol **Admin cliente** u **Operador** (activas) | **El del cliente** («Idioma de los avisos», `Client.NoticeLang`), **no** el de cada persona: todos los destinatarios lo reciben en el mismo idioma aunque alguno tenga otro guardado en su cuenta |

Detalles que conviene saber:
- Si **otra persona** dispara el correo (un administrador invita o reinicia la verificación), **nunca** se usa su idioma: se usa el del destinatario (en «{consignatario} le escribió», el destinatario es el cliente y manda su idioma).
- El correo «Confirmar esta computadora» en inglés dice el navegador en inglés («Chrome on Windows», «Browser»). Lo que se ve en la lista de computadoras de confianza en pantalla no cambia.
- Los nombres propios y los números (la compañía, el cliente, el código, la dirección) salen igual en los dos idiomas.
- Si usted pide el correo desde una integración o con `curl`, sin mandar idioma, el correo sale en español aunque su cuenta guarde inglés. Desde las pantallas esto no pasa: mandan su idioma siempre.

## 5. Avisos y resúmenes: el idioma del destinatario

| Qué | Idioma |
|---|---|
| **Resumen al cliente** (remesas COD, facturas, resumen del día) | El del **cliente**: el que tiene en su ficha como «Idioma de los avisos» (`Client.NoticeLang`, siempre tiene uno). Ya **no** el de la compañía a secas ni el de quien disparó los hechos |
| **Avisos a usuarios** (campanita, correo, push) de las reglas de aviso | **El idioma de cada usuario** (el que guarda su cuenta, siempre tiene uno). Dos usuarios del mismo aviso pueden recibirlo cada uno en su idioma |
| Avisos a **correos o teléfonos sueltos** de una regla | El de la compañía |
| Avisos al **cliente** (de las reglas de aviso: documentos por vencer, orden de venta) | El del cliente (como el resumen) |
| Aviso de **alta del consignatario** y avisos al consignatario | El del cliente (antes de la F2 caía siempre a español) |
| Página pública «¿Cómo va mi orden?» | El API usa el idioma que se le pide (`?lang=`) y, si no se pide ninguno, el del cliente. Pero la página **siempre pide el idioma de su propia pantalla**, así que en la práctica sale en el idioma de la pantalla de quien la abre (y cambia si esa persona cambia el idioma con el selector). El idioma del cliente solo aplica a quien llama al API directamente sin `lang` |

Una regla de aviso que tiene variables armadas por el sistema (por ejemplo, documentos por vencer) las vuelve a armar en el idioma de cada grupo de destinatarios. Si en algún aviso ve una variable en el idioma de la compañía dentro de un texto en el otro idioma, repórtelo a soporte con el nombre de la regla y el aviso.

### Cómo se cambia el idioma del cliente y el de la compañía

| Qué | Dónde | Quién |
|---|---|---|
| Idioma de **un usuario** | Lo cambia **él mismo** con el selector de su pantalla (sección 2). Nadie lo cambia por otra persona; al crearla se le da uno (sección 2b) | La propia persona |
| Idioma del **cliente** (de sus avisos y resúmenes), desde el portal | **Ajustes → tarjeta «Mis consignatarios» → botón «Ver mis consignatarios» → pantalla «Mis consignatarios» → «Idioma de los avisos»** (botones **Español** / **English**). Se guarda al pulsar el botón (`PUT /api/v1/portal/consignee-notices`) | Personas del cliente con rol de portal **Admin cliente** u **Operador**. Las de **Solo lectura** ven los botones apagados y el aviso «Su rol es de solo consulta: puede ver los avisos, no cambiarlos.»; el API les responde 403 (sección 7). El consignatario con acceso propio no ve la tarjeta |
| Idioma del **cliente**, desde el personal | **Ficha del cliente → panel «Avisos al cliente» → selector «Idioma de los avisos»** (en inglés: **Client notifications → Language of notices**). **Se guarda al elegirlo**, sin botón de guardar, y sale el aviso «Idioma de los avisos guardado.» El cambio genera un **registro de auditoría** del cliente, que se consulta en **Sistema → Seguridad y auditoría** (permiso `admin.audit`); la ficha del cliente no tiene panel de bitácora | Quien tenga `clients.update`: por plantilla, el administrador de la compañía y el Supervisor de ventas; también el administrador de la plataforma. Quien solo puede leer clientes ve el selector apagado |
| Idioma de la **compañía** | **Sistema → Ajustes de la compañía → General → «Idioma por defecto»** (Español / English) y **Guardar cambios**. Al crear la compañía, campo **Idioma por defecto** de «Nueva compañía» | `admin.tenant` / administrador de la plataforma |

Es el idioma de lo que no tiene dueño con idioma propio (correos sueltos) y el que toman las personas, choferes y clientes **nuevos** a los que no se les indica otro. **Cambiar el idioma de la compañía no cambia el de lo que ya existe.**

![Ficha del cliente, panel Avisos al cliente, selector Idioma de los avisos](frontend/img/f2b-cliente-avisos-es-light.png)

![Portal del cliente: Ajustes con el selector Idioma](frontend/img/f2b-cliente-ajustes-es.png)

![Aparato de almacén: botones ES y EN al pie del inicio](frontend/img/f2b-almacen-inicio-es.png)

## 6. Para soporte

### El API

| Qué | Cómo |
|---|---|
| Guardar el idioma | `PUT /api/v1/me/language` con cuerpo `{ "lang": "en" }`. Respuesta 200 `{ "lang": "en" }`. Sin permiso especial; cualquier sesión (personal, portal, chofer, aparato) |
| Ver el idioma guardado | `preferredLang` en `GET /api/v1/me` (personal), `GET /api/v1/portal/me` (portal), en la respuesta de iniciar sesión y de renovar la sesión, y en la sesión del chofer. Desde la F2b **siempre trae `es` o `en`** |
| Dar el idioma al crear | Campo opcional `preferredLang` en `POST /api/v1/users`, `POST /api/v1/clients/{publicId}/portal-users/invite` y `POST /api/v1/drivers`; `noticeLang` en `POST /api/v1/clients`; `defaultLangCode` en `POST /api/v1/platform/tenants`. Vacío o ausente: usuario, chofer y cliente = el de la compañía; invitación al portal = el del cliente; compañía nueva = `es` |
| Cambiar el idioma del cliente (personal) | `PATCH /api/v1/clients/{publicId}/profile` con `{ "noticeLang": "en" }` (`clients.update`, módulo `CATALOG`). Vacío o ausente = sin cambio. `GET /api/v1/clients/{publicId}` devuelve `noticeLang` |
| Cambiar el idioma del cliente (portal) | `PUT /api/v1/portal/consignee-notices` con `{ "lang": "en" }` (sesión de portal, módulo `CLIENT_PORTAL`, rol `CLIENT_ADMIN` o `CLIENT_OPERATOR`; con otro rol, 403). El mismo cuerpo acepta `enabled` (prender los avisos al consignatario); lo que no se manda no cambia. `GET /api/v1/portal/consignee-notices` devuelve `lang` y `canEdit` |
| Cambiar el idioma de la compañía | `PUT /api/v1/tenant/settings` con `{ "defaultLangCode": "en" }` (`admin.tenant`). Vacío = sin cambio |
| Cuándo se repara solo | Al iniciar o renovar sesión, solo si un dato inconsistente dejó a la cuenta sin `es`/`en` válido (sección 2) |

Ejemplo de cuerpo (el valor se acepta en cualquier mayúscula y sin espacios sobrantes, y se guarda en minúsculas):

```json
{ "lang": "en" }
```

Ejemplo para dar idioma a un usuario nuevo (`POST /api/v1/users`):

```json
{ "email": "ana@empresa.com", "fullName": "Ana Pérez", "preferredLang": "en" }
```

### Usuarios que ya existían (F2b)

`db-update` llena el idioma de todo lo que no lo tenía, **sin pisar ninguno ya elegido**, y deja las columnas obligatorias (`NOT NULL DEFAULT 'es'` con `CHECK` `es`/`en`):

| Qué | Toma, en este orden |
|---|---|
| Compañía (`Tenant.DefaultLangCode`) | Un valor en mayúsculas o con espacios se pasa a minúsculas; cualquier otro que no sea `es`/`en` queda `es` |
| Cliente (`Client.NoticeLang`) | El de su compañía |
| Persona con usuario (`AspNetUsers.PreferredLang`) | 1) el del cliente de su acceso al portal; 2) el de su compañía predeterminada; 3) el de la compañía de su primera membresía; 4) `es` |
| Chofer (`Driver.PreferredLang`) | El de su compañía |

No hace falta hacer nada. Si un usuario existente recibe algo en un idioma que no es el suyo, que él lo cambie con el selector.

### El chofer sin usuario

El idioma de un chofer sin cuenta se guarda en la ficha del chofer (`Driver.PreferredLang`, ahora siempre con valor). Se le da al crearlo en **Nuevo chofer** (campo **Idioma**; si no, el de la compañía) y se cambia después en la **Ficha del chofer** (campo **Idioma**, con **Guardar cambios**; requiere `fleet.manage`; API: `PATCH /api/v1/drivers/{publicId}` con `preferredLang` «es» o «en»; cualquier otro valor responde 400 «El idioma debe ser «es» (español) o «en» (inglés).» y no se puede borrar). Un chofer eliminado no se edita. Los avisos al chofer (la bandeja de su app y el aviso emergente) salen en su idioma: el de su usuario, si no el de su ficha, si no el de la compañía ([capítulo 62](62-avisos-al-chofer-historial-e-importaciones-bilingues.md)).

### Cómo comprobar un caso

1. Mire `preferredLang` en `GET /api/v1/me` de esa persona: es lo que el sistema recuerda.
2. Para los resúmenes y avisos al cliente, revise «Idioma de los avisos» en la ficha del cliente (panel «Avisos al cliente»); para correos sueltos, «Idioma por defecto» de la compañía.
3. Si el correo es de los que **pide la propia persona** (restablecer, código), mire el idioma de su pantalla en ese momento: es el que manda.
4. Si es de los que dispara un administrador (invitación, reinicio de verificación), manda el de la persona que lo recibe, no el del administrador.

## 7. Validaciones y mensajes

El error propio de este módulo es el de dar o guardar un idioma que no existe. En el idioma de la persona, de un usuario nuevo, de un cliente desde el personal y de la compañía es el mismo texto y cambia solo el campo donde sale (`errors.<campo>`). **La excepción es la pantalla «Mis consignatarios» del portal** (`PUT /api/v1/portal/consignee-notices`), que tiene su propio texto. Esa ruta, además, rechaza a quien tiene un rol de portal de solo consulta.

| Campo | Dónde | Regla | Mensaje exacto | Código HTTP |
|---|---|---|---|---|
| `lang` | `PUT /api/v1/me/language` | Solo `es` o `en` (se aceptan mayúsculas y espacios alrededor). Vacío, `fr`, `en-US`, etc. se rechazan | `El idioma debe ser «es» (español) o «en» (inglés).` (en inglés: `The language must be "es" (Spanish) or "en" (English).`) | 400 (`code` `validation`, el texto va en `errors.lang`) |
| `preferredLang` | Alta de usuario, invitación al portal, alta de chofer | Vacío o ausente = el de la compañía (o el del cliente). Otro valor que no sea `es`/`en` se rechaza | El mismo | 400 (`errors.preferredLang`) |
| `noticeLang` | Alta de cliente, `PATCH` del perfil del cliente | Vacío o ausente = el de la compañía (alta) o sin cambio (perfil). Otro valor se rechaza | El mismo | 400 (`errors.noticeLang`) |
| `defaultLangCode` | Ajustes de la compañía, alta de compañía | Vacío o ausente = sin cambio (ajustes) o `es` (alta). Otro valor se rechaza. **Ya no sale** «Código de idioma de 2 letras.» | El mismo | 400 (`errors.defaultLangCode`) |
| `lang` | `PUT /api/v1/portal/consignee-notices` (portal, pantalla «Mis consignatarios») | Solo `es` o `en` (se aceptan mayúsculas y espacios alrededor). Ausente = sin cambio | `Indique el idioma de los avisos: español (es) o inglés (en).` (en inglés: `Specify the language of the notices: Spanish (es) or English (en).`) | 400 (`errors.lang`) |
| Rol de portal | `PUT /api/v1/portal/consignee-notices` | Solo los roles `CLIENT_ADMIN` (Admin cliente) y `CLIENT_OPERATOR` (Operador) cambian el idioma del cliente desde el portal; nada cambia | `Su rol en el portal es de solo consulta: no puede cambiar los avisos al consignatario.` (en inglés: `Your portal role is read-only: you cannot change the consignee notices.`) | 403 |
| Sesión | `PUT /api/v1/me/language` | Hace falta una sesión abierta | `No autenticado.` (inglés: `Not authenticated.`) | 401 (`code` `unauthorized`) |
| Permiso | Cambiar `noticeLang` del cliente sin `clients.update` | Sin el permiso, el `PATCH` se rechaza y nada cambia | Mensaje estándar de «sin permiso» de la plataforma ([capítulo 59](59-idioma-de-los-mensajes.md#7-validaciones-y-mensajes)) | 403 |

Los mensajes de la plataforma que puedan salir de las pantallas (sin permiso, módulo apagado, etc.) están en el [capítulo 59](59-idioma-de-los-mensajes.md#7-validaciones-y-mensajes).

## 8. Estatus y transiciones

Este módulo **no tiene estatus ni transiciones**: guarda una preferencia, no cambia el estado de ningún documento. Nada queda bloqueado por el idioma elegido.

## 9. Preguntas frecuentes

**Cambié el idioma en mi computadora y en el celular sigue en el otro.**
Es lo esperado: cada aparato recuerda lo que se eligió en él. Cambie el idioma también en el celular. La cuenta guarda el último idioma elegido y es el que usan los correos.

**Entré desde una computadora nueva y la pantalla salió en inglés, y yo la tenía en español.**
La computadora no tenía ninguna elección guardada, así que arrancó con el idioma de su cuenta (el último que eligió en otro aparato). Elija **Español** con el selector: desde ese momento esa computadora lo recuerda.

**Me llegó el correo en inglés y mi pantalla está en español.**
Revise de qué correo se trata (sección 4). Si lo disparó un administrador (invitación, reinicio de verificación), sale en el idioma **guardado en su cuenta**, que puede ser distinto del de la pantalla que usa hoy. Elija el idioma con el selector y los siguientes saldrán en ese.

**Soy administrador, invité a alguien y el correo salió en un idioma distinto del mío.**
Es a propósito: la invitación sale en el idioma de quien la recibe (su idioma guardado; si no tiene, el del cliente o la compañía), no en el de quien invita.

**¿Cómo hago que los resúmenes de un cliente salgan en inglés?**
Abra la ficha del cliente, panel «Avisos al cliente», y elija **English** en «Idioma de los avisos» (necesita `clients.update`; se guarda al elegirlo). El propio cliente también lo cambia en su portal (sección 5). Un cliente nuevo arranca con el idioma de la compañía.

**El selector «Idioma de los avisos» sale apagado.**
Su rol no tiene `clients.update`. Pídale al administrador de la compañía que lo cambie o que le dé el permiso.

**En el portal, los botones de «Idioma de los avisos» salen apagados.**
La persona tiene el rol de portal **Solo lectura**: ve el aviso «Su rol es de solo consulta: puede ver los avisos, no cambiarlos.». Solo **Admin cliente** y **Operador** cambian el idioma del cliente. Que lo cambie una de esas personas, o que el personal de la compañía lo cambie desde la ficha del cliente.

**Un consignatario escribió y el correo de aviso llegó en un idioma que no es el mío.**
El correo «{consignatario} le escribió» sale en el idioma **del cliente** («Idioma de los avisos»), no en el de cada persona del portal. Si debe salir en el otro idioma, cambie el idioma del cliente (sección 5).

**¿Pueden quedar usuarios, choferes o clientes sin idioma?**
No. Desde la F2b todos tienen `es` o `en`: lo que ya existía se llenó con `db-update` (sección 6) y lo nuevo nace con el que se le dé o con el de la compañía.

**Creé un usuario y no sé qué idioma tiene.**
El que dejó en el campo **Idioma** del alta. Si no lo tocó, el de la compañía (el campo salía ya escogido). La persona lo cambia después con su selector.

**Cambié el «Idioma por defecto» de la compañía y los usuarios de antes siguen igual.**
Es lo esperado: ese idioma lo toman solo las personas, choferes y clientes **nuevos**. Cada persona conserva el suyo.

**Un usuario que ya existía recibió un aviso en un idioma que no es el suyo.**
`db-update` le puso el idioma de su cliente o de su compañía (sección 6) porque no tenía uno elegido. Que lo cambie con su selector.

**Elegí un idioma y no pasó nada en mi cuenta.**
Si no hay red al elegir, el cambio queda pendiente y se manda solo cuando haya red y en el siguiente cambio o inicio de sesión. La pantalla ya cambió, no hay nada que repetir.

**¿Se traducen los correos que ya se mandaron o los avisos ya guardados?**
No: lo guardado se queda en el idioma en que se escribió.
