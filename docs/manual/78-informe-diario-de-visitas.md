# 78 — Informe diario de visitas (app del vendedor, servidor y revisión del supervisor en la web)

<!-- kemi:staff -->

Requerimientos 1, 12 y 14 del plan de ventas y rutas (2026-12-15). Es la **«PLANTILLA RESUMIDA – INFORME DIARIO DE VENTAS»** que los vendedores llenaban a mano en Excel (el informe de visitas y la plantilla son el mismo informe). El vendedor **toca, no escribe**: lo que el sistema ya sabe (visitas, horas, duración, pedidos, término de pago, pueblo, frecuencia de compra) se llena solo; por cada visita contesta unas preguntas de tocar y al final **somete** el día, que le avisa al supervisor. El supervisor lo revisa en **Análisis de ventas › Informes de visitas**.

La ruta del vendedor (jornadas, visitas, duración) está en el capítulo [68](68-ruta-del-vendedor.md) y las órdenes de venta en el [18](18-ordenes-de-venta.md). El formulario del teléfono está en la sección 7 (app móvil: Inicio › Informe de visitas o Ruta de visitas › Informe del día).

## 1. Qué es y para quién

- **El vendedor** (app móvil): por cada visita del día marca qué hizo, con quién habló, por qué no hubo orden, el inventario que tiene la farmacia y las marcas de la competencia; guarda solo (borrador) y al final del día **somete**.
- **El supervisor de ventas, la oficina y el administrador** (web): ven la lista de informes por fecha, vendedor y estado (con las visitas pendientes), abren el informe completo, lo bajan en PDF o Excel y, si hace falta, lo **reabren** con un motivo.
- **Soporte**: la sección 9 trae cada mensaje con su código HTTP y qué hacer.

## 2. Permisos y módulo

| Qué | Permiso | Módulo |
|---|---|---|
| Llenar, guardar, borrar registros y someter el informe propio (app) | `sales.fieldtrack` | `SALES_ORDERS` |
| Ver la lista, el detalle y el PDF de los informes; reabrir | `sales.visitreport.review` («Revisar informes de visitas») | `SALES_ORDERS` |
| Configurar las categorías del inventario y las marcas de la competencia | `sales.analysis.manage` | `SALES_ORDERS` |

- `sales.visitreport.review` es **nuevo**: lo traen las plantillas **Supervisor de ventas**, **Oficina de ventas** y **Administrador**, y se dio a los roles ya clonados con esos nombres o con `sales.analysis.manage`. El rol **Ventas** (el vendedor) no lo trae. Son 176 permisos en total.
- La pestaña vive en **Análisis de ventas**, que pide `sales.analysis.view` o `sales.analysis.manage` para entrar; sin `sales.visitreport.review` la pestaña no sale.
- Cada vendedor solo ve y toca **lo suyo**: una visita de otro vendedor o de otra compañía da **404**.

## 3. Lo que se llena solo

| Dato | De dónde sale |
|---|---|
| Fecha, vendedor y ruta | El día de la compañía, la sesión y la ruta del representante del vendedor |
| Visitas, hora de llegada y de salida, duración | La ruta de visitas (con o sin GPS); la duración es **Medida**, **Estimada** o **Ajustada a mano** (capítulo 68) |
| Pueblo | La ciudad de la dirección del cliente (física, postal o la primera activa) |
| Órdenes del día | Las órdenes de venta que el vendedor solicitó ese día y las ligadas a sus visitas (sin borradores ni canceladas), con productos, cantidades, forma y término de pago y medio |
| Frecuencia de compra | La del cliente en 3, 6 o 12 meses (capítulo 68) |
| Valores iniciales | Lo que se dijo en **la última visita** a ese cliente (con quién habló, inventario y competencia), y «Tomé orden» si la visita tiene un pedido ligado |

## 4. Las preguntas de cada visita

