# Plan: numeración de los documentos de la compañía (v2, 2026-12-02)

> Dictado de Luis: los clientes ya tienen su nomenclatura de números (orden, factura y paquete) y eso está bien. Falta lo mismo para la **compañía**: todos sus documentos (órdenes de compra, órdenes de venta, recibos, avisos, facturas…) deben tener su propia nomenclatura, y debe haber **un sitio donde se configure**. Añadido por Luis: la nomenclatura permite **año, mes, día, hora, minuto y segundo**, con los comodines que se usan comúnmente para eso, y **dos comodines más: el número del cliente y el del consignatario** (el cliente de mi cliente).
>
> Estado (v4, 2026-12-02): Luis aceptó todas las recomendaciones de la v1 (sección 4), pidió los comodines de fecha y hora (2.2) y los del cliente y el consignatario (2.2b). Pendiente: su visto bueno a esta versión y la confirmación de la sección 5.

## 1. Cómo está hoy (verificado en el código)

- **Por cliente** (ficha del cliente, panel de numeración): quién asigna el número de orden y el de factura, y los patrones de orden / factura / paquete. Por omisión `ORD-#####`, `FAC-#####`, `PQT-#####` (`NumberFormat.Defaults`).
- **De la compañía**: **no hay pantalla**. Cada documento tiene su patrón fijo en el código (una constante por servicio) y su contador en `NumberSequence` (una fila por compañía, tipo y cliente; columna `NextValue`; único `UQ_NumberSequence (TenantId, Kind, ClientId)`). Solo el contador cambia; el formato no.
- Patrones de `NumberFormat`: cada `#` es un dígito (relleno con ceros, nunca se trunca), `@` es una letra de serie; solo letras, dígitos y `- _ / .`; 1 a 40 caracteres y al menos un `#`.

### Documentos de la compañía que hoy tienen número fijo

| Módulo | Documento | Patrón fijo hoy | Tipo de contador |
|---|---|---|---|
| Compras | Orden de compra | `PO-#####` | `PURCHASE` |
| Compras | Aviso de llegada | `LLE-#####` | `ASN` |
| Almacén | Recibo | `REC-#####` | `RECEIPT` |
| Almacén | Carga recibida (recibir juntos) | `RCM-#####` | `RECEIPTGROUP` |
| Almacén | Aviso de salida | `SAL-#####` | `EXITNOTICE` |
| Almacén | Recolección y empaque (también es el «número de empaque» del envío) | `EMP-#####` | `PACKBATCH` |
| Almacén | Despacho manual | `DMA-#####` | `MANUALISSUE` |
| Almacén | Conteo cíclico | `CC-#####` | `CYCLECOUNT` |
| Almacén | Cruce de muelle | `XD-#####` | `CROSSDOCK` |
| Almacén | Ajuste múltiple | `AJM-######` | `MULTIADJUST` |
| Almacén | Armado / Desarmado de kits | `ARM-#####` / `DES-#####` | por kit |
| Almacén | Orden de trabajo (mantenimiento) | `OT-#####` | `WORKORDER` |
| Rentas | Renta / Devolución de renta | `REN-#####` / `DRN-#####` | `RENTAL` / `RENTALRETURN` |
| Ventas | Orden de venta | `OV-#####` | `SALESORDER` |
| Ventas | Devolución de venta | `DV-#####` | (por servicio) |
| Facturación | Factura | `FAC-#####` | `BILLINVOICE` |
| Facturación | Nota de crédito | `NC-#####` | (por servicio) |
| Transporte | Ruta (viaje) | `AAAA-####` (año del plan + consecutivo, no se reinicia) | `TRIP` |
| Transporte | Carta de porte | `CND-#######` | (por servicio) |
| Transporte | Liquidación de chofer | `LIQ-#####` | (por servicio) |
| Transporte | Remesa de COD | `REM-#####` | (por servicio) |
| Contabilidad | Corridas contables de compras / despachos | `CMP-#####` / `DSP-#####` | (por servicio) |
| Reclamaciones | Reclamación | `RCL-` + id (no usa contador) | — |

Por cliente (no cambian de pantalla): número de orden (envío), factura del cliente y paquete.

## 2. Diseño

### 2.1 Dónde se configura
Pantalla **Sistema → Ajustes de la compañía → pestaña «Numeración»** (junto a General, Región, Calendario, Módulos y Operación). Tabla agrupada por módulo (los de módulos apagados no salen):

| Columna | Qué es |
|---|---|
| Documento | Nombre en español/inglés |
| Patrón | Editable (`OV-{yyyy}-#####`), con una ayuda que lista los comodines |
| Ejemplo | Cómo saldría el siguiente número **ahora mismo**, en vivo mientras se escribe |
| Reiniciar el consecutivo | Nunca / Cada año / Cada mes / Cada día (ver 2.3) |
| Siguiente número | Muestra el contador; editable solo **hacia arriba** (nunca por debajo del mayor número ya emitido) |
| Restablecer | Vuelve al patrón y al reinicio de fábrica |

