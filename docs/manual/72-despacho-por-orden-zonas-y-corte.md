# 72 — Despacho por orden: zonas con hora de corte y día de despacho

<!-- kemi:staff -->

Lote 263 (2026-12-09). Es la base del **despacho por orden** (Lotes 263 a 265). Este lote trae lo del servidor:

1. El **modo de despacho** de la compañía: **por lotes** (como hasta hoy) o **por orden**.
2. La **hora de corte** de cada nivel de zona (Isla a las 11:00; Metro sin corte).
3. La **zona de despacho forzada** del cliente.
4. La **zona** y el **día de despacho** de cada orden de venta, con «Sale hoy» / «Sale después».
5. Con la **exigencia de documento** encendida, la recolección libre también se bloquea.

El tablero de despacho y el documento de despacho son del Lote 264; la pistola en modo por orden, del Lote 265. Las zonas de despacho están en el capítulo [05](05-trips-y-rutas.md), los niveles de zona (Lote 129) en el [04](04-flota-choferes-mantenimiento.md) y las órdenes de venta en el [18](18-ordenes-de-venta.md).

## 1. Qué es y para quién

- **La administración de la compañía**: escoge el modo de despacho y la hora de corte de cada nivel.
- **Ventas y la oficina**: ven en cada orden a qué zona va y qué día sale, y filtran la lista por nivel o zona.
- **Clientes con zona fija** (por ejemplo, uno que siempre se manda con la ruta de la Isla): se les pone una **zona forzada** en su ficha.
- **El almacén**: con el modo por orden trabaja primero lo que **sale hoy** (Lotes 264 y 265).
- **Soporte**: las secciones 11 y 12 dicen qué mensaje sale y qué hacer.

La zona y el día se calculan **siempre**, en los dos modos de despacho: cambiar de modo no recalcula nada.

## 2. Permisos y módulo

| Qué | Permiso | Módulo |
|---|---|---|
| Cambiar el modo de despacho (`PUT /api/v1/tenant/settings`) | `admin.tenant` | (Ajustes de la compañía) |
| Poner o quitar la hora de corte de un nivel (`PATCH /api/v1/zone-groups/{id}`) | `fleet.manage` | `CATALOG` |
| Poner o quitar la zona forzada del cliente (`PATCH /api/v1/clients/{id}/profile`) | `clients.update` | (Clientes) |
| Ver la zona y el día en la lista y en la ficha de la orden | `sales.view` | `SALES_ORDERS` |
| «Asignar zona» (`POST /api/v1/dispatch-zones/assign-orders`) | `fleet.manage` | `LTL_GROUND` |

**No hay permisos nuevos** ni estatus nuevos en este lote. Sin el permiso, el API responde 403 «No tiene permiso para esta acción.» aunque el botón no se vea.

## 3. El modo de despacho de la compañía

### 3.1 Cómo se cambia

En **Ajustes de la compañía → Operación → Ventas**, «Modo de despacho» (`salesDispatchMode` en `PUT /api/v1/tenant/settings`):

| Valor | Qué significa |
|---|---|
| `BATCH` (por lotes) | Como hasta hoy: el almacén recolecta varias órdenes juntas. Es el valor **por omisión** de toda compañía. |
| `ORDER` (por orden) | El almacén trabaja cada orden por separado, en el orden del tablero (sección 6.3). |

- Se acepta en mayúsculas o minúsculas (` order ` se guarda como `ORDER`). Otro valor da 400 «El modo de despacho debe ser BATCH (por lotes) u ORDER (por orden).» en `errors.salesDispatchMode`.
- Guardar otros ajustes sin el campo no lo cambia. El cambio queda en la bitácora de la compañía.

### 3.2 Qué cambia en cada modo

En este lote el modo solo **se guarda y se muestra** (`GET /api/v1/tenant/settings` → `salesDispatchMode`). El tablero «Sale hoy» / «Sale después» (Lote 264) y la pistola que muestra solo las órdenes listas para despachar (Lote 265) lo leen. La zona, el día de despacho y la exigencia de documento funcionan igual en los dos modos.

## 4. Niveles con hora de corte

