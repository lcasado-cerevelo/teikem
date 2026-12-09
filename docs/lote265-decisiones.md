# Lote 265 — Despacho por orden en la pistola (servidor de sincronización y app de almacén): qué se construyó y decisiones a revisar

Fecha: 2026-12-09. Diseño aprobado: `docs/lote263-264-265-diseno.md` (secciones Lote 265, «Corrección de Luis sobre la pistola», «Cómo se trabaja una orden en la pistola» y «Buscar la orden en la pistola»). Servidor de los Lotes 263 y 264 ya hecho (`docs/lote263-decisiones.md`, `docs/lote264-decisiones.md`). Este lote cubre lo **mínimo del servidor** (latido y sincronización) y la **pistola** (`app-almacen/`).

## Mapa de lo construido

| Capa | Qué | Dónde |
|---|---|---|
| Base de datos | **Sin SQL nuevo**: todo sale de las columnas de los Lotes 263 (`Tenant.SalesDispatchMode`, `SalesOrder.DispatchZoneId`/`DispatchDate`, `ZoneGroup`) y 264 (`SalesDispatchDocument`). Estructura y seed sin tocar | — |
| Dominio | `SalesDispatchBoardRules.Ranks` (lugar de cada orden en el tablero, desde 1, con la misma `Compare` de la web; ids repetidos una vez) | `src/Teikem.Domain/Sales/SalesDispatchRules.cs` |
| Aparato | `DeviceEnrolledDto` y `DeviceHeartbeatDto` + `SalesDispatchMode` (al final, opcional); `DeviceService.CompanyModesAsync` lee en una sola consulta la exigencia de recibo y el modo (patrón de `ReceiptRequirementAsync`, que reemplaza); valor no reconocido → `BATCH` | `Contracts/DeviceContracts.cs`, `Services/DeviceService.cs` |
| Sincronización | `SyncSalesOrderDto` + `DispatchZoneCode`, `ZoneGroupCode`, `DispatchDate`, `BoardRank`, `DispatchDocumentNumber` (al final, opcionales; `IsUrgent` y `AwaitingClientApproval` ya existían desde el Lote 222 y la app ahora los guarda). `BoardRank` se cuenta entre **todas** las órdenes abiertas con algo reservado del almacén pedido (una consulta liviana aparte), no solo las de la página; `null` si la orden no está abierta | `Services/SyncService.cs` |
| Contrato | `web-app/openapi.json` regenerado del swagger de un API propio (`:5275`, base temporal borrada): **30 líneas agregadas, 0 quitadas** | `web-app/openapi.json` |
| App: base local | Migración **v24**: `sales_order` + `dispatch_date`, `zone_code`, `zone_group_code`, `board_rank`, `is_urgent`, `awaiting_client_approval`, `dispatch_doc_number`. Sin borrar marcas de agua (las órdenes se reemplazan completas en cada bajada) | `app-almacen/src/kernel/db/schema.ts` |
| App: sincronización | `applySalesOrders` guarda los campos nuevos; `DeviceIdentity.salesDispatchMode` llega en el registro y en cada latido (sin valor en el latido se queda el guardado) | `kernel/sync/download.ts`, `kernel/auth/{session,deviceAuth}.ts` |
| App: lógica pura | `orderBoard.ts` (modo, `orderModeActive`, fecha local, «Hoy»/«Más tarde», búsqueda sin tildes, código escaneado: número exacto, DSP o final único); `orderItems.ts` (avance por ítem, ítem del producto escaneado con error `notInOrder`/`complete`, cantidad contra lo pendiente, confirmaciones sumadas por ítem y posición, deshacer, plan de «Todo despachado» sin serie ni kits que no cierran) | `app-almacen/src/features/salesDispatch/` |
| App: datos locales | `listBoardOrders` (orden `board_rank`, sin lugar al final con la misma regla), `serialProductIds`, `findSalesOrderByNumber` también por el DSP | `features/salesDispatch/localSales.ts` |
| App: pantallas | `OrderBoard` (listado «Hoy»/«Más tarde» con buscador) usado por `/exit-dispatch` y `/sales-dispatch` en modo ORDER; `/sales-dispatch` con la vista «ítems de la orden» (escanear, tocar, «Todo despachado», confirmar con cantidad sugerida, «Lo saqué de otra posición», deshacer), Terminar con «Enviar el despacho» o «Dejar para después», sin «Retiro» ni «Entrega»; `useOrderMode`. `ScanField` + `onChangeValue` opcional (filtrar mientras se escribe) | `app/exit-dispatch.tsx`, `app/sales-dispatch.tsx`, `features/salesDispatch/{OrderBoard.tsx,useOrderMode.ts}`, `kernel/ui/ScanField.tsx` |
| Textos | Secciones `orderBoard` y `orderItems` en es/en (paridad y escáner de literales en verde) | `app-almacen/src/kernel/i18n/{es,en}.json` |
| Recorrido visual | `scripts/visual-check.cjs`: órdenes de venta en el API simulado y, con `VISUAL_SALES_MODE=ORDER`, el recorrido por orden a 360 px (capturas 18 a 25b) con 15 comprobaciones; el POST del despacho quita la orden del simulado | `app-almacen/scripts/visual-check.cjs` |
| Documentación | Capítulo **74** (es y en) con 9 capturas por idioma, FAQ «Lote 265» (es y en), README (es y en), índices de Kemi regenerados, este documento | `docs/manual/`, `docs/manual/{,en/}frontend/img/l265-app-*.png`, `web-app/src/features/notifications/helpIndex*.json` |

