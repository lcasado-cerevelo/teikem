# Empaques del producto, venta por paquete y precio por paquete en ofertas — diseño

**Fecha:** 2026-12-29 (parte 4 agregada el 2026-12-30) · **Estado:** construido el 2026-12-30 en el tronco: partes 1 (Lote 274), 2 (Lote 276), 4 (Lote 275) y 3 (Lote 277); ver los documentos de decisiones.

Este documento recoge lo que Luis decidió y lo que hay que resolver antes de construir. Lo marcado **DECIDIDO** viene de Luis y no se
reabre. Lo marcado **PROPUESTA** es de quien escribió el diseño (nombres de columnas, forma de las pantallas) y se puede ajustar al
construir. **No quedan preguntas pendientes para Luis**: las que había se cerraron el mismo día y están en 4.3, 4.5 y 5.5. La única
revisión técnica que falta antes de la parte 3 es el formato del descuento hacia QuickBooks (5.3).

## 1. Qué problema resuelve

Hoy el producto tiene **un solo empaque** (`Product.PackUomLookupId` + `Product.PackQty`, 2026-10-09) que sirve para todo: recibo, conteo y
despacho. Y la casilla **«Se vende solo por paquete»** (`Product.SellByPack`, 2026-12-15) está amarrada a ese mismo empaque. Eso mezcla
tres cosas que no son lo mismo:

- cómo llega la mercancía (por paleta, por caja…),
- cómo se guarda y se cuenta,
- cómo sale del almacén,

y además mezcla la operación del almacén con una regla comercial (en qué múltiplos se vende). Un producto que se recibe por unidad y se
despacha por paleta, o que se recibe en caja de 24 y se vende de 6 en 6, hoy no se puede describir.

Son **tres piezas** que se pueden entregar por separado (más una cuarta, la exención temporal del IVU por componente, agregada el
2026-12-30: sección 5 bis), en este orden:

1. **Empaques del producto**: recibo, almacenaje y despacho.
2. **Venta por paquete en las listas de precios** (sale del producto).
3. **Precio por paquete en la oferta**, con descuento por renglón en el pedido y la factura.

Lo que **no cambia** en ninguna de las tres: el inventario se lleva **siempre en la unidad base** del producto y el precio es **siempre
por unidad base**. Los empaques son para capturar y mostrar; nada se convierte en el ledger.

## 2. Cómo está hoy (para quien construye)

| Qué | Dónde |
|---|---|
| Empaque único y casilla de venta | `src/Teikem.Domain/Wms/Product.cs` (`PackUomLookupId`, `PackQty`, `SellByPack`), reglas en `Wms/ProductRules.cs`, `CK_Product_Pack` |
| Regla de múltiplos en la venta | `src/Teikem.Domain/Sales/SalesPackRules.cs` (`IsMultiple`, `ValidateMultiple`, `Step`, mensaje `NotMultiple`) |
| Dónde se aplica la regla | `SalesOrderService.cs`, `.Own.cs`, `.Request.cs`, `.Changes.cs`, `.PendingConfirm.cs`, `SalesCatalogService.cs`, `SalesOfflineSyncService.cs` |
| Alta, edición, importación y exportación del producto | `ProductService.cs`, `ProductImport.cs`, `ProductImportRows.cs`, `EntityOutput.cs`, `ProductContracts.cs`, `Analytics/ProductDataSource.cs` |
| Sincronización al aparato | `SyncService.cs`; `app-almacen/src/kernel/sync/download.ts` |
| Web | `web-app/src/features/warehouse/ProductEditorModal.tsx`, `ProductListScreen.tsx`, `CountLineModals.tsx` (calculadora); pedido guiado `features/sales/wizard/ProductsStep.tsx` y `wizardRules.ts` |
| App del vendedor | `app-movil/src/utils/salesOrderRules.ts`, `offlineSalesRules.ts`, `ownOrderRules.ts`, `components/sales/ProductsStep.tsx`, `OwnOrderActions.tsx` |
| Listas de precios | `src/Teikem.Domain/Sales/PriceLists.cs` (`PriceList`, `PriceListItem` con `Price`, `AllowSellerAdjust`, `MinPrice`) |
| Ofertas | `src/Teikem.Domain/Sales/Offers.cs` (`Offer`, `OfferItem` con `Price`, `PriceText`, `FinePrint`, `Highlight`) |
| Resolución del precio | `OfferRules` en `Offers.cs` (≈ líneas 318–355) y `PriceListRules.Resolve` en `PriceLists.cs` |
| Renglón del pedido | `SalesOrderLine` en `Sales/SalesEntities.cs`: `QtyOrdered`, `UnitPrice`, impuesto, `PriceSource`, `PriceListId`, `OfferId`, `ResolvedUnitPrice`. **No tiene descuento.** |
| Renglón de la factura | `InvoiceLine` en `Billing/BillingEntities.cs`: `Quantity`, `UnitAmount`, impuesto. **No tiene descuento.** |
| Nota de crédito y devolución | `Billing/CreditNotes.cs` (`CreditNoteLine`: `Quantity`, `UnitAmount`), `Sales/SalesReturns.cs`, `SalesReturnService.cs` |
| QuickBooks | `QuickBooksService.cs` (`ToIif`): cada renglón sale como `QuickBooksInvoiceLine(item, descripción, Quantity, UnitAmount, taxable)`; un kit sale con sus piezas |
| Pruebas actuales | `ProductPackTests`, `SalesPackRulesTests`, `SalesPackSqlTests`, `web-app/e2e/venta-por-paquete.spec.ts` |
| Manual | `docs/manual/06-inventario-y-almacen.md` § «Empaque del producto»; capítulos 18 (órdenes de venta), 47 (precios y ofertas), 48 (pedido guiado), 45 (app móvil) |

**Cómo se elige hoy el precio de un renglón** (importa para las partes 2 y 3): entre la lista del cliente, la lista de la cadena, la mejor
oferta vigente y la lista general, **gana el precio más bajo**; en empate gana el primero en ese orden. Si el producto no está en ninguna,
se usa `Product.SalePrice` (origen `PRODUCT`). El origen queda copiado en el renglón (`PriceSource`).

## 3. Parte 1 — Empaques del producto

### 3.1 Decidido

- **DECIDIDO** — El producto tiene **tres empaques**: **Recibo** (*Receiving*), **Almacenaje** (*Storage*) y **Despacho** (*Dispatch*). Cada uno
  es una unidad de empaque (Caja, Paleta, Paquete…) más cuántas unidades base trae. Los tres son **opcionales**.
