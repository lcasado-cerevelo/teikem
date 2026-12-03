# Mensajes bilingües, Fase F3 — Informes, CSV, resultados guardados y motivos de omisión en el idioma de quien los lee: qué se construyó y decisiones a revisar

Fecha: 2026-12-02. Alcance: análisis (informe programado por correo), seguridad (CSV de actividad), integraciones (CSV de la bandeja, resultados de corridas, envíos de salida, etiqueta de estatus), trabajos programados y Registro de avisos. Sin permisos, estatus ni módulos nuevos, sin endpoints nuevos y **sin SQL** (`Diseño/logistica-db-update.sql` y los scripts congelados no se tocaron). Fuente funcional: `docs/plan-mensajes-bilingues.md`, secciones 6.2 (puntos 2, 4, 5 y 6), 6.4 (regla «¿quién va a leer esto?») y 6.5 (lo ya guardado no se migra). Las fases F4 a F8 no se tocaron. La F1 y la F2/F2b están en `docs/mensajes-f1-decisiones.md` y `docs/mensajes-f2-decisiones.md`.

> Este documento lo escribió el agente de la pieza de documentación. **Leyó el diff** (servicios, controladores, la web, las pruebas, el recorrido `web-app/e2e/f3-mensajes.spec.ts` y los dos diccionarios nuevos) y **corrió** solo lo que dice la sección «Cómo se prueba». Miró (con Read) cinco capturas `f3-*`. Lo que no aparece en esa sección **no se probó**. El trabajo está **en el árbol de trabajo, sin commit** (encima de `4201872`).

> **Qué cambia para quien lo ponga en producción.**
> 1. **No hay `db-update` nuevo** en esta fase.
> 2. **El CSV de Actividad cambia en español también:** la columna «Tipo» antes empezaba con el código `change`/`security` y ahora con la etiqueta («Cambio»/«Seguridad»). Los encabezados en español no cambian (`Cuando,Tipo,Usuario,Detalle,IP,Correlacion`). Una integración que leyera ese código hay que ajustarla (decisión 8).
> 3. **Los informes programados** salen en el idioma de cada destinatario (antes todos en español). Un destinatario con usuario en inglés recibe el correo en inglés (decisión 2).
> 4. **`statusLabel`** de una integración de salida sale en el idioma de la compañía (antes siempre en español). Una compañía en inglés manda «Delivered» donde antes mandaba «Entregada» (decisión 12).
> 5. El API ahora expone la cabecera `Content-Disposition` por CORS (la web lee el nombre del archivo).

## Mapa de lo construido

