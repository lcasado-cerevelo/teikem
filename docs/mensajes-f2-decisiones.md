# Mensajes bilingües, Fases F2 y F2b — Idioma preferido guardado, correos de autenticación y avisos en el idioma de quien los lee; nadie sin idioma: qué se construyó y decisiones a revisar

Fecha: 2026-12-02. Alcance: plataforma y seguridad (inicio de sesión, `/me`), portal del cliente, choferes, avisos al cliente y procesador de avisos; las cuatro pantallas (`web-app`, `app-cliente`, `app-movil`, `app-almacen`). Sin permisos, estatus ni módulos nuevos. Un endpoint nuevo (`PUT /api/v1/me/language`) y dos columnas nuevas. Fuente funcional: `docs/plan-mensajes-bilingues.md`, secciones 2 (decisiones de Luis), 6.2-1 (correos de autenticación) y 6.4 (regla «¿quién va a leer esto?»). Las fases F3 a F8 del plan no se tocaron.

> Este documento lo escribió un agente que **no corrió** build, pruebas, servidores, Playwright ni el smoke: leyó el diff, los archivos nuevos, las pruebas y los reportes de las piezas (P1 base, P2 correos, P3 resumen y avisos, P4 web, app-cliente, app-movil y app-almacen). Los resultados de «Cómo se prueba» son los que le pasó quien encargó el cierre, más lo que las piezas reportaron. Solo miró (con Read) las dos capturas del recorrido de web. Donde el código difiere del plan, manda el código y se dice abajo. El trabajo está **en el árbol de trabajo, sin commit** (encima de `1b59446`).

> **F2b (2026-12-02): este documento tiene dos partes.** Las secciones de abajo describen la **F2** tal como se cerró; donde la decisión de Luis de ese mismo día (F2b) las reemplaza, la línea lleva la marca **«(F2b: …)»** y manda la F2b. La sección **«F2b»** al final (mapa, cómo se prueba, decisiones 27 en adelante y lo que queda fuera) es lo nuevo. Resumen: nadie se queda sin idioma, el personal cambia el idioma del cliente desde su ficha y los altas piden idioma.

> **Qué cambia para quien lo ponga en producción (F2).**
> 1. Hay que aplicar `db-update`: agrega la columna `PreferredLang` a `AspNetUsers` y a `Driver` (sección «Mensajes bilingües F2 (P1)» al final de `Diseño/logistica-db-update.sql`; solo agrega, idempotente). **(F2b: además la sección del 2026-12-02 llena los idiomas vacíos y vuelve las columnas obligatorias; ver abajo.)**
> 2. Cada inicio de sesión (y cada renovación) guarda el idioma de la pantalla en la cuenta **si estaba vacío**. Nada pisa una elección previa. **(F2b: ya no. La cuenta nunca está vacía; el inicio de sesión solo repara un dato inconsistente.)**
> 3. Los seis correos de autenticación salen en español o en inglés, completos, en el idioma de quien los va a leer. Con la interfaz en español nada cambia en el texto de los correos.
> 4. Los resúmenes al cliente y los avisos del procesador salen en el idioma del destinatario. Un cliente con idioma en inglés, en una compañía en español, ahora recibe su resumen en inglés (antes salía en el de la compañía).
> 5. `app-almacen` ahora tiene selector de idioma (antes no tenía).

## Mapa de lo construido

| Capa | Tablas | Código principal | Endpoints |
|---|---|---|---|
| Idioma guardado | `dbo.AspNetUsers.PreferredLang NVARCHAR(2) NULL` con `CK_AspNetUsers_PreferredLang`; `dbo.Driver.PreferredLang NVARCHAR(2) NULL` con `CK_Driver_PreferredLang` **(F2b: las dos pasan a `NOT NULL DEFAULT 'es'`)**. Los CHECK aceptan solo `es` o `en` en minúsculas (`COLLATE Latin1_General_BIN`). `AspNetUsers` cubre al personal, a los usuarios del portal y a los choferes que entran con usuario; `Driver`, al chofer sin usuario | `ApplicationUser.PreferredLang` (`[NotAudited]`: cambia con cada selector), `Driver.PreferredLang` (con bitácora), `PreferredLanguageRules` (`Normalize`, `Pick`, `InvalidMessage`), mapeo 1:1 en `TenancyConfigurations` y `FleetConfigurations`, sección SQL del 2026-12-02 | — |
| Guardar y leer | — | `PreferredLanguageService` (`SetMineAsync`, `RememberIfEmptyAsync` **(F2b: reemplazado por `EnsureAsync`)**), contratos `PreferredLanguageRequest`/`PreferredLanguageDto`; `preferredLang` en `MeDto`, `PortalMeDto`, `TokenPairDto` y `DriverSessionDto`; `ITenantContext.LangFromRequest` (lo llena `TenantContextMiddleware.RequestCarriesLang`) | `PUT /api/v1/me/language` (cuerpo `{"lang":"es"\|"en"}`; 200 `{"lang":…}`); `GET /api/v1/me`, `GET /api/v1/portal/me`, inicio de sesión, refresco y sesión del chofer devuelven `preferredLang` |
| Quién puede guardar | — | `MeController.SetLanguage` (solo `[Authorize]`, sin `[RequirePermission]`); `PortalScopeRules.MyLanguagePath` abre esa ruta a las sesiones del portal y `LegalRules` la deja pasar antes de aceptar el texto legal | — |
| Regla «¿quién va a leer esto?» | — | `ILanguageResolver` y `LanguageResolver` (scoped): `ForRequest`, `ForUserAsync`, `ForClientAsync`, `ForDriverAsync`, `ForTenantAsync`, `ForAuthEmailAsync(AuthEmailRequester.Self\|Other, …)`. Siempre devuelve `es` o `en` | — |
| Seis correos de autenticación | — | `AuthEmails` (código de verificación, MFA reiniciado, cuenta bloqueada, restablecer contraseña, confirmar computadora; `BrowserLabel`), `InvitationEmail.Build`/`SubjectEn` (invitación al portal), `IInvitationSender.SendInviteAsync` con la cuenta y el cliente, `EmailInvitationSender`; llamados desde `AuthService` (`.cs`, `.Onboarding`, `.Password`, `.Lockout`), `TrustedBrowserService` y `PortalUserService` | — |
| Resumen y avisos al cliente | — | `ClientNotificationService.DigestAsync` (idioma por cliente con `ForClientAsync`), `ClientDocumentNoticeContent`, `SalesOrderEmailContent`, `ConsigneeNoticeService`, `PublicTrackingService` | — |
| Procesador de avisos | — | `NotificationProcessor` (idioma por destinatario con `ForUserAsync`; compañía para lo suelto; el que trae el proveedor se respeta; un grupo con otro idioma vuelve a pedir el contenido), `NotificationContextPerson.Lang` | — |
| Selectores de idioma | — | `web-app`: `kernel/i18n/langSync.ts` y `SessionProvider.tsx`. `app-cliente`: `kernel/i18n/langSync.ts`, `PreferencesBar.tsx`, `portalAuth.ts`. `app-movil`: `lang/languageSync.ts`, `lang/i18n.ts`, `AuthContext.tsx`. `app-almacen`: `kernel/i18n/languagePreference.ts`, `kernel/ui/LanguageSelector.tsx` (**nuevo**), `login.tsx`, `home.tsx` | — |
| Traducción del error | — | `Localization/en/idioma-preferido.json` (una llave: el 400 de `PUT /me/language`) | — |
| Contrato | — | `web-app/openapi.json` (solo agregados: la ruta y cuatro campos `preferredLang`) y los `schema.d.ts` de `web-app`, `app-cliente` y `app-almacen` regenerados | — |
| Pruebas | — | `PreferredLanguageTests`, `PreferredLanguageSqlTests`, `AuthEmailsBilingualTests`; ajustes a `InvitationEmailTests`, `ClientNotificationTests`, `NotificationsSqlTests`, `ConsigneeNoticeTests`, `ConsigneeAccessTests`, `TrackingTests`, `DocumentExpiryScanServiceTests`, `SalesSellerNoticeContractTests`, `SalesOrderEmailContentTests`, `SalesOrderEmailSqlTests`; `langSync.test.ts` (web y app-cliente), `languagePreference.test.tsx` (app-almacen), `scripts/test-language-sync.mjs` (app-movil, agregado a `npm test`); recorrido `web-app/e2e/mensajes-p4-idioma-preferido.spec.ts` | — |
| Manual | — | Capítulo 60 «Idioma preferido» (español e inglés), FAQ «Idioma preferido (F2)» (español e inglés), capítulo 59 ajustado, índices, `helpIndex.json` regenerado | — |

