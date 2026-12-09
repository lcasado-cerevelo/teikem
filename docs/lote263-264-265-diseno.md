# Lotes 263, 264 y 265 — Despacho por orden (diseño aprobado, 2026-12-09)

Pedido de Luis (2026-12-09). Resumen del plan del lector (solo lectura, con archivo:línea; ver el historial de la sesión) y decisiones tomadas.

## Hallazgos que cambian el alcance
- **El aparato (app-almacen) ya despacha contra órdenes de venta** (`/exit-dispatch` lista avisos de salida y órdenes juntos; `/sales-dispatch` con cola sin conexión). Lo nuevo es el modo y el orden Hoy/Más tarde.
- **Las exigencias ya existen como ajustes de compañía:** `Tenant.DispatchRequirement` (FREE/ANY_DOCUMENT/EXIT_NOTICE/SALES_ORDER) y `Tenant.ReceiptRequirement` (FREE/ANY_DOCUMENT/ASN/PURCHASE_ORDER), en Ajustes → Operación. Solo faltan: que la exigencia de despacho bloquee también la recolección libre (D-11) y verificar que todo camino de recibo respete `ReceiptRequirement` (después del cierre del 262).
- **La orden de venta no tiene zona.** Tiene consignatario (`Location` con ciudad y código postal). `ZoneGroup` (nivel Metro/Isla) no tiene hora de corte.
- **No existe documento impreso de la orden de venta.** Los PDF se arman en el navegador (jsPDF, `printPdf.ts`).
- **Reglas de aviso no tienen «grupo»**: un correo por persona. Hay que agregar «un solo correo para todos».
- **Sin empaque no nace la orden de transporte** (`SalesDeliveryService`), por eso en modo por orden hay que decidir D-9.

## División
1. **Lote 263** (servidor + web): `Tenant.SalesDispatchMode` (BATCH por omisión | ORDER), `ZoneGroup.CutoffTime`, `Client.ForcedDispatchZoneId`, `SalesOrder.DispatchZoneId` y `DispatchDate`, resolución de zona y día al solicitar/autorizar, recálculo, filtros, Ajustes, niveles con hora de corte, cliente con zona forzada. Más D-11.
2. **Lote 264** (servidor + web): tablero `GET /sales-dispatch/board` (hoy, después, despachados; un filtro para las tres), documento de despacho `DSP-#####` (tabla `SalesDispatchDocument`, `POST /sales-dispatch/documents`), PDF en el navegador, aviso al almacén (evento `SALES_ORDER_TO_DISPATCH`; campana siempre; correo de grupo apagado), `NotificationRuleChannel.SingleMessage`.
3. **Lote 265** (servidor sync + app de almacén): `salesDispatchMode` al aparato, `SyncSalesOrderDto` con zona/fecha/rango, migración local v23, listas Hoy / Más tarde en `/exit-dispatch`, ocultar «Recolectar juntos» y «Entregar» en modo ORDER.
4. G2 (recibo): verificación de lectura tras el cierre del 262.

## Reglas
- Corte: hasta la hora de corte **inclusive** sale hoy; después, el siguiente **día hábil** (`WorkDaysMask` + feriados). Sin corte (Metro) o sin zona: hoy. Isla 11:00 (marca única `L263_ISLA_CUTOFF` en el SQL). Se mide contra el momento de **solicitar/autorizar** (`RequestedAtUtc`), no contra la creación: una orden detenida por morosidad cuenta desde que se autoriza.
- Clasificación: `DispatchDate <= hoy` (o NULL) → «Sale hoy»; si no, «Sale después». Lo no despachado pasa solo a «hoy» al día siguiente, sin trabajos programados.
- Orden del tablero: urgente primero, luego `DispatchDate` ascendente, luego `RequestedAtUtc`, luego número.
- Zona de la orden: zona forzada del cliente; si no, `OrderZoneResolver` con código postal (y pueblo de respaldo) del consignatario; recogida o sin consignatario → sin zona. Se calcula siempre, en los dos modos.
- Estatus: sin estatus nuevos; todo por `StatusService`.

