# 70 — Autorización de ventas a clientes con facturas vencidas: pedir, autorizar, rechazar, promesa de pago y tope

<!-- kemi:staff -->

Lote 258 (2026-12-08). Continúa el [capítulo 69](69-cuentas-por-cobrar-y-morosidad.md). Allí la compañía decide si, cuando un cliente tiene facturas vencidas, la orden de venta nueva **solo avisa** o **se bloquea**. Este capítulo explica qué hace el vendedor cuando la orden queda bloqueada y quién la puede **autorizar**: el vendedor **pide autorización** (con una nota), la orden queda **«Pendiente de autorización»**, a quienes autorizan les **llega un aviso**, la revisan en una **cola** y la **autorizan** (la orden se solicita sola) o la **rechazan** (vuelve a borrador con el motivo). Si nadie decide a tiempo, **caduca** a las 48 horas. Además: la **promesa de pago** (autorizar a un cliente a vender hasta una fecha y un monto) y el **tope de autorización** de cada persona.

## 1. Qué es y para quién

- **El vendedor** (web y app móvil): arma la orden; si el cliente está bloqueado por vencido y él no tiene permiso para autorizar, pulsa **«Pedir autorización»**. Puede retirar su solicitud y ve en qué quedó.
- **Quien autoriza** (supervisión, gerencia, administración; permiso `orders.overdue_override`): recibe el aviso, mira la cola **«Pendientes de autorización»** y decide. También puede darle una **promesa de pago** a un cliente.
- **Las personas de la ruta del cliente** (titular y apoyo): reciben el aviso aunque no tengan el permiso (4). Solo avisa: para decidir hace falta el permiso.
- **El administrador de la compañía:** pone el **tope de autorización** de cada persona (Sistema → Roles y usuarios) y las **horas de caducidad** (Ajustes).
- **Soporte:** las secciones 10 y 11 dicen qué mensaje sale y qué hacer.

Todo es del módulo **Órdenes de venta** (`SALES_ORDERS`). Si la compañía no lo tiene encendido, nada de esto aparece (403 `module_disabled`).

## 2. Permisos y módulo

| Qué | Permiso | Quién lo tiene de fábrica |
|---|---|---|
| Pedir autorización de una orden, y ver y retirar **sus** solicitudes | `sales.create` (el vendedor, dueño de la orden o con alcance) | Ventas, supervisión, oficina |
| Ver la cola completa, abrir una solicitud ajena, **autorizar** y **rechazar** | `orders.overdue_override` («Autorizar órdenes de venta a clientes con facturas vencidas», del Lote 257) | El administrador y los roles que ya tenían `orders.credit_override` |
| Retirar la solicitud de otra persona | `orders.overdue_override` | Igual que arriba |
| Ver las promesas de pago de un cliente | `orders.overdue_override`, `sales.analysis.view` o `sales.analysis.manage` | Quien ya veía el análisis de ventas |
| Dar o revocar una promesa de pago | `orders.overdue_override` | Igual que arriba |
| Ponerle, cambiarle o quitarle el **tope** a una persona | `admin.users` | El administrador de la compañía |
| Cambiar las horas de caducidad | `admin.tenant` | El administrador de la compañía |

- **No hay permisos nuevos** en este lote: se usan los del Lote 257 y los de siempre.
- La pestaña **«Pendientes de autorización»** sale a quien tenga `orders.overdue_override` **o** `sales.create`. Sin `orders.overdue_override` solo se ven las solicitudes **propias**.
- Un usuario sin el permiso que llame al API recibe 403 «No tiene permiso para esta acción.»; el servidor vuelve a revisar el permiso aunque el botón no se vea.

## 3. El flujo completo, paso a paso

### 3.1 El bloqueo y «Pedir autorización»

1. El vendedor arma la orden y pulsa **«Solicitar y reservar»**. Si el cliente está bloqueado (capítulo 69, sección 9.2), sale la ventana **«Solicitar la orden OV-…»** con el vencido y el mensaje «El cliente tiene 345.00 vencido (la factura más vieja lleva 90 días).» (422 `overdue_blocked`). Como no tiene el permiso, **no** hay botón «Autorizar y solicitar»; en su lugar sale **«Pedir autorización»**.

![La orden detenida por vencido: el vendedor puede pedir autorización](frontend/img/l258-web-bloqueo-pedir.png)

2. Al pulsarlo se abre **«Pedir autorización para la orden OV-…»**, con una **«Nota para quien autoriza (opcional)»** (hasta 500 caracteres; por ejemplo «El cliente paga el viernes») y el botón **«Pedir autorización»**.

![La ventana para pedir autorización, con la nota](frontend/img/l258-web-pedir-dialogo.png)

3. Al enviar: «Se pidió la autorización de la orden OV-….» La orden:
   - **sigue como borrador** y **no reserva inventario**;
   - lleva el chip **«Pendiente de autorización»** en las listas y en su ventana;
   - queda **bloqueada para editar y para solicitar**: cualquier intento da 409 «La orden espera autorización por facturas vencidas: retire la solicitud para editarla o solicitarla.»;
   - muestra cuándo caduca («Vence en 2 d 0 h»), quién la pidió, cuándo, el total y la nota.

![La orden pendiente de autorización, con «Retirar solicitud»](frontend/img/l258-web-orden-pendiente.png)

- Solo se puede pedir autorización si **el cliente de verdad está bloqueado hoy** (409 «El cliente no está bloqueado por facturas vencidas: solicite la orden directamente.» si no) y si la orden es un **borrador con productos** que no sea una **adición** y que no tenga ya una solicitud pendiente.
- Una **promesa de pago vigente** que **alcanza** para la orden evita el bloqueo (7): ahí no hay nada que pedir. Si la promesa **no alcanza**, el aviso del bloqueo lo dice («El cliente tiene una promesa de pago vigente hasta el …; le quedan $…, que no alcanzan para esta orden.») y sí se puede pedir autorización.
- Si el vendedor vuelve a pulsar «Solicitar» con la solicitud pendiente y el cliente sigue bloqueado, sale el mismo 422 con un enlace «Revisar la solicitud» (solo para quien autoriza); si el cliente ya no está bloqueado, sale el 409 de arriba (hay que retirar la solicitud para poder solicitarla).

