# 47 — Listas de precios y ofertas

<!-- kemi:staff -->

Lote 221 (2026-11-07) — pedido de vendedores, parte P1; **rehecho en el Lote 229 (2026-11-09)**. El **precio de lo que se vende** deja de teclearse: sale de una **lista de precios** que arma el supervisor de ventas o de una **oferta** vigente. Desde el Lote 229 la **oferta es una cosa aparte** de las listas y de los kits, como la circular de una tienda («válido del … al …»): tiene nombre, foto, vigencia y su propio listado de productos o kits con precio de oferta. Ya **no** es un kit marcado como promoción. Desde el **Lote 231 (2026-11-10)** los kits que se arman al pedir viven en una **biblioteca de kits de oferta**: se crean una vez y se **reutilizan** de una oferta a otra («Usar un kit anterior»). Este capítulo es para el supervisor de ventas, la oficina y soporte. El pedido que usa estos precios se describe en [48 — Pedido guiado](48-pedido-guiado.md) y la orden en [18 — Órdenes de venta](18-ordenes-de-venta.md).

Los tres conceptos, separados:

| Concepto | Qué es | Lleva ofertas |
|---|---|---|
| **Producto** | Lo que se vende, con su precio de venta. Un **kit es un producto más**, formado por otros productos, con su precio normal; se vende también suelto. | No |
| **Lista de precios** | Los precios de siempre (o negociados por cliente o por cadena), con vigencia. Se puede manejar una o varias. Al agregar un renglón se escoge un producto o un kit. | **No** |
| **Oferta** | Nombre, foto, vigencia y un listado de productos o kits, cada uno con su precio de oferta. Aplica a todos los clientes, solo a clientes y cadenas escogidos, o a todos menos los escogidos. | — |

La pantalla está en **Contabilidad → Precios y ofertas** (`/money/prices`), justo antes de «Ventas». El ítem solo se ve con `sales.pricelist` (Admin de compañía y Supervisor de ventas; el vendedor con solo `sales.view` no la ve). Tiene **dos secciones**: **Ofertas** (arriba, con el botón **Nueva oferta**) y **Listas de precios** (con el botón **Nueva lista de precios**). El enlace viejo `/warehouse/products?tab=prices` lleva a esta pantalla.

> **Capturas pendientes (Lote 229).** Las capturas de abajo son del recorrido del lote 228 (2026-11-07, datos de demostración), cuando la oferta era un kit marcado como promoción. La pantalla ahora tiene las dos secciones, y la ventana de la oferta (datos, foto, clientes, renglones, «Crear kit para esta oferta» y avisos) todavía no tiene captura. Se retomarán con el recorrido de Playwright; la captura `l228-kit-promocion.png` (el antiguo editor del kit con la marca de promoción) ya no corresponde a nada y se dejó de citar. **Lote 231:** la ventana del kit de oferta («Usar un kit anterior» con la biblioteca y «Crear un kit nuevo») tampoco tiene captura todavía.

![Pantalla «Precios y ofertas» (captura anterior al Lote 229): la oferta como tarjeta con su foto y la lista de listas](frontend/img/l228-precios-ofertas.png)
![La misma pantalla en el tema oscuro (captura anterior al Lote 229)](frontend/img/l228-precios-ofertas-oscuro.png)

## 1. Quién puede y dónde