`TenantId` sigue saliendo de la sesión. `PreferredLang` es **de la persona, no de la compañía**: los correos de antes de iniciar sesión (restablecer contraseña) no saben la compañía. `estructura.sql` y `seed.sql` no se tocaron.

Reglas que se aplicaron:
- **En pantalla manda siempre lo elegido en el dispositivo.** La preferencia del servidor solo arranca la pantalla en un dispositivo sin elección guardada.
- **Un correo sale entero en un solo idioma**, con el mismo contenido, los mismos enlaces y las mismas vigencias en los dos.
- **Nunca el idioma de quien dispara.** Un correo o aviso que lee otra persona sale en el idioma del destinatario.
- **Siempre `es` o `en`.** Sin dato válido, español.

## Cómo se prueba (F2)

Resultados de la verificación final del orquestador (2026-12-02):

| Qué | Resultado |
|---|---|
| `dotnet build Teikem.sln` | **0 errores** |
| Suite completa `dotnet test Teikem.sln` con SQL Server real | **7173 pruebas, 0 fallan** |
| `web-app`: `npm run check` | **Verde** |
| `app-cliente`: `tsc` y `jest` | `tsc` limpio; **305 pruebas pasan** |
| `app-almacen`: `tsc -b` y `jest` | `tsc -b` limpio; **832 pruebas pasan** |
| `app-movil`: `tsc --noEmit` | **Limpio** (después de agregar `preferredLang` a `AuthUser`) |
| `app-movil`: `test-language-sync` | **Pasa** |
| `app-movil`: `eslint` | **2 errores `react-hooks/refs` que ya existían antes de F2** (no son de esta fase) |
| Recorrido Playwright `mensajes-p4-idioma-preferido` (escritorio, API de pruebas **sin Brevo**) | **Pasa**. Capturas `p4-idioma-navegador-nuevo-en.png` y `p4-idioma-eleccion-local-es.png` en `docs/manual/frontend/img/`, miradas |
| Correo | **No se mandó ninguno.** Los correos se probaron con el emisor en memoria (`NoEmailSender`); ninguna prueba usó Brevo |

Qué cubren las pruebas nuevas (en `tests/Teikem.Tests`):

| Clase | Qué fija |
|---|---|
| `PreferredLanguageTests` | `Normalize` solo acepta `es` y `en`; `Pick` toma el primero válido y cae a español; `ForRequest`; `ForUser` (propio > cliente > compañía > español); `ForClient` aunque quien dispara use otro idioma; `ForDriver` (usuario > fila del chofer > compañía); `ForTenant`; correo de autenticación pedido por la persona (idioma del navegador) y disparado por otra (destinatario, nunca el de quien dispara); la ruta de idioma abierta al portal y a la compuerta legal, y el resto de `/me` no |
| `PreferredLanguageSqlTests` (**F2b: reescrita**; ver la sección F2b) | Las columnas existen como `NVARCHAR(2)` nulas y los CHECK rechazan mayúsculas y otros valores; correr la sección dos veces no cambia nada; el primer inicio de sesión guarda el idioma de la pantalla y los siguientes no lo pisan; una elección previa nunca se pisa y una petición sin idioma no guarda nada; el refresco llena un idioma vacío y respeta el existente; `PUT /me/language` guarda `es` y `en`, rechaza otros valores en los dos idiomas y exige sesión; `/me` devuelve lo guardado |
| `AuthEmailsBilingualTests` | Cada uno de los seis correos completo en español y en inglés (asunto y cuerpo, sin una palabra del otro idioma tras quitar el HTML), con el mismo código, enlace, vigencia, espera y dirección; el idioma de cada correo con los servicios reales: petición (código, restablecer, bloqueo, confirmar computadora), destinatario (MFA reiniciado) y destinatario → cliente → compañía (invitación al portal) |
| `ClientNotificationTests` (nueva) | El resumen sale en el idioma del cliente aunque la compañía y quien dispara usen otro; cliente sin idioma sale en español como antes; cliente en español con compañía en inglés sale en español |
| `NotificationsSqlTests` (nueva) | Cada usuario recibe el aviso en su idioma preferido; sin preferencia y el correo suelto, en el de la compañía |
| `langSync.test.ts` y `languagePreference.test.tsx` | Una llamada al servidor por cambio; sin sesión no llama; fallo de red sin error y con reintento; el servidor no pisa la elección local; sin elección local se aplica el del servidor |
| `test-language-sync.mjs` | Lo mismo para `app-movil`, con el núcleo sin Expo |

**Sigue acotado** (qué no demuestran):
- **Ninguna de las tres apps móviles se probó en emulador ni en dispositivo**, y no hay prueba automatizada de pantalla de ellas. `app-cliente`, `app-movil` y `app-almacen` se probaron con pruebas del núcleo (jest o Node) y compilación de tipos. En particular, no se vio el selector nuevo de `app-almacen`: su apariencia y posición (login y pie de home) están sin mirar.
- El recorrido de Playwright cubre solo `web-app`, en escritorio, no en celular.
- **El correo real no se vio**: los seis correos se compararon como texto, no como se ven en un buzón.
- El fallo de red al guardar el idioma se prueba en pruebas unitarias, no con una caída de red real.
- Ningún flujo se corrió contra el API real con el chofer, el portal o `app-movil` (el API de prueba lo usó solo `web-app`).