Aviso fijo arriba: «Los documentos ya creados conservan su número; el cambio vale para los nuevos.» Cambiar un patrón pide confirmar la identidad (contraseña).

### 2.2 Comodines de fecha y hora
Van **entre llaves** para que no se confundan con las letras del prefijo (un prefijo como `MM-` o `DD-` sigue siendo texto), y con las mismas letras que se usan en los formatos de fecha de .NET, que distinguen mayúsculas y minúsculas:

| Comodín | Significa | Ejemplo |
|---|---|---|
| `{yyyy}` | Año de 4 dígitos | 2026 |
| `{yy}` | Año de 2 dígitos | 26 |
| `{MM}` | Mes de 2 dígitos | 12 |
| `{dd}` | Día de 2 dígitos | 02 |
| `{HH}` | Hora de 00 a 23 | 14 |
| `{mm}` | Minuto | 05 |
| `{ss}` | Segundo | 09 |

(Ojo: `MM` mes y `mm` minuto, como siempre en estos formatos.) Se pueden combinar y mezclar con `#`, letras, `-`, `_`, `/` y `.`: `OV-{yyyy}{MM}-#####` → `OV-202612-00023`; `REC-{yy}{MM}{dd}-###` → `REC-261202-007`; `LLE-{yyyy}{MM}{dd}{HH}{mm}{ss}-##` → `LLE-20261202140509-01`.

### 2.2b Comodines del cliente y del consignatario (pedido de Luis, 2026-12-02)
Dos comodines más, para llevar al número del documento el número del **cliente** (`{client}`) y el del **consignatario** (`{consignee}`, el cliente de mi cliente en el transporte):

Los nombres de los comodines van en inglés (`{client}` y `{consignee}`), igual que los de fecha. Quién los usa, en palabras de Luis: **`{client}` aplica a los documentos que produce el cliente; `{consignee}` aplica solo a los documentos que produce el cliente del cliente (el consignatario)**. Un documento no lleva el comodín de la otra parte: la tabla de abajo dice, documento por documento, cuál acepta.

| Comodín | Significa | Ejemplo |
|---|---|---|
| `{client}` | Código del cliente (`Client.Code`: hasta 10 caracteres, generado del nombre) | `AXISCARE` |
| `{consignee}` | Código del consignatario (`Location.Code`, el «número de consignatario»; hasta 40 caracteres, opcional) | `C0457` |

Ejemplos: `OV-{client}-#####` → `OV-AXISCARE-00023`; `ORD-{client}-{consignee}-###` → `ORD-AXISCARE-C0457-001`; `FAC-{yyyy}-{client}-#####` → `FAC-2026-AXISCARE-00008`.

Reglas:
- **Solo en documentos que tienen esa persona al numerarse.** Si se escribe `{client}` en un documento sin cliente (por ejemplo una orden de compra, un recibo o un conteo), no deja guardar: «El documento «Orden de compra» no tiene cliente; no puede llevar {client}.» Lo mismo con `{consignee}`. La tabla de abajo dice cuáles aceptan cuáles (se confirma documento por documento en el lote A; la pantalla solo deja escribir los que aplican).
- **`{client}` hace que el consecutivo sea por cliente**, automáticamente: `NumberSequence` ya tiene la columna `ClientId` en su llave, así que cada cliente lleva su propia cuenta (`OV-AXISCARE-00023` y `OV-OTRO-00001`), y el reinicio por período (2.3) también corre por cliente. Sin `{client}` el consecutivo es de toda la compañía, como hoy.
- **`{consignee}` no cambia el consecutivo** (sigue el del cliente si hay `{client}`, o el de la compañía si no). Si el consignatario no tiene código, el comodín queda vacío y el separador sobrante se junta (`ORD-AXISCARE--001` sale `ORD-AXISCARE-001`); el número sigue siendo único por el consecutivo. Ver decisión 10.
- Largo: al guardar el patrón se prueba con el peor caso (cliente 10 caracteres, consignatario 20) contra el máximo de 40; si al crear un documento el número resuelto pasa de 40 por un código de consignatario muy largo, 422 «El número resultante pasa de 40 caracteres; acorte el código del consignatario.»
- El código se toma **tal como está en ese momento** (si después se cambia el código del cliente, los documentos ya creados no cambian).

