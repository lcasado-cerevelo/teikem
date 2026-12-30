# Capítulo 9 — App de almacén (`app-almacen/`)

App instalable (Android, Expo) para operar el almacén desde una pistola o tablet: registrar el aparato, entrar con
un PIN corto, y capturar Recibir, Acomodar, Despacho, Conteo y Consultar sin depender de tener señal todo el tiempo.
Cubre las dos entregas del Lote 8A-app (primera: núcleo + Recibir; segunda: Acomodar, Despacho, Conteo, Consultar y
Sincronización). El backend que la sostiene (aparatos, PIN, sincronización por diferencia, código de barras,
operaciones atómicas) está documentado en el [capítulo 8A](08-aparatos-y-sincronizacion.md); este capítulo cubre las
pantallas reales de la app.

Decisiones de cada entrega, con más detalle técnico: `docs/lote8A-app-decisiones.md`.

Lote 16: **Recibir en un almacén "Directo a posición"** (sección 4: paso "Escanea la posición destino"), descarga de las **posiciones** del almacén y **heartbeat**
en cada pasada de sincronización (sección 9).

Lote A3 (2026-10-03, `docs/mobile/loteA3-decisiones.md`): **mejoras de uso del Zebra** (lector sin teclado y "escanear = Aceptar"
en todas las pantallas, margen para la barra de navegación, Inicio en dos columnas, letras más grandes, tocar un producto en el
conteo) y **formatos de la compañía** (números, fechas, horas y zona horaria de Región y formatos, como en la web): secciones
1.1 y 1.2. Desde este lote los números ya no llevan una coma de miles fija: llevan los separadores de la compañía (Puerto Rico:
`61,023`; `1,250.5`).

Lote A4 (2026-10-03, `docs/mobile/loteA4-decisiones.md`): **Contar por producto** en Conteo (sección 7.1): se escanea el producto,
la app lista las posiciones (y lotes) donde el sistema dice que está, con un espacio para la cantidad (en blanco = 0), y "Otra
posición" para lo hallado donde el sistema no tenía nada.

Lote A5 (2026-10-03, `docs/mobile/loteA5-decisiones.md`, decisiones del dueño 4 y 5): al **contar por producto**, Confirmar exige al
menos una posición con un número escrito (0 vale; sección 7.1, paso 5); en **Despacho**, la cantidad va primero: escanear la posición
sin cantidad no agrega la línea y avisa (sección 6, paso 2).

Lote A6 (2026-10-03, `docs/mobile/loteA6-decisiones.md`, pendiente del cambio 2 de las decisiones del dueño): en **Sincronización**, una
captura de conteo que el servidor rechazó porque **el supervisor ya corrigió una línea** (409) se explica aparte, en grande, con los
renglones y SKU afectados, qué hacer y el botón **Actualizar el conteo** (sección 9.1).

Lote A8 (2026-10-03, `docs/mobile/loteA8-decisiones.md`): en **Consultar**, escanear una **posición** muestra en vivo la lista de lo que el
sistema dice que hay en ella (SKU grande, nombre, lotes; cantidades solo con `warehouse.count`), complemento de la hoja impresa de la
posición (sección 8.1).

---

## 1. Cómo funciona sin señal

La app guarda una copia local de lo que necesita para trabajar (productos, órdenes de compra, avisos de llegada y, desde el Lote 16, las posiciones del
almacén del aparato) y se pone al día sola cada 60 segundos y al abrir (sincronización por diferencia, capítulo 8A §4). Cada pantalla se
comporta de una de estas dos maneras, nunca mezclada:

- **Documento propio del aparato** (Recibir, Despacho al recolectar, Conteo al capturar lo encontrado): se captura
  sin señal y se manda a la **cola de salida** al terminar. La cola manda cada operación en el orden en que se creó,
  con una clave de idempotencia (capítulo 8A §1) para que un reintento no la repita. Si una operación falla porque el
  servidor la rechaza (dato inválido, ya no aplica), queda "con error" para revisarla en Sincronización; si falla por
  falta de señal, se reintenta sola en la próxima pasada.
- **Recurso compartido con la web u otros aparatos** (la lista de tareas de Acomodar, resolver una posición
  escaneada a su id real, el consignatario al empacar un despacho, reclamar una posición para contarla, los saldos de
  Consultar): necesita señal en el momento, porque otra persona podría estar viendo o tocando lo mismo. Estas
  llamadas son directas (nunca van por la cola); sin señal, avisan y se pueden reintentar.

**Un documento a la vez por aparato.** Mientras haya un recibo, un despacho o un conteo en curso, Inicio bloquea las
demás acciones con un aviso (`Termina o cancela el recibo en curso antes de usar esto.` / despacho / conteo) — el
botón de la acción en curso la retoma en vez de bloquear. Acomodar y Consultar no manejan ningún documento propio, así
que cualquiera de los otros tres en curso también los bloquea a ellos. Cerrar y volver a abrir la app no pierde el
documento en curso: sigue guardado tal cual hasta que se confirma o se cancela.

### 1.1 El lector del Zebra: escanear = Aceptar (Lote A3)

En toda pantalla con campo de escaneo (Recibir, Acomodar, Despacho, Conteo —posición y producto— y Consultar), **escanear
equivale a escribir el código y tocar "Aceptar"**: la pantalla avanza sola, sin un "Continuar" después. Los pasos de **cantidad**
siguen siendo manuales; en **Despacho** la cantidad se escribe **antes** de escanear la posición (Lote A5, §6). Detalle por pantalla
en la tabla de `docs/mobile/loteA3-decisiones.md`.

- **Sin teclado en pantalla**: el campo de escaneo ya no abre el teclado al enfocarse ni al escanear. Para escribir un código a
  mano, el botón pequeño **"⌨"** junto al campo muestra el teclado (tocarlo otra vez lo esconde); luego **Aceptar** o Enter. El
  teclado físico del Zebra escribe en el campo sin abrir el de pantalla.
- **Perfil del lector**: al abrir una pantalla de escaneo, la app configura en DataWedge (el programa del lector de Zebra) el
  perfil **`TeikemAlmacen`**: lector encendido, lecturas entregadas a la app ("intent") y **salida por teclas apagada** (si la
  salida por teclas quedara encendida, cada lectura se escribiría como teclas en el campo enfocado y abriría el teclado). El
  estado se ve en Sincronización (§9: "Lector: …").
- **Avisos al escanear**: "no encontrado" sale en un **bloque rojo grande**; lo agregado o terminado, en un **bloque verde**.
  Se quedan en pantalla hasta la siguiente lectura o acción.
- **Lectura repetida**: si el aparato manda la misma lectura dos veces en menos de 400 ms, se toma una sola vez.
- **Margen inferior**: la app deja abajo un margen de al menos 40 dp para que la barra de navegación del aparato (3 botones o
  gestos) no tape el último botón. La barra no se oculta.

**Botón «⌨» en todos los campos de texto (2026-10-05).** Donde haya un campo de texto (cantidades, lote, vencimiento, códigos, buscadores) hay un botón **⌨** al lado: el teclado en pantalla **no aparece solo** (el Zebra
tiene teclado físico y lector) y el botón lo muestra y lo esconde. En las listas de cantidades (conteo por producto) hay **un solo** botón para todas las filas. El registro del aparato (dirección y código) no lo lleva: ahí se escribe siempre.

### 1.2 Formatos de la compañía (Lote A3)

Las fechas, horas, números y dinero de la app salen de **Región y formatos** de la compañía (web: Ajustes de la compañía,
[F9](frontend/f9-ajustes-de-la-compania.md)), igual que en la web; el **idioma** del aparato solo decide los textos (por ejemplo
"p. m." o "PM").

- **Cuándo se actualizan**: al entrar con el PIN y en cada sincronización con señal (`GET /api/v1/tenant/settings`; no pide
  permiso fino). Un cambio hecho en la web llega a la app en la **siguiente sincronización** (como mucho un minuto con Inicio
  abierto, o al tocar "Sincronizar ahora").
- **Sin señal**: se guardan en el aparato (en la base de esa compañía), así que siguen valiendo sin señal y al reabrir la app.
  Si el aparato nunca los recibió (recién registrado y sin señal), usa los de **Puerto Rico**: MM/DD/AAAA, 12 horas, coma de
  miles y punto decimal, `$` antes, zona `America/Puerto_Rico`.
- **Zona horaria**: las horas en pantalla (última sincronización, hora de los datos guardados en Consultar) y lo que es "hoy"
  se cuentan en la zona de la compañía, no en UTC ni en la del aparato. Por ejemplo, a la 1:30 UTC del 3 de octubre, en
  Puerto Rico sigue siendo el 2 de octubre a las 9:30 p. m.
- **Varias compañías**: cada compañía del teléfono tiene sus propios formatos.
- **Teléfonos**: hoy la app no muestra ni pide teléfonos; cuando lo haga, se guardarán solo los dígitos y se mostrarán con la
  máscara de la compañía.

---

### 1.3 Buscar en la lista (tarea 26)

Qué hace: en **todo campo de producto o de posición** (Recibir, Acomodar, Despacho, Conteo —incluida "otra posición"— y Consultar) hay, debajo del campo,
el botón **☰ Buscar en la lista**. Además de escanear o escribir el código, abre un buscador: se escribe cualquier cosa y la lista se filtra al instante;
tocar una fila equivale a escanear su código (hace lo mismo que el escaneo, con sus mismas validaciones).

- **Productos:** busca por SKU, nombre o código de barras (solo productos activos).
- **Posiciones:** busca por código, zona, pasillo, rack, nivel o posición (solo posiciones activas del almacén del aparato).
- **Consultar** busca en las dos cosas a la vez (productos primero).
- Busca en lo **ya sincronizado en el aparato**: funciona sin señal. Muestra las primeras 50 coincidencias; escribir más acota.

| Caso | Mensaje exacto | Qué hacer |
|---|---|---|
| Nada coincide | `No hay coincidencias en este aparato. Sincroniza si falta algo.` | Revisar lo escrito o sincronizar (el producto o la posición pudo crearse después de la última sincronización) |
| Hay más de 50 | `Mostrando las primeras 50; escribe más para acotar.` | Escribir más |

## 2. Registrar el aparato y entrar

### 2.1 Registrar este aparato

Quién puede: nadie todavía (pantalla anónima, sin sesión) — necesita el **código de registro** de un solo uso que
un administrador crea en la web (`devices.manage`, capítulo 8A §2.1) y que vence en 24 horas.

Cómo se usa: primera pantalla que ve un aparato nuevo. Se escribe la dirección del API (por ejemplo
`http://192.168.1.20:5000/`, misma red que el servidor) y el código de 8 caracteres (en mayúsculas). "Registrar"
guarda la dirección del servidor y llama a `POST /api/v1/devices/enroll` (capítulo 8A §2.2); si funciona, pasa a
elegir usuario.

### Validaciones

| Campo / caso | Mensaje exacto | Origen |
|---|---|---|
| Dirección del servidor sin `http://` o `https://` | `Escriba una dirección válida, por ejemplo http://192.168.1.20:5000/` | Local (antes de llamar al API) |
| Código de registro inválido, vencido o de un aparato desactivado | `El código de registro no es válido o venció.` | API, 401 (capítulo 8A §2.2) |
| El teléfono ya está registrado en la compañía de ese código (el código NO se gasta) | `Este teléfono ya está registrado en {compañía} como {código}. Pide al administrador un código de otra compañía.` | API, 409 |
| Sin conexión al servidor | `Ocurrió un error. Intente de nuevo.` | Local (`errors.generic`) |

### 2.2 Elegir usuario y entrar con PIN

Quién puede: cualquier usuario interno con PIN definido, membresía activa en la compañía del aparato y
`inventory.view` (los mismos requisitos de `POST /api/v1/auth/device/users`, capítulo 8A §3.3). El aparato ya
registrado se identifica solo (sin contraseña).

Cómo se usa: la lista de usuarios del aparato se pide sola al entrar a esta pantalla; tocar un nombre lleva al
teclado numérico del PIN (4 a 6 dígitos). "Entrar" llama a `POST /api/v1/auth/device/login`. Si el PIN es
incorrecto, se borra el PIN escrito y hay que volver a teclearlo (no vuelve a la lista).

