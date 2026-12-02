# Plan: mensajes del servidor en el idioma de la pantalla (traductor de mensajes)

> Escrito el 2026-12-02 por pedido de Luis, para entregarlo a una sesión en la nube. Aplica la regla del dueño: **todo lo que el servidor le dice al usuario sale en el idioma en que está viendo la aplicación en ese momento; nunca se mezclan idiomas.** Español por omisión, inglés con `Accept-Language: en`.
> Las reglas del repo (CLAUDE.md) aplican: rama única (master, sin ramas ni PR), SQL congelado, sin Brevo, manual y FAQ del lote.

## 1. El problema (verificado leyendo el código)

- La web manda el idioma activo en `Accept-Language` en cada petición (`web-app/src/kernel/api/client.ts`), y el servidor ya lo guarda en `TenantContext.Lang` (`TenantContextMiddleware.ResolveLang`: `X-Lang`, `?lang=` o `Accept-Language`).
- **Pero el servidor no lo usa para los errores.** `ExceptionHandlingMiddleware.ProblemBody` responde `title = ex.Message`, y ese texto es una frase en español escrita en el código (`src/Teikem.Api/Middleware/TenantContextMiddleware.cs`, método `ProblemBody`; excepciones en `src/Teikem.Infrastructure/Abstractions/Exceptions.cs`).
- Tamaño: **3,343** `throw new (Validation|NotFound|Conflict|StatusRule|Forbidden)Exception(` en **264 archivos**, más unas **747** constantes `…Message` (clases `*Rules`, `…TakenMessage`, etc.) que se usan con `string.Format`.
- También salen en español: los mensajes por campo (`ValidationException.Errors`), `"Datos inválidos."`, `"No tiene permiso para esta acción."`, `"No autenticado."`, `"El módulo '…' no está habilitado…"`, `"Esta acción requiere reautenticación reciente (AAL2)."`, `NotFoundException` (`"{what} no encontrado."` con género), el 413/500/409-interbloqueo del propio middleware (`DeadlockRules.MessageFor`), y los de `IdempotencyMiddleware`.

## 2. Decisiones ya tomadas por Luis

1. **Se construye un traductor de mensajes** (`IMessageLocalizer`) que el middleware llama al armar la respuesta de error. Idioma = `TenantContext.Lang`.
2. **El texto en español del código es la llave** del diccionario (`messages.en.json`). **No se reescriben los 3,343 sitios.** Sin traducción disponible se devuelve el español (comportamiento de hoy), pero una prueba lo marca como pendiente (ver 5).
3. La traducción de los ~3,000 mensajes se reparte por módulo entre agentes; se revisa una muestra por módulo y se le entrega a Luis la lista de los dudosos.
4. **El lote E (formato de paquete con `{client}` obligatorio, reintento por número repetido) se hace DESPUÉS de este trabajo.** Luis avisa cuándo retomarlo. Sus mensajes nuevos nacen bilingües.
5. Contenido que **escribe el usuario** (plantillas de avisos, mensajes, anuncios) no se traduce; se queda en el idioma en que se escribió. Ver sección 6 para la propuesta de guardarlo en es+en.
6. **(2026-12-02) Idioma preferido guardado en el servidor para todos:** usuario (`ApplicationUser`), chofer y usuario del portal (y el contacto/consignatario donde aplique). Hoy el idioma vive solo en el navegador (`teikem.lang` en `localStorage`, `web-app/src/kernel/i18n/i18n.ts`); `UserPreference` existe pero no tiene clave de idioma. Se crea la columna (sección nueva en `Diseño/logistica-db-update.sql`) y se llena con el idioma de la pantalla.
7. **Kemi y la FAQ (`helpIndex.json`) también en inglés**, completos; no importan los 2.3 MB extra.
8. **Lo ya guardado en español se queda en español** (no se migra ni se retraduce). Lo nuevo se guarda con clave+parámetros (o es+en) para poder mostrarse en cualquier idioma.
9. **El resumen al cliente (y todo aviso dirigido a un cliente) sale en el idioma del cliente** (`Client.NoticeLang`), no en el de la compañía: se corrige `ClientNotificationService`.

## 3. Diseño