| Documento | `{client}` | `{consignee}` |
|---|---|---|
| Orden de venta | sí | solo con «Entrega» (si no hay consignatario o no tiene código, queda vacío) |
| Devolución de venta | sí | no |
| Aviso de salida, Aviso de llegada | sí | no |
| Recolección y empaque (EMP) de varios documentos (maestra) | sí | no |
| Factura, Nota de crédito | sí | no |
| Carga recibida (RCM) | sí | no |
| Remesa de COD | sí | no |
| Reclamación | sí | sí (el de la orden, si lo tiene) |
| Rentas | sí | no |
| Orden de compra, recibo, conteo, cruce, ajuste múltiple, armado, orden de trabajo, ruta, liquidación, corridas contables | no | no |
| Envío (número de orden), carta de porte | no (el cliente ya lleva su propio consecutivo; se configura en el panel de numeración de cada cliente) | sí (decisión 8, lote C) |

Reglas de fecha:
- **Qué fecha:** el momento de crear el documento, en la **zona horaria de la compañía** (`Tenant.TimeZoneId`, hoy Puerto Rico por omisión), no la del servidor ni la del navegador. Excepción que conviene saber: la ruta hoy usa el año de su fecha de plan; con este cambio usará el año del momento de crearla.
- Sigue valiendo «al menos un `#`» y el máximo de 40 caracteres, pero el máximo se mide **ya resuelto** (con los comodines puestos).
- Un comodín desconocido, sin cerrar o repetido de forma absurda da error con el mensaje exacto de 2.5.
- Los patrones **por cliente** (orden/envío, factura del cliente, paquete) aceptan `{consignee}` y los comodines de fecha, **no** `{client}` (ya es su propio consecutivo); el reinicio por período corre por cliente. Se hace en el lote C (decisión 8).

### 2.3 Reinicio del consecutivo
Con fecha en el patrón, lo natural es que el consecutivo vuelva a 1 al cambiar el período (`OV-{yyyy}-#####` empieza en 00001 cada año). Por eso cada patrón tiene su **«Reiniciar el consecutivo»**: Nunca (por omisión; comportamiento de hoy) / Cada año / Cada mes / Cada día.

Para que nunca se repita un número, el sistema **exige que el patrón cubra el período**: reiniciar cada año exige `{yyyy}` o `{yy}`; cada mes, año y `{MM}`; cada día, año, `{MM}` y `{dd}`. Si no, no deja guardar (mensaje en 2.5). La pantalla sugiere el reinicio según los comodines que se escriban.

El contador usa una **clave de período** (`''` si nunca; `2026`; `202612`; `20261202`, en la zona de la compañía): una fila por período en `NumberSequence`.

### 2.4 Cómo se guarda
- Tabla nueva `TenantNumbering (TenantNumberingId, TenantId, Kind, Pattern, ResetPeriod, UpdatedAtUtc, UpdatedBy)`, único `(TenantId, Kind)`. Sin fila = patrón y reinicio de fábrica (los de la tabla de arriba, sin reinicio). Auditada (`[AuditEntity]`).
- `NumberSequence` gana `PeriodKey VARCHAR(8) NOT NULL DEFAULT ''` y el único pasa a `(TenantId, Kind, ClientId, PeriodKey)`; las filas que ya existen quedan con `''` y siguen donde iban. `EnsureAsync`/`NextAsync` reciben la clave de período (el protocolo no cambia: se asegura la fila en autocommit antes de la transacción y se consume dentro de ella).
- Un solo cambio de estructura y de datos, en `Diseño/logistica-db-update.sql` (idempotente, al final), más el permiso si se crea uno nuevo (con la propagación a los roles ya clonados).
- Cambiar el patrón no toca el contador: el consecutivo sigue donde iba.

### 2.5 Cómo lo usa el sistema, validaciones y mensajes
- Un **servicio central** `INumberPatternProvider` (lee el patrón de la compañía con caché corta) y un método único `NextNumberAsync(kind, momento)` que calcula la clave de período, consume el contador y dibuja el número. Las ~30 llamadas actuales del tipo `NumberFormat.Resolve(XCodes.NumberPattern, await numbers.NextAsync(...))` pasan a ese método. El orden de bloqueo de los contadores (`NumberingRules.DrawOrder`) y que el número se consuma dentro de la transacción del alta **no cambian**.
- Una **prueba automática** impide que un servicio use una constante `*.NumberPattern` directamente (así ningún documento queda fuera de la configuración).
- El kárdex reconoce el despacho manual por el prefijo `DMA-`: se cambia a reconocerlo por el dato (`ManualIssueReasonId`), para que cambiar el prefijo no lo rompa.
- Columnas estrechas: `ExitNotice.Number` mide 20, `SalesReturn.Number` y `Claim.Number` miden 30; se ensanchan a 40 en el `db-update`.