| Capa | Tablas | Código principal | Endpoints |
|---|---|---|---|
| Ayuda de CSV | — | `LocalizedCsv` (`HeaderLine`, `FileName`, `Escape`, `Utf8WithBom`, `Pick`), `CsvColumn(Es, En)` y `CsvDownload(FileName, Content)` en `Infrastructure/Localization/LocalizedCsv.cs` | — |
| CSV de Actividad | — | `AuditQueryService.ActivityCsvColumns`, `ActivityKindLabel`; `ExportActivityCsvAsync` devuelve un `CsvDownload`; `AuditController.Export` | `GET /api/v1/audit/activity/export.csv` (`admin.audit`) |
| CSV de la bandeja | — | `IntegrationInboxService.PendingCsvColumns`; `ExportPendingAsync` devuelve un `CsvDownload` con el motivo traducido; `IntegrationsController.InboxExport`; web: `fileNameFromDisposition` y `downloadInboxCsv` en `integrationsApi.ts`; `Program.cs` expone `Content-Disposition` por CORS | `GET /api/v1/integrations/inbox/export` (`integrations.inbox`) |
| Informe programado | — | `ReportEmailBuilder` (período, «sin datos», sí/no y nota de filas por idioma), `ReportDeliveryService` (`LanguageGroupsAsync`: destinatarios agrupados por idioma; el informe se corre una vez por idioma con `TenantContext.Lang` de cada grupo), `ReportDeliveryMessages`, `ReportDeliveryDisplay.Localize`; `AnalyticsService` traduce `LastDeliveryMessage` al mostrarlo | `POST /api/v1/analytics/reports/{id}/deliver` y el trabajo `REPORT_DELIVERY` (`analytics.manage`, módulo `ANALYTICS`); `GET /api/v1/analytics/reports/{id}` |
| Resultados guardados | — | `StoredResultText.Show` (traduce al mostrar; sin plantilla, tal cual); lo usan `ScheduledJobService` (`lastMessage`, `lastError`, historial), `IntegrationService` (`lastMessage`, historial, archivos), `IntegrationInboxService` (`reason`), `IntegrationOutputService.ToDto` (`error`) y `NotificationRuleService.ListLogAsync` (`error` del Registro de avisos) | `GET /api/v1/jobs`, `/jobs/{clave}`, `/jobs/{clave}/runs`; `GET /api/v1/integrations`, `/{publicId}/runs`, `POST /{publicId}/run`; `GET /api/v1/integrations/inbox`, `/integrations/outputs`; `GET /api/v1/notifications/log` |
| Salida de integración | — | `OutputBuilder` recibe `ILanguageResolver`; `BuildAsync(integration, …)` y `LangOfAsync` usan `ForTenantAsync(integration.TenantId)`; `IntegrationOutputService` los llama en la vista previa y en el armado | `POST /api/v1/integrations/{publicId}/output/preview` y el envío (`integrations.manage`) |
| Traducciones | — | `Localization/en/informes-y-avisos.json` (15 llaves: resultado del informe y motivos de omisión) y `Localization/en/integraciones-y-jobs.json` (55 llaves: trabajos, corridas, envíos y bandeja); `MessageHarvester` cosecha además `NotificationContextResolution.Empty` | — |
| Pruebas | — | `CsvAndJobResultLanguageTests`, `ReportAndNoticeLanguageTests` (nuevas); `ReportDeliveryTests` (ajustada: registra `ILanguageResolver`); `MessageHarvester` (ampliado); `fileNameFromDisposition.test.ts` (nueva); recorrido `web-app/e2e/f3-mensajes.spec.ts` | — |
| Manual | — | Capítulo 61 (español e inglés), sección «Mensajes bilingües (F3)» de la FAQ (español e inglés), índices; capítulos 59 y 60 corregidos (F3 ya no es «pendiente»); capítulo 39 corregido (la web ya usa el nombre del archivo del servidor); notas de F3 en los capítulos 01, 13 y 39; capturas `f3-*` en `docs/manual/frontend/img/`; `helpIndex.json` regenerado | — |

`TenantId` sigue saliendo de la sesión. Los datos guardados **no se tocaron**: el resultado de un trabajo, de una corrida o de un informe sigue en la base en español y se traduce al mostrarlo.

Reglas que se aplicaron:
- **¿Quién va a leer esto?** Lo lee quien hace la petición (CSV que baja, resultado que ve): el idioma de su pantalla. Lo lee otra persona o nadie conectado (correo del informe, salida de integración): el del destinatario y, si no hay, el del dueño o el de la compañía.
- **Los encabezados que define el usuario no se tocan** (`ExportColumn.Header`, `OutputColumn.Header`): son contrato con terceros.
- **Sin traducción = el texto tal cual** (nunca vacío ni error).

## Cómo se prueba

Lo que **de verdad se corrió** al cerrar esta pieza (2026-12-02), con SQL Server real en `localhost:1433` y sin correo:

| Qué | Resultado |
|---|---|
| `dotnet test tests/Teikem.Tests --filter "FullyQualifiedName~CsvAndJobResultLanguageTests\|FullyQualifiedName~ReportAndNoticeLanguageTests\|FullyQualifiedName~ReportDeliveryTests\|FullyQualifiedName~MessageCoverageTests" -m:1` (compila `Teikem.Domain`, `Teikem.Infrastructure`, `Teikem.Api` y `Teikem.Tests`) | **56 pruebas pasan, 0 fallan, 0 omitidas** |
| `web-app`: `npx vitest run src/features/integrations/fileNameFromDisposition.test.ts` | **2 pruebas pasan** |
| Correo | **No se mandó ninguno.** Las pruebas usan un emisor en memoria (`CapturingEmail`) y un servidor Kestrel local sin llave de Brevo |

