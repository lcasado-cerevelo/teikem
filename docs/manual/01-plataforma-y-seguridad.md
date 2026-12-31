# Capítulo 01 — Plataforma y seguridad (Lote 1)

Este capítulo cubre lo que el Lote 1 deja construido: acceso y sesión, doble factor (MFA), mi perfil, usuarios
y roles del tenant, listas, estatus, puntos de contacto, campos personalizados, vistas/indicadores/gráficos
(análisis), auditoría y seguridad, módulos por tenant, configuración de la compañía y administración de
plataforma.

Convenciones de esta guía:
- Cada acción indica el **permiso** exacto que exige (formato `recurso.accion`) y, si aplica, el **módulo**
  que debe estar encendido para el tenant.
- Los mensajes de error citados son el texto exacto que devuelve la API (`title` del error). El código HTTP va
  junto al mensaje.
- Toda respuesta de error tiene esta forma (JSON):
  ```json
  { "type": "https://teikem.app/errors/<code>", "title": "<mensaje>", "status": <http>, "code": "<code>", "errors": null, "correlationId": "<guid>" }
  ```
  El `correlationId` también viene en la cabecera de respuesta `X-Correlation-Id`; sirve para buscar la acción
  en auditoría/seguridad.

---

## 1. Acceso y sesión

### 1.1 Inicio de sesión

Qué hace: valida correo y contraseña; si el usuario tiene más de una compañía activa sin una marcada como
default, o si el llamado no indica `tenantId`, puede pedir que se elija compañía; si el tenant exige MFA o el
usuario ya lo tiene activo, pide el segundo factor antes de emitir tokens.

Quién puede: cualquier usuario interno activo (`UserKind = INTERNAL`). Los usuarios de portal no pueden entrar
por aquí.

Cómo se usa: `POST /api/v1/auth/login`
```json
{ "email": "admin@teikem.local", "password": "Teikem_Admin_2026!", "deviceInfo": "smoke" }
```
Respuesta con `status`: `ok` (incluye `tokens`), `mfa_required` (incluye `mfaChallengeToken` como Bearer para
el paso 2). Si el usuario pertenece a varias compañías y no manda `tenantId`, **no se le pregunta** (desde 2026-09-30): entra
a su compañía predeterminada; si ya no es miembro de ella, a la membresía marcada como predeterminada; si no, a la primera por
nombre. **Desde 2026-11-11 la compañía predeterminada es la última en la que la persona trabajó:** cada `switch-tenant` la guarda (`DefaultTenantId`), así que al volver a entrar se abre esa compañía. Luego cambia de compañía con `POST /api/v1/auth/switch-tenant` (el selector de la cabecera). El valor
`tenant_selection` ya no se emite.

**Primer ingreso obligatorio (2026-09-30).** Si al usuario le falta el primer ingreso (columna `AspNetUsers.OnboardingRequired`
y además: correo sin verificar `EmailVerifiedUtc IS NULL`, contraseña del administrador `MustChangePassword = 1` o sin MFA
confirmado), el login responde `status = "onboarding_required"`, sin `tokens`, con `mfaChallengeToken` (vida
`Auth:Onboarding:ChallengeMinutes`, 30 min) y `onboarding = { email (enmascarado), emailVerified, passwordChangeRequired,
mfaConfigured }`. Con ese token como Bearer, en orden:

| Endpoint | Qué hace | Errores |
|---|---|---|
| `GET /api/v1/auth/onboarding` | Qué falta | — |
| `POST /api/v1/auth/onboarding/email/send` | Manda el código de 6 dígitos por Brevo (`Brevo__ApiKey`, `Brevo__FromEmail`; opcional `Brevo__FromName`); el remitente se muestra con el nombre de la compañía (2026-10-08; ver FAQ) | 409 `Su correo ya está verificado.`; 409 `No se pudo enviar el correo. Intente de nuevo en unos minutos.` |
| `POST /api/v1/auth/onboarding/email/verify` `{ code }` | Confirma el correo (un código malo cuenta para el bloqueo de la cuenta) | 400 `El código no es válido o venció.` |
| `POST /api/v1/auth/onboarding/password` `{ newPassword }` | Contraseña propia; devuelve un `mfaChallengeToken` nuevo (el sello rotó) | 409 `Verifique primero su correo.`; 409 `Ya cambió su contraseña.`; 400 `La contraseña nueva debe ser distinta de la que le dieron.` y los de la política |
| `POST /api/v1/auth/mfa/totp/enroll` → `/confirm` → `/mfa/verify` | Configura el MFA y entra; el verify apaga `OnboardingRequired` | 403 `Complete primero la verificación del correo y el cambio de contraseña.` |

El login por PIN de un usuario con el primer ingreso pendiente responde 403 `Complete primero su primer ingreso en la web
(correo, contraseña y verificación en dos pasos).`. Usuarios nuevos y existentes empiezan pendientes, incluidos los de la demo y el admin de
plataforma (2026-10-01: el correo no se da por verificado al crear el usuario); solo `Seed:Demo:CompleteOnboarding=true` (pruebas
automatizadas locales) los marca completos. `Auth:Onboarding:Enabled=false` lo apaga
(solo para el smoke/CI); `Auth:Onboarding:ReturnEmailCodeInResponse=true` (Development) devuelve el código en la respuesta.

Validaciones:

| Campo / caso | Regla | Mensaje exacto | HTTP |
|---|---|---|---|
| Usuario no existe o inactivo | no se revela cuál falló | `Credenciales inválidas.` | 401 |
| Cuenta bloqueada (5 intentos fallidos) | lockout de 15 min | `Credenciales inválidas.` | 401 |
| Contraseña incorrecta | — | `Credenciales inválidas.` | 401 |
| Usuario de portal | `UserKind = PORTAL` | `Los usuarios de portal se autentican en el portal de clientes.` | 401 |
| `tenantId` pedido pero sin membresía activa ahí | — | `No pertenece a esa compañía.` | 403 |
| Usuario sin ninguna compañía activa | — | `El usuario no tiene ninguna compañía activa.` | 403 |
| Compañía inactiva | `Tenant.IsActive = false` | `La compañía está inactiva.` | 403 |
| Segundo factor incorrecto (paso `mfa/verify`) | — | `Código MFA inválido.` | 401 |

FAQ:
- **¿Por qué no me dice si el correo o la contraseña estaba mal?** Por seguridad: revelar cuál de los dos
  falló facilita adivinar cuentas válidas. El mensaje siempre es el mismo (`Credenciales inválidas.`).
- **Cada intento fallido queda registrado.** Sí, en el evento de seguridad `LOGIN` (fallo) o `LOCKOUT`
  (bloqueo), visible en `/api/v1/audit/security-events` para quien tenga `admin.audit`.

### 1.1b Recuperar la contraseña (2026-10-07)

**Quien la olvidó — «¿Olvidó su contraseña?» en el login** (sin sesión, no pide permiso)
1. En la pantalla de inicio de sesión toque **¿Olvidó su contraseña?** y escriba su correo (`/forgot-password`, `POST /api/v1/auth/forgot-password`).
2. Siempre responde lo mismo, exista o no el correo: `Si el correo está registrado, le enviamos un enlace para restablecer su contraseña.` (no se puede averiguar qué correos existen).
3. El correo trae un enlace que **vale 60 minutos y se usa una sola vez**. El enlace lleva a `/reset-password`: escriba la contraseña nueva dos veces (`POST /api/v1/auth/reset-password`, 204).
4. Al cambiarla se cierran todas las sesiones abiertas de esa cuenta, se levanta un bloqueo por intentos fallidos y se pide el segundo factor (MFA) como siempre al entrar. Recibir el correo cuenta como correo verificado.
- Errores: `El enlace no es válido o venció. Pida uno nuevo.` (400: enlace vencido, ya usado, alterado o de otro correo); contraseña con menos de 12 caracteres o en brechas conocidas (400, con el motivo); `Demasiados intentos; espere un minuto e intente de nuevo.` (429: 5 por minuto por IP).
- Configuración (administrador del sistema): `Auth:PasswordReset:WebBaseUrl` (dirección de la web, obligatoria para mandar el correo; el enlace nunca se arma con datos de la petición), `LinkMinutes` (60) y, solo en desarrollo, `ReturnLinkInResponse`.

**Administración de usuarios — «Contraseña temporal»** (permiso `admin.users`, requiere reautenticación AAL2; `POST /api/v1/users/{id}/temporary-password`)
1. En **Sistema → Usuarios**, en la fila de la persona, acción **Contraseña temporal**. Puede dejar el campo en blanco (el sistema genera una) o escribir una de al menos 12 caracteres.
2. La ventana muestra la contraseña **una sola vez** y su vencimiento; entréguesela a la persona en persona o por un canal seguro. No se manda por correo.
3. **Vale 10 minutos.** Si nadie entra con ella en ese tiempo, al siguiente intento de entrar **vuelve la contraseña anterior** y todo queda como estaba. Mientras vale, la anterior no funciona.
4. Si la persona entra con la temporal, el sistema la lleva al **cambio obligatorio**: debe poner una contraseña propia (distinta de la temporal) antes de recibir sesión, y luego pasa por su segundo factor como siempre.
5. Se cierran las sesiones abiertas de esa persona. Poner otra temporal encima de una vigente conserva la contraseña de antes de la primera.
- Errores: `No puede ponerse una contraseña temporal a sí mismo.` (409); usuario que no es de su compañía (404); contraseña corta o en brechas conocidas (400, con el motivo).
- Queda en la bitácora de seguridad (cambio de contraseña: quién la puso, y si venció y se restauró).

### 1.2 Verificación MFA (paso 2 del login)

Qué hace: completa el login cuando el paso 1 devolvió `mfa_required`, con el código TOTP o un código de
recuperación de un solo uso.

Quién puede: el usuario que recibió el `mfaChallengeToken` (se envía como `Authorization: Bearer`).

Cómo se usa: `POST /api/v1/auth/mfa/verify` con `{ "code": "123456", "deviceInfo": "..." }`.

Validaciones: código vacío o incorrecto → `Código MFA inválido.` (401).

### 1.3 Refresh de sesión, cambio de compañía y cierre de sesión

- Refrescar tokens: `POST /api/v1/auth/refresh` `{ "refreshToken": "..." }`. El refresh token es de un solo
  uso: cada llamada lo rota (revoca el anterior y entrega uno nuevo). Si se reutiliza uno ya **rotado**, se revoca
  toda la cadena de sesión de la persona (protección contra robo de token). En cambio, un token que se **revocó a propósito**
  (un administrador revocó la sesión, la persona la cerró desde Mi cuenta, "Cerrar las demás sesiones" o logout) solo falla con
  `401 Refresh token inválido.`: se cierra únicamente esa sesión y las demás sesiones de la persona siguen vivas.
- Cambiar de compañía activa sin volver a poner contraseña: `POST /api/v1/auth/switch-tenant`
  `{ "refreshToken": "...", "tenantId": 2 }`. Recarga menú, permisos y datos con el nuevo tenant.