### 3.2 El aviso

Al pedir la autorización, el servidor avisa a quienes autorizan y a las personas de la ruta del cliente (4): «Orden OV-… por autorizar: {cliente} tiene vencido», con quién la pidió, el total, el vencido, los días de la factura más vieja, la nota y cuándo caduca. El aviso trae un enlace directo a la solicitud en la cola.

### 3.3 La cola «Pendientes de autorización»

Quien autoriza abre **Contabilidad → Ventas → «Pendientes de autorización»** (junto a «Pendientes de aprobar»). Ver la sección 5.

![La cola de quien autoriza](frontend/img/l258-web-cola-es-claro.png)

### 3.4 Autorizar

1. Quien autoriza toca la fila (o **«Revisar»**): se abre **«Solicitud de autorización · orden OV-…»** con los datos de la solicitud, el vencido del cliente por antigüedad y sus facturas vencidas más viejas (ver 5.2).

![El detalle de la solicitud](frontend/img/l258-web-detalle.png)

2. Pulsa **«Autorizar»**. Se abre **«Autorizar la orden OV-…»**: un **«Comentario (opcional)»** (queda en el historial de la orden y lo ve el vendedor), la casilla **«Reservar lo disponible y dejar el resto en backorder»** (si falta inventario) y el interruptor **«Autorizar también a {cliente} a vender hasta una fecha y un monto (promesa de pago)»** (7.4).
3. **«Continuar»** → confirmación «¿Autorizar y solicitar la orden OV-…?»: «Se solicitará la orden por $25.00 de {cliente} aunque tenga $345.00 vencido.» (y, si marcó la promesa, «Además, el cliente quedará autorizado a vender hasta el 12/18/2026 por $900.00.»). **«Sí, autorizar y solicitar»**.

![La confirmación de autorizar y solicitar](frontend/img/l258-web-autorizar-confirmar.png)

4. Resultado: «Se autorizó y se solicitó la orden OV-….» La orden **se solicita sola** con las reglas de siempre (**reserva inventario**), la solicitud pasa a **«Autorizada»** y el historial de la orden dice **«Vencido autorizado por {quien autorizó} (solicitado por {vendedor}; vencido 345.00, la factura más vieja lleva 90 días)»**, seguido de su comentario si lo escribió. El vendedor recibe el aviso de «autorizada».

![La orden ya solicitada, con quién la autorizó y su comentario](frontend/img/l258-web-orden-autorizada.png)

- **Si falta inventario** o el crédito del cliente se pasa, la orden responde igual que cualquier solicitud (409 de faltante, o 422 de crédito) y **no se escribe nada**: la solicitud **sigue pendiente**. Quien autoriza puede marcar «Reservar lo disponible y dejar el resto en backorder», o el vendedor puede ajustar la orden retirando la solicitud.
- **Si el total de la orden pasa del tope de quien autoriza**, no puede autorizarla (6): el botón **«Autorizar»** sale apagado, la fila dice **«Requiere un tope mayor»** y la solicitud **sigue pendiente para otra persona**. Sí puede **rechazarla**.

![Una solicitud que pasa del tope de quien mira: Autorizar apagado, Rechazar disponible](frontend/img/l258-web-tope-mayor.png)

- Si la solicitud **caducó** mientras tanto, 409 «La solicitud de autorización caducó: el vendedor puede volver a pedirla.» y la solicitud pasa a «Caducada» (3.6).
- Si otra persona ya la decidió, 409 «La solicitud de autorización ya no está pendiente.»

### 3.5 Rechazar

1. En el detalle, **«Rechazar»** abre **«Rechazar la autorización de la orden OV-…»** con **«Motivo del rechazo»**: es **obligatorio** (400 «Escriba el motivo del rechazo.») y lo recibe el vendedor.

![Rechazar con su motivo](frontend/img/l258-web-rechazar.png)

2. Resultado: «Se rechazó la solicitud de la orden OV-….» La solicitud pasa a **«Rechazada»**; la orden **vuelve a ser un borrador editable** y, en su ventana, el vendedor ve **«Autorización rechazada por {nombre} el …»**, **«Motivo: …»** y «La orden volvió a ser un borrador editable: corríjala si hace falta y vuelva a pedir autorización al solicitarla.» También recibe el aviso de «rechazada».

![El vendedor ve el motivo del rechazo](frontend/img/l258-web-orden-rechazada.png)

### 3.6 Retirar

- **El vendedor** pulsa **«Retirar solicitud»** en la orden (web: «¿Retirar la solicitud de autorización de la orden OV-…?»; app: «¿Retirar la solicitud?»). La solicitud pasa a **«Retirada»** y la orden vuelve a ser editable. Para solicitarla tendrá que volver a pedir autorización (o que el cliente se ponga al día).
- Puede retirarla **quien la pidió** o **quien autoriza** (`orders.overdue_override`). Cualquier otra persona: 403 «Solo quien pidió la autorización (o quien autoriza) puede retirarla.»
- **Cancelar la orden** también retira su solicitud pendiente (queda «La orden se canceló.»).
- Retirar **no manda aviso**.

### 3.7 Caducidad: a las 48 horas (configurable)

