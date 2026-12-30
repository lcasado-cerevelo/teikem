# 67 — Portal del cliente: Mis pedidos (órdenes de venta)
<!-- kemi:portal -->

> Lote 255 (2026-12-04). Es lo que la persona del cliente ve en su portal (app y web): la lista de **sus pedidos** (las órdenes de venta que el personal de la compañía le registra) y la ficha de cada uno. Es del portal de **todas** las compañías: sale para el usuario de portal de cualquier compañía que tenga el módulo **Órdenes de venta** (`SALES_ORDERS`) además de **Portal de clientes** (`CLIENT_PORTAL`). Todo es **del cliente de la sesión** y es **solo lectura**: el cliente consulta, no crea ni cambia pedidos desde aquí.

## 1. Dónde está y quién lo ve

- En la barra del portal aparece **Mis pedidos** (en el celular, la pestaña **Pedidos**, junto a Inicio, Envíos, Almacén, Informes, Avisos, Mensajes y Ajustes). Si la compañía no tiene el módulo de órdenes de venta, la sección no aparece.
- Si la compañía solo tiene órdenes de venta (sin envíos ni almacén), el portal abre directo en **Mis pedidos**.
- Lo ve **cualquier acceso del cliente**, también el de **solo lectura**. El **consignatario con acceso propio** no lo ve (solo tiene Envíos, Avisos, Mensajes y Ajustes).
- Muestra **solo los pedidos de su cliente**. Si la persona tiene acceso a varios clientes, cambia de cliente en Ajustes y la lista cambia. Un pedido de otro cliente o de otra compañía responde «no encontrada», igual que uno que no existe.

## 2. La lista «Mis pedidos»

| Campo | Qué muestra |
|---|---|
| Pedido | El número del pedido (por ejemplo OV-00012) |
| Fecha | El día en que se hizo el pedido |
| Requerido | La fecha en que el cliente lo necesita, si se indicó |
| Líneas | Cuántos productos distintos lleva |
| Total | Subtotal, impuesto y envío (con su impuesto), todo junto |
| Estatus | Solicitada, Despachada parcial, Despachada o Cancelada |

- **Buscador:** por número de pedido o por el SKU o el nombre de un producto que lleve. Espera a que se deje de escribir.
- **Estatus:** Todos, Solicitadas, Despachadas parcial, Despachadas, Canceladas.
- **Fecha:** el mismo filtro de fecha del resto del portal (Hoy, Ayer, Últimos 7 días, Esta semana, Semana pasada, Últimos 30 días, Este mes, Mes pasado, Este año, Personalizado con Desde y Hasta); filtra por la fecha del pedido.
- Los más nuevos van primero. «Cargar más» trae 20 más. El pie de la tabla dice cuántos se ven de cuántos hay.
- **Exportar** (Excel, CSV y PDF en la web; CSV en el teléfono) baja **todo lo que cumple el filtro**, no solo lo que se ve, y el archivo dice qué búsqueda, estatus y fechas se aplicaron.
- Los **borradores** (el pedido que el vendedor todavía está armando) **nunca** se ven.

![La lista «Mis pedidos»](frontend/img/l255-portal-mis-pedidos-lista.png)

## 3. La ficha de un pedido

Se abre al tocar un pedido. Trae:

- El **número**, el **estatus** y, si hay productos por surtir, la marca «Con faltante por surtir».
- Las fechas del pedido y la requerida, y el consignatario («Entrega a») si el pedido es para entregar.
- Si el pedido es una **adición** de otro (orden complementaria), «Adición de pedido OV-…».
- **Productos:** SKU, producto, **Pedido**, **Despachado** y **Por despachar** (lo que ya salió y lo que falta), el precio y el importe de cada línea. Una línea cerrada con faltante no espera más: dice 0 por despachar. Las líneas que una modificación quitó no aparecen.
- **Totales:** subtotal, impuesto, envío (si lo hay, con su impuesto) y total.
- **Historial del pedido:** cada estatus por el que pasó y cuándo. El borrador no cuenta; nunca se ven comentarios internos ni quién hizo el cambio.
- **Facturas de este pedido:** las facturas **emitidas** que incluyen algo del pedido; al tocar una se abre en **Mis facturas**. Solo sale si la compañía tiene el módulo de Facturación. Los borradores de factura no se muestran.

![La ficha de un pedido](frontend/img/l255-portal-mis-pedidos-ficha.png)

### Estatus que ve el cliente

| Estatus | Qué significa para el cliente | Cómo avanza (lo hace el personal) |
|---|---|---|
| Solicitada | El pedido está validado y el inventario reservado; el almacén lo prepara | El vendedor lo solicita |
| Despachada parcial | Ya salió una parte; el resto está por surtir | El almacén despacha parte de las líneas |
| Despachada | Todo salió (o se cerró lo que faltaba) | El almacén despacha lo que falta |
| Cancelada | El pedido se canceló | La compañía lo cancela |

