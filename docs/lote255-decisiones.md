# Lote 255 — «Mis pedidos» en el portal del cliente: qué se construyó y decisiones a revisar

Fecha: 2026-12-04. Pedido de Luis: «quiero mis pedidos en el portal de Solutions […] el portal es el portal de todas las compañías». Se construyó genérico: **no hay nada de Advance Solutions en el código**; la sección sale para el usuario de portal de **cualquier compañía con el módulo Órdenes de venta (`SALES_ORDERS`)** y muestra solo lo del cliente de esa persona. Sin cambios de base de datos (ni estructura ni datos): no se tocó `logistica-db-update.sql` ni hay permisos nuevos.

## Mapa de lo construido

| Capa | Qué | Dónde |
|---|---|---|
| API | `PortalSalesOrdersController` (`api/v1/portal/sales-orders`, `[Authorize]`, `[RequireModule(CLIENT_PORTAL)]` en la clase y `[RequireModule(SALES_ORDERS)]` en cada acción, solo `GET`): lista paginada (`search`, `status`, `from`/`to`, `sort`, `desc`, `skip`/`take`, máximo 100) y ficha por `publicId` | `src/Teikem.Api/Controllers/PortalSalesOrdersController.cs` |
| Servicio | `PortalSalesOrderService` (solo `ListAsync` y `GetAsync`): el cliente sale de `TenantContext.PortalClientId` (el claim `cid`), nunca de la petición; vuelve a exigir `ClientId` además del filtro global; módulo exigido otra vez dentro | `src/Teikem.Infrastructure/Services/PortalSalesOrderService.cs` |
| Contratos | `PortalSalesOrderListItemDto`, `PortalSalesOrderDto`, `PortalSalesOrderLineDto`, `PortalSalesOrderEventDto`, `PortalSalesOrderInvoiceRefDto` (propios y mínimos; no se reusa ningún DTO del personal) y `PortalCapabilitiesDto.SalesOrders` (parámetro nuevo **al final**, con valor por omisión) | `Contracts/PortalWarehouseContracts.cs` |
| Menú | `capabilities.salesOrders` en `GET /portal/me` (lo calcula `PortalWarehouseService.CapabilitiesAsync` con los módulos de la compañía de la sesión) | `PortalWarehouseService.cs` |
| Contrato web | `web-app/openapi.json` regenerado desde el API compilado: **solo agrega** 2 rutas, 6 esquemas y el campo `salesOrders`; `schema.d.ts` de `web-app` y `app-cliente` | `web-app/openapi.json`, dos `schema.d.ts` |
| Portal | Sección **Mis pedidos** (`/sales-orders`) y ficha (`/sales-order/[id]`) en `app-cliente` (web y APK comparten el mismo código); entrada en la barra de arriba (escritorio) y pestaña **Pedidos** (celular) solo con `capabilities.salesOrders`; si la compañía solo tiene órdenes de venta, el portal abre ahí | `app-cliente/src/features/salesOrders/*`, `app/(tabs)/sales-orders.tsx`, `app/sales-order/[id].tsx`, `capabilities.ts`, `TopBar.tsx`, `_layout.tsx`, `WideBack.tsx`, `home.tsx`, `portalApi.ts`, `es.json`/`en.json` |
| Manual | Capítulo 67 (es y en) con `<!-- kemi:portal -->` arriba y la sección técnica con `<!-- kemi:staff -->`; FAQ «Lote 255» (es y en); README (es y en); capturas; índices de Kemi regenerados | `docs/manual/67-portal-mis-pedidos.md`, `docs/manual/en/…`, `faq.md`, `en/faq.md`, `helpIndex*.json` |
| Libreto | Libreto 17: pasos **17.32 a 17.45** de «Mis pedidos» (crear, solicitar, despachar parcial y total, cancelar, buscar, exportar, aislamiento, solo lectura, dos clientes, es/en/claro/oscuro/360 px, teléfono), tabla de lo que aplica a Solutions, anexos A, B y E | `docs/pruebas/libreto-solutions-proceso-y-nuevo.md` |

## Qué ve y qué no ve el cliente

Ve: número, fechas del pedido y requerida, consignatario («Entrega a») si lo hay, estatus con su etiqueta en el idioma de la sesión, las líneas (SKU, producto, **pedido, despachado y por despachar**, precio e importe), subtotal, impuesto, envío con su impuesto y total, el historial de estatus y las facturas **emitidas** que incluyen algo del pedido (solo con Facturación encendida). El criterio de precios es el de las facturas del portal: lo que se le vende, nada más.