- Una solicitud pendiente **caduca** a las **48 horas** de pedida (la compañía lo ajusta de 1 a 720 horas, sección 8). La fecha de caducidad se **fija al pedirla** con las horas que tenga el ajuste en ese momento: cambiar el ajuste después **no** mueve las solicitudes que ya están pendientes.
- Un **trabajo programado** (**Sistema → Trabajos programados → «Caducar las solicitudes de autorización por vencido»**, cada 15 minutos) marca como **«Caducada»** las solicitudes pendientes vencidas y le avisa al vendedor: «Nadie la resolvió a tiempo. La orden volvió a borrador: puede editarla o volver a pedir la autorización.» El trabajo se puede correr a mano con «Ejecutar ahora», pero solo caduca lo que ya cumplió su plazo.
- Si el trabajo está apagado o la compañía no tiene el módulo de ventas, no caduca nada (el trabajo responde «El módulo de órdenes de venta está apagado; no se hizo nada.»).
- Entre el plazo y la corrida del trabajo (hasta unos 15 minutos), una solicitud vencida todavía se ve «Pendiente», pero quien intente **autorizarla** recibe el 409 de «caducó» y queda marcada «Caducada» en ese momento.
- La orden vuelve a ser **un borrador editable**; el vendedor puede pedir la autorización **otra vez** (se crea una solicitud nueva).

![La orden caducada](frontend/img/l258-web-caducada.png)

### 3.8 Autorizarse a sí mismo (autorización inmediata)

Quien tiene `orders.overdue_override` **no necesita pedir autorización**: cuando su propia orden queda bloqueada, ve **«Autorizar y solicitar»** (capítulo 69, 9.2) y la orden **se solicita al instante**. **No hay solicitud ni cola**: queda el comentario en el historial («Vencido autorizado por {nombre} (vencido …, la factura más vieja lleva … días)», con su nota) y el evento en la bitácora de seguridad, como siempre. Lo que **sí** cambia en este lote: el **total de la orden se compara con su tope** (6); si lo pasa, 422 `overdue_authorization_limit_exceeded` y la orden queda en borrador.

## 4. Quién recibe el aviso y por qué canal

**«Hay una orden por autorizar»** le llega a:

1. **Todas las personas activas de la compañía con el permiso `orders.overdue_override`** (por su rol o por permiso directo); **y**
2. **Las personas de la ruta del cliente** (titular y apoyo de la ruta efectiva del cliente y su vendedor preferido), **tengan o no el permiso**.

- **Sin duplicar:** una persona que está en los dos grupos recibe **un solo aviso**, y dos usuarios con la **misma dirección de correo** (sin distinguir mayúsculas ni espacios) tampoco reciben el correo repetido: gana el primero (los que autorizan van primero). Una persona sin correo recibe solo el aviso de campana.
- **Canal:** la **campana** (aviso dentro de Teikem) y el **correo**, por el mecanismo de avisos de siempre. Teikem crea sola, la primera vez, una regla por evento en **Sistema → Reglas de aviso** («Ventas: orden por autorizar (vencido)» y «Ventas: autorización de vencido resuelta»), con la campana y el correo encendidos; el administrador puede ajustarlas (por ejemplo, apagar el correo). Son avisos de una petición o de su respuesta: no se pueden silenciar.
- **El texto sale en el idioma de cada persona** (español o inglés) y con el formato de montos y fechas de la compañía.
- **El aviso no se manda** si, al momento de enviarlo, la solicitud ya no está pendiente (por ejemplo, se retiró enseguida).
- **Al vendedor** le llega un aviso cuando su solicitud queda **autorizada**, **rechazada** o **caducada**, con el motivo o lo que sigue. Si el vendedor ya no es una persona activa de la compañía, no se avisa.
- **Nunca se le avisa al cliente.** En TEST, todo correo a una dirección que no sea `@cerevelo.com` se desvía a `teikem@cerevelo.com` por diseño (no es un error).
- Si nadie tiene el permiso y el cliente no tiene personas de ruta con usuario activo, el aviso queda en el registro como no enviado («Nadie tiene el permiso para autorizar el vencido y el cliente no tiene personas de ruta con usuario activo.»): la solicitud existe igual y se ve en la cola de quien tenga el permiso.

## 5. La cola «Pendientes de autorización»

Abre en **Contabilidad → Ventas → pestaña «Pendientes de autorización»** (también por el enlace del aviso). Arriba dice **«Su tope de autorización: $500.00»** o **«Usted no tiene tope de autorización (sin límite).»**

### 5.1 La tabla

| Columna | Qué muestra |
|---|---|
| **Orden** | Número de la orden (OV-…). |
| **Cliente** | Nombre del cliente. |
| **Total** | El total de la orden (con envío e IVU) cuando se pidió. |
| **Vencido** | Lo que el cliente tenía vencido (que cuenta, capítulo 69) **al pedirla**. |
| **Antigüedad** | Los días de la factura vencida más vieja al pedirla. |
| **Nota del vendedor** | La nota que escribió al pedirla. |
| **Pedida por** | Quién la pidió y cuándo. |
| **Vence en** | Cuánto falta para que caduque (por ejemplo «2 d 0 h», «5 h 30 min»); «Caducó» si ya pasó. |
| **Estado** | **Pendiente**, **Autorizada**, **Rechazada**, **Caducada** o **Retirada**; y, en las pendientes, **«Puede autorizarla»** (el total está dentro de su tope) o **«Requiere un tope mayor»** (el total pasa de su tope: la debe autorizar alguien con un tope mayor). Quien no tiene el permiso ve **«Esperando autorización»** en las suyas. |

- **Filtros:** buscador «Buscar por orden o cliente», **Estado** («Pendientes» por omisión, «Todas» y cada estado) y el interruptor **«Solo las que pedí»**; **«Limpiar»**.
- **Orden:** primero las pendientes, luego las más recientes.
- **«Exportar»** baja toda la consulta (no solo la página).
- Quien no tiene `orders.overdue_override` ve el mismo lugar pero con **solo sus solicitudes** y el texto «Aquí ve las solicitudes de autorización que usted pidió y en qué quedaron.» (captura: la vista de un vendedor).

![La cola vista por un vendedor: solo lo que él pidió](frontend/img/l258-web-cola-vendedora.png)

