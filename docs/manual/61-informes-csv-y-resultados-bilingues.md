# 61 — Informes, CSV y resultados guardados: cada uno en el idioma de quien lo lee

<!-- kemi:staff -->

Fase F3 del plan de mensajes bilingües (2026-12-02). Cuatro cosas que el servidor arma o guarda y que hasta ahora salían siempre en español:

1. el **correo del informe programado**;
2. los **CSV** que arma el servidor (Actividad y bandeja de integraciones);
3. el **resultado guardado** de los trabajos programados, de las corridas de integraciones y del informe enviado, y los **motivos de omisión** del Registro de avisos;
4. la **etiqueta del estatus** en lo que una integración de salida manda a otro sistema.

La regla es una sola: **¿quién va a leer esto?**

| Qué | Lo lee | Idioma |
|---|---|---|
| Correo del informe programado | Cada destinatario | El **idioma de la persona** si el correo es el de alguien con usuario en Teikem; si es un correo suelto, el del **dueño del informe** |
| Resultado de «Enviar ahora» y último envío del informe | Quien mira la pantalla | El de la **petición** (el de su pantalla) |
| CSV de Actividad y CSV de la bandeja de integraciones | Quien lo baja | El de la **petición** |
| Resultado de trabajos programados y de integraciones, motivos del Registro de avisos, motivo de la bandeja y del envío de salida | Quien mira la pantalla | El de la **petición** |
| Etiqueta del estatus (`statusLabel`) de una salida de integración | Otro sistema, sin nadie conectado | El de la **compañía** («Idioma por defecto») |
| Encabezados de columna que usted escribió en una plantilla de exportación o en una salida | Un tercero | **Nunca cambian** (son contrato con el otro sistema) |

> **Qué no cambió.** Los **códigos** (`SENT`, `SKIPPED`, `FAILED`, `PENDING`…) y el campo `code` de los errores son iguales en los dos idiomas. Con la pantalla en español todo sale como siempre, salvo lo que se dice en cada sección. **Lo ya guardado no se migra**: sigue en la base en español y se traduce al mostrarlo.

> **Qué no está en esta fase.** Los avisos al chofer, los comentarios del historial de estatus y los resultados de importación se hicieron en la fase F4 ([capítulo 62](62-avisos-al-chofer-historial-e-importaciones-bilingues.md)); con ella, los motivos de la bandeja armados con varias partes ya se traducen por tramos (sección 3). Los nombres sembrados de informes y roles se hicieron en la fase F5 ([capítulo 63](63-nombres-de-sistema-bilingues.md)); los anuncios se hicieron en la fase F6 ([capítulo 64](64-anuncios-bilingues.md)); Kemi y la FAQ en inglés se hicieron en la fase F7 ([capítulo 65](65-kemi-y-faq-en-ingles.md)) y la paridad es/en de las pantallas en la fase F8 ([capítulo 66](66-paridad-de-idiomas-del-frontend.md)).