Para repetirlo a mano (API **sin** llave de Brevo: `scripts/api-para-pruebas.ps1`, con `Auth__Onboarding__Enabled=false`; nunca contra TEST ni producción):

1. `dotnet build Teikem.sln` y `dotnet test tests/Teikem.Tests --filter "FullyQualifiedName~PreferredLanguage|FullyQualifiedName~AuthEmailsBilingual|FullyQualifiedName~ClientNotification|FullyQualifiedName~NotificationsSql"`.
2. `db-update` sobre una base de desarrollo y revisar que `AspNetUsers` y `Driver` tengan `PreferredLang`. Correrlo dos veces: la segunda no cambia nada.
3. Con sesión: `curl -i -X PUT -H "Authorization: Bearer <token>" -H "Content-Type: application/json" -d '{"lang":"en"}' http://localhost:5000/api/v1/me/language`. Espera 200 `{"lang":"en"}` y que `GET /api/v1/me` traiga `"preferredLang":"en"`.
4. El mismo `PUT` con `{"lang":"fr"}`: 400, `code` `validation`, y en `errors` el texto «El idioma debe ser «es» (español) o «en» (inglés).» (con `Accept-Language: en`: «The language must be "es" (Spanish) or "en" (English).»). Sin `Authorization`: 401.
5. *(F2b: ya no aplica; ninguna cuenta queda sin idioma. Ver «Cómo se prueba (F2b)».)* Iniciar sesión con una cuenta sin idioma guardado y con `Accept-Language: en`: la respuesta trae `preferredLang` `en` y `GET /me` lo confirma. Iniciar sesión otra vez con `Accept-Language: es`: sigue `en`.
6. Web, con el recorrido: `cd web-app && WEB_URL=http://localhost:5175 API_URL=http://localhost:5174 npx playwright test mensajes-p4 --project=escritorio --no-deps --trace off --workers=1` (API de pruebas sin Brevo en el puerto 5174).
7. Correos sin Brevo: sacar los enlaces por el API con `Portal:ReturnInviteTokenInResponse` y `Auth:TrustedBrowsers:ReturnLinkInResponse` (solo desarrollo); el texto de cada correo se revisa en `AuthEmailsBilingualTests`. **No** se mandan correos de prueba.

## Decisiones a revisar

Cada una dice qué se hizo y la alternativa. Las marcadas «(dueño)» vienen de las decisiones de Luis del 2026-12-02 en el plan; las marcadas «(código)» difieren del plan o lo completan.

1. **(dueño) La columna es de la persona, no de la compañía.** `PreferredLang NVARCHAR(2) NULL` **(F2b: `NOT NULL DEFAULT 'es'`)** con CHECK en `AspNetUsers` (personal, usuarios del portal y choferes con usuario) y en `Driver` (chofer sin usuario). *Alternativa:* una tabla de preferencias por compañía (descartada: los correos previos al inicio de sesión no saben la compañía).
2. **(código) Los CHECK exigen minúsculas** (`COLLATE Latin1_General_BIN`), para que `ES` o `En` no entren por una vía que no pase por `Normalize`. *Alternativa:* CHECK sin colación (la base de datos no distingue mayúsculas y las dejaría pasar).
3. **(código) `ApplicationUser.PreferredLang` va `[NotAudited]`.** Cambia con cada selector y llenaría la bitácora. En `Driver` sí lleva bitácora (solo un administrador lo cambiaría, y todavía no hay pantalla ni endpoint para hacerlo). *Alternativa:* auditar los dos.
4. **(código) Se escribe con un `UPDATE` dirigido a la columna**, sin pasar por Identity, sin tocar `ConcurrencyStamp` ni la bitácora (igual que `LastLoginUtc`). Así cambiar el idioma no choca con otra edición del usuario ni con el sello de seguridad.
5. **(dueño) `ILanguageResolver` con la regla «¿quién va a leer esto?» (6.4).** Un solo lugar decide: `ForRequest` (lo lee quien hace la petición); `ForUserAsync` (su preferencia → `Client.NoticeLang` si se pasa el cliente → idioma de la compañía → `es`); `ForClientAsync` (`Client.NoticeLang` → compañía → `es`); `ForDriverAsync` (preferencia de su usuario → `Driver.PreferredLang` → compañía → `es`); `ForTenantAsync` (`Tenant.DefaultLangCode` → `es`); `ForAuthEmailAsync` (regla 4). Las lecturas van sin filtros globales y sin seguimiento, por id, así que sirven desde un job sin compañía en el contexto. *Alternativa:* cada servicio con su propia regla (lo que había: tres copias distintas de «cliente, si no compañía»).
6. **(dueño) `PUT /api/v1/me/language`.** Cuerpo `{"lang":"es"|"en"}`. Normaliza mayúsculas y espacios (`" EN "` queda `en`). Con otro valor (vacío, `fr`, `en-US`): 400 «El idioma debe ser «es» (español) o «en» (inglés).» (bilingüe), en `errors.lang`. Sin sesión: 401. Sin permiso especial: cualquier sesión (personal, portal, chofer, aparatos). Va en `MeController`, que ya está excluido de la idempotencia. *Alternativa:* un permiso `me.language` (no se justifica: es la preferencia propia).
7. **(código) La ruta se abre a las sesiones del portal y a la compuerta legal.** El portal tiene prohibido el resto de `/api/v1/me`; solo `/api/v1/me/language` pasa (`PortalScopeRules.MyLanguagePath`). La compuerta de aceptación legal también la deja pasar, porque la pantalla donde se aceptan los textos tiene su selector. *Alternativa:* un endpoint propio del portal.
8. **(dueño) `preferredLang` en `MeDto`, `PortalMeDto`, `TokenPairDto` y `DriverSessionDto`**, con valor `null` cuando no hay elección **(F2b: ya siempre traen `es` o `en`; un valor raro en la columna sale `es` con `PreferredLanguageRules.Pick`)**. Son campos nuevos al final de cada contrato, con valor por omisión: un cliente viejo los ignora. `GET /me` y `GET /portal/me` devuelven el valor normalizado (un valor raro en la columna sale `null` **(F2b: `es`)**).
9. **(F2b: reemplazada por la decisión 29) (dueño) El inicio de sesión y el refresco llenan la columna solo si está vacía y solo si la petición trae idioma.** `RememberIfEmptyAsync` hace un `UPDATE … WHERE PreferredLang IS NULL`: no pisa una elección, ni siquiera si otra petición la llenó en el mismo instante. «Trae idioma» es `ITenantContext.LangFromRequest`: la petición mandó `X-Lang`, `?lang=` o `Accept-Language` con algún valor. Sin eso, el español por omisión **no** se guarda como si fuera elección. Está en el camino común de todos los inicios de sesión (contraseña, MFA, PIN del aparato, portal, chofer, cambio de compañía o de cliente), en `/auth/refresh` y en la renovación de la sesión del chofer, para las sesiones largas que solo se renuevan. *Alternativa:* solo al iniciar sesión (las sesiones largas de aparatos y apps no llenarían nunca la columna).
10. **(dueño) En pantalla manda siempre lo elegido en el dispositivo.** La preferencia del servidor solo se aplica cuando el dispositivo no tiene elección guardada. Cómo lo hace cada pantalla:
    - **`web-app`:** `reconcileLang` al cargar `/me`; al aplicar el idioma del servidor, `setLang` lo guarda como elección local de ese navegador (queda como elección desde ese momento).
    - **`app-cliente` (portal):** `syncLangOnLogin` con el `preferredLang` del inicio de sesión; también lo guarda como elección local. Solo se aplica **al iniciar sesión**, no al reanudar una sesión guardada (el portal usa `PortalMeDto` en otras rutas).
    - **`app-movil`:** `onServerLanguage` al cargar el perfil; lo aplica **sin fijarlo** como elección. Si el dispositivo tiene elección y el servidor tiene otro idioma, se le reenvía el del dispositivo.
    - **`app-almacen`:** `syncLangOnLogin` al entrar con PIN; lo aplica **sin fijarlo** (`applyLangTransient`).
    *Alternativa:* que el servidor mande (descartada por Luis: quien usa una computadora en español y otra en inglés lo sigue haciendo).
