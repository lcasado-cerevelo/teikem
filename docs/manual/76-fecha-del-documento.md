# 76 — Fecha del documento en el recibo y en la orden de compra (servidor)

<!-- kemi:staff -->

Lote 269 (2026-12-10). Pedido de Luis: «me senté hoy a registrar los recibos de ayer». El **recibo** y la **orden de compra** llevan una **fecha del documento** que se puede elegir, distinta del momento en que se captura. Las secciones 1 a 9 cubren el **servidor** (base, API y reglas; diseño en `docs/lote269-diseno.md`); la sección 10 cuenta las **pantallas** de la web y de la pistola.

1. La **fecha del documento** de un recibo es el día en que la mercancía llegó. Con ella se fecha todo lo que sale del recibo: el movimiento del Kárdex, la capa de costo, la contabilización de compras y los análisis.
2. El **momento real** en que alguien confirmó el recibo se sigue guardando aparte («Registrado el»), junto con quién lo hizo.
3. Sin fecha elegida, el recibo se fecha **el día en que se confirma**, igual que antes de este lote.

El recibo en general está en el capítulo [06](06-inventario-y-almacen.md), el recibo con lotes y el reparto en el [71](71-recibo-lotes-y-reparto.md) y la app de almacén en el [09](09-app-almacen.md).

## 1. Qué es y para quién

- **El almacén**: registra hoy lo que llegó ayer (o hace unos días) sin que el inventario, el costo y la contabilidad queden con la fecha de hoy.
- **Compras**: corrige la fecha de una orden de compra capturada después del día en que se pidió.
- **Contabilidad**: una contabilización de compras ya generada no recibe recibos «viejos» por la puerta de atrás: el servidor no deja fechar un recibo dentro de una corrida viva.
- **Soporte**: las secciones 7 y 8 dicen qué mensaje sale, con qué código HTTP y qué hacer.

## 2. Permisos, módulo y ajuste de la compañía

| Qué | Permiso | Módulo |
|---|---|---|
| Crear, editar y confirmar recibos con fecha del documento | `warehouse.receive` | `WMS_LOTSERIAL` |
| Fechar un recibo antes del límite de la compañía | `warehouse.receive_backdate` | `WMS_LOTSERIAL` |
| Cambiar la fecha de una orden de compra | `purchasing.manage` | `PURCHASING` |
| Cambiar los días hacia atrás para registrar recibos (Ajustes → Operación → Almacén) | `admin.tenant` | (Sistema) |

- El permiso nuevo **`warehouse.receive_backdate`** («Recibir con fecha anterior al límite») lo traen las plantillas **Operador de almacén** (`WarehouseOperator`) y **Administrador de compañía**. Al actualizar la base se agregó, una sola vez, a los roles de cada compañía que ya tenían `warehouse.manage` y a los que se llaman `TenantAdmin` (nunca se quitó nada). El catálogo de permisos queda en 173.
- **Días hacia atrás para registrar recibos** (`receiptBackdateDays` en `PUT /api/v1/tenant/settings`): de 0 a 365, por omisión **7** (0 = solo hoy). Sin el permiso nuevo no se puede fechar un recibo antes de «hoy − N». El aparato de almacén recibe el mismo número en el registro y en el latido (`receiptBackdateDays`); si la persona tiene el permiso lo dice `GET /api/v1/me`.

## 3. La fecha del documento en el recibo

| Dónde | Campo | Qué hace |
|---|---|---|
| Alta (`POST /api/v1/receipts`) | `receivedDate` | Fija la fecha del documento del recibo (también con `confirm = true`) |
| Encabezado (`PATCH /api/v1/receipts/{id}`) | `receivedDate` / `clearReceivedDate` | Cambia la fecha del recibo abierto o la quita (vuelve a «el día en que se confirme») |
| Confirmar (`POST /api/v1/receipts/{id}/confirm`) | `receivedDate` | Confirma con esa fecha (sin ella: la que ya tiene el recibo o hoy) |
| Parte del aparato (`POST /api/v1/receipts/part`) | `receivedDate`, `capturedAtUtc` | La fecha que eligió la persona en la pistola y cuándo se capturó en el aparato |
| Recepción maestra (`POST /api/v1/receipts/groups/{id}/confirm`) | `receivedDate` | La misma fecha para todos los recibos de la maestra |

