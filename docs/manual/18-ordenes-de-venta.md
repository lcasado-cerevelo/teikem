# 18 — Órdenes de venta

Lotes 57 a 64 (2026-10-15) — **S1: borrador, solicitar y reservar, backorders; S2: despachar**. Una **orden de venta** (OV-#####) es el documento que viaja de **Ventas a Almacén**: Ventas le pide al almacén que despache algo para un cliente. Hasta aquí se puede **armar la orden en borrador, solicitarla (validar y reservar inventario), modificarla y cancelarla**; ver, surtir y cerrar los **backorders**; **despachar contra la orden**, retiro / entrega y deshacer un despacho; la web y la app llegan en los lotes siguientes.
**Pedido de vendedores (Lotes 221 a 226, 2026-11-07):** la orden suma urgente, entrega o recogido, forma de pago, cargo de envío, consignación, firma de quien autoriza y cliente prospecto (secciones 18 a 23); el precio sale de listas ([47](47-precios-y-ofertas.md)); el pedido guiado es otra puerta a esta misma orden ([48](48-pedido-guiado.md)); las facturas pasan a QuickBooks ([49](49-quickbooks.md)) y lo consignado se cobra aparte ([19 §4e](19-facturacion.md#4e-consignación-lote-224)); con una **compañía enlazada**, la entrega de un despacho la hace otra compañía ([50](50-companias-enlazadas.md), sección 24).
El diseño completo está en `Diseño/logistica-funcionalidades-maestro.md`, sección 13C. La pantalla se describe en [L60 — Órdenes de venta](frontend/l60-ordenes-de-venta.md) y [L63 — Despachar](frontend/l63-despachar-orden-de-venta.md).

## 1. Quién puede

- Módulo **Órdenes de venta (`SALES_ORDERS`)**: viene **apagado**; se enciende por compañía (Sistema → Módulos). Con el módulo apagado todo el API responde 403.
- Permisos (categoría Órdenes):
  - **`sales.view`** — ver órdenes. Lo tienen el Admin de compañía, el rol **Ventas** y el Operador de almacén.
  - **`sales.viewall`** — ver las órdenes de **todos** los vendedores (2026-12-15); sin él, solo las suyas (sección 32). Lo tienen todos los roles que ven ventas menos **Ventas**.
  - **`sales.editothers`** — editar, solicitar o cancelar la orden de **otro vendedor**, firmando con la contraseña propia (Lote 278; sección 36). Lo tienen la **Oficina de ventas** y el **Admin de compañía**; el Supervisor de ventas no.
  - **`sales.create`** — crear y editar el borrador (y, en el lote siguiente, solicitar). Admin de compañía y rol Ventas.
  - **`sales.cancel`** — cancelar. Admin de compañía y rol Ventas.
  - **`sales.price`** — escribir un precio distinto del precio de venta del producto. **Solo el Admin de compañía**; el administrador se lo asigna a quien quiera.
  - **`sales.backorder`** — surtir y cerrar backorders (lotes siguientes). Admin de compañía y Operador de almacén.
- La plantilla de rol **Ventas** (`sales.view`, `sales.create`, `sales.cancel`, `inventory.view`, `clients.read`) la crea el sistema para las compañías nuevas; en las que ya existen el administrador crea el rol y le asigna esos permisos.

## 2. La orden

- **Número** `OV-#####`, único por compañía, consecutivo y sin saltos (un intento que falla no gasta número).
- **Cliente** (obligatorio): el comprador. **Consignatario** (opcional): solo si habrá entrega. **Almacén**: el que la atiende, **uno por orden** (el despacho es por almacén; no hay almacén por línea). Con un solo almacén activo se usa ese; con varios, si no se indica se toma el **almacén principal** ([§26](#26-almacén-de-la-orden-y-disponible-al-escoger-productos-lote-235)).
- **Fecha de solicitud** (hoy, en la zona de la compañía), **fecha requerida** (opcional), **notas** (hasta 500 caracteres) y **quién la pidió**.
- **Líneas**: producto, cantidad y precio. Solo se venden **productos propios de la compañía** (no los de un cliente de paso), activos, **sin repetir** en la misma orden. Hasta 200 líneas.
- **Precio**: si no se escribe, se toma el **precio de venta del producto**. Escribir otro precio exige `sales.price` (si es igual al de lista no hace falta). Un producto **sin precio de venta** obliga a escribir el precio.
- **Impuesto**: con el módulo **Impuestos** encendido, cada línea calcula su impuesto con las reglas de la compañía (capítulo [17](17-impuestos.md)) y **guarda una copia**: la tasa usada, su porcentaje, el monto y si salió exenta (producto exento o cliente con exención vigente de todo el impuesto). Si el cliente tiene una exención vigente de **solo algunos componentes** (p. ej. la municipal; Lote 237, [17 §5.1](17-impuestos.md#51-a-qué-aplica-la-exención-lote-237)), la línea gravable paga la tasa sin esos componentes y su copia lleva el porcentaje realmente cobrado (10.5 % en vez de 11.5 %); lo mismo el IVU del cargo de envío. El encabezado guarda el **subtotal** y el **impuesto**; el **total** es su suma. Sin el módulo Impuestos el impuesto es cero. Si se cambia el cliente del borrador, el impuesto se recalcula.
- **Estatus**: `DRAFT` (borrador) → `REQUESTED` (solicitada) → `PARTIAL` → `SHIPPED`; `CANCELLED`. En uso hasta ahora: borrador, solicitada y cancelada. La marca **con backorder** no es un estatus: la tiene la orden mientras alguna línea tenga cantidad pendiente.

## 3. Qué se puede hacer

| Acción | Cómo | Permiso |
|---|---|---|
| Ver la lista (más reciente primero; filtros: estatus, cliente y producto —cada uno con uno o varios valores—, buscador por número / cliente / producto, solo con backorder, fechas de solicitud o requerida; ver sección 25) | `GET /api/v1/sales-orders` | `sales.view` |
| Ver una orden | `GET /api/v1/sales-orders/{publicId}` | `sales.view` |
| Crear el borrador | `POST /api/v1/sales-orders` | `sales.create` (+ `sales.price` si cambia un precio) |
| Editar el borrador (lo que no se manda no cambia; las **líneas, si se mandan, reemplazan** a las actuales; `clearConsignee` / `clearRequiredDate` quitan esos datos) | `PATCH /api/v1/sales-orders/{publicId}` | `sales.create` |
| Comprobar disponibilidad y crédito (no guarda) | `GET /api/v1/sales-orders/{publicId}/availability` | `sales.create` |
| Solicitar (validar y reservar) | `POST /api/v1/sales-orders/{publicId}/request` | `sales.create` |
| Modificar una línea solicitada | `PATCH /api/v1/sales-orders/{publicId}/lines/{lineId}` | `sales.create` |
| Ver backorders (más antiguo primero) | `GET /api/v1/sales-orders/backorders` | `sales.view` |
| Surtir una línea / surtir todo / cerrar con faltante | `POST …/lines/{lineId}/fulfill` · `POST /sales-orders/backorders/fulfill` · `POST …/lines/{lineId}/close` | `sales.backorder` |
| Despachar contra la orden (por partes; consume la reserva y baja el inventario) | `POST /api/v1/sales-orders/{publicId}/dispatch` | `warehouse.pick` |
| Crear la entrega de un despacho (orden de transporte) | `POST /api/v1/sales-orders/{publicId}/delivery` | `warehouse.pick` |
| Cancelar un borrador o una solicitada (comentario opcional en el historial; libera lo reservado) | `POST /api/v1/sales-orders/{publicId}/cancel` | `sales.cancel` |

Las órdenes **nunca se borran**: se cancelan. Quedan en la bitácora (altas, cambios) y en el historial de estatus.

## 4. Validaciones y mensajes

| Situación | Mensaje exacto | HTTP |
|---|---|---|
| Sin cliente | `Escoja el cliente que compra.` | 400 (`clientPublicId`) |
| Cliente inexistente (o de otra compañía) | `Cliente no encontrado.` | 404 |
| Cliente inactivo | `El cliente está inactivo; no se le puede vender.` | 422 |
| Consignatario inexistente | `Consignatario no encontrado.` | 404 |
| Varios almacenes y no se indicó | Ya no es un error (Lote 235): se toma el **almacén principal** de la compañía. | — |
| Almacén inexistente / inactivo / la compañía no tiene ninguno | `Almacén no encontrado.` / `El almacén está inactivo.` / `La compañía no tiene almacenes activos.` | 404 / 422 / 422 |
| Sin líneas | `Agregue al menos un producto a la orden.` | 400 (`lines`) |
| Más de 200 líneas | `La orden admite como máximo 200 líneas.` | 400 |
| Línea sin producto | `Escoja el producto de cada línea.` | 400 |
| Producto inexistente | `Producto no encontrado.` | 404 |
| Producto inactivo | `Hay un producto inactivo en la orden.` | 422 |
| Producto de un cliente de paso | `Solo se pueden vender productos propios de la compañía.` | 422 |
| Producto repetido | `Un producto no puede repetirse en la orden.` | 400 |
| Cantidad vacía o cero | `La cantidad debe ser mayor que cero.` | 400 |
| Más de 3 decimales / demasiado grande | `La cantidad admite como máximo 3 decimales.` / `La cantidad excede el máximo permitido.` | 400 |
| Precio negativo o inválido / más de 4 decimales | `El precio no es válido.` / `El precio admite como máximo 4 decimales.` | 400 |
| Producto sin precio de venta | `El producto {SKU} no tiene precio de venta: escriba el precio.` | 400 |
| Precio distinto del de lista sin `sales.price` | `Cambiar el precio exige el permiso de precios (sales.price).` | 403 |
| Lote inexistente | `Lote no encontrado.` | 404 |
| Notas de más de 500 caracteres | `Las notas no pueden pasar de 500 caracteres.` | 400 |
| Orden inexistente (o de otra compañía) | `Orden de venta no encontrada.` | 404 |
| Editar una orden que ya no es borrador | `Solo se puede editar una orden en borrador.` | 422 |
| Cancelar una orden ya cancelada | `La orden ya está cancelada.` | 409 |
| Con Impuestos encendido y sin tasa por omisión / sin tasa vigente | `Escoja la tasa por omisión en Impuestos → Reglas.` / `No hay una tasa de impuesto vigente en esa fecha. Configure una en Impuestos → Tasas.` | 400 |
| Sin el permiso o con el módulo apagado | «Sin permiso» | 403 |

## 6. Solicitar la orden: validar y reservar (Lote 58)

`POST /api/v1/sales-orders/{publicId}/request` (permiso `sales.create`) pasa la orden de **borrador** a **solicitada** (`REQUESTED`): el almacén ya la ve y **el inventario queda reservado para ella**. La validación y la reserva ocurren **en la misma transacción, con el candado del inventario**: dos vendedores que piden lo mismo a la vez no pueden vender más de lo que hay (uno la obtiene, el otro recibe el aviso de faltante). Nunca se reserva más de lo que existe.

- **Disponible para vender** = lo que hay en mano menos lo ya reservado, en las posiciones **activas** del almacén de la orden (y del **lote**, si la línea pidió uno). **No cuenta** la cuarentena, el cruce de muelle ni los equipos en renta, ni otros almacenes. Es lo mismo que puede recolectar el almacén; difiere del «Disponible» de la tabla de inventario, que sí suma la cuarentena.
- **Qué lote y qué posición**: el sistema reserva por el mismo orden de rotación de la compañía (primero vence / primero entró) y guarda **exactamente** qué saldo reservó cada línea (`SalesOrderReservation`) para liberar justo eso después.
- **Comprobar antes**: `GET /sales-orders/{publicId}/availability` (no guarda nada) devuelve por línea **pedido / disponible / faltante** y el estado del **crédito**. La pantalla lo usa para mostrar el diálogo de faltante.
- **Si falta inventario**: la solicitud responde **409** con el mensaje por línea y **no reserva nada** (ni lo de las líneas que sí alcanzaban). Ventas decide: **pedir solo lo disponible** (editar la cantidad), **reservar lo disponible y dejar el resto en backorder** (`allowBackorder = true`) o **quitar la línea**. Con `allowBackorder` cada línea reserva lo que hay y lo pendiente queda en **backorder**; la orden se marca **con backorder** mientras alguna línea tenga pendiente.
- **Crédito**: se compara el **límite de crédito** del cliente con lo que ya tiene en curso (saldo pendiente de sus órdenes de transporte **más** lo solicitado y sin despachar de sus otras órdenes de venta) y esta orden. Si lo excede responde **422** `credit_exceeded` con el aviso y las cifras; con `overrideCredit = true` y el permiso `orders.credit_override` se autoriza: queda el comentario «Crédito excedido autorizado por …» en el historial de estatus y un evento en la bitácora de seguridad.
- Un producto **con número de serie** todavía no se vende con orden de venta (mensaje en la tabla).

## 7. Cancelar y modificar una orden solicitada (Lote 58)

- **Cancelar** (`POST /sales-orders/{publicId}/cancel`, permiso `sales.cancel`): una orden solicitada **libera exactamente lo que tenía reservado** y borra su backorder; el inventario vuelve a estar disponible para otras ventas. Una orden a la que ya se le despachó algo no se cancela.
- **Modificar una línea** (`PATCH /sales-orders/{publicId}/lines/{lineId}`, permiso `sales.create`; precio distinto del de lista, además `sales.price`): se puede cambiar la **cantidad** y el **precio** de una línea de una orden solicitada mientras **no se haya despachado nada de esa línea**.
  - **Subir** la cantidad reserva lo que haya; si no alcanza responde 409 (o, con `allowBackorder`, el resto queda en backorder).
  - **Bajar** la cantidad quita primero del backorder y luego libera reserva.
  - El impuesto y los totales de la orden se recalculan.

## 8. Mensajes nuevos (Lote 58)

| Situación | Mensaje exacto | HTTP |
|---|---|---|
| Solicitar o comprobar una orden que no está en borrador | `Solo se puede solicitar una orden en borrador.` | 422 |
| Falta inventario al solicitar | `No alcanza el inventario de {SKU}: pedido {n}, disponible {n}, faltante {n}.` | 409 (`insufficient_stock`, un mensaje por línea) |
| Crédito excedido | `El cliente excede su límite de crédito: límite {n}, en curso {n}, esta orden {n}.` | 422 (`credit_exceeded`) |
| Autorizar el crédito sin el permiso | `Falta el permiso 'orders.credit_override'.` | 403 |
| Modificar una línea de una orden que no está solicitada | `Solo se pueden modificar las líneas de una orden solicitada.` | 422 |
| Línea inexistente | `Línea no encontrada.` | 404 |
| Línea cerrada | `La línea está cerrada.` | 422 |
| A la línea ya se le despachó producto | `A esa línea ya se le despachó producto: no se puede modificar.` | 422 |
| Subir una cantidad que no alcanza | `No alcanza el inventario de {SKU} para subir la cantidad: se agregan {n}, disponible {n}, faltante {n}.` | 409 |
| Cantidad o precio inválidos al modificar | `La cantidad debe ser mayor que cero.` / `El precio no es válido.` | 400 |
| Precio distinto del de lista sin `sales.price` | `Cambiar el precio exige el permiso de precios (sales.price).` | 403 |
| Producto con serie en una orden de venta | `Los productos con número de serie todavía no se venden con orden de venta.` | 422 |
| Cancelar una orden con algo despachado | `Solo se puede cancelar una orden en borrador o solicitada que no se haya despachado.` | 422 |

## 9. Backorders: ver, surtir y cerrar con faltante (Lote 59)

Un **backorder** es lo que se pidió y todavía no hay: la línea queda con su cantidad pendiente (`QtyBackordered`) mientras la orden sigue solicitada.

- **Ver los backorders** (`GET /api/v1/sales-orders/backorders`, permiso `sales.view`): todas las líneas con pendiente, **la más antigua primero** (el primero que pidió, primero). Por línea: orden, cliente, almacén, producto, **pedido / reservado / pendiente**, lo **disponible hoy** para vender y lo que se podría **surtir ahora** (el menor entre lo pendiente y lo disponible), y cuántos días lleva esperando. Buscador por número de envío, cliente o producto.
- **Surtir una línea** (`POST /api/v1/sales-orders/{publicId}/lines/{lineId}/fulfill`, permiso `sales.backorder`): reserva para la línea **lo que haya** (todo su pendiente o una parte). Usa el mismo candado del inventario que solicitar: nunca reserva más de lo que existe ni le quita a otra orden. Si no hay nada nuevo, responde 409.
- **Surtir todo** (`POST /api/v1/sales-orders/backorders/fulfill`, permiso `sales.backorder`): recorre los backorders **de la más antigua a la más reciente** y surte lo que se pueda; lo que una línea toma, la siguiente ya no lo ve. Devuelve qué se reservó por línea y cuánto sigue pendiente.
- **Cuándo se puede surtir**: cuando entra inventario (recibo, ajuste de entrada, transferencia, liberar cuarentena) o se cancela otra orden que lo tenía reservado. Hoy el aviso automático «ya hay para este backorder» no existe todavía (llega con los avisos de ventas); la vista muestra siempre lo surtible.
- **Cerrar con faltante** (`POST /api/v1/sales-orders/{publicId}/lines/{lineId}/close`, permiso `sales.backorder`): da la línea por **terminada sin esperar más**: su backorder se borra y la línea queda cerrada. **Lo ya reservado sigue reservado** para despacharse y la **cantidad pedida se conserva** (sirve para medir el cumplimiento). Una línea cerrada no se surte ni se modifica.
- **Cancelar el envío** borra su backorder y libera lo reservado (sección 7).

| Situación | Mensaje exacto | HTTP |
|---|---|---|
| Surtir una línea sin inventario disponible | `No hay inventario disponible para surtir esa línea.` | 409 |
| Surtir o cerrar una línea sin backorder | `Esa línea no tiene backorder.` | 409 |
| Surtir o cerrar en una orden que no está solicitada | `Solo se pueden modificar las líneas de una orden solicitada.` | 422 |
| Surtir o cerrar una línea cerrada | `La línea está cerrada.` | 422 |
| Línea u orden inexistente | `Línea no encontrada.` / `Orden de venta no encontrada.` | 404 |

## 10. Despachar contra la orden (Lote 61)

`POST /api/v1/sales-orders/{publicId}/dispatch` (permiso `warehouse.pick`, el mismo de recolectar) saca del almacén lo reservado para la orden. **Despachar siempre baja el inventario**, lo entreguen o lo vengan a recoger. Todo ocurre en **una sola transacción**:

1. Se **consume la reserva** de las líneas despachadas.
2. El inventario **sale por el ledger** (movimiento de salida con la recolección como referencia: queda en el Kárdex).
3. Se crea la **recolección** (`EMP-#####`) **enlazada a la orden** (`PickBatch.SalesOrderId` y, por línea, `PickBatchLine.SalesOrderLineId`), con el costo del producto congelado.
4. Sube lo **despachado** de cada línea y baja lo reservado.
5. La orden pasa a **despachada parcial** (`PARTIAL`) o **despachada** (`SHIPPED`).

- **Por partes**: se pueden mandar varias líneas y menos cantidad que lo reservado; cada despacho crea su propia recolección. **Nunca se despacha más de lo reservado.**
- **Posición y lote guiados, con cambio permitido**: sin `binId` sale de lo que reservó el sistema. Si el operario tomó de **otra posición** (`binId`, y `lotId` si hay lotes), la reserva **se mueve** a esa posición —si tiene saldo vendible— y de ahí sale; sin saldo responde 409 con el aviso de inventario. La posición debe ser del almacén de la orden, activa y vendible (sin cuarentena, cruce de muelle ni renta).
- **Cuándo está terminada una línea y la orden**: una línea está **terminada** cuando no le queda reserva ni backorder. La orden es `SHIPPED` cuando todas sus líneas están terminadas y se despachó algo; con backorder pendiente se queda en `PARTIAL` hasta que se surta o se **cierre con faltante** (cerrar la última línea pendiente la pasa a despachada).
- **Orden sin nada despachado y todas las líneas cerradas con faltante**: **se cancela sola**, con la nota «Todas las líneas se cerraron con faltante y no se despachó nada.» en el historial.
- El retiro, la **entrega** (crea la orden de transporte) y deshacer un despacho se describen en la sección 11.

| Situación | Mensaje exacto | HTTP |
|---|---|---|
| Sin líneas | `Indique qué líneas se despachan.` | 400 |
| Línea sin identificar | `Indique la línea que se despacha.` | 400 |
| Línea repetida | `Una línea no puede repetirse en el despacho.` | 400 |
| Cantidad vacía o cero | `La cantidad debe ser mayor que cero.` | 400 |
| Orden que no está solicitada ni despachada parcial | `Solo se puede despachar una orden solicitada o despachada parcial.` | 422 |
| Más de lo reservado | `No se puede despachar más de lo reservado: {SKU} tiene {n} reservadas.` | 409 |
| Línea u orden inexistente | `Línea no encontrada.` / `Orden de venta no encontrada.` | 404 |
| Posición inexistente o de otro almacén | `Posición no encontrada.` | 404 |
| Posición inactiva o de cuarentena / cruce / renta | `La posición {código} no es vendible: está inactiva o es de cuarentena, cruce de muelle o renta.` | 422 |
| Sin saldo en la posición escogida | `Inventario insuficiente: …` (el del inventario) | 409 |
| Sin el permiso `warehouse.pick` | «Sin permiso» | 403 |

## 11. Entrega y deshacer un despacho (Lote 62)

- **Qué pasa después de despachar**: el despacho queda como una **recolección** (`EMP-#####`) enlazada a la orden y la orden muestra su lista de **despachos** (`dispatches`): número, estatus (`COLLECTED` = despachado sin entrega, `PACKED` = con entrega, `CANCELLED` = deshecho), cantidad y, si ya la tiene, la **orden de transporte** de la entrega.
  - **Retiro** (el cliente recoge): no hace falta nada más; el despacho queda como `COLLECTED` y ahí termina.
  - **Entrega**: `POST /api/v1/sales-orders/{publicId}/delivery` (permiso `warehouse.pick`, y `orders.create` para crear la orden de transporte) con el despacho (`pickBatchPublicId`) y los datos de la entrega (`order`: servicio, paquetes, COD…, igual que el empaque de hoy). **El cliente y el consignatario salen de la orden de venta** si no se mandan (o se manda un consignatario nuevo). Crea la orden de transporte real, enlazada a la orden de venta (`TransportOrder.SalesOrderId`), y el despacho pasa a `PACKED`. También se puede crear **después**, sobre un despacho ya hecho.
- **Deshacer un despacho** (eliminar su recolección, como hoy): la existencia vuelve a su posición, baja lo despachado de cada línea y, si la orden no está cancelada, **vuelve a reservar** esa cantidad en la misma posición y lote. Una orden despachada o parcial **se reabre** (parcial o solicitada). Si el despacho tenía entrega (empacado), se elimina junto con su orden de transporte según las reglas de siempre.

| Situación | Mensaje exacto | HTTP |
|---|---|---|
| Entrega sin indicar el despacho | `Indique el despacho que se entrega.` | 400 |
| Entrega sin datos | `Indique los datos de la entrega.` | 400 |
| Despacho que no es de esta orden | `Despacho de esta orden no encontrado.` | 404 |
| Despacho que ya tiene entrega o fue deshecho | `El despacho {EMP-#####} ya tiene entrega o fue deshecho: no se puede crear otra.` | 422 |

## 12. Para el aparato: órdenes por despachar y despacho con entrega (Lote 64)

- **`GET /api/v1/sync/sales-orders`** (módulo SALES_ORDERS y permiso `sales.view`; el Operador de almacén lo tiene): las órdenes **solicitadas o despachadas parciales con algo reservado**, con sus líneas (pedido, reservado, despachado, backorder) y, por línea, **de qué posición y lote reservó el sistema cada parte** (`reservations`): es la guía del despacho en el aparato. Siempre llegan **todas las abiertas** (son pocas y sus líneas cambian sin que cambie el encabezado); con `since` llegan además las que se cerraron, despacharon o cancelaron (`isActive = false`) para que el aparato las borre. Filtro opcional `warehousePublicId`.
- **Despacho con entrega en una sola llamada**: `POST /sales-orders/{publicId}/dispatch` acepta `delivery` (los mismos datos del empaque: servicio, paquetes, consignatario nuevo o el de la orden, COD). Despacha **y** crea la orden de transporte en **una transacción**: si la entrega falla (por ejemplo, «Tipo de servicio desconocido»), no sale el inventario y la orden queda como estaba. Es lo que manda el aparato, que despacha sin señal y no conoce el número de la recolección hasta que sincroniza.

## 13. Para soporte

- Tablas `SalesOrder`, `SalesOrderLine` y `SalesOrderReservation` (la que guarda qué saldo reservó cada línea) y las columnas `PickBatch.SalesOrderId` / `PickBatchLine.SalesOrderLineId` (sección **2026-10-15 (l)**), `TransportOrder.SalesOrderId` (**(m)**) y el ajuste de estatus de la **(n)**: «Despachada parcial» y «Despachada» son etapas laterales para poder reabrir la orden al deshacer un despacho, contador `SALESORDER`, dominio de estatus `SalesOrderStatus` y EntityType `SALES_ORDER` (sección **2026-10-15 (k)** de `Diseño/logistica-db-update.sql`).
- Cada línea guarda `TaxRateId`, `TaxRatePct`, `TaxAmount` e `IsTaxExempt`: un cambio posterior de la tasa **no** altera una orden ya guardada. Desde el Lote 275 la columna **Impuesto** de la orden muestra, bajo el monto, el **porcentaje cobrado** («1 %», «11.5 %»), y la línea lleva la etiqueta del motivo cuando no paga la tasa completa: **«Exención temporal parcial»** (un período de exención le quitó una parte, p. ej. el estatal), «Período de exención del producto» o «Cliente exento en parte». La orden no muestra el nombre del período. Ver [56 §5](56-documentos-vigencia-ivu.md#5-exención-de-producto-por-temporada).
- Un número `OV-` saltado no ocurre: el contador se toma dentro de la misma transacción que crea la orden.

## 14. En el aparato: despachar una orden de venta (Lote 65)

Pantalla **Órdenes de venta** del aparato (la ficha técnica de la app está en [09 — App de almacén](09-app-almacen.md#12-despachar-una-orden-de-venta-lote-65)).

- **Quién la ve:** el botón «Órdenes de venta» de Inicio aparece solo si el aparato ya bajó órdenes por despachar de su almacén (módulo SALES_ORDERS y permiso `sales.view` en la compañía; el Operador de almacén lo tiene). Sin ellos el servidor contesta 403 y la app lo salta sin avisar de error.
- **Cómo se usa:** se escanea (o escribe) el número `OV-#####`, o se toca la orden en la lista. La app guía **posición por posición** según lo que el sistema reservó: «Ve a A-01», la cantidad reservada ya viene puesta (se puede bajar, nunca subir), se lee la posición y queda marcada ✓. Tocar un ✓ lo deshace. **Omitir** deja esa parte reservada para otro despacho.
- **Sacar de otra posición:** se lee la otra posición; la reserva se mueve ahí si tiene existencia suficiente (el servidor lo confirma al enviar y, si no alcanza, rechaza con `No hay existencia suficiente…`).
- **Al terminar:** *Retiro* (el cliente recoge), *Entrega* (pide los bultos; solo si la orden tiene consignatario; el cliente y el consignatario salen de la orden, el servicio y el cobro de los valores de la compañía) o *Dejar para después* (queda recolectado; la entrega se crea después desde la web, sección 11).
- **Sin señal:** el despacho se guarda en la cola de salida («Despacho de orden de venta» en Sincronización) y la existencia local baja de inmediato; el servidor lo valida al sincronizar. Si lo rechaza, el aparato muestra el mensaje exacto del servidor, quita la fila de la cola, devuelve la existencia y vuelve a bajar la orden.
- **Despacho + entrega** viajan en **una sola llamada** (sección 12): si la entrega falla, no sale el inventario.

## 15. Avisos de ventas (Lote 66)

Las órdenes de venta publican cinco avisos (solicitada, despachada, cancelada, crédito por autorizar y backorder surtible) sobre el motor de avisos: ver la
tabla en [14 — Avisos §3.1](14-avisos.md#31-eventos-de-las-órdenes-de-venta-lote-66). Desde el Lote 243 el de «solicitada» puede mandar por correo la orden completa ([§29](#29-correo-con-la-orden-al-solicitarla-lote-243)). Para recibirlos hay que crear la regla en **Sistema → Reglas de aviso**
(permiso `notifications.manage`) y elegir destinatarios y canal; sin regla no llega nada (no se siembra ninguna).

- **Crédito:** la petición de autorización sale al fallar la solicitud con `El cliente excede su límite de crédito…` (422); quien tenga el permiso de autorizar
  crédito (`orders.credit_override`) solicita de nuevo marcando la autorización. El aviso sirve para que esa persona se entere sin que se lo pidan de palabra.
- **Backorder surtible:** el aviso **no surte**; quien tenga `sales.backorder` surte desde la vista Backorders (sección 9). El modo automático queda para más adelante.
- **Un aviso nunca deshace la operación:** si el correo falla, la orden queda igual y el aviso se reintenta (1, 5 y 30 minutos).
- **Soporte:** los avisos quedan en el registro de envíos (Sistema → Reglas de aviso → Registro) por evento y destinatario; el trabajo `SALES_BACKORDER_SCAN` y su historial se ven en Sistema → Trabajos programados.

## 16. Análisis de órdenes de venta (Lote 67)

Con el módulo **Órdenes de venta** encendido y el permiso `sales.view`, Análisis (Pulso, Indicadores, Gráficos y Vistas) ofrece dos fuentes de datos nuevas.
Sin el módulo apagado o sin el permiso, las fuentes y todo lo que se arme con ellas no aparecen.

**Fuente «Órdenes de venta» (`SALES_ORDER`)**, una fila por orden, con rango de fecha por la fecha de creación:

| Campo | Qué es |
|---|---|
| Número, Cliente, Almacén, Estatus | Los de la orden. |
| Abierta | Solicitada o despachada parcial (todavía hay algo por despachar o esperando inventario). |
| Con backorder / Unidades en backorder | Alguna línea espera inventario (sin contar las cerradas con faltante). |
| Atrasada | Abierta con fecha requerida anterior a hoy (día de la compañía). |
| Fecha del pedido, Fecha requerida, Solicitada el, Despachada el | Fechas. «Despachada el» es el último cambio a Despachada. |
| Días a despachar | De solicitarla a despacharla por completo; solo en órdenes despachadas. |
| Líneas, Unidades pedidas / reservadas / despachadas | Totales de las líneas. |
| Cumplimiento (%) | Despachado sobre lo pedido (máximo 100); solo en órdenes despachadas (con faltante cerrado queda por debajo de 100). |
| Subtotal, Impuesto, Total | Dinero de la orden. |

**Fuente «Líneas de órdenes de venta» (`SALES_ORDER_LINE`)**, una fila por línea: orden, cliente, almacén, estatus de la orden, SKU, producto, pedido, reservado,
despachado, en backorder, cerrada con faltante, **días esperando** (del backorder pendiente), precio, total de la línea e impuesto.

**Contenido de sistema** (se siembra solo en cada compañía; apagado el módulo, queda oculto):

| Qué | Nombre | Detalle |
|---|---|---|
| Indicador (en el Pulso) | **Órdenes de venta abiertas** | Cuántas hay por despachar. |
| Indicador | **Unidades en backorder** | Unidades esperando inventario en órdenes abiertas. |
| Indicador | **Cumplimiento de órdenes de venta (%)** | Promedio de lo despachado sobre lo pedido, órdenes despachadas en 30 días. |
| Indicador | **Días promedio a despachar** | De solicitar a despachar por completo, 30 días. |
| Gráfico | **Órdenes de venta por estatus** | Dona de 30 días. |
| Vistas | **Órdenes de venta**, **Órdenes de venta por cliente**, **Backorders de órdenes de venta** | La última lista las líneas con backorder pendiente, las que más esperan primero. |

**Pulso → Necesita tu atención:** una fila por cada orden abierta con backorder que **ya se puede surtir** (hay disponible para vender), para quien tenga `sales.backorder`.
Muestra unidades surtibles, líneas y días esperando (en rojo si pasa de 7). **Revisar** abre la orden; **Ver todos** abre Órdenes de venta. Es la misma cuenta que la
pestaña Backorders: lo que avisa es lo que **Surtir** va a reservar.

Base de datos: sección **2026-10-16 (o)** de `Diseño/logistica-db-update.sql` (EntityType `SALES_ORDER_LINE`); lo demás lo siembra el código.

## 17. Kits en las órdenes de venta (Lote 69; rehecho en los Lotes 231 y 232)

Hay **dos clases de kit** ([06 §8b](06-inventario-y-almacen.md#8b-kits-armado-y-de-oferta-lotes-68-231-y-232-2026-11-10)) y en la orden se portan distinto:

| | **Kit de oferta** (Lote 231) | **Kit armado** (Lote 232) |
|---|---|---|
| Cómo se ve en la orden | Una línea con el distintivo «Kit» y **sus piezas debajo** | Una línea **normal**, sin piezas debajo (es un producto con inventario) |
| Qué se reserva y se despacha | **Las piezas** de cada kit completo (por FEFO/FIFO de cada pieza) | **El kit mismo**, de su existencia y su lote, como cualquier producto |
| Si no alcanza | Falta una pieza: el faltante se cuenta en kits | Falta el kit: **backorder**, como cualquier producto |
| «Cambiar» una pieza (17.1) y «Ajustable al pedir» | **Sí**, solo aquí | **No**: mandar piezas da `El producto {SKU} no es un kit.` (400) |
| Cuándo se puede pedir | Solo si está en una oferta **publicada y vigente** para el cliente | Siempre que esté activo y tenga precio |
| Dónde se crea | En una oferta ([47 §4.4](47-precios-y-ofertas.md#44-kits-de-oferta-y-la-biblioteca-lote-231)) | En Productos e inventario ([06 §8b.2](06-inventario-y-almacen.md#8b2-kit-armado-cómo-se-usa-lote-232)) |

Lo que sigue de esta sección (componentes de la línea, disponible y faltante, reservar, despachar y deshacer) describe el **kit de oferta**. Un **kit armado** no tiene nada especial en la orden: se vende, se reserva, se recolecta y se despacha **como un producto normal** (con su posición y su lote), y su existencia sale del armado ([06 §8b.2](06-inventario-y-almacen.md#8b2-kit-armado-cómo-se-usa-lote-232)).

Un **kit de oferta** se vende como una línea más de la orden: la cantidad son **kits enteros** y el precio es el del kit.
Por dentro, todo se mueve en sus **componentes**.

- **Componentes de la línea.** Al guardar el borrador se toma una **foto** de los componentes del kit (cantidad por kit). Un cambio posterior del catálogo **no** altera la orden; si
  usted vuelve a guardar el borrador, la foto se conserva (incluidas las piezas ajustadas). Para tomar el catálogo nuevo, quite la línea y agréguela otra vez.
- **Kit ajustable al pedir** (solo un kit de oferta). Si el kit se marcó «Ajustable al pedir», en el borrador se pueden cambiar las **cantidades por kit solo para esta orden** (el cuerpo lleva `components` en la línea).
  En un kit fijo, mandar `components` da `El kit {SKU} no se puede ajustar al pedir.` (400).
- **Disponible y faltante en kits.** Se pueden armar tantos kits como alcance el componente que menos da (disponible para vender ÷ cantidad por kit, hacia abajo). El diálogo de
  faltante, la orden y el backorder cuentan **kits**: pedido 5, disponible 3, faltante 2.
- **Reservar y liberar.** Solicitar reserva **los componentes de cada kit completo** (por FEFO/FIFO de cada componente); nunca una mitad de kit. Cambiar la cantidad, cancelar, surtir un
  backorder o cerrar con faltante actúan sobre los componentes de la misma forma. La reserva guarda el producto reservado (`SalesOrderReservation.ProductId`).
- **Despachar.** Se despachan kits enteros, **de lo reservado de sus componentes** (no se escoge posición ni lote). Salen las piezas de cada componente por el ledger, con la nota
  `{KIT} × n · EMP-… · OV-…` en el Kárdex; la recolección trae una línea por componente y anota los kits que representa (`PickBatchLine.KitProductId` / `KitQuantity`).
  La cantidad de un despacho en la lista de despachos de la orden es en **kits**.
- **Deshacer un despacho** devuelve los componentes a su posición, baja los kits despachados y **vuelve a reservar** cada componente, igual que con un producto normal.
- **En la web** (Operación → Órdenes de venta): una línea de kit lleva el distintivo «Kit» y muestra sus componentes debajo; en la orden solicitada, una tabla por kit con pedido, reservado,
  en backorder y despachado de cada componente.
- **Aparato** (Lote 71): despacha líneas de kit **pieza por pieza** — ver la sección «Kits» de [09 §12](09-app-almacen.md#12-despachar-una-orden-de-venta-lote-65). El servidor manda las líneas de kit con sus componentes y la reserva de cada componente (`GET /sync/sales-orders`: `isKit`, `components` y, por reserva, el producto).

| Situación | Mensaje | HTTP |
|---|---|---|
| Cantidad de kit con decimales | `El kit {SKU} se pide en piezas enteras.` | 400 |
| Piezas ajustadas en un kit fijo | `El kit {SKU} no se puede ajustar al pedir.` | 400 |
| Piezas en una línea que no es kit (un producto normal o un kit armado) | `El producto {SKU} no es un kit.` | 400 |
| Cambiar o ajustar las piezas de un kit que no es de oferta (un kit viejo, tipo KIT sin la marca de oferta) | `El kit {SKU} no admite cambiar ni ajustar sus piezas al pedir: eso solo se puede en un kit de oferta.` | 400 |
| Pedir un kit de oferta que no está en ninguna oferta publicada y vigente para el cliente | `El kit de oferta {SKU} no está en ninguna oferta publicada y vigente para este cliente: no se puede vender.` | 422 |
| Pedir un kit armado sin existencia suficiente | `No alcanza el inventario de {SKU}: pedido {n}, disponible {n}, faltante {n}.` (el de cualquier producto, [§8](#8-mensajes-nuevos-lote-58)) | 409 |
| Piezas ajustadas inválidas | los mismos de [06 §8b.3](06-inventario-y-almacen.md#8b3-reglas-y-mensajes) (cantidad, repetido, kit dentro de kit, inactivo, otro dueño) | 400 |
| Kit sin componentes | `El kit {SKU} no tiene componentes: defínalos antes de venderlo.` | 400 |
| Despachar un kit escogiendo posición o lote | `Un kit se despacha de lo reservado de sus componentes: no se escoge posición ni lote.` | 400 |
| Despachar kits con decimales | `El kit {SKU} se pide en piezas enteras.` | 400 |
| Despachar más kits de los reservados | `No se puede despachar más de lo reservado: {SKU} tiene {n} reservadas.` | 409 |

Para soporte: tabla `SalesOrderLineComponent` (la foto, se borra con la línea) y columnas `SalesOrderReservation.ProductId`, `PickBatchLine.KitProductId` y `KitQuantity`
(sección **2026-10-16 (q)** de `Diseño/logistica-db-update.sql`).

### 17.1 Cambiar una pieza del kit al pedir (Lote 230)

**Qué hace.** En un pedido, una pieza de un **kit de oferta** se puede **cambiar** por otro producto (p. ej. guantes de otra talla) si cumple **todo** esto:

| Condición | Detalle |
|---|---|
| **Misma categoría exacta** | El mismo `ProductCategoryId`: la subcategoría, si la tiene (Guantes → Nitrilo no se cambia por Guantes → Látex). Una pieza **sin categoría** no se sustituye. |
| **Precio de venta exactamente igual** | Se compara el **precio de venta del producto** (`Product.SalePrice`), no el de una lista; ni un centavo de diferencia. Una pieza **sin precio de venta** no se sustituye. |
| **Misma cantidad** | El sustituto va en la cantidad de la pieza (en un kit «Ajustable al pedir» la cantidad sigue siendo libre). |
| **Pieza sustituible** | La pieza no está marcada «No sustituible» ([06 §8b.3b](06-inventario-y-almacen.md#8b3b-no-sustituible-lote-230-2026-11-09)). Por omisión toda pieza es sustituible. |
| **Sustituto válido** | Producto activo, que no sea kit, del mismo dueño de inventario que el kit y que no sea ya otra pieza del mismo kit. |

El **precio del kit no cambia**. Desde el Lote 231 vale **solo para el kit de oferta** (fijo o ajustable); un kit armado no tiene sustitución. **«Ajustable al pedir» sigue igual** (cambiar cantidades de las
piezas sin tocar el precio): la sustitución es aparte y se pueden usar las dos.

**Quién puede.** El vendedor, con `sales.create` — **no hay permiso aparte**: lo decide la definición del kit. Módulo **SALES_ORDERS**.

**Cómo se usa.** En el **pedido guiado** (carrito abierto) y en la ventana de la orden **en borrador**, cada pieza con sustitutos válidos lleva
**«Cambiar»**: la lista (titulada «Productos que pueden sustituir a {SKU}») muestra solo los productos permitidos (SKU, nombre y marca), con la pista «Misma
categoría y mismo precio: el precio del kit no cambia.». Al escoger uno, la pieza muestra el producto nuevo y «en lugar de {SKU original}», con
**«Deshacer»**. La lista no ofrece el producto que ya está puesto ni los que ya son otra pieza de la línea. Las piezas «No sustituibles» o sin sustitutos no
llevan el botón. En la orden guardada o solicitada se ve la pieza real con «en lugar de …»; la **reserva, el despacho, el costo, la factura y el aparato**
usan la **pieza real**, y la orden y la factura muestran la pieza real.

**Quién ve las piezas.** El vendedor con `sales.create` ve las piezas del kit en el borrador y en el carrito **aunque no tenga `inventory.view`** (antes no
las veía): la pantalla las lee del servicio de ventas. Sin `sales.create` (solo lectura) se usa el kit del almacén, que sí exige `inventory.view`.

**API.** `GET /api/v1/sales-orders/kits/{kitPublicId}/substitutes` (`sales.create`, módulo `SALES_ORDERS`) devuelve cada pieza del kit con su categoría, su
precio, si es «no sustituible» y sus sustitutos válidos; sirve antes de guardar la línea. En `POST/PATCH /sales-orders` la línea manda **todas** sus piezas
en `components` y la que cambia lleva `substitutesProductPublicId` = la pieza original. Volver a guardar el borrador sin piezas conserva la sustitución. Se
valida contra el catálogo **actual** del kit: si el catálogo cambió después de guardar el borrador, quite la línea y agréguela otra vez para tomar el nuevo.

| Caso | Mensaje exacto | HTTP |
|---|---|---|
| Sustituir o ajustar piezas en un kit que no es de oferta (un kit armado o un kit viejo) | `El kit KIT-1 no admite cambiar ni ajustar sus piezas al pedir: eso solo se puede en un kit de oferta.` | 400 |
| Pieza marcada no sustituible | `La pieza GM del kit no es sustituible.` | 400 |
| La «original» no es pieza del kit | `GV no es una pieza del kit KIT-1: solo se sustituyen sus piezas.` | 400 |
| Pieza sin categoría | `La pieza CAJA no tiene categoría: solo se sustituye por un producto de la misma categoría.` | 400 |
| Otra categoría | `GV no es de la misma categoría que GM: solo se sustituye por un producto de la misma categoría.` | 400 |
| Pieza sin precio de venta | `La pieza GM no tiene precio de venta: solo se sustituye por un producto del mismo precio.` | 400 |
| Otro precio | `GXL no tiene el mismo precio de venta que GM: solo se sustituye por un producto del mismo precio.` | 400 |
| Otra cantidad (kit fijo) | `El sustituto de GM va en la misma cantidad que la pieza: 2.` | 400 |
| Sustituto que ya es otra pieza | `CAJA ya es otra pieza del kit: no puede sustituir una pieza.` | 400 |
| La misma pieza dos veces | `La pieza GM se sustituyó más de una vez.` | 400 |
| Sustituto inactivo / que es un kit / de otro dueño | `El componente GS está inactivo.` · `K2 es un kit: un kit no puede llevar otro kit como componente.` · `El componente GS es de otro dueño de inventario que el kit.` | 400 |
| Kit fijo con otro cambio además de la sustitución | `El kit KIT-1 no se puede ajustar al pedir.` | 400 |
| Sustitutos de algo que no es kit | `El producto GM no es un kit.` | 422 |
| Kit o pieza original que no existe | `Producto no encontrado.` · `Componente no encontrado.` | 404 |

La pantalla solo ofrece sustitutos válidos, así que estos mensajes salen sobre todo si el catálogo cambió mientras se armaba el pedido: el aviso
aparece arriba de la ventana (o como aviso del paso) y basta con «Deshacer» o escoger otro.

### 17.2 Precio de la línea, ofertas y avisos (Lote 229)

El precio de la línea sale de la oferta, de la lista del cliente, de la lista general o del producto, y **gana el más bajo** entre el negociado del cliente y la
oferta vigente ([47 §2](47-precios-y-ofertas.md#2-de-dónde-sale-el-precio-de-una-línea)). En la orden:

- La línea de un **producto o kit en oferta** queda con el precio de la oferta (`priceSource` `OFFER`); si el negociado del cliente es más bajo, queda el negociado (`CLIENT_LIST`).
- Un **kit de oferta** solo se puede pedir mientras esté en alguna oferta publicada, activa y vigente para el cliente; si no, `El kit de oferta {SKU} no está en ninguna oferta publicada y vigente para este cliente: no se puede vender.` (422; [47 §4.4](47-precios-y-ofertas.md#44-kits-de-oferta-y-la-biblioteca-lote-231)). Su precio sale del renglón de la oferta; si está en dos ofertas vigentes, se cobra la más barata y sale el aviso `TWO_OFFERS`. Las órdenes ya hechas no cambian (la línea guarda su copia); **modificar** una línea ya solicitada o cambiar el cliente de un borrador **no** vuelve a revisar la vigencia del kit (sí se revisa al crear o editar las líneas del borrador).
- **Avisos de precio** (no son errores): al crear o editar el borrador con líneas, la respuesta trae `linePrices[]` con, por producto, de dónde salió el precio (oferta o lista) y los avisos `TWO_OFFERS` y `OFFER_ABOVE_GENERAL`. No se guardan: al volver a abrir el borrador solo se ven los del catálogo. En el pedido guiado se muestran junto al producto, en la línea del carrito y en «Avisos de precio» del paso de entrega ([48 §2](48-pedido-guiado.md)). Se cobra siempre el precio más bajo.
- Un precio distinto del resuelto exige `sales.price` (sin cambio).
- **Lote 276:** con el precio va su regla «Se vende solo por paquete», y un cliente o una cadena en «precio propio» paga el de su lista aunque haya una oferta: [sección 34](#34-venta-por-paquete-de-dónde-sale-la-regla-lote-276-2026-12-30).

## Ver el despacho desde la venta y la venta desde el despacho (2026-10-21)

- En la ficha de la orden de venta, la tabla **Despachos de la orden** muestra el número del despacho (recolección y empaque) **como enlace**: abre la ficha del despacho (necesita `pickbatches.view`; sin él se ve el número sin enlace). El envío que se creó al empacar sigue mostrándose en su columna.
- En la ficha del despacho (Recolección y empaque) aparece el campo **Orden de venta** con su número como enlace a la venta (necesita `sales.view`; sin él, solo el número). Sale solo cuando el despacho nació de una orden de venta (API: `salesOrderPublicId` y `salesOrderNumber` en el despacho).

## 18. Pedido de vendedores: lo nuevo de la orden (Lote 222)

<!-- kemi:staff -->

Lote 222 (2026-11-07). La orden de venta sigue siendo la misma; ahora lleva los datos que antes se pedían en el formulario de los vendedores. Todos viven en `terms` del DTO de la orden (`GET /sales-orders/{publicId}`) y la lista trae los distintivos.

> Captura del recorrido del lote 228 (siguen pendientes los distintivos de la lista):

![La ventana de la orden: urgente, entrega, forma de pago, quien autoriza con su firma y el cargo de envío con su porqué](frontend/img/l228-orden.png)

![Ajustes → Operación → Ventas: cargo de envío, mínimo para envío gratis y si lleva IVU](frontend/img/l228-ajustes-ventas.png)

| Dato | Qué es | Campo del API (`terms` / cuerpo) |
|---|---|---|
| **Urgente** | El almacén lo ve primero; la orden de transporte de su entrega nace con prioridad alta (`HIGH`) si no mandan otra; al solicitarlo sale el aviso «Pedido urgente» | `isUrgent` |
| **Entrega o recogido** | `DELIVERY` (se lleva) o `PICKUP` (lo recoge, sin cargo de envío). Vacío = se deduce: con consignatario es entrega, sin él recogido (así las órdenes de antes no cambian) | `deliveryMode` / `deliveryModeSet` |
| **Forma de pago** y **término** | Cómo paga este pedido (sección 19) | `paymentMethod`, `paymentTerm` |
| **Cambió la forma de pago** | Marca cuando es distinta de la del cliente | `paymentChanged` |
| **Cargo de envío** y su porqué | Sección 20 | `shippingCharge`, `shippingTaxAmount`, `shippingReason` |
| **En consignación** | Se deja al cliente y se cobra cuando lo venda (sección 19; cobro en [19 §4e](19-facturacion.md#4e-consignación-lote-224)) | `isConsignment` |
| **Quién autoriza** y su **firma** | Nombre (hasta 150) y firma dibujada de quien autoriza el pedido | `authorizedByName`, `signatureFilePublicId` |
| **Cómo se envió** | `PASSWORD` o `BIOMETRIC` (solo si salió del pedido guiado) | `submittedWithAuth` |
| **Cliente nuevo pendiente de aprobación** | El cliente es nuevo (prospecto) y la compañía aún no lo aprueba: se reservó, pero no se despacha (sección 21) | `awaitingClientApproval` |
| **Cliente nuevo** / **exige firma** | Datos del cliente que la pantalla necesita | `clientIsProspect`, `clientRequiresSignature` |

**Dónde se ve.** En la ventana de la orden (sección «Pedido: urgencia, entrega, pago y autorización») y en la lista, con los distintivos **Urgente**, **Entrega** / **Recogido**, **En consignación**, **Cambió la forma de pago**, **Cliente nuevo pendiente de aprobación** y **Cliente nuevo**; la línea «Cargo de envío: $12.00 (más IVU …)» o «Envío sin cargo», con «Porqué: …»; y «Firma pendiente» si el cliente la exige y falta.

**Cómo se captura (API).** `POST /sales-orders` y `PATCH /sales-orders/{publicId}` (borrador; `sales.create`) aceptan, además de lo de siempre: `{ "isUrgent": true, "deliveryMode": "DELIVERY", "paymentMethod": "CREDIT", "paymentTerm": "NET30", "isConsignment": false, "authorizedByName": "Ana Pérez" }`. En el PATCH, lo que no se manda no cambia; `""` quita el valor (entrega, forma de pago, término, nombre).

**Permisos y roles nuevos** (módulo `SALES_ORDERS` salvo que se diga):

| Permiso | Qué permite | Quién lo trae |
|---|---|---|
| `sales.pricelist` | Listas de precios y ofertas ([47](47-precios-y-ofertas.md)) | Admin de compañía, Supervisor de ventas |
| `sales.approve_client` | Aprobar o rechazar clientes prospecto ([02 §1.8](02-clientes-y-contratos.md#18-cliente-prospecto-alta-mínima-y-aprobación-lote-222)) | Supervisor de ventas (y Admin de compañía) |
| `clients.create_basic` | Alta mínima del cliente desde el pedido; subir sus documentos mientras es prospecto | Ventas |
| `pulse.sales` | Panel «Ventas» del Pulso del día (exige además `sales.view`) | Admin, Ventas, Supervisor de ventas, Oficina de ventas |
| `sales.quickbooks.view` / `.mark` / `.export` | Pestaña QuickBooks ([49](49-quickbooks.md)) | Oficina de ventas (y Admin) |
| `billing.consignment.pay` | Registrar pagos de consignación ([19 §4e](19-facturacion.md#4e-consignación-lote-224); módulo `BILLING`) | Oficina de ventas (y Admin) |

Plantillas de rol: **Supervisor de ventas** (`SalesSupervisor`: `sales.pricelist`, `sales.approve_client`, `sales.view`, `clients.read`, `clients.update`, `pulse.sales`) y **Oficina de ventas** (`SalesOffice`: `sales.view`, `sales.create`, `pulse.sales`, `sales.quickbooks.*`, `billing.consignment.pay`) se crean de fábrica en las compañías nuevas; en una compañía que ya existía las crea el administrador en Sistema → Roles. **Ventas** suma `clients.create_basic` y `pulse.sales`. En las compañías que ya existían, el Admin de compañía recibió los permisos nuevos y el rol Ventas recibió `clients.create_basic` y `pulse.sales`; ningún otro rol clonado los recibe solo.

| Campo / situación | Regla | Mensaje exacto | HTTP |
|---|---|---|---|
| `deliveryMode` | DELIVERY, PICKUP o vacío | `La entrega debe ser DELIVERY (entrega) o PICKUP (recogido).` | 400 (`deliveryMode`) |
| `authorizedByName` | Hasta 150 | `El nombre de quien autoriza no puede pasar de 150 caracteres.` | 400 (`authorizedByName`) |
| Solicitar con un cliente que exige firma, sin nombre o sin firma | — | `Este cliente exige el nombre y la firma de quien autoriza el pedido.` | 400 (`signature`) |
| Solicitar a un cliente suspendido | — | `El cliente está suspendido: no se le puede solicitar una orden.` | 422 |
| Despachar con el cliente sin aprobar | — | `La orden es de un cliente nuevo pendiente de aprobación: no se puede despachar hasta que lo aprueben.` | 422 |

## 19. Forma de pago y consignación (Lote 222)

<!-- kemi:staff -->

La orden guarda **cómo paga este pedido** (catálogo `SalesPaymentMethod`): **Contra entrega: cheque** (`COD_CHECK`), **Contra entrega: efectivo** (`COD_CASH`), **Contra entrega: ACH** (`COD_ACH`), **Crédito** (`CREDIT`) o **Consignación** (`CONSIGNMENT`). Con Crédito guarda además el **término** (15, 20, 30, 45 días, o «cobra el representante»).

**La forma de pago del cliente es su término de pago** (el campo «Término de pago» del perfil, ya migrado de QuickBooks). Al crear la orden sin escoger forma, el sistema la **prellena** así:

| Término de pago del cliente | Forma que se prellena | Término del crédito |
|---|---|---|
| `CHEQUE` | Contra entrega: cheque | — |
| `CASH` | Contra entrega: efectivo | — |
| `ACH` | Contra entrega: ACH | — |
| `NET15`, `NET20`, `NET30`, `NET45`, `NET60` | Crédito | el mismo |
| `PK_BY_REP` (cobra el representante; «vendedor recoge cheque») | Crédito | `PK_BY_REP` |
| `CONSIGNMENT` | Consignación (y «En consignación» nace marcada) | — |
| `COD` (contra entrega sin decir cómo) | Nada: el vendedor escoge cheque, efectivo o ACH | — |
| Cualquier otro o sin término | Nada | — |

- **«Cambió la forma de pago»**: la orden queda marcada cuando su forma es distinta de la prellenada, para que la oficina decida si lo pasa al cliente. Un cliente `COD` que paga con cheque, efectivo o ACH **no** cuenta como cambio.
- El **término** solo va con Crédito, y Crédito lo exige.
- **Consignación**: marcar «En consignación» solo se puede con la forma de pago Consignación; cambiar la forma de pago la quita. Los reportes de ventas **no cuentan** lo consignado hasta que se paga ([19 §4e](19-facturacion.md#4e-consignación-lote-224) y sección 22).

| Situación | Mensaje exacto | HTTP |
|---|---|---|
| Forma de pago desconocida | `La forma de pago debe ser COD_CHECK, COD_CASH, COD_ACH, CREDIT o CONSIGNMENT.` | 400 (`paymentMethod`) |
| Crédito sin término | `Indique el término del crédito (15, 20, 30 o 45 días, o cobra el representante).` | 400 |
| Término con otra forma de pago | `El término de pago solo se indica con la forma de pago Crédito.` | 400 |
| Término que no es de crédito o que no existe | `El término de pago no es de crédito.` | 400 (`paymentTerm`) |
| «En consignación» con otra forma de pago | `La venta en consignación exige la forma de pago Consignación.` | 400 (`isConsignment`) |

### 19.1 La forma de pago no puede ser más flexible que la del cliente (Lote 260)

Quien guarda o envía una orden **sin** el permiso `sales.payment.loosen` solo puede escoger una forma de pago **igual o más estricta** que la del perfil del cliente. Escoger una **más flexible** exige el permiso **«Cambiar la forma de pago de una orden a una más flexible»** (`sales.payment.loosen`, categoría Facturación, módulo Órdenes de venta) **y un motivo escrito** (hasta 300 caracteres). Por ahora solo lo traen los roles **Supervisor de ventas** y **Admin de compañía**; Ventas y Oficina de ventas no.

**De más estricta a más flexible:**

| Forma de pago | Cuándo se permite sin el permiso |
|---|---|
| Contra entrega: cheque, efectivo o ACH (equivalentes entre sí) | Siempre: es lo más estricto |
| Crédito a 15, 20, 30, 45 o 60 días | Si el cliente tiene crédito y el término escogido tiene **los mismos días o menos** que el suyo |
| Crédito «cobra el representante» (`PK_BY_REP`) | Solo si el cliente ya es «cobra el representante» |
| Consignación | Solo si el cliente ya es de consignación |

- **El mismo término del cliente siempre se permite** (la forma prellenada nunca pide permiso).
- Un cliente **sin término de pago** en el perfil (o con `COD`, `CHEQUE`, `CASH`, `ACH`) se trata como contra entrega: darle crédito exige el permiso.
- **No es retroactivo:** solo se revisa cuando la forma de pago **cambia** (otra forma u otro término que la ya guardada, o el borrador cambió de cliente). Una orden o un borrador que ya tenía una forma más flexible y no se toca se edita y se solicita igual; volver a mandar la misma forma tampoco se revisa.
- Se aplica al **crear y editar el borrador** (web, app móvil y pedido guiado), y por lo tanto a lo que se **solicita** o **envía**, y a la **modificación de una orden ya solicitada** ([57](57-modificaciones-ordenes-venta.md), operación de términos): ahí la revisa quien registra la modificación, y la vista previa la muestra como bloqueo.
- **El motivo** se guarda en la orden (`paymentChangeNote`), sale en la ventana de la orden con el distintivo **«Pago más flexible»** (`paymentLoosened`) y queda en la bitácora de la orden como «Forma de pago más flexible que la del cliente autorizada por {usuario}: {motivo}». Si después se cambia a una forma que no afloja, el motivo se quita.
- La **exportación a QuickBooks** y el **vencimiento** de las facturas siguen saliendo del término del **perfil** del cliente, no de la orden.

**El asistente** (`GET /api/v1/sales-orders/catalog?clientPublicId=`) devuelve para el cliente: `clientPaymentTerm` (y su etiqueta), `allowedPaymentOptions` (las formas que se pueden escoger sin el permiso, de más estricta a más flexible, con la prellenada marcada `isPrefill`), `paymentOptions` (todas, con `isLooser` = más flexible que la del cliente) y `canLoosenPayment` (si quien pregunta tiene el permiso). Sin el permiso la pantalla muestra solo las permitidas; con él, todas, y pide el motivo al escoger una más flexible. En `POST`/`PATCH /sales-orders` el motivo va en `paymentChangeNote`; en la modificación, en `terms.paymentChangeNote`.

| Situación | Mensaje exacto | HTTP |
|---|---|---|
| Forma más flexible que la del cliente, sin el permiso | `Falta el permiso 'sales.payment.loosen'.` y en `errors.paymentMethod`: `La forma de pago Crédito (45 días) es más flexible que la del cliente (30 días): solo quien tiene el permiso 'sales.payment.loosen' puede escogerla, con un motivo.` (sin término en el perfil: «… que la del cliente (sin término de pago: se trata como contra entrega): …») | 403 |
| Con el permiso, sin motivo | `Indique el motivo de la forma de pago más flexible que la del cliente.` | 400 (`paymentChangeNote`) |
| Motivo de más de 300 caracteres | `El motivo de la forma de pago puede tener hasta 300 caracteres.` | 400 (`paymentChangeNote`) |

**En pantalla (web).** La regla se ve en el paso **Cliente** del pedido guiado, en la ventana de la orden (borrador, «Forma de pago» y «Término del crédito») y en el paso **Términos** de «Modificar la orden»:

- **Sin el permiso**, las listas solo traen las formas iguales o más estrictas que la del cliente (para un cliente a 30 días: cheque, efectivo, ACH y crédito a 15, 20 o 30 días), con la prellenada ya escogida y debajo la explicación «Solo aparecen las formas de pago iguales o más estrictas que la del cliente (30 días). Para escoger una más flexible hace falta el permiso «Cambiar la forma de pago de una orden a una más flexible» (supervisor de ventas o administrador).». Si el cliente admite una sola forma, el campo queda **de solo lectura** con la explicación «La forma de pago sigue la del cliente…». Una orden que ya tenía una forma más flexible la sigue mostrando (marcada «la que ya tiene la orden») y no pide motivo mientras no se cambie.
- **Con el permiso**, salen todas; las más flexibles llevan «· más flexible que la del cliente». Al escoger una aparece la marca **«Más flexible que la del cliente»** y el campo **«Motivo de la forma de pago más flexible (obligatorio)»** (hasta 300 caracteres, con su contador). Sin motivo, «Siguiente», «Guardar borrador» o el paso Términos no avanzan y dicen «Indique el motivo de la forma de pago más flexible que la del cliente.». Volver a una forma permitida **borra lo escrito** en el motivo.
- Si el servidor responde el 403 o el 400 de la tabla, el mensaje sale **tal cual** debajo del campo (la explicación del 403 bajo «Forma de pago», el 400 bajo «Motivo») y el pedido guiado vuelve al paso Cliente. En «Modificar la orden», la vista previa muestra el bloqueo y no deja guardar.
- La orden guardada lleva el distintivo rojo **«Pago más flexible»** junto a «Cambió la forma de pago», en la lista y en la ficha; en la ficha, el renglón **«Motivo de la forma de pago»** con el texto escrito (también como título del distintivo). Quién la autorizó queda en la bitácora de la orden.

![Pedido guiado, vendedor sin el permiso: cliente a 30 días, solo las formas iguales o más estrictas y la explicación](frontend/img/l260-web-vendedor.png)

![Pedido guiado, supervisor con el permiso: crédito a 45 días marcado «más flexible que la del cliente» y el motivo obligatorio](frontend/img/l260-web-supervisor-motivo.png)

![Sin motivo, el paso no avanza: el mensaje bajo el campo y abajo](frontend/img/l260-web-supervisor-sin-motivo.png)

![La ficha de la orden: «Pago más flexible» junto a «Cambió la forma de pago» y el motivo](frontend/img/l260-web-orden.png)

![La lista de órdenes de venta con el distintivo «Pago más flexible»](frontend/img/l260-web-lista.png)

![A 360 px: el motivo obligatorio debajo del término, sin desplazamiento horizontal](frontend/img/l260-web-movil-supervisor-motivo.png)

### 19.2 Sin el permiso, la forma de pago queda bloqueada a la del cliente (Lote 271)

**Qué cambió (pedido de Luis).** El permiso `sales.payment.loosen` ahora se llama **«Cambiar términos de pago»** (el código no cambia; lo siguen trayendo solo **Supervisor de ventas** y **Admin de compañía**). **Sin él**, la forma de pago y el término de la orden quedan **bloqueados a los del perfil del cliente** en todas las rutas: pedido guiado y ventana de la orden en la web, «Modificar la orden», la app del vendedor con y sin conexión, y el servidor. **Ya no se puede escoger una forma más estricta** que la del cliente (antes del lote sí). **Con el permiso** se escoge cualquiera, y toda forma **distinta** de la del cliente pide el motivo (hasta 300 caracteres).

| Término del cliente | Sin el permiso | Con el permiso |
|---|---|---|
| Cheque, efectivo o ACH | Solo esa forma (campo de solo lectura) | Cualquiera; distinta = motivo |
| Crédito a N días, «cobra el representante» o consignación | Solo ese término (campo de solo lectura) | Cualquiera; distinta = motivo |
| `COD` o sin término (contra entrega) | Contra entrega con cheque, efectivo o ACH (se escoge cómo paga) | Cualquiera; crédito o consignación = motivo |

- Igual que antes, **no es retroactivo**: una orden que ya tenía otra forma y no se toca se edita y se solicita igual.
- En pantalla, sin el permiso el campo «Forma de pago» es de **solo lectura** con la forma del cliente y la ayuda «La forma de pago es la del cliente (…). Solo quien tiene el permiso «Cambiar términos de pago» puede cambiarlo (supervisor de ventas o administrador).». En la app, «Es la forma de pago del cliente. Solo quien tiene el permiso «Cambiar términos de pago» puede cambiarla.».
![Vendedor sin el permiso, cliente a 30 días: la forma de pago bloqueada a la del cliente](frontend/img/l271-web-forma-pago-bloqueada.png)

- El distintivo de la orden pasa a decir **«Pago distinto»** y la bitácora «Forma de pago distinta de la del cliente autorizada por {usuario}: {motivo}».
- Un pedido sin conexión tomado con una descarga de antes del lote, con otra forma, llega con el motivo `payment_not_allowed` («Cambiar forma de pago»): se pone la del cliente o lo autoriza un supervisor.

| Situación | Mensaje exacto | HTTP |
|---|---|---|
| Forma distinta de la del cliente, sin el permiso | `Falta el permiso 'sales.payment.loosen'.` y en `errors.paymentMethod`: `La forma de pago Contra entrega: efectivo es distinta de la del cliente (30 días): solo quien tiene el permiso «Cambiar términos de pago» (sales.payment.loosen) puede cambiarla, con un motivo.` (sin término en el perfil: «… (sin término de pago: contra entrega): …») | 403 |
| Con el permiso, distinta y sin motivo | `Indique el motivo de la forma de pago distinta de la del cliente.` | 400 (`paymentChangeNote`) |

## 20. Cargo de envío (Lote 222)

<!-- kemi:staff -->

**Qué hace.** Suma a una orden **con entrega** un cargo de envío calculado por el sistema, con su porqué. El vendedor no lo teclea.

**Dónde se configura.**
- **Compañía**: Sistema → Ajustes → **Operación → Ventas**: **Cargo de envío** (vacío = sin cargo), **Envío gratis desde** (vacío o 0 = sin mínimo; se compara con el total del pedido **después del IVU**) y **El envío lleva IVU** (usa la tasa de la venta de producto, respeta la exención del cliente y solo cuenta con el módulo de impuestos encendido). API: `GET /api/v1/sales-orders/settings` (`sales.view` o `admin.tenant`) y `PATCH` (`admin.tenant`) con `{ "charge": 12, "freeFrom": 120, "taxable": true }`: sin cambio = no mandar el campo; cargo `0` = quitar el cargo; mínimo `0` = quitar el mínimo.
- **Cliente** (ficha → panel «Ventas»): **Envío de sus pedidos**: «La de la compañía» (por omisión), «No se le cobra envío» o «Regla propia» (cargo, y «Envío gratis desde» opcional). Ver [02 §1.8](02-clientes-y-contratos.md#18-cliente-prospecto-alta-mínima-y-aprobación-lote-222).

**Cómo se calcula** (el cliente gana a la compañía):

| Caso | Cargo | Porqué que se muestra |
|---|---|---|
| Recogido | $0 | Recogido: sin envío |
| «No se le cobra envío» | $0 | Sin cargo por acuerdo con el cliente |
| Regla propia (o la de la compañía) sin cargo configurado | $0 | (sin motivo) |
| Regla con cargo y el total después del IVU **llega al mínimo** | $0 | Gratis por monto |
| Regla propia con cargo | el del cliente | Cargo de envío del cliente |
| Regla de la compañía con cargo | el de la compañía | Cargo de envío |

El cliente sin regla propia usa siempre la de la compañía **al momento**: un cambio en Ajustes alcanza a todos los que no tienen la suya.

**Cuándo se recalcula.** Al guardar el borrador, al solicitar y al modificar una línea solicitada. **Una vez facturado no cambia.** Cambiar los ajustes de la compañía no toca las órdenes ya solicitadas; los borradores toman la regla nueva al guardarse o solicitarse.

**Cómo suma al total.** El `total` de la orden incluye el envío y su IVU; el `subtotal` y el `taxAmount` siguen siendo solo de productos (los análisis por producto no cambian). El IVU del envío se guarda aparte (`shippingTaxAmount`).

**En la factura.** El cargo de envío entra como una línea de servicio **«OV-##### — Cargo de envío»** (tipo de cargo `SHIPPING`) **una sola vez por orden**, en la primera corrida que factura algo de esa orden. Cancelar la corrida o anular la factura lo libera para la siguiente. No hay PDF de la orden ni de la factura: los datos están en el DTO para la pantalla.

| Campo | Regla | Mensaje exacto | HTTP |
|---|---|---|---|
| Cargo (compañía o cliente) | Mayor que cero, hasta 2 decimales | `El cargo de envío debe ser un monto mayor que cero con hasta 2 decimales.` | 400 (`charge` / `shippingCharge`) |
| Mínimo para envío gratis | Cero o más, hasta 2 decimales | `El mínimo para envío gratis debe ser un monto de cero o más con hasta 2 decimales.` | 400 (`freeFrom` / `shippingFreeFrom`) |
| Regla del cliente | COMPANY, FREE u OWN | `La regla de envío debe ser COMPANY (la de la compañía), FREE (no se le cobra) u OWN (regla propia).` | 400 (`shippingMode`) |
| Regla propia sin cargo | — | `La regla propia de envío necesita el cargo.` | 400 (`shippingCharge`) |
| Ajustes sin cuerpo | — | `El cuerpo de la solicitud es obligatorio.` | 400 |
| `PATCH …/settings` sin `admin.tenant` | — | `Falta el permiso 'admin.tenant'.` | 403 |

## 21. Cliente nuevo (prospecto) y la orden (Lote 222)

<!-- kemi:staff -->

Un cliente dado de alta desde un pedido nace **Prospecto** ([02 §1.8](02-clientes-y-contratos.md#18-cliente-prospecto-alta-mínima-y-aprobación-lote-222)). Con un cliente prospecto:
- Se **arma y se solicita** la orden como siempre: se valida el inventario y el crédito y **se reserva**.
- La orden queda marcada **«Cliente nuevo pendiente de aprobación»** (`awaitingClientApproval`) y **no se puede despachar**: `POST …/dispatch` responde 422 `La orden es de un cliente nuevo pendiente de aprobación: no se puede despachar hasta que lo aprueben.`
- Al **aprobar** al cliente, la marca se quita y ya se despacha. Al **rechazarlo** (el cliente pasa a Suspendido) sus órdenes abiertas (borrador o solicitadas) **se cancelan** y lo reservado se libera.
- Un cliente **Suspendido** no puede solicitar órdenes (antes sí se podía): `El cliente está suspendido: no se le puede solicitar una orden.`
- El aparato de almacén recibe `isUrgent` y `awaitingClientApproval` al sincronizar; si intenta despachar una orden de un cliente nuevo pendiente de aprobación, el servidor la rechaza con el mensaje de arriba.

## 22. Avisos, Pulso y análisis del pedido de vendedores (Lotes 222, 224 y 225)

<!-- kemi:staff -->

**Avisos y «Necesita tu atención».**

| Evento / fila | Cuándo | Quién lo ve |
|---|---|---|
| Aviso **«Cliente nuevo pendiente de aprobación»** (`SALES_CLIENT_PENDING_APPROVAL`, no se puede silenciar) | Al dar de alta un cliente desde un pedido | Quien arme la regla en Sistema → Reglas de aviso |
| Aviso **«Pedido urgente»** (`SALES_ORDER_URGENT`, opcional) | Al solicitar una orden urgente | Ídem |
| Aviso **«Facturas por pasar a QuickBooks»** (`SALES_QUICKBOOKS_PENDING`, opcional) | Diario a las 07:00, solo si hay algo ([49](49-quickbooks.md)) | Ídem |
| Fila «Cliente nuevo por aprobar: {nombre}» | Mientras el cliente siga prospecto | `sales.approve_client` |
| Fila «Pedido urgente {número}» | Orden urgente abierta y sin esperar aprobación | `warehouse.pick` |
| Fila «Facturas por pasar a QuickBooks: N» | Hay facturas sin marcar | `sales.quickbooks.view` |

Como todos los avisos de ventas, **la campana y el correo necesitan una regla** (Sistema → Reglas de aviso, `notifications.manage`): no se siembra ninguna. Las filas de «Necesita tu atención» salen solas por permiso.

**Pulso del día → panel «Ventas»** (`pulse.sales` + `sales.view`, módulo `SALES_ORDERS`; `GET /sales-orders/pulse`): **Pedidos de hoy**, **Urgentes abiertos**, **Clientes por aprobar**, **Pedidos de clientes nuevos pendientes de aprobación**, **Facturas por pasar a QuickBooks** (solo con `sales.quickbooks.view`) y **Consignación sin pagar** (solo con `billing.view` o `billing.consignment.pay` y Facturación encendida). Cada cifra abre su lista.

**Análisis.** La fuente **Órdenes de venta** (`SALES_ORDER`) suma el campo **En consignación** (`IsConsignment`). Hay una fuente nueva, **«Ventas (lo vendido)»** (`SALES_REVENUE`, `sales.view`, módulo `SALES_ORDERS`), que usan los indicadores y gráficos de ventas de fábrica **«Ventas (30 días)»** y **«Ventas por día»**: cuenta las órdenes confirmadas (solicitadas, despachadas en parte o despachadas) que **no** son de consignación el día en que se crearon, y los **pagos de consignación** el día en que se pagaron. Las vistas de órdenes (lista, «por cliente», backorders) son operativas y siguen igual; «Pedidos de hoy» cuenta pedidos, no ventas.

## 23. Para soporte del pedido de vendedores

<!-- kemi:staff -->

- Columnas de `SalesOrder`, `Client` y `Tenant`, tabla `ClientDocument`, catálogos `SalesPaymentMethod`, `ClientDocumentType` y `ShippingReason`, tipo de cargo `SHIPPING` y los permisos del Lote 222: sección «2026-11-07 — Lote 222» de `Diseño/logistica-db-update.sql` (propagación a roles clonados con la marca `L222_SALES_PROSPECT`).
- Una orden con el cargo de envío ya facturado (`ShippingInvoiced`) no vuelve a cobrarlo. Si hace falta liberarlo, se anula la factura o se cancela la corrida.
- «¿Por qué la orden de un cliente nuevo no se despacha?»: mire `awaitingClientApproval` y el estatus del cliente.
- «¿Por qué no sale la forma de pago prellenada?»: el cliente no tiene término de pago, o es `COD` u otro que no se traduce (sección 19).

## 24. Entrega por la compañía enlazada (Lote 227)

<!-- kemi:staff -->

Si la compañía tiene un **enlace activo** con otra que da el transporte ([50](50-companias-enlazadas.md)) y el módulo **Compañías enlazadas (`INTERCOMPANY`)** encendido, la **entrega** de un despacho (sección 11, en la web o en el aparato) **no crea la orden de transporte aquí**: se crea en la compañía enlazada, a nombre del cliente que representa a esta compañía. Sin enlace, o con el enlace solo propuesto, o con el módulo apagado, todo sigue como en la sección 11.

- **Quién y cómo:** igual que la entrega de la sección 11 (`warehouse.pick`; `POST /api/v1/sales-orders/{publicId}/delivery`, o el despacho con entrega en una sola llamada). La entrega **necesita consignatario** (el de la orden de venta o uno nuevo) y al menos una línea de paquete.
- **Qué pasa:** en la misma transacción la recolección (`EMP-#####`) pasa a **empacada (`PACKED`) sin orden de transporte aquí** y queda el registro de la entrega, «Por enviar». Al terminar se manda a la otra compañía; si no se puede en ese momento, la manda el trabajo `INTERCOMPANY_SYNC` en 2 minutos o menos. Una orden de venta **urgente** nace allá con prioridad alta y avisa al transporte de allá.
- **Qué se ve en la orden:** en la lista de **despachos** (`dispatches`), cada despacho trae `linkedDelivery`: el estado de la entrega (**Por enviar**, **Enviada** o **No se pudo crear**, con el mensaje de allá), la compañía, el **número y el estatus** de la orden de allá, **quién recibió y cuándo**, y **Ver comprobante** (firma y fotos, que se leen en vivo de la otra compañía). En esos despachos `transportOrderPublicId` va vacío: aquí no hay orden de transporte.
- **Si la otra compañía rechaza la orden** (cliente suspendido, sin tarifa vigente, tipo de servicio…), la entrega queda **No se pudo crear** con el mensaje de allá y un aviso. Se corrige **allá** y se pulsa **Reintentar** en Integraciones / API → Compañías enlazadas (`intercompany.manage` o `warehouse.pick`).
- **Facturación «al entregar»** ([19](19-facturacion.md)): el despacho cuenta como entregado cuando la entrega de allá está **Entregada** o trae comprobante. Antes de eso no se factura.
- **Deshacer el despacho** (sección 11): ya no se puede desde aquí; la entrega es de la otra compañía y se cancela allá. El servidor responde 422 con el mensaje de las recolecciones empacadas cuyo envío ya avanzó (por lectura del código; no se probó).
- Los mensajes de esta sección están en el capítulo [50, sección 5](50-companias-enlazadas.md#5-validaciones-y-mensajes) y en la [FAQ](faq.md#lote-227--compañías-enlazadas).

## 25. Filtros de la lista de órdenes (2026-11-09)

<!-- kemi:staff -->

Pedido de Luis: la pestaña **Órdenes** de Operación → Órdenes de venta filtra por más cosas y de a varios valores. **Quién:** quien ve la lista (`sales.view`, módulo `SALES_ORDERS`). Los filtros van, en este orden:

1. **Buscador libre** (como antes): número de la orden, código o nombre del cliente, SKU o nombre de un producto.
2. **Fechas**: el selector **Fecha** dice cuál se filtra —**Solicitada** (por omisión: el día en que se armó la orden) o **Requerida** (la que pidió el cliente)— y al lado el rango con **sugerencias** (Hoy, Ayer, Últimos 7 días, Esta semana, Este mes…; con «Requerida» también Mañana, Próximos 7 días, Próxima semana) o **Personalizado** (salen **Desde** y **Hasta**). Con «Requerida» y un rango, una orden **sin fecha requerida no aparece**.
3. **Cliente**: uno o varios, con buscador (busca en el servidor por código o nombre; entran también los clientes dados de baja, porque sus órdenes siguen ahí). Para ver la lista de clientes hace falta `clients.read`; sin él el desplegable sale vacío.
4. **Producto**: uno o varios, con buscador por SKU o nombre (las órdenes que tienen **alguna línea** de esos productos).
5. **Estatus**: uno o varios (Borrador, Solicitada, Despachada parcial, Despachada, Cancelada), con buscador.
6. **Solo los asignados a mí** (como antes).

Dentro de un mismo filtro basta con **cualquiera** de los valores elegidos; entre filtros distintos se exigen **todos** (p. ej. clientes A o B **y** producto X **y** estatus Solicitada). **Limpiar** quita todos los filtros. Cambiar un filtro vuelve a la página 1; los filtros se conservan al pasar a Backorders y volver (no al salir de la pantalla). **Exportar** y **ordenar por una columna** usan **todas** las órdenes que cumplen los filtros, no solo la página en pantalla; la línea «Filtros: …» del PDF y del Excel dice lo elegido (p. ej. `Requerida del 01/11/2026 al 30/11/2026 · Cliente FARM (Farmacia Central) · Estatus Solicitada`).

**En el API** (`GET /api/v1/sales-orders`, retrocompatible: un solo valor funciona como antes):

| Parámetro | Qué hace |
|---|---|
| `status` (repetible) | `status=REQUESTED&status=PARTIAL`: cualquiera de esos estatus. |
| `clientPublicId` (repetible) | órdenes de cualquiera de esos clientes. |
| `productPublicId` (repetible, nuevo) | órdenes con alguna línea de cualquiera de esos productos. |
| `from` / `to` | rango de fechas (ambos inclusive). |
| `dateField` (nuevo) | `REQUESTED` (por omisión) o `REQUIRED`: qué fecha filtran `from`/`to`. |

| Situación | Mensaje exacto | HTTP |
|---|---|---|
| `dateField` con otro valor | `La fecha a filtrar debe ser REQUESTED (solicitada) o REQUIRED (requerida).` | 400 (`dateField`) |

## 26. Almacén de la orden y disponible al escoger productos (Lote 235)
<!-- kemi:staff -->

Decisión de Luis (2026-11-10). Aplica a la ventana **Nueva orden**, al **pedido guiado** ([48](48-pedido-guiado.md)) y a la app de vendedores.

- **La orden conserva su almacén**: uno por orden. No hay almacén por línea.
- **Almacén por omisión = el principal.** Con **un solo almacén activo** el campo no se muestra (se usa ese). Con **más de uno**, el campo **Almacén** viene **ya escogido con el almacén principal** (el marcado en Almacén → Almacenes; si ninguno está marcado, el activo más antiguo: [06 §1.7](06-inventario-y-almacen.md#17-almacén-principal-lote-235)) y se puede cambiar. Quien llama al API sin `warehousePublicId` obtiene también el principal.
- **«Disponible: N»** en cada línea de «Nueva orden» (debajo del producto) y en cada renglón del pedido guiado: lo **disponible para vender en el almacén de la orden** ([§6](#6-solicitar-la-orden-validar-y-reservar-lote-58): en mano − reservado, posiciones activas, sin cuarentena, cruce de muelle ni renta). **Kit de oferta** = kits completos que se arman con sus piezas en ese almacén (con las piezas del catálogo; si en la orden se cambian piezas, la cuenta final la hace Solicitar). **Kit armado** = su existencia. Al cambiar el almacén de la orden cambia el disponible.
- **Disponible de un kit, desglosado por pieza (Lote 236).** La línea de un **kit de oferta** dice **«Se pueden armar: N»** y debajo cada pieza con **× cuántas lleva cada kit** y **«N disp.»** en el almacén de la orden; la que **limita** lleva el distintivo **«Limita»**. Con más de 3 piezas: «Ver piezas (N) · limita {SKU}». Si una pieza se **sustituyó** en la orden (en pantalla o ya guardada), el desglose, el disponible del kit, el backorder y la nota de otros almacenes se cuentan con la **pieza real** (esto reemplaza lo dicho arriba sobre las piezas del catálogo; Solicitar sigue haciendo la cuenta definitiva). Un **kit armado** no se desglosa: «Disponible: N». Detalle y ejemplo en [48 §paso 2](48-pedido-guiado.md). **API**: `GET /api/v1/sales-orders/stock` trae además `kits[]` (`kitPublicId`, `components[]` con `productPublicId`, `sku`, `name`, `qtyPerKit`): solo los kits que se arman al pedir, aunque no tengan existencia; el disponible de cada pieza sale de `products[]`.
- **Pedir más de lo disponible se permite.** La línea queda **marcada en rojo**: distintivo **«Backorder: N»** y «Solo hay X disponibles en {almacén}; N quedan en backorder.» (con 1: «Solo hay 1 disponible en {almacén}; 1 queda en backorder.»; sin nada: «No hay disponible en {almacén}; N quedan en backorder.»). **No bloquea**: la orden se guarda con esa cantidad. Al **solicitar** sigue lo de siempre ([§6](#6-solicitar-la-orden-validar-y-reservar-lote-58)): el diálogo de faltante con «reservar lo disponible y dejar el resto en backorder». El pedido guiado, si la línea ya estaba marcada, manda `allowBackorder` directamente y no vuelve a preguntar.
- **Nota de otros almacenes**: «Hay disponible en {almacén}: N» o «Hay disponible en: {almacén A} N · {almacén B} M», solo si otro almacén activo tiene. No se edita: para vender de ahí se cambia el almacén de la orden.

**API** — `GET /api/v1/sales-orders/stock` (módulo `SALES_ORDERS`, permiso `sales.view`). Una sola consulta para todo el catálogo: `warehouses[]` (almacenes activos por código: `publicId`, `code`, `name`, `isMain`) y `products[]` (`productPublicId`, `stock[]` con `warehousePublicId` y `available`). Solo viajan los productos propios y activos con disponible mayor que cero en algún almacén activo: **lo que no viene es 0**. Es una foto sin bloqueo (la pantalla la refresca cada 30 segundos y al guardar una orden); la verdad la dice Solicitar.

| Situación | Qué se ve | HTTP |
|---|---|---|
| Cantidad mayor que lo disponible en el almacén de la orden | Aviso en pantalla, no error: «Solo hay X disponibles en {almacén}; N quedan en backorder.» | — |
| Solicitar sin aceptar el backorder | `No alcanza el inventario de {SKU}: pedido {n}, disponible {n}, faltante {n}.` | 409 |
| Sin `sales.view` o sin el módulo | El disponible no se muestra y el campo Almacén es el de siempre | 403 |

## 27. Modo de captura: asistente o formulario (Lote 238)

<!-- kemi:staff -->

**Qué es.** Crear una orden de venta tiene **dos modos** de una misma captura: **Asistente** ([capítulo 48](48-pedido-guiado.md): cuatro pasos, pantalla completa, para tableta y celular) y **Formulario** (la ventana «Nueva orden» de este capítulo, para escritorio). Antes eran dos botones («Nuevo pedido» y «Nueva orden») que hacían lo mismo.

**Dónde.** Contabilidad → **Órdenes de venta**, arriba a la derecha: **«Nueva orden»** (abre el último modo de la persona) y un botón pequeño con el **otro modo** («Con asistente» / «Con formulario»), que cambia de modo y abre la captura. Permiso: **`sales.create`**.

![Órdenes de venta: el botón «Nueva orden» y el botón del otro modo](frontend/img/l238-ordenes-botones.png)

![La ventana «Nueva orden» con «Cambiar al asistente» arriba](frontend/img/l238-formulario-cambiar.png)

**Cómo se recuerda.** El modo es **por persona y compañía** y se guarda **en el servidor** (`GET/PUT /api/v1/me/preferences/sales.entryMode`, valores `wizard` o `full`): lo mismo en la oficina que en la tableta. Mientras llega la respuesta se usa la copia de ese navegador y, si no hay ninguna, el modo por omisión: **asistente** en pantallas de hasta 900 px, **formulario** en escritorio.

**Borrador.** Una orden en borrador se retoma en el modo de la persona: tocar su fila abre el asistente (en el paso donde iba) o la ventana. Mientras sea borrador se puede **cambiar de modo** desde dentro: **«Cambiar al asistente»** (arriba, en la ventana) y **«Cambiar al formulario completo»** (arriba, en el asistente). Cambiar **guarda antes** lo escrito si está completo; si está a medias, cambia igual y se retoma lo último guardado. Después de solicitada, la orden solo se ve en la ventana de detalle.

**No cambia** ningún dato de la orden: el modo es solo una preferencia de pantalla. La orden no guarda con qué modo se empezó.

| Método y ruta | Permiso | Qué hace |
|---|---|---|
| `GET /api/v1/me/preferences/{key}` | sesión | Preferencia propia de la persona en la compañía activa: `{ "key", "value" }` (`value` es null si nunca la guardó). `key`: `sales.entryMode` o `warehouse.last`. 404 si la clave no existe. |
| `PUT /api/v1/me/preferences/{key}` | sesión | Guarda `{ "value" }`. 400 «El valor de la preferencia no es válido.» (`sales.entryMode`: `wizard` o `full`; `warehouse.last`: el publicId de un almacén). |

## 28. Borrar un borrador sin productos (Lote 239)

<!-- kemi:staff -->

**Qué es.** Una orden en **borrador** que **no tiene ningún producto** fue un error (una orden que se empezó y no se terminó), no una venta que se canceló. Por eso **se borra**: desaparece, con su historial de estatus, y no queda en la lista como «Cancelada». Una orden con productos, o ya solicitada, **no se borra: se cancela** como siempre.

**Dónde.** En la ventana de la orden (formulario) y en el pedido guiado (asistente), el botón rojo **«Borrar orden»** aparece solo si el borrador está guardado y no tiene productos. Si ya tiene productos, en su lugar aparece **«Cancelar orden»**. Pide confirmación («No se puede deshacer»).

**Quién.** Quien puede crear órdenes (**`sales.create`**), con el módulo **SALES_ORDERS**. Endpoint: **`DELETE /api/v1/sales-orders/{publicId}`** (204 al borrar).

**Qué bloquea.** Si la orden tiene productos o ya no está en borrador, el API responde **409** con el mensaje exacto: «Solo se puede borrar una orden en borrador que todavía no tiene productos; si ya tiene productos o ya fue solicitada, cancélela.» Una orden que no existe responde 404 «Orden de venta no encontrada.».

**Para soporte.** El borrado es definitivo; el número OV-##### que tenía no se reutiliza. La bitácora de auditoría conserva quién la borró.

## 29. Correo con la orden al solicitarla (Lote 243)

<!-- kemi:staff -->

**Qué hace.** Cuando se solicita una orden, la compañía puede mandar por correo la orden completa (como la del formulario anterior): datos generales, líneas con las piezas de los kits, subtotal, envío, IVU por componente, total, quién autorizó y la firma adjunta. Hay una versión para el **vendedor** (con botón para abrir la orden) y una **copia al cliente** (sin enlace ni marcas internas).

**Quién puede.** Armar la regla: **`notifications.manage`** (Sistema → Reglas de aviso). Ver el correo de una orden sin enviarlo: **`sales.view`**, con el módulo **SALES_ORDERS** encendido. No hay permisos nuevos.

**Cómo se enciende.** No hay interruptor en Ajustes. En Sistema → Ajustes → **Operación → Ventas** una línea de ayuda lo recuerda y lleva a Reglas de aviso (**«Abrir Reglas de aviso»**; solo la ve quien tiene `notifications.manage`). El correo se enciende en la regla del evento «Orden de venta solicitada»; la regla nace apagada y sin sembrar. Pasos y validaciones: [14 §3.1 bis](14-avisos.md#31-bis-el-correo-con-la-orden-de-venta-completa-lote-243-2026-11-25).

**Ver el correo de una orden sin enviarlo.** `GET /api/v1/sales-orders/{publicId}/email-preview?audience=STAFF|CUSTOMER&lang=es|en` devuelve asunto, HTML y adjuntos con la plantilla de la regla activa (o la de omisión). `audience` por omisión `STAFF`; `lang` por omisión el de la compañía. Mensajes: `Orden de venta no encontrada.` (404), `Destinatario de la vista previa desconocido: 'X'. Use STAFF o CUSTOMER.` y `Idioma no válido: 'X'. Use es o en.` (400).

**Qué se puede esperar.**
- Sale **una sola vez por orden**, aunque se vuelva a solicitar.
- Se arma al enviar: si la orden cambió desde que se solicitó, el correo del vendedor lo avisa.
- Si la orden se canceló (o sigue en borrador) antes de enviarse, no sale y el Registro lo dice.
- «Vendedor de la orden» = quien la solicitó y el usuario del representante del cliente (activos y de la compañía). «Cliente de la orden» = el contacto principal y las personas marcadas «Recibe avisos por correo» ([02 §1.5](02-clientes-y-contratos.md#15-personas-de-contacto)).
- La orden de venta **no cambia** por este correo: un aviso fallido nunca deshace la solicitud.

## 30. Confirmar el envío del pedido: siempre, con la ventana de la sesión o desde la red preferida (Lote 261)

<!-- kemi:staff -->

**Desde el Lote 278 (2026-12-30) esta sección vale para la app del teléfono.** En la **web** ya no se pide contraseña para solicitar ni para enviar un pedido, ni en el formulario ni en el pedido guiado (decisión de Luis: en la web el cliente no está delante para firmar, y quien use la web desde el teléfono para no confirmar pierde la firma del cliente). Los modos de abajo deciden qué pide la **app del vendedor**. Lo que cambió en la web está en «En pantalla (web)», más abajo, y en la [sección 36](#36-órdenes-de-otro-vendedor-el-permiso-y-la-firma-con-contraseña-lote-278-2026-12-30).

**Qué es.** Desde el Lote 223, **«Enviar pedido»** del pedido guiado ([48 §4](48-pedido-guiado.md#4-cómo-se-usa-api)) confirma quién envía: en la web con la **contraseña** y, si la persona tiene MFA, el **código**; en la app con **huella o rostro** (vale solo si la sesión tiene una verificación reciente). Hasta ahora eso se pedía **en cada pedido**. Ahora la compañía escoge cómo se confirma, con el ajuste **«Confirmación del envío del pedido»** de su política de seguridad (Sistema → Seguridad y auditoría → Sesiones y MFA, [F10 §2.2](frontend/f10-seguridad-y-auditoria.md#22-política-de-mfa-de-la-compañía)). Lo cambia quien tiene **`admin.tenant`**; nadie ve cambios si no se configura (el valor por omisión es el de siempre).

| Modo (`salesSubmitReauthMode`) | Qué se pide al enviar | Para quién conviene |
|---|---|---|
| **`ALWAYS`** (por omisión) | Contraseña y código MFA en **cada** envío (la huella en el teléfono, como siempre) | Igual que hasta ahora; la opción más segura |
| **`WINDOW`** | El **primer** envío pide contraseña y código MFA y deja la sesión verificada; los envíos **siguientes**, mientras no pase la **ventana de reautenticación** de la compañía (15, 30 o 60 minutos, la misma de las acciones sensibles), **no piden nada** (`authMethod = SESSION`). Pasada la ventana se vuelve a pedir la contraseña | Vendedores que envían muchos pedidos seguidos |
| **`TRUSTED_NETWORK`** | Si la conexión de **ese** envío viene de una IP de la **red preferida** de la compañía ([F10 §2.3](frontend/f10-seguridad-y-auditoria.md#23-ips-preferidas-red-de-confianza)), solo la **contraseña** (sin el código MFA). Fuera de esa red, o con la función de red preferida apagada en el servidor, como `ALWAYS` | La oficina o el almacén con IP fija |

**El método `SESSION` (modo `WINDOW`).** El envío se manda con `{ "authMethod": "SESSION" }`, sin contraseña ni código. El servidor lo acepta **solo** si la compañía usa `WINDOW` y la sesión tiene una verificación reciente (contraseña y MFA al entrar, al reautenticarse o en el envío anterior con contraseña) **dentro de la ventana**. Si la verificación ya venció, responde **403 `aal2_required`** (como la huella) y la pantalla pide la contraseña: ese envío con contraseña renueva la ventana. `SESSION` **no alarga** la ventana: cuenta desde la última verificación real. Con otro modo, `SESSION` responde **400**.

**La red preferida (modo `TRUSTED_NETWORK`).** Se usa **la misma regla que al iniciar sesión**: la función debe estar encendida en el servidor (`Auth:TrustedNetworks:Enabled`), la IP de la petición debe estar en una entrada activa y vigente de la compañía, y la persona debe tener su MFA inscrito. **Nunca** se salta el código a: administradores de plataforma, personas con la marca individual «siempre MFA» en su membresía y, en la app móvil, a quien alguna de sus compañías le exige el MFA. **La contraseña se pide siempre** (con el bloqueo por intentos de siempre), y ese envío **no** deja la sesión verificada: la huella y las acciones sensibles siguen pidiendo una verificación completa. Si se guarda `TRUSTED_NETWORK` con la función apagada en el servidor, el ajuste queda guardado pero se comporta como `ALWAYS`, y la pantalla lo avisa (`trustedNetworkEnabled = false`).

**Qué pedir sin adivinar: `GET /api/v1/sales-orders/submit-auth`** (permiso **`sales.create`**, módulo **SALES_ORDERS**). Se calcula para **esta** petición (su IP y su sesión) y no cambia nada:

| Campo | Qué dice |
|---|---|
| `mode` | El modo de la compañía: `ALWAYS`, `WINDOW` o `TRUSTED_NETWORK` |
| `windowMinutes` | La ventana de reautenticación de la compañía (15, 30 o 60) |
| `sessionVerified` / `sessionVerifiedUntilUtc` | Si la sesión tiene una verificación reciente y hasta cuándo vale (null sin verificación) |
| `requiresPassword` | Hay que escribir la contraseña (false solo con `WINDOW` y la sesión verificada) |
| `requiresMfaCode` | Además el código MFA (la persona lo tiene y este envío lo exigiría) |
| `trustedNetworkSkipsMfa` | `TRUSTED_NETWORK` desde la red preferida: la contraseña sola basta |
| `biometricAllowed` | El servidor acepta la huella (`BIOMETRIC`) ahora (hay verificación reciente) |
| `sessionAllowed` | Se puede enviar con `SESSION` ahora |
| `trustedNetworkEnabled` | La red preferida está encendida en el servidor |
| `companyRequiresMfa` | (Lote 271) La compañía o la membresía de la persona exigen MFA; con `false` nunca se pide el código |

**Cómo queda registrado.** La orden guarda cómo se confirmó en `terms.submittedWithAuth`: `PASSWORD`, `BIOMETRIC` o **`SESSION`** (en el correo de la orden: «Enviada con la verificación reciente de la sesión»). La bitácora de seguridad (Seguridad y auditoría → Actividad, tipo REAUTH) anota cada envío con `stage = sales_submit`, el método, el modo, la orden y la sesión; cuando la red preferida saltó el código, además `mfaSkipped = "trusted_network"` con el nombre y el rango de la entrada (la IP de la conexión va en su columna de siempre).

| Situación | Mensaje exacto | HTTP |
|---|---|---|
| Guardar un modo que no existe (`PUT /api/v1/tenant/settings`) | `El modo de confirmación del envío debe ser ALWAYS, WINDOW o TRUSTED_NETWORK.` | 400 (`salesSubmitReauthMode`) |
| Enviar con `SESSION` y la compañía no usa `WINDOW` | `La compañía no permite confirmar el envío con la verificación de la sesión.` | 400 (`authMethod`) |
| Enviar con `SESSION` o `BIOMETRIC` sin verificación reciente | `Esta acción requiere reautenticación reciente (AAL2).` | 403 (`aal2_required`) |
| Contraseña incorrecta (también desde la red preferida) | `Contraseña incorrecta.` | 400 (`password`) |
| Código MFA incorrecto o faltante (cuando se pide) | `Código MFA inválido.` | 400 (`mfaCode`) |
| Método desconocido (p. ej. `PIN`) | `La reautenticación debe ser BIOMETRIC o PASSWORD.` | 400 (`authMethod`) |

**En pantalla (web), desde el Lote 278.** La web **no pide contraseña** al enviar:
- **Pedido guiado**: «Enviar pedido» manda el pedido con `{ "authMethod": "WEB" }`, sin abrir ninguna ventana. Bajo el resumen dice: «Enviar pedido» valida el inventario y el crédito y reserva. Ya no existen la ventana «Confirme con su contraseña» ni el aviso «Verificado hasta las HH:MM».
- **Formulario** («Solicitar…»): como siempre, sin contraseña (`POST /sales-orders/{id}/request`).
- **`WEB` no confirma nada**: es el mismo camino que «Solicitar». La orden queda **sin** `submittedWithAuth` y la ficha **no pinta** el renglón «Confirmación del envío». El servidor no sabe desde dónde le hablan: cualquiera con `sales.create` puede mandar `WEB`, igual que puede llamar a `/request`.
- **La firma dibujada del cliente no cambia**: si el cliente la exige, hace falta por los dos caminos (sección 36.5).
- La ficha de la orden sigue mostrando **«Confirmación del envío»** en las órdenes enviadas desde la app: «Confirmado con contraseña», «Confirmado con huella» o «Confirmado con la verificación de la sesión». Una orden que subió sola con la firma del teléfono (`DEVICE_KEY`, [75 §14](75-ventas-sin-conexion.md#14-la-llave-del-teléfono-pedidos-sin-conexión-que-suben-y-se-solicitan-solos-lote-278-2026-12-30)) dice **«Enviada con la firma del teléfono»**, y el historial lleva el comentario «Solicitada con la firma del teléfono {nombre del teléfono}.».

![Paso 4 del pedido guiado: «Enviar pedido» valida el inventario y el crédito y reserva, sin pedir contraseña](frontend/img/l278-web-enviar.png)

**Para soporte.**
- «Me pide la contraseña y el MFA en cada pedido»: la compañía está en `ALWAYS` (lo de siempre). El administrador puede escoger `WINDOW` o `TRUSTED_NETWORK` en la política de seguridad.
- «Estoy en la oficina y me sigue pidiendo el código»: revise que el modo sea `TRUSTED_NETWORK`, que la función esté encendida en el servidor (el panel de IPs preferidas lo dice), que su IP esté en la lista (el panel muestra «Su IP actual») y que la persona no tenga «siempre MFA».
- «La web ya no me pide la contraseña al enviar»: es lo decidido en el Lote 278. La política de la compañía se aplica en la app del teléfono.
- En una computadora compartida, cualquiera frente a una sesión abierta puede enviar pedidos a nombre de esa persona. Cierre la sesión al dejar la computadora.

### 30.1 Con el MFA apagado en la compañía: solo la contraseña (Lote 271)

**Qué cambió (pedido de Luis).** El código MFA del envío se pide **solo si la compañía exige MFA** (Sistema → Seguridad y auditoría → Sesiones y MFA, «Exigir MFA a todos») **o si la membresía de la persona tiene «siempre MFA»** (Usuarios). Con las dos apagadas, «Enviar pedido» con contraseña pide **solo la contraseña**, aunque la persona tenga su MFA inscrito, y el servidor **no verifica ningún código**. Con el MFA exigido, todo queda igual que en la sección 30. Lo deciden igual el servidor (`GET /sales-orders/submit-auth` y el envío `PASSWORD`), la web y la app del personal.

| Compañía exige MFA | Membresía «siempre MFA» | Persona con MFA inscrito | Qué pide el envío con contraseña |
|---|---|---|---|
| Sí | — | Sí | Contraseña y código (como siempre) |
| No | Sí | Sí | Contraseña y código |
| No | No | Sí | **Solo la contraseña** (no renueva la verificación de la sesión) |
| No | No | No | Solo la contraseña (como siempre; renueva la verificación de la sesión) |

- La contraseña equivocada sigue contando para el bloqueo de la cuenta (`Contraseña incorrecta.`, 400 en `password`).
- El envío con solo la contraseña **no** deja la sesión verificada (no hubo código): la huella, `SESSION` del modo `WINDOW` y las acciones sensibles siguen pidiendo una verificación completa. En `WINDOW`, una persona con MFA inscrito en una compañía sin MFA escribe su contraseña en cada pedido.
- La bitácora de seguridad lo anota con `mfaSkipped = "company_policy"`.

- Desde el Lote 278 esta regla se ve en la **app del teléfono**, en la firma para editar la orden de otro vendedor (sección 36) y al registrar el teléfono: la web ya no pide contraseña al enviar.

- **El navegador y el teléfono no guardan esta contraseña** (tampoco la de la firma de edición): el campo de la confirmación no se autocompleta ni ofrece guardarse (en la web `autoComplete="new-password"` y un nombre neutro; en la app, sin autocompletado del sistema).

## 31. Pedidos tomados sin conexión en la app del vendedor (Lotes 266 a 268)

Con `sales.create` y `sales.offline`, el vendedor toma el pedido en el teléfono sin señal y la app lo envía después (capítulo [75](75-ventas-sin-conexion.md)). Lo que se ve en **Órdenes de venta**:

- Al volver la señal, el pedido llega como **borrador** (modo CHECK: sin reservar ni correo), con la persona que lo tomó como quien lo creó; la oficina ya lo puede ver.
- Cuando el vendedor confirma con «Sincronizar» (una confirmación para todos sus pedidos listos), la orden se **solicita** como cualquier otra: reserva, el correo de la orden sale una sola vez y la ficha dice cómo se confirmó (sección 30).
- **Con el teléfono registrado (Lote 278)**, el pedido que el vendedor firmó en el teléfono con su huella o su PIN **se solicita solo** en cuanto sube, sin «Sincronizar». El historial de la orden dice «Solicitada con la firma del teléfono {nombre del teléfono}.» ([75 §14](75-ventas-sin-conexion.md#14-la-llave-del-teléfono-pedidos-sin-conexión-que-suben-y-se-solicitan-solos-lote-278-2026-12-30)).
- **Si la oficina cambia ese borrador**, el teléfono **no lo pisa**: el vendedor ve «La oficina cambió la orden» y escoge usar la versión de la oficina o descartar su pedido (D12). Si la oficina lo **cancela**, el vendedor solo puede descartarlo.
- Si el vendedor **descarta** un pedido que ya subió como borrador, el borrador queda **cancelado** con el comentario «Descartado por el vendedor desde la app» (D15); uno ya solicitado no se cancela desde la app.
- Repetir el envío (señal que se corta) **nunca duplica** la orden: la clave del pedido (`ClientOrderKey`) es única por compañía.

## 32. Cada vendedor ve solo sus ventas (2026-12-15)

<!-- kemi:staff -->

**Qué hace (pedido de Luis, pendiente del 2026-12-11).** Quien tiene el rol de **vendedor** (`Sales`) ve en Órdenes de venta **solo sus órdenes**; la oficina, el supervisor, el almacén y el administrador siguen viendo las de todos. Lo decide el permiso nuevo **`sales.viewall` — «Ver las ventas de todos los vendedores»** (categoría Facturación, junto a `sales.view`; con él se entra a Ventas aunque no se tenga `sales.view` suelto). El servidor es quien acota: no basta con esconder algo en la pantalla.

**De quién es una orden.** Una orden es de una persona si **es el vendedor de la orden** (el campo «Vendedor»: en el borrador, el que se escogió; en una solicitada, el que quedó guardado al solicitarla) **o si ella la capturó** (la creó en la web, en la app o sin conexión) **o la solicitó**. Si la capturó una persona y el vendedor es otra, **la ven las dos**. Un borrador sin vendedor escogido es solo de quien lo capturó hasta que se solicita; una orden «Sin vendedor» que capturó la oficina no es de ningún vendedor.

**Quién lo tiene.** Las plantillas **Oficina de ventas** (`SalesOffice`), **Supervisor de ventas** (`SalesSupervisor`), **Operador de almacén** (`WarehouseOperator`) y **Admin de compañía** (`TenantAdmin`) lo traen; la plantilla **Ventas** (`Sales`) no. En las compañías que ya existían, la actualización de la base se lo dio **una sola vez** a todo rol activo que ya tenía `sales.view` (o que se llama como esas plantillas), **menos los roles llamados `Sales`**: así nadie más dejó de ver órdenes que ya veía. Un rol propio de vendedores con otro nombre lo recibió también: si debe ver solo lo suyo, el administrador le quita `sales.viewall` en Sistema → Roles. Un permiso dado directo a la persona (no por rol) no se tocó.

**Qué se acota sin el permiso:**

| Dónde | Qué ve el vendedor |
|---|---|
| Órdenes de venta → Órdenes (lista, total del panel, ordenar y Exportar) | Solo sus órdenes; los demás filtros se aplican encima |
| Filtro «Vendedor» | Sale **deshabilitado** con su nombre (al pasar el ratón: «Solo ves tus ventas: las que tú capturaste o de las que eres el vendedor.») |
| Abrir una orden (`GET /api/v1/sales-orders/{id}`), su disponibilidad y la vista previa del correo | La de otro vendedor responde **404** `Orden de venta no encontrada.` (como una de otra compañía) |
| Pestaña Backorders | Solo las líneas de sus órdenes |
| Búsqueda global (la paleta) | Solo encuentra sus órdenes por número |
| Vistas, indicadores y gráficos de órdenes de venta, líneas, lo vendido y modificaciones | Solo filas de sus órdenes |
| Pulso → Ventas (pedidos de hoy y su monto, urgentes, por aprobar) | Solo sus órdenes |

Con el permiso todo es como antes y el filtro **«Vendedor»** deja escoger a cualquier vendedor (la lista de vendedores sale del análisis de ventas: hace falta `sales.analysis.view`; sin él, el filtro no sale).

![La vendedora ve solo su orden y el filtro «Vendedor» fijo en su nombre](frontend/img/ventas-solo-del-vendedor-vendedor.png)

![La oficina ve las órdenes de todos y puede escoger el vendedor](frontend/img/ventas-solo-del-vendedor-oficina.png)

**Ver no es editar (Lote 278).** Quien ve la orden de otro vendedor solo la **cambia** con el permiso `sales.editothers` y firmando con su contraseña: sección 36. El permiso `sales.editothers` trae consigo `sales.viewall`.

**Lo que no cambia.** Almacén, despacho, empaque, facturación, QuickBooks y los avisos leen las órdenes con su propio permiso y siguen viendo todas las de la compañía. La pestaña **Pendientes de autorización** ya mostraba al vendedor solo las suyas (Lote 258). En la app del vendedor, «Mis pedidos» ya era solo lo suyo.

| Situación | Mensaje exacto | HTTP |
|---|---|---|
| El vendedor abre una orden de otro vendedor | `Orden de venta no encontrada.` | 404 |

**Casos frecuentes.**
- *«Antes veía todas las órdenes y ahora solo las mías»*: su rol no tiene `sales.viewall`. Si debe ver todas, el administrador se lo agrega al rol (Sistema → Roles).
- *«La oficina me capturó un pedido y no lo veo»*: en el borrador no se escogió el vendedor; la oficina escoge el vendedor en la orden (o al solicitarla queda el propuesto por la ruta del cliente) y desde ahí lo ve.

## 33. Pedidos parciales: confirmar o descartar lo «por confirmar» (2026-12-15)

Una orden tomada con **Confirmar parcial** (capítulo 48, sección 13) se procesa con lo confirmado y guarda en la misma orden lo que el cliente todavía tiene que confirmar. Lo por confirmar no reserva, no se recolecta, no se despacha, no se factura, no suma al total ni al IVU y no cuenta como vendido.

**Dónde se ve.** En la lista, el distintivo **Con líneas por confirmar** y el filtro del mismo nombre (`GET /api/v1/sales-orders?pendingConfirm=true`). En la ficha: el mismo distintivo, la columna **Por confirmar** en las líneas, «Por confirmar: $X (no está en el total)» junto a los totales y el bloque **Por confirmar** con cada producto, su cantidad, su importe y los botones **Confirmar** y **Descartar**. En la app, **Mis pedidos** muestra el distintivo y el detalle trae el mismo bloque.

![La lista con el distintivo «Con líneas por confirmar»](frontend/img/parcial-lista.png)
![El bloque «Por confirmar» de la ficha](frontend/img/parcial-ficha.png)
![El bloque en el tema oscuro](frontend/img/parcial-ficha-oscuro.png)

**Quién puede confirmar o descartar.** El dueño del pedido (quien lo capturó; con `sales.create`) o quien tenga `sales.modify`. Otra persona recibe 403 «Solo puede confirmar o descartar lo por confirmar de los pedidos que usted tomó.»; quien no ve la orden (sin `sales.viewall` y no es suya), 404.

**Confirmar** (`POST /api/v1/sales-orders/{id}/lines/{lineId}/confirm-pending`, cuerpo `{ quantity?, allowBackorder?, overrideCredit? }`; sin `quantity` = todo lo que queda). El precio es el que ya tenía la línea. Según la orden:

| La orden está… | Qué hace confirmar |
|---|---|
| En borrador | Pasa la cantidad a confirmada en la misma línea; se reserva al enviar el pedido. |
| Solicitada y sin nada recolectado ni facturado | La misma línea sube y **reserva** lo confirmado. Si falta inventario: 409 «No alcanza el inventario de {SKU} para subir la cantidad: …», salvo **Si no alcanza el inventario, dejar en backorder lo que falte**. Si el crédito no alcanza: 422 salvo autorizarlo (`orders.credit_override`). |
| Con algo ya recolectado o facturado (parcial o despachada) | Nace una **orden de adición** (Lote 249) solicitada con lo confirmado, con el mismo precio; la orden madre no se toca (nada del almacén se reabre). La adición sale en la lista **Adiciones** de la ficha. |
| Cancelada | 422 «La orden está cancelada: lo que estaba por confirmar ya no se confirma ni se descarta.» |

![Confirmar una parte con «dejar en backorder lo que falte»](frontend/img/parcial-confirmar.png)

**Descartar** (`POST …/lines/{lineId}/discard-pending`, cuerpo `{ quantity?, reason }`): el cliente no lo quiso. El motivo es obligatorio (400 «Indique el motivo para descartar lo que estaba por confirmar.»; hasta 300 caracteres: «El motivo del descarte no puede pasar de 300 caracteres.»). No toca inventario. Una línea que era toda por confirmar y se descarta entera queda **quitada** (pedido 0 y cerrada; en un borrador, se va del pedido).

![Descartar con el motivo](frontend/img/parcial-descartar.png)

**Estatus.** Mientras quede algo por confirmar, la orden **no queda «Despachada»** aunque todo lo confirmado haya salido: sigue **Parcial** (o **Solicitada**) con su distintivo, sin aparecer en el tablero del almacén (no tiene nada reservado). Al confirmar (por adición) o descartar lo último, pasa a **Despachada** con el comentario «Se resolvió lo que estaba por confirmar.». **Cerrar con faltante** una línea con algo por confirmar se niega: 422 «{SKU} tiene {N} por confirmar: confírmelo o descártelo antes de cerrar la línea.». La factura lleva solo lo confirmado.

**Otros mensajes.** 409 «La línea {N} ({SKU}) no tiene nada por confirmar.» (otra persona ya lo resolvió); 400 «De {SKU} solo quedan {N} por confirmar.», «Indique una cantidad mayor que cero.», «La cantidad admite como máximo 3 decimales.», el múltiplo por paquete y «El kit {SKU} se pide en piezas enteras.».

**Bitácora.** Cada confirmación y cada descarte quedan en la bitácora de la orden con su nota: «{persona} confirmó {N} de {SKU} que estaba por confirmar.», «… va en la adición OV-…» o «{persona} descartó {N} de {SKU} que estaba por confirmar. Motivo: …».

**En la app.** En **Mis pedidos**, el detalle de la orden trae el bloque **Por confirmar** con **Confirmar** (cantidad y «dejar en backorder») y **Descartar** (cantidad y motivo); el servidor decide la ruta igual que en la web. Sin señal: «Sin señal».

![El detalle en «Mis pedidos» de la app](frontend/img/parcial-app-detalle-es-claro.png)

**Para soporte.** Columnas `SalesOrderLine.QtyPendingConfirm` (lo por confirmar; `QtyOrdered` es solo lo confirmado: una línea toda por confirmar tiene pedido 0 sin cerrar) y `SalesOrder.PendingConfirmQty` (copia de la cabecera), sección «Pedidos parciales» de `logistica-db-update.sql`. Reglas en `SalesPendingConfirmRules`; servicio `SalesOrderService.PendingConfirm.cs`. El almacén (pistola, documentos), el PDF y el correo no muestran la línea toda por confirmar.

## 34. Venta por paquete: de dónde sale la regla (Lote 276, 2026-12-30)

**Qué cambió.** «Se vende solo por paquete» dejó de leerse del empaque del producto. Ahora **la regla sale de donde sale el precio** de la línea, y trae su propia cantidad («unidades del paquete de venta»).

| El precio de la línea sale de (`priceSource`) | Regla de paquete |
|---|---|
| `GENERAL_LIST`, `CLIENT_LIST` o `CHAIN_LIST` | La del renglón de esa lista (columna «Por paquete») |
| `OFFER` | La del renglón de la oferta: suelto, o «solo por paquete» en múltiplos de su paquete (Lote 277: [sección 35](#35-precio-por-paquete-de-la-oferta-el-descuento-del-renglón-lote-277-2026-12-30)) |
| `PRODUCT` o `NONE` | La de la ficha del producto (bloque Precios) |

Cuál precio gana, incluido el «Precio del cliente» y el «Precio de la cadena»: [47 §11](47-precios-y-ofertas.md#11-venta-por-paquete-en-los-precios-y-precio-propio-lote-276-2026-12-30).

**Dónde se revisa.** En toda ruta que fija la cantidad de una línea, igual que antes:

| Dónde | Qué se revisa |
|---|---|
| Alta y edición del borrador (pedido guiado web y app, formulario) | La cantidad de cada línea |
| Pedido tomado sin conexión, al sincronizar | Igual que en el alta |
| **Modificar** una orden solicitada y **orden de adición** | La cantidad que se cambia y los productos que se agregan (también en la vista previa, como bloqueo) |
| **Confirmar** lo «por confirmar» ([sección 33](#33-pedidos-parciales-confirmar-o-descartar-lo-por-confirmar-2026-12-15)) | Si se confirma **una parte**, esa cantidad va en múltiplos (los de la copia «solo por paquete» de la línea o, sin ella, los del precio **de hoy**). Confirmar **todo** lo pendiente siempre se puede (Lote 277) |

- **Una línea que ya estaba y no se toca no se revisa.** Modificar otra cosa de una orden vieja no se bloquea por una línea suelta de un producto que ahora va por paquete.
- **Un precio escrito a mano** (`sales.price`) no cambia la regla: vale la del precio que se habría cobrado.
- **Cambiar el cliente de un borrador** recotiza las líneas y con el precio cambia su regla; la cantidad no se toca.
- En un **kit** se revisa el kit, nunca sus piezas.
- Un **aviso de salida** no revisa esta regla.

**En pantalla.** Una línea con la regla se captura con **Paquetes** y **Unidades** amarradas, en el pedido guiado, el formulario de la orden, «Modificar la orden», la adición y «Confirmar»: [48 §14](48-pedido-guiado.md#14-paquetes-y-unidades-productos-que-se-venden-solo-por-paquete-lote-276-2026-12-30). La orden guarda siempre **unidades**.

**API.** La respuesta de crear o editar el borrador trae en `linePrices[]`, por producto, `sellByPack` y `salePackQty` (la regla de ese precio; `salePackQty` vacío = suelto). No se guardan en la línea.

**Mensaje.**

| Caso | Mensaje | HTTP |
|---|---|---|
| La cantidad no es múltiplo del paquete de venta | `La cantidad de {SKU} debe ser múltiplo de {N} (paquete de {N} unidades). Por ejemplo: {N}, {2N}, {3N}.` | 400 (`lines[i].quantity` o `quantity`) |

**Despacho.** La regla es de la **venta**: el almacén despacha la cantidad de la orden en unidades. La ventana de despacho de la orden muestra, como ayuda, el equivalente en el **empaque de despacho** del producto; esa ayuda todavía lee el empaque del producto y pide `inventory.view` (en recibo, conteo, aviso de salida y recolección ya no hace falta). El documento de despacho impreso sí trae el equivalente sin ese permiso ([73 §4.2](73-tablero-y-documento-de-despacho.md#42-qué-lleva)).

![«Modificar la orden»: Paquetes y Unidades en la línea que ya estaba y en la que se agrega](frontend/img/venta-paquete-pedido-modificar-es-escritorio.png)

## 35. Precio por paquete de la oferta: el descuento del renglón (Lote 277, 2026-12-30)

**Qué cambió.** Una oferta puede traer un **precio por paquete** («3 por $5.00»: [47 §12](47-precios-y-ofertas.md#12-precio-por-paquete-en-la-oferta-lote-277-2026-12-30)). En la orden **el renglón sigue siendo uno solo**, al precio por unidad, y el ahorro va como **descuento por paquete** del renglón completo:

- **Importe** = cantidad × precio por unidad.
- **Descuento por paquete** = paquetes completos × lo que ahorra cada paquete. Lo que sobra va a precio suelto.
- **Neto** = importe − descuento. El **subtotal** de la orden suma netos y **el impuesto se calcula sobre el neto**.

**Ejemplo** (unidad a $2.00, paquete de 3 por $5.00; cada paquete ahorra $1.00):

| Cantidad | Importe | Descuento por paquete | Neto |
|---|---|---|---|
| 1 | $2.00 | $0.00 | $2.00 |
| 2 | $4.00 | $0.00 | $4.00 |
| 3 | $6.00 | −$1.00 (1 paquete) | $5.00 |
| 6 | $12.00 | −$2.00 (2 paquetes) | $10.00 |
| 7 | $14.00 | −$2.00 (2 paquetes) | $12.00 |
| 300 | $600.00 | −$100.00 (100 paquetes) | $500.00 |

Con IVU de 11.5 %, el renglón de 7 paga $1.38 (sobre $12.00), no $1.61 (sobre $14.00).

**Cuándo lleva descuento un renglón.** Solo cuando su precio **salió de una oferta con paquete**. No lo lleva:

- un precio de lista, de precio especial o de la ficha del producto;
- un **precio escrito a mano** (`sales.price` o el ajuste del vendedor), aunque el producto esté en una oferta con paquete;
- un **kit**;
- un cliente o cadena en precio propio con el producto en su lista.

**La línea guarda una copia del paquete.** Al escribir el renglón se guardan las unidades y el precio del paquete con que se calculó. Si después la oferta cambia o vence, la orden, su factura y su devolución **siguen con la copia**.

**Qué pasa al cambiar la orden:**

| Acción | Qué pasa con el descuento |
|---|---|
| Volver a guardar un **borrador** | Se reprecia con lo de hoy: toma el paquete de la oferta de hoy |
| **Modificar la cantidad** de una orden solicitada (de 7 a 9) | Se recalcula con la copia: neto $15.00, descuento $3.00 |
| Cambiar el **precio** de la línea a mano | La línea deja su copia: queda sin descuento por paquete |
| **Confirmar** lo «por confirmar» | Conserva la copia de su paquete. Confirmar **todo** lo pendiente no revisa los múltiplos de hoy; confirmar una parte sí va en múltiplos |
| **Cerrar con faltante** (pedido de 7, se cierra en 5) | La factura sale en el neto correcto ($9.00). **La orden sigue mostrando lo pedido** (7, con su descuento): una línea cerrada conserva su cantidad |
| Cambiar el **cliente** de un borrador | Las líneas se cotizan otra vez; no heredan el paquete del cliente anterior |

**Solo por paquete.** Si la oferta vende el renglón «solo por paquete», la cantidad va en múltiplos del paquete, igual que en la [sección 34](#34-venta-por-paquete-de-dónde-sale-la-regla-lote-276-2026-12-30). Una línea que ya está en la orden usa los múltiplos de **su copia** mientras conserve ese precio, aunque la oferta ya haya terminado.

| Caso | Mensaje | HTTP |
|---|---|---|
| La cantidad no es múltiplo del paquete de la oferta (pedir 7 con paquete de 3) | `La cantidad de {SKU} debe ser múltiplo de {N} (paquete de {N} unidades). Por ejemplo: {N}, {2N}, {3N}.` | 400 (`lines[i].quantity` o `quantity`) |

**En pantalla.** Contabilidad → Órdenes de venta → una orden. Cuando algún renglón lleva descuento, la tabla de líneas agrega las columnas **Importe**, **Descuento** (con «2 paquetes» debajo) y **Neto**, y los totales dicen «Importe $14.00 · Descuento por paquete −$2.00» encima de Subtotal, Impuesto y Total. Una orden sin descuento se ve como siempre. Al pedir: [48 §15](48-pedido-guiado.md#15-precio-por-paquete-de-la-oferta-en-el-pedido-lote-277-2026-12-30).

![Ficha de la orden: el renglón de 7 unidades con Importe $14.00, Descuento −$2.00 (2 paquetes) y Neto $12.00, y los totales con el descuento](frontend/img/precio-paquete-pedido-orden-es-escritorio.png)

**API.** En cada línea de la orden:

| Campo | Qué es |
|---|---|
| `lineAmount` | El importe: cantidad × precio por unidad |
| `discountAmount` | El descuento por paquete del renglón completo (0 si no lleva) |
| `lineSubtotal` | **El neto** (`lineAmount` − `discountAmount`). Antes era el importe; sin descuento son iguales |
| `packQty`, `packPrice` | La copia del paquete con que se calculó (vacíos = sin precio por paquete) |

La orden trae `discountAmount` (la suma de sus líneas); `subtotal` ya lo tiene restado.

**Correo y PDF del pedido.** Bajo el importe del renglón salen «Descuento por paquete» y «Neto»; en los totales, «Importe» y «Descuento por paquete» antes del Subtotal ([77 §9](77-pdf-de-la-orden-de-venta.md#9-descuento-por-paquete-lote-277-2026-12-30)).

**Órdenes anteriores.** Quedaron con descuento 0: sus totales son los mismos de antes.

**Para soporte.** Columnas `SalesOrderLine.DiscountAmount`, `PackQty`, `PackPrice` y `PackOnly` (`CK_SalesOrderLine_Discount`, `CK_SalesOrderLine_Pack`). Reglas en `PackPriceRules` (`Discount`, `Net`, `OfferPackFor`, `LineSalePackQty`). El descuento del pedido va a 2 decimales.

## 36. Órdenes de otro vendedor: el permiso y la firma con contraseña (Lote 278, 2026-12-30)

<!-- kemi:staff -->

**Qué cambió (pedido de Luis).** Antes, quien conocía el identificador de un borrador ajeno podía modificarlo y solicitarlo. Ahora la orden de **otro vendedor** solo la edita, solicita o cancela quien tiene el permiso nuevo **`sales.editothers` — «Editar órdenes de otro vendedor»**, y **firmando esa orden con su propia contraseña**. La firma queda en la bitácora. Pantallas en [L278](frontend/l278-orden-de-otro-vendedor-y-llave-del-telefono.md).

### 36.1 Quién puede

| Quién | Qué puede con la orden de otro vendedor |
|---|---|
| **Vendedor** (`Sales`, sin `sales.viewall`) | No la ve: **404** `Orden de venta no encontrada.` |
| Quien la ve (`sales.viewall`) **sin** `sales.editothers` (por omisión, el **Supervisor de ventas** y el Operador de almacén) | La ve en solo lectura. Al intentar cambiarla: **403** `sales_edit_others_forbidden` |
| Quien tiene **`sales.editothers`** (por omisión, la **Oficina de ventas** y el **Admin de compañía**) | La cambia **después de firmar** con su contraseña. Sin firma vigente: **403** `edit_signature_required` |

- El permiso está en la categoría Facturación, junto a `sales.viewall`, y **trae implícito `sales.viewall`**: quien edita órdenes ajenas las ve todas.
- **El supervisor de ventas no lo trae.** Si la compañía quiere que el supervisor edite órdenes de sus vendedores, el administrador se lo agrega al rol en Sistema → Roles.
- La actualización de la base lo dio **una sola vez** a los roles activos llamados `SalesOffice` y `TenantAdmin` de cada compañía. No se le dio a nadie más ni se quitó nada.
- **El permiso no reemplaza a los demás.** Firmar deja pasar la regla de «orden ajena», pero cada acción sigue pidiendo su permiso de siempre. La Oficina de ventas **no trae `sales.cancel`**: aun firmando, no cancela la orden de otro vendedor (ni la suya) hasta que se le dé ese permiso.
- No pasan por esta regla el administrador de la plataforma, las llaves de API (integraciones) ni los procesos del sistema.

### 36.2 Cuándo una orden es «de otro vendedor»

Una orden es de otro vendedor cuando **tiene una persona dueña y usted no es ninguna de ellas**. Las dueñas son: el **vendedor** de la orden, quien la **capturó** y quien la **solicitó** (la misma regla de la sección 32). La orden que creó una integración (una llave de API) no tiene persona dueña hasta que se le fija un vendedor: no cuenta como «de otro vendedor».

La orden lo dice en tres campos de `GET /api/v1/sales-orders/{id}` y de las respuestas de escritura:

| Campo | Qué dice |
|---|---|
| `isOtherSellersOrder` | La orden es de otro vendedor para quien pregunta |
| `canEditOthers` | Quien pregunta tiene `sales.editothers` |
| `editSignatureValidUntilUtc` | Hasta cuándo vale su firma para esta orden (vacío = sin firma vigente) |

### 36.3 La firma

`POST /api/v1/sales-orders/{id}/edit-signature` con `{ "password": "…", "mfaCode": "123456" }`. Responde **200** con `{ "expiresAtUtc": "…" }`.

- **Vale 15 minutos, para esa orden y para esa persona.** No sirve para otra orden ni la hereda otra persona. El tiempo es fijo: no se configura por compañía.
- Es la contraseña con la que la persona entra a Teikem. El **código MFA** se pide solo si la compañía o la membresía de la persona exigen MFA (la misma regla de la sección 30.1; lo dice `requiresMfaCode` de `GET /sales-orders/submit-auth`).
- Una contraseña equivocada **cuenta para el bloqueo de la cuenta**, como al iniciar sesión.
- Antes de pedir la contraseña el servidor comprueba que la persona ve la orden y tiene el permiso: no se gasta un intento en una orden que no podría firmar.
- **Qué queda escrito.** Cada firma es un registro propio (quién, cuándo y hasta cuándo; entidad «Firma para editar la orden de otro vendedor» en la bitácora) y un evento de seguridad (Seguridad y auditoría → Actividad, tipo REAUTH, `stage = sales_edit_signature`). Cada cambio hecho con la firma deja en la bitácora de la orden el motivo «{persona} la cambió firmando con su contraseña (orden de otro vendedor).».

### 36.4 Qué acciones piden la firma

Todas las que cambian la orden: editar el borrador y sus líneas, **solicitar** (`/request`) y **enviar** (`/submit`), la firma del cliente, borrar el borrador, **cancelar**, pedir autorización por vencido y retirar la solicitud de otro, la vista previa y el guardado de una **modificación** y sus adjuntos, las **adiciones**, confirmar o descartar lo «por confirmar», y los **adjuntos, contactos y campos personalizados** de la orden.

Las lecturas que solo sirven para editar (`edit-options`, `changes`, `changes/{c}`, `own-options`) y el historial de estatus responden **404** a quien no ve la orden.

**No piden la firma** las tareas de quien legítimamente no es el dueño: aprobar o rechazar una modificación o una autorización, el almacén, los backorders, el despacho, la facturación y rechazar un cliente prospecto.

| Situación | Mensaje exacto | HTTP |
|---|---|---|
| No ve la orden (vendedor sin `sales.viewall`) | `Orden de venta no encontrada.` | 404 |
| La ve, pero no tiene `sales.editothers` | `Solo quien tiene permiso para editar órdenes de otro vendedor puede hacerlo.` | 403 (`sales_edit_others_forbidden`) |
| Tiene el permiso, pero no hay firma vigente (nunca firmó o pasaron los 15 minutos) | `Firme con su contraseña para editar la orden de otro vendedor.` | 403 (`edit_signature_required`) |
| Firmar sin escribir la contraseña | `Firme con su contraseña para editar la orden de otro vendedor.` | 400 (`password`) |
| Firmar con la contraseña equivocada | `Contraseña incorrecta.` | 400 (`password`) |
| Firmar con el código MFA equivocado o sin él (cuando se pide) | `Código MFA inválido.` | 400 (`mfaCode`) |
| Firmar sin el permiso | `Solo quien tiene permiso para editar órdenes de otro vendedor puede hacerlo.` | 403 (`sales_edit_others_forbidden`) |

### 36.5 En pantalla (web)

En la ficha de la orden, en la ventana del borrador y en el pedido guiado sale un aviso arriba, según el caso:

- **Sin el permiso** (gris): «Esta orden es de {vendedor}: puede verla, pero no cambiarla. Solo quien tiene permiso para editar órdenes de otro vendedor puede hacerlo.» La orden se ve sin botones de edición (ni Modificar, ni Cancelar, ni adiciones, ni confirmar lo pendiente) y el borrador no se abre para editar.
- **Con el permiso, sin firmar** (ámbar): «Esta orden es de {vendedor}. Para cambiarla, firme con su contraseña.» con el botón **Firmar**.
- **Firmada** (verde): «Esta orden es de {vendedor}. Firma vigente hasta las {hora}».

No hace falta tocar **Firmar** antes: al guardar, solicitar, modificar, cancelar o agregar una adición, la pantalla abre sola la ventana **«Firmar para editar {número}»** (Contraseña, el código MFA si se pide, y la ayuda «Es la contraseña con la que usted entra a Teikem. La firma vale unos minutos, solo para esta orden, y queda registrada a su nombre.») y, al firmar, **sigue con lo que usted estaba haciendo**: lo escrito no se pierde. Si la firma vence a medio camino, la ventana vuelve a salir y la acción se repite. **Cancelar** deja todo como estaba.

![El borrador de otra vendedora visto por la oficina: el aviso ámbar con «Firmar»](frontend/img/l278-web-aviso.png)

![La ventana «Firmar para editar OV-…» con «Contraseña incorrecta.»](frontend/img/l278-web-firma.png)

![El supervisor (sin el permiso) ve la orden en solo lectura, con la explicación](frontend/img/l278-web-bloqueada.png)

**La firma dibujada del cliente en el formulario.** Cuando el cliente exige el nombre y la firma de quien autoriza el pedido, el **formulario** («Nueva orden» o abrir un borrador) ahora deja **dibujarla**, igual que el paso 4 del pedido guiado: «Firma de quien autoriza *» con **Borrar firma**. Antes solo se podía en el pedido guiado y la oficina no podía solicitar esos pedidos desde el formulario. El cuadro sale solo si el cliente la exige o si la orden ya tiene una firma. Sin el nombre o sin la firma, «Solicitar…» avisa antes de llamar al servidor; el servidor responde lo de siempre: `Este cliente exige el nombre y la firma de quien autoriza el pedido.` (400 en `signature`).

![El formulario con la firma dibujada de un cliente que la exige](frontend/img/l278-web-clasico.png)

### 36.6 Casos frecuentes y soporte

- *«Soy supervisor y ya no puedo modificar la orden de mi vendedor»*: es el cambio del Lote 278. El supervisor ve todas las órdenes, pero solo cambia las suyas. Si debe poder, el administrador agrega `sales.editothers` a su rol; desde ahí firmará con su contraseña.
- *«Soy de la oficina, firmé y aun así no me deja cancelar»*: falta el permiso `sales.cancel`, que la Oficina de ventas no trae. La firma no da permisos.
- *«Me pidió firmar otra vez»*: pasaron los 15 minutos, o es otra orden. Cada orden se firma por separado.
- *«Firmé y un compañero quiere seguir en mi computadora»*: la firma es de la persona. Con otra sesión hay que firmar de nuevo.
- *«La orden es mía y no me pide nada»*: es lo normal. Tampoco la pide la orden que no tiene persona dueña.
- **Para soporte.** Tabla `SalesOrderEditSignature` (una fila por firma; no se edita). Reglas en `SalesOrderAccess` y `SalesEditSignatureRules` (`ValidMinutes = 15`). El aprobador de una modificación no pasa por `EnsureCanEditAsync`.