11. **(código) Cada cambio con el selector manda una sola llamada, sin bloquear ni mostrar error.** Sin sesión no llama: queda pendiente y se manda al entrar. Si falla la red, queda pendiente (`localStorage` `teikem.lang.pending` en web, `langPending` en el almacén de `app-cliente` y en el kv de `app-almacen`; `app-movil` lo corrige al cargar el perfil comparando con el servidor) y se reintenta en el siguiente cambio o al entrar. Un rechazo 4xx también queda pendiente. *Alternativa:* avisar del fallo (descartado: el idioma de la pantalla ya cambió y no hay nada que la persona pueda hacer).
12. **(código) `app-almacen` no tenía selector de idioma y se creó.** `LanguageSelector` (botones ES / EN) en las dos vistas del login (elegir compañía, elegir usuario) y al pie de la pantalla de inicio, sobre «Cerrar sesión». Se agregaron las llaves `language.*` a `es.json` y `en.json`. Sigue solo en tema claro (excepción vigente). **No se vio en pantalla ni en dispositivo.** *Alternativa:* ponerlo solo en el login o en una pantalla de ajustes.
13. **(dueño) Los seis correos de autenticación, en dos idiomas.** Código de verificación del primer ingreso, restablecer contraseña, cuenta bloqueada, confirmar la computadora, MFA reiniciado e invitación al portal. Mismo contenido, mismos enlaces, mismas vigencias; sin mezcla. El texto está en `AuthEmails` (y `InvitationEmail` para la invitación), funciones puras. En inglés, la fecha sigue como `yyyy-MM-dd HH:mm UTC`.
14. **(dueño) Qué idioma usa cada correo.**

    | Correo | Quién lo provoca | Idioma |
    |---|---|---|
    | Código de verificación | La propia persona | El de su petición |
    | Restablecer contraseña | La propia persona | El de su petición |
    | Cuenta bloqueada | Quien intenta entrar con la cuenta | El de esa petición |
    | Confirmar esta computadora | Quien intenta entrar | El de esa petición |
    | MFA reiniciado | Un administrador | El del destinatario: su preferencia; si no, la de la compañía activa. **Nunca el del administrador** |
    | Invitación al portal | Un administrador | El del invitado (su preferencia); si no, el del cliente (`Client.NoticeLang`); si no, el de la compañía. **Nunca el de quien invita** |

15. **(código) Cuando la persona lo pide para sí misma se usa el idioma de la petición, aunque la petición no traiga idioma.** `ForAuthEmailAsync(Self, …)` devuelve `ForRequest()`: sin cabecera de idioma, español, **aunque la persona tenga guardado inglés**. En una pantalla real la web y las apps mandan el idioma siempre; el caso aplica a una integración o a un `curl`. *Alternativa:* con la petición sin idioma, caer a la preferencia guardada (el cambio va en `LanguageResolver.ForAuthEmailAsync`).
16. **(código) «Cuenta bloqueada» y «Confirmar esta computadora» se tratan como «lo pidió la persona».** Los provoca quien intenta entrar con la cuenta, que puede **no** ser su dueño (alguien probando contraseñas). El correo sale en el idioma de **esa petición**, no en el guardado de la cuenta. Es lo que dice el plan (regla 4: «si la persona los pide para sí misma»); a quien conviene revisarlo es a Luis, porque el dueño de la cuenta puede recibir el aviso en un idioma que no es el suyo. *Alternativa:* tratarlos como «lo dispara otra» (idioma del destinatario).
17. **(código) El navegador del correo de «Confirmar esta computadora» se describe en el idioma del correo.** `TrustedBrowserRules.Describe` devuelve «Chrome en Windows» / «Navegador»; para el correo en inglés, `AuthEmails.BrowserLabel` lo convierte a «Chrome on Windows» / «Browser». La etiqueta guardada en `TrustedBrowser.Label` (y lo que se ve en la lista de computadoras de confianza) **no cambia**. Se hizo en `AuthEmails` y no en `TrustedBrowserRules` porque `MessageCoverageTests` tomaba «Browser» como un mensaje sin traducir. Los nombres de navegador y de sistema no se traducen.
18. **(dueño) El resumen al cliente sale en el idioma del cliente.** `ClientNotificationService.DigestAsync` pide `ForClientAsync(clientId)` una vez por cliente en cada pasada: `Client.NoticeLang` → compañía → `es`. Antes usaba solo el de la compañía. Esto **cambia** lo que recibe hoy un cliente cuyo idioma difiere del de su compañía. *Alternativa:* seguir con el de la compañía (descartado por Luis, decisión 9).
19. **(dueño) El procesador de avisos usa el idioma del destinatario.** Un usuario (destinatario fijo o del evento sin idioma): `ForUserAsync` (su preferencia; si no, la compañía), con memoria por usuario mientras dura el aviso. Correos y teléfonos sueltos: la compañía. El idioma que ya trae el proveedor (por ejemplo el del cliente) se respeta. El idioma de la compañía sigue siendo el de las etiquetas del Registro de avisos y el de las variables que se publican con el aviso.
20. **(código) Un grupo con otro idioma que el de la compañía vuelve a pedir el contenido al proveedor.** Las variables del aviso se publican en el idioma de la compañía; si un grupo va en otro, el proveedor (si el evento lo tiene) las vuelve a armar en el idioma de ese grupo. Sin proveedor, el texto sale con las variables como vienen (en el idioma de la compañía). Los grupos en el idioma de la compañía no cambian. Cuesta una consulta más por grupo en otro idioma. *Alternativa:* publicar las variables en los dos idiomas.
21. **(código) El aviso de alta del consignatario ahora sigue a la compañía.** Antes, `ConsigneeNoticeService` caía a `es` si el cliente no tenía `NoticeLang`, sin mirar a la compañía; ahora usa `ForClientAsync` (cliente → compañía → `es`), igual que la pantalla de ajustes del aviso. El idioma se guarda en cada `ConsigneeNotice.Lang` al encolar. **Cambia** lo que sale para un cliente sin idioma en una compañía en inglés: antes español, ahora inglés.
22. **(código) `ClientDocumentNoticeContent`, `SalesOrderEmailContent` y `PublicTrackingService` usan el resolver** en vez de repetir su propia regla. El seguimiento público usa el idioma que pide la página; si no pide ninguno, `ForClientAsync`.
23. **(F2b: reemplazada por la decisión 30) (dueño) Lo ya guardado y los usuarios existentes.** Los usuarios y choferes que existen quedan en `NULL`: caen al idioma del cliente o de la compañía hasta que la persona inicie sesión (o renueve la sesión) y se les llene. Los textos ya guardados en español se quedan como estaban (esto último sigue igual).
24. **(código) Hecho el resolver, `ForDriverAsync` todavía no lo llama nadie.** El chofer (`Driver.PreferredLang`, y el de su usuario) lo usarán los avisos al chofer en la F4. Hoy no hay pantalla ni endpoint que cambie `Driver.PreferredLang` después de creado **(F2b: el alta de chofer ya lo escribe; el valor ya nunca es `NULL`)**. El chofer con usuario sí guarda el suyo (por `AspNetUsers`).
25. **`ConsigneeMessagingService` pasa por el resolver (corregido).** El aviso por correo al cliente cuando un consignatario le escribe decidía el idioma con `client.NoticeLang == "en"`: un cliente sin idioma recibía español aunque su compañía estuviera en inglés. Ahora usa `ILanguageResolver.ForClientAsync` (cliente → compañía → español); prueba `The_email_to_the_client_follows_the_client_language_then_the_company_language`.
26. **(código) El capítulo del manual es el 60.** El 59 es el de F1. Se ajustó el 59 donde F2 lo dejó desactualizado (secciones 1 y 6).

