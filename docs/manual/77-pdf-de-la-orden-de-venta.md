# 77 — El PDF de la orden de venta (app del vendedor y servidor)

<!-- kemi:staff -->

Requerimiento 13 del plan de ventas y rutas (2026-12-15). El vendedor **genera, mira y comparte** el documento de una orden de venta en PDF directamente desde la app, para mandárselo al cliente por WhatsApp, correo o cualquier otra aplicación del teléfono. El documento lo arma el **servidor** (siempre con los datos vigentes de la orden) y la app lo baja, lo abre y ofrece compartirlo.

Las órdenes de venta en general están en el capítulo [18](18-ordenes-de-venta.md), el pedido desde el teléfono en el [48](48-pedido-guiado.md) y la app en el [45](45-app-movil.md).

## 1. Qué es y para quién

- **El vendedor**: en la calle, abre la orden en «Mis pedidos» y le manda al cliente el PDF con lo que pidió, los precios y el total.
- **La oficina**: puede pedir el mismo PDF por el API (por ejemplo, para adjuntarlo a mano en un correo).
- **Soporte**: la sección 6 dice qué mensaje sale, con qué código HTTP y qué hacer.

## 2. Permisos y módulo

| Qué | Permiso | Módulo |
|---|---|---|
| Ver y compartir el PDF de una orden | `sales.view` | `SALES_ORDERS` |
| Ver la lista «Mis pedidos» en la app | `sales.create` y `sales.view` | `SALES_ORDERS` |

- El PDF tiene **el mismo acceso que el detalle de la orden** (`GET /api/v1/sales-orders/{id}`): si una persona no puede ver la orden (otra compañía, fuera de su alcance de almacenes o clientes, o cualquier regla de «ver solo lo mío» que aplique el detalle), tampoco puede bajar su PDF y recibe **404**.
- La dirección y el teléfono del cliente solo salen en el documento si quien lo pide tiene **`clients.read`** (la misma regla de la vista previa del correo de la orden). Sin ese permiso sale el nombre y el código del cliente.

## 3. Qué lleva el documento

![El PDF de una orden solicitada: compañía, número, fechas, cliente, entrega, vendedor, medio del pedido, forma y término de pago, líneas con su tipo de precio, totales y notas](frontend/img/r13-pdf-documento.png)

