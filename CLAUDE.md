# Teikem — reglas del proyecto (las hereda todo agente)

> ## ⛔ EN PRODUCCIÓN DESDE 2026-10-09
> - **`Diseño/logistica-db-estructura.sql` y `Diseño/logistica-db-seed.sql` están CONGELADOS: no se editan, jamás.** Un cambio de estructura **o de datos** va en el archivo **`Diseño/logistica-db-update.sql`** (UN solo archivo para estructura y datos, **idempotente**; se agrega al final) (ver [Diseño/logistica-db-update.sql](Diseño/logistica-db-update.sql)). `FrozenSqlTests` falla si se tocan.
> - **Recrear la base (`db-reset`, `scripts/recrear-base*.ps1`) está PROHIBIDO fuera de desarrollo.** En producción solo `db-update` (con simulación y respaldo).
> - **REGLA DEL DUEÑO — RAMAS (2026-10-11): se trabaja únicamente en la rama que el dueño indique en la sesión.** Si no la indica, se le pregunta antes de escribir nada, aunque el entorno asigne otra. **Nunca se crean ramas (locales ni remotas) ni PR sin su orden expresa.** Esta regla no nombra ninguna rama a propósito: dos sesiones pueden trabajar en ramas distintas a la vez, y la rama de cada una se dice en su conversación, no en este archivo.
> - **REGLA DEL DUEÑO — CORREO (2026-10-26): ningún agente, subagente ni sesión de Claude usa Brevo.** Ni para mandar correos de prueba, ni con la llave puesta, ni para «comprobar» nada: Brevo lo usa **solo el dueño**. Hay una cuota de **300 correos al día** (plan gratis) y se agotó el 2026-10-24 por recorridos automáticos con la llave real; los correos de prueba que llegan al buzón del dueño son un daño real. Concretamente:
>   - **Todo API que se levante para probar lleva la llave de Brevo vacía**: `scripts/api-para-pruebas.ps1` (o, a mano, quitar `Brevo__ApiKey` del proceso). **Ojo:** `Brevo__ApiKey` es una **variable de usuario de Windows**, así que cualquier API que arranque desde una terminal normal, desde Visual Studio, desde `.claude/launch.json` (`preview_start` «api») o con `dotnet run` **hereda la llave real** y mandaría correo de verdad. No levantar un API así.
>   - **No correr Playwright (`web-app/e2e`), `scripts/smoke*.sh` ni ninguna prueba de extremo a extremo** contra un API que tenga el correo configurado (`e2e/globalSetup.ts` ya se niega); y nunca contra TEST ni producción.
>   - **No llamar a la API de Brevo** (enviar, ni leer cuenta, remitentes o bitácoras) con la llave del dueño sin que él lo pida en esa sesión. Si una prueba necesita ver un correo, se usa un buzón local (Mailpit) o se le pide al dueño que lo mire.
>   - Las invitaciones, avisos y confirmaciones que dispara un flujo (invitar al portal, reenviar, «confirmar computadora», avisos a clientes) mandan correo igual que cualquier otro: en pruebas se sacan por el API con `Portal:ReturnInviteTokenInResponse` / `Auth:TrustedBrowsers:ReturnLinkInResponse` (solo en desarrollo) y **sin** llave de Brevo.
>   - En TEST todo correo a direcciones que no sean `@cerevelo.com` se desvía a `teikem@cerevelo.com` (`Email:RedirectTo`): eso es por diseño, no un error; no se «arregla» agregando dominios reales a las excepciones.

Plataforma de logística multi-tenant. Backend .NET 8 (ASP.NET Core + EF Core 8 + SQL Server). La referencia única de
funcionalidad es `Diseño/logistica-funcionalidades-maestro.md`; el esquema vive en `Diseño/logistica-db-estructura.sql`
y `Diseño/logistica-db-seed.sql`. Se construye por lotes (ver `docs/lote1-decisiones.md` para el formato de cierre de un lote).

## Convenciones que no se rompen
- **`TenantId` sale del principal (JWT `tid`), nunca del request.** Toda entidad con `TenantId` implementa `ITenantScoped`
  (o `IOptionallyTenantScoped` si `NULL` = global) y recibe el filtro global de `TeikemDbContext` automáticamente.
