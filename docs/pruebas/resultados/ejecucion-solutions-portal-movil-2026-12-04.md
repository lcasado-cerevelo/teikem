# Libreto de Solutions: portal del cliente y app móvil del personal — 2026-12-04

**Encargo (Luis):** que el libreto `docs/pruebas/libreto-solutions-proceso-y-nuevo.md` y su script `scripts/pruebas/preparar-datos-libreto.sql` cubran también (1) el **portal del cliente** (web `test-portal` y APK «Clientes TEST») y (2) la **app móvil del personal** («Advance App», APK «Advance App TEST»), que antes el libreto despachaba con «no hay nada que probar».
**Dónde se verificó:** solo la base desechable `Teikem_lote254` (localhost,1433, autenticación de Windows) con un API **sin correo** (`scripts\api-para-pruebas.ps1 -Base Teikem_lote254 -Puerto 5085`, llave de Brevo vacía; ya apagado). Nada contra TEST, producción, SEPHAS ni la base `Teikem`. La compañía demo «Advance Depot» se renombró un momento a «Advance Solutions» para correr el script y **quedó con su nombre**.

## 1. Qué averigüé que cubre el portal y la app para Solutions

Leído en `app-cliente/`, `app-movil/`, `PortalService`, `PortalInvoiceService`, `PortalWarehouseService`, `PortalUserService`, `AuthService.Portal`, `TrustedBrowserService`, `AuthService` (login de la app) y los capítulos 26, 27, 29, 37, 41, 45 y 48 del manual; y confirmado contra el API.

**Portal del cliente (qué aplica a Solutions):**
- **Sí:** entrar (siempre con confirmación de computadora nueva por correo y segundo paso MFA obligatorio), **Mis facturas** (solo las **emitidas** de su cliente, solo lectura, con saldo; borradores nunca), informe «Facturas y saldo» con exportar, **Mensajes** con el equipo (una conversación por persona; el equipo contesta en «Portal de clientes → Mensajes de clientes»), Ajustes (idioma, tema, cambiar de cliente, computadoras de confianza), Mi perfil, y el aislamiento entre clientes (factura ajena = 404; ruta del personal = 403 `portal_scope`).
- **Existe pero sale vacío:** Inicio y Envíos (Solutions no entrega; el módulo de transporte es núcleo, por eso las pestañas aparecen), **Mi almacén** (solo muestra mercancía cuyo dueño es el cliente; en Solutions todo el inventario es «Propio»: comprobado, con 190 unidades en el almacén el cliente ve 0), Avisos.
- **No aplica:** cadenas, rutas de venta, precios especiales y ofertas, documentos con vigencia, exención de IVU, modificaciones, órdenes de venta (el cliente ve la factura, no la orden), consignatarios (Solutions no tiene entrega: **no creé usuario de consignatario**).

**App móvil del personal:** entra quien tiene `mobile.use` (los roles Ventas, Oficina, Supervisor y Almacén **no** lo traen; TenantAdmin sí). Puertas del Inicio y su permiso: Pedidos = `sales.create` (+ `sales.view` para «Mis pedidos»), Clientes = `clients.read`, Consignatarios = `locations.read`, Almacén (consulta) = `inventory.view`, Pulso del día = `analytics.view`, Necesita tu atención = `pulse.attention`. Aplican a Solutions: Pedidos (pedido guiado de 4 pasos, capítulo 48), Clientes, Almacén (consulta), Pulso y Atención. No aplican: Manifiestos, Órdenes de transporte, Rutas de hoy, Asignar en la calle, Escanear, «Mi trabajo de chofer». La app de **almacén** (aparato con PIN) es otra app y sigue en `libreto-almacen-depot.md`.

## 2. Qué cambió