Qué fijan las pruebas nuevas (por su nombre y contenido):

| Clase / prueba | Qué fija |
|---|---|
| `CsvAndJobResultLanguageTests` — ayuda de CSV | Línea de encabezados por idioma y escapada (`es`, `en`, `EN`, `fr` y nulo caen a español o inglés según el caso), nombre de archivo con y sin marca de tiempo, escape de comillas y saltos, BOM |
| `Activity_csv_comes_in_english_…` y `…stays_in_spanish_…` | Con `Accept-Language` `en-US,en;q=0.9,es;q=0.5` el CSV sale `When,Type,User,Detail,IP,Correlation`, archivo `activity-AAAAMMDD-HHmm.csv` y «Security · Sign-in · Success» / «Change · Update · Company», sin una palabra en español; con `es-MX` sale `Cuando,Tipo,Usuario,Detalle,IP,Correlacion`, `actividad-…` y «Seguridad · Inicio de sesión · Éxito» |
| `Inbox_csv_comes_in_english_…` y `…stays_in_spanish_…` | Encabezados `integration,file,row,reference,reason,date` / `integracion,archivo,fila,referencia,motivo,fecha`, archivo `integrations-inbox.csv` / `bandeja-integraciones.csv`; el motivo con plantilla sale traducido y el que no la tiene, tal cual |
| `Output_status_label_is_in_english_for_an_english_company_even_if_the_viewer_uses_spanish` y su espejo | `statusLabel` sigue a la compañía y no a quien mira; el código `status` no cambia |
| `Stored_results_are_shown_in_english_…` (15 casos) y `A_stored_result_without_template_…` | Resultados de trabajos, corridas, envíos y bandeja en inglés con `en` y sin cambio con `es`; sin plantilla, sin traductor o nulo, tal cual |
| `Job_result_and_error_are_translated_by_the_jobs_endpoint` | `GetAsync` y el historial de un trabajo traducen `lastMessage`, `lastError` y `message`; la base no cambia |
| `ReportAndNoticeLanguageTests` — correo (puras) | El correo del informe completo en español y en inglés, con el mismo importe y fecha, sin palabras del otro idioma; los cuatro períodos; la traducción al mostrar el resultado guardado, con «Manual: » y «No se pudo correr el informe: » por partes |
| `Every_reason_the_notice_log_can_show_has_an_english_version` | 28 motivos de omisión del Registro de avisos tienen su versión en inglés |
| `A_report_with_recipients_in_english_and_in_spanish_goes_out_as_two_emails_each_in_its_language` (SQL real) | Un informe con dos destinatarios con usuario (inglés y español, el correo reconocido sin distinguir mayúsculas) y uno suelto sale en dos correos, cada uno en su idioma, mismo asunto; el suelto toma el del dueño; el contexto queda como estaba; el resultado se guarda en español y se muestra en el idioma de quien lo ve |
| `A_loose_email_takes_the_owners_language_and_send_now_answers_in_the_language_of_the_request` (SQL real) | Un correo suelto sale en el idioma del dueño (inglés); «Enviar ahora» responde en el idioma de la petición; sin permiso para leer la fuente no sale ningún correo y el motivo se traduce al mostrarlo |
| `The_notice_log_endpoint_shows_the_reasons_in_the_language_of_the_request_…` (SQL real, HTTP) | `GET /api/v1/notifications/log` con `Accept-Language: en` devuelve los motivos en inglés; el texto del proveedor («550 mailbox unavailable») y un motivo viejo sin traducción salen tal cual; con `es`, lo guardado tal cual y la base no cambia |
| `MessageCoverageTests` (3 pruebas) | Todo mensaje cosechado tiene su versión en inglés, sin llaves repetidas ni plantillas ambiguas, con los mismos marcadores |
| `fileNameFromDisposition.test.ts` | Lee `filename`, `filename=` con comillas y `filename*=UTF-8''…`; sin cabecera, nulo |

