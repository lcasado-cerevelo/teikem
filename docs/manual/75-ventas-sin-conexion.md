# 75 — Ventas sin conexión: la descarga del vendedor y el envío de pedidos (servidor y app)

<!-- kemi:staff -->

Lote 266 (2026-12-09). Primera parte del **pedido de venta sin conexión** (Lotes 266 a 268, diseño en `docs/lote266-267-268-diseno.md`). Este capítulo cubre el **servidor**: lo que la app del vendedor descarga para tomar pedidos sin señal y cómo el servidor recibe esos pedidos cuando vuelve la señal. La **app del vendedor** con la descarga y el pedido tomado sin conexión (Lote 267) está en la [sección 10](#10-la-app-del-vendedor-descarga-y-pedido-sin-conexión-lote-267); «Pendientes de enviar», «Sincronizar» y la resolución de motivos (Lote 268) en la [sección 11](#11-pendientes-de-enviar-sincronización-y-resolución-lote-268); y lo que hace el teléfono para que los pedidos suban solos (sincronización en segundo plano de mejor esfuerzo, recordatorio y avisos locales, Lote 270) en la [sección 12](#12-pedidos-que-suben-solos-segundo-plano-recordatorio-y-avisos-lote-270).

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
| Escoger una forma de pago distinta de la del cliente (permiso «Cambiar términos de pago»; Lote 271: sin él, la del cliente queda fija) | `sales.payment.loosen` | `SALES_ORDERS` |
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
- **La cartera** (cambio del 2026-12-11): **todos los clientes activos de la compañía**, sin importar la ruta del vendedor y **sin tope** (un vendedor puede venderle a cualquier cliente), con sus precios, consignatarios, crédito y vencido.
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
- `auth` solo con **SUBMIT**, **una sola vez** para todos los pedidos del envío, con las reglas del Lote 261 (contraseña y código MFA, solo contraseña desde la red de confianza, o `SESSION` en el modo WINDOW). La contraseña nunca se guarda en el teléfono. **Lote 278:** un pedido puede traer además `deviceSignature` (la firma del teléfono registrado); ese pedido se solicita **sin** `auth` ([sección 14](#14-la-llave-del-teléfono-pedidos-sin-conexión-que-suben-y-se-solicitan-solos-lote-278-2026-12-30)).
- `expectedUnitPrice` = el precio que el teléfono mostró; sirve para avisar si cambió (sección 6). `unitPrice` solo con `sales.price`.
- `serverUpdatedAtUtc` = la hora de la orden que el teléfono vio la última vez (la devuelve cada resultado); sirve para saber si la oficina la cambió.
- `localConfirmation` = lo que pidió el teléfono al guardar el pedido (`BIOMETRIC` o `NONE`); queda en la bitácora de seguridad.
- El teléfono **no manda** `Idempotency-Key` a este endpoint: la idempotencia es por pedido (clave y revisión).
- La respuesta es **200** con `serverTimeUtc` y un resultado por pedido, en el orden en que llegaron: `clientOrderKey`, `revision`, `outcome`, `order` (número, estatus, total, backorder, cliente nuevo pendiente de aprobación, espera autorización, vencido, `updatedAtUtc`) y `problems` (código, mensaje, campo, línea, producto, pedido y disponible, precio anterior y nuevo, acciones).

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
| `payment_not_allowed` | La explicación del Lote 260 (Lote 271: forma de pago distinta de la del cliente, sin el permiso «Cambiar términos de pago»; pasa con una descarga anterior al lote) | Cambiar forma de pago |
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
- **¿Por qué baja tantos clientes?** La descarga trae todos los clientes activos de la compañía (sin tope): el vendedor puede venderle a cualquiera, aunque pertenezca a otra ruta.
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
| «IVU estimado» con exención parcial: «el IVU real puede ser menor» | Exención descargada del cliente (`ALL` / `PARTIAL`). La app **no conoce los períodos de exención por temporada** (ni los totales ni los parciales del Lote 275) | El servidor calcula el impuesto real, con los períodos de exención |

Ninguno impide guardar el pedido.

### 10.6 Estados del pedido en el teléfono

Cada pedido tiene su **clave** (UUID creado en el teléfono) y su **revisión**: empieza en 1 y sube cada vez que cambia su contenido (lo que viaja al servidor; cambiar solo de paso no la sube).

| Estado | Qué quiere decir | Quién lo pone |
|---|---|---|
| Borrador en el teléfono | A medias: se guardó algún paso pero no se tocó «Guardar para enviar» | El asistente |
| Pendiente de enviar | Completo y confirmado; espera el envío | «Guardar para enviar» o corregir uno con motivos |
| Enviando · Enviada · Esperando autorización · Falta confirmar · Requiere atención | Lo que pasó al enviarlo (sección 11.5) | La sincronización (Lote 268) |
| Descartado | El vendedor lo descartó (sección 11.7) | «Pendientes de enviar» (Lote 268) |

«Borrador en el teléfono», «Pendiente de enviar», «Enviando», «Falta confirmar» y «Requiere atención» cuentan como **sin enviar**.

### 10.7 «Pedidos», Inicio y cerrar sesión

- **«Pedidos»** muestra arriba el estado de la descarga, el aviso **«Tienes N pedidos sin enviar»** y el acceso **«Pendientes de enviar (N sin enviar)»** (Lote 268: reemplazó la lista mínima «Guardados en el teléfono» del Lote 267). Ahí se ve cada pedido con su estado y se corrige, se envía o se descarta (sección 11).
- **Inicio** muestra el mismo aviso; tocarlo abre «Pendientes de enviar» (Lote 268).
- **Cerrar sesión desde Perfil** con pedidos sin enviar avisa: «Tienes N pedido(s) sin enviar. Si cierras la sesión se perderán.». «Cerrar sesión igual» **borra esos pedidos** del teléfono. Un cierre automático (la sesión venció o el servidor la cerró) **no** los borra: quedan guardados para cuando la misma persona vuelva a entrar en ese teléfono (otra persona no los ve).

![«Pedidos» con el aviso y el acceso a «Pendientes de enviar»](frontend/img/l268-app-mis-pedidos-es-light.png)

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

### 10.10 Lo que llegó con el Lote 268

«Pendientes de enviar» con el estado de cada pedido, la subida automática en modo CHECK al volver la señal, «Sincronizar» con una sola confirmación (Lote 261) para enviar varios pedidos, las hojas para resolver cada motivo de la sección 6 y descartar un pedido: todo en la [sección 11](#11-pendientes-de-enviar-sincronización-y-resolución-lote-268).

## 11. Pendientes de enviar, sincronización y resolución (Lote 268)

Lote 268 (2026-12-10). Tercera parte del pedido de venta sin conexión: los pedidos guardados en el teléfono **se suben al servidor**, el vendedor ve **qué pasó con cada uno** y **resuelve** lo que falló sin llamar a la oficina. Todo es de la app del vendedor (`app-movil`); el servidor es el del Lote 266 (secciones 4 a 9), sin cambios.

1. **Sola, sin pedir nada**: con señal la app sube los pedidos en modo **CHECK**. Quedan como **borrador** en el servidor (sin reservar inventario ni mandar correo) y el servidor dice si tienen algún problema: el pedido queda «Falta confirmar» o «Requiere atención».
2. **Con una sola confirmación**: «Sincronizar» pide **una** confirmación (la sesión, la huella o la contraseña del Lote 261) para **todos los pedidos listos de la compañía** y los **solicita** (modo SUBMIT): reservan y el correo de la orden sale **una sola vez**.
3. **Resolver**: cada pedido con problema dice **qué falló** (título, el mensaje exacto del servidor y una sugerencia) y **qué se puede hacer** (botones). Corregir sube la revisión y el pedido se vuelve a revisar solo.

### 11.1 Quién puede

| Qué | Permiso | Módulo |
|---|---|---|
| Ver «Pendientes de enviar», sincronizar, corregir y descartar los pedidos propios tomados sin conexión | `sales.create` **y** `sales.offline` | `SALES_ORDERS` |
| «Autorizar el crédito al enviar» | además `orders.credit_override` | `SALES_ORDERS` |
| «Autorizar el vencido al enviar» | además `orders.overdue_override` | `SALES_ORDERS` |
| Ver la orden enviada («Ver la orden») | además `sales.view` y señal | `SALES_ORDERS` |

Sin el permiso de autorizar, el botón no aparece (el servidor también lo exige). Cada persona solo ve **sus** pedidos del teléfono, por compañía (con varias compañías, los chips de arriba cambian de una a otra).

### 11.2 La pantalla «Pendientes de enviar»

Se abre desde **«Pedidos» → «Pendientes de enviar (N sin enviar)»**, tocando el aviso **«Tienes N pedidos sin enviar»** (Inicio y «Pedidos») o con **«Ver pendientes de enviar»** al guardar un pedido.

Arriba, el recuadro de la sincronización: **«Con conexión» / «Sin conexión»**, qué pasa con los pedidos, **«Listos para enviar: N · $X (estimado)»**, la **última sincronización** («hace X» desde el Lote 270, sección 12.6; y cuántos se enviaron, esperan autorización, faltan confirmar, requieren atención, se descartaron o no se pudieron enviar), el avance mientras corre («Sincronizando… 3 de 5») y el botón **«Sincronizar»** (sin señal está apagado).

Debajo, los pedidos por sección (las vacías no salen):

| Sección | Qué tiene | Orden |
|---|---|---|
| Requieren atención | El servidor no los pudo solicitar: borde rojo, el motivo y «Ver qué pasó y resolver ›» | Como se tomaron |
| Falta confirmar | Ya están en el servidor como **borrador** sin problemas: falta «Sincronizar» para solicitarlos | Como se tomaron |
| Pendientes de enviar | Guardados en el teléfono, todavía no llegan al servidor | Como se tomaron |
| Enviándose | Se están mandando en este momento | Como se tomaron |
| Borradores en el teléfono | A medias (no se tocó «Guardar para enviar»): no salen del teléfono | Como se tomaron |
| Esperando autorización | Cliente con vencido y «Pedir autorización»: se solicitan solos al autorizarlos | Como se tomaron |
| Enviados (últimos 7 días) | Solicitados, con su **OV-#####** | El más reciente primero |
| Descartados (últimos 7 días) | Descartados por el vendedor | El más reciente primero |

Cada tarjeta dice el cliente, el estado, cuándo se tomó, las líneas y el total (estimado o, si ya lo calculó el servidor, el real), el número de borrador en el servidor si ya lo tiene, el **primer motivo** con el mensaje del servidor (y «y N motivo(s) más») y, si el último intento no llegó, «No llegó al servidor (sin señal): se reintentará solo.». Tocarla abre su **hoja** (sección 11.6). Los enviados y descartados se borran del teléfono a los **7 días** (la orden sigue en «Mis pedidos»).

![«Pedidos» con el aviso y el acceso a «Pendientes de enviar»](frontend/img/l268-app-mis-pedidos-es-light.png)

![«Pendientes de enviar» sin señal: los pedidos esperan en el teléfono](frontend/img/l268-app-pendientes-sin-senal-es-light.png)

![Al volver la señal: dos requieren atención (faltante y precio) y dos falta confirmar](frontend/img/l268-app-pendientes-revisados-es-light.png)

![Inicio con el aviso: «Hay pedidos que requieren atención»](frontend/img/l268-app-inicio-atencion-es-light.png)

### 11.3 La sincronización automática (modo CHECK)

- **Cuándo**: al abrir la app (y al entrar), al **volver la señal**, al volver la app **al frente**, cada **15 minutos** con la app abierta, al «Guardar para enviar» con señal y después de corregir un pedido con señal. Con la app cerrada, desde el Lote 270, el teléfono **intenta** sincronizar en segundo plano (solo CHECK, mejor esfuerzo y **sin garantía en el iPhone**) y programa un **recordatorio local**: [sección 12](#12-pedidos-que-suben-solos-segundo-plano-recordatorio-y-avisos-lote-270).
- **Qué sube**: los pedidos «Pendiente de enviar» y los «Falta confirmar» que se corrigieron (revisión nueva); los descartes pendientes; y pregunta por los que «Esperan autorización» (cada 15 minutos). Los que «Requieren atención» esperan a que el vendedor los resuelva; los borradores del teléfono no salen.
- **Cómo**: modo **CHECK**, sin confirmación: el servidor crea o actualiza el **borrador** (con la clave y la revisión del pedido), revisa faltante, crédito, vencido, precio, firma y forma de pago **sin reservar ni solicitar ni mandar correo**, y devuelve los motivos.
- **Excepción**: si la compañía confirma el envío en modo **WINDOW** y la sesión está verificada (Lote 261), la sincronización automática **solicita** (SUBMIT con `SESSION`) sin pedir nada. Si el servidor ya no acepta la sesión, se sube en CHECK como siempre.
- **Si no llega** (sin señal, el servidor no responde): se reintenta **dos veces** en el momento y después espera cada vez más (30 s, 1, 2, 5, 15 y 30 minutos) antes del siguiente intento automático. «Sincronizar» a mano no espera. Desde el Lote 270, **al volver la señal** la espera se reinicia: los pedidos se intentan enseguida y, si vuelve a fallar, la espera empieza otra vez en 30 s. El pedido se queda como estaba y la tarjeta dice que se reintentará.
- Va en **lotes de 1 a 20** pedidos (el tope del servidor), en el orden en que se tomaron. El teléfono **no** manda `Idempotency-Key`: la idempotencia es la del servidor por **clave + revisión**, así que un envío cortado se repite tal cual **sin duplicar** la orden.

### 11.4 «Sincronizar»: una sola confirmación para todos los listos (modo SUBMIT)

1. Sin señal: «Sin señal: los pedidos se enviarán cuando vuelva la señal.».
2. Sin pedidos listos («Pendiente de enviar» o «Falta confirmar»): solo revisa (CHECK) descartes, autorizaciones y pedidos por revisar.
3. Con pedidos listos, la app pregunta al servidor cómo se confirma (`GET /api/v1/sales-orders/submit-auth`, Lote 261) y pide **una sola vez**:
   - modo WINDOW con la sesión verificada → nada (`SESSION`);
   - la **huella o el rostro** del teléfono, con el texto **«Enviar N pedido(s) · $X»** (si no se confirma, la contraseña);
   - la **contraseña** (y el código MFA si la cuenta lo pide; desde la red de confianza, sin el código), en una hoja que dice **«Vas a enviar N pedido(s) · $X (estimado). Se confirma una sola vez para todos.»**.
4. Manda los listos de esa compañía en modo **SUBMIT** con esa confirmación (de 20 en 20 si son más; la misma confirmación para todos los lotes de ese envío). **La contraseña solo vive en memoria mientras dura el envío: nunca se guarda en el teléfono.**
5. Contraseña equivocada: la hoja se queda abierta con el mensaje del servidor («Contraseña incorrecta.», 400; el intento cuenta para el bloqueo de la cuenta) y **nada se envía**. Verificación vencida (403 `aal2_required`) o la compañía cambió de modo: pide la contraseña («la verificación venció»).

![La hoja de la contraseña con el resumen del envío](frontend/img/l268-app-confirmar-contrasena-es-light.png)

![Contraseña equivocada: el mensaje del servidor y nada se envió](frontend/img/l268-app-contrasena-mal-es-light.png)

![Después de «Sincronizar»: tres enviadas y una esperando autorización](frontend/img/l268-app-sincronizado-es-light.png)

![El detalle de una enviada con «Ver la orden»](frontend/img/l268-app-enviado-detalle-es-light.png)

### 11.5 Qué pasa con cada pedido al sincronizar

| Lo que responde el servidor (`outcome`) | Estado en el teléfono | Qué ve el vendedor |
|---|---|---|
| `ACCEPTED` | Enviada | «Enviada · OV-#####», el total real; «Ver la orden» |
| `AWAITING_AUTHORIZATION` | Esperando autorización | Se solicita sola cuando la autoricen (la app pregunta cómo va) |
| `CHECKED` | Falta confirmar | Borrador en el servidor sin problemas: falta «Sincronizar» |
| `NEEDS_ATTENTION` | Requiere atención | El motivo y las acciones (sección 11.6) |
| `CANCELLED` | Requiere atención | «La oficina canceló la orden»: solo descartar |
| `DISCARDED` | Descartado | — |
| (sin respuesta para ese pedido) | Como estaba | Se reintenta; «No llegó al servidor …» |

- Si el vendedor **corrigió el pedido mientras se enviaba** (revisión nueva en el teléfono), un «Falta confirmar» o «Requiere atención» de la revisión vieja no cuenta: el pedido vuelve a «Pendiente de enviar» para mandar la nueva. Lo que ya pasó en el servidor (solicitada, esperando autorización, cancelada) manda siempre.
- Los avisos informativos (`price_lowered`, `overdue_warning`) se ven en la hoja como **«Avisos»**; no detienen el pedido.
- Al guardar el resultado se guardan el número, el `publicId` y la hora de la orden en el servidor (`updatedAtUtc`), que viaja como `serverUpdatedAtUtc` en la siguiente revisión para que la oficina no sea pisada (D12).

### 11.6 Resolver un pedido: qué falló y qué se puede hacer

La hoja del pedido muestra el estado con su explicación, cuándo se tomó, las líneas, el número y el total; en **«Qué pasó»** cada motivo con su **título**, el **mensaje exacto del servidor** (en el idioma de la persona), los datos (pedido y disponible; precio de antes y de ahora) y una **sugerencia**; y en **«Qué puedes hacer»** los botones según las acciones que manda el servidor y los permisos. Abajo, la **clave del pedido y su revisión** (para soporte).

| Motivo (`code`) | Título en la app | Botones |
|---|---|---|
| `insufficient_stock` | No alcanza el inventario | «Dejar N de SKU (lo disponible)» · «Quitar SKU del pedido» · «Dejar en backorder lo que falte» · «Corregir los productos» · «Reintentar» |
| `credit_exceeded` | El cliente pasa su límite de crédito | «Autorizar el crédito al enviar» (con `orders.credit_override`) · «Corregir los productos» · «Reintentar» |
| `overdue_blocked` | El cliente tiene facturas vencidas | «Pedir autorización al enviar» (con nota) · «Autorizar el vencido al enviar» (con `orders.overdue_override`) · «Reintentar» |
| `price_changed` | Subió el precio desde la descarga | «Aceptar los precios nuevos» · «Corregir los productos» · «Descartar el pedido» |
| `product_unavailable` | Un producto ya no se vende | «Quitar SKU del pedido» (si es el único, «Corregir los productos») |
| `client_inactive` / `client_suspended` | El cliente está inactivo / suspendido | «Descartar el pedido» |
| `payment_not_allowed` | Forma de pago no permitida | «Corregir en «Cliente» (forma de pago)» |
| `signature_required` | Falta el nombre o la firma | «Corregir nombre y firma» |
| `order_locked` | La orden espera autorización | «Ver la orden» |
| `edited_elsewhere` | La oficina cambió la orden | «Usar la versión de la oficina» · «Descartar el pedido» |
| `order_cancelled` | La oficina canceló la orden | «Descartar el pedido» |
| `key_conflict` | El pedido es de otro usuario | «Descartar el pedido» |
| `validation` / `not_found` | Falta o está mal un dato / No se encontró un dato del pedido | «Corregir …» en el paso del campo |
| `conflict` | Hubo otro cambio al mismo tiempo | «Reintentar» |
| `too_large` (del teléfono) | El pedido es demasiado grande | «Corregir el pedido» (volver a firmar) |

Qué hace cada botón:

- **Corregir** abre el pedido en el asistente **en el paso que toca** (Productos, Entrega, Cliente o Autorización). Al «Guardar para enviar», la **revisión sube** y el pedido vuelve a «Pendiente de enviar» sin los motivos viejos.
- **Dejar N (lo disponible)**, **Quitar SKU**, **Dejar en backorder**, **Aceptar los precios nuevos**, **Autorizar el crédito / el vencido** y **Pedir autorización** cambian el pedido **sin abrir el asistente**: la revisión sube, el total estimado se recalcula si cambió el carrito y el pedido queda «Pendiente de enviar» («Listo: quedó «Pendiente de enviar» y se manda en la próxima sincronización.»). Con señal, se revisa enseguida (CHECK).
- **Reintentar** lo deja «Pendiente de enviar» **sin cambiar la revisión** (el servidor vuelve a revisar el inventario, el crédito o el vencido de hoy).
- **Usar la versión de la oficina** (D12, necesita señal) cierra el pedido del teléfono («Versión de la oficina») y abre la orden del servidor en el pedido en línea, para seguirla desde ahí. **Corregir no se ofrece** cuando no resuelve: la oficina cambió o canceló la orden, es de otro usuario o espera autorización.
- **Ver la orden** abre su detalle en «Mis pedidos» (necesita señal).

![Faltante: qué pasó, el mensaje del servidor y qué puedes hacer](frontend/img/l268-app-resolver-faltante-es-light.png)

![Precio que subió: «Aceptar los precios nuevos»](frontend/img/l268-app-resolver-precio-es-light.png)

![La oficina cambió la orden: «Usar la versión de la oficina» o descartar](frontend/img/l268-app-resolver-oficina-es-light.png)

### 11.7 Descartar un pedido

«Descartar el pedido» pide confirmar: **«¿Descartar este pedido? Si ya está en el servidor como borrador, se cancela («Descartado por el vendedor desde la app»). No se puede deshacer.»**

- Si **nunca salió del teléfono**, se descarta ahí mismo («Pedido descartado.»).
- Si ya salió (aunque no hubiera vuelto la respuesta), queda **«Descartando»** y en la siguiente sincronización el servidor **cancela el borrador propio** (D15, `discard = true`): «Descartado: se avisará al servidor al sincronizar.».
- Si la orden **ya estaba solicitada**, el servidor no la cancela («La orden OV-##### ya se solicitó; no se puede descartar desde la app.»): el pedido queda «Enviada» con ese aviso. Si era de otra persona o nunca se creó, se cierra en el teléfono.
- No se descartan los enviados ni los que esperan autorización (se retiran en «Mis pedidos», Lote 258).

![Confirmar el descarte](frontend/img/l268-app-descartar-es-light.png)

![Descartado: el servidor canceló el borrador](frontend/img/l268-app-descartado-es-light.png)

### 11.8 Cuando el envío completo no pasa (qué ve el vendedor)

| Situación | Lo que ve | Qué pasa con los pedidos |
|---|---|---|
| Sin señal o tiempo agotado | «Sin señal: no se pudo enviar. Los pedidos siguen en el teléfono y se reintentará solo.» | Como estaban; dos reintentos y después backoff |
| Error del servidor (5xx, 408, 429) o respuesta sin algún pedido | «El servidor no respondió bien. Los pedidos siguen en el teléfono y se reintentará.» | Como estaban; backoff |
| 400 en `orders[i].…` (un pedido inválido) | Ese pedido «Requiere atención» con el mensaje exacto («La fecha en que se tomó el pedido no puede ser futura.», …) | **Los demás se vuelven a mandar** en el momento |
| 400 en `password` / `mfaCode` | El mensaje del servidor en la hoja de la contraseña | Nada se envía; como estaban (no cuenta como intento) |
| 403 `aal2_required` o 400 en `authMethod` | Se pide la contraseña («la verificación venció») | Como estaban |
| 403 (sin permiso o módulo apagado) | «El servidor no permitió el envío: …» con el mensaje | Como estaban |
| 401 sin poder renovar | «Tu sesión venció: entra otra vez para enviar los pedidos (siguen guardados en el teléfono).» | Como estaban (sobreviven al cierre automático) |
| 413 (firma o pedido demasiado grandes) | El lote se parte en dos; uno solo que no cabe queda «Requiere atención» («El pedido es demasiado grande») | Los demás siguen |
| Otro 400 del envío entero | «El servidor rechazó el envío: …» | Cada pedido «Requiere atención» con «Reintentar» |

El teléfono nunca adelanta la fecha de captura más allá de la hora del servidor (usa la diferencia de relojes de la última respuesta), así que un teléfono con el reloj adelantado no recibe «… no puede ser futura.».

### 11.9 Cerrar sesión con pedidos sin enviar

Cerrar sesión desde **Perfil** con pedidos sin enviar **avisa** («Tienes N pedido(s) sin enviar. Si cierras la sesión se perderán.») con tres salidas: **«Cancelar»**, **«Ver pendientes»** (abre «Pendientes de enviar» para sincronizarlos) y **«Cerrar sesión igual»** (borra esos pedidos del teléfono; los que ya estaban en el servidor como borrador se quedan allá para la oficina). Un cierre automático (sesión vencida) **no** los borra.

### 11.10 Mensajes de la app (Lote 268, en el teléfono)

| Mensaje | Cuándo |
|---|---|
| «Tienes N pedidos sin enviar» + «Hay pedidos que requieren atención: tócalo para ver qué falló y qué hacer.» | Inicio y «Pedidos», con alguno en atención |
| «… Ya están en el servidor como borrador: confirma para enviarlos con «Sincronizar».» | Con alguno «Falta confirmar» |
| «Listos para enviar: N · $X (estimado)» / «No hay pedidos listos para enviar.» | Recuadro de la sincronización |
| «Enviar N pedido(s) · $X» | Texto de la huella al sincronizar |
| «Vas a enviar N pedido(s) · $X (estimado). Se confirma una sola vez para todos.» | Hoja de la contraseña al sincronizar |
| «Sin señal: los pedidos se enviarán cuando vuelva la señal.» | «Sincronizar» sin señal |
| «Listo: quedó «Pendiente de enviar» y se manda en la próxima sincronización.» | Después de una corrección en la hoja |
| «Pedido descartado.» / «Descartado: se avisará al servidor al sincronizar.» | Después de descartar |
| «Necesitas señal para abrir la orden de la oficina.» / «Necesitas señal para esto.» | «Usar la versión de la oficina» o «Ver la orden» sin señal |
| «No se pudo guardar el cambio en el teléfono. Intenta otra vez.» | Falló guardar la corrección |
| «Con señal se sube solo como borrador para que el servidor lo revise; para solicitarlo, confirma en «Pendientes de enviar».» | Pantalla «Pedido guardado en el teléfono» |
| Los de la sección 11.8 | El envío completo no pasó |

### 11.11 Casos frecuentes (Lote 268)

- **Volvió la señal y el pedido dice «Falta confirmar»**: está bien: ya es un borrador en el servidor (la oficina lo ve) sin problemas. Toca «Sincronizar» y confirma una vez para solicitarlo.
- **«Requiere atención» por inventario**: «Dejar N (lo disponible)», quitar el producto, dejar lo que falte en backorder o «Reintentar» más tarde.
- **El precio subió**: revísalo con el cliente; «Aceptar los precios nuevos» o corrige el pedido.
- **Se cortó la señal a mitad del envío**: no pasa nada; el pedido se vuelve a mandar con la misma clave y revisión y el servidor devuelve la misma orden (sin duplicar ni segundo correo).
- **La oficina cambió el borrador**: «Usar la versión de la oficina» (se abre la orden del servidor) o descarta el tuyo; el teléfono no pisa el cambio.
- **Sincronicé y no me pidió nada**: la compañía está en modo WINDOW y la sesión estaba verificada (Lote 261): se envió con la sesión.
- **Tengo más de 20 pedidos listos**: se mandan de 20 en 20 con la misma confirmación. En modo ALWAYS con código MFA, si el código venció entre un lote y otro, la app vuelve a pedir la contraseña para los que faltan.
- **Soporte necesita identificar un pedido**: la hoja muestra la **clave** (UUID) y la **revisión**; en el servidor es `SalesOrder.ClientOrderKey` / `ClientRevision`.

## 12. Pedidos que suben solos: segundo plano, recordatorio y avisos (Lote 270)

Lote 270 (2026-12-10). Lo que hace el teléfono para que los pedidos tomados sin conexión **lleguen al servidor sin que el vendedor tenga que acordarse**, dicho con honestidad: los vendedores usan **iPhone** (y también Android), e **iOS no garantiza** que una app corra con la app cerrada. Todo es de la app del vendedor (`app-movil`); el servidor no cambió.

1. **Con la app abierta, o al abrirla**: siempre. Sube los pedidos al abrir, al volver al frente, al volver la señal y cada 15 minutos (sección 12.5).
2. **Con la app cerrada**: **mejor esfuerzo**. El teléfono deja pedida una tarea en segundo plano que sube los pedidos en modo **CHECK** (borrador, sin reservar ni correo). En Android suele correr; en el iPhone **puede tardar horas o no correr nunca** (sección 12.2).
3. **El recordatorio local sí es confiable**: lo programa el propio teléfono, suena **aunque no haya señal y con la app cerrada**: «Tienes N pedidos sin enviar: abre la app para enviarlos.» (sección 12.3).
4. **La regla práctica**: **antes de cerrar el día, abre la app donde haya señal** y revisa «Pendientes de enviar» (sección 12.7).

### 12.1 Quién puede

| Qué | Permiso | Módulo |
|---|---|---|
| Sincronización en segundo plano, recordatorio y aviso de «requiere atención» de los pedidos propios | `sales.create` **y** `sales.offline` (los mismos de la sección 11.1) | `SALES_ORDERS` |
| Que el teléfono muestre el recordatorio y el aviso | El permiso de **notificaciones** del teléfono para la app | — |

Sin el permiso de notificaciones la sincronización en segundo plano sigue intentando, pero no suena ningún aviso; «Pendientes de enviar» lo dice (sección 12.6).

### 12.2 La sincronización en segundo plano (mejor esfuerzo)

**Qué hace cuando el sistema la despierta**: lo mismo que la sincronización automática del Lote 268 (sección 11.3), pero **solo en modo CHECK**: sube los pedidos «Pendiente de enviar» y los corregidos como **borrador** (el servidor revisa faltante, crédito, vencido, precio, firma y forma de pago **sin reservar, sin solicitar y sin mandar correo**), avisa los descartes y pregunta por los que esperan autorización. Antes de subir, **reinicia la espera** de los que no llegaron por falta de señal (el sistema solo la lanza con red). Al terminar, si algún pedido quedó «Requiere atención» suena el aviso de la sección 12.4 y se recalcula el recordatorio.

**Qué NO hace**:

- **Nunca solicita** la orden (SUBMIT): solicitar exige la confirmación del vendedor (sesión, huella o contraseña del Lote 261). Aunque la compañía esté en modo WINDOW con la sesión verificada, en segundo plano **no** se solicita; al frente sí (sección 11.3). **Excepción (Lote 278):** los pedidos **firmados con la llave del teléfono** sí se solicitan en segundo plano, porque la firma es la confirmación del vendedor ([sección 14](#14-la-llave-del-teléfono-pedidos-sin-conexión-que-suben-y-se-solicitan-solos-lote-278-2026-12-30)).
- No pide huella ni contraseña, no descarga la cartera ni los precios, no cierra la sesión (si el servidor rechaza la sesión, no hace nada y la app decide al abrirse).
- No corre sin red, sin sesión de vendedor, ni si no hay nada que subir (la tarea se da de alta solo mientras hay pedidos por subir y la app la da de baja al abrirse cuando ya no).

| | iPhone (iOS) | Android |
|---|---|---|
| Quién decide cuándo corre | El sistema (BGTaskScheduler), según batería, red y **cuánto usa la persona la app**; la app solo pide «no antes de 15 min» | El sistema (WorkManager): cada 15 minutos o más, solo con red |
| Qué tan seguido corre en la práctica | Sin garantía: a veces en minutos, a menudo horas después (de noche, cargando) y a veces **nunca** | Suele correr cada 15-30 min con red; el ahorro de batería de algunos fabricantes la retrasa |
| Si el vendedor cierra la app a mano | Deslizarla en el selector de apps la **apaga** hasta volver a abrirla | «Forzar detención» la apaga hasta abrirla; quitarla de recientes casi siempre no (depende del fabricante) |
| Modo de bajo consumo / ahorro de batería | Casi nunca corre | Puede no correr |
| Con el teléfono bloqueado | Puede correr (la sesión se guarda para leerse después del primer desbloqueo) | Puede correr |
| ¿Garantía? | **No** | **No** (mejor esfuerzo) |

Por eso el teléfono **también** programa el recordatorio local (12.3): ese sí suena aunque la tarea no corra.

### 12.3 El recordatorio «Tienes N pedidos sin enviar»

- **Qué cuenta**: los pedidos «Pendiente de enviar», «Enviándose», «Falta confirmar» y «Requiere atención». **No** cuentan los borradores a medias (abrir la app no los manda: falta terminarlos), los que esperan autorización, los enviados, los descartados ni los que se están descartando.
- **Cuándo suena**: **2 horas** después de que hubo pedidos sin enviar (desde el más viejo) y después **cada 2 horas**, **solo de 8:00 a. m. a 8:00 p. m.** (hora del teléfono). Un pedido guardado a las 7:00 p. m. avisa a las 8:00 a. m. del día siguiente. **Nunca más de uno cada 2 horas**, y el primero nunca antes de 30 minutos desde que se programa.
- **Programado de antemano**: el teléfono deja programados los de los **próximos 3 días** (21 avisos), así suenan aunque la app esté cerrada y sin señal. Se vuelven a calcular cada vez que cambia un pedido, al sincronizar, al abrir la app y al cambiar el idioma; si la app no se abre en 3 días, la serie se acaba (vuelve al abrirla).
- **Se cancela** en cuanto ya no hay pedidos sin enviar.
- **Con la app al frente no aparece** (la app ya muestra «Tienes N pedidos sin enviar»).
- **Al tocarlo** se abre «Pendientes de enviar» (después de la huella, si la app la pide).
- En Android llega por el canal **«Pedidos sin enviar»** (se puede silenciar en los ajustes del teléfono).

**El permiso**: la **primera vez que se guarda un pedido sin conexión** («Guardar para enviar»), si el teléfono todavía deja pedirlo, la app explica: **«Si un pedido se queda en el teléfono, la app te recordará enviarlo (cada 2 horas, de 8:00 a. m. a 8:00 p. m.) y te avisará si alguno necesita tu atención. El recordatorio funciona aunque no haya señal. ¿Permitir los avisos?»** con **«Ahora no»** y **«Permitir avisos»** (y entonces el sistema pregunta). Se explica una sola vez.

### 12.4 «Un pedido necesita tu atención»

- **Cuándo**: cuando una sincronización automática (con la app al frente o en segundo plano) deja un pedido «Requiere atención»: inventario insuficiente en la oficina, un precio que subió, el cliente bloqueado o con vencido, la oficina editó o canceló la orden, etc.
- **Texto**: **«Un pedido necesita tu atención»** — «{cliente}: {motivo}. Tócalo para ver qué pasó y qué hacer.» (con varios: «N pedidos necesitan tu atención» — «Tócalo para ver qué pasó con cada uno y qué hacer.»).
- **Una sola vez por pedido y revisión**: si se corrige y la revisión nueva vuelve a fallar, avisa otra vez; «Reintentar» sin cambiar nada y que falle igual **no** repite el aviso.
- **No suena** si el vendedor está viendo «Pendientes de enviar» o si él tocó «Sincronizar» (ya lo está viendo).
- **Al tocarlo** abre «Pendientes de enviar» de esa compañía; el motivo y las opciones son los de la sección 11.6 (por ejemplo, inventario: «Dejar N (lo disponible)», «Dejar en backorder lo que falte» o «Quitar SKU del pedido»).

### 12.5 Cuándo se sincroniza (resumen)

| Momento | Qué hace |
|---|---|
| Al abrir la app y al entrar | Sube lo pendiente (CHECK; o SUBMIT con `SESSION` en WINDOW) y recalcula el recordatorio |
| Al volver la app al frente | Igual que al abrir |
| Al volver la señal | **Reinicia la espera** (backoff) de los que no llegaron y sube enseguida |
| Cada 15 minutos con la app al frente | Sube lo que toque, respetando la espera |
| «Guardar para enviar» y después de corregir, con señal | Sube ese pedido para que el servidor lo revise |
| «Sincronizar» | Una confirmación para todos los listos (SUBMIT, sección 11.4) |
| Con la app cerrada | Lo que deje el sistema: tarea en segundo plano, **solo CHECK** (sección 12.2); desde el Lote 278, los pedidos firmados con el teléfono se solicitan (sección 14) |

La espera entre intentos automáticos es la del Lote 268 (30 s, 1, 2, 5, 15 y 30 minutos); al volver la señal empieza de nuevo.

### 12.6 «Última sincronización: hace X» y el aviso de más de 6 horas

En el recuadro de «Pendientes de enviar»:

- **«Última sincronización: hace X (fecha y hora)»**: la última vez que el servidor **respondió** (se guarda en el teléfono: se ve aunque la app se haya cerrado). Si la hizo la tarea en segundo plano, debajo dice **«La hizo el teléfono en segundo plano, con la app cerrada.»**. Si nunca: «Última sincronización: todavía no (los pedidos no han llegado al servidor desde este teléfono).».
- **«Último intento: hora»** con el resultado y el motivo, cuando el último intento no llegó (por ejemplo sin señal).
- **Aviso de más de 6 horas** (borde ámbar): si hay pedidos que esperan señal («Pendiente de enviar» o «Falta confirmar») y pasaron **más de 6 horas** desde la última sincronización buena (o desde que se tomó el más viejo, si fue después): **«Hay pedidos sin enviar desde hace más de 6 h»** — «Abre la app con señal para enviarlos. Con la app cerrada el teléfono no siempre los sube (en el iPhone casi nunca): antes de cerrar el día, abre la app donde haya señal.». Los que «Requieren atención» no cuentan para este aviso (esperan al vendedor, no a la señal).
- **Avisos apagados**: si el teléfono no deja mostrar avisos de la app y hay pedidos sin enviar: «Los avisos de la app están apagados: no te llegará el recordatorio de pedidos sin enviar ni el aviso cuando uno necesite tu atención.» con **«Activar los avisos»** (si el sistema todavía deja pedirlo) o **«Abrir los ajustes del teléfono»**.

![Sin señal hace 8 horas: «hace 7 h», hecha en segundo plano, y el aviso de más de 6 horas](frontend/img/l270-app-pendientes-atrasados-es-light.png)

![Volvió la señal: uno «Requiere atención» por inventario (y el aviso local) y «hace un momento»](frontend/img/l270-app-pendientes-atencion-es-light.png)

### 12.7 La regla práctica del día

1. Durante el día, toma los pedidos como siempre; con señal se suben solos.
2. Si suena **«Tienes N pedidos sin enviar»**, abre la app **donde haya señal** (no hace falta hacer nada más: al abrirla se suben solos en CHECK).
3. Si suena **«Un pedido necesita tu atención»**, tócalo y resuélvelo (sección 11.6).
4. **Antes de cerrar el día**: abre la app con señal, entra a «Pendientes de enviar», toca **«Sincronizar»** y confirma una vez para **solicitar** los que digan «Falta confirmar». El segundo plano nunca solicita. Los pedidos firmados con el teléfono registrado (Lote 278) no necesitan este paso: suben y se solicitan solos, pero conviene abrir la app con señal para comprobar que salieron.

### 12.8 Mensajes de la app (Lote 270)

| Mensaje | Dónde y cuándo |
|---|---|
| «Pedidos sin enviar» — «Tienes N pedidos sin enviar: abre la app para enviarlos.» (con uno: «Tienes 1 pedido sin enviar: abre la app para enviarlo.») | Recordatorio local, cada 2 h de 8:00 a 20:00 |
| «Un pedido necesita tu atención» — «{cliente}: {motivo}. Tócalo para ver qué pasó y qué hacer.» | Aviso local tras una sincronización automática |
| «N pedidos necesitan tu atención» — «Tócalo para ver qué pasó con cada uno y qué hacer.» | Igual, con varios pedidos a la vez |
| «Avisos de pedidos sin enviar» — «Si un pedido se queda en el teléfono, …» con «Ahora no» / «Permitir avisos» | La primera vez que se guarda un pedido sin conexión |
| «Última sincronización: hace X (fecha)» / «… todavía no …» / «La hizo el teléfono en segundo plano, con la app cerrada.» | Recuadro de «Pendientes de enviar» |
| «Último intento: hora» | Recuadro, cuando el último intento no llegó |
| «Hay pedidos sin enviar desde hace más de 6 h» — «Abre la app con señal para enviarlos. …» | «Pendientes de enviar», más de 6 h sin sincronizar con pedidos esperando señal |
| «Los avisos de la app están apagados: …» con «Activar los avisos» / «Abrir los ajustes del teléfono» | «Pendientes de enviar», sin permiso de notificaciones |

### 12.9 Casos frecuentes (Lote 270)

- **Tengo iPhone y los pedidos no se subieron solos con la app cerrada**: es normal; iOS decide si y cuándo corre la tarea y puede no correrla. Abre la app con señal: se suben solos al abrir.
- **Cerré la app deslizándola y ya no suena nada de segundo plano**: en el iPhone, cerrar la app a mano apaga la tarea hasta volver a abrirla. El recordatorio ya programado **sí** suena.
- **No me llega el recordatorio**: revisa que los avisos de la app estén permitidos (en «Pendientes de enviar» sale el aviso con «Abrir los ajustes del teléfono») y que no sea de noche (solo de 8:00 a 20:00). Con la app al frente no aparece.
- **Me llegó «Un pedido necesita tu atención» y en la app ya lo había corregido**: el aviso es de la sincronización que lo dejó así; abre «Pendientes de enviar» para ver su estado de ahora.
- **El pedido dice «Falta confirmar» desde la mañana**: el segundo plano solo sube borradores; para solicitarlo toca «Sincronizar» y confirma.
- **«Última sincronización: hace 7 h» pero tuve señal**: con la app cerrada el teléfono no siempre sincroniza; abre la app con señal y se pone al día.
- **¿El segundo plano gasta batería?**: muy poco: solo queda pedida mientras hay pedidos por subir, el sistema la corre cuando le conviene y sin nada que subir termina enseguida.
- **Soporte quiere saber si corrió el segundo plano en un teléfono**: «Pendientes de enviar» dice «La hizo el teléfono en segundo plano» cuando la última buena fue de la tarea; el servidor no guarda por dispositivo cuándo fue la última sincronización.

**Venta por paquete por cliente (Lote 276, 2026-12-30).** La regla «Se vende solo por paquete» va con el precio, así que la descarga la trae resuelta: cada producto de `products` trae la regla del precio **general** (`sellByPack`, `salePackQty`; `packQty` son las unidades del paquete de venta o, sin regla, las del empaque de despacho) y cada renglón de `prices` trae la regla del precio de **ese cliente**, que reemplaza a la del producto. Un producto cuya regla para un cliente difiere de la general baja su renglón aunque el precio sea el mismo. La app nueva guarda la versión de lo descargado: lo bajado antes de esta fecha se vuelve a bajar **completo** en cuanto hay señal; mientras tanto vale la regla del producto. Un **APK anterior** no conoce la regla por cliente y usa la general: si no coincide, el servidor rechaza el pedido al sincronizar con «La cantidad de {SKU} debe ser múltiplo de {N} (paquete de {N} unidades). Por ejemplo: {N}, {2N}, {3N}.» y se corrige la cantidad en «Pendientes de enviar».

## 13. Precio por paquete de la oferta, sin conexión (Lote 277, 2026-12-30)

**Qué baja al teléfono.** La descarga del catálogo trae, con cada precio, el paquete de la oferta que lo dio:

| Dato | Dónde viene | Qué es |
|---|---|---|
| `packQty` | Productos y precios por cliente | Las unidades del paquete de la oferta (cuando hay `packPrice`) |
| `packPrice` | Productos y precios por cliente | El precio total del paquete (vacío = sin precio por paquete) |
| `packOnly` | Productos y precios por cliente | Se vende solo por paquete |

Los del precio por cliente reemplazan a los del producto: cada cliente ve el paquete de **la oferta que le ganó a él**.

**Qué hace la app sin conexión.** Calcula el descuento por paquete y el neto con la misma cuenta del servidor, y el IVU sobre el neto. El pedido guardado en el teléfono muestra importe, ahorro por paquete y total.

**Qué pasa al sincronizar.** El servidor **vuelve a calcular** el pedido con la oferta vigente en ese momento. La app le manda el paquete con que calculó (`expectedPackQty`, `expectedPackPrice`) y el servidor compara el **neto** de cada línea:

| Situación al sincronizar | Resultado |
|---|---|
| La oferta sigue igual | El mismo neto que mostró la app |
| El paquete de la oferta cambió o la oferta terminó | El pedido entra con el precio de hoy y sale el aviso de cambio de precio de siempre (subió o bajó), comparando el neto. No detiene el pedido |
| La app es una versión anterior (no manda su paquete) y el servidor aplica el descuento | La línea «bajó»: aviso que no detiene |
| El producto es «solo por paquete» y la cantidad no es múltiplo | 400 con el mensaje de múltiplos, como en la [sección 8](#8-mensajes-y-códigos-http) |

**Al actualizar la app**, el catálogo descargado se baja completo otra vez (la versión del catálogo guardado cambió), para que traiga los paquetes.

**Qué se probó.** La cuenta de la app contra la del servidor, por sus reglas (mismo neto con y sin conexión). **No se probó en un teléfono ni en un emulador**: la sincronización real queda por probar.

## 14. La llave del teléfono: pedidos sin conexión que suben y se solicitan solos (Lote 278, 2026-12-30)

Lote 278 (2026-12-30), pedido de Luis: que los pedidos tomados sin señal **suban solos**, sin que el vendedor tenga que entrar a la app y tocar «Sincronizar». Hasta ahora subían como borrador y **solicitarlos** exigía la confirmación del vendedor en «Pendientes de enviar» (sección 11.4).

**En una frase:** el vendedor **registra su teléfono una vez** con su contraseña; desde ahí, cada pedido que guarda sin conexión lo **firma en el teléfono** con su huella (o con un PIN de la app si el teléfono no tiene huella), y el servidor acepta esa firma como la confirmación: el pedido **sube y se solicita solo** cuando hay señal.

### 14.1 Quién puede

| Qué | Permiso | Módulo |
|---|---|---|
| Registrar el teléfono, ver y quitar los teléfonos propios | `sales.create` **y** `sales.offline` | `SALES_ORDERS` |
| Ver y quitar los teléfonos de otra persona de la compañía (ficha del usuario en la web) | `admin.users` | `SALES_ORDERS` |

No hay permisos nuevos. El registro es **por compañía**: quien toma pedidos sin conexión en dos compañías registra el teléfono en las dos, con la misma contraseña y en un solo paso.

### 14.2 Registrar el teléfono (una vez)

- **Dónde**: **Perfil → «Este teléfono» → «Registrar este teléfono»**. También lo ofrece la app unos segundos después de entrar, con señal, si falta el registro: **«Registrar este teléfono para firmar pedidos»**, con **«Ahora no»** (no vuelve a ofrecerlo en 7 días) y **«Registrar»**. «Pendientes de enviar» lo recuerda: «Registra este teléfono para que tus pedidos suban solos, sin confirmar aquí.»
- **Qué pide**: la **contraseña** con la que se entra a Teikem (y el código MFA, si la compañía o la membresía lo exigen). Hace falta **señal**.
- **Teléfono con huella o rostro**: «Se protege con la huella o el rostro de este teléfono: se te pedirá al guardar cada pedido.» Antes de registrar, la app pide la huella una vez para comprobar que funciona.
- **Teléfono sin huella ni rostro**: «Este teléfono no tiene huella ni rostro configurados: elige un PIN de la app de 4 a 6 dígitos. Se te pedirá al guardar cada pedido.» El PIN se escribe dos veces. Es **solo de esta app y de este teléfono**: no es el PIN del teléfono ni la contraseña de Teikem.
- **Al terminar**: «Listo: este teléfono ya firma tus pedidos. Los que guardes sin conexión subirán solos.»

![La oferta después de entrar: «Registrar este teléfono para firmar pedidos»](frontend/img/l278-app-oferta.png)

![Registrar un teléfono con huella: solo la contraseña](frontend/img/l278-app-registro-huella.png)

![Registrar un teléfono sin huella: la contraseña y el PIN de la app, dos veces](frontend/img/l278-app-registro-pin.png)

**Qué se guarda y dónde.** El teléfono crea una **llave** de dos partes. La parte privada se queda en el almacén seguro del teléfono (Keychain en iPhone, Keystore en Android) y **nunca sale de él**; la parte pública va al servidor. La contraseña **no se guarda**. Del PIN solo se guarda un derivado que no permite leerlo.

### 14.3 Tomar un pedido sin conexión con el teléfono registrado

1. El pedido se toma igual que siempre (sección 10.4).
2. Al tocar **«Guardar para enviar»**, la app pide la **huella** (o el rostro) o abre **«Firma el pedido con tu PIN»**.
3. El pedido queda **«Firmado con este teléfono»**: «Sube y se solicita solo cuando haya señal; no hace falta entrar a "Pendientes de enviar". Si lo editas, se te pedirá firmarlo otra vez.»
4. Cuando hay señal, la app lo sube y el servidor lo **solicita**: reserva, manda el correo de la orden una sola vez y deja en el historial «Solicitada con la firma del teléfono {nombre del teléfono}.». El teléfono avisa **«Pedido {número} enviado»** — «{cliente}: se solicitó solo con la firma de este teléfono.»

- **La firma no caduca.** Un pedido firmado el lunes sin señal se solicita el miércoles, cuando el teléfono vuelva a tener señal, mientras la llave siga registrada.
- **Si el pedido se edita**, la firma deja de valer y la app pide firmar otra vez.
- **Pedidos sin firmar** (se tomaron antes de registrar el teléfono, o no se confirmó la huella): en «Pendientes de enviar» sale **«Firmar N pedido(s) para que suban solos»**. También se pueden solicitar como antes, con «Sincronizar» y una confirmación.
- **El servidor sigue decidiendo todo lo demás.** Un pedido firmado al que le falta inventario, crédito, la firma dibujada del cliente o un precio que subió queda «Requiere atención», igual que uno sin firmar (sección 11.6).

![«Firma el pedido con tu PIN»](frontend/img/l278-app-pin-firmar.png)

![PIN equivocado: «PIN incorrecto. Te quedan 4 intento(s).»](frontend/img/l278-app-pin-incorrecto.png)

![«Pendientes de enviar» después de subir solo: «Enviada · OV-…»](frontend/img/l278-app-pendientes-enviado.png)

![Un pedido sin firmar: «Firmar 1 pedido(s) para que suban solos»](frontend/img/l278-app-pendientes-sin-firmar.png)

### 14.4 El PIN, «Cambiar PIN» y «Quitar registro»

- **5 PIN equivocados seguidos borran el registro**: «Fallaste el PIN 5 veces: el registro de este teléfono se borró. Toca "Guardar para enviar" otra vez: el pedido se guardará y se confirmará en "Pendientes de enviar". Para que vuelvan a subir solos, registra el teléfono en Perfil.» El pedido **no se pierde**. Un PIN correcto pone el contador en cero.
- **«Cambiar PIN»** (Perfil → «Este teléfono»): pide la contraseña y el PIN nuevo. «Los pedidos ya firmados siguen valiendo.»
- **«Quitar registro»**: «Este teléfono dejará de firmar pedidos: los que estén pendientes habrá que confirmarlos en "Pendientes de enviar".» Sin señal se quita en el teléfono y, en el servidor, en cuanto haya señal.
- **Olvidé el PIN**: no se puede recuperar, pero «Cambiar PIN» pide la contraseña, no el PIN anterior. Si ya lo falló 5 veces, registre el teléfono otra vez.

![Perfil → «Este teléfono», registrado con huella](frontend/img/l278-app-panel-huella.png)

![Perfil → «Este teléfono», registrado con PIN: «Cambiar PIN» y «Quitar registro»](frontend/img/l278-app-panel-pin.png)

### 14.5 Cuándo deja de valer el registro

El registro **no caduca**. Deja de valer cuando:

| Qué pasa | Quién | Qué ve el vendedor |
|---|---|---|
| Se cambia o se restablece la **contraseña** de la persona | Automático (todos sus teléfonos, en todas sus compañías) | Sus pedidos firmados pendientes no entran: «La llave de este teléfono ya no vale» |
| Se **desactiva** la cuenta de la persona | Automático (todas sus compañías) | Igual |
| La persona **deja de ser miembro activo** de la compañía | Automático (solo esa compañía) | Igual |
| «Quitar registro» en el teléfono | El vendedor | El teléfono deja de firmar |
| «Quitar» en la ficha del usuario (web) | Quien tiene `admin.users` | Igual que al cambiar la contraseña |
| El mismo teléfono se registra otra vez | El vendedor | El registro anterior queda reemplazado |
| 5 PIN equivocados seguidos | El teléfono | Sección 14.4 |

El servidor nunca borra el registro: lo marca como quitado, con el motivo y la fecha, y queda en la bitácora (entidad «Teléfono registrado para firmar pedidos») y en la actividad de seguridad (`sales_device_key_registered`, `sales_device_key_revoked`).

**En la web — «Teléfonos que firman pedidos».** Sistema → Roles y usuarios → Usuarios → **Editar** a la persona. El bloque lista cada teléfono con su nombre, la protección (**Huella** o **PIN**) y «Desde {fecha}», con el botón **Quitar**. Sin teléfonos dice «Ningún teléfono registrado.». Registrar un teléfono solo se puede **desde el teléfono**. Se ve con `admin.users` y el módulo Órdenes de venta.

![La ficha del usuario en la web con su teléfono registrado y «Quitar»](frontend/img/l278-web-telefonos.png)

### 14.6 Cuando el servidor no acepta la firma

El pedido **no se pierde**: queda como borrador «Falta confirmar» y la app dice «El servidor no aceptó la firma de este teléfono, así que el pedido no subió solo. Confírmalo con tu contraseña o tu huella para enviarlo.» con **«Confirmar y enviar»** y, si hace falta, **«Registrar este teléfono»**.

| Código | Mensaje del servidor | Qué hacer |
|---|---|---|
| `device_signature_invalid` | «La firma del teléfono no corresponde a este pedido: confírmelo con su contraseña o su huella.» | «Confirmar y enviar» |
| `device_key_revoked` | «La llave de este teléfono ya no vale: regístrelo otra vez o confirme el pedido con su contraseña o su huella.» | Registrar el teléfono otra vez (pasa al cambiar la contraseña o si la oficina quitó el registro) o «Confirmar y enviar» |
| `device_key_not_registered` | «Este teléfono no está registrado para firmar sus pedidos: regístrelo o confirme el pedido con su contraseña o su huella.» | Registrar el teléfono o «Confirmar y enviar» |
| `confirmation_required` | «Confirme el envío de este pedido con su contraseña o su huella.» | «Confirmar y enviar» (el pedido iba sin firma en un envío sin confirmación) |

![«Pendientes de enviar»: el pedido que el servidor no aceptó, con el motivo](frontend/img/l278-app-rechazo-lista.png)

![El detalle: «Confirmar y enviar» o «Registrar este teléfono»](frontend/img/l278-app-rechazo-hoja.png)

### 14.7 Límites que hay que conocer

1. **Con la app totalmente cerrada, la subida no está garantizada.** La hace la tarea en segundo plano de la sección 12.2: en Android el sistema la corre cada 15 minutos o más, y puede frenarla el ahorro de batería; en iPhone el sistema decide si la corre y cuándo, y puede no correrla. **Con la app abierta, o al abrirla con señal, sube siempre.** El recordatorio «Tienes N pedidos sin enviar» sigue sonando.
2. **Hace falta la sesión de la app viva.** La llave no caduca, pero la app necesita su sesión para hablar con el servidor. Si la sesión venció o se cerró, los pedidos esperan en el teléfono hasta que el vendedor entre otra vez.
3. **La firma cubre el cliente, los productos y las cantidades** (también lo «por confirmar»), además de la compañía, la persona y la revisión del pedido. **No cubre** la forma de pago, la entrega, las notas ni los precios: esos datos viajan con el pedido y el servidor los valida como siempre, pero no forman parte de lo firmado.
4. **Si el teléfono se pierde o cambia de manos, hay que quitarlo de la lista** (ficha del usuario en la web, o cambiar la contraseña de la persona). Mientras siga en la lista, quien tenga el teléfono y pase la huella o sepa el PIN puede enviar pedidos a nombre de esa persona.
5. **El servidor no puede comprobar cómo protege el teléfono su llave.** «Huella» o «PIN» es lo que el teléfono declara al registrarse.
6. **Nada de esto se ha probado todavía en un teléfono real.** Se probó el servidor, las reglas de la app y las pantallas en un recorrido visual con un servidor simulado. Falta probar en iPhone y en Android el registro, la huella, el almacén seguro y la subida en segundo plano.

### 14.8 Cómo se usa (API)

| Acción | Llamada | Permiso |
|---|---|---|
| Registrar el teléfono | `POST /api/v1/sales-orders/device-keys` `{ "password": "…", "mfaCode": "123456", "deviceId": "…", "deviceName": "…", "publicKey": "…", "protection": "BIOMETRIC" }` → 200 `{ publicId, deviceId, deviceName, protection, createdAtUtc }` | `sales.create` y `sales.offline` |
| Mis teléfonos activos | `GET /api/v1/sales-orders/device-keys` | `sales.create` y `sales.offline` |
| Quitar uno mío | `DELETE /api/v1/sales-orders/device-keys/{publicId}` → 204 | `sales.create` y `sales.offline` |
| Teléfonos de un usuario | `GET /api/v1/users/{userId}/sales-device-keys` | `admin.users` |
| Quitar el teléfono de un usuario | `DELETE /api/v1/users/{userId}/sales-device-keys/{publicId}` → 204 | `admin.users` |
| Subir un pedido firmado | `POST /api/v1/sync/sales/orders` con `deviceSignature: { deviceId, signedAtUtc, signature }` en el pedido | `sales.create` y `sales.offline` |

- `publicKey`: ECDSA P-256, SPKI en base64. `protection`: `BIOMETRIC` o `PIN`. Registrar otra vez el mismo `deviceId` quita el registro anterior.
- Con una firma válida el pedido se solicita en modo SUBMIT sin `auth`; en modo CHECK la firma se ignora. La orden queda con `submittedWithAuth = DEVICE_KEY`.
- Reenviar un pedido ya solicitado responde `ACCEPTED` sin duplicarlo. Un envío con `auth` equivocada falla entero, como antes.
- La firma es ECDSA P-256 con SHA-256, formato IEEE P1363 (64 bytes) en base64, sobre este texto (una línea `line:` por producto, en el orden del pedido; cantidades con tres decimales). El servidor arma el texto con **lo que quedó guardado** en la orden, no con lo que llegó en la petición:

```
TEIKEM-SALES-ORDER-V1
tenant:{id de la compañía}
user:{id de la persona}
order:{clientOrderKey}
revision:{revision}
client:{clientPublicId}
line:{productPublicId}:{cantidad}:{por confirmar}
signedAt:{signedAtUtc}
```

### 14.9 Mensajes y códigos HTTP

| Situación | Mensaje exacto | HTTP |
|---|---|---|
| Registrar sin contraseña | `Escriba su contraseña para registrar el teléfono.` | 400 (`password`) |
| Registrar con la contraseña equivocada (cuenta para el bloqueo de la cuenta) | `Contraseña incorrecta.` | 400 (`password`) |
| Registrar con el código MFA equivocado o sin él (cuando se pide) | `Código MFA inválido.` | 400 (`mfaCode`) |
| Sin identificador del teléfono o de más de 100 caracteres | `Indique el identificador del teléfono (hasta 100 caracteres).` | 400 (`deviceId`) |
| Sin nombre del teléfono o de más de 100 caracteres | `Indique el nombre del teléfono (hasta 100 caracteres).` | 400 (`deviceName`) |
| La llave pública no es válida | `La llave pública del teléfono no es válida: se espera ECDSA P-256 (SPKI en base64).` | 400 (`publicKey`) |
| Protección desconocida | `La protección de la llave debe ser BIOMETRIC o PIN.` | 400 (`protection`) |
| Dos registros del mismo teléfono a la vez | `El teléfono se registró a la vez desde otra parte: vuelva a intentarlo.` | 409 |
| Quitar un teléfono que no existe, no es suyo o ya estaba quitado | `Llave del teléfono no encontrada.` | 404 |

Mensajes de la app (en el teléfono, sin código HTTP):

| Mensaje | Cuándo |
|---|---|
| «Escribe tu contraseña.» | Registrar o cambiar el PIN sin escribir la contraseña |
| «El PIN debe tener de 4 a 6 dígitos.» / «El PIN solo lleva números.» / «Los dos PIN no coinciden.» | Al escoger el PIN |
| «No se confirmó la huella: el teléfono no se registró.» | Se canceló la huella al registrar |
| «Sin señal: para registrar el teléfono hace falta conexión.» | Registrar sin señal |
| «No se pudo guardar la llave en este teléfono. Intenta otra vez.» | El almacén seguro del teléfono falló |
| «No se pudo registrar el teléfono. Intenta otra vez.» | Otro error al registrar |
| «PIN incorrecto. Te quedan N intento(s).» | PIN equivocado al firmar |
| «Fallaste el PIN 5 veces: el registro de este teléfono se borró. …» | Quinto PIN equivocado seguido |
| «Falta registrarlo en alguna de tus compañías: los pedidos de esas compañías se confirman en "Pendientes de enviar".» | Perfil, con el teléfono registrado solo en algunas compañías («Registrar en las compañías que faltan») |
| «Registro quitado: este teléfono ya no firma pedidos.» / «Registro quitado en el teléfono; en el servidor se quitará en cuanto haya señal.» | Después de «Quitar registro» |

### 14.10 Casos frecuentes

- **Registré el teléfono y un pedido sigue en «Falta confirmar»**: se guardó antes de registrar, o no se confirmó la huella. Toque «Firmar N pedido(s) para que suban solos».
- **Cambié mi contraseña y los pedidos dejaron de subir solos**: al cambiar la contraseña se quitan todos sus teléfonos. Regístrelo otra vez; los pedidos pendientes se confirman con «Confirmar y enviar».
- **Tenía huella en el teléfono y la quité**: el teléfono ya no puede firmar. El pedido se guarda sin firma y la app ofrece registrar otra vez (quedará con PIN).
- **Cambié de teléfono**: registre el nuevo y pida que quiten el viejo de su ficha.
- **Otra persona entró a la app en mi teléfono**: el registro es de una persona. Para ella el teléfono cuenta como no registrado, y si lo registra reemplaza el suyo.
- **Para soporte.** Tabla `SalesDeviceKey` (una activa por compañía, persona y teléfono: `UX_SalesDeviceKey_Active`; `RevokedReason`: `REPLACED`, `USER`, `ADMIN`, `PASSWORD_CHANGED`, `USER_DISABLED`, `MEMBERSHIP`). Reglas en `SalesDeviceKeyRules`; la revisión de la firma en `SalesOfflinePushService`.
