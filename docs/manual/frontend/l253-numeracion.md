# Numeración de los documentos: la pestaña «Numeración» y el panel de numeración del cliente (pantallas, Lotes 251 y 252)

Para el personal. Las reglas, los comodines y los mensajes de error exactos están en el [capítulo 58](../58-numeracion-documentos.md); aquí se ve dónde está cada cosa. Las pantallas se revisaron en claro y oscuro, en español e inglés, a 1440 px y a 360 px, sin scroll horizontal. Las capturas `l251-*` y `l252-*` están en la carpeta `img/` de esta carpeta (las del Lote 252 se copiaron aquí desde `docs/frontend/lote252-capturas/`); las que dicen `-en-` se tomaron con la interfaz en inglés. Los datos de las capturas son de prueba.

## Sistema › Ajustes de la compañía › «Numeración»

La pestaña está después de «Operación». Arriba, el aviso «Los documentos ya creados conservan su número; el cambio vale para los nuevos.» con «Guardar, subir el siguiente número o restablecer le pide confirmar su identidad.»; debajo, el panel plegable **«Comodines del patrón»** (cada comodín con su ejemplo de ahora mismo: `{yyyy}` 2026, `{yy}` 26, `{MM}` 12, `{dd}` 02, `{HH}`, `{mm}`, `{ss}`, `{client}` CLIENTE1 y `{consignee}` C0457) y una tabla por grupo, con el número de documentos a la derecha del título.

![La pestaña Numeración, escritorio claro](img/l251-pestana-escritorio-es-light.png)

Cada fila trae el **Documento** (nombre y «De fábrica: PO-#####»; los que admiten personas dicen «admite {client}»; «Recolección y empaque» agrega «También es el número de empaque del envío.»), el **Patrón** con su «?», el **Ejemplo** en negrita de ancho fijo, **Reiniciar el consecutivo** (Nunca, Cada año, Cada mes, Cada día), **Siguiente número** y **Acciones**. En escritorio las filas miden 52 px (69 px la de Recolección y empaque, por su aviso).

En el teléfono (360 px) cada documento es una **tarjeta** con las mismas etiquetas (Patrón, Ejemplo, Reiniciar el consecutivo, Siguiente número, Acciones), un «Ordenar por» arriba de cada grupo, y la explicación de los comodines empieza plegada.

![La pestaña en el teléfono, oscuro](img/l251-pestana-movil-es-dark.png)

### Los últimos grupos: Transporte y Reclamaciones

Al final de la página están Rentas, Transporte (con «Ruta», «Liquidación de chofer», «Remesa de COD», «Número de envío» y «Factura del cliente (del envío)»), Contabilidad y Reclamaciones, y la nota «Cada compañía guarda sus propios ajustes…».

![Final de la pestaña](img/l251-pestana-fin-escritorio-es-light.png)

> **Nota sobre esta captura.** Se tomó **antes** del ajuste que hace que, en «Número de envío» y «Factura del cliente (del envío)», la columna «Siguiente número» diga **«Por cliente: cada cliente lleva su cuenta.»** en vez de mostrar un número editable (aquí aún muestran «1»). Ver el [capítulo 58, sección 8](../58-numeracion-documentos.md#8-números-por-cliente-envío-factura-del-cliente-y-paquete). No se tomó una captura nueva.

### Escribir un patrón

Al escribir, el **Ejemplo** se actualiza solo y la fila muestra **«Guardar»** y **«Descartar»**. En la captura, «Orden de compra» con `OC-{yyyy}-#####` y «Cada año» da `OC-2026-00001`.

![Editando un patrón](img/l251-editando-escritorio-es-light.png)

### Un error a propósito

Con `OC-#####` y «Cada año», el mensaje sale **bajo «Reiniciar el consecutivo»** («Para reiniciar cada año el patrón debe llevar {yyyy} o {yy}.») con el botón **«Usar «Nunca»»**; el campo del patrón queda resaltado, «Guardar» y «Descartar» siguen a la vista y el ejemplo sigue mostrando el siguiente número (`OC-00041`).

![El error del reinicio](img/l251-error-escritorio-es-light.png)

### Guardado y «Restablecer»

Después de guardar y confirmar la identidad, la fila lleva la etiqueta **«Personalizado»**, el ejemplo con el siguiente número (aquí `OC-2026-00046`, porque se subió el contador a 46) y el botón **«Restablecer»** en «Acciones».

![Orden de compra personalizada](img/l251-guardado-escritorio-es-light.png)

Las versiones en inglés: [pestaña](img/l251-pestana-escritorio-en-dark.png), [editando](img/l251-editando-escritorio-en-dark.png), [error](img/l251-error-escritorio-en-dark.png) y [guardado](img/l251-guardado-escritorio-en-dark.png); en el teléfono, [claro en inglés](img/l251-pestana-movil-en-light.png) y [oscuro en español](img/l251-guardado-movil-es-dark.png).

## Listas › Clientes y contratos › la ficha › «Numeración»

El panel de la ficha trae «¿Quién asigna el número de envío?» y «¿Quién asigna el número de factura?» («Teikem (automático)»), la ayuda de lo que significa `#` y `@`, **«Comodines que acepta:»** (año, año corto, mes, día, hora, minuto, segundo y código del consignatario; `{client}` no) con la nota «{client} no se usa aquí: el consecutivo ya es de este cliente.», y tres campos: **«Número de envío»**, **«Factura del cliente»** y **«Número de paquete»**.

Bajo cada campo sale el siguiente número que armaría el servidor. En la captura, el cliente tiene el formato `AX-{consignee}-{yyyy}-###` y el ejemplo es `AX-C0457-2026-001` («con el consignatario C0457»); la factura, sin formato propio, dice «Usa el patrón de la compañía: FCL-#####» con `FCL-00001`; y el paquete, sin formato, «Sin formato propio: número del sistema (cliente + consignatario + fecha y hora + pieza).».

![Panel con un formato propio](img/l252-formato-escritorio-es-light.png)

### `{client}` rechazado

Con `AX-{client}-###` el mensaje sale bajo el campo y en rojo: «El formato del cliente no puede llevar {client}: el número ya lleva el consecutivo propio de este cliente.» (el mismo texto que da el servidor con 400 al guardar).

![{client} rechazado, escritorio](img/l252-client-rechazado-escritorio-es-light.png)

![{client} rechazado, teléfono oscuro](img/l252-client-rechazado-movil-es-dark.png)

> Estas dos capturas muestran también el aviso «Cambios guardados.»: es del guardado anterior del mismo recorrido (otro campo); el campo con error no se guardó. (No pudimos volver a tomarlas; es la lectura de quien redactó.)

### El envío con su formato propio

Con ese formato, un envío nuevo del cliente sale en la lista de **Envíos** con su número de envío `AX-C0457-2026-001` bajo el conduce (el conduce no cambia: se arma como siempre, ver el [capítulo 58, sección 9](../58-numeracion-documentos.md#9-la-carta-de-porte-conduce-se-queda-como-está)).

![Lista de Envíos con el número del cliente](img/l252-envio-escritorio-es-light.png)

Las versiones en inglés (nombres de pantalla en inglés): [formato](img/l252-formato-escritorio-en-dark.png), [rechazado](img/l252-client-rechazado-escritorio-en-dark.png) y [envío](img/l252-envio-escritorio-en-dark.png); en el teléfono, [formato](img/l252-formato-movil-es-dark.png) y [envío](img/l252-envio-movil-en-light.png).