### 4.1 Cómo se pone

En **Flota → Zonas de despacho**, panel **Niveles de zona** (o `PATCH /api/v1/zone-groups/{id}`):

- `cutoffTime`: la hora de corte en formato **HH:mm** (de 00:00 a 23:59; también se acepta `9:30`). Otro formato da 400 «La hora de corte debe tener el formato HH:mm (de 00:00 a 23:59).» en `errors.cutoffTime`. También se puede mandar al **crear** el nivel.
- `clearCutoff: true`: quita la hora de corte (el nivel queda **sin corte**, como Metro).
- Sin ninguno de los dos, la hora no cambia. La respuesta trae `cutoffTime` («11:00» o `null`).

Cambiar la hora de corte **no mueve** el día de las órdenes ya solicitadas: vale para las que se soliciten después.

### 4.2 Isla a las 11:00 (una sola vez)

Al aplicar la actualización de la base, el nivel con código **`ISLA`** de cada compañía que no tenía hora de corte quedó a las **11:00**. Esto se hace **una sola vez** (marca `L263_ISLA_CUTOFF`): si después alguien quita o cambia el corte de ISLA, la actualización no lo vuelve a poner. Metro y los demás niveles quedan sin corte.

## 5. La zona de la orden de venta

### 5.1 Cómo se calcula

Se revisa en este orden y gana la primera que aplica:

| Paso | Regla | Zona |
|---|---|---|
| 1 | La orden es de **recogida** (el cliente la recoge) | Sin zona (no sale camión) |
| 2 | El cliente tiene **zona forzada** y esa zona está activa | La zona forzada |
| 3 | La orden tiene **consignatario** | La del código postal del consignatario y, si no hay, la de su pueblo (la misma resolución de los envíos, capítulo 05) |
| 4 | Sin consignatario, código postal o pueblo ambiguo (lo cubren dos zonas) o sin zona que lo cubra | Sin zona |

La orden guarda la zona (`dispatchZoneCode`, `dispatchZoneName`); el **nivel** (`zoneGroupCode`) y su hora de corte (`zoneGroupCutoffTime`) se leen de la zona en vivo. `dispatchZoneForced` dice si la zona salió de la zona forzada del cliente.

### 5.2 Cuándo se calcula

| Momento | Qué pasa con la zona | ¿Y el día de despacho? |
|---|---|---|
| Crear la orden (borrador) | Se calcula | No tiene (se fija al solicitar) |
| Editar el borrador (cliente, consignatario, entrega o recogida) | Se vuelve a calcular | No tiene |
| **Solicitar** (o autorizar una orden detenida por vencido) | Se vuelve a calcular con las zonas de ese momento | **Se fija** (sección 6) |
| Modificación de una orden solicitada que cambia el consignatario o la entrega/recogida (capítulo 57) | Se vuelve a calcular | **No se mueve** |
| «Asignar zona» en Zonas de despacho (sección 8) | Se vuelve a calcular en las solicitadas y despachadas en parte | **No se mueve** |

### 5.3 Zona forzada del cliente

En la ficha del cliente, panel de datos (`PATCH /api/v1/clients/{id}/profile`):

- `forcedDispatchZoneCode`: el código de una zona de despacho **activa** de la compañía (sin distinguir mayúsculas). Si no existe o está inactiva: 400 «La zona de despacho «{código}» no existe o está inactiva.» en `errors.forcedDispatchZoneCode`.
- `clearForcedDispatchZone: true` o un código vacío: la quita (sus órdenes vuelven a tomar la zona del consignatario).
- La ficha (`GET /api/v1/clients/{id}`) trae `forcedDispatchZoneCode`, `forcedDispatchZoneName` y `forcedDispatchZoneIsActive`.
- Si la zona forzada se **inactiva** después, se ignora al calcular (vale la del consignatario) y guardar el perfil con la misma zona no falla.
- Las órdenes ya solicitadas conservan su zona hasta «Asignar zona». El cambio queda en la bitácora del cliente.

## 6. El día de despacho

### 6.1 La regla

El día se mide contra el momento de **solicitar** la orden (o de **autorizarla**, sección 6.4), en la **zona horaria de la compañía**:

