# 69 — Cuentas por cobrar y morosidad: importar los cobros de QuickBooks y cuidar el crédito de los clientes

<!-- kemi:staff -->

Lote 257 (2026-12-08). Teikem no lleva la contabilidad de los cobros: **QuickBooks es la fuente de lo que cada cliente ya pagó**. Este lote le enseña a Teikem a **leer el reporte «Facturas abiertas» de QuickBooks**, compararlo con sus propias facturas, mostrar **quién debe y desde cuándo** en un informe de **Morosidad**, y, si la compañía lo decide, **avisar o bloquear** al vendedor que quiere hacerle una orden de venta nueva a un cliente con facturas vencidas.

## 1. Qué es y para quién

- **Quién importa el reporte** (oficina, contabilidad, administración): saca «Facturas abiertas» de QuickBooks, lo sube a Teikem, mira la **simulación** y, si todo está bien, la **confirma**. Hace falta el permiso `sales.receivables.import`.
- **Gerencia de ventas y cobros** (supervisor, oficina, administración): mira el informe de **Morosidad** en **Análisis → Análisis de ventas → «Morosidad»** y el panel **«Cuentas por cobrar»** de la ficha de cada cliente.
- **El vendedor** (web y app móvil): al escoger el cliente en una orden de venta ve el aviso «Vencido $X» y, si la compañía bloquea, no puede solicitarla sin autorización.
- **Quién decide la regla** (administrador de la compañía): en **Ajustes → Operación → Ventas → «Clientes con facturas vencidas»** escoge si no se revisa, solo se avisa o se bloquea, y los días de gracia.

Cómo se organiza, en una frase: **Teikem guarda una «foto»** de las facturas abiertas del último reporte confirmado, la **concilia por número de factura** con las facturas que Teikem emitió, y de esa foto salen el informe, la ficha del cliente y el bloqueo. Los pagos que se anotan a mano en Teikem siguen existiendo, pero **si Teikem y QuickBooks no coinciden, al confirmar gana QuickBooks** (queda el historial).

## 2. Permisos y módulo

Todo es del módulo **Órdenes de venta** (`SALES_ORDERS`); si la compañía no lo tiene encendido, nada de esto aparece (403 `module_disabled`).

| Qué | Permiso | Quién lo tiene de fábrica |
|---|---|---|
| Importar el reporte (simular y confirmar) y enlazar a mano un nombre de QuickBooks a un cliente | `sales.receivables.import` («Importar el reporte de cobros de QuickBooks y enlazar sus nombres») | El administrador de la compañía y los roles que ya tenían `sales.analysis.manage` |
| Ver el informe de Morosidad, el detalle de un cliente, los pendientes y la lista de reportes confirmados | `sales.analysis.view` o `sales.analysis.manage` | Los que ya ven el análisis de ventas |
| Ver el resumen de cuentas por cobrar de un cliente (la ficha y el aviso al hacer la orden) | `clients.read` o `sales.view` | Ventas, supervisión, oficina |
| Cambiar la regla del cliente («Bloqueo por vencido») | `clients.update` (el mismo que edita el cliente) | Quien edita clientes |
| Cambiar la regla de la compañía (Ajustes) | `admin.tenant` | El administrador de la compañía |
| Autorizar una orden que el bloqueo detiene | `orders.overdue_override` («Autorizar órdenes de venta a clientes con facturas vencidas») | El administrador y los roles que ya tenían `orders.credit_override` |

- Los permisos nuevos se **propagaron a los roles que ya existían** en cada compañía (solo se agregó, nunca se quitó). Si a alguien le falta uno, el administrador lo agrega en **Sistema → Roles y usuarios**.
- Sin `sales.receivables.import` no sale la sección **«Importar reporte de QuickBooks»** y el servidor responde 403 («No tiene permiso para esta acción.»).

## 3. De dónde salen los cobros: el reporte «Facturas abiertas» de QuickBooks

### 3.1 Cómo sacarlo en QuickBooks