Lo que devuelve la ficha y la lista del recibo:

| Campo | Qué es |
|---|---|
| `receivedDate` | La fecha del documento (en un recibo confirmado antes de este lote, el día de su confirmación) |
| `receivedAtUtc` | «Recibido el»: el instante **efectivo** de la recepción |
| `confirmedAtUtc` | «Registrado el»: el momento real de la confirmación |
| `isBackdated` | «Con fecha anterior»: la fecha del documento es anterior al día en que se registró |

- **Fecha de hoy**: el recibo se comporta exactamente como antes (`receivedAtUtc` = el momento de la confirmación).
- **Fecha anterior**: `receivedAtUtc` = las **23:59:59 de la compañía** de ese día. Así cae en ese día en todos los reportes, queda después de los movimientos reales de ese día y antes de todo lo de hoy.
- **Tandas**: la primera tanda deja la fecha **fija** para todo el recibo; las tandas siguientes y el cierre se fechan con ella.
- **Historial**: al confirmar con una fecha anterior, el historial de estatus guarda el comentario del sistema «Fecha de recepción AAAA-MM-DD; registrado el AAAA-MM-DD» (con el comentario de la persona después). Cada cambio de la fecha queda además en la bitácora (quién y cuándo).

## 4. Las reglas, en el orden en que se revisan

| # | Regla | HTTP |
|---|---|---|
| 1 | La fecha no puede ser posterior a hoy (día de la compañía) | 400 |
| 2 | No puede ser de hace más de 365 días, aunque se tenga el permiso | 400 |
| 3 | No puede ser anterior a «día de captura − N días» sin `warehouse.receive_backdate` | 422 |
| 4 | No puede caer en una contabilización de compras viva | 422 |
| 5 | Con tandas ya confirmadas la fecha no cambia | 422 |

- **Regla 3**: el día de captura es hoy; desde el aparato sin señal, el día en que se capturó (`capturedAtUtc`), pero nunca más de **7 días** atrás ni después de ahora. El permiso se revisa sin escribir «permiso negado» en la bitácora de seguridad.
- **Regla 4**: una corrida de contabilización de compras (CMP) que **no está cancelada** (generada, aceptada o exportada) y cuyo período cubre la fecha. Solo cuenta si el recibo entraría a una contabilización de compras: no es la devolución de una venta y tiene al menos una línea de producto propio con algo recibido. Se revisa al fijar la fecha y **otra vez al confirmar**, dentro de la misma transacción. Una fecha de **hoy** no se revisa (como antes).
- **Regla 5**: desde la web, cambiar la fecha de un recibo con tandas da 422. Desde el aparato, la fecha del recibo (la de la primera tanda) manda y la que trae la parte se ignora.

## 5. Qué pasa en el inventario, el costo y la contabilidad

| Pieza | Con la fecha del documento |
|---|---|
| Kárdex (`GET /api/v1/inventory/transactions`) | Cada movimiento trae `effectiveAtUtc` («Fecha») y `createdAtUtc` («Registrado»). El filtro de fechas y el orden van por la fecha efectiva |
| Fuente de datos «Movimientos de inventario» | El campo de fecha de la actividad es `EffectiveAtUtc`; `CreatedAtUtc` queda como «Registrado el» |
| FIFO (fecha de primera entrada del saldo) | Un saldo que nace (o se vuelve a llenar desde 0) con el recibo toma la fecha efectiva; uno que **ya tenía existencia** no la baja |
| Capa de costo | El costo se congela al confirmar, como siempre; la capa queda ordenada por la fecha efectiva. La valuación por capas se recalcula sola en la siguiente lectura; las salidas ya congeladas no cambian |
| Contabilización de compras | El recibo entra en la corrida del período de su fecha del documento, con `DocDate` = esa fecha |
| Fuente de datos «Recepciones» | «Recibido el» (`ReceivedAtUtc`), «Registrado el» (`ConfirmedAtUtc`), «Fecha de recepción» (`ReceivedDate`) y «Con fecha anterior» (`IsBackdated`) |
| Conciliación del inventario | No cambia: suma cantidades sin fechas, así que sigue en 0 |