No ve (y una prueba vigila que el DTO no lo traiga): vendedor, ruta de venta, almacén, quién lo pidió o a quién se asignó, notas internas, comentarios y autor de los cambios de estatus, origen del precio (lista, oferta, cadena, precio manual), lotes, componentes de kits, urgente, «esperando aprobación del cliente», consignación, forma de pago cambiada, modificaciones en proceso. **Nunca** ve el borrador (ni en la lista ni por su `publicId`: 404) ni el nacimiento «Borrador» en el historial.

## Cómo se probó

| Qué | Resultado |
|---|---|
| `PortalSalesOrderServiceTests` (10): lista solo del cliente y sin borrador, filtros, buscador por número y por SKU, orden, páginas; otra compañía con el mismo `ClientId` no entra; ficha con líneas, pendientes, historial sin borrador y totales; 404 igual para ajena, borrador e inexistente; líneas quitadas y cerradas; adición con su madre; facturas emitidas (sin borrador, sin otro cliente, sin Facturación); módulo apagado; sin cliente en la sesión (403); el DTO no trae nada interno; el servicio es de solo lectura; el controlador exige módulo y solo lee | 10 en verde |
| `PortalSalesOrderSqlTests` (SQL Server **real**, estructura + seed + update de producción; las órdenes nacen con `SalesOrderService`): aislamiento entre dos clientes de una compañía y entre dos compañías, borrador oculto, buscador sin distinguir mayúsculas, historial real sin el borrador, módulo apagado (y `capabilities.salesOrders = false`) | 2 en verde |
| Área .NET (portal, localización/`MessageCoverageTests`, `FrozenSql`, permisos, órdenes de venta) | **739 en verde, 0 fallidas** |
| Suite completa .NET (SQL Server real, `TEIKEM_TEST_SQLSERVER` a localhost) | **7 333 pruebas, 7 333 en verde, 0 omitidas** (3 min 10 s) |
| `app-cliente`: `SalesOrders.test.tsx` (lista, filtro, búsqueda, vacío, error, español e inglés, ficha, enlace a la factura, 404) y `capabilities.test.ts` (menú por compañía, aterrizaje, consignatario) | 11 nuevas; suite completa de `app-cliente`: **328 pruebas en verde (59 archivos)**, `tsc -b` y `oxlint` sin errores nuevos (los avisos son los de siempre); `web-app`: `tsc -b` limpio y las pruebas del índice de ayuda en verde |
| `check:parity` y `help:index` | OK; índices regenerados (portal es/en incluye el capítulo 67 y deja fuera la sección del personal) |
| **API real** (base desechable `Teikem_lote255` con `db-init` + `preparar-datos-libreto.sql`, puerto 5087, **sin llave de Brevo**, `Auth__Onboarding__Enabled=false`): los usuarios de portal de FARM 1, INT 1 y Lectura entraron por el flujo real (computadora nueva → MFA → verificación) y los de ventas y administración crearon productos, existencia y pedidos | lista de FARM 1 = sus pedidos (sin el borrador y sin el de INT 1); INT 1 solo el suyo; **Lectura** (solo lectura) ve los de FARM 1; la ficha de otro cliente → **404** «Orden de venta no encontrada.» (inglés «Sales order not found.»); la ruta del personal con sesión de portal → **403** `portal_scope` y al revés **403**; `POST`/`DELETE` → **405**; sin sesión → **401**; despacho parcial → «Despachada parcial» con 6 de 10 y 4 por despachar; despacho total → «Despachada»; cancelada → «Cancelada» con historial **sin** el comentario interno; con `SALES_ORDERS` apagado → **403** `module_disabled` y `capabilities.salesOrders = false` (la pestaña desaparece) |
| **Pantalla** (portal exportado a web, Playwright con el API real, escritorio 1366 px y 360 px, español/inglés, claro/oscuro; capturas miradas con Read) | sin scroll horizontal en ninguna (`scrollWidth = clientWidth`); filas de la tabla de **46 px**; tarjetas del celular legibles; se corrigieron al mirar: encabezados «Despachado» y «Por despachar» cortados («DESPACHA…») → columnas más anchas, SKU partido en dos líneas → más ancho, rótulo largo de la pestaña → «Pedidos» |

## Decisiones a revisar