| Caso | Sale |
|---|---|
| Orden sin zona (recogida, sin consignatario o sin zona que la cubra) | El mismo día de la solicitud |
| Zona de un nivel **sin hora de corte** (Metro) | El mismo día de la solicitud, aunque sea tarde o fin de semana |
| Nivel con corte (Isla, 11:00) y solicitada **hasta las 11:00:00 inclusive** en un día hábil | Ese mismo día |
| Nivel con corte y solicitada **después** del corte (11:00:01 en adelante) | El **siguiente día hábil** |
| Nivel con corte y solicitada en un día **no hábil** (sábado, domingo o feriado), aunque sea antes del corte | El siguiente día hábil |

Los **días hábiles** son los de la compañía (Ajustes de la compañía: días de trabajo de la semana y feriados, también los que se repiten cada año). Ejemplos con Isla a las 11:00 y lunes a viernes: miércoles 10:59 → miércoles; miércoles 11:30 → jueves; viernes 12:00 → lunes; jueves 15:00 con viernes feriado → lunes.

La orden guarda la fecha (`dispatchDate`). `afterCutoff` es verdadero cuando la orden sale un día **después** del que se solicitó (pasó el corte, o se solicitó en un día no hábil).

### 6.2 «Sale hoy» y «Sale después»

Solo en las órdenes **solicitadas** o **despachadas en parte**, `dispatchDay` dice en qué columna van:

- `TODAY` («Sale hoy»): su día de despacho es hoy o ya pasó (o no tiene: órdenes de antes de este lote).
- `LATER` («Sale después»): su día es de mañana en adelante.

Lo que no se despachó pasa **solo** a «Sale hoy» al día siguiente: no hay trabajos programados ni hay que mover nada. En borradores, despachadas y canceladas `dispatchDay` viene vacío. No hay «mover de día» manual.

### 6.3 Orden del tablero

El tablero (Lote 264) y la pistola (Lote 265) ordenan así: **urgentes** primero; luego el **día de despacho** (el más antiguo primero; las de antes del lote, sin día, al principio); luego la **hora de solicitud**; luego el **número** de la orden.

### 6.4 Órdenes detenidas por vencido

Una orden detenida por facturas vencidas (capítulo 70) no tiene día mientras espera. Cuando alguien la **autoriza**, la orden se solicita en ese momento y el día cuenta **desde la autorización**, no desde que se creó: una orden armada el lunes y autorizada el miércoles a las 10:00 sale el miércoles (con Isla a las 11:00).

## 7. Lista de órdenes de venta: columnas y filtros

`GET /api/v1/sales-orders` trae en cada fila `dispatchZoneCode`, `zoneGroupCode`, `dispatchDate`, `dispatchDay` y `afterCutoff`; la ficha (`GET /api/v1/sales-orders/{id}`) trae además `dispatchZoneName`, `zoneGroupCutoffTime` y `dispatchZoneForced`.

Filtros nuevos (repetibles):

| Filtro | Qué trae |
|---|---|
| `zoneGroupIds` | Órdenes cuya zona es de esos niveles |
| `zoneIds` | Órdenes de esas zonas |
| `noZone=true` | Órdenes sin zona |

Los tres son **un solo filtro** «a dónde va»: entra la orden que cumpla **cualquiera** de ellos (por ejemplo, «Metro o sin zona»). Con los demás filtros (estatus, cliente, fechas…) se combinan con «y». El nivel es el de la zona **hoy**.

## 8. «Asignar zona» también para las órdenes de venta

En **Flota → Zonas de despacho → Niveles de zona → Recalcular zonas** (antes «Asignar zona a los envíos»; el panel «Envíos sin zona» conserva ese botón, que hace lo mismo) (`POST /api/v1/dispatch-zones/assign-orders`, con `all=true` para todas) además de los envíos se recalcula la zona de las órdenes de venta **solicitadas** y **despachadas en parte** (sin zona, o todas con `all=true`), con la misma regla de la sección 5.1. **El día de despacho no se toca.** La respuesta suma `salesOrdersExamined`, `salesOrdersAssigned` y `salesOrdersUnresolved`. Sirve después de crear una zona nueva o de cambiar sus miembros, y para darle zona a las órdenes de antes de este lote.