- **No se reescribe historia**: los movimientos, saldos, lotes y capas que ya existían no se tocan. Los recibos confirmados antes de este lote quedan con `confirmedAtUtc` = `receivedAtUtc`.
- Una **vista guardada** que leía `ReceivedAtUtc` como «cuándo se confirmó» ahora ve la fecha del documento: para el momento real use «Registrado el».

## 6. La fecha de la orden de compra

| Dónde | Qué cambia |
|---|---|
| Alta (`POST /api/v1/purchase-orders`) | `orderDate` por omisión hoy; una fecha futura da 400. Sin límite hacia atrás |
| Edición (`PATCH /api/v1/purchase-orders/{id}`) | `orderDate` ya **se puede cambiar** (antes daba 400 «no se puede cambiar») con la misma capacidad que el resto de la edición (en borrador por omisión); futura 400; orden marcada «en QuickBooks» 409; `clearExpectedDate = true` quita la fecha esperada |
| Importación | Sin cambio de reglas: la orden toma la fecha del archivo (aunque sea vieja) o, sin ella, hoy |

- La fecha esperada se valida contra los valores **resultantes**: no puede quedar antes de la fecha de la orden (400 en `expectedDate`).
- **Importación (arreglo)**: un archivo sin fecha de la orden y con fecha esperada pasada salía «Lista» en la vista previa y fallaba al confirmar. Ahora la vista previa lo avisa («La fecha de entrega … es anterior a la de la orden …; se dejó sin fecha esperada.») y la confirmación crea la orden sin fecha esperada, igual que dice la vista previa.

## 7. Mensajes del recibo (con su código HTTP)

| Mensaje | HTTP | Qué hacer |
|---|---|---|
| «La fecha de recepción no puede ser posterior a hoy (AAAA-MM-DD).» | 400 (`receivedDate`) | Elija hoy o un día anterior. Desde el aparato, revise que tenga la fecha y hora automáticas |
| «La fecha de recepción no puede ser de hace más de 365 días.» | 400 (`receivedDate`) | No se puede registrar un recibo de hace más de un año; hable con contabilidad |
| «La compañía permite registrar recibos de hasta N días atrás (desde el AAAA-MM-DD). Para una fecha anterior, pídaselo a quien tenga el permiso «Recibir con fecha anterior al límite».» | 422 | Pídale a quien tenga `warehouse.receive_backdate` que registre el recibo, o que el administrador suba los días en Ajustes |
| «La fecha AAAA-MM-DD cae en la contabilización de compras CMP-##### (AAAA-MM-DD a AAAA-MM-DD), que está generada/aceptada/exportada. Use una fecha posterior o cancele esa corrida.» | 422 | Use una fecha después del período, o que contabilidad cancele la corrida (si todavía se puede) y la vuelva a generar |
| «El recibo ya tiene tandas confirmadas: la fecha de recepción ya no se puede cambiar.» | 422 | La fecha quedó fija con la primera tanda; confirme el resto con esa fecha |
| «Los días hacia atrás para registrar recibos deben estar entre 0 y 365.» | 400 (`receiptBackdateDays`) | Escriba un número de 0 a 365 en Ajustes → Operación → Almacén |

## 8. Mensajes de la orden de compra (con su código HTTP)

