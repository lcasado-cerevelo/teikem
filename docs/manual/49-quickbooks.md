# 49 — Facturas a QuickBooks (archivo IIF)

<!-- kemi:staff -->

Lote 225 (2026-11-07) — pedido de vendedores, parte P5. La oficina pasa a **QuickBooks Desktop** las **facturas de venta emitidas** con un archivo **IIF** que Teikem arma, y deja constancia de cuáles ya entraron. No hay conexión directa con QuickBooks: Teikem baja el archivo y la oficina lo importa. La pantalla está en **Contabilidad → Órdenes de venta → pestaña «QuickBooks»** (`/sales-orders?tab=quickbooks`); las cuentas y nombres se configuran en **Sistema → Ajustes → Operación → QuickBooks**. Las facturas salen de la facturación de ventas ([19](19-facturacion.md)) y de la orden ([18](18-ordenes-de-venta.md)).

> Capturas del recorrido del lote 228 (2026-11-07, datos de demostración).

## 1. Quién puede y dónde

- Módulo **Órdenes de venta (`SALES_ORDERS`)**.
- Tres permisos, todos implican `sales.view`; rol **Oficina de ventas** y Admin de compañía los traen:
  - **`sales.quickbooks.view`** — ver las facturas por pasar, «ver datos» y el histórico; recibe el aviso, la cifra del Pulso y la fila de «Necesita tu atención».
  - **`sales.quickbooks.export`** — **Exportar a QuickBooks** y confirmar «Sí, ya están».
  - **`sales.quickbooks.mark`** — **Marcar como en QuickBooks** (una, varias o todas) y quitar la marca.
- La pestaña se ve con **cualquiera** de los tres (quien marca o exporta necesita ver la lista). La lista y el histórico los leen los tres permisos.
- **Ajustes → Operación → QuickBooks**: se leen con `sales.quickbooks.view` o `admin.tenant`; se cambian con **`admin.tenant`**.

## 2. Qué factura se pasa

**Por pasar** = una factura de venta **emitida** (Emitida, Vencida o Pagada; no el borrador ni la anulada) que trae al menos una línea de una orden de venta o su cargo de envío, y que todavía **no tiene la marca «en QuickBooks»**. Una factura de solo transporte (flete) no aparece. Si la misma factura del cliente también trae flete u otros cargos de transporte, esas líneas salen con el código del tipo de cargo (`FREIGHT`, `HANDLING`…) como ítem, que debe existir en QuickBooks como ítem de servicio.

**Una sola marca.** Cada factura tiene una marca «en QuickBooks» (sí o no; con quién y cuándo). **Exportar no la marca**: la marcan quien confirma «Sí, ya están» después de importar, o quien la marca a mano. Exportar saca **siempre todas** las por pasar, hayan salido antes o no.

## 3. Cómo se usa (pantalla)

1. La pestaña **QuickBooks** lista las facturas por pasar: fecha, factura (con sus órdenes), cliente (y su nombre en QuickBooks si es otro), total, **Cliente nuevo** / **Producto nuevo** (con «ver datos») y «Salió el {fecha}» si ya salió en un archivo. Buscador por factura, cliente u orden. Arriba, los **avisos** del servidor y, si aplica, «N de estas ya salieron el {fecha} en un archivo y no se han confirmado. Si ya están en QuickBooks, márquelas; si no, salen otra vez en el próximo archivo.»
2. **Exportar a QuickBooks** (`sales.quickbooks.export`): la ventana dice cuántas facturas salen y su total, y pregunta **«Incluir los clientes y productos nuevos»** (marcado por omisión; desmárquelo si ya los dio de alta a mano en QuickBooks). **Exportar y bajar el archivo** baja `teikem-quickbooks-AAAAMMDD-HHmm.iif`.
3. En la misma pantalla aparece **«¿Ya importaste estas N?»** con la lista marcada. Importe el archivo en QuickBooks (**Archivo → Utilidades → Importar → Archivos IIF**), **desmarque las que QuickBooks no aceptó** (saldrán otra vez en el próximo archivo) y pulse **Sí, ya están (N)**. **Bajar el archivo otra vez** y **Todavía no** también están ahí. Si se sale de la pestaña, las facturas siguen por pasar con «Salió el …».
4. **Marcar como en QuickBooks** (`sales.quickbooks.mark`): casillas + «Marcar como en QuickBooks (N)», la acción de cada fila, o **Marcar todas** (pide confirmación). Úselo cuando ya están en QuickBooks por otro camino.
5. **Ver las ya pasadas** abre el histórico «Ya pasadas a QuickBooks» (factura, cliente, total, **quién** y **cuándo**, último archivo; filtro por el día de la marca y buscador) con **Quitar la marca** (`sales.quickbooks.mark`) para corregir una marca puesta por error: la factura vuelve a «por pasar»; sus clientes y productos **no** vuelven a salir como nuevos.