## Cómo funciona (resumen)

- **Cuándo trabaja por orden**: `salesDispatchMode = ORDER` (registro o último latido) **y** la exigencia de despacho distinta de `EXIT_NOTICE`. Sin latido todavía → por lotes.
- **Listado**: solo órdenes de venta con algo reservado del almacén del aparato (alcance de siempre: lo mío, lo sin asignar y, con `warehouse.app.viewall`, lo de otros), en el orden `board_rank`; «Hoy» si `dispatch_date` ≤ fecha local del aparato o nula; si no, «Más tarde». Las que esperan aprobación del cliente se cuentan, no se listan. Sin avisos de salida ni «Seleccionar varios»; «Despachar sin documento» sigue con `FREE`.
- **Búsqueda**: escribir (con el teclado en pantalla) filtra por número, DSP, cliente o consignatario sin tildes; aceptar o escanear abre la orden si es número exacto, DSP o final único; si no, mensaje.
- **Ítems**: cada tarea del despacho guiado (línea × posición × lote; en un kit, cada pieza) es un ítem con su avance. Escanear → primer ítem pendiente del producto con la cantidad pendiente sugerida (se confirma o se cambia, nunca más de lo pendiente); tocar → lo mismo; «Todo despachado» → confirmación y luego todo lo pendiente con la posición y el lote reservados, menos serie y kits que no cierran. Las confirmaciones son las mismas `SalesPick` de siempre, así que `queueSalesDispatch` y el cuerpo del POST no cambian (dos confirmaciones del mismo ítem y posición se suman en una sola línea).
- **Envío**: todo confirmado → «Enviar el despacho»; con faltantes → «Dejar para después» (lo que falta queda reservado). Ambos son el despacho sin entrega por la cola local; el servidor valida al sincronizar.

## Cómo se probó

- **xunit puro** (`Lote265DispatchRulesTests`, 3): orden del tablero con 6 llaves (urgente, sin día, empate por número), ids repetidos y lista vacía, y que los campos nuevos van al final y son opcionales en los tres contratos.
- **xunit en memoria** (`DeviceServiceTests.Enroll_carries_the_company_sales_dispatch_mode`): BATCH por omisión, ORDER, valor desconocido → BATCH, y la exigencia de recibo sigue llegando.
- **SQL Server real** (`Lote265DeviceSyncSqlTests`, 2, con los tres scripts de producción y el DI real): el latido y el registro traen el modo (BATCH → ORDER → BATCH, `ExecuteUpdate` real); la sincronización trae zona PONCE/ISLA, día de despacho (mañana para Isla con corte 00:00, hoy para la recogida), `BoardRank` 1-2-3 igual al orden del tablero `BoardAsync` (hoy y después), el mismo lugar pidiendo de a una por página, el DSP impreso, la despachada sale inactiva y sin lugar y las demás se recorren, y otra compañía con su propio lugar 1.
- **Suite completa** `dotnet test Teikem.sln -m:1` con `TEIKEM_TEST_SQLSERVER`: **8010 pasaron, 0 fallaron, 0 omitidas** (9 min 13 s). `FrozenSqlTests` y `MessageCoverageTests` dentro (sin SQL ni mensajes del servidor nuevos).
- **jest** (app): migración v24 desde una base en v23 con una orden; latido con el modo; mapeo de la sincronización, orden del tablero y DSP en `localSales`; puras de `orderBoard` (modo, Hoy/Más tarde, búsqueda, escaneo) y `orderItems` (avance, escaneo con cantidad sugerida, errores, suma por posición, «Todo despachado» con serie y kits); pantallas (`salesDispatchOrderModeScreen.test.tsx`, 6): listado solo de órdenes con secciones y orden, sin avisos ni «Seleccionar varios»; búsqueda que filtra, orden inexistente, orden en espera de aprobación y DSP que abre la orden; ítems con cantidad sugerida, más de lo pendiente, segunda confirmación con lo que falta, producto ajeno, tocar el ítem, completo, Terminar sin Retiro/Entrega/Enviar con faltantes y a la cola sin señal con el cuerpo exacto; «Todo despachado» con volver, confirmar, envío con el cuerpo exacto y la orden fuera de la lista; modo BATCH igual que antes en las dos pantallas.
- **`npm run check` de app-almacen** (tipos generados, tsc, oxlint sin errores, jest): ver «Resultados».
- **Recorrido visual** (`VISUAL_WEB=1 npm run export:visual` y `node scripts/visual-check.cjs`, Playwright con el API simulado, sin servidor): `VISUAL_SALES_MODE=ORDER` en **es** y **en**, y el modo BATCH de siempre: **todas las comprobaciones bien, sin errores de página**. Capturas **miradas** a 360 px: listado (urgente con borde ámbar y DSP, «Más tarde» con la fecha), búsqueda filtrada, ítems, confirmar con cantidad sugerida, avance a medias en ámbar y error del producto ajeno, confirmación de «Todo despachado», todo completo en verde, Terminar solo con «Enviar el despacho» y vuelta al listado sin la orden; sin desplazamiento horizontal en listado, ítems y confirmar. En BATCH la captura de Despacho es la misma de antes.
- `cd web-app && npm run check:parity` (OK, 175 archivos) y `npm run help:index` (índices del personal es/en regenerados; portal sin cambios: el capítulo es `kemi:staff`).