| Pregunta | Cómo se contesta | Códigos |
|---|---|---|
| ¿Qué se hizo? | Varias | `ORDER` Tomé orden, `OFFER` Presenté la oferta, `FOLLOWUP` Seguimiento, `COLLECTION` Recogí cheque/cobro, `INFO_SENT` Envié información, `PHONE_CLOSE` Cierre telefónico, `PROPOSAL_SENT` Propuesta enviada |
| ¿Con quién hablé? | Una, más el nombre (opcional, con los contactos del cliente para escoger) | `BUYER` Compradora, `PHARMACY_COUNTER` Recetario, `FLOOR` Piso, `OWNER` Dueño, `MANAGER` Encargado, `NOBODY` Nadie disponible |
| Si no hubo orden, ¿por qué? | Una (solo sin orden) | `HAS_STOCK` Tiene inventario, `NO_SPACE` No hay espacio, `OTHER_SUPPLIER` Compra a otro suplidor, `INVENTORY_CLOSE` Cierre de inventario, `NO_AUTHORIZED` Sin persona autorizada, `EVALUATING` Evalúa la oferta, `COME_BACK` Volver otro día |
| Fecha de seguimiento | Calendario (del día de la visita a un año después) | — |
| Inventario de la farmacia | Una fila por categoría con su cantidad (0 a 99999) | Monitores `M`, Tirillas `T`, Lancetas `L`, Lanzadores `LD` y las que configure la compañía |
| Competencia | Marcas para tocar en dos grupos, recetario y piso, más «Otra» escrita | QC, Leader, Cardinal Health, Good Neighbor, Lucky, McPrice, Qyusi, U y las que configure la compañía |
| Cobro recogido | Solo el monto, si marcó «Recogí cheque/cobro» | — |
| Nota breve | Opcional, hasta 1000 caracteres | — |

- Cada visita se **guarda sola como borrador**: se puede guardar a medias.
- Una visita está **pendiente de completar** mientras no tenga formulario o le falte qué se hizo, con quién habló o, sin orden, por qué. Si la visita tiene un pedido ligado, «Tomé orden» se marca solo y no pide la razón.
- **Crear** un registro de visita manual es «Registrar visita» (sin GPS, capítulo 68); **corregir** sus horas, «Corregir horas»; **borrar** un registro deja la visita y su formulario inactivos (nunca se borran de la base). Una visita con un pedido ligado no se borra.

## 5. Someter el día y reabrir

- El vendedor **somete** el día cuando no quedan visitas pendientes (también un día con solo pedidos por teléfono). Puede escribir la ruta o pueblos recorridos y las **acciones para mañana**.
- Al someter, el informe pasa de **Borrador** a **Sometido** y le llega un aviso en la campana a quienes tienen `sales.visitreport.review` (menos el propio vendedor): «Ana Pérez sometió su informe de visitas del 12/15/2026…». La regla «Ventas: informe de visitas sometido» se crea sola solo con la campana; el administrador le puede agregar el correo en Sistema → Reglas de aviso.
- Sometido es **solo lectura** para el vendedor: no puede cambiar formularios, borrar registros ni corregir las horas de ese día (409). Las visitas nuevas de ese día se siguen registrando y salen como pendientes en el informe.
- El supervisor lo **reabre** con un motivo: vuelve a Borrador (el motivo queda en el historial y en el informe) y al vendedor le llega el aviso «Tu informe de visitas del … se reabrió».

| De | A | Quién | Efecto |
|---|---|---|---|
| (nuevo) | Borrador | El vendedor, al guardar la primera visita o la ruta | Se crea el informe del día |
| Borrador | Sometido | El vendedor (`sales.fieldtrack`) | Aviso a quienes revisan; solo lectura para el vendedor |
| Sometido | Borrador | Supervisor (`sales.visitreport.review`), con motivo | Aviso al vendedor; puede corregir y volver a someter |

## 6. En la web: «Informes de visitas»