- **DECIDIDO** — Son **independientes**: no hay jerarquía ni herencia. Cada uno vale lo que tenga escrito y **vacío significa «por unidad»**
  (la unidad base del producto). Ninguno se deshabilita por otro; quitar uno no borra los demás. (Se descartó la jerarquía porque obligaba a
  declarar cómo se recibe un producto que se recibe por unidad y se despacha por paleta.)
- **DECIDIDO** — Casilla **«Mismo empaque para recibo, almacenaje y despacho»** (*Same packaging for receiving, storage and dispatch*),
  **marcada por omisión**:
  - **marcada**: se ve **un solo renglón** (como hoy) y lo que se escriba vale para los tres; cambiarlo cambia los tres juntos;
  - **desmarcada**: se abren los **tres renglones**, cada uno por su cuenta.
- **DECIDIDO** — Van en un **bloque propio** de la ficha del producto (**Packaging**), separado del resto de los datos, para que no se
  confundan.
- **DECIDIDO** — Se permite la **misma unidad con distinta cantidad** entre renglones (recibo en caja de 24, despacho en caja de 6).
- **DECIDIDO** — No se exige que un empaque sea múltiplo de otro.
- **DECIDIDO** — Los productos que **ya existen** conservan su comportamiento: su empaque actual pasa a valer para los tres (casilla marcada).

### 3.2 Los casos

| Caso | Receiving | Storage | Dispatch | Se recibe | Se cuenta | Se despacha |
|---|---|---|---|---|---|---|
| Todo por unidad | vacío | vacío | vacío | unidad | unidad | unidad |
| Un empaque para todo (casilla marcada) | Caja de 12 | Caja de 12 | Caja de 12 | caja | caja | caja |
| Recibo por unidad, despacho por paleta | vacío | vacío | Paleta de 480 | unidad | unidad | paleta |
| Recibo por caja, guardo y despacho suelto | Caja de 12 | vacío | vacío | caja | unidad | unidad |
| Recibo y despacho por caja, guardo suelto | Caja de 12 | vacío | Caja de 12 | caja | **unidad** | caja |
| Tres distintos | Paleta de 480 | Caja de 12 | Paquete de 6 | paleta | caja | paquete |

«Se recibe / se cuenta / se despacha» significa: es el empaque que la pantalla ofrece para capturar y con el que muestra el equivalente.
**Capturar en unidades siempre se puede.**

### 3.3 Cuál se usa en cada sitio

| Empaque | Dónde aplica |
|---|---|
| Receiving | Recibo (web y aparato): captura por empaque |
| Storage | Conteo (calculadora, en unidades o en el empaque), columna **Pack** y equivalente del disponible en la lista de productos, transferencias y ajustes si muestran empaque |
| Dispatch | Recolección y despacho (web y aparato), aviso de salida, documentos de despacho, y la ayuda de captura del pedido cuando el producto **no** tiene regla de venta por paquete |

Quien construya debe **recorrer cada uso de `PackQty`/`PackUom`** (lista de la sección 2) y decidir con esta tabla cuál de los tres
corresponde; si un uso no encaja claramente, se le pregunta a Luis. `OfferFlyerService.cs` también lee el empaque: revisar para qué.

### 3.4 Datos (PROPUESTA)

- `Product.PackUomLookupId` / `PackQty` se **quedan** y pasan a ser el empaque de **recibo**.
- Columnas nuevas, las cuatro opcionales: `StoragePackUomLookupId` / `StoragePackQty` y `DispatchPackUomLookupId` / `DispatchPackQty`,
  cada par con su `CHECK` «ambos o ninguno» y cantidad > 0, como `CK_Product_Pack`.
- La casilla **no se guarda**: al abrir la ficha está marcada si los tres pares son iguales (incluido los tres vacíos). Al guardar con la
  casilla marcada, el servidor escribe el mismo valor en los tres.
- **Compatibilidad del API**: `packUom`/`packQty` siguen existiendo. Un cliente viejo (un APK anterior, una importación con la plantilla
  vieja) que manda solo esos dos **sin** los campos nuevos fija los tres iguales. Los campos nuevos (`storagePackUom`, `storagePackQty`,
  `dispatchPackUom`, `dispatchPackQty` y sus `clear…`) son opcionales.
- **Datos existentes**: en la misma sección de `Diseño/logistica-db-update.sql` que crea las columnas, copiar `PackUomLookupId`/`PackQty` a
  los dos pares nuevos **solo al crearlas** (para que volver a correr el script no pise lo que alguien haya vaciado a propósito).
- Importación y exportación de productos, vistas e indicadores (`ProductDataSource`), y la sincronización del aparato llevan los campos nuevos.

### 3.5 Validaciones

Las mismas de hoy, por cada renglón, con su campo en el error (mensajes en español e inglés; redactarlos al construir a partir de los
actuales de `ProductRules`): unidades ≤ 0 o con más de 3 decimales; cantidad sin unidad; unidad sin cantidad; empaque igual a la unidad base;
código de unidad inexistente.

### 3.6 Pantalla

Bloque **Packaging** en *New / Edit product*: la casilla arriba; con la casilla marcada, un renglón (unidad + unidades por empaque); desmarcada,
tres renglones rotulados **Receiving**, **Storage** y **Dispatch**. Un texto corto bajo cada renglón vacío: «Por unidad». Al desmarcar, los tres
renglones arrancan con el valor que tenía el renglón único. La casilla «Se vende solo por paquete» **sale de este bloque** (parte 2).

## 4. Parte 2 — Venta por paquete en los precios

### 4.1 Decidido

- **DECIDIDO** — «Se vende solo por paquete» es una **regla comercial**, no del almacén: **sale de la ficha de empaques** y va con los
  **precios**. Vender no es lo mismo que despachar.
- **DECIDIDO** — Lleva **su propia cantidad** («un paquete son 6 unidades»), que **no depende** de ningún empaque del producto. Así un producto
  que llega suelto y se vende de 6 en 6 no necesita empaque de recibo.
- **DECIDIDO** — Vive en la **lista de precios**: la lista general dice la regla para todos y la lista del cliente puede cambiarla.
- **DECIDIDO** — Solo aplica a la **venta**. Una venta **sin** la regla y un **aviso de salida** se despachan normal (el empaque de despacho es
  solo ayuda de captura).
- **DECIDIDO** — El precio **sigue siendo por unidad**: paquete de 6 a $2.00 la unidad = $12.00.
- **DECIDIDO** — En el pedido, cuando el producto se vende solo por paquete, hay **dos casillas amarradas**: **Packs** y **Units**. Escribir 2
  paquetes pone 12 unidades y al revés. **Units** solo acepta múltiplos del paquete. Arranca en 1 paquete (6 unidades) con su precio por unidad.