### 3.1 Piezas
- `IMessageLocalizer` (Infrastructure/Abstractions): `string Localize(string message, string lang)`.
- Diccionario: `src/Teikem.Infrastructure/Localization/messages.en.json` (recurso incrustado). Formato `{ "plantilla en español con {0}": "plantilla en inglés con {0}" }`. Una sola fuente; el español es la llave.
- El middleware (`ProblemBody`, `ConcurrentEditBody`, el 413/500 y `IdempotencyMiddleware`) llama al traductor con `tenant.Lang`. Se traduce `title` y cada valor de `errors`.
- El campo `code` **no cambia nunca** (es el contrato con la web y las integraciones).

### 3.2 Cómo se casan los mensajes con valores adentro
Los mensajes casi nunca son frases fijas: `$"El cliente '{name}' no existe"`, `string.Format(PieceNumberTakenMessage, n)`. Hay dos mecanismos; **hacer primero un spike de media jornada para decidir** y documentarlo:

- **A (preferido): captura en la construcción.** Las excepciones reciben el mensaje por un `[InterpolatedStringHandler]` propio (`MessageHandler`) además del `string`. C# prefiere el handler cuando el argumento es una cadena interpolada, así que **los sitios `$"…{x}…"` no se tocan**: el handler guarda la plantilla `"El cliente '{0}' no existe"` y los valores `[x]`; el traductor busca la plantilla y formatea con los mismos valores. Verificar en el spike: que la resolución de sobrecargas elija el handler en los constructores de las 8 excepciones y en los `Errors` por campo.
- **B (respaldo, para `string.Format` y constantes):** el traductor tiene un segundo paso por **coincidencia inversa**: cada plantilla con `{0}` se convierte en una expresión regular (`^…(.+?)…$`) y, si el texto exacto no está en el diccionario, se prueba contra ellas; los valores capturados se insertan en la plantilla en inglés. Ordenar por especificidad (la más larga primero) y probar que no haya dos plantillas ambiguas.
- `NotFoundException(what, key, feminine)`: traducir `what` por separado (el diccionario trae las entidades: `"Cliente"→"Client"`) y la plantilla `"{0} '{1}' no encontrado."→"{0} '{1}' not found."`; el género se ignora en inglés.

### 3.3 Cosas a cuidar
- **Idempotencia:** `IdempotencyMiddleware` guarda la respuesta para repetirla. Hay que guardar el mensaje **en español + valores** (o la plantilla) y traducir al devolverlo, no guardar ya traducido; si no, un reintento en otro idioma devuelve el idioma del primer intento.
- **Mensajes de ASP.NET** (400 automático de validación de modelo, 404/405, 401/403 de las políticas `[RequirePermission]`, `[RequireModule]`, `[RequireAal2]`): pasar también por el traductor.
- **Mensajes dentro de datos, no errores** (resultado de importaciones, avisos de «simulación», textos de bitácora visibles): se inventarían en la sección 6; mismo traductor si son frases fijas.
- Sin traducción = español, nunca error ni vacío.

## 4. Orden de trabajo

1. **Spike** (3.2): decidir A, B o ambos; dejar una prueba que demuestre que `$"…{x}…"`, `string.Format(const, x)` y una frase fija salen en inglés con `Accept-Language: en`.
2. **Infraestructura:** `IMessageLocalizer`, carga del diccionario, middleware, idempotencia, mensajes de ASP.NET, `NotFoundException`.
3. **Cosecha automática** de todos los mensajes del código (herramienta de una sola vez, por ejemplo un script o prueba que recorra los `throw new …Exception(` y las constantes `…Message`) → `messages.es.todo.json` con la plantilla y el archivo/línea de origen.
4. **Traducción por módulo**, un agente por grupo de archivos (p. ej. Órdenes/Clientes, Almacén/Inventario, Compras, Ventas, Facturación/Contabilidad, Flota/Viajes/Choferes, Integraciones/API, Portales, Auth/Seguridad/Sistema). Glosario común (ver 4.1).
5. **Prueba de cobertura** (ver 5) en rojo con la lista de lo que falta; baja módulo por módulo.
6. **Revisión**: muestra de cada módulo + lista de dudosos para Luis.
7. **Manual + FAQ**: capítulo corto en `docs/manual/` (y su versión en inglés) que diga que los errores salen en el idioma de la pantalla, y la FAQ.

### 4.1 Glosario
Usar los nombres que ya tiene la interfaz en inglés (`web-app/src/kernel/i18n/en.json`) para los términos del negocio (Order, Consignee, Waybill, Pick Up, Claim, etc.). Luis tiene su interfaz en inglés: los nombres de menús y botones deben coincidir letra por letra con lo que ve en pantalla.