## Decisiones tomadas (revisables)
- D-1 códigos BATCH / ORDER. D-2 corte contra solicitar/autorizar; 11:00:00 aún sale hoy. D-3 «mañana» = siguiente día hábil. D-4 el SQL pone 11:00 a ISLA una vez. D-5 sin zona o recogida sale hoy. D-6 número propio `DSP-#####`, asignado en la primera impresión, una vez por orden. D-7 sin «mover de día» manual (sin permiso nuevo). D-8 «Imprimir todas» imprime las dos columnas con el filtro actual (máx. 100). D-10 el aviso al almacén sale en los dos modos y se puede silenciar. D-11 **sí**: con `DispatchRequirement` ≠ FREE también se bloquea la recolección libre y recolectar-y-empacar (409 con mensaje propio). D-12 los ajustes de exigencia se quedan con sus cuatro valores actuales.
- **D-9 (a confirmar con Luis):** en modo ORDER el despacho **no** crea entrega/orden de transporte (el empaque y el label los hacen en otro software). Si la compañía usa el módulo de transporte, habría que crearla al recolectar con `DispatchAndDeliverAsync`; se deja como ajuste futuro si Luis lo pide.
- Correo de grupo: la cuota de Brevo probablemente cuenta cada destinatario aunque vayan en un solo mensaje; Luis lo confirma en su cuenta. Por eso nace apagado.

## Pruebas
Reglas puras (corte inclusive, Metro sin corte, sin zona, sábado, feriado, otra zona horaria, `Classify`, orden), SQL real (zona/fecha al solicitar, zona forzada, aislamiento por compañía, número único, 422 borrador/cancelada, aviso una vez, un solo registro de correo con `SingleMessage`, SQL dos veces, `FrozenSqlTests`), vitest, Playwright `lote264-despacho-por-orden` (escritorio y 360 px, claro/oscuro, es/en, mirar capturas), jest de la app, humo `scripts/smoke-despacho-por-orden.sh` sin correo, manual (caps nuevos es/en + FAQ) y `lote26X-decisiones.md`.

## Corrección de Luis sobre la pistola (2026-12-09, tras probarla)
En la pistola el despacho «por orden» sale con todo regado: mezcla avisos de salida y órdenes, y al abrir una orden la recolección guiada va suelta, por posición. Lo que quiere (emular el trabajo de la mesa): **en modo por orden, la pistola muestra SOLO las órdenes listas para despachar** (secciones «Hoy» / «Más tarde», en el orden de prioridad de la web) y, **al escoger una orden, muestra los ítems de esa orden** (SKU, nombre, cantidad a sacar, lote y posición) para ir confirmándolos hasta completar la orden. Cambios al Lote 265: `/exit-dispatch` en modo ORDER oculta los avisos de salida; `/sales-dispatch` agrega la vista «ítems de la orden» (lista completa de la orden con avance por línea; tocar o escanear un ítem lo confirma) antes de la recolección guiada. El modo por lotes queda como hoy.

### Cómo se trabaja una orden en la pistola (Luis, 2026-12-09)
Al abrir la orden salen sus ítems y se puede despachar de tres maneras, mezclables en la misma orden:
1. **Escanear el producto:** el aparato lo busca entre los ítems pendientes de la orden, **sugiere la cantidad pendiente** (lo reservado menos lo ya confirmado) y el operario la **confirma o la cambia**. Producto que no está en la orden o ya completo: error claro, sin sumar.
2. **Ítem por ítem:** tocar el ítem en la lista abre la misma confirmación de cantidad.
3. **«Todo despachado»:** un botón que confirma de una vez todos los ítems pendientes con la cantidad y la posición/lote que el sistema reservó (pide una confirmación antes de aplicar; no incluye ítems por serie ni kits incompletos, que se confirman aparte).
Cada ítem muestra su avance (confirmado / pendiente); la orden se envía cuando todo está confirmado (o con «Dejar para después» si hay faltantes, como hoy). Todo sigue yendo por la cola local, así que funciona sin señal, y el servidor valida al sincronizar que no se despache más de lo reservado.

### Buscar la orden en la pistola (Luis, 2026-12-09)
En el listado de órdenes del modo por orden, la orden se busca **escaneando** su número (código de barras/QR del documento de despacho, que debe llevarlo impreso) o **escribiendo** el número (o parte del número o del cliente); el listado se filtra mientras se escribe y, al escanear una orden que está en la lista, se abre directo. Ya existe el campo de escaneo de la orden en `/sales-dispatch` (`ScanField` + `findSalesOrderByNumber`); se reutiliza y se agrega el filtro de texto. El documento de despacho del Lote 264 lleva el número `DSP-#####` y el de la orden en código de barras para que el escaneo funcione desde el papel.
