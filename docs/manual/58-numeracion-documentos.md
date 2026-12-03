# 58 — Numeración de los documentos de la compañía: patrones con fecha, cliente y consignatario

<!-- kemi:staff -->

Lotes 250 a 253 (2026-12-02). Cada compañía decide **cómo se ve el número** de sus documentos (orden de compra, orden de venta, recibo, aviso de llegada, factura, ruta, reclamación…) en un solo sitio: **Sistema → Ajustes de la compañía → pestaña «Numeración»**. El patrón puede llevar la fecha y la hora, el código del cliente y el del consignatario, y el consecutivo puede volver a 1 cada año, cada mes o cada día. Los números por cliente (envío y factura del cliente) tienen su patrón de la compañía y, además, el formato propio de cada cliente en su ficha.

> **Con la configuración de fábrica todo se numera igual que antes** (mismos prefijos, mismo relleno de ceros, mismo consecutivo). Hay dos diferencias a propósito: la **reclamación** ya no usa su id como número, tiene su propio contador (sigue saliendo `RCL-#####` y continúa después de la última de la compañía), y la **factura del cliente** que no tiene formato propio sale `FCL-#####` en vez de `FAC-#####` (la factura de Facturación sigue `FAC-#####`).

> **Los documentos ya creados conservan su número; el cambio vale para los nuevos.** Cambiar un patrón nunca renumera nada y **no mueve el contador**: el consecutivo sigue donde iba.