- Preferencias propias (2026-11-11): `GET` y `PUT /api/v1/me/preferences/{key}` (sesión; por persona y compañía). Claves: `sales.entryMode` (`wizard` | `full`, modo de captura de órdenes de venta, [18 §27](18-ordenes-de-venta.md#27-modo-de-captura-asistente-o-formulario-lote-238)) y `warehouse.last` (publicId del último almacén que usó la persona en la app de almacén, [09](09-app-almacen.md)). 404 si la clave no existe; 400 «El valor de la preferencia no es válido.». Tabla `dbo.UserPreference`.
- Cerrar esta sesión: `POST /api/v1/auth/logout` `{ "refreshToken": "..." }` (204, no requiere estar
  autenticado porque el propio refresh token identifica la sesión a cerrar).
- Cerrar todas las sesiones propias: `POST /api/v1/auth/logout-all` (autenticado). Invalida también los
  access tokens ya emitidos (rota el `SecurityStamp`).

Validaciones:

| Caso | Mensaje exacto | HTTP |
|---|---|---|
| Refresh vacío | `Refresh token inválido.` | 401 |
| Refresh no existe / ya usado / revocado | `Refresh token inválido.` | 401 |
| Refresh expirado | `Sesión expirada.` | 401 |
| Membresía ya no activa en el tenant del refresh | `La membresía ya no está activa.` | 403 |
| `switch-tenant` a un tenant sin membresía | `No pertenece a esa compañía.` | 403 |
| `switch-tenant` con el refresh token de una sesión de aparato (Lote 8A) | `La sesión de un aparato no cambia de compañía.` | 403 |

### 1.4 Reautenticación reciente (AAL2 / step-up)

Qué hace: algunas acciones sensibles (cambiar permisos de un rol, encender/apagar módulos, aprovisionar un
tenant, etc.) exigen haberse reautenticado hace poco. Este endpoint confirma la contraseña (y el MFA si el
usuario lo tiene) y marca la sesión como "verificada AAL2" por la ventana configurada del tenant
(`Aal2WindowMinutes`: 15, 30 o 60 minutos, 30 por defecto; una compañía que ya tenía otro valor lo conserva hasta que lo cambie).

Cómo se usa: `POST /api/v1/auth/reauth` `{ "password": "...", "mfaCode": "123456" }` (autenticado). Devuelve
un access token nuevo con el sello AAL2.

Validaciones: contraseña incorrecta → `Contraseña incorrecta.` (401); con MFA activo y código omitido o
incorrecto → `Código MFA inválido.` (401).

Si se intenta una acción marcada `[RequireAal2]` sin haber hecho este paso (o si ya venció la ventana), la API
responde **403** con `Esta acción requiere reautenticación reciente (AAL2).` (`code: aal2_required`). El
cliente debe llamar a `reauth` y reintentar con el token nuevo.

### 1.5 Sesiones activas y su revocación

Qué hace: lista los dispositivos/sesiones abiertas (refresh tokens vivos) del usuario y permite cerrar una en
particular (por ejemplo, un dispositivo perdido).

Cómo se usa:
- `GET /api/v1/auth/sessions` (autenticado): cada fila trae `deviceInfo`, `issuedAtUtc`, `expiresAtUtc`,
  `aal2VerifiedAtUtc` e `isCurrent`.
- `DELETE /api/v1/auth/sessions/{id}` (autenticado): revoca esa sesión.

Validaciones: revocar la sesión actual desde esta lista → `La sesión actual no se revoca desde la lista; use logout.`
(409). Sesión inexistente o de otro usuario → `Sesión '<id>' no encontrado.` (404).

Un administrador puede además cerrar **todas** las sesiones de otro usuario: `DELETE /api/v1/users/{id}/sessions`
con `admin.users`.

Lote F10: el administrador también ve y revoca las sesiones de **toda la compañía** (una por una o "las demás") en
Seguridad y auditoría → Sesiones y MFA; ver la sección 9.1. Cada sesión guarda desde el Lote F10 la **IP** desde la que se
abrió o se renovó por última vez (se muestra como "Ubicación"; no hay geolocalización).

### 1.6 Cambio de contraseña

Qué hace: cambia la contraseña propia, verificando la actual.

Cómo se usa: `PUT /api/v1/auth/password` `{ "currentPassword": "...", "newPassword": "..." }` (autenticado).

Reglas de contraseña (no hay reglas de composición, siguiendo NIST 800-63B):

| Regla | Valor |
|---|---|
| Longitud mínima | 12 caracteres |
| Caracteres distintos mínimos | 4 |
| Mayúsculas/minúsculas/dígitos/símbolos obligatorios | No se exige ninguno |
| Intentos fallidos antes de bloqueo | 5 |
| Duración del bloqueo | 15 minutos |

Validaciones:

| Caso | Mensaje exacto | HTTP |
|---|---|---|
| Contraseña actual incorrecta | `Contraseña incorrecta.` | 401 |
| Nueva contraseña muy corta / con pocos caracteres distintos | mensaje de Identity en el idioma de la persona (ej. «La contraseña debe tener al menos 12 caracteres.») | 400 |
| Nueva contraseña en una brecha conocida | `Esta contraseña aparece en brechas conocidas; elija otra.` | 400 |

Nota: la verificación contra brechas conocidas (HIBP) está implementada como una interfaz (`IPasswordBreachChecker`)
cuya versión actual **no hace nada** (siempre dice que no está comprometida) porque el entorno no tiene salida
a Internet; el mensaje de arriba existe en el código pero hoy no se dispara en la práctica.

### 1.7 MFA por aplicación (TOTP): activar, confirmar, códigos de recuperación, desactivar

Qué hace: segundo factor por app autenticadora (Google Authenticator, Authy, etc.), con códigos de recuperación
de un solo uso por si se pierde el dispositivo.

Cómo se usa:
1. `POST /api/v1/auth/mfa/totp/enroll` (autenticado, o con el `mfaChallengeToken` si el tenant exige MFA y el
   usuario aún no lo tiene) → devuelve `secret` y `otpAuthUri` para escanear en la app.
2. `POST /api/v1/auth/mfa/totp/confirm` `{ "code": "123456" }` con el código que muestra la app → devuelve
   `recoveryCodes` (mostrarlos una sola vez; no se pueden volver a ver).
3. Desde el siguiente login, el usuario recibe `mfa_required` y debe pasar por `POST /api/v1/auth/mfa/verify`.
4. Desactivar: `DELETE /api/v1/auth/mfa/totp` (autenticado, **requiere AAL2**).

Validaciones:

| Caso | Mensaje exacto | HTTP |
|---|---|---|
| TOTP ya confirmado y se intenta enrolar de nuevo | `TOTP ya está enrolado y confirmado; desactívelo primero (requiere AAL2).` | 409 |
| Confirmar sin haber enrolado antes | `Primero inicie el enrolamiento TOTP.` | 409 |
| Código de confirmación incorrecto | `Código inválido.` | 400 |
| Desactivar sin AAL2 reciente | `Esta acción requiere reautenticación reciente (AAL2).` | 403 |

FAQ:
- **Perdí mi teléfono con la app de MFA. ¿Qué hago?** Usa uno de los códigos de recuperación que se mostraron
  al confirmar el MFA (cada uno sirve una sola vez) en `POST /auth/mfa/verify`. Si también los perdiste, pide
  a un administrador de tu compañía (permiso `admin.users`) que revise tu cuenta; el Lote 1 no tiene un flujo
  de "restablecer MFA" propio: hoy la salida es desactivar el TOTP desde una sesión ya autenticada con AAL2
  vigente, o que soporte investigue caso por caso.
- **¿Hay SMS o biometría?** No en este lote; solo TOTP (app autenticadora) y códigos de recuperación.

---

## 2. Mi perfil (`/me`) y permisos efectivos

Qué hace: devuelve, para la sesión actual, el tenant activo, las compañías a las que pertenece (con estatus y
cuál es la default), los **permisos efectivos** (los del rol o roles asignados más los permisos extra
concedidos directamente al usuario), los **módulos encendidos** (con eso se arma el menú), los ámbitos de
datos (`UserDataScope`) y si tiene MFA activo.

Quién puede: cualquier usuario autenticado, sobre sí mismo.

Cómo se usa: `GET /api/v1/me`.

FAQ:
- **No veo una opción de menú que debería tener.** Puede ser por permiso (revisa `permissions` en `/me`) o
  porque el módulo del que depende esa pantalla está apagado para tu compañía (revisa `enabledModules`).

---

## 3. Roles y usuarios del tenant

### 3.1 Lista de permisos (solo lectura)

`GET /api/v1/permissions` (autenticado): lista los permisos disponibles en la plataforma (código, categoría,
etiqueta). La lista se define en código (`PermissionCatalog`) y no lo edita el tenant.

### 3.2 Roles: listar, crear, editar, eliminar

Qué hace: un rol agrupa permisos; asignar el rol a un usuario le da todos esos permisos. Hay 6 plantillas de
sistema clonables (`TenantAdmin`, `Dispatcher`, `Billing`, `WarehouseOperator`, `Driver`, `ReadOnly`) que se
copian al aprovisionar un tenant.

Desde 2026-10-01 la plantilla **Operador de almacén** (`WarehouseOperator`, 18 permisos) incluye `inventory.adjust`,
`inventory.manage` y `warehouse.manage` (ajustar y administrar inventario, administrar almacenes) y ya **no** incluye
`cod.reconcile`, ni permisos de rutas (`trips.*`: no ve rutas, el Monitoreo de ruta ni la Estación de escaneo, ni sus indicadores)
ni de compras (`purchasing.*`: no ve órdenes de compra ni recibe contra ellas; sí recibe sin orden). Así lo dejó Luis en Advance
Logistics y así queda para toda compañía nueva o recreada.
Las compañías existentes no cambian solas (la propagación de permisos solo agrega códigos nuevos de la plataforma).

Desde 2026-10-12 (Lote 39) existe el permiso **`orders.view_price`** («Ver precios de los envíos», categoría Órdenes; el
lista pasa a 74 permisos). Lo traen las plantillas **TenantAdmin** y **Billing**; la actualización de la base
(`Diseño/logistica-db-update.sql`, sección «2026-10-12 (a)») también se lo agrega a los roles ya clonados de cada compañía
con esos dos nombres (solo agrega). Sin él, el usuario ve las órdenes pero no sus precios: ver el
[capítulo 03, sección 3.5](03-ordenes-de-transporte.md#35-quién-ve-los-precios-permiso-ordersview_price-lote-39).

Quién puede: ver roles, cualquier autenticado (`GET /api/v1/roles?includeTemplates=`); crear, `admin.roles`;
editar/eliminar, `admin.roles` **+ AAL2** (cambiar los permisos de un rol afecta a todos los que lo tengan).

Cómo se usa:
- `POST /api/v1/roles` `{ "name": "Supervisor", "permissions": ["orders.view","orders.edit"] }`
- `PUT /api/v1/roles/{id}` (mismo cuerpo)
- `DELETE /api/v1/roles/{id}`

Validaciones:

| Caso | Mensaje exacto | HTTP |
|---|---|---|
| Nombre vacío | `El nombre es obligatorio.` | 400 |
| Nombre repetido en el tenant | `Ya existe el rol '<name>'.` | 409 |
| Permiso desconocido en la lista | `Permisos desconocidos: <lista>.` | 400 |
| Eliminar un rol con usuarios asignados | `El rol tiene usuarios asignados; reasígnelos antes de eliminarlo.` | 409 |
| Sin `admin.roles` | `Falta el permiso 'admin.roles'.` | 403 |

### 3.3 Usuarios: listar, crear/invitar, editar, roles, permisos extra, membresía, ámbitos de datos, sesiones

Qué hace: alta y administración de usuarios internos del tenant. Al crear, si no se envía contraseña, la API
genera una temporal y la devuelve **una sola vez** en la respuesta (para que soporte/el admin la comparta por
un canal seguro; no se puede volver a consultar).

Quién puede: todo este bloque exige `admin.users`; cambiar roles y permisos extra exige además **AAL2**.

Cómo se usa:
- `GET /api/v1/users`, `GET /api/v1/users/{id}`
- `GET /api/v1/users/assignable-companies` (2026-10-01) → `[{ tenantId, name }]`: otras compañías activas a las que quien crea el
  usuario puede agregarlo (miembro activo con `admin.users` allí; el administrador de plataforma, todas).
- `POST /api/v1/users` acepta además `alsoTenantIds: [..]`: agrega a la persona a esas compañías con una membresía
  (no predeterminada) y los mismos roles **por nombre** que `roles`. Se valida todo antes de crear nada: 403
  `No puede agregar usuarios a esa compañía.` y 400 `En {compañía} no existen los roles: {roles}.`. La respuesta trae
  `alsoAddedTo` y `alreadyMemberOf` (nombres; de las que ya era miembro no se toca nada).
- `POST /api/v1/users` `{ "email": "...", "fullName": "...", "roles": ["Dispatcher"] }` → respuesta incluye
  `temporaryPassword` si no se envió `password`.
  Lote 8A: `/api/v1/users` (y sus subrutas) queda **fuera** de la idempotencia (`Idempotency-Key` se ignora): la
  respuesta del alta lleva la contraseña temporal en claro y no debe guardarse en la bitácora de idempotencia. Por la
  misma razón quedan fuera las invitaciones de portal (`POST /api/v1/clients/{id}/portal-users/invite` y
  `.../portal-users/{id}/resend-invite`, que devuelven el token de invitación).
- Lote 8A — PIN de otros usuarios para los aparatos de almacén (módulo **WMS_LOTSERIAL**; `devices.manage` o
  `admin.users`): `PUT /api/v1/users/{id}/pin` `{ "pin": "4826" }` (exige **AAL2**) y `DELETE /api/v1/users/{id}/pin`.
  No se puede asignar ni quitar el PIN de un usuario con **más permisos** que quien lo hace (403 `No puede asignar ni
  quitar el PIN de un usuario con más permisos que usted.`) ni del administrador de plataforma (404 `Usuario no
  encontrado.`); el administrador de plataforma nunca entra por aparato (401 `PIN incorrecto.`). La lista de usuarios
  expone `hasPin`.
- Lote 8A — bloqueo del PIN a prueba de intentos en paralelo: cada intento fallido se cuenta con una sola sentencia
  atómica en la base de datos; al 5.º fallo el PIN queda bloqueado 15 minutos (423 `PIN bloqueado por 15 minutos.`)
  aunque los intentos lleguen todos a la vez (los que llegan después del bloqueo también reciben 423, incluso con el
  PIN correcto). Un acierto reinicia el contador.
- Lote 8A — límite de intentos de los endpoints anónimos del aparato (por dirección IP y ruta, ventana de 1 minuto):
  `POST /api/v1/devices/enroll` 10 por minuto; `POST /api/v1/auth/device/users`, `POST /api/v1/auth/device/login` y
  `POST /api/v1/devices/heartbeat` 60 por minuto (`RateLimiting:DeviceEnrollPerMinute` y
  `RateLimiting:DeviceAuthPerMinute`). Al pasarse: 429 `Demasiados intentos; espere un minuto e intente de nuevo.`
  (código `rate_limited`, cabecera `Retry-After: 60`). El login con contraseña conserva su bloqueo por cuenta.
- Lote 8A — alta de aparatos (`POST /api/v1/devices`, `devices.manage`): el código es obligatorio (400 `El código del
  aparato es obligatorio.`, también si viene vacío o solo con espacios), admite hasta 30 caracteres (400 `El código del
  aparato admite hasta 30 caracteres.`) y es único en la compañía (409 `Ya existe un aparato con ese código.`). Ambos
  400 llegan en `errors.code`.
- Lote 8A — la sesión abierta con PIN en un aparato queda atada a la compañía del aparato: `POST /api/v1/auth/switch-tenant`
  con su refresh token responde 403 `La sesión de un aparato no cambia de compañía.` (sin revocar la sesión).
- Lote 8A — el aparato (`USER_DEVICE`) existe solo para la bitácora: no admite campos personalizados. La ruta
  polimórfica `/api/v1/custom-fields/values/USER_DEVICE/{id}` exige `devices.manage` (sin él 403) y siempre responde
  404 (resolver cerrado, como `PRODUCT_CATEGORY`).
- `PUT /api/v1/users/{id}` `{ "fullName": "...", "isActive": true }`
- `PUT /api/v1/users/{id}/roles` `{ "roles": ["Dispatcher","Billing"] }` (AAL2)
- `PUT /api/v1/users/{id}/permissions` `{ "permissions": ["analytics.dates"] }` — permiso puntual al usuario,
  además de lo que le da el rol (AAL2)
- `PUT /api/v1/users/{id}/membership` `{ "status": "SUSPENDED" }` — estatus de la membresía en el tenant
- `GET /PUT /api/v1/users/{id}/data-scopes` — ámbitos de datos adicionales (ver 3.4)
- `DELETE /api/v1/users/{id}/sessions` — cierra todas las sesiones de ese usuario

Validaciones:

| Campo / caso | Mensaje exacto | HTTP |
|---|---|---|
| Correo vacío | `El correo es obligatorio.` | 400 |
| Alta de usuario de portal | `Los usuarios de portal se administran desde el expediente del cliente (Lote 2).` | 400 |
| Contraseña inválida (Identity) | mensaje de Identity en el idioma de la persona, ej. «La contraseña debe tener al menos 12 caracteres.» | 400 |
| Usuario ya pertenece al tenant | `El usuario ya pertenece a esta compañía.` | 409 |
| El correo ya es de un usuario de portal (de esta u otra compañía) | `Ese correo ya pertenece a un usuario de portal; un usuario de portal no puede ser a la vez usuario interno.` (Lote 2: la cuenta de portal no se adjunta a la compañía ni se puede editar desde `/users`, que responde 404 para ella) | 409 |
| Desactivarse a sí mismo | `No puede desactivarse a sí mismo.` | 409 |
| Roles desconocidos | `Roles desconocidos: <lista>.` | 400 |
| Permisos desconocidos | `Permisos desconocidos: <lista>.` | 400 |
| Cambiar la propia membresía | `No puede cambiar su propia membresía.` | 409 |
| Usuario no existe | `Usuario '<id>' no encontrado.` | 404 |

Dos mecánicas distintas para dar permisos: **por rol** (afecta a todos los que tengan ese rol) vs. **permiso
extra por usuario** (excepción puntual, solo para esa persona). Revisar siempre ambos al auditar accesos.

**Teléfonos que firman pedidos (Lote 278, 2026-12-30).** La ficha del usuario (Sistema → Roles y usuarios → Usuarios → Editar) tiene el bloque **«Teléfonos que firman pedidos»**: los teléfonos que esa persona registró en la app del vendedor para que sus pedidos sin conexión suban firmados a su nombre. Quien tiene `admin.users` (con el módulo Órdenes de venta) los ve y los quita con **Quitar** (`GET` y `DELETE /api/v1/users/{userId}/sales-device-keys`); registrarlos, solo desde el teléfono. **Cambiar o restablecer la contraseña de la persona, desactivar su cuenta o sacarla de la compañía quita sus teléfonos automáticamente.** Si un teléfono se pierde, quítelo aquí. Detalle en [75 §14](75-ventas-sin-conexion.md#14-la-llave-del-teléfono-pedidos-sin-conexión-que-suben-y-se-solicitan-solos-lote-278-2026-12-30).

**Permiso nuevo `sales.editothers` — «Editar órdenes de otro vendedor» (Lote 278).** Categoría Facturación. Lo traen las plantillas **Oficina de ventas** y **Admin de compañía**; el **Supervisor de ventas no** (se le puede agregar en Roles). Trae implícito `sales.viewall`. Quien lo tiene firma con su contraseña antes de cambiar la orden de otro vendedor: [18 §36](18-ordenes-de-venta.md#36-órdenes-de-otro-vendedor-el-permiso-y-la-firma-con-contraseña-lote-278-2026-12-30).

### 3.4 Membresía y sus estatus

Cada usuario tiene, por tenant, una membresía con estatus `ACTIVE`, `SUSPENDED` o `INVITED`. Solo con
`ACTIVE` puede operar en ese tenant. El cambio se hace con `PUT /api/v1/users/{id}/membership` y no pasa por
el motor genérico de transiciones de estatus (Capítulo 5): es un campo simple, no tiene historial de
`EntityStatusHistory` ni valida pipeline.

### 3.5 Ámbitos de datos (`UserDataScope`)

Qué hace (desde el Lote 32, 2026-10-11): restringe a un usuario a ver solo ciertos **almacenes** (`ScopeEntity` = `WAREHOUSE`) y/o
**clientes** (`CLIENT`). Quién puede: `admin.users` (`GET`/`PUT /api/v1/users/{id}/data-scopes`; el `PUT` reemplaza la lista completa).
Se expone en `/me`.

Cómo se aplica (en el servidor, así que vale para la web, la app y la sincronización del aparato):

- **Sin alcance de un tipo = sin restricción de ese tipo.** Un usuario sin ninguna fila ve todo lo de su compañía, como siempre.
- **Con alcance de almacén**, solo ve los almacenes indicados y lo que depende de ellos: existencias, recibos y ASN, recolecciones y
  despachos, conteos, daños, discrepancias, citas de muelle, cross-dock, tareas, órdenes de compra, alquileres, y las zonas, posiciones
  y muelles del almacén. **Con alcance de cliente**, solo ve los clientes indicados y lo que es de ellos: contactos, contratos, servicios
  especiales, ubicaciones, órdenes de transporte, lotes de importación, plantillas, usuarios de portal, productos del cliente y alquileres.
- Lo que no pertenece a ningún almacén o cliente (fila con el campo vacío, p. ej. un producto compartido) **se ve siempre**; los
  listas no se filtran.
- Con **los dos tipos** a la vez se exigen **ambos** en lo que tiene almacén y cliente (p. ej. un ASN).
- Pedir por id algo fuera del alcance responde **404** con el mensaje de «no encontrado» (no revela que existe), igual que entre compañías.
- **Nadie se exenta**: un administrador con alcance asignado queda limitado igual; para que vea todo se le quitan las filas de alcance.
- El alcance se lee en cada petición: un cambio vale desde la siguiente (el usuario no tiene que volver a entrar).
- Los procesos internos (sembradores, trabajos de fondo) no tienen usuario y no se limitan.

Casos frecuentes: un usuario con alcance ve listas con menos filas de las que espera → revisar sus alcances
(`GET /api/v1/users/{id}/data-scopes`); un reporte le muestra totales distintos que a otro usuario → es lo esperado.

### 3.6 Aislamiento entre compañías (cómo se garantiza; Lote 42, 2026-10-12)

Para soporte. Cada consulta del servidor sobre datos de una compañía lleva, de forma automática, la condición «solo filas de la
compañía de la sesión» (la compañía sale del token de acceso, nunca de la petición); un usuario con alcance de datos (§3.5) lleva además
la de sus almacenes o clientes. Nadie la escribe a mano en cada pantalla, así que no se puede olvidar.

- Desde el **2026-10-12** esa condición llega a la base de datos en una forma que se resuelve con los índices de la propia compañía:
  las listas grandes (órdenes, Kárdex, saldos, búsquedas) ya no leen las filas de las demás compañías para descartarlas. **Lo que
  cada usuario ve no cambió**: mismas filas, mismo orden, mismos totales. Solo cambió la velocidad y que una compañía ya no hace
  esperar a otra.
- Pedir por id algo de otra compañía responde **404** («no encontrado»), igual que siempre: no revela que existe.
- Solo los procesos de plataforma (aprovisionar una compañía, sembradores, migración, inicio de sesión) leen sin esa condición, y
  únicamente dentro de su paso.
- Si alguna vez una actualización del servidor no pudiera aplicar la forma rápida, la condición se sigue aplicando completa (más
  lenta, igual de segura). Las pruebas automáticas recorren todas las tablas de datos de compañía y fallan si una consulta saliera sin ella.

Casos frecuentes: «la lista de órdenes ahora carga mucho más rápido» → esperado tras aplicar `db-update` (índice
`IX_Order_Tenant_Created`); «la búsqueda libre de órdenes sigue tardando en la compañía grande» → esperado (busca texto dentro de
números, facturas, empaques y nombres de consignatario de todas sus órdenes); para encontrar una orden concreta es más rápida la búsqueda
exacta por código (escanear el empaque o escribir el número completo: `GET /api/v1/orders/lookup`).

---

## 4. Listas (LookupCode / CatalogDomain)

Qué hace: valores de clasificación reutilizables (tipos de servicio, tipos de contacto, etc.), agrupados en
"dominios". Cada valor tiene etiqueta en español/inglés (`labels`), puede estar deshabilitado y puede tener
override por tenant (cambiar etiqueta, color extra, orden o habilitación sin tocar la lista global). Un
tenant también puede crear **sus propias listas** (por ejemplo, para usarlas en un campo personalizado tipo
lista).

Quién puede: ver, cualquier autenticado; crear/editar/override/desactivar/listas propias, `admin.catalogs`.

Cómo se usa:
- `GET /api/v1/catalogs/domains` — dominios disponibles (`?scope=` filtra sistema/tenant).
- `GET /api/v1/catalogs/{entity}` — valores resueltos para el tenant (cabecera `X-Lang: en` cambia idioma).
- `PUT /api/v1/catalogs/{entity}/{code}/override` `{ "labels": {"es": "Exprés 24h"} }`
- `DELETE /api/v1/catalogs/{entity}/{code}/override` — quita el override
- `POST /api/v1/catalogs/{entity}` — nuevo valor en un dominio (no de sistema, o siendo administrador de
  plataforma)
- `PUT /api/v1/catalogs/{entity}/{code}` — editar valor
- `DELETE /api/v1/catalogs/{entity}/{code}` — desactivar (no borra; sigue en el historial, deja de ofrecerse)
- `POST /api/v1/catalogs/{entity}/{code}/restore` — reactivar
- `POST /api/v1/catalogs/lists` `{ "name": "Zona de entrega", "values": [{"code":"NORTE","labels":{"es":"Norte","en":"North"}}] }`
- `DELETE /api/v1/catalogs/lists/{domainKey}`

Validaciones:

| Campo / caso | Mensaje exacto | HTTP |
|---|---|---|
| Dominio inexistente | `Dominio de lista '<domainKey>' no encontrado.` | 404 |
| Valor inexistente | `Valor <entity> '<code>' no encontrado.` | 404 |
| Código repetido en el dominio | `Ya existe el valor '<code>' en <entity>.` | 409 |
| Etiqueta vacía | `La etiqueta es obligatoria.` | 400 |
| Desactivar un valor de sistema globalmente | `Un valor de sistema no se desactiva globalmente; use el override del tenant (IsEnabled=false).` | 409 |
| Nombre de lista vacío | `El nombre es obligatorio.` | 400 |
| Nombre de lista inválido (no produce clave) | `Nombre inválido.` | 400 |
| Clave de lista repetida | `Ya existe una lista con la clave '<key>'.` | 409 |
| Eliminar lista de sistema | `Las listas de sistema no se eliminan.` | 409 |
| Eliminar lista en uso por un campo personalizado | `La lista está en uso por un campo personalizado; desactívela en vez de eliminarla.` | 409 |
| Editar lista global sin ser admin. de plataforma | `Las listas globales solo los edita el administrador de plataforma; use overrides o cree una lista propia.` | 403 |
| Código de valor vacío | `El código es obligatorio.` | 400 |
| Código de valor inválido (>40 o no alfanumérico) | `Código inválido (máx. 40 caracteres alfanuméricos).` | 400 |

FAQ:
- **Cambié la etiqueta de un valor y no veo el cambio.** Revisa que estés usando el idioma esperado
  (`X-Lang`); el override solo aplica en tu tenant, no cambia la lista global.

---

## 5. Estatus y transiciones (StatusCode)

Qué hace: cada entidad de negocio con ciclo de vida (por ejemplo, una orden) avanza por un **pipeline** de
etapas (`PIPELINE`), puede tener salidas **laterales** o **terminales** (`LATERAL`/`TERMINAL`, ej. cancelada) y
cada compañía puede habilitar/deshabilitar etapas, cambiar su color/orden/etiqueta, y definir qué acciones
(`StatusCapability`) están permitidas en cada estatus. Todo cambio de estatus real (cuando existan las
entidades de negocio en próximos lotes) se hace únicamente vía `StatusService.TransitionAsync`, que valida el
pipeline y escribe historial.

Quién puede: ver pipeline/capacidades/laterales, cualquier autenticado; ver el **historial** de un registro, el permiso
de lectura de la entidad dueña (CLIENT/CLIENT_CONTACT → `clients.read`, LOCATION → `locations.read`, CONTRACT →
`contracts.read`, PORTAL_USER → `portalusers.manage`; USER y entidades sin registrar → cualquier autenticado; sin él,
`Falta el permiso '<código>'.` 403); configurar (overrides, capacidades, entradas laterales), `admin.statusconfig`.

Cómo se usa:
- `GET /api/v1/status/{entity}` — etapas resueltas para el tenant (ej. `entity=OrderStatus`).
- `GET /api/v1/status/{entity}/validate` — valida el pipeline actual del tenant.
- `PUT /api/v1/status/{entity}/{code}/override` `{ "isEnabled": false }`
- `GET /PUT /api/v1/status/capabilities/{entityType}?statusDomain=OrderStatus`
  `[{"statusCode":"IN_TRANSIT","capability":"EDIT_CARGO","isAllowed":false}]`
- `GET /PUT /api/v1/status/lateral-entries/{entityType}?statusDomain=OrderStatus`
  `[{"lateralStatusCode":"CANCELLED","fromStatusCode":"PICKUP","isAllowed":true}]`
- `GET /api/v1/status/history/{entityType}/{entityId}` — historial de cambios de estatus de un registro.

Reglas de transición (`StatusService.TransitionAsync`, aplican cuando un lote de negocio las invoque):
- Un registro nuevo debe nacer en una etapa **inicial** del pipeline.
- Desde una etapa de pipeline solo se avanza a la siguiente habilitada por orden (`SortOrder`), salvo que el
  destino sea lateral/terminal permitido por `StatusLateralEntry` (regla del tenant pisa la default; sin
  reglas definidas, se permite).
- Un estatus **terminal** no admite más transiciones.
- Desde un estatus **lateral** solo se puede volver a la etapa desde la que se desvió, o avanzar a la
  siguiente etapa de esa.
- Antes de ejecutar una acción del negocio se valida `StatusCapability`: si no hay una configurada para esa
  combinación estatus×acción, se permite por defecto; si hay una y dice `isAllowed=false`, se bloquea.

Validaciones:

| Caso | Mensaje exacto | HTTP |
|---|---|---|
| Dominio de estatus inexistente | `Dominio de estatus '<entity>' no encontrado.` | 404 |
| Estatus inexistente | `Estatus <entity> '<code>' no encontrado.` | 404 |
| Override deja el pipeline sin etapa inicial habilitada | `Pipeline inválido: <detalle>` | 422 |
| Acción bloqueada por `StatusCapability` | `El estatus actual no permite la acción '<capability>'.` | 422 |
| Entrada lateral hacia una etapa que es de pipeline | `'<code>' es una etapa del pipeline, no un lateral/terminal.` | 400 |
| Pipeline sin etapa inicial al transicionar | `El pipeline '<statusDomain>' no tiene etapa inicial habilitada.` | 422 |
| Estatus destino no existe o deshabilitado en el tenant | `El estatus '<code>' no existe o no está habilitado para esta compañía.` | 422 |
| Alta que no empieza en etapa inicial | `Un registro nuevo debe empezar en una etapa inicial; '<code>' no lo es.` | 422 |
| Transición al mismo estatus | `El registro ya está en ese estatus.` | 422 |
| Transición desde un terminal | `'<code>' es terminal: no admite más transiciones.` | 422 |
| Salto de pipeline fuera de orden sin regla lateral | `Salto ilegal: de '<from>' solo se puede avanzar a '<next>'.` | 422 |
| Transición no permitida por el modelo del tenant | `No se permite pasar a '<to>' desde '<from>' según el modelo de esta compañía.` | 422 |
| Desde un lateral, destino no permitido | `Desde el lateral '<from>' solo se puede regresar a '<last>' o avanzar a '<next>'.` | 422 |

FAQ:
- **Deshabilité una etapa y ahora nada avanza.** Revisa `GET /api/v1/status/{entity}/validate`: si el pipeline
  se quedó sin etapa inicial habilitada, la propia API rechazó el cambio con 422 antes de guardarlo (no debería
  quedar en ese estado).

---

### 5.1 Pantalla «Estatus» (Sistema → Catálogos → Estatus, 2026-10-21)

Hasta ahora no había dónde ver ni cambiar las etapas desde la aplicación (solo el API). La pantalla **Estatus** (botón «Estatus» arriba en **Sistema → Catálogos**, ruta `/system/statuses`; entra quien tiene `catalogs.view`, cambia quien tiene `admin.statusconfig`) muestra, para el dominio que elijas (cliente, envío, ruta, recibo…):

| Columna | Qué es |
|---|---|
| **Orden** | El lugar de la etapa en el camino. |
| **Código** y **Nombre** | El código fijo y el nombre que ve la gente (con «nombre propio» si la compañía lo cambió). |
| **Tipo** | **Etapa normal** (`PIPELINE`: el camino que se recorre en orden), **Desvío** (`LATERAL`: un paso al costado reversible, p. ej. Suspendido) o **Final** (`TERMINAL`: donde termina, p. ej. Entregado); y **Inicial** (donde empieza lo nuevo). |
| **En uso** | Interruptor: apagar una etapa hace que no se ofrezca más (`PUT /api/v1/status/{entity}/{code}/override` con `isEnabled`). |

Acciones por fila: **Subir** y **Bajar** (intercambian el orden con la etapa vecina; `sortOverride`) y **Cambiar nombre** (español, e inglés opcional; `labels`). Al guardar, el servidor valida el flujo completo y, si quedaría inválido, responde con el motivo y no guarda («Pipeline inválido: …»). Arriba de la tabla sale el resultado del validador con los errores actuales.

**Qué exige el validador:** una etapa **inicial** habilitada, siempre; una **terminal** y una del **pipeline** habilitadas **solo si el dominio las define** (desde 2026-10-21; antes el estatus del cliente, que no tiene etapa terminal, mostraba siempre «Debe quedar habilitada al menos una etapa terminal» y nadie podía corregirlo).

| Mensaje | HTTP | Qué hacer |
|---|---|---|
| «Pipeline inválido: Debe quedar habilitada al menos una etapa inicial.» | 422 | No apague la etapa inicial del dominio. |
| «Pipeline inválido: Debe quedar habilitada al menos una etapa terminal.» | 422 | El dominio tiene etapa terminal y se intentó apagar la última; deje una encendida. |
| «Pipeline inválido: Debe quedar habilitada al menos una etapa del pipeline.» | 422 | Deje al menos una etapa normal encendida. |
| «Escribe el nombre en español.» | (pantalla) | El nombre en español es obligatorio. |

## 6. Puntos de contacto (ContactPoint)

Qué hace: guarda varios contactos (teléfono, correo, etc.) para cualquier entidad del sistema que los necesite
(hoy: usuarios; cada módulo de negocio registra las suyas). La pertenencia (que el `ownerId` exista y sea del
tenant activo) se valida contra un "resolver" por tipo de entidad, no por llave foránea directa.

Quién puede: ver, el permiso de lectura de la entidad dueña (CLIENT/CLIENT_CONTACT → `clients.read`, LOCATION →
`locations.read`, CONTRACT → `contracts.read`, PORTAL_USER → `portalusers.manage`, TRANSPORT_ORDER → `orders.view`; USER →
cualquier autenticado); sin él, `Falta el permiso '<código>'.` (403, queda PERMISSION_DENIED en la bitácora de seguridad).
Crear/editar/desactivar, `contacts.manage` **y** el permiso de edición de la entidad dueña (CLIENT/CLIENT_CONTACT →
`clients.update`, LOCATION → `locations.update`, CONTRACT → `contracts.update`, PORTAL_USER → `portalusers.manage`,
TRANSPORT_ORDER → `orders.edit`; USER → solo `contacts.manage`). Al agregar, ese permiso se revisa antes de buscar el
dueño: sin él la respuesta es 403 exista o no el registro (sin oráculo 200/404).

Cómo se usa:
- `GET /api/v1/contacts/{ownerEntity}/{ownerId}` (ej. `ownerEntity=USER`)
- `POST /api/v1/contacts/{ownerEntity}/{ownerId}` `{ "contactType": "EMAIL", "value": "a@b.com", "isPrimary": true }`
- Teléfono: `{ "contactType": "PHONE", "value": "(787) 555-1234", "countryCallingCode": "1", "isPrimary": true }`
- `PUT /api/v1/contacts/{id}`
- `DELETE /api/v1/contacts/{id}` (desactiva, no borra)

**Teléfonos (2026-10-20): solo dígitos y un prefijo internacional por número.** Los tipos `PHONE`, `MOBILE`, `FAX` y `WHATSAPP` se guardan
con **solo los dígitos** del número nacional en `value` (sin paréntesis, guiones ni espacios) y con su **prefijo internacional** en `countryCallingCode`
(solo dígitos y sin «+»: `1` para Estados Unidos y Puerto Rico, `593` para Ecuador). Al guardar, el servidor quita el formato y llena siempre el prefijo:
el que se indicó; si el número empieza con «+», el que trae; y si no, el **prefijo por omisión de la compañía** (`phoneCountryCode` de Ajustes → Región y
formatos). Con prefijo `1` un número de 11 dígitos que empieza por 1 pierde ese 1. La **máscara** con que se ve el número (`phoneMask`) es de la compañía y
solo se aplica al mostrar; un número con otro prefijo se muestra como «+593 991234567». La extensión se guarda aparte. Para mandar un SMS el número se
arma en E.164 («+» + prefijo + dígitos). Los números que ya existían se limpiaron con un script idempotente de `Diseño/logistica-db-update.sql`
(Lote 162): los que traían texto (por ejemplo «ext. 5») o un «+» con un país distinto al de la compañía quedaron como estaban, sin prefijo, para revisarlos a mano.

Validaciones:

| Campo / caso | Regla | Mensaje exacto | HTTP |
|---|---|---|---|
| `ownerEntity` sin resolver registrado | módulo dueño aún no construido | `No hay resolver de pertenencia para '<ownerEntity>' (el módulo dueño aún no está construido).` | 400 |
| `ownerId` no existe en el tenant | — | `<ownerEntity> '<ownerId>' no encontrado.` | 404 |
| Valor vacío | — | `El valor es obligatorio.` | 400 |
| Correo mal formado (tipo EMAIL) | debe tener `@` y `.` válidos | `Correo inválido.` | 400 |
| Teléfono mal formado (PHONE, MOBILE, FAX, WHATSAPP) | solo dígitos y formato (espacios, `-`, `(`, `)`, `.`), «+» solo al inicio; de 7 dígitos nacionales y hasta 15 en total con el prefijo | `Teléfono inválido.` | 400 |
| `countryCallingCode` fuera de 1 a 4 dígitos (o que empiece en 0) | — | `Prefijo de país inválido: use de 1 a 4 dígitos, por ejemplo 1.` | 400 |
| Teléfono con «+» y `countryCallingCode` distinto del que trae | — | `El teléfono no empieza con el prefijo de país indicado.` | 400 |
| Teléfono con «+» sin prefijo reconocible | — | `El teléfono con «+» necesita el prefijo de país en su campo.` | 400 |
| Contacto inexistente | — | `Contacto '<id>' no encontrado.` | 404 |

---

## 7. Campos personalizados (Custom Fields)

Requiere el módulo **CUSTOM_FIELDS** encendido (`[RequireModule]`); ese módulo a su vez depende de **ANALYTICS**.

Qué hace: permite agregar campos propios a una entidad (texto, número, fecha, fecha y hora, sí/no, lista de
selección simple/múltiple, o referencia a una lista de lista) sin necesidad de desarrollo. Cada campo puede
ser obligatorio, único, tener valor por defecto, reglas de validación (JSON con `regex`, `min`, `max`,
`minLength`, `maxLength`) y mostrarse en la búsqueda (`showInList`: «Mostrar en la búsqueda», ver 7.x).

Quién puede: ver definiciones, cualquier autenticado; crear/editar/desactivar/reactivar definiciones,
`admin.customfields`. Ver los **valores** de un registro exige el permiso de lectura de la entidad dueña y poner valores
exige su permiso de edición: CLIENT/CLIENT_CONTACT → `clients.read` / `clients.update`, LOCATION → `locations.read` /
`locations.update`, CONTRACT → `contracts.read` / `contracts.update`, PORTAL_USER → `portalusers.manage`; sin él,
`Falta el permiso '<código>'.` (403). Para USER (y entidades cuyo módulo aún no existe) basta cualquier autenticado.

Cómo se usa:
- `GET /api/v1/custom-fields/definitions?entityType=USER`
- `POST /api/v1/custom-fields/definitions/{entityType}`
  ```json
  { "fieldKey":"cost_center","labels":{"es":"Centro de costo","en":"Cost center"},"dataType":"TEXT",
    "isRequired":false,"isUnique":true,"showInList":true,"validationJson":"{\"regex\":\"^CC-\\\\d{3}$\"}" }
  ```
- `PUT /api/v1/custom-fields/definitions/{id}`
- `DELETE /api/v1/custom-fields/definitions/{id}` (desactiva) / `POST .../restore`
- `GET /api/v1/custom-fields/values/{entityType}/{entityId}`
- `PUT /api/v1/custom-fields/values/{entityType}/{entityId}` `{ "values": { "cost_center": "CC-100" } }`

Tipos de dato (`dataType`): `TEXT`, `NUMBER`, `DATE`, `DATETIME`, `BOOL`, `SELECT`, `MULTISELECT`, `LOOKUP_REF`.

Validaciones:

| Campo / caso | Regla | Mensaje exacto | HTTP |
|---|---|---|---|
| `fieldKey` con formato inválido | minúsculas, dígitos, `_`, 2-60, empieza con letra | `Clave inválida: minúsculas, dígitos y '_' (2-60), empezando por letra.` | 400 |
| `fieldKey` repetido en la entidad | — | `Ya existe el campo '<key>' en <entityType>.` | 409 |
| Cambiar el tipo de un campo con valores guardados | — | `No se puede cambiar el tipo de un campo que ya tiene valores guardados.` | 409 |
| Etiqueta vacía | — | `La etiqueta es obligatoria.` | 400 |
| `LOOKUP_REF` sin `refEntity` | — | `LOOKUP_REF requiere el dominio de lista referenciado.` | 400 |
| `refEntity` no existe | — | `La lista '<refEntity>' no existe.` | 400 |
| `SELECT`/`MULTISELECT` sin opciones ni `refEntity` | — | `Un campo de selección necesita opciones o una lista de valores (refEntity).` | 400 |
| `validationJson` no es JSON válido | — | `ValidationJson no es JSON válido.` | 400 |
| Definición inexistente | — | `Campo personalizado '<id>' no encontrado.` | 404 |
| Registro dueño no existe en el tenant | — | `<entityType> '<entityId>' no encontrado.` | 404 |
| Valor NUMBER no numérico | — | `Se esperaba un número.` (por campo) | 400 |
| Valor BOOL no booleano | — | `Se esperaba sí/no.` (por campo) | 400 |
| Valor DATE con formato erróneo | — | `Se esperaba una fecha (yyyy-MM-dd).` (por campo) | 400 |
| Valor DATETIME con formato erróneo | — | `Se esperaba una fecha y hora ISO.` (por campo) | 400 |
| Valor MULTISELECT que no es lista | — | `Se esperaba una lista de valores.` (por campo) | 400 |
| Regla de validación incumplida (regex/min/max/etc.), requerido faltante, duplicado en campo único | — | mensaje generado por campo, agrupado en `errors` | 400 |

Cambios del lote F-F1 (2026-10-12) y precisiones sobre lo anterior:

| Caso | Regla | Mensaje exacto | HTTP |
|---|---|---|---|
| Definir campos para una entidad sin resolver de pertenencia (p. ej. `INVOICE`) | no hay dónde guardar valores | `La entidad '<entityType>' aún no admite campos personalizados (su módulo no está construido).` | 400 |
| Poner valores en una entidad sin resolver | antes se aceptaban para cualquier id, existiera o no; ahora se rechaza | el mismo mensaje | 400 |
| `refEntity` que es un dominio de estatus (Scope=Status) | solo sirven listas de valores (Scope=Lookup) | `La lista '<refEntity>' no existe.` | 400 |

Precisiones: la clave se recorta y se pasa a minúsculas antes de validarse; **una clave de un campo desactivado sigue ocupada** (el 409 `Ya existe el campo…` también aplica); `defaultValue` es texto (MULTISELECT: códigos separados por coma; BOOL: `true`; DATETIME: instante ISO UTC) y no se valida contra la lista; `validationJson` solo evalúa `regex`/`pattern`, `minLength`/`maxLength` (texto) y `min`/`max` (número; en fechas, días respecto a hoy); `DELETE` desactiva (204) y los valores se conservan; la pantalla de administración es Análisis → Campos personalizados (manual de pantallas `frontend/ff1-campos-personalizados.md`).

FAQ:
- **Guardé un valor y me devolvió 400 con varios campos.** El cuerpo `errors` trae, por cada `fieldKey` que
  falló, el mensaje puntual (regla de validación, requerido, o duplicado si el campo es único).

---

### 7.x Campos personalizados en la búsqueda y en las Vistas (Lote 130)

> Dictado de Luis (2026-10-18). El antiguo «Mostrar en listados» (`showInList`) pasó a llamarse **«Mostrar en la búsqueda»**: es la ÚNICA opción del campo para esto.

**Con «Mostrar en la búsqueda» activada**, la lista de la entidad ofrece un filtro con ese campo, **del tipo del campo**:

| Tipo del campo | Filtro en la pantalla | Parámetro del API |
|---|---|---|
| Texto | cuadro de texto (contiene) | `cf.clave=texto` |
| Número | «X (desde)» y «X (hasta)», ambos inclusivos | `cf.clave.from=` · `cf.clave.to=` (igual: `cf.clave=`) |
| Fecha y fecha/hora | rangos sugeridos (Hoy, Esta semana, Este mes…) o Personalizado; el día final cuenta | `cf.clave.from=AAAA-MM-DD` · `cf.clave.to=` |
| Sí/No | lista Sí / No | `cf.clave=true` o `false` |
| Lista, lista de catálogo | lista de opciones (solo activas) | `cf.clave=CODIGO` |
| Selección múltiple | lista de opciones; trae los registros que tienen esa opción (completa, no por pedazos) | `cf.clave=CODIGO` |

- **Dónde:** Órdenes, Clientes, Consignatarios (ubicaciones), Choferes y Vehículos (Flota). «Limpiar» los quita. Entre filtros distintos se cumplen todos.
- **API:** los mismos listados (`GET /orders`, `/clients`, `/locations`, `/drivers`, `/vehicles`) aceptan `cf.<clave del campo>` (la clave en minúsculas). Permiso: el de leer ese listado; sin cambios.
- **Errores (400):** «El campo personalizado 'X' no existe.» · «El campo personalizado 'X' no está habilitado para la búsqueda.» (el campo existe pero no tiene «Mostrar en la búsqueda») · «El valor del filtro 'X' no es válido.» (número o fecha mal escritos; sí/no distinto de `true`/`false`).
- **Cambiar la opción:** activar o quitar «Mostrar en la búsqueda» en Análisis → Campos personalizados muestra u oculta el filtro al instante (la lista de campos se guarda 10 minutos en el navegador: recargar la pantalla).

**En las Vistas (reportes personalizados):** TODA fuente de datos de una entidad con campos personalizados los ofrece como **columnas y filtros** (`cf.clave`), **sin necesidad de «Mostrar en la búsqueda»**. La columna sale con la etiqueta del campo (en el idioma de quien mira) y su tipo real (número, sí/no, fecha o texto), así que ordena, suma y filtra como tal.

## 8. Vistas, indicadores, gráficos y Pulso del día (Análisis)

Requiere el módulo **ANALYTICS**. Todo este bloque exige además el permiso base `analytics.view` (ya que el
controlador lo declara a nivel de clase); crear o editar exige `analytics.manage`.

### 8.1 Cómo funciona el motor

Las fuentes de datos (`IDataSource`) se registran por módulo con una clave de `EntityType` (hoy unas 26: `AUDIT_LOG`,
`SECURITY_EVENT`, `USER`, `CLIENT`, `TRANSPORT_ORDER`, `TRIP`, `PRODUCT`, `STOCK_BALANCE`, `RENTAL`…; `GET /data-sources` devuelve solo las
que el usuario puede leer: módulo encendido y permiso de ver ese módulo). Cada fuente puede declarar un `DateField` (para poder filtrar por
rango de fechas) y relaciones hacia otras fuentes ("secundarias", para combinar muchos-a-uno, ej. traer
`User.FullName` en una vista de `AUDIT_LOG`). Los filtros usan un **DSL propio** (no SQL) con operadores
`eq, ne, gt, gte, lt, lte, contains, startsWith, endsWith, in, notIn, between, isNull, notNull, isTrue, isFalse`
combinables con `and/or/not`. El motor evalúa todo en memoria, sobre un tope de 20.000 filas por fuente.

`GET /api/v1/analytics/data-sources` lista las fuentes disponibles con sus campos, relaciones y campos
personalizados.

### 8.2 Vistas (reportes)

Qué hace: una tabla configurable (columnas, agrupación, orden, filtros, combinación con otra fuente) que se
puede guardar, compartir y ejecutar.

Cómo se usa:
- `GET /api/v1/analytics/reports?baseEntityType=AUDIT_LOG`, `GET .../reports/{id}`
- `POST /api/v1/analytics/reports/{baseEntityType}` (`analytics.manage`)
  ```json
  { "name": "Actividad diaria", "columns": ["CreatedAtUtc","Action","User.FullName"], "secondary": ["User"] }
  ```
- `PUT /api/v1/analytics/reports/{id}` / `DELETE /api/v1/analytics/reports/{id}` (`analytics.manage`)
- `POST /api/v1/analytics/reports/{id}/run` — ejecuta la vista guardada
- `POST /api/v1/analytics/reports/{baseEntityType}/preview` — vista previa sin guardar, útil en el constructor

Validaciones:

| Campo / caso | Mensaje exacto | HTTP |
|---|---|---|
| Rango de fecha con modo inválido | `Modo de rango inválido.` | 400 |
| Modo `CUSTOM` sin ambas fechas | `El rango personalizado necesita Desde y Hasta.` | 400 |
| `dateFrom` > `dateTo` | `Desde no puede ser mayor que Hasta.` | 400 |
| Fuente base no registrada | `La fuente '<key>' no está registrada como EntityType.` | 400 |
| Nombre vacío | `El nombre es obligatorio.` | 400 |
| Nombre de vista repetido en la fuente | `Ya existe una vista '<name>' para <source>.` | 409 |
| Sin columnas ni agrupación | `Una vista necesita al menos una columna o una agrupación.` | 400 |
| Fuente secundaria no combinable | `La fuente <source> no se combina con '<sec>'.` | 400 |
| `filterJson` no es JSON válido | `FilterJson no es JSON válido.` | 400 |
| Vista inexistente o sin visibilidad para el usuario | `Vista '<id>' no encontrado.` | 404 |
| Editar/eliminar un elemento de sistema (`IsSystem`) | `Los elementos por default de la plataforma no se editan ni se eliminan.` | 403 |
| Editar/eliminar sin ser dueño ni comparta con edición | `Solo el dueño puede editar o eliminar este elemento.` | 403 |
| Compartir con usuario/rol que no es del tenant | `El usuario <id> no pertenece a esta compañía.` / `El rol <id> no pertenece a esta compañía.` | 400 |

Formato de lo que guarda una vista (lo arma la pantalla **Vistas e informes**, manual de pantallas `frontend/ff2-vistas.md`):

| Campo | Formato |
|---|---|
| `columns` | claves `"Campo"` (fuente principal), `"REL.Campo"` (fuente combinada; `REL` es la clave de la relación, p. ej. `Client.Name`) o `"cf.<clave>"` (campo personalizado de la fuente principal). Con agrupación puede ir vacío |
| `secondary` | claves de relación de la fuente (`["Client"]`); solo las que `GET /data-sources` lista en `relations` |
| `groupJson` | `{"by":["Campo",…],"aggregates":[{"fn":"COUNT"|"SUM"|"AVG"|"MIN"|"MAX","field":"Campo"}],"totals":true}`. `COUNT` puede ir sin `field`; las demás exigen un campo numérico (`La función SUM requiere un campo.` al correr la vista, no al guardarla). La columna de cada agregado se llama `<fn en minúsculas>_<campo>` (`count_rows` sin campo) |
| `sortJson` | `[{"field":"Campo","dir":"asc"|"desc"}]`; con agrupación, el campo es de grupo o de agregado (`sum_TotalPieces`) |
| `filterJson` | DSL de 16 operadores (el servidor no distingue mayúsculas en el operador: las vistas de sistema traen `notnull`) |
| `/run` | cuerpo `{dateRangeMode,dateFrom,dateTo,skip,take}` (`take` 500 por omisión, máximo 5000); responde `{columns,rows,totals,total}`; `rows` trae además las demás columnas de la fuente (la pantalla solo usa las de `columns`) |

Cambios del lote F-F2 (2026-10-12), hallados al construir la pantalla:

| Caso | Antes | Ahora | HTTP |
|---|---|---|---|
| Crear una vista con el nombre de una **eliminada** (la baja es lógica y `UQ_ReportDefinition` también cuenta las dadas de baja) | `Error interno.` | se crea; la eliminada queda como `nombre (eliminada #id)` | 200 |
| **Renombrar** una vista al nombre de otra activa de la misma fuente | `Error interno.` | `Ya existe una vista '<name>' para <source>.` | 409 |
| `chartType` de una vista | se ignoraba (siempre null) | se guarda y se devuelve; uno desconocido da `Tipo de gráfico: BAR, DONUT o LINE.` | 200 / 400 |

Precisiones: la programación por correo (`ScheduleCron`, `DeliveryEmails`, `DeliveryRangeMode`) se describe en **§8.2.1** y la envía el trabajo `REPORT_DELIVERY`; el `PUT` reemplaza esos tres campos, así que quien edita por API debe reenviarlos (o `null` para quitar la programación). Las únicas rutas de exportación son las del navegador: no hay endpoint de exportación de vistas.

#### 8.2.1 Enviar una vista por correo (Lote 92)

Una vista propia (no de sistema) se puede **programar** para que llegue por correo a una o más personas: en el constructor de vistas, bloque **«Enviar por correo»** (permiso `analytics.manage`).

| Campo | Qué es | Validación (mensaje y código) |
|---|---|---|
| Frecuencia, día y hora | Todos los días, una vez por semana (día 0 domingo a 6 sábado) o una vez al mes (día 1 a 28), a una hora **de la compañía**. Se guarda en `scheduleCron` como cron restringido: `M H * * *`, `M H * * D`, `M H D * *`. | 400 `La programación debe ser diaria, semanal (día 0 a 6) o mensual (día 1 a 28) con una hora válida.` |
| Destinatarios (`deliveryEmails`) | Hasta 10 correos separados por coma o punto y coma; se quitan los repetidos. | 400 `El correo '{correo}' no es válido.` · 400 `Máximo 10 correos destinatarios.` |
| Programación y destinatarios | Van juntos: no hay una sin la otra. | 400 `Una programación necesita al menos un correo destinatario.` · 400 `Los correos destinatarios necesitan una programación.` |
| Período (`deliveryRangeMode`) | Últimos 7 días (por omisión), Últimos 30 días, Este mes o Todo el historial. | 400 `El período del informe enviado debe ser Últimos 7 días, Últimos 30 días, Este mes o Todo.` |

**Cómo se envía.** El trabajo programado `REPORT_DELIVERY` (Sistema → Trabajos programados, cada 5 minutos, activo por omisión) revisa las vistas con programación. Cuando pasa la hora de una vista, la **corre como su dueño** —con los permisos, la visibilidad y el alcance de datos de almacenes y clientes del dueño— y manda a cada destinatario un correo con título `{Compañía} · {Vista} · {fecha}`, el período, la tabla (hasta **200 filas**, con una nota si hay más) y la fila de totales. Una vista se envía **una vez por ocurrencia**: si el servidor estuvo apagado y se perdieron varias, sale una sola con los datos de ahora. **Idioma (F3):** cada destinatario recibe el correo en el idioma de su usuario (si su correo es el de alguien con usuario en Teikem) y un correo suelto, en el del dueño de la vista; ver el [capítulo 61](61-informes-csv-y-resultados-bilingues.md). Al guardar o cambiar la programación, el contador empieza ese momento (no se dispara una hora que ya pasó).

**Resultado.** Cada vista guarda su último envío: **Enviado** (a cuántos y cuántas filas), **Omitido** (el correo no está configurado en la plataforma, o el dueño ya no está activo) o **Con error** (a quiénes no se pudo enviar, o por qué no se pudo correr). Se ve en el mismo bloque. Una vista que falla no impide las demás.

**Enviar ahora.** En una vista guardada, el botón **Enviar ahora** (`POST /api/v1/analytics/reports/{id}/deliver`, `analytics.manage`) manda la vista en ese momento a sus destinatarios y deja el resultado; **no mueve** la programación. Lo puede usar el dueño o quien la comparte con permiso de edición. Errores: 400 `Los informes de sistema no se programan; guarde una copia propia.` · 400 `El informe no tiene dueño para correrlo.` · 400 `El informe no tiene programación ni correos destinatarios.` · 403 `No tiene permiso para enviar este informe.` · 404 si la vista no existe.

### 8.3 Indicadores

Qué hace: un número agregado (conteo, suma, promedio, etc.) sobre una fuente, con su propio rango de fecha.

Cómo se usa: `GET /api/v1/analytics/indicators`, `GET .../{id}`, `GET .../{id}/value`,
`POST /api/v1/analytics/indicators` (`analytics.manage`), `PUT`/`DELETE` igual.

Rango de fecha y Pulso, dos niveles:
- **Rango/Pulso por defecto de la definición** (afecta a todos): `PUT .../{id}/default-date-range`. El dueño
  puede cambiarlo libremente; si es ajeno o de sistema, exige el permiso `analytics.dates`.
- **Preferencia personal** (no toca la definición): `PUT .../{id}/my-date-range` y `PUT .../{id}/my-pulse` —
  cualquier usuario puede fijar su propio rango o si lo quiere ver en su Pulso, sin permiso especial.

Validaciones adicionales: nombre vacío → `El nombre es obligatorio.` (400); nombre repetido →
`Ya existe el indicador '<name>'.` (409); cambiar el rango por defecto sin ser dueño/sistema y sin el permiso →
`Cambiar el rango por defecto de un indicador ajeno o de sistema requiere 'analytics.dates'.` (403); indicador
inexistente/sin visibilidad → `Indicador '<id>' no encontrado.` (404).

### 8.4 Gráficos

Qué hace: igual que un indicador pero agrupado, mostrado como barra/dona (top 8 categorías) o línea (serie
cronológica, últimos 30 puntos).

Cómo se usa: mismos verbos que indicadores en `/api/v1/analytics/charts`, más `GET .../{id}/data` para los
puntos a graficar.

Validaciones: `chartType` debe ser `BAR`, `DONUT` o `LINE` (`Tipo de gráfico: BAR, DONUT o LINE.`, 400);
`groupByField` obligatorio (`El campo de agrupación es obligatorio.`, 400); función de agregación distinta de
`COUNT` sin campo (`La función <fn> requiere un campo.`, 400); campo que no existe en la fuente
(`La fuente <source> no tiene el campo '<field>'.`, 400); nombre vacío/repetido, igual que indicadores pero con
`gráfico` (`Ya existe el gráfico '<name>'.`, 409).

### 8.5 Pulso del día

Qué hace: `GET /api/v1/analytics/pulse` trae los indicadores y gráficos que el usuario marcó para ver a diario
(o que vienen así por default) y que puede ver según su visibilidad (TENANT por defecto, PRIVATE o compartido
explícitamente).

---

## 9. Auditoría y seguridad

Todo este bloque exige el permiso `admin.audit`.

Qué hace: registra automáticamente los cambios en entidades marcadas `[AuditEntity]` (bitácora de cambios,
`AuditLog`), los eventos de acceso/seguridad (`SecurityEvent`: login, lockout, MFA, permiso denegado, etc.), y
ofrece una vista de "actividad" que combina ambos con búsqueda de texto, además de exportarla a CSV.

Cómo se usa:
- `GET /api/v1/audit/changes?entityType=&entityId=&userId=&from=&to=&skip=&take=`
- `GET /api/v1/audit/security-events?eventType=&userId=&from=&to=&skip=&take=`
- `GET /api/v1/audit/activity?kind=all|changes|security&text=&from=&to=&skip=&take=`
- `GET /api/v1/audit/activity/export.csv` (mismos filtros) — descarga `actividad-YYYYMMDD-HHmm.csv` (con la pantalla en inglés, `activity-YYYYMMDD-HHmm.csv`; ver abajo)

Cada fila de cambio trae `correlationId`: el mismo valor que trajo la cabecera `X-Correlation-Id` de la
llamada que produjo el cambio, útil para reconstruir "qué pasó en esa petición".

Entidades que **no** generan bitácora de cambios por diseño (no tienen `[AuditEntity]`): `RefreshToken`,
`MfaRecoveryCode`, `AuditLog`, `SecurityEvent`, `EntityStatusHistory`, `CustomFieldValue`,
`UserAnalyticsPreference`.

Lote 8A — aparatos de almacén en la bitácora:
- Un login por aparato o una consulta de sus usuarios rechazados porque el aparato no existe, su secreto no vale, está
  desactivado o la compañía perdió el módulo WMS queda como `LOGIN` con resultado `FAILURE` y detalle `stage = device`,
  `action` (`login` o `users`) y `reason` (`device_invalid`, `device_inactive` o `tenant_unusable`). Si el aparato
  existe, el evento queda en su compañía; si no, sin compañía (igual que un login con un correo inexistente).
- Registrar un aparato (`POST /api/v1/devices/enroll`) queda como `API_CREDENTIAL`: `SUCCESS` con `action =
  device_enrolled` si el código era válido, `FAILURE` con `action = device_enroll` si el código no valía, venció o
  perdió la carrera contra otro registro simultáneo con el mismo código (mismo evento en los tres casos, sin
  distinguirlos, para no dar pistas).
- Desactivar, reactivar o volver a registrar un aparato que tenía sesiones vivas escribe `TOKEN_REVOKED` con el motivo
  (`device_deactivated`, `device_reactivated` — siempre, aunque no hubiera ninguna sesión viva —, `device_enrolled` o
  `pin_changed`/`pin_removed` cuando lo que se revoca es por un PIN nuevo).
- Los flujos anónimos del aparato (registrar, lista de usuarios, login y heartbeat) nunca toman el usuario de un token que
  venga en la petición: la bitácora del aparato (cambio `USER_DEVICE` del registro, `TOKEN_REVOKED`, evento de registro)
  queda sin usuario.

Lote F10 — la vista "Actividad" (`GET /api/v1/audit/activity`), que usa la pantalla Seguridad y auditoría:
- `total` es el **conteo real** de las dos bitácoras con los filtros aplicados (antes salía de una ventana de `skip + take`
  filas de cada una y crecía al pasar de página). Las páginas se continúan sin repetir ni saltar filas; el orden es por fecha,
  lo más reciente primero. `take` llega hasta 2000.
- `text` se busca en la base, sin distinguir mayúsculas: en el detalle (el JSON de la bitácora o del evento), la IP, el nombre o
  el correo del usuario, la etiqueta o el código del tipo de evento, del resultado, de la acción y de la entidad (por ejemplo
  `Permiso`, `LOGIN`, `Compañía`), y el número de la entidad (`#12` o `12`). Ya no se busca en el texto combinado
  "Acción · Entidad #id" (por ejemplo, `Login · Éxito` no encuentra nada; `Login` sí).
- Cada fila trae además `typeCode` (código de la acción del cambio —`CREATE`, `UPDATE`, `DELETE`, `RESTORE`— o del tipo de
  evento —`LOGIN`, `PERMISSION_DENIED`…—) y `outcomeCode` (resultado del evento: `SUCCESS`, `FAILURE`, `BLOCKED`; vacío en un
  cambio). `/audit/changes` trae `actionCode` y `/audit/security-events` trae `eventTypeCode` y `outcomeCode`. La pantalla
  marca "Alerta" un evento fallido o bloqueado, un permiso denegado o un bloqueo de cuenta; "Evento" el resto; "Cambio" la
  bitácora de cambios.
- `export.csv` del servidor: hasta 2000 filas, columnas `Cuando,Tipo,Usuario,Detalle,IP,Correlacion`; la pantalla
  exporta su propio CSV con lo filtrado (ver el capítulo de pantallas F10).
- **Idioma del `export.csv` (mensajes bilingües F3, 2026-12-02):** lo baja quien hace la petición, así que sale en el idioma de su
  pantalla (`X-Lang`, `?lang=` o `Accept-Language`). En español, como siempre; en inglés, encabezados `When,Type,User,Detail,IP,Correlation`,
  archivo `activity-YYYYMMDD-HHmm.csv` y el tipo de registro «Change»/«Security» (en español «Cambio»/«Seguridad»; antes salía el código
  `change`/`security`). Las etiquetas de acción, entidad, evento y resultado ya salían en el idioma de la pantalla. El detalle (JSON) no se traduce.

### 9.1 Sesiones de toda la compañía (Lote F10)

Qué hace: lista las sesiones activas (refresh tokens vivos de la compañía activa) de **todos** los usuarios —no solo las
propias como `GET /auth/sessions`— y permite revocar una o todas las demás. Es la tabla "Sesiones activas" de Seguridad y
auditoría → Sesiones y MFA (maestro, módulo D: "sesiones revocables… revocación por dispositivo o global").

Quién puede: listar, `admin.audit`; revocar, además `admin.users`. "Cerrar las demás sesiones" exige además
**reautenticación reciente** (AAL2): sin ella, 403 `aal2_required` y la web pide la contraseña y reintenta.

Cómo se usa:
- `GET /api/v1/audit/sessions` → arreglo de `{ id, userId, userName, userEmail, deviceInfo, deviceName, isDevice, ipAddress,
  lastActivityUtc, expiresAtUtc, isCurrent }`, de la más reciente a la más vieja. `lastActivityUtc` es la última renovación
  de la sesión (ocurre cada vez que vence el token de acceso, 15 minutos, mientras se usa). `isDevice`/`deviceName`: sesión de
  un aparato de almacén ("ZEBRA-01 · Muelle 1"). `isCurrent`: la sesión de quien consulta.
- `DELETE /api/v1/audit/sessions/{id}` → 204: revoca esa sesión (de cualquier usuario de la compañía).
- `POST /api/v1/audit/sessions/revoke-others` → `{ "revoked": N }`: revoca todas las sesiones activas de la compañía salvo la
  de quien lo pide.

Efectos: la sesión revocada ya no se puede renovar; el token de acceso que ya tenía sigue vivo hasta que vence (15 minutos como
máximo; no se cambia el sello de seguridad del usuario, que cerraría también sus sesiones en otras compañías). Cada revocación
escribe `TOKEN_REVOKED` (una: atribuido al dueño de la sesión, detalle `scope = company_session`, `session` y `by` = quien la
revocó; las demás: atribuido a quien lo pidió, `scope = company_others`, `count` y `users`). **Ojo:** si el aparato o navegador
de la sesión revocada intenta renovarla, el servidor lo trata como reutilización de un token y revoca **todas** las sesiones de
ese usuario (comportamiento previo del lote 1, igual que al revocar desde Mi cuenta): el usuario vuelve a entrar en todos sus
aparatos.

| Caso | Mensaje exacto | HTTP |
|---|---|---|
| Revocar la propia sesión desde la lista | `La sesión actual no se revoca desde la lista; use Salir.` | 409 |
| Sesión que no existe, ya revocada, vencida o de otra compañía | `Sesión '<id>' no encontrada.` | 404 |
| Sin `admin.audit` (listar) o sin `admin.users` (revocar) | sin cuerpo (la web lo trata como `forbidden`); queda el evento `PERMISSION_DENIED` | 403 |
| "Cerrar las demás" sin reautenticación reciente | `Esta acción requiere reautenticación reciente (AAL2).` (`code: aal2_required`) | 403 |

FAQ:
- **Un usuario intentó algo sin permiso, ¿queda registro?** Sí: cada intento fallido por falta de permiso
  genera un evento `PERMISSION_DENIED` (visible con `admin.audit` en `/audit/security-events` o `/audit/activity`).

---

## 10. Módulos por tenant

Qué hace: cada compañía enciende solo los módulos de negocio que usa (por ejemplo, Advance usa última milla,
COD, almacén con lote/serie y equipos en alquiler, pero no cross-dock ni marítimo). El menú y los endpoints
protegidos con `[RequireModule]` solo funcionan si el módulo está encendido.

Lista de 16 módulos (`ModuleKeys`): `LTL_GROUND` (Transporte; **desde 2026-10-26 ya no es núcleo**: se puede apagar por compañía, y `COD` depende de él), `COD`, `WMS_LOTSERIAL`, `CROSSDOCK`,
`RENTAL_EQUIPMENT`, `RENTAL_BILLING` (depende de `RENTAL_EQUIPMENT`), `MARITIME`, `CLIENT_PORTAL`,
`CUSTOM_FIELDS` (depende de `ANALYTICS`), `PURCHASING`, `CATALOG`, `ANALYTICS`, `SYSTEM` (núcleo) y, desde el Lote 49,
`SALES_ORDERS` (Órdenes de venta; depende de `WMS_LOTSERIAL`), `TAX` (Impuestos / IVU; sin dependencias) y `BILLING`
(Facturación; **sin dependencias desde 2026-10-26**: antes dependía de `SALES_ORDERS`, y con ella de `WMS_LOTSERIAL`, pero desde el Lote 74 también factura el flete de transporte y el COD, que no usan ventas ni inventario; una compañía de transporte la enciende sola, y la venta de producto se factura si además tiene Órdenes de venta). Los tres nuevos **solo están definidos**: ninguna compañía los tiene encendidos
todavía y no abren ninguna pantalla hasta que se construyan (impuestos y ventas). El módulo **núcleo** (`SYSTEM`) no se puede apagar. **Transporte** (`LTL_GROUND`) sí: al apagarlo se apagan sus pantallas y endpoints (órdenes, rutas, escaneo, reclamaciones, **choferes, flota, vehículos y zonas de despacho**, liquidación a choferes) y, en cascada, **COD**; el almacén, el inventario, la facturación y el resto siguen. Lo apaga el administrador de la plataforma en Sistema → Módulos; una compañía nueva nace con Transporte encendido. Los avisos (notificaciones) no son un módulo: van siempre disponibles bajo `SYSTEM`.

Quién puede: ver la lista, cualquier autenticado; encender/apagar, `admin.tenant` **+ AAL2**.

Cómo se usa:
- `GET /api/v1/modules`
- `PUT /api/v1/modules/{moduleKey}` `{ "isEnabled": true }`

Reglas: encender exige que la dependencia (si tiene) ya esté encendida; apagar un módulo apaga en cascada a
los que dependen de él; un módulo sin fila para el tenant se considera apagado (default seguro).

Validaciones:

| Caso | Mensaje exacto | HTTP |
|---|---|---|
| Módulo desconocido | `Módulo '<moduleKey>' no encontrado.` | 404 |
| Encender sin la dependencia encendida | `'<módulo>' depende de '<dependencia>', que debe encenderse primero.` | 409 |
| Apagar un módulo núcleo | `'<módulo>' es un módulo núcleo y no se puede apagar.` | 409 |
| Endpoint de un módulo apagado | `El módulo '<moduleKey>' no está habilitado para esta compañía.` | 403 |
| Sin AAL2 reciente | `Esta acción requiere reautenticación reciente (AAL2).` | 403 |

FAQ:
- **No veo la pantalla de Campos personalizados / Análisis.** Revisa que el módulo `ANALYTICS` (y si aplica,
  `CUSTOM_FIELDS`) esté encendido para tu compañía en `GET /api/v1/modules`, y que tu usuario tenga
  `analytics.view`.

---

## 11. Configuración de la compañía (Tenant)

Qué hace: ajustes generales del tenant: nombre/razón social/identificación fiscal, idioma por defecto, máscara
de días laborales, tope de paradas por ruta por defecto, tipos de servicio/paquete por defecto, si el MFA es
obligatorio, ventana de AAL2, días de duración de sesión, marca (branding) y feriados/calendario laboral.

Quién puede: ver, cualquier autenticado; editar, `admin.tenant`.

Cómo se usa:
- `GET /api/v1/tenant/settings`
- `PUT /api/v1/tenant/settings` (campos parciales, ej. `{ "aal2WindowMinutes": 60 }`)
- `GET /api/v1/tenant/holidays?year=2026`
- `POST /api/v1/tenant/holidays` `{ "date": "2026-01-01", "name": "Año Nuevo", "isRecurring": true }` — una fecha que ya tiene un
  feriado activo es **409** (`Ya hay un feriado en esa fecha.`, también en `errors.date`) y no pisa el existente; un feriado
  quitado antes (`DELETE`) sí se puede volver a agregar en esa fecha (se reactiva con los datos nuevos).
- `DELETE /api/v1/tenant/holidays/{id}`
- `GET /api/v1/tenant/work-days?n=7` — últimos N días hábiles (sin fines de semana ni feriados), para
  tendencias/SLA

Validaciones:

| Campo | Regla | Mensaje exacto | HTTP |
|---|---|---|---|
| `defaultLangCode` | solo `es` o `en` (desde 2026-12-02; antes «Código de idioma de 2 letras.») | `El idioma debe ser «es» (español) o «en» (inglés).` | 400 |
| `workDaysMask` | 1-127 | `Máscara inválida (1-127).` | 400 |
| `maxStopsPerRouteDefault` | ≥ 1 | `Debe ser ≥ 1.` | 400 |
| `aal2WindowMinutes` | 15, 30 o 60 (un valor ya guardado distinto se conserva si se reenvía igual) | `La ventana de reautenticación debe ser de 15, 30 o 60 minutos.` | 400 |
| `sessionMinutes` / `deviceSessionMinutes` / `driverSessionMinutes` (la vida de la sesión va **solo en minutos**; sin configurar valen 30 días; desde 2026-10-26 ya no existen `sessionDays` ni `deviceSessionDays`) | 1 a 525600 minutos (365 días) | `La duración debe estar entre 1 minuto y 365 días (8760 horas).` | 400 |
| `phoneNumber` (2026-10-26; `""` lo quita) | 7 a 15 dígitos; solo dígitos, espacios, guiones, puntos, paréntesis, `+` y `ext`; hasta 30 caracteres | `El teléfono debe tener entre 7 y 15 dígitos (puede llevar espacios, guiones, paréntesis, «+» y «ext»).` | 400 |
| `address` / `postalAddress` (2026-10-26: domicilio y dirección postal; `postalSameAsAddress: true` quita la postal) | `line1` y `city` obligatorios; línea hasta 200, ciudad y estado hasta 100, código postal hasta 20; `country` de 2 letras (`PR` si no se manda) | `La dirección (línea 1) es obligatoria.` / `La ciudad es obligatoria.` / `No puede pasar de {max} caracteres.` (el error trae el campo: `address.line1`, `postalAddress.city`…) | 400 |
| `name` (2026-10-26) | solo el administrador de la plataforma lo cambia; no puede repetir el de otra compañía; hasta 200 caracteres | `Solo el administrador de la plataforma cambia el nombre de la compañía.` (403) / `Ya existe una compañía con ese nombre.` (409) | 403 / 409 |
| `brandingJson` | las reglas de la marca (sección 11.2: tamaño, JSON, campos, colores, contraste, matiz) | los de la tabla de la sección 11.2 | 400 |
| `defaultManualIssueReason` (2026-10-11 b: «Motivo por default del despacho manual»; `""` = sin default; ver [06 §7c](06-inventario-y-almacen.md#7c-motivo-por-default-del-despacho-manual-2026-10-11-b)) | código de la lista `ManualIssueReason` activo y habilitado para la compañía | `El motivo {CÓDIGO} no existe o está inactivo.` (`errors.defaultManualIssueReason`) | 400 |
| Nombre de feriado vacío | — | `El nombre es obligatorio.` | 400 |
| Fecha de feriado ya registrada | — | `Ya hay un feriado en esa fecha.` | 409 |
| Feriado inexistente | — | `Feriado '<id>' no encontrado.` | 404 |

### 11.1 Región y formatos de la compañía (2026-10)

Qué hace: guarda **en la base de datos** (tabla `Tenant`) la zona horaria de la compañía, su moneda y los formatos con que se
muestran fechas, horas, dinero, números y teléfonos. Solo hay dos regiones, **Puerto Rico (`PR`)** y **Estados Unidos (`US`)**;
la región trae un juego completo de valores por defecto y **cada valor se puede cambiar por separado**. Si algún valor difiere
del juego de su región, la compañía queda como *Personalizada* (`isRegionCustomized = true`).

- **La zona horaria decide "hoy".** Las fechas se guardan en UTC; "hoy", los días locales y los días hábiles cuentan en la zona
  de la compañía. Lo usan: filtros por día del Kárdex y su resumen, fecha de detección de descuadres, "lo cambiado" del conteo
  cíclico, la franja "Almacén hoy" del Pulso (que devuelve la zona con que contó los días en `timeZone`), los rangos de fechas
  de vistas, indicadores y gráficos, la ventana "hoy" de Actividad reciente, el "hoy" de las fuentes de análisis y
  `GET /api/v1/tenant/work-days`. Desde el Lote 20 también lo usan **todas las pantallas y servicios con fecha de negocio**:
  órdenes (cotización y contrato vigente), rutas y trips (día de la ruta, monitor, despacho, escaneo de salida), flota y
  mantenimiento (documentos por vencer, disponibilidad, órdenes de trabajo, programas), tarifas y contratos (vigente hoy, "no
  puede ser anterior a hoy"), servicios especiales, choferes, productos, compras (fecha de la orden por defecto) y las reglas de
  fecha de los campos personalizados (`min`/`max` en días relativos a hoy). **Qué significa "hoy"**: el día que marca el reloj
  de la pared de la compañía. En Puerto Rico a las 9:00 p. m. del 2 de octubre sigue siendo 2 de octubre aunque en UTC ya sea
  el 3; el día cambia a la medianoche local. Los **instantes** (hora de creación, de confirmación, expiración de una sesión o de
  un código) no cambian: siguen en UTC y la pantalla los muestra en la zona de la compañía. Un cambio de zona se aplica desde la
  petición siguiente (con varias instancias del servidor, a más tardar en 10 minutos). Sin compañía en contexto (procesos
  automáticos, carga inicial) "hoy" se cuenta en la zona por defecto, `America/Puerto_Rico`.
- **El idioma no es la región.** El idioma de la interfaz es de cada usuario y solo decide en qué idioma salen los nombres de
  días y meses; la región decide el orden, los separadores, la hora y la moneda. `defaultLangCode` es solo el idioma con que
  empieza un usuario nuevo.
- **Teléfonos:** se guardan solo con dígitos y se muestran con la máscara de la compañía (cada `#` es un dígito).

Quién puede: ver, cualquier usuario con sesión (no exige permiso ni módulo); cambiar, permiso **`admin.tenant`** (módulo
núcleo, siempre encendido). Los cambios quedan en la bitácora de cambios de la compañía (Seguridad y auditoría → Cambios,
entidad `TENANT`, con el valor anterior y el nuevo de cada campo).

Cómo se usa (pantalla Ajustes de la compañía → pestaña **Región y formatos**; la pantalla web llega en la fase de frontend):
- `GET /api/v1/tenant/settings` — trae los 14 campos y `isRegionCustomized`.
- `GET /api/v1/tenant/format-options` — las dos regiones con sus valores por defecto y los valores permitidos de cada campo
  (para las listas de la pantalla y para "Restaurar valores de la región").
- `PUT /api/v1/tenant/settings` — parcial, como el resto de los ajustes (un campo que no se manda no cambia):
  - **Cambiar de región sin otros campos** carga el juego completo de esa región: `{ "regionCode": "US" }` deja la zona en
    `America/New_York` y todo lo demás con los valores de Estados Unidos.
  - **Cambiar de región con campos** parte de los valores de la región nueva y los campos enviados mandan:
    `{ "regionCode": "PR", "timeFormat": 24 }` → valores de Puerto Rico con hora de 24 horas.
  - **Un campo suelto** (sin `regionCode`, o con la misma región) cambia solo ese campo: `{ "dateOrder": "DMY" }`.
  - **Restaurar valores de la región:** enviar el juego de la región que trae `format-options` (mandar solo la región actual no
    cambia nada, porque no es un cambio de región).
- `POST /api/v1/platform/tenants` acepta los mismos campos (sección 12): sin `regionCode` la compañía nace con Puerto Rico.

Valores por región:

| Campo | Significado | Puerto Rico (`PR`) | Estados Unidos (`US`) | Valores permitidos |
|---|---|---|---|---|
| `regionCode` | Región | `PR` | `US` | `PR`, `US` |
| `timeZoneId` | Zona horaria (nombre IANA) | `America/Puerto_Rico` | `America/New_York` | cualquier zona que conozca la plataforma |
| `currencyCode` | Moneda base (ISO 4217) | `USD` | `USD` | 3 letras |
| `currencySymbol` | Símbolo de moneda | `$` | `$` | 1 a 3 caracteres |
| `currencySymbolPosition` | Posición del símbolo | `B` (antes: $1,234.50) | `B` | `B` antes, `A` después |
| `currencyDecimals` | Decimales del dinero | 2 | 2 | 0, 2, 3 |
| `dateOrder` | Orden de la fecha | `MDY` (10/02/2026)* | `MDY` | `MDY`, `DMY`, `YMD` |
| `dateSeparator` | Separador de fecha | `/` | `/` | `/`, `-`, `.` |
| `timeFormat` | Hora | 12 (3:30 p. m.) | 12 | 12, 24 |
| `weekStartDay` | Primer día de la semana | 0 (domingo) | 0 | 0 domingo, 1 lunes |
| `thousandsSeparator` | Separador de miles | `,` | `,` | `,`, `.`, espacio |
| `decimalSeparator` | Separador decimal | `.` | `.` | `.`, `,` (nunca igual al de miles) |
| `phoneCountryCode` | Código de país del teléfono | `+1` | `+1` | `+` y 1 a 4 dígitos |
| `phoneMask` | Máscara del teléfono | `(###) ###-####` | `(###) ###-####` | hasta 30 caracteres con al menos un `#` |

\* El orden MM/DD/AAAA para Puerto Rico es un valor por defecto pendiente de confirmar con el dueño del producto.

Normalización: la región, el código de moneda, la posición del símbolo y el orden de la fecha se aceptan en minúsculas y se
guardan en mayúsculas; se quitan los espacios de las orillas (salvo en los separadores, donde el espacio es un valor válido).
La zona horaria también se acepta con su nombre de Windows (`SA Western Standard Time`, `Eastern Standard Time`) y se guarda con
el nombre IANA de la región de la compañía (`America/Puerto_Rico`, `America/New_York`).

Validaciones (400, `ValidationException`; el mensaje sale en `title` y en `errors.<campo>`; si hay error **no se guarda nada**
del pedido, tampoco los otros ajustes que vinieran junto):

| Campo (`errors.<campo>`) | Regla | Mensaje exacto | HTTP |
|---|---|---|---|
| `regionCode` | `PR` o `US` | `Región desconocida: '<valor>'. Use PR (Puerto Rico) o US (Estados Unidos).` | 400 |
| `timeZoneId` | no vacía | `Indique la zona horaria de la compañía, por ejemplo America/Puerto_Rico.` | 400 |
| `timeZoneId` | la conoce la plataforma (máx. 64) | `La zona horaria '<valor>' no la reconoce la plataforma. Use un nombre IANA, por ejemplo America/Puerto_Rico o America/New_York.` | 400 |
| `currencyCode` | 3 letras | `El código de moneda debe ser de 3 letras mayúsculas (ISO 4217), por ejemplo USD.` | 400 |
| `currencySymbol` | 1 a 3 caracteres | `El símbolo de moneda es obligatorio y de 1 a 3 caracteres, por ejemplo $.` | 400 |
| `currencySymbolPosition` | `B` o `A` | `La posición del símbolo de moneda debe ser B (antes del monto) o A (después).` | 400 |
| `currencyDecimals` | 0, 2 o 3 | `Los decimales de la moneda deben ser 0, 2 o 3.` | 400 |
| `dateOrder` | `MDY`, `DMY`, `YMD` | `El orden de la fecha debe ser MDY (mes/día/año), DMY (día/mes/año) o YMD (año/mes/día).` | 400 |
| `dateSeparator` | `/`, `-`, `.` | `El separador de fecha debe ser '/', '-' o '.'.` | 400 |
| `timeFormat` | 12 o 24 | `El formato de hora debe ser 12 o 24.` | 400 |
| `weekStartDay` | 0 o 1 | `El primer día de la semana debe ser 0 (domingo) o 1 (lunes).` | 400 |
| `thousandsSeparator` | `,`, `.` o espacio | `El separador de miles debe ser coma (','), punto ('.') o espacio (' ').` | 400 |
| `decimalSeparator` | `.` o `,` | `El separador decimal debe ser punto ('.') o coma (',').` | 400 |
| `decimalSeparator` | distinto del de miles (el resultado final, contando el valor guardado) | `El separador de miles y el decimal no pueden ser el mismo` | 400 |
| `phoneCountryCode` | `+` y 1 a 4 dígitos | `El código de país del teléfono debe ser '+' seguido de 1 a 4 dígitos, por ejemplo +1.` | 400 |
| `phoneMask` | 1 a 30 caracteres sin acentos, con al menos un `#` | `La máscara de teléfono debe tener de 1 a 30 caracteres sin acentos y al menos un '#' (cada # es un dígito), por ejemplo (###) ###-####.` | 400 |
| PUT sin `admin.tenant` | — | `Falta el permiso 'admin.tenant'.` | 403 |

Casos frecuentes:
- *Quiero coma decimal y punto de miles* (1.234,50): mandar los dos en el mismo pedido,
  `{ "thousandsSeparator": ".", "decimalSeparator": "," }`. Mandar solo uno choca con el otro valor guardado y da el 400 de
  separadores iguales (la pantalla intercambia el otro sola).
- *Cambié la zona y "hoy" sigue igual*: "hoy" solo cambia si en la zona nueva ya es otro día; la zona se aplica desde la
  petición siguiente (en un servidor con varias instancias, a más tardar en 10 minutos).
- *La compañía aparece como Personalizada*: algún campo difiere de su región; "Restaurar valores de la región" la devuelve.

---

**Cómo se escribe una fecha o una hora (2026-10-21).** Todos los campos de fecha de la web son el mismo control y siguen este formato (**Región y formatos**):
- **Al entrar al campo** (con el mouse, el dedo o el teclado) **se abre el calendario solo**, y se puede seguir escribiendo; al completar la fecha (o borrarla entera) se cierra, para no tapar los botones de la pantalla, y tocar el campo lo vuelve a abrir. El botón del calendario a la derecha lo abre y lo cierra; **Esc** lo cierra; con la flecha ↓ se entra al calendario y con las flechas, **AvPág** y **RePág** se mueven los días y los meses; los atajos **Hoy** y **Limpiar** están abajo. El calendario empieza la semana donde diga la compañía y los días fuera de los límites del campo (por ejemplo «no antes de hoy») no se pueden elegir.
- **Solo números:** no hay que escribir barras ni guiones; el campo los pone solo con el **orden y el separador de la compañía** (Puerto Rico: `10212026` → `10/21/2026`). Un día que no existe (30 de febrero) se marca en rojo y no se acepta.
- **Pegar una fecha:** si se entiende (el orden de la compañía con cualquier separador, o el formato `2026-10-21`), se cambia al formato de la compañía; si no se entiende (año de 2 dígitos, texto, un mes que no existe…), se **rechaza**: el campo queda como estaba y avisa `No se entiende esa fecha: use MM/DD/YYYY.`.
- **Fecha y hora:** la fecha va con su calendario y, al completarla, el cursor pasa a la **hora**, que se escribe aparte solo con números (`0930` → `09:30`; un `9` se completa a `09`). Con hora de 12 hay un selector **AM/PM**. Una hora pegada (`9:30 pm`) se cambia al formato; si no se entiende, se rechaza. La hora también se puede **escoger**: el ícono del reloj dentro del campo (o tocar la hora vacía) abre el selector de hora del navegador (2026-12-15). Los campos de solo hora (por ejemplo «Hora de corte» o la hora de un trabajo programado) abren ese selector al tocarlos vacíos.
- Una fecha que existe pero cae fuera de los límites del campo se **marca en rojo** y la pantalla muestra su propio mensaje (por ejemplo «La fecha no puede ser futura»).
- **En las apps (2026-12-15):** toda fecha se puede escribir o escoger en un calendario que abre el **ícono del calendario** junto al campo, o tocar el campo vacío. App del vendedor: «Fecha requerida» del pedido (calendario del teléfono). Portal del cliente en el teléfono: todas sus fechas (nuevo envío, filtros, avisos de llegada y de salida, vencimiento del lote), con **Hoy**, **Quitar fecha** y **Cancelar**; en la computadora, el calendario del navegador. Aparato de almacén: el vencimiento del lote al recibir y en «Otra posición» del conteo se sigue escribiendo con el teclado o el lector y, al lado, el botón con el ícono abre el calendario; el día escogido queda escrito con el formato de la compañía. El inventario completo está en `docs/auditoria-campos-de-fecha-2026-12-15.md`.

### 11.2 Marca por compañía: colores y logos (Lote 19)

Qué hace: la compañía elige el **tema de color** de su interfaz (uno de 14 predefinidos —el de **Advance Logistics**, azul marino, naranja y gris, es el de por defecto— o colores propios) y sube sus **logos**.
Los colores se guardan en `Tenant.BrandingJson`; los cuatro logos, en la tabla `TenantBrandLogo` de la base. El servidor **valida
la marca con las mismas reglas y los mismos números que la pantalla** (un tema inválido entrado por API dejaría la interfaz
ilegible para toda la compañía) y valida el **contenido real** de cada logo.

Quién puede: **ver** la marca y los logos, cualquier usuario con sesión (es la marca de la interfaz; no exige permiso ni módulo);
**cambiarlos**, permiso **`admin.tenant`** (módulo núcleo, siempre encendido). Los cambios quedan en la bitácora de cambios
(entidad `TENANT` para la marca y `TENANT_LOGO` para los logos, con quién, cuándo, tipo y tamaño; **nunca el archivo**).

#### Colores (`brandingJson`)

Forma: `{ "preset": "bosque", "useCustom": false, "custom": { "flow": "#F37123", "action": "#F37123", "money": "#6C757D", "neutral": "#03204B" } }`.
Los campos son opcionales (por defecto: tema `advance`, sin colores propios); con `useCustom: true` mandan **tres roles por elemento**
(Lote 138): `custom.flow` = **primario** (barras, navegación, pestañas), `custom.action` = **acción** (botones principales, enlaces y
foco; opcional: sin él es el mismo que el primario), `custom.money` = **acento** (chips, marcas, contadores y el dinero: COD,
facturación, liquidación) y `custom.neutral` (tono base, de donde salen fondos, paneles, líneas y texto; su saturación se
acota a 0.45). El texto sobre cada color de marca lo escoge el sistema: blanco si da contraste AA (4.5:1) y, si no, azul marino
oscuro (un botón naranja no lleva letras blancas). Temas: `advance` (por defecto), `teikem` (azul y naranja), `marino`, `acero`, `carretera`, `granate`, `vino`, `bosque`, `selva`,
`oliva`, `turquesa`, `indigo`, `violeta`, `grafito`. Los colores de estado (verde, ámbar, rojo) **no** se personalizan. Un
`brandingJson` vacío (`""`) quita la marca (vuelve la de por defecto, Advance Logistics).

Se revisa en este orden y se informa **el primer fallo** (400, campo `brandingJson` en `errors`, el mensaje también en `title`):

| Regla | Mensaje exacto |
|---|---|
| Más de 4096 caracteres | `La marca es demasiado grande (máximo 4096 caracteres); los logos se suben aparte.` |
| No es JSON | `La marca no es un JSON válido.` |
| La raíz no es un objeto (arreglo, texto, número, `null`) | `La marca debe ser un objeto JSON.` |
| Campo que no es de la marca (`<campo>` o `custom.<campo>`) | `La marca trae un campo desconocido: '<campo>'.` |
| Color de estado (`ok`, `warn`, `danger`, `info`, `status`, `statusColors`, en cualquier mayúscula) | `Los colores de estado (ok, warn, danger, info) no se pueden personalizar: '<campo>'.` |
| Tipo equivocado (`preset` no es texto, `useCustom` no es verdadero/falso, `custom` no es objeto, un color no es texto) | `El campo '<campo>' tiene un tipo inválido.` |
| Color que no es hexadecimal `#RGB` o `#RRGGBB` (el `#` es opcional; sin espacios) | `El color 'custom.<flow\|money\|neutral>' no es hexadecimal (use #RGB o #RRGGBB).` |
| Tema predefinido que no existe (se distingue mayúscula) | `El tema predefinido '<id>' no existe.` |
| Contraste insuficiente contra el panel del propio tema: texto ≥ 7:1; texto atenuado, color de operación y color de dinero ≥ 4.5:1; en modo oscuro y luego en claro | `El contraste <del texto\|del texto atenuado\|del color de operación\|del color de dinero> en modo <oscuro\|claro> es <r>:1; el mínimo es <m>:1.` |
| Los dos acentos (primario y acento) a menos de 40° de matiz | `Los colores de operación y de dinero son demasiado parecidos: <d>° de separación y el mínimo es 40°.` |

Los 14 temas predefinidos pasan todas las comprobaciones. El color de acción propio se comprueba como los demás (≥ 4.5:1 contra el panel, en los dos modos: `El contraste del color de acción en modo <oscuro|claro> es <r>:1; el mínimo es 4.5:1.`) y solo cuando es distinto del primario. Con `useCustom: false` los colores de `custom` se revisan en su formato
pero no entran en el contraste (manda el tema).

#### Logos (`/api/v1/tenant/brand/logos`)

Cuatro **ranuras**: `lockup` (lockup completo para fondo claro), `lockup-inverted` (para fondo oscuro), `mark` (marca cuadrada
para fondo claro) y `mark-inverted`. La interfaz usa la variante invertida en el tema oscuro y la normal en el claro; si la
compañía solo subió una de las dos, se usa en ambos temas; sin ninguna, el logo de Teikem. La marca cuadrada no sustituye al
lockup (ni al revés): sin `mark`, la barra lateral colapsada muestra el símbolo de Teikem.

- `GET /api/v1/tenant/brand/logos` — los logos que tiene la compañía (sin el archivo): `slot`, `contentType`, `sizeBytes`, `eTag`
  (SHA-256 del archivo) y `updatedAtUtc`. Solo sesión.
- `GET /api/v1/tenant/brand/logos/{slot}` — el archivo. Solo sesión (por eso la web lo baja con el token y lo muestra como
  imagen). Cabeceras: `ETag` y `Last-Modified` (con `If-None-Match` responde **304**), `Cache-Control: private, no-cache`,
  `X-Content-Type-Options: nosniff` y `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox`
  (el archivo no ejecuta nada ni abierto directamente).
- `PUT /api/v1/tenant/brand/logos/{slot}` — sube o reemplaza (`admin.tenant`). `multipart/form-data` con el archivo en el campo
  `file`. Responde el logo guardado.
- `DELETE /api/v1/tenant/brand/logos/{slot}` — quita el logo (`admin.tenant`; baja lógica, el binario se libera). 204.

Formatos **SVG, PNG, JPG y WebP, hasta 512 KB (524.288 bytes)**. El tipo se decide por el **contenido** (cabecera y estructura),
nunca por la extensión ni por el tipo que declare el navegador; si se declara una imagen de otro tipo, se rechaza.

| Caso | Mensaje exacto | HTTP |
|---|---|---|
| Ranura que no existe | `Ranura de logo '<slot>' no encontrada.` | 404 |
| Leer o quitar una ranura sin logo | `Logo '<slot>' no encontrado.` | 404 |
| Sin archivo (campo `file` ausente o vacío) | `Seleccione un archivo de logo.` | 400 |
| Más de 512 KB (se rechaza por el largo declarado, o mientras se lee si no lo declara, sin recibir el resto) | `El logo supera el tamaño máximo de 512 KB.` | 413 |
| No es SVG, PNG, JPG ni WebP (texto, PDF, GIF, HTML, UTF-16…) | `Formato no admitido: el logo debe ser SVG, PNG, JPG o WebP.` | 415 |
| Declara un tipo de imagen distinto del real | `El contenido del archivo (<real>) no coincide con el tipo declarado (<declarado>).` | 415 |
| La petición no es `multipart/form-data` | (sin cuerpo; lo rechaza el enrutamiento) | 415 |
| PNG, JPG o WebP truncado o dañado | `El archivo está dañado o incompleto y no se puede usar como logo.` | 400 |
| Subida multipart rota o cortada | `La subida del logo llegó incompleta o mal formada. Vuelva a intentarlo.` | 400 |
| SVG que no es XML válido | `El SVG no es un XML válido.` | 400 |
| SVG con `DOCTYPE` o entidades | `El SVG no se acepta: declara DOCTYPE o entidades.` | 400 |
| SVG con un elemento activo: `script`, `foreignObject`, `iframe`, `frame`, `frameset`, `object`, `embed`, `applet`, `link`, `meta`, `base`, `audio`, `video`, `canvas`, `set`, `animate` | `El SVG no se acepta: contiene el elemento <nombre>, que puede ejecutar código o cargar contenido externo.` | 400 |
| SVG con un atributo `on…` (`onload`, `onclick`…) | `El SVG no se acepta: el atributo '<atributo>' ejecuta código.` | 400 |
| SVG con `javascript:` o `vbscript:` en un atributo (aunque lo disfracen con espacios o saltos) | `El SVG no se acepta: el atributo '<atributo>' contiene un enlace de script (javascript:).` | 400 |
| SVG cuyo `href`/`src` apunta fuera del archivo (solo se permiten `#id` y `data:image/png\|jpeg\|webp\|gif;base64,…`) | `El SVG no se acepta: el atributo '<atributo>' apunta fuera del archivo (solo se permiten referencias internas #id).` | 400 |
| SVG con una hoja de estilos (`<style>` o `style=""`) que importa o referencia contenido externo (`@import`, `url()` que no sea `#id`/imagen incrustada, `expression()`) | `El SVG no se acepta: una hoja de estilos importa o referencia contenido externo.` | 400 |

Sin permiso, `PUT` y `DELETE` responden 403; sin sesión, todo responde 401. Cada compañía solo ve, lee y quita **sus** logos (el
`TenantId` sale de la sesión; los de otra compañía responden como si no existieran).

Casos frecuentes:
- **Subí un PNG y dice que el formato no se admite.** El contenido no es un PNG (por ejemplo, un archivo renombrado, o un GIF/WebP
  mal convertido). Ábralo y guárdelo de nuevo como PNG.
- **El SVG de mi diseñador no se acepta.** Los SVG de Illustrator, Figma o Inkscape casi nunca traen contenido activo; el mensaje
  dice cuál elemento o atributo lo causó (por ejemplo un `<image>` con enlace externo, o un `<style>` con `@import` de fuentes).
  Incruste la imagen (`data:image/png;base64`) o convierta los textos a trazos.
- **Cambié el logo y otro usuario ve el anterior.** Cada pantalla revisa los logos al abrirse y al volver a la ventana; recargar
  la página lo trae de inmediato.


**Logo en la pantalla de entrada (2026-10-22).** Antes de iniciar sesión, la pantalla de entrada muestra el logo de una compañía, en este orden: **(1)** la **última compañía con la que entró esa computadora** (por login o al cambiarla en el desplegable del encabezado; se recuerda en el navegador), **(2)** la compañía que tiene como **dominio propio** la dirección con la que se abrió la página (`logistica.miempresa.com`), **(3)** la que tiene como **subdominio** su primera parte (`depot` en `depot.teikem.com`) y **(4)** el logo de Teikem. Solo se muestran el nombre y los logos (nada más de la compañía). El dominio y el subdominio los fija **solo el administrador de la plataforma**: `PUT /api/v1/platform/tenants/{publicId}/domains` con `{ "customDomain": "...", "subdomain": "..." }` (vacío = quitarlo; ver `GET /api/v1/platform/tenants`). Errores: **400** «El dominio no es válido. Escríbalo como logistica.miempresa.com, sin https:// ni rutas.» / «El subdominio no es válido. Use solo letras minúsculas, números y guiones (por ejemplo depot).»; **409** «Ese dominio ya lo usa otra compañía.» / «Ese subdominio ya lo usa otra compañía.»; **404** si la compañía no existe. Lectura pública (sin sesión, 120 por minuto por IP): `GET /api/v1/public/brand` y `GET /api/v1/public/brand/logo/{slot}`; una compañía inactiva no muestra su marca.

## 12. Administración de plataforma (solo administradores de Teikem)

Qué hace: un usuario marcado `IsPlatformAdmin` opera cualquier tenant sin necesidad de membresía, tiene todos
los permisos en cualquier compañía, y sus acciones quedan atribuidas a su usuario en la auditoría/eventos de
esa compañía (visibles para el propio tenant). Solo él edita listas globales y da de alta compañías nuevas
(aprovisionamiento).

Quién puede: exige la política `PlatformAdmin` (claim `IsPlatformAdmin=1` en el JWT), no un permiso de tenant.

Cómo se usa:
- `GET /api/v1/platform/tenants` — lista de compañías
- `POST /api/v1/platform/tenants` (**requiere AAL2**)
  ```json
  { "name": "Nueva Compañía", "adminEmail": "admin@nueva.com", "adminFullName": "Admin" }
  ```
  Crea el tenant, enciende los módulos núcleo y default (`LTL_GROUND`, `SYSTEM`, `CATALOG`, `ANALYTICS`,
  `CUSTOM_FIELDS`) más los pedidos explícitamente (con sus dependencias), clona las 6 plantillas de rol, crea
  el usuario administrador con el rol `TenantAdmin`, y clona las vistas/indicadores/gráficos de sistema.
  Región y formatos (2026-10): acepta `regionCode` (`PR` o `US`; sin valor, `PR`) y los mismos campos de formato de la
  sección 11.1; la compañía nace con los valores de su región y los campos enviados mandan sobre ellos. Se validan antes de
  crear nada, con los mismos mensajes (400) de la sección 11.1. Ejemplo: `{ "name": "Nueva Compañía", "regionCode": "US",
  "adminEmail": "admin@nueva.com", "adminFullName": "Admin" }`.

Validaciones:

| Campo / caso | Mensaje exacto | HTTP |
|---|---|---|
| Nombre vacío | `El nombre es obligatorio.` | 400 |
| Teléfono vacío o inválido (2026-10-26) | `El teléfono de la compañía es obligatorio.` / el mensaje del teléfono de la tabla de ajustes | 400 |
| Domicilio sin dirección o sin ciudad (2026-10-26) | `La dirección (línea 1) es obligatoria.` / `La ciudad es obligatoria.` (campo `address.line1` / `address.city`; igual para `postalAddress`) | 400 |
| Hay `adminEmail` pero falta `adminFullName` | `El nombre del administrador es obligatorio.` | 400 |
| Dominio o subdominio inválido, o ya usado por otra compañía | los mensajes de la sección de dominios | 400 / 409 |
| Nombre de compañía repetido | `Ya existe la compañía '<name>'.` | 409 |
| Módulo pedido desconocido | `Módulo desconocido: <key>.` | 400 |
| Región o formato inválido | los mensajes de la sección 11.1 (p. ej. `Región desconocida: 'MX'. Use PR (Puerto Rico) o US (Estados Unidos).`) | 400 |
| Contraseña de admin inválida (Identity) | mensaje de Identity | 400 |

## Datos de la compañía y alta desde Ajustes (2026-10-26)

**Qué cambió.** Todo lo que tiene la compañía se puede ver y cambiar desde **Ajustes de la compañía → General** (y, para el alta, con el botón **Nueva compañía** de esa misma pantalla). Antes el nombre, el dominio, el subdominio y el estado solo se tocaban por API.

**Quién.** El administrador de la compañía (`admin.tenant`) cambia razón social, ID fiscal, idioma, **teléfono, domicilio y dirección postal**. El **administrador de la plataforma** además cambia el **nombre**, el **dominio**, el **subdominio**, **activa o desactiva** la compañía y es el único que ve **Nueva compañía**.

- **Nueva compañía** (`POST /api/v1/platform/tenants`, pide MFA reciente): una ventana con lo base: **nombre, teléfono, domicilio** (obligatorios), **dirección postal** (si no es la misma), **dominio y subdominio** (opcionales). Al aceptar, la compañía nace con los **módulos base** (Sistema, Catálogo, Análisis y Campos personalizados; **no** trae transporte, almacén ni facturación: se encienden después en Ajustes → Módulos) y el sistema **entra directo a ella** para terminar la configuración. El administrador inicial (`adminEmail`) ya es **opcional**: la plataforma opera cualquier compañía y los usuarios se agregan después.
- **Domicilio y dirección postal:** son localizaciones de la compañía como cualquier otra (`Location` sin cliente, tipos `COMPANY` y `COMPANY_POSTAL`), con país. Sin dirección postal propia vale el domicilio (como en un cliente). Quitar la postal es baja lógica, nunca borrado.
- **Teléfono:** para cartas y documentos. Obligatorio al crear; las compañías anteriores a esta fecha pueden no tenerlo hasta que alguien lo escriba.
- **Desactivar** (`PUT /api/v1/platform/tenants/{publicId}/active` con `{ "isActive": false }`): nadie entra (el login y el cambio de compañía responden 403 `El usuario no tiene ninguna compañía activa.` / `La compañía está inactiva.`), la API corta a quien ya estaba dentro con 403 `La compañía está inactiva.` y se **cierran las sesiones de las demás personas**; la persona de la plataforma que lo hizo sigue dentro para poder reactivarla. No se borra nada. En el selector de compañías de la plataforma aparece como «(desactivada)». **Activar** la devuelve a como estaba.
- **Se quitó lo que no se usaba:** `sessionDays`, `deviceSessionDays` (la vida de la sesión vive en minutos; al actualizar la base, donde los minutos estaban sin configurar se copió el valor de los días, así que ninguna compañía cambió de duración) y `trackingSlug` (el seguimiento público viaja en el enlace de cada aviso).

## Ajuste de sesiones: `Auth:Sessions:SingleSessionPerBrowser`
Por omisión (`true`) al iniciar sesión se cierran las sesiones anteriores de la misma persona, con el mismo navegador y la misma IP. Solo en **pruebas** se pone en `false` (variable de entorno `Auth__Sessions__SingleSessionPerBrowser=false`, como ya hace el CI): los recorridos de Playwright entran en paralelo con el mismo administrador desde el mismo navegador y, con la regla activa, unos cerraban la sesión de otros («Sesión inválida.» al reautenticar). **Nunca se apaga en producción.**

## Clientes y Consignatarios en «Roles y usuarios» (Lote 121)

> Regla del dueño (2026-10-18): **todos los usuarios —de staff, de portal y de consignatario— los controlan el administrador de la plataforma y el administrador de la compañía** (los de su compañía).

**Sistema → Roles y usuarios** tiene cuatro pestañas: **Roles**, **Usuarios** (el personal de la compañía), **Clientes** (las personas del portal de TODOS los clientes de la compañía) y **Consignatarios** (los accesos propios de los consignatarios). Las dos últimas se ven con el permiso **`portalusers.manage`** y el módulo **CLIENT_PORTAL** encendido.

Cada fila dice el **tipo** (Cliente / Consignatario), el cliente (nombre y código), el consignatario (en la pestaña Consignatarios), el rol, el estatus (Invitado, Activo, Suspendido, Inhabilitado) y el último acceso. Acciones por fila (las mismas del expediente del cliente, con el mismo permiso):

- **Abrir el cliente:** va a su expediente.
- **Reenviar invitación** (si está Invitado).
- **Suspender** (si está Activo; pide confirmar): no entra al portal hasta que se reactive y **su sesión abierta se corta al instante**.
- **Reactivar** (si está Suspendido).
- **Dar de baja** (pide confirmar): pierde el acceso; para devolvérselo hay que invitarle de nuevo. Las personas dadas de baja salen con **Incluir dados de baja**.

**No se invita desde aquí:** a las personas de un cliente las invita la compañía desde el expediente del cliente y a los consignatarios los invita el cliente desde su portal. Todo lo que se hace queda en la bitácora de seguridad con quién lo hizo (y si fue el administrador de la plataforma).

El **administrador de la plataforma** trabaja dentro de la compañía que tenga activa (la cambia como siempre); desde ahí ve y controla a todas las personas de portal y consignatarios de esa compañía.

| Método y ruta | Permiso | Qué hace |
|---|---|---|
| `GET /api/v1/portal-users?kind=CLIENT\|CONSIGNEE&includeRemoved=false` | `portalusers.manage` + módulo CLIENT_PORTAL | La lista de la compañía (solo lectura). 400 «El tipo debe ser CLIENT o CONSIGNEE.»; una persona de portal responde 403. |
| `POST /api/v1/clients/{publicId}/portal-users/{id}/suspend` · `reactivate` · `remove` · `resend-invite` | `portalusers.manage` | Las acciones de siempre, con el cliente de la fila. |

## Acceso al menú (Lote 152, 2026-10-20)
En Roles y usuarios, los permisos empiezan con la categoría **«Acceso al menú»**: uno por opción del menú, en el orden del menú. Dar solo el permiso de acceso deja **entrar a la pantalla y verla**, sin crear ni editar nada; para actuar hace falta además el permiso de la acción (por ejemplo, `warehouse.pick` para recolectar). Quien tiene un permiso de acción entra solo a su pantalla sin que se lo den aparte, y entrar a una pantalla incluye leer los datos que muestra. Pulso del día también tiene su permiso (`pulse.view`). Al actualizar, cada rol conservó las pantallas que ya veía.

## Permisos por sección y en orden lógico (2026-10-22)

En Sistema → Roles los permisos se muestran **por sección, en el orden del menú** (Pulso, Transporte, Almacén, Rentas, Facturación, Clientes, Flota, Análisis, Sistema, Seguridad) y, dentro de cada una, **por pantalla**: primero «entrar y ver» y luego lo que crea, edita o ejecuta en ella (no en orden alfabético). Ya no existe el grupo aparte «Acceso al menú»: cada acceso está en su sección. **Transporte** (antes «Órdenes» y «Trips») reúne envíos, estación de escaneo, rutas (planificar, optimizar, despachar, cerrar, monitoreo) y reclamaciones. **Facturación** reúne compras, contabilización de compras, ventas (antes en Órdenes), contabilización de despachos, facturación, procesar entregas (COD), liquidación a choferes e impuestos.

**«Entrar y ver» no edita (2026-10-22).** Cada pantalla tiene su permiso de **entrar y ver** y, aparte, el de **hacer** en ella (crear, editar, generar, aprobar…); tener solo el primero no permite cambiar nada. Se agregaron dos que faltaban: **Proveedores: crear y editar** (`suppliers.manage`) y **Contabilización de compras: generar, aceptar, cancelar y exportar** (`purchaseaccounting.manage`); `purchasing.manage` se sigue aceptando para ambas y los roles que lo tenían recibieron los dos. Quedan sin permiso de editar propio, porque no hay nada que editar o porque comparten el de otra pantalla: Kárdex, Monitoreo de ruta, Seguridad y auditoría, Estación de escaneo (su acción es escanear), y Vistas, Indicadores y Gráficos (comparten «Crear vistas, indicadores y gráficos»).

**Más permisos de editar (2026-10-22, b).** Se separaron de «entrar y ver»: **Almacenes: crear y editar (incluye muelles)** (`warehouses.manage`), **Posiciones: crear, editar y eliminar (incluye zonas)** (`bins.manage`) y **Contabilización de despachos: generar, aceptar, cancelar y exportar** (`dispatchaccounting.manage`). Los de antes (`warehouse.manage`, `billing.generate`, `billing.export`) se siguen aceptando y los roles que los tenían recibieron los nuevos. **Reglas de aviso:** «entrar y ver» ya deja **solo mirar** las reglas y el registro; **crear, cambiar y probar** exige «Gestionar las reglas de aviso» (`notifications.manage`) y los botones no salen sin él. **Monitoreo de ruta:** el enlace a la Sala de despacho exige el permiso de entrar a la Sala (`dispatch.view`). **Vistas, indicadores y gráficos:** se crean y editan con un solo permiso, «Crear y editar vistas, indicadores y gráficos» (`analytics.manage`), que ahora sale justo debajo de «Vistas e informes».
