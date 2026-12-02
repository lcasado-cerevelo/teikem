# Mensajes bilingües, Fase F2 — Idioma preferido guardado, correos de autenticación y avisos en el idioma de quien los lee: qué se construyó y decisiones a revisar

Fecha: 2026-12-02. Alcance: plataforma y seguridad (inicio de sesión, `/me`), portal del cliente, choferes, avisos al cliente y procesador de avisos; las cuatro pantallas (`web-app`, `app-cliente`, `app-movil`, `app-almacen`). Sin permisos, estatus ni módulos nuevos. Un endpoint nuevo (`PUT /api/v1/me/language`) y dos columnas nuevas. Fuente funcional: `docs/plan-mensajes-bilingues.md`, secciones 2 (decisiones de Luis), 6.2-1 (correos de autenticación) y 6.4 (regla «¿quién va a leer esto?»). Las fases F3 a F8 del plan no se tocaron.

> Este documento lo escribió un agente que **no corrió** build, pruebas, servidores, Playwright ni el smoke: leyó el diff, los archivos nuevos, las pruebas y los reportes de las piezas (P1 base, P2 correos, P3 resumen y avisos, P4 web, app-cliente, app-movil y app-almacen). Los resultados de «Cómo se prueba» son los que le pasó quien encargó el cierre, más lo que las piezas reportaron. Solo miró (con Read) las dos capturas del recorrido de web. Donde el código difiere del plan, manda el código y se dice abajo. El trabajo está **en el árbol de trabajo, sin commit** (encima de `1b59446`).

> **Qué cambia para quien lo ponga en producción.**
> 1. Hay que aplicar `db-update`: agrega la columna `PreferredLang` a `AspNetUsers` y a `Driver` (sección «Mensajes bilingües F2 (P1)» al final de `Diseño/logistica-db-update.sql`; solo agrega, idempotente).
> 2. Cada inicio de sesión (y cada renovación) guarda el idioma de la pantalla en la cuenta **si estaba vacío**. Nada pisa una elección previa.
> 3. Los seis correos de autenticación salen en español o en inglés, completos, en el idioma de quien los va a leer. Con la interfaz en español nada cambia en el texto de los correos.
> 4. Los resúmenes al cliente y los avisos del procesador salen en el idioma del destinatario. Un cliente con idioma en inglés, en una compañía en español, ahora recibe su resumen en inglés (antes salía en el de la compañía).
> 5. `app-almacen` ahora tiene selector de idioma (antes no tenía).

## Mapa de lo construido

| Capa | Tablas | Código principal | Endpoints |
|---|---|---|---|
| Idioma guardado | `dbo.AspNetUsers.PreferredLang NVARCHAR(2) NULL` con `CK_AspNetUsers_PreferredLang`; `dbo.Driver.PreferredLang NVARCHAR(2) NULL` con `CK_Driver_PreferredLang`. Los CHECK aceptan solo `es` o `en` en minúsculas (`COLLATE Latin1_General_BIN`). `AspNetUsers` cubre al personal, a los usuarios del portal y a los choferes que entran con usuario; `Driver`, al chofer sin usuario | `ApplicationUser.PreferredLang` (`[NotAudited]`: cambia con cada selector), `Driver.PreferredLang` (con bitácora), `PreferredLanguageRules` (`Normalize`, `Pick`, `InvalidMessage`), mapeo 1:1 en `TenancyConfigurations` y `FleetConfigurations`, sección SQL del 2026-12-02 | — |
| Guardar y leer | — | `PreferredLanguageService` (`SetMineAsync`, `RememberIfEmptyAsync`), contratos `PreferredLanguageRequest`/`PreferredLanguageDto`; `preferredLang` en `MeDto`, `PortalMeDto`, `TokenPairDto` y `DriverSessionDto`; `ITenantContext.LangFromRequest` (lo llena `TenantContextMiddleware.RequestCarriesLang`) | `PUT /api/v1/me/language` (cuerpo `{"lang":"es"\|"en"}`; 200 `{"lang":…}`); `GET /api/v1/me`, `GET /api/v1/portal/me`, inicio de sesión, refresco y sesión del chofer devuelven `preferredLang` |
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

