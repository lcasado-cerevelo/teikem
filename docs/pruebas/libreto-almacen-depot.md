# Libreto de pruebas manuales — Almacén de Advance Depot

**Para quién es:** cualquier persona que vaya a probar el almacén de Teikem, aunque no haya visto el sistema antes.
**Qué cubre:** avisos de llegada y de salida, recibir (web y aparato móvil), recibir por partes y acomodar, recibir varios avisos juntos, **asignar y reasignar tareas entre varios operadores**, despachar (web y aparato), recolección y empaque, y —libretos 13 a 19— **consultar existencias, transferir, ajustar, daños, despacho manual, recolectar y empacar en el aparato y conteo cíclico**, cada uno probado **en la web y en el aparato**. La **«Matriz de cobertura web ↔ aparato»** (antes del anexo A) dice, función por función, dónde se prueba y qué existe en una sola plataforma y por qué.
**Dónde se prueba:** en el ambiente de **pruebas** (`https://test.advancelogisticspr.com`) o en staging. **Nunca en producción**: estos libretos crean, reciben y despachan mercancía de verdad.
**Fecha del libreto:** 2026-10-22 (usuarios de prueba y script de datos: 2026-12-01; libreto 12 de numeración: 2026-12-02; libretos 13 a 19 y matriz de cobertura web ↔ aparato: 2026-12-04). Los nombres de pantallas y botones salen del código y del manual de esa fecha; si en pantalla ves otro texto, anótalo como hallazgo (anexo C).

---

## 0. Cómo usar este libreto

