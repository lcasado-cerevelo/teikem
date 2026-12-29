# Empaques del producto, venta por paquete y precio por paquete en ofertas — diseño

**Fecha:** 2026-12-29 · **Estado:** diseño acordado con Luis en conversación; **nada construido**. Lo construye otra sesión.

Este documento recoge lo que Luis decidió y lo que hay que resolver antes de construir. Lo marcado **DECIDIDO** viene de Luis y no se
reabre. Lo marcado **PROPUESTA** es de quien escribió el diseño (nombres de columnas, forma de las pantallas) y se puede ajustar al
construir. Lo marcado **PENDIENTE** hay que preguntárselo a Luis antes de construir esa parte.

## 1. Qué problema resuelve

Hoy el producto tiene **un solo empaque** (`Product.PackUomLookupId` + `Product.PackQty`, 2026-10-09) que sirve para todo: recibo, conteo y
despacho. Y la casilla **«Se vende solo por paquete»** (`Product.SellByPack`, 2026-12-15) está amarrada a ese mismo empaque. Eso mezcla
tres cosas que no son lo mismo:

- cómo llega la mercancía (por paleta, por caja…),
- cómo se guarda y se cuenta,
- cómo sale del almacén,

y además mezcla la operación del almacén con una regla comercial (en qué múltiplos se vende). Un producto que se recibe por unidad y se
despacha por paleta, o que se recibe en caja de 24 y se vende de 6 en 6, hoy no se puede describir.

Son **tres piezas** que se pueden entregar por separado, en este orden:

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

### 4.3 Pendiente de preguntarle a Luis

1. **Producto que no está en ninguna lista.** Su precio sale de `Product.SalePrice` (origen `PRODUCT`) y entonces no hay renglón de lista donde
   poner la regla. Propuesta: conservar una **regla base en el producto**, junto a su precio de venta (`SellByPack` + una `SalePackQty` nueva,
   ya sin relación con el empaque), y que la lista la pueda cambiar. Sin eso, los productos que hoy tienen la casilla y no están en una lista
   la perderían.
2. **Lista de la cadena.** Existe un tercer nivel (precio de la cadena) del que no se habló. Propuesta: se comporta igual que la del cliente.
3. **«Gana el precio más bajo».** Si la lista general exige paquete de 6 y la del cliente no, pero la general tiene el precio más bajo, el
   renglón toma precio **y regla** de la general. ¿Eso es lo que se quiere, o la regla del cliente debe mandar aunque su precio no gane?

### 4.4 Paso de los datos de hoy

Todo producto con `SellByPack = 1` conserva la regla con `SalePackQty = PackQty` (donde quede según el punto 1 de arriba): nadie nota el cambio.
`web-app/e2e/venta-por-paquete.spec.ts` y las pruebas de `SalesPack*` se adaptan, no se borran.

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

### 5.5 Pendiente de preguntarle a Luis

1. **Comparación «el precio más bajo gana».** Hoy se compara el precio por unidad. Una oferta con unidad a $2.00 y 3 por $5.00 pierde contra
   una lista del cliente a $1.90 la unidad, aunque por paquete sea más barata. Propuesta: seguir comparando el precio por unidad (simple y
   predecible) y avisarlo en la ficha de la oferta.
2. **Precio escrito a mano.** Si el vendedor cambia el precio del renglón (permiso `sales.price` o el ajuste con `MinPrice`), ¿sigue el
   descuento por paquete? Propuesta: no; el precio manual es el precio.
3. **Kits de oferta.** ¿Un kit puede tener precio por paquete? Propuesta: no en esta entrega (en QuickBooks un kit sale por sus piezas).
4. **Regla de la lista frente a la oferta.** Si la lista del cliente exige paquete de 6 y la oferta que gana lo vende suelto o de 3 en 3,
   manda la oferta (la regla sale de donde sale el precio). Confirmar.
5. **Dos ofertas vigentes para el mismo producto.** Hoy gana la de menor precio por unidad y se avisa; confirmar que sigue igual.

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
2. **Parte 2** después de resolver los pendientes 4.3.
3. **Parte 3** después de resolver los pendientes 5.5 y de revisar QuickBooks. Es la más grande: toca pedido, factura, nota de crédito,
   devoluciones, documentos, tres aplicaciones y QuickBooks.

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

1. Resolver con Luis los pendientes 4.3.
2. **Base**: columnas en `PriceListItem` (y en el producto si se decide la regla base), y el paso de los productos que hoy tienen la casilla.
3. **Dominio y servicios**: la regla viaja con el precio resuelto (`ResolvedPrice`); `SalesOrderService*`, `SalesCatalogService` y
   `SalesOfflineSyncService` la leen de ahí y ya no del empaque del producto.
4. **Web**: la casilla y su cantidad en la pantalla de listas de precios (general, del cliente, de la cadena) y en su importación/exportación;
   sale de la ficha del producto. En el pedido guiado, las casillas **Packs** / **Units** amarradas.
5. **App del vendedor** (con y sin conexión) y **portal del cliente** si deja pedir: lo mismo.
6. **Textos**, **manual** (capítulos 06, 18, 45, 47, 48; inglés; FAQ) e índices.

### 8.3 Parte 3 — Precio por paquete en la oferta

1. Resolver con Luis los pendientes 5.5 y revisar el formato IIF de QuickBooks para el renglón de descuento.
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
| V5 | Lista del cliente sin regla, general con regla | según lo que Luis decida en 4.3 punto 3 |
| V6 | Producto en ninguna lista | según lo que Luis decida en 4.3 punto 1 |
| V7 | Casilla encendida sin cantidad, o cantidad ≤ 0 | 400 con mensaje y campo |
| V8 | Producto con `SellByPack` antes de la actualización | sigue pidiéndose en los mismos múltiplos |
| V9 | Modificar la cantidad de un pedido ya hecho, y pedido sin conexión que sincroniza | la regla se revisa igual que en el alta |
| V10 | **Aviso de salida** de un producto con regla de venta | no se revisa: sale cualquier cantidad |
| V11 | Renglón que ya existía y no se toca en una modificación | no se revisa (como hoy) |

**Pantalla**

| # | Caso | Qué se mira |
|---|---|---|
| V12 | Ficha del producto | la casilla de venta ya no está en **Packaging** |
| V13 | Lista de precios | casilla y cantidad por renglón; la cantidad se habilita con la casilla |
| V14 | Pedido, producto con regla | **Packs** = 1 y **Units** = 6 al agregarlo; escribir 2 en Packs pone 12; escribir 18 en Units pone 3; escribir 7 en Units muestra el error; el + / − va de 6 en 6 |
| V15 | Pedido, producto sin regla | una sola casilla de cantidad, como hoy |
| V16 | App del vendedor, con y sin conexión | lo mismo que V14 y V15 |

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
| O16 | Precio a mano, kit de oferta, dos ofertas, lista contra oferta | según lo que Luis decida en 5.5 |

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

### 9.4 Qué se corre al cerrar cada parte

- Las pruebas del área (`dotnet test --filter` con los nombres del área) y, con `TEIKEM_TEST_SQLSERVER`, las de SQL.
- `cd web-app && npm run check` y los recorridos de Playwright de la parte, **abriendo las capturas**.
- En `app-movil`, `app-almacen` y `app-cliente`: tipos generados, pruebas y `npm run test:i18n`.
- `npm run check:parity` y `npm run help:index`.
- Al cerrar la parte 3, la suite completa una vez (toca dinero: pedido, factura, crédito y QuickBooks).