## Lo que NO se probó

- Un **lector Zebra real** (DataWedge por intent o por teclas) ni el aparato Android: el escaneo se probó escribiendo y aceptando (jest y Playwright). La ráfaga del lector que escribe como teclas pasa por el mismo `submit` de `ScanField` (sin cambios), pero filtrar mientras «escribe» un lector de ese tipo solo parpadea un instante antes de aceptarse.
- Un despacho real contra el servidor desde la pistola (el recorrido usa el API simulado; las pruebas SQL cubren lo que la pistola recibe, y el POST del despacho es el de siempre).
- La impresión del documento DSP con código de barras (es de la web del Lote 264): se probó que el número DSP abre la orden si llegó en la sincronización.

## Decisiones a revisar (Luis)

1. **`DispatchDocumentNumber` agregado a la sincronización** (no estaba en la lista del pedido): sin él la pistola no puede encontrar la orden escaneando el DSP del papel. Va al final y opcional; la base local lo guarda en `dispatch_doc_number`.
2. **Con la exigencia `EXIT_NOTICE` la pistola no trabaja por orden** aunque el modo sea `ORDER` (con esa exigencia las órdenes de venta no se ofrecen en el aparato). Con `FREE` sigue «Despachar sin documento» en el listado por orden.
3. **Las órdenes que esperan la aprobación del cliente no se listan** (el servidor no deja despacharlas, 422); se cuentan al final y, si se escanean, sale su mensaje. En la web el tablero sí las muestra con su distintivo.
4. **El listado por orden muestra todo lo que el aparato puede ver** (lo mío, lo sin asignar y, con `warehouse.app.viewall`, lo de otros) en el orden del tablero, sin los botones «Ver lo que nadie tiene asignado» / «Ver lo de otros» ni «Reasignar» del modo por lotes. Si Luis quiere que solo salga lo asignado a la persona, se agrega.
5. **«Hoy» / «Más tarde» se calcula con la fecha local del aparato** (como pidió el diseño), no con la de la compañía; el aparato y la compañía están en la misma zona horaria en la operación actual.
6. **Un ítem = una parte reservada** (línea × posición × lote; en un kit, cada pieza). Una línea reservada en dos posiciones sale como dos ítems, cada uno con su posición y lote.
7. **Confirmar menos de lo pendiente deja el resto pendiente** y se puede volver a confirmar (se suma); escanear de nuevo sugiere solo lo que falta. Nunca más de lo pendiente (el servidor valida igual).
8. **«Todo despachado» excluye** los productos por serie (según el catálogo local) y las líneas de kit cuyo total reservado de cada pieza no da el mismo número de kits completos sin piezas sueltas (o con alguna pieza por serie). La confirmación los nombra.
9. **Sin «Retiro» ni «Entrega» en modo por orden**: «Enviar el despacho» y «Dejar para después» mandan el mismo despacho sin entrega (D-9). La diferencia es solo el texto y la ayuda.
10. **`ScanField` ganó `onChangeValue`** (opcional; ninguna otra pantalla cambia). Para filtrar escribiendo hay que abrir el teclado en pantalla (⌨): sin él, una entrada rápida se toma como lectura del lector y se acepta sola.
11. **Paleta de la app**: la app de almacén usa hoy una paleta **oscura** (`kernel/ui/theme.ts`: fondo `#0B1220`) aunque CLAUDE.md dice que `app-almacen` se queda solo en tema claro. No se cambió (fuera del alcance del lote); las pantallas nuevas usan la misma paleta del kit (ámbar `warn` para urgente y avance a medias, verde `ok` para completo). Conviene que Luis decida si la pistola pasa a tema claro.
12. **El texto de ayuda del buscador** se corta en el marcador del campo a 360 px (como en otras pantallas de la app); la ayuda completa sale debajo del campo.

## Resultados

- Pruebas del lote (servidor): 3 puras + 1 en memoria + 2 SQL real, en verde. Suite completa: **8010 pasaron, 0 fallaron, 0 omitidas**.
- `npm run check` de app-almacen: en verde (ver la última corrida en el informe de entrega).
- Recorrido visual: todas las comprobaciones bien en es, en y BATCH; capturas miradas.