**Sigue acotado** (qué no demuestran, o no se corrió):
- **El recorrido de Playwright `f3-mensajes.spec.ts` existe y deja capturas, pero a esta pieza no le pasaron su resultado ni lo corrió**: no afirmo que pase. Cubre (por su código) el Registro de avisos con un aviso omitido, un trabajo corrido a mano y la bandeja con su CSV (nombre y encabezados) en español e inglés.
- Miré con Read cinco capturas: `f3-avisos-omitidos-en`, `f3-trabajos-en`, `f3-trabajos-es`, `f3-bandeja-en` y `f3-bandeja-es`. En ellas: el Registro dice «The user muted this notice.», el historial de trabajos «Nothing to clean up.» y «No notices to send.», y la bandeja en inglés muestra un motivo de una parte traducido y **otro de varias partes en español** (decisión 11). **No miré** `f3-avisos-omitidos-es` ni las de tema oscuro.
- **No corrí** la suite completa, `npm run check`, el smoke, ni las apps móviles. `smoke.sh` busca el encabezado `Cuando,Tipo,Usuario` del CSV de Actividad; esa línea no cambia en español (la fija `Activity_csv_stays_in_spanish_…`).
- **El correo real no se vio**: el informe se comparó como texto HTML en las pruebas, no como se ve en un buzón.
- **El envío de salida** (`OutputSender`, SFTP o HTTP) no se corrió: las pruebas arman las filas con `OutputBuilder`, no mandan nada.
- La traducción al mostrar de `IntegrationService`, `IntegrationInboxService.ListAsync` y `IntegrationOutputService.ToDto` solo se cubre por la prueba de la bandeja (CSV), la del diccionario y el recorrido; **no hay prueba directa** de `lastMessage` de una integración ni de `error` de un envío de salida con el servicio.

Para repetirlo a mano (API **sin** llave de Brevo: `scripts/api-para-pruebas.ps1`, con `Auth__Onboarding__Enabled=false`; nunca contra TEST ni producción):

1. `dotnet build Teikem.sln` y las pruebas de arriba con `TEIKEM_TEST_SQLSERVER` apuntando a un SQL Server de desarrollo.
2. CSV: `curl -H "Authorization: Bearer <token>" -H "Accept-Language: en" -D - "http://localhost:5000/api/v1/audit/activity/export.csv"`. Espera la cabecera `Content-Disposition` con `activity-…csv` y la primera línea `When,Type,User,Detail,IP,Correlation`. Con `Accept-Language: es`: `actividad-…csv` y `Cuando,Tipo,Usuario,Detalle,IP,Correlacion`.
3. Bandeja: lo mismo con `/api/v1/integrations/inbox/export` (`integrations.inbox`): `integrations-inbox.csv` y `integration,file,row,reference,reason,date`.
4. Resultado de un trabajo: `POST /api/v1/jobs/JOB_RUN_PURGE/run`, espere unos segundos y `GET /api/v1/jobs/JOB_RUN_PURGE` con los dos idiomas: «Nada que limpiar.» y «Nothing to clean up.» (el texto exacto depende de si había corridas viejas: «{n} corridas viejas borradas.»).
5. Informe: en una base de pruebas, un informe propio con tres destinatarios (uno con usuario en inglés, uno con usuario en español y uno suelto) y un emisor de correo en memoria; **no** con Brevo ni correos reales. «Enviar ahora» manda un correo por idioma.
6. Web: `cd web-app && WEB_URL=<web> API_URL=<api de pruebas> npx playwright test f3-mensajes --project=escritorio --no-deps --trace off --workers=1` (necesita los módulos `LTL_GROUND` e `INTEGRATIONS` encendidos por SQL y el API con `Notifications__PollSeconds=2`, `Jobs__Enabled=true` y `Jobs__PollSeconds=3`, según el encabezado del archivo).

## Decisiones a revisar

Numeración propia de este documento. «(dueño)» = decisión de Luis en el plan; «(código)» = lo decidió el código y conviene revisarlo.