![La lista de informes de visitas con el estado, las visitas y las pendientes](frontend/img/vrd-lista-es-claro.png)

- **Filtros**: período (los últimos 7 días por omisión; hasta 93), vendedor y estado (Borrador / Sometido); el **buscador** filtra por vendedor, ruta o fecha.
- **Tarjetas**: informes, sometidos, en borrador, visitas y visitas pendientes.
- **Tabla** (ordenable; exporta CSV, PDF y Excel con el menú de la tabla): fecha, vendedor, ruta, estado (con «Reabierto» si se reabrió alguna vez), sometido el, visitas, completas, pendientes, pedidos, total y seguimientos. Un día con visitas que nadie ha llenado sale en Borrador.
- Al abrir un informe sale el **detalle** con las tres secciones de la plantilla:

![El informe de un día: resumen, órdenes del día, visitas y seguimiento y el texto narrativo](frontend/img/vrd-detalle-es-claro.png)

| Sección | Qué trae |
|---|---|
| 1. Resumen del día | Visitas (con y sin orden), órdenes (y las sin visita), ventas, cobros (cantidad y monto), cierres telefónicos, propuestas enviadas, tiempo en clientes y promedio por visita, seguimientos; ventas por término de pago, **barreras** (cuántas veces cada razón de no orden) y **oportunidades de seguimiento** (cliente y fecha) |
| 2. Órdenes del día | Cliente (con «Llamada telefónica» u otro medio si no va ligado a una visita), pueblo, producto / oferta, cantidad, pago, número y total |
| 3. Visitas y seguimiento | #, cliente y pueblo, horario con la duración y su origen, frecuencia de compra (ventana 3/6/12 meses), inventario («M4, T25»), orden o razón, encargado, nota breve (con las gestiones, la competencia y el seguimiento) y si el formulario está completo |
| Resumen narrativo | El texto del día armado con una plantilla (sin inteligencia artificial), en el idioma de la pantalla, como los informes que se mandaban por correo |

- Botones: **Descargar PDF** (el informe en carta apaisada), **Exportar a Excel** (hojas Resumen, Órdenes del día y Visitas y seguimiento, con el texto narrativo), **Reabrir** (solo si está sometido) y **Cerrar**.

## 7. En el teléfono: «Informe del día»

Se entra por **Inicio › Informe de visitas** o por **Ruta de visitas › Informe del día** (permiso `sales.fieldtrack`, módulo Órdenes de venta). Todo se toca; lo que el sistema ya sabe llega lleno.

![El informe del día en el teléfono: el día con su calendario, los conteos y las visitas con «Completa» o «Pendiente»](frontend/img/vrd-movil-dia-es-claro.png)

- **Día del informe**: hoy por omisión; el ícono de calendario (o tocar el campo) escoge otro día, hasta 93 días atrás. Debajo, el estado (**Borrador** / **Sometido**) y la ruta.
- **Conteos**: visitas, pendientes, pedidos y ventas; debajo completas, cobros, cierres telefónicos, propuestas, seguimientos y pueblos.
- **Visitas del día**: cada fila con número, cliente, pueblo, llegada–salida y duración, el pedido ligado y el distintivo **Completa** o **Pendiente** con lo que le falta («Falta: con quién hablé»). Tocarla abre su formulario. Un día sin visitas dice «No hay visitas este día».
- **Agregar visita** (solo hoy): el mismo «Registrar visita (sin GPS)» de Ruta de visitas (capítulo 68): se busca cualquier cliente de la compañía por número, nombre o teléfono, se dice cuándo llegó y si ya salió, y se abre su formulario.
- **Pedidos del día**: número, cliente, término de pago y total («Sin visita» si se tomó por teléfono u otro medio).
- **Cierre del día**: la ruta o los pueblos recorridos y las acciones para mañana (opcionales; se guardan al salir del campo y van con el informe al someter).
- **Ver PDF** / **Compartir PDF**: el mismo PDF del informe que ve el supervisor, en el idioma de la app (necesita señal).
- **Someter informe del día**: si quedan visitas pendientes, la hoja «Quedan visitas por completar» dice cuáles y qué les falta, y **Ir a la primera** abre esa visita; si no, pide confirmación y lo somete. Si el servidor encuentra una pendiente nueva (por ejemplo, una visita que entró por la sugerencia del GPS), su mensaje sale en la misma hoja.