**Cómo se usa (API)** (`/api/v1/sales-orders/quickbooks`):

| Acción | Llamada | Permiso |
|---|---|---|
| Lista de por pasar (sin paginar) | `GET /` | cualquiera de los tres |
| Exportar | `POST /export` `{ "includeNew": true }` → archivo en base64, nombre y la lista para «¿Ya importaste?» | `sales.quickbooks.export` |
| Confirmar «Sí, ya están» | `POST /confirm` `{ "invoiceIds": ["…"] }` | `sales.quickbooks.export` |
| Marcar a mano | `POST /mark` `{ "invoiceIds": ["…"] }` o `{ "all": true }` | `sales.quickbooks.mark` |
| Quitar la marca | `POST /unmark` `{ "invoiceIds": ["…"] }` | `sales.quickbooks.mark` |
| Histórico (`from`, `to`, `q`, `skip`, `take`) | `GET /history` | cualquiera de los tres |
| Ajustes | `GET /settings` · `PATCH /settings` | view o `admin.tenant` · `admin.tenant` |

![La pestaña QuickBooks: la factura por pasar con «Cliente nuevo», «3 productos nuevos» y «ver datos»](frontend/img/l228-qb-lista.png)
![La pestaña en el tema oscuro](frontend/img/l228-qb-lista-oscuro.png)

![«ver datos»: lo que QuickBooks todavía no tiene del cliente nuevo y de sus productos](frontend/img/l228-qb-ver-datos.png)

![La ventana «Exportar a QuickBooks» con «Incluir los clientes y productos nuevos»](frontend/img/l228-qb-exportar.png)

![«¿Ya importaste estas N?» con la lista marcada, «Bajar el archivo otra vez», «Todavía no» y «Sí, ya están»](frontend/img/l228-qb-ya-importaste.png)

![El histórico «Ya pasadas a QuickBooks» con quién, cuándo, el último archivo y «Quitar la marca»](frontend/img/l228-qb-historico.png)
![El histórico en el tema oscuro](frontend/img/l228-qb-historico-oscuro.png)

![Una factura a la que se le quitó la marca: vuelve a «por pasar» con «Salió el…» y el aviso «N de estas ya salieron…»](frontend/img/l228-qb-ya-salieron.png)

## 4. El archivo

Texto con **tabuladores** y renglones CRLF, en **Windows-1252** (lo que no cabe en esa página sale como «?»), fechas MM/DD/AAAA y montos con punto. En este orden: **productos nuevos** (`!INVITEM`), **clientes nuevos** (`!CUST`) y **facturas** (`!TRNS` / `!SPL` / `!ENDTRNS`).