## Lo que queda fuera de este lote (a propósito)

- **Los demás puntos del plan:** informes programados, CSV y motivos de omisión de avisos (F3); avisos al chofer, comentarios del historial y resultados de importación guardados con clave (F4); nombres sembrados de informes y roles (F5); anuncios (F6); Kemi y la FAQ en inglés (F7); paridad es/en de las pantallas (F8).
- ~~**Los usuarios existentes quedan `NULL`** hasta que inicien sesión: no hay migración de datos que les ponga un idioma.~~ **(F2b: ya no. La sección SQL del 2026-12-02 les pone idioma.)**
- **Lo ya guardado en español se queda en español** (decisión del plan, 6.5).
- **Pantalla o endpoint para cambiar después el idioma del chofer sin usuario** (`Driver.PreferredLang`; se da solo al crearlo, F2b) y para el idioma de la compañía por usuario: no existen todavía.
- ~~**El idioma del cliente (`Client.NoticeLang`) no tiene pantalla del personal.**~~ **(F2b: ya la tiene.** Ficha del cliente → panel «Avisos al cliente» → «Idioma de los avisos», con `clients.update`; el propio cliente lo sigue cambiando en el portal, Ajustes → Avisos a mis consignatarios.)
- **Prueba en emulador o dispositivo de `app-cliente`, `app-movil` y `app-almacen`, y recorrido de Playwright en celular** (ver «Sigue acotado»).
- **Los 2 errores de `eslint` de `app-movil` (`react-hooks/refs`)**, que ya estaban antes.
- **Commit, rama y cherry-pick a `Depot-Implementation`:** sin hacer; la rama la indica el dueño. En producción hay que correr `db-update` (con simulación y respaldo) antes de poner el API.
- **Procesos de prueba:** el API de prueba (puerto 5174, base `TeikemP4web`) y el `vite` (puerto 5175) que dejó la pieza de `web-app` se cerraron y la base se borró.

---

# F2b — Nadie se queda sin idioma, y el personal cambia el idioma del cliente

Fecha: 2026-12-02. Encima de la F2 (mismo día). Alcance: `Diseño/logistica-db-update.sql` (sección nueva al final), servicios de usuarios, choferes, clientes, compañías y acceso al portal, `/me`, `web-app` (cuatro formularios, el panel del cliente y un componente nuevo del kit) y los selectores de `app-almacen` y `app-cliente`. Sin permisos, estatus ni módulos nuevos. Sin endpoints nuevos: campos nuevos en endpoints que ya existían. Las decisiones son de Luis (2026-12-02) y **reemplazan lo de la F2 donde choquen** (por eso arriba hay marcas «(F2b: …)»).

> Este documento lo escribió un agente que **no corrió** build, pruebas, servidores, Playwright ni el smoke: leyó el diff (SQL, servicios, contratos, pantallas), las pruebas, el recorrido `web-app/e2e/f2b-idioma-admin.spec.ts` y miró (con Read) siete capturas `f2b-*` (listadas en «Sigue acotado»). Los resultados de «Cómo se prueba (F2b)» son los que le pasó quien encargó el cierre. El trabajo está **en el árbol de trabajo, sin commit**.

> **Qué cambia para quien lo ponga en producción.**
> 1. Hay que aplicar `db-update` (con simulación y respaldo): la sección del **2026-12-02** al final de `Diseño/logistica-db-update.sql` llena todo idioma vacío y vuelve **obligatorias** `AspNetUsers.PreferredLang`, `Driver.PreferredLang` y `Client.NoticeLang` (`NOT NULL DEFAULT 'es'` con `CHECK` `es`/`en`) y agrega `CK_Tenant_DefaultLangCode`. Solo llena lo vacío: no pisa ningún idioma ya elegido. Idempotente.
> 2. Los usuarios existentes pasan a tener idioma: el del cliente de su portal, el de su compañía predeterminada, el de su primera membresía o español. Sus correos y avisos pueden cambiar de idioma respecto de hoy si antes caían a otro.
> 3. Un valor de idioma inválido (que no sea `es` ni `en`) ahora da **400** en el alta de usuario, invitación, chofer, cliente y compañía, y en el perfil del cliente y los ajustes de la compañía. En los ajustes de la compañía ya no sale «Código de idioma de 2 letras.»
> 4. El inicio de sesión ya no guarda el idioma de la pantalla en la cuenta.

## Mapa de lo construido (F2b)