![Someter con visitas pendientes: la hoja dice cuáles y deja ir a la primera](frontend/img/vrd-movil-pendientes-es-claro.png)

### El formulario de una visita

![El formulario: cliente, horas, duración, frecuencia de compra y las preguntas de tocar](frontend/img/vrd-movil-visita-es-claro.png)

| Parte | Cómo se usa |
|---|---|
| Encabezado | Cliente, número, pueblo, fecha, llegada, salida y duración con su origen; **Corregir horas** abre la hoja de Ruta de visitas (fecha con calendario y horas con reloj; la duración queda «Ajustada a mano») |
| Frecuencia de compra | Chips **3 / 6 / 12 meses**: «Compra cada N días · última hace N días», «Sin datos suficientes» o «No ha comprado todavía»; debajo el pedido ligado (número y total) |
| ¿Qué se hizo? | Chips, varias (la escogida lleva palomita) |
| ¿Con quién hablé? | Chips, una; el nombre es opcional y los contactos del cliente salen como chips para escogerlo |
| Si no hubo orden, ¿por qué? | Chips, una; solo si la visita no tiene pedido y no se marcó «Tomé orden» |
| Fecha de seguimiento | Solo con «Seguimiento»: calendario como ícono (tocar el campo vacío lo abre), desde el día de la visita |
| Inventario | Una fila por categoría con **−** / **+** y la cantidad (también se teclea); vacía = no se contestó |
| Competencia | Dos grupos, **En recetario** y **En piso**, con las marcas del catálogo; **+ Otra** abre un campo corto y la marca escrita queda como chip con ✕ para quitarla |
| Monto cobrado | Solo con «Recogí cheque/cobro»; opcional |
| Nota breve | Opcional, hasta 1000 caracteres |
| Borrar visita | Pide confirmación; una visita con pedido no se borra (sale el mensaje del servidor) |

- La primera vez (sin formulario guardado) llegan **igual que la última vez** con quién habló, el inventario y la competencia de la visita anterior a ese cliente, y «Tomé orden» si tiene pedido: solo se cambia lo distinto.
- **Se guarda solo** como borrador 0.8 segundos después del último toque y al salir de la pantalla; se puede dejar a medias. Arriba, el indicador dice **Se guarda solo al tocar**, **Guardando…**, **Guardado**, **Sin conexión: se guardará al volver la señal** o **No se guardó: revisa el aviso en rojo**.
- Un error del servidor (400) sale **bajo su pregunta** con el mensaje exacto de la sección 9.
- Al final, **Visita completa** o **Falta: …** con lo que le falta.

![Las preguntas contestadas a toques](frontend/img/vrd-movil-contestada-1-es-claro.png)

![El inventario con − / + y la competencia en recetario y en piso](frontend/img/vrd-movil-contestada-2-es-claro.png)

![Un 400 del servidor bajo la fecha de seguimiento](frontend/img/vrd-movil-error-campo-es-claro.png)

### Sometido y sin conexión

- Un día **Sometido** es de solo lectura: arriba el aviso «Informe sometido» con la hora y sin «Someter»; en cada visita el candado «Informe sometido: solo lectura» y los chips apagados. Las visitas nuevas de ese día se siguen registrando y salen como pendientes.
- **Sin conexión** no hay cola para el informe: lo marcado se queda en la pantalla y se guarda solo al volver la señal (si el envío falló, se reintenta cada 10 segundos). Si el vendedor intenta salir antes, la app avisa «Lo último que marcaste en esta visita todavía no se guardó. Si sales ahora, se pierde.» con **Quedarme** / **Salir sin guardar**. Abrir el informe, agregar visitas, someter y el PDF necesitan señal.