Pantalla chica (Lote A9, 2026-10-06): la pantalla del PIN **se desplaza** (deslizar hacia arriba) si no cabe entera, así
"Volver" y "Entrar" siempre se pueden ver completos; en aparatos de poca altura (menos de 640 dp, como un Zebra de 4") las
teclas del PIN se achican un poco (60 dp en vez de 72) para que todo quepa sin desplazar. El PIN se define en la web
(Mi cuenta); la app solo lo pide para entrar.

### 2.3 Un teléfono en varias compañías (2026-09-30)

Un mismo teléfono puede trabajar en varias compañías (por ejemplo Advance Depot y Advance Solutions), **una vez en cada
una**:

- **Registrar otra compañía**: en "¿Quién eres?", el botón "Registrar otra compañía" abre la pantalla de registro; se
  teclea el código que dio el administrador de la otra compañía (Sistema → Aparatos). El registro se **agrega**; los
  anteriores siguen. "Volver" regresa sin registrar.
- **Al entrar**: con dos o más registros, primero sale "¿En qué compañía vas a trabajar?" con el nombre de cada compañía;
  al tocar una salen los usuarios con PIN de esa compañía (su nombre aparece arriba). Con un solo registro no se pregunta.
- **Cambiar de compañía**: botón "Cambiar de compañía" en "¿Quién eres?". Al salir un usuario ("Salir" en Inicio), el
  siguiente vuelve a elegir compañía.
- **Datos separados**: cada compañía tiene su propia base en el teléfono. Lo que quedó sin sincronizar en una compañía
  (conteos, movimientos) se queda en su base y se envía la próxima vez que alguien entre a esa compañía con señal; se puede
  cambiar de compañía aunque haya pendientes. La dirección del servidor, el idioma y el tema son del teléfono (comunes).
- **Repetido**: si el código es de una compañía en la que el teléfono ya está registrado, sale el aviso de la tabla de
  arriba y el código **no se gasta**; pida un código de otra compañía (o use el registro que ya existe).
- **Desactivado**: si el administrador desactiva el aparato en una compañía, solo se quita ese registro del teléfono; los
  de las otras compañías siguen.

### Validaciones

| Campo / caso | Mensaje exacto | Origen |
|---|---|---|
| No hay usuarios con acceso a este aparato | `No hay usuarios con acceso a este aparato.` | Local, lista vacía |
| PIN incorrecto | `PIN incorrecto.` | API, 401 (capítulo 8A §3.3) |
| PIN bloqueado por intentos fallidos (5 seguidos, 15 minutos) | `PIN bloqueado por 15 minutos.` | API, 423 |
| El PIN lo asignó alguien que ya no tiene esos permisos | `Su PIN lo asignó otra persona que ya no tiene sus permisos; defina su propio PIN en Mi cuenta.` | API, 403 |
| No se pudo cargar la lista de usuarios (sin señal, error del servidor) | El título del error del servidor, o `Ocurrió un error. Intente de nuevo.` | API / local |

Los mensajes de PIN, bloqueo y permisos están explicados con más detalle (por qué pasan, qué hacer) en el
[capítulo 8A §3](08-aparatos-y-sincronizacion.md#3-pin-de-usuario-y-login-por-aparato) y en la
[FAQ del Lote 8A](faq.md#lote-8a--backend-de-la-app-de-almacén-aparatos-pin-idempotencia-sincronización-y-operaciones-atómicas).

---

## 3. Inicio

Qué hace: menú de 5 acciones (Recibir, Acomodar, Despacho, Conteo, Consultar) en **dos columnas** de botones altos (icono
arriba, nombre debajo; la quinta a todo el ancho; Lote A3), el estado de la sincronización
("N pendientes de enviar", "Todo enviado", o, en rojo, que la **última sincronización falló**: "No se pudo sincronizar. Toca 'Sincronizar ahora'." si no hay nada pendiente, o "N pendientes · no se pudo sincronizar"; desde 2026-10-01 ya no dice "0 con error", porque no mide elementos rechazados sino el resultado del último intento), un botón "Sincronizar ahora", y "Cerrar sesión" (cierra la
sesión de este usuario en el aparato, sin desregistrarlo). La pantalla se desplaza si el aparato es más corto: Sincronizar y
Cerrar sesión quedan debajo de las acciones.

Quién puede: cualquiera que entró con PIN (§2.2). El menú no filtra por permiso fino: cada pantalla revisa el suyo
al llamar al API real y, si falta, el error del servidor se muestra tal cual (por ejemplo, sin `warehouse.pick` la
pantalla de Despacho igual abre, pero "Empacar" falla con el error del permiso).

Cómo se usa: tocar una acción navega a su pantalla, salvo que haya otro documento en curso (§1): entonces avisa en
vez de navegar. Tocar el texto del estado de sincronización lleva a la pantalla de Sincronización (§8).

### 3.1 Trabajar en más de un almacén (2026-10-07)

Un aparato registrado en una compañía puede trabajar en **cualquier almacén activo de esa compañía**, no solo en el «por defecto» que
se le fijó desde la web (Sistema → Aparatos). Debajo del título, Inicio muestra **«Almacén: <nombre>»** y, si la compañía tiene más de
uno, el botón **«Cambiar»**. Al tocarlo aparece la lista de almacenes (el actual marcado y el «por defecto del aparato» indicado); tocar uno
lo deja activo y la app avisa «Ahora trabajas en <nombre>.» y sincroniza al momento.

- **Qué cambia con el almacén activo:** Recibir (y su modo: «con acomodo» o «directo a posición», que es propio de cada almacén),
  Acomodar, Despacho, Conteo, Consultar, el buscador de listas y la bajada de posiciones y existencias de la sincronización. Cada almacén
  guarda sus propias copias locales, así que volver a uno ya usado no baja todo de nuevo.
- **Quién puede:** quien tenga `inventory.view` (el permiso con que el API entrega la lista de almacenes). Sin ese permiso o si nunca hubo señal,
  no aparece «Cambiar» y el aparato sigue en su almacén por defecto.
- **Con un recibo, despacho o conteo en curso no se puede cambiar:** «Termina o cancela el documento en curso antes de cambiar de almacén.»
  (aviso de la app, sin llamada al servidor).
- **Sin señal:** la lista de almacenes queda guardada en el aparato (se renueva cada vez que se abre Inicio con señal), así que se puede cambiar sin red.
- **El último almacén de cada persona (2026-11-11).** Al elegir un almacén, la app lo guarda **en el servidor como el último de esa persona** (`warehouse.last`, por persona y compañía; sin señal no se guarda y no estorba). Al abrir **Inicio**, una vez por persona mientras la app esté abierta, **vuelve a ese almacén** si sigue activo en la compañía, aunque otra persona haya dejado el aparato en otro. Cambiar de almacén con un documento en curso sigue sin permitirse. En la web no hay «almacén activo»: cada pantalla pide el suyo.
- **La elección es de ese aparato y esa compañía** (cada compañía registrada en el teléfono recuerda la suya). Se descarta sola cuando
  (a) desde la web se cambia el almacén por defecto del aparato, o (b) el almacén elegido se da de baja: entonces el aparato vuelve al por defecto.
- **Servidor:** no cambió nada. Las llamadas ya llevaban el almacén en la petición; el aparato no está limitado a su almacén por defecto.

---

## 4. Recibir

**Botón "Volver" (2026-10-01).** En las pantallas de inicio de Recibir, Despacho, Conteo y Consultar (cuando todavía no hay un
documento abierto), "Volver" va **al final de la pantalla**: en Recibir y Despacho pegado al borde inferior (debajo del texto de
ayuda); en Conteo y Consultar, después de todo lo que haya en pantalla (incluido el resultado de una consulta).

Qué hace: captura un recibo completo (documento o "recibo ciego", sin orden ni aviso) y lo manda al confirmarlo en
una sola llamada atómica (`POST /api/v1/receipts` con `confirm: true`, capítulo 8A §6 y
[06 §4](06-inventario-y-almacen.md#4-recepción-avisos-de-llegada-asn-y-recibos)). Funciona sin señal de punta a
punta: la llamada se manda de inmediato si hay conexión, o se encola para cuando la haya.

Quién puede: `inventory.view` (para el aparato en general); recibir contra una orden de compra exige además el
módulo **PURCHASING** y `purchasing.receive`, revisado por el servidor al confirmar (no antes).

Cómo se usa:
0. **Modo de este recibo** (arriba de la pantalla): dos botones, "Con acomodo" y "Directo a posición". Viene marcado el modo del
   almacén del aparato; si se toca el otro, solo ese recibo se abre en ese modo (el del almacén no cambia). Se elige **antes** de escanear
   el documento o tocar "Recibo ciego"; ya abierto el recibo no se cambia desde la app (se cambia en la web, encabezado del recibo).
   Pasar a "Con acomodo" exige que el almacén tenga posición de recepción (si no, el servidor responde 422 al enviar).
1. Se escanea la orden de compra o el aviso de llegada (busca en lo ya sincronizado localmente), o se toca "Recibo
   ciego" para recibir sin documento.
2. Se escanea cada producto (por código de barras o SKU, de lo ya sincronizado); según cómo se rastree
   (`trackingTypeCode`) pide cantidad, o lote con su vencimiento (los dos obligatorios desde el Lote 262; si la línea del aviso ya los trae, los propone), o números de serie uno por uno.
   **Lote y vencimiento (Lote 262).** En un producto por lote, **Agregar / Siguiente** se queda apagado hasta que estén el **número de lote** y una **fecha de vencimiento válida** (en el orden de fecha de la compañía, p. ej. `MM/DD/AAAA` en Puerto Rico, o `AAAA-MM-DD`); debajo del campo que falta se lee qué escribir. Si el recibo es **contra un aviso de llegada** y la línea del aviso trae lote, la app **propone** ese lote y su vencimiento (se pueden cambiar): el de la primera línea del aviso de ese producto que todavía tenga algo pendiente (lo esperado menos lo ya recibido por partes y lo ya capturado en este recibo con ese lote); así, con un aviso de dos lotes, al completar el primero propone el segundo. Un aviso viejo con lote y sin fecha propone solo el lote y pide el vencimiento. La orden de compra no trae lote: se escribe a mano. Un vencimiento **ya pasado** o a **30 días o menos** solo se **avisa** en naranja (no bloquea; decisión 4 del Lote 262). En la lista de líneas cada línea con lote muestra `{lote} · vence {fecha}`.
3. "Agregar" suma la línea a lo capturado. Cada línea tiene su botón **Quitar**: pide confirmar (`¿Quitar esta línea?` / `Se quita {qty} {sku} de este recibo. Las demás líneas no cambian.`) y solo con **Quitar** en el aviso se borra; **No** la deja. Solo se quitan líneas del recibo **en curso** (antes de Confirmar recibo); un recibo ya confirmado y enviado no se edita desde la app: se corrige en la web.
4. "Confirmar recibo" cierra el recibo y vuelve a Inicio. En un almacén **con acomodo** el servidor crea las tareas de acomodo; en uno **directo a posición**
   cada línea queda en su posición destino y no hay tareas (ver "Recibir en un almacén directo a posición", abajo).
   "Cancelar recibo" (con confirmación) descarta todo lo capturado sin mandar nada.

### Campos y validaciones

| Campo / caso | Mensaje exacto | Origen |
|---|---|---|
| Código escaneado no es de una orden ni un aviso conocidos | `No se encontró una orden ni un aviso con ese código. Puede seguir con recibo ciego.` | Local (búsqueda en base local) |
| Código de producto no coincide con ninguno sincronizado | `No hay un producto con ese código.` | Local |
| Producto con rastreo por lote, sin cantidad | Botón "Agregar" deshabilitado (`canAddLine`) | Local, sin mensaje |
| Producto por lote sin número de lote (Lote 262) | `Escribe el número de lote: sin él no se puede recibir.` y "Agregar"/"Siguiente" deshabilitado | Local |
| Producto por lote sin vencimiento (Lote 262: obligatorio; antes era opcional) | `Escribe la fecha de vencimiento del lote: sin ella no se puede recibir.` y "Agregar"/"Siguiente" deshabilitado | Local (el servidor respondería 400 `El producto {sku} se controla por lote: indique la fecha de vencimiento del lote.`, ver [capítulo 71](71-recibo-lotes-y-reparto.md)) |
| Vencimiento escrito con una fecha que no existe (Lote A3: se escribe en el orden de fecha de la compañía, el ejemplo del campo lo muestra —Puerto Rico `MM/DD/AAAA`—; también se acepta `AAAA-MM-DD`) | `La fecha no es válida. Escríbela así: {formato}` y "Agregar" deshabilitado | Local |
| Vencimiento ya pasado (Lote 262, solo aviso) | `Este lote ya venció ({fecha}). Se puede recibir igual; revisa la fecha.` | Local, no bloquea |
| Vencimiento a 30 días o menos (Lote 262, solo aviso) | `Este lote vence en {días} días ({fecha}). Se puede recibir igual.` | Local, no bloquea |
| Producto con rastreo por serie, sin ningún número de serie capturado | Botón "Agregar" deshabilitado | Local, sin mensaje |
| Ya hay un recibo en curso en este aparato (intento de empezar otro) | `Ya hay un recibo en curso; hay que confirmarlo o cancelarlo antes de empezar otro.` | Local (`startLocalReceipt` lanza; la pantalla siempre retoma el abierto, nunca llega a mostrarlo) |
| Confirmar sin señal | Se guarda igual, se manda solo cuando haya conexión (`errors.network`) | Cola de salida |
| El servidor rechaza el recibo al confirmarlo (dato inválido, orden ya cerrada, etc.) | El mensaje exacto que el servidor devuelva, ver [06 §4](06-inventario-y-almacen.md#4-recepción-avisos-de-llegada-asn-y-recibos) | API, vía cola |

### Unidades dañadas al recibir (2026-10-08)

Qué hace: en la pantalla de la **cantidad recibida** hay un cuadro **«Vinieron unidades dañadas»** (no sale en productos con serie). Al marcarlo aparecen, **uno al lado del otro**, la **Cantidad dañada** (con el foco y el número seleccionado) y la **Razón** (lista: *Vino así*, *Accidente en el camino*, *Accidente en el almacén*, *Otra*; con *Otra* sale un cuadro para escribir la razón). Las dañadas están **dentro** de lo recibido (recibí 100, 10 dañadas). Funciona **sin señal**: el daño viaja dentro de la línea del recibo en la cola de salida y el servidor crea el reporte `DAN-#####` al confirmar el recibo (ver [06 §4b](06-inventario-y-almacen.md#4b-daños-lo-que-llegó-dañado-o-se-dañó-en-el-almacén-2026-10-08)).

Quién puede: quien recibe (el servidor revisa `warehouse.receive` al confirmar).

Cómo se usa:
1. Capture la cantidad como siempre y marque **Vinieron unidades dañadas**; escriba cuántas y escoja la razón (si es *Otra*, escríbala). **Agregar / Siguiente** se apaga mientras falte algo.
2. En **recibo directo**, escanee primero la posición de lo bueno (como siempre). En **recibo con acomodo** pasa directo al paso siguiente.
3. Paso **Unidades dañadas** — «{n} dañadas de {SKU}. ¿Dónde se dejan?»: arriba la pista **Sugerida: {posición}** (la de **cuarentena** si el almacén tiene una; si no, la posición que escogió para lo bueno —en directo— o la de recepción —con acomodo—). Tóquela para llenar el campo, o escanee/escriba otra, o use el botón de lista de posiciones; **Aceptar** agrega la línea. Cualquier posición activa del almacén vale.
4. **Dar salida** (pide confirmar: `¿Dar salida a lo dañado?` / `Las {n} unidades dañadas salen de una vez: no pasan a cuarentena.`) primero pregunta **¿A dónde va?** (`Tirado`, `Devuelto al proveedor`, `Donado`, `Vendido como saldo`; ayuda `Escoja el destino de lo que sale.`) y luego confirma; deja la línea marcada para darle salida al confirmar el recibo, con ese destino y sin posición. **Volver** regresa a la captura sin agregar nada.
5. En la lista de líneas se ve `{n} dañadas` o `{n} dañadas (dar salida)`.

Con **reparto por posición** (cantidad por posición) las dañadas se asignan a las primeras líneas del reparto sin pasar de lo que trae cada una (una línea no puede llevar más dañadas que recibidas); si el reparto no cubre toda la cantidad, lo dañado que falta sigue en la captura de lo que queda.

| Campo / caso | Mensaje exacto | Origen |
|---|---|---|
| Casilla | `Vinieron unidades dañadas` | Local |
| Campos | `Cantidad dañada`, `Razón`, `Escoge la razón`, `Escribe la razón` | Local |
| Cantidad dañada vacía, 0 o mayor que la recibida; sin razón; *Otra* sin texto | Botón Agregar/Siguiente deshabilitado | Local, sin mensaje |
| Botón de salida | `Dar salida`, ayuda `Salen del inventario al confirmar el recibo.` | Local |
| Posición de lo dañado | `Escanea la posición de lo dañado`, pista `Sugerida: {posición}` | Local |
| La posición no existe / está desactivada | `Esa posición no existe en este almacén.` / `Esa posición está desactivada.` | Local |
| Sin posiciones descargadas | `El aparato todavía no tiene las posiciones de este almacén. Sincroniza con señal e intenta de nuevo.` (el mismo aviso del destino) | Local |
| El servidor rechaza el daño al confirmar | El mensaje exacto del servidor (06 §4b) | API, vía cola |

### Recibir en un almacén directo a posición (Lote 16)

Qué hace: si el almacén del aparato recibe **directo a posición** ([06 §1.4](06-inventario-y-almacen.md#14-modo-de-recepción-y-posición-de-recepción-por-defecto-lote-16)),
cada línea lleva la **posición donde se deja la mercancía** y, al confirmar, el servidor la asienta ahí, sin tareas de acomodo
([06 §4.1](06-inventario-y-almacen.md#41-recibo-directo-a-posición-lote-16)). El aparato sabe el modo del almacén porque el registro y el heartbeat lo traen
(`defaultWarehouseReceivingMode`). **El recibo guarda el modo que tenía el almacén cuando se empezó**: si el modo cambia a mitad de la captura, ese recibo sigue como empezó. Un
aparato que todavía no conoce el modo (no ha sincronizado desde que se actualizó la app) trabaja como antes: **con acomodo**.

Quién puede: `inventory.view`; la pista "Sugerida" también usa las sugerencias de acomodo del servidor. El permiso para recibir (`warehouse.receive`) lo revisa el servidor al confirmar.

Cómo se usa (en un almacén directo):
1. Se escanea el producto y se captura la cantidad, el lote o las series, como siempre. El botón pasa a **Siguiente** (en lugar de "Agregar").
2. Aparece el paso **Escanea la posición destino**, con el nombre del producto y la cantidad. Se escanea (o se escribe) la posición donde se deja la mercancía.
3. Si hay señal, arriba del campo aparece la pista **Sugerida: {posición}** (la primera sugerida por el servidor para ese producto y esa cantidad). **Nada se llena solo**: hay que escanear la
   posición, sea la sugerida o no. Sin señal, la pista no aparece y la captura sigue igual.
4. La app **valida sin señal** la posición contra las posiciones que tiene guardadas del almacén: que exista, que esté activa y que no sea de recepción (`STAGING`) ni de cruce de plataforma
   (`CROSSDOCK`). La **cuarentena sí** vale. Si es válida, la línea se agrega y se ve con **→ {posición}** (por ejemplo, `8 SKU-1` con `LOTE-A · → R-02`).
5. **Volver** regresa a la cantidad; **Cancelar** descarta la línea que se estaba capturando.
6. **Confirmar recibo** se apaga mientras alguna línea no tenga posición destino. Bajo el botón dice: "Cierra el recibo y deja cada línea en su posición destino, sin tareas de acomodo."

**Dos destinos o dos lotes para el mismo producto (Lote 262; antes H11).** En un recibo **con aviso de llegada o con orden de compra** el mismo producto ya se puede dejar en **dos posiciones** o recibir en **dos lotes**:
el servidor crea una línea **hermana** de la misma línea del documento y reparte lo esperado entre ellas, así el recibo y la orden de compra cuentan el total sin diferencia falsa ([capítulo 71](71-recibo-lotes-y-reparto.md)).
La app ya no frena con «No se puede enviar así» (se quitó esa revisión local): escanee el producto otra vez y déjelo en otra posición o con otro lote, o use el reparto por posición de abajo; todo viaja en el mismo recibo. Con varios documentos marcados juntos, lo capturado se sigue repartiendo entre ellos como siempre, y cada pedazo conserva su lote, su vencimiento y su posición. La app de almacén se actualiza junto con el servidor del Lote 262 (una app anterior todavía frena el segundo destino, y un lote sin vencimiento se rechazaría en la cola con el 400).

Campos y validaciones (recibo directo):

| Campo / caso | Mensaje exacto | Origen |
|---|---|---|
| Etiqueta del campo del paso de destino | `Escanea la posición destino` | Local |
| Pista con señal | `Sugerida: {bin}` | API (`GET /api/v1/warehouse-tasks/putaway-suggestions`, una sola sugerencia) |
| Línea ya agregada | `→ {bin}` | Local |
| La posición no existe en el almacén del aparato | `La posición no existe en este almacén.` | Local (posiciones descargadas) |
| La posición es de recepción o de cruce de plataforma | `Esa posición es de recepción o de cruce de plataforma; escanea dónde se guarda.` | Local |
| La posición está desactivada | `Esa posición está desactivada; escanea otra.` | Local |
| El aparato no tiene ninguna posición de este almacén guardada | `El aparato todavía no tiene las posiciones de este almacén. Sincroniza con señal e intenta de nuevo.` | Local |
| Ayuda bajo "Confirmar recibo" | `Cierra el recibo y deja cada línea en su posición destino, sin tareas de acomodo.` | Local |
| El servidor rechaza el recibo al confirmarlo (posición dada de baja entre tanto, etc.) | El mensaje exacto del servidor: [06 §4.1](06-inventario-y-almacen.md#41-recibo-directo-a-posición-lote-16) | API, vía cola |

**Recibos abiertos antes de actualizar la app.** Un recibo que se empezó con la app anterior se manda sin modo y sin posiciones. El servidor, en un almacén directo, lo recibe **"Con acomodo"** (con tareas de acomodo): no se pierde.

### Repartir en varias posiciones (recibo directo, tarea 24c)

En el paso de la posición destino de un recibo **directo** hay un campo **Cantidad por posición (opcional)** (no aparece en productos con serie).
Con la cantidad escrita, cada posición que se escanea se suma a la lista (`RSV-A-01 · 20`) y la pantalla dice `Repartido: 40 · quedan 5 sin ubicar`;
Cada renglón tiene su **✕** (`Quitar {bin}`) y las cantidades se recalculan. **Confirmar reparto** agrega **una línea por posición**. Caben las posiciones llenas y **una más con el resto** (45 de 20 → 20, 20 y 5): esa última muestra la
**alerta fija** `{bin} recibe solo {qty} (lo que quedaba), no {per}.` (y, si la posición tiene cupo y no alcanza, debajo de su renglón `Cupo para {free}: recibirá {qty}. Se puede confirmar igual.`: solo avisa, con señal) (se queda arriba aunque se desplace la pantalla; se cierra con la ✕); una cuarta se rechaza con
`Ya no hay unidades por ubicar: los {total} están repartidos. Confirma el reparto.` Si se confirma con menos posiciones de las que caben, lo que falta
**sigue en la captura**: se escanea la posición donde queda (una sola).
Desde el Lote 262 el reparto también vale **en un recibo con aviso u orden de compra** (antes la app lo frenaba con «Ya se capturó {sku} con destino {bin}…»): cada posición sale como una línea y el servidor las une como hermanas de la misma línea del documento. Las líneas del reparto de un producto por lote llevan todas el lote y el vencimiento de la captura; para repartir en **dos lotes**, capture cada lote por separado (escanee el producto otra vez).

### Estatus y casos frecuentes

El recibo local no tiene estatus propio: existe ("en curso") o no. Al confirmar, pasa a ser un recibo real del
servidor con su propio flujo de estatus (capítulo 6). Cancelar antes de confirmar no deja ningún rastro ni en el
servidor ni en el historial. Cerrar la app con un recibo en curso y volver a abrirla lo retoma exactamente donde
quedó (mismas líneas capturadas).

### Fecha de recepción al empezar el recibo (Lote 269)

Arriba de **Recibir** está la fila **Fecha de recepción** con **Hoy** por omisión. Al tocarla se abre «¿Qué día llegó la mercancía?» con los días que se pueden elegir: hoy y hasta los días hacia atrás que permite la compañía (los trae el registro y el latido del aparato; Ajustes → Operación en la web). Si `/api/v1/me` dice que la persona tiene el permiso «Recibir con fecha anterior al límite» (`warehouse.receive_backdate`), la lista llega hasta 365 días; si la compañía permite 0 días, la fila no se abre (solo hoy).

| Paso | Qué se ve |
|---|---|
| Inicio de Recibir | «Fecha de recepción · Hoy · 12/10/2026» y «Cambiar»; con otra fecha, la fila en naranja |
| Lista de días | Hoy, Ayer, Hace 2 días… con la fecha de la compañía |
| Recibo en curso | «Fecha de recepción: Ayer · 12/09/2026» debajo del documento |

- La fecha se elige **al empezar** el recibo y vale para todo él (también para «Recibir una parte»). Al confirmar o cancelar, el siguiente recibo vuelve a empezar en hoy.
- Cada recibo y cada parte suben con `receivedDate` (la fecha elegida o la de hoy) y `capturedAtUtc` (cuándo se capturó en el aparato): lo capturado **sin señal** ayer y subido hoy queda con la fecha de ayer, y el límite se mide desde el día de la captura (hasta 7 días sin señal).
- Si el servidor no acepta la fecha (más atrás que el límite sin el permiso, una contabilización de compras viva, una fecha futura por el reloj del aparato), la fila queda **rechazada** en Sincronización con el mensaje exacto del servidor (sección 9). Reglas y mensajes en el capítulo [76](76-fecha-del-documento.md).

![Recibir con la fila «Fecha de recepción · Hoy» a 360 px](frontend/img/l269-pistola-fecha-hoy.png)

![La lista de días que permite la compañía](frontend/img/l269-pistola-fecha-lista.png)

![Ayer elegida: la fila en naranja](frontend/img/l269-pistola-fecha-ayer.png)

![El recibo en curso dice con qué fecha se registra](frontend/img/l269-pistola-recibo-ayer.png)

---

## 5. Acomodar

Qué hace: lista las tareas de acomodo (`PUTAWAY`) abiertas del almacén (mías primero), sugiere hasta 3 posiciones
por tarea, y completa la tarea al escanear la posición de destino. **Necesita señal de punta a punta**: la lista de
tareas y su asignación son de todo el almacén (recurso compartido, otros aparatos o la web pueden estar viendo o
tomando la misma tarea), así que no encola nada — cada acción es una llamada directa.

Quién puede: `inventory.view` (listar, ver sugerencias, empezar y completar una tarea); asignar o cancelar una tarea
manualmente (no disponible en esta pantalla) exige `warehouse.manage`.

Cómo se usa: tocar una tarea de la lista la marca "en curso" (`POST /warehouse-tasks/{id}/start`) y pide hasta 3
posiciones sugeridas; se escanea la posición real donde se dejó el producto (no tiene que ser la sugerida) y la lectura
cierra la tarea (`POST /warehouse-tasks/{id}/complete`); de vuelta en la lista sale el aviso verde `Listo: {sku} quedó en {bin}`
(Lote A3). "Cancelar" en esta pantalla solo deja la tarea
sin completar (vuelve a la lista); no la cancela en el servidor.

### Posición sugerida prellenada (Lote 271)

Al abrir una tarea, si el servidor sugiere una posición (`suggestedBy`), la pantalla la muestra en grande con **«Sugerida: preferida»** (la posición preferida del producto) o **«Sugerida: última usada»** (la última donde se acomodó ese producto en este almacén) y la deja **escrita en el campo de escaneo**: **Aceptar** la confirma y acomoda ahí; **escanear otra posición** la cambia. Sin sugerencia del servidor, el campo queda vacío y la pantalla muestra, como antes, la primera posición del acomodo dirigido (solo informativa). Detalle de la regla en [06 §5.y](06-inventario-y-almacen.md#5y-posición-sugerida-prellenada-en-la-tarea-de-acomodo-lote-271).

### Repartir en varias posiciones (acomodo con cantidad por posición)

Qué hace: acomoda una tarea en **varias posiciones con la misma cantidad** sin teclear cantidades una por una. Ejemplo: 185 unidades
de 20 en 20 → 9 posiciones de 20 y una décima con los 5 que quedaban.

Cómo se usa:
1. Abrir la tarea. Arriba sale `Pendiente de acomodar: N`.
2. Escribir la **Cantidad por posición** (opcional; con la tecla ⌨ si hace falta). Vacía = el acomodo de siempre (todo en la posición que se escanea).
3. Escanear las posiciones, una por una. Cada una se suma a la lista (`A-01 · 20`) y la pantalla dice `Repartido: 180 · quedan 5 sin acomodar`.
   **Nada se mueve todavía.** Cada renglón tiene su **✕** (`Quitar {bin}`) para quitar esa posición; las cantidades se recalculan (si se quita una intermedia, la que recibe el resto cambia).
4. **Confirmar reparto** manda todo junto (`POST /warehouse-tasks/{id}/distribute`): o se acomoda todo o no se mueve nada.
5. La posición que ya no se llena (la décima de 185 de 20) recibe **lo que quedaba** (5) y la pantalla muestra una **alerta fija** (`{bin} recibe solo {qty} (lo que quedaba), no {per}.`): se queda arriba aunque se desplace la pantalla y se cierra con la ✕. Si se confirma con menos posiciones de las que caben, lo que falta queda como **tarea nueva** en la lista.

Reglas: caben las posiciones llenas **y una más con el resto** (185 de 20 → 9 de 20 y una décima de 5; una undécima se rechaza); si la tarea es menor que la cantidad por posición
(5 de 20), una sola posición recibe todo; cada posición se usa **una sola vez**; los productos con **serie** no se reparten (se acomodan
indicando las series, desde la web). Quien acomoda necesita `warehouse.receive` (lo revisa el servidor).

| Caso | Mensaje exacto | Código | Qué hacer |
|---|---|---|---|
| La posición ya está en el reparto | `Esa posición ya está en el reparto.` | Local | Escanear otra |
| Ya no hay unidades por repartir | `Ya no hay unidades por acomodar: los {total} están repartidos. Confirma el reparto.` | Local (y 400 del servidor `Con {per} por posición caben {max} posición(es) para {pending}; no hay más unidades por repartir.`) | Confirmar el reparto |
| La posición recibe menos que la cantidad por posición | `{bin} recibe solo {qty} (lo que quedaba), no {per}.` (alerta fija, cerrable) | Local | Informativa: revisar que esa posición pueda recibir ese resto |
| La posición tiene cupo configurado y lo que recibirá lo excede | `Cupo para {free}: recibirá {qty}. Se puede confirmar igual.` (debajo del renglón) | Local, con el cupo y la existencia que trae el listado de posiciones | **Solo avisa; no bloquea.** Sin señal o sin cupo configurado no hay aviso |
| Hay posiciones repetidas (llamada directa al API) | `Hay posiciones repetidas; cada posición se usa una sola vez.` | 400 | Quitar la repetida |
| Falta la cantidad por posición | `Indique la cantidad por posición.` | 400 | Escribirla |
| Falta indicar posiciones | `Indique al menos una posición.` | 400 | Escanear al menos una |
| Una posición no es de este almacén | `Posición no encontrada.` | 404 | Escanear una del almacén; no se movió nada |
| La tarea no es de acomodo | `El reparto por posición solo aplica a tareas de acomodo (PUTAWAY).` | 422 | Usar la pantalla de esa tarea |
| Producto con serie | `Los productos con serie no se reparten por posición; complete la tarea indicando las series.` | 422 | Completar desde la web con las series |
| La tarea ya se completó o canceló | `La tarea ya fue completada o cancelada.` | 422 | Volver a la lista |

### Campos y validaciones

| Campo / caso | Mensaje exacto | Origen |
|---|---|---|
| No hay tareas de acomodo pendientes | `No hay tareas de acomodo pendientes.` | Local, lista vacía |
| Código escaneado no es de una posición del almacén | `No hay una posición con ese código.` | API (`GET /warehouses/{id}/bins?search=`), sin match exacto |
| No se pudo cargar la lista de tareas o completar la tarea (sin señal, error del servidor) | El título del error del servidor, o `No hay conexión con el servidor...` | API |

### Casos frecuentes

Ver la [FAQ](faq.md) para qué hacer si una tarea desaparece de la lista a mitad de acomodarla (otro aparato o la web
la completó primero).

---

## 6. Despacho (recolectar y empacar)

Qué hace: recolecta líneas (producto, cantidad, posición de origen) sin señal y, al terminar, se elige una de dos salidas
(`app-almacen/src/app/dispatch.tsx` y `features/dispatch/dispatchApi.ts`):

- **Completar despacho** (botón principal) = **despacho manual** desde el 2026-10-11 (decisión del dueño): saca el inventario **sin
  entrega** con un **motivo obligatorio** y una **nota opcional**, y genera el documento propio `DMA-#####` (`POST /api/v1/manual-issues`,
  [06 §7b](06-inventario-y-almacen.md#7b-despacho-manual-dma--2026-10-11)); **sin orden, consignatario ni empaque**, y un despacho manual
  **nunca** se empaca después. Solo se ofrece con el permiso `warehouse.issue`. Debajo se lee `Despacho manual: el inventario sale sin
  entrega (sin orden ni empaque) y con un motivo. Se manda cuando haya señal.` El detalle está en
  [6.y](#6y-completar-despacho--despacho-manual-dma-2026-10-11). (Antes de esta versión, «Completar despacho» dejaba una recolección
  `EMP-#####` sin empacar con `POST /api/v1/pick-batches`; un aparato con una de esas aún en la cola la manda igual.)
- **Empacar** (opcional): elige el consignatario y los bultos y manda recolección y empaque en **una** llamada atómica
  (`POST /api/v1/pick-batches/collect-and-pack`, capítulo 8A §6). Debajo se lee `Elige el consignatario y confirma; se manda cuando haya
  señal.`

Un despacho local a la vez por aparato, con el mismo bloqueo real que Recibir (§1).

**Inventario propio o de un cliente 3PL.** La pantalla despacha las dos cosas; lo que exige es **un solo dueño por despacho**: el dueño
(el cliente 3PL del producto, o «propio» si el producto no tiene cliente) lo fija el primer producto escaneado, y el título del despacho
abierto muestra el nombre del cliente o `Inventario propio`. Al **Empacar**:
- con inventario de un **cliente 3PL**, la orden es de ese cliente: la app pasa directo a `¿A quién se despacha?` (sus consignatarios);
- con inventario **propio**, la app pregunta primero `¿A qué cliente se despacha?` (los clientes activos, `GET /api/v1/clients`) y luego
  los consignatarios de ese cliente.

**Completar despacho** no pregunta cliente ni consignatario en ningún caso: pregunta el **motivo** y la **nota**.

Quién puede: `warehouse.pick` para recolectar y empacar (empacar exige además `orders.create` en el servidor); **Completar despacho**
(despacho manual) exige `warehouse.issue` —lo traen las plantillas **Operador de almacén** y **Admin de compañía**—. Sin `warehouse.issue`
la app no muestra el botón y en su lugar se lee `«Completar despacho» (despacho manual, sin entrega) necesita el permiso warehouse.issue y
tu usuario no lo tiene: aquí puedes Empacar. Pídelo al administrador si hace falta.` (si el aparato todavía no pudo leer los permisos del
usuario: `Todavía no se pudieron leer tus permisos (hace falta señal una vez): por ahora solo puedes Empacar.`). Elegir el
consignatario pide la lista de ubicaciones del cliente (`GET /api/v1/locations?clientId=`), que exige por separado `locations.read`; con
inventario propio, elegir el cliente lee `GET /api/v1/clients`, que exige `clients.read`. Un rol de aparato que tenga
`warehouse.pick` sin esos permisos puede recolectar, pero «Empacar» le fallará con el error de permiso del servidor: conviene que el rol
del dispositivo los tenga si va a empacar.

Cómo se usa:
1. Se escanea un producto; si ya hay un despacho en curso, el producto tiene que ser del **mismo dueño** que el despacho abierto (del
   mismo cliente, o propio si el despacho es de inventario propio).
2. **Primero la cantidad, después la posición** (Lote A5, decisión del dueño). La cantidad viene **vacía** (ya no viene en 1) y
   debajo se lee `Escribe la cantidad y luego escanea la posición: la línea se agrega sola.` Con la cantidad escrita (mayor que 0),
   **la lectura de la posición agrega la línea al instante** (escanear = Aceptar; escribirla con ⌨ y tocar Aceptar hace lo mismo),
   con el aviso verde `Agregado: {cantidad} {sku} desde {posición}`. La posición es texto libre: no se verifica contra el servidor
   en este paso, para poder recolectar sin señal.
   - **Sin cantidad**: escanear la posición **no agrega nada**; sale el aviso rojo grande `Escribe la cantidad primero y luego
     escanea la posición.` y el cursor pasa a la cantidad. Se escribe la cantidad y se vuelve a escanear la posición.
   - **Cantidad 0 o que no es un número**: tampoco agrega; aviso `La cantidad debe ser un número mayor que 0. Corrígela y vuelve a
     escanear la posición.`
   - Ya no hay botón "Agregar" (lo agrega la lectura); "Cancelar" deja la línea sin agregar. Una línea agregada por error se quita
     con ✕.
3. **Completar despacho** (despacho manual, con `warehouse.issue`): resuelve las posiciones escaneadas a su id real (primero las del
   aparato, sin señal; si no está, pregunta al servidor), pide el **motivo** y la **nota**, confirma y lo manda por la cola de salida
   (`manualIssue`). Ver [6.y](#6y-completar-despacho--despacho-manual-dma-2026-10-11).
4. **Empacar**: resuelve las posiciones igual, pide el cliente (solo inventario propio) y busca sus consignatarios; se escriben los
   **Bultos** (1 por omisión) y se toca el consignatario. Eso manda la recolección y el empaque juntos, con servicio `STANDARD`, paquete
   `BOX` y la orden confirmada; sin señal en ese instante, se encola (`pack`). Al terminar vuelve a Inicio.
5. "Cancelar despacho" (con confirmación `¿Cancelar este despacho?` / `Se pierde todo lo recolectado. No se puede deshacer.`) descarta
   todo lo recolectado.

### Plan de salida con varias posiciones (tarea 24d)

Cuando la cantidad escrita **no cabe en la primera posición** (producto sin lote), la pantalla muestra un **Plan de salida** con de dónde sacar,
siguiendo el orden de salida del servidor y descontando lo que este despacho ya sacó: con 50 y existencias de 20 en `P-01` y 40 en `R-02`,
`20 de P-01` y `30 de R-02`. **Usar este plan** agrega una línea por posición, de una vez.

Cambiar una posición: tocar **Cambiar** en el renglón y escanear otra. Se acepta si esa posición tiene existencia disponible del producto para
esa cantidad (contando lo que otros renglones ya sacan de ella). Si no alcanza la existencia total muestra `No alcanza: faltan {n}. Baja la cantidad.`
y **Usar este plan** queda deshabilitado. Con producto por **lote** no hay plan: la posición la manda el lote que vence primero (FEFO), como antes.
Escanear una posición sin tocar nada sigue agregando una sola línea con toda la cantidad, como siempre.

| Caso | Mensaje exacto | Qué hacer |
|---|---|---|
| La posición escaneada no tiene suficiente | `{bin} no tiene {qty} disponibles de este producto (hay {have}). Escanea otra posición.` | Escanear otra o bajar la cantidad |
| No alcanza la existencia | `No alcanza: faltan {short}. Baja la cantidad.` | Bajar la cantidad |

### Campos y validaciones

| Campo / caso | Mensaje exacto | Origen |
|---|---|---|
| Código de producto no coincide con ninguno sincronizado | `No hay un producto con ese código.` | Local |
| Producto de otro dueño que el del despacho en curso (otro cliente, o propio con uno de cliente y al revés) | `Un despacho lleva productos de un solo dueño. Termina o cancela este despacho para despachar productos de otro dueño.` | Local |
| Escanear la posición sin cantidad escrita | `Escribe la cantidad primero y luego escanea la posición.` (no se agrega nada; el cursor pasa a la cantidad) | Local |
| Escanear la posición con cantidad 0, negativa o que no es un número | `La cantidad debe ser un número mayor que 0. Corrígela y vuelve a escanear la posición.` (no se agrega nada) | Local |
| Ya hay un despacho en curso (intento de empezar otro) | `Ya hay un despacho en curso; hay que confirmarlo o cancelarlo antes de empezar otro.` | Local (la pantalla siempre retoma el abierto) |
| Una posición escaneada al recolectar no existe al resolverla en "Empacar" | `No hay una posición con ese código.` + los códigos que no se encontraron | API, al empacar |
| No se pudieron buscar los consignatarios del cliente (sin señal, falta `locations.read`, etc.) | `No se pudo consultar los consignatarios (necesita señal).`, o el título del error del servidor | API |
| Inventario propio: no hay clientes activos a quienes despachar | `No hay clientes activos en el sistema.` | API, lista vacía |
| Completar despacho con una posición escaneada que no existe | `No hay una posición con ese código.` + los códigos que no se encontraron (no se pide el motivo ni se manda nada) | API, al completar |
| **Completar despacho** (despacho manual): motivo, nota, permiso y rechazos | Ver la tabla de [6.y](#6y-completar-despacho--despacho-manual-dma-2026-10-11) | Local / API |
| El cliente no tiene consignatarios en el sistema | `Este cliente no tiene consignatarios en el sistema.` | API, lista vacía |
| Confirmar sin señal | Se guarda igual, se manda cuando haya conexión | Cola de salida |
| El servidor rechaza el despacho al confirmarlo (crédito excedido, etc.) | El mensaje exacto del servidor, ver [06 §7](06-inventario-y-almacen.md#7-recolección-y-empaque-ad-hoc-pick--pack) | API, vía cola |

### Estatus y casos frecuentes

Igual que Recibir: el despacho local no tiene estatus propio hasta confirmarse; cancelar antes de empacar no deja
rastro en el servidor. Cerrar la app con un despacho en curso lo retoma tal cual, incluidas las líneas ya
recolectadas (la posición de origen sigue guardada como texto, se vuelve a resolver recién al empacar).

---

### 6.x Posición sugerida, lote obligatorio y completar sin empacar (2026-10-05)

**Posición sugerida.** Al elegir el producto, el cursor cae en la **Cantidad**. La app usa el **orden de salida del servidor** (`GET /api/v1/inventory/exit-options`, `inventory.view`): por producto, lo
**disponible** (en mano − reservado) por posición y lote, con su `rank` (1 = sale primero). Es la **misma regla de la recolección** (vence primero, luego tipo de zona —picking, reserva, refrigerada,
preparación— y código de posición; nunca cuarentena, cruce de plataforma ni posiciones inactivas): **vive solo en el servidor**, la app no ordena nada, solo sigue el `rank` y descuenta lo que este despacho ya sacó.
- **Producto sin lote:** recuadro **Sugerida: P-01** (con disponible) y el botón **Usar P-01**; es una ayuda: se puede escanear **cualquier otra** posición.
- **Producto con lote:** la posición **no es opcional**: **Debe salir de A-01** (lote, vencimiento y disponible). Escanear otra da `Este producto lleva lote y sale primero el que vence antes: debe salir de {bin} ({detalle}).`;
  pedir más de lo que hay ahí da `En {bin} solo hay {n} disponible. Escribe {n} (o menos) y luego escanea la posición; para el resto, la siguiente.`
- **También sin señal.** El aparato guarda una **copia** del orden de salida del almacén por defecto (tabla `stock_exit`): la sincronización la baja completa (de 500 en 500) al abrir la app, **cada 5 minutos** y **al momento si
  el aparato acaba de mandar movimientos**. En línea, al elegir el producto la app pide la foto actual de ese producto (y actualiza la copia); sin señal usa la copia y lo dice: `Según el inventario bajado al aparato (sin señal).`
  Solo si **nunca** se ha bajado la copia: `Sin señal: no se pudo buscar de dónde sale el producto. Escanea la posición.` (sin sugerencia ni exigencia). La copia puede tener unos minutos de atraso: es una guía, el servidor
  re-verifica el inventario al recolectar.

**Completar el despacho sin empacar** (2026-10-05; **reemplazado el 2026-10-11** por el despacho manual, [6.y](#6y-completar-despacho--despacho-manual-dma-2026-10-11)). Con líneas, la pantalla ofrecía **Completar despacho** (principal) y, aparte, **Empacar** (opcional). **Completar despacho** recolectaba (`POST /api/v1/pick-batches`): el inventario salía, **sin orden,
consignatario ni empaque**; si no había red quedaba en la cola de salida (`collect`). Las filas `collect` que un aparato tenga todavía en la cola se siguen mandando igual. Empacar sigue igual (cliente → consignatario → `collect-and-pack`).

### 6.y Completar despacho = despacho manual (DMA, 2026-10-11)

Decisión del dueño: el botón **Completar despacho** es el **despacho manual** del servidor ([06 §7b](06-inventario-y-almacen.md#7b-despacho-manual-dma--2026-10-11)):
la salida de inventario **sin entrega** (una muestra, uso interno, un cliente que pasa a recoger, una venta de mostrador…) con **motivo obligatorio**,
**nota libre opcional** (hasta 500 caracteres) y su documento `DMA-#####`. **Empacar no cambia.** **No es a ciegas**: la pantalla sigue mostrando la
existencia y la posición sugerida igual que antes. Un despacho es de **un solo dueño** (propio o de un cliente), como siempre.

Quién puede: `warehouse.issue` (además de lo que ya pedía recolectar). Módulo **WMS_LOTSERIAL**.

Cómo se usa (desde la versión **2026-10-11 (b)**, decisión del dueño: «el despacho manual no debe complicar el aparato»; con motivo por default o con
uno ya usado, completar son **2 toques — Completar despacho → Despachar — y sin teclado**):
1. Con líneas recolectadas, tocar **Completar despacho**. La app resuelve las posiciones (como antes); si alguna no existe lo dice y no sigue.
2. **Con motivo puesto** (ver «Motivo con que se abre» abajo) la app pasa **directo a la confirmación** `¿Despachar sin entrega?`, sin pedir escoger:
   debajo, `Despacho manual: el inventario sale sin orden ni empaque.`, el resumen `{dueño} · líneas: {n} · unidades: {cantidad}` (el dueño es el
   cliente o `Inventario propio`) y, en un recuadro, **`Se despacha por: {motivo}`** con una línea que dice de dónde salió (`Es el último motivo que usaste en
   este aparato.` o `Es el motivo por default de la compañía.`) y un botón chico **Cambiar**. Más abajo, un botón chico **Agregar nota** (la nota está
   escondida y vacía por omisión), el botón grande **Despachar** y **Volver** (regresa al despacho sin mandar nada). Ningún campo de texto: no se abre el
   teclado.
   - **Cambiar** abre la lista `¿Por qué sale sin entrega?` (`Despacho manual: el inventario sale sin orden ni empaque. Escoge el motivo.`) con el motivo
     puesto marcado. Los **motivos** son botones grandes, uno por renglón (como los motivos de Ajustar y el destino de Daño): **Muestra**, **Uso interno**,
     **Retiro del cliente**, **Venta**, **Otro** — o los que tenga la compañía (ver «Motivos» abajo). Tocar uno lo deja puesto y vuelve a la confirmación;
     **Volver** regresa a la confirmación sin cambiarlo.
   - **Agregar nota** muestra **Nota (opcional)** (con el teclado) y el contador `{n}/500 caracteres.` (no deja escribir más de 500).
   - **Sin motivo puesto** (ni último usado ni default de la compañía): la app abre primero la lista para escoger, como antes; al tocar uno pasa a la
     confirmación (Completar → motivo → Despachar). **Volver** en la lista regresa al despacho.
3. **Despachar** manda el despacho (la confirmación es esta pantalla: ya no sale un segundo aviso «¿Despachar sin entrega?» con No/Despachar).
4. Al despachar, el despacho se **guarda en la cola de salida** (`manualIssue`, `POST /api/v1/manual-issues` con su `Idempotency-Key`, en el orden en que se
   hizo, igual que Transferir y Ajustar), el despacho del aparato se cierra en ese mismo paso y el **saldo local ya refleja la salida** (Consultar lo
   muestra). La app espera al servidor como mucho unos segundos (`Enviando el despacho manual…`):
   - **enviado**: aviso verde `Listo: despacho manual DMA-00012.` (con el número que dio el servidor) y la pantalla queda lista para el siguiente despacho;
   - **sin señal** (o señal débil): aviso verde `Despacho manual en cola: quedó guardado en el aparato y se envía solo en cuanto haya señal.`; el número
     DMA se ve después en la web (Recolección y empaque, columna Tipo);
   - **rechazado por el servidor**: el **mensaje exacto del servidor** en rojo bajo el campo del producto (por ejemplo `Inventario insuficiente de SKU-1 en
     A-01: disponible 2, solicitado 3.`), el despacho **vuelve a abrirse tal como estaba** (mismas líneas; el motivo y la nota quedan escogidos), la salida
     se deshace en el saldo local y **no** queda nada en Sincronización: se corrige y se vuelve a tocar **Completar despacho** (abre directo la
     confirmación con ese motivo, y con la nota a la vista si se había escrito).
   - Si el rechazo llega **después** (se mandó solo, más tarde): queda en **Sincronización → Con error** con el mensaje del servidor (Reintentar o
     Descartar, §9), y la salida ya se deshizo en el saldo local.

**Motivos.** La app usa los motivos **de la compañía** (`GET /api/v1/manual-issues/reasons`: los activos y habilitados, con el nombre que la compañía les
haya puesto en Sistema → Listas, en el idioma de la app). La sincronización los baja y los guarda en el aparato, como mucho cada 30 minutos y **solo si
el usuario tiene `warehouse.issue`** (sin el permiso el servidor responde 403 y dejaría un evento de seguridad en cada pasada). Sin señal se usan los guardados;
cada motivo trae `isDefault` (el default de la compañía) y una copia guardada por una versión anterior, sin esa marca, se vuelve a bajar en la siguiente
pasada con señal sin esperar los 30 minutos. Si el aparato **nunca** los bajó, ofrece los seis de fábrica (`SAMPLE` Muestra, `INTERNAL_USE` Uso interno, `OWNER_PICKUP` Retiro del dueño, `CUSTOMER_PICKUP` Retiro del cliente, `SALE`
Venta, `OTHER` Otro). Si la compañía deshabilitó un motivo después de la última bajada, el servidor rechaza el despacho con su mensaje (ver la tabla).

**Motivo con que se abre (2026-10-11 b).** Al tocar **Completar despacho** la app pone, en este orden, el primero que **siga entre los motivos que se
ofrecen** (un motivo que la compañía deshabilitó ya no viene en la copia bajada y se salta sin aviso):
1. el que ya estaba escogido en la pantalla (después de un rechazo del servidor);
2. el **último motivo que ese operario usó en este aparato** (se recuerda por usuario y por compañía en el aparato, al despachar —enviado o en cola—;
   un rechazo no cuenta);
3. el **motivo por default de la compañía** (Ajustes de la compañía, [06 §7c](06-inventario-y-almacen.md#7c-motivo-por-default-del-despacho-manual-2026-10-11-b));
   la lista de motivos lo marca con `isDefault` y el aparato lo guarda con la copia;
4. ninguno: hay que escoger en la lista.
Con los cinco de fábrica (el aparato nunca bajó los de la compañía) no hay default; el último usado vale si es uno de ellos. El servidor **sigue exigiendo
motivo**: lo que cambia es que la app ya lo trae puesto.

**Saldo local.** Al encolar, el aparato resta de cada posición lo que sale: en productos por lote, del lote que vence primero dentro de la posición (como
hace el servidor), y guarda ese efecto con la operación para deshacerlo exacto si el servidor la rechaza. La copia del **orden de salida** (`stock_exit`, la
posición sugerida) no se descuenta: se vuelve a bajar en cuanto el despacho llega al servidor (igual que con Empacar).

| Campo / caso | Mensaje exacto | Origen |
|---|---|---|
| Usuario sin `warehouse.issue` | No se muestra **Completar despacho**; se lee `«Completar despacho» (despacho manual, sin entrega) necesita el permiso warehouse.issue y tu usuario no lo tiene: aquí puedes Empacar. Pídelo al administrador si hace falta.` | Local (permisos guardados del usuario, `GET /api/v1/me`) |
| El aparato aún no leyó los permisos del usuario | `Todavía no se pudieron leer tus permisos (hace falta señal una vez): por ahora solo puedes Empacar.` | Local |
| Sin motivo puesto (ni último usado ni default) | Se abre la lista `¿Por qué sale sin entrega?`; **Despachar** no aparece hasta escoger uno. (El aviso `Escoge el motivo del despacho manual.` queda solo como resguardo y ya no debería verse.) | Local |
| La compañía no tiene motivos habilitados (la copia bajada está vacía) | `La compañía no tiene motivos habilitados para el despacho manual. Pide al administrador que habilite alguno (Sistema → Listas).` | Local |
| Nota de más de 500 caracteres | No deja escribir más de 500; si llegara a pasar: `La nota admite como máximo 500 caracteres.` | Local |
| Motivo deshabilitado o borrado en el servidor | `El motivo {CÓDIGO} no existe o está inactivo.` (400) | API |
| Inventario insuficiente | `Inventario insuficiente de {sku} en {posición}: disponible {x}, solicitado {y}.` (409; no sale nada ni se consume el número DMA) | API |
| Productos de dos dueños | `Un despacho manual solo puede tener productos de un mismo dueño.` (400; la app ya lo impide al escanear) | API |
| Rol sin `warehouse.issue` en el servidor (el permiso se quitó y el aparato aún no lo sabe) | 403 sin cuerpo: la app muestra `No tienes permiso para esta acción. Pide a tu administrador que te lo asigne.` (antes de 2026-10-11: `Ocurrió un error. Intente de nuevo.`; §9) | API |
| Cualquier otro rechazo (producto inactivo, lote, series…) | El mensaje exacto del servidor (mismos de la recolección, [06 §7](06-inventario-y-almacen.md#7-recolección-y-empaque-ad-hoc-pick--pack)) | API |
| Sin señal | `Despacho manual en cola: quedó guardado en el aparato y se envía solo en cuanto haya señal.` | Cola de salida |

Casos frecuentes:
- **Me equivoqué de cantidad y ya se envió.** Desde la web, elimine el despacho manual (devuelve todo a su posición, [06 §7b](06-inventario-y-almacen.md#7b-despacho-manual-dma--2026-10-11)) y vuelva a hacerlo.
- **Iba a un consignatario.** Use **Empacar**, no **Completar despacho**: un despacho manual nunca se convierte en orden.
- **Hoy es otro motivo.** Toque **Cambiar** y escoja el que corresponde. Ojo: ese pasa a ser su «último usado» y el próximo despacho abre con él (no
  con el default de la compañía); para volver al de siempre, **Cambiar** otra vez.
- **Quiero dejar una nota.** Toque **Agregar nota** antes de **Despachar**; si no la toca, el despacho va sin nota.
- **Cerré la app mientras decía «Enviando…».** El despacho ya está en la cola: se manda solo; no lo repita (no puede quedar dos veces: el despacho del
  aparato se cerró al encolarlo y la cola usa `Idempotency-Key`).

## 7. Conteo

Desde el Lote A4 la pantalla empieza con **"¿Cómo vas a contar?"**: **Por posición** (lo de siempre, descrito abajo) o
**Por producto** (sección 7.1). La app recuerda la última forma elegida; la primera vez, por posición. Si en "Por posición" se
escanea un producto, el aviso dice `Ese código es de un producto. Para contarlo así, toca «Por producto».`

Qué hace (por posición): cuenta una posición del almacén. Escanear la posición **reclama el conteo en el servidor**
(`POST /api/v1/cycle-counts` con `resumeOpen`, capítulo 8A §6): la posición es un recurso compartido (si ya hay un conteo abierto de esa posición se **retoma**; si lo tiene
otra persona, el servidor responde con su nombre; ver 7.5), así que este primer paso necesita señal. De ahí en adelante, capturar lo encontrado es
local y "Terminar esta posición" encola el lote capturado y el cierre, en ese orden (dos filas en la cola de
salida). Un conteo a la vez por aparato.

Quién puede: `warehouse.count.capture` para abrir, capturar y terminar un conteo (implícito en `warehouse.count`).
**Cancelar un conteo en curso** (`DELETE /api/v1/cycle-counts/{id}`) exige el permiso completo `warehouse.count`,
no solo `.capture`: quien solo tiene `warehouse.count.capture` (conteo a ciegas) puede terminarlo con lo que contó,
pero no cancelarlo — tocar "Cancelar conteo" le devolverá el error de permiso del servidor. Conviene que el rol de
conteo a ciegas sepa esto, o que se le dé `warehouse.count` si necesita poder cancelar.

**Conteo a ciegas**: si quien entró no tiene `warehouse.count` (solo `.capture`), el servidor no manda las
cantidades esperadas (`systemQty` llega vacío) y no se puede reconciliar desde aquí; la pantalla muestra el aviso
"Conteo a ciegas: no se muestran las cantidades del sistema." y simplemente no imprime nada donde iría el
esperado. La reconciliación (comparar lo contado contra lo esperado y decidir el ajuste) se hace en la web
([06 §6](06-inventario-y-almacen.md#6-conteo-cíclico-modo-informado)).

Cómo se usa:
1. Se escanea la posición a contar; si no hay conteo abierto en esa posición, se abre uno nuevo y muestra lo
   esperado (o nada, si es a ciegas).
2. Se escanea cada producto encontrado: si coincide con una línea esperada, se captura la cantidad para esa línea
   (se puede volver a escanear y corregir); si no estaba en la lista, se agrega como línea extra. **Producto sin etiqueta**
   (Lote A3): tocar el producto en "Lo que se espera aquí" pone su código (SKU) en el campo del producto; se confirma con
   **Aceptar** y pasa a la cantidad. Tocarlo no cambia lo que se muestra: las cantidades esperadas siguen saliendo solo a quien
   tiene `warehouse.count`.
3. "Terminar esta posición" encola el lote capturado y el cierre del conteo, y **se queda en Conteo** (desde 2026-10-10: ver 7.6) con el cursor en el campo de la siguiente posición. "Cancelar conteo"
   (con confirmación) libera la posición en el servidor sin guardar lo capturado.

Si se cerró y se volvió a abrir la app con un conteo por posición en curso, la lista de líneas esperadas se vuelve a pedir al
servidor (no se guarda localmente, solo el id del conteo y lo ya capturado); esta pantalla ya necesita señal en ese
momento de todas formas. (Un conteo por producto, en cambio, se retoma sin señal: ver 7.1.)

### 7.1 Contar por producto (Lote A4)

Qué hace: cuenta **un producto en todas las posiciones** donde el sistema dice que está (pensado para cuando las posiciones no
están bien etiquetadas). La app crea el conteo en el servidor (`POST /api/v1/cycle-counts` con el producto, sin posiciones y con `allowEmpty: true`;
origen "Por producto") y lista **una fila por posición** (y por lote, si el producto lleva lote: el número de lote se muestra en la fila; no
se busca ni se captura por lote). El operario anota lo que encuentra en cada una; la diferencia la calcula el sistema al reconciliar
en la web ([06 §6](06-inventario-y-almacen.md#6-conteo-cíclico-modo-informado), revisión rápida "Por revisar").

Quién puede: `warehouse.count.capture` (abrir, capturar, confirmar y crear una posición en "Otra posición"); `inventory.view` para
la lista de zonas (ya hace falta para entrar). Cancelar exige `warehouse.count`, como en el conteo por posición. Módulo
**WMS_LOTSERIAL**.

Cómo se usa:
1. Conteo → **Por producto** → escanear (o escribir con ⌨ y Aceptar) el código de barras o SKU del producto. Necesita señal.
   - Producto con **número de serie**: aviso `Este producto se cuenta por número de serie; cuéntalo desde la web por ahora.` y **no se
     crea ningún conteo** (la app no captura series).
   - Producto **sin existencia** en ningún lado del almacén: el conteo se abre **vacío** y la pantalla muestra el bloque `El sistema no
     tiene existencia de este producto. Si lo encontraste en alguna posición, usa «Otra posición».` con el botón grande **Otra posición**
     (paso 4). Se sigue igual que con cualquier producto: cantidad en la posición agregada y Confirmar.
2. La lista: cada fila dice la **posición**, el **lote** si lo lleva, "Pendiente de revisión" si la posición es provisional y
   "Esperado: N" **solo si** quien cuenta tiene `warehouse.count` (a ciegas no se muestra, como siempre). A la derecha, el espacio
   para la cantidad. **Lo que se deja en blanco se toma como 0.** No hay botón "todo aquí".
3. Con **más de 6 posiciones** aparece **Buscar posición o lote** (filtra la lista; no cambia lo que se manda).
4. **Otra posición** (enlace al final de la lista), para lo hallado donde el sistema no tenía nada: elegir la **zona**, escribir el
   **código** de la posición o sus partes (**pasillo, rack, nivel, posición**: se une como `A01-R02-N3-P04`) y, si el producto lleva
   lote, el **número de lote** (obligatorio) y su **vencimiento** (opcional, en el orden de fecha de la compañía). **Agregar
   posición** la crea en el servidor (`POST /api/v1/cycle-counts/{id}/bins`, necesita señal) como **provisional**: queda "pendiente de
   revisión" hasta que el supervisor la confirma en la web. La fila entra a la lista con su espacio de cantidad. Si el código ya
   existe en el almacén, se usa esa posición (sin marca provisional). Escanear la etiqueta de una posición en este paso escribe su
   código. Una fila de "Otra posición" se puede quitar con ✕ antes de confirmar. Si la posición ya existía y el servidor la tiene
   "pendiente de revisión" (la sincronización trae la marca), la fila también la muestra.
5. **Confirmar**: encima del botón, mientras haya espacios en blanco, se lee `{n} posiciones en blanco se toman como 0.`; un toque en
   Confirmar lo acepta y cierra (sin diálogo). **Hace falta al menos una posición con un número escrito** (Lote A5, decisión del
   dueño; **0 vale**, y también cuenta una fila de "Otra posición" con su cantidad): con **todas** en blanco, Confirmar no manda nada y
   sale el aviso rojo grande `Escribe al menos una cantidad. Si no hay nada de este producto, escribe 0 en una posición.`; el aviso se
   quita al escribir cualquier cantidad. Se encola el lote con **todas** las filas (las en blanco como 0, las de "Otra
   posición" como líneas nuevas con su posición y lote) y el cierre, y se queda en Conteo (7.6). Funciona sin señal. Si el conteo quedó **vacío** (producto
   sin existencia y ninguna fila agregada), Confirmar no manda nada y avisa `No se puede terminar un conteo vacío: agrega la posición donde lo encontraste con «Otra posición» o cancela el conteo.`; se sale con **Cancelar conteo** (paso 7).
6. **Retomar**: lo escrito se guarda en el aparato a cada cambio. Si se cierra la app (o se apaga el aparato), al volver a Conteo
   aparece la misma lista con lo ya escrito, sin necesitar señal. Un conteo a la vez por aparato (de posición o de producto).
7. **Cancelar conteo** (con confirmación): igual que el de posición (`DELETE`, necesita señal y `warehouse.count`).

#### 7.2 Contar varios productos en un conteo (Lote 25)

Desde el 2026-10-05, **Por producto** abre **un solo conteo** al que se le van agregando productos (en vez de crear un conteo por producto). El
conteo de "un producto en todas sus posiciones" de la sección 7.1 ya no se abre desde la pantalla; un conteo de ese tipo que haya quedado abierto
en un aparato se retoma igual que antes.

Quién puede: `warehouse.count.capture`; cancelar exige `warehouse.count`. Módulo **WMS_LOTSERIAL**.

Cómo se usa:
1. Conteo → **Por producto** → escanear el primer producto. Se abre el conteo **vacío** en el servidor (necesita señal) y la pantalla pasa a la lista
   **Lo contado**. Un producto con **serie** no se cuenta desde la app: `Este producto se cuenta por número de serie; cuéntalo desde la web por ahora.`
2. Por cada producto escaneado la app pregunta al servidor **dónde está** (sin cantidades, también a ciegas):
   - **una posición** con existencia: sale grande como **Posición** con el enlace **Cambiar posición**; solo falta la **cantidad** y **Agregar**;
   - **varias**: `El producto está en varias posiciones: elige en cuál lo contaste.` y una lista de botones (posición · lote · zona);
   - **ninguna** (o sin señal): `El sistema no tiene este producto en ninguna posición. Escanea la posición donde lo encontraste.` /
     `Sin señal: no se pudo buscar la posición del producto. Escanea la posición donde lo contaste.` Se escanea la etiqueta (se busca primero en las posiciones
     del aparato, sin señal) o se usa **Otra posición** (crea una provisional, necesita señal; en productos con lote pide el número de lote).
   - **Cambiar posición**: elegir otra de la lista, escanear otra o **Otra posición**. En productos con lote sin lote conocido se escribe el **número de lote**.
3. **Agregar** guarda la línea en el aparato (`SKU agregado en A-01.`). El producto se puede escanear otra vez en **otra** posición (otra línea). En la **misma**
   posición y lote **ya no se vuelve a ofrecer**: la lista de posiciones del producto (y la propuesta) **no incluye las que ya contaste** (2026-10-07). Si ya contaste todas, dice
   `Ya contaste este producto en todas las posiciones donde el sistema dice que está. Si lo encontraste en otra, escanea esa posición; para corregir una cantidad, toca ✎ en su línea de la lista.`
   Para corregir una cantidad, ✎ en su línea de la lista; ✕ la quita.
   **Tocar un producto de la lista** (2026-10-07) lo pone en el campo de escaneo (sin enviarlo) y sube la pantalla hasta ese campo: se confirma con **Aceptar** y sigue el camino normal
   (propone las posiciones que aún no has contado). Ayuda en pantalla: `Toca un producto de la lista para contarlo en otra posición.` Lo mismo en «Por posición»: tocar un producto de «Lo que se espera aquí» sube la pantalla al campo.
4. **Terminar conteo** (se enciende con al menos una línea) encola **un lote** con todas las líneas (posición + producto + cantidad + lote por número) y el cierre;
   funciona sin señal y se queda en Conteo (7.6). La diferencia se calcula al reconciliar en la web.
5. **Retomar**: lo contado se guarda en el aparato; al cerrar y abrir la app el conteo sigue ahí, sin señal. Un conteo a la vez por aparato.
6. **Cancelar conteo** (con confirmación): `DELETE`, necesita señal y `warehouse.count`.

| Caso | Mensaje exacto | Origen |
|---|---|---|
| Código sin producto sincronizado | `No hay un producto con ese código.` | App |
| Producto con serie | `Este producto se cuenta por número de serie; cuéntalo desde la web por ahora.` | App |
| Abrir el conteo sin señal | `No se pudo abrir el conteo de ese producto (necesita señal).` | App |
| Varias posiciones | `El producto está en varias posiciones: elige en cuál lo contaste.` | App |
| Sin existencia en ninguna posición | `El sistema no tiene este producto en ninguna posición. Escanea la posición donde lo encontraste.` | App |
| Sin señal al buscar dónde está | `Sin señal: no se pudo buscar la posición del producto. Escanea la posición donde lo contaste.` | App |
| Posición escaneada que no existe | `No hay una posición con ese código.` | App |
| Mismo producto, posición y lote ya contados | (al escanear, esa posición ya no se ofrece; si eran todas: `Ya contaste este producto en todas las posiciones donde el sistema dice que está. …`) / `SKU ya está contado en A-01: toca su línea de la lista para corregir la cantidad.` (al cambiar la posición a una ya contada) | App |
| Lote sin número (producto con lote) | `Este producto lleva lote: escribe el número de lote.` | App |
| Sin líneas | `Todavía no has contado nada. Escanea un producto.` (Terminar apagado) | App |
| Errores del servidor al buscar dónde está | El mensaje del servidor tal cual (404 `Producto no encontrado.`, 404 `Conteo no encontrado.`) | API |

### Campos y validaciones (contar por producto)

| Campo / caso | Mensaje exacto | Origen |
|---|---|---|
| Producto con número de serie | `Este producto se cuenta por número de serie; cuéntalo desde la web por ahora.` | App (no llama al servidor) |
| Código no es de ningún producto sincronizado | `No hay un producto con ese código.` | App |
| Producto sin existencia en el almacén | No es error: se abre el conteo vacío y se lee `El sistema no tiene existencia de este producto. Si lo encontraste en alguna posición, usa «Otra posición».` | App |
| Confirmar un conteo vacío (sin ninguna fila) | `No se puede terminar un conteo vacío: agrega la posición donde lo encontraste con «Otra posición» o cancela el conteo.` (no se manda nada) | App |
| Abrir sin señal | `No se pudo abrir el conteo de ese producto (necesita señal).` | App, tras error de red |
| Otros errores al abrir | El mensaje del servidor (p. ej. 422 `El almacén está inactivo.`, 400 `El conteo admite como máximo 1000 líneas; acote los filtros.`) | API |
| Un espacio con algo que no es una cantidad | `Hay cantidades que no son un número; corrígelas para confirmar.` (Confirmar apagado) | App |
| Espacios en blanco al confirmar | `{n} posiciones en blanco se toman como 0.` / `1 posición en blanco se toma como 0.` (aviso, no bloquea si hay al menos un número escrito) | App |
| Confirmar con **todas** las posiciones en blanco (Lote A5) | `Escribe al menos una cantidad. Si no hay nada de este producto, escribe 0 en una posición.` (no se manda nada; el conteo sigue abierto) | App |
| Buscador sin coincidencias | `Ninguna posición coincide con «{texto}».` | App |
| Otra posición: sin zonas | `No hay zonas para elegir: sincroniza con señal e intenta de nuevo.` | App |
| Otra posición: zonas del aparato | `Sin respuesta del servidor: se muestran las zonas guardadas en el aparato.` (aviso) | App |
| Otra posición: producto con lote sin número de lote | `Este producto lleva lote: escribe el número de lote.` ("Agregar posición" apagado) | App |
| Otra posición: vencimiento mal escrito | `La fecha no es válida. Escríbela así: MM/DD/AAAA` (según la compañía) | App |
| Otra posición: la posición (y lote) ya está en la lista | `La posición {bin} ya está en la lista: escribe la cantidad ahí.` | App |
| Otra posición: código repetido en el almacén | `Ya existe una posición con ese código en el almacén.` (409) y botón `Usar {bin}, que ya existe` | API |
| Otra posición: datos de la posición | 400 `Indique la zona de la posición.` / `Indique el código de la posición o su pasillo/rack/nivel/posición.` / `El código de la posición solo admite letras, números, guion y guion bajo (máximo 40).` | API |
| Otra posición: zona o conteo | 404 `Zona no encontrada.` / `Conteo no encontrado.`; 422 `La zona está inactiva; reactívela primero.` / `El conteo ya fue reconciliado; no admite posiciones nuevas.` / `El almacén está inactivo.` | API |
| Otra posición sin señal | `No se pudo crear la posición: necesita señal. Intenta de nuevo cuando haya señal.` | App, tras error de red |
| Avisos verdes | `Posición {bin} agregada (pendiente de revisión).` / `La posición {bin} ya existía; se agregó a la lista.` | App |

### Campos y validaciones

| Campo / caso | Mensaje exacto | Origen |
|---|---|---|
| Código escaneado no es de una posición del almacén | `No hay una posición con ese código.` | API |
| No se pudo abrir el conteo de esa posición (sin señal, posición ya siendo contada por otro) | `No se pudo abrir el conteo de esa posición (necesita señal).`, o el título del error del servidor | API |
| Código de producto no coincide con ninguno sincronizado | `No hay un producto con ese código.` | Local |
| Ya hay un conteo en curso (intento de empezar otro) | `Ya hay un conteo en curso; hay que terminarlo o cancelarlo antes de empezar otro.` | Local |
| No se pudieron volver a pedir las líneas esperadas al reabrir la app (sin señal) | El título del error del servidor, con botón "Reintentar" | API |
| Cancelar sin `warehouse.count` (solo conteo a ciegas) | El error de permiso del servidor (403) | API |
| Cancelar sin señal | `No se pudo cancelar (necesita señal); se puede intentar de nuevo.` | Local, tras error de red |
| Terminar sin señal | Se guarda igual, se manda cuando haya conexión (dos filas en la cola) | Cola de salida |
| Al enviarse, el servidor guardó las demás líneas pero omitió las que el supervisor ya corrigió (200 con `skippedLines`, Lote A7) | En Sincronización, bloque `Se guardaron las demás líneas de tu conteo.` con las líneas no guardadas (sección 9.1). No es un error: el envío queda como enviado |
| Al enviarse, TODAS las líneas del lote ya las corrigió el supervisor (409, Lote A6/A7) | En Sincronización, tarjeta `El supervisor ya corrigió todas las líneas de este envío.` con la explicación y "Actualizar el conteo" (sección 9.1). No se guardó ninguna línea de ese envío | API, vía cola |

### Estatus y casos frecuentes

El conteo existe en el servidor desde que se escanea la posición (aunque no se haya capturado nada todavía); por
eso "Cancelar" es una llamada al servidor, no solo un descarte local. Terminar sin conexión dos veces seguidas no
duplica nada: la clave de idempotencia de cada fila de la cola protege el reintento.

---

### 7.4 Conteo informado al capturar (tarea 25)

Qué hace: si la compañía y tu ajuste lo permiten (06 §6.z), después de **aceptar** la cantidad de una línea del servidor la app la verifica con el servidor, **con señal**,
y te dice si coincide **sin haberte mostrado antes lo esperado**. No cambia nada para quien tiene el permiso Contar (ve lo esperado desde el inicio, como siempre).

- **Contar por posición:** escaneas el producto, escribes la cantidad y tocas **Agregar**.
  - Coincide → la línea se captura y sale `Coincide: contaste {n} y se esperaba {m}.` (o `Coincide con lo esperado.` si la compañía no muestra el número).
  - Fuera del margen → **no** se captura todavía: sale `No coincide con lo esperado. Vuelve a contar y acepta de nuevo.` (nunca el esperado), la cantidad queda vacía y se vuelve a escribir.
  - Segunda cifra → se captura y sale `Contaste {n} y se esperaba {m}. Queda para revisión.` (o `No coincide con lo esperado. Queda para revisión.`). El supervisor reconcilia con las dos cifras.
  - Una línea ya verificada **no se edita ni se quita**: `Esa línea ya se verificó; no se puede cambiar ni quitar.`
- **Contar por producto:** al tocar **Confirmar**, cada posición del servidor se verifica y el resultado sale **debajo de su fila**; ese toque **no** confirma. Las que piden recontar se
  corrigen (la nota se quita al escribir) y se vuelve a tocar Confirmar; las cerradas ya no se editan. Con todo cerrado, el toque siguiente confirma. Mensaje de apoyo:
  `Revisa el resultado de cada posición. Las que piden recontar se corrigen; toca Confirmar de nuevo para seguir.` Las posiciones en blanco se verifican como 0.
- **Sin señal** o con el permiso no habilitado (403): se captura **sin verificar**, como antes; en este último caso la app no vuelve a preguntar en ese conteo.
- **Fuera de esta versión:** el conteo abierto con varios productos (7.2) y las líneas agregadas a mano (no existen en el servidor hasta enviar el lote) no se verifican.

Mensajes del servidor que puede mostrar (por ejemplo `La línea ya se verificó; no se puede cambiar su cantidad.`): ver 06 §6.z.

### 7.3 Calculadora de cantidad (2026-10-05)

En el conteo, junto a la **cantidad** hay un botón **Calculadora** (cuadro azul con el dibujo blanco de una calculadora) para contar estibas sin sumar de cabeza. Al tocarlo, el campo único se **cambia en el mismo lugar** por **Filas × Columnas** y **Sueltas**; debajo se ve la
cuenta armada y el **Total** (por ejemplo `(5 × 3) + 10` → `Total: 25`), que va llenando la cantidad a medida que se escribe. Para una estiba de varias capas, **+ Otro bloque** agrega otro filas × columnas (y ✕ lo quita).
El botón con la **flecha ←** (arriba a la izquierda, junto al título «Calculadora»; para el lector de pantalla se llama **Cantidad directa**) vuelve al campo normal con el total ya puesto; lo que ya estaba escrito al abrir pasa a «sueltas». Solo se guarda **la cantidad** (no la fórmula).
- Dónde: la cantidad del conteo por posición (encontrada y corrección), la del conteo abierto con varios productos y, en el conteo de un producto en todas sus posiciones, un botón de calculadora en cada fila que abre la calculadora **en la misma pantalla** (en lugar de la lista; Lote A9: antes era una ventana encima y el teclado tapaba «Sueltas») con **Usar {total}** y **Cancelar**; la flecha ← también cancela sin cambiar la fila.
- **Fondo (2026-10-07):** cada bloque trae un tercer campo, **Fondo** = cuántas hay **una detrás de otra**: filas × columnas × fondo. Es opcional: en blanco vale 1, así que lo de antes no cambia (`(5 × 3) + 10` = 25; con fondo 2: `(5 × 3 × 2) + 10` = 40). Cada bloque tiene su propio fondo (estibas de distinta profundidad). Debajo de los bloques sale la ayuda `Fondo: cuántas hay una detrás de otra (en blanco = 1).`
- Reglas: filas, columnas y fondo son **enteros** (el fondo, 1 o más); las sueltas admiten decimales (coma o punto, hasta 3). Un bloque necesita **las dos** medidas (`Cada bloque necesita filas y columnas.`); algo que no es número da
  `Filas y columnas son números enteros; las sueltas, un número.` (también con un fondo que no es entero o es 0); más de 9 999 999 da `Ese total es demasiado grande.` Mientras el cálculo esté incompleto la cantidad queda **en blanco** (no deja guardar un número a medias).
- El botón **⌨** de la calculadora muestra el teclado para todos sus campos a la vez.
- Teclado en pantalla (Lote A9): con el teclado en pantalla abierto, el campo que se está escribiendo (por ejemplo **Sueltas**) sube solo para quedar
  **encima del teclado**; si algo queda tapado, se puede deslizar la pantalla. Esto vale para todas las pantallas con campos (Recibir, Acomodar, Despacho,
  Conteo, Consultar y Registrar el aparato). Con el lector o el teclado físico del Zebra el teclado en pantalla no sale y la pantalla no se mueve.

### 7.5 Retomar un conteo, terminar con líneas sin contar y conteos abiertos (2026-10-07)

**Retomar en vez de duplicar.** Al escanear una posición, la app manda `POST /api/v1/cycle-counts` con `resumeOpen: true`. Si esa posición ya tiene un conteo **abierto** (Pendiente)
cuyas líneas son **solo de esa posición**, el servidor devuelve **ese mismo conteo** (campo `resumed: true`) con lo que ya se contó (`countedQty` y `checkState` de cada línea) y la app
lo vuelve a poner en pantalla: `Retomaste el conteo CC-00042 de GENERAL: ya llevas 1 de 3 contados.` No se abre otro conteo.
- **Quién lo tiene:** si el conteo está asignado a quien escanea, o a nadie (por ejemplo, uno generado desde «lo cambiado» en la web), se retoma (y el que no tenía asignado queda a nombre de quien lo retoma).
  Si lo tiene **otra persona**: 409 `Esa posición la está contando {Nombre} ({CC-#####}).`
- **Qué no se retoma:** un conteo de varias posiciones, el conteo por producto y uno ya terminado (Contado) o reconciliado: en esos casos se abre uno nuevo, como antes. La web (sin `resumeOpen`) tampoco cambia.
- **Varios conteos abiertos de la misma posición** (duplicados de antes de este cambio): se retoma primero uno del propio usuario, el que lleve más líneas contadas. Los demás se alcanzan desde la lista «Conteos abiertos» (abajo) o se dan de baja en la web (Conteo cíclico → papelera).

**Terminar esta posición con líneas sin contar.** El servidor solo cierra un conteo cuando **todas** sus líneas tienen cantidad (`Faltan N línea(s) por contar.`, 422). Por eso, si faltan líneas, la app ya no manda un cierre que
sería rechazado: pregunta **«Faltan N producto(s) por contar»** con tres salidas:

| Botón | Qué hace |
|---|---|
| **Seguir contando** | Cierra el aviso; sigues en la pantalla del conteo. |
| **Guardar y seguir después** | Manda lo contado (lote) **sin cerrar** el conteo. Avisa `Guardado. El conteo CC-00042 sigue abierto: retómalo desde Conteo.` y vuelve a Inicio. El conteo queda abierto en el servidor. |
| **Dejar en 0 y terminar** | Pone **0** a las líneas que faltan y manda un lote con todas las líneas y el cierre. Los 0 quedan como diferencia para quien reconcilie en la web (no se verifican contra lo esperado). |

Con todas las líneas contadas, **Terminar esta posición** cierra directo (sin preguntar).

**Conteos abiertos y bloqueo.** Un conteo que el usuario dejó abierto en el servidor (guardó y siguió después, o cerró la app sin terminar) se considera **en curso**:
- Inicio lo consulta (`GET /api/v1/cycle-counts/page?status=OPEN`, solo los asignados al usuario, de una posición, en el almacén activo) y guarda una copia para saberlo también sin señal.
- Mientras exista, **las demás acciones** (Recibir, Acomodar, Despacho, Consultar) avisan `Termina o cancela el conteo en curso antes de usar esto.` y **Conteo** muestra arriba la lista **«Conteos abiertos»**
  (`CC-00042 · GENERAL`, `1 de 3 contados`); tocar uno (**Continuar**) lo retoma por su id con lo ya contado. Tampoco se puede cambiar de almacén.
- No se puede abrir **otro** conteo (otra posición o «Por producto») mientras haya uno abierto: `Tienes abierto el conteo CC-00042 (GENERAL). Termínalo o guárdalo antes de contar otra cosa.`
  Escanear **la misma posición** sí lo retoma.
- Sale de la lista al **terminarlo** (con el cierre ya en la cola de salida no cuenta como abierto), al **cancelarlo** o cuando alguien lo da de baja (al intentar continuarlo: 404 `Conteo no encontrado.` y desaparece).
- Cancelar un conteo sigue exigiendo `warehouse.count`. Quien solo tiene `.capture` lo cierra con **Dejar en 0 y terminar** o contando todo.

**Si el servidor rechaza el cierre.** Tras mandar «Terminar», la app sincroniza al momento y, si el servidor rechazó el lote o el cierre, lo avisa **en ese momento**: `El servidor no aceptó terminar el conteo: {mensaje}`
(además de seguir visible en Sincronización).

| Caso | Mensaje exacto | Origen |
|---|---|---|
| Posición con un conteo abierto de otra persona | `Esa posición la está contando {Nombre} ({CC-#####}).` (409) | API |
| Conteo retomado | `Retomaste el conteo {CC-#####} de {posición}: ya llevas {n} de {m} contados.` | App |
| Faltan líneas al terminar | `Faltan {n} producto(s) por contar` + `Seguir contando` / `Guardar y seguir después` / `Dejar en 0 y terminar` | App |
| Guardado para después | `Guardado. El conteo {CC-#####} sigue abierto: retómalo desde Conteo.` | App |
| Otro conteo abierto al intentar abrir uno | `Tienes abierto el conteo {CC-#####} ({posición}). Termínalo o guárdalo antes de contar otra cosa.` | App |
| Acción distinta con un conteo abierto | `Termina o cancela el conteo en curso antes de usar esto.` | App |
| Cierre rechazado por el servidor | `El servidor no aceptó terminar el conteo: {mensaje}` | App |
| Cierre con líneas sin contar (si se mandara igual) | `Faltan {n} línea(s) por contar.` (422) | API |

### 7.7 Contar una posición sin señal (2026-10-11)

Qué cambió: antes, abrir un conteo necesitaba señal (el conteo vive en el servidor). Ahora, al **escanear la posición**, la app le da al servidor **5 segundos**; si no
responde (sin señal o señal muy débil) **abre el conteo en el aparato** y el operario cuenta igual. Solo el conteo **por posición**; el conteo por producto y el «conteo
abierto» siguen necesitando señal para abrirse.

Cómo se ve:
- Aparece el aviso **«Sin señal: estás contando en el aparato. Lo contado se enviará solo al volver la señal.»** El conteo **no tiene número** todavía (lo da el servidor al recibirlo).
- «Lo que se espera aquí» sale de **los saldos del aparato** (productos y lotes que el aparato cree que hay en esa posición, **sin cantidades**: siempre es a ciegas). Se cuenta igual:
  escanear el producto, escribir la cantidad, **Agregar**; lo que no estaba en la lista se agrega como «lo encontrado».
- **Terminar esta posición** (o **Guardar y seguir después**) guarda todo **en el aparato** y lo pone en la **cola de salida** como **«Conteo hecho sin señal»**; el aparato lo manda **entero y solo**
  en cuanto haya señal (con su clave de idempotencia: un reintento no duplica el conteo). **Cancelar** un conteo hecho sin señal solo lo descarta en el aparato.
- Con **«Guardar y seguir después»** se manda lo contado **sin terminar**: al llegar, el conteo queda abierto en el servidor y aparece en «Conteos abiertos» para retomarlo.

Qué hace el servidor al recibirlo (decisiones del dueño, 2026-10-11): abre el conteo de esa posición o **retoma el que ya esté abierto**; si ese conteo es **de otro contador**, lo contado
se **suma a ese conteo** (el conteo no se termina: lo sigue su dueño) y la app avisa **«Esa posición ya tenía un conteo abierto de otro contador: lo que contaste se sumó a ese conteo y lo sigue su dueño.»**
Lo contado se compara con la **existencia del servidor al reconciliar** (la de siempre). Si entre contar y sincronizar **hubo movimientos en la posición**, la app avisa **«Hubo movimientos en esa posición desde que contaste sin
señal; el supervisor lo tendrá en cuenta.»** y el historial del conteo queda con el comentario **«Contado sin señal; hubo movimientos en la posición desde que se contó.»** (sin movimientos: «Contado sin señal.»).
Si no se puede terminar (por ejemplo, el servidor tiene en esa posición un producto que el aparato no sabía y quedó sin contar), **lo contado se guarda** y el conteo queda **abierto**; la app avisa
**«Lo contado se guardó, pero el conteo no se pudo terminar: Faltan N línea(s) por contar. Quedó abierto.»**

Casos frecuentes:
- **Escaneé la posición con señal lenta y abrió «sin señal»:** es normal tras 5 segundos; el servidor puede haber creado el conteo igual, y al enviar se **retoma ese mismo conteo** (no se duplica).
- **«El servidor no aceptó terminar el conteo: …»:** el servidor rechazó el envío (p. ej. almacén inactivo, posición que ya no existe); queda en Sincronización para reintentar o descartar, como los demás.
- Los productos y las posiciones que el aparato no conozca (creados después de su última sincronización) no se pueden contar sin señal: se les pide señal como antes.

### 5.x Espacio libre de la posición, sin servidor (2026-10-11)

Al acomodar o recibir directo a posición, la app avisa si lo que se pone **no cabe** (cupo de la posición). Antes lo preguntaba al servidor; ahora lo **calcula en el aparato**: **cupo** de la posición
(se descarga con las posiciones) **menos lo que hay** según los saldos del aparato (que ya incluyen lo pendiente de enviar). Sin cupo configurado no avisa nada. Es solo un aviso (el servidor valida y no bloquea).
Detalle: el aparato **no sabe lo que otras líneas del mismo recibo ya reservaron** en esa posición (el servidor sí lo descuenta); por eso el espacio libre del aparato puede ser un poco mayor y el
servidor es quien manda. Al actualizar la app, la base local migra sola a la versión 12 y **baja las posiciones completas una vez**; hasta que lo haga, una posición sin el cupo todavía se consulta al servidor como antes.

### 6.z Despachar y empacar sin señal: clientes y consignatarios en el aparato (2026-10-11)

Antes, al **Empacar** un despacho de inventario **propio** (sin dueño 3PL) la app pedía al servidor la lista de clientes y de consignatarios, así que ese paso necesitaba señal. Ahora el aparato **baja
esas listas con la sincronización** y las lee de sí mismo:

- **Clientes:** los activos (`GET /api/v1/sync/clients`). **Consignatarios:** los del cliente elegido **más los compartidos del operador** (`GET /api/v1/sync/consignee-locations`).
- Ordenados por nombre. Si un consignatario no tiene nombre ni ciudad, se muestra su código.
- Se bajan con la sincronización de cada minuto (por diferencia). Un cliente o consignatario que el servidor da de baja **se borra del aparato**.
- **Permiso:** bajarlos exige **`warehouse.pick`** (ya no hace falta `clients.read` ni `locations.read` solo para elegir a quién). Si el aparato **todavía no los ha bajado** (primer uso) o el usuario no tiene `warehouse.pick`,
  la app los pide al servidor **como antes** (con `clients.read` / `locations.read`). Al actualizar la app, la base local migra sola a la versión 13; no se pierde nada.
- Al confirmar el despacho sin señal queda en la **cola de salida** («Despacho») y se manda solo al volver la señal, como siempre.

Casos frecuentes:
- **No aparece un cliente o un consignatario nuevo:** se creó hace menos de un minuto; toque **Sincronizar ahora** en Inicio. Si sigue sin aparecer, está dado de baja o el usuario no ve a ese cliente (alcance de datos).
- **El consignatario que elegí lo rechazó el servidor al mandarlo** (por ejemplo, se dio de baja después de la última sincronización): el despacho queda en Sincronización como «requiere revisión» con el motivo del servidor.

## 8. Consultar

Qué hace: un solo campo para buscar saldos, por producto (código de barras o SKU, ya sincronizado), por **posición** o por texto
libre: `GET /api/v1/inventory/balances`. Guarda la última respuesta de cada código consultado (`balance_cache`, local) para poder
responder "de hace N minutos" si se repite la misma búsqueda sin señal.

Quién puede: `inventory.view` (módulo **WMS_LOTSERIAL**). Las **cantidades del sistema en la lista de una posición** solo las ve quien
tiene `warehouse.count` (§8.1). La búsqueda por producto y la de texto libre siguen mostrando en mano y disponible a cualquiera con
`inventory.view`, como antes de este lote (decisión pendiente del dueño, `docs/mobile/loteA8-decisiones.md`).

Cómo se usa: se escanea o escribe un código (escanear = Aceptar, §1.1). La app decide, en este orden:
1. **Producto** ya sincronizado: el saldo de ese producto en todo el almacén, una fila por posición y lote, con lo que hay en mano y lo
   disponible (como siempre).
2. **Posición** del almacén: la lista de lo que el sistema dice que hay en ella (§8.1, Lote A8).
3. Ninguna de las dos: se manda como texto libre y el servidor busca por SKU, nombre, código de barras o lote (título `Resultados de
   «{código}»`); cada fila muestra posición, lote (si aplica), en mano y disponible.

### 8.1 Lo que hay en una posición (Lote A8)

Para qué: en racks altos los productos no se alcanzan a escanear o no tienen etiqueta; el operario escanea la **etiqueta de la
posición** (o la teclea con ⌨) y ve **en vivo** qué productos tiene según el sistema, sin depender de que la hoja impresa de la posición
(Lote 23/F15) esté al día.

Cómo funciona:
- La posición se reconoce primero entre las **posiciones sincronizadas** del almacén del aparato (no necesita señal para eso) y, si no
  está, se pregunta al servidor (`GET /api/v1/warehouses/{id}/bins`, código exacto, sin distinguir mayúsculas). Los saldos se piden **por
  la posición** (`binIds`), no por texto libre: una posición `A-01` ya no trae también lo de `A-01-01`.
- Título `Qué hay en {posición}` y debajo `{n} productos en esta posición` (o `1 producto en esta posición`).
- **Una fila por producto**: el **SKU en grande**, el nombre y, si lleva lote, `Lote A, B` (con más de tres: `Lote A, B, C y 2 más`). Los
  lotes solo se muestran. Si el producto está en varios lotes, la fila es una sola (lo de los lotes se suma).
- **Cantidades**: quien tiene `warehouse.count` ve debajo `En mano: {n} · Disponible: {n}` (suma de los lotes, con los separadores de la
  compañía). **Quien no lo tiene no ve ninguna cantidad**, igual que en el conteo a ciegas. La app lo sabe preguntando al servidor quién
  entró (`GET /api/v1/me`) al abrir Consultar; lo guarda en el aparato por usuario para decidir sin señal. Mientras no lo sepa (primera vez
  sin señal), no muestra cantidades.
- Con **más de 6 productos** aparece **Buscar producto o lote** (filtra por SKU, nombre o lote; la misma regla que la lista de "Contar por
  producto"). La lista se desplaza con la pantalla.
- Las filas **no se tocan** (Consultar no tenía ninguna acción sobre una fila; para ver un producto en todo el almacén, escanee su código).
- Sin señal: si esa misma posición ya se consultó antes en el aparato, se muestra esa lista con el aviso `Datos de las {hora} (hace {N}
  min, sin señal ahora)`.

Las demás pantallas que escanean una posición **no cambian**: en Conteo por posición, la lista "Lo que se espera aquí" ya muestra los
productos de la posición (y tocar uno llena el campo, §7); en Acomodar, Recibir directo y Despacho, escanear la posición es la acción misma
(completar la tarea o agregar la línea), no una consulta.

### Campos y validaciones

| Campo / caso | Mensaje exacto | Origen |
|---|---|---|
| No es un producto, ni una posición, ni el servidor encuentra nada con ese texto | `No hay un producto ni una posición con ese código.` (Lote A8; antes `No hay nada con ese código.`) | App + API, lista vacía |
| La posición existe pero no tiene nada | `No hay productos en esta posición.` (no es un error: sale bajo `Qué hay en {posición}`) | API, lista vacía |
| La posición solo existe dada de baja | `La posición {posición} está desactivada.` | App (posiciones sincronizadas) + API |
| Buscador de la lista sin coincidencias | `Ningún producto coincide con «{texto}».` | App |
| Posición con más de 1,000 renglones de saldo | `Se muestran los primeros 1,000 renglones de esta posición; el resto, en la web.` | App |
| Sin señal y sin una consulta anterior de ese mismo código (o de esa posición) | `Sin señal y sin una consulta anterior de esto.` | Local (caché vacía para esa clave) |
| Sin señal, pero hay una consulta anterior guardada | `Datos de las {hora} (hace {N} min, sin señal ahora)` (Lote A3: con la hora en la zona y el formato de la compañía; si no es de hoy, con la fecha), con los datos de esa consulta anterior | Local (`balance_cache`) |
| Otro error del servidor (403, 500…) | El mensaje del servidor tal cual | API |

La clave de caché es por almacén y por código exacto (mayúsculas, sin espacios extra): consultar el mismo producto
por dos códigos distintos (SKU una vez, código de barras otra) guarda dos entradas separadas. La lista de una posición se guarda aparte
de la búsqueda libre del mismo texto.

---

### Posición sugerida que se toca y listado de posiciones (2026-10-07)

- **Cantidades:** en todo campo de cantidad el valor que trae (por ejemplo el 1) sale **seleccionado** al entrar: lo que escriba lo reemplaza, sin tener que borrar.
- **Línea de la lista:** ahora dice `100 × 00050-7` (cantidad, «×», SKU) para no confundir la cantidad con el número del producto.
- **Despacho y Recibo directo — la sugerida se toca:** la tarjeta «Sugerida: X» es un botón. Si la cantidad cabe en esa posición, al tocarla su código se pone en el campo de la posición y queda lista la tecla **Aceptar** (escanear sigue agregando la línea al instante). Si no cabe, la tarjeta dice `No alcanza sola: faltan N. Marca más posiciones abajo.` y al tocarla se **marca** en el listado.
- **Listado de posiciones:** aparece solo cuando la cantidad no cabe en la sugerida; con «Ver otras posiciones» se abre también cuando sí cabe. Despacho lista las posiciones con existencia (con lote y vencimiento); Recibo directo, las posiciones que propone el sistema con su espacio libre. Las **sugeridas** (las que juntas completan la cantidad) salen primero y en otro azul. Tocar una la marca con lo que falte (hasta su existencia o espacio libre); el contador **Tomado X de Y** sube; nunca se puede marcar más del total. Si cambia la cantidad, las marcas se recortan solas. «Marcar las sugeridas» marca todas las sugeridas de una vez. **Usar estas posiciones** (Despacho) o **Recibir en estas posiciones** (Recibo) se enciende cuando lo tomado es igual al total y agrega una línea por posición.
- **Con lote** (Despacho): sin listado; la posición la manda el lote que vence primero. En Recibo directo, productos con serie y el modo «cantidad por posición» no muestran este listado.

### Daño (2026-10-08)

Tile **Daño** en Inicio (solo con el permiso `warehouse.damage`). **Necesita señal**: mueve inventario en el servidor, sin cola.
1. Elija **Se dañó en el almacén** (escanee la posición donde está) o **Llegó dañado en un recibo** (teclee o escanee el número del recibo, por ejemplo `REC-00012`).
2. Escanee el producto (o búsquelo en la lista), escriba la **cantidad dañada** (y el **lote** si el producto lleva lote), elija la **causa** (informativa) y toque **Mandar a cuarentena** o **Dar salida** (este último pregunta primero **¿A dónde va?** —Tirado, Devuelto al proveedor, Donado o Vendido como saldo— y luego pide confirmar: `¿Dar salida de una vez?` / `Salen del inventario {qty} de {sku}. No se puede deshacer.`).
3. Sale `DAN-00012: enviado a cuarentena.` o `DAN-00012: salida registrada.`.
- Avisos: `No encontré esa posición en este almacén.`, `No encontré ese recibo en este almacén.`, `No encontré ese producto.`, `Escribe una cantidad mayor que 0.`, `Escribe el lote.`, `Los productos con serie se reportan con un ajuste de inventario (motivo Daño) desde la web.`, `Reportar un daño necesita señal. Intente de nuevo con conexión.`; los del servidor (inventario insuficiente, sin posición de cuarentena…) salen tal cual (ver capítulo 06, §4b).
- Dar salida a lo que quedó en cuarentena (con su destino final: tirado, devuelto al proveedor, donado, vendido como saldo) o recuperarlo se hace en la web (Productos e inventario → pestaña Daños).
- Si lo dañado se descubre **al recibir**, no hace falta este tile: marque «Vinieron unidades dañadas» en la captura del recibo (arriba, «Unidades dañadas al recibir»).

### Cerrar sesión, bloquear y quitar una compañía (2026-10-07)

- **Cerrar sesión** (antes «Cambiar de usuario»): sale del usuario; el siguiente elige su nombre y teclea su PIN. Lo capturado y pendiente de enviar se conserva.
- **Bloquear** (candado pequeño junto al nombre en Inicio): la sesión sigue, pero la pantalla pide el PIN del mismo usuario. **También se pide el PIN cada vez que se abre la app**, aunque haya quedado una sesión guardada. PIN incorrecto: mensaje del servidor (`PIN incorrecto.`, 401; 5 fallos seguidos → `PIN bloqueado por 15 minutos.`, 423). En esa pantalla, «Cerrar sesión» sale por completo.
  **Sin señal (2026-10-11):** si el aparato no alcanza al servidor, el PIN se comprueba contra una huella guardada en el propio aparato la última vez que se entró con señal (el PIN no se guarda tal cual: solo una huella con sal, en el almacén cifrado del sistema). Mensajes: `PIN incorrecto (sin señal).` (quedan intentos), `Demasiados intentos sin señal. Conéctate para desbloquear.` (tras 5 fallos seguidos sin señal; con señal se vuelve a validar en el servidor) y `Sin señal. Conéctate una vez para poder desbloquear sin señal.` (el aparato nunca entró con señal con ese usuario). Si el PIN se cambia en el servidor, sin señal sigue valiendo el anterior hasta la siguiente entrada con señal.
- **Quitar una compañía de este teléfono**: en «¿En qué compañía vas a trabajar?», deslice la fila a la izquierda (o mantenga pulsada) → «Quitar». Pide confirmación (`¿Quitar {compañía} de este teléfono?`) y, si tiene capturas sin enviar, avisa cuántas se perderán. Borra su registro y su base local; las demás compañías siguen.
- **Compañía que el servidor ya no reconoce** (por ejemplo, se reinició la base de datos o se desactivó el aparato): al entrar a ella el servidor responde 401 `El aparato no está registrado o fue desactivado.` y la app la **quita sola, sin preguntar**. Sin ninguna compañía registrada, la app va a la pantalla de registro.

## 9. Sincronización

**Órdenes de compra sin permiso (2026-10-01).** La bajada de datos para Recibir incluye las órdenes de compra, que exigen
`purchasing.view` y el módulo Compras. Un usuario sin ese permiso (por ejemplo, el Operador de almacén desde que se le quitaron los
permisos de compras) recibe 403 en ese recurso: la app **lo salta** (no recibe contra órdenes de compra, sí contra avisos y recibo
ciego), borra las órdenes que tuviera guardadas y **sigue** con avisos y posiciones. Antes ese 403 abortaba toda la pasada y
Inicio mostraba "No se pudo sincronizar" siempre. Un error de red o del servidor (500) sí sigue marcando la pasada como fallida.

Qué hace: muestra lo que está en la cola de salida, separado en **pendientes** (se van a mandar solas en la próxima
pasada) y **con error** (el servidor las rechazó; hay que revisarlas), el resultado de la última pasada, y
"Sincronizar ahora" para forzar una pasada de inmediato.

Quién puede: cualquiera que entró con PIN; no depende de ningún permiso fino (solo muestra lo que ya está guardado
en este aparato).

Cómo se usa: cada fila "con error" muestra el tipo de operación y el mensaje que devolvió el servidor; se puede
"Reintentar" (vuelve a quedar pendiente, se manda en la próxima pasada) o "Descartar" (se borra sin mandar nunca).
Desde 2026-10-11 el tipo se muestra con su nombre en el idioma de la app (antes salía el nombre técnico de la cola, p. ej.
`manualIssue`), también en el botón `Reintentar: {tipo}`:

| Nombre técnico (cola) | Español | English |
|---|---|---|
| `receipt` | Recibo | Receipt |
| `pack` | Despacho (recolectar y empacar) | Dispatch (pick and pack) |
| `collect` (solo filas de versiones anteriores) | Despacho (solo recolectar) | Dispatch (pick only) |
| `countBatch` | Conteo (líneas capturadas) | Count (captured lines) |
| `countFinish` | Conteo (cierre) | Count (finish) |
| `transfer` | Transferencia | Transfer |
| `adjust` | Ajuste de inventario | Inventory adjustment |
| `damage` | Reporte de daño | Damage report |
| `manualIssue` | Despacho manual | Manual issue |

Un tipo que esta versión no conoce (una fila guardada por otra versión de la app) se muestra con su nombre técnico tal cual.
Las pendientes no tienen esas acciones: se mandan solas cuando haya señal (cada 60 segundos, o al tocar
"Sincronizar ahora").

**Última vez** (Lote A3): la hora de la última pasada, en la zona y con el formato de 12 o 24 horas de la compañía (con la fecha
si no fue hoy).

**Lector** (Lote A3): una línea dice cómo quedó el perfil del lector del Zebra (§1.1), según lo que contestó DataWedge:

| Indicador | Qué quiere decir | Qué hacer |
|---|---|---|
| `Lector: listo` (verde) | DataWedge confirmó que el perfil activo de la app es `TeikemAlmacen` | Nada |
| `Lector: sin perfil` (rojo) | DataWedge rechazó crear el perfil o la app está usando otro perfil (el detalle dice cuál, p. ej. `activo: Profile0`) | Tocar `Volver a configurar el lector`; si sigue, revisar el perfil en DataWedge (ver FAQ) |
| `Lector: sin confirmar` | Se pidió el perfil pero DataWedge no contestó (todavía) | Tocar `Volver a configurar el lector`, salir y volver; si sigue, avisar a soporte |
| `Lector: no es un Zebra (se usa el teclado)` | El aparato no tiene DataWedge | Nada: se escribe o se usa el teclado |

**Formatos** (Lote A3): en cada pasada con señal también se traen la región y los formatos de la compañía (§1.2).

**Qué pasa en cada pasada con señal (Lote 16).** En orden: (1) se manda la cola de salida; (2) si hubo señal, se manda el **heartbeat** (aviso de vida, capítulo 8A §2.2), que actualiza el
almacén por defecto, el tema y el **modo de recepción** del almacén del aparato; si el servidor responde que el aparato está desactivado, se borra la identidad del aparato (hay que registrarlo de nuevo); (2b, Lote A3) se traen la región y los formatos de la compañía; (3) se bajan productos, órdenes de compra, avisos de llegada y **las posiciones del almacén por defecto** del aparato. Antes del Lote 16 el heartbeat no lo llamaba nadie.
Las posiciones sirven para validar sin señal la posición destino del recibo directo: la primera vez baja la lista completa (en Advance Depot, unas 3.886 posiciones, en 8 páginas) y después solo los cambios;
las posiciones dadas de baja se conservan marcadas como inactivas (así la app distingue "no existe" de "está desactivada"). Si el almacén por defecto del aparato cambia, el nuevo baja completo la primera vez.

**Despacho manual (2026-10-11).** Al final de cada pasada con señal se bajan también los **motivos del despacho manual** (§6.y), como mucho cada
30 minutos y solo si el usuario tiene `warehouse.issue` (desde 2026-10-11 (b) con la marca del motivo por default; una copia vieja sin ella se baja
otra vez en la siguiente pasada). Además, desde esta versión una operación de la cola queda **con error** cuando el servidor
la rechaza con 400, 403, 404, 409 o 422, aunque traiga un código propio: antes un `Inventario insuficiente…` (409 `insufficient_stock`) o un módulo
apagado (403 `module_disabled`) dejaban la operación **pendiente para siempre** (se reintentaba cada minuto) y su efecto en el saldo del aparato sin
deshacer; esto valía también para Transferir, Ajustar y Empacar. Un 500 o la falta de señal la siguen dejando pendiente.

**Correcciones tras el despacho manual (2026-10-11).**
- **409 `La operación con esta clave todavía se está procesando.`** (idempotencia, capítulo 8A §1) **no** es un rechazo: significa que el servidor
  sigue procesando ese mismo envío con la misma clave (p. ej. el intento anterior se cortó sin respuesta). La operación **queda pendiente**, con ese
  texto como último error, se cuenta el intento, su efecto en el saldo del aparato **no** se deshace y la cola sigue con las demás; en la siguiente
  pasada se manda otra vez con la **misma** clave y recibe la respuesta guardada (o se ejecuta si el servidor la dio por abandonada a los 10 minutos),
  sin duplicarse. Antes de esta versión quedaba "con error" y el saldo se deshacía. Los demás 409 de la idempotencia
  (`La clave de idempotencia ya se usó con otro contenido.`, `La operación con esta clave ya no puede repetirse con los permisos actuales.`) siguen
  siendo rechazos.
- **403 sin mensaje** (lo que responde el API cuando al rol le falta el permiso de la ruta): en toda la app se lee
  `No tienes permiso para esta acción. Pide a tu administrador que te lo asigne.` (en inglés `You do not have permission for this action. Ask your
  administrator to grant it.`), también como mensaje de la fila "con error" en Sincronización. Antes se leía `Ocurrió un error. Intente de nuevo.`.
  Un 403 que trae su propio mensaje (p. ej. un módulo apagado, `module_disabled`) sigue mostrando el mensaje del servidor tal cual.

### 9.1 Línea ya corregida por el supervisor: aviso de lote parcial (Lote A7) y rechazo (Lote A6)

Qué pasa: al terminar un conteo, la app encola **el lote capturado** (`countBatch`, `PUT /api/v1/cycle-counts/{id}/lines/batch`) y
**el cierre** (`countFinish`). Si mientras tanto un supervisor **corrigió** en la web una línea que el operario vuelve a mandar con otro
número, desde el segundo bloque de decisiones del dueño (2026-10-03) el servidor **guarda las líneas libres y omite las corregidas**
(capítulo [06](06-inventario-y-almacen.md), protección de la corrección): responde 200 con `skippedLines`. El envío queda **enviado** (no
es un error) y el cierre del conteo sigue su camino. Solo si **todas** las líneas del lote están corregidas el servidor responde **409**
`La línea ya fue corregida por el supervisor; no se puede volver a capturar. Renglón(es) del lote: n (SKU). No se guardó nada.`; entonces
la fila pasa a "Con error" y **no se reintenta sola** (normalmente el cierre del mismo conteo también queda con error justo debajo: 422
`Faltan {n} línea(s) por contar.` si el conteo seguía Pendiente, o `El conteo ya se terminó; puede corregir la captura o reconciliarlo.` si
ya estaba Contado).

Quién lo ve: cualquiera que entró con PIN en ese aparato (Sincronización no depende de permisos). "Actualizar el conteo" consulta
`GET /api/v1/cycle-counts/{id}` con el permiso de quien está dentro (`warehouse.count.capture` o `warehouse.count`, módulo
**WMS_LOTSERIAL**).

**Aviso de lote parcial (el caso común).** Se guarda en el aparato (no se pierde si se cierra la app) y se muestra en Sincronización,
encima de la lista de pendientes, hasta que se toque **Descartar este aviso**:

| Parte | Texto exacto (es) |
|---|---|
| Título | `Se guardaron las demás líneas de tu conteo.` |
| Introducción | `Estas no se guardaron porque el supervisor ya las corrigió:` |
| Una por línea | `• {SKU} · {posición} (mandaste {x} → el supervisor dejó {y})`; con lote: `• {SKU} · lote {L} · {posición} (…)`; sin valor vigente: `(mandaste {x}; el supervisor ya la corrigió)` |
| Aclaración | `No tienes que hacer nada con ellas. Si falta contar algo, crea un conteo nuevo o pide al supervisor que lo revise.` |

Botones: **Actualizar el conteo** (el mismo de abajo) y **Descartar este aviso**. Muestra la cantidad que dejó el supervisor aunque el conteo
sea a ciegas; **nunca** la cantidad esperada. La app **no reabre un conteo ya enviado**: si falta contar algo, se crea un conteo nuevo
(escanear la posición otra vez).

**Rechazo (409 residual: todas las líneas del lote corregidas).** Qué muestra la tarjeta (en lugar de la fila corta de siempre):

| Parte | Texto exacto (es) |
|---|---|
| Aviso rojo grande | `El supervisor ya corrigió todas las líneas de este envío.` |
| Debajo | `No se guardó ninguna línea de este envío porque todas ya las corrigió el supervisor.` |
| Renglones (si el mensaje del servidor trae la lista en el formato esperado) | `Líneas que ya corrigió el supervisor:` y una por renglón: `• Renglón {n}: {SKU} (mandaste {cantidad})` (la cantidad es la que este aparato mandó en ese renglón) |
| Si la lista no se puede leer con seguridad (por ejemplo un SKU con paréntesis) | `Lo que dijo el servidor:` y el mensaje tal cual |
| Qué hacer | `Si falta contar algo, crea un conteo nuevo (escanea la posición otra vez) o pide al supervisor que lo revise.` |
| Aclaración | `Esta app no reabre un conteo ya enviado. Toca «Actualizar el conteo» para ver cómo quedó.` |
| Si el cierre del mismo conteo también tiene error | `El cierre de este mismo conteo también quedó con error: el conteo no se terminó desde este aparato.` |
| Si no se reconoce de qué conteo es | `No se pudo saber de qué conteo es este envío; pide al supervisor que lo revise.` (sin botón de actualizar) |

Botones: **Actualizar el conteo** (nunca se ejecuta solo), **Reintentar: countBatch** (vuelve a mandar el mismo lote; falla igual
mientras la corrección siga ahí) y **Descartar este envío** (borra la fila del aparato sin mandarla; la fila del cierre se descarta
aparte con su propio "Descartar").

Resultado de **Actualizar el conteo**:

| Caso | Texto exacto (es) |
|---|---|
| Sigue abierto (Pendiente) | `El conteo {número} sigue abierto (Pendiente).` + `{total} líneas: {c} corregidas por el supervisor, {s} sin contar.` + la lista de líneas |
| Ya terminado (Contado) | `El conteo {número} ya se terminó de contar (Contado): pide al supervisor que lo revise.` + resumen y líneas |
| Reconciliado | `El conteo {número} ya fue reconciliado: no admite más capturas. Puedes descartar este envío.` |
| Ya no existe (404 o eliminado) | `El conteo ya no existe (se eliminó). Puedes descartar este envío.` |
| Sin señal | `Sin señal: no se pudo actualizar el conteo. Inténtalo de nuevo cuando haya conexión.` |
| Otro error del servidor (403, 5xx…) | El mensaje del servidor tal cual |

Cada línea dice `{SKU} · {posición}` (y el lote si lo lleva) y su estado: `Contado: {n}`, `Sin contar`, o `Corregida por el
supervisor ({nombre}) · Contado: {n}`. **Nunca muestra la cantidad esperada** (lo que el sistema tenía), aunque quien está dentro tenga
`warehouse.count`: solo lo contado vigente y quién lo corrigió. Con más de 30 líneas se ven las primeras 30 y `… y {n} líneas más
(míralas en la web).`

### Casos frecuentes

Una operación queda "con error" cuando el servidor la rechazó por una razón que reintentarla igual no arregla
(dato inválido, un documento que ya no existe, un permiso que cambió) — nunca por falta de señal, eso la deja
"pendiente" en cambio. Antes de reintentar, conviene revisar el mensaje: si el problema sigue (por ejemplo, "esta
posición ya no tiene ese producto"), reintentar va a fallar otra vez con el mismo error.

---

## 10. Permisos usados por la app (resumen)

| Permiso | Qué habilita en la app |
|---|---|
| `inventory.view` | Entrar con PIN (capítulo 8A §3.3), Recibir (incluida la pista "Sugerida" del recibo directo y la descarga de posiciones), Acomodar (listar/completar tareas), Conteo (ver, no reconciliar; zonas de "Otra posición"), Consultar (incluida la lista de lo que hay en una posición, sin cantidades) |
| `purchasing.receive` + módulo **PURCHASING** | Recibir contra una orden de compra (sin esto, solo recibo ciego funciona) |
| `warehouse.pick` | Recolectar y empacar en Despacho (empacar exige además `orders.create` en el servidor) |
| `warehouse.issue` | **Completar despacho** en Despacho = despacho manual `DMA-#####` (salida sin entrega con motivo) y bajar sus motivos (2026-10-11) |
| `locations.read` | Buscar los consignatarios de un cliente al empacar un despacho |
| `clients.read` | Elegir el cliente al empacar un despacho de inventario propio (2026-10-05) |
| `warehouse.count.capture` (implícito en `warehouse.count`) | Abrir, capturar y terminar un conteo, por posición o por producto (a ciegas si falta `warehouse.count`), y crear una posición provisional en "Otra posición" |
| `warehouse.count` | Ver las cantidades esperadas de un conteo (no a ciegas) y **cancelarlo**; en Consultar, ver `En mano` y `Disponible` en la lista de una posición (Lote A8) |

Todas estas rutas viven bajo el módulo **WMS_LOTSERIAL** (capítulo 8A §7); sin el módulo encendido para la
compañía, el aparato no puede ni listar sus usuarios para entrar.

---

## Marca

Desde el lote F8a la app lleva la marca Teikem: icono (con versión monocroma para los temas de Android 13+), pantalla de arranque azul `#0B2C66` y el logotipo con el lema en el idioma activo arriba de Registrar y Entrar ([icono](frontend/img/f8a-app-icono.png), [arranque](frontend/img/f8a-app-splash.png), [Registrar](frontend/img/f8a-app-registrar.png)); los archivos se regeneran con `npm run brand:icons` desde `Logos/`.

---

## 11. Preguntas frecuentes

Ver la sección **Lote 8A** de [`faq.md`](faq.md) para el backend (aparatos, PIN, idempotencia, sincronización) y
los casos propios de la app agregados en este lote (qué pasa si se pierde la señal a mitad de un recibo, por qué
Despacho solo funciona con clientes 3PL, qué significa "con error" en Sincronización), y la sección **Lote A3** (lector del
Zebra, teclado, formatos de la compañía en la app), la sección **Lote A4** (contar por producto) y la sección **Lote A5** (al menos
una cantidad al contar por producto; en Despacho, la cantidad antes de la posición), la sección **Lote A6** (captura de conteo rechazada
porque el supervisor ya corrigió una línea) y la sección **Lote A8** (lo que hay en una posición en Consultar).

### Contar una posición que el sistema cree vacía (2026-10-09)

Al escanear una posición sin existencia en el sistema, la app **ya no rechaza** con *«Los filtros no seleccionan inventario en mano para contar; amplíe los filtros o agregue líneas a mano.»*: abre el conteo vacío de esa posición y usted escanea o elige de la lista lo que encuentre (sección «Lo que se espera aquí» dice que el sistema no espera nada). Se termina con **Terminar esta posición** como siempre; al reconciliar en la web, lo encontrado entra como ajuste de entrada en esa posición. (API: `POST /api/v1/cycle-counts` con `binIds` de una sola posición y `allowEmpty = true`.)

## Señal débil: la pantalla muestra primero lo que el aparato ya tiene (2026-10-10)

**Qué cambió.** Antes, varias pantallas esperaban la respuesta del servidor para mostrar algo, y con señal floja se quedaban colgadas. Ahora el aparato
guarda también los **saldos por posición del almacén activo** y la pantalla **muestra de inmediato lo que ya sabe**; en paralelo consulta al servidor y,
cuando llega, **actualiza lo que se ve**. La señal floja solo retrasa la actualización, no el resultado.

**El indicador.** Mientras el aparato se pone al día se ve una rueda con **«Actualizando…»**; al terminar dice **«✓ Al día»**; si el servidor no alcanzó
(sin conexión o señal débil) dice **«Sin conexión o con señal débil: se muestran los datos del aparato.»** y debajo la hora de esos datos
(**«Datos del aparato de las {hora} (hace {n} min)»**). En **Inicio** el mismo indicador aparece mientras corre la sincronización general.

**Dónde aplica hoy.**
- **Consultar:** producto, posición y búsqueda libre salen al instante de lo local y se actualizan solos.
- **Transferir, Ajustar y Daño (D2b): se guardan en el aparato y se mandan solos.** Al confirmar, la operación entra en la **cola de salida** (como Recibir
  o Despacho): el saldo que ve el aparato **ya refleja el movimiento** y la pantalla no espera al servidor. El aparato intenta mandarla de inmediato (espera
  hasta 3 segundos); si hay señal, queda enviada y lo dice; si no, queda **«Guardado en el aparato. Se envía solo en cuanto haya señal.»** y sube sola con
  la sincronización de cada minuto (con su `Idempotency-Key`, así que un reintento nunca duplica el movimiento). Si el servidor la **rechaza** (por ejemplo,
  alguien más ya movió esa existencia, o la posición cambió de zona), el aparato **deshace el efecto** en sus saldos, avisa **«El servidor no aceptó la
  operación»** con el motivo y la deja en **Sincronización** como «requiere revisión» (reintentar o descartar); no detiene el resto de la cola. En **Daño** no se
  proyecta el efecto en los saldos del aparato (el servidor decide la posición de cuarentena y las reservas): el saldo se corrige en la siguiente sincronización.
  La lista de lo que hay en la posición de origen sale de lo local y se pone al día en segundo plano.
- **Conteo, Daño, Despacho:** la posición escaneada se reconoce de lo que el aparato ya tiene (sin esperar a la red); si no está ahí (por ejemplo, se
  creó después de la última sincronización), se le pregunta al servidor. **Abrir un conteo por posición ya funciona sin señal** (sección 7.7); el conteo por producto y el «conteo abierto» todavía necesitan señal para abrirse. **Daño que llegó dañado en un recibo** necesita señal solo para buscar el recibo por su número.

**Cuándo se bajan los saldos.** En la sincronización de cada minuto, junto con productos y posiciones: la primera vez baja todo lo que tiene existencia en
el almacén activo; después solo lo que cambió (`GET /api/v1/sync/balances`). Si el aparato nunca ha bajado saldos de ese almacén, las pantallas se
comportan como antes (esperan al servidor). Al actualizar la app, la base local migra sola a la versión 10; no se pierde nada.

**Qué hacer si un dato se ve viejo.** El saldo del aparato puede estar unos minutos atrasado. Toque **Sincronizar ahora** en Inicio, o espere a que el
indicador diga «Al día». El servidor siempre manda: si lo que se ve ya no coincide, el servidor lo corrige al llegar.

## Transferir (2026-10-10)

**Qué hace.** Mueve inventario de una posición a otra **del mismo almacén** desde el aparato. Pasos: posición de origen → producto → lote (si el producto lo trae) → cantidad → posición de destino → *Transferir*.

**Quién puede.** Permiso `warehouse.transfer` (módulo de inventario). Lo trae el rol *Operador de almacén* y quien ya tiene `inventory.adjust` (lo implica). Sin el permiso no aparece el botón.

**Cómo se usa.**
- **Ya no hay botón «Transferir» en el menú principal (desde 2026-10-11): se transfiere con «Mover» en Consultar** (hacía exactamente lo mismo, con los mismos pasos y el mismo permiso).
- **Consultar → «Mover».** Al consultar una posición, cada producto con algo disponible trae *Mover*; al consultar un producto, cada fila con posición y disponible trae *Mover*. Abre Transferir con la posición de origen y el producto ya puestos.
- Necesita señal (mueve inventario en el servidor, sin cola; como Daño). Con la calculadora de cantidad también cuenta por cajas si el producto tiene empaque de **almacenaje** (Lote 274).

**Reglas y mensajes.**

| Caso | Mensaje (HTTP) |
|---|---|
| Cantidad mayor que lo movible | `Solo se pueden mover {qty} (lo reservado no se mueve).` (pantalla); el servidor: 409 `insufficient_stock` |
| Origen = destino | `El destino es la misma posición de origen.` (pantalla) / `La posición de origen y la de destino son la misma.` (400) |
| Otro almacén | `Desde el aparato solo se transfiere dentro del mismo almacén.` (400) |
| Posición de cuarentena, en renta o de cross-dock | `La posición {bin} es de cuarentena, en renta o de cross-dock: no se transfiere desde aquí (use Daño, Rentas o Cross-dock).` (422) |
| Posición inexistente / inactiva | `No hay una posición con ese código en este almacén.` / `La posición {bin} está inactiva.` |
| Producto con número de serie | `{sku} lleva número de serie: por ahora se transfiere desde la web.` |
| Sin señal | `Transferir necesita señal: mueve el inventario en el servidor. Inténtalo con señal.` |

API: `POST /api/v1/inventory/transfers/in-warehouse` (`warehouse.transfer`); la transferencia de la web (`POST /inventory/transfers`, `inventory.adjust`) no cambia. El Kárdex la registra como TRANSFER.

**Menú principal.** Orden de los botones (2026-10-11): Consultar, **Ajustar** (solo con `warehouse.adjust`), Recibir, Acomodar, Despacho, Conteo y Daño (solo con `warehouse.damage`).

## Ajustar cantidad (2026-10-10)

**Qué hace.** Cambia **solo la cantidad** de una posición: sube o baja la existencia de ese producto ahí. **No mueve nada de una posición a otra**: para eso está Transferir. En el Kárdex queda como ADJUSTMENT, con el motivo, la nota y el nombre de quien lo hizo.

**Quién puede.** Permiso `warehouse.adjust` (inventario). **Ninguna plantilla de rol lo trae**: el administrador lo da a un rol propio (Sistema → Roles) y lo asigna a quien deba ajustar. El Administrador de la compañía lo tiene por "todos". Sin el permiso no aparece el botón.

**Cómo se usa.** Hay dos entradas:
- **Menú principal → Ajustar** (2026-10-11): se escanea la **posición** (*Escanea la posición donde está*) y luego el **producto** (*Escanea el producto*). Sirve sobre todo cuando el producto **se ve en una posición y el sistema dice que ahí hay 0 (o nunca estuvo)**: Consultar no lo lista y, antes, no había forma de ajustarlo desde el aparato. Aquí se **sube** con el motivo *Encontrado*. Al terminar, la pantalla **se queda en Ajustar** con el aviso *Listo: Subir 4 de TOR-1 en A-01-01.* y pide la siguiente posición; **Empezar de nuevo** vuelve al primer paso y **Volver** sale a Inicio.
- **Consultar → «Ajustar»**: al consultar una posición, cada producto trae *Ajustar*; al consultar un producto, cada fila con posición lo trae. Se abre la pantalla con la posición y el producto ya puestos, y al terminar vuelve a Consultar.

Desde ahí, igual en las dos entradas:
1. (si el producto tiene varios lotes) elegir el lote;
2. **Subir** (hay más) o **Bajar** (hay menos);
3. cantidad (con la calculadora; también por cajas si el producto tiene empaque de **almacenaje**, Lote 274);
4. **motivo**: al subir, *Encontrado* u *Otro*; al bajar, *Daño*, *Pérdida*, *Vencido* u *Otro* (los motivos de recibo, conteo, saldo inicial, etc. los pone solo el sistema);
5. **nota obligatoria** (hasta 300 caracteres);
6. *Ajustar* y confirmar. Si tiene permiso de ver cantidades del sistema (`warehouse.count`), la confirmación dice «de X pasa a Y».

**Casos del menú «Ajustar» (2026-10-11):**

| Caso | Qué dice la app |
|---|---|
| La posición no existe o no es del almacén | `No hay una posición con ese código.` |
| La posición está dada de baja | `La posición {bin} está inactiva.` |
| El producto no existe | `No hay un producto con ese código.` |
| Producto con número de serie | `{sku} lleva número de serie: por ahora se ajusta desde la web.` |
| Producto **con lote** que no tiene saldo en esa posición | Ofrece los **lotes que ya tiene registrados** en el almacén (si es uno solo, lo usa); se ajusta por ese lote |
| Producto con lote que **todavía no tiene ningún lote** | `{sku} lleva lote y todavía no tiene lotes registrados: se ajusta desde la web.` |
| **Bajar** más de lo que hay (con 0 en la posición, cualquier cantidad) | `Solo se puede bajar hasta {n} (lo reservado no sale).` |
| Posición de cuarentena, en renta o de cross-dock | `{bin} es una posición de cuarentena, en renta o de cross-dock: no se ajusta desde aquí (usa Daño, Rentas o Cross-dock).` Si la posición está vacía la app no puede saberlo al escanearla y el **servidor** la rechaza al mandar el ajuste (422), que queda «requiere revisión» en Sincronización. |

Necesita señal (cambia el inventario en el servidor, sin cola).

**Reglas y mensajes.**

| Caso | Mensaje (HTTP) |
|---|---|
| Bajar más de lo disponible | `Solo se puede bajar hasta {qty} (lo reservado no sale).` (pantalla); servidor: 409 `insufficient_stock` |
| Sin nota | `Escriba una nota que explique el ajuste.` (400) |
| Cantidad 0 o vacía | `Escribe una cantidad mayor que 0.` (pantalla) |
| Motivo reservado al sistema | 400 (no se ofrece en la pantalla) |
| Posición de cuarentena, en renta o de cross-dock | `La posición {bin} es de cuarentena, en renta o de cross-dock: no se ajusta desde aquí (use Daño, Rentas o Cross-dock).` (422) |
| Producto con número de serie | `{sku} lleva número de serie: por ahora se ajusta desde la web.` |
| Sin señal | `Ajustar necesita señal: cambia el inventario en el servidor. Inténtalo con señal.` |

API: `POST /api/v1/inventory/adjustments/quantity` (`warehouse.adjust`); el ajuste de la web (`POST /inventory/adjustments`, `inventory.adjust`) no cambia.

### 7.6 Al terminar un conteo la app se queda en Conteo (2026-10-10)

Antes, **Terminar esta posición** y **Terminar conteo** mandaban a Inicio y había que entrar otra vez a Conteo para la siguiente posición. Ahora, al terminar:
- La pantalla **se queda en Conteo**, en su pantalla de partida («¿Cómo vas a contar?»), con la **misma forma de contar** que se estaba usando (la app la recuerda) y el **cursor en el campo de escaneo** (la posición, en «Por posición»; el producto, en «Por producto»). Arriba dice `Conteo enviado. Puedes contar otra cosa; «Volver» te lleva a Inicio.`
- Para salir a Inicio se toca **Volver** (al pie de esa pantalla), como siempre.
- El cierre sigue yendo a la cola de salida y funciona sin señal; si el servidor lo rechaza, el aviso `El servidor no aceptó terminar el conteo: …` aparece igual.
- El conteo recién terminado **no bloquea** el siguiente: ya no cuenta como «abierto» (sección 7.5).
- **Guardar y seguir después** no cambia: guarda, avisa y vuelve a Inicio (el conteo queda abierto y bloquea lo demás hasta retomarlo).

Con el ajuste de compañía **«Cerrar solo los conteos que cuadran»** encendido ([06 §6.9](06-inventario-y-almacen.md#69-cierre-automático-al-terminar-si-el-conteo-cuadra-2026-10-10)), cada posición que cuadra queda en Concordancia en cuanto se envía, y solo las que tienen diferencia esperan en «Por revisar».


## 12. Despachar una orden de venta (Lote 65)

Ruta `/sales-dispatch`; botón **Órdenes de venta** de Inicio (solo si el aparato tiene órdenes por despachar; ver [18 §14](18-ordenes-de-venta.md#14-en-el-aparato-despachar-una-orden-de-venta-lote-65)).

- **Datos locales:** esquema 14 (`sales_order`, `sales_order_line`, `sales_order_reservation`). La sincronización baja `GET /sync/sales-orders` **completo** (todas las abiertas del almacén) y reemplaza la copia; sin módulo o sin `sales.view` (403) se salta y se borra lo de antes. Los despachos pendientes en la cola se vuelven a reflejar sobre la copia que llega.
- **Cola de salida:** tipo `salesDispatch`, `POST /api/v1/sales-orders/{publicId}/dispatch` con `{ lines: [{ lineId, quantity, binId, lotId? }], delivery? }`. De otra posición no se manda el lote. Con entrega: `{ serviceType: "STANDARD", packages: [{ packageType: "BOX", pieces }], confirmNow: true }` (los mismos valores estándar del empaque de Despacho). Efecto local guardado con la fila (existencia de la posición; FEFO dentro de la posición si no es con lote) para deshacerlo si el servidor rechaza.
- **Mensajes de la pantalla:** `Esa orden no está por despachar en este almacén. Si es nueva, toca Sincronizar ahora.` · `Escribe una cantidad mayor que 0.` · `No puedes sacar más de lo reservado ({qty}).` · `Esa posición no existe en este almacén.` · `Despacho enviado: EMP-#####.` · `Despacho guardado: se envía cuando haya señal.` Los rechazos del servidor se muestran con su texto exacto (ver [18 §10](18-ordenes-de-venta.md#10-despachar-contra-la-orden-lote-61)).
- **Uno a la vez:** el despacho en pantalla no sobrevive a cerrar la app (nada salió todavía; se vuelve a empezar). Lo ya enviado a la cola sí queda guardado.

### 12.1 Kits en el despacho del aparato (Lote 71)

Una línea de **kit** se pide en kits, pero lo reservado es de sus **componentes**. En el aparato cada reserva de un componente es una **tarea** («Ve a A-01», con la nota «Pieza del kit KIT-1 (2 por kit)»): se recoge la
pieza, se lee la posición y queda ✓, igual que un producto normal.

- **Al terminar** el aparato cuenta los **kits completos** que alcanzan con lo recogido: el menor cociente (recogido ÷ piezas por kit) entre los componentes, hacia abajo; el resumen dice `Kit KIT-1: N completos`.
  Al servidor se manda **una línea por kit** — `{ "lineId": …, "quantity": N }` (kits), **sin posición ni lote**; él saca los componentes de lo que tienen reservado.
- Si lo recogido **no completa ningún kit** de una línea (por ejemplo, falta una pieza), no se manda y avisa: `Con lo recogido no se completa ningún kit {KIT}. Recoge las piezas que faltan o quítalas.`
  Las piezas recogidas de más (que no completan otro kit) se quedan reservadas.
- **Sin señal:** igual que el resto: queda en la cola; la existencia local baja de cada componente por lo que sale de sus reservas y la orden descuenta los kits despachados; si el servidor lo rechaza, todo vuelve.
- Datos locales (esquema 15): `sales_order_line.is_kit`, `sales_order_component` (piezas por kit) y, por reserva, el componente (`product_public_id`, `sku`, `product_name`).
- Varias reservas de un mismo producto en la misma posición y lote son **una sola tarea** (suman).

## 13. Recibir una devolución de venta (Lote 83)

Ruta `/sales-return`; botón **Devoluciones** de Inicio (solo si el aparato tiene devoluciones autorizadas por recibir **y** el usuario tiene `warehouse.receive`; ver [20 §5](20-devoluciones-de-venta.md#5-en-el-aparato-recibir-una-devolucion-lote-83)).

- **Datos locales:** esquema 16 (`sales_return`, `sales_return_line`). La sincronización baja `GET /sync/sales-returns` **completo** (las autorizadas, o recibidas en parte con algo pendiente, del almacén) y reemplaza la copia; sin módulo o sin `warehouse.receive` (403) se salta y se borra lo de antes. Las recepciones pendientes en la cola se vuelven a reflejar sobre la copia que llega.
- **La pantalla:** la lista de devoluciones (número, cliente, orden, cuánto falta) o el escaneo del número `DV-…` (también sirven los dígitos finales). Al abrir una, **cada línea con pendiente** trae: **Llegó bueno** (por omisión, todo lo pendiente), **Llegó dañado**, el **Lote** (solo si el producto lo lleva) y, si hay dañado, **Qué le pasó** (obligatorio) y **Desechar lo dañado** (no va a cuarentena). **Cerrar lo pendiente** da por no devuelto lo que no llegó. **Recibir** envía.
- **Cola de salida:** tipo `salesReturnReceive`, `POST /api/v1/sales-returns/{publicId}/receive` con `{ lines: [{ lineId, goodQty, damagedQty, damageNote?, damageDiscard?, lot?: { number } }], closeRest? }`. Efecto local inmediato: baja lo pendiente de la copia y, sin nada pendiente, la devolución sale de la lista. **La existencia de las posiciones no se proyecta**: el servidor decide dónde entra (zona de recepción con tareas de acomodo, o directo, según el modo del almacén) y llega con la siguiente sincronización.
- **Mensajes de la pantalla:** `Esa devolución no está por recibir en este almacén. Si es nueva, toca Sincronizar ahora.` · `Anota lo que llegó en al menos una línea.` · `{SKU}: escribe una cantidad válida (hasta 3 decimales).` · `{SKU}: no puedes recibir más de lo pendiente ({n}).` · `{SKU}: describe qué le pasó a lo dañado.` · `{SKU}: escribe el lote.` · `Devolución recibida.` · `Recepción guardada: se envía cuando haya señal.` Los rechazos del servidor se muestran con su texto exacto (ver [20 §3](20-devoluciones-de-venta.md#3-validaciones-y-mensajes)) y la fila no queda en Sincronización.
- **Un solo envío por pantalla:** no hay borrador (la recepción se captura y se manda de una vez), así que no bloquea los demás botones de Inicio.



## Recibo en la app: documento obligatorio, lista de pendientes y búsqueda parcial (Lote 161, 2026-10-21)

**Si la compañía exige documento** (Ajustes de la compañía → Operación → «El recibo exige documento»), la pantalla Recibo ya no ofrece el **recibo a ciegas** y solo ofrece lo que se permite: aviso de llegada, orden de compra, o ambos. El ajuste llega al aparato con el registro y con cada latido (sin señal se usa el último que llegó). Si se escanea un documento de otro tipo del exigido: «La compañía exige recibir contra un aviso de llegada, no contra una orden de compra.» / «…contra una orden de compra, no contra un aviso de llegada.» El servidor sigue validando igual (409 al sincronizar).

**Lista de pendientes.** Bajo el campo de escanear sale «Avisos y órdenes pendientes» (pestañas Avisos de llegada / Órdenes de compra según lo permitido) con un buscador **parcial** (pedazo de la referencia, número, cliente, proveedor o fecha). Se toca una fila para empezar el recibo contra ese documento; «Ver más» trae otros 30. Funciona sin señal con lo último sincronizado (si falta alguno: «Sincroniza si falta alguno.»).

**Buscar producto o posición.**
- La lista «Buscar en la lista» ya **no tiene tope de 50**: sigue cargando al deslizar y dice cuántas coincidencias hay.
- Al **escribir a mano** (⌨) en un campo de producto o posición salen hasta 5 sugerencias parciales (SKU, nombre o código de barras; código, zona, pasillo, rack o nivel); tocar una equivale a escanearla y «Ver todas» abre la lista ya filtrada. No hace falta escribir el código completo.
- En Consultar, las existencias traen todas las coincidencias (páginas de 200).

## Mis tareas (Lote 172, 2026-10-21)

Tarjeta **«Mis tareas»** al comienzo de Inicio (con la cuenta entre paréntesis, p. ej. «Mis tareas (3)», cuando hay documentos asignados). Reúne lo que el supervisor le **asignó a quien inició sesión** en el almacén activo:

- **Por recibir:** avisos de llegada de cliente asignados a usted (`LLE-00012 · referencia`, cliente y fecha de llegada). Tocar uno abre **Recibir** con ese aviso ya elegido (como si lo hubiera escaneado).
- **Por despachar:** avisos de salida asignados a usted que ya tienen algo reservado (los demás no bajan al aparato). Tocar uno abre **Despacho de avisos de salida** con ese aviso.
- **Por acomodar:** tareas de acomodo asignadas a usted; tocar abre **Acomodar** (que ya muestra primero lo suyo). Se piden en línea y quedan guardadas: sin señal se ve la lista de la última vez.
- **Lo que nadie tiene asignado:** botón «Ver lo que nadie tiene asignado (N)». Cualquiera con permiso puede **Tomar** uno (avisos de llegada: `warehouse.receive`; de salida: `warehouse.pick`); queda asignado a usted en el acto. Tomar necesita señal; si el aviso ya lo tomó otra persona sale `Ese documento ya está asignado a otra persona; pídale a un supervisor que lo reasigne.`

**Qué no hace:** la asignación **ordena** el trabajo, no lo bloquea. Recibir y Despacho siguen mostrando todos los documentos, y otro usuario con permiso puede atender uno asignado a usted. Con un recibo, despacho o conteo abierto, «Mis tareas» avisa cuál hay que terminar antes de abrir otro documento (igual que Inicio). Los datos salen de la copia local del aparato: lo que le asignen después de la última sincronización aparece al sincronizar. El aviso al asignar (notificación a la persona) queda para un lote aparte.

Asignar se hace en la web: Recibo → Avisos de llegada / Avisos de salida, botón **Asignar** ([capítulo 06](06-inventario-y-almacen.md), «Asignar el aviso de llegada y el aviso de salida»).

## Recibir una parte (Lote 175, 2026-10-21)

**Para qué.** Cuando el camión llega por partes y el staging (la posición de recepción) se llena, el operador puede **recibir una parte**: lo capturado hasta ahora entra al staging y **ya se puede acomodar**, mientras el recibo sigue abierto para lo que falte. Son dos cosas separadas: recibir (entrar al staging) y acomodar (llevarlo a su posición).

**Cómo se usa (Recibir, con un aviso de llegada o una orden de compra, almacén «con acomodo»).**
1. Escanee el documento y capture las líneas de esa parte como siempre.
2. Pulse **«Recibir una parte»** (debajo de «Confirmar recibo»). Se encola igual que un recibo (sin señal espera y se envía solo) y la pantalla vuelve a Inicio.
3. En el servidor la parte se **suma** al recibo abierto de ese documento (lo crea si es la primera) y queda confirmada como una **tanda**: entra al inventario en el staging y se crean las tareas de acomodo, que aparecen en **Acomodar** de cualquier aparato.
4. Cuando llegue el resto, **otro aparato (u otro operador) puede recibir otra parte** del mismo documento, o cerrarlo con **«Confirmar recibo»**: ese envío ya no crea un recibo nuevo, **cierra el recibo abierto** sumando lo capturado y asentando lo que falte (faltante o sobrante) como siempre.

**Aviso de staging lleno.** Al capturar, si el staging de la zona de recepción tiene cupo configurado y lo capturado **no cabe** en su espacio libre (calculado en el aparato con los saldos sincronizados), la pantalla avisa: «Lo capturado (N) no cabe en el staging (libre: M). Reciba una parte y acomode antes de seguir.» Es solo un aviso: no bloquea.

**La lista de lo esperado (Lote 191).** Al recibir contra un aviso o una orden de compra, debajo del campo de escaneo aparece **«Lo que dice el documento»**: un renglón por producto con `Esperado · Recibido · Falta`. **Toque el producto** para capturarlo (igual que si lo escaneara) o escanéelo como siempre. Los ya completos se atenúan con ✓. Con orden de compra se muestra lo que falta por recibir. En un recibo ciego no hay lista. Sirve igual con acomodo y a posición.

**Lo ya recibido del documento (Lote 186).** Con un aviso que ya lleva partes recibidas, la pantalla de Recibir muestra arriba **«Ya recibido de este documento»** con una línea por producto (`SKU-1: 4 de 10`). El dato viene del servidor al sincronizar (las tandas confirmadas por cualquier aparato o por la web); sin señal se ve lo de la última sincronización. Con una orden de compra no se muestra (su avance ya va en «pendiente»).

**Qué no admite una parte.** No hay «Recibir una parte» sin documento (recibo ciego), en un almacén «directo a posición», (Lote 187) Una parte **sí puede traer series y daño**: los productos con serie piden **una serie por cada unidad** de la parte (si faltan, el servidor responde 400 `Capture una serie por cada unidad recibida antes de confirmar la parte.`) y el **daño declarado se reporta con esa parte** (reporte DAN, las unidades dañadas salen de la posición de recepción y no se acomodan). El cierre («Confirmar recibo») no repite ni las series ni el daño ya asentados.

**Reintentos.** Cada parte lleva una clave propia: si el envío se repite (se cortó la señal al responder), el servidor reconoce la parte y **no la suma dos veces**.

**Servidor.** `POST /api/v1/receipts/part` (permiso `warehouse.receive`; con orden de compra, también `purchasing.receive`). Cuerpo: `asnId` **o** `purchaseOrderPublicId`, `lines` (producto, cantidad, lote), `clientKey`, `comment`. Más en el capítulo 06 («Recibo con tandas»).

## Recolectar juntos: varios avisos de salida, una maestra (Lote 178, 2026-10-21)

**Para qué.** Cuando varios avisos de salida **del mismo cliente** salen juntos, se recogen en **una sola ruta** y quedan reunidos en una **recolección maestra** (con un solo envío al empacar, desde la web). Se ven todos los movimientos —de qué posición salió cada cosa y para cuál aviso— en la ficha de la maestra.

**Cómo se usa (Despachar aviso de salida, permiso `warehouse.pick`).**
1. En la lista de avisos pulse **«Recolectar juntos»** (aparece si hay 2 o más avisos por despachar).
2. Toque los avisos que salen juntos (☐ → ☑). Los de **otro cliente quedan atenuados** y avisan «Es de otro cliente»: una maestra es de un solo cliente. Pulse **«Recolectar juntos (N)»** (mínimo 2).
3. La ruta guiada mezcla las posiciones de todos los avisos elegidos (en el orden elegido); en cada paso lea la posición y confirme la cantidad, igual que en un aviso solo. Puede cambiar de posición u omitir una.
4. **Terminar → Despachar.** Hace falta haber recogido algo de **al menos dos** avisos (si no, el aparato lo indica). Se encola **un solo envío** (`POST /api/v1/pick-batches/groups`) que sirve sin señal; el saldo local y cada aviso se actualizan al instante. Si el servidor lo rechaza (por ejemplo, inventario insuficiente) se muestra su mensaje exacto, no queda nada en la cola y los saldos vuelven; el aviso se baja otra vez como está.
5. Con señal, el aparato avisa: «Recolección maestra EMP-##### enviada.»

**Órdenes de venta (Lote 186).** Al elegir, además de los avisos aparecen las **órdenes de venta** con algo reservado (etiquetadas «Orden de venta»); se mezclan con los avisos del mismo cliente en la misma ruta y viajan en la misma maestra. Las líneas de kit salen de lo reservado de sus componentes, igual que al despachar una orden sola.

**Qué no hace todavía.** Sumar documentos después no se puede (se decide al recolectar). El envío se crea al **empacar la maestra en la web**.


## Despachar: elegir el producto y quién ve qué (Lotes 192 y 193, 2026-10-21)

**Elegir el producto.** Al despachar contra una orden de venta o un aviso de salida (también en «Recolectar juntos»), debajo del producto actual aparece **«Productos por sacar»**: un renglón por producto con su posición y cantidad. **Toque uno** para sacarlo ahora (se marca con ▶); al confirmarlo sigue la ruta. Los omitidos se pueden retomar desde ahí.

**Qué documentos ve cada persona.** Lo controla el permiso `warehouse.pick.any` («Despachar cualquier documento en el aparato (no solo los asignados)»), que se da por rol. Con el permiso, el aparato muestra todo lo del almacén. Sin él, solo los avisos de salida asignados a la persona (y «Mis tareas» no ofrece lo sin asignar); las órdenes de venta no se asignan, así que no se ofrecen. La migración lo dio a todos los roles que ya tenían `warehouse.pick`.


## Órdenes de compra y de venta asignadas (Lote 195, 2026-10-21)

La orden de compra (a quien la va a **recibir**) y la orden de venta (a quien la va a **despachar**) también se asignan a una persona, igual que los avisos. En **Mis tareas** salen «Órdenes de compra por recibir» y «Órdenes de venta por despachar»: tocar una abre Recibir o Despacho con ese documento. Lo sin asignar sale aparte con **Tomar** (solo con el permiso `warehouse.pick.any`). Sin ese permiso, **Despacho → Órdenes de venta** muestra solo las asignadas a la persona (las órdenes de compra siguen visibles en Recibir, como los avisos de llegada: la asignación ordena la recepción, no la bloquea).

## Recibir y despachar varios documentos; tomar = asignarse (Lote 198, 2026-10-21)

**Recibir.** La lista «¿Contra qué recibo?» muestra primero lo **asignado a usted**, luego lo **sin asignar** y al final lo asignado a otra persona (atenuado y sin poder abrirse). El botón **«Seleccionar varios»** permite marcar varios avisos u órdenes y tocar **«Recibir N seleccionados»**: se reciben uno tras otro. Si son **dos o más del mismo dueño** (mismo cliente, o todo lo propio) se abre sola una carga y el servidor los reúne en una **recepción maestra**; si son de dueños distintos quedan recibos separados. Ya no existe «Recibir juntos (abrir carga)»: la carga es automática. Un documento de otro dueño que los de la tanda se rechaza con «Ese documento es de otro dueño que los de esta tanda…». Cancelar un recibo cancela el resto de la tanda.

**Despacho.** Inicio ya no tiene entradas sueltas de «Órdenes de venta» y «Avisos de salida»: **Despacho** abre una sola lista con avisos y órdenes, lo suyo primero. **«Seleccionar varios»** (antes «Recolectar juntos») arma una recolección maestra (mismo cliente, mínimo 2). Una orden de venta tocada sola abre su pantalla (kits, consignatario, entrega). «Despachar sin documento» lleva al despacho manual.

**Tomar = asignarse.** Empezar a recibir, despachar o acomodar algo **sin asignar** lo deja a su nombre (con señal; sin señal no estorba). En la bitácora del documento queda el porqué (`$reason`), p. ej. «Autoasignado al empezar a recibirlo desde la app móvil.». Si otra persona ya lo tenía, no se le quita (409, «Ese documento ya está asignado a otra persona…»).

**Mis tareas.** Al abrirla con señal vuelve a bajar los documentos del servidor, el título lleva la cuenta y el número de Inicio incluye los acomodos asignados. **Acomodar** muestra cada tarea como «Asignada a ti», «Sin asignar» o «Asignada a otra persona».

**Web.** El icono Asignar/Tomar de un aviso de llegada también aparece cuando ya tiene un recibo parcial.

**Ajuste (2026-10-21, mismo lote).** Recibir y Despacho siguen el patrón de Mis tareas: la lista muestra **solo lo asignado a usted** y, debajo, la opción **«Ver lo que nadie tiene asignado (N)»** que despliega lo que no tiene dueño (lo de otras personas no se ofrece; escanear el código sigue abriendo cualquier documento). Al abrir Mis tareas, Recibir o Despacho con señal, el aparato vuelve a bajar completos los avisos de llegada y las órdenes abiertos, así lo asignado en la web aparece de una vez. En **Inicio** una tarjeta (Mis tareas, Recibir, Acomodar, Despacho) se pinta en azul solo si hay algo asignado a usted en ese rubro. En Mis tareas el orden es **Recibir, Acomodar y Despachar**.

**Recibir — nuevo orden de pantallas (2026-10-21).** Al tocar Recibir solo aparece arriba el campo del número (escanear o escribir, teclado, Aceptar), luego los avisos y órdenes asignados a usted, y «Ver lo que nadie tiene asignado». Ya **no** se pregunta el modo al entrar: si el almacén tiene un **modo fijo** (Con acomodo o Directo a posición), el recibo abre de una vez con ese modo; si no lo tiene, al escoger uno o varios documentos (o el recibo ciego) aparecen **Con acomodo / Directo a posición** y, al escoger, esos botones desaparecen y sigue el recibo. Al pie del recibo hay un resumen **Esperado · Recibido · Fallado**. Contra un aviso u orden solo se aceptan, y solo salen en «Buscar en lista», los productos del documento.

**Recibir — posiciones (2026-10-21).** *Con acomodo:* todo entra a **una sola posición de recepción** (staging): la que el almacén tiene por omisión, o la primera de zona STAGING; se muestra en la captura («Se recibe en la posición de recepción …»). *Directo a posición:* «Buscar en lista» ya **no ofrece** posiciones de recepción, de cruce de muelle ni de renta. Se escoge una o varias posiciones: se escribe la **cantidad por posición** y cada posición escogida toma esa cantidad; **la última lleva lo que sobre** (18 en 4 posiciones con 5: 5, 5, 5 y 3). Es el reparto por posición que ya existía.

**Acomodar (2026-10-21).** La lista empieza con **los acomodos asignados a usted**. Debajo está **«Ver lo que nadie tiene asignado (N)»**: al tocarla salen todos los acomodos sin asignar y puede escoger el que quiera; al escogerlo y empezarlo **queda asignado a usted** (la bitácora anota que fue al iniciarlo desde la app). Los acomodos asignados a otras personas no se ofrecen.

**Despacho (2026-10-21).** Pantalla 1: arriba el campo del número del aviso de salida u orden de venta (escanear o escribir, teclado, Aceptar); debajo los documentos **asignados a usted**; debajo «Ver lo que nadie tiene asignado» (con «Seleccionar varios» y «Despachar N seleccionados»). Empezar un documento sin dueño lo asigna a usted. Pantalla 2 (aviso, orden o varios juntos): solo el campo **Producto a sacar**; al aceptarlo se deshabilita y se pide la **posición** (la sugerida, o la que obliga el lote; «Buscar en lista», teclado y Aceptar); luego la **cantidad** (viene la reservada; Aceptar o Volver). Al aceptar la cantidad queda otra vez solo el campo del producto. Con varios documentos el producto sirve para cualquiera de ellos y se toman las líneas **en el orden en que se marcaron**. Si el producto no falta por sacar: «Ese producto no está entre lo que falta por sacar de estos documentos.» (o «…de esta orden.»). Ya no hay «Omitir» ni la lista para elegir la línea: se escanea el producto que se quiere sacar. Lo que no se saca queda pendiente y se manda lo recogido con **Terminar**.

## Permisos «Ver todo» y «Reasignar» en el aparato (Lote 199, 2026-10-21)

Dos permisos nuevos (categoría Almacén, Sistema → Roles; el administrador los tiene y se los da al supervisor del almacén):

| Permiso | Qué hace |
|---|---|
| `warehouse.app.viewall` — «Ver todo en el aparato (también lo asignado a otras personas)» | En **Recibir, Acomodar, Despacho y Mis tareas** aparece **«Ver lo asignado a otras personas (N)»**; cada fila dice «Asignado a: {nombre}». Solo el almacén activo. |
| `warehouse.app.reassign` — «Reasignar desde el aparato (exige ver todo)» | Botón **Reasignar** en cada fila (mía, sin asignar o de otra persona): abre la lista de personas de la compañía y **«Sin asignar»**. Pide señal: «Para reasignar hace falta señal.» |

**Regla.** Todos ven lo suyo y lo que nadie tiene asignado; solo con `warehouse.app.viewall` se ve lo de otras personas, y `warehouse.app.reassign` no sirve sin ver todo (el aparato no ofrece el botón y el servidor responde 403: «Para reasignar hace falta poder ver todo en el aparato.»). **`warehouse.pick.any` ya no se consulta** (sigue en el catálogo y en los roles; no hace nada). Reasignar algo que otra persona ya empezó se permite y no interrumpe lo que está en curso. No se avisa a la persona.

**Servidor.** Los endpoints `assign` (aviso de llegada, aviso de salida, orden de compra, orden de venta y tarea) aceptan `warehouse.manage` o `warehouse.app.reassign`; `GET /api/v1/warehouse-tasks/assignees` devuelve las personas asignables (con ver todo, reasignar o administrar). La bitácora del documento anota quién reasignó.

**Recibir varios documentos juntos (corrección, 2026-10-21).** Al marcar dos o más avisos u órdenes en Recibir, **se trabajan juntos en una sola pantalla**: el título dice «LLE-00001 + LLE-00002», «Lo que dice el documento» suma lo esperado de todos y se aceptan (y salen en «Buscar en lista») los productos de **todos**. Al confirmar, lo capturado se reparte entre los documentos **en el orden en que se marcaron**, cada uno hasta lo que le falta (esperado − ya recibido); lo que sobre de todos va al último documento que trae ese producto. Sale **un recibo por documento** (con la misma llave de carga si son del mismo dueño, así el servidor arma la recepción maestra). En Despacho la ruta ya reunía las líneas de todos los documentos marcados.


## Ajustes de Recibir, Despacho y Acomodar (2026-10-22)

- **Cuándo se asigna.** Escoger o abrir un documento (o un acomodo) sin dueño **ya no lo asigna**. Queda a su nombre cuando **confirma una cantidad**: en Recibir al agregar una línea, en Despacho al aceptar la cantidad de una línea y en Acomodar al completar el acomodo. Si cancela antes, no queda asignado.
- **Sin «Buscar en lista» contra un documento.** En Recibir contra un aviso u orden solo se usa el campo y la lista «Lo que dice el documento». En Despacho, bajo el campo del producto sale la lista **«Falta por sacar»** con cada producto y lo que falta; tocar uno equivale a escanearlo.
- **Resumen del recibo:** «Esperado · Recibido · **Dañado**».
- **Acomodar.** Las partes de un mismo recibo (mismo producto, lote y posición de recepción) son **una sola tarea** con el total. Cada fila dice el recibo, el almacén y la posición de donde sale. Abrir una tarea que usted ya inició no da error («La tarea ya está en proceso.» solo si la tiene otra persona). «Reasignar» es un botón pequeño a la derecha de la fila.
- **Web.** La pestaña «Maestros» de Recibo (y «Maestras» de Recolección) se llama ahora **«Cargas»**.

## Recibir y Despacho: una sola lista; «sin documento» solo si no se exige (2026-10-22)

- **Recibir:** sin pestañas ni buscador. Una lista con los avisos de llegada y las órdenes de compra **asignados a usted** y, debajo, «Ver lo que nadie tiene asignado». «Seleccionar varios» solo aparece si hay **más de un** documento a la vista.
- **Despacho:** la lista muestra los avisos de salida y/o las órdenes de venta que la compañía exige (**Ajustes → Operación → «el despacho exige documento»**). **«Despachar sin documento» solo sale cuando NO se exige documento** y va directo al producto y la posición. Con la exigencia puesta no existe ese botón ni la pantalla «¿Contra qué despachas?»: Despacho (avisos y órdenes) es la única entrada.

> Capturas de las pantallas de la app de almacén: ver [capturas-apps.md](frontend/capturas-apps.md).

## Recibo rechazado por el servidor: qué se ve y qué hacer (2026-12-10)

Antes, al confirmar un recibo (o recibir una parte) la pistola volvía a Inicio diciendo «Todo enviado» aunque el servidor lo hubiera rechazado, y en Sincronización → «Con error» solo quedaba «Datos inválidos.». Ahora el rechazo no queda mudo.

### Qué ve la persona

1. **Al confirmar el recibo o recibir una parte**, la pistola espera hasta 3 segundos la respuesta del servidor. Si el servidor **lo rechaza**, vuelve a Inicio y muestra una alerta con el título «El servidor no aceptó el recibo» y, debajo, el **motivo exacto del servidor** y esta indicación: «Lo capturado quedó en Sincronización, en «Con error»: descártalo y vuelve a recibir corrigiendo lo que dice arriba.»
2. **Sin señal** (o si el servidor tarda más de 3 segundos), no hay alerta: el recibo queda **pendiente** y se manda solo cuando haya señal, como siempre.
3. Un **doble toque en Confirmar** (o en Recibir una parte) no duplica el envío: mientras se espera la respuesta no se puede volver a tocar.
4. **Sincronización → «Con error»** guarda ahora el **motivo exacto** (los errores por campo que devolvió el servidor, no solo el título «Datos inválidos.»).
5. **Inicio** muestra en rojo, bajo el estado de sincronización: «Operaciones con error: N. El servidor no las aceptó; toca aquí para ver el motivo.» Al tocarlo se abre Sincronización. El aviso desaparece cuando ya no quedan operaciones con error.

### Qué hacer, paso a paso

1. Lea el motivo (en la alerta o en Sincronización → «Con error»).
2. Un envío rechazado **no se puede corregir ni reintentar tal cual**: en Sincronización, en la fila del recibo, toque **Descartar**.
3. Vuelva a **Recibir** y capture el recibo de nuevo corrigiendo lo que dice el motivo.
4. Si el motivo es de datos del sistema (por ejemplo, una orden de compra con un recibo abierto), pídale a un supervisor que lo resuelva en la web y recíbalo después.

### Mensajes más frecuentes del recibo (con su código HTTP)

| Mensaje del servidor | HTTP | Qué hacer |
|---|---|---|
| `El producto {sku} se controla por lote: indique el lote.` | 400 | Capture el lote de esa línea |
| `El producto {sku} se controla por lote: indique la fecha de vencimiento del lote.` | 400 | Capture la fecha de vencimiento del lote (obligatoria desde el Lote 262) |
| `La compañía permite registrar recibos de hasta N días atrás (desde el AAAA-MM-DD). Para una fecha anterior, pídaselo a quien tenga el permiso «Recibir con fecha anterior al límite».` | 422 | Elija una fecha dentro del límite o pida que lo registre quien tenga `warehouse.receive_backdate` (ver [capítulo 76](76-fecha-del-documento.md)) |
| `La orden de compra ya tiene un recibo abierto; confírmelo o elimínelo antes de recibir de nuevo.` | 409 | Alguien dejó un recibo abierto de esa orden: pídale a un supervisor que lo confirme o lo elimine en la web |
| `La posición SIM-RECEP está en una zona STAGING; la posición destino debe ser de guardado.` | 400 | En «Directo a posición» use una posición **de guardado**. La posición de recepción (zona STAGING) solo sirve con «Con acomodo» |

(La posición `SIM-RECEP` es el ejemplo del mensaje; con otra posición de recepción o de cruce el servidor dice lo mismo con su código y su zona.) Más mensajes del recibo: [capítulo 06](06-inventario-y-almacen.md) y [capítulo 71](71-recibo-lotes-y-reparto.md).

### Cómo saber qué versión tiene la pistola

Al pie de Inicio sale la versión: `versión (código) · sello de fecha y commit`, y `· TEST` si es el APK de pruebas. En la web, **Sistema → Aparatos móviles**, columna **Versión de la app**, muestra la que reportó cada aparato en su última conexión.

## Empaques del producto en el aparato (Lote 274, 2026-12-30)

El producto tiene ahora hasta **tres empaques**, independientes y opcionales: **Recibo**, **Almacenaje** y **Despacho** ([06 — Empaque del producto](06-inventario-y-almacen.md#empaque-del-producto-2026-10-09)). Cada pantalla del aparato usa el suyo. Sin el empaque de esa pantalla el producto va **por unidad** y no sale nada de empaque. Lo que se captura y se guarda son **siempre unidades**.

| Pantalla | Empaque que usa | Qué se ve |
|---|---|---|
| **Recibir** | Recibo | La calculadora y la captura por empaque, como hasta ahora |
| **Conteo** (por posición, abierto con varios productos y de un producto en todas sus posiciones) | Almacenaje | La calculadora cuenta en unidades o en el empaque |
| **Transferir** y **Ajustar** | Almacenaje | La calculadora cuenta en unidades o en el empaque |
| **Despacho** manual, **despachar una orden de venta** y **avisos de salida** | Despacho | Solo el equivalente bajo la cantidad: «= 3 Paquete + 2 sueltas»; si la cantidad no llega a un empaque (o todavía no es un número), «Empaque: Paquete de 6» |
| **Devoluciones de venta** y **Acomodar** | — | No muestran empaque |

- **En el despacho no se captura por paquetes**: la cantidad se escribe en unidades y el renglón gris de abajo solo informa cuántos paquetes son.
- **Por qué el conteo ofrece cajas y el despacho paquetes**: porque el producto tiene un empaque de almacenaje (Caja de 12) y otro de despacho (Paquete de 6). Se cambian en la web, en Editar producto → bloque **Empaque**.
- **Al actualizar la app.** La base del aparato pasa a la versión 25. Los productos ya descargados arrancan con el empaque de recibo en los tres (lo mismo que hizo el servidor) y **la primera sincronización baja todos los productos completos una vez**: necesita señal y tarda más que una sincronización normal.
- **APK anterior.** Sigue funcionando, pero solo conoce el empaque de recibo: lo ofrece también en el conteo, Transferir y Ajustar, y no muestra el equivalente en el despacho. Se corrige instalando la versión nueva ([cómo saber qué versión tiene la pistola](#cómo-saber-qué-versión-tiene-la-pistola)).
- No hay permisos ni mensajes de error nuevos en el aparato.