- Módulo **Órdenes de venta (`SALES_ORDERS`)**. Con el módulo apagado todo el API de listas y ofertas responde 403. La foto del producto se rige por el módulo de inventario (`WMS_LOTSERIAL`).
- Permisos:
  - **`sales.view`** — ver ofertas, listas, el catálogo del pedido guiado y **las fotos de los productos** (aunque no se tenga `inventory.view`). La pantalla «Precios y ofertas» en sí exige `sales.pricelist`.
  - **`sales.pricelist`** — crear, publicar, cambiar y desactivar listas **y ofertas**; poner o quitar la foto de la oferta y la de sus renglones; escoger los clientes y las cadenas; crear, reutilizar o cambiar los kits de oferta (la biblioteca). Implica `sales.view`. Lo trae el rol **Supervisor de ventas** (`SalesSupervisor`) y el **Admin de compañía**.
  - **`inventory.manage`** — subir, cambiar o quitar la **foto del producto** (en el editor de producto; ver [06 §2.5](06-inventario-y-almacen.md#25-foto-del-producto-y-categoría-con-subcategoría-lote-229-2026-11-09)).
  - **`sales.price`** — sigue siendo la excepción: escribir en una línea de la orden un precio distinto del que salió de la lista o de la oferta. Solo el Admin de compañía, o quien él designe.
- Los Lotes 229, 231 y 247 **no agregaron permisos nuevos**: las ofertas y la biblioteca de kits de oferta usan `sales.view` y `sales.pricelist`.
- Permiso `sales.pricelist` en compañías que ya existían: se agregó a los roles ya clonados del Admin de compañía; el rol «Supervisor de ventas» lo crea el administrador en Sistema → Roles si la compañía no lo tiene.

## 2. De dónde sale el precio de una línea

> **Regla vigente desde el Lote 247 (2026-11-26): gana siempre el precio más bajo.** El detalle, los precios especiales por cliente y por cadena, las dos cajas «Incluir» / «Excluir» de la oferta y los mensajes nuevos están en el [capítulo 55](55-precios-especiales-y-ofertas.md). Esta sección resume la regla; si algo no coincide, manda el 55.

> **Desde el Lote 276 (2026-12-30) hay una excepción: el «precio propio».** Un cliente en **«Precio del cliente»**, o de una cadena en **«Precio de la cadena»**, paga el precio de **su** lista en los productos que están en ella, aunque haya otro más bajo o una oferta. Y con el precio va su regla **«Se vende solo por paquete»**. Todo en la [sección 11](#11-venta-por-paquete-en-los-precios-y-precio-propio-lote-276-2026-12-30). Por omisión todos están en **«Precio más bajo»** y esta sección vale tal cual.

Al crear o editar una línea de una orden de venta (y en el pedido guiado, y en el catálogo), el servidor compara hasta **cuatro candidatos** y se queda con el **más bajo**:

| # | Candidato | Aplica si… |
|---|---|---|
| 1 | **Precio del cliente**: el de una lista **publicada y vigente hoy** que incluye al cliente (una lista de clientes escogidos, o su precio especial) | la lista trae el producto (o el kit) |
| 2 | **Precio de su cadena**: el de una lista publicada y vigente que incluye a la cadena del cliente (una lista de cadenas, o el precio especial de la cadena) | el cliente tiene cadena **activa** y la lista trae el producto |
| 3 | **Oferta**: la oferta vigente más barata que le aplica al cliente o a su cadena | la oferta (publicada, activa y vigente hoy) trae el producto o el kit |
| 4 | **Lista general**: la lista publicada y vigente para todos los clientes | trae el producto |

1. **Gana el precio más bajo**, venga de donde venga. No hay jerarquía: el precio del cliente **no** gana solo por ser del cliente. Si un precio negociado o especial sale **más caro** que la lista general, se cobra el de la lista general y el sistema avisa.
2. **A igual precio** se prefiere, en este orden: cliente, cadena, oferta, lista general.
3. **Dentro de un mismo nivel también gana el más bajo.** Si un cliente tiene dos listas vigentes con el mismo producto (por ejemplo su precio especial y una lista de grupo), se cobra el menor; a igual precio, la lista que empezó más tarde y, a igual fecha, la más nueva.
4. **El precio de venta del producto (`Product.SalePrice`) no compite.** Solo se usa si ninguno de los cuatro trae el producto.
5. Si tampoco hay precio de venta: el producto **no tiene precio** y la línea se rechaza (ver sección 7).

**El precio es antes del IVU.** Las listas, las ofertas y los precios especiales se escriben **sin impuesto**; el IVU se calcula sobre el precio que se cobra y las exenciones del cliente se aplican **después** (ver [55 §7](55-precios-especiales-y-ofertas.md#7-impuestos-el-precio-especial-es-antes-del-ivu)).

`priceSource` dice de dónde salió: `CLIENT_LIST` (precio del cliente), `CHAIN_LIST` (de su cadena), `OFFER`, `GENERAL_LIST`, `PRODUCT` o `NONE`.

Reglas que conviene saber:
- El vendedor **no teclea precios**. Un precio distinto del resuelto exige `sales.price` (403), salvo que sea el que la línea ya tenía en el borrador.
- La fecha del precio es **hoy**, al crear o editar la línea (no la fecha de entrega). Una orden ya hecha **no cambia** si después cambia la lista o la oferta: la línea guarda su precio y su origen.
- Una **cadena desactivada** cuenta como «sin cadena»: sus clientes dejan de recibir sus precios y ofertas.
- Si en un borrador se cambia el cliente, las líneas se **recotizan**: la que tenía el precio resuelto del cliente anterior toma el del nuevo; la que tenía un precio manual (con `sales.price`) lo conserva. Si se cambia el cliente de cadena, los borradores conservan el precio de sus líneas hasta que se cambie el cliente del borrador.
- Un **producto normal** que está en una oferta vale el precio de la oferta (si es el más bajo) en el pedido, aunque se pida desde la lista de su marca.

### Avisos de precio (no son errores)

Cuando dos precios chocan, **se cobra siempre el más bajo** y el sistema avisa. Los avisos no impiden guardar, publicar ni enviar el pedido: llegan con código 200.

| Aviso (código) | Cuándo | Dónde se ve | Texto (ejemplo con SKU y precios) |
|---|---|---|---|
| Dos ofertas a la vez (`TWO_OFFERS`) | Un producto está en dos ofertas vigentes para el mismo cliente | Pedido guiado y orden (junto al producto, en la línea del carrito y en el recuadro «Avisos de precio» del paso de entrega) | `El producto GM está en dos ofertas a la vez: «A» a $9.00 y «B» a $11.00. Se aplica la más barata («A»).` Gana la más barata; a igual precio, la que empezó más tarde. |
| Oferta más cara que la lista general (`OFFER_ABOVE_GENERAL`, en el pedido) | El precio de oferta es mayor que el de la lista general vigente | Igual que el anterior | `La oferta «A» pone GM a $12.00, más caro que la lista general ($10.00): se aplica el precio más bajo.` |
| Oferta más cara que la lista general (`OFFER_ABOVE_GENERAL`, al armar la oferta) | Al crear, cambiar o publicar la oferta, un renglón sale más caro que la lista general (vigente cuando la oferta empieza, u hoy si ya empezó) | En la ventana de la oferta, recuadro «Avisos (no impiden guardar)» | `El producto GM sale en esta oferta a $12.00, más caro que en la lista general ($10.00): se aplicará el precio más bajo.` |
| Choque con otra oferta más barata (`CHEAPER_OFFER`, al armar la oferta) | Otra oferta **publicada** y activa, en fechas y público que se cruzan (una «para todos» se cruza con cualquiera; ahora cuentan también las cadenas y las exclusiones), trae el mismo producto **igual o más barato** | En la ventana de la oferta, en el mismo recuadro | `El producto GM también está en la oferta «B» (del 01/11/2026 al 30/11/2026) a $9.00, igual o más barata que aquí ($10.00): mientras las dos estén vigentes se aplica el precio más bajo.` |
| Precio especial o negociado más caro que la lista general (`SPECIAL_ABOVE_GENERAL`) | Un renglón de una lista que no es general, o el precio del cliente o de su cadena al cotizar, sale más caro que la lista general | Ficha de la lista, panel «Precios especiales», catálogo, pedido guiado y borrador (en el escritorio, la ventana de la orden los muestra junto a cada línea) | Los textos están en [55 §2](55-precios-especiales-y-ofertas.md#2-de-dónde-sale-el-precio-gana-el-más-bajo) |

Notas sobre los avisos:
- Los de la oferta (`CHEAPER_OFFER`, `OFFER_ABOVE_GENERAL`) se calculan **al leer** la oferta, en toda respuesta (crear, cambiar, publicar, agregar renglón, abrirla). Una oferta **desactivada** no genera avisos en otras. `CHEAPER_OFFER` es una estimación conservadora: ante la duda avisa.
- **Idioma:** el servidor manda el texto en español (con fecha día/mes/año) como respaldo; la web del personal arma los avisos de precio, el nombre de la lista dedicada y la vigencia de una oferta **en el idioma de la interfaz y con las fechas de la compañía** (detalle en el [capítulo 55 §2](55-precios-especiales-y-ofertas.md#2-de-dónde-sale-el-precio-gana-el-más-bajo)). Los avisos de la ventana de la oferta siguen saliendo del servidor, en español.
- Los del pedido salen en el catálogo (al escoger el producto) y al guardar el borrador. Al volver a abrir un borrador solo quedan los del catálogo, porque los de la orden no se guardan.
- Si lo que cobra el pedido es un precio **del cliente** (o de su cadena) más bajo que la oferta, la tarjeta de la oferta lo dice: «Oferta: $9.00. Se cobra su precio negociado, que es más bajo.» (con el precio de la oferta).

## 3. Listas de precios

**Qué hace.** Una lista tiene nombre, vigencia (**desde** obligatorio, **hasta** opcional: vacío = sin fin), notas (hasta 500 caracteres), los **renglones** (producto o kit → precio, con foto opcional) y a quién **aplica**: a todos los clientes (lista general) o solo a clientes y cadenas escogidos (precios negociados: guantes, cajas, monitor, tirillas). Una lista de cadena alcanza a los clientes de la cadena **mientras la cadena esté activa**. **Una lista no lleva ofertas**: las promociones con vigencia, foto y precio especial van en una oferta (sección 4).

**Quién puede.** Ver: `sales.view`. Todo lo demás: `sales.pricelist`. Módulo `SALES_ORDERS`.

**Cómo se usa (pantalla).** **Contabilidad → Precios y ofertas** → sección **Listas de precios**.
1. **Nueva lista de precios**: nombre, «Vigente desde», «Hasta (opcional)», notas y la casilla «Aplica a todos los clientes». **Crear lista** la deja en **borrador**.
2. En la ventana de la lista: **Guardar datos**; **Renglones** (escoger **producto o kit**, escribir el precio, **Agregar**; cada renglón se puede cambiar de precio, quitar o ponerle foto; desde el Lote 276 cada renglón lleva además su regla **«Por paquete»**, [sección 11.2](#112-la-columna-por-paquete-de-la-lista-de-precios)); **Clientes** y **Cadenas** de la lista (**Agregar cliente**, **Agregar una cadena**; solo si no es general).
3. **Publicar**: desde ese momento la lista da precios en sus fechas. **Volver a borrador** la saca de uso. **Desactivar** / **Reactivar** la retiran o la devuelven (nunca se borra).
4. La lista de listas muestra nombre, vigencia, estado (Borrador / Programada / Vigente / Vencida), «Aplica a» y número de renglones; filtra por estado, busca por nombre y puede **Mostrar desactivadas** (el filtro vale para ofertas y listas). Las **listas dedicadas** («Precio especial de …», que crea la pantalla «Precios especiales» de la ficha del cliente o de la cadena) **se ocultan por omisión**: el interruptor **«Ver también los precios especiales»** las muestra.

**Cómo se usa (API).** `/api/v1/price-lists`:

| Acción | Llamada | Permiso |
|---|---|---|
| Ver listas (`q`, `state`, `includeInactive`) / una lista | `GET /price-lists` · `GET /price-lists/{publicId}` | `sales.view` |
| Crear en borrador | `POST /price-lists` `{ "name": "Precios negociados: guantes", "validFrom": "2026-11-10", "validTo": null, "appliesToAll": false, "notes": "…" }` | `sales.pricelist` |
| Editar (lo que no viene no cambia; `clearValidTo: true` quita la fecha final) | `PATCH /price-lists/{publicId}` | `sales.pricelist` |
| Publicar / volver a borrador | `POST …/publish` · `POST …/unpublish` | `sales.pricelist` |
| Desactivar / reactivar | `POST …/deactivate` · `POST …/reactivate` | `sales.pricelist` |
| Agregar o cambiar renglones (`sellByPack` y `salePackQty` opcionales, Lote 276) | `POST …/items` `{ "items": [ { "productPublicId": "…", "price": 12.5, "sellByPack": true, "salePackQty": 6 } ] }` | `sales.pricelist` |
| Cambiar el precio o la regla de paquete (al menos un dato) / quitar un renglón | `PATCH …/items/{itemId}` `{ "price": 11 }` o `{ "sellByPack": true, "salePackQty": 6 }` · `DELETE …/items/{itemId}` | `sales.pricelist` |
| Foto del renglón (JPG, PNG, WEBP o GIF) | `POST …/items/{itemId}/image` (multipart `file`) · `DELETE …/items/{itemId}/image` | `sales.pricelist` |
| Agregar / quitar clientes | `POST …/clients` `{ "clientPublicIds": ["…"] }` · `DELETE …/clients/{clientPublicId}` | `sales.pricelist` |
| Agregar / quitar cadenas | `POST …/chains` `{ "chainPublicIds": ["…"] }` · `DELETE …/chains/{chainPublicId}` | `sales.pricelist` |

Para ver también las listas dedicadas: `GET /price-lists?includeSpecial=true`.

**Campos y reglas.**

| Campo | Regla |
|---|---|
| Nombre | Obligatorio, hasta 120 caracteres. |
| Vigente desde | Obligatorio. |
| Hasta | Opcional; no puede ser anterior al «desde». Los dos extremos cuentan como vigentes. |
| Notas | Hasta 500 caracteres. |
| Aplica a todos los clientes | Una lista general no lleva clientes ni cadenas escogidos; una que no es general necesita al menos un cliente **o** una cadena para publicarse, y una publicada no se queda sin ninguno (primero se vuelve a borrador). |
| Renglones | Hasta 2000; solo productos o kits **propios** de la compañía y activos; sin repetir; precio de 0 en adelante con hasta 4 decimales. **Un kit de oferta no entra** en una lista (su precio va en una oferta). |
| Clientes | Hasta 2000; deben ser clientes activos. |
| Cadenas | Hasta 500; deben ser cadenas activas; las repetidas se ignoran. |
| Foto del renglón | JPG, PNG, WEBP o GIF (se comprueba por el contenido), hasta el tope del almacén de archivos. Por omisión el renglón muestra la foto del producto; si se le pone otra, esa manda. Quitarla solo la desliga: el archivo no se borra. |

**Cruces de listas.** Dos listas **publicadas** de la misma audiencia (dos generales, dos de clientes que comparten un cliente, o dos de cadenas que comparten una cadena) no pueden dar precio al mismo producto en fechas que se cruzan: el servidor lo rechaza con 409 y cita hasta 5 SKU. Listas de audiencia distinta **sí** pueden traer el mismo producto: una general y una de clientes o de cadenas, o una de cliente y una de cadena aunque el cliente sea de esa cadena. Entre ellas **gana el precio más bajo** (sección 2). Una **lista dedicada** («Precio especial de …») tampoco choca con una lista normal que incluya al mismo cliente. Los cruces se comprueban al publicar y en cada cambio de una lista publicada (fechas, renglones, clientes, cadenas, reactivar). Una lista de temporada encima de la base se permite si no repite productos. (Las **ofertas** no se cruzan con las listas ni entre sí en forma de error: sus choques son avisos, sección 2.)

**Listas dedicadas («Precio especial de …»).** Las crea sola la pantalla «Precios especiales» de la ficha del cliente o de la cadena (una por dueño y vigencia). Desde Precios y ofertas se pueden cambiar sus precios, agregar o quitar renglones, poner fotos, publicar, volver a borrador y desactivar; **no** se cambian su nombre, sus fechas, «aplica a todos» ni sus clientes o cadenas (422: se hace en la ficha). Detalle en el [capítulo 55](55-precios-especiales-y-ofertas.md#3-precios-especiales-ficha-del-cliente-y-de-la-cadena).

![Ventana de una lista de precios de clientes escogidos: datos, clientes de la lista y renglones](frontend/img/l228-lista-precios.png)

## 4. Ofertas

### 4.1 Qué es una oferta

Una **oferta** es una entidad aparte con: **nombre** (hasta 120 caracteres), **foto**, **vigencia** («Vale desde» obligatorio, «Hasta» opcional), **notas** (hasta 500), a quién **aplica** (todos los clientes; solo los clientes y cadenas escogidos; o todos menos los escogidos: ver 4.3 y el [capítulo 55 §5](55-precios-especiales-y-ofertas.md#5-ofertas-incluir-y-excluir-clientes-y-cadenas)) y sus **renglones** (hasta 500). Cada renglón es un **producto o kit que ya existe** con su precio de oferta, un **kit de oferta anterior** de la biblioteca («Usar un kit anterior») o un **kit de oferta nuevo** («Crear un kit nuevo») (4.4). **Nace publicada** (Lote 234: las ofertas no tienen borrador) y da precios mientras esté activa y vigente.

**Sin fecha de fin.** Si «Hasta» queda en blanco, **la oferta no vence**: vale hasta que alguien la desactive. La pantalla lo avisa en dos lugares: en la tarjeta («Sin fecha de fin: vale hasta que la desactive») y en la ventana, debajo del campo («“Hasta” está en blanco: la oferta no tiene fecha de fin y vale hasta que la desactive.»). Revise esto al crear una oferta de temporada.

### 4.2 Quién puede

Ver las ofertas: `sales.view`. Crear, cambiar, publicar, desactivar, poner fotos, escoger clientes y cadenas, y crear, reutilizar o cambiar kits de oferta: `sales.pricelist`. Módulo `SALES_ORDERS`. Los Lotes 229 y 231 no agregaron permisos.

### 4.3 Cómo se usa (pantalla)

**Contabilidad → Precios y ofertas → Ofertas.** Cada oferta es una tarjeta con su foto, nombre, estado, vigencia, a quién aplica y número de renglones. Se abre con un clic.

1. **Nueva oferta** → ventana con **Nombre de la oferta**, **Notas**, **Vale desde**, **Hasta (en blanco = sin fecha de fin)** y la casilla **Aplica a todos los clientes**. **Crear oferta** la deja **publicada desde ese momento** (Lote 234: **las ofertas no tienen borrador**): vale según sus fechas en cuanto tiene renglones («Oferta creada: ya vale según sus fechas. Agregue su foto y sus renglones.»). Si todavía no debe valer, póngale un «Vale desde» futuro.
2. **Foto de la oferta**: subir, cambiar o quitar (sección 5).
3. **A quién aplica** (público de la oferta). Hay tres modos: **todos los clientes** (`ALL`, las dos cajas vacías); **Incluir** (`INCLUDE`: «Solo estos clientes y cadenas reciben la oferta.») y **Excluir** (`EXCLUDE`: «Todos reciben la oferta menos estos clientes y cadenas.»). Cada caja admite clientes (**Agregar cliente**) y cadenas (**Agregar una cadena**). Llenar una caja deshabilita la otra («Quite lo escogido en la otra caja para usar esta.»). El **último** cliente o cadena de «Incluir» **no se quita**: su × no sale, la ventana dice «Una oferta «solo para» los escogidos necesita al menos un cliente o una cadena: agregue otro antes de quitar el último, o desactive la oferta.» y por API da 409. Una oferta «Incluir» se queda «Incluir» (para pasarla a «todos menos algunos», desactívela y cree otra). El último de «Excluir» sí se quita: pide confirmar («La oferta quedará para todos los clientes.») y la oferta pasa a `ALL` (esto **reemplaza** lo que decía el Lote 234: «ya no se rechaza quitar el último cliente»). Una oferta `INCLUDE` sin nadie escogido (recién creada, o de antes de este arreglo) **no aplica a nadie** y la ventana lo avisa: «Esta oferta todavía no aplica a nadie: escoja al menos un cliente.» Una `EXCLUDE` sin nadie escogido vale para todos. Detalle y API en el [capítulo 55 §5](55-precios-especiales-y-ofertas.md#5-ofertas-incluir-y-excluir-clientes-y-cadenas).
4. **Renglones** (hay tres maneras, y la pantalla lo explica: «Agregue un producto que ya existe con su precio de oferta, o un kit de oferta: use uno anterior de la biblioteca (con el precio que quiera) o cree uno nuevo.»):
   - **Escoger un producto**: se busca por SKU o nombre (con **Categoría** solo salen los de esa categoría y las que cuelgan de ella) y se escribe el **precio de oferta**; el renglón muestra al lado el precio de la lista general para comparar. El precio se cambia en su celda (al salir del campo) y el renglón se quita con su botón. Este buscador **ya no ofrece kits de oferta**: esos se agregan con los dos botones siguientes.
   - **Agregar varios productos** (2026-12-24): abre una ventana para escoger muchos de una vez, sin depender de las sugerencias. Se filtra por **Categoría** (incluye sus subcategorías) o por **SKU o nombre**; cada producto sale con su precio de venta. Se marcan los que se quieran —**Marcar los N de la lista** los marca todos— y se escribe el **precio de oferta** de cada uno (escribir el precio marca el producto). Lo marcado no se pierde al cambiar el filtro; abajo dice «Marcados: N». **Agregar (N)** los pone todos juntos como renglones. Los productos que ya están en la oferta y los kits no salen en la ventana. Se muestran hasta 200 por búsqueda («Se muestran los primeros 200. Acote con la categoría o la búsqueda para ver los demás.»). Si falta marcar: «Marque al menos un producto.»; si a alguno marcado le falta el precio o no es un número: «Escriba un precio de oferta válido para: SKU, SKU.» (los dos avisos son de la pantalla; no se envía nada). Si el servidor rechaza alguno (inactivo, de un cliente, ya está en la oferta), no se agrega ninguno y sale su mensaje.

     ![La ventana «Agregar varios productos a la oferta»: categoría, búsqueda, los productos marcados con su precio de oferta y el aviso del que no tiene precio](frontend/img/ofl-varios.png)

   - **Usar un kit anterior**: abre la **biblioteca de kits de oferta** (4.4). Se busca por SKU o nombre; cada kit muestra su foto, SKU, nombre, sus piezas y «Última oferta: «…» a $…» (o «Todavía no se ha usado en ninguna oferta»). Al escogerlo, **las piezas salen en solo lectura** («La composición de un kit anterior no se cambia; para otra composición, cree un kit nuevo.») y el **precio de oferta sale prellenado con el último** («Último precio: $41.94 (oferta «Enero»). Puede poner otro.»): **el precio sí se cambia**. **Agregar a la oferta** pone el renglón. Si el kit ya es renglón de esta oferta, sale «Ya está en esta oferta» y no se puede escoger otra vez.
   - **Crear un kit nuevo**: ventana con **SKU del kit**, **Nombre del kit**, **Precio de oferta del kit**, **Piezas del kit** (producto y cantidad; **Agregar pieza**; cada pieza lleva la casilla **No sustituible**) y la casilla **Ajustable al pedir** (nace desmarcada). La ventana muestra la «Suma de las piezas a su precio de venta», el «Ahorro para el cliente» (o «Ojo: la oferta sale … más cara que las piezas sueltas.»). **Crear kit** crea el producto, sus piezas y el renglón de un solo paso, y el kit **queda guardado en la biblioteca**: «Kit … creado, guardado en la biblioteca y agregado a la oferta.». Desde «Usar un kit anterior», **«Crear un kit nuevo con estas piezas»** pasa a esta pestaña con las piezas, el nombre y el precio ya puestos (el SKU en blanco), para el caso «el de noviembre, pero con otra pieza».
   - Las dos maneras de agregar un kit son pestañas de la misma ventana («Cómo agregar el kit»): se puede pasar de una a otra sin cerrarla.
   - Ejemplo: el kit normal es monitor + agujas; el kit de la oferta es monitor + agujas + tirillas, «al precio de las dos» (o las tirillas a mitad de precio). Para repetir la oferta de noviembre en enero: cree la oferta de enero y use **Usar un kit anterior**; no hay que teclear las piezas otra vez.
5. **Foto por renglón**: por omisión el renglón muestra la foto del producto; **Poner otra foto** la cambia y **Volver a la del producto** la quita. Los **Textos del shopper** de cada renglón y el botón **Shopper** (la circular en PDF, Excel o CSV) están en el [capítulo 81](81-shopper-de-la-oferta.md).
6. **Desactivar** (pide confirmar: «La oferta deja de aplicarse en los pedidos nuevos; un kit de oferta solo se sigue vendiendo si está en otra oferta vigente. Los pedidos ya hechos no cambian y se puede reactivar.») y **Reactivar**. No hay «Publicar» ni «Volver a borrador» (Lote 234): para sacar una oferta de uso se **desactiva**. Solo una oferta que hubiera quedado en borrador antes del Lote 234 muestra un único botón **Publicar** para sacarla de ahí (el script de cambios ya publicó las que estaban activas).
7. Los **avisos** (sección 2) salen en el recuadro «Avisos (no impiden guardar)». No son errores.

El estado se ve en la tarjeta: **Programada (todavía no empieza)**, **Vigente**, **Vencida** o **Desactivada**, y, aparte, el chip **Se aplica hoy** cuando la oferta está dando precios.

### 4.4 Kits de oferta y la biblioteca (Lote 231)

Un **kit de oferta** es un kit que **se arma al pedir**: no tiene existencia propia; cuando un cliente lo pide, el sistema reserva y despacha **sus piezas**. Por dentro es un producto, pero está marcado como kit de oferta: **no sale en Almacén → Productos e inventario** y **no se crea allí** (para un kit con existencia, un **kit armado**, vea [06 §8b](06-inventario-y-almacen.md#8b-kits-armado-y-de-oferta-lotes-68-231-y-232-2026-11-10)).

**La biblioteca de kits de oferta.** Todo kit de oferta que se crea **queda guardado** en la biblioteca (la composición; el precio no, aunque se recuerda el último). **Ya no está atado a una sola oferta**: una oferta lo usa con un renglón normal (su precio), y el mismo kit puede estar en varias ofertas a la vez. No hay una pantalla aparte de la biblioteca: se ve desde la ventana de la oferta, en **Usar un kit anterior**. Los kits que el Lote 229 había atado a una oferta pasaron a la biblioteca.

- **Usar un kit anterior.** La **composición no se cambia** (piezas, cantidades, «No sustituible» y «Ajustable al pedir»): si quiere otra, **cree un kit nuevo** (hay un atajo que copia las piezas). El **precio sí se cambia** en cada oferta, y la pantalla sugiere el **último**: el del renglón más reciente que sigue puesto en una oferta activa; si no queda ninguno, el más reciente de todos. Un kit que nunca se ha usado no tiene precio anterior: hay que escribirlo.
- **Crear un kit nuevo.** SKU, nombre, precio, piezas y «Ajustable al pedir». El SKU no se repite para el mismo dueño. La categoría y la categoría de impuesto salen de la primera pieza (la categoría solo si no se da otra); el precio de venta del kit es el que se dé (si no, el precio de oferta con el que se creó).
- **Se vende solo mientras esté en alguna oferta publicada y vigente** para el cliente: una oferta **publicada, activa y vigente hoy** (los dos extremos cuentan; sin «hasta» no vence) que aplique al cliente (a todos; a él, o a su cadena, entre los incluidos; o a todos menos él y su cadena) con un renglón activo de ese kit. Fuera de eso no sale en el catálogo del pedido y pedirlo da el error 422 de la sección 7. Si el kit está en dos ofertas vigentes, se cobra la más barata y sale el aviso `TWO_OFFERS`.
- **Un kit de venta permanente es una oferta sin fecha de fin**: ponga el kit en una oferta con «Hasta» en blanco.
- **El kit no se borra ni se da de baja.** Cuando ninguna oferta lo sostiene, simplemente no se vende; las órdenes y facturas que lo usaron lo siguen viendo (la línea guarda su copia). Si una oferta se **extiende** (se cambia o se quita su fecha de fin), se reactiva o se publica otra vez, el kit **vuelve a estar disponible** solo. Al desactivar o volver a borrador una oferta, sus kits salen de la venta salvo que estén en otra oferta vigente.
- **La composición queda fija una vez usado.** El kit cuenta como **usado** desde que tiene un renglón en cualquier oferta (aunque se haya quitado o la oferta esté desactivada) o una línea en cualquier orden de venta. Desde la pantalla, un kit nace con su renglón: por eso **«Cambiar kit»** (en el renglón) cambia **el nombre** y deja las piezas en solo lectura con la nota «La composición de un kit anterior no se cambia…». El SKU no cambia y el precio se cambia en el renglón. Solo por el API se puede crear un kit en la biblioteca sin ponerlo en una oferta y corregir sus piezas mientras nunca se use. Mandar la misma composición (aunque en otro orden) no cuenta como cambio.
- **Sustitución de piezas y «Ajustable al pedir»: solo aquí.** Las piezas de un kit de oferta se pueden **sustituir** al pedir, salvo las marcadas «No sustituible» (ver [18 §17.1](18-ordenes-de-venta.md#171-cambiar-una-pieza-del-kit-al-pedir-lote-230)); la marca se pone al crear el kit en la ventana de la oferta. «Ajustable al pedir» nace desmarcado. Ninguna de las dos cosas existe en un kit armado ni en un producto normal.
- **No se pone en una lista de precios.** Su precio va en una oferta (422).
- **No aparece en Productos e inventario** (ni en sus conteos, filtros o exportación, ni en la importación, ni en lo que se manda a integraciones). Su ficha por identificador sigue respondiendo y las órdenes y facturas lo nombran.

### 4.5 Cómo se usa (API)

`/api/v1/offers` (módulo `SALES_ORDERS`):

| Acción | Llamada | Permiso |
|---|---|---|
| Ver ofertas (`q`, `state`, `includeInactive`, `chainPublicId` = solo las vigentes que le aplican a esa cadena) / una oferta | `GET /offers` · `GET /offers/{publicId}` | `sales.view` |
| Crear (nace **publicada**, Lote 234) | `POST /offers` `{ "name": "Circular de noviembre", "validFrom": "2026-11-10", "validTo": null, "appliesToAll": true, "notes": "…" }` (el público también se manda como `"audienceMode": "ALL" \| "INCLUDE" \| "EXCLUDE"`) | `sales.pricelist` |
| Editar (lo que no viene no cambia; `clearValidTo: true` quita la fecha final; `audienceMode` cambia el público) | `PATCH /offers/{publicId}` | `sales.pricelist` |
| Publicar una oferta que quedó en borrador (de antes del Lote 234) · volver a borrador (solo por compatibilidad; la pantalla no lo ofrece) | `POST …/publish` · `POST …/unpublish` | `sales.pricelist` |
| Desactivar / reactivar | `POST …/deactivate` · `POST …/reactivate` | `sales.pricelist` |
| Foto de la oferta (JPG, PNG o WEBP) | `POST …/image` (multipart `file`) · `DELETE …/image` | `sales.pricelist` |
| Agregar o cambiar renglones («Usar un kit anterior» = un renglón con el `productPublicId` del kit; con un kit de oferta ya usado el `price` puede ir vacío y se pone el último) | `POST …/items` `{ "items": [ { "productPublicId": "…", "price": 9.5 } ] }` | `sales.pricelist` |
| Cambiar el precio / quitar un renglón | `PATCH …/items/{itemId}` `{ "price": 9 }` · `DELETE …/items/{itemId}` | `sales.pricelist` |
| Foto del renglón | `POST …/items/{itemId}/image` (multipart) · `DELETE …/items/{itemId}/image` | `sales.pricelist` |
| Shopper de la oferta y sus textos ([capítulo 81](81-shopper-de-la-oferta.md)) | `GET /offers/{publicId}/flyer?format=pdf` · `PATCH …/items/{itemId}` `{ "priceText": "3 x $6", "finePrint": "…", "highlight": "Nuevo" }` | `sales.view` · `sales.pricelist` |
| Agregar / quitar clientes | `POST …/clients` `{ "clientPublicIds": ["…"] }` · `DELETE …/clients/{clientPublicId}` | `sales.pricelist` |
| Agregar / quitar cadenas | `POST …/chains` `{ "chainPublicIds": ["…"] }` · `DELETE …/chains/{chainPublicId}` | `sales.pricelist` |
| «Crear un kit nuevo» y ponerlo ya en esta oferta (queda en la biblioteca) | `POST …/kits` `{ "sku": "OFERTA1", "name": "Monitor + agujas + tirillas", "price": 41.94, "adjustable": false, "components": [ { "productPublicId": "…", "quantity": 1, "notSubstitutable": false } ] }` → `{ productPublicId, sku, offer }` | `sales.pricelist` |
| Ver la biblioteca de kits de oferta (`q` = el SKU o el nombre contiene; `includeInactive`; hasta 500) | `GET /offers/kits?q=` → por kit: piezas, `lastPrice`, `lastOfferName`, `offerCount` (en cuántas ofertas activas está hoy), `compositionLocked`, `effectiveImagePublicId` | `sales.view` |
| Ver un kit de la biblioteca | `GET /offers/kits/{productPublicId}` (404 si no es kit de oferta) | `sales.view` |
| Crear un kit en la biblioteca sin ponerlo en una oferta | `POST /offers/kits` `{ "sku": "…", "name": "…", "components": [ … ], "adjustable": false, "salePrice": 41.94 }` | `sales.pricelist` |
| Cambiar un kit de la biblioteca (el nombre siempre; las piezas y «ajustable» solo si nunca se usó) | `PATCH /offers/kits/{productPublicId}` `{ "name": "…" }` | `sales.pricelist` |
| Cambiar un kit desde una oferta (compatibilidad; preferir el `PATCH` de la biblioteca) | `PUT …/kits/{productPublicId}` `{ "name": "…", "components": [ … ] }` (el kit debe estar en esa oferta) | `sales.pricelist` |

Claves de la respuesta de una oferta: `hasEndDate` (false = sin fecha de fin) y `validityText` («desde el 09/11/2026, sin fecha de fin» o «del … al …»; es el respaldo en español: la web lo arma con `validFrom` y `validTo` en el idioma de la interfaz y con el formato de fecha de la compañía); `state` (`DRAFT`, `SCHEDULED`, `ACTIVE`, `EXPIRED`); `inEffect` (se aplica hoy); `warnings[]` (los avisos); y, por renglón, `isOfferKit` (el renglón es un kit de oferta; un mismo kit puede estar en varias ofertas), `generalListPrice`, `imagePublicId` (foto propia) y `effectiveImagePublicId` (la que se muestra).

### 4.6 Campos y reglas de la oferta

| Campo | Regla |
|---|---|
| Nombre | Obligatorio, hasta 120 caracteres. |
| Vale desde | Obligatorio. |
| Hasta | Opcional; en blanco = no vence. No puede ser anterior al «desde». Los dos extremos cuentan como vigentes. |
| Notas | Hasta 500 caracteres. |
| Titular y letras pequeñas del shopper (`flyerTitle`, `finePrint`) | Opcionales, hasta 120 y 1000 caracteres ([capítulo 81](81-shopper-de-la-oferta.md)). |
| Textos del shopper de un renglón (`priceText`, `finePrint`, `highlight`) | Opcionales y libres, hasta 60, 300 y 40 caracteres. No cambian el precio que se cobra. |
| Aplica a todos los clientes / público (`audienceMode`: `ALL`, `INCLUDE`, `EXCLUDE`) | Una oferta para todos (`ALL`) no lleva clientes ni cadenas escogidos; una `INCLUDE` no aplica a nadie mientras no tenga al menos un cliente o una cadena; una `EXCLUDE` sin escogidos vale para todos. No se pasa a `ALL`, ni entre `INCLUDE` y `EXCLUDE`, con escogidos: quítelos antes. |
| Renglones | Hasta 500; productos o kits **propios** de la compañía y activos; sin repetir; precio de 0 en adelante con hasta 4 decimales. Si el producto ya está en la oferta, se le cambia el precio. Un kit de oferta de la biblioteca entra en cualquier oferta (también en varias a la vez); sin precio, toma el último con que se usó. |
| Clientes | Hasta 2000; deben ser clientes activos. |
| Cadenas | Hasta 500; deben ser cadenas activas; las repetidas se ignoran. |
| Foto | JPG, PNG o WEBP (sección 5). |

## 5. Fotos: del producto, del renglón y del kit

**La foto se guarda en el producto** (kits y kits de oferta incluidos) y se pone en el editor de producto, bloque **Foto** ([06 §2.5](06-inventario-y-almacen.md#25-foto-del-producto-y-categoría-con-subcategoría-lote-229-2026-11-09)). Los renglones de listas y ofertas traen **por omisión la foto del producto**, y se les puede poner otra.

**Cuál se muestra** (en la pantalla de precios y ofertas, en el catálogo del pedido guiado y en el cuadrito del producto), en este orden:
1. La foto del **renglón** (de la lista o de la oferta), si se le puso una.
2. La foto del **producto**.
3. Si es un **kit sin foto**, la de la **primera pieza (por orden) que tenga foto**.
4. Ninguna: el cuadrito sale vacío.

Quitar la foto de un renglón hace que vuelva a mostrarse la del producto.

| Quién | Qué puede |
|---|---|
| `sales.view` | **Ver** la foto de cualquier producto (también la de renglones y ofertas), **aunque no tenga `inventory.view`**. Los demás archivos del producto siguen exigiendo `inventory.view`. |
| `inventory.manage` | Subir, cambiar o quitar la **foto del producto** (la misma persona que edita el producto). |
| `sales.pricelist` | Subir, cambiar o quitar la foto de la **oferta**, la de sus **renglones** y la de los renglones de las **listas**. |

Reglas de la foto: **JPG, PNG o WEBP** (se comprueba por el contenido, no por la extensión; las listas de precios siguen aceptando también GIF en su renglón). El tope de tamaño es el del almacén de archivos (10 MB por omisión). Una foto con el lado mayor de más de **1200 px** se **reduce a 1200 px** en su mismo formato; si no se puede leer o reducir, se guarda tal cual. Quitar una foto solo la desliga: el archivo no se borra. Las fotos de promoción que ya existían (antes del Lote 229) se copiaron a la foto del producto donde faltaba. La importación de productos no tiene columna de foto.

El contenido de la foto se baja con `GET /files/{imagePublicId}`. `GET /api/v1/products/{publicId}/image` (`inventory.view` o `sales.view`) dice cuál es la foto propia (`imagePublicId`) y cuál se muestra (`effectiveImagePublicId`); `POST` / `DELETE` del mismo recurso (`inventory.manage`) la ponen o la quitan.

## 6. El catálogo del pedido

`GET /api/v1/sales-orders/catalog?clientPublicId=<cliente>` (`sales.view`) alimenta el pedido guiado: las **marcas** (`Product.Brand`) con productos activos, y por marca sus **ofertas vigentes** (tarjetas con foto) y la **lista completa** de productos y kits, cada uno con el precio ya resuelto para el cliente. Sin `clientPublicId`, los precios de la lista general y las ofertas que valen sin escoger cliente (las de todos y las `EXCLUDE`; ver el [capítulo 55 §5](55-precios-especiales-y-ofertas.md#5-ofertas-incluir-y-excluir-clientes-y-cadenas)).

- Solo productos propios, activos y **sin número de serie**.
- Las marcas se agrupan sin distinguir mayúsculas; los productos sin marca van al final (`brand = null`).
- **Ofertas de una marca** = los renglones de ofertas publicadas y vigentes que aplican al cliente (o a su cadena), **uno por producto** (el de la oferta más barata). Un **kit de oferta solo sale como tarjeta**, y solo mientras esté en alguna oferta publicada y vigente para el cliente. Un **producto normal en oferta** sale como tarjeta **y además** en la lista de su marca, con el precio resuelto.
- `isPromotion` = el producto está en una oferta vigente para el cliente; `price` y `priceSource` = lo que se cobrará (el más bajo de los cuatro candidatos de la sección 2: `CLIENT_LIST`, `CHAIN_LIST`, `OFFER` o `GENERAL_LIST`; `chainPublicId` / `chainName` dicen la cadena cuando sale de `CHAIN_LIST`); `offerPrice` = el precio de la oferta; `offerName`, `offerValidFrom`, `offerValidTo` = de qué oferta y hasta cuándo; `imagePublicId` = la foto ya resuelta (sección 5); `notices[]` = los avisos (sección 2) con su texto listo.
- `priceSource` `NONE` = **sin precio**: no se puede pedir sin `sales.price`.
- **«Nueva orden» ofrece los mismos kits de oferta que el pedido guiado** (Lote 234): en la ventana clásica de la orden, el selector de producto de cada línea trae, además de los productos, los kits de oferta de **este catálogo** para el cliente escogido (los de ofertas vigentes que le aplican hoy), con el precio de la oferta. Sin cliente escogido no ofrece ningún kit de oferta. Antes listaba cualquier kit de oferta y el servidor rechazaba al guardar los que no estaban en venta. Como una oferta nace publicada, un kit recién puesto en una oferta vigente sale en los dos sitios de inmediato.
- Cliente inexistente: 404 «Cliente no encontrado.»; cliente inactivo: 422 «El cliente está inactivo; no se le puede vender.»
- En la orden, la respuesta de crear o editar el borrador con líneas trae `linePrices[]` (de dónde salió cada precio y sus avisos); no se guarda en la base.

## 7. Validaciones y mensajes

**Listas de precios.**

| Campo / situación | Regla | Mensaje exacto | HTTP |
|---|---|---|---|
| Cuerpo | Obligatorio | `El cuerpo de la solicitud es obligatorio.` | 400 |
| Nombre de la lista | Obligatorio | `Indique el nombre de la lista de precios.` | 400 (`name`) |
| Nombre de la lista | Hasta 120 | `El nombre de la lista no puede pasar de 120 caracteres.` | 400 |
| Vigente desde | Obligatorio | `Indique desde qué fecha vale la lista.` | 400 (`validFrom`) |
| Hasta | No antes de «desde» | `La fecha «hasta» no puede ser anterior a la fecha «desde».` | 400 (`validTo`) |
| Notas | Hasta 500 | `Las notas no pueden pasar de 500 caracteres.` | 400 |
| Lista inexistente | — | `Lista de precios no encontrada.` | 404 |
| Renglón inexistente | — | `Renglón de la lista no encontrado.` | 404 |
| Lista desactivada | No se cambia | `La lista de precios está desactivada: reactívela para cambiarla.` | 422 |
| Renglones | Al menos uno | `Indique los productos y sus precios.` | 400 (`items`) |
| Renglones | Hasta 2000 | `Una lista admite como máximo 2000 renglones.` | 400 |
| Renglón sin producto | — | `Escoja el producto o kit de cada renglón.` | 400 |
| Renglón sin precio | — | `Indique el precio de cada renglón.` | 400 |
| Precio | 0 o más; hasta 4 decimales | `El precio no es válido.` / `El precio admite como máximo 4 decimales.` | 400 |
| Producto repetido | — | `El producto {SKU} viene repetido.` | 400 |
| Producto de un cliente de paso | Solo propios | `Solo se ponen en una lista productos propios de la compañía.` | 422 |
| Producto inactivo | — | `El producto {SKU} está inactivo: no se puede poner en la lista.` | 422 |
| Kit de oferta | Su precio va en una oferta | `El kit {SKU} es un kit de oferta: su precio va en una oferta, no en una lista de precios.` | 422 |
| Producto inexistente | — | `Producto no encontrado.` | 404 |
| Clientes | Al menos uno al agregar | `Escoja los clientes de la lista.` | 400 (`clientPublicIds`) |
| Clientes | Hasta 2000 | `Una lista admite como máximo 2000 clientes.` | 400 |
| Cliente inexistente | — | `Cliente no encontrado.` | 404 |
| Cliente inactivo | — | `El cliente está inactivo; no se le puede vender.` | 422 |
| Cliente que no está en la lista | — | `Cliente de la lista no encontrado.` | 404 |
| Clientes en una lista general | — | `La lista aplica a todos los clientes: no lleva clientes escogidos. Desmarque «aplica a todos» para escogerlos.` | 422 |
| Hacer general una lista con clientes o cadenas | — | `La lista tiene clientes o cadenas escogidos: quítelos antes de hacerla general (aplica a todos).` | 422 |
| Cadenas en una lista general | — | `La lista aplica a todos los clientes: no lleva cadenas escogidas. Desmarque «aplica a todos» para escogerlas.` | 422 |
| Cadenas | Al menos una al agregar | `Escoja las cadenas de la lista.` | 400 (`chainPublicIds`) |
| Cadenas | Hasta 500 | `Una lista admite como máximo 500 cadenas.` | 400 |
| Cadena inexistente / que no está en la lista | — | `Cadena no encontrada.` / `Cadena de la lista no encontrada.` | 404 |
| Cadena desactivada | — | `La cadena está desactivada: actívela o escoja otra.` | 422 |
| Cambiar nombre, fechas, «aplica a todos», clientes o cadenas de una lista dedicada | Se cambian en «Precios especiales» de la ficha | `Esta lista es el precio especial de «{dueño}»: el nombre, las fechas y a quién aplica se cambian en «Precios especiales» de su ficha.` | 422 |
| Publicar sin renglones | — | `Agregue al menos un renglón antes de publicar la lista.` | 422 |
| Publicar sin clientes ni cadenas (y no general) / quitar el último cliente o cadena de una publicada | — | `Escoja al menos un cliente o una cadena, o marque que la lista aplica a todos los clientes.` | 422 |
| Publicar una publicada | — | `La lista ya está publicada.` | 422 |
| Volver a borrador un borrador | — | `La lista ya está en borrador.` | 422 |
| Desactivar / reactivar lo que ya está así | — | `La lista ya está desactivada.` / `La lista ya está activa.` | 422 |
| Cruce con otra lista publicada | Sin precios dobles | `La lista se cruza con «{otra}» en las mismas fechas y para los mismos clientes o cadenas en: {SKU, …} y N más. Cambie las fechas o quite esos productos de una de las dos.` | 409 |
| Dos personas guardan a la vez | — | `La lista cambió al mismo tiempo. Recárguela e intente de nuevo.` | 409 |
| Foto sin archivo | — | `Adjunte la foto.` | 400 (`file`) |
| Foto del renglón que no es imagen | — | `La foto debe ser una imagen (JPG, PNG, WEBP o GIF).` | 400 |
| Foto demasiado grande | — | `El archivo no puede pasar de {n} MB.` | 400 |

**Ofertas.**

| Campo / situación | Regla | Mensaje exacto | HTTP |
|---|---|---|---|
| Cuerpo | Obligatorio | `El cuerpo de la solicitud es obligatorio.` | 400 |
| Nombre de la oferta | Obligatorio | `Indique el nombre de la oferta.` | 400 (`name`) |
| Nombre de la oferta | Hasta 120 | `El nombre de la oferta no puede pasar de 120 caracteres.` | 400 (`name`) |
| Vale desde | Obligatorio | `Indique desde qué fecha vale la oferta.` | 400 (`validFrom`) |
| Hasta | No antes de «desde» | `La fecha «hasta» de la oferta no puede ser anterior a la fecha «desde».` | 400 (`validTo`) |
| Notas | Hasta 500 | `Las notas no pueden pasar de 500 caracteres.` | 400 (`notes`) |
| Textos del shopper | Hasta su tope | Los mensajes están en el [capítulo 81 §7](81-shopper-de-la-oferta.md#7-mensajes-y-qué-hacer) | 400 |
| Oferta inexistente | — | `Oferta no encontrada.` | 404 |
| Renglón inexistente | — | `Renglón de la oferta no encontrado.` | 404 |
| Cliente que no está en la oferta | — | `Cliente de la oferta no encontrado.` | 404 |
| Kit inexistente (al cambiarlo desde una oferta) | — | `Kit de la oferta no encontrado.` | 404 |
| Kit de la biblioteca inexistente, o que no es kit de oferta | — | `Kit de oferta no encontrado.` | 404 |
| Oferta desactivada | No se cambia | `La oferta está desactivada: reactívela para cambiarla.` | 422 |
| Renglones | Al menos uno | `Indique los productos y sus precios de oferta.` | 400 (`items`) |
| Renglones | Hasta 500 | `Una oferta admite como máximo 500 renglones.` | 400 (`items`) |
| Renglón sin producto | — | `Escoja el producto o kit de cada renglón.` | 400 |
| Renglón sin precio | Obligatorio; solo un kit de oferta que ya se usó puede ir sin precio (toma el último) | `Indique el precio de oferta de cada renglón.` | 400 |
| Precio | 0 o más; hasta 4 decimales | `El precio no es válido.` / `El precio admite como máximo 4 decimales.` | 400 (`price`) |
| Producto repetido | — | `El producto {SKU} viene repetido.` | 400 |
| Producto de un cliente de paso | Solo propios | `Solo se ponen en una oferta productos propios de la compañía.` | 422 |
| Producto inactivo | — | `El producto {SKU} está inactivo: no se puede poner en la oferta.` | 422 |
| Producto inexistente | — | `Producto no encontrado.` | 404 |
| Clientes | Al menos uno al agregar | `Escoja los clientes de la oferta.` | 400 (`clientPublicIds`) |
| Clientes | Hasta 2000 | `Una oferta admite como máximo 2000 clientes.` | 400 |
| Cliente inexistente | — | `Cliente no encontrado.` | 404 |
| Cliente inactivo | — | `El cliente está inactivo; no se le puede vender.` | 422 |
| Clientes en una oferta para todos | — | `La oferta aplica a todos los clientes: no lleva clientes escogidos. Desmarque «aplica a todos» para escogerlos.` | 422 |
| Hacer «para todos» una oferta con clientes o cadenas | — | `La oferta tiene clientes o cadenas escogidos: quítelos antes de hacerla para todos.` | 422 |
| Cadenas en una oferta para todos | — | `La oferta aplica a todos los clientes: no lleva cadenas escogidas. Desmarque «aplica a todos» para escogerlas.` | 422 |
| Cadenas | Al menos una al agregar | `Escoja las cadenas de la oferta.` | 400 (`chainPublicIds`) |
| Cadenas | Hasta 500 | `Una oferta admite como máximo 500 cadenas.` | 400 |
| Cadena inexistente / que no está en la oferta | — | `Cadena no encontrada.` / `Cadena de la oferta no encontrada.` | 404 |
| Cadena desactivada | — | `La cadena está desactivada: actívela o escoja otra.` | 422 |
| Público de la oferta | `ALL`, `INCLUDE` o `EXCLUDE` | `El público de la oferta debe ser ALL (todos), INCLUDE (solo los escogidos) o EXCLUDE (todos menos los escogidos).` | 400 |
| `appliesToAll` y `audienceMode` que no coinciden | — | `“Aplica a todos” no coincide con el público escogido: indique solo el público (todos, solo los escogidos o todos menos los escogidos).` | 400 |
| Pasar entre `INCLUDE` y `EXCLUDE` con escogidos | — | `Quite los clientes y cadenas de la oferta antes de cambiar entre incluir y excluir.` | 422 |
| Publicar sin renglones (solo una oferta que quedó en borrador de antes del Lote 234, `POST …/publish`) | — | `Agregue al menos un renglón antes de publicar la oferta.` | 422 |
| Publicar una oferta `INCLUDE` sin clientes ni cadenas (solo una oferta que quedó en borrador de antes del Lote 234). Desde el Lote 234 **ya no** se rechaza desmarcar «aplica a todos»: la oferta queda sin aplicar a nadie hasta que se escoja un cliente o una cadena (quitar al último de una `INCLUDE` ya no se permite: fila siguiente) | — | `Escoja al menos un cliente o una cadena, o marque que la oferta aplica a todos los clientes.` | 422 |
| Quitar el último cliente o cadena de una oferta `INCLUDE` (`DELETE …/clients/{id}` o `…/chains/{id}`) | Quedaría sin clientes ni cadenas | `Una oferta «solo para» los escogidos necesita al menos un cliente o una cadena: agregue otro antes de quitar el último, o desactive la oferta.` | 409 |
| Publicar una publicada | — | No es un error (Lote 234): `POST …/publish` responde la oferta tal cual | 200 |
| Volver a borrador un borrador (`POST …/unpublish`, solo por compatibilidad: la pantalla no lo ofrece) | — | `La oferta ya está en borrador.` | 422 |
| Desactivar / reactivar lo que ya está así | — | `La oferta ya está desactivada.` / `La oferta ya está activa.` | 422 |
| Dos personas guardan a la vez | — | `La oferta cambió al mismo tiempo. Recárguela e intente de nuevo.` | 409 |
| Kit de oferta sin precio | — | `Indique el precio de oferta del kit.` | 400 (`price`) |
| Kit de oferta sin piezas | — | `Un kit necesita al menos un componente.` | 400 (`components`) |
| Kit de oferta con SKU repetido | — | `Ya existe un producto con ese SKU para ese dueño.` | 409 |
| Piezas inválidas del kit | Las de siempre de los kits | Ver [06 §8b.3](06-inventario-y-almacen.md#8b3-reglas-y-mensajes) | 400 |
| Cambiar las piezas, las cantidades, «No sustituible» o «Ajustable al pedir» de un kit que ya se usó en una oferta (aunque se haya quitado) o en un pedido | La composición no cambia; el nombre sí | `La composición del kit {SKU} ya no se puede cambiar porque ya se usó en una oferta o en un pedido: cree un kit nuevo con las piezas que quiera.` | 422 |
| Cambiar con `PUT /offers/{id}/kits/{kit}` un kit que no está en esa oferta | — | `Ese kit no está en esta oferta: cámbielo desde la biblioteca de kits de oferta.` | 422 |
| Importar productos con el SKU de un kit de oferta | El kit se cambia en la oferta | `Ese SKU es un kit de oferta: no se cambia por la importación de productos, sino en Contabilidad → Precios y ofertas.` | fila con error (`sku`) |
| Foto de la oferta o del renglón sin archivo | — | `Adjunte la foto.` | 400 (`file`) |
| Foto que no es JPG, PNG o WEBP | — | `La foto debe ser una imagen JPG, PNG o WEBP.` | 400 (`file`) |
| Foto demasiado grande | — | `El archivo no puede pasar de {n} MB.` | 400 |
| Almacén de archivos sin configurar | — | `El almacén de archivos no está configurado (Files:MasterKey); avise a soporte.` | 422 |

Los mensajes de los **precios especiales** (`/api/v1/special-prices/…`), del público de la oferta y de la desactivación de una cadena están completos en el [capítulo 55 §9](55-precios-especiales-y-ofertas.md#9-validaciones-y-mensajes).

**Pedido y permisos.**

| Campo / situación | Regla | Mensaje exacto | HTTP |
|---|---|---|---|
| Pedir un kit de oferta que no está en ninguna oferta publicada y vigente para el cliente | Solo se vende mientras esté en alguna oferta publicada, activa y vigente que aplique al cliente | `El kit de oferta {SKU} no está en ninguna oferta publicada y vigente para este cliente: no se puede vender.` | 422 |
| Cambiar o ajustar las piezas de un kit que no es de oferta | La sustitución y «Ajustable al pedir» solo valen en un kit de oferta | `El kit {SKU} no admite cambiar ni ajustar sus piezas al pedir: eso solo se puede en un kit de oferta.` | 400 |
| Producto sin ningún precio | — | `El producto {SKU} no tiene precio de venta: escriba el precio.` | 400 |
| Precio distinto del resuelto sin `sales.price` | — | `Cambiar el precio exige el permiso de precios (sales.price).` | 403 |
| Sin el permiso | — | `Falta el permiso 'sales.pricelist'.` | 403 |
| Módulo apagado | — | `El módulo 'SALES_ORDERS' no está habilitado para esta compañía.` | 403 |

Los mensajes de la foto del producto (`Adjunte la foto.`, `La foto debe ser una imagen JPG, PNG o WEBP.`) también salen al subirla desde el editor del producto.

## 8. Estatus y transiciones

**Lote 234 — las ofertas no tienen borrador.** Una oferta nace publicada y vale según sus fechas; se saca de uso con **Desactivar**. El estado «Borrador» y las transiciones Borrador ↔ Publicada de las tablas de abajo valen para las **listas de precios**; en una oferta solo queda «Borrador» si venía de antes del lote (se publica con su botón **Publicar**).

Ni la lista ni la oferta **usan el motor de estatus**: su estado sale de «publicada» y de las fechas, y solo se auditan publicar, volver a borrador y desactivar (bitácora `PRICE_LIST` y `OFFER`).

| Estado que se ve | Cuándo | ¿Da precios en pedidos nuevos? |
|---|---|---|
| **Borrador** | No está publicada | No |
| **Programada** (en la oferta: «Programada (todavía no empieza)») | Publicada, «desde» es futuro | No (todavía) |
| **Vigente** | Publicada y hoy cae entre «desde» y «hasta» (sin «hasta»: desde «desde» en adelante) | Sí |
| **Vencida** | Publicada y «hasta» ya pasó (una oferta sin «hasta» nunca vence) | No |
| **Desactivada** | `IsActive = 0` (cualquiera de las anteriores) | No; no se puede cambiar |

Transiciones de la **lista** y de la **oferta** (las mismas, con los mensajes de la sección 7):

| De → a | Quién | Qué valida | Efecto |
|---|---|---|---|
| Borrador → Publicada | `sales.pricelist` | Al menos un renglón; clientes o cadenas escogidos si no es para todos (en una oferta, si es `INCLUDE`). En la lista, además, sin cruces con otras publicadas | Empieza a dar precios en su vigencia. En la oferta, sus kits de oferta se pueden vender (si el cliente la recibe) |
| Publicada → Borrador | `sales.pricelist` | Que esté publicada | Deja de dar precios a los pedidos nuevos; los ya hechos no cambian. Sus kits de oferta salen de la venta, salvo los que estén en otra oferta vigente |
| Cualquiera → Desactivada | `sales.pricelist` | Que esté activa | Igual que borrador, y queda sin edición |
| Desactivada → Activa | `sales.pricelist` | Que esté desactivada; en la lista, si estaba publicada, que no se cruce con otra | Vuelve a su estado anterior |

Qué bloquea cada estado: una lista u oferta **desactivada** no se edita (ni renglones, ni clientes ni cadenas, ni fotos, ni kits) hasta reactivarla; una **publicada** sí se edita (en la lista, cada cambio vuelve a comprobar los cruces; en la oferta, los choques solo avisan); borrador, programada y vencida no afectan precios. Un **kit de oferta** solo se vende si está en **alguna** oferta publicada, activa y vigente que aplique al cliente.

## 9. Preguntas frecuentes del módulo

- **El vendedor ve el producto «Sin precio» en el pedido.** No hay lista vigente (del cliente, de su cadena ni general) ni oferta que lo traiga, y el producto no tiene precio de venta. Póngalo en una lista publicada y vigente, o dele precio de venta al producto.
- **Publiqué la lista y el pedido sigue con el precio de antes.** Revise la vigencia (¿empieza más adelante?), que no esté en borrador o desactivada, y que el cliente esté en la lista si no es general. Un pedido ya hecho no cambia.
- **Dos precios para el mismo producto.** Gana siempre el más bajo entre el precio del cliente, el de su cadena, la oferta y la lista general (sección 2); un precio especial más caro que la lista general no se cobra y el sistema avisa. Dos listas de la misma audiencia no pueden coexistir: el servidor lo rechaza con el 409 de cruce.
- **La oferta no aparece en el pedido.** Debe estar **publicada**, **activa**, vigente hoy y aplicar al cliente (para todos, él o su cadena entre los incluidos, o ni él ni su cadena entre los excluidos). Un kit de la oferta solo sale mientras la oferta valga.
- **Dejé «Hasta» en blanco.** La oferta no vence. Desactívela o póngale fecha cuando termine la promoción.
- **Salió un aviso amarillo en la oferta.** Es un aviso de precio, no un error: otra oferta igual o más barata coincide, o el precio sale más caro que la lista general. Se cobra el más bajo; revise si es lo que quería.
- **Quitar un cliente (o una cadena) de una lista publicada falla.** Es el último y la lista no es general: agregue otro o pásela a borrador primero. En una **oferta** la pantalla pide confirmar («La oferta quedará para todos los clientes.»): si confirma, la oferta pasa a «todos»; una oferta «solo para» a la que se le quita su única cadena queda para **todos los clientes**, no para nadie.
- **No encuentro el kit de la oferta en el pedido.** Revise que el kit esté en una oferta publicada, activa y vigente que aplique al cliente (un kit de oferta no se vende fuera de la vigencia, y tampoco aparece en Productos e inventario).
- **¿Dónde creo un kit?** Si se arma al pedir, en una oferta: **Crear un kit nuevo**. Si debe tener existencia en el almacén, en Productos e inventario → **Nuevo producto** → «¿Lo que va a crear es un kit?» → Sí ([06 §8b](06-inventario-y-almacen.md#8b-kits-armado-y-de-oferta-lotes-68-231-y-232-2026-11-10)).
- **¿Cómo repito en enero la oferta de noviembre?** Cree la oferta de enero y, en **Renglones**, use **Usar un kit anterior**: escoja el kit y confirme el precio (se sugiere el último). Las piezas no se teclean otra vez.
- **¿Puedo cambiar las piezas de un kit anterior?** No: la composición de un kit ya usado no cambia (se perdería lo que vieron las ofertas y los pedidos pasados). Use **Crear un kit nuevo con estas piezas** y cambie lo que necesite. El precio sí se cambia en cada oferta.
- **Quiero vender un kit siempre.** Póngalo en una oferta con «Hasta» en blanco (sin fecha de fin).
- **El kit no aparece en Productos e inventario.** Es normal: un kit de oferta vive en la biblioteca de kits de oferta, no en el inventario. Un kit con existencia es un kit armado.

Todos los mensajes anteriores están en la [FAQ del Lote 221](faq.md#lote-221--listas-de-precios-y-ofertas) (listas) en la [FAQ del Lote 229](faq.md#lote-229--ofertas-como-entidad-aparte-kits-de-oferta-y-foto-del-producto) (ofertas, avisos y fotos) y en la [FAQ del Lote 231](faq.md#lote-231--kit-de-oferta-con-biblioteca) (kits de oferta y su biblioteca).

## 10. Para soporte

- Listas: tablas `PriceList`, `PriceListItem` y `PriceListClient`; EntityType `PRICE_LIST` y el permiso `sales.pricelist` (sección «2026-11-07 — Lote 221» de `Diseño/logistica-db-update.sql`; propagación a roles clonados con la marca `L221_SALES_PRICELIST`).
- Ofertas (Lote 229): tablas `Offer`, `OfferItem` y `OfferClient`; EntityType `OFFER`; columnas `Product.ImageFileId` (foto del producto) y `Product.OfferId` (kit creado para una oferta, con índice filtrado; desde el Lote 231 ya no se usa); sección «2026-11-09 — Lote 229» del mismo archivo (idempotente). Sin permisos nuevos.
- Kits de oferta (Lote 231): columna `Product.IsOfferKit` (BIT, 0 por omisión) e índice filtrado `IX_Product_OfferKit`; la sección «2026-11-10 — Lote 231» de `Diseño/logistica-db-update.sql` (idempotente, sin permisos nuevos) marcó los kits que tenían `OfferId`. `Product.OfferId` **ya no se lee ni se escribe** (la columna se queda). El kit se sigue guardando como producto de tipo `KIT`; su vigencia es **calculada** (ver abajo).
- Cadenas y precios especiales (Lote 247): tablas `PriceListChain` y `OfferChain`, columnas `PriceList.SpecialClientId` / `SpecialChainId` (lista dedicada) y `Offer.AudienceMode`; el origen del precio de cada línea queda en `SalesOrderLine.PriceSource` y relacionadas. Detalle en el [capítulo 55 §12](55-precios-especiales-y-ofertas.md#12-para-soporte).
- Las columnas `Product.IsPromotion`, `PromoFrom`, `PromoTo` y `PromoImageFileId` **ya no se leen**: se quedan en la base sin uso (la foto de promoción se copió a `ImageFileId` donde faltaba). Una «promoción» vencida ya no bloquea ventas.
- Las listas y las ofertas se exponen por `PublicId` y nunca se borran. Los cambios quedan en la bitácora (entidades `PRICE_LIST` y `OFFER`).
- Las fotos son archivos (clase DOCUMENT) cifrados en el almacén de archivos; se ven con `GET /files/{publicId}`. La foto del producto es un archivo del producto; la de la oferta y la de sus renglones tienen como dueño la oferta (`OFFER`).
- La reducción a 1200 px usa SkiaSharp; en un servidor Linux sin su librería nativa la foto se guarda tal cual (sin reducir).
- Un kit de oferta «fuera de venta» es **calculado** (el producto sigue con `IsActive = 1`): se vende mientras esté en alguna oferta publicada, activa y vigente para el cliente, y vuelve solo al extender o reactivar la oferta. La biblioteca (`GET /offers/kits`) lista los kits por SKU; `offerCount` dice en cuántas ofertas activas está hoy.
- Scripts de Solutions: `02-kit-oferta1.sql` crea el kit de la biblioteca «OFERTA1» y la oferta «OFERTA1» (publicada, para todos, desde hoy en hora de Puerto Rico y sin fecha de fin, a $41.94); `06-lista-precios-inicial.sql` ya no pone OFERTA1 en la lista general. Detalle en `docs/lote229-decisiones.md`.

## 11. Venta por paquete en los precios y precio propio (Lote 276, 2026-12-30)

Dos cosas nuevas, que van juntas porque las dos dependen de **cuál precio gana**:

1. **«Se vende solo por paquete» es una regla del precio.** Cada precio lleva la suya: el de la ficha del producto y el de cada renglón de lista o de precio especial.
2. **El cliente y la cadena escogen qué precio se les da:** «Precio más bajo» (por omisión) o el de su propia lista.

No hay permisos nuevos. Módulo `SALES_ORDERS`.

### 11.1 La regla sale de donde sale el precio

- La regla dice: «este producto, a este precio, se pide en múltiplos de N unidades». N es **«Unidades del paquete de venta»** y no depende de ningún empaque del producto.
- **El precio sigue siendo por unidad.** Paquete de 6 a $2.00 la unidad = $12.00 el paquete.
- Al pedir, **manda la regla del precio que ganó**:

| El precio sale de… | Regla que se aplica |
|---|---|
| Un renglón de la lista general | La de ese renglón |
| Un renglón de una lista del cliente o de su precio especial | La de ese renglón |
| Un renglón de una lista de la cadena o de su precio especial | La de ese renglón |
| Una oferta | La del renglón de la oferta: suelto, suelto o por paquete, o solo por paquete (desde el Lote 277: [sección 12](#12-precio-por-paquete-en-la-oferta-lote-277-2026-12-30)) |
| La ficha del producto (no está en ninguna lista) | La de la ficha ([06 — Se vende solo por paquete](06-inventario-y-almacen.md#empaque-del-producto-2026-10-09)) |

- Sin excepciones: si gana la lista general y ese renglón exige paquete de 6, se pide de 6 en 6 aunque la lista del cliente no lo exija. Si gana la del cliente y su renglón no tiene regla, se pide suelto.
- **Un precio escrito a mano** (con `sales.price`) no cambia la regla: vale la del precio que habría ganado.
- Solo aplica a la **venta**. Un **aviso de salida** de ese producto sale en cualquier cantidad.
- **Datos que ya existían.** Los productos que ya se vendían «solo por paquete» conservaron la regla con las unidades de su empaque, y **sus renglones de lista la heredaron** con el mismo múltiplo. Nadie nota el cambio.

### 11.2 La columna «Por paquete» de la lista de precios

**Qué hace.** Dice, renglón por renglón, si ese precio se vende solo por paquete y de cuántas unidades.

**Quién puede.** Ver: `sales.view`. Cambiar: `sales.pricelist`.

**Cómo se usa (pantalla).** Contabilidad → Precios y ofertas → una lista → **Renglones**.
- **Al agregar un renglón**: debajo de *Producto o kit* y *Precio* están la casilla **«Se vende solo por paquete»** y el campo **«Unidades del paquete de venta»**. El campo se habilita con la casilla. Al escoger el producto **se propone la regla de su ficha** y debajo dice «En los pedidos se pide de 6 en 6. Es la regla de la ficha del producto; puede cambiarla.». Se puede cambiar o apagar antes de **Agregar**.
- **En cada renglón**: la columna **«Por paquete»** tiene la casilla y su cantidad. Marcar la casilla habilita la cantidad; se guarda al salir del campo o con Enter. Desmarcarla guarda en seguida y borra la cantidad.
- En una lista que no se puede editar (desactivada), la columna dice «Paquete de 6» o «—».
- **Exportar** saca la cantidad del paquete en su columna (vacía si el renglón se vende suelto).

**Cómo se usa (API).** `sellByPack` y `salePackQty` en `POST /price-lists/{publicId}/items` y en `PATCH …/items/{itemId}`.
- Lo que no viene no cambia. Un renglón **nuevo** sin `sellByPack` se vende **suelto**: por el API no hereda la regla de la ficha (eso lo propone la pantalla).
- `sellByPack: false` borra la cantidad.
- El `PATCH` acepta solo la regla, sin precio.
- La lectura de la lista trae `sellByPack` y `salePackQty` en cada renglón.
- **Importar y exportar listas de precios no existe en el API.**

| Campo | Regla | Mensaje | HTTP |
|---|---|---|---|
| `items[i].salePackQty` (alta) o `salePackQty` (cambio) | Con la casilla, la cantidad es obligatoria | `Indique cuántas unidades trae el paquete de venta.` | 400 |
| `items[i].salePackQty` o `salePackQty` | Mayor que 0, hasta 3 decimales | `Las unidades del paquete de venta deben ser un número mayor que 0 (hasta 3 decimales).` | 400 |
| `items[i].sellByPack` o `sellByPack` | Llega la cantidad sin la casilla, en un renglón que se vende suelto (solo por el API) | `Marque «Se vende solo por paquete» para indicar las unidades del paquete de venta.` | 400 |
| `price` | El `PATCH` no trae ni precio ni regla | `Indique el precio de cada renglón.` | 400 |

La pantalla avisa de los dos primeros antes de enviar, con el mismo texto, bajo la cantidad.

![Lista de precios: la columna «Por paquete» con la casilla y la cantidad de cada renglón](frontend/img/venta-paquete-precios-lista-es-escritorio.png)

### 11.3 «Precio más bajo» o precio propio

**Qué hace.** Es un ajuste del **cliente** y otro de la **cadena**. Dice cuál precio se le da:

| Ajuste | Qué hace |
|---|---|
| **Precio más bajo** (por omisión) | Como siempre: entre su lista, la de la cadena, la oferta vigente y la lista general, gana el más bajo (sección 2) |
| **Precio del cliente** (en el cliente) / **Precio de la cadena** (en la cadena) | Si el producto está en **su** lista vigente, se cobra ese precio, con su regla de paquete, **aunque haya otro más bajo o una oferta** |

«Su lista» es cualquier lista publicada y vigente hoy que lo incluye: su precio especial o una lista de clientes (o de cadenas) escogidos.

**Orden en que se resuelve el precio de un producto para un cliente:**

1. El **cliente** está en «Precio del cliente» y el producto está en su lista vigente → ese precio. Fin.
2. Si no, su **cadena** (activa) está en «Precio de la cadena» y el producto está en la lista vigente de la cadena → ese precio. Fin.
3. Si no → el **más bajo** entre los que apliquen: lista del cliente, de la cadena, mejor oferta y lista general. A igual precio, en ese orden.
4. Si no está en ninguna → el precio de la ficha del producto.

- El ajuste solo cambia algo en los productos que **están** en la lista propia. Los demás siguen por el más bajo.
- Una lista vencida, en borrador o desactivada **no cuenta**: ese producto se resuelve por el más bajo.
- El origen del precio (`priceSource`) se sigue guardando en la línea: `CLIENT_LIST` o `CHAIN_LIST` cuando sale del precio propio.
- Los clientes y cadenas que ya existían quedaron en «Precio más bajo»: ningún precio cambió.

**Ejemplos.** El mismo producto, con estos precios por unidad:

| Caso | Situación | Se cobra | Cómo se pide |
|---|---|---|---|
| V5 | Precio más bajo. Lista del cliente $2.00 sin regla; lista general $1.80 con paquete de 6 | $1.80, de la lista general | De 6 en 6 |
| V5b | Lo mismo, con la lista del cliente a $1.70 | $1.70, de la lista del cliente | Suelto |
| P1 | Precio más bajo. Su lista $2.00, general $1.80, oferta $1.60 | $1.60, de la oferta | Suelto |
| P2 | Precio del cliente, con los mismos precios | $2.00, de la lista del cliente. La oferta no le aplica | Como diga su renglón |
| P3 | Precio del cliente, pero el producto **no** está en su lista | $1.60, el más bajo de los demás | Como diga el precio que ganó |
| P4 | Cliente en Precio más bajo, su cadena en Precio de la cadena, producto en la lista de la cadena | El de la cadena | Como diga el renglón de la cadena |
| P5 | Cliente en Precio del cliente y cadena en Precio de la cadena, producto en las dos listas | El del cliente | Como diga el renglón del cliente |
| P6 | Precio del cliente, con su lista vencida o sin publicar | El más bajo de los que apliquen | Como diga el precio que ganó |

**Dónde se cambia.** En la ficha del cliente y en la ficha de la cadena, arriba del panel **«Precios especiales»**: [55 §14](55-precios-especiales-y-ofertas.md#14-precio-propio-y-venta-por-paquete-en-los-precios-especiales-lote-276-2026-12-30) (cliente) y [53 §12](53-cadenas.md#12-precio-de-la-cadena-lote-276-2026-12-30) (cadena). El del cliente pide `clients.update`; el de la cadena, `sales.chain`. **No** se cambia con `sales.pricelist`.

### 11.4 Avisos nuevos (no son errores)

Llegan con código 200 y no impiden guardar, publicar ni enviar.

| Aviso (código) | Cuándo | Dónde se ve | Texto |
|---|---|---|---|
| Precio propio más caro que la lista general, en la lista (`OWN_ABOVE_GENERAL`) | El cliente o la cadena dueños de un precio especial están en precio propio y un renglón cuesta más que la lista general vigente. Reemplaza a `SPECIAL_ABOVE_GENERAL`, porque aquí **sí se cobra** el más caro | Panel «Precios especiales» y ficha de su lista dedicada «Precio especial de …» («Avisos de la lista»). Una lista normal de clientes o cadenas escogidos sigue avisando con `SPECIAL_ABOVE_GENERAL` | `Precio propio más caro que la lista general: {SKU} a {precio} y en la lista general a {general}. Se cobra el precio propio, como dice la ficha.` |
| Precio propio más caro que la lista general, en el pedido (`OWN_ABOVE_GENERAL`) | Al cotizar un producto que se cobra por precio propio y sale más caro que la lista general | Catálogo, pedido guiado y borrador | `El precio propio «{lista}» pone {SKU} a {precio}, más caro que la lista general ({general}): se cobra el precio propio porque la ficha del cliente o de su cadena así lo dice.` |
| La oferta no les aplica (`OWN_PRICE_POLICY`) | Al abrir o cambiar una oferta: hay clientes o cadenas en precio propio, alcanzados por la oferta, con ese producto en una lista suya publicada y con fechas que se cruzan con lo que le queda a la oferta. Uno por producto | Ventana de la oferta, recuadro «Avisos (no impiden guardar)» | En pantalla: `La oferta no les aplica en {SKU} a estos clientes o cadenas: se les cobra el precio de su lista, como dice su ficha.` y debajo cada uno: «Cliente {nombre} · {precio}» o «Cadena {nombre} · {precio}». Por el API: `La oferta no aplica en {SKU} a: {nombres}. Se les cobra su precio propio (el de su lista), como dice su ficha.` (nombra hasta 5 y «y N más») |

- `OWN_PRICE_POLICY` trae en `ownPriceOwners[]` a todos: `ownerKind` (`CLIENT` o `CHAIN`), `ownerPublicId`, `ownerName` y `price` (el de su lista; con varias, el más bajo).
- Una oferta ya vencida no genera este aviso.
- Con precio propio, el pedido **no** muestra los avisos `TWO_OFFERS`, `OFFER_ABOVE_GENERAL` ni `SPECIAL_ABOVE_GENERAL` para ese producto: el único posible es `OWN_ABOVE_GENERAL`.

![Ventana de la oferta: el aviso con el cliente y la cadena a los que no les aplica y el precio que se les cobra](frontend/img/venta-paquete-precios-oferta-es-escritorio.png)

### 11.5 El catálogo del pedido

`GET /api/v1/sales-orders/catalog?clientPublicId=…` entrega la regla **ya resuelta para ese cliente**, junto al precio:

- `sellByPack` y `salePackQty`: la regla del precio que ganó (`salePackQty` vacío = se vende suelto).
- `packQty`: con la regla, las unidades del paquete de venta; sin ella, las del empaque de **despacho** del producto, solo como ayuda.
- A un cliente que paga su precio propio **no se le anuncia la oferta** de ese producto: no sale la tarjeta ni «en oferta», porque no le aplica.
- La respuesta de crear o editar el borrador trae la regla también en `linePrices[]`.

Cómo se ve al pedir: [48 §14](48-pedido-guiado.md#14-paquetes-y-unidades-productos-que-se-venden-solo-por-paquete-lote-276-2026-12-30).

### 11.6 Preguntas frecuentes

- **¿Por qué a este cliente le pide de 6 en 6 y a otro no?** Porque a cada uno le gana un precio distinto, y la regla va con el precio. Mire el origen del precio en la línea y la columna «Por paquete» de ese renglón.
- **Puse la regla en la ficha del producto y el pedido lo deja pedir suelto.** El precio está saliendo de una lista cuyo renglón no tiene la regla, o de una oferta. Marque «Por paquete» en ese renglón.
- **¿Por qué no le aplica la oferta?** El cliente (o su cadena) está en precio propio y tiene el producto en su lista. La ficha de la oferta lo avisa. Para que le aplique: cámbielo a «Precio más bajo» o quite el producto de su lista.
- **El cliente está en «Precio del cliente» y aun así se le cobró la lista general.** El producto no está en su lista vigente (o la lista venció o está en borrador). El ajuste solo vale para lo que está en su lista.

### 11.7 Para soporte

- Columnas `PriceListItem.SellByPack` / `SalePackQty` (`CK_PriceListItem_SalePack`), `Product.SalePackQty` (`CK_Product_SellByPack`), `Client.PricePolicy` y `ClientChain.PricePolicy` (`LOWEST` u `OWN`); sección «2026-12-30 — Venta por paquete en los precios y «precio propio»» de `Diseño/logistica-db-update.sql`.
- Reglas en `PriceListRules.Resolve`, `OfferRules.Resolve` (mismo orden en las dos), `PricePolicyCodes` y `SalesPackRules`. El precio resuelto (`ResolvedPrice`) lleva `SalePackQty` y `ByOwnPolicy`.
- Mensajes en inglés: `Localization/en/venta-por-paquete.json`.

## 12. Precio por paquete en la oferta (Lote 277, 2026-12-30)

Cada **renglón** de una oferta dice ahora **cómo se vende**: suelto, suelto o por paquete, o solo por paquete. El paquete lleva su propio precio («3 por $5.00»). El precio por paquete es **solo de las ofertas**: las listas de precios llevan únicamente la regla simple de la [sección 11](#11-venta-por-paquete-en-los-precios-y-precio-propio-lote-276-2026-12-30).

No hay permisos nuevos: ver con `sales.view`, cambiar con `sales.pricelist`. Módulo `SALES_ORDERS`.

### 12.1 Las tres formas de venta de un renglón

| Forma | Qué se escribe | Cómo se vende |
|---|---|---|
| **Suelto** | Solo el precio por unidad | Cualquier cantidad a ese precio |
| **Suelto o por paquete** | Precio por unidad y **«Paquete de»** N con su precio | Las sueltas al precio por unidad; **cada paquete completo** al precio del paquete |
| **Solo por paquete** | Lo mismo, con la casilla **«Solo por paquete»** | De N en N, al precio del paquete |

- **El sobrante va a precio suelto.** Con unidad a $2.00 y paquete de 3 por $5.00, un pedido de 7 son 2 paquetes ($10.00) y 1 suelta ($2.00): $12.00.
- **En el pedido el renglón es uno solo**, al precio por unidad, y el ahorro sale como **descuento por paquete**: [18 §35](18-ordenes-de-venta.md#35-precio-por-paquete-de-la-oferta-el-descuento-del-renglón-lote-277-2026-12-30).
- **Se guarda el precio total del paquete**, al centavo. No se guarda un precio por unidad del paquete: 3 por $5.00 da $1.6667 la unidad, y 300 × $1.6667 serían $500.01 en vez de $500.00.
- **«Paquete de» admite decimales** (hasta 3). Las unidades que no completan un paquete, también las fracciones, van a precio suelto.
- **Un kit no lleva precio por paquete**: en una oferta un kit se vende solo por unidad.

### 12.2 Cómo se usa (pantalla)

**Contabilidad → Precios y ofertas → Ofertas** → una oferta → **Renglones**. La tabla tiene la columna nueva **«Precio por paquete»**, después de **Precio de oferta**:

- Un renglón sin paquete muestra el botón **Poner paquete**.
- Un renglón con paquete dice **«Paquete de 3 = $5.00»** y debajo «16.67 % menos; sin descuento serían $6.00» (o «Sin descuento»), con un **lápiz** para cambiarlo. Si se vende solo así, lleva el chip **«Solo por paquete»**.
- Un kit dice **«Kit: solo por unidad»** y no tiene botón.

![Renglones de la oferta: la columna «Precio por paquete» con un kit, dos renglones «Paquete de 3 = $5.00» y uno «Solo por paquete»](frontend/img/precio-paquete-oferta-ficha-es-escritorio.png)

**Poner paquete** o el lápiz abren la ventana **«Precio por paquete: {SKU}»**:

1. **Precio por unidad**: el precio de oferta del renglón. Se puede cambiar aquí mismo.
2. **Paquete de**: cuántas unidades trae el paquete.
3. **Precio del paquete** y **% de descuento**: se escribe uno y el otro se calcula solo (12.3).
4. **Solo por paquete**: márquela para que se pida de N en N.
5. Debajo, el resultado: «Paquete de 3 = $5.00; sin descuento serían $6.00 (16.67 % menos).» y cómo se vende: «Se vende suelto a $2.00 la unidad o por paquete.» o «Se vende solo por paquete: en los pedidos se pide de 3 en 3.».
6. **Guardar** («Precio por paquete guardado.»). **Quitar paquete** lo borra y el producto vuelve a venderse suelto («Paquete quitado: el producto se vende suelto.»). Dejar los campos del paquete en blanco y guardar hace lo mismo.

![La ventana «Precio por paquete» con Precio por unidad 2, Paquete de 3, Precio del paquete 5, % de descuento 16.67 y el resultado debajo](frontend/img/precio-paquete-oferta-renglon-es-escritorio.png)

**Al agregar un producto**, la fila **Escoger un producto** tiene el botón **Poner paquete** junto a **Precio de oferta**: abre los mismos campos antes de **Agregar**.

**Agregar varios productos**: cada producto marcado tiene su botón **Poner paquete** (o **Quitar paquete**), que despliega **Paquete de**, **Precio del paquete**, **% de descuento** y **Solo por paquete** debajo de su precio. **Agregar (N)** pone los renglones con su paquete. Si algún paquete está mal, no agrega nada y dice «Revise el paquete de: {SKU, SKU}.».

![«Agregar varios productos a la oferta»: tres productos marcados, dos con paquete de 3 (uno «Solo por paquete») y uno sin paquete](frontend/img/precio-paquete-oferta-varios-es-escritorio.png)

### 12.3 Precio y porcentaje amarrados

El **% de descuento es una ayuda para escribir**; lo que se guarda es el **precio del paquete**. Escribir uno calcula el otro:

| Caso | Se escribe | Resultado |
|---|---|---|
| O5 | Unidad $2.00, paquete de 3, precio del paquete $5.00 | % de descuento = 16.67 |
| O6 | Unidad $2.00, paquete de 3, 15 % | Precio del paquete = $5.10 |
| O7 | Unidad $1.99, paquete de 3, 17 % | Precio del paquete = $4.96 y el % vuelve como 16.92 |

- En O7 el 17 % exacto daría $4.9551. El precio se redondea al centavo ($4.96) y el porcentaje se vuelve a mostrar con su valor real (16.92).
- Si cambia el **precio por unidad** de un renglón que ya tiene paquete, el precio del paquete **no cambia** (el porcentaje sí). La única excepción: un paquete sin descuento (a su precio normal) sigue al precio por unidad.
- Sin precio por unidad no se puede calcular: «Escriba primero el precio por unidad para calcular el paquete.».

### 12.4 Cómo se usa (API)

Los mismos endpoints de los renglones ([4.5](#45-cómo-se-usa-api)), con campos nuevos:

| Acción | Llamada |
|---|---|
| Agregar renglones con paquete | `POST /offers/{publicId}/items` `{ "items": [ { "productPublicId": "…", "price": 2, "packQty": 3, "packPrice": 5, "packOnly": false } ] }` |
| Poner o cambiar el paquete de un renglón | `PATCH /offers/{publicId}/items/{itemId}` `{ "packQty": 3, "packPrice": 5 }` |
| Marcar o quitar «Solo por paquete» | `PATCH …/items/{itemId}` `{ "packOnly": true }` |
| Quitar el paquete (vuelve a venderse suelto) | `PATCH …/items/{itemId}` `{ "clearPack": true }` |

- Lo que no viene no cambia. `packPrice` es el precio **total** del paquete y se guarda al centavo.
- La lectura trae, por renglón, `packQty`, `packPrice`, `packOnly` y, de solo lectura, `packRegularPrice` (lo que costarían sueltas esas unidades) y `packDiscountPct` (el % real). Sin paquete vienen vacíos.
- El catálogo del pedido (`GET /sales-orders/catalog`) y `linePrices[]` traen `packQty`, `packPrice` y `packOnly` cuando el precio que ganó es el de una oferta con paquete.

### 12.5 Validaciones y mensajes

Todos son **400**. Al agregar varios renglones el campo lleva el prefijo `items[i].`.

| Campo | Regla | Mensaje |
|---|---|---|
| `packQty` | Llega el precio del paquete sin sus unidades | `Indique cuántas unidades trae el paquete de la oferta.` |
| `packQty` | Mayor que 0, hasta 3 decimales | `Las unidades del paquete de la oferta deben ser un número mayor que 0 (hasta 3 decimales).` |
| `packPrice` | Llegan las unidades sin el precio del paquete | `Indique el precio del paquete de la oferta.` |
| `packPrice` | Mayor que 0 (también después de redondear al centavo) | `El precio del paquete debe ser mayor que 0.` |
| `packPrice` | No puede ser mayor que lo que cuestan sueltas sus unidades | `El precio del paquete ({precio}) no puede ser mayor que el de sus {N} unidades sueltas ({regular}).` |
| `packOnly` | «Solo por paquete» sin paquete | `Para vender solo por paquete, indique las unidades y el precio del paquete.` |
| `packQty` | El renglón es un kit | `El kit {SKU} no lleva precio por paquete: en una oferta un kit se vende solo por unidad.` |
| `price` | El `PATCH` no trae ningún dato | `Indique el precio de cada renglón.` |

La pantalla avisa de los seis primeros antes de enviar, con el mismo texto, bajo el campo. Además revisa el porcentaje: «El % de descuento debe ser un número desde 0 y menor que 100.».

### 12.6 El aviso de que una lista le gana a la oferta

**Para decidir qué precio gana se compara siempre el precio por unidad**, nunca el del paquete. Una oferta con unidad a $2.00 y 3 por $5.00 **pierde** contra una lista a $1.90 la unidad, aunque por paquete saliera a $1.67. A esos clientes se les cobra $1.90 y el paquete no se aplica.

La ficha de la oferta lo avisa en el recuadro **«Avisos (no impiden guardar)»**. No es un error: llega con código 200.

| Aviso (código) | Cuándo | Texto |
|---|---|---|
| Una lista le gana al precio por unidad (`OFFER_PACK_LOSES_TO_LIST`) | Un renglón con paquete tiene un precio por unidad que no le gana al de una lista publicada, con fechas que se cruzan con lo que le queda a la oferta y de alguien a quien la oferta alcanza, aunque por paquete saldría más barato. Uno por producto | En pantalla: `El precio por unidad de {SKU} en la oferta no le gana al de estas listas. A sus clientes se les cobra el precio de la lista y el paquete no se aplica:` y debajo cada lista: «Lista general {nombre} · {precio}» o «Lista {nombre} · {precio}». Por el API: `El precio por unidad de {SKU} en la oferta ({precio}) no le gana al de: {listas}. Con esas listas se cobra el de la lista y el paquete de {N} por {precio del paquete} no se aplica, aunque salga a {por unidad} la unidad.` (nombra hasta 5 y «y N más») |

- El aviso trae en `lists[]` todas las listas, de la más barata a la más cara: `priceListPublicId`, `name`, `isGeneral` y `price`.
- A igual precio también gana la lista del cliente o de la cadena (no la general).
- Una oferta ya vencida no genera este aviso.
- Qué hacer: baje el precio por unidad de la oferta por debajo del de la lista, o acepte que a esos clientes no les aplica.

![Ventana de la oferta: el aviso «El precio por unidad de … no le gana al de estas listas…» y debajo «Lista general … · $1.90»](frontend/img/precio-paquete-oferta-aviso-es-escritorio.png)

### 12.7 Qué precio gana: casos de borde

El orden de la [sección 11.3](#113-precio-más-bajo-o-precio-propio) no cambia. Lo nuevo es qué pasa con el paquete en cada caso:

| Caso | Situación | Resultado |
|---|---|---|
| O16b | Oferta a $2.00 con 3 por $5.00 contra una lista del cliente a $1.90 | Gana la lista: $1.90, **sin** descuento por paquete. La ficha de la oferta lo avisa (12.6) |
| O16c | La lista exige paquete de 6; gana una oferta que vende suelto | Se pide suelto, al precio de la oferta. **Si gana la oferta, manda su forma de venta** |
| — | Gana la lista | Manda la regla de la lista; la oferta no interviene |
| — | Dos ofertas vigentes del mismo producto | Como siempre: gana la de menor precio por unidad y sale el aviso `TWO_OFFERS` |
| O16e | Cliente o cadena en precio propio, con el producto en su lista, y una oferta de paquete más barata | El precio de su lista, sin descuento. La oferta no le aplica (`OWN_PRICE_POLICY`) |
| O16 | Precio escrito a mano en el pedido (`sales.price` o ajuste del vendedor) | El precio manual es el precio: **sin** descuento por paquete en ese renglón |
| O16d | Kit de oferta | La ficha no ofrece precio por paquete |
| O15 | La oferta cambia su paquete o vence después del pedido | El pedido, su factura y su devolución usan la **copia** que guardó el renglón |

La tabla de 11.1 queda así para la oferta: **si el precio sale de una oferta, la regla es la del renglón de la oferta** (suelto, con paquete o solo por paquete).

### 12.8 Datos que ya existían

- Los productos que tenían **«Se vende solo por paquete»** en su ficha y estaban en una oferta (vigente, futura, vencida o desactivada) quedaron **«Solo por paquete»** en esa oferta, con las mismas unidades y **al mismo precio** (paquete sin descuento). Sin esto habrían empezado a venderse sueltos cuando ganara la oferta.
- Los demás renglones quedaron sueltos, como estaban.
- Ningún precio ni total cambió.

### 12.9 Preguntas frecuentes

- **¿Por qué no aplica el paquete de la oferta a este cliente?** Porque su precio no sale de la oferta. Tres motivos posibles: una lista suya o la general tiene un precio por unidad igual o más bajo (12.6); el cliente o su cadena está en precio propio y tiene el producto en su lista; o el precio del renglón se escribió a mano.
- **¿Puedo poner solo el porcentaje?** Sí: escriba el % y el precio del paquete se calcula. Lo que se guarda es el precio, redondeado al centavo, y el % puede volver con otro valor (O7).
- **Marqué «Se vende solo por paquete» en el producto y la oferta lo vende suelto.** La ficha del producto ya no manda cuando gana la oferta. Marque **Solo por paquete** en el renglón de la oferta.
- **¿Puedo ponerle paquete a un kit?** No. Un kit se vende solo por unidad.
- **Cambié el paquete de la oferta. ¿Cambian los pedidos ya hechos?** No. Cada renglón guardó la copia del paquete con que se vendió.

### 12.10 Para soporte

- Columnas `OfferItem.PackQty`, `PackPrice` y `PackOnly` (`CK_OfferItem_Pack`, `CK_OfferItem_PackOnly`); sección «2026-12-30 — Precio por paquete en la oferta, con descuento por renglón» de `Diseño/logistica-db-update.sql`.
- Reglas en `PackPriceRules` (`FinalPack`, `PercentOf`, `PriceFromPercent`, `NoSaving`) y `OfferRules.Resolve` (`FromOffer`, `PackLosesToListMessage`). El precio resuelto (`ResolvedPrice`) lleva `Pack`.
- Mensajes en inglés: `Localization/en/venta-por-paquete.json`.
- Decisiones del lote: `docs/lote277-decisiones.md`.