## Cómo se prueba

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
| `PreferredLanguageSqlTests` | Las columnas existen como `NVARCHAR(2)` nulas y los CHECK rechazan mayúsculas y otros valores; correr la sección dos veces no cambia nada; el primer inicio de sesión guarda el idioma de la pantalla y los siguientes no lo pisan; una elección previa nunca se pisa y una petición sin idioma no guarda nada; el refresco llena un idioma vacío y respeta el existente; `PUT /me/language` guarda `es` y `en`, rechaza otros valores en los dos idiomas y exige sesión; `/me` devuelve lo guardado |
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
5. Iniciar sesión con una cuenta sin idioma guardado y con `Accept-Language: en`: la respuesta trae `preferredLang` `en` y `GET /me` lo confirma. Iniciar sesión otra vez con `Accept-Language: es`: sigue `en`.
6. Web, con el recorrido: `cd web-app && WEB_URL=http://localhost:5175 API_URL=http://localhost:5174 npx playwright test mensajes-p4 --project=escritorio --no-deps --trace off --workers=1` (API de pruebas sin Brevo en el puerto 5174).
7. Correos sin Brevo: sacar los enlaces por el API con `Portal:ReturnInviteTokenInResponse` y `Auth:TrustedBrowsers:ReturnLinkInResponse` (solo desarrollo); el texto de cada correo se revisa en `AuthEmailsBilingualTests`. **No** se mandan correos de prueba.

## Decisiones a revisar

Cada una dice qué se hizo y la alternativa. Las marcadas «(dueño)» vienen de las decisiones de Luis del 2026-12-02 en el plan; las marcadas «(código)» difieren del plan o lo completan.

1. **(dueño) La columna es de la persona, no de la compañía.** `PreferredLang NVARCHAR(2) NULL` con CHECK en `AspNetUsers` (personal, usuarios del portal y choferes con usuario) y en `Driver` (chofer sin usuario). *Alternativa:* una tabla de preferencias por compañía (descartada: los correos previos al inicio de sesión no saben la compañía).
2. **(código) Los CHECK exigen minúsculas** (`COLLATE Latin1_General_BIN`), para que `ES` o `En` no entren por una vía que no pase por `Normalize`. *Alternativa:* CHECK sin colación (la base de datos no distingue mayúsculas y las dejaría pasar).
3. **(código) `ApplicationUser.PreferredLang` va `[NotAudited]`.** Cambia con cada selector y llenaría la bitácora. En `Driver` sí lleva bitácora (solo un administrador lo cambiaría, y todavía no hay pantalla ni endpoint para hacerlo). *Alternativa:* auditar los dos.
4. **(código) Se escribe con un `UPDATE` dirigido a la columna**, sin pasar por Identity, sin tocar `ConcurrencyStamp` ni la bitácora (igual que `LastLoginUtc`). Así cambiar el idioma no choca con otra edición del usuario ni con el sello de seguridad.
5. **(dueño) `ILanguageResolver` con la regla «¿quién va a leer esto?» (6.4).** Un solo lugar decide: `ForRequest` (lo lee quien hace la petición); `ForUserAsync` (su preferencia → `Client.NoticeLang` si se pasa el cliente → idioma de la compañía → `es`); `ForClientAsync` (`Client.NoticeLang` → compañía → `es`); `ForDriverAsync` (preferencia de su usuario → `Driver.PreferredLang` → compañía → `es`); `ForTenantAsync` (`Tenant.DefaultLangCode` → `es`); `ForAuthEmailAsync` (regla 4). Las lecturas van sin filtros globales y sin seguimiento, por id, así que sirven desde un job sin compañía en el contexto. *Alternativa:* cada servicio con su propia regla (lo que había: tres copias distintas de «cliente, si no compañía»).
6. **(dueño) `PUT /api/v1/me/language`.** Cuerpo `{"lang":"es"|"en"}`. Normaliza mayúsculas y espacios (`" EN "` queda `en`). Con otro valor (vacío, `fr`, `en-US`): 400 «El idioma debe ser «es» (español) o «en» (inglés).» (bilingüe), en `errors.lang`. Sin sesión: 401. Sin permiso especial: cualquier sesión (personal, portal, chofer, aparatos). Va en `MeController`, que ya está excluido de la idempotencia. *Alternativa:* un permiso `me.language` (no se justifica: es la preferencia propia).
7. **(código) La ruta se abre a las sesiones del portal y a la compuerta legal.** El portal tiene prohibido el resto de `/api/v1/me`; solo `/api/v1/me/language` pasa (`PortalScopeRules.MyLanguagePath`). La compuerta de aceptación legal también la deja pasar, porque la pantalla donde se aceptan los textos tiene su selector. *Alternativa:* un endpoint propio del portal.
8. **(dueño) `preferredLang` en `MeDto`, `PortalMeDto`, `TokenPairDto` y `DriverSessionDto`**, con valor `null` cuando no hay elección. Son campos nuevos al final de cada contrato, con valor por omisión: un cliente viejo los ignora. `GET /me` y `GET /portal/me` devuelven el valor normalizado (un valor raro en la columna sale `null`).
9. **(dueño) El inicio de sesión y el refresco llenan la columna solo si está vacía y solo si la petición trae idioma.** `RememberIfEmptyAsync` hace un `UPDATE … WHERE PreferredLang IS NULL`: no pisa una elección, ni siquiera si otra petición la llenó en el mismo instante. «Trae idioma» es `ITenantContext.LangFromRequest`: la petición mandó `X-Lang`, `?lang=` o `Accept-Language` con algún valor. Sin eso, el español por omisión **no** se guarda como si fuera elección. Está en el camino común de todos los inicios de sesión (contraseña, MFA, PIN del aparato, portal, chofer, cambio de compañía o de cliente), en `/auth/refresh` y en la renovación de la sesión del chofer, para las sesiones largas que solo se renuevan. *Alternativa:* solo al iniciar sesión (las sesiones largas de aparatos y apps no llenarían nunca la columna).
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
23. **(dueño) Lo ya guardado y los usuarios existentes.** Los usuarios y choferes que existen quedan en `NULL`: caen al idioma del cliente o de la compañía hasta que la persona inicie sesión (o renueve la sesión) y se les llene. Los textos ya guardados en español se quedan como estaban.
24. **(código) Hecho el resolver, `ForDriverAsync` todavía no lo llama nadie.** El chofer (`Driver.PreferredLang`, y el de su usuario) lo usarán los avisos al chofer en la F4. Hoy no hay pantalla ni endpoint que escriba `Driver.PreferredLang`: la columna y la regla existen, el valor sale siempre `NULL` para el chofer sin usuario. El chofer con usuario sí guarda el suyo (por `AspNetUsers`).
25. **`ConsigneeMessagingService` pasa por el resolver (corregido).** El aviso por correo al cliente cuando un consignatario le escribe decidía el idioma con `client.NoticeLang == "en"`: un cliente sin idioma recibía español aunque su compañía estuviera en inglés. Ahora usa `ILanguageResolver.ForClientAsync` (cliente → compañía → español); prueba `The_email_to_the_client_follows_the_client_language_then_the_company_language`.
26. **(código) El capítulo del manual es el 60.** El 59 es el de F1. Se ajustó el 59 donde F2 lo dejó desactualizado (secciones 1 y 6).