### 4.2 Datos (PROPUESTA)

- `PriceListItem.SellByPack` (bit) y `PriceListItem.SalePackQty` (decimal(18,3), obligatorio y > 0 si la casilla está encendida; NULL si no).
- La regla de un renglón del pedido sale **del mismo sitio de donde salió su precio** (`PriceSource`): la línea de lista que ganó.
- `SalesPackRules` se queda igual (múltiplos, paso del + / −, mensaje); cambia de dónde recibe `sellByPack` y la cantidad del paquete.
- El catálogo del pedido (web, app del vendedor con y sin conexión, portal) entrega la regla **ya resuelta por cliente** junto al precio.

### 4.3 Dónde vive la regla (cerrado con Luis)

- **DECIDIDO** — Un producto que se vende **siempre tiene un precio**: el de su ficha (`Product.SalePrice`) o el de una lista. **La regla de
  venta por paquete va con el precio, esté donde esté.** Por eso el precio de la ficha del producto lleva también su regla
  (`Product.SellByPack` se queda, ahora junto al precio de venta, con una `SalePackQty` propia que ya no depende del empaque), y cada renglón
  de lista lleva la suya.
- **DECIDIDO** — La **lista de la cadena** se comporta igual que la del cliente.
- **DECIDIDO** — **La regla sale de donde sale el precio.** Si gana el precio de la lista general y esa lista exige paquete de 6, el renglón
  se pide de 6 en 6 aunque la lista del cliente no lo exija. Sin excepciones.

### 4.4 Paso de los datos de hoy

Todo producto con `SellByPack = 1` conserva la regla con `SalePackQty = PackQty` (donde quede según el punto 1 de arriba): nadie nota el cambio.
`web-app/e2e/venta-por-paquete.spec.ts` y las pruebas de `SalesPack*` se adaptan, no se borran.

### 4.5 ¿El precio más bajo o el precio propio? (ajuste por cliente y por cadena)

**DECIDIDO** — Para no complicar la resolución del precio, la regla general sigue siendo **«gana el precio más bajo»** (por unidad), y se
agrega **un ajuste en el cliente y otro en la cadena** que dice cuál precio se le da:

| Ajuste | Qué hace |
|---|---|
| **Precio más bajo** (*Lowest price*) — por omisión | como hoy: entre su lista, la de la cadena, la oferta vigente y la lista general, gana el más bajo |
| **Precio del cliente** / **Precio de la cadena** (*Client price* / *Chain price*) | si el producto está en **su** lista, se usa ese precio (y su regla de paquete) **aunque haya otro más bajo o una oferta vigente** |

Orden en que se resuelve un producto para un cliente (PROPUESTA, sigue el orden de preferencia que ya usa el código):

1. Si el **cliente** está en «Precio del cliente» y el producto está en su lista vigente → ese precio. Fin.
2. Si no, y su **cadena** está en «Precio de la cadena» y el producto está en la lista vigente de la cadena → ese precio. Fin.
3. Si no → el más bajo entre todos los que apliquen (lista del cliente, de la cadena, mejor oferta, lista general); en empate, en ese orden.
4. Si no está en ninguna → el precio de la ficha del producto.

- El ajuste solo cambia algo para los productos que **están** en la lista propia; los demás siguen por el más bajo.
- Los avisos que hoy da la pantalla («precio especial por encima del general», «dos ofertas») se quedan; con «Precio del cliente» conviene
  que la ficha de la oferta avise que a ese cliente la oferta no le aplica en los productos de su lista.
- El origen del precio (`PriceSource`) se sigue copiando al renglón, así se ve por qué salió ese precio.

**Datos (PROPUESTA)**: `Client.PricePolicy` y `ClientChain.PricePolicy`, `'LOWEST'` (por omisión) u `'OWN'`. La resolución está en
`OfferRules` (`Offers.cs`) y `PriceListRules.Resolve` (`PriceLists.cs`); las dos deben aplicar el mismo orden. Pantallas: ficha del cliente y
ficha de la cadena, junto a su precio especial. El catálogo del pedido de la web, la app del vendedor (también sin conexión) y el portal ya
reciben el precio resuelto, así que no cambian de forma.

## 5. Parte 3 — Precio por paquete en la oferta

### 5.1 Decidido

- **DECIDIDO** — Se queda **solo en las ofertas**; las listas de precios llevan únicamente la regla simple de la parte 2.
- **DECIDIDO** — Cada **renglón** de la oferta (no la oferta entera) puede venderse de tres formas:

  | Forma | Qué se escribe | Cómo se vende |
  |---|---|---|
  | Suelto | solo el precio por unidad | cualquier cantidad a ese precio |
  | Suelto o por paquete | precio por unidad + paquete de N con su precio | sueltas al precio por unidad; cada paquete completo al precio del paquete |
  | Solo por paquete | paquete de N con su precio + casilla de solo paquete | de N en N |

- **DECIDIDO** — **Entrada de datos**: precio por unidad; «paquete de N»; y el precio del paquete se puede escribir de **dos maneras
  amarradas**: el **precio total del paquete** o el **% de descuento**. Escribir uno calcula el otro.
- **DECIDIDO** — **El sobrante va a precio suelto**: con paquete de 3, un pedido de 7 son 2 paquetes a precio de paquete y 1 unidad a precio suelto.
- **DECIDIDO** — En el pedido y en la factura el precio se muestra **por unidad** y el ahorro va como **descuento por renglón** (una cantidad
  en dinero del renglón completo, no por unidad), para que cuadre al centavo.
- **DECIDIDO** — **Devoluciones**: se acredita la diferencia entre lo que pagó y lo que habría pagado por lo que se queda.

### 5.2 La cuenta, con un ejemplo

Unidad a **$2.00**, paquete de **3** por **$5.00** (16.67 %). Cada paquete ahorra $6.00 − $5.00 = **$1.00**, exacto.

Lo que cuestan *q* unidades: `costo(q) = paquetes × precioPaquete + sueltas × precioUnidad`, con `paquetes = q ÷ N` (entero) y `sueltas` el
resto. El descuento del renglón es `q × precioUnidad − costo(q)` = `paquetes × (N × precioUnidad − precioPaquete)`.

| Cantidad | Precio | Importe | Descuento por paquete | Neto |
|---|---|---|---|---|
| 7 | $2.00 | $14.00 | −$2.00 (2 paquetes) | $12.00 |