### 5.2 El detalle

**Datos de la solicitud:** estado y «Vence en», **Orden** (enlace a su ventana), **Cliente**, **Total de la orden** (el de hoy; «Al pedirla: …» si cambió), **Vencido al pedirla** y los días de la más vieja, **Límite de crédito** («Sin límite» si no tiene), **Su tope** (si lo tiene), **Pedida por**, **Nota del vendedor**, y, si ya se decidió, **Decidida por** y **Comentario de la decisión**. Debajo: la barra **«Vencido del cliente hoy por antigüedad»** (al día, 1–30, 31–60, 61–90, más de 90 días), las **«Facturas vencidas más viejas»** con vencimiento, días y saldo (y su origen: Conciliada, Externa), y la **promesa de pago vigente** del cliente, si tiene. Botones: **Cerrar**, **Rechazar**, **Autorizar** (apagado si pasa del tope).

## 6. El tope de autorización por persona

Cada persona con `orders.overdue_override` puede tener un **tope**: el monto máximo que puede autorizar.

- **Dónde se pone:** **Sistema → Roles y usuarios** → abrir al usuario («Editar usuario») → sección **«Tope de autorización de ventas con vencido»**: escriba el monto en **«Nuevo tope»** y pulse **«Guardar tope»** («Tope de autorización guardado.»), o **«Quitar el tope»** («Se quitó el tope: la persona queda sin límite.»). La sección dice «Tope actual: $500.00» (o «Sin tope») y «Cambiado por {nombre} el …». Hace falta el permiso `admin.users`.

![El tope en la ficha del usuario](frontend/img/l258-web-usuario-tope.png)

- **Sin tope = sin límite.** Quien no tiene una fila de tope puede autorizar cualquier monto (así lo que se hizo en el Lote 257 no cambia).
- **El tope es por cada autorización, NO es un acumulado.** Se compara con **una** orden o **una** promesa a la vez. No es un presupuesto que se gasta: autorizar muchas órdenes o promesas a clientes distintos **no lo agota**.
- **Qué se compara:**
  - al **autorizar una orden** (aprobando una solicitud o con «Autorizar y solicitar»): el **total de la orden** (con envío e IVU) contra su tope;
  - al **dar una promesa de pago** (desde la ficha, el informe o la casilla al autorizar): el **monto de la promesa** contra su tope.
- **Si lo pasa:** 422 `overdue_authorization_limit_exceeded`: «El total de la orden (750.00) pasa de su tope de autorización (500.00). Pídale a alguien con un tope mayor.» (o «El total de la promesa (900.00) pasa de …»). El importe sale sin símbolo de moneda. La solicitud **sigue pendiente** para otra persona.
- **Las órdenes que pasan por una promesa vigente** ya están autorizadas dentro de su monto: **no** se comparan otra vez con ningún tope; solo consumen la promesa.
- **Un monto igual al tope sí pasa** (solo se rechaza lo que es mayor).
- Valores permitidos: mayor que 0, hasta 100,000,000, con dos decimales (400 «El tope de autorización debe ser mayor que 0, hasta 100,000,000, con dos decimales.»). Cambiarlo y quitarlo queda en la bitácora.
- El **tope de quien mira** aparece en la cola, en el detalle y en los diálogos de promesa.

## 7. La promesa de pago

Una **promesa de pago** autoriza a un cliente a vender **hasta una fecha y hasta un monto**, aunque tenga vencido. Mientras esté **vigente y le alcance**, las órdenes de ese cliente **pasan sin pedir autorización** y van **consumiendo** el monto.

### 7.1 Las reglas

- **La fecha y el monto son obligatorios** (no hay promesa sin monto).
  - **Fecha («Hasta la fecha (inclusive)»):** desde **hoy** y hasta **365 días**. Vale hasta el final de ese día.
  - **Monto («Hasta el monto»):** mayor que 0, hasta 100,000,000, con dos decimales; **no puede pasar del tope** de quien la da.
  - **Nota (opcional):** hasta 500 caracteres.
- **Una sola vigente por cliente.** Dar otra promesa **revoca la anterior** (queda «Reemplazada por otra promesa de pago.») y la nueva se compara con el tope completo de quien la da. Todo queda en la bitácora.
- **Cómo se consume:** una orden pasa por la promesa si está **vigente** y **lo ya usado + el total de la orden no pasa del monto**. Al solicitar la orden se **descuenta** su total (de forma atómica: si otra orden consumió el monto en ese instante, la orden queda bloqueada y no reserva nada). El historial de la orden dice **«Autorizada por promesa de pago de {quien la dio} (hasta 2026-12-18; usado 25.00 de 300.00)»**. Las órdenes de ese cliente que no caben en lo que queda se bloquean como siempre (y se puede pedir autorización).
- **Cancelar la orden no devuelve** lo consumido de la promesa.
- **La promesa que se da al autorizar una solicitud no se consume con esa orden** (esa orden ya está autorizada por la solicitud): empieza con $0 usado.
- Estados: **Vigente**, **Vencida** (pasó su fecha) y **Revocada**.
- Una promesa solo cubre **a ese cliente**: la consumen únicamente las órdenes de ese cliente.

### 7.2 Desde la ficha del cliente

En la ficha del cliente hay un panel plegable **«Promesa de pago»** (cerrado dice «Vigente hasta el … : le quedan …» o «Sin promesa de pago vigente»). Abierto muestra la promesa vigente (fecha, monto, usado, le quedan, quién la dio y cuándo, nota), el **historial de promesas** (Hasta, Estado, Monto, Usado, La dio, Nota, Revocada por) y los botones **«Autorizar a vender hasta…»** y **«Revocar»**.

![El panel «Promesa de pago» de la ficha del cliente](frontend/img/l258-web-promesa.png)

