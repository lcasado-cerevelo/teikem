# F10 — Seguridad y auditoría

Pantalla **Sistema → Seguridad y auditoría** (`/system/audit`), que deja de ser una pantalla "pendiente". Junta en un lugar la
bitácora de la compañía (qué cambió y quién intentó qué), las sesiones abiertas de todos los usuarios y la política de
seguridad de la compañía (MFA obligatorio, reautenticación y duración de las sesiones). Backend: capítulo 01, secciones 1.5, 9,
9.1 y 11; decisiones del frontend en `docs/frontend/loteF10-decisiones.md`.

**Quién puede.** Ver la pantalla: permiso **`admin.audit`** con el módulo **Sistema** (`SYSTEM`) encendido (sin el permiso, el
menú no la muestra y la dirección lleva a "Sin permiso"). Dentro:

| Acción | Permiso |
|---|---|
| Ver la actividad, exportarla y ver las sesiones de la compañía | `admin.audit` |
| Revocar una sesión o "Cerrar las demás sesiones" | además `admin.users` (sin él, los botones no aparecen) |
| Cambiar la política (MFA, reautenticación, duración de sesiones) | `admin.tenant` (sin él, la política se ve de solo lectura) |

**Pestañas.** Arriba a la derecha, como en la maqueta: **Actividad** (sin parámetro) y **Sesiones y MFA** (`?tab=sessions`).
El botón **Abrir Seguridad y auditoría** de Ajustes de la compañía → General abre directo Sesiones y MFA. Abajo, la nota:
«Actividad» junta en una sola tabla dos bitácoras que el sistema guarda por separado… Las fechas y horas están en la zona de la
compañía (Región y formatos).

## 1. Actividad

![Actividad](img/f10-actividad.png)

Una sola tabla con la **bitácora de cambios** (qué cambió: altas, cambios, bajas y restauraciones de los registros auditados) y
los **eventos de seguridad** (quién intentó qué: entradas, salidas, MFA, reautenticación, permisos denegados, sesiones
revocadas…), lo más reciente primero (`GET /api/v1/audit/activity`).

- **Columnas** (todas ordenables con un clic en el encabezado; el orden se aplica a la página que se ve y a lo que se exporta):
  - **Cuándo**: fecha y hora con el formato y la zona de la compañía (`10/03/2026 6:40 a. m.`).
  - **Tipo**: **Cambio** (azul) para la bitácora de cambios; **Alerta** (rojo) para un evento fallido o bloqueado, un permiso
    denegado o un bloqueo de cuenta; **Evento** (verde) para el resto.
  - **Usuario**: quien hizo el cambio o el intento; "—" si no se sabe (p. ej. un intento de entrada con un correo que no existe).
  - **Detalle**: arriba qué pasó ("Actualizar · Compañía #1", "Login · Éxito", "Token revocado · Éxito") y debajo los datos,
    legibles: en un cambio "Campo: antes → después" (`SessionDays: 30 → 29`), en un evento "dato: valor" (`device: ZEBRA-01`).
    Se ven los primeros 4 datos y "y N más"; el archivo los trae todos. Al pasar el mouse sale la IP si la hay.
- **Filtros** (barra de arriba; **Limpiar** los quita):
  - **Tipo**: **Todo / Cambios / Seguridad** (el segmento de la maqueta).
  - **Fecha**: desde / hasta, en días de la compañía (de la medianoche del primer día a la del día siguiente al último).
  - **Buscar en la actividad…** (dentro del panel): texto libre que busca el servidor (300 ms después de dejar de escribir) en
    el detalle, la IP, el nombre o correo del usuario, el nombre o código del tipo, del resultado, de la acción y de la entidad
    (`Permiso`, `LOGIN`, `Compañía`) y el número de la entidad (`#12`). Sin distinguir mayúsculas.
- El contador del panel es el **total real** con los filtros. Pie de la tabla: rango, **Filas por página** (10/25/50/100), ‹ › y
  **Exportar** (Excel, CSV o PDF, con todo lo filtrado).
