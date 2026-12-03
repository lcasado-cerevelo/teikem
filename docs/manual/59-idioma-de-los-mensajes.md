# 59 — Idioma de los mensajes del servidor: los errores salen en el idioma de la pantalla

<!-- kemi:staff -->

Fase F1 del plan de mensajes bilingües (2026-12-02). Todo error que el servidor le muestra a una persona (el rojo de un formulario, el aviso de «no tiene permiso», un «no encontrado») sale ahora **en el idioma en que está viendo la aplicación**: español por omisión, inglés si usted puso la interfaz en inglés con el selector de idioma. No se mezclan idiomas en una misma frase.

> **Qué no cambió.** El campo `code` de cada error (`validation`, `not_found`, `forbidden`…) es el mismo en los dos idiomas: es el contrato con la web y con las integraciones. Lo que cambia es el texto (`title` y los mensajes de cada campo en `errors`).

> **Qué no está en esta fase.** Esto es solo para los **errores del servidor**. Los correos de autenticación, el resumen al cliente y los avisos en el idioma de quien los lee se hicieron en la fase F2 (ver el [capítulo 60](60-idioma-preferido.md)). Los informes programados, los CSV, los resultados de trabajos y los motivos de omisión de avisos se hicieron en la fase F3 (ver el [capítulo 61](61-informes-csv-y-resultados-bilingues.md)). Los avisos al chofer, los comentarios del historial de estatus y los resultados de importación se hicieron en la fase F4 (ver el [capítulo 62](62-avisos-al-chofer-historial-e-importaciones-bilingues.md)). Los nombres sembrados de informes, indicadores, gráficos y roles, y la plantilla «Formato estándar», se hicieron en la fase F5 (ver el [capítulo 63](63-nombres-de-sistema-bilingues.md)). Los anuncios con versión en español e inglés se hicieron en la fase F6 (ver el [capítulo 64](64-anuncios-bilingues.md)). Lo que ya se guardó en español **sigue como estaba** (se traduce al mostrarlo cuando el sistema lo conoce); Kemi y la FAQ en inglés se hicieron en la fase F7 (ver el [capítulo 65](65-kemi-y-faq-en-ingles.md)) y la paridad es/en de las pantallas en la fase F8 (ver el [capítulo 66](66-paridad-de-idiomas-del-frontend.md)). Con la F8 el plan de mensajes bilingües queda completo. Ver la sección 6.