| Mensaje | HTTP | Qué hacer |
|---|---|---|
| «La fecha de la orden no puede ser posterior a hoy.» | 400 (`orderDate`) | Elija hoy o un día anterior |
| «La orden de compra PO-##### ya está marcada como en QuickBooks: su fecha ya no se cambia aquí. Quítele la marca, cambie la fecha y vuelva a pasarla.» | 409 | Quite la marca «en QuickBooks», cambie la fecha y vuelva a pasar la orden a QuickBooks |
| «La fecha esperada no puede ser anterior a la fecha de la orden.» | 400 (`expectedDate`) | Mueva la fecha esperada o quítela con «Quitar fecha esperada» |

## 9. Casos frecuentes

- **«Llegó ayer y lo registro hoy»**: ponga la fecha de ayer al crear o al confirmar el recibo. El Kárdex de ayer lo muestra, la contabilización de compras de ayer lo trae y el costo queda con la fecha de ayer.
- **«Lo recibí sin señal en la pistola ayer y subió hoy»**: la pistola manda la fecha en que se capturó; el recibo queda con la fecha de ayer y el límite de días se mide desde ese día (hasta 7 días sin señal).
- **«Me sale 422 de la contabilización de compras»**: ese día ya está en una corrida viva. Use una fecha posterior al período o pida a contabilidad que cancele la corrida, registre el recibo y vuelva a generarla.
- **«Le doy la fecha de hoy y no cambia nada»**: correcto, hoy se comporta igual que antes del lote.
- **«¿Por qué la valuación de hoy no coincide con la de ayer?»**: entró una capa con fecha anterior; la valuación por capas se recalcula. Lo que ya salió conserva su costo.
- **«No puedo cambiar la fecha de una orden de compra»**: fuera de borrador la edición está cerrada por omisión (422), o la orden ya está marcada «en QuickBooks» (409).

## 10. En pantalla

Lote 269 (pantallas). La web y la pistola piden la fecha **antes** de enviar y repiten las reglas 1 a 3 con el **mismo mensaje** del servidor; la regla 4 (contabilización de compras viva) y la 5 (tandas) solo las sabe el servidor, y su 422 sale tal cual. Textos en español e inglés; tema claro y oscuro en la web; 360 px sin desplazamiento horizontal.

### 10.1 Recibo (web)

| Dónde | Qué hay |
|---|---|
| Encabezado del recibo (Nuevo recibo y lápiz) | **Fecha de recepción**: hoy de la compañía por omisión, calendario sin días futuros y, sin el permiso, sin días antes del límite. La ayuda dice el límite («Puede elegir hasta N días atrás (desde el …).») o que se tiene el permiso |
| Encabezado con tandas confirmadas | La fecha queda de solo lectura: «El recibo ya tiene tandas confirmadas: la fecha de recepción quedó fija con la primera tanda.» |
| Datos del recibo (ficha) | Abierto: **Fecha de recepción** (o «Hoy (el día en que se confirme)»). Confirmado del mismo día: **Recibido el** con la hora. Confirmado con fecha anterior: **Fecha de recepción**, **Registrado el** y el distintivo **Con fecha anterior** junto al estatus |
| Confirmar recibo y Confirmar tanda | El diálogo agrega «Se registrará con fecha de recepción …». Una fecha que ya estaba puesta no se vuelve a revisar al confirmar (como en el servidor): aunque hayan pasado días, el recibo se confirma con ella; solo la contabilización de compras viva (regla 4) lo frena |
| Lista de recibos | «Recibido …» con la fecha del documento y el distintivo **Con fecha anterior**; Exportar agrega Recibido el, Fecha de recepción, Registrado el y Con fecha anterior |

- Dejar la fecha en **hoy** no manda nada: el recibo se fecha el día en que se confirme (como antes). Volver a hoy un recibo que tenía otra fecha la quita (`clearReceivedDate`).
- Fecha futura: «La fecha de recepción no puede ser posterior a hoy (AAAA-MM-DD).» bajo el campo. Antes del límite sin el permiso: el mensaje 422 de la sección 7, bajo el campo, y no se envía nada.