## 5. Pruebas
- `MessageLocalizationTests`: cada tipo de excepción, con `es` y con `en`; con interpolación, con `string.Format` y fija; con campo; idempotencia con cambio de idioma; sin traducción cae a español.
- **`MessageCoverageTests` (arquitectura):** recorre el código fuente (o el ensamblado, según lo que resulte del spike), extrae cada mensaje de excepción y cada constante `…Message`, y **falla si falta su versión en inglés**. Mientras dure la migración, la lista de faltantes se imprime por módulo para ver el avance; al terminar debe quedar en cero y una excepción nueva sin traducción rompe la compilación de pruebas (así no vuelve a pasar).
- Prueba de punta a punta con el API: con `Accept-Language: en`, provocar un error por módulo (400 de campo, 404, 409, 422, 403) y comprobar que no queda texto en español.
- Playwright (regla del dueño de pantallas): con la interfaz en inglés, provocar errores de formulario en 3–4 pantallas y MIRAR la captura.

## 6. Análisis de lo que además amerita traducción (correos, PDF, exportaciones, avisos)

Inventario hecho el 2026-12-02 leyendo el código. **El sistema ya es mayormente bilingüe**: el motor de avisos (47 eventos con asunto y cuerpo es/en), los catálogos, estatus, permisos, campos personalizados, la bitácora humanizada, el Kardex, los textos legales y las etiquetas de campos de exportación ya tienen es+en. El servidor **no genera PDF ni Excel** (solo CSV/TXT y HTML de correo): los PDF se hacen en el navegador con jsPDF y usan `es.json`/`en.json`.

### 6.1 Cómo conoce el servidor el idioma (condiciona todo)
- Petición interactiva: `TenantContext.Lang` (de `X-Lang`, `?lang=` o `Accept-Language`).
- Campos de idioma guardados: `Tenant.DefaultLangCode` (compañía), `Client.NoticeLang` (null = el de la compañía), `ConsigneeNotice.Lang`, `LegalAcceptance.Lang`.
- **Hueco estructural: no existe idioma por usuario, chofer, contacto del cliente ni usuario del portal.** La preferencia vive solo en `localStorage` del navegador. Todo lo que se envía fuera de una petición (jobs, informes programados, avisos al chofer) solo puede usar el idioma de la compañía; `ReportDeliveryService` ni eso: corre con `Lang = "es"`.