Pantallas con capturas: [L253](frontend/l253-numeracion.md). Cada mensaje de error está en la [FAQ](faq.md#lotes-250-a-253--numeración-de-los-documentos-de-la-compañía). Complementa [02 — Clientes y contratos](02-clientes-y-contratos.md) (la numeración por cliente, sección 1.4) y [03 — Órdenes de transporte](03-ordenes-de-transporte.md).

## 1. Dónde está y quién puede

- **Dónde (compañía):** **Sistema → Ajustes de la compañía** → pestaña **«Numeración»** (en la web: `/system/settings?tab=numbering`, después de «Operación»).
- **Dónde (por cliente):** **Listas → Clientes y contratos** → abrir el cliente → panel **«Numeración»** de la ficha.
- **Módulo:** Sistema (`SYSTEM`) para la pestaña; Lista (`CATALOG`) para la ficha del cliente. Cada documento de la tabla solo aparece si **su módulo está encendido** en la compañía (por ejemplo, «Cruce de muelle» no sale sin el módulo de cruce de muelle).
- **Permisos:**

| Acción | Permiso | ¿Pide confirmar la identidad? |
|---|---|---|
| Ver la pestaña «Numeración» | `settings.view` o `admin.tenant` (el que ya abre Ajustes de la compañía) | No |
| Ver el ejemplo en vivo al escribir el patrón | `admin.tenant` | No |
| **Guardar** un patrón y su reinicio | `admin.tenant` | **Sí** |
| **Subir** el «Siguiente número» | `admin.tenant` | **Sí** |
| **Restablecer** al patrón de fábrica | `admin.tenant` | **Sí** |
| Ver el panel «Numeración» de la ficha del cliente y su ejemplo | `clients.read` | No |
| Guardar el formato propio del cliente | `clients.update` | No |

Quien solo tiene `settings.view` ve la tabla en **solo lectura** (campos apagados, sin «Guardar», sin «Restablecer» y sin ejemplo en vivo). «Confirmar la identidad» es el diálogo **«Confirme su identidad»**: pide la contraseña (o el segundo factor) y, al confirmar, la acción se repite sola. Por API, sin esa verificación reciente el servidor responde **403 «Esta acción requiere reautenticación reciente (AAL2).»** (código `aal2_required`).

## 2. La pantalla «Numeración» (compañía)

De arriba abajo:

1. **Aviso fijo:** «Los documentos ya creados conservan su número; el cambio vale para los nuevos.» y «Guardar, subir el siguiente número o restablecer le pide confirmar su identidad.»
2. **«Comodines del patrón»** (plegable: «Ver u ocultar la explicación de los comodines»; en el teléfono empieza plegado): cada comodín con su **ejemplo de ahora mismo** en la hora de la compañía.
3. **Una tabla por grupo** (Compras, Almacén, Rentas, Ventas, Facturación, Transporte, Contabilidad, Reclamaciones), con un número a la derecha del título que cuenta sus documentos. Columnas:
   - **Documento:** el nombre, «De fábrica: …» (el patrón de fábrica), qué comodines de persona admite («admite {client}», «admite {consignee}» o «admite {client} y {consignee}») y la etiqueta **«Personalizado»** si ya no es el de fábrica. En «Recolección y empaque» añade «También es el número de empaque del envío.»
   - **Patrón:** el campo editable, con un **«?»** que lista **solo** los comodines que ese documento admite.
   - **Ejemplo:** cómo saldría el **siguiente número ahora mismo** con lo que está escrito (se actualiza unos 350 milisegundos después de la última tecla). Si el patrón lleva `{client}` o `{consignee}`, se dibuja con códigos de muestra (`CLIENTE1`, `C0457`) y el consecutivo 1, y dice **«Con códigos de muestra»**.
   - **Reiniciar el consecutivo:** «Nunca», «Cada año», «Cada mes» o «Cada día». Si los comodines escritos sugieren otro reinicio, aparece el botón **«Usar «Cada año»»** (o el que corresponda).
   - **Siguiente número:** el contador de la compañía; se puede **subir** (botón **«Subir»**), nunca bajar. Con `{client}` en el patrón dice **«Por cliente: cada cliente lleva su propia cuenta.»** y no se edita. **En el número de envío y la factura del cliente también dice «Por cliente: cada cliente lleva su cuenta.»**, porque su contador es siempre de cada cliente (ver sección 8).
   - **Acciones:** **«Guardar»** y **«Descartar»** (solo si hay cambios; sin cambios dice «Sin cambios por guardar.») y **«Restablecer»** (solo si el documento está personalizado).

Al guardar sale «Numeración de «Orden de compra» guardada.»; al subir el contador, «El siguiente número de «Orden de compra» ahora es 46.»; al restablecer, ««Orden de compra» volvió al patrón de fábrica.»

### Por API

| Qué | Llamada | Permiso | AAL2 |
|---|---|---|---|
| Lista (con el nombre en el idioma de la petición) | `GET /api/v1/tenant/numbering` | `settings.view` o `admin.tenant` | No |
| Vista previa sin guardar (200 con `isValid` y el error, no 400) | `POST /api/v1/tenant/numbering/preview` con `{kind, pattern, resetPeriod}` | `admin.tenant` | No |
| Cambiar patrón y reinicio | `PUT /api/v1/tenant/numbering/{kind}` con `{pattern, resetPeriod}` | `admin.tenant` | Sí |
| Subir el siguiente número | `PUT /api/v1/tenant/numbering/{kind}/next-number` con `{nextValue}` | `admin.tenant` | Sí |
| Restablecer | `POST /api/v1/tenant/numbering/{kind}/reset` | `admin.tenant` | Sí |

`resetPeriod` es `NEVER`, `YEAR`, `MONTH` o `DAY` (vacío = `NEVER`). `{kind}` es la clave del documento (tabla de la sección 3). Los errores salen como 400 con el campo (`pattern`, `resetPeriod` o `nextValue`) para que la pantalla ponga el mensaje bajo el control.

## 3. Los documentos y sus patrones de fábrica

«Contador» dice de dónde sale el consecutivo: **compañía** = una sola cuenta para toda la compañía; **compañía; por cliente con `{client}`** = una sola cuenta, salvo que el patrón lleve `{client}` (entonces cada cliente lleva la suya); **cliente** = siempre una cuenta por cliente.

| Módulo (clave) | Documento (clave) | Patrón de fábrica | `{client}` | `{consignee}` | Contador |
|---|---|---|---|---|---|
| **Compras** (`PURCHASING`) | Orden de compra (`PURCHASE`) | `PO-#####` | No | No | compañía |
| Lote y serie (`WMS_LOTSERIAL`) | Aviso de llegada (`ASN`) | `LLE-#####` | Sí | No | compañía; por cliente con `{client}` |
| **Almacén** (`WMS_LOTSERIAL`) | Recibo (`RECEIPT`) | `REC-#####` | No | No | compañía |
| | Carga recibida (`RECEIPTGROUP`) | `RCM-#####` | Sí | No | compañía; por cliente con `{client}` |
| | Aviso de salida (`EXITNOTICE`) | `SAL-#####` | Sí | No | compañía; por cliente con `{client}` |
| | Recolección y empaque (`PACKBATCH`; sin módulo propio) | `EMP-#####` | Sí | No | compañía; por cliente con `{client}` |
| | Despacho manual (`MANUALISSUE`) | `DMA-#####` | No | No | compañía |
| | Conteo cíclico (`CYCLECOUNT`) | `CC-#####` | No | No | compañía |
| | Cruce de muelle (`CROSSDOCK`; módulo `CROSSDOCK`) | `XD-#####` | No | No | compañía |
| | Ajuste múltiple (`MULTIADJUST`) | `AJM-######` | No | No | compañía |
| | Armado de kits (`KITASSEMBLY`) | `ARM-#####` | No | No | compañía |
| | Desarmado de kits (`KITDISASSEMBLY`) | `DES-#####` | No | No | compañía |
| | Orden de trabajo, mantenimiento (`WORKORDER`; módulo `CATALOG`) | `OT-#####` | No | No | compañía |
| **Rentas** (`RENTAL_EQUIPMENT`) | Renta (`RENTAL`) | `REN-#####` | Sí | No | compañía; por cliente con `{client}` |
| | Devolución de renta (`RENTALRETURN`) | `DRN-#####` | Sí | No | compañía; por cliente con `{client}` |
| **Ventas** (`SALES_ORDERS`) | Orden de venta (`SALESORDER`) | `OV-#####` | Sí | Sí, solo con «Entrega» | compañía; por cliente con `{client}` |
| | Devolución de venta (`SALESRETURN`) | `DV-#####` | Sí | No | compañía; por cliente con `{client}` |
| **Facturación** (`BILLING`) | Factura (`BILLINVOICE`) | `FAC-#####` | Sí | No | compañía; por cliente con `{client}` |
| | Nota de crédito (`CREDITNOTE`) | `NC-#####` | Sí | No | compañía; por cliente con `{client}` |
| **Transporte** (`LTL_GROUND`) | Ruta (`TRIP`) | `{yyyy}-####` (año del plan de la ruta + consecutivo, no se reinicia) | No | No | compañía |
| | Liquidación de chofer (`DRIVERSETTLE`) | `LIQ-#####` | No | No | compañía |
| | Remesa de COD (`CODREMIT`; módulo `COD`) | `REM-#####` | Sí | No | compañía; por cliente con `{client}` |
| | Número de envío (`ORDER`) | `ORD-#####` | No | Sí | **cliente** |
| | Factura del cliente, del envío (`INVOICE`) | `FCL-#####` | No | Sí | **cliente** |
| **Contabilidad** | Corrida contable de compras (`ACCTPURCH`; módulo `PURCHASING`) | `CMP-#####` | No | No | compañía |
| | Corrida contable de despachos (`ACCTDISP`; módulo `WMS_LOTSERIAL`) | `DSP-#####` | No | No | compañía |
| **Reclamaciones** (`LTL_GROUND`) | Reclamación (`CLAIM`) | `RCL-#####` | Sí | Sí (el de la orden, si lo tiene) | compañía; por cliente con `{client}` |

Cosas que conviene saber de la tabla:
- **Recolección y empaque (`EMP-`) también es el «número de empaque» del envío.** Si lo cambia, cambia el número de empaque de los envíos nuevos (la compañía lo decide; ya no es fijo). Se configura solo a nivel de compañía, no por cliente.
- **La ruta** sigue tomando el **año de la fecha del plan** de la ruta (no el del momento de crearla): con la fábrica, una ruta creada el 31 de diciembre para el 2 de enero sigue saliendo `2027-####`.
- **El despacho manual** ya no se reconoce por el prefijo `DMA-` sino por su motivo, así que puede cambiarle el prefijo sin que el Kárdex deje de reconocerlo.
- **El paquete (pieza) y la carta de porte (conduce) no están en esta tabla** a propósito (ver las secciones 8 y 9).
- Si la compañía tiene un módulo apagado, sus documentos no salen; al encenderlo salen solos.

## 4. Los comodines

Se escriben **entre llaves** y **distinguen mayúsculas de minúsculas** (como los formatos de fecha de .NET). Todo lo demás del patrón se copia tal cual: letras, dígitos y `- _ / .`.

| Comodín | Qué es | Ejemplo (2 de diciembre de 2026, 14:05:09) |
|---|---|---|
| `{yyyy}` | Año de 4 dígitos | `2026` |
| `{yy}` | Año de 2 dígitos | `26` |
| `{MM}` | **Mes** de 2 dígitos | `12` |
| `{dd}` | Día de 2 dígitos | `02` |
| `{HH}` | Hora de 00 a 23 | `14` |
| `{mm}` | **Minuto** de 2 dígitos | `05` |
| `{ss}` | Segundo de 2 dígitos | `09` |
| `{client}` | Código del cliente (hasta 10 caracteres, el que se generó del nombre) | `AXISCARE` |
| `{consignee}` | Código del consignatario (el «número de consignatario» de su localización; opcional) | `C0457` |
| `#` | Un dígito del consecutivo; se rellena con ceros a la izquierda y **nunca se corta** (si el consecutivo es más largo, los dígitos sobrantes se anteponen al primer `#`) | `###` con 7 → `007`; con 1234 → `1234` |
| `@` | Letra de serie | — |

Reglas que no se olvidan:
- **`MM` es el mes y `mm` es el minuto.** Sin llaves, `MM-` es solo texto: `MM-#####` da `MM-00023`.
- **La fecha y la hora son las del momento de crear el documento, en la zona horaria de la compañía** (no la del servidor ni la del navegador). El 31 de diciembre a las 23:59:59 es todavía el año que termina; a las 00:00:00 del 1 de enero ya es el nuevo.
- **El código se toma tal como está en ese momento.** Si después cambia el código del cliente, los documentos ya creados no cambian.
- **Todo patrón lleva al menos un `#`** (el consecutivo) y solo letras, dígitos y `- _ / . # @` fuera de las llaves.
- **`{client}` hace que el consecutivo sea por cliente**: cada cliente lleva su propia cuenta (`OV-AXISCARE-00023` y `OV-OTRO-00001`). Sin `{client}` la cuenta es de toda la compañía.
- **`{consignee}` no cambia el consecutivo** (sigue el del cliente si hay `{client}` o el de la compañía si no). Si el consignatario no tiene código, el comodín queda vacío y **el separador sobrante se junta**: `ORD-AXISCARE--001` sale `ORD-AXISCARE-001`; el número sigue siendo único por el consecutivo.
- **El máximo de 40 caracteres se mide ya resuelto** (con los comodines puestos). Al guardar, el sistema prueba el **peor caso** (cliente de 10 caracteres, consignatario de 20) y avisa si pasaría. El patrón escrito, con sus llaves, no puede pasar de **80** caracteres.

### Ejemplos completos (consecutivo 23, 2 de diciembre de 2026, 14:05:09)

| Documento | Patrón | Reinicio | Número que da |
|---|---|---|---|
| Orden de compra | `OC-{yyyy}-#####` | Cada año | `OC-2026-00023` |
| Orden de venta | `OV-{yyyy}{MM}-#####` | Cada mes | `OV-202612-00023` |
| Recibo | `REC-{yy}{MM}{dd}-###` | Cada día | `REC-261202-023` |
| Aviso de llegada | `LLE-{yyyy}{MM}{dd}{HH}{mm}{ss}-##` | Cada día | `LLE-20261202140509-23` |
| Orden de venta | `OV-{client}-#####` | Nunca | `OV-AXISCARE-00023` (el cliente AXISCARE; otro cliente empieza en `OV-OTRO-00001`) |
| Orden de venta con «Entrega» | `OV-{client}-{consignee}-###` | Nunca | `OV-AXISCARE-C0457-023`; sin código de consignatario, `OV-AXISCARE-023` |
| Factura | `FAC-{yyyy}-{client}-#####` | Cada año | `FAC-2026-AXISCARE-00023` |
| Orden de venta | `MM-#####` | Nunca | `MM-00023` (sin llaves, `MM` es texto) |
| Recibo | `R{MM}{mm}-#####` | Nunca | `R1205-00023` (12 = mes, 05 = minuto) |
| Ruta (fábrica) | `{yyyy}-####` | Nunca | `2026-0023` |

## 5. Reiniciar el consecutivo

Con la fecha en el patrón, lo natural es que el consecutivo **vuelva a 1** cuando cambia el período. Cada documento tiene su «Reiniciar el consecutivo»: **Nunca** (por omisión, como siempre), **Cada año**, **Cada mes** o **Cada día**.

**El patrón tiene que cubrir el período**, para que nunca se repita un número:

| Reinicio | El patrón debe llevar |
|---|---|
| Nunca | nada especial |
| Cada año | `{yyyy}` o `{yy}` |
| Cada mes | el año (`{yyyy}` o `{yy}`) **y** `{MM}` |
| Cada día | el año (`{yyyy}` o `{yy}`), `{MM}` **y** `{dd}` |

Si no los lleva, no deja guardar y la pantalla pone el mensaje bajo el control (los textos exactos están en la sección 10). La pantalla **sugiere** el reinicio según los comodines escritos: con año sugiere «Cada año», con año y mes «Cada mes», con año, mes y día «Cada día»; el botón **«Usar «Cada año»»** (o el que sea) lo aplica. Si el error es del reinicio y no del patrón, el botón **«Usar «Nunca»»** lo quita.

Qué pasa con el consecutivo:
- **El primer número de un período nuevo es 1.** Con `OV-{yyyy}-#####` y reinicio anual, el primer número de 2027 es `OV-2027-00001`, aunque el último de 2026 haya sido `OV-2026-00380`. El contador de 2026 queda guardado aparte.
- **Con `{client}` el reinicio también corre por cliente:** cada cliente empieza en 1 en su propio período.
- **El «Siguiente número» actúa sobre el período de hoy** (y, con `{client}`, no se edita en esta pantalla). Subirlo hoy no afecta al período siguiente, que arranca en 1.
- **Cambiar el reinicio no toca los contadores que ya existen, pero el período nuevo empieza en 1.** Al pasar de «Nunca» a «Cada año», el contador de siempre (por ejemplo, en 41) queda guardado aparte y el del año actual empieza en 1. Si quiere seguir donde iba, suba el «Siguiente número» a 42 (de 1 a 42 es «hacia arriba»).

## 6. Siguiente número y Restablecer

**Siguiente número** (solo hacia arriba). Sirve, por ejemplo, para **empezar en un número acordado** al migrar de otro sistema.
1. Escriba el número en la columna «Siguiente número» (solo dígitos, entero de 1 o más).
2. Pulse **«Subir»** (solo aparece si el número es mayor que el actual).
3. Confirme su identidad. Sale «El siguiente número de «…» ahora es N.»

Reglas: nunca por debajo del **último número emitido** (el servidor responde 409, ver sección 10); si se escribe uno menor que el actual, la pantalla avisa antes de enviar: «No puede ser menor que el siguiente actual (N).»; si el campo no es un entero de 1 o más: «Escriba un número entero de 1 o más.»

**Restablecer** vuelve al **patrón y al reinicio de fábrica** (con confirmación: «¿Restablecer «Orden de compra»?» — «Vuelve al patrón de fábrica PO-##### y a reiniciar «Nunca». El consecutivo sigue donde iba y los documentos ya creados conservan su número.»). No toca el contador. La fila queda guardada con los valores de fábrica (no se borra: la bitácora guarda el cambio). Si con el patrón de fábrica el siguiente número ya existiera, responde 409 igual que al guardar.

**Auditoría:** cada cambio queda en la bitácora de auditoría con quién lo hizo y cuándo (tipo de entidad `TENANT_NUMBERING`).

## 7. Qué se comprueba al guardar

El servidor valida, en este orden, y responde con el primer error que encuentre (los textos exactos y el código HTTP están en la sección 10):
1. Reinicio válido (`NEVER`, `YEAR`, `MONTH`, `DAY`).
2. Patrón no vacío, sin caracteres no permitidos, sin llaves sin cerrar, sin comodines desconocidos y con al menos un `#`.
3. Patrón escrito de no más de 80 caracteres.
4. `{client}` y `{consignee}` solo en los documentos que los admiten.
5. Largo resuelto de 40 como máximo (peor caso).
6. Reinicio cubierto por el patrón.
7. **Que el siguiente número que daría el patrón no exista ya** (409). Solo se comprueba en patrones sin `{client}` (contador de la compañía, período de hoy, consignatario vacío). Con `{client}` cada cliente lleva su cuenta y su código va en el número; el índice único de cada documento sigue siendo la última barrera.

Si un patrón guardado alguna vez dejara de valer (no debería pasar), la compañía **no se queda sin numerar**: el sistema usa el de fábrica.

## 8. Números por cliente: envío, factura del cliente y paquete

Los clientes ya tenían su nomenclatura (ficha del cliente → panel **«Numeración»**). Desde el Lote 252 esa nomenclatura acepta fecha y consignatario, y la compañía fija el patrón que usa el cliente **que no tiene el suyo**.

**Qué hay en la ficha:**
- **«¿Quién asigna el número de envío?»** y **«¿Quién asigna el número de factura?»**: «El cliente» (el cliente trae su número) o «Teikem (automático)».
- Tres formatos: **«Número de envío»**, **«Factura del cliente»** (antes «Número de factura») y **«Número de paquete»**. Vacío = el patrón de la compañía para ese número.
- Debajo de cada campo, el **siguiente número** tal como lo armaría el servidor ahora (sin gastar el contador): «Siguiente número: AX-C0457-2026-001 (con el consignatario C0457)».
- Si el campo está vacío: «Usa el patrón de la compañía: FCL-#####». Para el paquete sin formato propio: «Sin formato propio: número del sistema (cliente + consignatario + fecha y hora + pieza).» y, bajo el campo, «Ejemplo: …».
- Si la compañía reinicia ese número, el panel lo dice: «El consecutivo vuelve a 1 cada año (reinicio de la compañía).»

**Comodines que acepta el formato del cliente:** `{yyyy}` `{yy}` `{MM}` `{dd}` `{HH}` `{mm}` `{ss}` y `{consignee}`. **`{client}` no en el número de envío ni en la factura del cliente** (el consecutivo ya es de este cliente; aviso en pantalla: «En el número de envío y en la factura {client} no se usa: el consecutivo ya es de este cliente. El paquete sí lleva {client}.»). **En el paquete `{client}` es obligatorio** (ver más abajo). Mismas reglas que en la sección 4: hasta 40 caracteres tal como se escribe (con las llaves) y hasta 40 resuelto con el peor caso (consignatario de 20).

**Qué patrón usa cada cliente:**
1. Si el cliente tiene **formato propio** (válido), el suyo.
2. Si no, el **patrón de la compañía** para ese documento (pestaña «Numeración»: «Número de envío» `ORD-#####`, «Factura del cliente (del envío)» `FCL-#####`).
3. El contador es **siempre del cliente** (y de su período).

**Reinicio:** el cliente no elige su propio reinicio. Hereda el de la compañía para ese documento, **reducido a lo que su formato cubre**: un cliente con `AX-#####` no se reinicia aunque la compañía reinicie cada año (si se reiniciara, repetiría `AX-00001`); con `AX-{yy}{MM}-###` y la compañía «Cada día», se reinicia cada mes.

**Factura del cliente `FCL-` y `FAC-`:** la factura del envío (la que se arma al empacar) y la de Facturación se llamaban igual (`FAC-#####`) y se confundían. Ahora la **factura del cliente sin formato propio sale `FCL-#####`**, siguiendo su mismo consecutivo (después de `FAC-00041` viene `FCL-00042`). Los clientes **con formato propio no cambian**, los números ya emitidos tampoco, y la factura de **Facturación sigue `FAC-#####`**. Por eso en la pestaña «Numeración» se llama **«Factura del cliente (del envío)»**.

**Número de envío y factura del cliente en la pestaña de la compañía:** salen en el grupo Transporte, admiten `{consignee}` y la fecha (no `{client}`), y en «Siguiente número» dicen **«Por cliente: cada cliente lleva su cuenta.»** (no hay un contador de la compañía que subir; el de cada cliente corre solo).

**El paquete (pieza)** no está en la tabla de la compañía: sin formato propio del cliente, la pieza lleva el **número del sistema** (cliente + consignatario + fecha y hora + número de pieza), que es único en toda la compañía; un patrón de la compañía con un consecutivo por cliente repetiría números entre clientes. Sí admite formato propio del cliente (fecha, `{consignee}` y **`{client}`, que es obligatorio**), que nunca se reinicia.

**Número de paquete: cómo no se repite (Lote 254).** El número de paquete es único en toda la compañía (la etiqueta se escanea en almacén y en la calle sin saber de quién es). Por eso:
- **El formato propio del paquete tiene que llevar `{client}`** (el código del cliente, que es único): `PQT-{client}-#####` da `PQT-AXISCARE-00001` y, con otro cliente y el mismo formato, `PQT-OTRO-00001`; nunca el mismo número. Si no lo lleva, **400** en el campo `packageNumberFormat`: «El formato del paquete debe llevar {client}: es lo que evita que dos clientes repitan el mismo número de paquete.» Un formato que el cliente ya tenía guardado **sin** `{client}` se sigue usando tal cual (y la ficha avisa: «El formato de paquete guardado no lleva {client}…»), pero conviene agregarlo.
- **Número tecleado por el cliente** (o importado): si la línea tiene varias piezas se les pone **un guion y el número de la pieza**: «A» ×3 → `A-1`, `A-2`, `A-3` (antes `A1`, `A2`, `A3`, que chocaba con un «A1» tecleado en otro envío). Si el número ya lo tiene una pieza de otro envío, **409** con «El número de paquete {número} ya está en el envío {envío}.»; si se repite en dos líneas del mismo envío, **409** con «El número de paquete {número} se repite en este envío.»
- **Los números que genera el sistema se saltan los que ya están en uso** (tecleados a mano, importados o un contador movido hacia atrás): en vez de fallar, el contador toma el siguiente. Vale para el paquete y para todos los documentos con número único (orden de compra, recibo, factura, nota de crédito, etc.). Si 25 números seguidos están en uso, **409** con «No se encontró un número libre para «…» después de 25 intentos: ya están en uso. Suba el «Siguiente número» en la configuración de numeración.»

**El consignatario sin código:** `{consignee}` queda vacío y el separador sobrante se junta. Si el código del consignatario es muy largo y el número pasa de 40, al crear el envío responde **422** (con el patrón de la compañía) o **409** (con el formato propio del cliente; ver sección 10).

**Vista previa del consignatario:** para dibujar `{consignee}` en el ejemplo, el panel usa **el primer consignatario activo de tipo entrega del cliente que tenga código** (por orden de código) y lo dice («con el consignatario C0457»). Si el cliente no tiene ninguno, el comodín sale vacío.

**Por API:** `PATCH /api/v1/clients/{publicId}/number-settings` (`clients.update`; los errores 400 llevan el campo `orderNumberFormat`, `invoiceNumberFormat` o `packageNumberFormat`) y `GET /api/v1/clients/{publicId}/numbering/preview?kind=ORDER|INVOICE|PACKAGE&pattern=…` (`clients.read`; vacío = el que usa hoy; devuelve el siguiente consecutivo del cliente sin gastarlo). El viejo `GET /api/v1/clients/number-format/preview` sigue y valida igual.

## 9. La carta de porte (conduce) se queda como está

La carta de porte (el **conduce**, el que lleva el código de barras del envío) **no es configurable** y no está en la tabla. Desde el Lote 110 no usa un contador `CND-`: se arma con el código del cliente, el del consignatario, la fecha (aammdd) y un **secuencial del día de ese consignatario**. Los comodines no pueden dar el mismo resultado: su secuencial es del día y del consignatario (el único ámbito por persona del motor es el cliente); sin código usa el **id** del cliente o del consignatario; y los códigos se recortan a 10 caracteres. El `CND-#######` solo lo conservan las órdenes viejas. Más en el capítulo [03](03-ordenes-de-transporte.md).

## 10. Mensajes de error exactos

Todos los mensajes salen del servidor **en el idioma de la pantalla** (español por omisión, inglés con la interfaz en inglés); aquí se citan en español, que es la llave de cada mensaje. 400 = `ValidationException` (con el campo), 404 = no encontrado, 409 = conflicto, 422 = regla de negocio.

### Pestaña «Numeración» de la compañía

| Cuándo | Mensaje | HTTP | Campo |
|---|---|---|---|
| Patrón vacío | `El patrón es obligatorio.` | 400 | `pattern` |
| Carácter no permitido (ej. un espacio o `$`) | `Carácter no permitido en el patrón: '$'. Use letras, dígitos y - _ / . # @.` | 400 | `pattern` |
| Una llave sin cerrar | `Falta cerrar una llave del patrón.` | 400 | `pattern` |
| Comodín desconocido (ej. `{zz}`) | `El comodín {zz} no existe. Use {yyyy}, {yy}, {MM}, {dd}, {HH}, {mm}, {ss}, {client} o {consignee}.` | 400 | `pattern` |
| Sin `#` | `El patrón debe incluir al menos un '#' para el consecutivo.` | 400 | `pattern` |
| Patrón escrito de más de 80 caracteres | `El patrón no puede exceder 80 caracteres.` | 400 | `pattern` |
| `{client}` en un documento sin cliente (ej. orden de compra) | `El documento «Orden de compra» no tiene cliente; no puede llevar {client}.` | 400 | `pattern` |
| `{consignee}` en un documento sin consignatario | `El documento «Aviso de salida» no tiene consignatario; no puede llevar {consignee}.` | 400 | `pattern` |
| `{client}` en un documento por cliente (envío, factura del cliente) | `El documento «Número de envío» ya lleva el consecutivo de cada cliente; no puede llevar {client}.` (para la factura: «Factura del cliente (del envío)») | 400 | `pattern` |
| Resuelto de más de 40 (peor caso) | `Con ese patrón el número queda de 41 caracteres (resuelto: COMPRAS-DEL-ALMACEN1-20261202140509-00001); el máximo es 40.` (el número y el ejemplo cambian) | 400 | `pattern` |
| Reinicio anual sin año | `Para reiniciar cada año el patrón debe llevar {yyyy} o {yy}.` | 400 | `resetPeriod` |
| Reinicio mensual sin año y mes | `Para reiniciar cada mes el patrón debe llevar el año ({yyyy} o {yy}) y {MM}.` | 400 | `resetPeriod` |
| Reinicio diario sin año, mes y día | `Para reiniciar cada día el patrón debe llevar el año ({yyyy} o {yy}), {MM} y {dd}.` | 400 | `resetPeriod` |
| Reinicio desconocido (solo por API) | `El reinicio debe ser NEVER, YEAR, MONTH o DAY.` | 400 | `resetPeriod` |
| El siguiente número no es 1 o más (por API; la pantalla ya lo avisa) | `El siguiente número debe ser 1 o más.` | 400 | `nextValue` |
| Documento que no existe | `Documento con número 'XXXX' no encontrado.` | 404 | — |
| El patrón daría un siguiente número que ya existe | `Con ese patrón el siguiente número (OC-00023) ya existe; suba el siguiente número.` | **409** | — |
| Subir el siguiente número por debajo del último emitido | `El siguiente número no puede ser menor que el último emitido (OC-00031).` | **409** | — |
| Al crear un documento: número resuelto de más de 40 (por un código de consignatario muy largo) | `El número resultante pasa de 40 caracteres; acorte el código del consignatario.` | **422** | — |
| Sin el permiso | `Falta el permiso 'admin.tenant'.` | 403 | — |
| Guardar, subir o restablecer sin verificación reciente | `Esta acción requiere reautenticación reciente (AAL2).` (la web abre «Confirme su identidad» y reintenta sola) | 403 | — |

En pantalla, además, el campo «Siguiente número» avisa sin ir al servidor: «No puede ser menor que el siguiente actual (N).» y «Escriba un número entero de 1 o más.»

### Panel «Numeración» de la ficha del cliente

| Cuándo | Mensaje | HTTP | Campo |
|---|---|---|---|
| El formato lleva `{client}` | `El formato del cliente no puede llevar {client}: el número ya lleva el consecutivo propio de este cliente.` | 400 | `orderNumberFormat` / `invoiceNumberFormat` / `packageNumberFormat` |
| Comodín desconocido | `El comodín {x} no existe. Use {yyyy}, {yy}, {MM}, {dd}, {HH}, {mm}, {ss} o {consignee}.` | 400 | igual |
| Llave sin cerrar | `Falta cerrar una llave del patrón.` | 400 | igual |
| Sin `#` | `El patrón debe incluir al menos un '#' para el consecutivo.` | 400 | igual |
| Carácter no permitido | `Carácter no permitido en el patrón: '$'. Use letras, dígitos y - _ / . # @.` | 400 | igual |
| Más de 40 escritos, con llaves | `El formato no puede exceder 40 caracteres tal como se escribe (con las llaves de los comodines).` | 400 | igual |
| Más de 40 escritos, sin llaves | `El patrón no puede exceder 40 caracteres.` | 400 | igual |
| Resuelto de más de 40 con el peor caso | `Con ese patrón el número queda de 52 caracteres (resuelto: ORDEN-DE-VENTA-CCCCCCCCCC-NNNNNNNNNNNNNNNNNNNN-00001); el máximo es 40.` | 400 | igual |
| Vista previa con otro tipo | `El tipo debe ser ORDER, INVOICE o PACKAGE.` | 400 | `kind` |
| Vista previa de un cliente que no existe | `Cliente no encontrado.` | 404 | — |
| Al crear el envío, el formato propio desborda y no hay código de consignatario | `El número de envío generado con el patrón del cliente excede 40 caracteres; acorte el patrón en la ficha del cliente.` | **409** | — |
| Al crear el envío, desborda por el código del consignatario | `El número resultante pasa de 40 caracteres; acorte el código del consignatario.` | **422** | — |
| Sin `clients.update` | `Falta el permiso 'clients.update'.` | 403 | — |

(El formato **vacío** no es un error: significa «usar el patrón de la compañía».)

## 11. Casos frecuentes

- **Pasar de `FAC-` a un formato con año.** Sistema → Ajustes de la compañía → «Numeración» → grupo Facturación → «Factura»: patrón `FAC-{yyyy}-#####`, reinicio «Cada año», «Guardar» y confirmar identidad. Las facturas viejas siguen como están. El contador del año empieza en 1 (`FAC-2026-00001`), aunque con el patrón anterior fuera en 41; si quiere seguir en 42, suba el «Siguiente número» a 42 (solo se puede subir). El primer número de 2027 es `FAC-2027-00001`.
- **Empezar en un número acordado al migrar de otro sistema.** Escriba el número en «Siguiente número» y «Subir». Solo hacia arriba y nunca por debajo del último emitido.
- **Poner el cliente en el número de la orden de venta.** En el grupo Ventas, «Orden de venta»: `OV-{client}-#####`. Desde ese momento cada cliente lleva su propia cuenta (el primer número de cada cliente es `OV-CODIGO-00001`) y el «Siguiente número» de la compañía dice «Por cliente: cada cliente lleva su propia cuenta.».
- **Poner también el consignatario.** Solo la orden de venta con «Entrega» y la reclamación lo admiten: `OV-{client}-{consignee}-###`.
- **Dos documentos distintos con el mismo prefijo.** El sistema lo permite (cada documento tiene su contador y su tabla, y el 409 de «ya existe» se revisa dentro de cada documento), pero se confunden al buscar y al leer. Use prefijos distintos.
- **Cambio de año.** Con reinicio anual y `{yyyy}`, el primer documento del año nuevo (en la hora de la compañía) sale en 1 sin hacer nada. Con la fábrica (sin fecha) no cambia nada.
- **El ejemplo no coincide con el número que salió.** El ejemplo se calcula con la fecha y el contador de ahora; si otro usuario creó un documento en el medio, el contador avanzó. Con `{client}` o `{consignee}` el ejemplo usa códigos de muestra (`CLIENTE1`, `C0457`).
- **Cambié el patrón y los documentos viejos siguen igual.** Es lo esperado: nunca se renumeran.
- **Quiero quitar la numeración personalizada.** «Restablecer» en la fila del documento.
- **No veo un documento en la tabla.** Su módulo está apagado en la compañía (Ajustes → Módulos).

## 12. Qué queda fuera

- Renumerar documentos ya creados.
- Numeración por almacén o por sucursal.
- Nombres de mes o de día en texto (`{MMM}`, `{dddd}`): dependen del idioma.
- El paquete configurable por la compañía y la carta de porte configurable (secciones 8 y 9).