El portal **no cambia** ningún estatus: lo único que hace es mostrar el estado de hoy y su historial.

### Lo que el cliente nunca ve

El vendedor, la ruta de venta, el almacén, las notas internas, los comentarios de los cambios de estatus, el origen del precio (listas, ofertas o cadenas), los lotes y posiciones, los componentes de los kits, si el pedido es urgente o está esperando la aprobación de un cliente nuevo, y las modificaciones en proceso.

## 4. Casos frecuentes

- **Acabo de hacer el pedido y no sale.** Si el vendedor lo dejó en borrador, el cliente no lo ve hasta que se **solicita**.
- **Falta un producto de mi pedido.** Una línea quitada por una modificación no se muestra. Si no es el caso, escriba al equipo en Mensajes con el número del pedido.
- **El total no es la suma de las líneas.** El total incluye el impuesto y el cargo de envío (con su impuesto); la ficha los separa.
- **«Por despachar» dice 0 pero no llegó todo.** La línea se cerró con faltante: la compañía dio por terminado lo que faltaba. Pregunte al equipo por Mensajes.
- **No veo «Mis pedidos» en el menú.** Su compañía no tiene encendidas las órdenes de venta, o usted entró con un acceso de consignatario.

## 5. Para el personal: endpoints, seguridad y qué se probó
<!-- kemi:staff -->

| Qué | Ruta | Quién | Detalle |
|---|---|---|---|
| Lista | `GET /api/v1/portal/sales-orders` | sesión de portal con acceso activo a un cliente; módulos `CLIENT_PORTAL` y `SALES_ORDERS` | `search`, `status` (REQUESTED, PARTIAL, SHIPPED, CANCELLED), `from`/`to` (fecha del pedido, inclusive), `sort` (date, number, status, total) y `desc` (por omisión sí), `skip`/`take` (máximo 100) |
| Ficha | `GET /api/v1/portal/sales-orders/{publicId}` | igual | líneas, totales, historial y facturas emitidas |
| Menú | `GET /api/v1/portal/me` → `capabilities.salesOrders` | igual | `true` si la compañía de la sesión tiene `SALES_ORDERS` |

- El cliente sale **siempre de la sesión** (claim `cid`); nunca de la petición. Además del filtro global de compañía y de cliente, cada lectura vuelve a exigir `ClientId` y `TenantId`.
- No hay permiso propio: es solo lectura y cualquier rol del cliente la ve (ADMIN, OPERADOR y SOLO LECTURA). Una sesión del personal o de un consignatario con acceso propio recibe 403 `portal_scope`. No hay POST, PUT ni DELETE (405).
- Errores: 404 «Orden de venta no encontrada.» (de otro cliente, de otra compañía, borrador o inexistente: la **misma** respuesta); 403 «El módulo 'SALES_ORDERS' no está habilitado para esta compañía.» (`module_disabled`); 403 «El usuario no tiene acceso activo al portal.» (sesión sin cliente); 401 sin sesión.
- Pruebas: `PortalSalesOrderServiceTests` (lógica), `PortalSalesOrderSqlTests` (SQL Server real: aislamiento entre clientes y entre compañías, borrador oculto, módulo apagado, buscador sin distinguir mayúsculas) y, en `app-cliente`, `SalesOrders.test.tsx` y `capabilities.test.ts`.

## 6. El descuento por paquete en mi pedido

Algunos productos tienen un precio especial cuando se compran por paquete (por ejemplo, 3 por $5.00 en vez de $2.00 cada uno). Si su pedido tiene alguno, la ficha del pedido lo muestra:

- **Productos:** además del precio y el **Importe** (cantidad × precio), salen las columnas **Descuento por paquete** y **Neto**. El neto es lo que usted paga por ese producto, antes del impuesto.
- En el teléfono, cada producto dice «7 × $2.00 = $14.00» y debajo «Descuento por paquete −$2.00 · Neto $12.00».
- **Totales:** antes del subtotal salen **Importe** y **Descuento por paquete**. El subtotal ya tiene el descuento restado y el impuesto se calcula sobre él.

| Cantidad | Importe | Descuento por paquete | Neto |
|---|---|---|---|
| 7 a $2.00, con 3 por $5.00 | $14.00 | −$2.00 (2 paquetes) | $12.00 |

- El descuento es por **paquetes completos**: las unidades que sobran van a precio normal. Por eso 7 unidades cuestan $12.00 y no $14.00.
- Un pedido sin descuento se ve como siempre.
- El descuento sale igual en la factura: [Mis facturas](37-portal-facturas-avisos-comprobante.md#8-el-descuento-por-paquete-en-mi-factura).