![Encabezado del recibo con la Fecha de recepción en ayer](frontend/img/l269-web-recibo-encabezado.png)

![Confirmar recibo: «Se registrará con fecha de recepción …»](frontend/img/l269-web-recibo-confirmar.png)

![Ficha y lista: Fecha de recepción, Registrado el y Con fecha anterior](frontend/img/l269-web-recibo-ficha.png)

![Quien recibe sin el permiso: el mensaje exacto del servidor bajo la fecha (360 px, tema oscuro)](frontend/img/l269-web-recibo-limite-movil.png)

### 10.2 Orden de compra (web)

| Dónde | Qué hay |
|---|---|
| Nueva orden de compra | **Fecha de la orden** (obligatoria), hoy por omisión, sin días futuros: «La fecha de la orden no puede ser posterior a hoy.» |
| Ficha de la orden (pestaña Líneas) | **Fecha de la orden** editable con la misma capacidad que el resto; **Quitar fecha esperada** (al guardar manda `clearExpectedDate`; la ayuda dice «La fecha esperada se quitará al guardar.») |
| Orden marcada «en QuickBooks» | Aviso «La orden está marcada «en QuickBooks»: para cambiar su fecha, quítele la marca primero.» y, si se intenta, el 409 de la sección 8 en el aviso del formulario |

![Nueva orden de compra con la Fecha de la orden](frontend/img/l269-web-oc-alta.png)

![Ficha de la orden: fecha cambiada y la esperada quitada](frontend/img/l269-web-oc-ficha.png)

![Orden en QuickBooks: el 409 tal cual](frontend/img/l269-web-oc-quickbooks.png)

### 10.3 Kárdex, vistas y Ajustes (web)

- **Kárdex**: Fecha y Hora son las efectivas; la columna **Registrado** (y «Registrado el» en el detalle del movimiento) aparece cuando se registró otro día.
- **Vistas e informes**: las fuentes «Recepciones» y «Movimientos de inventario» traen los campos nuevos con sus etiquetas («Recibido el», «Registrado el», «Fecha de recepción», «Con fecha anterior»). Las vistas de sistema siguen corriendo. **Desde el Lote 272** las vistas de sistema «Kárdex de movimientos» y «Ajustes de inventario» muestran como primera columna y ordenan por la **fecha efectiva** («Fecha y hora», la del documento; a igual fecha, lo registrado más tarde primero) y dejan «Registrado el» (cuándo se capturó) como columna secundaria, al final; el rango de fechas ya iba por la fecha efectiva. Las compañías que ya existían se actualizan solas con `db-update` (solo las vistas de sistema que conservan su definición original; las vistas propias de cada compañía no cambian). Los indicadores y gráficos de movimientos y «Recepciones con diferencia» (que ordena por «Recibido el», ya la fecha efectiva) no cambiaron.
- **Ajustes → Operación → Recibos con fecha anterior** (`admin.tenant`): «Días hacia atrás para registrar recibos», de 0 a 365; fuera de rango, «Los días hacia atrás para registrar recibos deben estar entre 0 y 365.» bajo el campo (el 400 del servidor sale igual).

![Kárdex con la fecha efectiva y la columna Registrado](frontend/img/l269-web-kardex.png)

![Ajustes → Operación: Recibos con fecha anterior](frontend/img/l269-web-ajustes.png)

### 10.4 Pistola (app de almacén)

Al empezar **Recibir**, la fila **Fecha de recepción** (Hoy por omisión) abre la lista de días permitidos; el recibo en curso dice con qué fecha se registra, y cada recibo y parte sube con `receivedDate` y `capturedAtUtc`. Detalle en el capítulo [09](09-app-almacen.md).

![Pistola: Fecha de recepción · Hoy](frontend/img/l269-pistola-fecha-hoy.png)

![Pistola: lista de días](frontend/img/l269-pistola-fecha-lista.png)