| Parte | Qué muestra |
|---|---|
| Encabezado | El logo de la compañía (el de Ajustes → Marca, versión para fondo claro; PNG, JPG o WebP), su nombre, su dirección y su teléfono; a la derecha «ORDEN DE VENTA», el número (OV-#####), la fecha de la orden y la fecha requerida |
| Cliente | Nombre con su código y, con `clients.read`, la dirección y el teléfono |
| Entrega | «Entregar a:» con el consignatario y su dirección, o «Recoge en el almacén:» con el almacén |
| Datos de la venta | Vendedor, medio del pedido, forma de pago (con «Consignación» si aplica) y término de pago; lo que no se dijo sale «—» |
| Líneas | #, SKU, producto (con las piezas de un kit debajo y «(exento)» si no lleva impuesto), tipo de precio (Oferta, Precio especial o Precio de cadena; el precio regular va sin etiqueta), cantidad, precio e importe |
| Totales | Subtotal, cargo de envío (con su motivo), el impuesto desglosado por componente (IVU estatal y municipal) y el total, **tal como los guardó el sistema** (no se recalcula nada). Si un período de exención parcial cubre productos de la orden (Lote 275), el IVU del envío no se reparte por componente: va en su renglón «IVU del envío» |
| Notas | Las notas de la orden, si tiene |
| Pie de cada página | Compañía, número de la orden, cuándo se generó y «Página X de Y» |

- Una orden larga se parte en varias páginas y el encabezado de la tabla se repite en cada una; los totales y las notas van al final.
- **No lleva datos internos**: ni lo reservado, ni el backorder, ni costos, ni márgenes, ni el nombre de la lista de precios, ni quién autorizó, ni la nota del cambio de forma de pago. Las líneas quitadas por una modificación tampoco salen.
- **Estatus**: cualquier orden se puede imprimir. Un **borrador** sale con la marca «BORRADOR» y la nota «Esta orden es un borrador: todavía no se ha enviado.»; una **cancelada**, con «CANCELADA» y «Esta orden se canceló.».
- **Idioma**: el de la app (o el de la petición: `?lang=es|en`, `X-Lang` o `Accept-Language`; si no viene, el de la compañía). Las etiquetas del documento se traducen en el servidor; los nombres de productos, clientes y catálogos salen como están guardados.
- El archivo se llama como la orden: `OV-00012.pdf`. Pesa unos 50 KB (la fuente va dentro del PDF para que se vea igual en cualquier teléfono).

## 4. En la app: «Ver PDF» y «Compartir PDF»

![Detalle de la orden en «Mis pedidos» con «Ver PDF» y «Compartir PDF»](frontend/img/r13-app-pdf-detalle.png)

![El mismo detalle en el tema oscuro](frontend/img/r13-app-pdf-detalle-oscuro.png)

1. En **Pedidos → Mis pedidos**, toque la orden para abrir su detalle. Un borrador se sigue en el pedido (no abre el detalle); el borrador que espera autorización sí lo abre, y su PDF sale marcado «BORRADOR».
2. **Ver PDF** baja el documento y lo abre en el visor de PDF del teléfono para revisarlo. Si el teléfono no tiene un visor, se abre la hoja de compartir (Drive, correo… lo pueden abrir).
3. **Compartir PDF** baja el documento y abre la hoja de compartir del sistema: WhatsApp, correo, mensajes, Drive, etc. El título de la hoja es «Orden OV-#####».
4. Cada toque baja el PDF **de nuevo**, así el cliente siempre recibe los datos vigentes. El archivo queda en la memoria temporal de la app (el teléfono la limpia solo).

**Sin señal** los dos botones se apagan y dicen «El PDF se prepara en el servidor: necesita señal.». Un pedido guardado sin conexión todavía no tiene PDF: primero se envía (capítulo [75](75-ventas-sin-conexion.md)).

![Sin señal: los botones apagados y el aviso](frontend/img/r13-app-pdf-sin-senal.png)

## 5. El API

`GET /api/v1/sales-orders/{publicId}/pdf?lang=es|en` — permiso `sales.view`, módulo `SALES_ORDERS`.

- **200** con `application/pdf` y `Content-Disposition: attachment; filename=OV-#####.pdf`; `Cache-Control: private, no-store` (no se guarda en cachés intermedias).
- **404** «Orden de venta no encontrada.» si no existe en la compañía o la persona no la puede ver.
- **403** si falta el permiso `sales.view` o el módulo está apagado.

## 6. Mensajes y qué hacer

![Una orden que ya no se puede ver: el mensaje debajo de los botones](frontend/img/r13-app-pdf-no-existe.png)

| Mensaje en la app | Cuándo (HTTP) | Qué hacer |
|---|---|---|
| «El PDF se prepara en el servidor: necesita señal.» | El teléfono no tiene conexión (sin petición) | Buscar señal y volver a tocar el botón |
| «Sin señal: no se pudo preparar el PDF. Inténtelo cuando tenga conexión.» | La conexión se cayó a mitad de la descarga | Repetir cuando haya señal |
| «No se encontró la orden o ya no tiene acceso a ella.» | 404 «Orden de venta no encontrada.» | La orden es de otra compañía, ya no está en su alcance o el enlace es viejo: actualizar la lista |
| «No tiene permiso para ver esta orden.» | 403 | Pedir a un administrador el permiso `sales.view` |
| «Este teléfono no permite compartir archivos desde la aplicación.» | La hoja de compartir no está disponible (sin petición) | Usar «Ver PDF» y compartir desde el visor |
| «No se pudo preparar el PDF. Inténtelo de nuevo.» | Cualquier otro error (500, respuesta que no es un PDF) | Repetir; si sigue, avisar a soporte con el número de la orden |

## 7. Casos frecuentes

- **El cliente dice que el total no cuadra**: el PDF muestra los montos guardados en la orden; si la orden se modificó después, vuelva a compartir el PDF (cada toque trae lo vigente).
- **Quiero mandarlo en inglés**: cambie el idioma de la app a inglés (Perfil) y vuelva a tocar el botón; el documento sale en inglés.
- **No sale el logo**: el logo debe estar subido en Ajustes → Marca (versión para fondo claro) en PNG, JPG o WebP; un logo en SVG no se dibuja en el PDF.
- **No sale la dirección del cliente**: la persona no tiene `clients.read`, o el cliente no tiene dirección física ni postal.

## 8. Notas técnicas

- El documento se dibuja con SkiaSharp (la misma librería que hace las miniaturas de las fotos) en tamaño carta, con la fuente «Teikem Doc Sans» incrustada (un subconjunto latino de Lato, licencia SIL Open Font License; ver `src/Teikem.Infrastructure/Documents/Fonts/LEEME.txt`).
- La app usa `expo-file-system`, `expo-sharing` y `expo-intent-launcher`: **hace falta un APK construido con ellos** (`construir-apk`); un APK anterior no tiene estos módulos.
- Pruebas: `SalesOrderPdfTests` (contenido, idioma, borrador y cancelada, páginas, caracteres raros, nada interno), `SalesOrderPdfSqlTests` (contra SQL Server real), `npm run test:salespdf` en `app-movil` y la verificación visual `scripts/visual-sales-pdf.cjs`.

## 9. Descuento por paquete (Lote 277, 2026-12-30)

Si un renglón de la orden lleva **descuento por paquete** de una oferta ([18 §35](18-ordenes-de-venta.md#35-precio-por-paquete-de-la-oferta-el-descuento-del-renglón-lote-277-2026-12-30)), el PDF lo muestra:

| Parte | Qué muestra |
|---|---|
| Línea | El precio por unidad y el **importe** (cantidad × precio). Debajo, al pie del renglón, **«Descuento por paquete»** con el monto en negativo y **«Neto»** en negritas |
| Totales | Antes del Subtotal, **«Importe»** y **«Descuento por paquete»**. El Subtotal ya es el neto |

- El total del PDF coincide con el de la pantalla: no se recalcula nada.
- Una orden sin descuento sale igual que antes.
- En inglés las etiquetas son «Pack discount» y «Net».
- El correo con la orden ([18 §29](18-ordenes-de-venta.md#29-correo-con-la-orden-al-solicitarla-lote-243)) lleva los mismos renglones.