| Capa | Tablas | Código principal | Endpoints |
|---|---|---|---|
| Datos | `dbo.Tenant`: `DefaultLangCode` a minúsculas o `es` y `CK_Tenant_DefaultLangCode`. `dbo.Client.NoticeLang` `VARCHAR(2) NOT NULL DEFAULT 'es'` (`DF_Client_NoticeLang`) con `CK_Client_NoticeLang`. `dbo.AspNetUsers.PreferredLang` y `dbo.Driver.PreferredLang` `NVARCHAR(2) NOT NULL DEFAULT 'es'` (`DF_AspNetUsers_PreferredLang`, `DF_Driver_PreferredLang`); sus CHECK de la F2 se quitan solo para cambiar la columna y se vuelven a crear con el mismo nombre | Sección «2026-12-02 — Mensajes bilingües: nadie se queda sin idioma» al final de `Diseño/logistica-db-update.sql`; `Client.NoticeLang`, `Driver.PreferredLang` y `ApplicationUser.PreferredLang` ya no admiten `null` (por omisión `es`); mapeo 1:1 en `ClientConfigurations`, `FleetConfigurations` y `TenancyConfigurations` (`IsRequired`) | — |
| Regla de idioma | — | `PreferredLanguageService`: `Optional` (valida el campo opcional: vacío → `null`, `es`/`en` normalizado, otro → 400 `PreferredLanguageRules.InvalidMessage`), `OfTenantAsync`, `ForNewPersonAsync` (explícito → cliente → compañía → `es`), `EnsureAsync` (reemplaza a `RememberIfEmptyAsync`). `LanguageResolver`: solo se actualizó el comentario (la cadena persona → cliente → compañía → `es` queda para un registro que no exista) | — |
| Altas con idioma | — | `UserAdminService.CreateAsync` (`preferredLang`), `DriverService` (`preferredLang`), `PortalUserService.InviteAsync` (`preferredLang`; sin él, `Client.NoticeLang`), `ClientService.CreateAsync` (`noticeLang`; sin él, la compañía), `ProvisioningService` (`defaultLangCode`; el administrador inicial nace con el idioma de la compañía), `IntegrationService` (el usuario de servicio nace con el de la compañía) | `POST /api/v1/users` (`admin.users`), `POST /api/v1/drivers` (`fleet.manage`), `POST /api/v1/clients/{publicId}/portal-users/invite` (`portalusers.manage`), `POST /api/v1/clients` (`clients.create`), `POST /api/v1/platform/tenants` (administrador de la plataforma, AAL2) |
| Idioma del cliente | — | `ClientService`: `UpdateProfileAsync` guarda `noticeLang` (con bitácora del cliente); `ClientDetailDto.NoticeLang` | `PATCH /api/v1/clients/{publicId}/profile` (`clients.update`, módulo `CATALOG`); `GET /api/v1/clients/{publicId}` devuelve `noticeLang` |
| Idioma de la compañía | — | `TenantService.UpdateSettingsAsync`: `defaultLangCode` solo `es`/`en` (vacío = sin cambio) | `PUT /api/v1/tenant/settings` (`admin.tenant`) |
| Sesión | — | `AuthService` (inicio de sesión y refresco) y `AuthService.DriverApp` llaman a `EnsureAsync`; `UserAdminService.GetMeAsync` y `PortalService` usan `PreferredLanguageRules.Pick` (siempre `es`/`en`) | `GET /api/v1/me`, `GET /api/v1/portal/me`, inicio de sesión, refresco y sesión del chofer: `preferredLang` siempre trae valor |
| Kit web | — | `web-app/src/kernel/ui/LangChoice.tsx`: `LangChoice` (selector Español/English), `useLangChoice(defaultLang)` → `{ value, request, setChosen, reset }`, `asLangCode`; exportados en `kernel/ui/index.ts`; sección «Idioma en formularios» en `web-app/KIT.md` | — |
| Pantallas web | — | `UsersTab` (**Nuevo usuario**), `ClientPortalPanel` (**Invitar usuario**, preseleccionado el del cliente), `DriverCreateModal` (**Nuevo chofer**), `NewCompanyModal` y `companyForm.ts` (**Nueva compañía**, `defaultLangCode` por omisión `es`), `ClientNotificationsPanel` (selector «Idioma de los avisos», se guarda al elegir con el `PATCH` del perfil); textos en `es.json` y `en.json`; `openapi.json` y `schema.d.ts` regenerados | — |
| Apps | — | `app-almacen` `LanguageSelector` y `app-cliente` `PreferencesBar`: botones del selector de 44 px de alto como mínimo (antes 40 y 36); `schema.d.ts` regenerados; los `visual-check.cjs` de las dos apps ahora comprueban el selector | — |
| Pruebas | — | `LanguageForEveryoneSqlTests` (nueva); `PreferredLanguageSqlTests` (reescrita) y ajustes a `PreferredLanguageTests`, `AuthEmailsBilingualTests`, `ClientDocumentNoticeContentTests`, `ClientNotificationTests`, `ConsigneeMessagingTests`, `ConsigneeNoticeTests`, `NotificationsSqlTests`; `LangChoice.test.tsx` (nueva) y `ClientNotificationsPanel.test.tsx`; `languagePreference.test.tsx` (`app-almacen`) y `theme.test.tsx` (`app-cliente`); recorrido `web-app/e2e/f2b-idioma-admin.spec.ts` | — |
| Manual | — | Capítulo 60 (es y en) reescrito donde cambió, FAQ «Idioma para todos (F2b)» (es y en), mensaje viejo «Código de idioma de 2 letras.» corregido en el capítulo 01, el capítulo F9 y la FAQ, índices; capturas `f2b-*` en `docs/manual/frontend/img/` | — |

`TenantId` sigue saliendo de la sesión. `estructura.sql` y `seed.sql` no se tocaron: todo va en `logistica-db-update.sql`.

## Cómo se prueba (F2b)

Resultados que pasó quien encargó el cierre (2026-12-02):

| Qué | Resultado |
|---|---|
| `dotnet build` y `dotnet test Teikem.sln` (con SQL Server real) | **7181 pruebas, 0 fallan** (la F2 cerró con 7173) |
| `web-app`: `npm run check` | **Verde** |
| `app-almacen`: `jest` | **833 pruebas pasan** (eran 832) |
| `app-cliente`: `jest` | **306 pruebas pasan** (eran 305) |
| Recorrido `web-app/e2e/f2b-idioma-admin.spec.ts` | No me pasaron el resultado de la corrida. Las capturas que genera existen en `docs/manual/frontend/img/` |
| Correo | No se mandó ninguno (nada de esta fase lo necesita) |

Qué fijan las pruebas nuevas, por el nombre y el contenido de `tests/Teikem.Tests/LanguageForEveryoneSqlTests.cs`:

| Prueba | Qué fija |
|---|---|
| `The_section_fills_every_missing_language_makes_the_columns_not_null_and_running_it_twice_changes_nothing` | La sección SQL llena lo vacío con la cadena de respaldo, deja las columnas `NOT NULL`, no pisa lo elegido y correrla dos veces no cambia nada |
| `A_new_staff_user_takes_the_company_language_unless_one_is_given` | Usuario nuevo: el de la compañía; con `preferredLang`, ese |
| `A_new_driver_takes_the_company_language_unless_one_is_given` | Igual para el chofer |
| `A_new_portal_account_takes_the_client_language_unless_one_is_given` | Cuenta nueva del portal: el del cliente; con `preferredLang`, ese |
| `A_new_client_takes_the_company_language_unless_one_is_given` | Cliente nuevo: el de la compañía; con `noticeLang`, ese |
| `A_new_company_has_a_language_es_by_default_and_its_first_admin_takes_it` | Compañía nueva: `es` por omisión; su primer administrador toma el de la compañía |
| `A_login_with_an_inconsistent_language_takes_the_company_then_the_browser_then_spanish` | El inicio de sesión repara un dato inconsistente: compañía, si no navegador, si no español; un idioma válido no se vuelve a tocar |
| `The_staff_changes_the_client_language_with_clients_update_the_platform_admin_too_and_without_it_403` | `PATCH` del perfil: 200 con `clients.update` (queda en la bitácora del cliente y la ficha lo devuelve a quien solo lee), 403 sin el permiso, 400 bilingüe con `fr` y `en-US`, sin `noticeLang` no cambia, el administrador de la plataforma también puede |

El recorrido de Playwright (`f2b-idioma-admin.spec.ts`, escritorio) cubre: (a) en la ficha del cliente el selector «Idioma de los avisos» sale con el de la compañía, se cambia a English, se guarda con el `PATCH` y se relee tras recargar; (b) «Idioma por defecto» en los ajustes de la compañía se cambia y se guarda; (c) **Nuevo usuario** sin tocar el idioma sale con el de la compañía, el cuerpo del `POST` **no** trae `preferredLang` y el usuario queda con ese idioma en la base; y eligiendo español queda `es`; (d) la misma pantalla con la interfaz en inglés («Language of notices», «Language»). Al final deja la compañía como estaba.

**Sigue acotado** (qué no demuestran):
- Las capturas de `app-almacen` y `app-cliente` salen de los `visual-check.cjs` con un API simulado, no del API real; ninguna de las dos apps se probó en emulador ni en dispositivo.
- Miré con Read: `f2b-cliente-avisos-es-light`, `f2b-cliente-ui-en-light`, `f2b-usuario-nuevo-light`, `f2b-almacen-inicio-es`, `f2b-almacen-login-usuarios-en`, `f2b-cliente-ajustes-es` y `f2b-cliente-ajustes-en`. **No miré** las de tema oscuro, `f2b-compania-es-*`, `f2b-usuario-nuevo-ui-en-*` ni `f2b-cliente-login-*`.
- No hay prueba de pantalla del campo **Idioma** de **Invitar usuario** ni de **Nuevo chofer**, ni de **Nueva compañía** (el recorrido cubre el panel del cliente, los ajustes y **Nuevo usuario**; esos tres solo los cubren las pruebas del servidor y `npm run check`).
- `app-movil` no cambió en la F2b.
- El recorrido lee la base con `sqlcmd` local (ruta, usuario y base fijos por omisión; la base se puede cambiar con `E2E_DB`): solo corre en un entorno que tenga eso, no en el CI de GitHub tal cual.

Para repetirlo a mano (API **sin** llave de Brevo: `scripts/api-para-pruebas.ps1`, con `Auth__Onboarding__Enabled=false`; nunca contra TEST ni producción):

1. `dotnet build Teikem.sln` y `dotnet test tests/Teikem.Tests --filter "FullyQualifiedName~LanguageForEveryone|FullyQualifiedName~PreferredLanguage|FullyQualifiedName~ClientNotification|FullyQualifiedName~NotificationsSql"`.
2. `db-update` sobre una copia de una base con datos de antes de la F2b: ningún `NULL` en `AspNetUsers.PreferredLang`, `Driver.PreferredLang` ni `Client.NoticeLang`; las tres columnas `NOT NULL`. Correrlo otra vez: no cambia nada.
3. `PATCH /api/v1/clients/{publicId}/profile` con `{"noticeLang":"en"}` y un usuario con `clients.update`: 200 y `noticeLang` `en`. Con `fr`: 400 con `errors.noticeLang`. Sin el permiso: 403.
4. `POST /api/v1/users` sin `preferredLang` en una compañía con idioma `en`: el usuario queda `en`. Con `preferredLang` `es`: queda `es`.
5. Web, con el recorrido: `cd web-app && WEB_URL=<web> API_URL=<api de pruebas> npx playwright test f2b-idioma --project=escritorio --no-deps --trace off --workers=1`.

## Decisiones a revisar (F2b)

Siguen la numeración de la F2. «(dueño)» = decisión de Luis del 2026-12-02; «(código)» = lo decidió el código.