**«Autorizar a vender hasta…»** abre «Autorizar a vender a {cliente}» con la fecha, el monto y la nota. Si el cliente ya tenía una vigente, avisa: «Ya tiene una promesa vigente hasta el … por … (le quedan …): la nueva la reemplaza.» Si el monto pasa de su tope, la ventana lo dice («pasa de su tope de $500.00»). Al guardar: «{cliente} quedó autorizado a vender con la promesa de pago.»

![Dar una promesa de pago](frontend/img/l258-web-promesa-dar.png)

### 7.3 Desde el informe de Morosidad

En **Análisis → Análisis de ventas → Morosidad**, al abrir el detalle de un cliente, quien tiene `orders.overdue_override` ve el botón **«Autorizar a vender»**, que abre la misma ventana; si el cliente ya tiene una promesa vigente, el detalle la muestra («Promesa de pago vigente hasta el … por …; le quedan ….»).

![Autorizar a vender desde el informe de Morosidad (con la promesa vigente avisando que la nueva la reemplaza)](frontend/img/l258-web-morosidad-autorizar.png)

### 7.4 Al autorizar una orden (la casilla)

En el diálogo de autorizar (3.4) el interruptor **«Autorizar también a {cliente} a vender hasta una fecha y un monto (promesa de pago)»** abre la fecha y el monto (obligatorios; el monto contra su tope). Se crea en la **misma operación** que autoriza la orden: si algo falla (por ejemplo, la promesa pasa del tope), **no se autoriza nada** y la solicitud sigue pendiente.

![Autorizar con la promesa de pago marcada; el monto pasa del tope](frontend/img/l258-web-autorizar-tope.png)

### 7.5 Revocar

**«Revocar»** abre «¿Revocar la promesa de pago?»: «La promesa vigente hasta el … (le quedan …) deja de valer ahora: las órdenes nuevas del cliente vuelven a necesitar autorización.» El **«Motivo (opcional)»** queda guardado. Al revocar: «Se revocó la promesa de pago.» Revocarla otra vez: 409 «La promesa de pago ya estaba revocada.» Las órdenes ya solicitadas con esa promesa no cambian.

## 8. Ajustes: horas para que caduque una solicitud

**Sistema → Ajustes → Operación → Ventas → «Clientes con facturas vencidas» → «Horas para que caduque una solicitud de autorización»** (permiso `admin.tenant`): de **1 a 720** horas, **48** por omisión. Fuera de rango: la pantalla dice «Escriba un número entero de horas entre 1 y 720.» y el servidor 400 «Las horas para que caduque una solicitud de autorización van de 1 a 720.» Aplica a las solicitudes que se **pidan desde entonces** (3.7).

![El ajuste de las horas de caducidad](frontend/img/l258-web-ajustes-caducidad.png)

## 9. En la app móvil

En **Nuevo pedido** (paso 4, «Autorización»), si el servidor detiene el pedido por vencido y la persona **no** tiene el permiso para autorizar:

1. Sale **«Cliente con facturas vencidas»** con el mensaje del servidor y, si el cliente tiene una promesa que no alcanza, su aviso («El cliente tiene una promesa de pago vigente hasta el …; le quedan …, que no alcanzan para este pedido.»). Con la explicación: «Puede pedirle la autorización a quien autoriza vencidos. Mientras espera, el pedido queda como borrador: no reserva inventario y no se puede editar (puede retirar la solicitud).»

![En la app: el pedido detenido, con «Pedir autorización»](frontend/img/l258-app-bloqueo-pedir-es-light.png)

2. **«Pedir autorización»** abre la **«Nota para quien autoriza (opcional)»** (hasta 500 caracteres) con **«Enviar»** y **«Cancelar»**.

![La nota al pedir autorización en la app](frontend/img/l258-app-nota-es-light.png)

3. Al enviar: **«Solicitud enviada; le avisaremos cuando la autoricen.»** («Pedido OV-…: queda como borrador, sin reservar inventario, hasta que lo autoricen o lo rechacen.»; **«Entendido»**).

![La solicitud enviada](frontend/img/l258-app-enviada-es-light.png)

4. En **Pedidos** (la lista) cada pedido muestra su estado: **«Pendiente de autorización · Vence en 20 h»** con **«Ver la solicitud ›»**; **«Autorización rechazada»** con el **«Motivo: …»** y **«Seguir este pedido ›»**; o **«Solicitud vencida»** («Venció sin respuesta.»).

![La lista de pedidos con los tres estados](frontend/img/l258-app-lista-es-light.png)

5. Al abrir un pedido pendiente: «No se puede editar mientras espera autorización: así quien autoriza revisa exactamente este pedido. Si necesita cambiarlo, retire la solicitud.», **«Su nota: …»** y **«Retirar solicitud»** (confirma con «¿Retirar la solicitud?» y **«Sí, retirar»**; luego «Solicitud retirada: ya puede editar el pedido.»).

![El pedido pendiente en la app](frontend/img/l258-app-detalle-pendiente-es-light.png)

6. Si lo rechazan, al retomar el pedido sale **«Autorización rechazada»**, **«Motivo: …»**, «Rechazada por {nombre}.» y «El pedido volvió a borrador: corríjalo si hace falta y vuelva a enviarlo (o pida autorización otra vez).»

![El rechazo en la app](frontend/img/l258-app-rechazada-es-light.png)

- Si ya hay una solicitud pendiente: «Ya hay una solicitud pendiente para esta orden.» («Quien autoriza vencidos la revisará. Si necesita cambiar el pedido, retire la solicitud desde «Mis pedidos».»)
- **Autorizar o rechazar desde la app NO está** en este lote: se hace en la web. Quien tiene el permiso ve en la app el botón **«Autorizar y solicitar»** del Lote 257 (autorización inmediata, con su tope).
- Los textos de la app salen en español o inglés según el idioma del teléfono, en tema claro y oscuro.

## 10. Mensajes de error