## Lo que queda fuera de este lote (a propósito)

- **Los demás puntos del plan:** informes programados, CSV y motivos de omisión de avisos (F3); avisos al chofer, comentarios del historial y resultados de importación guardados con clave (F4); nombres sembrados de informes y roles (F5); anuncios (F6); Kemi y la FAQ en inglés (F7); paridad es/en de las pantallas (F8).
- **Los usuarios existentes quedan `NULL`** hasta que inicien sesión: no hay migración de datos que les ponga un idioma.
- **Lo ya guardado en español se queda en español** (decisión del plan, 6.5).
- **Pantalla o endpoint para el idioma del chofer sin usuario** (`Driver.PreferredLang`) y para el idioma de la compañía por usuario: no existen todavía.
- **El idioma del cliente (`Client.NoticeLang`) no tiene pantalla del personal:** lo cambia el propio cliente en el portal (Ajustes → Avisos a mis consignatarios → «Idioma de los avisos»). Si queda vacío, vale el de la compañía (Sistema → Ajustes de la compañía → General → «Idioma por defecto»).
- **Prueba en emulador o dispositivo de `app-cliente`, `app-movil` y `app-almacen`, y recorrido de Playwright en celular** (ver «Sigue acotado»).
- **Los 2 errores de `eslint` de `app-movil` (`react-hooks/refs`)**, que ya estaban antes.
- **Commit, rama y cherry-pick a `Depot-Implementation`:** sin hacer; la rama la indica el dueño. En producción hay que correr `db-update` (con simulación y respaldo) antes de poner el API.
- **Procesos de prueba:** el API de prueba (puerto 5174, base `TeikemP4web`) y el `vite` (puerto 5175) que dejó la pieza de `web-app` se cerraron y la base se borró.