27. **(dueño, a) El idioma del cliente lo cambian el cliente y el personal.** El propio cliente en su portal (como ya era; solo roles `CLIENT_ADMIN` y `CLIENT_OPERATOR`) y quien tenga `clients.update` (por plantilla, el administrador de la compañía y el Supervisor de ventas; también el de la plataforma) desde la ficha del cliente (panel «Avisos al cliente», selector «Idioma de los avisos») con `clients.update`, sin permiso nuevo. Va en el `PATCH` del perfil que ya existía (campo `noticeLang`), con registro de auditoría del cliente (Sistema → Seguridad y auditoría). *Alternativa:* un endpoint o un permiso propio (no se justifica: es un campo más de editar el cliente).
28. **(dueño, e) Nadie sin idioma: columnas obligatorias.** `AspNetUsers.PreferredLang`, `Driver.PreferredLang` y `Client.NoticeLang` son `NOT NULL DEFAULT 'es'` con `CHECK` `es`/`en` en minúsculas (`COLLATE Latin1_General_BIN`). *Alternativa:* dejar `NULL` y resolver con la cadena de respaldo (lo de la F2; descartado por Luis).
29. **(dueño, b) El inicio de sesión ya no llena el idioma.** `RememberIfEmptyAsync` (F2) se reemplazó por `EnsureAsync`, que solo repara un dato inconsistente. **(código) El orden de la reparación es compañía de la sesión (o la predeterminada del usuario) → idioma de la petición → español.** La instrucción de Luis dice «si no tiene, se usa el del navegador»; el código pone **primero** la compañía y el navegador después. *Alternativa:* navegador primero (el cambio va en `PreferredLanguageService.EnsureAsync`). Con las columnas obligatorias este camino solo se alcanza con un dato roto a mano; la prueba apaga los CHECK para provocarlo. En pantalla, el idioma elegido en el dispositivo sigue ganando siempre.
30. **(dueño, b) Los usuarios existentes toman el idioma de su compañía** (respaldo en el SQL, en este orden: el cliente de su acceso al portal —el activo primero—, su compañía predeterminada, la compañía de su primera membresía —la predeterminada primero— o `es`). Antes el SQL llena `Client.NoticeLang` con el de la compañía del cliente, así que el primer paso ya lleva el dato bueno. Los choferes toman el de su compañía y las compañías con un valor raro quedan en `es` (`EN` o con espacios se pasa a minúsculas). Solo llena lo vacío. *Alternativa:* dejar a cada quien en español (descartado: la compañía en inglés mandaría correos en español).
31. **(dueño, c) Lo nuevo nace con el idioma de la compañía.** `ForNewPersonAsync`: el que se dio → el del cliente (solo el acceso al portal) → el de la compañía → `es`. Aplica a usuario, chofer, acceso al portal, cliente (compañía), administrador inicial de una compañía nueva y usuario de servicio de una integración. Si el correo ya es de una persona (invitar a quien ya tiene cuenta), **su idioma no se toca**: el campo solo cuenta para una cuenta nueva. *Alternativa:* siempre `es` (lo que daba el `DEFAULT`).
32. **(dueño, d) La compañía siempre tiene idioma.** `Tenant.DefaultLangCode` ya era `NOT NULL`; ahora lleva `CK_Tenant_DefaultLangCode` y el API solo acepta `es`/`en` (en los ajustes, vacío = sin cambio; en el alta de compañía, `es` por omisión). Antes aceptaba cualquier texto de 2 letras (los ajustes) o cualquier cosa en minúsculas (el alta). **(código)** El mensaje viejo «Código de idioma de 2 letras.» ya no sale; su traducción sigue en `Localization/en/system-analytics.json` sin uso (no se quitó). *Alternativa:* dejar abierto a otros idiomas (no hay textos en otros idiomas).
33. **(código) Un campo de idioma sin tocar no se manda.** `useLangChoice` devuelve `request = null` mientras la persona no cambie el selector; los formularios mandan `preferredLang` solo si `request` no es `null` y el servidor pone el de la compañía (o el del cliente). El recorrido lo comprueba (el `POST` de **Nuevo usuario** no trae el campo). *Alternativa:* mandar siempre lo que se ve en el selector (un valor viejo de la compañía en caché podría quedar fijo).
34. **(código) Dónde hay campo «Idioma».** **Nuevo usuario**, **Invitar usuario** (portal), **Nuevo chofer** y **Nueva compañía** (por omisión Español). **Nuevo cliente** no tiene campo en pantalla (el API acepta `noticeLang`; el cliente nace con el de la compañía y se cambia después en su ficha). *Alternativa:* agregarlo también al modal de cliente.
35. **(código) «Idioma de los avisos» se guarda al elegirlo**, sin botón de guardar (un `PATCH` del perfil aparte, no el «Guardar» de las reglas del panel; aviso «Idioma de los avisos guardado.»). Sin `clients.update` el selector sale apagado. *Alternativa:* guardarlo junto con «Guardar» de las reglas.
36. **(código) `preferredLang` de `/me` y `/portal/me` siempre trae valor** (`PreferredLanguageRules.Pick`: un valor raro sale `es`) y `ClientDetailDto.NoticeLang` por omisión `es`. Los contratos no cambiaron de forma: sigue siendo texto.
37. **(código) Los botones del selector de idioma de `app-almacen` y `app-cliente` pasan a 44 px de alto como mínimo** (eran 40 y 36). Es un ajuste de zona táctil aparte del pedido; lo cubren `languagePreference.test.tsx` y `theme.test.tsx`. *Alternativa:* dejarlos como estaban.
38. **(código) D1 corregido: `app-cliente` guarda el idioma elegido antes de entrar** (2026-12-02, encontrado en la auditoría del manual). Antes, `push()` de `app-cliente/src/kernel/i18n/langSync.ts` salía sin hacer nada si no había sesión y no anotaba pendiente; al entrar, `syncLangOnLogin` no veía pendiente y `applyServerLang` no hacía nada porque el aparato ya tenía elección: la cuenta se quedaba con el idioma viejo. Ahora, sin sesión, se anota pendiente (en memoria y en `StoreKeys.langPending`, así sobrevive a cerrar la app) y `syncLangOnLogin` lo manda al servidor al entrar, como `web-app` (`markPending`) y `app-almacen` (`langPending`). Además, la **primera** elección explícita en un aparato nuevo cuenta como cambio aunque coincida con el idioma por omisión (antes no se mandaba), y al guardar con éxito se limpia un pendiente viejo si lo mandado es el idioma vigente. Lo cubre `langSync.test.ts` («sin sesión … lo anota pendiente y lo manda al entrar», «el pendiente … sobrevive a reiniciar la app», «la elección del aparato … se guarda en la cuenta al entrar»). *Alternativa:* no llamar nunca sin sesión y aceptar que la elección previa al login se pierde (descartado: el manual ya prometía «si todavía no ha entrado, se guarda al entrar»).
39. **(revisión) El capítulo 60 del manual (es y en) y sus secciones de la FAQ se auditaron contra el código el 2026-12-02.** Se corrigió: la ruta del portal para el idioma del cliente (Ajustes → «Mis consignatarios» → «Ver mis consignatarios» → «Idioma de los avisos», `PUT /api/v1/portal/consignee-notices`), que solo la cambian los roles de portal `CLIENT_ADMIN` y `CLIENT_OPERATOR` (403 «Su rol en el portal es de solo consulta…» a los demás) y su mensaje de 400 propio («Indique el idioma de los avisos…»), que `clients.update` también lo trae la plantilla `SalesSupervisor`, los nombres reales de los campos y botones («Idioma por defecto», «Guardar cambios», «Nuevo cliente» en la lista de clientes), que el cambio del cliente va a la auditoría (Sistema → Seguridad y auditoría, `admin.audit`) y no a un panel de bitácora en la ficha, que la web solo fija el idioma de la cuenta como elección propia si es distinto del que ya tenía el navegador, que «¿Cómo va mi orden?» sigue el idioma de la pantalla de quien la abre, los valores por omisión al crear (compañía nueva = `es`), que el correo de verificación reiniciada solo sale para el personal y que «{consignatario} le escribió» sale en el idioma del cliente.

## Lo que queda fuera de este lote (F2b)

- **Cambiar después el idioma de un chofer sin usuario, o el de otra persona:** no hay pantalla ni endpoint. El idioma de una persona solo lo cambia ella (`PUT /me/language`); al crearla se le puede dar uno.
- **Campo «Idioma» en el modal «Nuevo cliente»:** no se agregó (decisión 34).
- **`app-movil`:** no se tocó. **Prueba en emulador o dispositivo** de las apps y recorrido de Playwright en celular: sin hacer.
- **Prueba de pantalla de «Invitar usuario», «Nuevo chofer» y «Nueva compañía»** (ver «Sigue acotado»).
- **Quitar la llave de traducción «Código de idioma de 2 letras.»**, que ya nadie usa.
- **Las fases F3 a F8 del plan** no se tocaron.
- **Commit, rama y cherry-pick a `Depot-Implementation`:** sin hacer; la rama la indica el dueño. En producción, `db-update` con simulación y respaldo antes de poner el API.