Los mensajes salen en el idioma de la pantalla; aquí van en español (el texto exacto). El código HTTP no se ve en pantalla: se ve en las herramientas del navegador o lo da el API. Los importes de los mensajes del servidor van **sin símbolo de moneda**.

**Pedir y retirar la autorización de una orden**

| Mensaje | HTTP | Cuándo y qué hacer |
|---|---|---|
| «La nota puede tener hasta 500 caracteres.» | 400 | La nota (de quien pide, de quien decide o de la promesa) es demasiado larga. Acórtela. |
| «Solo se puede pedir autorización para una orden en borrador.» | 409 | La orden ya está solicitada, cancelada o en otro estado. |
| «La orden interna de adición no necesita autorización por vencido.» | 409 | Las adiciones no se bloquean (capítulo 69, 9.2). |
| «La orden no tiene productos: agréguelos antes de pedir autorización.» | 409 | Agregue al menos un producto. |
| «La orden ya tiene una solicitud de autorización pendiente.» | 409 | Ya se pidió. Espere la decisión o retírela. |
| «El cliente no está bloqueado por facturas vencidas: solicite la orden directamente.» | 409 | El cliente ya no está bloqueado (se puso al día, o una promesa de pago vigente alcanza para la orden). Solicite la orden normalmente. |
| «La orden espera autorización por facturas vencidas: retire la solicitud para editarla o solicitarla.» | 409 | Intentó editar o solicitar una orden con solicitud pendiente. Retire la solicitud (3.6) o espere la decisión. |
| «El cliente tiene {monto} vencido (la factura más vieja lleva {n} días).» | 422 (`overdue_blocked`) | El bloqueo (capítulo 69). Trae `canRequestAuthorization`, `pendingRequestId` (si ya hay una solicitud) y la promesa vigente. Pida autorización o que alguien con el permiso la autorice. |
| «La orden no tiene una solicitud de autorización pendiente.» | 409 | Quiso retirar una solicitud que ya no está pendiente (la decidieron, caducó o la retiraron). |
| «Solo quien pidió la autorización (o quien autoriza) puede retirarla.» | 403 | Otra persona quiso retirar la solicitud. |
| «Orden de venta no encontrada.» | 404 | La orden no existe o es de otra compañía. |
| «No tiene permiso para esta acción.» | 403 | Falta `sales.create` (pedir o retirar). |

**La cola, el detalle, autorizar y rechazar**

| Mensaje | HTTP | Cuándo y qué hacer |
|---|---|---|
| «El estado debe ser PENDING, APPROVED, REJECTED, EXPIRED o WITHDRAWN.» | 400 | (Solo por el API) filtro de estado inválido. |
| «Solo puede ver sus propias solicitudes de autorización.» | 403 | Sin `orders.overdue_override`, quiso abrir una solicitud de otra persona. |
| «Solicitud de autorización no encontrada.» | 404 | La solicitud no existe o es de otra compañía. |
| «Falta el permiso 'orders.overdue_override'.» / «No tiene permiso para esta acción.» | 403 | Quiso autorizar o rechazar sin el permiso. Pídaselo al administrador. |
| «La solicitud de autorización ya no está pendiente.» | 409 | Otra persona la autorizó, rechazó o retiró, o caducó. Recargue la cola. |
| «La solicitud de autorización caducó: el vendedor puede volver a pedirla.» | 409 | Quiso autorizar una solicitud vencida. El vendedor la pide de nuevo. |
| «El total de la orden ({monto}) pasa de su tope de autorización ({tope}). Pídale a alguien con un tope mayor.» | 422 (`overdue_authorization_limit_exceeded`, `kind` = `ORDER`) | El total de la orden pasa de su tope (6). La solicitud sigue pendiente: que la autorice alguien con un tope mayor, o la rechaza usted. |
| «El total de la promesa ({monto}) pasa de su tope de autorización ({tope}). Pídale a alguien con un tope mayor.» | 422 (`overdue_authorization_limit_exceeded`, `kind` = `PROMISE`) | El monto de la promesa pasa de su tope. Baje el monto o pídale a alguien con un tope mayor. Si fue al autorizar una orden, la solicitud sigue pendiente. |
| «Escriba el motivo del rechazo.» | 400 | Rechazar sin motivo. |
| Los de solicitar una orden: faltante de inventario o crédito excedido | 409 / 422 | Al autorizar, la orden se solicita con las reglas de siempre. La solicitud **sigue pendiente**; marque «Reservar lo disponible y dejar el resto en backorder» o arregle el faltante. |
| «El registro fue modificado por otro usuario; recargue e intente de nuevo.» | 409 | Dos personas decidieron a la vez. Recargue. |

**Promesa de pago**

| Mensaje | HTTP | Cuándo y qué hacer |
|---|---|---|
| «Indique hasta qué fecha se autoriza al cliente.» | 400 | Falta la fecha. (Al autorizar una orden con la casilla, el campo es `grantClient.validUntil`.) |
| «La fecha de la promesa de pago no puede ser anterior a hoy.» | 400 | Escoja hoy o una fecha futura. |
| «La promesa de pago puede llegar hasta 365 días después de hoy.» | 400 | Escoja una fecha más cercana. |
| «Indique hasta qué monto se autoriza al cliente.» | 400 | Falta el monto (es obligatorio). |
| «El monto de la promesa de pago debe ser mayor que 0, hasta 100,000,000, con dos decimales.» | 400 | Corrija el monto. |
| «El total de la promesa ({monto}) pasa de su tope de autorización ({tope}). Pídale a alguien con un tope mayor.» | 422 | Ver arriba. |
| «Cliente '…' no encontrado.» | 404 | El cliente no existe o es de otra compañía. |
| «Promesa de pago no encontrada.» | 404 | La promesa no es de ese cliente. |
| «La promesa de pago ya estaba revocada.» | 409 | Ya se había revocado (o reemplazado). |
| «El cliente ya tiene otra promesa de pago vigente; recargue e intente de nuevo.» | 409 | Dos personas dieron una promesa a la vez. Recargue. |