- **Un solo renglón**: no se parte el pedido en dos.
- **Por qué no se guarda por unidad**: 3 por $5.00 da $1.6667 la unidad; 100 paquetes son $500.00 pero 300 × $1.6667 = $500.01.
- **El % es ayuda, lo que se guarda es el precio total del paquete.** Si un porcentaje no cae en centavos exactos, el precio se redondea al
  centavo y el porcentaje se vuelve a mostrar con el valor real (17 % sobre 3 × $1.99 daría $4.9551 → queda $4.96 y muestra 16.92 %).
- **Validación**: el precio del paquete no puede ser mayor que N × precio por unidad; N > 0; con «solo por paquete» el paquete es obligatorio.

**La misma función sirve para todo lo que va por partes** (PROPUESTA):

- **Factura parcial** (se factura lo despachado): la factura cobra `costo(facturado hasta ahora) − costo(facturado antes)`.
- **Devolución**: se acredita `costo(lo que tenía) − costo(lo que se queda)`. Con el ejemplo: tiene 7 ($12.00); devuelve 1, se queda con 6
  ($10.00) → se acreditan **$2.00**; devuelve otra, se queda con 5 ($9.00) → se acredita **$1.00**.
- **Cerrar con faltante** o **modificar la cantidad**: se recalcula el descuento con la cantidad nueva.

Para que esto funcione aunque la oferta cambie o venza después, el renglón del pedido guarda una **copia** del paquete y su precio.

### 5.3 Datos (PROPUESTA)

- `OfferItem`: `PackQty` (decimal(18,3), NULL = sin paquete), `PackPrice` (decimal(18,4), total del paquete), `PackOnly` (bit). El % no se guarda.
- `SalesOrderLine`: `DiscountAmount` (≥ 0, por omisión 0) y la copia `PackQty` / `PackPrice` con que se calculó.
- `InvoiceLine` y `CreditNoteLine`: `DiscountAmount`.
- **Impuesto sobre el neto** (importe − descuento). `SalesOrder.Subtotal`, `Invoice.Subtotal` y todo total, saldo y reporte que hoy sume
  `cantidad × precio` debe restar el descuento: hay que **buscar cada suma** (cuentas por cobrar, análisis de ventas, comisiones si las hay,
  indicadores, PDF del pedido y de la factura, exportaciones).
- **QuickBooks**: la factura sale hoy como renglones `cantidad × monto`. El descuento tendría que salir como un renglón de descuento con su
  ítem y cuenta configurables (igual que el ítem de envío, `pkg.Accounts.ShippingItem`). **Revisar el formato IIF antes de comprometerse.**

### 5.4 Pantallas

- **Ficha de la oferta** (**Accounting → Prices and offers** → oferta → **Lines**) y la ventana **Add several products**: por renglón, el
  precio por unidad; «Paquete de»; precio del paquete y % amarrados; casilla de solo por paquete; y un texto con el resultado
  («paquete de 3 = $5.00; sin descuento serían $6.00»).
- **Pedido** (web, app del vendedor con y sin conexión, portal): las casillas **Packs** / **Units** de la parte 2; el renglón muestra precio
  por unidad, importe, descuento por paquete y neto; el resumen muestra el ahorro.
- **PDF del pedido y de la factura**: columna o línea de descuento.
- **Shopper de la oferta**: los textos del renglón son libres y el sistema no propone nada (decisión de Luis del 2026-12-23): el «3 x $5»
  se sigue escribiendo a mano en `PriceText`. No se toca salvo que Luis lo pida.

### 5.5 Casos de borde (cerrados)

Luis cerró el diseño con una regla simple: **gana el precio más bajo, punto** (salvo el ajuste de 4.5), y **la regla sale de donde sale el
precio**. De ahí salen los cuatro primeros; el quinto y el sexto son la propuesta de quien diseñó, que Luis no objetó: si al construir
estorban, se le consultan.

1. **Qué se compara.** El **precio por unidad**. Una oferta con unidad a $2.00 y 3 por $5.00 pierde contra una lista a $1.90 la unidad,
   aunque por paquete saliera más barata. La ficha de la oferta lo avisa.
2. **Lista contra oferta.** Si gana la oferta, manda su forma de venta (suelto, con paquete o solo paquete) aunque la lista exija otra cosa;
   si gana la lista, manda la regla de la lista y la oferta no interviene.
3. **Dos ofertas vigentes del mismo producto.** Como hoy: gana la de menor precio por unidad y se avisa.
4. **Cliente o cadena en «precio propio».** El producto que está en su lista no toma la oferta ni su precio por paquete (4.5).
5. **Precio escrito a mano** (permiso `sales.price` o ajuste del vendedor con `MinPrice`): el precio manual es el precio; **sin** descuento
   por paquete en ese renglón.
6. **Kits de oferta**: sin precio por paquete en esta entrega (en QuickBooks un kit sale por sus piezas).

## 5 bis. Parte 4 — Exención temporal del IVU estatal o municipal (pedido de Luis, 2026-12-30)

### 5b.1 Qué pidió Luis

**DECIDIDO** — Poder **excluir el IVU, el estatal o el municipal, temporalmente (con una vigencia)**, para **todos los artículos**, para
**artículos escogidos** o para **categorías de artículos**.

### 5b.2 Qué existe ya y qué falta

Casi todo existe desde el **Lote 248** («exención de producto por temporada», `docs/lote248-decisiones.md`, manual capítulo 56):

| Lo pedido | Hoy |
|---|---|
| Vigencia (desde – hasta, bordes incluidos) | **existe**: `TaxExemptionPeriod.ValidFrom` / `ValidTo`; estado derivado (programado, vigente, terminado, de baja) |
| Todos los artículos | **existe**: `Scope = ALL` |
| Artículos escogidos | **existe**: `Scope = SELECTED` + `TaxExemptionPeriodProduct` |
| Categorías (con sus subcategorías) | **existe**: `TaxExemptionPeriodCategory` |
| Pantalla | **existe**: **Tax → Exemption periods** (`web-app/src/features/tax/ExemptionPeriodsTab.tsx`), permiso `tax.manage`, módulo `TAX` |
| Eximir **solo el estatal** o **solo el municipal** | **FALTA**: hoy un período exime **todo** el IVU del renglón (motivo `EXEMPT_PRODUCT_PERIOD`) |

La exención por componente sí existe, pero **solo para el cliente** (Lote 237: `ClientTaxExemption.Scope = COMPONENTS` + `ComponentCodes`;
el renglón paga la tasa sin los componentes exentos, motivo `EXEMPT_CLIENT_PARTIAL`). `TaxRules.Calculate` la recibe como **un solo conjunto
para todo el documento** (`exemptComponents`). Esta parte lleva lo mismo al período, **por renglón**.

### 5b.3 Datos (PROPUESTA)