1. **(dueño) Una sola regla, «¿quién va a leer esto?» (plan, 6.4).** Lo que lee quien hace la petición sale en `TenantContext.Lang`; lo que lee otra persona o nadie conectado, en el idioma del destinatario (`ILanguageResolver`) y, si no hay, el de la compañía. *Alternativa:* una regla por pieza (lo que había).
2. **(código) Un destinatario con usuario en Teikem recibe el informe en su idioma preferido, aunque no sea de la compañía del informe.** Se reconoce su correo sin distinguir mayúsculas; si varias cuentas tienen ese correo, la activa y, entre varias, la de id menor. *Alternativa:* exigir que sea miembro de la compañía (el idioma es de la persona, F2, así que no se exigió).
3. **(código) Un correo suelto (sin usuario) recibe el informe en el idioma del dueño del informe**, y el dueño cae a su compañía solo si su idioma no es válido. El plan decía «idioma de la compañía (o de quien creó el informe, si se guarda)»; el código tomó el del dueño porque el informe ya guarda a su dueño. *Alternativa:* el de la compañía (el cambio va en `ReportDeliveryService.LanguageGroupsAsync`).
4. **(código) El informe se corre una vez por idioma, todas antes de mandar nada.** Si una de las corridas falla (por ejemplo, el dueño perdió un permiso), **no sale ningún correo** y el resultado es «No se pudo correr el informe: …». Cuesta una corrida por idioma presente, no por persona. *Alternativa:* correr una vez y traducir al armar (no se hizo: las etiquetas de columna y los valores de catálogo los arma el motor del informe con el idioma del contexto de cada grupo).
5. **(código) El asunto no cambia, y los importes y fechas tienen el mismo formato en los dos idiomas.** El asunto es `{Compañía} · {Informe} · {fecha}` (sin palabras). Un importe sale `$1,234.50` en los dos. *Alternativa:* formato local por idioma (no se pidió).
6. **(código) El resultado del envío se guarda en español y se traduce al mostrarlo.** Lo compuesto («Manual: …», «No se pudo correr el informe: …») se traduce por partes con un separador invisible (U+2063). El diccionario traduce «Manual: {0}» como «Sent now: {0}». Un texto recortado a 400 caracteres o viejo sale tal cual. *Alternativa:* guardar clave + parámetros (es la F4 para otros textos).
7. **(código) La respuesta de «Enviar ahora» sale en el idioma de quien pulsó el botón**, aunque los destinatarios lean en otro. Lo guardado en el informe sigue en español.
8. **(dueño, con aviso pendiente) Los dos CSV del servidor salen en el idioma de la petición; el de Actividad cambia su columna «Tipo» también en español.** Antes la columna empezaba con el código (`change`, `security`); ahora con la etiqueta («Cambio»/«Seguridad», «Change»/«Security»). Los encabezados en español no cambian. El plan (6.7) pide **avisar antes** de cambiar un CSV en uso por terceros: **este cambio es de contrato** y hay que avisar a quien lea ese archivo por API. *Alternativa:* dejar el código en la columna (y no traducirla).
9. **(código) El nombre del archivo lo manda el servidor y la web lo lee de `Content-Disposition`.** Eso obligó a exponer esa cabecera por CORS en `Program.cs` (archivo compartido; cambio mínimo). Si la cabecera no llega, la web usa un nombre propio según su idioma. *Alternativa:* que la web arme el nombre (como antes, siempre en español).
10. **(código) Los resultados guardados se traducen al mostrarlos con `StoredResultText.Show`**: sin traductor, sin texto o sin plantilla, el texto tal cual. Se agregaron 70 llaves (15 + 55). Un resultado que el código escriba en el futuro y no esté en el diccionario saldrá en español sin avisar; `MessageCoverageTests`, por lo que cosecha `MessageHarvester`, vigila las excepciones y los motivos de omisión, **no** los resultados de trabajos ni de integraciones. *Alternativa:* ampliar la cosecha a esos sitios.
11. **(código) Los motivos de la bandeja armados con varias partes no se traducen.** `IntegrationRunner.ReasonOf` junta los mensajes con « | » y antepone «Fila N · campo: »; el texto completo no es una plantilla. Se ve en `f3-bandeja-en.png`. Un motivo de una sola parte conocida sí se traduce. *Alternativa:* traducir por partes al armar el motivo, o guardar clave + parámetros (F4).
12. **(código) `statusLabel` de la salida sigue al idioma de la compañía.** La integración no tiene idioma propio; se usa `ILanguageResolver.ForTenantAsync(integration.TenantId)` en la vista previa y en el armado. **Cambia** lo que recibe hoy un tercero de una compañía en inglés («Delivered» en lugar de «Entregada»); el código `status` no cambia. El contenido de un envío ya armado no se vuelve a armar. *Alternativa:* un idioma por integración (no existe la columna; sería SQL nuevo).
13. **(código) Del Registro de avisos solo se traduce `error`.** El texto de un proveedor (por ejemplo «550 mailbox unavailable») y un motivo viejo sin plantilla salen tal cual. El nombre del destinatario del evento que va dentro de un motivo («Vendedor de la orden») sale en el idioma de la **compañía**, no en el de la petición (lo deja así la prueba del Registro, que espera `«Vendedor de la orden» has no email.` y comenta «la etiqueta va en el idioma de la compañía»): una frase en inglés con ese nombre en español. *Alternativa:* resolver la etiqueta con el idioma de la petición al mostrar.
14. **(código) `MessageHarvester` cosecha también `NotificationContextResolution.Empty`** (motivo de un destinatario del evento que no dejó a nadie) para que `MessageCoverageTests` exija su versión en inglés.
15. **(código) El idioma de un trabajo programado no se guarda con el resultado.** Un trabajo corre sin nadie conectado y guarda en español; cada persona lo lee en su pantalla. *Alternativa:* guardar clave + parámetros.
16. **(código) El CSV de pantalla de Actividad (botón «Exportar CSV») no se tocó.** Arma su propio archivo en el navegador con el idioma de la pantalla desde antes. Solo cambió el endpoint del servidor.
17. **(código) Los capítulos 01, 13 y 39 ya traían notas de F3 de otras piezas; esta pieza corrigió una frase falsa del 39** («la pantalla todavía nombra el archivo por su cuenta»: ya usa el nombre del servidor) y agregó la nota del idioma del correo en el 01 (§8.2.1).