**`scripts/pruebas/preparar-datos-libreto.sql`** (misma transacción, idempotente, sin candados por nombre de base, sin correo):
- Enciende también `CLIENT_PORTAL` (el portal lo necesita; ahora son 8 módulos).
- **Cuatro usuarios de portal** ya **ACTIVOS** (sin invitación), con la contraseña genérica ya usada, correo confirmado, sin primer ingreso, términos aceptados: `teikem+prueba-portal-farm1@` (Admin cliente de `PRUEBA-FARM 1`), `-int1@` (Admin cliente de `PRUEBA-INT 1`), `-lectura@` (Solo lectura de FARM 1) y `-dos-clientes@` (Operador de FARM 1 **y** de INT 1). Se crean como `PortalUserService.InviteAsync` (cuenta tipo PORTAL, sin `UserTenant`, un `PortalUser` por cliente, historial de estatus INVITED→ACTIVE). Cada corrida restablece contraseña, acceso y estatus; **no** toca el segundo paso ya inscrito.
- **App móvil:** `mobile.use` a Administrador, Supervisor, Ventas 1, Ventas 2, Oficina, Almacén y Consulta; más `pulse.attention` y `analytics.view` a Supervisor, `locations.read` a Ventas 1, `sales.create` garantizado a Oficina. Editor de clientes y Solo avisos **no** lo reciben (a propósito: contraste «no entra»). Va por la tabla `#Req` (extras de usuario solo si el rol no los da), igual que `sales.price`.
- Informe nuevo: tabla de usuarios de portal (cliente, rol, estatus, si ya tienen MFA) y tabla «App móvil: qué puertas ve cada usuario».
- Encabezado con la advertencia de pruebas (JAMÁS en producción) ampliada a los usuarios de portal.

**`docs/pruebas/libreto-solutions-proceso-y-nuevo.md`:**
- **Parte 5 nueva:** **Libreto 17** (portal, 31 pasos) y **Libreto 18** (app móvil, 30 pasos), con el mismo formato, mensajes exactos y HTTP, y al final de cada uno el paso de idioma es/en, tema claro/oscuro y 360 px.
- Corregida la línea del anexo E que decía «no hay nada que probar» (ahora dice qué es de Solutions y qué no) y la de la app móvil (separa «Advance App» de la app de almacén, que se enlaza).
- Actualizados: cabecera, etiquetas y tabla 0.1 (4 usuarios de portal), mapa de libretos, sección 1.1 (módulo, contraseña genérica sin ninguna nueva, tabla de usuarios de portal), P.7, anexo A (estatus del usuario de portal y de «Mis pedidos»), anexo B (12 mensajes con su HTTP), anexo D (MP1, MP2), anexo E, anexo G (13 y 14: portal y app que no dejan entrar), H.0, H.2, H.3 (permisos de la app por usuario) y **H.5 nuevo** (usuarios del portal y lo que el script no puede dejar hecho).

## 3. Cómo lo verifiqué