## 9. La exigencia de documento bloquea la recolección libre

Con «El despacho exige documento» (Ajustes → Operación, capítulo 06) en cualquier valor distinto de **Libre**, además del despacho manual ahora también se bloquean la **recolección libre** (`POST /api/v1/pick-batches`) y **recolectar y empacar** (`POST /api/v1/pick-batches/collect-and-pack`), con 409 y un mensaje según el valor:

| Exigencia | Mensaje (409) |
|---|---|
| `SALES_ORDER` (orden de venta) | «La compañía exige despachar contra una orden de venta. Despache desde la orden; no se puede recolectar sin documento. Los productos propios de la compañía (sin cliente) no necesitan documento.» |
| `EXIT_NOTICE` (aviso de salida) | «La compañía exige despachar contra un aviso de salida. Despache desde el aviso; no se puede recolectar sin documento. Los productos propios de la compañía (sin cliente) no necesitan documento.» |
| `ANY_DOCUMENT` (cualquier documento) | «La compañía exige despachar contra un documento (aviso de salida u orden de venta). Despache desde él; no se puede recolectar sin documento. Los productos propios de la compañía (sin cliente) no necesitan documento.» |

No se saca inventario ni se consume número.  **Excepción:** si todas las líneas son de productos propios de la compañía (sin cliente dueño), no se exige documento, porque un producto sin cliente no cabe en un aviso de salida ni en una orden de venta; en cuanto una línea es de un cliente, rige la exigencia.El despacho desde la orden de venta o el aviso de salida (y la recolección maestra de esos documentos) sigue igual.

## 10. Fuente de datos

La fuente **Órdenes de venta** (`SALES_ORDER`) de Vistas, Indicadores y Gráficos suma los campos `DispatchZoneId`, `DispatchZoneCode` (Zona de despacho), `ZoneGroupId`, `ZoneGroupCode` (Nivel de zona), `DispatchDate` (Día de despacho), `DispatchDay` (Sale: `TODAY` / `LATER`, solo abiertas) y `AfterCutoff` (Después del corte).

## 11. Mensajes de error

| Mensaje | HTTP | Dónde | Qué hacer |
|---|---|---|---|
| «El modo de despacho debe ser BATCH (por lotes) u ORDER (por orden).» | 400 | `PUT /tenant/settings`, `errors.salesDispatchMode` | Mande `BATCH` u `ORDER` |
| «La hora de corte debe tener el formato HH:mm (de 00:00 a 23:59).» | 400 | Niveles de zona, `errors.cutoffTime` | Escriba la hora como 11:00 (sin segundos); para quitarla use `clearCutoff` |
| «La zona de despacho «{código}» no existe o está inactiva.» | 400 | Perfil del cliente, `errors.forcedDispatchZoneCode` | Revise el código en Zonas de despacho o reactive la zona |
| «La compañía exige despachar contra una orden de venta. Despache desde la orden; no se puede recolectar sin documento. Los productos propios de la compañía (sin cliente) no necesitan documento.» | 409 | Recolectar / recolectar y empacar | Despache desde la orden de venta |
| «La compañía exige despachar contra un aviso de salida. Despache desde el aviso; no se puede recolectar sin documento. Los productos propios de la compañía (sin cliente) no necesitan documento.» | 409 | Recolectar / recolectar y empacar | Despache desde el aviso de salida |
| «La compañía exige despachar contra un documento (aviso de salida u orden de venta). Despache desde él; no se puede recolectar sin documento. Los productos propios de la compañía (sin cliente) no necesitan documento.» | 409 | Recolectar / recolectar y empacar | Cree el documento y despache desde él |

## 12. Casos frecuentes