### 6.2 Qué SÍ amerita traducción (texto fijo del sistema, hoy solo en español)
| # | Qué | Dónde | Idioma a usar |
|---|---|---|---|
| 1 | **6 correos de autenticación** (código de verificación, MFA reiniciado, cuenta bloqueada, restablecer contraseña, confirmar computadora, invitación al portal), sin versión en inglés | `AuthService.Onboarding.cs:76`, `AuthService.cs:760`, `AuthService.Lockout.cs:69`, `AuthService.Password.cs:150`, `TrustedBrowserService.cs:109`, `Abstractions/InvitationEmail.cs:15` | El de la petición que los dispara; la invitación al portal, `Client.NoticeLang`; si no hay, el de la compañía. Copiar el patrón de `TrustedNetworkService.BuildEmail` (es/en). **Prioridad alta: los ve todo usuario nuevo.** |
| 2 | **Informe programado por correo**: «Últimos 7 días», «No hay datos en el período.», «Sí/No», mensajes de resultado, y etiquetas de columna con `Lang = "es"` | `ReportDeliveryService.cs:14-90` | Idioma de la compañía (o de quien creó el informe, si se guarda) |
| 3 | **Avisos al chofer** (push y bandeja): «Nuevo manifiesto X», «Nueva parada en…» (~20 cadenas), guardados **ya renderizados** en `DriverNotice.Title/Body` | `Domain/Trips/DriverNotice.cs:43-56`, `StreetAssignService.cs:253`, `ScanActionService.cs:185` | Hoy el chofer no tiene idioma → el de la compañía; mejor, guardar clave+parámetros y renderizar al leer, o guardar es+en |
| 4 | **Motivos de omisión del Registro de avisos** («El destinatario no tiene correo.», etc.) y **mensajes de resultado de jobs** (`LastError`, «N enviados, M sin teléfono») | `NotificationChannels.cs:66`, `*NoticeContent.cs`, `IntegrationRunner`, jobs | Idioma de la compañía/del administrador que lo lee |
| 5 | **CSV de actividad de seguridad** y **CSV de la bandeja de integraciones**: encabezados fijos en español y nombres de archivo | `AuditQueryService.cs:217`, `SecurityControllers.cs:126`, `IntegrationInboxService.cs:197`, `IntegrationsController.cs:222` | Idioma de la petición (lo baja un usuario con la pantalla abierta) |
| 6 | **`IntegrationOutputService.cs:80`** resuelve el estatus con `"es"` fijo | misma línea | Idioma de la integración si lo tiene; si no, el de la compañía |
| 7 | **Nombres de informes, indicadores y gráficos de sistema** sembrados por compañía (`Name` es un `string` simple; la descripción sí es es+en) | `SystemAnalyticsSeeder.cs:116-146` | Pasar `Name` a es+en o resolver por clave del sistema. Las filas ya guardadas necesitan una sección en `logistica-db-update.sql` |
| 8 | **Comentarios de historial de estatus y de bitácora de operación** escritos en español al momento del evento (~43 funciones/constantes: `StreetAssignRules`, `DispatchBatchRules`, `TripOrderDecline`, `ReconciliationRules`, `CycleCountRules`, `RouteEditRules`, `ClientDocument`, `StatusService`, `OrderStatusService`…) | ver nombres | Guardar clave+parámetros (o es+en) al escribir |
| 9 | **Resultado de importaciones** (`ImportBatch.RowsJson`: errores y avisos por fila en español, ~90 mensajes en `ImportMapping`, `ConsigneeImportMapping`, `ImportEntityMeta` y los servicios de importación) | `ImportContracts.cs:153-175` | Como los errores (traductor) al mostrarlos; lo ya guardado queda como está |
| 10 | **Nombres de rol de plantilla** (`Role.Name` es un solo texto en español) y **plantilla de exportación «Formato estándar»** | `PermissionCatalog`, `ExportTemplates.cs:41` | Decisión: mostrar el nombre del rol de sistema traducido por clave sin cambiar la base |
| 11 | **Kemi / FAQ:** `web-app/src/features/notifications/helpIndex.json` (2.3 MB, 4,210 entradas) está **solo en español**; no hay versión en inglés | `helpSearch.ts`, `Kemi.tsx`, `KemiAsk.tsx` | **DECIDIDO (7): se hace completo en inglés.** Es lo más grande de toda la lista (traducir 4,210 entradas por lotes con agentes; el índice se carga según el idioma de la pantalla; `<!-- kemi:portal -->`/`<!-- kemi:staff -->` se respetan en los dos idiomas; el manual en inglés de `docs/manual/en` es la fuente natural) |

### 6.3 Qué NO se traduce (contenido del usuario) y qué conviene hacer
- **Reglas de aviso** (`NotificationRuleChannel.SubjectJson/BodyJson`): ya guardan es+en y el editor pide los dos; se queda así. Si falta un idioma cae a es → en → cualquiera.
- **Anuncios** (`Announcement.Title/Body`): un solo idioma. **Propuesta de Luis:** que el texto de los avisos permita las dos opciones. Hacerlo opcional (`TitleJson/BodyJson` es+en; si solo se escribe uno, todos reciben ese). Solo sirve de verdad cuando exista idioma por destinatario (6.4).
- Mensajes internos y avisos manuales al chofer: texto libre, se quedan en el idioma en que se escribieron.
- **Encabezados de columna que define el usuario** en plantillas de exportación e integraciones de salida (`ExportColumn.Header`, `OutputColumn.Header`): son contrato con terceros (QuickBooks, otros sistemas); **no se cambian ni se traducen**. Los encabezados por omisión de la plantilla de facturación ya están en inglés y se dejan.
- Nombres de lo que el usuario crea (reglas, informes propios, campos): no se traducen.