- `TaxExemptionPeriod.TaxScope` (`NVARCHAR(20)`, `'ALL'` por omisión, o `'COMPONENTS'`) y `TaxExemptionPeriod.ComponentCodes` (mismo formato
  que en `ClientTaxExemption`: códigos del componente en mayúsculas, ordenados, separados por coma). `CHECK`: con `COMPONENTS` los códigos son
  obligatorios; con `ALL` van en NULL. Los períodos que ya existen quedan en `ALL`: **ninguno cambia**.
- No hacen falta columnas en el renglón: el renglón ya guarda la tasa y el **porcentaje realmente cobrado** (`TaxRatePct`), y el desglose
  del correo, el PDF y QuickBooks ya deducen de ahí qué componente quedó exento (`TaxBreakdownRules.UniqueExemptSubset`).
- Motivo nuevo del renglón: `EXEMPT_PRODUCT_PERIOD_PARTIAL` (el producto está en un período que exime parte de la tasa).

### 5b.4 Cómo se calcula (PROPUESTA)

Para cada renglón de producto gravable, en la fecha del documento:

1. Si lo cubre algún período vigente que exime **todo** → sin IVU, como hoy (`EXEMPT_PRODUCT_PERIOD`).
2. Si no, se **unen** los componentes exentos de: los períodos vigentes que lo cubren + la exención parcial vigente del cliente.
3. Si la unión es **toda** la tasa → sin IVU (`EXEMPT_PRODUCT_PERIOD` si algún período aportó; si no, `EXEMPT_CLIENT`, como hoy).
4. Si es **parte** de la tasa → el renglón paga la tasa sin esos componentes (11.5 % → 1 % con el estatal exento); el componente exento
   sale en 0 en el desglose. Motivo `EXEMPT_PRODUCT_PERIOD_PARTIAL` si algún período aportó; `EXEMPT_CLIENT_PARTIAL` si solo fue el cliente.
5. Un código que la tasa no tiene, o un componente de 0 %, no cambia nada (igual que en la exención del cliente).

Lo que **no** cambia: el producto `EXEMPT` o `ZERO_RATE` sigue igual; el **IVU manual** del renglón (Lote 249) gana sobre todo; el período es
de **producto**, así que **no** toca el IVU del envío ni el de otros cargos; un documento ya emitido conserva lo que se calculó.

Cambio técnico: `TaxLineInput` lleva los componentes exentos **de ese renglón**; `TaxRules.Calculate` deja de suponer uno solo por
documento. Con redondeo por documento (`DOCUMENT`) el reparto por componente se hace por grupo de renglones con los mismos exentos, para que
la suma de los componentes siga siendo exactamente el impuesto del documento.

### 5b.5 Reglas del período

Las mismas del Lote 248: programado se edita todo; **ya empezado, solo se mueve la fecha final o se da de baja** (por eso lo que se exime
tampoco se cambia una vez empezado); nunca se borra. Validaciones nuevas, con los mensajes que ya existen para el cliente
(`TaxRules.ExemptionComponentsRequired`, `ExemptionComponentInvalid`, `ExemptionTooManyComponents`) y el campo del período: con
`COMPONENTS`, al menos un componente; cada código debe existir en la tasa por omisión de la compañía.

### 5b.6 Pantallas

- **Tax → Exemption periods**: en la ventana del período, **«Qué se exime»** (*What is exempt*): **Todo el IVU** (por omisión) o **Solo
  estos componentes**, con una casilla por componente de la tasa vigente, con su nombre y porcentaje («Estatal 10.5 %», «Municipal 1 %»).
  En la lista, una columna con lo que exime. El simulador de la misma pantalla lo refleja.
- **Pedido, factura, PDF y correo**: el renglón muestra el porcentaje cobrado y el nombre del período; el desglose muestra el componente
  exento. No hay pantallas nuevas.
- **App del vendedor sin conexión**: no conoce los períodos; el IVU definitivo lo pone el servidor al sincronizar (como hoy con el Lote 248).

### 5b.7 Para revisar con Luis al entregar (no detienen la construcción)

1. **Período y cliente a la vez**: se suman (período exime el estatal y el cliente tiene exento el municipal → el renglón no paga IVU).
2. **Dos períodos traslapados** con componentes distintos: se suman también; el nombre que se muestra es el del que empieza primero.

## 6. Reglas del proyecto que aplican (recordatorio)

- **SQL**: todo va como sección nueva, idempotente y con fecha, **al final** de `Diseño/logistica-db-update.sql`. Estructura y seed congelados.
- **Rama**: la que Luis indique en la sesión; no crear ramas ni PR sin su orden.
- **Pantallas**: `t('clave')` en español e inglés, tema claro y oscuro, 360 px sin scroll horizontal, clases con prefijo propio, y cerrar con
  Playwright **mirando la captura**. `app-almacen` solo en tema claro.
- **Correo**: el API de pruebas se levanta con `scripts/api-para-pruebas.ps1` (sin Brevo). Nunca contra TEST ni producción.
- **Aparatos y APK viejos**: el API debe seguir aceptando lo que mandan las versiones ya instaladas (por eso `packUom`/`packQty` se quedan).
- **Manual**: capítulos 06, 18, 45, 47 y 48 (y sus versiones en `docs/manual/en`), FAQ con cada mensaje de error, `npm run check:parity` y
  `npm run help:index`.
- **Mensajes de error**: exactos, en español e inglés, con su código HTTP y su campo.
- **Pruebas**: reglas puras en `tests/Teikem.Tests` (la función `costo(q)`, el amarre precio ↔ %, los tres empaques, la compatibilidad del
  API viejo), pruebas con SQL del paso de datos, y recorridos de Playwright por pantalla.

## 7. Orden de entrega sugerido

1. **Parte 1** completa (producto, recibo, conteo, despacho, aparato, importación). No depende de las otras.
2. **Parte 2**, con el ajuste de precio por cliente y por cadena (4.5).
3. **Parte 4** (exención temporal del IVU por componente). Es pequeña y no depende de las otras; va antes de la parte 3 porque las dos
   tocan el cálculo del impuesto y conviene que la 3 (impuesto sobre el neto) se construya sobre el cálculo ya cambiado.
4. **Parte 3** después de revisar QuickBooks. Es la más grande: toca pedido, factura, nota de crédito,
   devoluciones, documentos, tres aplicaciones y QuickBooks.

**DECIDIDO (Luis, 2026-12-30)** — Se construye **todo**, en el **tronco** (`master`), sin ramas. Se reporta al cerrar cada parte y se sigue
con la siguiente; Luis lo verifica todo al final.

## 8. Qué hay que hacer (lista de trabajo)

### 8.1 Parte 1 — Empaques del producto

