# 75 — Ventas sin conexión: la descarga del vendedor y el envío de pedidos (servidor)

<!-- kemi:staff -->

Lote 266 (2026-12-09). Primera parte del **pedido de venta sin conexión** (Lotes 266 a 268, diseño en `docs/lote266-267-268-diseno.md`). Este capítulo cubre el **servidor**: lo que la app del vendedor descarga para tomar pedidos sin señal y cómo el servidor recibe esos pedidos cuando vuelve la señal. Las pantallas de la app (descarga, «Pendientes de enviar», «Sincronizar») llegan con los Lotes 267 y 268; hoy la app no cambia.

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
