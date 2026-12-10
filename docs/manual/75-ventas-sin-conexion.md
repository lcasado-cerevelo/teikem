# 75 — Ventas sin conexión: la descarga del vendedor y el envío de pedidos (servidor y app)

<!-- kemi:staff -->

Lote 266 (2026-12-09). Primera parte del **pedido de venta sin conexión** (Lotes 266 a 268, diseño en `docs/lote266-267-268-diseno.md`). Este capítulo cubre el **servidor**: lo que la app del vendedor descarga para tomar pedidos sin señal y cómo el servidor recibe esos pedidos cuando vuelve la señal. La **app del vendedor** con la descarga y el pedido tomado sin conexión (Lote 267) está en la [sección 10](#10-la-app-del-vendedor-descarga-y-pedido-sin-conexión-lote-267); «Pendientes de enviar», «Sincronizar» y la resolución de motivos llegan con el Lote 268.

1. El servidor **sigue siendo el único que decide**: precios, inventario, crédito, vencido, forma de pago y firma. El teléfono baja **resultados ya calculados** (el precio de cada cliente incluido) y nunca recalcula reglas.
2. Cada pedido del teléfono lleva su **clave** (un UUID creado en el teléfono) y su **revisión** (sube con cada edición). Repetir el envío **nunca duplica** la orden.
3. Dos modos de envío: **CHECK** (sube el pedido como **borrador** y devuelve los problemas; no reserva, no solicita, no manda correo) y **SUBMIT** (con la confirmación del Lote 261: **solicita** la orden, que reserva y manda el correo como siempre).

Las órdenes de venta en general están en el capítulo [18](18-ordenes-de-venta.md), el pedido guiado de la app en el [48](48-pedido-guiado.md), la confirmación del envío en el Lote 261 y el vencido en los capítulos [69](69-cuentas-por-cobrar-y-morosidad.md) y [70](70-autorizacion-de-ventas-a-clientes-con-vencido.md).

## 1. Qué es y para quién

- **El vendedor en la calle**: con la descarga del día toma pedidos completos aunque no haya señal; al volver la señal la app los envía.
- **La oficina de ventas**: ve los pedidos que subieron como borrador (modo CHECK) antes de que el vendedor los confirme, y las órdenes solicitadas como siempre.
- **Soporte**: las secciones 8 y 9 dicen qué mensaje sale, con qué código HTTP, y qué hacer.

## 2. Permisos, módulo y ajuste de la compañía

| Qué | Permiso | Módulo |
|---|---|---|
| Descargar y enviar pedidos sin conexión (`/api/v1/sync/sales/*`) | `sales.create` **y** `sales.offline` (los dos) | `SALES_ORDERS` |
| Escribir un precio distinto en una línea | `sales.price` | `SALES_ORDERS` |
| Escoger una forma de pago más flexible que la del cliente | `sales.payment.loosen` | `SALES_ORDERS` |
| Autorizar crédito excedido o vencido al enviar | `orders.credit_override` / `orders.overdue_override` | `SALES_ORDERS` |
| Cambiar las horas que vale la descarga (Ajustes → Operación → Ventas) | `admin.tenant` | (Sistema) |

- El permiso nuevo **`sales.offline`** («Tomar pedidos sin conexión») lo traen las plantillas **Ventas**, **Oficina de ventas**, **Supervisor de ventas** y **Administrador de compañía**. Al actualizar la base se agregó, una sola vez, a los roles de cada compañía con esos nombres y a **todo rol activo que ya tuviera `sales.create`** (nunca se quitó nada).
- **Horas que vale la descarga** (`salesOfflineMaxAgeHours` en `PUT /api/v1/tenant/settings`): de 1 a 720, por omisión **72**. Pasado ese tiempo la app no toma pedidos nuevos hasta sincronizar; avisa desde las **12 horas**. El servidor igual vuelve a evaluar todo al recibir el pedido.

## 3. La descarga (completa, por generación)

La app baja todo cada vez (no «solo lo que cambió»): la cartera, los precios y el crédito cambian sin bitácora (pedidos nuevos, cobros importados). Baja a una **generación nueva** y solo al completarla reemplaza la anterior, así una descarga a medias nunca deja el teléfono sin datos.

| Endpoint | Qué trae |
|---|---|
| `GET /api/v1/sync/sales/meta` | Hora del servidor y de la generación (`generatedAtUtc`), horas que vale la descarga (`maxAgeHours`) y cuándo avisar (`warnAgeHours`), si hay fotos, la confirmación del envío de la compañía (`submitMode`, `submitWindowMinutes`), formas de pago y términos con su etiqueta, almacenes (el principal marcado), consignatarios compartidos, permisos útiles, cómo se armó la cartera (`portfolioMode`) y conteos para la barra de progreso |
| `GET /api/v1/sync/sales/clients` | La cartera: código, nombre, estatus (`ACTIVE`, `PROSPECT`, `SUSPENDED`), término de pago, si exige firma, exención de IVU (`NONE`, `ALL`, `PARTIAL`), cadena, dirección física, consignatarios propios, **crédito** (límite, en curso, disponible), **vencido** (decisión, monto, días, foto vieja, fecha de corte, promesa de pago vigente) y las **formas de pago** del Lote 260 |
| `GET /api/v1/sync/sales/products` | Los productos vendibles (los mismos del catálogo del pedido) con el **precio general** ya resuelto, la oferta que los presenta, la foto y la tasa de IVU |
| `GET /api/v1/sync/sales/prices` | Solo las **excepciones** de precio de cada cliente frente al general (lista del cliente, de su cadena, oferta solo para él, kits de oferta que solo él compra o que a él no se le venden) |
| `GET /api/v1/sync/sales/stock` | Lo disponible para vender por producto y almacén: lo mismo que `GET /api/v1/sales-orders/stock` |

- **Páginas**: `clients`, `products` y `prices` vienen en páginas de hasta **500** (`take`); la respuesta trae `nextCursor` y se pide la siguiente página con `cursor` igual a ese valor (sin interpretarlo) hasta que venga vacío.
- **La cartera** (decisión D9): los clientes activos de las rutas donde el vendedor es **titular o apoyo vigente** (la ruta del cliente o, si no tiene, la de su representante) más los que lo tienen de **vendedor preferido** (`portfolioMode = ROUTE`). Si no tiene ninguno, todos los clientes activos hasta **3 000** (`portfolioMode = ALL`; `counts.clientsCapped` dice si hubo más).
- **El precio de un cliente** = su renglón en `prices` o, si no tiene, el precio general de `products`. Un producto con `soldToAll = false` solo se le vende a quien tiene su renglón con `available = true`; un renglón con `available = false` dice que ese producto no se le vende a ese cliente. Es exactamente lo que daría el catálogo del pedido en línea (una prueba lo compara cliente por cliente).
- Los campos sin valor (por ejemplo, el límite de crédito de un cliente sin límite) **no vienen** en la respuesta.

## 4. El envío de pedidos

`POST /api/v1/sync/sales/orders` con:

```json
{
  "mode": "CHECK",
  "auth": { "authMethod": "PASSWORD", "password": "…", "mfaCode": "123456" },
  "orders": [
    {
      "clientOrderKey": "7b0c…", "revision": 1, "capturedAtUtc": "2026-12-09T14:05:00Z", "catalogGeneratedAtUtc": "2026-12-09T11:00:00Z",
      "clientPublicId": "…", "warehousePublicId": "…", "deliveryMode": "DELIVERY", "consigneePublicId": "…",
      "paymentMethod": "CREDIT", "paymentTerm": "NET30", "authorizedByName": "María", "signaturePngBase64": "iVBOR…",
      "lines": [ { "productPublicId": "…", "quantity": 2, "expectedUnitPrice": 7.00 } ],
      "allowBackorder": false, "overrideCredit": false, "overrideOverdue": false, "acceptNewPrices": false,
      "requestAuthorization": { "note": "Cliente de años" }, "discard": false, "localConfirmation": "BIOMETRIC"
    }
  ]
}
```

- De **1 a 20** pedidos por envío; se procesan en el orden en que se tomaron, **cada uno por su cuenta** (el error de uno no detiene a los demás).
- `auth` solo con **SUBMIT**, **una sola vez** para todos los pedidos del envío, con las reglas del Lote 261 (contraseña y código MFA, solo contraseña desde la red de confianza, o `SESSION` en el modo WINDOW). La contraseña nunca se guarda en el teléfono.
- `expectedUnitPrice` = el precio que el teléfono mostró; sirve para avisar si cambió (sección 6). `unitPrice` solo con `sales.price`.
- `serverUpdatedAtUtc` = la hora de la orden que el teléfono vio la última vez (la devuelve cada resultado); sirve para saber si la oficina la cambió.
- `localConfirmation` = lo que pidió el teléfono al guardar el pedido (`BIOMETRIC` o `NONE`); queda en la bitácora de seguridad.
- El teléfono **no manda** `Idempotency-Key` a este endpoint: la idempotencia es por pedido (clave y revisión).
- La respuesta es **200** con `serverTimeUtc` y un resultado por pedido, en el orden en que llegaron: `clientOrderKey`, `revision`, `outcome`, `order` (número, estatus, total, backorder, espera aprobación del cliente, espera autorización, vencido, `updatedAtUtc`) y `problems` (código, mensaje, campo, línea, producto, pedido y disponible, precio anterior y nuevo, acciones).

## 5. Qué pasa con cada pedido

| Situación | Qué hace el servidor | `outcome` |
|---|---|---|
| Clave nueva | Crea el borrador con las reglas de siempre (precio del servidor, forma de pago del Lote 260, envío, zona) y la firma | según el modo |
| Misma clave y **misma revisión** | Es una repetición: no vuelve a aplicar el contenido; en SUBMIT intenta solicitar si sigue en borrador | según el modo |
| Revisión **menor** | Es un envío viejo: no toca nada y devuelve cómo está la orden | `CHECKED` |
| Revisión **mayor** con la orden en borrador | Reemplaza el borrador con lo nuevo | según el modo |
| La oficina cambió el borrador después de lo que vio el teléfono | No lo pisa (decisión D12) | `NEEDS_ATTENTION` (`edited_elsewhere`) |
| La orden ya está solicitada | Devuelve la misma orden con su número; no la toca ni la duplica; el correo salió una sola vez | `ACCEPTED` |
| La orden espera autorización por vencido | No la edita | `AWAITING_AUTHORIZATION` (o `order_locked` con revisión mayor) |
| La orden se canceló en la oficina | Ya no se envía | `CANCELLED` |
| `discard = true` | Cancela el borrador propio («Descartado por el vendedor desde la app»); uno ya solicitado no | `DISCARDED` |
| La clave es de otra persona | No toca nada | `NEEDS_ATTENTION` (`key_conflict`) |

**CHECK**: después de crear o actualizar el borrador, revisa lo que pasaría al solicitar hoy (faltante, crédito, vencido) **sin reservar ni mandar correo**. Sin problemas = `CHECKED`; con alguno que detiene = `NEEDS_ATTENTION`.

**SUBMIT**: solicita la orden como «Enviar pedido» (reserva y deja el aviso de la orden solicitada, que manda el correo una sola vez). Queda `ACCEPTED`, guarda el método de confirmación en la orden y escribe el evento de seguridad REAUTH `sales_submit` con `offline = true`, la fecha en que se tomó, la clave y la confirmación del teléfono. Con **«Pedir autorización al sincronizar»** (`requestAuthorization`) y el cliente bloqueado por vencido, crea la solicitud del Lote 258 y queda `AWAITING_AUTHORIZATION`: el correo de la orden sale cuando la autoricen.

Dos envíos a la vez con la misma clave crean **una sola** orden (el índice único de la base corta el segundo, que devuelve la misma).

## 6. Motivos por pedido y acciones

| Código | Mensaje | Acciones que ofrece la app |
|---|---|---|
| `insufficient_stock` | «No alcanza el inventario de {sku}: pedido {n}, disponible {m}, faltante {f}.» (el de siempre, por línea, con `ordered` y `available`) | Cambiar cantidad · Quitar producto · Dejar en backorder · Reintentar |
| `credit_exceeded` | «El cliente excede su límite de crédito: límite …, en curso …, esta orden ….» | Cambiar cantidades · Autorizar crédito · Reintentar |
| `overdue_blocked` | El aviso de facturas vencidas del Lote 257 | Pedir autorización · Autorizar y solicitar · Reintentar |
| `price_changed` | «Cambió el precio de {n} producto(s) desde la descarga: el total pasa de {antes} a {ahora}.» | Aceptar precios nuevos · Editar · Descartar |
| `price_lowered` (informativo) | «Bajó el precio de {n} producto(s) desde la descarga: se tomó el precio nuevo y el total pasa de {antes} a {ahora}.» | — |
| `product_unavailable` | «El producto {sku} ya no se vende (dado de baja o fuera de oferta).» | Quitar producto |
| `client_inactive` / `client_suspended` | «El cliente está inactivo; no se le puede vender.» / «El cliente está suspendido: no se le puede solicitar una orden.» | Descartar |
| `payment_not_allowed` | La explicación del Lote 260 (forma de pago más flexible que la del cliente) | Cambiar forma de pago |
| `signature_required` | «Este cliente exige el nombre y la firma de quien autoriza el pedido.» | Firmar |
| `order_locked` | «La orden espera autorización por facturas vencidas: retire la solicitud para editarla o solicitarla.» | Ver en «Mis pedidos» |
| `edited_elsewhere` | «La orden {número} se modificó en la oficina; revise antes de enviar.» | Traer la versión del servidor · Descartar |
| `order_cancelled` | «La orden {número} se canceló en la oficina; este pedido ya no se puede enviar.» | Descartar |
| `key_conflict` | «Ese pedido pertenece a otro usuario.» | Descartar |
| `overdue_warning` (informativo) | El aviso de vencido (modo «Solo avisar» o ya resuelto por el pedido) | — |
| `validation` / `not_found` / `forbidden` / `conflict` | El mensaje exacto del servidor | Editar · Reintentar |

**Precios (decisión D5)**: si algún precio **subió** desde la descarga, el pedido requiere atención hasta que el vendedor acepte los precios nuevos (`acceptNewPrices`), porque el cliente firmó otro total. Si **bajó**, se toma el precio nuevo y se avisa.

## 7. Validación del envío

Antes de tocar cualquier pedido, el envío completo se rechaza con **400** si:

- `mode` no es `CHECK` ni `SUBMIT`: «El modo debe ser CHECK o SUBMIT.»
- no trae de 1 a 20 pedidos: «Mande entre 1 y 20 pedidos por sincronización.»
- un pedido no trae clave o la repite en el mismo envío: «Cada pedido necesita su clave y no se puede repetir en el mismo envío.» (campo `orders[i].clientOrderKey`)
- la revisión es menor que 1: «La revisión del pedido debe ser 1 o mayor.»
- la fecha en que se tomó es futura (más de 10 minutos): «La fecha en que se tomó el pedido no puede ser futura.»
- `localConfirmation` no es `BIOMETRIC` ni `NONE`: «La confirmación en el teléfono debe ser BIOMETRIC o NONE.»

Con **SUBMIT**, los de siempre del Lote 261: 400 en `authMethod` sin método o con uno desconocido, 400 «Escriba su contraseña para enviar el pedido.» y «Contraseña incorrecta.» en `password` (el intento cuenta para el bloqueo de la cuenta), 400 en `mfaCode`, y **403 `aal2_required`** si se usa la huella o la sesión sin una verificación reciente.

## 8. Mensajes y códigos HTTP

| Mensaje | HTTP | Dónde |
|---|---|---|
| «El modo debe ser CHECK o SUBMIT.» | 400 | `POST orders`, campo `mode` |
| «Mande entre 1 y 20 pedidos por sincronización.» | 400 | `POST orders`, campo `orders` |
| «Cada pedido necesita su clave y no se puede repetir en el mismo envío.» | 400 | `orders[i].clientOrderKey` |
| «La revisión del pedido debe ser 1 o mayor.» | 400 | `orders[i].revision` |
| «La fecha en que se tomó el pedido no puede ser futura.» | 400 | `orders[i].capturedAtUtc` |
| «La confirmación en el teléfono debe ser BIOMETRIC o NONE.» | 400 | `orders[i].localConfirmation` |
| «Contraseña incorrecta.» | 400 | `password` (SUBMIT) |
| «Esta acción requiere reautenticación reciente (AAL2).» | 403 | SUBMIT con huella o sesión sin verificación reciente |
| (sin cuerpo propio: política de permisos) | 403 | Sin `sales.create` o sin `sales.offline` |
| «El módulo 'SALES_ORDERS' no está habilitado para esta compañía.» | 403 | Módulo apagado |
| «El máximo por página es 500.» | 400 | `take` mayor que 500 |
| «El cursor no es válido.» | 400 | `cursor` que no salió de este API |
| «Las horas de antigüedad de la descarga de ventas deben estar entre 1 y 720.» | 400 | `PUT /tenant/settings`, campo `salesOfflineMaxAgeHours` |

Los motivos por pedido (sección 6) no son errores HTTP: vienen dentro de la respuesta **200**, en el idioma de la persona.

## 9. Casos frecuentes

- **El vendedor envió dos veces el mismo pedido** (se cortó la señal a la mitad): la segunda vez el servidor devuelve la misma orden con su número; no hay orden repetida ni segundo correo.
- **La oficina corrigió el borrador que subió el vendedor**: el teléfono recibe `edited_elsewhere` y no pisa el cambio. El vendedor trae la versión del servidor (la app manda su `updatedAtUtc` como `serverUpdatedAtUtc`) o descarta su pedido.
- **El pedido quedó «Requiere atención» por precio**: el precio subió desde la descarga. El vendedor revisa con el cliente y acepta los precios nuevos o edita el pedido.
- **El cliente está bloqueado por vencido**: si el pedido traía «Pedir autorización al sincronizar», queda esperando autorización y se solicita solo al autorizarlo (con su correo). Si no, el vendedor la pide o, con `orders.overdue_override`, autoriza y solicita.
- **La descarga tiene más de 72 horas**: la app no toma pedidos nuevos hasta sincronizar. La compañía puede cambiar las horas en Ajustes → Operación → Ventas.
- **Un vendedor sin ruta ve muchos clientes**: sin ruta ni clientes preferidos, la cartera son todos los clientes activos (hasta 3 000). Asignarle su ruta en Análisis de ventas la reduce.
- **El modo CHECK nunca manda correo** ni reserva: la orden queda en borrador, visible para la oficina, hasta que el vendedor confirme (SUBMIT).

## 10. La app del vendedor: descarga y pedido sin conexión (Lote 267)

Lote 267 (2026-12-09). La app móvil del vendedor (`app-movil`) **descarga** lo que necesita para vender sin señal y **toma el pedido completo en el teléfono**: cliente de la cartera, productos con el precio de ese cliente, cantidades, entrega, forma de pago, nombre y firma. El pedido queda **guardado en el teléfono** como «Pendiente de enviar». Enviarlo al servidor, el aviso al volver la señal, «Sincronizar» y resolver los motivos (faltante, precio, crédito, vencido) son del **Lote 268**: en esta versión el pedido espera en el teléfono.

Con señal la app sigue como siempre: «Nuevo pedido» guarda el borrador en el servidor y «Enviar pedido» lo solicita en el momento (Lotes 226 y 261).

### 10.1 Quién puede

| Qué | Permiso | Módulo |
|---|---|---|
| Descargar la cartera y tomar pedidos sin conexión en la app | `sales.create` **y** `sales.offline` | `SALES_ORDERS` |
| Escoger otro consignatario que no sea la dirección física | además `locations.read` (como con señal) | `SALES_ORDERS` |
| Dar de alta un cliente nuevo | No se puede sin conexión (decisión D11): hace falta señal | — |

Sin `sales.offline`, la app se comporta como antes: sin señal no se puede hacer un pedido y el recuadro de arriba lo dice («Tu usuario no tiene el permiso para tomar pedidos sin conexión: se necesita señal para hacer un pedido.»).

### 10.2 La descarga en el teléfono

- **Cuándo**: sola, al abrir la app, al volver la señal, al volver la app al frente y cada 15 minutos con la app abierta, **si no hay datos o tienen 4 horas o más**; y cuando el vendedor toca **«Actualizar datos»** (en «Pedidos» y en el paso Cliente del pedido). No hay descarga con la app cerrada (la app no tiene tarea en segundo plano para esto).
- **Qué baja**: `meta` → `clients` (de 500 en 500, con su cursor) → `products` → `prices` → existencias (`GET /api/v1/sync/sales/stock`, lo mismo que `GET /sales-orders/stock`). Solo para las compañías donde la persona tiene `sales.create` y `sales.offline`.
- **Por generación**: baja todo a una copia nueva y solo al terminar reemplaza la anterior. Si se corta (sin señal, error del servidor), **se quedan los datos anteriores** y el recuadro lo dice.
- **Avance**: «Descargando… 65 % · precios» con su barra. Al terminar: «Datos del 09/12 10:30 (hace 0 h)» (fecha y hora del teléfono).
- **Dónde se guarda**: en la base del teléfono (SQLite), sin cifrar (decisión D13: protege el bloqueo de la app). **Cerrar sesión borra la cartera y los precios descargados**; los pedidos guardados se tratan aparte (sección 10.7).
- **Fotos**: esta versión no descarga las fotos de los productos; sin señal la tarjeta de la oferta muestra «Sin foto».

![Descarga en curso en «Pedidos»](frontend/img/l267-app-descarga-es-light.png)

![Descarga terminada: «Datos del … (hace 0 h)» y «Actualizar datos»](frontend/img/l267-app-descargado-es-light.png)

### 10.3 Antigüedad de la descarga (decisión D4)

| Antigüedad (reloj del teléfono) | Qué pasa |
|---|---|
| Menos de 12 horas | Normal: se toman pedidos sin conexión |
| De 12 horas al límite | Aviso: «Los datos tienen más de 12 horas: actualízalos cuando tengas señal.»; se siguen tomando pedidos |
| El límite o más (`salesOfflineMaxAgeHours`, por omisión **72**) | No se empiezan pedidos nuevos sin conexión: «La descarga tiene más de 72 horas: sincroniza para tomar pedidos nuevos.». Los pedidos ya guardados se pueden seguir corrigiendo |
| Nunca se descargó | «No hay datos descargados para tomar pedidos sin conexión.»: hace falta conectarse una vez |

El límite lo pone la compañía (sección 2) y llega con `meta.maxAgeHours`; el aviso con `meta.warnAgeHours`. Si el reloj del teléfono va hacia atrás, cuenta como 0 horas. El servidor vuelve a revisar todo al recibir el pedido, sea cual sea su antigüedad.

![Aviso de las 12 horas](frontend/img/l267-app-aviso-12h-es-light.png)

![Con más de 72 horas no se empieza un pedido nuevo](frontend/img/l267-app-bloqueo-72h-es-light.png)

### 10.4 Tomar un pedido sin conexión

El pedido se toma **en el teléfono** cuando no hay señal o cuando el vendedor, con señal, activa **«Tomar este pedido sin conexión»** en el paso Cliente (solo antes de empezar). Arriba se ve «Sin conexión» y «Pedido en el teléfono». Son los mismos cuatro pasos de siempre:

1. **Cliente**: busca en la cartera descargada por número, nombre o cadena (sin tildes; sin escribir muestra los primeros por nombre). Se ven el chip de **vencido** (Lote 257, con lo descargado) y el **crédito disponible estimado**. La forma de pago sale de las formas del cliente (Lote 260: lista corta sin `sales.payment.loosen`, todas y el «Motivo» con el permiso). «Cliente nuevo» no se ofrece: «Para dar de alta un cliente necesitas conexión.».
2. **Productos**: los mismos de siempre con el **precio de ese cliente** (su lista, su cadena u oferta; si no, el general). Lo que a ese cliente no se le vende no sale. «Disponible: N» y el backorder salen de las existencias descargadas: «Existencias del 09/12 10:30: solo avisan; el servidor revisa el inventario al enviar.».
3. **Entrega**: entrega o recogido; a dónde (la dirección física del cliente; con `locations.read`, sus consignatarios y los compartidos de la compañía). El resumen es el **«Total estimado»** = subtotal + **IVU estimado** por producto (con la exención del cliente) y **«El envío se calcula al enviar»** (decisión D14).
4. **Autorización**: nombre y firma (obligatorios si el cliente los exige), los avisos de la sección 10.5 y **«Guardar para enviar»**. Si el teléfono tiene huella (o PIN), se pide para confirmar: queda como la confirmación del teléfono (`localConfirmation = BIOMETRIC`). Si no se confirma: «No se confirmó en el teléfono: el pedido sigue como borrador.».

Cada «Siguiente» guarda el pedido **en el teléfono** («Sin conexión: cada paso se guarda en el teléfono.»): si la app se cierra, se retoma desde «Pedidos». Al final: «Pedido guardado en el teléfono — Queda «Pendiente de enviar»: el servidor revisará precios, inventario y crédito al enviarlo.».

![Paso Cliente sin conexión: la cartera descargada](frontend/img/l267-app-cliente-buscar-es-light.png)

![El cliente con su vencido y su crédito estimado](frontend/img/l267-app-cliente-es-light.png)

![Productos con el precio del cliente y el backorder según las existencias descargadas](frontend/img/l267-app-productos-es-light.png)

![Entrega con el total estimado](frontend/img/l267-app-entrega-es-light.png)

![Autorización: avisos, «Pedir autorización al sincronizar», firma y «Guardar para enviar»](frontend/img/l267-app-autorizacion-es-light.png)

![Pedido guardado en el teléfono](frontend/img/l267-app-guardado-es-light.png)

### 10.5 Avisos (solo avisan; el servidor decide al recibir el pedido)

| Aviso | De dónde sale | Qué hace al enviarlo (Lote 268) |
|---|---|---|
| Chip de vencido (rojo = se detendrá, ámbar = solo avisa) | El vencido descargado del cliente (decisión NONE/WARN/BLOCK) | El servidor vuelve a evaluar el vencido de hoy |
| «Pedir autorización al sincronizar» con su nota (solo con el chip rojo) | Lo escoge el vendedor (decisión D8) | Si sigue bloqueado, el servidor crea la solicitud de autorización |
| «Crédito disponible estimado: $X (límite $Y)» y «Este pedido pasaría el crédito por $Z…» | Disponible descargado **menos los otros pedidos sin enviar del mismo cliente** (decisión D7) | El servidor revisa el crédito de hoy |
| «Productos que no alcanzan según las existencias descargadas: N.» y «Si falta, dejar en backorder» | Existencias descargadas (decisión D6) | Con la casilla, lo que falte queda en backorder; sin ella, el pedido pide atención |
| «IVU estimado» con exención parcial: «el IVU real puede ser menor» | Exención descargada del cliente (`ALL` / `PARTIAL`) | El servidor calcula el impuesto real |

Ninguno impide guardar el pedido.

### 10.6 Estados del pedido en el teléfono

Cada pedido tiene su **clave** (UUID creado en el teléfono) y su **revisión**: empieza en 1 y sube cada vez que cambia su contenido (lo que viaja al servidor; cambiar solo de paso no la sube).

| Estado | Qué quiere decir | Quién lo pone |
|---|---|---|
| Borrador en el teléfono | A medias: se guardó algún paso pero no se tocó «Guardar para enviar» | El asistente |
| Pendiente de enviar | Completo y confirmado; espera el envío | «Guardar para enviar» o corregir uno con motivos |
| Enviando · Enviada · Esperando autorización · Falta confirmar · Requiere atención | Lo que pasó al enviarlo | La sincronización (Lote 268) |
| Descartado | El vendedor lo descartó | Lote 268 |

«Borrador en el teléfono», «Pendiente de enviar», «Enviando», «Falta confirmar» y «Requiere atención» cuentan como **sin enviar**.

### 10.7 «Pedidos», Inicio y cerrar sesión

- **«Pedidos»** muestra arriba el estado de la descarga, el aviso **«Tienes N pedidos sin enviar»** y la lista **«Guardados en el teléfono»** (cliente, estado, fecha, líneas y total estimado). Tocar uno lo abre para corregirlo: un borrador donde se quedó; uno pendiente en Autorización.
- **Inicio** muestra el mismo aviso; tocarlo abre «Pedidos».
- **Cerrar sesión desde Perfil** con pedidos sin enviar avisa: «Tienes N pedido(s) sin enviar. Si cierras la sesión se perderán.». «Cerrar sesión igual» **borra esos pedidos** del teléfono. Un cierre automático (la sesión venció o el servidor la cerró) **no** los borra: quedan guardados para cuando la misma persona vuelva a entrar en ese teléfono (otra persona no los ve).

![«Pedidos» con el aviso y el pedido guardado en el teléfono](frontend/img/l267-app-mis-pedidos-es-light.png)

![Retomar el pedido: abre en Autorización como «Pendiente de enviar»](frontend/img/l267-app-retomar-es-light.png)

![Inicio con «Tienes 1 pedido sin enviar»](frontend/img/l267-app-inicio-es-light.png)

### 10.8 Mensajes de la app (en el teléfono, sin código HTTP)

| Mensaje | Cuándo |
|---|---|
| «Tu usuario no tiene el permiso para tomar pedidos sin conexión: se necesita señal para hacer un pedido.» | Sin señal y sin `sales.offline` |
| «No hay datos descargados para tomar pedidos sin conexión. Conéctate para descargar tu cartera.» | Sin señal y nunca se descargó |
| «La descarga tiene más de 72 horas: sincroniza para tomar pedidos nuevos.» | Pedido nuevo con la descarga vencida (el número es el límite de la compañía) |
| «Los datos tienen más de 12 horas: actualízalos cuando tengas señal.» | Descarga de 12 horas o más |
| «No se pudo descargar: sin señal. Se quedan los datos anteriores.» | La descarga se cortó por la señal |
| «No se pudo descargar: tu usuario no tiene el permiso de ventas sin conexión.» | El servidor respondió 403 a la descarga |
| «No se pudo descargar. Se quedan los datos anteriores; intenta otra vez.» | Otro error del servidor en la descarga |
| «Para dar de alta un cliente necesitas conexión.» | Paso Cliente sin conexión |
| «No se pudieron leer los datos del teléfono. Actualiza los datos con señal.» | La base del teléfono no respondió |
| «No se pudo guardar el pedido en el teléfono. Intenta otra vez.» | Falló el guardado local |
| «No se confirmó en el teléfono: el pedido sigue como borrador.» | Se canceló la huella al «Guardar para enviar» |
| «Ese pedido ya no se puede corregir en el teléfono.» | Se abrió un pedido que ya no es editable o es de otra persona |
| «Tienes N pedido(s) sin enviar. Si cierras la sesión se perderán.» | Cerrar sesión desde Perfil con pedidos sin enviar |

### 10.9 Casos frecuentes (app)

- **«No hay datos descargados» en la calle**: la app nunca descargó con señal (o se cerró sesión). Conéctese a una red, abra «Pedidos» y espere «Datos del …» o toque «Actualizar datos».
- **El precio en el teléfono es distinto al de la web**: el teléfono muestra el precio del cliente al momento de la descarga. Actualice los datos; al enviar, el servidor compara y avisa si subió (Lote 266, `price_changed`).
- **El crédito estimado dice que se pasa**: es un estimado (resta los otros pedidos sin enviar del mismo cliente). Se puede guardar; el servidor decide al enviar.
- **Quiero tomar el pedido en el teléfono aunque hay señal** (señal intermitente): active «Tomar este pedido sin conexión» antes de escoger el cliente.
- **Empecé un pedido con señal y se fue**: un borrador que ya está en el servidor sigue en línea y pide señal para avanzar. Los pedidos del teléfono son los que se empiezan sin señal o con la casilla.
- **Cerré sesión sin querer**: si fue desde Perfil y aceptó «Cerrar sesión igual», los pedidos sin enviar se borraron. Si la sesión venció sola, siguen en el teléfono al volver a entrar.

### 10.10 Lo que llega con el Lote 268

«Pendientes de enviar» con el estado de cada pedido, el envío automático en modo CHECK al volver la señal, «Sincronizar» con una sola confirmación (Lote 261) para enviar varios pedidos, las hojas para resolver cada motivo de la sección 6 y descartar un pedido.