1. **Base**: sección nueva en `Diseño/logistica-db-update.sql` con las cuatro columnas, sus `CHECK` y la copia única del empaque actual.
2. **Dominio**: propiedades en `Product`, configuración EF, y en `ProductRules` la validación de los tres renglones y la regla «si solo llega
   `packUom`/`packQty`, vale para los tres».
3. **API**: `ProductContracts` (lectura y escritura con los campos nuevos y sus `clear…`), `ProductService`, y regenerar `openapi.json` y los
   tipos de las cuatro aplicaciones (`npm run api:types`).
4. **Importación y exportación** de productos (`ProductImport`, `ProductImportRows`, `EntityOutput`): columnas nuevas; la plantilla vieja
   sigue valiendo.
5. **Vistas e indicadores** (`ProductDataSource`) y **sincronización** del aparato (`SyncService`, `app-almacen/.../download.ts`).
6. **Web**: bloque **Packaging** en `ProductEditorModal.tsx` con la casilla y los renglones; columna **Pack** y equivalente del disponible en
   `ProductListScreen.tsx` (con el de almacenaje); calculadora del conteo (`CountLineModals.tsx`, con el de almacenaje); recibo (con el de
   recibo); recolección, despacho y aviso de salida (con el de despacho).
7. **Aparato de almacén**: recibo, conteo y despacho usan cada uno su empaque.
8. **Textos** es/en, **manual** (capítulo 06 y los de recibo, conteo y despacho que citen el empaque; versiones en inglés; FAQ) e índices de Kemi.

### 8.2 Parte 2 — Venta por paquete en los precios

1. **Base**: `SellByPack` + `SalePackQty` en `PriceListItem`; `SalePackQty` en `Product`; `PricePolicy` en `Client` y `ClientChain`; y el paso
   de los productos que hoy tienen la casilla (`SalePackQty = PackQty`).
2. **Resolución del precio** (`OfferRules`, `PriceListRules.Resolve`): el orden de 4.5, igual en las dos.
3. **Dominio y servicios**: la regla viaja con el precio resuelto (`ResolvedPrice`); `SalesOrderService*`, `SalesCatalogService` y
   `SalesOfflineSyncService` la leen de ahí y ya no del empaque del producto.
4. **Web**: la casilla y su cantidad en la pantalla de listas de precios (general, del cliente, de la cadena) y en su importación/exportación;
   en la ficha del producto sale de **Packaging** y queda junto al precio de venta. El ajuste **Lowest price** / **Client price** en la ficha
   del cliente y **Lowest price** / **Chain price** en la de la cadena. En el pedido guiado, las casillas **Packs** / **Units** amarradas.
5. **App del vendedor** (con y sin conexión) y **portal del cliente** si deja pedir: lo mismo.
6. **Textos**, **manual** (capítulos 06, 18, 45, 47, 48; inglés; FAQ) e índices.

### 8.3 Parte 3 — Precio por paquete en la oferta

1. Revisar el formato IIF de QuickBooks para el renglón de descuento.
2. **Base**: columnas en `OfferItem`, `SalesOrderLine`, `InvoiceLine` y `CreditNoteLine`.
3. **Dominio**: reglas puras nuevas (PROPUESTA: `PackPriceRules`) con `costo(q)`, el descuento del renglón, el amarre precio ↔ % y las
   validaciones; la resolución del precio entrega también el paquete y su precio.
4. **Pedido**: alta, edición, modificación de cantidad, cerrar con faltante y pedidos sin conexión calculan y guardan el descuento y la copia
   del paquete; subtotal e impuesto sobre el neto.
5. **Factura**: la factura (también la parcial) lleva el descuento con la fórmula acumulada; totales y saldo.
6. **Devolución y nota de crédito**: el crédito sale de la fórmula de «lo que se queda».
7. **Cada suma de `cantidad × precio`** del sistema: cuentas por cobrar, análisis de ventas, indicadores, exportaciones.
8. **Documentos**: PDF del pedido y de la factura. **QuickBooks**: renglón de descuento con su ítem configurable.
9. **Pantallas**: ficha de la oferta y **Add several products**; pedido en web, app del vendedor y portal.
10. **Textos**, **manual** (capítulos 18, 45, 47, 48 y los de facturas, notas de crédito, devoluciones y QuickBooks; inglés; FAQ) e índices.

### 8.4 Parte 4 — Exención temporal del IVU por componente

1. **Base**: `TaxScope` y `ComponentCodes` en `TaxExemptionPeriod`, con su `CHECK`.
2. **Dominio y cálculo**: `TaxExemptionPeriod`, `TaxPeriodInfo`, `TaxExemptionPeriodRules` (validación y componentes que cubren un producto),
   `TaxLineInput` con exentos por renglón, `TaxRules.Calculate`, motivo `EXEMPT_PRODUCT_PERIOD_PARTIAL`, `TaxService` (arma los exentos de
   cada renglón uniendo períodos y cliente).
3. **API**: `TaxExemptionPeriodContracts`, `TaxExemptionPeriodService`; regenerar `openapi.json` y tipos.
4. **Revisar cada sitio que lee `TaxReason` o `EXEMPT_CLIENT_PARTIAL`** (PDF del pedido, correo, desglose, QuickBooks, modificaciones de la
   orden, análisis) para que el motivo nuevo se muestre bien.
5. **Web**: `ExemptionPeriodsTab.tsx` («Qué se exime», columna de la lista), simulador.
6. **Textos**, **manual** (capítulo 56 y el de impuestos; inglés; FAQ) e índices.

## 9. Cómo se prueba

Cada parte se cierra con tres niveles: **reglas** (pruebas unitarias en `tests/Teikem.Tests` y `vitest`), **base** (pruebas con SQL, base
desechable vía `TEIKEM_TEST_SQLSERVER`) y **pantalla** (Playwright en `web-app/e2e`, mirando la captura). El API de pruebas se levanta solo con
`scripts/api-para-pruebas.ps1`. Una parte no está terminada si algún caso de abajo no se probó: se dice cuál y por qué.

### 9.1 Parte 1 — casos

**Reglas**

| # | Caso | Resultado esperado |
|---|---|---|
| E1 | Los tres vacíos | válido; recibo, conteo y despacho por unidad |
| E2 | Casilla marcada, Caja de 12 | los tres quedan en Caja de 12 |
| E3 | Solo Dispatch = Paleta de 480 | válido; recibo y conteo por unidad |
| E4 | Receiving y Dispatch en Caja de 12, Storage vacío | válido; el conteo va por unidad |
| E5 | Receiving Caja de 24 y Dispatch Caja de 6 (misma unidad) | válido |
| E6 | Cada renglón por separado: cantidad ≤ 0, más de 3 decimales, cantidad sin unidad, unidad sin cantidad, igual a la unidad base, unidad inexistente | 400 con el mensaje exacto y el campo de **ese** renglón |
| E7 | Cliente viejo manda solo `packUom`/`packQty` | los tres quedan iguales |
| E8 | Cliente viejo manda `clearPack` | se vacían los tres |
| E9 | Se vacía Receiving teniendo Storage y Dispatch | los otros dos **no** cambian |
| E10 | Cambiar un empaque con existencia y movimientos | se permite; la existencia en unidad base no cambia |