1. Haz primero la **Preparación (sección 1)**. Sin ella los libretos no se pueden seguir. **Los usuarios ya están creados** por el script de datos (sección 1.1): no hay que crear usuarios ni roles a mano.
2. **Cada paso lleva una etiqueta de quién lo hace**: **[Supervisor]**, **[Operador 1]** u **[Operador 2]** (ver 0.1). Es importante respetarla: con usuarios distintos se valida que cada quien vea y haga solo lo suyo.
3. Cada libreto es una tabla de pasos. En cada fila: **quién y qué hace**, **con qué datos** y **qué debe ver**. Marca la última columna: ✔ si coincide con «Resultado esperado»; ✘ si no. Si pones ✘, apunta en el anexo C qué viste en realidad y toma una captura.
4. Los libretos van **en orden**: lo que se recibe en los libretos 2 a 8 es la mercancía que se despacha en los libretos 9 a 11. No los reordenes la primera vez.
5. Los textos entre «comillas angulares» son letra exacta de la pantalla.
6. Los números de documento se asignan solos (**LLE-**#####, **REC-**#####, **RCM-**#####, **SAL-**#####, **EMP-**#####). Anota el que te toque en la tabla 1.5; el libreto los llama por su letra (A1, A2…).

### 0.1 Quién hace qué (reparto de funciones)

| Persona | Entra con el usuario | Qué hace en estas pruebas | Dónde trabaja |
|---|---|---|---|
| **Administrador** | `teikem+prueba-depot-admin@cerevelo.com` | Revisa los roles (1.2) y crea el código de registro del aparato (1.4). No recibe ni despacha. | Web |
| **Supervisor** | `teikem+prueba-depot-supervisor@cerevelo.com` | **Llena los avisos** de llegada y de salida, **asigna** documentos y tareas, y **reasigna** desde el aparato. También ve lo asignado a otras personas. | Web y aparato |
| **Operador 1** | `teikem+prueba-depot-operador1@cerevelo.com` | **Recibe, acomoda y despacha.** Es quien «juega con el aparato». | Aparato (y la web cuando el libreto lo diga) |
| **Operador 2** | `teikem+prueba-depot-operador2@cerevelo.com` | Lo mismo que el Operador 1. Sirve para comprobar que **varios operadores a la vez** reciben las tareas que les tocan y no las de otro. | Aparato (y la web cuando el libreto lo diga) |

### Mapa de libretos

| # | Libreto | Dónde | Qué aprendes a verificar |
|---|---|---|---|
| 1 | Avisos de llegada | Web | Crear, editar, asignar, tomar y cancelar |
| 2 | Recibir un aviso completo | Web | Recibo, confirmar, acomodo |
| 3 | Recibir por partes (tandas) | Web | Estatus «Descargando», «Falta N», sobrante y cierre con faltante |
| 4 | Recibir varios avisos juntos | Web | «Recibir juntos», Cargas (RCM) |
| 5 | Recibir un aviso y acomodar | Aparato | Recibir, confirmar, sincronizar, acomodar |
| 6 | Recibir por partes y acomodar | Aparato | «Recibir una parte», aviso de staging lleno, seguir recibiendo |
| 7 | Recibir varios avisos juntos | Aparato | «Seleccionar varios» |
| **8** | **Asignar y reasignar tareas con varios operadores** | **Web y aparato** | **Quién ve qué, «Tomar», «Reasignar» desde el aparato, dos operadores a la vez** |
| 9 | Avisos de salida | Web | Crear, reserva y pendiente, cambiar cantidad, cancelar, despachar |
| 10 | Despachar | Aparato | Un aviso, parcial, varios juntos, sin documento |
| 11 | Recolección y empaque | Web | Recolectar, empacar, eliminar, recolectar juntos |
| 12 | Numeración de documentos | Web | Patrón de avisos de llegada y de EMP con fecha, errores, siguiente número, restablecer, formato propio del cliente con `{consignee}`, factura del cliente `FCL-` |
| 13 | Consultar existencias y posiciones | Web y aparato | La misma existencia en Saldos / Posiciones y en Consultar |
| 14 | Transferir entre posiciones | Web y aparato | Transferir (web), Consultar → Mover (aparato), errores, el mismo movimiento en las dos |
| 15 | Ajustar la cantidad de una posición | Web y aparato | Subir y bajar con motivo y nota obligatoria; el mosaico Ajustar solo del Supervisor |
| 16 | Daños | Web y aparato | Reportar (aparato y web), cuarentena, recuperar y dar salida (solo web) |
| 17 | Despacho manual sin documento | Web y aparato | Motivo obligatorio, DMA-, filtro «Solo manuales», eliminar |
| 18 | Recolectar y empacar con el aparato | Aparato y web | Gemelo del libreto 11: Empacar crea el envío; permisos |
| 19 | Conteo cíclico | Web y aparato | Crear en la web, contar en el aparato, confirmar en la web, «lo cambiado», por producto |

---

## 1. Preparación (se hace una sola vez)

### 1.1 Ambiente, usuarios y permisos

**Los usuarios de esta prueba ya están creados.** Los crea el script `scripts/pruebas/preparar-datos-libreto-almacen.sql`, que el dueño corre sobre la base de pruebas después de restaurarla y de pasarle `db-update`:

```
sqlcmd -S "localhost,1433" -E -C -f 65001 -b -d Teikem -i scripts\pruebas\preparar-datos-libreto-almacen.sql
```

(en otro servidor: su nombre en `-S` y el nombre de la base en `-d`). Se puede volver a correr las veces que haga falta: no duplica nada y cada vez **restablece la contraseña, el PIN, el rol y los permisos** de estos cuatro usuarios. **Nunca se corre en producción.** Es la misma base del libreto de Solutions; los dos scripts se pueden correr en cualquier orden y no se estorban.

| Persona del libreto | Usuario (correo para entrar) | Nombre que aparece en pantalla y en el aparato | Rol en Advance Depot | PIN del aparato |
|---|---|---|---|---|
| **Administrador** | `teikem+prueba-depot-admin@cerevelo.com` | PRUEBA Administrador Depot | TenantAdmin (el de la compañía) | no tiene |
| **Supervisor** | `teikem+prueba-depot-supervisor@cerevelo.com` | PRUEBA Supervisor de almacén | **PRUEBA Supervisor de almacén** | sí |
| **Operador 1** | `teikem+prueba-depot-operador1@cerevelo.com` | PRUEBA Operador 1 | **PRUEBA Operador de almacén** | sí |
| **Operador 2** | `teikem+prueba-depot-operador2@cerevelo.com` | PRUEBA Operador 2 | **PRUEBA Operador de almacén** | sí |

| Necesitas | Detalle |
|---|---|
| Ambiente | La base de pruebas: desarrollo local o `https://test.advancelogisticspr.com`. En TEST, verifica que la cinta de color/etiqueta del ambiente diga TEST. |
| Compañía y módulo | **Advance Depot**, con el módulo **Inventario por lote y serie** (`WMS_LOTSERIAL`) encendido. Los cuatro usuarios son miembros **solo** de Advance Depot. |
| Contraseña | Los cuatro usuarios usan **la misma contraseña genérica**: `Prueba-Teikem-2026!` (la misma de los usuarios `PRUEBA` del libreto de Solutions). **Segundo paso (MFA):** en TEST y staging (expuestos a internet) la compañía lo exige: la primera vez que entra cada usuario, el sistema le muestra el código QR para configurarlo en su aplicación autenticadora, y desde ahí entra con contraseña + código (lo deja así `scripts/pruebas/mfa-reiniciar.sql`, que se corre en ese ambiente después de restaurar la base). En desarrollo local, con `scripts/pruebas/mfa-apagar.sql`, se entra solo con la contraseña. El sistema pide aceptar la política de privacidad y los términos de uso la primera vez que entra cada usuario, pero el script de datos ya los deja aceptados para los cuatro usuarios de prueba (versión 2026-10-21.1): **ya no se piden**. Si tu base no se preparó con el script y te los pide, acéptalos para seguir. |
| PIN del aparato | Supervisor, Operador 1 y Operador 2 usan **el mismo PIN genérico**: `2846`. Ya está puesto por el script; no hay que definirlo en **Mi cuenta**. |
| Roles | Los dos roles `PRUEBA` los crea el script con los permisos de la sección 1.2. Los roles reales de la compañía **no se tocan**. |
| Aparatos | Idealmente **dos aparatos** (uno por operador); si solo hay uno, se alternan cerrando sesión y entrando con el otro nombre (el aparato se bloquea con **Bloquear**). |
| Almacén | **ALM-DEPOT** (Advance Depot): modo de recepción **con acomodo**, con una posición de recepción en una zona de staging: **R1**. El script de datos agrega las posiciones vacías **PRUEBA-B2** y **PRUEBA-B3** (zona «PRUEBA») y, si el almacén no tuviera ninguna de cuarentena, **PRUEBA-Q1** (zona «PRUEBA-Q»), que usan los libretos 13 a 19. |
| Cliente dueño de la mercancía | **AxisCare** (el mismo que aparece en los recibos de Advance Depot). Si tu base de pruebas no lo tiene, usa cualquier cliente con tres productos y anótalo en 1.3. |

> Estos usuarios y su contraseña conocida existen **solo** en bases de prueba. Las contraseñas y los PIN reales nunca se anotan en un libreto.

### 1.2 Permisos de cada rol (repásalos antes de empezar)

En Teikem los permisos se dan **por rol** (y, si hace falta, como «permisos extra» de un usuario). Para estas pruebas hay dos roles:

| Rol | De dónde sale | Quién lo usa en el libreto |
|---|---|---|
| **PRUEBA Operador de almacén** | Lo crea el script: la plantilla **Warehouse Operator** («Operador de almacén») que trae Teikem, **menos** `warehouse.manage` y `exitnotice.create`. Es la columna «Operador (esta prueba)». | Operador 1 y Operador 2 |
| **PRUEBA Supervisor de almacén** | Lo crea el script: todo lo de la plantilla del operador **más** los ✔ de la columna «Supervisor» de las tablas de abajo. | Supervisor |

**Cómo leer la tabla:** ✔ = debe tenerlo · — = no debe tenerlo. La columna «Operador (esta prueba)» es el operador **sin** los permisos de supervisor, para comprobar que cada quien solo hace lo suyo. La plantilla del operador, tal como viene, **sí trae** `warehouse.manage` y `exitnotice.create`; el rol **PRUEBA Operador de almacén** ya viene **sin ellos** (así el operador no verá «Asignar» en la web ni podrá crear avisos de salida).

#### Permisos que usa este libreto

| Código | Cómo se llama en la pantalla de roles | Para qué sirve en el libreto | Supervisor | Operador (plantilla) | Operador (esta prueba) |
|---|---|---|:-:|:-:|:-:|
| `inventory.view` | Ver inventario y almacén | Ver las pantallas de almacén y leer sus datos | ✔ | ✔ | ✔ |
| `warehouse.receive` | Recibir | Crear avisos de llegada, crear y confirmar recibos y tandas, «Recibir juntos», «Tomar» un aviso de llegada, acomodar | ✔ | ✔ | ✔ |
| `warehouse.pick` | Pickear | Despachar, recolectar, eliminar recolecciones, «Recolectar juntos», «Tomar» un aviso de salida | ✔ | ✔ | ✔ |
| `warehouse.issue` | Despacho manual (salida sin entrega) | «Despachar sin documento» y «Completar despacho» en el aparato (libreto 10D) | ✔ | ✔ | ✔ |
| `warehouse.manage` | Gestionar almacenes y tareas | **«Asignar» en la web** (avisos y tareas de acomodo) y editar cupos de posiciones | ✔ | ✔ | **—** |
| `exitnotice.create` | Crear, modificar y cancelar avisos de salida y atender su pendiente | **Llenar los avisos de salida** (libretos 9, 10 y 11) | ✔ | ✔ | **—** |
| `warehouse.app.viewall` | Ver todo en el aparato (también lo asignado a otras personas) | «Ver lo asignado a otras personas» en el aparato (libreto 8) | ✔ | — | — |
| `warehouse.app.reassign` | Reasignar desde el aparato (exige ver todo) | Botón **Reasignar** en el aparato (libreto 8C) | ✔ | — | — |
| `orders.create` | Crear envíos | **Empacar** (crea el envío) en el libreto 11 | ✔ | — | — |
| `orders.view` | Ver envíos | Ver el envío creado al empacar | ✔ | — | — |
| `orders.cancel` | Cancelar envíos | Eliminar una recolección **ya empacada** (11.13) | ✔ | — | — |

> Notas: (1) Los permisos de **entrar y ver** cada pantalla (por ejemplo «Llegadas y salidas: entrar y ver», «Recibo: entrar y ver», «Recolección y empaque: entrar y ver») **se dan solos** a quien puede editar en esa pantalla (recibir, pickear…); no hay que marcarlos aparte. (2) `warehouse.app.reassign` exige `warehouse.app.viewall`: sin el de «ver todo», no sirve. (3) `warehouse.pick.any` («Despachar cualquier documento en el aparato») viene en la plantilla del operador, pero **ya no se consulta**: no hace falta darlo. (4) Recibir **contra orden de compra** necesita además `purchasing.receive` y el módulo de Compras; **no se prueba aquí**.

#### Otros permisos de almacén (no se prueban aquí, pero conviene saber dónde están)

| Código | Cómo se llama | Supervisor | Operador (plantilla) |
|---|---|:-:|:-:|
| `warehouse.count` / `warehouse.count.capture` | Contar / Capturar conteo (a ciegas) | ✔ | ✔ |
| `warehouse.damage` | Reportar y resolver daños | ✔ | ✔ |
| `warehouse.transfer` | Transferir inventario entre posiciones (aparato) | ✔ | ✔ |
| `warehouse.crossdock` | Cross-dock | ✔ | ✔ |
| `inventory.adjust` / `inventory.manage` | Ajustar y transferir inventario / Gestionar productos | ✔ | ✔ |
| `warehouse.adjust` | Ajustar la cantidad de una posición (aparato) | ✔ | — (la plantilla no lo trae) |
| `sales.view` / `sales.backorder` | Ver órdenes de venta / Surtir y cerrar backorders | ✔ | ✔ |

#### Revisión de permisos (hazla antes del libreto 1)

| # | Qué haces | Resultado esperado | ✔/✘ |
|---|---|---|---|
| P.1 | **[Administrador]** Entra a **Sistema → Roles y usuarios** y abre la pestaña de **Roles**. | Aparece la lista de roles de la compañía, entre ellos **PRUEBA Supervisor de almacén** y **PRUEBA Operador de almacén** (ya creados por el script). | |
| P.2 | **[Administrador]** Abre el rol **PRUEBA Supervisor de almacén**. Compara con la columna «Supervisor» de las tablas de arriba. | Tiene marcados todos los ✔ de esa columna. Los permisos aparecen agrupados por categoría (Almacén, Envíos…); cada pantalla muestra primero su «entrar y ver» y debajo, con sangría, lo que se hace en ella. | |
| P.3 | **[Administrador]** Abre el rol **PRUEBA Operador de almacén**. Compara con la columna «Operador (esta prueba)». | Coincide con la tabla: **no** tiene `warehouse.manage` ni `exitnotice.create`. Si ves algún permiso de más o de menos, anótalo en el anexo C. | |
| P.4 | **[Administrador]** Abre la pestaña **Usuarios** y busca «PRUEBA». | Aparecen los cuatro usuarios de la sección 1.1, activos. | |
| P.5 | **[Administrador]** Revisa el rol de cada uno y que **ninguno** tenga «permisos extra». | Supervisor → «PRUEBA Supervisor de almacén»; Operador 1 y Operador 2 → «PRUEBA Operador de almacén»; sin permisos extra. Si algo no coincide, vuelve a correr el script (1.1). | |
| P.6 | **[Supervisor]** Cierra sesión y entra a la web con el usuario Supervisor. Abre **Almacén → Llegadas y salidas**. | Ve **Nuevo aviso**, **Asignar** y **Editar** en los avisos, y en la pestaña «Avisos de salida» ve **Nuevo aviso de salida**. En el menú ve Recolección y empaque. | |
| P.7 | **[Operador 1]** Entra a la web con el usuario Operador 1. Abre **Almacén → Llegadas y salidas**. | Ve la lista de avisos y **Recibir** y **Tomar**, pero **no** ve **Asignar** ni **Nuevo aviso de salida**. Si ve alguno de los dos, el rol conserva `warehouse.manage` o `exitnotice.create`: vuelve a correr el script (1.1). | |
| P.8 | **[Supervisor]** Entra al aparato con el usuario Supervisor → **Mis tareas**. | Ve la sección «Ver lo asignado a otras personas» y, en cada fila, el botón **Reasignar** (esto se comprueba de verdad en el libreto 8). | |
| P.9 | **[Operador 1]** Entra al aparato con el usuario Operador 1 → **Mis tareas**. | **No** ve «Ver lo asignado a otras personas» ni **Reasignar**. | |

### 1.3 Productos de la prueba

Todos deben ser **del mismo cliente dueño** y **sin lote ni serie** (si tienen, la pantalla te pedirá lote o serie y eso es otra prueba). Anota el SKU real de P2 y P3.

| Código en este libreto | Producto | SKU | Código de barras |
|---|---|---|---|
| **P1** | EXERCISE PEDDLE SILVER VEIN | `10270KDRSV-1` | el del producto; si no tiene, se teclea el SKU |
| **P2** | (otro producto del mismo cliente) | ______________ | ______________ |
| **P3** | (un tercer producto del mismo cliente) | ______________ | ______________ |

> Consejo: en el aparato el campo de escaneo no abre el teclado solo. Toca el botón **⌨**, escribe el SKU y toca **Aceptar**. Escanear con un lector hace lo mismo.

### 1.4 Preparar el aparato móvil

| # | Qué haces | Resultado esperado | ✔/✘ |
|---|---|---|---|
| 1 | **[Administrador]** En la web: **Sistema → Aparatos** → crear un código de registro. | Aparece un código de **8 caracteres**, de un solo uso, que vence en 24 horas. | |
| 2 | En el aparato (primera vez): pantalla «Registrar este aparato». Escribe la **Dirección del API** del ambiente de pruebas y el **Código de registro**. Toca **Registrar**. | Pasa a «¿Quién eres?». Si el código ya se usó o venció: «El código de registro no es válido o venció.» | |
| 3 | «¿Quién eres?» → elige un nombre (por ejemplo **PRUEBA Operador 1**) → escribe el PIN genérico de la sección 1.1 → **Entrar**. | Entras al menú «Teikem Almacén». Si te equivocas: «PIN incorrecto.» (tras varios intentos: «PIN bloqueado por 15 minutos.») | |
| 4 | Si te pide compañía: «¿En qué compañía vas a trabajar?» → elige la compañía de pruebas. Verifica la fila «Almacén: …» y, si hay más de uno, toca **Cambiar** y elige **ALM-DEPOT**. | El menú muestra los mosaicos: Mis tareas, Consultar, Recibir, Acomodar, Despacho, Conteo (y Ajustar / Daño / Devoluciones según los permisos de la persona). | |
| 5 | Comprueba que **aparecen los tres usuarios** (PRUEBA Supervisor de almacén, PRUEBA Operador 1 y PRUEBA Operador 2) en «Elige tu nombre». | Los tres salen en la lista (junto con los usuarios reales de la compañía que tengan PIN). Si solo hay un aparato, esto permite alternar entre ellos. | |

### 1.5 Hoja de seguimiento (anota los números que vayan saliendo)

| Letra | Documento | Número real |
|---|---|---|
| A1 | Aviso de llegada del libreto 1 | LLE-_____ |
| A1x | Aviso de llegada que se cancela | LLE-_____ |
| A2 | Aviso del libreto 3 (por partes) | LLE-_____ |
| A3 | Aviso del libreto 3 (sobrante) | LLE-_____ |
| A4 | Aviso del libreto 3 (cierre con faltante) | LLE-_____ |
| M1, M2, M3 | Avisos del libreto 4 | LLE-_____ / LLE-_____ / LLE-_____ |
| N1 | Aviso del libreto 5 | LLE-_____ |
| N2 | Aviso del libreto 6 | LLE-_____ |
| N3, N4 | Avisos del libreto 7 | LLE-_____ / LLE-_____ |
| T1, T2, T3, T4, T5 | Avisos del libreto 8 (asignación) | LLE-_____ ×5 |
| S1…S12 | Avisos de salida de los libretos 9, 10 y 11 | SAL-_____ (uno por letra) |
| NL0, G1 a G4 | Libreto 12: siguiente aviso antes del cambio y avisos con el patrón nuevo (G1 a G3) y ya restablecido (G4) | LLE-_____ ×5 |
| G5 | Libreto 12: recolección con `EMP-{yy}{MM}{dd}-###` | EMP-_____ |
| G6, G6F | Libreto 12: envío con el formato propio del cliente y su factura del cliente | _____ · FCL-_____ |
| B1, B3 | Libretos 13 a 15 y 19: posición con más P1 (B1) y posición donde está P3 (B3) | _____ · _____ |
| D1, D2, D3 | Libreto 16: daños | DAN-_____ ×3 |
| DM1, DM2 | Libreto 17: despachos manuales | DMA-_____ ×2 |
| E4 | Libreto 18: recolección empacada desde el aparato | EMP-_____ |
| C1 | Libreto 19: conteo creado en la web | CC-_____ |

---

## Libreto 1 — Avisos de llegada (web)

**Objetivo:** que el supervisor cree un aviso de llegada y compruebe que se puede editar, asignar, tomar y cancelar.
**Pantalla:** menú **Almacén → Llegadas y salidas** → pestaña **Avisos de llegada**.
**Quién:** Supervisor (todos los pasos), salvo el 1.11 que lo ve el Operador 1.

| # | Qué haces | Datos | Resultado esperado | ✔/✘ |
|---|---|---|---|---|
| 1.1 | **[Supervisor]** Abre **Almacén → Llegadas y salidas**. | — | Título «Llegadas y salidas», con dos pestañas: «Avisos de llegada» (la primera) y «Avisos de salida». | |
| 1.2 | **[Supervisor]** Pulsa **Nuevo aviso**. | — | Se abre el modal «Nuevo aviso». | |
| 1.3 | **[Supervisor]** Intenta **Guardar** con todo vacío. | — | Mensajes: «Elija el almacén.», «Indique el cliente dueño de la mercancía del aviso de llegada.» y «Indique al menos una línea.» No se guarda. **Ojo:** «Elija el almacén.» es un texto del formulario web y solo sale si la compañía tiene más de un almacén activo o no se eligió ninguno; con un solo almacén activo (el caso de esta base) el sistema lo toma solo y ese mensaje no aparece: solo salen los otros dos. | |
| 1.4 | **[Supervisor]** Llena el encabezado. | Almacén **ALM-DEPOT** · Cliente dueño **AxisCare** · Referencia **PRUEBA-A1** · Llegada esperada: la fecha de hoy | Al elegir el cliente, el selector de producto deja de decir «Elija primero el cliente.» | |
| 1.5 | **[Supervisor]** En «Líneas», agrega dos líneas con **Agregar línea**. | Línea 1: **P1**, cantidad **15** · Línea 2: **P2**, cantidad **8** | Solo aparecen productos del cliente elegido. El precio unitario se precarga con el costo del producto. | |
| 1.6 | **[Supervisor]** Prueba la validación de cantidad: escribe **0** en la cantidad de P2 y pulsa **Guardar**. | cantidad 0 | «La cantidad esperada debe ser mayor que cero.» Vuelve a poner **8**. | |
| 1.7 | **[Supervisor]** Pulsa **Guardar**. | — | Mensaje «Aviso de llegada creado.» En la lista aparece **LLE-0000N · PRUEBA-A1** con estatus **Esperada**, «Recibido 0 / 23», 2 líneas. **Anótalo como A1.** | |
| 1.8 | **[Supervisor]** Pulsa **Editar** en la fila de A1. | — | Se abre el mismo formulario; el cliente no se puede cambiar. | |
| 1.9 | **[Supervisor]** Cambia la cantidad de P2 de 8 a **10**. **Guardar**. | P2 = 10 | «Aviso de llegada actualizado.» La lista dice «Recibido 0 / 25». **A1 queda con: P1 = 15 y P2 = 10.** | |
| 1.10 | **[Supervisor]** Pulsa **Asignar** en la fila de A1. | Elige al **Operador 1** | El modal se titula «Asignar LLE-…» y ofrece también «Sin asignar». Al guardar, la columna «Asignado a» muestra el nombre del Operador 1. | |
| 1.11 | **[Operador 1]** En la web, abre **Llegadas y salidas** y marca el filtro **Solo los asignados a mí**. | — | Solo aparece A1. Desmarca el filtro. | |
| 1.12 | **[Supervisor]** Crea un segundo aviso para cancelarlo. | ALM-DEPOT · AxisCare · Referencia **PRUEBA-A1X** · línea **P1 × 1** | Se crea. **Anótalo como A1x.** | |
| 1.13 | **[Supervisor]** Pulsa **Cancelar aviso** en A1x. | — | Diálogo «Cancelar aviso de llegada»: «¿Cancelar el aviso de llegada #… ? Ya no se podrá recibir contra él.» (muestra el número interno, no el LLE). | |
| 1.14 | **[Supervisor]** Confirma. | — | «Aviso de llegada cancelado.» A1x pasa a **Cancelada** y ya no ofrece Recibir/Editar. | |

---

## Libreto 2 — Recibir un aviso completo (web)

**Objetivo:** que el operador reciba **todo** lo que dice un aviso, confirme el recibo y acomode.
**Datos:** aviso **A1** (P1 = 15, P2 = 10), asignado al Operador 1.
**Pantalla:** **Almacén → Recibo** (y el botón «Recibir» de la fila del aviso).
**Quién:** Operador 1 (entra a la web con su usuario).

| # | Qué haces | Datos | Resultado esperado | ✔/✘ |
|---|---|---|---|---|
| 2.1 | **[Operador 1]** En **Llegadas y salidas → Avisos de llegada**, pulsa **Recibir** en la fila de A1. | — | Te lleva a **Recibo** y se abre el modal «Nuevo recibo» con el aviso ya elegido (origen «Contra aviso de llegada», almacén ALM-DEPOT). | |
| 2.2 | **[Operador 1]** Revisa «Posición de recepción». | — | Si está vacía dice «Primera posición de una zona STAGING»: el sistema usa la primera posición de staging (R1). Déjalo así. | |
| 2.3 | **[Operador 1]** Escribe en Transporte y Referencia. | Transporte **CAMION-01** · Referencia **BL-A1** | — | |
| 2.4 | **[Operador 1]** Pulsa **Crear recibo**. | — | «Recibo REC-0000N creado.» En el panel «Detalle del recibo · REC-…» ves las líneas con **Esperado 15 / 10** y **Recibido 15 / 10** (viene precargado con lo esperado). Estatus **Descargando**. La lista del aviso muestra el enlace al REC. | |
| 2.5 | **[Operador 1]** Mira el aviso A1 en «Llegadas y salidas». | — | Su estatus sigue **Esperada** mientras el recibo no se confirma. | |
| 2.6 | **[Operador 1]** Vuelve al recibo. Mira los botones bajo las líneas. | — | Hay «Confirmar tanda» y «Confirmar recibo». «Confirmar tanda» está activo (hay unidades nuevas). | |
| 2.7 | **[Operador 1]** Pulsa **Confirmar recibo**. | — | Diálogo: «Se confirma el recibo REC-… completo: se asienta el inventario y se crean las tareas de acomodo. Ya no se podrá modificar.» | |
| 2.8 | **[Operador 1]** Confirma. | — | «Recibo REC-… confirmado.» Estatus **Completado**. El aviso A1 pasa a **Recibida**. Aparece el panel **Tareas de acomodo** con una tarea por producto (P1 × 15, P2 × 10) de «R1 → posición sugerida», en estatus **Pendiente**. | |
| 2.9 | **[Operador 1]** Pulsa **Iniciar todas**. (El botón **Asignar todas** es del supervisor; el operador puede no verlo.) | — | Las tareas pasan a **En proceso** («Se iniciaron 2 tareas.»). | |
| 2.10 | **[Operador 1]** Pulsa **Completar todas**. | — | Diálogo «Completar todas las tareas del recibo»: «Se completarán 2 tareas con la posición sugerida de cada una…». Confirma. «Se completaron 2 tareas con su posición sugerida.» | |
| 2.11 | **[Operador 1]** Mira el estatus del recibo. | — | **Acomodado** (cuando se cierra la última tarea). Las tareas dicen **Completada**. | |
| 2.12 | **[Supervisor]** En **Productos e inventario**, busca P1 y P2. | — | P1 tiene **15** y P2 tiene **10** en las posiciones donde se acomodaron (más lo que ya hubiera). | |
| 2.13 | **[Operador 1]** Prueba una confirmación bloqueada: en **Recibo → Nuevo recibo → Contra aviso de llegada**, elige otra vez A1. | — | El aviso ya no está disponible o el sistema responde «El aviso de llegada no está pendiente de recibir.» | |

---

## Libreto 3 — Recibir por partes (tandas) y ver los estatus (web)

**Objetivo:** recibir un aviso en varias tandas, ver cómo cambia el estatus en pantalla, probar el sobrante y cerrar con faltante.
**Idea clave:** mientras el recibo está abierto, que **falten** unidades **no es un problema**: el estatus es **«Descargando»**. **«Discrepancia»** solo aparece cuando se recibe **más** de lo esperado.

### 3A. Recibir en dos tandas y completar

**Datos:** el **Supervisor** crea el aviso **A2**: ALM-DEPOT · AxisCare · Referencia **PRUEBA-A2** · líneas **P1 × 15** y **P3 × 6** (como en 1.2–1.7). El resto lo hace el **Operador 1** en la web.

| # | Qué haces | Datos | Resultado esperado | ✔/✘ |
|---|---|---|---|---|
| 3.1 | **[Operador 1]** **Recibir** el aviso A2 (igual que en 2.1) y **Crear recibo**. Transporte **CAMION-02**. | — | Recibo creado. Estatus **Descargando**. | |
| 3.2 | **[Operador 1]** En la línea de P1, cambia **Recibido** de 15 a **5** (sal del campo o pulsa Enter para guardarlo). Deja P3 en **6**. | P1 = 5 · P3 = 6 | La columna Diferencia de P1 dice **«Falta 10»** en color neutro (no rojo). Debajo aparece el aviso: «Faltan unidades por recibir. Sigue descargando y captúralas; si cierras con «Confirmar recibo», lo que falta queda como diferencia («Completado con diferencia»).» Estatus del recibo: **Descargando** (no «Discrepancia»). | |
| 3.3 | **[Operador 1]** Mira el botón «Confirmar tanda» y su ayuda. | — | Activo. Ayuda: «11 unidades nuevas por confirmar. La confirmación final cierra el recibo.» | |
| 3.4 | **[Operador 1]** Pulsa **Confirmar tanda**. | — | Diálogo: «Se confirman las 11 unidades recibidas hasta ahora del recibo REC-…: entran al inventario y se crea su acomodo. El recibo sigue abierto para lo que falte.» Confirma. «Tanda del recibo REC-… confirmada.» | |
| 3.5 | **[Operador 1]** Mira el recibo. | — | Aparece «**Tandas confirmadas**»: «Tanda 1 · fecha · tu nombre · 11 u. en 2 línea(s)». El estatus **sigue en Descargando**. El panel «Tareas de acomodo» tiene tareas pendientes de **P1 × 5** y **P3 × 6**. | |
| 3.6 | **[Operador 1]** Mira «Confirmar tanda». | — | **Apagado.** La ayuda dice: «Todo lo recibido ya está confirmado en tandas. Captura lo que siga llegando (sube «Recibido») para hacer otra tanda.» (Esto es lo normal: todavía no has capturado más.) | |
| 3.7 | **[Operador 1]** **Acomoda lo de la tanda 1**: en «Tareas de acomodo» pulsa **Iniciar todas** y luego **Completar todas**. | — | Las dos tareas quedan **Completada**. El recibo **sigue en Descargando** (no se cierra: falta confirmar el resto). | |
| 3.8 | **[Operador 1]** «Siguió llegando mercancía»: cambia **Recibido** de P1 de 5 a **10**. | P1 = 10 | «Falta 5». Confirmar tanda se activa: «5 unidades nuevas por confirmar.» | |
| 3.9 | **[Operador 1]** Pulsa **Confirmar tanda** → confirma. | — | Aparece «Tanda 2 · … · 5 u. en 1 línea(s)». Nueva tarea de acomodo de **P1 × 5**. Estatus: **Descargando**. | |
| 3.10 | **[Operador 1]** Intenta **bajar** Recibido de P1 a 8. | P1 = 8 | Mensaje: «No se puede dejar lo recibido por debajo de lo ya confirmado en tandas.» Vuelve a 10. | |
| 3.11 | **[Operador 1]** Acomoda la tarea de la tanda 2 (Iniciar todas → Completar todas). | — | Tarea **Completada**. El recibo sigue **Descargando**. | |
| 3.12 | **[Operador 1]** Llegó lo último: cambia Recibido de P1 a **15**. | P1 = 15 | Diferencia **0** en todas las líneas. Desaparece el aviso de faltante. | |
| 3.13 | **[Operador 1]** Pulsa **Confirmar recibo** → confirma. | — | «Recibo REC-… confirmado.» Estatus **Completado** (sin diferencia). El aviso A2 pasa a **Recibida**. Hay una última tarea de acomodo de **P1 × 5**. | |
| 3.14 | **[Operador 1]** Completa esa tarea. | — | El recibo pasa a **Acomodado**. En la lista de recibos, el filtro «Estatus» lo encuentra como Acomodado. | |
| 3.15 | **[Supervisor]** Revisa el total en inventario. | — | P1 + **15** y P3 + **6** en total, repartidos en tres acomodos (5 + 5 + 5 para P1). | |

### 3B. Sobrante (más de lo esperado) → «Discrepancia»

**Datos:** el **Supervisor** crea el aviso **A3**: ALM-DEPOT · AxisCare · Referencia **PRUEBA-A3** · línea **P2 × 4**.

| # | Qué haces | Datos | Resultado esperado | ✔/✘ |
|---|---|---|---|---|
| 3.16 | **[Operador 1]** Recibir A3 y **Crear recibo**. | — | Estatus **Descargando**; Recibido 4. | |
| 3.17 | **[Operador 1]** Cambia Recibido de P2 a **6**. | P2 = 6 | Diferencia **+2** (en rojo). Aparece el aviso «Lo recibido difiere de lo esperado — al confirmar, la diferencia queda registrada como ajuste de inventario.» Estatus del recibo: **Discrepancia**. No hay ningún error: el sistema **permite** recibir de más. | |
| 3.18 | **[Operador 1]** Regresa Recibido de P2 a **4**. | P2 = 4 | El aviso desaparece y el estatus vuelve **solo** a **Descargando**. | |
| 3.19 | **[Supervisor]** Abre el recibo y pulsa **Historial** (icono de reloj arriba a la derecha). | — | El historial muestra los cambios de estatus: Esperado → Descargando → Discrepancia → Descargando. | |
| 3.20 | **[Operador 1]** Deja el recibo A3 abierto sin confirmar o elimínalo con el icono de eliminar. | — | Si lo eliminas, el aviso A3 vuelve a **Esperada**. | |

### 3C. Cerrar con faltante (el aviso nunca terminó de llegar)

**Datos:** el **Supervisor** crea el aviso **A4**: ALM-DEPOT · AxisCare · Referencia **PRUEBA-A4** · línea **P2 × 10**.

| # | Qué haces | Datos | Resultado esperado | ✔/✘ |
|---|---|---|---|---|
| 3.21 | **[Operador 1]** Recibir A4 y **Crear recibo**. Cambia Recibido de P2 a **7**. | P2 = 7 | «Falta 3». Estatus **Descargando**. | |
| 3.22 | **[Operador 1]** Pulsa **Confirmar recibo** (sin tandas previas). | — | Se puede cerrar con faltante. Estatus: **Completado con diferencia**. El Kárdex recibe **7** unidades. El aviso A4 pasa a **Recibida**. | |
| 3.23 | **[Operador 1]** Completa las tareas de acomodo. | — | El recibo pasa a **Acomodado**. | |

---

## Libreto 4 — Recibir varios avisos juntos (web)

**Objetivo:** abrir un recibo por documento a la vez, con el mismo transporte y referencia, y confirmarlos todos juntos («Carga» **RCM-#####**).
**Datos:** el **Supervisor** crea tres avisos, todos del **mismo cliente (AxisCare)** y del **mismo almacén (ALM-DEPOT)**:

| Aviso | Referencia | Línea |
|---|---|---|
| **M1** | PRUEBA-M1 | P1 × 10 |
| **M2** | PRUEBA-M2 | P2 × 6 |
| **M3** | PRUEBA-M3 | P3 × 4 |

El resto lo hace el **Operador 1** en la web.

| # | Qué haces | Datos | Resultado esperado | ✔/✘ |
|---|---|---|---|---|
| 4.1 | **[Operador 1]** Con un solo aviso por recibir, mira el botón **Recibir juntos** (en Recibo o en Llegadas y salidas). | — | (Si solo existe uno) está apagado con el texto «Hace falta al menos dos documentos por recibir…». Con los tres avisos ya creados, está activo. | |
| 4.2 | **[Operador 1]** Pulsa **Recibir juntos**. | — | Diálogo «Recibir juntos» con una lista de casillas, cada una marcada «Aviso» u «Orden». | |
| 4.3 | **[Operador 1]** Marca **solo M1**. Pulsa **Recibir juntos (1)**. | — | «Elija al menos dos documentos.» | |
| 4.4 | **[Operador 1]** Marca **M1, M2 y M3**. **Solo si la compañía tiene otro cliente u otro almacén (no los hay en esta base: Advance Depot tiene solo AxisCare y un almacén, así que este paso no se puede probar aquí).** Si existe un aviso de **otro cliente** o de **otro almacén**, comprueba que se bloquea. | — | Los de otro dueño dicen «De otro dueño: reciba por separado lo de dueños distintos.»; los de otro almacén, «De otro almacén.» | |
| 4.5 | **[Operador 1]** Escribe Transporte **CAMION-03**, Referencia **CARGA-PRUEBA-1**, Nota «Prueba de recibo conjunto». Pulsa **Recibir juntos (3)**. | — | «Carga RCM-0000N abierta.» Se abre la ficha «Carga recibida» con: Dueño AxisCare · Almacén ALM-DEPOT · Avance «0 de 3 recibos confirmados» · tabla «Recibos (3)». **Anota el RCM.** | |
| 4.6 | **[Operador 1]** Ve a **Recibo → pestaña Cargas**. | — | La carga aparece con estatus **Abierta**, 3 documentos y «Recibido / esperado». | |
| 4.7 | **[Operador 1]** En la ficha de la carga, pulsa **Abrir recibo** en la fila de M2. | — | Abre el recibo de M2 con la etiqueta «Carga RCM-…». Está **Descargando**; Recibido = 6. | |
| 4.8 | **[Operador 1]** En el recibo de M2, cambia Recibido de P2 a **5** (llegó incompleto). | P2 = 5 | «Falta 1». Estatus **Descargando**. Vuelve a la ficha de la carga (botón **Cerrar** y reabre la Carga). | |
| 4.9 | **[Operador 1]** Pulsa **Confirmar todo**. | — | Diálogo «¿Confirmar todos los recibos?»: «Se confirman juntos los recibos de RCM-… que aún no lo están, con lo capturado en cada uno. Si uno no se puede confirmar, no se confirma ninguno.» Confirma. | |
| 4.10 | **[Operador 1]** Revisa los tres recibos. | — | Recibo de M1: **Completado**. Recibo de M3: **Completado**. Recibo de M2: **Completado con diferencia** (faltó 1). La carga pasa a **Confirmada**; el avance dice «3 de 3 recibos confirmados». Los tres avisos pasan a **Recibida**. | |
| 4.11 | **[Operador 1]** Ve a **Recibo → Acomodo pendiente**. | — | Aparecen los tres recibos con acomodo por hacer. Elige cada uno y pulsa **Iniciar todas** y **Completar todas**. | |
| 4.12 | **[Supervisor]** Prueba eliminar una carga: crea otros dos avisos (M4: P1 × 1, M5: P2 × 1), ábrelos con **Recibir juntos** y, **sin confirmar**, pulsa **Eliminar** en la ficha. | — | Diálogo «¿Eliminar la carga?»: «Se elimina RCM-… y todos sus recibos (ninguno está confirmado). Los avisos quedan libres para recibirse de nuevo.» Los avisos M4 y M5 vuelven a **Esperada**. | |

---

## Libreto 5 — Recibir un aviso y acomodar (aparato móvil)

**Objetivo:** que el operador reciba **todo** un aviso con el aparato, lo mande al servidor y acomode.
**Datos:** el **Supervisor** crea en la web el aviso **N1**: ALM-DEPOT · AxisCare · Referencia **PRUEBA-N1** · líneas **P1 × 12** y **P2 × 6**, y lo **asigna al Operador 1** (así sale en «Mis tareas»).
**Quién en el aparato:** Operador 1.

| # | Qué haces | Datos | Resultado esperado | ✔/✘ |
|---|---|---|---|---|
| 5.1 | **[Operador 1]** En el aparato, abre **Mis tareas**. | — | N1 sale en «Por recibir (1)» con «Llega {fecha}». | |
| 5.2 | **[Operador 1]** Vuelve al menú y toca **Recibir**. | — | Título «Recibir». Campo «Escanea la orden o el aviso». Lista de avisos asignados a la persona (con «Asignado a ti»). | |
| 5.3 | **[Operador 1]** Escribe la referencia: toca **⌨**, escribe **PRUEBA-N1** (o el número LLE-) y **Aceptar**. | PRUEBA-N1 | Abre el recibo de N1. (Si te pregunta el modo: toca **Con acomodo**: «Entra a la zona de recepción y se acomoda después con tareas».) | |
| 5.4 | **[Operador 1]** Mira la pantalla. | — | Título «Aviso …». Bloque «Lo que dice el documento»: «P1 … Esperado 12 · Recibido 0 · Falta 12», «P2 … Esperado 6 · Recibido 0 · Falta 6». | |
| 5.5 | **[Operador 1]** Toca el renglón de P1 (o escanea / escribe su SKU). | SKU de P1 | Se abre la captura de la línea: «Cantidad» viene en **1**. | |
| 5.6 | **[Operador 1]** Cambia la **Cantidad** a **12**. Toca **Agregar**. | 12 | Sale en «Líneas capturadas»: «12 × 10270KDRSV-1». El renglón del documento muestra ✓ (completo). | |
| 5.7 | **[Operador 1]** Toca el renglón de P2, cantidad **6**, **Agregar**. | 6 | «Líneas capturadas»: dos líneas. Resumen: «Esperado 18 · Recibido 18 · Dañado 0». | |
| 5.8 | **[Operador 1]** Prueba «Quitar»: en la línea de P2 toca **Quitar**. | — | Diálogo «¿Quitar esta línea?» / «Se quita 6 {sku} de este recibo. Las demás líneas no cambian.» Toca **Quitar**. Resumen baja a «Recibido 12». Vuelve a agregar P2 × 6. | |
| 5.9 | **[Operador 1]** Prueba un producto que el aviso **no** trae: escanea/teclea el SKU de otro producto que no esté en N1. | — | «Ese producto ({sku}) no está en {aviso}: solo se recibe lo que dice el documento.» o «No hay un producto con ese código.» No se agrega. *Cómo se comporta:* ese rechazo es del aparato; si el mismo producto se mandara directo al servidor, entraría como línea extra del recibo. | |
| 5.10 | **[Operador 1]** Toca **Confirmar recibo**. | — | Regresa al inicio. Aviso «Recibo enviado a la cola» / «Se guardó en el aparato; se enviará cuando haya señal.» | |
| 5.11 | **[Operador 1]** En el menú toca **Sincronizar ahora** (si no se envió solo). | — | «Todo enviado.» | |
| 5.12 | **[Supervisor]** En la **web**, **Recibo**: busca el recibo de N1. | — | Estatus **Completado**. Aviso N1 **Recibida**. Panel «Tareas de acomodo» con P1 × 12 y P2 × 6 **Pendiente**. | |
| 5.13 | **[Operador 1]** En el aparato toca **Acomodar**. | — | Lista de tareas: «Asignada a ti» / «Sin asignar (al acomodarla queda a tu nombre)», con «Almacén ALM-DEPOT» y «Desde R1». (Acomodar necesita señal.) | |
| 5.14 | **[Operador 1]** Toca la tarea de P1. | — | Muestra «Posición sugerida» y el campo «Escanea la posición destino»; «Pendiente de acomodar: 12». | |
| 5.15 | **[Operador 1]** Toca la **posición sugerida** (o escanéala/escribe su código). | — | «Listo: {sku} quedó en {posición}». | |
| 5.16 | **[Operador 1]** Repite con P2. | — | «Listo: …». La lista queda vacía: «No hay tareas de acomodo pendientes.» | |
| 5.17 | **[Supervisor]** En la web, vuelve a mirar el recibo. | — | Estatus **Acomodado**; tareas **Completada**; asignadas al Operador 1. | |
| 5.18 | **[Operador 1]** **Variante — repartir en varias posiciones**: con otro aviso (N1b: P1 × 12, creado por el Supervisor), en 5.14 escribe «Cantidad por posición (opcional)» = **5** y escanea una posición; luego «Escanea la siguiente posición». | cantidad por posición 5 | Muestra «Repartido: 5 · quedan 7 sin acomodar». Sigue con otra posición (5) y otra (2); al terminar toca **Confirmar reparto**. «Listo: {sku}, 12 en 3 posición(es)». | |

---

## Libreto 6 — Recibir por partes, acomodar y seguir recibiendo (aparato móvil)

**Objetivo:** reproducir el caso real: se descarga, **no cabe en staging**, se recibe una parte, se acomoda y se vuelve a recibir lo que falta. Ver el estatus **Descargando** en la web mientras tanto.
**Datos:** el **Supervisor** crea el aviso **N2**: ALM-DEPOT · AxisCare · Referencia **PRUEBA-N2** · línea **P1 × 15**, y lo asigna al **Operador 1**.
**Quién en el aparato:** Operador 1.

**Preparar el aviso de «staging lleno» (opcional pero recomendado):** el **Supervisor** va a la web, **Almacén → Posiciones**, abre la posición **R1** (zona de staging) y le pone un **cupo máximo de 8 unidades** (campo de capacidad máxima de la posición). Sin cupo, el aviso amarillo no aparece. Anota el cupo original para devolverlo al terminar.

| # | Qué haces | Datos | Resultado esperado | ✔/✘ |
|---|---|---|---|---|
| 6.1 | **[Operador 1]** En el aparato: **Recibir** → abre N2 (por referencia **PRUEBA-N2**). Si pregunta, modo **Con acomodo**. | — | «Lo que dice el documento»: P1 «Esperado 15 · Recibido 0 · Falta 15». | |
| 6.2 | **[Operador 1]** Captura P1 con cantidad **10**. | 10 | Sale la **advertencia amarilla**: «Lo capturado (10) no cabe en el staging (libre: 8). Reciba una parte y acomode antes de seguir.» No bloquea. | |
| 6.3 | **[Operador 1]** Quita la línea (**Quitar**) y captura P1 con cantidad **5**. | 5 | La advertencia desaparece (5 caben en 8). Resumen «Esperado 15 · Recibido 5 · Dañado 0». | |
| 6.4 | **[Operador 1]** Mira los botones. | — | De arriba abajo: **Recibir una parte** (con su ayuda: «Confirma lo capturado hasta ahora: entra al staging y ya se puede acomodar. El recibo sigue abierto para lo que falte; «Confirmar recibo» lo cierra.»), **Confirmar recibo** (con su ayuda: «Cierra el recibo y crea las tareas de acomodo.») y **Cancelar recibo** (rojo). | |
| 6.5 | **[Operador 1]** Toca **Recibir una parte**. | — | Regresa al inicio. Se encola la parte; **Sincronizar ahora**. | |
| 6.6 | **[Supervisor]** En la **web**: abre el recibo de N2 (Almacén → Recibo, filtra por el aviso). | — | Estatus **Descargando**. Línea de P1: Esperado **15**, Recibido **5**, **«Falta 10»**. En «Tandas confirmadas»: «Tanda 1 … 5 u. en 1 línea(s)». Tarea de acomodo de **P1 × 5** pendiente. El aviso N2 sigue **Esperada**. | |
| 6.7 | **[Operador 1]** En el aparato: **Acomodar** → tarea de P1 × 5 → posición sugerida. | — | «Listo: {sku} quedó en {posición}». | |
| 6.8 | **[Operador 1]** «Sigue llegando mercancía»: **Recibir** → N2 de nuevo. | — | El bloque «Ya recibido de este documento» muestra «10270KDRSV-1: 5 de 15» y el renglón del documento «Esperado 15 · Recibido 5 · Falta 10». | |
| 6.9 | **[Operador 1]** Captura P1 con cantidad **5** y toca **Recibir una parte**. **Sincronizar ahora.** | 5 | En la web: «Tanda 2 … 5 u.», **Recibido 10**, **«Falta 5»**, estatus **Descargando**. Nueva tarea de acomodo de P1 × 5. | |
| 6.10 | **[Operador 1]** Acomoda esa tarea en el aparato. | — | «Listo…». El recibo sigue **Descargando**. | |
| 6.11 | **[Operador 1]** **Recibir** → N2 → captura P1 × **5** (lo último) → **Confirmar recibo**. **Sincronizar ahora.** | 5 | «Recibo enviado a la cola». En la web: estatus **Completado**; aviso N2 **Recibida**; tandas 1 y 2 más la confirmación final; tarea de acomodo de P1 × 5. | |
| 6.12 | **[Operador 1]** Acomoda la última tarea en el aparato. | — | Recibo **Acomodado**. P1 total sumó **15**. | |
| 6.13 | **[Operador 1]** Prueba **Cancelar recibo**: el Supervisor crea otro aviso N2b (P1 × 3); ábrelo en el aparato, captura 1 unidad y toca **Cancelar recibo** (rojo). | — | Diálogo «¿Cancelar este recibo?» / «Se pierde todo lo capturado. No se puede deshacer.» Al confirmar, vuelve al menú y **no** se crea ningún recibo en la web. | |
| 6.14 | **[Supervisor]** **Limpieza:** devuelve el cupo de R1 a su valor original. | — | — | |

---

## Libreto 7 — Recibir varios avisos juntos (aparato móvil)

**Objetivo:** con el aparato, seleccionar dos avisos del mismo dueño y recibirlos en una sola pantalla.
**Datos:** el **Supervisor** crea los avisos **N3** (ALM-DEPOT · AxisCare · PRUEBA-N3 · P2 × 6) y **N4** (PRUEBA-N4 · P3 × 4). Sin asignar, o asignados al Operador 1.
**Quién en el aparato:** Operador 1.

| # | Qué haces | Datos | Resultado esperado | ✔/✘ |
|---|---|---|---|---|
| 7.1 | **[Operador 1]** En el aparato: **Recibir**. Ve a «Ver lo que nadie tiene asignado» si no los asignaron. | — | Se ven N3 y N4. Con más de un documento a la vista aparece **Seleccionar varios**. | |
| 7.2 | **[Operador 1]** Toca **Seleccionar varios** y marca **N3** y **N4**. | — | Los dos quedan marcados. Aparece el botón **Recibir 2 seleccionados** y **Cancelar selección**. | |
| 7.3 | **[Operador 1]** Toca **Recibir 2 seleccionados**. | — | Una sola pantalla de recibo, con título «LLE-… + LLE-…». «Lo que dice el documento» lista P2 y P3. | |
| 7.4 | **[Operador 1]** Captura P2 × **6** y P3 × **4**. | — | Líneas capturadas: «6 × P2» y «4 × P3». Resumen «Esperado 10 · Recibido 10». | |
| 7.5 | **[Operador 1]** Toca **Confirmar recibo**; **Sincronizar ahora**. | — | Se envía. | |
| 7.6 | **[Supervisor]** En la web: **Recibo → Cargas**. | — | Aparece una **Carga RCM-…** con 2 documentos (N3 y N4), con los dos recibos **Completado**. Cada recibo lleva la etiqueta «Carga RCM-…». Los avisos N3 y N4 pasan a **Recibida**. | |
| 7.7 | **[Operador 1]** Acomoda las tareas en el aparato (**Acomodar**). | — | Ambos recibos pasan a **Acomodado**. | |
| 7.8 | **[Operador 1]** Prueba el rechazo por dueño distinto (**solo si la compañía tiene otro cliente; no hay en esta base, así que aquí no se puede probar**; solo si tienes un aviso de otro cliente): en **Seleccionar varios** intenta marcar un aviso de otro dueño. | — | El aviso sale atenuado o se rechaza: «Ese documento es de otro dueño que los de esta tanda. Termina los de la tanda para recibirlo.» | |

---

## Libreto 8 — Asignar y reasignar tareas con varios operadores (web y aparato)

**Objetivo:** comprobar que **cada operador ve y recibe lo suyo**, que el supervisor puede **asignar en la web** y **reasignar desde el aparato**, que «Tomar» funciona, y que dos operadores pueden trabajar a la vez sin pisarse.
**Reglas que se verifican (así está diseñado el sistema):**
- Cada operador ve primero **lo asignado a él**, y aparte **lo que nadie tiene asignado**.
- **Sin** el permiso de «ver todo», un operador **no ve lo asignado a otros**. **Con** él (el supervisor), sí lo ve, con el nombre de a quién está asignado.
- **Reasignar desde el aparato** solo lo puede hacer quien tenga el permiso de reasignar (el supervisor) y **necesita señal**.
- Escoger un documento **sin asignar** no lo asigna; queda a nombre de quien **confirma una cantidad** (o de quien pulsa **Tomar**).
- La asignación **no bloquea**: es una organización del trabajo, no una cerradura.

**Datos:** el **Supervisor** crea cinco avisos de llegada, todos de **AxisCare**, almacén **ALM-DEPOT**:

| Aviso | Referencia | Línea | Se asigna a |
|---|---|---|---|
| **T1** | PRUEBA-T1 | P1 × 6 | **Operador 1** |
| **T2** | PRUEBA-T2 | P2 × 6 | **Operador 2** |
| **T3** | PRUEBA-T3 | P3 × 6 | (nadie: «Sin asignar») |
| **T4** | PRUEBA-T4 | P1 × 5 · P2 × 5 · P3 × 5 | (se asigna en 8F) |
| **T5** | PRUEBA-T5 | P1 × 8 | **Operador 1** (se usa en 8E) |

> Si solo tienes **un aparato**, alterna entre los usuarios: **Bloquear** → entrar con el otro nombre y PIN. Cada vez que cambies de usuario, toca **Sincronizar ahora** para que el aparato baje lo que le toca a esa persona.

### 8A. Asignar en la web y ver quién ve qué

| # | Qué haces | Datos | Resultado esperado | ✔/✘ |
|---|---|---|---|---|
| 8.1 | **[Supervisor]** Crea T1, T2, T3, T4 y T5 en **Llegadas y salidas → Nuevo aviso** (datos de la tabla). | — | Cinco avisos **Esperada**. Anótalos en la hoja 1.5. | |
| 8.2 | **[Supervisor]** Pulsa **Asignar** en T1 → elige **Operador 1**. En T2 → **Operador 2**. En T5 → **Operador 1**. Deja T3 y T4 **sin asignar**. | — | La columna «Asignado a» de la lista muestra los nombres. T3 y T4 muestran vacío («Sin asignar»). | |
| 8.3 | **[Supervisor]** Activa el filtro **Solo los asignados a mí**. | — | No aparece ninguno (nada está asignado al supervisor). Desactiva el filtro. | |
| 8.4 | **[Operador 1]** En el aparato, toca **Sincronizar ahora** y abre **Mis tareas**. | — | «Por recibir (2)»: **T1** y **T5**, con «Llega {fecha}». **No** aparece T2. Botón «Ver lo que nadie tiene asignado (6)»: T3 y T4, más A3, M4, M5 y N2b, que los libretos 3, 4 y 6 dejaron sin asignar (si cerraste o asignaste alguno antes, el número baja en lo mismo). *Cómo se comporta:* el servidor manda al aparato todos los documentos del almacén; ocultar lo asignado a otros lo hace la app. | |
| 8.5 | **[Operador 1]** Toca el mosaico **Recibir**. | — | La tarjeta del menú está pintada en **azul** (hay algo asignado a él). En la lista, T1 y T5 dicen «Asignado a ti». Debajo, «Ver lo que nadie tiene asignado (6)» (T3, T4 y los cuatro que dejaron los libretos 3, 4 y 6). **T2 no se ve.** | |
| 8.6 | **[Operador 2]** Cierra la sesión del Operador 1 (**Bloquear**) y entra como Operador 2. **Sincronizar ahora**. Abre **Mis tareas**. | — | «Por recibir (1)»: solo **T2**. **No** aparecen T1 ni T5. «Ver lo que nadie tiene asignado (6)»: T3 y T4, más A3, M4, M5 y N2b. | |
| 8.7 | **[Supervisor]** En el aparato (como Supervisor): **Mis tareas**. | — | Aparece la sección «**Ver lo asignado a otras personas ({n})**» con T1, T2 y T5, cada una con «Asignado a: {nombre}». (Solo existe porque el supervisor tiene el permiso de «ver todo».) | |
| 8.8 | **[Operador 1]** (comprobación negativa) Vuelve a **Mis tareas** como Operador 1. | — | **No** aparece «Ver lo asignado a otras personas» ni el botón **Reasignar**. | |

### 8B. «Tomar» lo que nadie tiene asignado

| # | Qué haces | Datos | Resultado esperado | ✔/✘ |
|---|---|---|---|---|
| 8.9 | **[Operador 2]** En **Mis tareas** → «Ver lo que nadie tiene asignado (6)». | — | Ayuda: «Cualquiera puede tomarlos. Al tomar uno, queda asignado a ti.» Cada fila tiene el botón **Tomar**. | |
| 8.10 | **[Operador 2]** Toca **Tomar** en **T3**. | — | T3 pasa a «Por recibir» de Operador 2 («Asignado a ti»). «Ver lo que nadie tiene asignado» baja a (5): queda T4 (y A3, M4, M5 y N2b). | |
| 8.11 | **[Supervisor]** En la web, mira **T3** en la lista de avisos. | — | La columna «Asignado a» muestra al **Operador 2**. | |
| 8.12 | **[Operador 1]** Sincroniza y abre **Mis tareas** otra vez. | — | **No** se ve T3 (ahora es del Operador 2). «Ver lo que nadie tiene asignado (5)»: T4, A3, M4, M5 y N2b (T3 ya no). | |
| 8.13 | **[Operador 2]** Intenta **Tomar** un documento que **ya** tomó otra persona (hazlo sin sincronizar, con la lista vieja en pantalla: en el aparato del Operador 1 toma T4 y, en el del Operador 2, toca **Tomar** en T4 sin haber actualizado la lista). | — | El sistema responde: «Ese documento ya está asignado a otra persona; pídale a un supervisor que lo reasigne.» (409). Esto prueba que dos operadores **no pueden quedarse con el mismo documento**. Devuelve T4 a «Sin asignar» con el supervisor (web → **Asignar** → «Sin asignar»). | |
| 8.14 | **[Operador 2]** Prueba **Tomar** sin señal: pon el aparato en modo avión y toca **Tomar** en otro documento sin asignar. | — | No se puede: «Tomar» exige señal. Quita el modo avión. | |

### 8C. Reasignar desde el aparato (solo el supervisor)

| # | Qué haces | Datos | Resultado esperado | ✔/✘ |
|---|---|---|---|---|
| 8.15 | **[Supervisor]** En el aparato: **Mis tareas** → «Ver lo asignado a otras personas». Abre la fila de **T2** («Asignado a: Operador 2»). | — | La fila muestra el botón **Reasignar**. | |
| 8.16 | **[Supervisor]** Toca **Reasignar**. | — | Aparece la lista de personas (los operadores) y la opción **Sin asignar**. | |
| 8.17 | **[Supervisor]** Elige al **Operador 1**. | — | Confirmación de que se reasignó. En «Ver lo asignado a otras personas», T2 dice «Asignado a: Operador 1». | |
| 8.18 | **[Supervisor]** En la web, mira **T2** en la lista de avisos. | — | «Asignado a» muestra al **Operador 1**. | |
| 8.19 | **[Operador 1]** Sincroniza y abre **Mis tareas** / **Recibir**. | — | Ahora ve **T1, T2 y T5** como «Asignado a ti». | |
| 8.20 | **[Operador 2]** Sincroniza y abre **Mis tareas** / **Recibir**. | — | **T2 desapareció** de su lista (T3 sigue suyo). | |
| 8.21 | **[Supervisor]** Reasigna de nuevo **T2** y elige **Sin asignar**. | — | T2 queda sin dueño; ambos operadores lo ven en «Ver lo que nadie tiene asignado». Déjalo así o vuelve a asignarlo al Operador 2 para el siguiente paso. | |
| 8.22 | **[Supervisor]** Reasignar **sin señal**: modo avión, **Reasignar** una fila. | — | «Para reasignar hace falta señal.» Quita el modo avión. | |

### 8D. Dos operadores trabajando a la vez en documentos distintos

| # | Qué haces | Datos | Resultado esperado | ✔/✘ |
|---|---|---|---|---|
| 8.23 | **[Operador 1]** y **[Operador 2]** al mismo tiempo (cada uno en su aparato o por turnos): el Operador 1 recibe **T1** (P1 × 6) y confirma; el Operador 2 recibe **T3** (P3 × 6) y confirma. Cada uno **Sincroniza ahora**. | P1 × 6 · P3 × 6 | Cada recibo se manda sin interferir con el otro. | |
| 8.24 | **[Supervisor]** En la web, **Recibo**. | — | Dos recibos nuevos: el de T1 y el de T3, ambos **Completado**. Los avisos T1 y T3 pasan a **Recibida**. En los recibos de T1 y de T3 las tareas de acomodo nacen **sin asignar**: el sistema las asigna a quien las **inicia o completa**, no a quien confirmó el recibo. | |

### 8E. Dos operadores recibiendo partes del mismo documento

| # | Qué haces | Datos | Resultado esperado | ✔/✘ |
|---|---|---|---|---|
| 8.25 | **[Operador 1]** Recibe **T5** (P1 × 8): captura **4** y toca **Recibir una parte**. **Sincronizar ahora.** | 4 de 8 | En la web: recibo de T5 en **Descargando**, «Falta 4», «Tanda 1 · 4 u.». | |
| 8.26 | **[Operador 2]** (T5 está asignado al Operador 1) intenta recibir **T5**: en **Recibir** escribe su número o referencia **PRUEBA-T5**. | — | Según el diseño, **la asignación no bloquea**: puede abrir T5 y ver «Ya recibido de este documento: 4 de 8». **Si el aparato se lo impide, anótalo como hallazgo** (el diseño dice que no debería). | |
| 8.27 | **[Operador 2]** Si pudo abrirlo: captura **4** y toca **Recibir una parte** (o **Confirmar recibo** si es lo último). **Sincronizar ahora.** | 4 | En la web: «Tanda 2 · 4 u.», Recibido **8**, recibo **Descargando** (si fue «parte») o **Completado** (si fue «Confirmar recibo»). Las tareas de acomodo de cada tanda nacen **sin asignar** (se asignan a quien las inicia o completa). | |

### 8F. Repartir las tareas de acomodo entre dos operadores

**Datos:** aviso **T4** (P1 × 5 · P2 × 5 · P3 × 5), sin asignar.

| # | Qué haces | Datos | Resultado esperado | ✔/✘ |
|---|---|---|---|---|
| 8.28 | **[Operador 1]** Recibe **T4** completo en el aparato (3 líneas) y **Confirmar recibo**. **Sincronizar ahora.** | P1 × 5 · P2 × 5 · P3 × 5 | Se envía. | |
| 8.29 | **[Supervisor]** En la web abre el recibo de T4. Mira «Tareas de acomodo». | — | Tres tareas **Pendiente** (P1, P2, P3). Quedan **sin asignar** (no a nombre de quien confirmó); se asignan al iniciarlas o completarlas. | |
| 8.30 | **[Supervisor]** Asigna **la tarea de P2** al **Operador 2** (acción **Asignar** de esa tarea) y la de **P3** también al **Operador 2**. Deja **P1** al Operador 1. | — | La columna «Asignada a» muestra a cada uno. (Si la pantalla solo ofrece **Asignar todas**, úsala para el Operador 2 y luego reasigna P1 al Operador 1 con **Asignar** de esa tarea.) | |
| 8.31 | **[Operador 1]** Sincroniza y toca **Acomodar**. | — | Primero aparece **P1** («Asignada a ti»). Las de P2 y P3 **no** salen (o salen al final como «Asignada a otra persona»). | |
| 8.32 | **[Operador 2]** Sincroniza y toca **Acomodar**. | — | Aparecen **P2 y P3** («Asignada a ti»). P1 no sale entre las suyas. | |
| 8.33 | **[Operador 1]** Acomoda la de P1 (posición sugerida). **[Operador 2]** acomoda las de P2 y P3. | — | «Listo: …» en cada aparato. | |
| 8.34 | **[Supervisor]** En la web, mira el recibo de T4. | — | Las tres tareas **Completada**, cada una con quien la acomodó. El recibo pasa a **Acomodado**. | |
| 8.35 | **[Supervisor]** Prueba reasignar una tarea de acomodo **ya empezada**: crea un recibo nuevo pequeño, asigna una tarea al Operador 1 y, **antes** de que la acomode, reasígnala al Operador 2 desde la web. | — | La tarea pasa a la lista del Operador 2 al sincronizar y **desaparece** de la del Operador 1. | |

---

## Libreto 9 — Avisos de salida (web)

**Objetivo:** que el supervisor pida mercancía con un aviso de salida; ver cómo se reserva lo que hay y queda pendiente lo que falta; cambiar cantidades; cancelar; despachar desde la web.
**Requisito:** que el inventario de **P1, P2 y P3** ya esté acomodado (libretos 2 a 8).
**Pantalla:** **Almacén → Llegadas y salidas → pestaña Avisos de salida**.
**Quién:** Supervisor. (El permiso de crear avisos de salida es `exitnotice.create`.)

| # | Qué haces | Datos | Resultado esperado | ✔/✘ |
|---|---|---|---|---|
| 9.1 | **[Supervisor]** Pestaña **Avisos de salida** → **Nuevo aviso de salida**. | — | Modal con Almacén, Cliente dueño, Referencia, Fecha requerida, Destino, Notas y «Productos que se piden». Ayuda: «No se rechaza por falta de existencia: se reserva lo que hay y el resto queda pendiente. Sin precio: no es una venta.» | |
| 9.2 | **[Supervisor]** Intenta **Guardar** vacío. | — | «Escoja el cliente dueño de la mercancía.» y, solo si hay más de un almacén activo o no se eligió ninguno, el error de almacén (es texto del formulario web; con un solo almacén activo el sistema lo toma solo). No se guarda. | |
| 9.3 | **[Supervisor]** Llena el aviso **S1**. | Almacén **ALM-DEPOT** · Cliente **AxisCare** · Referencia **PRUEBA-S1** · Destino «Cliente de prueba, San Juan» · líneas **P1 × 5**, **P2 × 3** | — | |
| 9.4 | **[Supervisor]** Guarda. | — | «Aviso de salida SAL-… creado.» En la lista: estatus **Solicitado**, Pedido 8, **Despachado 0**. **Anótalo como S1.** | |
| 9.5 | **[Supervisor]** Abre la ficha de S1 (clic en la fila). | — | Título «Aviso de salida SAL-…». Columnas Producto, Lote, Pedido, **Reservado**, **Pendiente**, Despachado. Reservado = Pedido (hay existencia); Pendiente = 0. | |
| 9.6 | **[Supervisor]** Crea el aviso **S2** para ver el pendiente: Referencia **PRUEBA-S2**, línea **P3 × 500** (mucho más de lo que hay). | P3 = 500 | Mensaje «Aviso de salida SAL-… creado; 1 línea(s) con pendiente.» No hay error por falta de existencia. | |
| 9.7 | **[Supervisor]** Abre S2. | — | **Reservado** = lo que había de P3; **Pendiente** = el resto. *Cómo se comporta:* el aviso de salida reserva también mercancía que sigue en la posición de recepción R1 sin acomodar (al bajar la cantidad suelta lo de R1). La lista de avisos tiene el filtro **Solo con pendiente** (actívalo: aparece S2). | |
| 9.8 | **[Supervisor]** En S2, línea de P3: pulsa **Cambiar cantidad**. | Cantidad pedida **8** | Diálogo «Cambiar la cantidad de {sku}»; mensaje «Cantidad actualizada.» Si había lo suficiente: Pendiente = 0. | |
| 9.9 | **[Supervisor]** Crea **S3**: Referencia **PRUEBA-S3**, línea **P1 × 1000**. Abre la ficha y pulsa **Cerrar con faltante** en la línea de P1. | — | «La línea de {sku} se cerró con faltante.» La línea muestra la marca «Cerrada». **Ojo:** S3 reserva todo el P1 disponible y, cerrada la línea con faltante, esa reserva se conserva: el aviso sigue **Solicitado** con lo reservado (no pasa a Cancelado) y dejaría sin P1 a los libretos 10 y 11. | |
| 9.9b | **[Supervisor]** Para liberar el P1, **cancela S3**: **Cancelar aviso** en su fila. | — | «Aviso de salida cancelado.» S3 queda **Cancelado** y su reserva de P1 vuelve a estar disponible. (Alternativa: usar en S3 un producto o una cantidad que no necesites después.) | |
| 9.10 | **[Supervisor]** Crea **S4**: Referencia **PRUEBA-S4**, línea **P2 × 1**. Pulsa **Cancelar aviso** en su fila. | — | Diálogo «Cancelar el aviso de salida»: «Se cancela el aviso SAL-…: se libera lo que tenía reservado y se borra el pendiente. No se puede deshacer.» Al confirmar: «Aviso de salida cancelado.» Estatus **Cancelado**. | |
| 9.11 | **[Supervisor]** Asigna **S1** al **Operador 1** (**Asignar** en su fila; el aviso de salida usa el mismo mecanismo que el de llegada). | — | «Asignado a» muestra al Operador 1. | |
| 9.12 | **[Operador 1]** Despachar desde la web: en S1 pulsa **Despachar**. | — | Ventana «Despachar contra SAL-…»: «Se despachará todo lo reservado: 8 unidades en 2 líneas.» Botón **Despachar todo lo reservado**. Hay también **Ajustar cantidades**. | |
| 9.13 | **[Operador 1]** Pulsa **Ajustar cantidades**. En P2 escribe **0** (esa línea no sale) y deja P1 en **5**. Pulsa **Despachar**. | P1 = 5 · P2 = 0 | «Despacho … registrado.» (con el número que le asigne el sistema). Estatus de S1: **Despachado parcial**. «Despachado: 5». | |
| 9.14 | **[Operador 1]** Prueba el límite: vuelve a **Despachar** en S1 → **Ajustar cantidades** → en P2 escribe **4** (hay reservado 3). | P2 = 4 | Según dónde se haga: el formulario web dice «No puede despachar más de lo reservado.»; el servidor responde 409 «No se puede despachar más de lo reservado de <SKU> (<n>). Reserve primero el pendiente.» (aquí, de P2 con 3 reservados). Cualquiera de los dos es correcto. | |
| 9.15 | **[Operador 1]** Pon P2 en **3** y despacha. | P2 = 3 | Despacho registrado. S1 pasa a **Despachado**. En la ficha, sección «Despachos» lista los dos despachos. | |
| 9.16 | **[Supervisor]** En **Recolección y empaque → Por documento**, busca S1. | — | Aparece el aviso con «Sacado 8 de 8» y una o dos recolecciones **EMP-…** enlazadas. | |

---

## Libreto 10 — Despachar con el aparato móvil

**Objetivo:** despachar un aviso de salida con el aparato (completo y parcial), despachar varios juntos y probar el despacho sin documento.
**Datos:** el **Supervisor** crea en la web estos avisos de salida, del cliente **AxisCare** y almacén **ALM-DEPOT**, y los **asigna al Operador 1**:

| Aviso | Referencia | Líneas |
|---|---|---|
| **S5** | PRUEBA-S5 | P1 × 4 · P2 × 2 |
| **S6** | PRUEBA-S6 | P1 × 6 |
| **S7** | PRUEBA-S7 | P2 × 3 |
| **S8** | PRUEBA-S8 | P3 × 2 |

**Quién en el aparato:** Operador 1.

### 10A. Despachar un aviso completo

| # | Qué haces | Datos | Resultado esperado | ✔/✘ |
|---|---|---|---|---|
| 10.1 | **[Operador 1]** En el aparato, toca **Despacho**. | — | Pantalla única: campo «Número del aviso» (ayuda «Escanea o escribe el número del aviso (SAL-…), o toca uno de la lista.»), lista de avisos asignados («Por despachar: …», «requerido el …») y «Ver lo que nadie tiene asignado». Si la compañía no exige documento, también «Despachar sin documento». | |
| 10.2 | **[Operador 1]** Escribe el número de **S5** (**SAL-…**) y **Aceptar** (o tócalo en la lista). | — | Abre «Despachar aviso de salida». Lista «Falta por sacar» con P1 y P2. | |
| 10.3 | **[Operador 1]** Toca el renglón de P1 (o escanea / teclea su SKU en «Producto a sacar»). | — | Pide «Posición de donde sacas», mostrando la posición que reservó el sistema. | |
| 10.4 | **[Operador 1]** Escanea (o teclea) esa posición. | — | «Reservado: 4. Cantidad que sacas:» | |
| 10.5 | **[Operador 1]** Prueba el límite: escribe **9**. | 9 | Según dónde se haga: el aparato dice «No puedes sacar más de lo reservado (4).»; el servidor responde «No se puede despachar más de lo reservado de <SKU> (<n>). Reserve primero el pendiente.» Cualquiera de los dos es correcto. | |
| 10.6 | **[Operador 1]** Escribe **4**. | 4 | La línea queda en «Ya sacado» (con «Toca para deshacer»). | |
| 10.7 | **[Operador 1]** Repite con P2: posición y cantidad **2**. | 2 | «Listo: no quedan más posiciones. Toca Terminar.» | |
| 10.8 | **[Operador 1]** Toca **Terminar**. | — | Título «Terminar SAL-…», «2 posiciones · 6 piezas» y la ayuda «Se descuenta del inventario y se registra el despacho contra el aviso. Lo que no saques queda reservado.» | |
| 10.9 | **[Operador 1]** Toca **Despachar**. | — | «Despacho enviado: …» (o «Despacho guardado: se envía cuando haya señal.»). **Sincronizar ahora.** | |
| 10.10 | **[Supervisor]** En la web: abre S5. | — | Estatus **Despachado**. Sección «Despachos»: el despacho nuevo. Inventario: P1 − 4, P2 − 2. En «Recolección y empaque → Por documento» se ve la recolección **EMP-…** sin empacar. | |

### 10B. Despacho parcial

| # | Qué haces | Datos | Resultado esperado | ✔/✘ |
|---|---|---|---|---|
| 10.11 | **[Operador 1]** Abre **S6** (P1 × 6) en el aparato. Saca P1 con cantidad **4** (de 6) y toca **Terminar** → **Despachar**. | 4 de 6 | Despacho enviado. | |
| 10.12 | **[Supervisor]** En la web mira S6. | — | Estatus **Despachado parcial**; Despachado **4**; lo que no se sacó **sigue reservado** (Reservado 2). | |
| 10.13 | **[Operador 1]** En el aparato, abre S6 otra vez y saca los **2** restantes. | 2 | Al sincronizar, S6 pasa a **Despachado**. | |

### 10C. Despachar varios avisos juntos (recolección maestra)

| # | Qué haces | Datos | Resultado esperado | ✔/✘ |
|---|---|---|---|---|
| 10.14 | **[Operador 1]** En **Despacho**, toca **Seleccionar varios**. | — | Ayuda: «Toca los avisos y las órdenes de venta que salen juntos (mínimo 2, del mismo cliente). Se recoge todo en una sola ruta y queda una recolección maestra con un solo envío.» | |
| 10.15 | **[Operador 1]** Marca **S7** y **S8**. | — | Los dos marcados. (Uno de otro cliente saldría atenuado: «Es de otro cliente: una recolección maestra es de un solo cliente.» **Solo si la compañía tiene otro cliente; no hay en esta base, así que esa parte no se puede probar aquí.**) Botón **Despachar 2 seleccionados**. | |
| 10.16 | **[Operador 1]** Toca **Despachar 2 seleccionados**. | — | Banner «Recolección maestra · AxisCare». «Producto a sacar» sirve para cualquiera de los dos avisos. | |
| 10.17 | **[Operador 1]** Saca P2 × 3 (de S7) y P3 × 2 (de S8), cada uno escaneando producto, posición y cantidad. | — | Las líneas se marcan «Ya sacado». | |
| 10.18 | **[Operador 1]** Toca **Terminar** → **Despachar**. | — | «Recolección maestra … enviada.» (con señal). **Sincronizar ahora.** | |
| 10.19 | **[Supervisor]** En la web, **Recolección y empaque → vista Cargas**. | — | Aparece una **carga recolectada** con S7 y S8, en estatus **Recolectada**. | |

### 10D. Despacho sin documento (solo si la compañía no lo exige)

> En **Ajustes de la compañía → Operación**, la opción «El despacho exige documento» define si existe «Despachar sin documento». Si en la pantalla de Despacho **no** aparece ese botón, anota «no aplica: la compañía exige documento» y sigue.

| # | Qué haces | Datos | Resultado esperado | ✔/✘ |
|---|---|---|---|---|
| 10.20 | **[Operador 1]** En **Despacho** toca **Despachar sin documento**. | — | Pantalla «Despacho» con «Escanea el producto» (código de barras o SKU). | |
| 10.21 | **[Operador 1]** Escribe **Cantidad 2** y luego escanea P1; después «Escanea de qué posición sale». | P1 × 2 | La línea aparece en «Líneas recolectadas». Si escaneas primero sin cantidad: «Escribe la cantidad primero y luego escanea la posición.» | |
| 10.22 | **[Operador 1]** Toca **Completar despacho**. | — | Pide «¿Por qué sale sin entrega?» con los motivos: Muestra, Uso interno, Retiro del dueño, Retiro del cliente, Venta, Otro. Elige **Muestra**. (Exige el permiso `warehouse.issue`.) | |
| 10.23 | **[Operador 1]** Confirma. | — | «Despacho enviado a la cola». Tras sincronizar queda un despacho manual **DMA-…**. | |

---

## Libreto 11 — Recolección y empaque (web)

**Objetivo:** recolectar inventario, empacarlo para crear un envío, eliminar una recolección y recolectar documentos juntos.
**Pantalla:** **Almacén → Recolección y empaque** (pestaña «Recolecciones»; a la izquierda el panel «Recolección» y a la derecha la lista).
**Requisito:** inventario suficiente de P1, P2 y P3.
**Quién:** el **Operador 1** recolecta y elimina; el **Supervisor** empaca y crea los avisos de salida. (Empacar necesita `orders.create`; eliminar una empacada, `orders.cancel`.)

| # | Qué haces | Datos | Resultado esperado | ✔/✘ |
|---|---|---|---|---|
| 11.1 | **[Operador 1]** Abre la pantalla. | — | Título «Recolección y empaque». Pestañas «Recolecciones» y «Reabasto». Lista con las vistas «Por documento» (por omisión), «Cargas» y «Por movimiento». | |
| 11.2 | **[Operador 1]** En el panel «Recolección», elige el almacén. | **ALM-DEPOT** | Aparece la grilla «Líneas a recolectar» y la nota «Una recolección admite productos de un solo dueño. Sin posición ni lote, el sistema elige por FEFO.» | |
| 11.3 | **[Operador 1]** Agrega una línea: producto **P1**, cantidad **3**, posición «Automático (FEFO)». | — | El selector de posición solo ofrece posiciones con existencia de P1 y sugiere la primera. | |
| 11.4 | **[Operador 1]** Pulsa **Recolectar (bajar de inventario)**. | — | «Recolección EMP-0000N creada.» Estatus **Recolectada**. El inventario de P1 baja en 3. **Anótala como E1.** | |
| 11.5 | **[Operador 1]** Ve a la vista **Por movimiento**. | — | E1 aparece con su producto, cantidad y de qué posición salió. | |
| 11.6 | **[Operador 1]** Prueba un error: nueva recolección sin líneas, pulsa **Recolectar**. | — | «Indique al menos una línea a recolectar.» | |
| 11.7 | **[Operador 1]** Prueba existencia insuficiente: **P1 × 99999**. | — | «Inventario insuficiente de {sku} en {posición}: disponible …, solicitado 99999.» | |
| 11.8 | **[Operador 1]** Prueba dos dueños: agrega P1 y un producto de **otro dueño** en la misma recolección (en esta base solo hay un cliente, así que se mezcla P1 con el producto `LABEL`, que es propio de la compañía). | — | Error 400: «Una recolección solo puede tener productos de un mismo dueño.» | |
| 11.9 | **[Supervisor]** **Empacar** E1: en su fila (o ficha) pulsa **Empacar**. | — | Modal «Empacar EMP-…» con: Cliente del envío, Tipo de servicio, Consignatario («Del directorio» / «Nuevo»), Número de envío, Factura del cliente, Paquetes (Tipo, Descripción, Piezas, Peso kg) y Notas. | |
| 11.10 | **[Supervisor]** Llena el empaque. | Cliente **AxisCare** · un tipo de servicio · un consignatario del directorio (la lista «Del directorio» carga porque el rol Supervisor ya tiene `locations.read`) · **Factura en blanco** (AxisCare no asigna su número de factura: lo asigna Teikem, FCL-…) · 1 paquete: Piezas **3**, Peso **2** kg | Si escribes un texto en Factura, el sistema responde 400 «El número de factura lo asigna Teikem para este cliente; déjelo en blanco.» Déjalo en blanco. | |
| 11.11 | **[Supervisor]** Pulsa **Empacar y crear envío**. | — | «Empacada: se creó el envío {orden}.» (ORD-…, con su factura FCL-…, asignada por Teikem). E1 pasa a **Empacada**. Funciona porque el script de datos crea el contrato `PRUEBA-TARIFA-<id>` con tarifa fija de $10.00 STANDARD/BOX para AxisCare; sin él respondería 422 «No hay tarifa vigente para STANDARD/BOX; configure la tarifa en el contrato del cliente antes de confirmar.» El Operador (sin `orders.create`) recibe 403 «Falta el permiso 'orders.create'.» | |
| 11.12 | **[Supervisor]** Ve a **Envíos** y busca el envío creado. | — | Existe (ORD-…, estatus **Sometido**, con su factura FCL-…), con el consignatario y el paquete que pusiste. | |
| 11.13 | **[Supervisor]** Intenta **Eliminar** E1 (ya empacada). | — | Si el envío ya avanzó de estatus: «La orden de la recolección … ya avanzó a '…'; la recolección ya no se puede eliminar.» Si no avanzó, se elimina la recolección, el inventario regresa y el envío se **da de baja**: queda fuera de la lista de Envíos y su estatus sigue diciendo «Sometido» (**no** queda «Cancelado»). Requiere el permiso `orders.cancel`; el Operador recibe 403 «Falta el permiso 'orders.cancel'.» | |
| 11.14 | **[Operador 1]** Crea otra recolección **E2**: **P2 × 2** y **no la empaques**. En su fila pulsa **Eliminar**. | — | Diálogo «¿Eliminar la recolección EMP-…? El inventario vuelve a su posición original.» Al confirmar: «Recolección EMP-… eliminada.» El inventario de P2 vuelve a subir en 2. | |
| 11.15 | **[Supervisor]** **Recolectar juntos**: crea dos avisos de salida del mismo cliente (**S9**: P1 × 1; **S10**: P2 × 1). En **Por documento** pulsa **Recolectar juntos**. | — | Diálogo con la ayuda «Elija los documentos que salen juntos, en un solo envío. Deben ser del mismo cliente…». | |
| 11.16 | **[Supervisor]** Marca **S9** y **S10**. Pulsa **Recolectar juntos (2)**. | — | «Carga recolectada … creada.» La vista **Cargas** muestra la carga con los dos documentos y sus movimientos («de dónde salió»). | |
| 11.17 | **[Supervisor]** En la ficha de la carga pulsa **Empacar**. | — | Se arma **un solo envío** (ORD-…, con una sola factura FCL-…) para toda la carga de varios avisos. | |
| 11.18 | **[Supervisor]** **Eliminar** otra carga (crea S11 y S12 y recolécalos juntos primero). | — | «Se deshacen todas las recolecciones de …: el inventario vuelve a su posición y cada documento recupera su reserva.» | |
| 11.19 | **[Operador 1]** Mira la pestaña **Reabasto** (opcional). | — | Lista de tareas de reabasto y el botón «Correr reabasto». | |

---

## Libreto 12 — Numeración de los documentos del almacén y del envío (web; Lotes 250 a 253)

**Objetivo:** cambiar el patrón de los documentos del almacén (aviso de llegada y recolección y empaque), ver el ejemplo en vivo, provocar los errores a propósito, subir el siguiente número (y ver que no baja), restablecer, y probar el **formato propio de un cliente con `{consignee}`** y la **factura del cliente `FCL-`** al empacar.
**Pantalla:** **Sistema → Ajustes de la compañía → «Numeración»** y **Listas → Clientes y contratos → AxisCare → panel «Numeración»**. Manual: capítulo 58 y [L253](../manual/frontend/l253-numeracion.md).
**Requisito:** haber hecho los libretos 1 y 11 (hay avisos y envíos de AxisCare y un consignatario del directorio **con código**; si el consignatario no tiene código, ponle uno en **Listas → Consignatarios** antes de empezar y anótalo como **CCONS**). Los ejemplos suponen que hoy es el año **AAAA**, el mes **MM** y el día **DD**, y que **aa**, **mm** y **dd** son sus dos dígitos: cámbialos por la fecha real de la compañía (Puerto Rico por omisión).
**Quién:** el **Administrador** (rol TenantAdmin: tiene `admin.tenant` y `clients.update`; confirma su identidad con la contraseña genérica de 1.1 y, si el ambiente lo pide, el código MFA), el **Supervisor** (crea avisos de llegada y empaca) y el **Operador 1** (recolecta). **Este libreto cambia la numeración de la compañía de pruebas: restablece al terminar (pasos 12.16, 12.20 y 12.26).**

| # | Qué haces | Datos | Resultado esperado | ✔/✘ |
|---|---|---|---|---|
| 12.1 | **[Supervisor]** Intenta abrir **Sistema → Ajustes de la compañía**. | — | **Una de dos, y anótala:** (a) no ve «Ajustes de la compañía» (su rol no tiene `settings.view` ni `admin.tenant`); (b) si lo ve, la pestaña «Numeración» sale en **solo lectura**: campos apagados, sin «Guardar», sin «Restablecer» y sin ejemplo en vivo. **Nunca** debe poder guardar. | |
| 12.2 | **[Administrador]** Abre **Sistema → Ajustes de la compañía** y la pestaña **«Numeración»**. | — | Aviso «Los documentos ya creados conservan su número; el cambio vale para los nuevos.» Tablas por grupo. En «Compras»: **«Aviso de llegada»**; en «Almacén»: «Recibo», «Carga recibida», «Aviso de salida», **«Recolección y empaque»**, «Despacho manual»… (los que el módulo de la compañía permita). | |
| 12.3 | **[Administrador]** Mira las filas. | — | **«Aviso de llegada»**: «De fábrica: LLE-##### · admite {client}». **«Recibo»**: «De fábrica: REC-#####». **«Aviso de salida»**: «De fábrica: SAL-##### · admite {client}». **«Recolección y empaque»**: «De fábrica: EMP-##### · admite {client}» y la línea **«También es el número de empaque del envío.»** El ejemplo de cada fila es el siguiente número real y coincide con «Siguiente número». Anota el de «Aviso de llegada» como **NL0**. | |
| 12.4 | **[Administrador]** **Ejemplo en vivo:** en «Aviso de llegada» escribe el patrón y deja «Nunca». | `LLE-{yyyy}{MM}-###` | El ejemplo dice **`LLE-AAAAMM-` + 3 dígitos** con el siguiente número del contador de siempre (por ejemplo `LLE-AAAAMM-014` si NL0 era 14). Aparece el botón **«Usar «Cada mes»»** (el patrón lleva año y mes). Púlsalo: el reinicio queda en «Cada mes» y el ejemplo pasa a **`LLE-AAAAMM-001`** (el período nuevo empieza en 1). | |
| 12.5 | **[Administrador]** **Error, comodín desconocido:** patrón `LLE-{zz}-###`. | `{zz}` | «El comodín {zz} no existe. Use {yyyy}, {yy}, {MM}, {dd}, {HH}, {mm}, {ss}, {client} o {consignee}.» bajo el patrón (**HTTP 400**, campo `pattern`). | |
| 12.6 | **[Administrador]** **Error, reinicio sin año:** patrón `LLE-#####` y reinicio «Cada año». | — | «Para reiniciar cada año el patrón debe llevar {yyyy} o {yy}.» con **«Usar «Nunca»»** (**HTTP 400**, campo `resetPeriod`). | |
| 12.7 | **[Administrador]** **Error, cliente en un documento sin cliente:** en la fila **«Recibo»** escribe `REC-{client}-#####`. | — | «El documento «Recibo» no tiene cliente; no puede llevar {client}.» (**HTTP 400**). Descarta el cambio. | |
| 12.8 | **[Administrador]** **Error, consignatario en un documento sin consignatario:** en **«Aviso de llegada»** escribe `LLE-{consignee}-#####`. | — | «El documento «Aviso de llegada» no tiene consignatario; no puede llevar {consignee}.» (**HTTP 400**). | |
| 12.9 | **[Administrador]** **Error, demasiado largo:** en «Aviso de llegada» escribe `COMPRAS-DEL-ALMACEN1-{yyyy}{MM}{dd}{HH}{mm}{ss}-#####`. | — | «Con ese patrón el número queda de 41 caracteres (resuelto: COMPRAS-DEL-ALMACEN1-…-00001); el máximo es 40.» (**HTTP 400**). | |
| 12.10 | **[Administrador]** Vuelve a `LLE-{yyyy}{MM}-###` con reinicio **«Cada mes»** y pulsa **«Guardar»**. | — | Se abre **«Confirme su identidad»**; al confirmar: «Numeración de «Aviso de llegada» guardada.» La fila lleva **«Personalizado»** y el botón **«Restablecer»**. | |
| 12.11 | **[Supervisor]** Crea un aviso de llegada como en 1.4 a 1.8. | AxisCare · Referencia **PRUEBA-G1** · `P1 × 1` | El aviso sale **`LLE-AAAAMM-001`**. **Anótalo como G1.** El aviso NL0 y los de los libretos 1 a 8 **conservan** su `LLE-0000N`. | |
| 12.12 | **[Supervisor]** Crea otro. | **PRUEBA-G2** · `P1 × 1` | Sale **`LLE-AAAAMM-002`**. **Anótalo como G2.** | |
| 12.13 | **[Administrador]** **Siguiente número:** en «Aviso de llegada» escribe **10** en «Siguiente número» y pulsa **«Subir»**; confirma la identidad. | `10` | «El siguiente número de «Aviso de llegada» ahora es 10.» El ejemplo dice `LLE-AAAAMM-010`. | |
| 12.14 | **[Supervisor]** Crea otro aviso. | **PRUEBA-G3** · `P1 × 1` | Sale **`LLE-AAAAMM-010`** (se saltaron del 3 al 9 a propósito). **Anótalo como G3.** | |
| 12.15 | **[Administrador]** **Hacia abajo:** escribe **5**; luego **0**. | `5`, `0` | Con 5: «No puede ser menor que el siguiente actual (11).» y **no** aparece «Subir». Con 0: «Escriba un número entero de 1 o más.» **[Equipo técnico, opcional]** `PUT /api/v1/tenant/numbering/ASN/next-number` con `{"nextValue": 5}` → «El siguiente número no puede ser menor que el último emitido (LLE-AAAAMM-010).» **HTTP 409**. | |
| 12.16 | **[Administrador]** **Restablecer:** en «Aviso de llegada» pulsa **«Restablecer»**. | — | Diálogo «¿Restablecer «Aviso de llegada»?» con «Vuelve al patrón de fábrica LLE-##### y a reiniciar «Nunca». El consecutivo sigue donde iba y los documentos ya creados conservan su número.» Al confirmar: ««Aviso de llegada» volvió al patrón de fábrica.» (nombre entre comillas angulares). Patrón `LLE-#####`, sin «Personalizado»; «Siguiente número» muestra el contador de siempre (el de NL0, no el de G3). G1 a G3 siguen con su número. | |
| 12.17 | **[Supervisor]** Crea un aviso más. | **PRUEBA-G4** · `P1 × 1` | Sale `LLE-#####` con el número que seguía a NL0 (continúa donde iba antes del 12.10). **Anótalo como G4.** | |
| 12.18 | **[Administrador]** **Recolección y empaque:** en esa fila escribe `EMP-{yy}{MM}{dd}-###`, reinicio **«Cada día»**, **«Guardar»** y confirma. | — | «Numeración de «Recolección y empaque» guardada.» «Personalizado». | |
| 12.19 | **[Operador 1]** Recolecta como en 11.3 y 11.4. | **P1 × 1** | «Recolección EMP-aammdd-001 creada.» **Anótala como G5.** El número de empaque del envío que salga al empacarla es ese mismo. | |
| 12.20 | **[Administrador]** **Restablece «Recolección y empaque»** («Restablecer» y confirma). | — | Vuelve `EMP-#####`; las recolecciones ya creadas (G5) conservan su número. | |
| 12.21 | **[Administrador]** **Formato propio de un cliente:** **Listas → Clientes y contratos → AxisCare →** panel **«Numeración»**. Mira antes de escribir. | — | «¿Quién asigna el número de envío?» y «¿Quién asigna el número de factura?» en **«Teikem (automático)»**. «Comodines que acepta:» con `{yyyy}`, `{yy}`, `{MM}`, `{dd}`, `{HH}`, `{mm}`, `{ss}` y `{consignee}` (y la nota «{client} no se usa aquí: el consecutivo ya es de este cliente.»). Tres campos: **«Número de envío»**, **«Factura del cliente»** (no «Número de factura») y **«Número de paquete»**. Vacíos, dicen «Usa el patrón de la compañía: ORD-#####» y «Usa el patrón de la compañía: FCL-#####»; el paquete, «Sin formato propio: número del sistema (cliente + consignatario + fecha y hora + pieza).» | |
| 12.22 | **[Administrador]** **Errores del formato del cliente.** Escribe en «Número de envío», uno por uno: `AX-{client}-###`, `AX-{zz}-###`, `AX-{yyyy}` y `AX-ESTE-FORMATO-ES-DEMASIADO-LARGO-PARA-LA-COLUMNA-###`. | — | `{client}`: «El formato del cliente no puede llevar {client}: el número ya lleva el consecutivo propio de este cliente.» · `{zz}`: «El comodín {zz} no existe. Use {yyyy}, {yy}, {MM}, {dd}, {HH}, {mm}, {ss} o {consignee}.» · sin `#`: «El patrón debe incluir al menos un '#' para el consecutivo.» · más de 40 sin llaves: «El patrón no puede exceder 40 caracteres.» (**HTTP 400** al guardar; el mensaje sale bajo el campo y el ejemplo de abajo deja de dibujarse). | |
| 12.23 | **[Administrador]** Escribe un formato válido en «Número de envío» y guarda. | `AX-{consignee}-{yyyy}-###` | Bajo el campo: «Siguiente número: AX-CCONS-AAAA-NNN (con el consignatario CCONS)» (CCONS es el código del primer consignatario activo del cliente con código; NNN, el siguiente consecutivo de AxisCare). «Cambios guardados.» | |
| 12.24 | **[Supervisor]** **Empaca** como en 11.9 a 11.11 usando el consignatario **CCONS** del directorio. | AxisCare · factura en blanco | «Empacada: se creó el envío {orden}.» El **número de envío** es **`AX-CCONS-AAAA-NNN`** y la **factura del cliente** sale **`FCL-0000N`** (no `FAC-`; sigue el consecutivo de factura de AxisCare). En **Envíos**, la fila muestra `AX-CCONS-AAAA-NNN` bajo el conduce. El **conduce** no cambia (se arma con los códigos del cliente y del consignatario, la fecha y un secuencial del día; no es `CND-`). **Anota el número como G6 y la factura como G6F.** | |
| 12.25 | **[Supervisor]** **Consignatario sin código:** empaca otro envío con un consignatario **sin código** (si no tienes, salta el paso). | — | El número sale **`AX-AAAA-NNN`** (el separador sobrante se junta: no `AX--AAAA-NNN`). | |
| 12.26 | **[Administrador]** Vuelve al panel «Numeración» de AxisCare, **vacía** «Número de envío» y guarda. Luego abre **Sistema → Ajustes de la compañía → «Numeración» → grupo Transporte** (si el módulo de transporte está encendido). | — | El campo vuelve a decir «Usa el patrón de la compañía: ORD-#####» (con el consecutivo que seguía). En Transporte: **«Número de envío»** («De fábrica: ORD-##### · admite {consignee}») y **«Factura del cliente (del envío)»** («De fábrica: FCL-##### · admite {consignee}»); en «Siguiente número» ambos dicen **«Por cliente: cada cliente lleva su cuenta.»** y **no se pueden editar**. Los envíos ya creados (G6) conservan su número. | |
| 12.27 | **[Administrador]** **Revisión de idioma, tema y ancho:** inglés, oscuro y 360 px en la pestaña «Numeración» y en el panel del cliente. | — | Inglés: «Numbering», «Document, Pattern, Example, Restart the sequence, Next number, Actions», «Factory: LLE-#####», «Custom», «Restore»; en el cliente «Shipment number», «Client invoice», «Package number», «Accepted wildcards:». Los mensajes de error del servidor siguen en español (por diseño). 360 px: tarjetas, **sin scroll horizontal**. | |

## Libreto 13 — Consultar existencias y posiciones (web y aparato)

**Objetivo:** comprobar que **la misma existencia se ve igual** en la web y en el aparato: por producto (saldo por posición) y por posición (qué hay en ella), con lo que sale de «Sincronizar ahora» y sin señal.
**Pantallas:** web **Almacén → Kárdex de movimientos → pestaña Saldos** y **Almacén → Posiciones**; aparato **Consultar**.
**Requisito:** haber hecho los libretos 2 a 8 (hay P1, P2 y P3 acomodados) y haber corrido el script de datos (existen las posiciones **PRUEBA-B2** y **PRUEBA-B3**, vacías).
**Quién:** Supervisor (web) y Operador 1 (aparato; ve las cantidades porque su rol tiene `warehouse.count`).

| # | Qué haces | Datos | Resultado esperado | ✔/✘ |
|---|---|---|---|---|
| 13.1 | **[Supervisor]** En la web, **Almacén → Kárdex de movimientos → Saldos**. Filtra por **Producto** = P1. | P1 | Una fila por posición con columnas **Posición, En mano, Reservado, Disponible**. **Anota B1** = la posición con más P1 y sus tres cantidades (**En mano B1**, **Reservado B1**, **Disponible B1**). | |
| 13.2 | **[Supervisor]** **Almacén → Posiciones**: ubica la fila de B1. | B1 | En las columnas «Cantidad» y «Producto» sale P1 con la misma cantidad **En mano** de 13.1. En una posición con **varios** productos (por ejemplo `PRUEBA-B2` después del libreto 14) la columna dice «N productos» y ese enlace abre la ventana «Productos en {posición}» con SKU, Producto, Lote, En mano y Disponible. Una posición sin existencia sale «Vacía». | |
| 13.3 | **[Operador 1]** En el aparato toca **Sincronizar ahora** y luego **Consultar**. Toca **⌨**, escribe el SKU de P1 y **Aceptar**. | SKU de P1 | Título «Saldo por posición». Una fila por posición con **En mano** y **Disponible**; las cifras de B1 coinciden con 13.1. Abajo se ve «Al día». | |
| 13.4 | **[Operador 1]** Toca **Volver**, **Consultar** otra vez y escribe el código de **B1**. | B1 | Título «Qué hay en {B1}» con «N producto(s) en esta posición» y P1 con sus cantidades iguales a 13.2. | |
| 13.5 | **[Operador 1]** En «Buscar producto o lote» escribe un texto que no exista (por ejemplo `ZZZ`). | `ZZZ` | «Ningún producto coincide con «ZZZ».» | |
| 13.6 | **[Operador 1]** Consulta una posición **vacía**: `PRUEBA-B2`. | PRUEBA-B2 | «No hay productos en esta posición.» (en la web, **Almacén → Posiciones** la muestra «Vacía»; si abres sus productos: «Esta posición no tiene existencia ahora.») | |
| 13.7 | **[Operador 1]** Consulta un código que no existe. | `NOEXISTE-99` | «No hay un producto ni una posición con ese código.» | |
| 13.8 | **[Operador 1]** *(solo con aparato físico)* Pon el aparato en **modo avión** y consulta P1 otra vez. Quita el modo avión. | — | Sale la nota «Sin conexión o con señal débil: se muestran los datos del aparato.» con la hora de los datos («Datos del aparato de las {hora} (hace {n} min)»). | |
| 13.9 | **[Supervisor]** Después de los libretos 14 y 15, vuelve a repetir 13.1 y 13.3. | — | Web y aparato siguen coincidiendo con los movimientos nuevos (el aparato tras **Sincronizar ahora**). | |

---

## Libreto 14 — Transferir entre posiciones (web y aparato)

**Objetivo:** mover mercancía de una posición a otra **dentro del mismo almacén**, una vez desde la web y otra desde el aparato, y ver el mismo movimiento en las dos.
**Pantallas:** web **Almacén → Transferencias y ajustes → pestaña Transferencias → Transferir** (permiso `inventory.adjust`); aparato **Consultar → posición → Mover** (permiso `warehouse.transfer`, que el rol «PRUEBA Operador de almacén» sí trae).
**Datos:** producto **P1**, origen **B1** (libreto 13), destino **PRUEBA-B2** (vacía). Al final P1 queda como estaba (se mueve y se regresa).
**Quién:** Operador 1 (web y aparato).

### 14A. En la web

| # | Qué haces | Datos | Resultado esperado | ✔/✘ |
|---|---|---|---|---|
| 14.1 | **[Operador 1]** En la web, **Almacén → Transferencias y ajustes**. | — | Título «Transferencias y ajustes», pestañas «Ajustes» y «Transferencias» y los botones **Ajustar** y **Transferir**. | |
| 14.2 | **[Operador 1]** Pestaña **Transferencias** → **Transferir**. | — | Ventana «Transferencia de inventario» con, en este orden, Almacén de origen, Posición de origen, **Ítem** (el producto y lote que hay en esa posición; se busca por SKU, nombre o lote), Almacén de destino, Posición de destino, Cantidad y Notas. | |
| 14.3 | **[Operador 1]** Pulsa **Transferir** con todo vacío. | — | Bajo cada campo: «Seleccione el almacén de origen.», «Seleccione la posición de origen.», «Elija el ítem a transferir.», «Seleccione el almacén de destino.», «Seleccione la posición de destino.» y «La cantidad debe ser mayor que cero.» No se guarda. | |
| 14.4 | **[Operador 1]** Origen **ALM-DEPOT / B1**, ítem **P1**, destino **ALM-DEPOT / B1** (la misma), cantidad **2**. | misma posición | «El origen y el destino no pueden ser la misma posición.» (si el formulario lo dejara pasar, el servidor responde 400 «La posición de origen y la de destino son la misma.») | |
| 14.5 | **[Operador 1]** Cambia el destino a **PRUEBA-B2** y la cantidad a una mayor que lo disponible (**Disponible B1** + 1). | cantidad = Disponible B1 + 1 | «No puede transferir más de lo disponible en la posición ({qty}).» (el servidor, si llegara: 409 «Inventario insuficiente de {sku} en {posición}: disponible …, solicitado ….») | |
| 14.6 | **[Operador 1]** Cantidad **2**. **Transferir**. | 2 | «Transferencia registrada.» La fila nueva sale en la pestaña **Transferencias** (origen B1, destino PRUEBA-B2, 2). | |
| 14.7 | **[Supervisor]** **Kárdex de movimientos → Saldos**, producto P1. | — | B1 bajó en 2 y **PRUEBA-B2** tiene 2 (En mano y Disponible). El total de P1 no cambió. | |

### 14B. En el aparato

| # | Qué haces | Datos | Resultado esperado | ✔/✘ |
|---|---|---|---|---|
| 14.8 | **[Operador 1]** En el aparato, **Sincronizar ahora** → **Consultar** → escribe `PRUEBA-B2`. | PRUEBA-B2 | «Qué hay en PRUEBA-B2»: P1 con 2, y en la fila el botón **Mover**. | |
| 14.9 | **[Operador 1]** Toca **Mover**. | — | Pantalla «Transferir» con «Origen: PRUEBA-B2», el producto ya elegido y «Se puede mover: 2». | |
| 14.10 | **[Operador 1]** Escribe cantidad **3** (más de lo que hay). | 3 | «Solo se pueden mover 2 (lo reservado no se mueve).» | |
| 14.11 | **[Operador 1]** Cantidad **1** → **Siguiente**. Escanea (⌨) la posición de destino **PRUEBA-B2** (la misma). | 1 · PRUEBA-B2 | «El destino es la misma posición de origen.» | |
| 14.12 | **[Operador 1]** Escanea el destino **B1**. | B1 | Resumen «Mover 1 de {SKU de P1} de PRUEBA-B2 a B1» y el botón **Transferir**. | |
| 14.13 | **[Operador 1]** Toca **Transferir**. | — | Vuelve a Consultar; el movimiento se guarda en el aparato y se envía solo («Guardado en el aparato. Se envía solo en cuanto haya señal.»). **Sincronizar ahora**. Si el servidor lo rechazara saldría «El servidor no aceptó la operación». | |
| 14.14 | **[Operador 1]** Desde la web (**Transferencias y ajustes → Transferencias**) mira la lista. | — | Aparecen las dos transferencias: la de 14.6 (B1 → PRUEBA-B2, 2) y la del aparato (PRUEBA-B2 → B1, 1), esta última con el usuario **PRUEBA Operador 1**. | |
| 14.15 | **[Operador 1]** Deja P1 como estaba: en el aparato **Consultar → PRUEBA-B2 → Mover** el 1 que queda a B1. | 1 | Al sincronizar, PRUEBA-B2 queda vacía otra vez y B1 tiene lo de 13.1. | |
| 14.16 | **[Operador 1]** *(lo que el aparato no deja)* **Consultar** una posición de **cuarentena** (por ejemplo `PRUEBA-Q1`). Luego, desde otra posición con P1, **Mover** y elige como destino esa posición de cuarentena. | PRUEBA-Q1 | Las filas de una posición de cuarentena **no** traen el botón **Mover**. Al mandar el movimiento hacia ella, el servidor lo rechaza (422): «La posición {bin} es de cuarentena, en renta o de cross-dock: no se transfiere desde aquí (use Daño, Rentas o Cross-dock).» y el aparato muestra «El servidor no aceptó la operación» (la transferencia se deshace en el aparato). | |

---

## Libreto 15 — Ajustar la cantidad de una posición (web y aparato)

**Objetivo:** corregir la existencia de una posición con **motivo y nota obligatoria**, desde la web (`inventory.adjust`) y desde el aparato (`warehouse.adjust`, solo el Supervisor), y ver el mismo ajuste en el Kárdex.
**Pantallas:** web **Almacén → Transferencias y ajustes → Ajustes → Ajustar**; aparato **Ajustar** (mosaico del menú) o el botón **Ajustar** de una fila de **Consultar**.
**Datos:** producto **P3** en **B3** = la posición donde está P3 (anótala). El libreto sube y baja las mismas unidades: P3 queda como estaba.
**Quién:** Operador 1 (web), Supervisor (aparato). El Operador 1 **no** ve el mosaico «Ajustar» ni el botón de la fila (no tiene `warehouse.adjust`).

| # | Qué haces | Datos | Resultado esperado | ✔/✘ |
|---|---|---|---|---|
| 15.1 | **[Operador 1]** En el aparato mira el menú y **Consultar** una posición con P3. | — | **No** hay mosaico «Ajustar» y las filas traen **Mover** pero no **Ajustar**. | |
| 15.2 | **[Operador 1]** En la web, **Transferencias y ajustes → Ajustes → Ajustar**. | — | Ventana «Ajuste de inventario» con, en este orden, **Tipo de ajuste** (Subir / Bajar), Producto, Almacén, Posición, Cantidad, Motivo y Notas (obligatoria). | |
| 15.3 | **[Operador 1]** Con todo vacío, **Aplicar ajuste**. | — | «Elija si el ajuste sube o baja el inventario.», «Seleccione un producto.», «Seleccione un almacén.», «Seleccione una posición.», «Indique la cantidad del ajuste.», «Seleccione un motivo.» y «Escriba una nota que explique el ajuste.» No se guarda. Llena Producto P3, ALM-DEPOT, posición B3. | |
| 15.4 | **[Operador 1]** Tipo **Bajar**. Mira la ayuda y el motivo. | — | «Disponible en la posición: {n}». Los motivos que ofrece al bajar son Daño, Pérdida, Vencido, Faltante de compra y Otro (**Encontrado** no sale al bajar). **Defecto conocido (2026-12-04):** la lista ofrece también «Inventario físico», «Armado de kit» y «Desarmado de kit», motivos que asigna el sistema; si eliges uno, el servidor responde 400 «El motivo KIT_ASSEMBLY lo asigna el sistema.» Anótalo en el anexo C (gravedad: molesta). | |
| 15.5 | **[Operador 1]** Cantidad = disponible + 1. | — | «No puede bajar más de lo disponible en la posición ({qty}).» | |
| 15.6 | **[Operador 1]** Cantidad **1**, motivo **Pérdida**, **sin nota**, **Aplicar ajuste**. | 1 | «Escriba una nota que explique el ajuste.» | |
| 15.7 | **[Operador 1]** Nota «Prueba libreto 15». **Aplicar ajuste**. | — | «Ajuste registrado (-1).» La fila aparece en la pestaña **Ajustes**. P3 en B3 bajó en 1. | |
| 15.8 | **[Supervisor]** En el aparato, **Ajustar** (menú) → escanea B3 → escanea el SKU de P3. | B3 · P3 | Muestra «Posición {B3}», el SKU y «En el sistema: {n} · Disponible: {n}», con los botones **Subir (hay más)** y **Bajar (hay menos)**. | |
| 15.9 | **[Supervisor]** Toca **Subir (hay más)**, cantidad **1**, motivo **Encontrado**, **sin nota**, **Ajustar**. | 1 | «Escribe una nota que explique el ajuste.» | |
| 15.10 | **[Supervisor]** Escribe la nota «Prueba libreto 15 aparato» y toca **Ajustar**. | — | Diálogo «¿Ajustar la cantidad?»: «Subir 1 de {SKU} en {B3}: de {n} pasa a {n+1}.» Toca **Ajustar**. Sale «Listo: Subir 1 de {SKU} en {B3}.» y el aparato queda listo para otra posición. **Sincronizar ahora.** | |
| 15.11 | **[Supervisor]** Prueba bajar de más: otra vez **Bajar**, cantidad = disponible + 1. | — | «Solo se puede bajar hasta {qty} (lo reservado no sale).» | |
| 15.12 | **[Supervisor]** En la web, **Kárdex de movimientos → Kárdex**, producto P3, tipo Ajuste. | — | Dos movimientos de ajuste: −1 (motivo Pérdida, nota de 15.7, usuario PRUEBA Operador 1) y +1 (motivo Encontrado, nota de 15.10, usuario PRUEBA Supervisor de almacén). El saldo de P3 en B3 es el de antes de empezar. | |

---

## Libreto 16 — Daños (web y aparato)

**Objetivo:** reportar un daño desde el aparato y desde la web, mandarlo a **cuarentena**, y **resolverlo en la web** (dar salida o recuperar). Resolver un daño existe **solo en la web** (por diseño; ver la matriz).
**Pantallas:** web **Almacén → Productos e inventario → pestaña Daños**; aparato mosaico **Daño** (permiso `warehouse.damage`, que el Operador trae).
**Requisito:** el almacén tiene una posición de cuarentena (el script de datos crea **PRUEBA-Q1** si faltara). Producto **P2** con existencia en **B2'** (anota la posición donde está P2).
**Quién:** Operador 1 reporta; Supervisor resuelve. En la web la pestaña **Daños** vive dentro de **Almacén → Productos e inventario** (pestañas Productos, Categorías y Daños).

| # | Qué haces | Datos | Resultado esperado | ✔/✘ |
|---|---|---|---|---|
| 16.1 | **[Operador 1]** En el aparato toca **Daño**. | — | «¿Dónde se detectó el daño?» con **Se dañó en el almacén** y **Llegó dañado en un recibo**. | |
| 16.2 | **[Operador 1]** **Se dañó en el almacén** → escanea la posición de P2 → escanea P2. | posición de P2 · P2 | Pide «Cantidad dañada», «Causa» (Vino así, Accidente en el camino, Accidente en el almacén, Otra) y el destino (**Mandar a cuarentena** o **Dar salida**). | |
| 16.3 | **[Operador 1]** Cantidad **0** y avanza. | 0 | «Escribe una cantidad mayor que 0.» (si llegara al servidor: 400 «La cantidad dañada debe ser mayor que 0.») | |
| 16.4 | **[Operador 1]** Cantidad **1**, causa **Accidente en el almacén**, **Mandar a cuarentena**. | 1 | «{DAN-…}: enviado a cuarentena.» (anótalo como **D1**). | |
| 16.5 | **[Supervisor]** En la web: **Productos e inventario → pestaña Daños**. | — | D1 en la lista: Producto P2, Cantidad 1, Origen «Se dañó en el almacén», Estatus **En cuarentena**, Por **PRUEBA Operador 1**. En P2 la posición de origen bajó 1 y la de cuarentena tiene 1. | |
| 16.6 | **[Operador 1]** En el aparato, daño que **llegó en un recibo**: **Llegó dañado en un recibo** → número del recibo del libreto 5 (REC-…) → P1 → cantidad 1 → causa **Vino así** → **Dar salida**. | REC de N1 | Primero «¿A dónde va?» («Escoja el destino de lo que sale.»: Tirado, Devuelto al proveedor, Donado, Vendido como saldo): elige **Tirado**. Luego la confirmación «¿Dar salida de una vez?» / «Salen del inventario 1 de {sku}. No se puede deshacer.» Al confirmar: «{DAN-…}: salida registrada.» (anótalo como **D2**; esas unidades nunca entraron como buenas). | |
| 16.7 | **[Supervisor]** En la web, **Reportar daño**: origen **Se dañó en el almacén**, almacén ALM-DEPOT, producto P2, posición de P2, cantidad **1**, causa **Accidente en el almacén**, **Mandar a cuarentena**, «Posición donde queda» vacía. | 1 | «{DAN-…}: enviado a cuarentena.» (**D3**). Sin cuarentena en el almacén el servidor responde «El almacén no tiene una posición de cuarentena activa; cree una en una zona de tipo Cuarentena.» | |
| 16.8 | **[Supervisor]** En D1 pulsa **Recuperar** y elige una posición de **guardado** (PRUEBA-B2). | PRUEBA-B2 | «{DAN-…} recuperado.» Estatus **Recuperado**; PRUEBA-B2 tiene 1 de P2. Si eliges la de cuarentena o recepción: «La posición {código} está en una zona {tipo}; lo recuperado vuelve a una posición de guardado.» | |
| 16.9 | **[Supervisor]** En D3 pulsa **Dar salida** sin elegir destino. | — | «Indique a dónde va lo que sale (tirado, devuelto al proveedor, donado…).» | |
| 16.10 | **[Supervisor]** Elige destino **Tirado** y confirma. | Tirado | «{DAN-…}: salida registrada.» Estatus **Con salida**. P2 total bajó 1 (único cambio neto de este libreto). | |
| 16.11 | **[Supervisor]** Intenta resolver otra vez D1 (ya recuperado). | — | No hay botones de resolver; por API: «Solo se resuelve un daño que está en cuarentena.» (422). | |

---

## Libreto 17 — Despacho manual, sin documento (web y aparato)

**Objetivo:** sacar inventario **sin entrega** (muestra, uso interno…) con **motivo obligatorio**, desde el aparato y desde la web, y ver los dos documentos **DMA-** en la misma lista.
**Requisito:** en **Ajustes de la compañía → Operación**, «El despacho exige documento» en **Libre**. Si exige documento, la web muestra «La compañía exige despachar contra un documento…» con el enlace «Ir a Avisos de salida», y el aparato oculta **Despachar sin documento**: anota «no aplica» y pasa al libreto 18.
**Pantallas:** web **Almacén → Recolección y empaque** (interruptor «Despacho manual (sin entrega)» en el panel «Recolección»); aparato **Despacho → Despachar sin documento** (permiso `warehouse.issue`; el paso a paso del aparato es el 10D).
**Datos:** P1 × 1 y P2 × 1. **Efecto neto:** P1 baja 2 (DM1 se queda; DM2 se elimina). **Quién:** Operador 1.

| # | Qué haces | Datos | Resultado esperado | ✔/✘ |
|---|---|---|---|---|
| 17.1 | **[Operador 1]** Haz el 10D en el aparato (P1 × 2, motivo **Muestra**). | — | Despacho manual **DMA-…** (anótalo como **DM1**) tras sincronizar. | |
| 17.2 | **[Operador 1]** En la web, **Almacén → Recolección y empaque**; en el panel «Recolección» elige ALM-DEPOT y enciende **Despacho manual (sin entrega)**. | — | Ayuda «Baja el inventario sin entrega ni empaque: pide un motivo y genera un documento DMA.» Aparecen **Motivo** y **Nota**; el botón dice **Despachar (bajar de inventario)**. | |
| 17.3 | **[Operador 1]** Línea P2 × **1** y **sin motivo**. **Despachar (bajar de inventario)**. | — | «Indique el motivo del despacho manual.» | |
| 17.4 | **[Operador 1]** Motivo **Uso interno**, nota «Prueba libreto 17». **Despachar**. | — | «Despacho manual DMA-… registrado.» (**DM2**). En la lista sale con estatus **Despachado** y tipo «Despacho manual · Uso interno»; no tiene botón **Empacar**. | |
| 17.5 | **[Operador 1]** En la web, vista **Por movimiento** de la lista de recolecciones, filtro **Tipo** = «Despachos manuales». | — | DM1 («Despacho manual · Muestra», P1 ×2, hecho en el aparato) y DM2 («Despacho manual · Uso interno», P2 ×1). Las existencias de P1 y P2 bajaron en 2 y 1. **Defecto conocido (2026-12-04):** la columna «Cliente» dice «Propio» aunque el producto es de AxisCare (la ficha por API sí trae el dueño AxisCare); anótalo en el anexo C (gravedad: texto). | |
| 17.6 | **[Operador 1]** En el aparato, **Sincronizar ahora** y **Consultar** P2. | — | La existencia de P2 ya refleja el DM2 hecho en la web. | |
| 17.7 | **[Operador 1]** Elimina **DM2** en la web (icono de eliminar en su fila). | — | Diálogo «Eliminar despacho manual» / «¿Eliminar el despacho manual DMA-…? El inventario vuelve a su posición original.» Al confirmar: «Despacho manual DMA-… eliminado.» P2 vuelve a subir en 1. | |
| 17.8 | **[Operador 1]** Prueba pasarse: P1 × 99999 en el despacho manual de la web. | 99999 | «Inventario insuficiente de {sku} en {posición o almacén}: disponible …, solicitado 99999.» (409; no se consume número DMA). | |

---

## Libreto 18 — Recolectar y empacar con el aparato (gemelo del libreto 11)

**Objetivo:** hacer en el aparato lo que el libreto 11 hace en la web: recolectar y **empacar** (crea un envío) y verlo en **Recolección y empaque** y **Envíos**.
**Pantalla:** aparato **Despacho → Despachar sin documento → Empacar**. Exige `warehouse.pick` y `orders.create`: lo hace el **Supervisor** (el Operador 1 no tiene `orders.create`).
**Requisito:** el despacho no exige documento (libreto 17) y AxisCare tiene su contrato `PRUEBA-TARIFA-…` y al menos un consignatario con dirección (libreto 11).
**Datos:** P1 × 1.

| # | Qué haces | Datos | Resultado esperado | ✔/✘ |
|---|---|---|---|---|
| 18.1 | **[Supervisor]** En el aparato, **Despacho → Despachar sin documento**. Cantidad **1**, escanea P1 y su posición. | P1 × 1 | La línea sale en «Líneas recolectadas». Aparecen **Completar despacho** y **Empacar**. | |
| 18.2 | **[Supervisor]** Toca **Empacar**. | — | «¿A qué cliente se despacha?» con **Inventario propio** y los clientes. Elige **AxisCare**. | |
| 18.3 | **[Supervisor]** Elige el consignatario (la lista sale de lo ya sincronizado en el aparato). | uno del directorio | Pide los **Bultos** (por omisión 1) y muestra **Confirmar despacho**. Sin señal: «No se pudo consultar los consignatarios (necesita señal).» | |
| 18.4 | **[Supervisor]** **Confirmar despacho** y **Sincronizar ahora**. | — | «Despacho enviado a la cola». | |
| 18.5 | **[Supervisor]** En la web, **Recolección y empaque**. | — | Hay una recolección **EMP-…** nueva (anótala como **E4**) en estatus **Empacada**, con P1 × 1. | |
| 18.6 | **[Supervisor]** Abre **Envíos** y busca el envío de E4. | — | ORD-… estatus **Sometido**, con su factura **FCL-…**, el consignatario y 1 paquete. | |
| 18.7 | **[Operador 1]** Repite 18.1 a 18.4 en el aparato con su usuario. | — | Al sincronizar el servidor rechaza el empaque: Sincronización muestra el error «Falta el permiso 'orders.create'.» (403) y no se crea ni recolección ni envío; el inventario no se mueve. | |
| 18.8 | **[Supervisor]** Deja todo como estaba: elimina E4 en la web (**Eliminar**, libreto 11.13). | — | La mercancía vuelve a su posición; el envío se da de baja. | |

---

## Libreto 19 — Conteo cíclico (web y aparato)

**Objetivo:** abrir un conteo en la web, **contarlo con el aparato**, y **confirmarlo en la web** (el ajuste sale en el Kárdex); y a la inversa: un conteo abierto desde el aparato aparece en la web para revisarlo.
**Pantallas:** web **Almacén → Conteo cíclico** (permisos `warehouse.count.capture` y `warehouse.count`); aparato **Conteo**.
**Datos:** posición **B1** con P1 (libreto 13). Se cuenta una unidad **menos** de P1 y se confirma; luego se sube de nuevo con un ajuste para dejar P1 como estaba.
**Quién:** Supervisor crea y confirma (web); Operador 1 cuenta (aparato).

### 19A. Crear en la web, contar en el aparato, confirmar en la web

| # | Qué haces | Datos | Resultado esperado | ✔/✘ |
|---|---|---|---|---|
| 19.1 | **[Supervisor]** Web: **Almacén → Conteo cíclico → Nuevo conteo → Por posiciones**. Almacén ALM-DEPOT, **Posiciones** = B1. **Crear conteo**. | B1 | «Conteo {CC-…} creado con 1 línea(s).» (anótalo como **C1**). Estatus **Pendiente**, «0 de 1 líneas contadas», posición B1. | |
| 19.2 | **[Supervisor]** Intenta **Confirmar conteo y ajustar** sin contar. | — | El botón está apagado con «Faltan 1 línea(s) por contar.» | |
| 19.3 | **[Operador 1]** Aparato: **Sincronizar ahora** → **Conteo**. | — | Pantalla «Conteo» con «¿Cómo vas a contar?» (**Por posición** / **Por producto**) y el campo «Escanea la posición a contar». | |
| 19.4 | **[Operador 1]** Escanea (⌨) la posición **B1** (modo **Por posición**). | B1 | Se **retoma** el conteo que abrió el Supervisor y queda a nombre del Operador 1: «Retomaste el conteo {CC-…} de {B1}: ya llevas 0 de 1 contados.» Sale «Lo que se espera aquí» con P1 y su cantidad (el Operador 1 ve lo esperado porque su rol tiene `warehouse.count`; sin ese permiso el conteo es **a ciegas**: «Conteo a ciegas: no se muestran las cantidades del sistema.»). | |
| 19.5 | **[Operador 1]** Escanea P1; «Cantidad encontrada» = **Disponible B1 − 1**; **Agregar**. | menos 1 | Sale en «Contado aquí (1)» y la línea muestra «Esperado: {n}». | |
| 19.6 | **[Operador 1]** Toca **Terminar esta posición**. | — | «Conteo enviado. Puedes contar otra cosa; «Volver» te lleva a Inicio.» **Sincronizar ahora**. | |
| 19.7 | **[Supervisor]** En la web abre C1 (**Conteo cíclico**, pestaña **Por revisar**). | — | C1 con estatus **Contado**, «1 de 1 líneas contadas», línea P1: **Esperado** n, **Contado** n−1, **Varianza** −1, y «Cuenta: PRUEBA Operador 1». | |
| 19.8 | **[Supervisor]** Pulsa **Confirmar conteo y ajustar** → confirma. | — | «Conteo {CC-…}: Diferencia, 1 ajuste(s) en el Kárdex.» Estatus **Diferencia**. **Ver los ajustes en el Kárdex** muestra el ajuste −1 de P1 en B1 (tipo Ajuste, motivo «Diferencia de conteo», nota «Conteo {CC-…}»). Si intentas confirmar un conteo con menos de lo reservado: 409 «El conteo de {sku} en {bin} ({contado}) es menor que lo reservado ({reservado}); libere la reserva antes de reconciliar.» | |
| 19.9 | **[Supervisor]** Con el aparato (libreto 15, **Ajustar → Subir 1, Encontrado**) o la web (Ajustar → Subir) devuelve la unidad. | +1 | P1 en B1 vuelve a la cifra de 13.1. | |

### 19B. Conteo «de lo cambiado» y conteo por producto

| # | Qué haces | Datos | Resultado esperado | ✔/✘ |
|---|---|---|---|---|
| 19.10 | **[Supervisor]** Web: **Conteo cíclico → Conteo de lo cambiado**. | — | Ventana «Conteo de lo cambiado» con Almacén, Desde, Hasta, Zonas, «Incluir posiciones vacías» y la **Vista previa** («Ventana: … → …», «{n} movimiento(s) en la ventana», «Se crearán {n} conteo(s), uno por posición, con {lines} línea(s)»). | |
| 19.11 | **[Supervisor]** Elige ALM-DEPOT, deja la ventana por omisión y pulsa **Crear {n} conteo(s)**. | — | «Se crearon {n} conteo(s) de lo cambiado.» (una por cada posición que tuvo movimientos hoy: las de los libretos 13 a 18). Si lo repites enseguida: 400 «No hubo movimientos en ALM-DEPOT entre {desde} y {hasta}; no hay posiciones que contar.» (o «Las {n} posiciones con cambios ya tienen un conteo pendiente.»). | |
| 19.12 | **[Operador 1]** Aparato: **Sincronizar ahora** → **Conteo** → escanea la posición de uno de esos conteos (B1). | B1 | Se retoma ese conteo («Retomaste el conteo {CC-…} de {B1}…»). Cuenta lo mismo que dice «Esperado» y **Terminar esta posición**. | |
| 19.13 | **[Supervisor]** Los conteos de «lo cambiado» que no vas a contar se **eliminan** (para dejar libres las posiciones): en la lista de la web, icono **Eliminar el conteo {CC-…}**. | — | Diálogo «Eliminar conteo»: «¿Eliminar el conteo pendiente {CC-…}? Su tarea de conteo se cancela y la baja queda en la auditoría.» Al confirmar: «Conteo {CC-…} eliminado.» (un conteo ya terminado no se elimina: «Solo se elimina un conteo abierto; este ya se terminó de contar.», 422). El del 19.12 se confirma como en 19.8: estatus **Concordancia** («Conteo {CC-…}: Concordancia, sin ajustes.»). | |
| 19.14 | **[Operador 1]** Aparato: **Conteo → Por producto**; escanea P3. | P3 | «Escanea los productos uno por uno; todos van al mismo conteo.» Lista las posiciones donde el sistema dice que hay P3, cada una con un espacio para la cantidad (en blanco se toma como 0: «{n} posiciones en blanco se toman como 0.»). | |
| 19.15 | **[Operador 1]** Escribe en cada posición la misma cifra que el sistema y toca **Confirmar**. | — | El conteo se envía. En la web, **Conteo cíclico → Por revisar** muestra un conteo de origen **Por producto** en estatus **Contado** que el Supervisor confirma: **Concordancia** (sin ajustes). | |

---

## Matriz de cobertura web ↔ aparato

Cada función de almacén, en qué plataforma existe y en qué libreto se prueba. «—» = no existe en esa plataforma (por diseño, con su porqué en la nota). «Pasos» son los de la tabla del libreto.

| Función | Web (libreto) | Aparato (libreto) | Nota |
|---|---|---|---|
| Avisos de llegada: crear, editar, cancelar | 1 | — | Solo web: el aparato no crea ni edita avisos, los recibe. |
| Asignar y «Tomar» avisos de llegada y de salida | 1.10–1.11, 8A–8B, 9.11 | 8B (Tomar) | La web asigna, el aparato toma. |
| Reasignar | 8C (se comprueba en la web, 8.18) | 8C | Reasignar solo desde el aparato con permiso; en la web es «Asignar». |
| Recibir completo | 2 | 5 | Pareja completa. |
| Recibir por partes (tandas) | 3 | 6 | Pareja completa. |
| Recibir varios juntos (Cargas) | 4 | 7 | Pareja completa. |
| Acomodar (putaway) | 2.8–2.11, 3.7, 4.11 | 5.13–5.18, 6.7, 7.7, 8F | Pareja completa; 8F reparte entre dos operadores. |
| Recibo directo a posición | — (anexo D) | — (anexo D) | Necesita un almacén en modo «Directo» (Advance Solutions). |
| Avisos de salida: crear, cambiar cantidad, cancelar | 9 | — | Solo web: el aparato los despacha, no los crea. |
| Despachar un aviso de salida | 9.12–9.15 | 10A–10C | Pareja completa. |
| Recolección y empaque (crea envío) | 11 | 18 | Pareja completa. |
| Recolectar juntos (recolección maestra) | 11.15–11.18 | 10C | Pareja completa. |
| Despacho manual sin documento (DMA) | 17 | 10D, 17 | Pareja completa. |
| Consultar existencias y posiciones | 13 | 13 | Pareja completa. |
| Transferir entre posiciones | 14A | 14B | Pareja completa. |
| Ajustar cantidad | 15 | 15 | Web con `inventory.adjust`, aparato con `warehouse.adjust`. |
| Conteo cíclico | 19 | 19 | La web crea y confirma; el aparato cuenta. |
| Daños: reportar | 16 | 16 | Pareja completa. |
| Daños: dar salida y recuperar | 16.8–16.11 | — | Solo web: el aparato reporta; resolver es decisión de un supervisor. |
| Numeración de documentos | 12 | — | Solo web (configuración de la compañía). |
| Kits armados y de oferta | — | — | Solo web, sin libreto: se arma y desarma en la ficha del producto; el aparato no tiene kits. Pendiente de un libreto web propio. |
| Cruce de plataforma (cross-dock) | — | — | Solo web, sin libreto: citas y planes; el aparato no lo usa. Pendiente de un libreto web propio. |
| Almacenes, zonas y posiciones (alta, cupos, hojas) | 6 (cupo de R1), 13 | — | Solo web: es administración. |
| Órdenes de venta: despachar en el aparato | — | — | Necesita el módulo de Órdenes de venta; Advance Depot no lo trae. **No probado**, decisión de Luis. |
| Devoluciones de venta en el aparato | — | — | Necesita el módulo de Órdenes de venta y una devolución autorizada. **No probado.** |
| Recibir contra orden de compra | — | — | Necesita Compras y `purchasing.receive` (anexo D). **No probado.** |
| Registrar el aparato, PIN, compañía, almacén, bloquear, sincronizar | 1.4 (código de registro) | 1.4, 8 | El aparato es de uso exclusivo; la web solo crea el código. |

---

## Anexo A — Estatus que debes ver (referencia rápida)

| Qué | Estatus (en pantalla) | Cuándo |
|---|---|---|
| **Aviso de llegada** | Esperada · Recibida · Cancelada | Recibida al **confirmar** el recibo (no antes). |
| **Aviso de salida** | Solicitado · Despachado parcial · Despachado · Cancelado | «Con pendiente» es una marca, no un estatus. |
| **Recibo** | **Esperado** (sin líneas) | Recibo ciego/devolución solo con encabezado. |
| | **Descargando** | Con líneas; todo cuadra o **solo falta recibir**. Es el estatus de «estoy recibiendo y acomodando por partes». |
| | **Discrepancia** | Solo si algo trae **más** de lo esperado. Se quita sola al corregir. |
| | **Completado** | Confirmado sin diferencia. |
| | **Completado con diferencia** | Confirmado con faltante o sobrante. |
| | **Acomodado** | Se cerró la última tarea de acomodo. |
| **Tarea de acomodo** | Pendiente · En proceso · Completada | — |
| **Carga recibida (RCM)** | Abierta · Confirmada · Eliminada | — |
| **Recolección (EMP)** | Recolectada · Empacada · Eliminada | — |

**Regla que se verifica en el libreto 3:** una tanda **no cambia el estatus** del recibo; solo «Confirmar recibo» lo cierra.

## Anexo B — Mensajes de error que conviene provocar a propósito

| Dónde | Cómo provocarlo | Mensaje esperado |
|---|---|---|
| Nuevo aviso de llegada | Guardar vacío | «Indique el cliente dueño…» / «Indique al menos una línea.» (y «Elija el almacén.» solo si hay más de un almacén activo) |
| Aviso de llegada | Cantidad 0 | «La cantidad esperada debe ser mayor que cero.» |
| Aviso de llegada | Cancelar uno que ya tiene recibo abierto | «El aviso de llegada tiene un recibo abierto; elimínelo antes de cancelar.» |
| Recibo (tandas) | Bajar Recibido por debajo de lo confirmado | «No se puede dejar lo recibido por debajo de lo ya confirmado en tandas.» |
| Recibo | Eliminar un recibo con tandas | «El recibo ya tiene tandas confirmadas: no se puede eliminar.» |
| Recibir juntos | Elegir un solo documento | «Elija al menos dos documentos.» |
| Aparato, Recibir | Producto que el aviso no trae | «Ese producto ({sku}) no está en {doc}: solo se recibe lo que dice el documento.» |
| Aparato, Recibir | Capturar más de lo que cabe en staging | «Lo capturado (N) no cabe en el staging (libre: M). Reciba una parte y acomode antes de seguir.» |
| **Aparato / web, Tomar** | **Tomar un documento que otra persona ya tomó** | **«Ese documento ya está asignado a otra persona; pídale a un supervisor que lo reasigne.»** |
| **Aparato, Reasignar** | **Reasignar sin señal** | **«Para reasignar hace falta señal.»** |
| **Asignación** | **Asignar a alguien que no es miembro activo** | **«El usuario no es miembro activo de la compañía.»** |
| Aviso de salida | Despachar más de lo reservado | «No puede despachar más de lo reservado.» (formulario) o 409 «No se puede despachar más de lo reservado de <SKU> (<n>). Reserve primero el pendiente.» (servidor) |
| Aviso de salida | Cancelar uno ya despachado | «Solo se puede cancelar un aviso de salida solicitado que no se haya despachado.» |
| Aparato, Despacho | Sacar más de lo reservado | «No puedes sacar más de lo reservado ({qty}).» |
| Recolección | Existencia insuficiente | «Inventario insuficiente de {sku} en {posición}: disponible …, solicitado ….» |
| Recolección | Dos dueños | «Una recolección solo puede tener productos de un mismo dueño.» |
| Numeración (12.5) | Comodín desconocido en el patrón | «El comodín {zz} no existe. Use {yyyy}, {yy}, {MM}, {dd}, {HH}, {mm}, {ss}, {client} o {consignee}.» (400) |
| Numeración (12.6) | Reiniciar cada año sin `{yyyy}` o `{yy}` | «Para reiniciar cada año el patrón debe llevar {yyyy} o {yy}.» (400) |
| Numeración (12.7) | `{client}` en el recibo | «El documento «Recibo» no tiene cliente; no puede llevar {client}.» (400) |
| Numeración (12.8) | `{consignee}` en el aviso de llegada | «El documento «Aviso de llegada» no tiene consignatario; no puede llevar {consignee}.» (400) |
| Numeración (12.9) | Patrón que resuelve a más de 40 | «Con ese patrón el número queda de 41 caracteres (resuelto: …); el máximo es 40.» (400) |
| Numeración (12.15, API) | Bajar el siguiente número | «El siguiente número no puede ser menor que el último emitido (LLE-AAAAMM-010).» (409) |
| Numeración (12.22) | `{client}` en el formato del cliente | «El formato del cliente no puede llevar {client}: el número ya lleva el consecutivo propio de este cliente.» (400) |

## Anexo C — Registro de hallazgos (llénalo mientras pruebas)

| # | Libreto y paso | Qué esperaba | Qué pasó (con captura) | Gravedad (bloquea / molesta / texto) |
|---|---|---|---|---|
| 1 | | | | |
| 2 | | | | |
| 3 | | | | |

## Anexo D — Qué este libreto **no** prueba (y por qué)

- **Productos con lote o serie** y **unidades dañadas**: tienen sus propios campos («Lote y series», «Vinieron unidades dañadas»). Conviene un libreto aparte.
- **Recibos contra orden de compra**: exigen el módulo de Compras y el permiso `purchasing.receive`; el rol «Operador de almacén» no los tiene.
- **Recibo directo a posición** (almacenes de modo «Directo», como Advance Solutions): cada línea lleva su posición destino y no hay tareas de acomodo ni tandas. Si quieres probarlo, usa un almacén en ese modo.
- **Recibo y despacho exigiendo documento**: en **Ajustes de la compañía → Operación** puedes cambiar «El recibo exige documento» y «El despacho exige documento»; con eso cambian los botones «Recibo ciego» y «Despachar sin documento».
- **Conteo a ciegas** (sin el permiso `warehouse.count`): los dos roles de prueba lo traen, así que el libreto 19 cuenta «informado». Para probar a ciegas hay que darle a un usuario un rol sin `warehouse.count`; en ese caso el aparato avisa «Conteo a ciegas: no se muestran las cantidades del sistema.» y pide recontar si no coincide («No coincide con lo esperado. Vuelve a contar y acepta de nuevo.»).
- **Productos con lote o serie** en transferencias, ajustes, daños y conteos (el aparato los rechaza con «lleva número de serie: por ahora se hace desde la web»).
- **Asignación de órdenes de venta y de compra** en el aparato: el libreto 8 usa avisos de llegada y de salida; las órdenes siguen la misma lógica pero no se prueban aquí.

## Anexo E — Si algo no sale como dice el libreto

1. **No ves «Descargando»** sino «Recibiendo»: la base no tiene aplicada la actualización del 2026-10-21 (`db-update`). Avisa al equipo técnico.
2. **El aparato no recibe/despacha lo que acabas de crear en la web:** toca **Sincronizar ahora** en el menú.
3. **El aviso no aparece en «Recibir» del aparato:** puede estar asignado a otra persona (y tú no tienes el permiso de ver todo) o ya tener un recibo; revisa en la web su columna «Asignado a» y «Recibo».
4. **No aparece el botón «Recibir una parte»:** solo existe con un documento, en almacenes con acomodo y sin modo directo.
5. **No aparece la advertencia de staging lleno:** ninguna posición de staging tiene cupo máximo configurado.
6. **No ves un botón de la web (Empacar, Asignar, Cancelar…):** falta el permiso del usuario (ver la sección 1.2).
7. **El Supervisor no ve «Ver lo asignado a otras personas» ni «Reasignar» en el aparato:** le faltan los permisos `warehouse.app.viewall` y `warehouse.app.reassign` (el de reasignar exige el de ver todo). Se dan en **Sistema → Roles y usuarios**.
8. **Un operador ve cosas que no le tocan** (T2 estando asignado a otro): verifica que su rol no tenga `warehouse.app.viewall`. Si no lo tiene y aun así lo ve, es un hallazgo: anótalo.