- **Exportar CSV** (botón junto al buscador, el de la maqueta): descarga `auditoria-AAAA-MM-DD.csv` con **todas** las filas que
  cumplen el tipo, la fecha y la búsqueda (no solo la página), en el orden de la tabla, con las columnas Cuándo, Tipo, Usuario y
  Detalle. Las comas, comillas y saltos de línea van entre comillas, la fecha sale como fecha (`2026-10-03 06:40:00`, en la hora
  de la compañía) y un texto que empieza con `=`, `+`, `-` o `@` lleva un apóstrofo para que Excel no lo ejecute. Aviso
  "Descargando N filas"; si hay más de 10 000, se bajan las primeras 10 000 con el aviso "Se descargaron las primeras 10000
  filas; acote la fecha para exportar el resto.".

![Actividad filtrada por Seguridad y búsqueda](img/f10-actividad-filtrada.png)

## 2. Sesiones y MFA

![Sesiones y MFA](img/f10-sesiones.png)

### 2.1 Sesiones activas

Las sesiones abiertas de **todos los usuarios de la compañía** (`GET /api/v1/audit/sessions`), no solo las suyas (las suyas
también están en Mi cuenta → Sesiones).

- **Usuario**, **Dispositivo** (navegador y sistema, "Chrome · Windows"; un aparato de almacén dice "ZEBRA-01 · Muelle 1
  (Aparato de almacén)"; sin dato, "Aparato desconocido"), **Ubicación** (la IP desde la que se abrió o se renovó la sesión; no
  hay ciudad ni país) y **Última actividad** (la última renovación de la sesión, que ocurre cada 15 minutos mientras se usa; la
  suya dice "Ahora mismo"). Ordenables; por defecto la más reciente arriba.
- **Esta sesión** marca la suya: no tiene botón para revocarla (se cierra con **Salir**).
- **Revocar** (papelera de la fila, `admin.users`): pide confirmación "¿Revocar esta sesión?" — "Se cerrará la sesión de {usuario}
  en {dispositivo}. Tendrá que volver a entrar en ese aparato." → aviso "Sesión revocada".
- **Cerrar las demás sesiones** (cabecera del panel, `admin.users`; apagado si no hay otras): confirma "¿Cerrar las demás
  sesiones?" — "Se cerrarán N sesiones de la compañía: todas menos esta. Cada usuario tendrá que volver a entrar." → aviso "Se
  cerraron las demás sesiones (N)". Es una acción sensible: si su última verificación es más vieja que la ventana de
  reautenticación, la pantalla le pide la contraseña (y el código MFA si lo tiene) y la repite sola.
- Qué pasa después de revocar: ese aparato o navegador no puede renovar la sesión; lo que tenga abierto deja de funcionar a más
  tardar en 15 minutos. **Si lo intenta**, el servidor cierra **todas** las sesiones de ese usuario por seguridad (ver la decisión 3
  del lote): tendrá que volver a entrar en todos sus aparatos.

### 2.2 Política de MFA de la compañía

Los valores de seguridad de la compañía (`GET`/`PUT /api/v1/tenant/settings`, solo lo que cambió):