![El informe sometido: solo lectura, con el PDF](frontend/img/vrd-movil-sometido-es-claro.png)

![Sin conexión: el indicador lo dice y lo marcado se guarda al volver la señal](frontend/img/vrd-movil-sin-conexion-es-claro.png)

## 8. El API

| Acción | Ruta | Permiso |
|---|---|---|
| Catálogo de lo que se toca | `GET /api/v1/sales-field/visit-report/catalog` | `sales.fieldtrack` |
| Informe del día propio | `GET /api/v1/sales-field/visit-report?date=&months=` | `sales.fieldtrack` |
| Guardar ruta y acciones para mañana | `PUT /api/v1/sales-field/visit-report/day` | `sales.fieldtrack` |
| Someter | `POST /api/v1/sales-field/visit-report/submit` | `sales.fieldtrack` |
| PDF propio | `GET /api/v1/sales-field/visit-report/pdf?date=` | `sales.fieldtrack` |
| Formulario de una visita (con valores iniciales) | `GET /api/v1/sales-field/visit-report/visits/{visitId}` | `sales.fieldtrack` |
| Guardar el formulario (reemplaza todo) | `PUT /api/v1/sales-field/visit-report/visits/{visitId}` | `sales.fieldtrack` |
| Borrar el registro de una visita | `DELETE /api/v1/sales-field/visit-report/visits/{visitId}` | `sales.fieldtrack` |
| Última visita a un cliente | `GET /api/v1/sales-field/visit-report/clients/{clientId}/last` | `sales.fieldtrack` |
| Lista del supervisor | `GET /api/v1/sales-analysis/visit-reports?from=&to=&userId=&status=` | `sales.visitreport.review` |
| Informe de un vendedor y día | `GET /api/v1/sales-analysis/visit-reports/day?userId=&date=&months=` | `sales.visitreport.review` |
| PDF del supervisor | `GET /api/v1/sales-analysis/visit-reports/pdf?userId=&date=` | `sales.visitreport.review` |
| Reabrir | `POST /api/v1/sales-analysis/visit-reports/reopen` | `sales.visitreport.review` |
| Catálogos con los inactivos | `GET /api/v1/sales-analysis/visit-report-catalog` | `sales.visitreport.review` o `sales.analysis.manage` |
| Crear o cambiar categorías del inventario | `POST`/`PATCH /api/v1/sales-analysis/visit-report-catalog/inventory-categories` | `sales.analysis.manage` |
| Crear o cambiar marcas de la competencia | `POST`/`PATCH /api/v1/sales-analysis/visit-report-catalog/competitor-brands` | `sales.analysis.manage` |

## 9. Mensajes y qué hacer