Comandos (desde PowerShell; `sqlcmd` desde Git Bash falla con «-E and -U/-P mutually exclusive», por eso PowerShell):
```
sqlcmd -S "localhost,1433" -E -C -f 65001 -b -I -d Teikem_lote254 -Q "UPDATE dbo.Tenant SET Name=N'Advance Solutions' WHERE Name=N'Advance Depot'"
sqlcmd -S "localhost,1433" -E -C -f 65001 -b -I -d Teikem_lote254 -i scripts\pruebas\preparar-datos-libreto.sql   (6 corridas, exit 0 en todas)
powershell -File scripts\api-para-pruebas.ps1 -Base Teikem_lote254 -Puerto 5085        (en segundo plano; ahora apagado)
sqlcmd ... -Q "UPDATE dbo.Tenant SET Name=N'Advance Depot' WHERE Name=N'Advance Solutions'"   (devuelto)
```
- **Script:** corrida 1 creó 4 cuentas y 5 accesos de portal; corridas 2 a 6 (con ediciones entre medias) sin errores y sin duplicar nada (0 creados; 5 accesos; 4 cuentas). Aviso de clave de 912 bytes en una tabla temporal de la corrida 1: corregido (ya no sale). La ruta de «crear desde cero» del bloque de portal solo se corrió en la 1.ª corrida (con una columna temporal más ancha, sin otro cambio de lógica).
- **Portal por el API** (flujo real: login → `browser_confirmation_required` con enlace de desarrollo → `confirm-browser` → `mfa_required` con inscripción → `mfa/totp/enroll` y `confirm` → `mfa/verify`): los **4 usuarios** entraron. Con sesión de cada uno: `/portal/me` (capabilities: transporte sí, almacén sí, valor sí/no según rol), `summary`, `orders`, `invoices`, `warehouse/{stock,products,movements,valuation}`, `notifications`, `messages`, `indicators`, `profile`: todo 200; `Lectura` en `valuation` da 403 «Su acceso no incluye ver el valor del inventario.»; `order-form` de Lectura `canCreate:false` y `POST /portal/orders` 403 con su mensaje. Segunda entrada desde la misma computadora: entra directo (sin correo ni código).
- **Facturas reales:** para ver algo en «Mis facturas» hice por el API (Administrador): producto `PRUEBA-PORTAL-1` (10.00), ajuste +100, pedidos a FARM 1 (4 u: OV-00001) y a INT 1 (6 u: OV-00002), solicitar, despachar, corrida de facturación, revisar, reautenticar con contraseña y código, **aprobar**. Resultado: FAC-00001 de FARM 1 = 40.00 + IVU 4.60 = **44.60** (vence +30 días) y FAC-00002 de INT 1 = 60.00 + 6.90 = **66.90**. Cada portal ve **solo la suya**; FARM 1 pidiendo la de INT 1 → **404 «Factura no encontrada.»**; ruta del personal con sesión de portal → **403 `portal_scope`**. El indicador `invoiceBalance` de FARM 1 = 44.60. «Dos clientes» entra a FARM 1, `switch-client` a INT 1 y solo ve FAC-00002.
- **Mensajes:** FARM 1 escribe (el campo se llama `body`; vacío = 400 «Escriba el mensaje.»), el Administrador ve la conversación (sin leer 1) y contesta, FARM 1 ve 1 sin leer y la respuesta; Lectura (otra persona del mismo cliente) no ve nada.
- **Administración:** `GET clients/{id}/portal-users` lista las 3 personas de FARM 1 «ACTIVE»; **suspender** a Lectura → su login da **401 «Credenciales inválidas.»**; reactivar; **restablecer MFA** (con reautenticación) → su siguiente login pide inscribir otra vez, sin pedir confirmar la computadora.
- **App móvil por el API:** con `POST /api/v1/driver-app/auth/login` (el que usa la app) entraron Administrador, Supervisor, Ventas 1, Ventas 2, Oficina, Almacén y Consulta; **Editor de clientes** y **Solo avisos** dan **403 «Su usuario no tiene acceso a la app móvil en ninguna compañía.»**; un usuario de portal da **401 «Los usuarios de portal se autentican en el portal de clientes.»**. Permisos de la sesión de cada uno = exactamente la tabla del libreto 18. Con Ventas 1: clientes, ficha, productos, balances, posiciones (200); catálogo y stock del pedido; **pedido de 4 pasos** (borrador paso 1, `PATCH` pasos 2 a 4, disponibilidad, **enviar con contraseña mala → 400 «Contraseña incorrecta.»**, enviar con contraseña y código → OV-00003 «Solicitada», 22.30 por 2 u de 10.00, `requestedByName` «PRUEBA Ventas 1»); «Mis pedidos» lo lista. Ventas 2 sin `locations.read` → 403; Consulta y Almacén crear pedido → 403 «No tiene permiso para esta acción.»; `analytics/pulse` 200 para Supervisor, Almacén, Oficina, Consulta y Administrador; `analytics/attention` 200 solo para Supervisor, Almacén y Administrador (Oficina y Consulta 403: coincide con la tabla).

## 4. Lo que NO pude verificar