| Campo | Qué hace | Valores |
|---|---|---|
| **Requerir MFA a todos los usuarios** | todo usuario debe activar la verificación en dos pasos antes de poder entrar | sí / no |
| **Ventana de reautenticación (AAL2)** | las acciones sensibles piden la contraseña de nuevo si la última verificación es más vieja | 15, 30 o 60 minutos (si el valor guardado es otro, también aparece) |
| **Duración de la sesión (horas)** | cuánto dura una sesión sin volver a pedir la contraseña; se renueva mientras se use. **Se escribe en horas y admite decimales** (2026-10-12): `0.25` = 15 minutos, `0.5` = 30 minutos, `24` = 1 día | 0.02 (1 minuto) a 8760 (365 días) |
| **Duración de la sesión del aparato (horas)** | lo mismo para los aparatos de almacén (aparato + PIN), también en horas con decimales | 0.02 a 8760 |
| **Confirmación del envío del pedido** (Lote 261, `salesSubmitReauthMode`) | qué se pide al vendedor al enviar un pedido **desde la app del teléfono** (desde el Lote 278, en la web no se pide contraseña para enviarlo): **Siempre contraseña y MFA** (`ALWAYS`, por omisión, como hasta ahora); **Una vez por ventana** (`WINDOW`: el primer envío pide contraseña y MFA y los siguientes, dentro de la ventana de reautenticación de arriba, no piden nada); **Desde la red preferida, solo la contraseña** (`TRUSTED_NETWORK`: desde una IP de §2.3 no se pide el código; fuera de ella, como siempre). Si la red preferida está apagada en el servidor (`trustedNetworkEnabled = false`), `TRUSTED_NETWORK` se guarda pero se comporta como `ALWAYS` y la pantalla lo avisa. Detalle en [18 §30](../18-ordenes-de-venta.md#30-confirmar-el-envío-del-pedido-siempre-con-la-ventana-de-la-sesión-o-desde-la-red-preferida-lote-261) | `ALWAYS`, `WINDOW` o `TRUSTED_NETWORK` |

- **Guardar política** / **Descartar** (solo con cambios; "Hay cambios sin guardar."). Al guardar: aviso "Política guardada".
- La duración nueva vale para las sesiones que se abran o renueven desde ese momento; las abiertas siguen con la que tenían.
- Sin `admin.tenant`: aviso "Solo lectura: cambiar la política exige el permiso para administrar la compañía (admin.tenant)." y
  los campos apagados, sin botones.

| Campo | Regla | Mensaje | Dónde |
|---|---|---|---|
| Duración de la sesión / del aparato | de 1 minuto a 365 días (en horas: 0.02 a 8760) | "Entre 0.02 horas (1 minuto) y 8760 horas (365 días)." (pantalla) / "La duración debe estar entre 1 minuto y 365 días (8760 horas)." (servidor) | Pantalla (bajo el campo, no se manda) y servidor, 400 bajo el campo |
| Ventana de reautenticación | 15, 30 o 60 minutos | "La ventana de reautenticación debe ser de 15, 30 o 60 minutos." | Servidor, 400 bajo el campo (la pantalla solo ofrece esos valores, más el guardado si era otro) |
| Confirmación del envío del pedido | `ALWAYS`, `WINDOW` o `TRUSTED_NETWORK` | "El modo de confirmación del envío debe ser ALWAYS, WINDOW o TRUSTED_NETWORK." | Servidor, 400 en `salesSubmitReauthMode` (la pantalla solo ofrece esos tres) |

**En pantalla (web): «Confirmación del envío del pedido»** (Lote 261; se ve con el módulo SALES_ORDERS). Debajo de las duraciones de la sesión, tres opciones con su ayuda en lenguaje de negocio; se guarda con el mismo **Guardar política** (y **Descartar** vuelve a lo guardado):
- **Siempre contraseña y MFA** (por omisión): «Cada pedido pide la contraseña y, si la persona tiene MFA, el código. Es lo de siempre y la opción más segura.»
- **Una vez por ventana**: «El primer pedido pide la contraseña y el MFA; los siguientes, dentro de la ventana de reautenticación (N minutos), se envían sin pedir nada. Riesgo: en una computadora desatendida, cualquiera puede enviar pedidos a nombre del vendedor mientras dure la ventana.» (N son los minutos escogidos arriba, aunque todavía no se hayan guardado).
- **Desde la red preferida, solo la contraseña**: «Desde las IPs preferidas de la compañía no se pide el código de MFA al enviar pedidos; la contraseña sí. Fuera de esas IPs, como «Siempre».» Con esta opción marcada la pantalla avisa «La función de redes de confianza está apagada en el servidor: esta opción se comporta como “Siempre”.» (si `trustedNetworkEnabled` es falso) y, si no hay IPs preferidas activas, «Todavía no hay IPs preferidas cargadas…» con el enlace **Ir a IPs preferidas**, que lleva al panel de §2.3.
- Sin `admin.tenant` las opciones se ven apagadas. El 400 del servidor queda debajo de las opciones.
- **Desde el Lote 278** la ayuda del ajuste dice: «Qué se le pide al vendedor al enviar un pedido desde la app del teléfono. En la web no se pide contraseña para enviarlo.» El ajuste ya no cambia nada en la web.

![Política de MFA de la compañía con «Confirmación del envío del pedido» en «Una vez por ventana»](img/l261-web-politica.png)

![«Desde la red preferida, solo la contraseña» con la función apagada en el servidor y sin IPs preferidas](img/l261-web-politica-red.png)

![La misma política a 360 px](img/l261-web-movil-politica.png)

### 2.3 IPs preferidas (red de confianza)

Debajo de la política de MFA hay un panel **IPs preferidas (red de confianza)** (solo con `admin.tenant`). Es la lista de IPs o rangos de la compañía desde los que **no se pide el código de verificación al iniciar sesión**. Sirve para una localidad (almacén, oficina) que sale a internet por una IP pública fija: quien se conecta por cable o Wi-Fi desde esa red entra con su contraseña, sin el código.

**Qué cambia y qué no**
- Se salta **solo el código del inicio de sesión**. La **contraseña se pide siempre** (con el bloqueo por intentos de siempre).
- Las acciones sensibles (permisos, roles, contraseñas temporales, módulos…) **siguen pidiendo el código** (reautenticación reciente): una sesión que entró sin código no las pasa.
- **Nunca se salta** para: administradores de plataforma, personas con la marca individual «siempre MFA» y personas que **todavía no inscribieron** su MFA (primero lo inscriben; la IP salta el código, no la inscripción).
- **Recuperar la contraseña por correo siempre pide el código** a quien tiene su MFA inscrito, aunque esté en la red preferida.
- **Enviar un pedido de venta (Lote 261)**: solo si la compañía escogió «Desde la red preferida, solo la contraseña» (`TRUSTED_NETWORK`, §2.2), desde esta red el envío pide la contraseña sin el código, con las mismas exclusiones de arriba; ese envío no cuenta como verificación reciente.
- Toda persona y equipo que salga por esa IP entra sin código (cable, Wi-Fi, visitas si comparten la salida). Cargue **solo la red interna**; si hay una red de invitados, debe salir por otra IP.
- La función está **apagada por defecto en el servidor** (`Auth:TrustedNetworks:Enabled`). Apagada, la lista se puede preparar pero no se salta el código, y el panel lo avisa.

**El panel**
- **Su IP actual es X** — con «Agregar esta IP» (si no está cubierta) o «la cubre «Nombre»».
- **Máximo de entradas** (por compañía; vacío = sin límite) y cuántas usa. Bajarlo por debajo de lo que ya hay no borra nada: solo se bloquean las altas nuevas.
- **Probar una IP**: dice si la cubre alguna entrada activa y vigente.
- La tabla: **Red**, **IP / rango**, **Direcciones** que cubre, **Estado** (Activa, Inactiva, Vencida), **Vence**, **Confirmó** (quién y cuándo confirmó que es solo red interna); «Usted está aquí» marca la que cubre su IP. Acciones: **Cambiar**, **Activar / Desactivar**, **Eliminar**.

**Agregar una IP o un rango**
- **Una sola IP (recomendado)** o **Un rango de IPs** (escoja el tamaño: /32 = una sola, /29 = 8, /24 = 256…; hay atajos). Debajo sale la vista previa («Se guardará como 192.168.10.0/24 — 256 direcciones») y los avisos: se ajustó a la dirección de la red, es una IP privada (solo sirve si la conexión llega por una red interna), rango muy ancho, o **no incluye su IP actual**.
- No se aceptan rangos demasiado anchos (IPv4 más ancho que /16, IPv6 más ancho que /48), direcciones inservibles (vacía, loopback, multidifusión) ni formas sueltas como «127.1».
- **Vence (opcional)**: en blanco no vence; vale mientras esté activa.
- Hay que marcar **«Confirmo que esta IP corresponde solo a la red interna de la empresa, no a una red de invitados ni a una red pública»** (también al cambiar la IP o el rango); queda registrado quién y cuándo.
- Crear, cambiar, activar, desactivar, eliminar y cambiar el máximo **piden MFA reciente** y quedan en la bitácora de seguridad (tipo «Red de confianza»); además se manda un **correo a los administradores** de la compañía con qué cambió, quién lo hizo y desde qué IP.

| Campo | Regla | Mensaje |
|---|---|---|
| Nombre | obligatorio, máx. 100 | "Escriba un nombre para la red…" |
| IP o rango | válido, no demasiado ancho; sin duplicados | 400 bajo el campo; 409 "Esa IP o rango ya está en la lista." |
| Máximo de entradas | entero ≥ 0 o vacío | 409 "Esta compañía llegó a su máximo de N entradas." al agregar |
| Confirmación «solo red interna» | obligatoria al crear y al cambiar la IP | "Confirme que esta IP corresponde solo a la red interna…" |
| Vence | fecha futura | "La fecha de vencimiento debe ser futura." |

### 2.4 Teléfonos que firman pedidos y la firma de edición (Lote 278)

Dos novedades de seguridad de ventas del Lote 278 (2026-12-30):

- **Teléfonos que firman pedidos.** En **Sistema → Roles y usuarios → Usuarios → Editar**, el bloque «Teléfonos que firman pedidos» lista los teléfonos que la persona registró para que sus pedidos sin conexión suban firmados solos: nombre, protección (**Huella** o **PIN**) y «Desde {fecha}». **Quitar** pide confirmar: «Los pedidos que ese teléfono suba sin conexión ya no entrarán firmados: la persona tendrá que confirmarlos con su contraseña o su huella, o registrar el teléfono otra vez.» y avisa «Teléfono {nombre} quitado.». Se ve con `admin.users` y el módulo Órdenes de venta. Cambiar la contraseña de la persona, desactivarla o sacarla de la compañía quita sus teléfonos sin que nadie lo haga a mano.
- **Firma para editar la orden de otro vendedor.** Cada firma queda en **Actividad** (tipo REAUTH, `stage = sales_edit_signature`, con la orden y hasta cuándo vale). El registro y la baja de un teléfono quedan como `sales_device_key_registered` y `sales_device_key_revoked`.

Detalle en [18 §36](../18-ordenes-de-venta.md#36-órdenes-de-otro-vendedor-el-permiso-y-la-firma-con-contraseña-lote-278-2026-12-30) y [75 §14](../75-ventas-sin-conexion.md#14-la-llave-del-teléfono-pedidos-sin-conexión-que-suben-y-se-solicitan-solos-lote-278-2026-12-30); pantallas en [L278](l278-orden-de-otro-vendedor-y-llave-del-telefono.md).

![La ficha del usuario con «Teléfonos que firman pedidos»](img/l278-web-telefonos.png)

## 3. En el celular (360 px)

![Actividad en el celular](img/f10-actividad-movil.png) ![Sesiones y MFA en el celular](img/f10-sesiones-movil.png)

Las tablas pasan a tarjetas (con "Ordenar por"), los filtros y la política quedan en una columna y la página nunca se desplaza
de lado; las pestañas se desplazan dentro de su franja si no caben.

## 4. Casos frecuentes

- **Busco algo que pasó hace meses y no aparece en las primeras páginas.** Ponga la **Fecha** de ese período o una búsqueda: el
  contador dice cuántas filas hay y las páginas llegan hasta el final.
- **Un usuario perdió su teléfono.** En Sesiones activas busque su sesión por dispositivo y última actividad y **Revóquela**. Si no
  sabe cuál es, en Roles y usuarios puede cerrar todas las sesiones de ese usuario.
- **Revoqué una sesión y el usuario dice que lo sacaron de todos sus aparatos.** Es lo esperado si el aparato revocado intentó
  seguir usándose: el servidor lo toma como posible robo del token y cierra todas sus sesiones.
- **¿Por qué la ubicación es un número?** Es la dirección IP; Teikem no consulta servicios externos para convertirla en ciudad.
- **Quiero exportar la bitácora para una auditoría externa.** Filtre por fecha y tipo y use **Exportar CSV** (o Exportar → Excel/PDF
  del pie, que además llevan la compañía, el título y los filtros aplicados).