Cada mensaje de error está en la [FAQ](faq.md#mensajes-bilingües-f1). Decisiones y pruebas del lote: [mensajes-f1-decisiones.md](../mensajes-f1-decisiones.md).

## 1. Qué hace y quién puede

- **Qué hace:** traduce al idioma de la pantalla el texto de los errores que devuelve el API (400, 401, 403, 404, 409, 413, 422, 429 y 500). Es automático: no se enciende ni se configura.
- **Quién puede / permiso:** nadie necesita un permiso; aplica a todas las personas y a todas las llaves de API. No hay permiso nuevo ni módulo nuevo: funciona igual en todos los módulos.
- **Dónde se ve:** en cualquier pantalla donde falle una acción. El idioma es el que eligió con el selector de idioma de la cabecera (se recuerda en ese navegador).

## 2. Cómo se usa

### Personas (pantalla)

1. Elija el idioma con el selector de la cabecera: **Español** o **English**.
2. Haga lo que haría normalmente. Si el servidor rechaza la acción, el mensaje sale en ese idioma.

Ejemplo, con la interfaz en inglés: al abrir un cliente que no existe, el mensaje dice **Client 'C-1' not found.**; con la interfaz en español, **Cliente 'C-1' no encontrado.**

### Integraciones y soporte (API)

El idioma lo pide cada petición (lo que la persona guardó en su cuenta, capítulo 60, no cambia el idioma de los errores: manda el de la petición). El servidor lo resuelve en este orden:

| Prioridad | Dónde | Ejemplo |
|---|---|---|
| 1 | Cabecera `X-Lang` | `X-Lang: en` |
| 2 | Parámetro de la dirección `lang` | `/api/v1/clients?lang=en` |
| 3 | Cabecera `Accept-Language` (solo la **primera** etiqueta; se ignora `q`) | `Accept-Language: en-US,en;q=0.9` |

Si el valor **empieza con `en`** (en cualquier mayúscula o minúscula), el idioma es inglés. **Cualquier otro valor, o ninguno, es español.** La web ya manda `Accept-Language` en cada petición con el idioma de la interfaz; una integración que no mande nada recibe español, como siempre.

Cuerpo de un error de negocio, en inglés (el mismo error en español cambia solo `title`):

```json
{
  "type": "https://teikem.app/errors/not_found",
  "title": "Client 'C-1' not found.",
  "status": 404,
  "code": "not_found",
  "correlationId": "5b0c0a52-0e1d-4c52-8f0e-5f9e8f3f6a11"
}
```

Con errores por campo, cada mensaje de `errors` también se traduce; los nombres de los campos no:

```json
{
  "type": "https://teikem.app/errors/validation",
  "title": "Invalid data.",
  "status": 400,
  "code": "validation",
  "errors": { "<campo>": [ "The dispatch zone is inactive." ] },
  "correlationId": "5b0c0a52-0e1d-4c52-8f0e-5f9e8f3f6a11"
}
```

## 3. Qué se traduce y qué no

| Se traduce | No se traduce |
|---|---|
| El texto de los errores del servidor (`title` y los mensajes de `errors`) | El campo `code`, el `type` y el `status` |
| El nombre de la entidad en un «no encontrado» (Cliente → Client) | **Lo que usted escribió**: nombres, códigos, SKU, números de documento, notas. Si el mensaje dice «El cliente 'Ana' no existe», en inglés sale «Client 'Ana' does not exist.»: `Ana` pasa igual |
| Los errores de permiso, de módulo apagado y de sesión | Un nombre de estatus, catálogo o campo que el sistema pone dentro de la frase: sale como el sistema lo tenga |
| Los errores de validación automática (campo obligatorio, JSON mal formado) | Textos que vienen de un sistema externo (por ejemplo, un mensaje de QuickBooks): salen como llegan |
| Una respuesta idempotente repetida (sección 5) | **Lo ya guardado**: historial, bitácoras, resultados de importaciones y avisos que se guardaron antes siguen en el idioma en que se escribieron |

Si un mensaje todavía no tiene su versión en inglés, el servidor devuelve **el español** (nunca un error ni un texto vacío). Una prueba automática impide que un mensaje nuevo salga sin su versión en inglés (sección 7).

## 4. Si ve un mensaje en español con la interfaz en inglés

1. **Anote el mensaje completo** (cópielo tal cual) y la pantalla o la acción donde salió.
2. Compruebe que la interfaz realmente está en inglés (el selector de la cabecera) y recargue la página una vez.
3. **Repórtelo a soporte.** Es un texto que falta en el diccionario: se agrega y desde entonces sale en inglés. No hay nada que arreglar en su cuenta.
4. Si el mensaje trae el nombre de algo que usted escribió, es normal que ese nombre quede como lo escribió (sección 3).

Casos conocidos que **salen en español** aunque la pantalla esté en inglés:
- Los «no encontrado» de contactos, archivos adjuntos y campos personalizados dicen ahora el nombre de la entidad («Cliente '12' no encontrado.»; un tipo sin nombre propio se llama «Registro»), no su código técnico, y se traducen.
- Un 404 de una **ruta que no existe** y un 405 no traen cuerpo: no hay texto que traducir.

## 5. Para soporte

### Qué cambia y qué no en la respuesta

| Campo | ¿Cambia con el idioma? |
|---|---|
| `title` | **Sí** |
| `errors` (mensajes por campo) | **Sí** los mensajes; las claves (nombres de campo) no |
| `code` | **Nunca.** Las integraciones deben decidir por `code`, no por el texto |
| `type`, `status`, `correlationId` | No |

Nunca decida una lógica de integración por el texto del `title`: ahora depende del idioma de la petición.

### Qué respuestas ahora traen cuerpo o cambian de formato

- **401 y 403 de autorización** (`[Authorize]`, permisos): antes salían **sin cuerpo**; ahora traen el error de siempre, «No autenticado.» (`unauthorized`) o «No tiene permiso para esta acción.» (`forbidden`), traducido.
- **400 automático de validación** (campo obligatorio, número que no es número, JSON ilegible): antes salía con el formato de .NET; ahora usa el formato del API: `title` «Datos inválidos.», `code` `validation` y `errors` por campo. Los textos son los de la tabla de la sección 7.
- **404 y 405 de rutas que no existen:** siguen **sin cuerpo**.

### Respuestas idempotentes repetidas

Una petición con `Idempotency-Key` que el servidor rechaza por negocio se **guarda en español** y se **envía** en el idioma de esa petición. Si el mismo cliente la repite con la misma clave y el mismo cuerpo, la respuesta guardada se **traduce con el idioma de la petición que repite**: un reintento en inglés recibe el rechazo en inglés aunque el primero haya sido en español, y al revés. Solo se traducen las respuestas de error; una respuesta de éxito guardada se repite tal cual.

### Cómo comprobar un caso

1. Repita la petición con `Accept-Language: es` y con `Accept-Language: en` (o con `X-Lang`).
2. Compare `code`: debe ser igual. El `title` debe cambiar.
3. Si en inglés el `title` sigue en español, es un texto sin traducir (sección 4): anote el mensaje exacto y el `correlationId` y repórtelo.

## 6. Qué no cubre esta fase

| Qué | Fase del plan |
|---|---|
| Correos de autenticación, resumen al cliente, idioma guardado por usuario, chofer y portal | F2 (**hecha**: ver el [capítulo 60](60-idioma-preferido.md)) |
| Informes programados, CSV, motivos de omisión de avisos, resultados de jobs | F3 (**hecha**: ver el [capítulo 61](61-informes-csv-y-resultados-bilingues.md)) |
| Avisos al chofer, comentarios del historial de estatus y resultados de importación | F4 (**hecha**: ver el [capítulo 62](62-avisos-al-chofer-historial-e-importaciones-bilingues.md)) |
| Nombres sembrados de informes, indicadores, gráficos y roles, y la plantilla «Formato estándar» | F5 (**hecha**: ver el [capítulo 63](63-nombres-de-sistema-bilingues.md)) |
| Anuncios en español e inglés | F6 (**hecha**: ver el [capítulo 64](64-anuncios-bilingues.md)) |
| Kemi y la FAQ en inglés | F7 (**hecha**: ver el [capítulo 65](65-kemi-y-faq-en-ingles.md)) |
| Revisión de paridad español/inglés de las pantallas | F8 (**hecha**: ver el [capítulo 66](66-paridad-de-idiomas-del-frontend.md)) |

## 7. Validaciones y mensajes

Los errores de **cada módulo** se documentan en el capítulo de ese módulo y en la FAQ (con su mensaje exacto y código HTTP); el inglés de cada uno está en el diccionario. Aquí van los mensajes que **pertenecen a la plataforma** y que esta fase hizo bilingües.

### Errores automáticos de validación de la petición

Todos responden **400**, `code` `validation`, `title` «Datos inválidos.» (inglés: «Invalid data.»); el texto va dentro de `errors` bajo el campo.

| Qué falla | Mensaje en español | Inglés |
|---|---|---|
| El campo es obligatorio y falta | El campo {campo} es obligatorio. | The {campo} field is required. |
| Falta una propiedad obligatoria del cuerpo | Falta un valor para la propiedad '{propiedad}'. | A value for the '{propiedad}' property was not provided. |
| El valor de un campo del JSON no es del tipo esperado | El valor del campo '{campo}' no tiene el formato esperado. | The value of the '{campo}' field does not have the expected format. |
| El cuerpo no es un JSON válido | El cuerpo de la petición no es un JSON válido. | The request body is not valid JSON. |
| No se mandó cuerpo | Falta el cuerpo de la petición. | A non-empty request body is required. |
| Se esperaba un número | El campo {campo} debe ser un número. / El campo debe ser un número. | The field {campo} must be a number. / The field must be a number. |
| Un valor no es válido | El valor '{valor}' no es válido. / El valor '{valor}' no es válido para {campo}. | The value '{valor}' is invalid. / The value '{valor}' is not valid for {campo}. |
| Un valor del enlace no es válido | El valor proporcionado no es válido para {campo}. / El valor proporcionado no es válido. / Se requiere un valor. | The supplied value is invalid for {campo}. / The supplied value is invalid. / A value is required. |

### Mensajes de la plataforma (no son de un módulo)

| Cuándo | Mensaje en español | Inglés | HTTP | `code` |
|---|---|---|---|---|
| Sin sesión o sesión vencida | No autenticado. | Not authenticated. | 401 | `unauthorized` |
| La persona no tiene el permiso de la acción | No tiene permiso para esta acción. | You do not have permission for this action. | 403 | `forbidden` |
| El módulo no está encendido para la compañía | El módulo '{módulo}' no está habilitado para esta compañía. | The '{módulo}' module is not enabled for this company. | 403 | `module_disabled` |
| Acción sensible sin verificación reciente | Esta acción requiere reautenticación reciente (AAL2). | This action requires recent re-authentication (AAL2). | 403 | `aal2_required` |
| La compañía fue desactivada por la plataforma | La compañía está inactiva. | The company is inactive. | 403 | `forbidden` |
| Un usuario del portal llama una ruta del personal | Esta ruta no está disponible para usuarios del portal. | This route is not available to portal users. | 403 | `portal_scope` |
| Una persona del personal llama una ruta solo del portal | Esta ruta es solo para usuarios del portal. | This route is only for portal users. | 403 | `portal_scope` |
| Falta aceptar la política de privacidad y los términos | Debe aceptar la política de privacidad y los términos de uso para continuar. | You must accept the privacy policy and the terms of use to continue. | 403 | `legal_acceptance_required` |
| Llave de API con credenciales inválidas | Credenciales inválidas. | Invalid credentials. | 401 | `unauthorized` |
| Llave de API que supera su límite | Superó el límite de uso de la llave; vuelva a intentar en {n} s. | The key exceeded its usage limit; try again in {n} s. | 429 | `rate_limited` |
| Llave de API en una ruta fuera de la API de integraciones | Esta llave de API no puede usar esta ruta: no forma parte de la API de integraciones. | This API key cannot use this route: it is not part of the integrations API. | 403 | `api_scope` |
| Llave de API sin el alcance de la ruta | Esta llave de API no tiene el alcance «{alcance}» que pide esta ruta. | This API key does not have the «{alcance}» scope that this route requires. | 403 | `api_scope` |
| Demasiados intentos en una ruta anónima con límite (inicio de sesión, restablecer contraseña, registro de aparato, seguimiento público) | Demasiados intentos; espere un minuto e intente de nuevo. | Too many attempts; wait a minute and try again. | 429 | `rate_limited` |
| Archivo o cuerpo demasiado grande | El archivo supera el tamaño máximo permitido. | The file exceeds the maximum allowed size. | 413 | `payload_too_large` |
| Dos personas guardan lo mismo a la vez (ruta) | Otra persona está modificando esta ruta al mismo tiempo; vuelva a intentarlo. | Someone else is changing this route at the same time; please try again. | 409 | `concurrent_edit` |
| Dos personas guardan lo mismo a la vez (otros datos) | Otra persona está modificando estos datos al mismo tiempo; vuelva a intentarlo. | Someone else is changing this data at the same time; please try again. | 409 | `concurrent_edit` |
| Falla inesperada del servidor | Error interno. | Internal error. | 500 | `internal` |
| «No encontrado» (cualquier entidad) | {Entidad} no encontrado. / {Entidad} '{clave}' no encontrado. (en femenino: «encontrada») | {Entity} not found. / {Entity} '{key}' not found. | 404 | `not_found` |
| Clave de idempotencia mal formada | La clave de idempotencia no es válida. | The idempotency key is not valid. | 400 | `validation` |
| La clave ya se usó con otro cuerpo | La clave de idempotencia ya se usó con otro contenido. | The idempotency key was already used with different content. | 409 | `conflict` |
| La operación con esa clave sigue en curso | La operación con esta clave todavía se está procesando. | The operation with this key is still being processed. | 409 | `conflict` |
| Los permisos cambiaron y la repetición ya no aplica | La operación con esta clave ya no puede repetirse con los permisos actuales. | The operation with this key can no longer be repeated with the current permissions. | 409 | `conflict` |

El texto exacto de cada uno está en el código (`ExceptionHandlingMiddleware`, `ProblemAuthorizationResultHandler`, `ModelStateMessages`, `IdempotencyRules`, `PortalScopeRules`, `LegalRules`, `ApiAccessRules`, `DeviceRateLimits`, `DeadlockRules`, `TenantStatusGuard`).

## 8. Estatus y transiciones

Este módulo **no tiene estatus ni transiciones**: no guarda nada ni cambia el estado de ningún documento. Solo cambia el texto con que se responde un error.

## 9. Preguntas frecuentes

**Puse la interfaz en inglés y un mensaje salió en español.**
Es un texto que falta en el diccionario o un caso conocido (sección 4). Anote el mensaje exacto y repórtelo.

**¿El mensaje cambia si cambio el idioma después del error?**
No: el mensaje que ya está en pantalla queda como salió. El siguiente error sale en el idioma nuevo.

**Mi integración compara el texto del error y dejó de coincidir.**
Compare por `code` (no cambia nunca), no por `title`. Si la integración manda `Accept-Language: en` o `X-Lang: en`, el texto sale en inglés; sin esas cabeceras sale en español, como siempre.

**Mi integración recibía un 401 o 403 vacío y ahora trae cuerpo.**
Es a propósito (sección 5). El estatus y la cabecera `WWW-Authenticate` son los mismos.

**¿Por qué «Client 'Ana' does not exist» y no «Cliente»?**
Lo que está entre comillas lo escribió usted (o viene de sus datos) y no se traduce. La frase sí.

**La respuesta repetida con la misma `Idempotency-Key` salió en otro idioma que la primera.**
Es lo esperado: una respuesta repetida sigue el idioma de la petición que la repite.

## 10. Para desarrolladores

**Agregar un mensaje nuevo = agregar su llave en español exacto en `src/Teikem.Infrastructure/Localization/en/<modulo>.json`.** La prueba `MessageCoverageTests` lo exige: si lanza una excepción de dominio con un texto sin versión en inglés, falla e imprime el archivo y la línea.

1. Escriba la excepción como siempre: `throw new ValidationException($"El SKU '{sku}' ya existe.")`. No hace falta tocar nada más en el sitio de la llamada.
2. Agregue al archivo del módulo la **llave en español con marcadores posicionales** y su versión en inglés, con los **mismos marcadores**:

```json
"El SKU '{0}' ya existe.": "SKU '{0}' already exists."
```

3. Reglas de la llave: el español **exacto** del código; cada valor interpolado es `{0}`, `{1}`… en orden de aparición; sin formato ni alineación (`{x:N2}` queda `{0}`); las llaves literales van dobladas (`{{` y `}}`) solo cuando el texto lleva valores; una llave que empieza con `$` es un comentario; un valor vacío cuenta como pendiente.
4. El archivo es el del módulo (`wms-a`, `wms-b`, `sales`, `orders-clients`, `billing-purchasing`, `fleet-trips`, `integrations-notifications`, `system-analytics`, `auth-portal`); lo del API mismo va en `_semilla.json`. Hay varios archivos para traducir en paralelo sin chocar.
5. Use los nombres que la interfaz en inglés ya usa (`web-app/src/kernel/i18n/en.json`).
6. Corra `dotnet test tests/Teikem.Tests --filter "FullyQualifiedName~MessageCoverage"`. Tres cosas se vigilan: que todo mensaje tenga su versión, que no haya llaves repetidas con distinta traducción ni plantillas que se pisen, y que los marcadores sean los mismos en español y en inglés.

Cosas a cuidar:
- Un mensaje armado con `$"…"` directo se traduce por la plantilla que la excepción captura; uno armado con `string.Format(constante, …)` o con un ayudante `Rules.Xxx(...)` se traduce por coincidencia con la plantilla (la más específica gana). **No** concatene fragmentos con `+` si puede evitarlo: cada fragmento quedaría como un hueco.
- En `NotFoundException(what, key)`, `what` debe ser **el nombre de la entidad en español** («Cliente»), con su traducción en el diccionario; **no** un código de `EntityType` (`CLIENT`). Si la entidad no tiene traducción, todo el mensaje sale en español.
- Los valores que entran en la frase no se traducen: no ponga ahí texto del sistema que deba verse en inglés.
- Un mensaje que viene de otra excepción (`ex.Message`) o de un sistema externo no se cosecha; póngale su texto propio.
- Un texto que **no** es un error (aviso, correo, CSV) no pasa por este traductor.