- **Defensa en profundidad**: filtro de tenant (datos) + `[RequirePermission("recurso.accion")]` (acción) + resolver de
  pertenencia `IOwnedEntityResolver` (recurso) para asociaciones polimórficas (`ContactPoint`, `CustomFieldValue`).
- **Catálogos por FK, nunca strings sueltos**: valores de clasificación en `LookupCode` (`Entity` + `InternalCode`),
  estatus en `StatusCode`. Etiquetas multilingües en JSON `{"es":..,"en":..}` resueltas con `MultilingualText`.
  Ids de catálogo se resuelven con `ILookupCache` (LookupCode) o consultando `db.StatusCodes` (StatusCode); no se hardcodean.
- **Cambios de estatus solo vía `StatusService.TransitionAsync`** (valida etapa activa, entradas laterales, escribe
  `EntityStatusHistory`, dispara `IStatusTransitionEffect`). Acciones por estatus se guardan con `StatusService.EnsureAllowedAsync`.
- **Auditoría automática**: entidades con `[AuditEntity("CODIGO_ENTITYTYPE")]` generan `AuditLog` desde el interceptor.
  Secretos con `[SensitiveData]`; timestamps técnicos con `[NotAudited]`. Eventos de acceso van a `ISecurityEventWriter`.
- **Soft delete (`IsActive = 0`), nunca DELETE** de registros con historial. PK `INT IDENTITY` + `PublicId` para exposición externa.
- **Scripts SQL — CONGELADOS desde la producción (2026-10-09)**: `Diseño/logistica-db-estructura.sql` y `Diseño/logistica-db-seed.sql` **no se
  editan nunca** (la prueba `FrozenSqlTests` lo impide). Todo cambio —estructura **y datos**— va en **UN solo archivo**, `Diseño/logistica-db-update.sql`
  (junto a los originales), **idempotente**: cada cambio es una sección nueva AL FINAL con su fecha (`COL_LENGTH`/`OBJECT_ID` para estructura,
  `MERGE`/`IF NOT EXISTS` para datos; las secciones ya publicadas no se reescriben). `db-init` y `db-update` lo aplican solo, después de estructura y
  seed. Nada de migraciones EF ni de otros scripts. Las entidades se mapean 1:1 en `src/Teikem.Infrastructure/Persistence/Configurations`.
- **Recrear la base está PROHIBIDO fuera de desarrollo**: `db-reset` (el API lo rechaza si el ambiente no es Development) y
  `scripts/recrear-base.ps1` / `recrear-base-depot.ps1` solo se corren en la máquina de desarrollo, contra una base local. Jamás en producción.
- **Rama `Depot-Implementation`**: es lo que se pone en producción para Advance Depot (base, API, web y app) y se usa para darle soporte a su operación. Los cambios que van a producción llegan aquí con `cherry-pick -x` desde `master` o se hacen directamente cuando el dueño lo indique. Las reglas de SQL congelado de arriba aplican en todas las ramas.
- **Permiso nuevo = también propagarlo a los roles YA clonados** en la misma sección de `Diseño/logistica-db-update.sql`: el `PermissionSeeder` solo propaga a los roles de cada compañía los códigos que son nuevos para la plantilla *en su corrida*, y si el SQL ya los puso antes, no llegan (pasó con `warehouse.transfer`/`warehouse.adjust`, 2026-10-10: el aparato no mostraba Transferir ni Ajustar). Solo agregar, nunca quitar.
- **Permisos sembrados desde código** en `PermissionCatalog` (y espejados en el seed). Módulos por tenant: los endpoints
  de un módulo llevan `[RequireModule(ModuleKeys.X)]`.
- **Fuentes de datos para vistas/indicadores/gráficos**: cada módulo registra sus `IDataSource` en `DependencyInjection`
  (clave = código `EntityType`), con `DateField` si representa actividad de un período.
- **Excepciones de dominio** (`NotFoundException`, `ValidationException`, `ConflictException`, `StatusRuleException`,
  `ForbiddenException`) → el middleware las traduce a ProblemDetails. Los servicios devuelven DTOs de `Contracts/`.
- Identificadores en inglés (como el SQL); comentarios, documentos, mensajes de error y commits en español.