### 6.4 Hueco estructural — DECIDIDO (decisiones 6 y 9)
- **Columna `PreferredLang` ('es'/'en', NULL permitido)** en `ApplicationUser` (global, no por compañía: los correos de antes de iniciar sesión, como restablecer contraseña, no saben la compañía), en el chofer y en el usuario del portal. `Client.NoticeLang` y `ConsigneeNotice.Lang` ya existen y se quedan.
- **Cómo se llena:** al iniciar sesión, si la columna está vacía se guarda el idioma de la pantalla (`Accept-Language`); cuando la persona cambia el idioma con el selector (web, app-cliente, app-movil, app-almacen, portales), la pantalla lo manda al servidor (endpoint nuevo, p. ej. `PUT /api/v1/me/language`) además de guardarlo en el navegador. **DECIDIDO (Luis, 2026-12-02): en pantalla manda siempre lo que la persona eligió en el navegador (`teikem.lang`); la preferencia guardada en el servidor NO lo pisa.** Solo se aplica a la pantalla cuando el navegador no tiene ninguna elección (computadora nueva); entonces la pantalla arranca en el idioma guardado. Quien usa una computadora en español y otra en inglés lo sigue haciendo: la columna guarda el último idioma elegido y solo se usa para lo que no tiene petición.
- **Cómo se usa — regla única: «¿quién va a leer esto?»**
  1. **Lo lee quien hace la petición** (errores, CSV que baja, lo que ve en pantalla): el idioma de su navegador (`Accept-Language`).
  2. **Lo lee otra persona** (correo, push, aviso): el `PreferredLang` del destinatario; si el destinatario es un **cliente**, el del cliente (`Client.NoticeLang`) aunque quien lo dispare tenga la pantalla en otro idioma; si no hay ninguno, `Tenant.DefaultLangCode`; si no, `es`.
  3. **Sin nadie conectado** (jobs, informes programados, procesador de avisos): igual que el punto 2.
  4. **Correos de autenticación:** si la persona los pide para sí misma (restablecer contraseña), el idioma de su navegador. Si los dispara otra (un administrador invita al portal o reinicia el MFA de alguien), el idioma del destinatario, y si aún no tiene guardado, el del cliente o la compañía; **nunca el de quien lo dispara**.
- **Los usuarios que ya existen** quedan con NULL y caen al idioma de la compañía hasta que inicien sesión y se les llene.
- **Corregir `ClientNotificationService`** (resumen al cliente): usa el idioma de la compañía; debe usar `Client.NoticeLang`.

### 6.5 Lo ya guardado en español — DECIDIDO (decisión 8)
`DriverNotice.Title/Body`, `NotificationLog.Message`, comentarios de historial, `RowsJson`, `LastDeliveryMessage`: **no se migra; lo viejo se queda en español.** Lo nuevo se guarda con clave+parámetros (o es+en) para renderizarlo en cualquier idioma. Al mostrar, un registro viejo sin clave se muestra tal cual.

### 6.6 PDF y exportaciones de pantalla (navegador)
Se generan con jsPDF y los diccionarios `es.json`/`en.json` (~15,160 líneas cada uno, en paridad) y `labelTexts.ts`; usan el idioma del usuario. Trabajo: una **revisión de huecos** (pantallas o PDF con texto escrito directo en español), con una prueba que falle si una clave de `es.json` no existe en `en.json`. `LabelTemplate` solo guarda diseño, sin texto.

### 6.7 Riesgos
- Existen pruebas que fijan textos exactos en español (`PdfReadingTests`, `ConsigneeImportImprovementsTests`, las de reglas): hay que actualizarlas al traducir.
- Cambiar encabezados de CSV ya en uso puede romper integraciones de terceros: avisar antes.
- Mantener `helpIndex.json` en dos idiomas duplica el mantenimiento y la carga (2.3 MB por idioma).

### 6.8 Orden propuesto (cada fase se cierra con su manual, FAQ y Playwright donde haya pantalla)
1. **F1 — Traductor de errores** (secciones 3 a 5).
2. **F2 — Idioma preferido por usuario, chofer y portal (`PreferredLang`, endpoint, selector que lo guarda, login que lo aplica) + los 6 correos de autenticación + resumen al cliente en `Client.NoticeLang`** (6.2-1, 6.4).
3. **F3 — Informe programado, CSV, `IntegrationOutputService`, motivos de omisión y resultados de jobs** (6.2-2, 4, 5, 6).
4. **F4 — Avisos al chofer y comentarios de historial con clave+parámetros** (6.2-3, 8) y **resultados de importación** (6.2-9).
5. **F5 — Nombres sembrados (informes, roles)** (6.2-7, 10).
6. **F6 — Anuncios con es+en opcional** (6.3).
7. **F7 — Kemi y la FAQ en inglés, completos** (6.2-11, decisión 7).
8. **F8 — Revisión de paridad es/en del frontend** (6.6).
9. Después de F1: **Lote E** del paquete (decisión de Luis, sección 2-4).