- **Solicité a las 11:00 en punto y sale hoy.** Correcto: el corte es inclusivo hasta las 11:00:00. A las 11:00:01 ya sale el siguiente día hábil.
- **Una orden de Metro solicitada el sábado dice que sale el sábado.** Metro no tiene corte: sale el día de la solicitud. El lunes aparece en «Sale hoy» con las demás.
- **Cambié la hora de corte y las órdenes de ayer no cambiaron de día.** El día se fija al solicitar; el corte nuevo vale para lo que se solicite después.
- **La orden no tiene zona.** Es de recogida, no tiene consignatario, o su código postal y su pueblo no los cubre ninguna zona (o los cubren dos). Agregue el código postal o el pueblo a la zona correcta y use «Asignar zona».
- **Puse zona forzada al cliente y sus órdenes viejas siguen con la otra zona.** Las solicitadas conservan su zona: use «Asignar zona» con «todas» para recalcularlas (el día no cambia).
- **Ya no puedo recolectar sin documento.** La compañía tiene encendida la exigencia de documento: despache desde la orden de venta o el aviso de salida, o pida que la pongan en Libre.

## 13. Lo que no hace (todavía)

- No hay «mover de día» manual ni permiso para hacerlo.
- El tablero de despacho, el documento de despacho y el aviso al almacén son del Lote 264; la pistola en modo por orden, del Lote 265.
- En modo por orden el despacho no crea entrega ni orden de transporte (decisión a confirmar con Luis).

## 14. En pantalla (web)

Lote 263 (web, 2026-12-09). Todo lo de este capítulo se ve y se cambia en la web; los textos están en español y en inglés y en tema claro y oscuro, y cada pantalla cabe a 360 px sin desplazamiento de lado.

### 14.1 Modo de despacho (Ajustes → Operación)

En **Sistema → Ajustes de la compañía → Operación**, con el módulo de órdenes de venta, el panel **«Modo de despacho»** tiene el selector **Por lotes** / **Por orden** con la explicación de cada uno debajo, y **Guardar cambios** / **Descartar cambios** (permiso `admin.tenant`; sin él el selector se ve apagado y no hay botones). Al guardar sale «Modo de despacho guardado.»; el 400 del servidor (sección 11) sale debajo del selector, tal cual.

![Ajustes → Operación: panel «Modo de despacho» con «Por orden» escogido y su explicación](frontend/img/l263-web-modo.png)

![El mismo panel en tema oscuro](frontend/img/l263-web-modo-oscuro.png)

### 14.2 Hora de corte del nivel (Flota → Zonas de despacho → Niveles de zona)

- La tabla de niveles tiene la columna **Corte**: la hora en el formato de la compañía (por ejemplo «11:00 a. m.») o **«Sin corte»**.
- En **Editar** (o **Nuevo nivel**) está **«Hora de corte»**: el interruptor **«Sin corte»** y, al apagarlo, el campo **«Hora de corte (HH:mm)»** (el selector de hora del navegador). Marcar «Sin corte» en un nivel que tenía hora la quita (`clearCutoff`); si la hora no cambió, no se manda.
- Con «Sin corte» apagado y sin hora, la ventana dice **«Escriba la hora de corte (HH:mm) o marque «Sin corte».»** y no guarda (mensaje de la pantalla, no del servidor). Una hora mal escrita se rechaza con el mensaje del servidor de la sección 11, debajo del campo.

![Editar nivel: «Sin corte» apagado y la hora de corte escrita](frontend/img/l263-web-corte.png)

![Niveles de zona con la columna «Corte»: Isla con su hora y Metro «Sin corte»](frontend/img/l263-web-niveles.png)

### 14.3 Recalcular zonas

El botón del panel «Niveles de zona» se llama ahora **«Recalcular zonas»** (permiso `fleet.manage`). Abre una ventana que explica qué hace (envíos activos y órdenes de venta solicitadas o despachadas en parte; **el día de despacho no cambia**) con el interruptor **«Recalcular también las que ya tienen zona (todas)»** (`all=true`). Al terminar, debajo de la ayuda del panel queda el resultado de las dos partes: «Envíos revisados: 5; con zona: 3; sin zona: 2. Órdenes de venta revisadas: 4; con zona: 4; sin zona: 0.». El botón «Asignar zona a los envíos» del panel «Envíos sin zona» muestra el mismo resultado.

![Recalcular zonas: la explicación y el interruptor «todas»](frontend/img/l263-web-recalcular.png)

