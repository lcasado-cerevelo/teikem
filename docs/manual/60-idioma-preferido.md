# 60 — Idioma preferido: cada persona lee sus correos y avisos en su idioma

<!-- kemi:staff -->

Fase F2 del plan de mensajes bilingües (2026-12-02). El sistema **recuerda el idioma de cada persona** (español o inglés) y lo usa para lo que esa persona lee sin tener la pantalla abierta: los correos de acceso a su cuenta, los resúmenes y avisos. Un correo o un aviso sale **en el idioma de quien lo va a leer**, no en el de quien lo disparó.

> **Qué no cambió.** En pantalla manda siempre **lo que usted eligió en ese navegador o aparato**. Lo que el sistema recuerda no se lo cambia. Los errores del servidor ya salían en el idioma de la pantalla desde la fase F1: ver el [capítulo 59](59-idioma-de-los-mensajes.md).

> **Qué no está en esta fase.** Informes programados, archivos CSV, avisos al chofer, anuncios, Kemi y los nombres sembrados de informes y roles siguen como estaban; el plan los trata en las fases F3 a F8. Los correos y avisos **ya guardados** se quedan en el idioma en que se escribieron.

Cada mensaje de error está en la [FAQ](faq.md#idioma-preferido-f2). Decisiones y pruebas del lote: [mensajes-f2-decisiones.md](../mensajes-f2-decisiones.md).

## 1. Qué hace y quién puede

- **Qué hace:** guarda el idioma de la persona en el servidor cuando elige idioma con el selector de la pantalla (y la primera vez que entra, si todavía no hay ninguno). Con ese dato se escribe en su idioma lo que se le manda por correo.
- **Quién puede / permiso:** cualquier persona con sesión: personal de la compañía, usuarios del portal del cliente, choferes y quienes usan los aparatos de almacén. **No hay permiso nuevo ni módulo nuevo**: es la preferencia propia, no se puede cambiar el idioma de otra persona.
- **Dónde se ve:** en el selector de idioma de cada pantalla (sección 2) y en el idioma de los correos que le llegan (sección 4).

## 2. Cómo se elige el idioma

| Pantalla | Dónde está el selector |
|---|---|
| Web del personal | **Idioma** en la cabecera (muestra `ES` o `EN`): elija **Español** o **English** |
| Portal del cliente (app del cliente) | **Ajustes → Idioma**: **Español** o **English** |
| App móvil (choferes y personal) | Pantalla **Perfil → Idioma** |
| Aparatos de almacén | Botones **ES** y **EN** en la pantalla de entrada (al elegir compañía y al elegir usuario) y al pie de la pantalla de inicio, sobre «Cerrar sesión». Antes de esta fase estos aparatos no tenían selector |

Al elegir el idioma, la pantalla cambia **en ese momento**, se recuerda en ese navegador o aparato y, si hay sesión abierta, se guarda también en su cuenta. Si todavía no ha entrado, se guarda al entrar. Si no hay red en ese momento no sale ningún aviso: el cambio queda pendiente y se manda en el siguiente cambio o la próxima vez que entre.

### Qué idioma se guarda la primera vez

Al iniciar sesión (y al renovar la sesión), **si su cuenta todavía no tiene idioma guardado**, se guarda el de la pantalla con la que entró (el del navegador). Si ya tenía uno, **no se cambia**. Una cuenta que entra sin que la pantalla diga su idioma no guarda nada.

## 3. Computadora o aparato nuevo, y varios aparatos

Esta es la regla que más preguntas genera:

| Situación | Qué idioma ve en pantalla |
|---|---|
| Este navegador **ya tiene** un idioma elegido (lo eligió antes aquí) | **El de este navegador.** Lo guardado en la cuenta no lo cambia |
| Este navegador **no tiene** ninguna elección (computadora nueva, navegador nuevo, datos borrados) | **El guardado en su cuenta**, desde que entra |
| La cuenta no tiene idioma guardado y el navegador tampoco | El del navegador (español si no dice otro) |

Quien usa una computadora en español y otra en inglés lo sigue haciendo: cada una conserva su elección. La cuenta guarda **el último idioma que se eligió** y es el que se usa para los correos.

Cuando el idioma guardado se aplica en un navegador nuevo, ese navegador lo **recuerda como elección propia** (web y app del cliente). En la app móvil y en los aparatos de almacén se aplica sin fijarlo: sigue contando como aparato sin elección.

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
| Verificación en dos pasos reiniciada («Su verificación en dos pasos de Teikem fue reiniciada» / «Your Teikem two-step verification was reset») | Un administrador | **El de la persona a quien se le reinició** (su idioma guardado; si no tiene, el de la compañía). Nunca el del administrador |
| Invitación al portal («Lo invitaron al portal de clientes» / «You were invited to the client portal») | Un administrador, o el cliente | **El del invitado** (su idioma guardado); si todavía no tiene, el del cliente; si no, el de la compañía. Nunca el de quien invita |

Detalles que conviene saber:
- Si **otra persona** dispara el correo (un administrador invita o reinicia la verificación), **nunca** se usa su idioma: se usa el del destinatario.
- El correo «Confirmar esta computadora» en inglés dice el navegador en inglés («Chrome on Windows», «Browser»). Lo que se ve en la lista de computadoras de confianza en pantalla no cambia.
- Los nombres propios y los números (la compañía, el cliente, el código, la dirección) salen igual en los dos idiomas.
- Si usted pide el correo desde una integración o con `curl`, sin mandar idioma, el correo sale en español aunque su cuenta guarde inglés. Desde las pantallas esto no pasa: mandan su idioma siempre.

## 5. Avisos y resúmenes: el idioma del destinatario

| Qué | Idioma |
|---|---|
| **Resumen al cliente** (remesas COD, facturas, resumen del día) | El del **cliente**: el que tiene en su ficha como «Idioma de los avisos» (`Client.NoticeLang`); si no tiene, el de la compañía; si no, español. Ya **no** el de la compañía a secas ni el de quien disparó los hechos |
| **Avisos a usuarios** (campanita, correo, push) de las reglas de aviso | **El idioma de cada usuario** (el que guardó su cuenta); si no tiene, el de la compañía. Dos usuarios del mismo aviso pueden recibirlo cada uno en su idioma |
| Avisos a **correos o teléfonos sueltos** de una regla | El de la compañía |
| Avisos al **cliente** (de las reglas de aviso: documentos por vencer, orden de venta) | El del cliente (como el resumen) |
| Aviso de **alta del consignatario** y avisos al consignatario | El del cliente; si no tiene, **el de la compañía** (antes caía siempre a español) |
| Página pública «¿Cómo va mi orden?» | El que pide la página; si no pide ninguno, el del cliente |

Una regla de aviso que tiene variables armadas por el sistema (por ejemplo, documentos por vencer) las vuelve a armar en el idioma de cada grupo de destinatarios. Si en algún aviso ve una variable en el idioma de la compañía dentro de un texto en el otro idioma, repórtelo a soporte con el nombre de la regla y el aviso.

### Cómo se cambia el idioma del cliente y el de la compañía

| Qué | Dónde |
|---|---|
| Idioma de **un usuario** | Lo cambia **él mismo** con el selector de su pantalla (sección 2). Nadie lo cambia por otra persona |
| Idioma del **cliente** (de sus avisos y resúmenes) | Lo cambia el propio cliente en el portal: **Ajustes → Avisos a mis consignatarios → Configurar avisos → «Idioma de los avisos»** (Español / English). El personal no tiene una pantalla para cambiarlo |
| Idioma de la **compañía** | **Sistema → Ajustes de la compañía → General → «Idioma por defecto»** (Español / English). Es el idioma de lo que no tiene dueño con idioma (correos sueltos, clientes sin idioma, usuarios que todavía no eligieron) |

## 6. Para soporte

### El API

| Qué | Cómo |
|---|---|
| Guardar el idioma | `PUT /api/v1/me/language` con cuerpo `{ "lang": "en" }`. Respuesta 200 `{ "lang": "en" }`. Sin permiso especial; cualquier sesión (personal, portal, chofer, aparato) |
| Ver el idioma guardado | `preferredLang` en `GET /api/v1/me` (personal), `GET /api/v1/portal/me` (portal), en la respuesta de iniciar sesión y de renovar la sesión, y en la sesión del chofer. `null` = todavía sin elegir |
| Cuándo se llena solo | Al iniciar o renovar sesión, **solo si estaba vacío** y la petición trae idioma (`X-Lang`, `?lang=` o `Accept-Language`) |

Ejemplo de cuerpo (el valor se acepta en cualquier mayúscula y sin espacios sobrantes, y se guarda en minúsculas):

```json
{ "lang": "en" }
```

### Usuarios que ya existían

Los usuarios y choferes que existían antes de esta fase quedan **sin idioma guardado**. Mientras tanto sus correos y avisos salen en el idioma de su cliente o de la compañía. En cuanto inician sesión (o la sesión se renueva) con una pantalla que dice su idioma, se les llena solos. No hace falta hacer nada.

### El chofer sin usuario

El idioma de un chofer sin cuenta se guarda en la ficha del chofer, pero **todavía no hay pantalla para cambiarlo**: sale vacío y el chofer sin usuario cae al idioma de la compañía. Los avisos al chofer se hacen en la fase F4.

### Cómo comprobar un caso

1. Mire `preferredLang` en `GET /api/v1/me` de esa persona: es lo que el sistema recuerda.
2. Si es `null`, el correo sale en el idioma del cliente o de la compañía: revise «Idioma de los avisos» del cliente y «Idioma por defecto» de la compañía.
3. Si el correo es de los que **pide la propia persona** (restablecer, código), mire el idioma de su pantalla en ese momento: es el que manda.
4. Si es de los que dispara un administrador (invitación, reinicio de verificación), manda el de la persona que lo recibe, no el del administrador.

## 7. Validaciones y mensajes

El único error propio de este módulo es el de guardar un idioma que no existe.

| Campo | Regla | Mensaje exacto | Código HTTP |
|---|---|---|---|
| `lang` | Solo `es` o `en` (se aceptan mayúsculas y espacios alrededor). Vacío, `fr`, `en-US`, etc. se rechazan | `El idioma debe ser «es» (español) o «en» (inglés).` (en inglés: `The language must be "es" (Spanish) or "en" (English).`) | 400 (`code` `validation`, el texto va en `errors.lang`) |
| Sesión | Hace falta una sesión abierta | `No autenticado.` (inglés: `Not authenticated.`) | 401 (`code` `unauthorized`) |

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
Con «Idioma de los avisos» del cliente (lo cambia el propio cliente en el portal, sección 5). Si queda vacío, vale el de la compañía.

**Un usuario que ya existía recibió un aviso en el idioma de la compañía.**
Todavía no ha iniciado sesión desde esta fase, así que no tiene idioma guardado. Se le llena solo la próxima vez que entre.

**Elegí un idioma y no pasó nada en mi cuenta.**
Si no hay red al elegir, el cambio queda pendiente y se manda solo cuando haya red y en el siguiente cambio o inicio de sesión. La pantalla ya cambió, no hay nada que repetir.

**¿Se traducen los correos que ya se mandaron o los avisos ya guardados?**
No: lo guardado se queda en el idioma en que se escribió.
