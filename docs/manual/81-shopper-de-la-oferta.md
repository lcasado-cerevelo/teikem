# 81 — El shopper (la circular) de una oferta

<!-- kemi:staff -->

Pedido de Luis (2026-12-23). Desde la ficha de una oferta se saca el **shopper**: la hoja con las fotos, los precios y las letras pequeñas, lista para imprimir o para mandársela al diseñador. Sale en **PDF** (para imprimir), en **Excel** y en **CSV** (para montarlo en otro programa). La oferta en sí (precios, vigencia, a quién aplica) está en el capítulo [47](47-precios-y-ofertas.md#4-ofertas).

## 1. Quién puede

| Qué | Permiso | Módulo |
|---|---|---|
| Ver y bajar el shopper | `sales.view` | `SALES_ORDERS` |
| Escribir los textos del shopper y las letras pequeñas de la compañía | `sales.pricelist` | `SALES_ORDERS` |

El shopper tiene el mismo acceso que la ficha de la oferta: una oferta de otra compañía da 404.

## 2. Qué se escribe

**Regla de la casa: se imprime lo que usted escriba y nada más.** El sistema no calcula, no completa y no agrega textos. Todos los campos son opcionales.

![La ficha de la oferta: el botón «Shopper» arriba, la sección «Shopper» con el titular y las letras pequeñas, y la columna «Textos del shopper» de cada renglón](frontend/img/ofl-ficha.png)

**De la oferta** (sección **Shopper** de la ficha; se guardan con **Guardar datos**):

| Campo | Qué es | Tope |
|---|---|---|
| Titular | El título grande de la hoja. En blanco sale el nombre de la oferta | 120 caracteres |
| Letras pequeñas | Las condiciones que salen al pie de **cada** página. Puede usar varias líneas | 1000 caracteres |

**De cada producto** (columna **Textos del shopper**: **Agregar textos** o el lápiz):

![La ventana con los tres textos de un producto](frontend/img/ofl-textos.png)

| Campo | Qué es | Ejemplo | Tope |
|---|---|---|---|
| Texto de precio | Lo que va junto al precio, en una línea | `3 x $6`, `c/u`, `lb` | 60 caracteres |
| Letras pequeñas del producto | Una nota debajo del precio. Puede usar varias líneas (con Enter) y así salen | `$2.00 c/u`, `Límite 6 por cliente` | 300 caracteres |
| Dato especial | Una etiqueta amarilla sobre la foto | `Nuevo`, `Solo esta semana` | 40 caracteres |

- El **precio grande** es siempre el **precio de oferta** del renglón, el mismo que cobra la orden. El texto de precio **no cambia lo que se cobra**: con precio de oferta $2.00 y el texto «3 x $6», una orden de una sola unidad cobra $2.00.
- **Letras pequeñas de la compañía…** guarda el texto con el que empieza cada oferta **nueva**. Las ofertas que ya existen no cambian, y en cada oferta se puede cambiar o borrar.

## 3. Sacar el shopper

![La ventana «Shopper»: diseño, idioma, departamentos, la vista previa y los botones para bajarlo](frontend/img/ofl-vista-previa.png)

1. Abra la oferta en **Contabilidad → Precios y ofertas** y toque **Shopper**.
2. Escoja el **Diseño** (tres columnas, dos columnas grandes o lista compacta) y el **Idioma**. El idioma cambia las etiquetas («Válido del…», «Ahorre…»); lo que usted escribió sale como está.
3. Deje **Separar por departamento** para que cada departamento lleve su encabezado, o quítelo para una sola lista. En **Departamentos que salen** marque los que quiera: así se saca, por ejemplo, solo el de la carnicería.
4. Mire la vista previa y toque **Bajar PDF**, **Bajar Excel** o **Bajar CSV**.

![El shopper de un solo departamento en lista compacta](frontend/img/ofl-departamento.png)

- El shopper sale con lo **guardado**. Si hay datos de la oferta sin guardar, la ventana lo dice.
- **El departamento es la categoría de más arriba del producto.** Un producto en «Carnicería › Res» sale en Carnicería. Los departamentos van por nombre y los productos sin categoría salen al final, en «Otros». La categoría se pone en la ficha del producto.
- Al agregar productos a la oferta, el campo **Categoría** deja en el buscador solo los de esa categoría y las que cuelgan de ella.

## 4. Qué lleva el PDF

![Una página del shopper: logo o nombre de la compañía, titular, vigencia, productos por departamento y las letras pequeñas al pie](frontend/img/ofl-pdf.png)

Hay un ejemplo completo en [ofl-shopper-ejemplo.pdf](frontend/img/ofl-shopper-ejemplo.pdf).

| Parte | Qué muestra |
|---|---|
| Encabezado | El logo de la compañía (o su nombre), el titular y la vigencia: «Válido del … al …», «Válido solo el …» o «Válido desde el …» si no tiene fecha de fin |
| Producto | La foto (la del renglón; si no tiene, la del producto; si no hay ninguna, un recuadro gris), el nombre, la marca y el modelo (o las piezas del kit) y la presentación («Caja de 24 unidades»; desde el Lote 274 sale del empaque de **despacho** del producto; desde el Lote 277, si **la oferta** vende el renglón solo por paquete, anuncia las unidades del paquete de la oferta: [sección 9](#9-se-vende-por-sale-ahora-de-la-oferta-lote-277-2026-12-30)) |
| Precio | El precio de oferta, grande, y su texto de precio al lado (debajo si es largo) |
| Precio regular y ahorro | «Reg. $2.75 Ahorre $0.75», solo si el producto está en la lista general vigente a un precio **más alto** que el de oferta |
| Letras pequeñas del producto | Tal como se escribieron. Caben 4 líneas en tres columnas, 6 en dos columnas y 3 en la lista; si hay más, se cortan con «…» |
| Pie de cada página | Las letras pequeñas de la oferta (completas), la vigencia, la compañía y «Página 1 de 2» |

- Es tamaño carta, vertical. Un nombre muy largo se corta con «…» para no tapar el precio.
- Si la compañía no maneja fotos de productos, las tarjetas salen sin el espacio de la foto.

## 5. Qué llevan el Excel y el CSV

Una fila por producto, con estas columnas: Departamento, Categoría (la ruta completa), SKU, Código de barras, Nombre, Descripción, Presentación, Precio, Texto de precio, Precio regular, Ahorro, Letras pequeñas, Dato especial, Válido desde, Válido hasta, Titular, Letras pequeñas de la oferta y Foto (archivo). Los saltos de línea se respetan dentro de la celda. Respetan el idioma, el orden y los departamentos escogidos; el diseño solo cuenta para el PDF.

## 6. El API

| Acción | Llamada | Permiso |
|---|---|---|
| El shopper | `GET /api/v1/offers/{publicId}/flyer?format=pdf\|xlsx\|csv&lang=es\|en&layout=grid3\|grid2\|list&grouped=true&departments=3&departments=0` | `sales.view` |
| Las letras pequeñas de la compañía | `GET /api/v1/offers/flyer-settings` · `PUT /api/v1/offers/flyer-settings` `{ "finePrintDefault": "…" }` | `sales.view` · `sales.pricelist` |
| Titular y letras pequeñas de la oferta | `POST /api/v1/offers` · `PATCH /api/v1/offers/{publicId}` `{ "flyerTitle": "…", "finePrint": "…" }` | `sales.pricelist` |
| Textos de un renglón | `POST …/items` · `PATCH …/items/{itemId}` `{ "priceText": "3 x $6", "finePrint": "$2.00 c/u\nLímite 6", "highlight": "Nuevo" }` | `sales.pricelist` |

- Sin parámetros sale el PDF en tres columnas, por departamento y con todos los productos. `departments` es el id de la categoría de más arriba y se repite; `0` = sin categoría.
- En los textos, lo que no viene no cambia y `""` lo quita. Al crear una oferta sin `finePrint` se ponen las de la compañía; con `""`, ninguna.

## 7. Mensajes y qué hacer

| Mensaje | Cuándo (HTTP) | Qué hacer |
|---|---|---|
| `El texto de precio no puede pasar de 60 caracteres.` | 400 (`priceText`) | Acortarlo; lo largo va en las letras pequeñas |
| `Las letras pequeñas del renglón no pueden pasar de 300 caracteres.` | 400 (`finePrint`) | Acortarlas |
| `El dato especial no puede pasar de 40 caracteres.` | 400 (`highlight`) | Acortarlo |
| `Las letras pequeñas no pueden pasar de 1000 caracteres.` | 400 (`finePrint`, `finePrintDefault`) | Acortarlas |
| `El titular del shopper no puede pasar de 120 caracteres.` | 400 (`flyerTitle`) | Acortarlo |
| `La oferta no tiene productos en los departamentos escogidos.` | 400 (`departments`) | Escoger otro departamento |
| `El formato del shopper debe ser pdf, xlsx o csv.` | 400 (`format`), solo por API | Corregir la llamada |
| `El diseño del shopper debe ser grid3 (tres columnas), grid2 (dos columnas) o list (lista).` | 400 (`layout`), solo por API | Corregir la llamada |
| `Oferta no encontrada.` | 404 | La oferta es de otra compañía o ya no existe |

La pantalla no deja escribir más del tope, y «Escoja al menos un departamento.» sale si se desmarcan todos.

## 8. Casos frecuentes

- **Quiero que diga «3 x $6»**: ponga $2.00 en el precio de oferta y escriba «3 x $6» en **Texto de precio**. Si quiere además «$2.00 c/u», escríbalo en las letras pequeñas del producto.
- **No sale «Reg.» ni «Ahorre»**: el producto no está en la lista general vigente, o allí cuesta igual o menos que en la oferta.
- **Un producto sale en «Otros»**: no tiene categoría; póngasela en la ficha del producto.
- **Mis letras pequeñas salen cortadas con «…»**: no caben en ese diseño; use dos columnas grandes o acórtelas.
- **La foto sale gris**: ni el renglón ni el producto tienen foto; súbala en la ficha de la oferta o en la del producto.

## 9. «Se vende por…» sale ahora de la oferta (Lote 277, 2026-12-30)

La presentación del producto en el shopper cambió de dónde sale:

| El renglón de la oferta… | Qué anuncia el shopper |
|---|---|
| Se vende **solo por paquete** | «Se vende por {empaque} de {N} unidades», con las unidades del **paquete de la oferta**. El empaque se nombra como el del producto que trae esas mismas unidades (despacho o recibo); si ninguno coincide, «paquete» |
| Se vende suelto, o suelto o por paquete | La presentación del empaque de **despacho** del producto («Caja de 24 unidades»), solo informativa |

- **La casilla «Se vende solo por paquete» de la ficha del producto ya no cuenta para el shopper**: es la regla de otro precio. Antes (Lote 276) el shopper podía anunciar «se vende por paquete» aunque la oferta vendiera suelto.
- **El «3 x $5» no se escribe solo.** Los textos del shopper siguen siendo libres: el precio por paquete del renglón ([47 §12](47-precios-y-ofertas.md#12-precio-por-paquete-en-la-oferta-lote-277-2026-12-30)) no llena «Texto de precio (junto al precio)». Escríbalo a mano en **Textos del shopper** si quiere que salga.