**Tope, ajustes y otros**

| Mensaje | HTTP | Cuándo y qué hacer |
|---|---|---|
| «Indique el tope de autorización.» | 400 | Falta el monto del tope. |
| «El tope de autorización debe ser mayor que 0, hasta 100,000,000, con dos decimales.» | 400 | Corrija el monto. |
| «Usuario no encontrado.» | 404 | La persona no es de esta compañía. |
| «No tiene permiso para esta acción.» | 403 | Falta `admin.users` (tope) o `admin.tenant` (horas). |
| «Las horas para que caduque una solicitud de autorización van de 1 a 720.» | 400 | Corrija las horas en Ajustes. |
| «La orden tiene historial de autorización por vencido: cancélela en lugar de borrarla.» | 409 | Quiso borrar un borrador vacío que alguna vez tuvo una solicitud. Se cancela, no se borra. |
| «El módulo 'SALES_ORDERS' no está habilitado para esta compañía.» | 403 (`module_disabled`) | La compañía no tiene el módulo de órdenes de venta. |

## 11. Casos frecuentes y para soporte

- **«El vendedor no ve el botón “Pedir autorización”.»** (1) ¿El cliente de verdad está bloqueado hoy? Mire la ficha del cliente › Cuentas por cobrar › «Bloqueo por vencido». (2) ¿Una promesa vigente cubre la orden? Entonces no se bloquea. (3) ¿Ya tiene una solicitud pendiente? Sale «Ya hay una solicitud pendiente». (4) ¿La persona tiene `orders.overdue_override`? Entonces ve «Autorizar y solicitar», no «Pedir autorización».
- **«La orden está bloqueada y no la puedo editar.»** Tiene una solicitud pendiente (chip «Pendiente de autorización»). Retire la solicitud, o espere la decisión o la caducidad.
- **«No me llegó el aviso.»** Revise: (1) ¿la persona tiene el permiso o está en la ruta del cliente (ficha del cliente › ruta)? (2) La regla en **Sistema → Reglas de aviso** («Ventas: orden por autorizar (vencido)») debe estar activa; (3) en el registro de avisos, si salió «Nadie tiene el permiso…» no hay destinatarios; (4) en TEST los correos fuera de `@cerevelo.com` se desvían al buzón del equipo; (5) la persona repetida (mismo usuario o mismo correo) recibe un solo aviso, no es un error.
- **«Autorizo y dice que pasa de mi tope.»** El total de **esa orden** (con envío e IVU) es mayor que su tope. Pídale al administrador que cambie su tope (Sistema › Roles y usuarios), o que la autorice alguien con un tope mayor. **No** es que «ya gastó» su tope: el tope no se acumula.
- **«Autorizo y dice faltante de inventario.»** Autorizar solicita la orden con las reglas de siempre; si falta inventario, no se escribe nada y la solicitud sigue pendiente. Marque «Reservar lo disponible y dejar el resto en backorder» o pídale al vendedor que retire y ajuste.
- **«La solicitud caducó pero la veo “Pendiente”.»** El trabajo corre cada 15 minutos; en ese rato se ve pendiente. Al intentar autorizarla sale el 409 de «caducó» y queda «Caducada». En **Sistema › Trabajos programados** se puede correr «Caducar las solicitudes de autorización por vencido» con «Ejecutar ahora».
- **«Cambié las horas de caducidad y no pasó nada con las pendientes.»** Es lo esperado: aplica a las solicitudes nuevas.
- **«La promesa no alcanza.»** Lo ya usado + el total de la orden pasa del monto. Dé una promesa nueva (reemplaza a la anterior) o pida autorización para esa orden.
- **«Cancelé una orden pero la promesa no recuperó el monto.»** Es lo esperado: cancelar no devuelve lo consumido. Dé una promesa nueva si hace falta.
- **«Quiero ver quién autorizó una orden.»** En el historial de la orden («Vencido autorizado por … (solicitado por …)» o «Autorizada por promesa de pago de …») y en la bitácora (entidad `SALES_AUTH`: solicitudes, promesas y topes) y de seguridad.
- **«¿Se puede autorizar desde la app?»** No. Desde la app solo se pide y se retira; quien autoriza lo hace en la web.
- **Qué mirar en general:** la cola con «Todas» y el filtro de estado para ver el historial de solicitudes de una orden; la ficha del cliente › «Promesa de pago» para su historial; el usuario › «Tope de autorización» para su tope.

## 12. Lo que NO hace

- **No autoriza desde la app móvil** (solo pide, ve el estado y retira).
- **No es un presupuesto:** el tope se compara con cada autorización por separado, no se acumula.
- **No devuelve** lo consumido de una promesa al cancelar una orden, ni al revocarla.
- **No cambia las órdenes ya solicitadas** al revocar una promesa o al vencerse.
- **No bloquea ni pide autorización** para modificaciones de órdenes, adiciones ni transporte (capítulo 69, 9.2).
- **No avisa al cliente** de nada de esto, ni de la solicitud ni de la promesa.
- **No borra** solicitudes, promesas ni topes: quedan en la bitácora (el tope «quitado» queda inactivo).
- **No crea permisos nuevos** ni cambia el bloqueo del Lote 257.

## 13. Autorización del cambio de término de pago (2026-12-15)

**Qué hace.** Cuando un vendedor cambia el término de pago de una orden a uno **distinto del perfil del cliente** y la **envía**, la orden **se envía igual** (queda **Solicitada**, completa y con su inventario reservado), pero queda **pendiente de autorización del cambio de término**: **no se despacha ni se factura** hasta que alguien con el permiso la apruebe. La solicitud sale en la **misma** cola «Pendientes de autorización», con el tipo **Término de pago**.

### 13.1 Permisos