1. **Sin permiso nuevo.** Cualquier rol del cliente (admin, operador y solo lectura) ve sus pedidos, igual que las facturas y el almacén. Si Luis quiere que el de solo lectura no los vea, es agregar un permiso del portal (hoy el portal no usa permisos, usa el rol del acceso).
2. **Se muestran los precios de la propia orden** (precio unitario, importe, impuesto y total), como las facturas. Nunca costos, márgenes ni el origen del precio.
3. **Borrador nunca; cancelada sí.** El cliente ve una orden desde que se «solicita» (estatus Solicitada) y la sigue viendo si se cancela (Cancelada), con su historial. Una cancelada sin comentarios ni autor.
4. **Adiciones.** La «adición» (orden complementaria que nace de modificar una orden que ya salió) se muestra como un pedido más, con su número y «Adición de pedido OV-…». Es la mercancía que de verdad recibe y se le factura; esconderla dejaría un hueco. Si Luis prefiere ocultarlas (y verlas dentro de la madre), es un cambio chico.
5. **Kits.** Un kit sale como **una** línea (el kit), no por piezas ni con sus sustituciones: los componentes son interiores.
6. **Facturas del pedido.** Se ligan por las líneas de factura (línea de venta o cargo de envío de esa orden); solo emitidas y solo si la compañía tiene Facturación (si no, el cliente no podría abrirlas). No hay pagos ni saldos aquí: eso vive en Mis facturas.
7. **Sin mensaje de error nuevo.** Se reusan «Orden de venta no encontrada.» (ya traducida), el aviso de módulo apagado y «El usuario no tiene acceso activo al portal.»; por eso `MessageCoverageTests` no necesitó entradas nuevas. Las etiquetas de estatus ya existen en es/en en el catálogo.
8. **Ordenar por columna.** El API ya ordena (`sort` = date, number, status, total; `desc`), pero la pantalla del portal muestra siempre «más nuevo primero»: la tabla del portal (`DataTable` de `app-cliente`) todavía no tiene encabezados ordenables en ninguna lista. Es un cambio del kit del portal, no de este lote.
9. **Pestañas en 360 px.** Una compañía con las siete secciones y «Pedidos» tiene ocho pestañas; con la letra normal los rótulos se cortaban. Con ocho o más se achica un poco la letra (9.5 pt) y se quita el relleno lateral; aun así, en inglés los rótulos largos («Shipments», «Warehouse», «Messages») quedan abreviados con puntos suspensivos (el portal ya los abreviaba con siete pestañas). Si molesta, la salida es agrupar Informes y Avisos o pasar Almacén/Envíos a un submenú.
10. **Módulo apagado y la pantalla abierta.** Quien tenía abierta la sección cuando la compañía apaga el módulo ve el aviso «El módulo 'SALES_ORDERS' no está habilitado…» con «Reintentar» hasta que recargue; la pestaña desaparece al recargar.

## Lo que quedó fuera

- **Crear, modificar o cancelar pedidos desde el portal** (el cliente no crea órdenes de venta; es de solo lectura por decisión).
- **Avisos por correo o bandeja** de los cambios de estatus del pedido (hoy los avisos del portal son de envíos y de almacén).
- **Cotizador, precios especiales y ofertas** del cliente en el portal («Mis precios»): no se pidió.
- **Pagos y saldo por pedido** (viven en la factura).
- **El consignatario con acceso propio** no ve «Mis pedidos» (solo Envíos, Avisos, Mensajes y Ajustes).
- **No probado a mano:** la APK en un teléfono (el código es el mismo que el de la web exportada y las pruebas de componentes la cubren; se probó la web con Playwright); la factura ligada al pedido contra una factura emitida en la base de prueba (cubierta por la prueba `The_order_lists_its_issued_invoices_…`, no por el recorrido de pantalla); el idioma del API en inglés en la pantalla (sí por API: «Sales order not found.»).

## Pasos especiales de la compilación web del portal

`app-cliente` se exporta con `EXPO_PUBLIC_API_URL=<api> NODE_OPTIONS=--max-old-space-size=6144 npx expo export --platform web --output-dir <carpeta>` (el Metro de desarrollo es muy lento para Playwright) y se sirve con un servidor estático con regreso a `index.html`; el origen debe estar en `Cors:Origins` del API de pruebas (3000 lo está). El API de verificación se levantó con las variables de la receta de siempre y **la llave de Brevo vacía**. La base `Teikem_lote255` y todo lo temporal se borraron al terminar.