## Lo que queda fuera de este lote (a propósito)

- **Los demás puntos del plan:** avisos al chofer, comentarios del historial y resultados de importación guardados con clave (F4); nombres sembrados de informes y roles (F5); anuncios (F6); Kemi y la FAQ en inglés (F7); paridad es/en de las pantallas (F8).
- **Traducir los motivos de la bandeja armados con varias partes** (decisión 11) y el nombre del destinatario dentro de un motivo del Registro (decisión 13).
- **Un idioma por integración** (decisión 12) y por informe (decisión 3).
- **Cobertura automática de los resultados de trabajos e integraciones** (decisión 10).
- **Prueba directa de la traducción de `lastMessage` de una integración y de `error` de un envío de salida con el servicio**, y **recorrido de Playwright corrido por esta pieza** (ver «Sigue acotado»).
- **Aviso a terceros por el cambio del CSV de Actividad** (decisión 8): es una acción de quien administre la plataforma.
- **Commit, rama y cherry-pick a `Depot-Implementation`:** sin hacer; la rama la indica el dueño. No hay `db-update` que aplicar en esta fase.

## Corrección al cierre (2026-12-03)
- Al revisar la captura `f3-bandeja-en.png` se vio que un motivo compuesto de la bandeja («Hay líneas con errores; revise el detalle del envío. | Fila 3 · campo: detalle») salía entero en español porque la plantilla no coincidía con el texto completo. `StoredResultText.Show` ahora traduce cada tramo separado por « | » que tenga plantilla (prueba `StoredResultTextCompositeTests`). El detalle por fila de una importación (`Fila N · campo: mensaje`) sigue en español: es el alcance de F4 («resultados de importación», 6.2-9).