| Qué | Permiso | Quién lo trae |
|---|---|---|
| Cambiar el término de pago de una orden (con motivo) | `sales.payment.loosen` «Cambiar términos de pago» | Supervisor de ventas y Admin de compañía (a un vendedor se le da a mano) |
| Aprobar o rechazar el cambio de término (y ver todas esas solicitudes) | `sales.payment.approve` «Aprobar cambios de término de pago» | Supervisor de ventas, Oficina de ventas y Admin de compañía |

- **Sin «Cambiar términos de pago»** el vendedor no puede cambiar el término: el campo sale fijo con el del cliente y el servidor responde **403** `Falta el permiso 'sales.payment.loosen'.`
- **Con «Cambiar términos de pago» pero sin «Aprobar…»**: puede cambiarlo (con motivo) y, al enviar la orden, queda la solicitud. En la pantalla, debajo de la forma de pago, sale: «Al enviar la orden, este cambio queda pendiente de aprobación…».
- **Con «Aprobar…»** (supervisor, oficina, administrador): el cambio que hace él mismo no pide nada (como antes).
- Módulo: **Órdenes de venta** (`SALES_ORDERS`).

### 13.2 El flujo

1. El vendedor escoge el término distinto, escribe el motivo y envía la orden (web, pedido guiado, app con y sin conexión). Al terminar ve: «Se pidió autorización para cambiar el término de pago a Crédito (60 días); la orden sigue su curso y quedará pendiente hasta que se apruebe.».
2. La orden queda **Solicitada** con el chip **«Pendiente de autorización del cambio de término»** (lista, ficha y «Mis pedidos» de la app) y el aviso con el término pedido, el del cliente y el motivo.
3. Quien aprueba recibe el aviso **«Orden OV-… : cambio de término de pago por aprobar»** (campana y correo; regla de aviso administrada «Ventas: cambio de término de pago por aprobar»).
4. En **Ventas → Pendientes de autorización** la fila sale con el tipo **Término de pago** y «Pide Crédito (60 días) · cliente: 30 días». El filtro **Tipo** separa Vencido y Término de pago.
5. **Aprobar** (comentario opcional): la orden sigue con el término pedido y **ya se puede despachar y facturar**. **Rechazar** (motivo obligatorio): la orden **vuelve a la forma de pago del perfil del cliente** y sigue su curso; la bitácora de la orden dice «Cambio de término de pago a … rechazado por …: … La orden vuelve a la forma de pago del cliente (…).».
6. El vendedor recibe **«Término de pago de la orden OV-…: aprobado / rechazado / caducado»**.

![La orden pendiente del cambio de término](frontend/img/termino-pago-orden-pendiente.png)

![La cola con el tipo «Término de pago»](frontend/img/termino-pago-cola.png)

![El detalle de la solicitud del cambio de término](frontend/img/termino-pago-detalle.png)

![La orden con el cambio rechazado](frontend/img/termino-pago-rechazado.png)

### 13.3 Qué bloquea mientras está pendiente

| Acción | Qué pasa |
|---|---|
| Despachar (recolección) | 422 `La orden espera la autorización del cambio de término de pago: no se despacha ni se factura hasta que se apruebe o se rechace.` |
| Tablero de despacho y la pistola | La orden no sale hasta que se resuelva |
| Facturar al solicitar (base ON_REQUEST) | No se factura hasta que se resuelva |
| Cancelar la orden | Se puede; la solicitud queda retirada |
| Modificar la orden | Se puede; si cambia el término otra vez la solicitud se reemplaza, si vuelve al del cliente se retira |

### 13.4 Caducidad, retirar y las dos solicitudes a la vez

- Caduca a las mismas horas que la del vencido (Ajustes, 48 por omisión). **Caducada = vuelve a la forma de pago del cliente** (nunca se queda detenida).
- La retira quien la pidió o quien aprueba: la orden vuelve a la forma de pago del cliente.
- Una orden puede tener a la vez una solicitud por **vencido** y otra por **término de pago** (por ejemplo, la del vencido se autoriza y la orden trae un término distinto: la del término se pide a nombre del vendedor).

### 13.5 API

| Qué | Endpoint | Permiso |
|---|---|---|
| La cola (filtro por tipo) | `GET /api/v1/sales-orders/authorizations?kind=PAYMENT_TERM` | `sales.create`, `orders.overdue_override` o `sales.payment.approve` |
| Aprobar | `POST /api/v1/sales-orders/authorizations/{id}/approve` | `sales.payment.approve` (para esta clase) |
| Rechazar | `POST /api/v1/sales-orders/authorizations/{id}/reject` | `sales.payment.approve` (para esta clase) |
| Retirar | `POST /api/v1/sales-orders/{id}/request-authorization/withdraw?kind=PAYMENT_TERM` | `sales.create` (la propia) o `sales.payment.approve` |

La orden trae `awaitingPaymentTermAuthorization` y `paymentTermAuthorization` (con `requestedPaymentLabel` y `clientPaymentLabel`); la lista trae `awaitingPaymentTermAuthorization`.

### 13.6 Mensajes

| Cuándo | Mensaje | HTTP |
|---|---|---|
| Aprobar o rechazar sin el permiso | `Falta el permiso 'sales.payment.approve'.` | 403 |
| Cambiar el término sin el permiso | `Falta el permiso 'sales.payment.loosen'.` | 403 |
| Despachar con el cambio pendiente | `La orden espera la autorización del cambio de término de pago: no se despacha ni se factura hasta que se apruebe o se rechace.` | 422 |
| Tipo desconocido en la cola o al retirar | `El tipo de autorización debe ser OVERDUE o PAYMENT_TERM.` | 400 |
| Rechazar sin motivo | `Escriba el motivo del rechazo.` | 400 |
| Ya no está pendiente | `La solicitud de autorización ya no está pendiente.` | 409 |
| Caducó al querer aprobarla | `La solicitud de autorización caducó: el vendedor puede volver a pedirla.` | 409 |