| Mensaje | HTTP | Qué hacer |
|---|---|---|
| «Quedan visitas por completar (n): clientes.» | 400 | Completar esas visitas (qué se hizo, con quién habló y, sin orden, por qué) y volver a someter |
| «Este día no tiene visitas ni pedidos: no hay nada que someter.» | 400 | No hace falta someter ese día |
| «No se puede someter un día que todavía no llega.» | 400 | Revisar la fecha |
| «El informe de este día ya está sometido.» | 409 | Ya está enviado; si hay que cambiarlo, pedir que lo reabran |
| «El informe de este día ya se sometió: pide al supervisor que lo reabra para cambiarlo.» | 409 | Pedirle al supervisor que lo reabra |
| «La razón de no orden solo va cuando no hubo orden.» | 400 | Quitar la razón (la visita tiene orden) |
| «El monto cobrado solo va si marcaste «Recogí cheque/cobro».» | 400 | Marcar «Recogí cheque/cobro» o quitar el monto |
| «El monto cobrado debe ser mayor o igual a 0 y menor de 1,000,000.» | 400 | Corregir el monto |
| «La fecha de seguimiento no puede ser anterior al día de la visita.» | 400 | Escoger una fecha desde el día de la visita |
| «La fecha de seguimiento puede ser a lo sumo un año después de la visita.» | 400 | Escoger una fecha más cercana |
| «La cantidad del inventario debe ser un número entero entre 0 y 99999.» | 400 | Corregir la cantidad |
| «Cada categoría del inventario va una sola vez.» | 400 | Juntar las cantidades en una sola fila |
| «La categoría del inventario no existe o está inactiva.» | 400 | Actualizar el catálogo en la app |
| «La marca de la competencia no existe o está inactiva.» | 400 | Actualizar el catálogo o escribirla en «Otra» |
| «Indica la marca de la competencia: de la lista o escrita en «Otra».» | 400 | Escoger una marca o escribirla |
| «La visita tiene pedidos ligados: no se puede eliminar.» | 409 | No se borra: la visita tiene una venta |
| «Escribe el motivo para reabrir el informe.» | 400 | Escribir el motivo |
| «Solo se reabre un informe sometido.» | 409 | El informe ya está en borrador |
| «El período no es válido: «Desde» debe ser anterior o igual a «Hasta» y abarcar a lo sumo 93 días.» | 400 | Acortar el período |
| «Informe de visitas no encontrado.» | 404 | Ese vendedor no tiene informe guardado ese día |

## 10. Casos frecuentes

- **El vendedor no puede someter**: tiene visitas pendientes; el mensaje dice cuáles. Una visita registrada por error se borra (si no tiene pedido).
- **La visita tiene pedido pero sale la razón**: el pedido se tomó después de llenar el formulario; la razón no cuenta como barrera cuando hay orden.
- **Quiero agregar «Guantes» al inventario**: Configuración por el API de catálogos (sección 8) con `sales.analysis.manage`; la app la muestra al volver a abrir el catálogo.
- **El vendedor sale de una visita sin señal**: la app avisa que lo último marcado no se guardó; si se queda en la pantalla, se guarda solo al volver la señal.
- **«Agregar visita» no sale**: solo se agrega en el día de hoy; para otro día se registra hoy y se corrige la fecha con «Corregir horas».
- **El supervisor no ve la pestaña**: le falta «Revisar informes de visitas» (`sales.visitreport.review`).
- **No llegó el aviso por correo**: la regla nace solo con la campana; agregue el correo en Sistema → Reglas de aviso.

## 11. Notas técnicas

- Tablas nuevas (sección «2026-12-15 — Informe diario de visitas» de `logistica-db-update.sql`): `SalesDailyVisitReport` (uno por vendedor, día y compañía; estatus `SalesDailyVisitReportStatus` DRAFT/SUBMITTED con StatusService e historial), `SalesVisitReport` (1:1 con la visita activa) y sus listas `SalesVisitReportAction`, `SalesVisitReportInventory` y `SalesVisitReportCompetitor`, y los catálogos `VisitInventoryCategory` y `CompetitorBrand` por compañía. EntityType `SALES_VISIT_REPORT` (bitácora).
- Los PDF se dibujan con SkiaSharp y la fuente incrustada del PDF de la orden de venta.
- Pruebas: `SalesVisitReportRulesTests`, `SalesVisitReportSqlTests` (SQL Server real), `SalesVisitReportControllerSecurityTests`, `VisitReportsTab.test.tsx`, `visitReportsRules.test.ts` y el recorrido `e2e/ventas-informe-visitas.spec.ts`. App móvil: reglas puras en `app-movil/src/fieldroute/visitReportTypes.ts` (`npm run test:visitreport`) y la verificación visual `app-movil/scripts/visual-visit-report.cjs` (API simulado, es/en, claro/oscuro, 360 px).