- **Cada factura cuadra a cero**: la línea principal lleva el total a cuentas por cobrar y cada renglón de venta el ingreso en negativo.
- **El IVU va por componente, si así se configura** (Lote 259): con el mapa **Ítem de impuesto por componente** de Ajustes ([§5](#5-ajustes--operación--quickbooks)), cada factura lleva **una línea de impuesto por ítem de QuickBooks** (p. ej. «Sales Tax Estatal» y «Sales Tax Municipal»), cada una con el monto exacto de su componente, a la cuenta de impuesto. **Sin el mapa** (o para un componente sin ítem) el IVU va como siempre: **una sola línea por factura** con el ítem del IVU de Ajustes. En los dos casos la suma de las líneas de impuesto es **exactamente** el IVU de la factura en Teikem y QuickBooks no lo recalcula. Detalle en [§4.1](#41-el-ivu-por-componente-lote-259). Cada línea lleva su Y/N de gravable.
- **El cargo de envío** sale con el ítem de envío de Ajustes.
- **Los kits no viajan como ítem**: cada línea de kit sale **desglosada por componente** (la foto de componentes de la orden; si no la tiene, la receta del catálogo), con el monto **prorrateado** por precio de lista × cantidad por kit y **cerrado al centavo** (ejemplo: OFERTA1 × 2 = 83.88 → 70.46 + 13.42). Sin precios de lista, a partes iguales.
- **Nombres limpios**: tabuladores y saltos de línea → espacio; comillas dobles → simples; en nombres de cliente e ítem, los dos puntos → guion (en QuickBooks «A:B» es un subcliente o subítem); las cuentas conservan los dos puntos («Sales:Monitors»).
- **Ítem = SKU de Teikem.** El archivo usa el SKU como nombre del ítem: en QuickBooks el ítem debe llamarse **exactamente igual** (QuickBooks conserva el historial al renombrar).
- **Cliente en QuickBooks** = el campo «Código QuickBooks» de la migración (el nombre exacto del cliente en QuickBooks) o, si no lo tiene, el nombre del negocio. Un cliente con ese campo **nunca es nuevo**. En el cliente nuevo: número de cliente de Teikem en la nota, razón social como empresa, SURI como número de reventa, dirección postal como «facturar a» y física como «enviar a».
- **Términos**: cada término de pago del cliente (`NET30`…) se traduce al nombre que tenga en QuickBooks (Ajustes). Sin nombre, la factura sale **sin término** y la lista avisa.
- **Clientes y productos «nuevos»** = los de esas facturas que nunca se marcaron ni confirmaron. Los que ya se pasaron no vuelven a salir.

**Avisos que da la lista (no bloquean):**
- `El nombre del cliente «{nombre}» pasa de 41 caracteres: QuickBooks no lo acepta como nombre de cliente.`
- `El SKU «{sku}» pasa de 31 caracteres: QuickBooks no lo acepta como nombre de ítem.`
- `El término «{código}» no tiene nombre en QuickBooks (Ajustes → Operación → QuickBooks): esas facturas salen sin término.`
- `La factura {número} lleva IVU sin desglose por componente (IVU manual o sin tasa conocida): ese IVU sale completo con el ítem «{ítem}».` (solo con el mapa por componente; ver §4.1)

### 4.1 El IVU por componente (Lote 259)

Teikem guarda en cada línea de la factura su tasa (p. ej. `IVU` 11.5 % = estatal `STATE` 10.5 % + municipal `CITY` 1 %), el porcentaje que de verdad cobró y su IVU. Con el mapa de Ajustes, al exportar se reparte el IVU de cada factura así:

- **Las líneas con IVU se agrupan por tasa y porcentaje cobrado.** Si cobró la tasa completa, el IVU se reparte entre todos sus componentes según su porcentaje (10.5 / 11.5 al estatal, 1 / 11.5 al municipal). Si cobró menos (cliente con exención parcial, p. ej. del municipal, o un período de exención que exime solo una parte, p. ej. el estatal: Lote 275), se deduce qué componentes quedaron exentos y el IVU va solo a los demás.
- **El IVU del envío** (la línea del envío no guarda tasa) se reparte con la tasa de los productos **cuando todas las líneas de producto con IVU usan la misma tasa y el mismo porcentaje** (lo normal). Si la factura mezcla tasas o porcentajes, el IVU del envío va completo con el ítem del IVU. Tampoco se reparte cuando ese porcentaje es el que dejó un **período de exención parcial** de producto (Lote 275): el envío paga su IVU completo y sale con el ítem del IVU, sin desglose.
- **Cada componente va a su ítem**; si dos componentes tienen el **mismo ítem**, salen en **una sola línea** con la suma. Un componente **sin ítem** va en la línea del ítem del IVU. Un componente al 0 % (p. ej. «Out of State») no lleva monto y **no genera línea**.
- **Centavos**: el reparto se hace con 6 decimales y se redondea a centavos sobre el IVU de la factura (los centavos que sobran van a los componentes con mayor fracción): no se pierde ni se inventa un centavo. Ejemplo: 30.00 de producto + 5.00 de envío al 11.5 % = IVU 3.45 + 0.58 = **4.03** → «Sales Tax Estatal» **3.68** y «Sales Tax Municipal» **0.35**.
- **Sin desglose**: el IVU que no se puede repartir por componente sale **completo con el ítem del IVU** (y la lista avisa con el mensaje de arriba): una línea con **IVU manual** (modificación de la orden), una línea **sin tasa** o con una tasa sin componentes, una exención parcial que no se puede deducir, o una factura cuyas líneas no suman su IVU (factura vieja o armada a mano).
- **IVU 0** (factura exenta): no hay líneas de impuesto, como siempre.
- **Quitar el mapa** (dejar vacíos todos los ítems) devuelve el archivo a como era antes, byte por byte.

En QuickBooks tienen que existir los ítems de impuesto con **el mismo nombre** (p. ej. «Sales Tax Estatal» 10.5 % y «Sales Tax Municipal» 1 %). Pendiente: probar la importación de una factura con dos líneas de impuesto contra el QuickBooks Desktop real de la compañía (anotado en las decisiones del Lote 259).

## 5. Ajustes → Operación → QuickBooks

Vacío = valor por omisión.

| Campo | Qué es | Por omisión | Límite |
|---|---|---|---|
| Cuenta por cobrar | Cuenta de cuentas por cobrar | `Accounts Receivable` | 159 |
| Cuenta de ventas | Una sola por compañía (sin cuenta por categoría) | `Sales` | 159 |
| Cuenta de costo | Para productos nuevos | `Cost of Goods Sold` | 159 |
| Cuenta de inventario | Para productos nuevos | `Inventory Asset` | 159 |
| Cuenta de impuesto | Donde cae el IVU | `Sales Tax Payable` | 159 |
| Ítem del IVU | Nombre del ítem de impuesto | `IVU` | 31 |
| Ítem del envío | Nombre del ítem del cargo de envío | `Shipping` | 31 |
| Términos de pago | Tabla: término de Teikem → nombre en QuickBooks (un nombre vacío quita el término del mapa) | — | 31 |
| Ítem de impuesto por componente | Tabla (Lote 259): cada componente de IVU de las tasas de la compañía (nombre, porcentaje y código, p. ej. «IVU estatal 10.5 % `STATE`») → nombre exacto del ítem de impuesto en QuickBooks. Un nombre vacío quita la fila (ese componente va en la línea del ítem del IVU). Sin componentes, la tabla no sale | — (sin mapa: una sola línea de IVU) | 31 |

El aviso diario «Facturas por pasar a QuickBooks» sale a las **07:00** de la compañía por el trabajo programado `SALES_QUICKBOOKS_PENDING` (la hora se cambia en Sistema → Trabajos programados), **uno al día y solo si hay algo**. A quién y por qué canal (campana, correo) lo dice una **regla de aviso** que arma el administrador en Sistema → Reglas de aviso: no se siembra ninguna. En el Pulso, la cifra «Facturas por pasar a QuickBooks» del panel Ventas y la fila de «Necesita tu atención» (en rojo si la más vieja pasa de 7 días) salen solas para quien tiene `sales.quickbooks.view`.

![Ajustes → Operación → QuickBooks](frontend/img/l228-ajustes-quickbooks.png)

![Ítem de impuesto por componente (Lote 259): cada componente de IVU con su ítem de impuesto en QuickBooks](frontend/img/l259-ajustes-qb-ivu.png)

![Ítem de impuesto por componente en el tema oscuro](frontend/img/l259-ajustes-qb-ivu-es-oscuro.png)

![Ítem de impuesto por componente en el teléfono (360 px)](frontend/img/l259-ajustes-qb-ivu-movil.png)

## 6. Antes de la primera exportación

- **Productos que ya existen en QuickBooks**: los productos migrados no tienen la marca de «ya mandado» y la primera exportación los traería a todos como «Producto nuevo». Soporte los marca como ya mandados con el script de datos de la compañía (`QuickBooksSentAt`); los clientes migrados ya cuentan como mandados por su «Código QuickBooks».
- **Renombrar ítems en QuickBooks**: los ítems de QuickBooks que no se llamen como el SKU de Teikem hay que renombrarlos antes (confirmar contra la lista de ítems de QuickBooks y los SKU reales). Ejemplos del análisis, por confirmar: `NECH 1001` (y `NECH 1002` a `1004`, si aplica), `24081028` → `24-081028`, `24083225` → `24-083225`, `PD-23-36-45gms15/10` → `PD-23-36/15/10`, y los ítems `PD-23-36-45gms3/50` y `Boost Immune` al SKU que tengan en Teikem.
- Recomendación: la **primera exportación sin «Incluir los clientes y productos nuevos»** (`includeNew: false`) hasta confirmar los nombres.
- Ajustes → QuickBooks con las **cuentas reales**, el ítem de IVU y los **términos** (`NET15`, `NET20`, `NET30`, `NET45`, `COD`…).
- Para que la factura en QuickBooks muestre el **IVU estatal y el municipal por separado**: cree en QuickBooks un ítem de impuesto por componente (p. ej. «Sales Tax Estatal» 10.5 % y «Sales Tax Municipal» 1 %) y escriba esos nombres en **Ítem de impuesto por componente** (§5).

## 7. Validaciones y mensajes

| Situación | Regla | Mensaje exacto | HTTP |
|---|---|---|---|
| Exportar sin nada por pasar | — | `No hay facturas por pasar a QuickBooks.` | 422 |
| Marcar o confirmar sin facturas | `invoiceIds` o `all` | `Indique las facturas (invoiceIds) o pida todas (all = true).` | 400 (`invoiceIds`) |
| Más de 1000 en una llamada | Usar «todas» | `No se pueden marcar más de 1000 facturas en una sola llamada; use «todas».` | 400 |
| Una factura que no existe o no es de venta emitida | — | `Alguna de las facturas indicadas no existe o no es una factura de venta emitida.` | 400 |
| Confirmar una que nunca salió en un archivo | Se marca a mano | `La factura {número} no ha salido en ningún archivo de QuickBooks; para marcarla a mano use «Marcar como en QuickBooks».` | 422 |
| Sin cuerpo | — | `El cuerpo de la solicitud es obligatorio.` | 400 |
| Ajustes: cuenta larga | Hasta 159 | `El nombre de una cuenta de QuickBooks no puede pasar de 159 caracteres.` | 400 |
| Ajustes: ítem largo | Hasta 31 | `El nombre de un ítem de QuickBooks no puede pasar de 31 caracteres.` | 400 |
| Ajustes: término largo | Hasta 31 | `El nombre de un término de QuickBooks no puede pasar de 31 caracteres.` | 400 |
| Ajustes: término que no existe | Del catálogo de términos de pago | `El término de pago «{código}» no existe en el catálogo de términos de pago.` | 400 (`terms`) |
| Ajustes: componente de IVU que no existe (Lote 259) | De los componentes de las tasas de la compañía | `El componente de IVU «{código}» no existe en las tasas de impuesto de la compañía (Contabilidad → Impuestos → Tasas).` | 400 (`taxComponentItems`) |
| Ajustes: ítem de impuesto por componente largo (Lote 259) | Hasta 31 | `El nombre de un ítem de QuickBooks no puede pasar de 31 caracteres.` | 400 (`taxComponentItems`) |
| Ajustes: el mapa por componente no cabe (Lote 259) | Hasta 2000 caracteres guardados | `El mapa de ítems de impuesto por componente es demasiado largo: quite algún componente o acorte los nombres.` | 400 (`taxComponentItems`) |
| Ver, exportar o marcar sin el permiso | — | `Falta el permiso 'sales.quickbooks.view'.` (o `export` / `mark` / `admin.tenant`) | 403 |
| Módulo apagado | — | `El módulo 'SALES_ORDERS' no está habilitado para esta compañía.` | 403 |

## 8. Estatus de una factura frente a QuickBooks

No es un estatus del motor: son dos datos de la factura, `QuickBooksExportedAt` (cuándo salió en un archivo por última vez) y la **marca** `QuickBooksAt` / `QuickBooksBy` (cuándo y quién la dio por pasada).

| De → a | Quién | Qué valida | Efectos | Qué bloquea |
|---|---|---|---|---|
| Por pasar → Salió en un archivo (**Exportar**) | `sales.quickbooks.export` | Que haya facturas por pasar | Anota la fecha del archivo en cada factura (queda en la bitácora de la factura); no marca | Nada: sigue por pasar y sale otra vez en el próximo archivo |
| Salió en un archivo → **En QuickBooks** (**Sí, ya están**) | `sales.quickbooks.export` | Que cada una haya salido en algún archivo | Marca (quién y cuándo); sus clientes y productos quedan como ya mandados | Deja de salir en archivos y de contar como «por pasar» |
| Por pasar → **En QuickBooks** (**Marcar** a mano, una, varias o todas) | `sales.quickbooks.mark` | Que sean facturas de venta emitidas; hasta 1000 por llamada, o `all` | Igual que la anterior | Igual |
| En QuickBooks → Por pasar (**Quitar la marca**) | `sales.quickbooks.mark` | Que sean facturas de venta emitidas | Vuelve a la lista; los clientes y productos **no** vuelven a «nuevos» | — |

Una factura **Anulada** o en **Borrador** no aparece; una **Pagada** o **Vencida** sí.

## 9. Preguntas frecuentes del módulo

- **No veo la pestaña QuickBooks.** Hace falta alguno de `sales.quickbooks.view`, `.mark` o `.export` y el módulo Órdenes de venta encendido.
- **Exporté, importé y las facturas siguen en la lista.** Es lo esperado: exportar no marca. Pulse **Sí, ya están** en «¿Ya importaste estas N?» o márquelas a mano. Si ya se salió de esa pantalla, use **Marcar como en QuickBooks**.
- **QuickBooks rechazó algunas facturas.** Desmárquelas en «¿Ya importaste estas N?» y confirme el resto: las desmarcadas salen en el próximo archivo. Revise primero que sus ítems se llamen como el SKU y que los términos tengan nombre.
- **Una factura que ya pasé me volvió a salir como «ya salió el …».** Salió en un archivo y no se confirmó. Si ya está en QuickBooks, márquela.
- **El cliente sale como «nuevo» y ya existe en QuickBooks.** Llénele el campo «Código QuickBooks» con el nombre exacto del cliente en QuickBooks (los clientes con ese campo nunca son nuevos) o desmarque «Incluir los clientes y productos nuevos».
- **La factura salió sin término.** El término del cliente no tiene nombre en QuickBooks: agréguelo en Ajustes → QuickBooks → Términos de pago.
- **En QuickBooks el IVU sale en una sola línea y quiero el estatal y el municipal separados.** Llene **Ítem de impuesto por componente** en Ajustes → QuickBooks con los nombres exactos de los ítems de impuesto de QuickBooks (Lote 259). Las facturas que ya se importaron no cambian: aplica a los próximos archivos.
- **Configuré el mapa y una factura salió con la línea del ítem del IVU.** Esa factura trae IVU manual, una línea sin tasa o mezcla tasas en el envío (la lista lo avisa), o un componente sin ítem en el mapa. El total de impuestos sigue siendo el de Teikem.

Los mensajes están en la [FAQ](faq.md#lote-225--quickbooks-archivo-iif).

## 10. Para soporte

- Columnas `Invoice.QuickBooksAt`, `QuickBooksBy`, `QuickBooksExportedAt` (índice filtrado `IX_Invoice_QuickBooksPending`), `Client.QuickBooksSentAt`, `Product.QuickBooksSentAt` y las de `Tenant` (`QuickBooksReceivableAccount`, `…SalesAccount`, `…CostAccount`, `…InventoryAccount`, `…TaxAccount`, `QuickBooksTaxItem`, `QuickBooksShippingItem`, `QuickBooksTermsJson`) y los tres permisos: sección «2026-11-07 — Lote 225» de `Diseño/logistica-db-update.sql` (marca `L225_SALES_QUICKBOOKS` para los roles clonados de Admin de compañía y Oficina de ventas).
- Lote 259: `Tenant.QuickBooksTaxItemsJson` (`NVARCHAR(2000)`, JSON código del componente → ítem de impuesto, p. ej. `{"CITY":"Sales Tax Municipal","STATE":"Sales Tax Estatal"}`; NULL = sin mapa), sección «2026-12-08 — Lote 259» de `Diseño/logistica-db-update.sql`. API: `GET`/`PATCH /api/v1/sales-orders/quickbooks/settings`, campo `taxComponentItems` (en la respuesta, lista de `{ code, name, percent, quickBooksItem }`; en el cambio, objeto `{ "STATE": "Sales Tax Estatal", "CITY": "" }`, los que no vienen no cambian). El reparto vive en `QuickBooksTaxSplitRules` (Infrastructure/Tax) y las líneas en `QuickBooksIifWriter.TaxLines`.
- El archivo viaja en JSON (base64) junto con la lista para «¿Ya importaste estas N?»; exportar anota `QuickBooksExportedAt` y nunca marca.
- «Ver datos» muestra el cliente y el producto **como saldrán en el archivo** (`quickBooksCustomer`, `quickBooksName`). La marca «cliente nuevo / producto nuevo» está en la lista de QuickBooks (por factura), no en la orden de venta.

## 11. El descuento por paquete en el archivo (Lote 277, 2026-12-30)

Una factura con **descuento por paquete** de una oferta ([19 §7](19-facturacion.md#7-descuento-por-paquete-en-la-factura-y-en-la-nota-de-crédito-lote-277-2026-12-30)) sale en el archivo con **un renglón de descuento aparte**, justo después del renglón de su producto. Una factura sin descuento sale **idéntica a antes**.

**Cómo sale el renglón de descuento:**

| Columna | Valor |
|---|---|
| `ACCNT` | La **Cuenta de descuentos** de Ajustes; si está vacía, la cuenta de ventas |
| `AMOUNT` | El descuento, en **positivo** (le resta al ingreso) |
| `MEMO` | La descripción del producto |
| `QNTY` | Vacía |
| `PRICE` | El descuento en negativo |
| `INVITEM` | El **Ítem de descuento** de Ajustes (por omisión `Discount`) |
| `TAXABLE` | Igual que su producto |

**Ejemplo.** Factura FAC-00001: 7 guantes a $2.00 con descuento de $2.00, una gasa a $3.00 e IVU de $1.73. Total $16.73 (columnas separadas por tabulador; aquí con « | » para leerlas):

```
TRNS |  | INVOICE | 12/30/2026 | Accounts Receivable | Farmacia Central | 16.73 | FAC-00001 | OV-00012 | N | N | Y |  |
SPL  |  | INVOICE | 12/30/2026 | Sales |  | -14.00 | FAC-00001 | Guantes | N | -7 | 2.00 | MED-1 | Y |
SPL  |  | INVOICE | 12/30/2026 | Sales |  | 2.00 | FAC-00001 | Guantes | N |  | -2.00 | Discount | Y |
SPL  |  | INVOICE | 12/30/2026 | Sales |  | -3.00 | FAC-00001 | Gasa | N | -1 | 3.00 | MED-2 | Y |
SPL  |  | INVOICE | 12/30/2026 | Sales Tax Payable |  | -1.73 | FAC-00001 | IVU | N |  |  | IVU | N | AUTOSTAX
ENDTRNS
```

- **El total del archivo es el de la factura**: la factura sigue cuadrando a cero.
- El descuento va a centavos. Si no llega a un centavo, no hay renglón de descuento.
- **Los kits** no llevan precio por paquete.
- **El ítem de descuento se crea solo.** Si alguna factura del archivo lleva descuento y QuickBooks todavía no tiene ese ítem, el archivo lo crea (tipo Descuento, `DISC`) junto con los productos nuevos, con «Incluir los clientes y productos nuevos» marcado. Teikem recuerda con qué nombre salió: si en Ajustes le cambian el nombre, el archivo siguiente crea el nuevo.

**Ajustes nuevos** (Sistema → Ajustes → Operación → QuickBooks, bloque **Ítems**; se cambian con `admin.tenant`):

| Campo | Qué es | Por omisión | Límite |
|---|---|---|---|
| Ítem de descuento | Nombre del ítem de tipo Descuento con que sale el renglón | `Discount` | 31 |
| Cuenta de descuentos | La cuenta del renglón de descuento | La cuenta de ventas | 159 |

Debajo de los campos dice: «El descuento por paquete de una oferta sale en la factura de QuickBooks como un renglón aparte, con este ítem y esta cuenta. Ítem vacío = Discount; cuenta vacía = la cuenta de ventas.».

![Ajustes de QuickBooks, bloque Ítems: «Ítem de descuento» Discount y «Cuenta de descuentos» Sales](frontend/img/precio-paquete-pedido-quickbooks-es-escritorio.png)

| Situación | Mensaje exacto | HTTP |
|---|---|---|
| Ítem de descuento largo | `El nombre de un ítem de QuickBooks no puede pasar de 31 caracteres.` | 400 (`discountItem`) |
| Cuenta de descuentos larga | `El nombre de una cuenta de QuickBooks no puede pasar de 159 caracteres.` | 400 (`discountAccount`) |

**Antes de la primera factura con descuento.** Si QuickBooks ya tiene un ítem de descuento con otro nombre, escríbalo en **Ítem de descuento**; si quiere los descuentos en una cuenta aparte, escríbala en **Cuenta de descuentos**.

**Pendiente.** La importación del archivo con el renglón de descuento **no se ha probado en un QuickBooks real**: pruébela con una factura antes de usarla en la operación (anotado en las decisiones del Lote 277).
