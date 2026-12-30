# 48 — Pedido guiado (web y app móvil)

<!-- kemi:staff -->

Lotes 223 y 226 (2026-11-07) — pedido de vendedores, partes P3 (web) y P4 (app móvil). El **pedido guiado** es otra puerta a la **misma orden de venta** del [capítulo 18](18-ordenes-de-venta.md): el vendedor arma el pedido en **cuatro pasos** (cliente, productos, entrega, autorización), se guarda como **borrador** en cada paso y al final lo **envía** confirmando quién es. La ventana «Nueva orden» sigue como siempre, para la oficina. Los precios salen de las listas y de las ofertas ([47](47-precios-y-ofertas.md)); el cliente nuevo nace como prospecto ([02 §1.8](02-clientes-y-contratos.md#18-cliente-prospecto-alta-mínima-y-aprobación-lote-222)).

> **Lote 238 (2026-11-11) — una sola forma de crear la orden, con dos modos.** El asistente de este capítulo y la ventana «Nueva orden» son **dos modos de la misma captura**: **Asistente** (por pasos, pantalla completa, pensado para tableta y celular) y **Formulario** (la ventana de siempre, todo a la vista, para escritorio). Hay **un solo botón «Nueva orden»**: abre el **último modo que usó esa persona** (por persona y compañía, guardado en el servidor: lo mismo desde cualquier aparato); si nunca ha escogido, el asistente en pantallas angostas (hasta 900 px) y el formulario en escritorio. Detalle en [18 §27](18-ordenes-de-venta.md#27-modo-de-captura-asistente-o-formulario-lote-238).

> **Capturas pendientes (Lotes 229, 230, 231 y 232).** El paso 2 cambió: tarjetas de oferta con el nombre de la oferta y su vigencia, cuadrito de foto en todo producto con foto, avisos de precio y «Cambiar» en las piezas de un kit de oferta del carrito (Lotes 231 y 232: el kit de oferta sale solo como tarjeta y solo si está en una oferta vigente; el kit armado sale como un producto más). Las capturas del paso 2, del carrito y del paso 3 de abajo son de antes (lote 228) y no muestran eso; hay que volver a tomarlas con el recorrido de Playwright.
>
> Capturas del recorrido del lote 228 (2026-11-07, datos de demostración): web en escritorio (claro y oscuro) y a 360 px. Siguen pendientes las de la **app móvil** (Pedidos → Mis pedidos, los pasos y la huella; el recorrido de Playwright no corre la app) y la del **diálogo de faltante** (es el mismo de [18 §6](18-ordenes-de-venta.md#6-solicitar-la-orden-validar-y-reservar-lote-58)).

## 1. Quién puede y dónde

- Módulo **Órdenes de venta (`SALES_ORDERS`)**.
- Permisos: **`sales.create`** arma, guarda y envía el pedido (rol **Ventas**, **Oficina de ventas** y Admin de compañía). Ver el catálogo y la lista usa `sales.view`. Dar de alta un cliente nuevo desde el paso 1 usa **`clients.create_basic`** (rol Ventas) o `clients.create`. Escoger otra dirección de entrega del cliente en la app usa `locations.read`.
- **Web**: Contabilidad → **Órdenes de venta** → botón **Nueva orden** (abre el asistente si es el modo de la persona) o el botón pequeño **Con asistente** (cambia de modo y abre el asistente), ruta `/sales-orders/new-order`. Sin ítem de menú propio.
- **App móvil**: **Inicio → Pedidos** (visible con `sales.create`; una persona «solo chofer» no lo ve). Dentro: **Mis pedidos** y **Nuevo pedido**. Detalles de la app en la [sección 6](#6-en-la-app-móvil).

## 2. Los cuatro pasos (web y app: la misma secuencia)

Barra de progreso arriba («Paso 2 de 4: Productos»). **Siguiente** guarda el borrador del paso que se deja; **Atrás** no guarda y la barra solo deja volver a pasos anteriores. Lo que se cambia al volver se guarda con el siguiente «Siguiente».

### Paso 1 — Cliente
- **Buscar cliente** por número, nombre o teléfono; la lista muestra nombre, pueblo y número. Un cliente prospecto sale marcado «Prospecto: pendiente de aprobación». El buscador toma el foco al entrar y la lista de clientes se despliega al enfocarlo (aunque no se escriba nada); se cierra al salir del campo.
- **Un solo cliente:** si la compañía tiene un solo cliente activo, el pedido lo trae escogido por omisión (una sola vez; si se toca «Cambiar», no se vuelve a escoger solo).
- **Cliente nuevo** abre el alta mínima (negocio, DBA, contacto, teléfono de 10 dígitos y extensión, teléfono 2, correo, SURI, dirección física, dirección postal opcional, forma de pago del cliente y fotos del registro de comerciante y del certificado de revendedor, con cámara o archivo). El cliente **nace prospecto**: el pedido se envía igual, pero no se despacha hasta que lo aprueben. Reglas y mensajes en [02 §1.8](02-clientes-y-contratos.md#18-cliente-prospecto-alta-mínima-y-aprobación-lote-222).
- **Almacén (Lote 235)**: la orden sale de **un** almacén. Con **un solo almacén activo** no se pregunta ni se muestra (se usa ese). Con **más de uno**, el campo **Almacén** sale **ya escogido con el almacén principal** de la compañía (dice «(principal)»); se puede cambiar, no es un campo vacío obligatorio. El almacén principal se marca en Almacén → Almacenes ([06 §1.7](06-inventario-y-almacen.md#17-almacén-principal-lote-235)). De ese almacén sale el «Disponible» del paso 2.
- **Datos del pedido**: **Pedido urgente** y **Nota del pedido** (hasta 500 caracteres); **Forma de pago** prellenada con la del cliente y editable (si cambia queda la marca «Cambió la forma de pago»); **Término del crédito** si la forma es Crédito. Detalle de las formas de pago en [18 §19](18-ordenes-de-venta.md#19-forma-de-pago-y-consignación-lote-222).
- «Siguiente» crea el borrador (`POST /sales-orders` con `step = CLIENT`): todavía **sin productos**.

![Paso 1: el cliente nuevo escogido (prospecto), pedido urgente con nota y la forma de pago prellenada](frontend/img/l228-paso1-cliente.png)
![Paso 1 en el tema oscuro](frontend/img/l228-paso1-cliente-oscuro.png)

![«Cliente nuevo»: el alta mínima con dirección física, forma de pago y las fotos de los documentos](frontend/img/l228-cliente-nuevo.png)

### Paso 2 — Productos
- Pestañas por **marca**; marcas sin producto activo no salen; los sin marca van al final («Sin marca»).
- Arriba de cada marca, sus **ofertas vigentes** como **tarjetas con foto**, con **+** y **−**. Cada tarjeta lleva el **nombre de la oferta**, hasta cuándo vale («Válida hasta el {fecha}») o, si la oferta no tiene fecha de fin, **«Sin fecha de fin»**, y el precio con el chip **Oferta** (al pasar el mouse dice «Precio de la oferta «{nombre}»»). Solo salen las ofertas **publicadas**, activas, vigentes hoy y que aplican a ese cliente ([47 §4](47-precios-y-ofertas.md#4-ofertas)). Un **kit de oferta** sale **solo como tarjeta** (no en la lista de la marca) y solo mientras esté en alguna oferta publicada y vigente para ese cliente ([47 §4.4](47-precios-y-ofertas.md#44-kits-de-oferta-y-la-biblioteca-lote-231)); un **kit armado** (con existencia) sale en la lista de su marca como cualquier producto.
- Si el precio que se cobrará es el **negociado del cliente** porque es más bajo que el de la oferta, la tarjeta lo dice: «Oferta: $9.00. Se cobra su precio negociado, que es más bajo.» (con el precio de la oferta). Entre el negociado y la oferta siempre gana el más bajo ([47 §2](47-precios-y-ofertas.md#2-de-dónde-sale-el-precio-de-una-línea)).
- Debajo, la **lista completa** de la marca: un **cuadrito con la foto** del producto (44 px, del alto del renglón; al pasar el mouse, enfocarlo o tocarlo se ve grande), SKU, nombre, casilla de **cantidad** (solo números enteros; teclearla agrega la línea) y el **precio**. **El cuadrito sale para todo producto con foto**, no solo para las ofertas: la que se muestra es la del renglón de la oferta o de la lista, si la tiene; si no, la del producto; si es un kit sin foto, la de su primera pieza con foto; si no hay ninguna, queda vacío ([47 §5](47-precios-y-ofertas.md#5-fotos-del-producto-del-renglón-y-del-kit)). El vendedor con `sales.view` ve las fotos aunque no tenga `inventory.view`. Un **producto normal que está en una oferta** sale además en la lista de su marca, con el precio de la oferta y el chip **Oferta**.
- **Avisos de precio** (texto pequeño junto al producto, en la línea del carrito con «Oferta «{nombre}»» y en el recuadro «Avisos de precio» del paso 3): «El producto … está en dos ofertas a la vez…» y «La oferta … pone … más caro que la lista general…». Solo informan: **se cobra el precio más bajo** y no impiden seguir ni enviar el pedido. Los textos exactos están en [47 §2](47-precios-y-ofertas.md#2-de-dónde-sale-el-precio-de-una-línea).
- El **buscador** por SKU o nombre toma el foco al entrar al paso. Con texto, busca en **todas las marcas** (productos y ofertas); sin texto, muestra la marca escogida.
- **Carrito** fijo abajo con el conteo y el subtotal; tocarlo muestra las líneas para corregir o quitar.
- El vendedor **no teclea precios**: las líneas viajan sin precio y el servidor pone el resuelto (capítulo [47](47-precios-y-ofertas.md)). Un producto «Sin precio» no se puede pedir, **salvo para quien tiene `sales.price`** (el Admin de compañía): en ese renglón aparece la casilla **Precio** (con el signo `$`, decimales hasta 4), a la derecha de la cantidad, que se habilita al poner la cantidad. Ese precio viaja como excepción en cada guardado de la orden (pasos 2, 3 y 4) y no se guarda en el producto ni en ninguna lista. Sin `sales.price`: `El producto {SKU} no tiene precio de venta: escriba el precio.` (400).
- Un kit de oferta se pide en piezas enteras. En la web, un kit de oferta **«Ajustable al pedir»** permite cambiar las **cantidades** de las piezas de esta orden (sigue igual: el precio del kit no cambia); en la app todavía no (se piden con las del catálogo).
- **Cambiar una pieza del kit (Lote 230; solo kits de oferta desde el Lote 231).** En el carrito, un kit de oferta muestra sus piezas (las ve cualquier vendedor con `sales.create`, aunque no tenga `inventory.view`); cada pieza con sustitutos válidos lleva **«Cambiar»**: la lista ofrece solo productos de la **misma categoría exacta** y el **mismo precio de venta**, en la misma cantidad. Al escoger uno, la pieza dice «en lugar de {SKU}» y se puede **«Deshacer»**. El precio del kit no cambia, no hay permiso aparte y las piezas «No sustituibles» no llevan el botón. Reglas y mensajes en [18 §17.1](18-ordenes-de-venta.md#171-cambiar-una-pieza-del-kit-al-pedir-lote-230).
- **Kit armado (Lote 232).** Es un producto con existencia: se pide como cualquier producto (cantidad, precio, foto), **no muestra piezas ni «Cambiar» ni «Ajustable»** y se reserva y despacha el kit mismo. Si no hay kits suficientes pasa lo de cualquier producto: al enviar, el sistema avisa del faltante (`No alcanza el inventario de {SKU}: pedido {n}, disponible {n}, faltante {n}.`, 409) y, si se decide dejarlo, el faltante queda en **backorder** ([18 §6](18-ordenes-de-venta.md#6-solicitar-la-orden-validar-y-reservar-lote-58)). Cómo se arma el kit: [06 §8b.2](06-inventario-y-almacen.md#8b2-kit-armado-cómo-se-usa-lote-232).
- **Disponible (Lote 235).** Cada renglón de la lista, cada tarjeta de oferta y cada línea del carrito dicen **«Disponible: N»**: lo disponible para vender **en el almacén de la orden** (la misma cuenta que usa Solicitar: en mano menos reservado, sin cuarentena, cruce de muelle ni renta; [18 §6](18-ordenes-de-venta.md#6-solicitar-la-orden-validar-y-reservar-lote-58)). En un **kit de oferta** es cuántos kits **completos** se pueden armar con sus piezas en ese almacén; en un **kit armado**, su propia existencia.
- **Disponible de un kit, desglosado por pieza (Lote 236).** La tarjeta de un **kit de oferta** (y su línea en el carrito) dice **«Se pueden armar: N»** (kits completos en el almacén de la orden) y debajo una lista corta con cada pieza: SKU, nombre, **× cuántas lleva cada kit** y **«N disp.»** (lo disponible de esa pieza en ese almacén); la pieza que **limita** (la que menos kits da) va resaltada con el distintivo **«Limita»** (si empatan, todas las empatadas). Ejemplo: «52800 Tirillas × 6 — 14,022 disp. · Limita» y «070120 Monitor × 1 — 5,000 disp.» → se pueden armar 2,337. Con **más de 3 piezas** la lista va plegada: «Ver piezas (N) · limita {SKU}» (se toca para abrirla). Si en el carrito se **cambió una pieza**, el desglose y la cuenta usan la **pieza real** de la orden. El distintivo «Backorder: N» y la nota «Hay disponible en {almacén}» siguen igual, contados con las piezas. Un **kit armado** (tiene inventario propio) **no se desglosa**: dice «Disponible: N» como cualquier producto.
- **El carrito fijo no deja ver la lista por detrás (Lote 236).** En el teléfono (menos de 720 px) el bloque de abajo (carrito, Atrás / Siguiente y la nota del borrador) queda pegado al borde inferior de la pantalla, con fondo opaco de lado a lado: la lista ya no se ve pasar por debajo ni por los lados, y al llegar al final el último renglón queda completo encima del bloque. La mascota Kemi y, en un ambiente de pruebas, la cinta roja «TEST · …» quedan **por encima** del bloque (la cinta se ve siempre; Kemi se puede arrastrar a otra esquina).
- **Pedir más de lo disponible se permite (backorder).** No se bloquea: el vendedor puede saber que viene una compra de camino. El renglón queda **marcado en rojo** con el distintivo **«Backorder: N»** y el texto «Solo hay X disponibles en {almacén}; N quedan en backorder.» (con 1: «Solo hay 1 disponible en {almacén}; …»; sin nada: «No hay disponible en {almacén}; N quedan en backorder.»). El mismo aviso sale en el **carrito** y en el **resumen del paso 3**. El paso avanza y el borrador se guarda con la cantidad completa.
- **Nota de otros almacenes.** Si el producto tiene disponible en **otro** almacén activo, debajo del renglón sale una nota informativa: «Hay disponible en {almacén}: N» o, si son varios, «Hay disponible en: {almacén A} N · {almacén B} M». Solo informa (la orden sigue saliendo de su almacén; para venderlo del otro se cambia el almacén en el paso 1). Con un solo almacén no sale nada.
- **Productos que se venden solo por paquete (2026-12-15; cambió con el Lote 276).** La regla ya no sale del empaque del producto: sale **del precio que le toca a ese cliente** ([47 §11](47-precios-y-ofertas.md#11-venta-por-paquete-en-los-precios-y-precio-propio-lote-276-2026-12-30)). Si ese precio tiene la regla, el renglón dice en chico **«Paquete de N»** (también en la tarjeta de oferta y en el carrito) y la cantidad se escribe en dos casillas amarradas, **Paquetes** y **Unidades**, con **+** y **−** de paquete en paquete: ver la [sección 14](#14-paquetes-y-unidades-productos-que-se-venden-solo-por-paquete-lote-276-2026-12-30). La cantidad tiene que ser **múltiplo de N**: paquete de 6 → 6, 12, 18… pero no 2. Si se teclean unas unidades que no son múltiplo, debajo del renglón sale en rojo «La cantidad de {SKU} debe ser múltiplo de {N} (paquete de {N} unidades). Por ejemplo: {N}, {2N}, {3N}.» y **no se puede avanzar ni enviar** hasta corregirla («Hay cantidades que no son múltiplo de su paquete: corríjalas (el detalle sale en rojo bajo cada producto).»). El servidor lo revisa igual (400) en el borrador, en el pedido sin conexión, en la adición y en la modificación. Un producto **sin** la regla se pide de a uno, con una sola casilla. En un kit se revisa el kit si su precio tiene la regla, nunca sus piezas.
- «Siguiente» guarda con `step = PRODUCTS`: desde aquí la orden necesita al menos un producto.

![Paso 2: un producto que se vende solo por paquete con 2 unidades: «Paquete de 6» y el aviso en rojo bajo el renglón](frontend/img/paquete-error.png)
![El mismo renglón en el tema oscuro](frontend/img/paquete-error-oscuro.png)
![A 360 px: el aviso completo encima del carrito fijo](frontend/img/paquete-error-movil.png)
![En el carrito: el paquete en chico y el mismo aviso](frontend/img/paquete-carrito.png)

![Paso 2: pestañas por marca, la oferta con foto y la lista de la marca con el precio de la lista](frontend/img/l228-paso2-productos.png)
![Paso 2 en el tema oscuro](frontend/img/l228-paso2-productos-oscuro.png)

![El carrito abierto: las líneas para corregir o quitar, con el subtotal](frontend/img/l228-carrito.png)

### Paso 3 — Entrega
- **Entrega** (se lleva al cliente) o **Recogido** (lo recoge: no lleva cargo de envío). Con «Entrega», el destino por omisión es la **dirección física del cliente**; se puede escoger otra dirección (consignatario) del cliente o crear una (en la web).
- **En consignación**: solo si la forma de pago es Consignación.
- **Medio del pedido** (2026-12-15, opcional): por dónde llegó el pedido, en chips: **Visita presencial**, **Llamada telefónica**, **Mensaje de texto / WhatsApp**, **Correo** u **Otro**. En la app viene escogido «Visita presencial»; en la web no viene ninguno. Tocar el escogido lo quita. Se ve en la ficha de la orden («Medio del pedido»), queda en su historial como cualquier otro cambio y las adiciones y modificaciones conservan el de la orden. Viaja también con los pedidos tomados sin conexión.
- **Fecha requerida** (opcional). En la app se escribe `AAAA-MM-DD` (los guiones se ponen solos) o se escoge con el botón **Calendario**, que abre el calendario del teléfono desde **hoy** (no deja escoger un día que ya pasó; si se escribe uno, el campo avisa «Esa fecha ya pasó: escoja hoy o un día después.»). **Quitar fecha** la deja vacía. Una fecha mal escrita no deja seguir: «Escriba la fecha como año-mes-día (2026-11-20) o déjela vacía.». El calendario necesita la app actualizada (APK nuevo); en una app anterior el botón no abre nada y la fecha se sigue escribiendo.
- **Avisos de precio**: si algún producto del carrito tiene un aviso (dos ofertas a la vez, o una oferta más cara que la lista general), el paso muestra el recuadro «Avisos de precio» con el SKU y el texto, y la nota «Estos avisos son para que lo sepa, no impiden enviar el pedido.» (hasta el Lote 276 empezaba con «Se cobra siempre el precio más bajo;», que ya no es cierto para un cliente en precio propio). Los de la orden guardada solo están en la respuesta de guardar el borrador; al volver a abrirlo quedan los del catálogo.
- **Resumen**: subtotal, IVU, **cargo de envío** (con su «Por qué») y **total**. Lo calcula el servidor con la regla de la compañía y del cliente ([18 §20](18-ordenes-de-venta.md#20-cargo-de-envío-lote-222)); cambiar entrega/recogido o el destino guarda el borrador al momento para recalcular.
- **Productos que quedan en backorder (Lote 235)**: debajo del resumen, la lista de las líneas que piden más de lo disponible en el almacén de la orden, con «Backorder: N» y «Solo hay X disponibles en {almacén}; N quedan en backorder.», y la nota «Puede enviar el pedido así: se reserva lo disponible y lo demás queda en backorder hasta que llegue inventario.». No impide seguir.

![Paso 3: entrega a la dirección física y el resumen con el cargo de envío de $12 y su porqué](frontend/img/l228-paso3-entrega.png)
![Paso 3 en el tema oscuro](frontend/img/l228-paso3-entrega-oscuro.png)
![Paso 3: «Medio del pedido» con «Llamada telefónica» escogido](frontend/img/medio-pedido-paso3.png)
![«Medio del pedido» en la ficha de la orden](frontend/img/medio-pedido-ficha.png)

### Paso 4 — Autorización y envío
- **Backorder ya visto (Lote 235).** Si al enviar alguna línea pide más de lo disponible (el vendedor ya vio «Backorder: N» al capturar), el pedido se envía **aceptando el backorder** (`allowBackorder`), sin el diálogo de faltante: se reserva lo disponible y lo demás queda en backorder. El diálogo de faltante de siempre solo sale si el inventario cambió entre la captura y el envío (otra venta se lo llevó).
- **Nombre de quien autoriza** (hasta 150 caracteres) y **firma dibujada** (con el mouse o el dedo; se sube como imagen PNG). Son **obligatorios solo si el cliente exige la firma de quien autoriza el pedido**; si no, son opcionales.
- **Enviar pedido**:
  - **Web** (desde el Lote 278, 2026-12-30): **no pide contraseña**. El pedido sale al pulsar el botón. Decisión de Luis: en la web el cliente no está delante para firmar; el detalle está en [18 §30](18-ordenes-de-venta.md#30-confirmar-el-envío-del-pedido-siempre-con-la-ventana-de-la-sesión-o-desde-la-red-preferida-lote-261).
  - **App**: pide confirmar quién envía, con **huella o rostro**; si el teléfono no tiene o no se confirma, pide la **contraseña** (más el código MFA si hace falta).
- Luego el servidor **solicita** la orden: valida inventario y crédito y reserva (igual que «Solicitar» en [18 §6](18-ordenes-de-venta.md#6-solicitar-la-orden-validar-y-reservar-lote-58)). Si falta inventario o se excede el crédito aparece el **diálogo de faltante** de siempre: se repite el envío con backorder, o con la autorización de crédito (`orders.credit_override`).
- **Pantalla final**: número `OV-#####`, total, y **Nuevo pedido**. Si el cliente es prospecto: «El cliente es nuevo y está pendiente de aprobación por la compañía: el pedido quedó reservado, pero no se puede despachar todavía.»

![Paso 4: nombre de quien autoriza y la firma dibujada](frontend/img/l228-paso4-firma.png)
![Paso 4 en el tema oscuro](frontend/img/l228-paso4-firma-oscuro.png)

![El paso 4 en la web desde el Lote 278: «Enviar pedido» ya no abre la ventana de la contraseña](frontend/img/l278-web-enviar.png)

![Pantalla final de un cliente prospecto: el número, el total y «cliente nuevo pendiente de aprobación»](frontend/img/l228-enviado.png)
![Pantalla final en el tema oscuro](frontend/img/l228-enviado-oscuro.png)

**A 360 px** (celular en el navegador): los mismos pasos, sin desplazamiento horizontal de la página.

![Paso 1 a 360 px](frontend/img/l228-movil-paso1.png) ![Paso 2 a 360 px](frontend/img/l228-movil-paso2.png) ![Carrito a 360 px](frontend/img/l228-movil-carrito.png) ![Paso 3 a 360 px](frontend/img/l228-movil-paso3.png) ![Paso 4 a 360 px](frontend/img/l228-movil-paso4.png) ![Pedido enviado a 360 px](frontend/img/l228-movil-enviado.png)

**Después del envío** (recorrido completo): el supervisor de ventas aprueba al cliente en su ficha ([02 §1.8](02-clientes-y-contratos.md#18-cliente-prospecto-alta-mínima-y-aprobación-lote-222)) y la oficina despacha desde la orden, factura ([19](19-facturacion.md)) y la pasa a QuickBooks ([49](49-quickbooks.md)).

![La orden enviada: urgente, entrega, crédito a 30 días, quien autoriza con su firma, el kit con sus piezas y el cargo de envío](frontend/img/l228-orden.png)

**Pedido en consignación**: con la forma de pago Consignación y «Recogido», sin cargo de envío; el precio negociado del cliente gana a la lista general.

![Paso 3 de un pedido en consignación: Recogido, «En consignación» y sin cargo de envío](frontend/img/l228-consignacion-entrega.png)

## 3. El borrador

- Cada «Siguiente» deja la orden como **borrador** en Órdenes de venta (`DRAFT`). Si el navegador se cierra o el celular se apaga, el borrador está ahí; **no hay modo sin señal** (sin señal no se avanza y la app avisa).
- **Web**: tras el primer guardado la dirección queda `?order=<publicId>`; abrirla retoma el borrador en el primer paso pendiente. Una orden que ya no es borrador no se edita ahí: «La orden {número} ya no es un borrador: ábrala en Órdenes de venta.»
- **App**: un borrador de «Mis pedidos» se abre en el pedido donde se quedó; lo demás se ve en una hoja de solo lectura.
- El paso **no se guarda** en la base: solo dice qué validar al guardar.
- **Lote 238 — seguir en el otro modo.** Mientras la orden sea borrador: en el asistente, el botón **Cambiar al formulario completo** (arriba a la derecha) abre **ese mismo borrador** en la ventana (si aún no se guardó nada, abre una ventana nueva); en la ventana, **Cambiar al asistente** (arriba a la derecha) guarda lo escrito **si está completo** y retoma el borrador en el asistente; si está a medias (p. ej. falta el producto) **no se bloquea**: el asistente retoma lo último guardado y ahí se termina paso a paso. Cambiar de modo **deja ese modo como el de la persona**.
- **Lote 238 — abrir un borrador de la lista.** En Órdenes de venta, tocar una fila en **borrador** abre el **asistente** (en el paso donde iba) si ese es el modo de la persona, y la ventana si es el formulario. Una orden que ya no es borrador se abre siempre en la ventana de detalle.

## 4. Cómo se usa (API)

| Acción | Llamada | Permiso |
|---|---|---|
| Catálogo del cliente | `GET /api/v1/sales-orders/catalog?clientPublicId=…` | `sales.view` |
| Crear el borrador (paso 1) | `POST /api/v1/sales-orders` `{ "clientPublicId": "…", "isUrgent": true, "notes": "…", "paymentMethod": "CREDIT", "paymentTerm": "NET30", "step": "CLIENT" }` | `sales.create` |
| Guardar otro paso | `PATCH /api/v1/sales-orders/{publicId}` `{ "lines": [ { "productPublicId": "…", "quantity": 2 } ], "step": "PRODUCTS" }`; `{ "deliveryMode": "DELIVERY", "consigneePublicId": "…", "step": "DELIVERY" }`; `{ "authorizedByName": "Ana Pérez", "step": "AUTHORIZATION" }` | `sales.create` |
| Subir la firma (PNG o JPG) y el nombre | `POST /api/v1/sales-orders/{publicId}/signature` (multipart: `file`, `authorizedByName` opcional) | `sales.create` |
| Quitar la firma | `POST /api/v1/sales-orders/{publicId}/signature/remove` | `sales.create` |
| Enviar el pedido | `POST /api/v1/sales-orders/{publicId}/submit` `{ "authMethod": "PASSWORD", "password": "…", "mfaCode": "123456", "allowBackorder": false }` | `sales.create` |

- **Medio del pedido** (2026-12-15): `orderMedium` en el POST y el PATCH (`IN_PERSON`, `PHONE`, `MESSAGE`, `EMAIL`, `OTHER`; ausente = sin cambio; `""` = quitarlo; también en `POST /sync/sales/orders`). La orden lo devuelve en `terms.orderMedium` y `terms.orderMediumLabel` (catálogo `SalesOrderMedium`).
- La firma se ve con `GET /files/{terms.signatureFilePublicId}` (permiso `sales.view`). Subir otra **reemplaza** la anterior; quitar o reemplazar la **desliga**, el archivo no se borra. `authorizedByName` ausente = sin cambio; `""` = quitarlo.
- `authMethod`: **`PASSWORD`** (la contraseña del propio usuario, y `mfaCode` si tiene MFA confirmado; renueva la verificación reciente de la sesión) o **`BIOMETRIC`** (la app ya validó huella o rostro; el servidor exige que la sesión tenga una verificación reciente —contraseña y MFA al entrar o al reautenticarse— dentro de la ventana de la compañía, 30 minutos si no hay otra; si no, 403 `aal2_required` y la app pide la contraseña). La huella nunca se salta el MFA.
- El envío valida la orden **antes** de la contraseña (borrador, productos, destino, firma exigida): no se gasta un intento de contraseña en un pedido que no se puede enviar. Una contraseña o código MFA incorrectos responden **400** (no 401) y **cuentan para el bloqueo de la cuenta**.
- **Lote 278 — la web manda `{ "authMethod": "WEB" }`**, sin contraseña ni verificación reciente: es el mismo camino que `/request`, no confirma nada y la orden queda **sin** `terms.submittedWithAuth`. La app sigue con `PASSWORD`, `BIOMETRIC` o `SESSION`. `WEB` solo vale en `/submit`: ni la subida sin conexión, ni la firma de edición, ni el registro del teléfono lo aceptan.
- **Lote 278 — pedido de otro vendedor**: `/submit`, el `PATCH`, la firma y las demás escrituras responden **404** a quien no ve la orden y **403** a quien la ve sin el permiso `sales.editothers` o sin firmar con su contraseña ([18 §36](18-ordenes-de-venta.md#36-órdenes-de-otro-vendedor-el-permiso-y-la-firma-con-contraseña-lote-278-2026-12-30)).
- Con `PASSWORD` o `BIOMETRIC` deja `terms.submittedWithAuth` y un evento REAUTH en la bitácora de seguridad (método, orden y sesión).
- **Lote 261 — la compañía escoge cómo se confirma** (`ALWAYS` por omisión, como arriba; `WINDOW`: los envíos siguientes dentro de la ventana de reautenticación se confirman con `authMethod = SESSION` sin pedir nada; `TRUSTED_NETWORK`: desde la red preferida solo la contraseña). Qué pedir lo dice `GET /api/v1/sales-orders/submit-auth`; `terms.submittedWithAuth` puede ser también `SESSION`. Detalle, campos y mensajes en [18 §30](18-ordenes-de-venta.md#30-confirmar-el-envío-del-pedido-siempre-con-la-ventana-de-la-sesión-o-desde-la-red-preferida-lote-261).
- `POST /sales-orders/{id}/request` sigue existiendo **sin** reautenticación (la oficina con «Nueva orden»): el pedido guiado usa `/submit`.

## 5. Validaciones y mensajes

| Campo / paso | Regla | Mensaje exacto | HTTP |
|---|---|---|---|
| `step` | CLIENT, PRODUCTS, DELIVERY o AUTHORIZATION (sin distinguir mayúsculas) | `El paso del pedido debe ser CLIENT, PRODUCTS, DELIVERY o AUTHORIZATION.` | 400 (`step`) |
| Productos (desde PRODUCTS; y al enviar) | Al menos uno | `Agregue al menos un producto a la orden.` | 400 (`lines`) |
| Entrega (DELIVERY y AUTHORIZATION, y al enviar) | «Entrega» necesita a dónde | `Escoja a dónde se entrega el pedido o márquelo como recogido.` | 400 (`consigneePublicId`) |
| Entrega | DELIVERY o PICKUP | `La entrega debe ser DELIVERY (entrega) o PICKUP (recogido).` | 400 (`deliveryMode`) |
| Cliente | Obligatorio | `Escoja el cliente que compra.` | 400 (`clientPublicId`) |
| Cliente | Activo | `El cliente está inactivo; no se le puede vender.` | 422 |
| Cliente suspendido | No puede solicitar | `El cliente está suspendido: no se le puede solicitar una orden.` | 422 |
| Almacén | Varios y no se indicó | Ya no es un error (Lote 235): se toma el **almacén principal**. `Almacén no encontrado.` / `El almacén está inactivo.` siguen saliendo si se manda uno malo. | 404 / 422 |
| Cantidad mayor que lo disponible | — | No es un error: aviso en pantalla «Solo hay X disponibles en {almacén}; N quedan en backorder.» (no bloquea). Al enviar sin aceptar el backorder: `No alcanza el inventario de {SKU}: pedido {n}, disponible {n}, faltante {n}.` | — / 409 |
| Cantidad de un producto que se vende solo por paquete (2026-12-15) | Múltiplo de las unidades del paquete de venta del precio que le toca al cliente (3 decimales; Lote 276); borrador, pedido sin conexión, adición y modificación (QTY y ADD; en la vista previa sale como bloqueo) | `La cantidad de {SKU} debe ser múltiplo de {N} (paquete de {N} unidades). Por ejemplo: {N}, {2N}, {3N}.` | 400 (`lines[i].quantity` o `quantity`) |
| Nota | Hasta 500 | `Las notas no pueden pasar de 500 caracteres.` | 400 |
| Forma de pago, término, consignación | Ver [18 §19](18-ordenes-de-venta.md#19-forma-de-pago-y-consignación-lote-222) | — | 400 |
| Firma | Archivo obligatorio | `Dibuje la firma de quien autoriza el pedido.` | 400 (`file`) |
| Firma | Solo PNG o JPG (por su contenido) | `La firma debe ser una imagen PNG o JPG.` | 400 (`file`) |
| Firma o nombre en una orden que ya no es borrador | Solo borrador | `Solo se puede editar una orden en borrador.` | 422 |
| Nombre de quien autoriza | Hasta 150 | `El nombre de quien autoriza no puede pasar de 150 caracteres.` | 400 (`authorizedByName`) |
| Medio del pedido (2026-12-15) | IN_PERSON, PHONE, MESSAGE, EMAIL u OTHER (sin distinguir mayúsculas); vacío lo quita | `El medio del pedido no es válido: use IN_PERSON, PHONE, MESSAGE, EMAIL u OTHER.` | 400 (`orderMedium`) |
| Enviar: el cliente exige firma | Nombre y firma | `Este cliente exige el nombre y la firma de quien autoriza el pedido.` | 400 (`signature`) |
| Enviar: método | PASSWORD o BIOMETRIC | `La reautenticación debe ser BIOMETRIC o PASSWORD.` | 400 (`authMethod`) |
| Enviar: sin método | Obligatorio | `Indique cómo se confirmó el envío del pedido: PASSWORD (contraseña) o BIOMETRIC (huella o rostro en la app).` | 400 (`authMethod`) |
| Enviar: sin contraseña | Obligatoria con PASSWORD | `Escriba su contraseña para enviar el pedido.` | 400 (`password`) |
| Enviar: contraseña mala | — | `Contraseña incorrecta.` | 400 (`password`) |
| Enviar: código MFA malo | — | `Código MFA inválido.` | 400 (`mfaCode`) |
| Enviar con BIOMETRIC sin verificación reciente | — | `Esta acción requiere reautenticación reciente (AAL2).` | 403 (`aal2_required`) |
| Enviar una orden que no es borrador | — | `Solo se puede solicitar una orden en borrador.` | 422 |
| Falta inventario | Ver [18 §8](18-ordenes-de-venta.md#8-mensajes-nuevos-lote-58) | `No alcanza el inventario de {SKU}: pedido {n}, disponible {n}, faltante {n}.` | 409 |
| Crédito excedido | Ver [18 §8](18-ordenes-de-venta.md#8-mensajes-nuevos-lote-58) | `El cliente excede su límite de crédito: límite {n}, en curso {n}, esta orden {n}.` | 422 |
| Kit de oferta que ya no está en una oferta vigente | Solo se vende mientras esté en alguna oferta publicada, activa y vigente que aplique al cliente | `El kit de oferta {SKU} no está en ninguna oferta publicada y vigente para este cliente: no se puede vender.` ([47 §7](47-precios-y-ofertas.md#7-validaciones-y-mensajes)) | 422 |
| Cambiar una pieza de un kit | Solo un kit de oferta; misma categoría, mismo precio, misma cantidad, pieza sustituible | Ver [18 §17.1](18-ordenes-de-venta.md#171-cambiar-una-pieza-del-kit-al-pedir-lote-230) (p. ej. `GXL no tiene el mismo precio de venta que GM: solo se sustituye por un producto del mismo precio.`) | 400 |
| Orden inexistente | — | `Orden de venta no encontrada.` | 404 |
| Sin el permiso | — | `Falta el permiso 'sales.create'.` | 403 |

Mensajes del alta de un cliente nuevo: [02 §1.8](02-clientes-y-contratos.md#18-cliente-prospecto-alta-mínima-y-aprobación-lote-222). Mensajes de precio y oferta: [47 §7](47-precios-y-ofertas.md#7-validaciones-y-mensajes). Mensajes de la sustitución de piezas: [18 §17.1](18-ordenes-de-venta.md#171-cambiar-una-pieza-del-kit-al-pedir-lote-230). En la pantalla, los avisos que aparecen junto al campo repiten estos mismos textos.

## 6. En la app móvil

- **Pedidos** aparece en el Inicio solo con `sales.create`. Con varias compañías, la pantalla usa la primera donde la persona tiene `sales.create` (o la que escoja en los botones de compañía, solo antes del primer guardado).
- **Mis pedidos**: estatus (Todos, Borradores, Solicitados, Parciales, Despachados, Cancelados), buscador por número, cliente o producto, y distintivos (Urgente, Cliente por aprobar, En consignación, Recogido, Con backorder). Ver la lista exige además `sales.view`; sin él la pantalla lo dice y deja hacer el pedido nuevo. La lista muestra los pedidos cuya persona que los pidió coincide con el nombre o el correo de la sesión, sobre los 200 más nuevos del filtro; dos personas con el mismo nombre se verían juntas.
- **Nuevo pedido**: los cuatro pasos de la sección 2, con la firma hecha con el dedo en el recuadro («Firmar de nuevo» si ya hay una guardada) y fotos con cámara o galería en el alta de cliente nuevo (si una foto falla, el cliente queda creado: «El cliente quedó creado, pero alguna foto no se pudo subir. Súbela después desde la ficha del cliente en la web.»).
- **Enviar pedido**: huella o rostro («Confirma el envío del pedido»); se pide la contraseña si el teléfono no tiene huella («Este teléfono no tiene huella ni rostro registrados: escribe tu contraseña para enviar el pedido.»), si no se confirmó («No se confirmó la huella o el rostro: escribe tu contraseña para enviar el pedido.») o si la verificación de la sesión venció («Por seguridad hace falta tu contraseña (la verificación de la sesión venció).»).
- **Teléfono registrado (Lote 278)**: con el teléfono registrado para firmar pedidos, el pedido guardado sin conexión se firma con la huella o el PIN de la app y **sube y se solicita solo** cuando hay señal ([75 §14](75-ventas-sin-conexion.md#14-la-llave-del-teléfono-pedidos-sin-conexión-que-suben-y-se-solicitan-solos-lote-278-2026-12-30)).
- **Sin señal**: sin `sales.offline` no se avanza («No se pudo consultar. Se necesita señal.»); lo ya guardado queda como borrador en el servidor. **Con `sales.offline` (Lotes 266 a 268)** el pedido se toma **en el teléfono** con la cartera descargada y queda «Pendiente de enviar»; con señal se sube solo como borrador (modo CHECK, sin reservar ni correo) y se solicita con «Sincronizar» en **«Pendientes de enviar»**, con una sola confirmación para todos los pedidos listos; ahí también se ve qué falló en cada uno y se corrige o descarta. Todo en el capítulo [75](75-ventas-sin-conexion.md) (secciones 10 y 11).
- **Lotes 229 a 232 en la app.** La app móvil no se cambió en esos lotes: sigue leyendo las ofertas por marca y el precio que resuelve el servidor (lo que se cobra es lo correcto), pero **no muestra** el nombre de la oferta, «Sin fecha de fin», los avisos de precio ni «Cambiar» en las piezas de un kit; eso es solo de la web. No se probó en un teléfono cómo se ven las tarjetas de oferta con los datos nuevos.
- **Lote 235 en la app.** Igual que en la web: con varios almacenes el paso 1 trae **marcado el almacén principal** (se puede cambiar); cada producto, oferta y línea del carrito dice «Disponible: N»; pedir de más queda marcado «Backorder: N» con su texto (no bloquea) y sale también en el resumen de la entrega; la nota «Hay disponible en …» de otros almacenes; y al enviar, si alguna línea quedó marcada, el pedido se manda aceptando el backorder sin volver a preguntar.
- **Lote 236 en la app.** El kit de oferta dice «Se pueden armar: N» con su desglose por pieza («52800 Tirillas × 6», «14,022 disp. · limita»); con más de 3 piezas se abre con «Ver piezas (N) · limita {SKU}» y se cierra con «Ocultar piezas (N)». Un kit armado dice «Disponible: N».
- **Lo que la app todavía no hace** (se hace en la web): ajustar las piezas de un kit ajustable, crear una dirección de entrega nueva, escoger el pueblo de una lista (se escribe) y modificar una orden ya solicitada más allá de lo que permite «Cambiar» en «Mis pedidos» (agregar productos, precios, IVU, forma de pago, evidencia adjunta). **Desde el 2026-12-15** el vendedor cambia y borra sus propios pedidos mientras no se recolecten: [sección 10](#10-cambiar-y-borrar-mis-pedidos-desde-la-app-2026-12-15).
- El texto de la app va en «tú»; los mensajes que repiten al servidor van en «usted», tal cual los de la sección 5.

## 7. Estatus y transiciones del pedido

El pedido guiado usa los estatus de la orden de venta (`SalesOrderStatuses`) con el motor de estatus.

| De → a | Quién | Qué valida | Efectos | Qué queda bloqueado después |
|---|---|---|---|---|
| (nuevo) → Borrador | `sales.create` | Cliente activo, almacén, nota ≤ 500, forma de pago coherente | Número `OV-#####`; precios resueltos; envío calculado | — |
| Borrador → Borrador (cada paso) | `sales.create` | Lo del paso (productos, destino) | Se recalculan precios, impuesto y envío | — |
| Borrador → Solicitada («Enviar pedido») | `sales.create` + contraseña o huella | Orden completa, firma exigida, inventario, crédito | Reserva inventario; `submittedWithAuth`; aviso «Pedido urgente» si es urgente; prospecto → `awaitingClientApproval` | Ya no se edita ni se cambia la firma («Solo se puede editar una orden en borrador.»); solo se modifican líneas ([18 §7](18-ordenes-de-venta.md#7-cancelar-y-modificar-una-orden-solicitada-lote-58)) |
| Borrador o Solicitada → Cancelada | `sales.cancel` | Que no tenga nada despachado | Libera lo reservado | Todo |
| Borrador o Solicitada → Cancelada (desde «Mis pedidos», 2026-12-15) | `sales.create` y haber tomado el pedido | Que no se haya recolectado ni facturado nada | Libera lo reservado; el borrador vacío se borra ([sección 10](#10-cambiar-y-borrar-mis-pedidos-desde-la-app-2026-12-15)) | Todo |
| Solicitada → Despachada parcial / Despachada | `warehouse.pick` | Que el cliente no esté «cliente nuevo pendiente de aprobación» | Baja el inventario | Con el cliente sin aprobar: `La orden es de un cliente nuevo pendiente de aprobación: no se puede despachar hasta que lo aprueben.` (422) |

## 8. Preguntas frecuentes del módulo

- **No veo «Nuevo pedido» o «Pedidos».** Hace falta `sales.create` y el módulo Órdenes de venta encendido.
- **«Enviar pedido» me pide la contraseña de nuevo.** Solo en la **app**: es la firma del vendedor, y con la huella solo la pide si la verificación de la sesión venció. En la **web** ya no se pide (Lote 278).
- **Abrí el pedido de otro vendedor y me pide firmar.** Es la regla del Lote 278: solo quien tiene `sales.editothers` cambia el pedido de otro vendedor, y firmando con su contraseña ([18 §36](18-ordenes-de-venta.md#36-órdenes-de-otro-vendedor-el-permiso-y-la-firma-con-contraseña-lote-278-2026-12-30)).
- **Me equivoqué de contraseña varias veces.** Cuenta para el bloqueo de la cuenta, como al iniciar sesión.
- **El cliente es nuevo y el pedido está «cliente nuevo pendiente de aprobación».** Está reservado, no despachado. Quien tenga `sales.approve_client` lo aprueba en la ficha del cliente.
- **No me sale «Cambiar» en una pieza del kit.** La pieza está marcada «No sustituible», no tiene categoría o precio de venta, o no hay otro producto activo de la misma categoría exacta y el mismo precio de venta (ni que ya sea otra pieza del kit). Lo arregla quien administra los productos (categoría y precio) o el kit (la marca).
- **La tarjeta de la oferta dice que se cobra el precio negociado.** El cliente tiene un precio de lista más bajo que el de la oferta: entre los dos gana el más bajo.
- **Salió un aviso de precio en el carrito.** Dos ofertas a la vez, o una oferta más cara que la lista general. Es informativo: se cobra el precio más bajo y se puede enviar el pedido.
- **El kit de la oferta ya no aparece.** Ya no está en ninguna oferta publicada y vigente para ese cliente: su oferta terminó, se desactivó o volvió a borrador ([47 §4.4](47-precios-y-ofertas.md#44-kits-de-oferta-y-la-biblioteca-lote-231)); si se extiende, vuelve. Pedirlo fuera de vigencia da el error 422 de [47 §7](47-precios-y-ofertas.md#7-validaciones-y-mensajes).
- **Pedí un kit armado y dice que no alcanza.** No hay kits armados suficientes (existencia menos reservado). Quien tenga `inventory.adjust` puede armar más desde la ficha del kit (pestaña «Armados»); si no, el faltante se deja en backorder hasta que haya kits.
- **El kit armado no me deja cambiar piezas.** Es lo normal: un kit armado ya tiene sus piezas dentro. Cambiar piezas solo existe en los kits de oferta.
- **Quedó un borrador sin terminar.** Está en Órdenes de venta (o «Mis pedidos»); ábralo para seguirlo o cancélelo.
- **Empecé en el asistente y al abrir el borrador salió la ventana (o al revés).** Se abre en el **último modo** de la persona, no en el que se usó al empezar (la orden no guarda el modo). Use **Cambiar al asistente** / **Cambiar al formulario completo** o el botón pequeño **Con asistente** / **Con formulario** de la lista.
- **«Cambiar al asistente» no hacía nada.** Antes del 2026-11-11 exigía la orden completa (producto en cada línea); ahora cambia siempre. Si lo sigue viendo, falta actualizar la versión.

Los mensajes están en la [FAQ](faq.md#lotes-223-y-226--pedido-guiado-web-y-app-móvil), en [Lote 238](faq.md#lote-238--modo-de-captura-por-persona-última-compañía-y-lo-que-hay-que-recolectar), en [Lote 229](faq.md#lote-229--ofertas-como-entidad-aparte-kits-de-oferta-y-foto-del-producto), en [Lote 230](faq.md#lote-230--medidas-y-peso-del-producto-no-sustituible-y-cambiar-piezas-de-un-kit), en [Lote 231](faq.md#lote-231--kit-de-oferta-con-biblioteca) y en [Lote 232](faq.md#lote-232--kit-armado-con-inventario-armar-y-desarmar).

## 9. Para soporte

- No hay tablas nuevas para el paso: es la misma `SalesOrder`. Las columnas `AuthorizedByName`, `SignatureFileId` y `SubmittedWithAuth` las puso el Lote 222; la firma es un `StoredFile` de clase SIGNATURE (dueño `SALES_ORDER`), cifrado.
- El evento REAUTH con `stage = sales_submit` (método, número de orden, sesión) dice quién envió y desde qué sesión o teléfono (Sistema → Auditoría y seguridad).
- Web: `web-app/src/features/sales/wizard/*`. App: `app-movil/src/app/(auth)/NewSalesOrder` y `SalesOrders`. Las reglas del carrito y de los pasos están **copiadas** en la app (`salesOrderRules.ts`): un cambio en la web hay que repetirlo allá.

## 10. Cambiar y borrar mis pedidos desde la app (2026-12-15)

Requerimiento 10 de la reunión de vendedores y pendiente del 2026-12-11 («Borrar mi pedido desde la app móvil»). En **Pedidos → Mis pedidos** cada pedido que **usted tomó** trae sus botones mientras el almacén **no lo haya recolectado**: un borrador se edita o se borra; un pedido ya enviado (solicitado) se **cambia** o se **borra** (se cancela). Una vez recolectado ya no se puede ni cambiar ni borrar desde la app: la fila dice por qué y el cambio lo hace la oficina de ventas en la web.

### 10.1 Quién puede y qué es «recolectado»

- Módulo **Órdenes de venta (`SALES_ORDERS`)** y permiso **`sales.create`** (el de tomar pedidos; lo tienen los roles Ventas, Supervisor de ventas y Oficina de ventas). **No** hace falta `sales.cancel` ni `sales.modify`: es una **regla de propiedad** que aplica el servidor, sin permiso nuevo. Solo vale para los pedidos que **capturó la misma persona** (en la app, en la web o sin conexión); el pedido de otra persona responde **403** «Solo puede cambiar o borrar los pedidos que usted tomó.».
- **Recolectado** = el almacén ya sacó algo para el pedido: estatus **Despachada en parte** o **Despachada**, una línea con algo despachado o una recolección activa (recolectada o empacada). Un pedido **facturado** o **cancelado** tampoco se toca.
- La oficina y el supervisor siguen igual en la web: **Cancelar** (`sales.cancel`) y **Modificar** (`sales.modify`, [capítulo 57](57-modificaciones-ordenes-venta.md)) para cualquier pedido.

### 10.2 Los botones de «Mis pedidos»

| Estatus del pedido | Botones | Qué hacen |
|---|---|---|
| Borrador | **Editar** y **Borrar** | Editar sigue el pedido guiado donde se quedó. Borrar lo descarta (ver 10.3). |
| Borrador esperando autorización por vencido | **Borrar** | No se edita hasta retirar la solicitud ([capítulo 70](70-autorizacion-de-ventas-a-clientes-con-vencido.md)). Borrar retira la solicitud y lo descarta. |
| Solicitado | **Cambiar** y **Borrar** | Cambiar abre «Cambiar el pedido» (10.4). Borrar lo cancela (10.3). |
| Solicitado con un cambio esperando aprobación | **Borrar** | La fila dice «Tiene un cambio esperando aprobación: se puede cambiar cuando lo decidan.». |
| Despachado en parte o despachado | ninguno | La fila dice «Ya se recolectó en el almacén: no se puede cambiar ni borrar.». |
| Cancelado | ninguno | — |

**Sin señal** los botones se apagan y arriba sale «Sin señal: para cambiar o borrar un pedido hace falta conexión.» (no hay cola: se hace cuando vuelva la señal). Los pedidos guardados en el teléfono sin enviar se descartan en «Pendientes de enviar» ([75](75-ventas-sin-conexion.md)).

![Mis pedidos: Editar y Borrar en el borrador, Cambiar y Borrar en el solicitado, el cambio por aprobar y el recolectado](frontend/img/own-app-lista-final-es-claro.png)

### 10.3 Borrar

Borrar pide confirmación con lo que va a pasar:

- **Borrador**: «¿Borrar el borrador OV-…? El borrador se descarta y nunca llega al almacén. Si ya tenía productos, queda en «Cancelados» con la nota de que usted lo descartó. No se puede deshacer.». Sin productos se **borra** (como el borrador vacío de la web); con productos queda **Cancelada** con el comentario «Borrador descartado por el vendedor desde la app.» (no se borra nada que tenga historial).
- **Solicitado**: «¿Borrar el pedido OV-…? El pedido se cancela: el almacén ya no lo prepara y se libera el inventario que tenía apartado. Queda en «Cancelados» con la nota de que usted lo canceló. No se puede deshacer.». Es la **cancelación de siempre**: libera exactamente lo reservado, borra el backorder, retira el cambio o la autorización pendiente y manda el aviso «Orden de venta cancelada»; el historial dice «Pedido cancelado por el vendedor desde la app, antes de recolectarse.».
- Al terminar, arriba de la lista: «Se borró el borrador OV-….», «Se descartó el borrador OV-…: queda en «Cancelados».» o «Se canceló el pedido OV-… y se liberó el inventario.».

![La confirmación de borrar un pedido solicitado](frontend/img/own-app-borrar-pedido-es-claro.png)

### 10.4 Cambiar un pedido solicitado

**Cambiar** abre «Cambiar el pedido OV-…» con:

- **Productos**: cada línea con − / + y la cantidad (si el producto se vende solo por paquete dice «Paquete de N», lleva las casillas **Paquetes** y **Unidades** desde el Lote 276 y el − / + va de paquete en paquete; nunca baja de un paquete: para sacarlo se usa **Quitar**, que se deshace con **Volver a pedir**). Abajo, «Productos (sin IVU ni envío)» como guía; el total real lo calcula el servidor.
- **Entrega**: «Recogido (el cliente lo busca)» o uno de los consignatarios del cliente (con `locations.read`; sin él, el consignatario del pedido).
- **¿Quién lo pidió en el cliente?** (obligatorio; viene lleno con quien autorizó el pedido), **¿Cómo lo pidió?** (En persona, Por teléfono, Por mensaje, Por correo) y **Motivo del cambio** (obligatorio, hasta 500).

**Guardar cambios** registra una **modificación** del [capítulo 57](57-modificaciones-ordenes-venta.md) a nombre del vendedor: queda en el historial de modificaciones de la orden con quién autorizó en el cliente, cómo y el motivo, y sigue sus reglas: múltiplos por paquete, precio (no se cambia desde aquí), crédito del cliente, forma de pago y la **segunda aprobación** de la compañía o del cliente (si la piden, el cambio queda esperando y la app dice «El cambio del pedido OV-… quedó esperando aprobación: se aplica cuando lo aprueben.»). Sin aprobación se aplica en el momento: «Se guardó el cambio del pedido OV-….». Subir una cantidad reserva lo que haya; si falta inventario sale el mensaje del servidor y el botón **Dejar lo que falte en backorder**. Nunca reabre un empaque ni deshace una recolección: si el almacén recolecta mientras se edita, el servidor responde «El pedido ya se recolectó en el almacén…».

Lo que la hoja no hace (se hace en la web): agregar productos nuevos, cambiar precios o el IVU, la forma de pago y adjuntar la evidencia (si el cliente o la compañía exigen evidencia, el servidor responde «Adjunte la evidencia de la autorización del cliente…» y el cambio se hace en la web).

![Cambiar el pedido: + de paquete en paquete, un producto quitado, la entrega, quién lo pidió, cómo y el motivo](frontend/img/own-app-cambiar-listo-es-claro.png)

### 10.5 Cómo se usa (API)

| Método y ruta | Permiso | Qué hace |
|---|---|---|
| `GET /api/v1/sales-orders/{id}/own-options` | `sales.create` | Si el pedido es suyo, qué hace Borrar (`DISCARD` o `CANCEL`) y Editar (`EDIT_DRAFT` o `MODIFY`) o por qué no (`deleteBlockedReason`, `modifyBlockedReason`), quien autorizó el pedido, las líneas vivas con su paquete y el `rowVersion`. |
| `POST /api/v1/sales-orders/{id}/own-delete` | `sales.create` | Borra el pedido propio: `result` = `DELETED` (borrador vacío), `DISCARDED` (borrador cancelado) o `CANCELLED` (solicitado cancelado), con la orden. |
| `POST /api/v1/sales-orders/{id}/own-changes` | `sales.create` | Registra el cambio del dueño: el mismo cuerpo de `POST /changes` ([57](57-modificaciones-ordenes-venta.md)) — `ops` (`QTY`, `REMOVE`, `ADD`, `TERMS`…), `authorizedByName`, `authorizationChannel`, `reason`, `terms`, `allowBackorder`, `rowVersion`; `reopenPack` se ignora. |

### 10.6 Mensajes

| Mensaje | HTTP | Cuándo |
|---|---|---|
| `Solo puede cambiar o borrar los pedidos que usted tomó.` | 403 | El pedido lo capturó otra persona. |
| `El pedido ya se recolectó en el almacén: ya no lo puede cambiar ni borrar. Si hace falta un cambio, pídaselo a la oficina de ventas.` | 422 | Ya se despachó algo (también si pasó mientras se editaba). |
| `El pedido ya está facturado: ya no lo puede cambiar ni borrar. Si hace falta un cambio, pídaselo a la oficina de ventas.` | 422 | Tiene algo facturado. |
| `El pedido está cancelado: ya no se puede cambiar ni borrar.` | 422 | Ya estaba cancelado. |
| `El pedido tiene un cambio esperando aprobación: espere la decisión antes de cambiarlo otra vez.` | 409 | Cambiar con una modificación por aprobar. |
| `El pedido está en borrador: siga editándolo en el pedido.` | 422 | `own-changes` sobre un borrador (se edita en el pedido guiado). |
| `La orden espera autorización por facturas vencidas: retire la solicitud para editarla o solicitarla.` | 409 | Cambiar un borrador que espera autorización. |
| `La orden cambió mientras se modificaba; vuelva a intentar.` | 409 | Otro cambió el pedido mientras se editaba: cierre la hoja y ábrala de nuevo. |
| `Indique quién autorizó el cambio en el cliente.` / `Indique el motivo de la modificación.` | 400 | Falta quién lo pidió o el motivo (la app no deja guardar sin ellos). |
| `La cantidad de {SKU} debe ser múltiplo de {N} (paquete de {N} unidades). Por ejemplo: …` | 400 | La cantidad no es múltiplo del paquete. |

Las preguntas y respuestas están en la [FAQ](faq.md#cambiar-y-borrar-mis-pedidos-desde-la-app-2026-12-15).

### 10.7 Para soporte

- Reglas puras en `SalesOwnOrderRules` (dominio); servicio en `SalesOrderService.Own.cs` (opciones y borrar) y `SalesOrderChangeService.CreateOwnAsync` (cambiar; vuelve a revisar «recolectado» después del candado de la orden). Controlador `SalesOrderOwnController`. En la app: `ownOrderRules.ts`, `salesOwnApi.ts` y `components/sales/OwnOrderActions.tsx`.
- El dueño es quien capturó la orden (`SalesOrder.RequestedBy` o `CreatedBy`). El vendedor asignado (`SellerUserId`) que no la capturó no la puede cambiar ni borrar desde la app.
- Lo que hizo el vendedor queda en el historial de estatus (comentarios de arriba) y en el historial de modificaciones de la orden; no hay tablas ni scripts nuevos.

## 11. Precio ajustado hasta el mínimo (2026-12-15)

En los productos que la oficina configuró para el cliente con **Permitir ajuste del vendedor** (ver el capítulo 55, sección 13), el paso **Productos** trae el precio editable aunque el vendedor no tenga `sales.price`, con **Mínimo: $X** bajo el nombre. Se puede bajar el precio hasta el mínimo; nunca subirlo del de lista.

![Precio por debajo del mínimo en el pedido guiado](frontend/img/minimo-web-menor.png)

- Por debajo del mínimo sale en rojo bajo la fila «El precio de {SKU} no puede ser menor que el mínimo permitido para este cliente ($X).» y **Siguiente** no avanza: «Hay un precio por debajo del mínimo permitido para este cliente: corríjalo para seguir.».
- Por encima del de lista (sin `sales.price`): «El precio de {SKU} solo se puede bajar: no puede pasar del precio de lista ($X).» y **Siguiente** no avanza.
- Con un precio válido la línea dice **Precio ajustado**; el pedido guarda el ajustado y conserva el de lista para auditar.

![Precio ajustado en el pedido guiado](frontend/img/minimo-web-ajustado.png)

En la **app móvil** la fila trae un campo de precio (teclado numérico) con «Lista: $X · Mínimo: $Y», el mismo aviso en rojo y el mismo bloqueo de **Siguiente**; también sin conexión (el mínimo baja con la descarga). El servidor es la autoridad: si algo se cuela, responde 400 con el mensaje del mínimo.

![El precio ajustado en la app](frontend/img/minimo-app-menor.png)

## 12. Cambio de término de pago pendiente de aprobación (2026-12-15)

Si el vendedor tiene **«Cambiar términos de pago»** pero no **«Aprobar cambios de término de pago»** y escoge un término distinto del cliente, debajo de la forma de pago sale «Al enviar la orden, este cambio queda pendiente de aprobación…». Al **enviar**, el pedido se envía completo (queda **Solicitado** y reserva), y la pantalla final dice «Se pidió autorización para cambiar el término de pago a {término}; la orden sigue su curso y quedará pendiente hasta que se apruebe.». Mientras tanto no se despacha ni se factura. En la app, **Mis pedidos** muestra el chip **«Pendiente de autorización del cambio de término»** y el detalle explica qué se pidió; rechazado, el pedido vuelve al término del cliente. Detalle completo en el capítulo 70, sección 13.

![El cambio de término pendiente en «Mis pedidos» de la app](frontend/img/termino-pago-app-lista.png)

## 13. Confirmar parcial: lo que el cliente todavía tiene que consultar (2026-12-15)

Por omisión el pedido se confirma **completo**. Cuando el cliente confirma solo una parte y lo demás lo tiene que consultar, el vendedor abre el carrito y marca **Confirmar parcial** (es la excepción: apagado por omisión). Entonces cada línea trae la casilla **Por confirmar**: ahí se escribe cuánto de esa línea queda pendiente (todo, una parte o nada); la línea dice **Confirmado: N** y el importe que queda **Por confirmar**. Lo confirmado se procesa como siempre; lo por confirmar se queda **en la misma orden** hasta que el cliente responda.

![El carrito con «Confirmar parcial»: lo por confirmar de cada línea, lo confirmado y el importe aparte](frontend/img/parcial-carrito.png)
![El mismo carrito en el tema oscuro](frontend/img/parcial-carrito-oscuro.png)

**Qué pasa con lo por confirmar.** No reserva inventario, no se recolecta ni se despacha, no se factura, no suma al subtotal, al IVU ni al total, y no cuenta como vendido en el análisis. El resumen lo muestra aparte, **Por confirmar (no se cobra todavía)**. No es el backorder: el backorder es lo confirmado que falta en el almacén.

![El resumen: el total es de lo confirmado y lo por confirmar va aparte](frontend/img/parcial-resumen.png)

- **Quién puede:** quien arma pedidos (`sales.create`, módulo Órdenes de venta). No hay permiso nuevo.
- **Validaciones (400, en `lines[i].pendingQuantity`):** «La cantidad por confirmar no puede ser negativa.», «La cantidad por confirmar no puede pasar de la cantidad de la línea.», «La cantidad por confirmar admite hasta 3 decimales.»; si el producto se vende solo por paquete, lo por confirmar también va en múltiplos («La cantidad de {SKU} debe ser múltiplo de …»); en un kit, en piezas enteras. La pantalla avisa en rojo bajo la línea y **Siguiente** no avanza.
- **Todo por confirmar:** al enviar, 400 «Todo el pedido está por confirmar: confirme al menos un producto para enviarlo.» (la pantalla lo dice antes).
- **Apagar «Confirmar parcial»** borra lo por confirmar de todas las líneas: el pedido vuelve a ir completo.
- **Sin conexión:** el pedido guardado en el teléfono lleva lo por confirmar y viaja al servidor al enviarlo; el total estimado es de lo confirmado.

En la **app móvil**, el carrito trae el botón **Confirmar parcial** (y, encendido, **Confirmar todo el pedido** para apagarlo) y, por línea, la casilla **Por confirmar** con **Confirmado: N**; abajo, el subtotal de lo confirmado y **Por confirmar: $X**.

![El carrito de la app con «Confirmar parcial»](frontend/img/parcial-app-carrito-es-claro.png)

Confirmar o descartar después lo por confirmar se hace desde la ficha de la orden (web) o desde **Mis pedidos** (app): capítulo 18, sección 33.

## 14. Paquetes y Unidades: productos que se venden solo por paquete (Lote 276, 2026-12-30)

**Qué hace.** Cuando al cliente le toca un precio con la regla «Se vende solo por paquete», la cantidad se captura en **dos casillas amarradas**, **Paquetes** y **Unidades**. Lo que se guarda y viaja al servidor son siempre **unidades**; los paquetes se calculan de ahí. El precio sigue siendo por unidad.

**De dónde sale la regla.** Del precio que ganó **para ese cliente** (lista general, lista o precio especial del cliente o de su cadena, o la ficha del producto): [47 §11.1](47-precios-y-ofertas.md#111-la-regla-sale-de-donde-sale-el-precio). Por eso el mismo producto puede llevar las dos casillas con un cliente y una sola con otro. Si el precio sale de una **oferta**, manda la forma de venta del renglón de la oferta (Lote 277: [sección 15](#15-precio-por-paquete-de-la-oferta-en-el-pedido-lote-277-2026-12-30)).

**Quién puede.** Quien hace el pedido (`sales.create`); no hay permiso nuevo.

**Cómo se usa.**

| Acción | Resultado (paquete de 6) |
|---|---|
| Pulsar **+** con la línea vacía | Paquetes 1 · Unidades 6 |
| Escribir 2 en **Paquetes** | Unidades 12 |
| Escribir 18 en **Unidades** | Paquetes 3 |
| Escribir 7 en **Unidades** | Paquetes queda vacío y sale el aviso en rojo |
| Pulsar **+** / **−** | Sube o baja un paquete (de 7, + da 12 y − da 6) |

- **Paquetes** solo acepta números enteros. **Unidades** acepta la cantidad tal cual; si no es múltiplo, se marca en rojo.
- En el **pedido guiado** (web y app) la línea **arranca vacía**: el primer **+** pone 1 paquete. En el **formulario de la orden** y al **agregar un producto** en «Modificar la orden», al escoger el producto la cantidad arranca en 1 paquete.
- En el **carrito**, el **−** no baja de un paquete: para sacar el producto se usa **Quitar**.
- Un producto **sin** la regla lleva una sola casilla de cantidad, como siempre. Si tiene empaque de despacho, «Paquete de N» **no** sale: ese empaque es solo ayuda del almacén.
- **Si se cambia el cliente** del pedido, cada línea toma el precio, el origen y la regla del cliente nuevo. La cantidad escrita no se toca: si deja de ser múltiplo, el paso lo señala en rojo.

**Dónde aparece.**

| Pantalla | Qué se ve |
|---|---|
| Pedido guiado, paso 2: lista de productos y tarjeta de oferta | «Paquete de N», **Paquetes** y **Unidades** entre el − y el + |
| Pedido guiado: carrito | Lo mismo; el − no baja de un paquete |
| Formulario de la orden (modo formulario) | **Paquetes** y **Unidades** en lugar de «Cantidad de la línea N», sin + ni − |
| «Modificar la orden» y orden de adición | **Paquetes** y **Unidades** en cada línea y en los productos que se agregan |
| «Confirmar» lo que estaba por confirmar | **Paquetes** y **Unidades**; **Descartar** no lo exige |
| App del vendedor | Las mismas dos casillas en la lista, la oferta, el carrito y «Cambiar el pedido» |

**Mensajes.**

| Caso | Mensaje | HTTP |
|---|---|---|
| La cantidad no es múltiplo del paquete (pantalla y servidor, mismo texto) | `La cantidad de {SKU} debe ser múltiplo de {N} (paquete de {N} unidades). Por ejemplo: {N}, {2N}, {3N}.` | 400 (`lines[i].quantity` o `quantity`) |
| Se intenta avanzar o enviar con una cantidad así (pantalla) | `Hay cantidades que no son múltiplo de su paquete: corríjalas (el detalle sale en rojo bajo cada producto).` | — |
| Lo por confirmar no es múltiplo (pantalla) | `Lo por confirmar también va en múltiplos del paquete.` | — |
| «Cambiar el pedido» en la app con una cantidad que no es múltiplo | `Una cantidad no es múltiplo de su paquete: use − y + para ir de paquete en paquete.` | — |

**Casos frecuentes.**
- **A un cliente le pide de 6 en 6 y a otro no.** A cada uno le gana un precio distinto, y la regla va con el precio.
- **Modifico otra cosa de una orden vieja y una línea tiene 4 unidades de un producto de paquete de 6.** No se bloquea: una línea que ya estaba y no se toca no se revisa. Solo se revisa la cantidad que se cambia o se agrega.
- **Confirmo lo «por confirmar» y ahora pide múltiplos.** Se usa la regla del precio **de hoy**, no la del día del pedido.
- **Escribí otro precio a mano y sigue pidiendo múltiplos.** El precio a mano no cambia la regla: vale la del precio que habría ganado.

![Paso 2: el producto de paquete con «Paquetes» 3 y «Unidades» 18, y el producto suelto con su casilla única](frontend/img/venta-paquete-pedido-lista-es-escritorio.png)

![Con 7 unidades, «Paquetes» queda vacío y sale el aviso en rojo](frontend/img/venta-paquete-pedido-error-es-escritorio.png)

Más capturas (carrito, formulario, modificar, 360 px): [L276](frontend/l276-venta-por-paquete-en-los-precios.md).

## 15. Precio por paquete de la oferta en el pedido (Lote 277, 2026-12-30)

Cuando el precio de un producto sale de una **oferta con precio por paquete** ([47 §12](47-precios-y-ofertas.md#12-precio-por-paquete-en-la-oferta-lote-277-2026-12-30)), el pedido lo dice y hace la cuenta a la vista. El vendedor no escribe nada: solo la cantidad.

**Paso 2 «Productos».** Bajo el nombre del producto:

- **«Paquete de 3 por $5.00»**: se vende suelto o por paquete. Lleva su casilla única de cantidad.
- **«Solo por paquete: 3 por $5.00»**: se pide de 3 en 3, con las casillas **Paquetes** y **Unidades** de la [sección 14](#14-paquetes-y-unidades-productos-que-se-venden-solo-por-paquete-lote-276-2026-12-30).
- Con una cantidad escrita, la cuenta del renglón: **«7 × $2.00 = $14.00 · Descuento por paquete −$2.00 (2 paquetes) · Neto $12.00»**.
- Mientras la cantidad no llega a un paquete: «Con 3 unidades se completa un paquete y baja el precio.».

![Paso 2: un producto «Paquete de 3 por $5.00» con 7 unidades y otro «Solo por paquete: 3 por $5.00» con Paquetes 2 y Unidades 6, cada uno con su descuento y su neto](frontend/img/precio-paquete-pedido-guiado-es-escritorio.png)

**Carrito.** La barra del carrito dice **«Ahorra $4.00»** junto al total. Cada línea repite su paquete y su cuenta, y el monto de la línea es el **neto**.

![Carrito: «Ahorra $4.00» en la barra y las dos líneas con su descuento por paquete y su neto](frontend/img/precio-paquete-pedido-carrito-es-escritorio.png)

**Resumen** (paso de entrega y de autorización). Antes del Subtotal salen dos renglones: **Importe** y **Descuento por paquete**. El **Subtotal** ya es el neto y el **IVU** se calcula sobre él.

![Resumen: Importe $26.00, Descuento por paquete −$4.00, Subtotal $22.00, IVU $2.53 y Total $24.53](frontend/img/precio-paquete-pedido-resumen-es-escritorio.png)

**Reglas que conviene saber:**

| Situación | Qué pasa |
|---|---|
| Se piden 7 con paquete de 3 | 2 paquetes con descuento y 1 suelta a precio normal. Un solo renglón |
| Se escribe **Otro precio** en el renglón | Sin descuento por paquete: el precio manual es el precio |
| El producto es «solo por paquete» y se piden 7 | El servidor lo rechaza (400) con el mensaje de múltiplos |
| El precio del cliente sale de su lista, no de la oferta | No se muestra el paquete ni hay descuento |

**Formulario de la orden, «Modificar la orden» y adición.** Muestran lo mismo bajo cada línea. El formulario dice al pie **«Ahorro por paquete: $3.00»** encima del Subtotal. En «Modificar la orden», la vista previa del cambio muestra «Descuento por paquete $2.00 → $3.00» cuando la cantidad pasa de 7 a 9.

La vista previa de la pantalla usa la misma cuenta que el servidor; el monto que vale es el que el servidor guarda. Reglas y API: [18 §35](18-ordenes-de-venta.md#35-precio-por-paquete-de-la-oferta-el-descuento-del-renglón-lote-277-2026-12-30).