1. En QuickBooks Desktop abra **Reportes → Clientes y cuentas por cobrar → Facturas abiertas** (en inglés, **Reports → Customers & Receivables → Open Invoices**).
2. Ponga **todas las fechas** (no filtre por cliente ni por rango): un reporte incompleto hace creer a Teikem que muchas facturas ya se cobraron (ver 4.6).
3. Revise que traiga las columnas **Número** (Num), **Cliente** (Name), **Fecha** (Date), **Fecha de vencimiento** (Due Date) y **Saldo abierto** (Open Balance). Teikem también lee Tipo (Type), Términos (Terms), O/C (P. O. #) y Antigüedad (Aging) si vienen.
4. Exporte a CSV: **Excel → Crear nueva hoja de trabajo → CSV** (el archivo puede pesar hasta 10 MB y traer hasta 50,000 filas).
5. Anote **el día en que sacó el reporte**: es la **fecha de corte**.

### 3.2 El formato que Teikem lee

Es el CSV tal como lo exporta QuickBooks Desktop: la primera columna va vacía en las filas de datos, el nombre del cliente abre un grupo, «Total <cliente>» lo cierra y «TOTAL» termina el reporte. Las fechas van `MM/DD/AAAA`. Un saldo negativo es un crédito a favor del cliente. Ejemplo (nombres y números inventados):

```
,"Type","Date","Num","P. O. #","Name","Terms","Due Date","Class","Aging","Open Balance"
"FARMACIA PRUEBA UNO",,,,,,,,,,
,"Invoice","08/15/2026","2026-9001",,"FARMACIA PRUEBA UNO","Net 30","09/14/2026",,"87","300.00"
,"Payment","11/15/2026","CHK-5001",,"FARMACIA PRUEBA UNO",,,,,"-20.00"
"Total FARMACIA PRUEBA UNO",,,,,,,,,,"280.00"
"TOTAL",,,,,,,,,,"280.00"
```

- Las columnas se buscan **por su nombre** (el orden puede cambiar). Hacen falta Type, Date, Num, Name, Due Date y Open Balance.
- Type puede ser **Invoice** (factura), **Payment** (pago sin aplicar), **Credit Memo** (nota de crédito) o cualquier otro (por ejemplo **General Journal**, asiento): lo que no es factura se trata como crédito si el saldo es negativo.
- Los términos de QuickBooks (`CHEQUE`, `ACH`, `CASH`, `Net 15`, `Net 20`, `Net 30`, `Net 45`, `Net 60`, `Consignment`, o vacío) se leen y se emparejan con los términos de pago de Teikem.
- Las filas con saldo 0 se omiten. Si la línea **TOTAL** (o el total de un cliente) no cuadra con la suma de las filas, Teikem lo dice como **aviso** y sigue.

## 4. Importar el reporte, paso a paso

### 4.1 Simular, revisar, confirmar

Entre a **Análisis → Análisis de ventas → «Morosidad»** y abra la sección **«Importar reporte de QuickBooks»** (solo la ve quien tiene `sales.receivables.import`).

![Importar el reporte: simulación con los conteos y las listas](frontend/img/l257-web-importar-simulacion.png)

1. **Elija el archivo** (CSV de QuickBooks, hasta 10 MB).
2. Si quiere, escriba la **Fecha de corte** (el día en que sacó el reporte). Vacía, Teikem usa la fecha más reciente que traiga el archivo. **No puede ser futura.**
3. Pulse **«Simular»**. **No se guarda nada**: aparece la etiqueta «No se guardó nada», los conteos y las listas de 4.2.
4. Revise las listas. En **«Por confirmar»** marque, una por una (o con **«Marcar todas»**), las facturas que usted sabe que ya se cobraron (4.4).
5. Pulse **«Confirmar»**. La pantalla pregunta «¿Confirmar el reporte de cobros?» y resume cuántas son conciliadas, externas y por confirmar. Al aceptar, la foto pasa a ser la **vigente**: «Reporte de cobros confirmado (corte al …)».

- Si cambia el archivo o la fecha, **simule otra vez** (la pantalla lo recuerda: «Primero simule el archivo; si cambia el archivo o la fecha, simule otra vez.»).
- Quién confirmó, cuándo, el nombre del archivo y su huella (SHA-256) quedan guardados. Abajo, **«Reportes confirmados»** lista los anteriores: el vigente dice «Vigente»; los reemplazados, «Reemplazado». Los anteriores **se conservan**.
- Importar **no manda ningún correo** ni avisa a ningún cliente.

### 4.2 Las listas de la simulación

La simulación muestra primero la ficha del archivo (nombre, fecha de corte, saldo abierto, créditos a favor, vencido a hoy sin gracia, y la línea TOTAL del reporte con «Cuadra con las filas» o «No cuadra») y luego los conteos y las listas. Cada lista es un acordeón; la de «Por confirmar» es la única donde usted decide algo.

| Lista | Qué trae | Qué pasa al confirmar |
|---|---|---|
| **Conciliadas** | Facturas de Teikem que **también están abiertas en QuickBooks** (mismo número). Muestra el total en Teikem, el saldo en QuickBooks y la marca «abono parcial» si el saldo es menor que el total. | Toman el saldo de QuickBooks y quedan «Abierta». |
| **Externas** | Facturas de QuickBooks que **Teikem no emitió** (hechas directo en QuickBooks o anteriores a Teikem) y cuyo cliente se pudo emparejar. | Cuentan para la morosidad del cliente. |
| **Nombres sin emparejar** | Nombres de QuickBooks a los que no se les encontró cliente en Teikem, con su saldo y su fecha más vieja. | **No cuentan** para la morosidad ni para el bloqueo hasta enlazarlos (6.4). |
| **Créditos a favor** | Pagos sin aplicar, notas de crédito y asientos (saldo negativo). | Reducen el vencido del cliente, empezando por lo más viejo. |
| **Por confirmar** | Facturas de Teikem que estaban en QuickBooks **antes del corte** y **no salieron** en este reporte (4.4). | Solo las que usted marcó pasan a «Cobrada según QuickBooks»; las demás quedan «Por confirmar». |
| **Pagadas en Teikem** | Facturas que Teikem tiene pagadas y que ya no salen abiertas en QuickBooks. | Se cierran solas como «Cobrada según QuickBooks». |
| **Conflictos** | Facturas que Teikem tiene pagadas, anuladas o ya confirmadas cobradas y que **QuickBooks trae abiertas**. Muestra las dos versiones, quién y cuándo. | **Gana QuickBooks**: la factura vuelve a «Abierta» y queda un evento en su historial. |
| **Diferencias de vencimiento** | Facturas conciliadas cuya fecha de vencimiento en Teikem y en QuickBooks no es la misma. | Para las de Teikem **prevalece la de Teikem**; para las externas, la de QuickBooks. Solo se muestra la diferencia. |
| **No se esperaban en el reporte** | Facturas abiertas de Teikem que **nunca se pasaron a QuickBooks** o que se pasaron el día del corte o después. | No cuentan como mora de QuickBooks; se ven en «Pendientes › Sin pasar a QuickBooks». |

### 4.3 Cómo se concilia: por número de factura

- Cada fila **Invoice** del reporte se busca en Teikem por su **número** (`Num` contra el número de factura de Teikem, sin importar mayúsculas ni espacios a los lados). Por eso es importante que el número que QuickBooks tiene sea el de Teikem: la exportación a QuickBooks (IIF) ya lo manda como número de documento.
- Si lo encuentra: **conciliada**; el cliente es el de la factura de Teikem. Si **no** lo encuentra: **externa**, y el cliente se busca con el mismo emparejador del análisis de ventas (enlace hecho a mano, «Código QuickBooks», nombre normalizado o razón social). Si tampoco hay cliente: **sin emparejar**.
- También se aprende de las conciliadas: si todas las facturas conciliadas con el nombre «X» son de un mismo cliente, las demás filas con el nombre «X» se le asignan.
- Las facturas en **borrador** de Teikem **no se concilian**. Una factura **anulada** en Teikem que QuickBooks trae abierta sale como conflicto y **no** se concilia.

### 4.4 «Por confirmar»: por qué no se marca cobrada sola

Una factura de Teikem que ya se había pasado a QuickBooks **antes del corte** y que **no sale** en «Facturas abiertas» puede estar **cobrada**, **anulada en QuickBooks** o **nunca haberse importado** allá. Teikem no puede saber cuál; si la diera por cobrada, un cliente que sigue debiendo quedaría libre de bloqueo. Por eso:

- Queda **«Por confirmar»** y no cuenta como cobrada ni como vencida.
- **Una persona decide** en la simulación: marca la columna **«Cobrada»** de las que sabe que se cobraron (**«Marcar todas»** y **«Desmarcar todas»** ayudan). Al confirmar, esas pasan a **«Cobrada según QuickBooks»**; las que no marcó siguen «Por confirmar» y vuelven a salir en el siguiente reporte.
- La lista completa de las que siguen por confirmar está en **Morosidad › Pendientes › «Por confirmar»**.

### 4.5 Fecha de corte y reporte desactualizado

- La **fecha de corte** es el día del reporte. Una factura se «espera» en el reporte si se pasó a QuickBooks **antes** de ese día; las pasadas el día del corte o después no se esperan.
- Arriba de la pestaña **Morosidad** siempre se ve **«Cobros al {fecha}»**, cuántos días tiene («del día», «hace 1 día», «hace N días»), cuándo se importó y quién lo hizo.
- Lo cobrado **después** del corte no aparece hasta el siguiente reporte.
- Si el último reporte confirmado es **más viejo** que la **edad máxima** de los Ajustes (7 días por omisión), la pantalla avisa «Los datos de cobros están desactualizados» y **el bloqueo deja de bloquear**: solo avisa, hasta que se importe un reporte nuevo (9.1). Así un reporte viejo no frena las ventas.
- Mientras no se confirme ningún reporte: «Todavía no se ha confirmado ningún reporte de cobros de QuickBooks: no hay morosidad que mostrar ni se bloquea a nadie.»

### 4.6 Cambio grande, mismo archivo y conflictos

- **Cambio grande.** Si al confirmar **más de 20** facturas que Teikem tenía abiertas y conciliadas dejarían de estarlo (pasarían a por confirmar o cobradas) **y** son **más del 30 %** de ellas, el servidor **no confirma** hasta que usted acepte: la pantalla muestra «Cambio grande: revise que el reporte esté completo» y la casilla «Entiendo que muchas facturas dejarán de estar abiertas». Casi siempre es un reporte incompleto (filtrado por fecha o por cliente): revíselo antes de aceptar. Sin aceptar, el servidor responde 409 (sección 10).
- **El mismo archivo otra vez.** Si sube el mismo archivo (misma huella) que ya confirmó, la pantalla avisa «El mismo archivo ya se había confirmado: se reemplaza su lote» y la confirmación **reemplaza ese lote** (no se duplica). Un archivo distinto deja inactivo el anterior y se conserva.
- **Conflictos.** Se muestran con las dos versiones antes de confirmar; al confirmar gana QuickBooks.

## 5. Cuándo vence una factura de Teikem

Desde este lote, la factura de Teikem vence **a la fecha de emisión más los días del término de pago del cliente** (antes se usaba siempre el ajuste «Días para vencer» de la facturación, que sigue valiendo para el cliente sin término).

| Término de pago del cliente | Días | ¿Término inmediato? |
|---|---|---|
| `COD`, `CHEQUE`, `CASH`, `ACH`, `PK_BY_REP` | 0 (vence el día de emisión) | Sí |
| `NET15` | 15 | No |
| `NET20` | 20 | No |
| `NET30` | 30 | No |
| `NET45` | 45 | No |
| `NET60` | 60 | No |
| `CONSIGNMENT` (consignación) | 90 (así lo vence QuickBooks en su reporte) | No |
| Sin término | Los de la compañía (**Días para vencer** de Contabilidad → Facturación → Ajustes; 30 por omisión) | Según sus días |

- La regla aplica a las facturas que se **emitan desde ahora**; las ya emitidas no cambian de fecha.
- Un cliente que paga con cheque, ACH o efectivo vence el mismo día. **Para que no quede bloqueado al día siguiente**, los términos inmediatos tienen su propia **gracia** (30 días por omisión, ver 8). Esto también aplica al aviso de «facturas vencidas» de transporte: las facturas de un cliente de término inmediato ahora vencen el día de emisión.
- Para una factura **externa** vale el vencimiento que trae QuickBooks; sin él, se calcula con la fecha y su término.

## 6. El informe de Morosidad

Entre a **Análisis → Análisis de ventas → «Morosidad»** (entre «Ruta del vendedor» y «Gráficos»). Tiene tres secciones: **Informe**, **Pendientes** e **Importar reporte de QuickBooks**.

![El informe de Morosidad](frontend/img/l257-web-informe-es-claro.png)

### 6.1 Filtros y agrupación

- **Agrupar por**: **Cliente** (por omisión), **Ruta**, **Cadena** o **Representante**. Tocar una fila de un grupo abre sus clientes. Lo que no tiene ruta, cadena o representante sale como «Sin ruta», «Sin cadena» o «Sin representante».
- **Filtros**: **Ruta**, **Representante**, **Cadena**, **Cliente**, **Vencido mínimo** (un monto) y el interruptor **«Solo con vencido»**. La ruta de un cliente es la suya o, si no tiene, la de su representante.
- Los clientes que **no** tienen su nombre emparejado no aparecen aquí hasta enlazarlos (6.4).

### 6.2 Totales y antigüedad

- **Totales**: Saldo abierto, Por vencer, Vencido, Créditos a favor, Saldo neto y «Clientes con vencido» («2 de 3»).
- **Antigüedad del saldo**: al día (no vence aún), 1–30, 31–60, 61–90 y más de 90 días, **contados desde el vencimiento de cada factura y sin contar la gracia**.
- **La tabla de clientes** trae, por cliente: saldo abierto, vencido, los días de la factura más vieja, créditos, saldo neto y **«Orden nueva»**: **Sigue**, **Avisa** o **Bloquea**.
- **Ojo con la diferencia:** el **Vencido** del informe es lo vencido **sin gracia**. La columna **«Orden nueva»** y el bloqueo usan el vencido **que cuenta**: con la gracia de la compañía, restando los créditos y solo si llega al monto mínimo (8). Por eso un cliente puede salir con vencido y a la vez «Sigue».

### 6.3 Detalle de un cliente

Toque un cliente para ver sus facturas con saldo.

![Detalle de un cliente: saldos, antigüedad, bloqueo y facturas](frontend/img/l257-web-detalle.png)

- Por factura: **Número**, **Tipo** (Factura), **Fecha**, **Vence**, **Días vencida** (o «No vence aún»), **Saldo**, **Origen** (**Conciliada**, **Externa**, **Sin emparejar**) y **Términos**. Si el vencimiento de Teikem y el de QuickBooks no coinciden sale «vence distinto» con las dos fechas al pasar el cursor.
- **Créditos a favor**: pagos sin aplicar, notas de crédito y asientos.
- **Facturas de Teikem fuera del reporte**: las del cliente que están por confirmar, sin pasar a QuickBooks o pasadas después del corte.
- La nota al pie recuerda: «Saldos del reporte de QuickBooks con fecha de corte …. Lo cobrado después de esa fecha no aparece hasta el próximo reporte.»

### 6.4 Pendientes y enlazar nombres

![Pendientes: por confirmar, externas sin emparejar y sin pasar a QuickBooks](frontend/img/l257-web-pendientes.png)

- **Por confirmar**: facturas de Teikem que estaban en QuickBooks y no salieron en el último reporte (4.4).
- **Externas sin emparejar**: nombres de QuickBooks sin cliente. Su saldo **no cuenta** para la morosidad ni para el bloqueo. Con `sales.receivables.import`, el botón **«Enlazar a un cliente»** abre una ventana: busque el cliente de Teikem y pulse **«Enlazar»**: ««{nombre}» quedó enlazado a {cliente} ({n} partidas del reporte vigente).» El enlace **queda para los próximos reportes y para el historial de ventas** (es el mismo emparejador). Sin el permiso, la lista es solo de lectura.
- **Sin pasar a QuickBooks**: facturas abiertas de Teikem que no se esperaban en el reporte (nunca exportadas o pasadas después del corte). **No cuentan como mora de QuickBooks.** Esta lista no se divide en páginas de servidor: trae todas.

### 6.5 Excel e imprimir

- **«Exportar a Excel»** baja «Morosidad {fecha}» con hojas **Resumen**, **Grupos**, **Clientes**, **Facturas**, **Créditos** y **Pendientes**, con lo que está filtrado en pantalla.
- **«Imprimir»** abre la impresión con el título «Morosidad» y sin los botones. Cada tabla tiene además su propio botón **«Exportar»**.

## 7. La ficha del cliente

En la ficha del cliente hay un panel plegable **«Cuentas por cobrar»**. Cerrado, su título dice, por ejemplo, «Vencido 345.00 · saldo 500.00 · cobros al 12/08/2026» (o «Sin reporte de cobros de QuickBooks»).

![El panel «Cuentas por cobrar» de la ficha del cliente](frontend/img/l257-web-ficha.png)

Abierto trae: **Vencido**, **Por vencer**, **Créditos a favor**, **Saldo neto**, **La más vieja**, la barra de antigüedad, las **facturas con saldo**, los créditos y el enlace «Ver en Análisis de ventas › Morosidad» (solo con `sales.analysis.view`).

El recuadro **«Bloqueo por vencido»** dice qué regla aplica a este cliente («compañía: …; cliente: …»), qué pasaría hoy con una orden nueva («Sigue», «Avisa» o «Bloquea») y cuánto cuenta. Además, quien puede editar clientes (`clients.update`) escoge la **excepción del cliente**:

| Opción | Qué hace |
|---|---|
| **Usar el de la compañía** (por omisión) | Sigue el ajuste de la compañía (8). |
| **Avisar** | Al hacerle una orden se avisa del vencido, pero la orden sigue (aunque la compañía bloquee). |
| **Bloquear** | Con vencido, sus órdenes nuevas no se pueden solicitar sin autorización, **aunque la compañía esté en «Apagado»**. |
| **Nunca** | Nunca se le bloquea ni se le avisa por vencido. |

El cliente manda: la compañía en «Apagado» y el cliente en «Bloquear» bloquea a ese cliente; la compañía en «Bloquear» y el cliente en «Avisar» solo avisa. Al guardar: «Bloqueo por vencido del cliente guardado.»

## 8. Ajustes: «Clientes con facturas vencidas»

La regla de la compañía se escoge en **Sistema → Ajustes → Operación → Ventas → «Clientes con facturas vencidas»** (permiso `admin.tenant`; módulo Órdenes de venta).

![La sección «Clientes con facturas vencidas» de Ajustes](frontend/img/l257-web-ajustes.png)

| Ajuste | Valores | Por omisión | Qué hace |
|---|---|---|---|
| **Al hacer una orden nueva** | **Apagado: no se revisa** · **Solo avisar** · **Bloquear la orden** | Apagado | Apagado: no se revisa el vencido de nadie (salvo los clientes cuya ficha diga «Avisar» o «Bloquear»). Solo avisar: el vendedor ve «Vencido $X» y la orden sigue. Bloquear: la orden no se puede solicitar sin autorización. |
| **Días de gracia (términos con días de crédito)** | 0 a 365 | 5 | Días que se esperan después del vencimiento antes de contar la factura como vencida. Con Net 30 y 5 de gracia, cuenta desde el día 36. |
| **Días de gracia (pago inmediato: cheque, ACH, efectivo)** | 0 a 365 | 30 | Lo mismo, para los términos que vencen el día de la emisión; evita bloquear al cliente al día siguiente. |
| **Monto vencido mínimo** | 0 a 1,000,000, con hasta dos decimales | 25.00 | Un vencido menor (después de restar los créditos a favor) no cuenta: ignora centavos y diferencias pequeñas. |
| **Edad máxima del reporte de cobros (días)** | 1 a 365 | 7 | Si el último reporte confirmado es más viejo, **no se bloquea a nadie** (solo se avisa «datos de cobros desactualizados»). |

- **Recomendación para empezar:** deje **«Solo avisar»** unas semanas, mire el informe y revise las listas antes de pasar a **«Bloquear la orden»**.
- Cada cliente puede tener su excepción en su ficha (7).
- Al guardar: «Ajuste de clientes con facturas vencidas guardado.»

## 9. Qué pasa al solicitar una orden de venta

**El vencido que cuenta** de un cliente es la suma del saldo de sus facturas cuyo **vencimiento más la gracia** ya pasó, **menos los créditos a favor** (empezando por las más viejas y sin bajar de 0). Si queda por debajo del **monto mínimo**, no cuenta. Se calcula solo con la **foto del último reporte confirmado**.

### 9.1 Aviso (Solo avisar)

- Al escoger el cliente en la orden (web y app), el vendedor ve el chip **«Vencido $345.00 (la más vieja lleva 90 días)»** y, abajo, «Se avisa, pero la orden se puede solicitar.»
- Al solicitar, la orden **sigue** y la respuesta trae el aviso («Es solo un aviso: la orden sigue.»).
- Si el reporte está **desactualizado** (más viejo que la edad máxima), el aviso dice «Los datos de cobros son del {fecha} y están desactualizados: no se bloquea hasta importar un reporte nuevo.» y **nunca bloquea**, ni en modo «Bloquear».

![Aviso de cuentas por cobrar al escoger el cliente en la orden](frontend/img/l257-web-asistente-aviso.png)

### 9.2 Bloqueo y autorización inmediata

Con el modo (o la excepción del cliente) en **Bloquear** y un vencido que cuenta, al **solicitar** la orden el servidor la detiene con el error **422 `overdue_blocked`**: «El cliente tiene 345.00 vencido (la factura más vieja lleva 90 días).» El importe sale **sin símbolo de moneda**. La orden queda como **borrador**: no se reserva nada.

![La orden detenida por vencido, con «Autorizar y solicitar» para quien tiene el permiso](frontend/img/l257-web-asistente-bloqueo.png)

- **Quien tiene `orders.overdue_override`** ve el botón **«Autorizar y solicitar»**; la pantalla pregunta «¿Autorizar el vencido y solicitar la orden?» y, al aceptar, la orden **se solicita al instante**.
- La autorización queda en el **historial de la orden** («Vencido autorizado por {nombre} (vencido 345.00, la factura más vieja lleva 90 días)», con la nota que se escriba) y en la **bitácora de seguridad**, igual que la autorización del crédito.
- **Quien no tiene el permiso** no ve el botón: «La orden no se puede solicitar. Pida a una persona con el permiso «Autorizar órdenes de venta a clientes con facturas vencidas» que la solicite, o que el cliente se ponga al día.» Si lo intenta por el API con `overrideOverdue = true`, el servidor responde 403 «Falta el permiso 'orders.overdue_override'.»
- **Un cliente se pone al día** cuando se importa un reporte nuevo que ya no lo trae vencido (o con una excepción «Nunca» o «Avisar» en su ficha).
- El bloqueo se revisa **solo al solicitar una orden de venta nueva**. **No** detiene las modificaciones de una orden ya solicitada ni las órdenes internas de adición, y **no** toca las órdenes de transporte.

### 9.3 En la app móvil

En **Nuevo pedido**, la app consulta el estado del cliente al escogerlo y muestra el chip **«Vencido $2,410.50 · la más vieja 47 días»** con la explicación («Solo es un aviso: el pedido se puede enviar.», o «Al enviarlo, el pedido se detendrá…»). Si el servidor lo detiene, sale **«Cliente con facturas vencidas»** con el mensaje; con el permiso, **«Autorizar y solicitar»** (y «¿Autorizar el vencido?»); sin el permiso, «Para enviarlo hace falta la autorización de alguien con permiso para autorizar vencidos. El pedido queda guardado como borrador en «Mis pedidos».»

![En la app: el pedido detenido por vencido, con la opción de autorizar](frontend/img/l257-app-bloqueo-con-permiso-es-light.png)

## 10. Mensajes de error

Los mensajes salen en el idioma de la pantalla; aquí van en español (el texto exacto). El código HTTP no se ve en pantalla: se ve en las herramientas del navegador o lo da el API.

| Mensaje | HTTP | Cuándo y qué hacer |
|---|---|---|
| «Suba el reporte «Facturas abiertas» (Open Invoices) de QuickBooks en CSV.» | 400 | No eligió archivo (o está vacío). Elija el CSV. |
| «El reporte puede pesar hasta 10 MB.» | 400 | El archivo es demasiado grande. Súbalo completo pero sin columnas ni hojas de más. |
| «El archivo no es el reporte «Facturas abiertas» de QuickBooks: falta el encabezado Type, Date, Num, Name, Due Date y Open Balance.» | 400 | Subió otro reporte (ventas, compras, otro). Saque **Facturas abiertas** (3.1). |
| «El reporte no trae ninguna factura ni crédito abierto.» | 400 | El reporte salió vacío (por ejemplo con un filtro). Sáquelo con todas las fechas. |
| «El reporte trae más de 50,000 filas.» | 400 | Reporte demasiado grande; pídale ayuda al equipo técnico. |
| «Línea {n}: la fecha «{texto}» no es válida.» | 400 | Una fecha del archivo es imposible (no `MM/DD/AAAA`, o fuera del 2000 al 2099). Se rechaza todo el archivo: corríjala en el CSV y vuelva a subirlo. |
| «Línea {n}: el saldo «{texto}» no es un número.» | 400 | Un saldo trae letras u otro formato. Corríjalo en el CSV. |
| «La fecha de corte no puede ser futura.» | 400 | Escriba la fecha en que sacó el reporte (hoy o antes). |
| «La fecha de corte no puede ser anterior al año 2000.» | 400 | Corrija la fecha de corte. |
| «El reporte dejaría {n} facturas que estaban abiertas como cobradas o por confirmar (de {total} abiertas y conciliadas). Revise que el reporte esté completo y confirme el cambio grande.» | 409 (`large_change`) | El reporte parece incompleto. Revíselo (3.1, paso 2); si de verdad es completo, marque «Entiendo que muchas facturas dejarán de estar abiertas» y confirme. |
| «Indique el nombre de QuickBooks que se enlaza.» | 400 | Al enlazar, falta el nombre. |
| «Escoja el cliente de Teikem al que se enlaza el nombre.» | 400 | Al enlazar, falta escoger el cliente. |
| «Cliente '…' no encontrado.» | 404 | El cliente no existe o es de otra compañía. |
| «Agrupe por CLIENT, ROUTE, CHAIN o REP.» | 400 | (Solo por el API) agrupación inválida; la pantalla no lo permite. |
| «El vencido mínimo no puede ser negativo.» | 400 | Escriba un monto de 0 o más en «Vencido mínimo». |
| «El bloqueo por vencido de la compañía debe ser OFF, WARN o BLOCK.» | 400 | (Solo por el API) modo inválido. |
| «El bloqueo por vencido del cliente debe ser INHERIT, WARN, BLOCK o NEVER.» | 400 | (Solo por el API) excepción inválida. |
| «Los días de gracia van de 0 a 365.» | 400 | Corrija los días de gracia en Ajustes (la pantalla: «Escriba un número entero de días entre 0 y 365.»). |
| «El monto vencido mínimo va de 0 a 1,000,000 con dos decimales.» | 400 | Corrija el monto mínimo (la pantalla: «Escriba un monto entre 0 y 1,000,000 con hasta dos decimales.»). |
| «La edad máxima del reporte va de 1 a 365 días.» | 400 | Corrija la edad máxima (la pantalla: «Escriba un número entero de días entre 1 y 365.»). |
| «El cliente tiene {monto} vencido (la factura más vieja lleva {n} días).» | 422 (`overdue_blocked`) | El bloqueo detuvo la orden (9.2). Que el cliente se ponga al día, o la autoriza quien tiene `orders.overdue_override`. |
| «Falta el permiso 'orders.overdue_override'.» | 403 | Quiso autorizar el vencido sin tener el permiso. Pídale a quien lo tiene que solicite la orden. |
| «No tiene permiso para esta acción.» | 403 | Falta `sales.receivables.import` (importar o enlazar) o `sales.analysis.view` (informe). Pídaselo al administrador. |
| «El módulo 'SALES_ORDERS' no está habilitado para esta compañía.» | 403 (`module_disabled`) | La compañía no tiene el módulo de órdenes de venta encendido. |

**Avisos que no son errores** (salen en la simulación, no la detienen): «El TOTAL del reporte dice {x} y la suma de sus filas da {y}.», «Línea {n}: el total de «{cliente}» dice {x} y la suma de sus filas da {y}.» y «Línea {n}: transacción fuera de un cliente; se omite.» Y, en las pantallas: «Los datos de cobros están desactualizados: no se bloquea hasta importar un reporte nuevo.»

## 11. Casos frecuentes y para soporte

- **«Cobré la factura y sigue saliendo vencida.»** El informe es una foto del último reporte confirmado. Si se cobró después del corte, no aparece hasta el siguiente reporte. Si ya se importó y sigue vencida, revise en QuickBooks que el pago esté **aplicado a la factura** (un pago sin aplicar sale como crédito, no como factura pagada).
- **«Una factura de Teikem no aparece en el informe.»** Mire dónde está: ¿se pasó a QuickBooks? Si no, está en «Sin pasar a QuickBooks». Si se pasó antes del corte y no salió en el reporte, está en «Por confirmar». Si es de un cliente que no se emparejó, está en «Externas sin emparejar».
- **«Los clientes que pagan con cheque salen vencidos al día siguiente.»** Es lo esperado en el informe (vencen el día de emisión), pero **no los bloquea**: tienen 30 días de gracia por omisión (8).
- **«Subí el reporte equivocado.»** Si todavía está en la simulación, no pasa nada: no se guardó. Si ya lo confirmó, suba el reporte correcto y confírmelo: la foto vigente es la **última** confirmada, y la anterior se conserva (no se borra).
- **«El reporte sale desactualizado.»** Importe uno nuevo. Mientras tanto, nadie queda bloqueado.
- **«Un cliente salió con un nombre raro en “sin emparejar”.»** Enlácelo a mano (6.4); el enlace sirve para los próximos reportes.
- **Qué mirar si un vendedor dice que no puede solicitar:** (1) ficha del cliente › «Cuentas por cobrar › Bloqueo por vencido», que dice la regla y qué pasa hoy; (2) la fecha de «Cobros al …» (¿está desactualizado?); (3) las facturas del cliente y sus créditos; (4) la excepción del cliente en su ficha.
- **Historial de una factura:** cada cambio de estado de cobro (abierta, por confirmar, cobrada según QuickBooks) queda con su fecha, su lote y quién lo hizo en el historial de auditoría (`AR_ITEM`).

## 12. Lo que NO hace

- **No cobra ni registra pagos** y **no se conecta a QuickBooks**: solo lee el CSV que usted sube.
- **No marca una factura como cobrada sola** cuando no sale en el reporte: la deja «Por confirmar» hasta que una persona decida.
- **No manda correos** a los clientes: importar el reporte, el informe y el bloqueo no mandan ninguno. Los avisos al personal por pedir autorización (campana y correo) son del [capítulo 70](70-autorizacion-de-ventas-a-clientes-con-vencido.md).
- **No bloquea** las modificaciones de órdenes ni las adiciones ni el transporte, ni nada cuando el reporte está desactualizado.
- **No cuenta** como vencido lo que está en «Nombres sin emparejar» ni en «Sin pasar a QuickBooks».
- **No borra** reportes anteriores ni el historial.

## 13. Qué sigue: la autorización de ventas (Lote 258)

Cuando el bloqueo detiene una orden, el vendedor puede **pedir autorización** (la orden queda «Pendiente de autorización», sin reservar inventario), a quienes autorizan les llega un aviso y la **autorizan o rechazan** desde la cola «Pendientes de autorización»; si nadie decide, **caduca a las 48 horas**. También existen la **promesa de pago** (autorizar a un cliente a vender hasta una fecha y un monto) y el **tope de autorización** de cada persona. Todo está en el [capítulo 70 — Autorización de ventas a clientes con facturas vencidas](70-autorizacion-de-ventas-a-clientes-con-vencido.md).