**Base**

| # | Caso | Resultado esperado |
|---|---|---|
| E11 | Producto que ya tenía Caja de 12 antes de la actualización | los tres en Caja de 12 |
| E12 | Producto sin empaque antes de la actualización | los tres vacíos |
| E13 | Correr la sección del script dos veces, vaciando Storage entre una y otra | Storage sigue vacío (no se vuelve a copiar) |
| E14 | Importar con la plantilla vieja y con la nueva; exportar y volver a importar | mismos valores de ida y vuelta |

**Pantalla** (escritorio y 360 px, español e inglés, claro y oscuro)

| # | Caso | Qué se mira |
|---|---|---|
| E15 | Producto nuevo | casilla marcada, un renglón vacío, bloque **Packaging** separado del resto |
| E16 | Desmarcar la casilla con Caja de 12 | aparecen tres renglones con Caja de 12; vaciar Storage muestra «Por unidad» |
| E17 | Volver a marcar con renglones distintos | PROPUESTA: pide confirmar y deja los tres con el de Receiving |
| E18 | Lista de productos | columna **Pack** y equivalente del disponible con el empaque de **almacenaje** |
| E19 | Conteo, producto del caso E4 | la calculadora solo ofrece unidades |
| E20 | Conteo, producto con Storage = Caja de 12 | la calculadora ofrece unidades o cajas, y el total en unidades es correcto |
| E21 | Recibo, producto con Receiving = Paleta de 480 | captura por paleta; entran 480 unidades por paleta |
| E22 | Despacho y aviso de salida, producto con Dispatch = Paquete de 6 | muestra el equivalente en paquetes; salen unidades |
| E23 | Aparato de almacén tras sincronizar | recibo, conteo y despacho usan cada uno el suyo |

### 9.2 Parte 2 — casos

**Reglas y base**

| # | Caso | Resultado esperado |
|---|---|---|
| V1 | Lista general con paquete de 6; pedir 6, 12, 18 | acepta |
| V2 | Igual; pedir 2 o 7 | 400 con el mensaje de múltiplos (el de hoy) |
| V3 | Producto sin empaque de recibo, regla de paquete de 6 en la lista | la regla funciona (no depende del empaque) |
| V4 | Empaque de despacho Paleta de 480 y regla de venta de 6 | se pide de 6 en 6; cambiar el empaque no cambia la regla |
| V5 | Lista del cliente sin regla a $2.00, general con paquete de 6 a $1.80 | gana la general: $1.80 y se pide de 6 en 6 |
| V5b | Lo mismo con la del cliente a $1.70 | gana la del cliente: $1.70 y se pide suelto |
| V6 | Producto en ninguna lista, con regla de paquete de 6 en su ficha | precio de la ficha y se pide de 6 en 6 |
| V6b | Lista de la cadena con regla | se comporta igual que la del cliente |
| V7 | Casilla encendida sin cantidad, o cantidad ≤ 0 | 400 con mensaje y campo |
| V8 | Producto con `SellByPack` antes de la actualización | sigue pidiéndose en los mismos múltiplos |
| V9 | Modificar la cantidad de un pedido ya hecho, y pedido sin conexión que sincroniza | la regla se revisa igual que en el alta |
| V10 | **Aviso de salida** de un producto con regla de venta | no se revisa: sale cualquier cantidad |
| V11 | Renglón que ya existía y no se toca en una modificación | no se revisa (como hoy) |
| P1 | Cliente en **Lowest price**: su lista $2.00, general $1.80, oferta $1.60 | $1.60, origen oferta |
| P2 | Cliente en **Client price**, mismos precios | $2.00, origen lista del cliente; la oferta no aplica |
| P3 | Cliente en **Client price**, producto que **no** está en su lista | el más bajo de los demás ($1.60) |
| P4 | Cliente en **Lowest price**, cadena en **Chain price**, producto en la lista de la cadena | el precio de la cadena |
| P5 | Cliente en **Client price** y cadena en **Chain price**, producto en las dos listas | el del cliente |
| P6 | Cliente en **Client price**, su lista vencida o sin publicar | no cuenta: se resuelve por el más bajo |
| P7 | Clientes y cadenas anteriores a la actualización | quedan en **Lowest price**; ningún precio cambia |
| P8 | La misma resolución en el pedido de la web, la app sin conexión y el portal | mismo precio y mismo origen en los tres |

**Pantalla**

| # | Caso | Qué se mira |
|---|---|---|
| V12 | Ficha del producto | la casilla de venta ya no está en **Packaging** |
| V13 | Lista de precios | casilla y cantidad por renglón; la cantidad se habilita con la casilla |
| V14 | Pedido, producto con regla | **Packs** = 1 y **Units** = 6 al agregarlo; escribir 2 en Packs pone 12; escribir 18 en Units pone 3; escribir 7 en Units muestra el error; el + / − va de 6 en 6 |
| V15 | Pedido, producto sin regla | una sola casilla de cantidad, como hoy |
| V16 | App del vendedor, con y sin conexión | lo mismo que V14 y V15 |
| P9 | Ficha del cliente y ficha de la cadena | el ajuste se ve, se guarda y se recuerda; el pedido siguiente ya usa el precio que corresponde |
| P10 | Ficha de una oferta que incluye un producto de un cliente en **Client price** | avisa que a ese cliente no le aplica |

### 9.3 Parte 3 — casos

Base del ejemplo: unidad $2.00, paquete de 3 por $5.00.

**Reglas**