Mensajes (400 salvo que se diga; se afinan al escribir el capítulo del manual):
- Los de siempre de `NumberFormat.Validate` (vacío, sin `#`, carácter no permitido, más de 40).
- «El comodín {xxxx} no existe. Use {yyyy}, {yy}, {MM}, {dd}, {HH}, {mm}, {ss}, {client} o {consignee}.»
- «El documento «Orden de compra» no tiene cliente; no puede llevar {client}.» (y el equivalente de {consignee})
- 422 «El número resultante pasa de 40 caracteres; acorte el código del consignatario.»
- «Falta cerrar una llave del patrón.»
- «Con ese patrón el número queda de N caracteres (resuelto: OV-…); el máximo es 40.»
- «Para reiniciar cada año el patrón debe llevar {yyyy} o {yy}.» (y las equivalentes de mes y día)
- 409 «Con ese patrón el siguiente número (OV-00023) ya existe; suba el siguiente número.»
- 409 «El siguiente número no puede ser menor que el último emitido (OV-00031).»
- Al crear un documento, si por una carrera el número ya existe, se salta al siguiente (hasta 5 intentos), como ya hace la orden de envío.

## 3. Lotes

| Lote | Qué entrega |
|---|---|
| **A — Base** | Tabla `TenantNumbering` + `PeriodKey` + `db-update`, `NumberFormat` con comodines de fecha, de cliente y de consignatario (analizador y validador puros; tabla de qué documento acepta cuál; consecutivo por cliente cuando lleva `{client}`), `INumberPatternProvider`/`NextNumberAsync`, todos los servicios migrados, kárdex sin `DMA-` cableado, columnas ensanchadas, prueba que prohíbe constantes directas. Pruebas unitarias de los comodines (cambio de año, mes y día; zona horaria; 31 de diciembre a las 23:59:59) y de cada documento; prueba con SQL real de que altas simultáneas no repiten número y de que el reinicio por período arranca en 1. |
| **B — API y pantalla** | `GET/PUT /api/v1/tenant/numbering` y «Restablecer»; pestaña «Numeración» (tema claro/oscuro, es/en, 360 px; recorrido Playwright mirando la captura). |
| **C — Clientes y choque FAC** | Los patrones por omisión de orden / factura / paquete del cliente salen de la configuración de la compañía; la factura del cliente pasa por omisión a `FCL-#####` y Facturación sigue `FAC-#####`. |
| **D — Manual** | Capítulo del manual (es/en), FAQ con cada mensaje de error, libretos de prueba actualizados. |

## 4. Decisiones tomadas por Luis (2026-12-02)

1. **`EMP-` también se configura**, solo a nivel de compañía (no por cliente), con advertencia en la pantalla. Se actualiza la regla del documento maestro (L243/L832: «el empaque siempre lo genera Teikem»): sigue generándolo Teikem, pero el formato es de la compañía.
2. **Choque de facturas:** la factura del cliente (la del envío) tiene su propio patrón por omisión de la compañía, `FCL-#####`; Facturación sigue `FAC-#####`. Los clientes con formato propio no cambian; los que usan el de omisión pasarán a `FCL-` hacia adelante.
3. **Fecha y hora en el patrón: SÍ** (cambia mi recomendación inicial; ver 2.2 y 2.3).
4. **«Siguiente número» editable solo hacia arriba.**
5. **Reclamación (`RCL-`):** se mueve a un contador real y es configurable como los demás (el número deja de ser el id).
6. **Quién puede cambiarlo:** el mismo permiso que edita los ajustes de la compañía, pidiendo confirmar la identidad.
7. **Todos los documentos** de la tabla de la sección 1 desde el lote A.

## 5. Decisiones tomadas el 2026-12-02 (siguiendo mis recomendaciones) y una confirmación

8. **Patrones por cliente** (orden/envío, factura del cliente, paquete, en la ficha del cliente): aceptan `{consignee}` y los comodines de fecha; **no** `{client}` (ya es su propio consecutivo). El reinicio por período también corre por cliente. Se hace en el lote C.
9. **Sintaxis entre llaves** y en inglés: `{yyyy}`, `{client}`, `{consignee}`. Los patrones que ya existen siguen valiendo igual.
10. **Consignatario sin código:** `{consignee}` queda vacío y el separador sobrante se junta; el número sigue siendo único por el consecutivo.

**Confirmación que necesito:** hoy el consignatario **no crea documentos** en el sistema (entra a su espacio del portal a ver sus avisos y a escribirle a su cliente; las órdenes las crean el cliente y el personal). Por eso entendí que `{consignee}` aplica a los documentos **que nacen de la entrega a un consignatario**: el envío (número de orden y carta de porte), la orden de venta con «Entrega» y la reclamación. Si usted se refería solo a documentos que el propio consignatario cree el día que el portal se lo permita, `{consignee}` quedaría disponible en el motor pero sin ningún documento que lo acepte todavía.

## 6. Fuera de alcance
- Renumerar documentos ya creados.
- Numeración por almacén o por sucursal.
- Nombres de mes o de día en texto (`{MMM}`, `{dddd}`): dependen del idioma; se evalúan si los piden.