Cada mensaje de este capítulo está en la [FAQ](faq.md#mensajes-bilingües-f3). Decisiones y pruebas del lote: [mensajes-f3-decisiones.md](../mensajes-f3-decisiones.md). Cómo se resuelve el idioma de una petición: [capítulo 59](59-idioma-de-los-mensajes.md). El idioma guardado de cada persona: [capítulo 60](60-idioma-preferido.md).

## 1. Qué hace y quién puede

No hay **permiso nuevo ni módulo nuevo**: cada funcionalidad usa el de su pantalla. El idioma se aplica solo; no se enciende ni se configura.

| Funcionalidad | Permiso | Módulo | Dónde |
|---|---|---|---|
| Correo del informe programado y «Enviar ahora» | `analytics.manage` | `ANALYTICS` | Análisis → Vistas e informes → bloque **Enviar por correo**; `POST /api/v1/analytics/reports/{id}/deliver` |
| Último envío del informe (`lastDeliveryMessage`) | El que ya pide ver la vista | `ANALYTICS` | El mismo bloque; `GET /api/v1/analytics/reports/{id}` |
| Motivos del Registro de avisos | `notifications.manage` **o** `notifications.view` | `SYSTEM` | Sistema → Reglas de aviso → pestaña **Registro**; `GET /api/v1/notifications/log` |
| Resultado de trabajos programados | `jobs.manage` **y** `jobs.view` | `SYSTEM` | Sistema → Trabajos programados; `GET /api/v1/jobs`, `/jobs/{clave}`, `/jobs/{clave}/runs` |
| CSV de Actividad | `admin.audit` | Sin módulo propio | `GET /api/v1/audit/activity/export.csv` |
| CSV de la bandeja de integraciones | `integrations.inbox` | `INTEGRATIONS` | Sistema → Integraciones / API → pestaña **Bandeja** → **Descargar pendientes (CSV)**; `GET /api/v1/integrations/inbox/export` |
| Motivo de la bandeja, y motivo del último intento de un envío de salida | `integrations.inbox` | `INTEGRATIONS` | Pestañas **Bandeja** y **Salidas**; `GET /api/v1/integrations/inbox`, `/integrations/outputs` |
| Resultado de corridas de una integración | `integrations.view` | `INTEGRATIONS` | Pestaña **Integraciones** y su historial; `GET /api/v1/integrations`, `/{publicId}/runs`; la respuesta de «Ejecutar ahora» (`POST /{publicId}/run`) exige `integrations.manage` |
| Estatus de una salida de integración | `integrations.manage` para la vista previa (`POST /api/v1/integrations/{publicId}/output/preview`); el envío automático corre sin persona | `INTEGRATIONS` | Vista previa de la salida y envío automático; campo **Estatus (nombre)** (`statusLabel`) |

## 2. Cómo se usa

### 2.1 Correo del informe programado

Una vista propia se programa en el constructor de vistas, bloque **Enviar por correo** (detalle de los campos y las validaciones: [capítulo 01, §8.2.1](01-plataforma-y-seguridad.md)). Lo nuevo es **en qué idioma llega**.

Cuando toca (o cuando alguien pulsa **Enviar ahora**) el sistema reparte los destinatarios por idioma:

1. Si el correo es el de una persona con **usuario en Teikem** (se compara sin distinguir mayúsculas; si hay varias cuentas con ese correo se toma la activa, y si hay varias activas, la más antigua), recibe el informe en **su idioma** (capítulo 60). No hace falta que la persona sea de la misma compañía.
2. Si el correo es **suelto** (nadie con ese correo tiene usuario), recibe el informe en el idioma del **dueño del informe**.
3. Se corre el informe **una vez por idioma** (no una por persona) y cada grupo recibe su correo. Todos reciben **el mismo asunto**: `{Compañía} · {Informe} · {fecha}`; el asunto no lleva palabras y no cambia.

Qué sale en el idioma del lector y qué no:

| Cambia | No cambia |
|---|---|
| El período («Últimos 7 días» / «Last 7 days», «Últimos 30 días» / «Last 30 days», «Este mes» / «This month», «Todo el historial» / «All history») | El nombre del informe y el de la compañía (los escribió usted) |
| El «Sí» / «Yes» de los campos sí/no (el «No» es igual) | El formato de importes (dos decimales) y de fechas (hora de la compañía): es el mismo en los dos idiomas |
| El texto «No hay datos en el período.» / «There is no data for the period.» | Los datos que escribió la gente (nombres, códigos, notas) |
| La nota «Se muestran {n} de {total} filas. Vea el resto en Teikem.» / «Showing {n} of {total} rows. See the rest in Teikem.» | |
| Las etiquetas de las columnas y los valores de catálogo, que el sistema ya tiene en los dos idiomas | |

Un mismo correo sale **completo en un solo idioma**: no se mezcla.

**El resultado del envío** (`lastDeliveryMessage`) se guarda en español y se muestra en el idioma de **quien lo mira**. Ejemplo con la pantalla en inglés, después de **Enviar ahora**: **Send now** → «Sent now: Sent to 3 recipient(s) with 12 row(s).» (en la base queda «Manual: Enviado a 3 destinatario(s) con 12 fila(s).»). En «Enviar ahora» la respuesta (`message`) sale en el idioma de quien pulsó el botón, aunque los destinatarios lean en otro.

### 2.2 CSV de Actividad (API)

`GET /api/v1/audit/activity/export.csv` (mismos filtros que la actividad: `kind`, `text`, `from`, `to`; hasta 2000 filas; UTF-8 con BOM). Sale en el idioma de la petición:

| | Español (como siempre) | Inglés |
|---|---|---|
| Encabezados | `Cuando,Tipo,Usuario,Detalle,IP,Correlacion` | `When,Type,User,Detail,IP,Correlation` |
| Nombre del archivo | `actividad-AAAAMMDD-HHmm.csv` | `activity-AAAAMMDD-HHmm.csv` |
| Columna «Tipo» | `Seguridad · Inicio de sesión · Éxito` / `Cambio · Modificación · Compañía` | `Security · Sign-in · Success` / `Change · Update · Company` |

Antes la columna Tipo empezaba con el código `security` o `change`; ahora empieza con la etiqueta («Seguridad»/«Cambio» o «Security»/«Change»). **Si una integración leía ese código, hay que ajustarla.** El detalle (JSON) no se traduce.

El botón **Exportar CSV** de la pestaña **Actividad** (Sistema → Seguridad y auditoría) **no usa este endpoint**: arma su propio archivo en el navegador, con el idioma de la pantalla desde antes de esta fase.

### 2.3 CSV de la bandeja de integraciones

**Descargar pendientes (CSV)** en Sistema → Integraciones / API → **Bandeja** baja los ítems **Pendientes** (hasta 200; con el filtro de integración si lo hay). El servidor arma el archivo y le pone el nombre en el idioma de la pantalla; la web usa ese nombre.

| | Español (como siempre) | Inglés |
|---|---|---|
| Encabezados | `integracion,archivo,fila,referencia,motivo,fecha` | `integration,file,row,reference,reason,date` |
| Nombre del archivo | `bandeja-integraciones.csv` | `integrations-inbox.csv` |
| Columna «motivo» | El motivo guardado | El motivo traducido, si el sistema lo conoce (sección 3) |

La fecha va en UTC (`AAAA-MM-DD HH:mm`). Con el API: mande `Accept-Language: en` (o `X-Lang: en`, o `?lang=en`); el nombre viaja en `Content-Disposition`, que el API deja leer a la web.

### 2.4 Resultados guardados y motivos de omisión

Todos se guardan en español (lo guardado no se migra) y **se traducen al mostrarlos** cuando el sistema conoce el mensaje. Si no lo conoce, sale tal cual; nunca vacío ni con error.

| Dónde se ve | Campos del API | Ejemplo en español → inglés |
|---|---|---|
| Sistema → Trabajos programados (último resultado y **Ver historial**) | `lastMessage`, `lastError`; en el historial `message`, `error` | «Nada que limpiar.» → «Nothing to clean up.»; «3 enviados, 1 sin teléfono, 0 por reintentar.» → «3 sent, 1 without a phone, 0 to retry.» |
| Sistema → Reglas de aviso → **Registro**, columna Detalle | `error` | «El usuario silenció este aviso.» → «The user muted this notice.» |
| Sistema → Integraciones / API → **Integraciones** y su historial | `lastMessage`; en el historial y en cada archivo `message`; la respuesta de «Ejecutar ahora» | «2 archivo(s): 10 envío(s) creado(s), 1 a la bandeja.» → «2 file(s): 10 shipment(s) created, 1 to the inbox.» |
| Pestaña **Bandeja**, columna Motivo | `reason` | «El envío no se pudo procesar.» → «The shipment could not be processed.» |
| Pestaña **Salidas** | `error` | «El servidor respondió 503.» → «The server responded 503.» |
| Bloque **Enviar por correo** de una vista | `lastDeliveryMessage` | «Enviado a 3 destinatario(s) con 12 fila(s).» → «Sent to 3 recipient(s) with 12 row(s).» |

Motivos de omisión del Registro de avisos que esta fase tradujo (el aviso queda «Omitido»; no es un error):

| Español | Inglés |
|---|---|
| El cliente no tiene ruta de venta ni vendedor preferido con usuario activo. | The client has no sales route or preferred seller with an active user. |
| La compañía no tiene encendido «Avisar al cliente» (Ajustes → Avisos de vencimiento). | The company does not have «Notify the client» turned on (Settings → Expiry notices). |
| El cliente tiene apagado el aviso de documentos por vencer. | The client has the expiring documents notice turned off. |
| El cliente no tiene correo principal ni contactos marcados «Recibe avisos por correo». | The client has no main email and no contacts marked «Receives email notices». |
| La orden no tiene un encargado del almacén con usuario activo en la compañía. | The order has no warehouse assignee with an active user in the company. |
| Quien registró la modificación ya no es una persona activa de la compañía. | The person who registered the change is no longer an active member of the company. |
| La modificación se aplicó al registrarla: quien la registró ya lo sabe. | The change was applied when it was registered: the person who registered it already knows. |
| La orden no tiene un vendedor con usuario activo en la compañía. | The order has no seller with an active user in the company. |
| El cliente no tiene correo principal ni contactos marcados con correo. | The client has no main email and no contacts marked with email. |
| Ningún cliente activo de la cadena tiene ruta de venta ni vendedor preferido con usuario activo. | No active client of the chain has a sales route or preferred seller with an active user. |

Los demás motivos del Registro (por ejemplo «El destinatario no tiene correo.» → «The recipient has no email.», o «La orden OV-00012 se canceló antes de enviar el aviso.» → «Sales order OV-00012 was cancelled before the notice was sent.») ya salían traducidos desde la F1.

### 2.5 Estatus de una salida de integración

Una integración de salida arma archivos o llamadas para **otro sistema**, sin nadie conectado. El campo **Estatus (nombre)** (`statusLabel`) sale en el **idioma de la compañía** (Sistema → Ajustes de la compañía → **Idioma por defecto**), nunca en el de quien mira la vista previa: con la compañía en inglés sale «Delivered»; en español, «Entregada». El campo **Estatus** (`status`, el código) no cambia. Antes `statusLabel` salía siempre en español. Aplica a la vista previa, a **Enviar ahora** y al envío automático.

Los **encabezados** que usted escribió en las columnas de la salida no se tocan nunca.

Un envío que ya se armó guarda su contenido tal como se armó: no se vuelve a armar al cambiar el idioma de la compañía.

## 3. Qué se traduce y qué no

| Se traduce | No se traduce |
|---|---|
| El texto fijo del correo del informe (período, «sin datos», sí/no, nota de filas) | El nombre del informe, de la compañía y los datos |
| Los encabezados, el tipo y el nombre de archivo de los dos CSV | El detalle (JSON) del CSV de Actividad |
| Los resultados y motivos que el sistema conoce (plantilla en el diccionario) | **Un motivo que el sistema no conoce**: un texto viejo que el código ya no escribe, o el texto de error de otro programa (por ejemplo «550 mailbox unavailable» de un proveedor de correo). Sale tal cual |
| La etiqueta del estatus de una salida, en el idioma de la compañía | Los encabezados de columna definidos por el usuario |

**Motivos de la bandeja armados con varias partes (límite de la F3, resuelto en la F4).** Un motivo que junta varios mensajes («Hay líneas con errores; revise el detalle del envío. | Fila 3 · pieceNumber: El número de pieza PCS-1 se repite en la fila 1 del archivo.») se traduce **tramo por tramo** (los tramos van separados por « | »), incluido el prefijo «Fila N · campo:» («Row N · campo:»). En la F3 salía entero en español (captura `frontend/img/f3-bandeja-en.png`); con la F4 sale en inglés (captura `frontend/img/f4-bandeja-en.png`). Lo que **sigue sin traducirse** es el tramo cuyo mensaje el sistema no conoce, que sale tal cual, y los nombres de archivo (`pedidos.csv`); el nombre de campo (`pieceNumber`) sale con su etiqueta («Row 3 · Piece no. (label): …» / «Fila 3 · N.º de pieza (label): …»; lo guardado sigue con la llave). El detalle completo está en el [capítulo 62](62-avisos-al-chofer-historial-e-importaciones-bilingues.md), sección 2.5.

**Límite conocido: el nombre del destinatario dentro de un motivo del Registro de avisos.** El nombre que va entre « » (por ejemplo, en `«Vendedor de la orden» has no email.` el nombre es «Vendedor de la orden») sale en el idioma de la **compañía**, no en el de la petición: el resto de la frase sí sigue a la pantalla.

**Lo ya guardado** no se cambia: un resultado viejo se traduce al mostrarlo si su texto coincide con un mensaje conocido; si no, sale como está.

## 4. Validaciones y mensajes

Esta fase **no agrega validaciones nuevas**: no hay campos nuevos ni errores nuevos. Los únicos errores que tocan estas funciones son los de **Enviar ahora** y los de plataforma. Con la pantalla en inglés cada mensaje sale en inglés; `code` no cambia.

### Enviar ahora (`POST /api/v1/analytics/reports/{id}/deliver`)

| Campo / caso | Regla | Mensaje en español | Inglés | HTTP |
|---|---|---|---|---|
| Vista (`id`) | Debe existir y estar activa | Vista '{id}' no encontrado. | View '{id}' not found. | 404 |
| Vista | No puede ser de sistema | Los informes de sistema no se programan; guarde una copia propia. | System reports cannot be scheduled; save your own copy. | 400 (`errors.report`) |
| Quien llama | Debe ser el dueño o tener la vista compartida con permiso de edición | No tiene permiso para enviar este informe. | You do not have permission to send this report. | 403 |
| Vista | Debe tener dueño | El informe no tiene dueño para correrlo. | The report has no owner to run it. | 400 (`errors.report`) |
| `deliveryEmails` | Debe haber destinatarios (y programación) | El informe no tiene programación ni correos destinatarios. | The report has no schedule or recipient emails. | 400 (`errors.deliveryEmails`) |

### Resultado de un envío (no son errores: el API responde 200)

El resultado trae `status` (`SENT`, `SKIPPED` o `FAILED`) y `message`. En el trabajo programado se guarda en el informe; en «Enviar ahora» también se devuelve.

| `status` | Cuándo | Mensaje en español | Inglés |
|---|---|---|---|
| `SENT` | Salió a todos | Enviado a {n} destinatario(s) con {filas} fila(s). | Sent to {n} recipient(s) with {rows} row(s). |
| `SKIPPED` | La plataforma no tiene correo configurado | El envío de correo no está configurado. | Email sending is not configured. |
| `SKIPPED` | El dueño ya no está activo | El dueño del informe ya no está activo. | The report owner is no longer active. |
| `FAILED` | No se pudo correr el informe (por ejemplo, el dueño perdió el permiso de leer la fuente); **no sale ningún correo** | No se pudo correr el informe: {motivo} | The report could not be run: {reason} |
| `FAILED` | A alguien no se le pudo mandar | No se pudo enviar a: {correos} | Could not send to: {emails} |

Con **Enviar ahora** el resultado guardado en el informe lleva el prefijo «Manual: » (en inglés se muestra «Sent now: »). En el bloque de la vista, con la pantalla en inglés, un envío omitido o fallido se lee «Not sent: {motivo}» o «Could not send: {motivo}», y el {motivo} sale en inglés.

### De plataforma (CSV y pantallas de resultados)

| Cuándo | Mensaje en español | Inglés | HTTP |
|---|---|---|---|
| Sin sesión | No autenticado. | Not authenticated. | 401 |
| Sin el permiso de la sección 1 | No tiene permiso para esta acción. | You do not have permission for this action. | 403 |
| El módulo no está encendido | El módulo '{módulo}' no está habilitado para esta compañía. | The '{módulo}' module is not enabled for this company. | 403 |

## 5. Estatus y transiciones

Esta fase **no tiene estatus ni transiciones**: no cambia el estado de ningún documento. Lo único parecido es el **estatus del último envío** de un informe (`SENT`, `SKIPPED`, `FAILED`), que se **sobrescribe** en cada envío; no es un flujo con reglas de paso. Lo escribe el trabajo `REPORT_DELIVERY` (cada 5 minutos) o **Enviar ahora**. No bloquea ninguna acción: un informe `FAILED` o `SKIPPED` se vuelve a intentar en su siguiente ocurrencia, y se puede volver a pulsar **Enviar ahora** cuando se quiera.

## 6. Preguntas frecuentes

**Un destinatario recibió el informe en inglés y otro en español.**
Es lo esperado: cada correo sale en el idioma de su destinatario (sección 2.1). Si el correo es suelto, sale en el idioma del dueño del informe.

**Quiero que una persona reciba el informe en otro idioma.**
El idioma de una persona lo cambia ella con el selector de idioma de su pantalla (capítulo 60). No hay forma de elegirlo por informe.

**El asunto del informe no cambió de idioma.**
Es lo esperado: es `{Compañía} · {Informe} · {fecha}` y no lleva palabras del sistema.

**Los importes y las fechas del correo en inglés usan el mismo formato que en español.**
Es lo esperado: solo cambia el texto; el formato de importes y fechas es el mismo en los dos idiomas.

**El resultado del envío salió en español en la pantalla en inglés.**
Si es un texto que el sistema no conoce (viejo, recortado a 400 caracteres o de otro programa), sale tal cual. Anote el mensaje completo y repórtelo a soporte: si es del sistema, se agrega al diccionario.

**El motivo de la bandeja sigue en español con la pantalla en inglés.**
Desde la F4 los motivos de varias partes se traducen por tramos (sección 3). Si todavía sale algo en español, es un tramo que el sistema no conoce (un texto viejo o de otro programa): sale tal cual. Anote el motivo completo y repórtelo a soporte.

**El CSV de Actividad ya no trae `change` o `security` en la columna Tipo.**
Ahora trae la etiqueta en el idioma de la petición. Ajuste la lectura de la integración, o pida el CSV con la cabecera `Accept-Language: es` si necesita las etiquetas en español.

**La etiqueta del estatus de mi salida cambió de «Entregada» a «Delivered».**
Es lo esperado si el idioma de la compañía es inglés: `statusLabel` sigue al **Idioma por defecto** de la compañía. El código (`status`) no cambia; si el otro sistema decide por el código, no le afecta.

**Cambié el idioma de la compañía y los envíos ya armados no cambiaron.**
Es lo esperado: un envío guarda su contenido al armarse. Los siguientes salen con el idioma nuevo.

## 7. Para soporte

Cómo comprobar un caso:

1. **Informe:** en una base de pruebas, ponga el idioma de una persona en inglés (capítulo 60) y use su correo como destinatario, junto con otro correo de una persona en español. **Enviar ahora** manda un correo a cada grupo. No pruebe contra un correo real ajeno.
2. **CSV:** repita la descarga con `Accept-Language: es` y con `Accept-Language: en`; cambian los encabezados y el nombre del archivo.
3. **Resultado guardado:** repita el `GET` con los dos idiomas; en la base el texto no cambia.

Qué se guarda y qué se muestra:

| Dato | En la base | En la respuesta |
|---|---|---|
| `ReportDefinition.LastDeliveryMessage` | Español («Manual: …» si fue manual) | Idioma de la petición |
| `ScheduledJob.LastMessage` / `LastError` y las corridas | Español | Idioma de la petición |
| Resultado de corridas de integraciones y motivos de la bandeja | Español | Idioma de la petición |
| `NotificationLog.Error` | Español | Idioma de la petición |
| `IntegrationOutput.Content` | Se arma con el idioma de la compañía de ese momento | Tal cual |

## 8. Para desarrolladores

- **CSV del servidor:** `LocalizedCsv` (`src/Teikem.Infrastructure/Localization/LocalizedCsv.cs`): `HeaderLine`, `FileName`, `Escape`, `Utf8WithBom`; una columna con encabezado fijo es un `CsvColumn(es, en)`. El idioma es `TenantContext.Lang`. No se usa para `ExportColumn.Header` ni `OutputColumn.Header`.
- **Resultado guardado:** `StoredResultText.Show(localizer, texto, idioma)`; lo que se guarda sigue en español. Un resultado nuevo necesita su llave en `Localization/en/*.json` (`informes-y-avisos.json`, `integraciones-y-jobs.json`).
- **Resultado de un envío de informe:** `ReportDeliveryMessages` (texto en español) y `ReportDeliveryDisplay.Localize` (traduce al mostrarlo, con «Manual: » y «No se pudo correr el informe: » por partes).
- **Informe por idioma:** `ReportDeliveryService.LanguageGroupsAsync` agrupa los destinatarios con `ILanguageResolver.ForUserAsync` y corre el informe con `TenantContext.Lang` de cada grupo.
- **Salida:** `OutputBuilder.BuildAsync(integration, …)` usa `ILanguageResolver.ForTenantAsync(integration.TenantId)`.
- **Prueba de cobertura:** `MessageCoverageTests` exige la versión en inglés de todo mensaje de excepción y de los motivos de omisión de avisos, incluidos los de `NotificationContextResolution.Empty`.