| # | Caso | Resultado esperado |
|---|---|---|
| O1 | Cantidades 1, 2, 3, 6, 7 (suelto o por paquete) | neto $2.00, $4.00, $5.00, $10.00, $12.00; descuento $0, $0, $1.00, $2.00, $2.00 |
| O2 | 300 unidades | neto $500.00 exacto |
| O3 | Solo por paquete; pedir 7 | 400 con el mensaje de múltiplos |
| O4 | Solo precio por unidad (sin paquete) | descuento $0 con cualquier cantidad |
| O5 | Escribir precio del paquete $5.00 | % = 16.67 |
| O6 | Escribir 15 % | precio del paquete $5.10 |
| O7 | Unidad $1.99, paquete de 3, 17 % | precio $4.96 y el % vuelve como 16.92 |
| O8 | Precio del paquete mayor que N × precio por unidad; N ≤ 0; solo por paquete sin paquete | 400 con mensaje y campo |
| O9 | Impuesto | se calcula sobre el neto, no sobre el importe |
| O10 | Factura parcial: pedido de 7, se despachan 4 y luego 3 | primera factura $7.00 (1 paquete + 1 suelta), segunda $5.00; suman $12.00 |
| O11 | Devolución: de 7 devuelve 1; luego otra | créditos de $2.00 y $1.00; lo pagado menos lo acreditado = `costo` de lo que se queda |
| O12 | Devolver todo | se acredita exactamente lo pagado |
| O13 | Cerrar con faltante: pedido de 7, se cierra en 5 | neto $9.00 |
| O14 | Modificar la cantidad de 7 a 9 | neto $15.00, descuento $3.00 |
| O15 | La oferta cambia su precio de paquete o vence después del pedido | el pedido, su factura y su devolución usan la copia guardada en el renglón |
| O16 | Precio escrito a mano en un renglón con oferta de paquete | sin descuento por paquete |
| O16b | Oferta $2.00 con 3 por $5.00 contra lista del cliente a $1.90 | gana la lista: $1.90, sin descuento por paquete |
| O16c | Lista exige paquete de 6; gana una oferta que vende suelto | se pide suelto, al precio de la oferta |
| O16d | Kit de oferta | la ficha no ofrece precio por paquete |
| O16e | Cliente en **Client price** con el producto en su lista y una oferta de paquete más barata | precio de su lista, sin descuento |

**Base y documentos**

| # | Caso | Resultado esperado |
|---|---|---|
| O17 | Pedidos, facturas y notas de crédito anteriores a la actualización | descuento 0; todos sus totales iguales que antes |
| O18 | Total del pedido, total y saldo de la factura, cuentas por cobrar, análisis de ventas | todos restan el descuento y coinciden entre sí |
| O19 | PDF del pedido y de la factura | muestran precio por unidad, descuento y neto; el total coincide con la pantalla |
| O20 | Archivo de QuickBooks de una factura con descuento | el total del archivo es igual al de la factura; el renglón de descuento usa el ítem configurado |
| O21 | Archivo de QuickBooks de una factura sin descuento | idéntico al de hoy |

**Pantalla**

| # | Caso | Qué se mira |
|---|---|---|
| O22 | Ficha de la oferta, las tres formas | el amarre precio ↔ % funciona en los dos sentidos y el texto «paquete de 3 = $5.00» es correcto |
| O23 | **Add several products** con precio por paquete | agrega los renglones con su paquete |
| O24 | Pedido de 7 en la web | un solo renglón: 7 × $2.00, descuento −$2.00, neto $12.00; el resumen muestra el ahorro |
| O25 | Lo mismo en la app del vendedor, sin conexión y al sincronizar | el servidor calcula el mismo neto que la app |
| O26 | Portal del cliente | ve el descuento en su pedido y en su factura |

### 9.3 bis Parte 4 — casos

Base: tasa IVU 11.5 % = **Estatal 10.5 %** + **Municipal 1 %**; renglón de $100.00.

| # | Caso | Resultado esperado |
|---|---|---|
| I1 | Período vigente, todos los artículos, exime el **estatal** | IVU $1.00 (1 %); desglose: estatal exento, municipal $1.00; motivo `EXEMPT_PRODUCT_PERIOD_PARTIAL` |
| I2 | Lo mismo, exime el **municipal** | IVU $10.50 (10.5 %) |
| I3 | Exime los dos componentes | sin IVU; motivo `EXEMPT_PRODUCT_PERIOD` |
| I4 | Período de **todo el IVU** (como hoy) | sin IVU; idéntico a antes de la actualización |
| I5 | Período de artículos escogidos; pedido con un artículo dentro y otro fuera | el de dentro paga 1 %; el de fuera 11.5 %; el desglose del documento cuadra al centavo |
| I6 | Período por categoría; artículo de una subcategoría y artículo de una categoría hermana | la subcategoría entra; la hermana no |
| I7 | Fecha del documento el día antes, el primer día, el último día y el día después | fuera, dentro, dentro, fuera |
| I8 | Período del estatal + cliente con exención del municipal | sin IVU en los artículos del período; los demás pagan 10.5 % |
| I9 | Dos períodos traslapados, uno del estatal y otro del municipal | sin IVU; se muestra el nombre del que empieza primero |
| I10 | Producto `EXEMPT` o tasa cero dentro del período | igual que sin período |
| I11 | IVU manual en un renglón dentro del período | gana el manual |
| I12 | Cargo de envío con IVU en un pedido cubierto por el período | el envío paga su IVU completo |
| I13 | Redondeo por documento (`DOCUMENT`) con renglones dentro y fuera | la suma de los componentes es exactamente el IVU del documento |
| I14 | Precios con impuesto incluido, exento el estatal | el neto se saca con el 1 % |
| I15 | `COMPONENTS` sin componentes; código que la tasa no tiene; más de 10 | 400 con el mensaje exacto y su campo |
| I16 | Cambiar lo que se exime en un período ya empezado | 409 «El período ya empezó…» |
| I17 | Períodos anteriores a la actualización | quedan en «todo el IVU»; ningún impuesto cambia |
| I18 | Pedido hecho dentro del período y facturado después de que terminó | se comporta igual que hoy con un período de todo el IVU (comprobar al construir cuál fecha usa la factura y dejarlo escrito) |
| I19 | Archivo de QuickBooks de una factura con el estatal exento | el IVU va solo al ítem del municipal; el total coincide |
| I20 | Pantalla del período (escritorio y 360 px, es/en, claro y oscuro) | «Qué se exime» con los componentes de la tasa; fechas con calendario; la lista muestra lo que exime |
| I21 | Pedido en la web con el caso I5 | cada renglón muestra su porcentaje y el nombre del período |

### 9.4 Qué se corre al cerrar cada parte

- Las pruebas del área (`dotnet test --filter` con los nombres del área) y, con `TEIKEM_TEST_SQLSERVER`, las de SQL.
- `cd web-app && npm run check` y los recorridos de Playwright de la parte, **abriendo las capturas**.
- En `app-movil`, `app-almacen` y `app-cliente`: tipos generados, pruebas y `npm run test:i18n`.
- `npm run check:parity` y `npm run help:index`.
- Al cerrar la parte 3, la suite completa una vez (toca dinero: pedido, factura, crédito y QuickBooks).