- **Ninguna pantalla.** No abrí el portal ni la app en un navegador o teléfono: los textos de pantalla del libreto salen de `es.json` de `app-cliente` y de `app-movil` (y de la web) y de los capítulos del manual, y los resultados de los pasos salen del API. No corrí Playwright (el recorrido del portal contra un API con correo está prohibido y aquí el objetivo era documentos y datos). Diferencias de texto, posición de botones, tema oscuro, 360 px y cómo se ven las pantallas: **quedan para la primera persona que corra el libreto** (anexo C).
- **Los APK** «Clientes TEST» y «Advance App TEST» y todo lo que exige teléfono: instalar, «Abrir con huella», cámara, firma con el dedo, modo avión, ancho real de 360 px. No sé si «Advance App TEST» pide la dirección del API o ya la trae (el libreto lo dice condicional).
- **El correo real de TEST:** el API de pruebas devuelve el enlace de confirmación en la respuesta y no manda correo; en TEST el correo «Confirmar esta computadora» llegará de verdad a `teikem@cerevelo.com` (uno por usuario y por computadora nueva). El texto del correo y el botón no se vieron.
- **El script contra una copia real de Solutions** (otros roles clonados, otros datos): solo contra la demo de Depot renombrada. En Depot el rol Sales ya traía `inventory.view`, `clients.create_basic`, etc.; en Solutions pueden diferir (el script lo cubre con extras).
- Que `Administrador` vea además «Órdenes / Rutas de hoy / Escanear» en la app (supuesto por tener todos los permisos; el libreto lo dice y no lo prueba).
- Aviso de «Factura emitida» en la bandeja del portal (depende de reglas de aviso del cliente; no se configuraron).
- La ruta «crear desde cero» del bloque de portal con la versión final del script (ver arriba).

## 5. Hallazgos del producto

Ningún error real. Observaciones:
1. **El portal no se puede dejar «listo para entrar» sin pasos a mano:** la confirmación de la computadora por correo y la inscripción del MFA son obligatorias siempre en el portal (excepto el consignatario, que no lleva MFA), y no se pueden sembrar por SQL (la marca de la computadora la crea el navegador y el secreto del MFA va cifrado con la llave del servidor). Lo dejé documentado en el libreto (reglas 1 a 5 del libreto 17, H.5) y en el encabezado del script.
2. Un usuario de portal **suspendido** recibe el mismo «Credenciales inválidas.» (401) que una contraseña mala; es a propósito (no revela el estado) pero puede confundir al probar: está en el anexo G (13a).
3. En el API de pruebas, la mensajería del portal usa el campo `body` (no `text`); sin importancia para la pantalla.

## 6. Decisiones que necesita Luis

1. **¿`mobile.use` para los vendedores reales?** Hoy los roles Ventas, Supervisor, Oficina y Almacén **no** traen `mobile.use`: sin ese permiso nadie de Solutions entra a «Advance App». El script de pruebas se lo da a los usuarios PRUEBA como permiso extra. Para producción habría que decidir si se agrega a las plantillas (con una sección nueva en `Diseño/logistica-db-update.sql` que lo propague a los roles ya clonados) o se da usuario por usuario. No toqué el producto.
2. **¿Qué debe ver un cliente de Solutions en su portal?** Hoy solo facturas, mensajes y perfil; **no ve sus órdenes de venta (OV)** ni su historial de compras, y «Mi almacén» sale vacío porque el inventario es propio. Si quieren «Mis pedidos» o «Mis precios» en el portal de Solutions, es trabajo nuevo (no existe).
3. **Correos de TEST:** cada usuario de portal dispara un correo «Confirmar esta computadora» al buzón `teikem@cerevelo.com` por cada computadora o teléfono nuevo (4 como mínimo, más los del teléfono). ¿Aceptan ese gasto de cuota y que lo abra el dueño, o prefieren una bandera **solo de TEST** para saltar la confirmación del portal? (Sería un cambio de producto; el MFA seguiría igual.)
4. **Consignatario de portal:** no creé ninguno porque Solutions no tiene entrega. ¿Lo quieren para probar la pantalla del consignatario (saldría vacía)?
5. **Permisos extra de los usuarios de prueba** (`mobile.use` a siete, `locations.read` a Ventas 1, `pulse.attention`/`analytics.view` al Supervisor): confirmar que está bien que la tabla H.3 los muestre como extras.
6. **Si el MFA de los 4 usuarios de portal se reinicia** (`mfa-reiniciar.sql` borra el de todos) hay que volver a inscribirlos: ¿quién guarda las entradas de la app de autenticación del equipo de pruebas?

## 7. Huellas en la base desechable `Teikem_lote254`

Quedaron datos de la verificación (base de usar y tirar): producto `PRUEBA-PORTAL-1` con 190 u, órdenes OV-00001 a OV-00003, facturas FAC-00001 y FAC-00002, una conversación del portal, MFA inscrito de 4 usuarios de portal y de los usuarios del personal que entraron, y el usuario Lectura suspendido/reactivado/restablecido. La compañía quedó nombrada «Advance Depot».