- **Kemi del portal del cliente solo sabe lo que el cliente puede ver** (Lote 218): un capítulo del manual o una sección de la FAQ que describe el portal/app del cliente lleva el comentario `<!-- kemi:portal -->` (en la FAQ, justo debajo del «## »; en un capítulo, en cualquier línea); un apartado o pregunta con `<!-- kemi:staff -->` adentro se queda fuera del portal. **Lo que no se marca no llega al cliente.** Lo compartido de Kemi vive en `shared/kemi/` (lo usan `web-app` y `app-cliente`): un solo cerebro (`KemiBrain`) para la IA futura. Detalle en `docs/manual/46-kemi.md`.
- **Todo capítulo nuevo del manual lleva su versión en `docs/manual/en`** (mismo nombre, mismos encabezados, filas de tabla, imágenes y marcadores; en la FAQ, cada pregunta entera en negritas y sola en su línea) y la compuerta de paridad (`cd web-app && npm run check:parity`, también dentro de `npm run check`) lo vigila; después `npm run help:index` regenera los cuatro índices de Kemi (personal y portal, español e inglés) y se guardan con el manual (F7, ver `docs/mensajes-f7-decisiones.md`).
- **Manual funcional obligatorio por lote** en `docs/manual/`: un capítulo por módulo (`docs/manual/NN-<modulo>.md`) escrito para el
  usuario final y el soporte: cada funcionalidad (qué hace, quién puede: permiso y módulo, cómo se usa: pantalla/endpoint),
  campos y validaciones con el **mensaje de error exacto y el código HTTP**, estatus y transiciones (de → a, quién, efectos,
  qué bloquea), y casos frecuentes. Las preguntas y respuestas se acumulan en `docs/manual/faq.md` (cada mensaje de error
  del lote aparece ahí con qué hacer). Índice en `docs/manual/README.md`. Un lote no se cierra sin su capítulo y su FAQ.

## Estructura
- `src/Teikem.Domain`: entidades, constantes de catálogo, `PermissionCatalog`.
- `src/Teikem.Infrastructure`: DbContext, configuraciones, interceptores, runner SQL, DSL, motor de análisis, servicios, seeders.
- `src/Teikem.Api`: Program, policies (`[RequirePermission]`, `[RequireModule]`, `[RequireAal2]`), middleware, controladores `/api/v1/*`.
- `tests/Teikem.Tests`: pruebas unitarias xunit de lógica pura.
- `scripts/smoke.sh`: prueba de humo end-to-end; `.github/workflows/ci.yml`: build + test + db-init + smoke con SQL Server 2022.

## Frontend web (`web-app/`)
- React 18+ con TypeScript y Vite; cliente del API **generado** desde `web-app/openapi.json` (`npm run api:types`); nunca DTOs a mano.
- El contrato del kit y los patrones de pantalla están en `web-app/KIT.md`: quien construye una pantalla lee ese archivo, no el núcleo.
- Textos de interfaz con `t('clave')` en `src/kernel/i18n/{es,en}.json`; identificadores en inglés; comentarios en español.
- Permisos y módulos siempre con `<Can perm>` / `<ModuleGate module>` usando los códigos exactos del API.
- **Ordenar una tabla paginada por el servidor ordena TODO lo que dice el filtro**, no solo la página en pantalla (`DataTable` lee la consulta completa con `exportRows`, **sin tope de cantidad**, y ordena y pagina ahí): toda tabla paginada por el servidor debe llevar `exportRows`.
- **REGLA DEL DUEÑO — PANTALLAS (2026-11-12): todo pedido que toque una pantalla se cierra corriendo el recorrido de Playwright (`web-app/e2e`) y MIRANDO la captura** (abrirla con Read), midiendo lo que importa (alto de filas, tamaño de miniaturas, sin scroll horizontal) y comprobando que se vea **bien y decente**. `tsc`, lint y pruebas de componentes no bastan: en el Lote 240 una clase `empty` heredó el `min-height: 220px` global de `base.css` y la fila de la lista de productos quedó de ~230 px; el dueño lo vio antes que el agente. Si no queda bien, se arregla o se quita (nunca se entrega feo). Usar clases con prefijo propio (no `empty`, `card`, `row`…). El API de pruebas va SIN correo (ver regla de Brevo) y con `Auth__Onboarding__Enabled=false`; nunca el API real del dueño.
- **Todo texto visible va con `t('clave')` y existe en español y en inglés** (Mensajes bilingües F8, 2026-12-03): nada de texto escrito directo en el código —tampoco `placeholder`, `title`, `aria-label`, avisos ni PDF—. Lo vigilan la prueba de paridad es/en y el escáner de literales de cada app (`web-app/src/kernel/i18n/{parity,literals}.test.ts`; los equivalentes en `app-cliente`, `app-almacen` y `app-movil`, `npm run test:i18n`); una excepción legítima se declara en la prueba con su porqué. Detalle en `docs/manual/66-paridad-de-idiomas-del-frontend.md`.
- **REGLA DEL DUEÑO — FECHAS (2026-12-11): todo campo de fecha (y de hora) en CUALQUIER pantalla (web, app del vendedor, aparato de almacén, portal del cliente, páginas públicas) lleva un CALENDARIO (selector de fecha) además de poder escribirse; nunca un cuadro de texto «Año-mes-día» solo.** Web: el selector de fecha del kit (`DateInput`/`<input type="date">` con la fecha en el formato de la compañía); apps móviles: el selector nativo de fecha (`@react-native-community/datetimepicker` o el que ya use la app) con el mismo formato y validación. **El calendario es un ÍCONO dentro o junto al campo (nunca un botón con la palabra «Calendario»), y tocar el campo cuando está vacío abre el calendario.** Quien construya o toque una pantalla con una fecha revisa que lo cumpla y lo cubre con una prueba; una excepción legítima se declara con su porqué. (Pasó en «Nuevo pedido» de `app-movil`: «Fecha requerida» era un texto libre.)
- **Todas las pantallas (web, apps, portales y páginas públicas) tienen tema CLARO y OSCURO y los idiomas español (por omisión) e inglés, cada uno con su selector visible y recordado** (decidido por Luis, 2026-10-17). Los colores salen de la paleta del tema (nunca fijos) y el contraste de los pares texto/fondo cumple WCAG AA (lo vigila una prueba); los textos van con `t('clave')` en es y en. **Excepción decidida por Luis (2026-10-17): `app-almacen` (los aparatos de almacén) se queda solo en tema claro.** Si hay algo que decidir, se le pregunta a Luis.
- **Todo campo de contraseña o PIN lleva el ojito para verlo y, en la web, el aviso «Las mayúsculas están activadas»** (Lote 219, pedido de Luis): en `web-app` se usa `PasswordBox` (el `TextInput type="password"` del kit ya lo trae), en `app-cliente` `PasswordField` y en `app-movil` `FormInput`/`PasswordInput`; nunca un `<input type="password">` o `secureTextEntry` sueltos. Recuperar la contraseña por correo **nunca se salta el MFA** (lo exige el servidor).
- Full responsive (360 px en adelante), sin scroll horizontal de página; convenciones de interfaz del documento maestro (ordenar columnas, buscador libre `QBox`, chips sin envolver, idioma sin reiniciar).
- Compuerta antes de cualquier revisión: `npm run check` (tipos generados, tsc, oxlint, vitest, build). Recorridos Playwright en `web-app/e2e` contra el API real. **Nunca contra un API con correo real (Brevo)**: una corrida manda cientos de correos y agota el tope diario de la cuenta (pasó el 2026-10-24); `e2e/globalSetup.ts` se niega a correr si el API lo tiene configurado, y `scripts/api-para-pruebas.ps1` levanta uno sin correo (`E2E_ALLOW_REAL_EMAIL=1` solo si de verdad se quiere correo real).
- Cierre de un lote de frontend: `docs/frontend/loteFN-decisiones.md` + capítulo del manual de pantallas en `docs/manual/frontend/` con capturas.

## Cómo verificar
```
docker compose up -d sqlserver          # o, sin Docker (contenedor de Claude Code): scripts/dev-sqlserver.sh
dotnet build Teikem.sln && dotnet test Teikem.sln
dotnet run --project src/Teikem.Api -- db-init
dotnet run --project src/Teikem.Api &  scripts/smoke.sh http://localhost:5000
cd web-app && npm ci && npm run check && npx playwright test   # frontend (API arriba en :5000)
```
Si el entorno no puede descargar el SDK (hosts bloqueados), el árbitro es el CI de GitHub Actions al hacer push.
Un lote no se da por terminado sin CI verde, sin `docs/loteN-decisiones.md` (qué se construyó, cómo se probó, decisiones a revisar)
y sin su capítulo del manual funcional + FAQ en `docs/manual/`.