![El resultado con lo de los envíos y lo de las órdenes de venta](frontend/img/l263-web-recalcular-resultado.png)

### 14.4 Zona de despacho forzada (ficha del cliente)

En la ficha del cliente, panel **Perfil fiscal → Ventas** (con el módulo de órdenes de venta), el campo **«Zona de despacho forzada»**: un selector con las zonas activas («Z-SUR · Sur») y la opción **«Sin zona forzada (la del consignatario)»** para quitarla. Quien no tiene `fleet.view` escribe el código de la zona. Se guarda con **Guardar** del panel (permiso `clients.update`). Si la zona guardada se inactivó, sale marcada «(inactiva)» con el aviso «La zona forzada «…» está inactiva: no se usa y sus órdenes toman la zona del consignatario. Escoja otra o reactive la zona.». El 400 del servidor sale debajo del campo, tal cual.

![Perfil del cliente con «Zona de despacho forzada» escogida](frontend/img/l263-web-zona-forzada.png)

### 14.5 Lista de órdenes de venta: «Zona y día» y filtros

- Columna **«Zona y día»**: un chip con la zona y el nivel («Z-SUR · ISLA»), **«Sale hoy»** (verde) o **«Sale jue, 10 dic»** (azul) y, si la orden pasó el corte o se solicitó en un día no hábil, **«Entró después del corte»** (ámbar). Una orden de un día que ya pasó y sin despachar dice «Sale hoy» (la ayuda del chip dice qué día debía salir). Un borrador sin zona, una despachada o una cancelada sin zona solo muestran «—». La columna se ordena por el día de despacho y luego por la zona, y sale en Exportar.
- Filtros **«Nivel de zona»** y **«Zona de despacho»** (esta con la opción **«Sin zona»**), de varios valores; son el filtro «a dónde va» de la sección 7 (nivel **o** zona **o** sin zona) y se combinan con los demás. Necesitan el permiso `fleet.view` (sin él no aparecen; la columna sí). Ordenar o exportar lee todo lo filtrado.

![Órdenes de venta filtradas por el nivel Isla, una zona de Metro y «Sin zona»](frontend/img/l263-web-lista.png)

![La lista en tema oscuro](frontend/img/l263-web-lista-oscuro.png)

### 14.6 Ficha de la orden de venta

En la ficha (orden solicitada, despachada o cancelada) el dato **«Despacho»** muestra la zona con su nombre (o «Sin zona»), el nivel con su hora de corte («ISLA · corte 11:00 a. m.» o «METRO · sin corte»), **«Forzada por el cliente»** si la zona salió de la zona forzada, y los chips del día; **«Día de despacho»** dice la fecha completa («jueves, 10 de diciembre»).

![Ficha de una orden de Isla que entró después del corte](frontend/img/l263-web-ficha.png)

![Ficha de una orden con la zona forzada por el cliente: sale hoy](frontend/img/l263-web-ficha-forzada.png)

### 14.7 Recolección libre con la exigencia de documento

En **Almacén → Recolección y empaque**, con «El despacho exige documento» distinto de Libre, el formulario de recolección avisa arriba con **el mismo mensaje del 409** de la sección 9 y un enlace (**«Ir a Órdenes de venta»** o «Ir a Avisos de salida»), y el botón **«Recolectar (bajar de inventario)»** queda apagado. Si los ajustes en pantalla estaban viejos y el servidor responde 409, su mensaje sale tal cual arriba del formulario.

![Recolección con la exigencia «Orden de venta»: el aviso y el botón apagado](frontend/img/l263-web-recolectar-bloqueado.png)

### 14.8 En el teléfono (360 px)

Las tablas pasan a tarjetas (la de órdenes de venta con «Zona y día» como un dato más; los chips envuelven sin salirse), los filtros van uno debajo del otro y las ventanas usan todo el ancho. Capturas del recorrido móvil: `l263-web-movil-*.png` en `docs/manual/frontend/img/`.

![Tarjeta de una orden de Isla en el teléfono: zona y nivel, «Sale jue, 10 dic» y «Entró después del corte»](frontend/img/l263-web-movil-lista.png)

