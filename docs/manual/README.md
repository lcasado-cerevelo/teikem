# Manual funcional de Teikem

## Qué es Teikem

Teikem es una plataforma de logística para varias compañías (multi-tenant): cada empresa que la usa (cada
"tenant") ve solo sus propios datos, con su propia configuración de listas, estatus, usuarios y roles. Un
mismo usuario puede pertenecer a más de una compañía y elegir con cuál trabajar al iniciar sesión.

La plataforma se construye por lotes. Cada lote agrega un módulo de negocio (órdenes, almacén, flota, alquiler
de equipos, compras, portal de clientes, etc.) sobre una base común de seguridad, listas, estatus,
auditoría, campos personalizados y análisis (vistas, indicadores, gráficos). Este manual documenta, capítulo
por capítulo, lo que cada lote deja disponible para el usuario final y para soporte.

## Capítulos

1. [01 — Plataforma y seguridad](01-plataforma-y-seguridad.md): acceso y sesión, MFA, mi perfil y permisos,
   usuarios y roles del tenant, listas, estatus, puntos de contacto, campos personalizados, vistas,
   indicadores, gráficos y Pulso del día, auditoría y seguridad, módulos por tenant, configuración de la
   compañía, administración de plataforma.
   Región y formatos (2026-10, sección 11.1): región Puerto Rico o Estados Unidos con su juego de valores, zona horaria de la
   compañía (con la que cuenta "hoy"), moneda y formatos de fecha, hora, números y teléfono, cada uno cambiable por separado,
   con sus validaciones y mensajes.
   Lote F10 (secciones 1.5, 9 y 9.1): **sesiones de toda la compañía** (listar con `admin.audit`, revocar una o las demás con
   `admin.users`, IP de la sesión) y la **actividad unificada** con total real, búsqueda en la base y códigos de tipo y resultado.
   Lote 19 (secciones 11 y 11.2): **marca por compañía en el servidor** — los colores se validan con las mismas reglas que la
   pantalla (temas, contraste WCAG, separación de matiz, campos y tamaño) y los **cuatro logos** (lockup y marca cuadrada, cada uno
   con su variante para fondo oscuro; SVG, PNG, JPG o WebP de hasta 512 KB) se guardan en la base y se validan por su contenido real
   (SVG sin contenido activo ni referencias externas), con sus mensajes 400/413/415; y el **409 al repetir un feriado**.
   Lote 42 (sección 3.6): **aislamiento entre compañías** — cómo se garantiza que cada compañía vea solo lo suyo, por qué desde el
   2026-10-12 las listas grandes son más rápidas sin cambiar lo que se ve, y qué hacer si la lista de órdenes sigue lenta (`db-update`).
2. [02 — Clientes y contratos](02-clientes-y-contratos.md): expediente del cliente (alta compuesta, perfil, numeración,
   **Lote 243 (2026-11-25, §1.5):** casilla «Recibe avisos por correo» en las personas de contacto (recibe la copia al cliente de la orden de venta).
   **Lote 244 (2026-11-25):** el panel «Venta» de la ficha (ruta propia o heredada y vendedor preferido) está en [52 §6](52-rutas-de-venta.md#6-ficha-del-cliente-panel-venta-ruta-y-vendedor-preferido).
   contactos, estatus, baja), consignatarios y localizaciones (direcciones física/postal, almacenes, compartidas; importación
  de consignatarios por CSV con plantilla, validar → confirmar, Lote 38; Excel, «(No usar)», columnas unidas, cliente por defecto y persona de contacto, Lote 45, §2.2; pueblo, estado y ZIP con la lista de códigos postales y variantes de mapeo, Lote 46, §2.3), contratos
   (contrato vigente, modelo de facturación con 5 componentes, despacho, COD, SLA, estatus y efectos), tarifas por servicio y
   pieza extra con historial efectivo-fechado, cotización, servicios especiales y tipos compartidos, usuarios de portal del
   cliente (incluye el portal multi-cliente del Lote 3), permisos y módulos, fuentes de análisis y auditoría.
   **Pedido de vendedores (Lote 222, 2026-11-07, sección 1.8):** el **cliente prospecto** — alta mínima desde un pedido (`clients.create_basic`), aprobar y rechazar (`sales.approve_client`), documentos del cliente (SURI, certificado de revendedor) y el perfil de ventas (SURI, regla de envío, «Exige la firma de quien autoriza el pedido»), con sus mensajes.
3. [03 — Órdenes de transporte](03-ordenes-de-transporte.md): captura de órdenes (entrada rápida, detallada y de entrega
   especial), numeración de los cuatro identificadores, cotización y chequeo de crédito al confirmar (con autorización por
   permiso cuando se excede), estatus y transiciones, importador de órdenes por plantilla (validar → confirmar), el
   bloqueo de lo nuevo para un cliente dado de baja, permisos y módulos, fuentes de análisis y auditoría.
   **Lote 106 (2026-10-17, sección 4 y secciones 1, 3, 7 y 8): nuevo flujo de estatus.** La orden nace **Sometida** (ya no hay
   Borrador ni Confirmada), se cotiza y se mide el crédito al crear, «Confirmar» pasó a ser **Marcar como recogido**, cancelar
   exige razón y hay una acción nueva, **Reabrir** (permiso `orders.reopen`); los estatus `DRAFT`, `CONFIRMED`, `INBOUND`,
   `PLANNED`, `ARRIVED`, `ON_HOLD` y `PARTIAL` ya no existen. Se actualizaron también los capítulos 04, 05, 07, 19, 28 y 30 y los
   de pantallas fc1, fc2, fc3, fe1, fe2a, l89 y l103; las preguntas están en la sección «Estatus del envío (Lote 106)» de
   [faq.md](faq.md).
4. [04 — Flota, choferes y mantenimiento](04-flota-choferes-mantenimiento.md): vehículos y sus documentos, choferes
   (identidad, licencias, certificaciones, dispositivos, zonas de despacho), documentos por vencer y disponibilidad
   para despacho, mantenimiento preventivo y órdenes de trabajo, bitácora de combustible, tarifas del chofer (por
   entrega, por intento, por viaje) y política de pago con vista previa, viajes pagados al chofer, la entrega
   especial con chofer (extiende el Lote 3), estatus y transiciones, permisos y módulos, fuentes de análisis y
   auditoría.
5. [05 — Trips y rutas](05-trips-y-rutas.md): planificación diaria (alta con numeración y chofer/salida por
   defecto, ficha, edición de cabecera, eliminar ruta, reasignación en bloque), consolidación de órdenes en la
   ruta y lista "Sin asignar", optimización en tres fases (motor HEURISTIC), reordenamiento manual y pin por
   parada, despacho y salida (extiende la costura del futuro Lote 7), zonas de despacho por código postal/rango/
   municipio (extiende el Lote 4), estación de escaneo Outbound, "Planificar el día", monitor de rutas, estatus y
   transiciones, permisos y módulos, fuentes de análisis y auditoría.
6. [06 — Inventario y almacén](06-inventario-y-almacen.md): almacenes, zonas, posiciones y plataformas; productos,
   categorías, lotes y series; inventario (saldos, Kárdex con cantidad con signo, ajustes, transferencias,
   genealogía, rastro de serie y conciliación ledger↔saldo); recepción (avisos de llegada y recibos, incluida la
   recepción contra orden de compra); cola de tareas de almacén (putaway dirigido y reabasto); conteo cíclico en
   modo informado; recolección y empaque ad hoc (Pick & Pack); compras mínimas (proveedores, órdenes de compra y
   resolución de faltantes); cruce de plataforma en modo demo (citas y planes), estatus y transiciones, permisos y
   módulos.
   Lote 233 (sección 8b.1a, 2026-11-10): el ajuste de la compañía **«La compañía trabaja con kits armados»** (Sistema → Ajustes → Operación → Kits; apagado por omisión): sin él, «Nuevo producto» no pregunta si es un kit.
   Lotes 231 y 232 (sección 8b, 2026-11-10): los **kits rehechos en dos clases**. El **kit armado** es un producto con inventario: «Nuevo producto» pregunta «¿Lo que va a crear es un kit?» (No por omisión), composición y cuántos armar ahí mismo; **Armar** (salen las piezas, entran los kits, nada queda «reservado», costo = suma de las piezas, el valor del inventario no cambia) y **Desarmar** (por armado, parcial, cada pieza vuelve a su lote); lotes ARM-##### que vencen con la pieza que vence primero; historial en la pestaña «Armados»; composición que ya no se cambia; permisos `inventory.manage` / `inventory.adjust`; se vende como cualquier producto (sin existencia, backorder). El **kit de oferta** se arma al pedir y vive en las ofertas ([47 §4.4](47-precios-y-ofertas.md#44-kits-de-oferta-y-la-biblioteca-lote-231)). **Ya no existen** la pestaña «Kit» ni «Convertir en kit». Mensajes con código HTTP y FAQ (Lotes 231 y 232).
   Lote 230 (sección 2.4 y 8b.3b): **medidas y peso con su unidad** (largo, ancho, alto en IN/CM/FT/M, volumen calculado con las tres o manual,
   peso en LB/KG, unidad sugerida por la región), el **editor de producto ancho por bloques** y la marca **«No sustituible»** en las piezas del kit.
   Lote 229 (sección 2.5): la **foto del producto** (bloque «Foto» del editor; también para kits y kits de oferta) y **categoría → subcategoría**; en kits (8b), la casilla «No sustituible» también se pone desde la oferta.
   Lote 21 (sección 6, Conteo cíclico): **conteo por producto**, captura original y **corrección del supervisor** con evidencia,
   **vista previa** de la reconciliación, lista **Por revisar**, **cierre en bloque** de los conteos que cuadran y **posiciones
   provisionales** creadas desde el conteo (servidor; la web y la app lo usan en sus propios lotes).
   Lote 25 (sección 6.x, Conteo cíclico; app §7.2): **conteo abierto con varios productos** — `allowEmpty` sin producto abre un conteo vacío,
   `GET /cycle-counts/{id}/product-bins` dice dónde está cada producto (sin cantidades) y agregar una línea **sin posición** usa la única con
   existencia (o pide elegir); app y web arman UN conteo escaneando productos.
   Lote 26 (sección 2.1, Productos; Rentas R0): **convertir a serie** — `POST /products/{publicId}/convert-to-serial` pasa un producto
   sin seguimiento con movimientos a seguimiento por serie, capturando una serie por unidad en mano en cada posición (ajustes `−`/`+` con
   el motivo de sistema `TRACKING_CONVERSION`, neto cero, en una sola transacción), con sus mensajes 400/403/404/409/422.
   Informe **Productos por posición** (sección 1.5, Almacenes y ubicaciones; reemplaza a las hojas de posición del Lote 23): consulta
   `GET .../bin-products` con los filtros del listado de posiciones, los productos con existencia de cada posición (SKU, nombre y código de
   barras) para imprimir y escanear desde el papel; sin estado (servidor y web).
   Lote 11 (sección 1, Almacenes y ubicaciones): **cupo máximo** de la posición y su **estado de ocupación**
   (vacía, parcial, llena, ocupada sin cupo), ocupación calculada por zona, código de zona editable, listado de
   posiciones paginado con búsqueda por código, zona, pasillo, rack, nivel o posición, y la lista de **localidades
   postales** (42.522 ZIP de EE. UU. y Puerto Rico) para llenar ciudad, estado, código postal y país.
   Lote 12 (secciones 1.2, 2 y 8): **marca y modelo** del producto, filtros nuevos de la lista de productos (varios
   almacenes, SKU, nombre, marcas, "con serie" y "series incompletas") y endpoint de marcas, filtros de Kárdex por marca y
   nombre, filtros múltiples de órdenes de compra, **asignación de cupo en bloque** de posiciones y resumen del **cupo
   estimado** que trae la migración de Advance Depot.
   Lote 13 (secciones 4, 5 y 7): **ciclo de estatus del recibo** (Esperado, Recibiendo, Discrepancia, Completado, Completado con
   diferencia y Acomodado) con sus transiciones y lo que bloquea cada uno, encabezado del recibo editable (transporte, referencia,
   posición de recepción por defecto), esperado en ciegos y devoluciones (entra al inventario lo recibido), filtros de la lista
   (`variance`, `phase`) y de los avisos de llegada, dónde se trabaja cada tipo de tarea, y la recolección y el empaque con su
   tabla de transiciones, validaciones y predeterminados de la compañía.
   Lote 14 (secciones 3, 6 y un aviso en la 8): **Kárdex** con filtros nuevos (dueño, motivo, dirección, almacén de origen y de destino, "solo
   manuales"), **resumen** de entradas y salidas, **detalle de un movimiento** con su documento de origen y días locales de Puerto Rico;
   **ajustes Subir/Bajar** con motivos por dirección y transferencias con lote y serie; **conciliación automática** en segundo plano y
   **descuadres** Kárdex ↔ saldo (estatus Pendiente, Resuelto, Descartado y Se corrigió solo, sus transiciones, lo que bloquea cada uno y los
   mensajes); **conteo cíclico** con estatus Pendiente, Contado, Concordancia y Diferencia, confirmación en un solo paso, lista con total,
   asignación y **"Conteo de lo cambiado"** (ventana, tope de 200 posiciones y sus mensajes). La pantalla "Ajustes de inventario" (faltantes
   de compra) salió del menú: los faltantes se resuelven en la ficha de la orden de compra.
   Lote 16 (secciones 1.4, 4.1, 5, 7 y 9): **modo de recepción del almacén** (con acomodo o directo a posición) y **posición de recepción por defecto**; **recibo directo a posición**
   (posición destino por línea, sugerencias con cupo, "Usar posiciones sugeridas", cuarentena en devoluciones, cupo que solo avisa, Completado → Acomodado en el mismo momento, sin tareas) con sus
   validaciones, estatus y lo que bloquea; el acomodo pendiente en almacenes directos; el selector de posiciones de Recolección (solo donde hay existencia); el cruce de plataforma que no aplica a
   recibos directos ya confirmados; y el formato de los números (coma de miles y `$`).
   2026-10-11 (sección 7b): **Despacho manual** `DMA-#####` — salida de inventario sin entrega con motivo obligatorio (lista editable
   «Motivo del despacho manual») y nota libre, permiso nuevo `warehouse.issue`, ficha consultable, filtro `kind` de la lista de
   recolecciones, Kárdex `DMA-… · motivo`, y sus mensajes 400/403/404/409/422.
   2026-10-11 (sección 7c): **Motivo por default del despacho manual** — ajuste de la compañía (`defaultManualIssueReason`,
   `admin.tenant`) que la app y la web preseleccionan (`isDefault` en `/manual-issues/reasons`); el servidor sigue exigiendo motivo; un
   default deshabilitado se ignora.
7. [07 — Pulso del día y Actividad reciente (Lote 7A: Almacén)](07-pulso-y-actividad.md): panel de eventos
   recientes de Almacén (lista de 23 eventos, obligatorio/opcional, ventana 24h/48h/hoy, filtro por módulo),
   filtro "bajo mínimo" de productos, e indicadores y gráfico nuevos de Almacén en el Pulso del día (Unidades
   recibidas, Conteos con diferencia, Movimientos de inventario por tipo). Operación (7B) y Contabilidad (7C)
   agregan su propia pestaña más adelante. Lote F8a (sección 3): **Pulso del día: paneles, permisos y orden** —
   permisos `pulse.*` por panel, registro de paneles, qué indicadores y gráficos ve cada usuario (fuente legible y
   módulo encendido) y orden/ocultos en dos niveles (compañía y usuario). Lote 14 (sección 4): el panel **Necesita tu atención**
   (`pulse.attention`, los 5 descuadres más antiguos, "Todo en orden") y la cifra de **Conteos abiertos** con el total real.
   Lote 15 (sección 5): la franja **Almacén hoy** (recibido, salida y conteos con diferencia de hoy y de los últimos 7 días en hora de Puerto
   Rico, bajo mínimo de ahora; `GET /inventory/pulse/days`, panel `WAREHOUSE_DAY`), las **filas fijas**, los indicadores en una **fila por módulo**,
   los gráficos **siempre dibujados** (con "Otras" pasado el 8.º grupo), los **2 gráficos de almacén de la compañía** (editables por
   `analytics.manage`, no vuelven si se borran), el indicador "Descuadres pendientes" y los **días de Puerto Rico** en todos los rangos.
8. [8A — Backend de la app de almacén](08-aparatos-y-sincronizacion.md): idempotencia de escrituras
   (`Idempotency-Key`), aparatos de confianza (alta con código de registro, enroll y heartbeat anónimos,
   desactivar/reactivar), PIN por usuario y login por aparato (bloqueo por intentos), sincronización por
   diferencia (productos, posiciones, órdenes de compra, avisos de llegada, tareas, categorías), búsqueda por
   código de barras, y las operaciones atómicas de la cola del aparato (recibo, recolección y empaque, conteo en
   lote y a ciegas). Es solo el backend: la app instalable no se construye en este lote.
9. [9 — App de almacén](09-app-almacen.md): la app instalable en sí (`app-almacen/`, Android/Expo) — registrar el
   aparato y entrar con PIN, cómo funciona sin señal (documentos propios del aparato vs. recursos compartidos, un
   documento a la vez), Inicio, Recibir, Acomodar, Despacho (inventario propio o de un cliente 3PL; «Completar despacho» sin empacar o «Empacar»), Conteo (a ciegas según
   permiso), Consultar (con caché para responder sin señal) y Sincronización (pendientes, con error, reintentar).
   Lote 16: Recibir en un almacén **directo a posición** (paso "Escanea la posición destino", validación sin señal, bloqueo por dos destinos del mismo producto), descarga de las posiciones del
   almacén y heartbeat en cada pasada de sincronización.
   Lote A3: lector del Zebra sin teclado ("escanear = Aceptar" en todas las pantallas, botón ⌨, indicador "Lector: …" en
   Sincronización), margen para la barra del aparato, Inicio en dos columnas, letras más grandes, tocar un producto en el
   conteo, y los formatos de la compañía (Región y formatos) guardados en el aparato.
   Lote A5: contar por producto exige al menos una cantidad escrita (0 vale); en Despacho la cantidad va antes de escanear la
   posición (sin cantidad, la lectura no agrega la línea y avisa).
   Lote A6: Sincronización explica la captura de conteo rechazada porque el supervisor ya corrigió una línea (409) y ofrece
   "Actualizar el conteo".
   Lote A7: si el lote trae líneas corregidas, las libres se guardan y Sincronización muestra un aviso con las no guardadas (el 409 queda
   solo cuando todas están corregidas).
   Lote A9: pantalla chica del Zebra — la pantalla del PIN se desplaza (y compacta el teclado si el aparato es bajo), el campo que se escribe
   queda encima del teclado en pantalla en todas las pantallas con campos, y la calculadora del conteo tiene un icono claro, el título en una
   línea y una flecha ← para volver (antes el enlace "Cantidad directa").
10. [10 — Migración de datos heredados](10-migracion-de-datos.md): comando de línea de comandos para aprovisionar
    una compañía desde QuickBooks Desktop y el WMS heredado MSWM, simulación (`--dry-run`), refresco de maestros sin
    tocar el saldo inicial (`--update`) y recrear la base en blanco para repetir la migración (`db-reset`). Lote 12
    (sección 4): **cupo estimado de las posiciones** de Advance Depot desde el historial del WMS anterior (regla, reporte
    `-cupos.csv` y comportamiento de `--update`).
    La marca de QuickBooks (columna `Brand`) pasa a la marca del producto (sección 1).
    Lote 30 (Rentas RM, sección 6): **seguimiento al migrar** — opción `products.trackingFromColumns` (casillas `Serial`/`Lot` de
    QuickBooks, apagada por defecto), un producto con saldo inicial se crea sin seguimiento y queda como "Candidato a Convertir a serie",
    uno existente nunca cambia; evaluación de las series de Depot en `docs/migracion/depot-series-y-rentas.md`.
11. [11 — Rentas (submódulo de Almacén)](11-rentas.md): Lote 27 (Rentas R1) — rentas de **equipos propios con número de serie** a una
    localidad del cliente: alta en Borrador (REN-#####, contrato, transporte estimado, tarifa fija o por tiempo por equipo, solo como dato),
    edición, equipos por serie, **programar** (reserva las series), **despachar** (transferencia a la posición **EN-RENTA**, serie "En renta":
    en mano igual, disponible 0), **extender** la fecha de recogido con bitácora y tarifa nueva (`rental.extend`), **cancelar** (solo antes
    del despacho), "por vencer" y "vencidas", estatus y transiciones, permisos (`rental.extend`, `rental.return`) y el módulo "Rentas" que
    depende de Inventario y trazabilidad.
    Lote 28 (Rentas R2, secciones 5, 6 y 7): **devolución de renta** DRN-##### (`rental.return`; total o parcial, al término o anticipada,
    con motivo, condición, posición de destino —también otro almacén— y si pasa por proceso), **proceso configurable** del equipo devuelto
    (Pendiente → Inspección → Limpieza → Pruebas → Lista, con Reparación y Esperando piezas; `rental.maintenance`; "Lista" libera el equipo
    y "Dar de baja" lo saca del inventario con motivo Daño y pide además `inventory.adjust`) y los equipos en renta en el **conteo
    cíclico** (D7: EN-RENTA no se cuenta, 422; una serie en renta en un conteo, 409).
    Lote 29 (Rentas R3, sección 10): **reportes, indicadores y avisos** — fuentes de Análisis Rentas, Devoluciones de renta y Proceso de
    equipos devueltos (campos, fechas y relaciones), vistas de sistema "Equipos en renta por cliente", "Rentas por vencer (7 días)",
    "Rentas vencidas", "Devoluciones de renta por motivo" y "Equipos en proceso", indicadores "Rentas por vencer (7 días)" y "Rentas
    vencidas", gráfico "Devoluciones de renta por motivo" y el aviso de rentas vencidas o por vencer en "Necesita tu atención"; todo con
    `rental.view` y oculto con el módulo Rentas apagado.
12. [12 — Impresoras y labels](12-impresoras-y-labels.md): Lote 43 (F-G1, 2026-10-12) — **impresoras de la compañía** (perfil: uso labels o
    documentos fijo, tamaño 4×6/4×4/4×2 o carta, conexión **directo con QZ Tray** o PDF del navegador, nombre en el sistema, girar 90°,
    predeterminada por uso), **plantillas de label** (los 9 elementos del constructor con posición y tamaño; el código de barras es el
    **número de cada paquete**, un label por paquete), opciones de impresión de la **estación**, ajuste de la compañía **«Imprimir labels
    directo a la impresora»**, bandera del cliente **«Imprimir la factura automáticamente»** (solo la preferencia), permiso
    `printers.manage`, mensajes 400/404/409 y, para soporte, **QZ Tray y el certificado de Teikem** (generar, configurar `Printing:Qz` e
    instalar `override.crt`). El servidor nunca se conecta a una impresora.
    Lote 44 (F-G2, sección 10): **labels de las órdenes** (uno por pieza con el número del paquete de su línea; canceladas y piezas sin número
    avisadas; sin tope), **waybill summary**, **packing list** e **informe de faltantes** en carta, y el **escaneo y la búsqueda por número de
    paquete** (cuarta precedencia, mensaje propio si se repite; índice nuevo).

## Manual de pantallas (frontend web)

Capítulos escritos para el usuario final y soporte sobre las pantallas reales del frontend web (`web-app/`), con
capturas. Formato y decisiones de cada lote de frontend en `docs/frontend/loteFN-decisiones.md`.

1. [F1 — Acceso, menú, Pulso del día y Mi cuenta](frontend/f1-nucleo-y-mi-cuenta.md): iniciar sesión, verificación en
   dos pasos, elegir compañía, menú y cabecera (grupos por permisos y módulos, cambio de idioma), Pulso del día
   (indicadores, gráficos, mi rango de fecha), Mi cuenta (perfil, contraseña, verificación en dos pasos, sesiones
   activas), reautenticación (AAL2), pantallas "Sin permiso" y "Módulo apagado".
2. [F6 — Almacén e inventario (mínimo) + consulta de órdenes](frontend/f6-almacen-e-inventario.md): panel "Almacén" en
   Pulso del día, almacenes (zonas, posiciones y plataformas), productos y categorías, inventario (saldos, Kárdex, ajustes,
   transferencias, genealogía, rastro de serie y conciliación), recepción (recibos y avisos de llegada), tareas de
   almacén, conteo cíclico, recolección y empaque, proveedores, órdenes de compra, citas de plataforma, cruce de plataforma
   (planes) y consulta de órdenes de transporte de solo lectura.
   Lote 11: pie común de todas las tablas (rango, "Filas por página" y **Exportar** a Excel, CSV y PDF), lista de
   Almacenes en maestro-detalle con "Zonas de este almacén", ficha con Zonas y Posiciones filtrables (cupo y
   ocupación) y la pantalla **Ubicaciones** (recuadros de ocupación por zona). Capturas pendientes.
   Lote 12: la pantalla se llama ahora **Posiciones** (clic en la fila para editar, botón **Asignar cupo**), **Productos e
   inventario** (indicadores clicables, filtros, marca y modelo, bloque "Añadir ajuste" con nota obligatoria y reportes PDF
   de inventario y de ajustes), **Proveedores** (antes de Compras, filtros, teléfono con máscara, baja con ícono) y
   **Compras** (filtros múltiples, alta con almacén obligatorio y reglas de líneas). Capturas pendientes.
   Lote 13: **Recibo** en una sola pantalla (lista de recibos, detalle con captura de líneas en la tabla, encabezado editable en un
   modal, pestañas Recibos, Avisos de llegada y Acomodo pendiente), acciones de las tareas de almacén como íconos (ya no hay una cola
   única), **Recolección y empaque** en dos paneles con barra arrastrable (captura de varias líneas, Empacar y Eliminar en la fila,
   detalle en un modal) y los ajustes del 2026-09-30 (proveedor y almacén de la orden en Borrador, nota obligatoria en todo ajuste
   manual, "Unidades totales" y predeterminados al empacar). Capturas nuevas de esas pantallas; pendiente la de Avisos de llegada.
   Lote 14: **Transferencias y ajustes** (pestañas Ajustes y Transferencias, modal Subir/Bajar, Reporte de ajustes), **Kárdex de movimientos**
   (filtros compartidos, resumen, detalle del movimiento y Conciliación con descuadres) y **Conteo cíclico** en dos paneles (escáner, cantidad
   en la fila, Confirmar conteo y ajustar y Conteo de lo cambiado); "Ajustes de inventario" salió del menú. Capturas `l14-*`.
   Lote 16: **modo de recepción** en la ficha del almacén (Datos → Recepción) y en la lista, **recibo directo a posición** (columna Posición destino, "Sugerida", aviso de cupo, "Usar
   posiciones sugeridas"), aviso en Acomodo pendiente, selector de Posición de Recolección y, en "Todas las tablas", **encabezado y filtros de las exportaciones**, fechas como fecha y formato
   de números. Capturas `l16-*`.
3. [F7A — Pulso: panel Almacén con filtro y Actividad reciente](frontend/f7a-pulso-almacen-y-actividad.md): filtro de
   almacén y de categoría o producto en el panel "Almacén" de Pulso (con enlaces a Inventario ya filtrado), y panel
   nuevo "Actividad reciente" (pestañas por módulo, ventana de tiempo, interruptor "Solo obligatorios", buscador libre
   y enlaces a la ficha de cada evento). Lote 14: panel **Necesita tu atención** (descuadres pendientes, Revisar, Ver todos, "Todo en
   orden") y **Conteos abiertos** con el total real. Lote 15: la franja **Almacén hoy** (tarjetas, barritas, tooltip, clic al detalle, almacén
   compartido), las **filas fijas**, indicadores por módulo, gráficos siempre dibujados y gráficos "De la compañía". Capturas `l15-*`.
4. [F8a — Menú completo, marca, Pulso por paneles, Sistema y Análisis](frontend/f8a-menu-sistema-analisis-y-marca.md):
   los 7 grupos del menú de la maqueta y la pantalla "pendiente", la marca Teikem, paleta de comandos, Pulso del día
   organizado en dos niveles ("Organizar mi Pulso" / "Organizar el de la compañía"), Indicadores y Gráficos, Roles y
   usuarios (con el PIN de los aparatos de almacén y la contraseña temporal), Aparatos móviles (código autogenerado),
   Listas de valores (ajustar/restaurar) y Mi cuenta → PIN de la app.
5. [F9 — Ajustes de la compañía y región y formatos](frontend/f9-ajustes-de-la-compania.md): cómo se ven fechas, horas,
   números, dinero y teléfonos con la región de la compañía (no con el idioma), y la pantalla Sistema → Ajustes de la
   compañía con sus pestañas General, Región y formatos (vista previa, Personalizada, Restaurar), Calendario (días
   laborables y feriados), Módulos (dependencias y reautenticación), Operación (valores por defecto, pipeline de estatus,
   recepción por almacén) y Marca (temas, colores propios y validaciones). Capturas `f9-*`.
6. [F10 — Seguridad y auditoría](frontend/f10-seguridad-y-auditoria.md): la pantalla Sistema → Seguridad y auditoría con sus
   pestañas Actividad (bitácora de cambios y eventos de seguridad en una tabla: tipo Cambio/Evento/Alerta, fecha, buscador,
   orden por columna y Exportar CSV de lo filtrado) y Sesiones y MFA (sesiones activas de toda la compañía, revocar una o las
   demás, y la política: MFA obligatorio, ventana de reautenticación y duración de las sesiones). Capturas `f10-*`.
7. [F11 — Marca por compañía: logos y colores validados por el servidor](frontend/f11-marca-por-compania.md): la pestaña Marca de
   Ajustes de la compañía conectada al servidor: subir, reemplazar y quitar los cuatro logos, dónde se ven (barra lateral por
   tema, colapsada), los errores 400/413/415 junto a cada ranura, el error del servidor al guardar colores y el 409 del feriado
   repetido en Calendario. Capturas `f11-*`.
8. [F12 — Conteo cíclico por producto: "Por revisar", corrección y vista previa](frontend/f12-conteo-por-producto.md): la pestaña
   Por revisar (estado Cuadra / Con diferencia / Con errores / Faltan líneas, filtros, "Cerrar los que cuadran" con su resumen y
   motivos), el detalle con solo las líneas que fallan, la evidencia *Contó X · Corregido a Y* y la corrección en la fila, la vista
   previa del efecto antes de confirmar y las posiciones pendientes de revisión. Capturas `f12-*`.
9. [F13 — Nuevo conteo "Por producto" desde la web](frontend/f13-nuevo-conteo-por-producto.md): las dos pestañas del modal "Nuevo
   conteo" (Por posiciones / Por producto), cómo crear el conteo de un producto en una sola pantalla, el 400 de un producto sin
   existencia junto al selector y adónde va el usuario al crearlo. Capturas `f13-*`.
10. [F14 — Códigos de barras para el conteo](frontend/f14-codigos-de-barras.md): los reportes **Códigos de barras de productos**
   (Productos e inventario) y **de posiciones** (Posiciones y la ficha del almacén): un código Code 128 por elemento con el SKU o el
   código exacto, en rejilla de 3/2/1 columnas, agrupados por categoría o por el primer número del código, con lo filtrado de la
   pantalla; sus avisos ("no cabe", omitidos, truncado) y cómo imprimirlos para que el lector los lea. Capturas `f14-*` y un PDF de ejemplo.
11. [F15 — Productos por posición](frontend/f15-productos-por-posicion.md): en **Posiciones**, el filtro **Pasillo**, las casillas para marcar
   posiciones y el botón **Productos por posición**: PDF con una posición por página y el código de barras de cada producto (hasta 10 por
   página, tamaño adaptable, "Hoja 2 de 2", "Sin productos") para escanear desde el papel en un rack alto; la exportación de la tabla trae todo
   lo filtrado; mensajes y casos frecuentes. Reemplaza a las hojas de posición. Capturas `f15-pdf-*`.
12b. [Etiquetas de producto](frontend/f17b-etiquetas-de-producto.md): en **Productos e inventario**, el botón **Etiquetas de producto**: una etiqueta adhesiva por producto (código de barras del SKU, SKU en grande y nombre) en 4 × 2, 4 × 4 o 4 × 6 pulgadas, solo la etiqueta.
12. [F16 — Etiquetas de posición](frontend/f16-etiquetas-de-posicion.md): en **Posiciones**, el botón **Etiquetas de posición**: una
   etiqueta por posición (código de barras Code 128 lo más grande posible, el código en letra grande y los datos de la ubicación) para
   impresoras de etiquetas de **4 × 2, 4 × 4 o 4 × 6 pulgadas** (una página del PDF del tamaño exacto por etiqueta, orientación Automática
   o Girar 90°), del filtro actual o de las marcadas; sin estado (se reimprime cuando se quiera); diferencia con Productos por posición;
   mensajes y casos frecuentes. Capturas `f16-*`.
13. [F17 — Rentas (web) y "Convertir a serie"](frontend/f17-rentas.md): Almacén → **Rentas**: la lista (filtros por estatus, cliente,
   "vencen en N días", "solo vencidas" y buscador; vencimiento calculado; Exportar), la ficha (datos, equipos por serie con su tarifa y
   estado, extensiones, historial) con Programar, Despachar, Extender y Cancelar, el alta con el **selector de equipos por serie** y la
   tarifa por equipo, el aviso de rentas vencidas o por vencer en "Necesita tu atención", y el botón **Convertir a serie** de la ficha del
   producto (captura por posición y confirmación de neto cero). Capturas `f17-*`.
14. [F18 — Devoluciones de renta, proceso de equipos y reportes de rentas](frontend/f18-devoluciones-y-proceso-de-rentas.md): **Registrar
   devolución** desde la ficha de una renta En renta (motivo, fecha, destino, devolución parcial, condición y proceso por equipo), Almacén →
   **Devoluciones de renta** (lista con filtros y ficha, enlaces renta ↔ devolución), Almacén → **Proceso de equipos** (cola con Avanzar,
   Completar y Dar de baja con confirmación fuerte), las tarjetas de resumen de la lista de rentas y **Reportes de rentas** (vistas,
   indicadores y gráfico de Análisis). Capturas `f18-*`.
15. [F-A1 — Clientes: lista, alta y ficha](frontend/fa1-clientes.md): Listas → **Clientes**: lista maestra con buscador y «Mostrar inactivos», alta con contrato
   inicial opcional (código duplicado 409) y la ficha con perfil (409 de `rowVersion`), teléfonos y correos, personas de contacto, numeración con ejemplo en vivo,
   campos personalizados, contratos, estatus y baja/reactivación; permisos de cada acción. Capturas `fa1-*`.
16. [F-A2 — Contratos del cliente](frontend/fa2-contratos.md): en la ficha del cliente, la sección **Contratos** con pestañas **Contrato** (datos, estatus con historial, los 5 checks del
   modelo de facturación, cargo por despacho y por COD, selector de contrato y **Nuevo contrato**), **Tarifas** (por servicio y pieza extra por tramos, versión nueva y cierre, historial),
   **SLA** (por tipo de servicio, borrador y guardado) y **Servicios especiales** (tipos nuevos, tarifa, versión nueva, cierre); permisos `contracts.*` y todos los mensajes del servidor.
   Capturas `fa2-*`.
17. [F19 — Despacho manual en la web](frontend/f19-despacho-manual.md): en **Recolección y empaque**, el interruptor **Despacho manual (sin entrega)** del panel
   Recolección (motivo obligatorio, nota, líneas como una recolección, `Idempotency-Key`, 409 por existencia), la columna y el filtro **Tipo**, la ficha del
   DMA (motivo, nota, Kárdex, sin Empacar) y **Eliminar** con reversa (`warehouse.issue`). Capturas `f19-*`.
18. [F-B — Consignatarios](frontend/fb-consignatarios.md): Listas → **Consignatarios**: lista y ficha, alta y edición, teléfono, baja y reactivación, e **Importar** consignatarios desde un archivo CSV con plantillas
   (vista previa fila por fila, errores y avisos, confirmar o descartar); permisos `locations.*`.
F-B2. [F-B2 — Importar consignatarios: Excel, «(No usar)», columnas unidas, cliente por defecto y persona de contacto](frontend/fb2-importacion-consignatarios.md): archivo **CSV o Excel (.xlsx)** con **Hoja del libro**,
   ZIP con sus ceros, CSV de Windows con ñ, **(No usar)**, una columna a dos campos, **Campos con varias columnas** (orden y separador, con resultado), **Cliente por defecto** que se
   guarda en la plantilla (la fila con su propio cliente manda) y **Recordar este cliente en la plantilla**, teléfonos en formatos mezclados y **Persona de contacto** en la ficha. Capturas `fb2-*`.
F-B3. [F-B3 — Importar consignatarios: pueblo, estado y ZIP con la lista de códigos postales, y variantes de mapeo](frontend/fb3-variantes-y-codigos-postales.md): pueblo y estado tomados
F-B4. [F-B4 — Consignatarios en la ficha del cliente y Exportar](frontend/fb4-consignatarios-en-la-ficha-del-cliente.md): paneles **desplegables** con resumen en la ficha del cliente y panel **Consignatarios** al final (tabla paginada de 10 filas por página, buscador, **Exportar**, **Importar** y **Nuevo consignatario** sin salir de la ficha, **Ver todos**) y **Exportar**, **Importar** y **Nuevo consignatario** juntos en la cabecera de la pantalla Consignatarios (Exportar baja lo que la lista tiene filtrado).
F-B5. [F-B5 — Direcciones, Perfil fiscal y paneles con resumen](frontend/fb5-direcciones-y-perfil-fiscal.md): panel **Direcciones** de la ficha del cliente (física, postal, puntos de recogida y **Se recoge en**), «Perfil del cliente» pasa a **Perfil fiscal**, interruptor **Imprimir los labels automáticamente** y el resumen de cada panel cuando está cerrado.
   del ZIP, ZIP de entrega asignado por el pueblo, **Código postal ajustado** (ZIP de apartados o militar → de entrega de la misma ciudad), marca **de la lista**, filas rechazadas
   con el mensaje exacto; **variantes de mapeo** con **Se usa cuando** (igual a, contiene, no está vacía, está vacía), columna **Variante** en la vista previa; selector de pueblo del
   alta solo con ZIP de entrega; fuentes USPS y GeoNames (CC BY 4.0). Capturas `fb3-*`.
19. [F-C1 — Órdenes: lista y alta](frontend/fc1-ordenes-alta.md): Operación → **Órdenes**: la lista con sus filtros, **Nueva orden** (guardar como borrador o confirmar, crédito excedido, factura repetida,
   entrega especial) y eliminar un borrador; permisos `orders.*` y quién ve los precios (`orders.view_price`).
20. [F-C2 — Órdenes: el expediente de la orden](frontend/fc2-ordenes-expediente.md): al abrir una orden: **Detalle** que se edita ahí mismo, **Confirmar** (con crédito excedido), **Re-cotizar**,
   **Cancelar el envío**, **Eliminar el envío**, estatus laterales (En espera, Parcial, Fallida) y su regreso, **Asignar chofer** a una entrega especial, **Cotizar** (vista previa), COD, campos
   personalizados y contactos. Capturas `fc2-*`.
21. [F-C3 — Órdenes: entrada rápida e importación desde CSV](frontend/fc3-ordenes-rapida-importacion.md): el interruptor **Rápida / Detallada** de **Nueva orden**, la rejilla de captura
   (Enter guarda una orden por fila) y **Importar**: plantillas, vista previa del archivo, casillas **Confirmar las órdenes al importar**, **Autorizar crédito excedido** y **Aceptar facturas repetidas**,
   **Descartar archivo** y resultado. Capturas `fc3-*`.
22. [F-D1 — Choferes y tarifas](frontend/fd1-choferes.md): Listas → **Choferes y tarifas**: lista y ficha, **Nuevo chofer**, **Activo** / **Disponibilidad** / **Eliminar chofer**, licencias y certificaciones con su
   chip de vencimiento, tarifas por entrega, intento y viaje (con vigencia, **Cerrar tarifa** e historial), fórmula de pago con vista previa, **Viajes pagados**, dispositivos y contactos; permisos
   `fleet.*` y `driverpay.*`. Capturas `fd1-*`.
23. [F-D2 — Flota y mantenimiento](frontend/fd2-flota.md): Listas → **Flota y mantenimiento**: vehículos (lista y ficha, **Nuevo vehículo**, **Activo** / **Disponibilidad** / **Dar de baja definitiva**, documentos con su chip de vencimiento), **Documentos por vencer**, **Zonas de despacho** y **Disponibilidad** para despacho con sus motivos. Capturas `fd2-*`.
24. [F-D3 — Mantenimiento, órdenes de trabajo y combustible](frontend/fd3-mantenimiento-combustible.md): pestañas **Mantenimiento** (estado de cada programa por vehículo: Al día, Por vencer, Vencido, Sin historial; alta, edición, **Desactivar** y **Reactivar** programas), **Órdenes de trabajo** (lista, **Nueva orden de trabajo**, ficha con tareas y costos, **Iniciar**, **Cerrar orden** con odómetro y **Cancelar orden**) y **Combustible** (bitácora con Km/L y Costo/km, **Registrar carga**, resumen por vehículo, odómetro coherente). Capturas `fd3-*`.
25. [F-E1 — Estación de escaneo (salida)](frontend/fe1-escaneo.md): Operación → **Estación de escaneo**: escanear con lector o teclado (número de envío, empaque o factura), resultado grande con el mensaje del servidor y qué hacer (**Asignada**, **Ya estaba**, **No encontrada**, **No elegible**, **Sin asignar**), **Ruta del día**, voz Sí/No/Ya, medidor «N de M», **Escaneados en esta sesión**, **Pendientes por escanear** con filtros Cliente, Zona, Código postal y Pueblo, y ventana de la orden. Capturas `fe1-*`.
26. [F-E2a y F-E2b — Sala de despacho (con plano de ruta, arrastrar y pin manual)](frontend/fe2a-despacho.md): Operación → **Sala de despacho**: **Planificar el día**, **Nueva ruta**, **Reasignar por zona**, **Envíos sin asignar** con filtros y **Añadir a la ruta**, **Ruta activa** con chofer y vehículo (disponibilidad y errores del servidor), avisos y bloqueantes, ▲ ▼ y quitar, **Optimizar** con «No cupieron», **Rutas por despachar** (bloqueantes, avisos y lote), **Iniciar ruta**, **Cerrar ruta**, **Eliminar ruta**, **Choferes** y **Rutas de hoy**; F-E2b: **plano de la ruta** esquemático (pines exacto, aproximado y manual, sin ubicación), **reordenar arrastrando** el asa, y **Poner pin** manual con sus errores. Capturas `fe2a-*` y `fe2b-*`.
27. [F-E3 — Monitoreo de ruta](frontend/fe3-monitoreo.md): Operación → **Monitoreo de ruta** (solo lectura): insignia **EN VIVO** / **Sin señal de choferes**, el «río» de totales (**Rutas activas**, **Paradas restantes**, **Progreso promedio**, **Próxima en completar**, **Sin ping**, **Sobre el máximo de paradas**), la lista **Rutas activas** con búsqueda, zona e **Incluir completadas**, la ruta elegida con su plano, **Velocidad**, **Rumbo**, último ping y **Paradas de la ruta**, refresco cada 30 s con **Actualizar** y **Siguiendo en vivo**, **Abrir en Sala de despacho**, y qué llegará con la app del chofer.
28. [F-F1 — Campos personalizados](frontend/ff1-campos-personalizados.md): Análisis → **Campos personalizados**: entidades con contador, tabla con **Incluir inactivos**, **Nuevo campo** (los 8 tipos, clave, etiquetas es/en, validación según el tipo, valor por defecto, Requerido, Único, Mostrar en listados, Orden), **Lista de valores** con **Nueva lista…**, **Editar**, **Desactivar** y **Reactivar**, y los mensajes del servidor. Capturas `ff1-*`.
29. [F-F2 — Vistas e informes](frontend/ff2-vistas.md): Análisis → **Vistas e informes**: galería con un panel por fuente de datos (informes **Por defecto** y de usuarios, **+** para **Nueva vista**), resultado con rango de fechas, búsqueda, orden, totales y **Exportar**, constructor (nombre, fuentes combinadas, columnas con campos personalizados, filtros con 16 operadores, agrupar por varios campos con agregados y totales, orden, visibilidad y personas con las que se comparte, vista previa con datos reales), **Editar**, **Eliminar** y los mensajes del servidor. La sección «Lote F-F2» del FAQ recoge cada mensaje.
F-A3. [F-A3 — Usuarios de portal y cotizador del cliente](frontend/fa3-portal-cotizador.md): en la ficha del cliente, el panel **Usuarios de portal** (**Invitar usuario**, **Reenviar invitación**, **Suspender**,
   **Reactivar**, **Dar de baja** y **Volver a invitar**, con estatus Invitado, Activo, Suspendido e Inhabilitado; permiso `portalusers.manage` y módulo Portal de clientes) y la pestaña **Cotizador** de
   Contratos (líneas de servicio, paquete y piezas, monto COD y fecha; desglose con tarifa base, piezas extra, despacho, COD y total, y de dónde salió cada monto; `contracts.read`). Todos los mensajes del
   servidor con qué hacer. Capturas `fa3-*`.
F-G2. [F-G2 — Labels y documentos](frontend/fg2-labels-y-documentos.md): en **Órdenes** la columna **Elegir**, **Imprimir label** (marcadas), **Todos los labels**
   (todo lo filtrado), **Waybill summary** y **Packing list**; **Imprimir label** en la ficha; **Label al guardar** en la entrada rápida y detallada (un label por pieza con el
   número de su paquete); en **Escaneo** el **Informe de faltantes** y el escaneo del número de paquete. Capturas `fg2-*`.
F-G1. [F-G1 — Impresoras y labels](frontend/fg1-impresoras.md): Sistema → **Impresoras y labels** (`printers.manage`): **Esta computadora** (QZ Tray conectado o no
   detectado, **Detectar impresoras de esta computadora**, **Instalar QZ Tray**), **Esta estación — labels / documentos** (impresora, impresora de esta computadora,
   template o formato Carta, **Imprimir al guardar**, **Confirmar antes**, **Prueba** con vista y **Descargar PDF**, **Guardar** en este navegador), **Construir el label**
   (9 elementos, posición, tamaño, como código de barras, vista previa en vivo, plantillas nueva/duplicar/predeterminada/desactivar, **Actualizar construcción del label**),
   **Imprimir labels directo a la impresora** de la compañía e **Impresoras de la compañía** (alta y edición, predeterminada, desactivar y reactivar). Capturas `fg1-*`.

13. [13 — Trabajos programados](13-trabajos-programados.md): Lote 50 (P2.2, 2026-10-14) — **tareas automáticas por compañía** (servicio propio, sin Hangfire): interruptor, horario (cada cierto tiempo de 1 minuto a 7 días, o todos los días a una hora), **Ejecutar ahora**, historial y reintentos (1, 2 y 5 minutos); tres trabajos de fábrica (limpieza del historial, revisión diaria de inventario y uno de prueba), permiso `jobs.manage`, mensajes 400/404/409 y datos para soporte.

14. [14 — Avisos (notificaciones)](14-avisos.md): Lote 51 (P2.1, 2026-10-14) — **motor de avisos**: reglas por compañía (evento + canales EMAIL/SMS/APP/PUSH con plantilla es/en y `{variables}` + destinatarios por rol, usuario, correo o teléfono), cola que se escribe en la misma transacción de la operación y se procesa con reintentos (1, 5 y 30 minutos), registro idempotente de cada envío, bandeja del usuario con silenciar eventos opcionales, canales SMS y push «no configurados» (sin proveedor), evento de prueba, permiso `notifications.manage`, mensajes 400/404/409 y datos para soporte.
   **Lote 243 (2026-11-25, §3.1 bis):** el correo con la orden de venta completa al solicitarla (tabla de líneas con piezas de kits, IVU por componente, total, firma adjunta), versión del personal y copia al cliente; destinatarios «del evento» (Vendedor de la orden, Cliente de la orden); variable bloque `{orderDetail}`; vista previa sin enviar; el correo sale una vez por orden; buzón local (Mailpit) en desarrollo.

15. [15 — Mensajería interna](15-mensajeria.md): Lote 53 (P2.1, 2026-10-15) — **hilos de mensajes** entre personas de la compañía (entre dos, único por pareja; grupos de varias personas o de un rol «en foto»), se contestan y el hilo se conserva; entrega **en vivo** (SignalR) y, sin sesión, queda pendiente; **no leídos**, silenciar, salirse de un grupo, **presencia «en línea»**; permiso `messages.use` en todos los roles existentes (los roles nuevos y los del portal de clientes no lo reciben por omisión), mensajes 400/403/404/409 y datos para soporte (WebSockets, una sola instancia).

18. [18 — Órdenes de venta](18-ordenes-de-venta.md): Lotes 57 a 62 (2026-10-15) — **partes S1 y S2 (servidor)**: la orden de venta (OV-#####) que viaja de Ventas a Almacén; borrador con precio de venta (cambiarlo exige `sales.price`) e impuesto copiado en cada línea; **solicitar = validar y reservar en la misma transacción**, faltante pedido/disponible/faltante, backorder, crédito del cliente, cancelar libera lo reservado, modificar una línea y **backorders** (ver, surtir, cerrar con faltante) y **despachar contra la orden** (consume la reserva, baja el inventario, recolección enlazada, por partes, orden parcial/despachada/cancelada sola), **entrega** (orden de transporte enlazada) y **deshacer un despacho** (vuelve a reservar y reabre la orden); permisos `sales.*`, rol Ventas y módulo SALES_ORDERS; mensajes 400/403/404/409/422 y datos para soporte; Lote 65: **despachar en el aparato** (lista, escaneo, despacho guiado por posición, Retiro / Entrega / Después, cola sin señal); Lote 66: **avisos de ventas** (solicitada, despachada, cancelada, crédito por autorizar, backorder que ya se puede surtir) y el trabajo `SALES_BACKORDER_SCAN`; Lote 67: **análisis de órdenes de venta** (fuentes SALES_ORDER y SALES_ORDER_LINE, indicadores, gráfico, vistas y el aviso de backorder por surtir en el Pulso). Lotes 231 y 232: en §17, **kit de oferta** (piezas debajo, sustitución y «Ajustable al pedir», solo si está en una oferta vigente) frente a **kit armado** (un producto normal con su existencia; sin existencia, backorder). Lote 230: **cambiar una pieza de un kit de oferta al pedir** por otra de la misma categoría exacta, el mismo precio de venta y la misma cantidad, sin permiso aparte ([18 §17.1](18-ordenes-de-venta.md#171-cambiar-una-pieza-del-kit-al-pedir-lote-230)); Lote 229: precio de la línea con ofertas y avisos de precio ([18 §17.2](18-ordenes-de-venta.md#172-precio-de-la-línea-ofertas-y-avisos-lote-229)).
   **Lote 243 (2026-11-25, sección 29):** correo con la orden completa al solicitarla; se enciende en la regla de aviso, sin interruptor en Ajustes → Ventas.
   **Pedido de vendedores (Lotes 221–226, 2026-11-07, secciones 18 a 23):** urgente, entrega o recogido, forma de pago prellenada con la del cliente y su marca «cambió», cargo de envío (compañía y cliente), consignación, firma de quien autoriza, pedido de un cliente nuevo que espera aprobación, avisos, panel Ventas del Pulso, fuente «Ventas (lo vendido)» y Ajustes → Operación → Ventas.

17. [17 — Impuestos (IVU)](17-impuestos.md): Lote 55 (2026-10-15) — mecanismo completo de impuestos **como configuración**: tasas con vigencia y componentes (no se editan: se cierra y se crea otra), reglas de la compañía (precio con impuesto incluido, redondeo por línea o documento, tasa por omisión, cargos gravables), categoría de impuesto del producto, exenciones de clientes con certificado y cálculo (simulador) con la copia de la tasa por línea; permiso `tax.manage` solo para el Admin de compañía y módulo TAX; mensajes 400/403/404/409 y datos para soporte. **Lote 237**: la exención del cliente tiene alcance (todo el impuesto o solo algunos componentes, p. ej. la municipal del IVU) y la categoría de impuesto del producto también se cambia en el editor de producto de Almacén.

16. [16 — Enviar avisos](16-enviar-avisos.md): Lote 54 (2026-10-15) — **avisos manuales**: quien tiene `notifications.send` envía un aviso a personas, a roles o a **todas** las personas de la compañía; llega a la campanita («De Ana»), en vivo si tiene Teikem abierto, y **no se responde**; historial con a quién se envió y cuántas personas lo leyeron; permiso solo para el Admin de compañía (el administrador lo asigna), mensajes 400/403 y datos para soporte.

L80. [L80 — Notas de crédito](frontend/l80-notas-de-credito.md): Facturación → **Notas de crédito** y la ficha de la factura: lista, **crear** (sobre una factura con sus líneas y ajuste de precio, o libre), **aprobar** con reautenticación, **aplicar** a facturas abiertas con topes y **anular** con motivo; saldo a favor en Cobros y el estado de cuenta; escritorio y móvil.

L78. [L78 — Exportar a contabilidad](frontend/l78-exportacion.md): en la corrida aprobada o exportada (`billing.export`): selector de **plantilla**, **Configurar…** (formato, delimitador, fecha, encabezado y las columnas en orden con su encabezado propio; guardar, guardar como nueva, desactivar), **vista previa** del archivo y **descarga** que marca la corrida como exportada; escritorio y móvil.

L76. [L76 — Cobros](frontend/l76-cobros.md): Contabilidad → **Facturación → Cobros** y la ficha de la factura: **pagos** (registrar con validación y tope del saldo, anular con motivo y reautenticación), **cuentas por cobrar** por cliente con la antigüedad en cinco columnas y el **estado de cuenta** con saldo corrido; escritorio y móvil.

L73. [L73 — Facturación](frontend/l73-facturacion.md): Dinero → **Facturación** (`billing.view`): corridas (nueva, revisar, aprobar con reautenticación, cancelar), facturas (ajustar una línea con motivo, anular) y ajustes de la base de facturación y del vencimiento; escritorio y móvil.

L63. [L63 — Despachar contra una orden de venta](frontend/l63-despachar-orden-de-venta.md): en la ventana de la orden solicitada, **Despachar** (por partes, hasta lo reservado), la pregunta «¿qué sigue?» (retiro / entrega / después), la entrega con el formulario del empaque (cliente y consignatario de la orden) y la tabla de despachos. Capturas `l63-*`.

L60. [L60 — Órdenes de venta](frontend/l60-ordenes-de-venta.md): Operación → **Órdenes de venta** (pestañas Órdenes y Backorders): armar el borrador con precio e impuesto, **Solicitar…** con la comprobación de inventario y crédito (diálogo pedido / disponible / faltante, reservar lo disponible y dejar el resto en backorder, autorizar crédito excedido), orden solicitada (cambiar cantidad, cancelar liberando lo reservado) y backorders (surtir, surtir todo, cerrar con faltante). Capturas `l60-*`.

L56. [L56 — Impuestos](frontend/l56-impuestos.md): Contabilidad → **Impuestos** (cinco pestañas): tasas con vigencia y componentes (cerrar y crear la nueva desde la anterior), reglas de la compañía, categoría de impuesto de los productos, exenciones de clientes con certificado y **simulador** de cálculo. Capturas `l56-*`.

L54. [L54 — Enviar avisos](frontend/l54-enviar-avisos.md): Sistema → **Enviar avisos**: buscador de personas y roles con **Seleccionar todo (N)** (solo lo filtrado), enviar a todos con confirmación, historial con leídos. Capturas `l54-*`.

L53. [L53 — Mensajes](frontend/l53-mensajes.md): pantalla de chat (lista de conversaciones, burbujas, escribir con Enter, personas del grupo), **Nuevo mensaje** (buscador de nombre y correo, varias personas o un rol) y **Kemi** («Te llegó un mensaje de… → Ver», «Enviar un mensaje a…», «Mis mensajes»). Capturas `l53-*`.

L52. [L52 — Reglas de aviso, campanita y Kemi](frontend/l52-avisos-y-kemi.md): Sistema → **Reglas de aviso** (`notifications.manage`): reglas con evento, canales (Correo/SMS/Campanita/Push, los no configurados apagados con su explicación) con plantilla es/en y fichas de {variables}, destinatarios por rol, **usuario con buscador de nombre y correo**, correo o teléfono, **Enviar prueba**, **Registro** con filtros y **Disparar aviso de prueba**; la **campanita** de la cabecera (contador, lista, marcar leído, silenciar opcionales) y **Kemi** (globo «Te llegó un aviso → Ver», opciones, dormir en la cabecera y despertar). Capturas `l52-*`.

L50. [L50 — Trabajos programados](frontend/l50-trabajos-programados.md): Sistema → **Trabajos programados** (`jobs.manage`): lista con horario, próxima corrida y último resultado, **Ejecutar ahora**, **Cambiar horario** e **Historial**. Capturas `l50-*`.

## Preguntas frecuentes

Ver [faq.md](faq.md) para las preguntas y mensajes de error acumulados de cada lote. La sección "Lote 11" recoge los mensajes nuevos de Almacén (cupo, ocupación, código de zona, lista de
ciudades, exportación) y las preguntas sobre "sin cupo configurado", exportar tablas, ciudades en mayúsculas y por qué el
código y la zona de una posición no cambian. La sección "Lote 27" recoge los mensajes de las rentas (alta, equipos, tarifa, programar, despachar, extender y cancelar) y de una serie en renta, y las
preguntas sobre por qué el en mano no baja al despachar, dónde ver lo rentado, qué es una renta vencida, si la tarifa se cobra y si una extensión necesita
aprobación. La sección "Lote 28" recoge los mensajes de la devolución de renta, del proceso del equipo devuelto y del conteo con equipos en renta
(D7), y las preguntas sobre por qué un equipo devuelto sigue "No disponible", devolver solo una parte o a otro almacén, quitar pasos del
proceso y qué pasa con un equipo dado de baja. La sección "Lote 29" recoge los 404 de los reportes de rentas (sin `rental.view` o con el módulo
apagado) y las preguntas sobre dónde ver las rentas que vencen, por qué una Programada aparece vencida, el día de la compañía y el aviso
`RENTAL_DUE` mientras llegan las pantallas. La sección "Lote F17" recoge los mensajes que las pantallas de Rentas y "Convertir a serie" revisan antes de enviar (el mismo texto del
servidor), los propios de la web (almacén de origen, serie ya elegida o no disponible, tope de 200 equipos) y preguntas sobre el selector
de equipos, "vencida" y la conversión neta cero. La sección "Lote F18" recoge los mensajes de Registrar devolución y de la cola de proceso
(los que la web revisa antes de enviar, los del servidor que se ven ahí y la confirmación de la baja) y preguntas sobre la devolución
parcial, el equipo "No disponible" después de devolverlo y los indicadores de rentas en el Pulso. La sección "Lote 30" recoge el error de configuración `products.trackingType`, las tres
advertencias de seguimiento de la migración y las preguntas sobre si se pueden traer las series de Depot, por qué un producto marcado de
serie quedó sin seguimiento y si conviene recrear la base para esto. La sección "Lote 12" recoge los mensajes de marca y modelo, del ajuste con
nota, del teléfono de proveedor, de la orden de compra, del cupo en bloque y de los reportes PDF, y las preguntas sobre el
reporte de inventario (productos con 0, valor "—"), el reporte de ajustes (saldos iniciales), el origen del cupo de las
posiciones y cómo corregirlo en bloque. La sección "Lote 13" recoge los mensajes del ciclo de estatus del recibo, del encabezado
editable, del esperado en ciegos, de los filtros de recibos y avisos, los mensajes que solo se ven en las pantallas de Recibo y de
Recolección y empaque, y las preguntas sobre Discrepancia, qué entra al inventario con una diferencia, cómo editar el encabezado, la
barra 60/40, dónde quedó la cola de acomodo y por qué "Unidades totales" cuenta solo productos activos. La sección "Lote 14" recoge los mensajes del Kárdex (dirección, dueño, detalle
del movimiento), de los descuadres (acción, nota, ya cerrado, total del producto, Kárdex negativo o menor que lo reservado, revisión
simultánea), de "Conteo de lo cambiado" (31 días, sin movimientos, conteos pendientes, más de 200 posiciones), de los estatus del conteo y del
permiso `pulse.attention`; los mensajes que solo se ven en pantalla (ajuste Subir/Bajar, escáner del conteo, botón Confirmar apagado,
revisión automática); y las preguntas sobre qué es un descuadre y por qué un ajuste no lo arregla, qué cuenta "lo cambiado", por qué un
conteo dice Diferencia, dónde quedó "Ajustes de inventario" y por qué no se ve "Necesita tu atención". La sección "Lote 15" recoge el mensaje nuevo (`Los días deben estar entre 1 y 14.`), los que solo se ven en pantalla
(confirmación de borrar un gráfico de la compañía, gráficos sin datos, "…" y "—") y las preguntas sobre por qué el Kárdex suma distinto que las
tarjetas de la franja, por qué aparece "Otras", por qué un indicador de "últimos 7 días" dio distinto (días de Puerto Rico), cómo quitar la
franja fija, si vuelve un gráfico de la compañía borrado, por qué la salida de un día sale negativa y por qué no se ve la franja. La sección "Lote 16" recoge los mensajes del recibo directo (modo de recepción desconocido, falta la posición destino, zona de recepción
o de cruce, posición que no existe, id y código a la vez, mismo producto con dos destinos, posición o zona desactivada, modo de la configuración de migración), los que solo se ven en pantalla y en la app
(falta la posición destino, excede el cupo, sugerida, posiciones del aparato) y las preguntas sobre cómo poner un almacén en directo, qué pasa con los recibos abiertos, si se puede pasar del cupo, por
qué la pistola no deja enviar, por qué los números llevan coma, por qué el PDF dice "Sin filtros" y cómo abrir las fechas del Excel. La sección "Lote F9" recoge los mensajes de la pantalla Ajustes
de la compañía (feriados, días laborables, separadores, colores de la marca, máximo de paradas, teléfono) y las preguntas sobre por qué
cambió el formato de las fechas y la hora, cómo volver a día/mes/año, qué pasa con los teléfonos guardados y por qué US no cambia la hora. La sección "Lote F10" recoge los mensajes de las sesiones de la compañía (sesión
actual, sesión no encontrada, reautenticación, 403 sin `admin.users`), los de la política y la exportación que solo se ven en pantalla, y las
preguntas sobre Evento/Alerta, el total que cambiaba al paginar, la búsqueda, la IP como ubicación, por qué revocar una sesión puede cerrar todas
y qué hace "Cerrar las demás sesiones". La sección "Lote 19" recoge los mensajes de la marca (tamaño, JSON, campos desconocidos, colores de estado, tipos,
hexadecimales, tema inexistente, contraste y matiz), los de los logos (ranura, archivo, 413, 415, imagen dañada y cada motivo por el que un SVG se rechaza) y el 409 del
feriado repetido, y las preguntas sobre cuándo se guardan los logos, qué variante se usa en cada tema y por qué la barra colapsada puede seguir mostrando el símbolo de Teikem. La sección "Lote F12" recoge los mensajes que se ven en la pantalla de revisión del conteo (reservado, conflicto al confirmar,
conteo ya reconciliado, posición ya confirmada), los que solo se ven en pantalla y las preguntas sobre qué cierra "Cerrar los que
cuadran", por qué una corrección no mueve inventario y la diferencia entre Varianza y Ajuste. La sección "Productos por posición" recoge los mensajes del informe (más de 200 posiciones por consulta, almacén no encontrado, los avisos del modal) y las preguntas sobre qué código lleva cada producto, cómo imprimir un pasillo, por qué el papel no se desactualiza y por qué Exportar trae todo lo filtrado. La sección "Lote F-A2" recoge los mensajes de los contratos del cliente (datos, `rowVersion`, modelo de facturación, despacho y COD, estatus, SLA, tarifas por servicio y pieza extra, tramos y servicios especiales) y las preguntas sobre permisos, `canEdit`, historial de tarifas y por qué un contrato no se puede activar. La sección "Lote F-A1" recoge los mensajes de Clientes (código duplicado, nombre, límite de crédito, `rowVersion`, punto de recogido, teléfonos y correos, personas de contacto, patrones de numeración y reglas de estatus) y las preguntas sobre permisos, bajas, dirección, SLA y la diferencia entre estatus y baja.
20. [20 — Devoluciones de venta](20-devoluciones-de-venta.md): Lote 81 (P6, 2026-10-16) — la **devolución** (DV-#####) de una orden de venta despachada: pedir (tope de lo despachado y ventana de días), autorizar, rechazar, cancelar, **recibir** en partes con lo bueno y lo dañado (recibo tipo RETURN, inventario y daños) y **acreditar** con notas de crédito; permisos `sales.return` y `sales.return.authorize`.
21. [21 — COD: cobro contra entrega y reconciliación](21-cod.md): Lote 84 (P8, 2026-10-17) — el **cobro** del COD (parciales; la orden pasa de Por cobrar a Parcial y Cobrado) y la **reconciliación** por códigos (el número de factura u orden leído de las hojas escaneadas o escrito a mano; vista previa, resultados tipados, corridas guardadas y desambiguación por cliente); la **remesa al cliente** (Lote 86: bruto, comisión y neto, aprobación con reautenticación, remitir y exportar con plantillas); permisos `cod.view`, `cod.collect`, `cod.reconcile` y `cod.remit`.
22. [22 — Liquidación a choferes](22-liquidacion-choferes.md): Lotes 93 a 96 (P9, 2026-10-17) — los **intentos de entrega** (una fila por intento, con chofer, resultado y razón de fallo; nacen del estatus de la orden o se registran a mano), la fuente de verdad del pago, y la **liquidación** (LIQ-#####: entregas con intentos y viajes, fórmula y montos congelados, ajuste por línea, generar → revisar → aprobar con reautenticación; cancelar; exportar con plantillas del alcance `DRIVER_SETTLEMENT`) y su **pantalla** (Contabilidad → Liquidación a choferes); permisos `driverpay.view`, `driverpay.manage`, `driverpay.approve` y `driverpay.export`.
23. [23 — Avisos al cliente](23-avisos-al-cliente.md): Lote 98 (P10, 2026-10-17) — resúmenes al **cliente** (no al consignatario): recogido, salió a entrega, entregado, COD procesado y factura emitida; **la compañía los configura por cliente y por canal** (correo, bandeja del portal, SMS), todo apagado por omisión; un resumen por cliente y ruta, reintentos y registro de envíos; permisos `clients.read` y `clients.update`.
24. [24 — Documento legal](24-documento-legal.md): Lote 99 (portal de clientes, 2026-10-17) — **un solo documento** de política de privacidad y términos de uso para toda la plataforma, versionado; se acepta en el primer ingreso (botón solo al llegar al final del texto) y cada vez que cambie; lista de quién aceptó y quién no en Seguridad y auditoría; datos del operador en `Legal:*`.
25. [25 — Acceso seguro](25-acceso-seguro.md): Lote 100 (portal de clientes, 2026-10-17) — **bloqueo de cuenta con espera que crece** (1, 5, 15 y 60 min; sin enumeración de usuarios; aviso por correo; tope por IP en el login) y **computadoras de confianza** (una computadora nueva se confirma por correo y queda de confianza 30 días sin uso; se ven y se quitan en Mi cuenta); apagado por omisión hasta que el correo esté andando.
26. [26 — Portal del cliente: acceso y aislamiento](26-portal-acceso.md): Lote 101 (portal de clientes, 2026-10-17) — login propio del portal (separado del staff), computadora de confianza siempre, MFA obligatorio recordado 30 días por computadora, «No confiar en esta computadora», reto anti-robot (Turnstile) tras 3 fallos, sesión ligada a un cliente (`cid`) con segundo filtro de datos, rutas del staff cerradas al portal, y lecturas `/portal/me` y `/portal/orders`.
27. [27 — App del cliente](27-app-cliente.md): Lote 102 (portal de clientes, 2026-10-17) — `app-cliente` (Expo, web instalable y móvil): entrar con la casilla «No confiar» recordada, confirmar la computadora, MFA, documento legal, inicio, órdenes, ficha con seguimiento, avisos y ajustes; **Abrir con huella** en el teléfono; ver también [las pantallas](frontend/l102-app-cliente.md).
28. [28 — «¿Cómo va mi orden?» y la barra de progreso](28-como-va-mi-orden.md): Lote 103 (portal de clientes, 2026-10-17) — la **barra de progreso** con tantas etapas como estatus tiene el camino normal de la compañía (en la lista, la ficha y la página pública) y la **página pública** por número de conduce que muestra solo el avance (sin nombres ni direcciones); la compañía la enciende en Ajustes con su identificador; tope de consultas por IP; ver también [las pantallas](frontend/l103-como-va-mi-orden.md).
19. [19 — Facturación](19-facturacion.md): Lotes 72, 74, 75, 77 (P5) y 79 (P6, 2026-10-16) — **notas de crédito** (sobre una factura con tope de lo facturado y de lo ya acreditado, libres para facturas externas; borrador → aprobada con AAL2 → aplicada a facturas; saldo a favor en el estado de cuenta), **exportación a contabilidad con plantillas** (CSV o TXT, delimitador, fecha, encabezado y columnas configurables; vista previa; reproducible; marca la corrida como exportada), **pagos** (parcial o total, anular con motivo), **estado de cuenta** del cliente con saldo corrido y antigüedad, **cuentas por cobrar** y el trabajo de facturas vencidas; **flete de las órdenes de transporte** según el modelo de cobro del contrato (desglose por concepto con su tarifa, nunca dos veces) y, del Lote 72, **corridas de facturación** (generar → revisar → aprobar con AAL2 → cancelar), facturas de la **venta de producto** de las órdenes de venta con la copia del impuesto, **nunca dos veces** (bloqueo de las líneas, probado con corridas simultáneas), base **al despachar o al entregar**, ajuste manual con motivo y anular una factura; permiso `billing.view` y contador FAC-#####.
   **Pedido de vendedores (Lotes 222 y 224, 2026-11-07):** el cargo de envío como línea de la factura (sección 2) y la **consignación** — pestaña Consignación de Facturación: pagos parciales o totales, saldo (dejado − devuelto − pagado), anular un pago y el reporte «Consignado por cliente» (sección 4e).
L82. [L82 — Devoluciones de venta](frontend/l82-devoluciones.md): Órdenes de venta → **Devoluciones** y el botón **Pedir devolución** en la ficha de la orden: lista y filtro, **pedir** (tope de lo devolvible, kits y series bloqueados, ventana de días), **autorizar/rechazar/cancelar**, **recibir** lo bueno y lo dañado, **acreditar** (notas en borrador) y la ventana editable; escritorio y móvil.
L85. [L85 — COD: cobro y reconciliación con hojas escaneadas](frontend/l85-cod.md): Contabilidad → Procesar entregas: lista de **órdenes con COD**, ficha y **registro de cobros** (parciales, cheque con su número), **Reconciliar** subiendo hojas escaneadas (PDF e imágenes: el navegador lee el código de barras con el número de la factura; los archivos no se suben), códigos a mano, **vista previa**, cuadrar y **corridas**; escritorio y móvil.
L87. [L87 — Remesas COD al cliente](frontend/l87-remesas.md): Contabilidad → Procesar entregas → **Remesas**: lista, **nueva remesa** (cliente, período y comisión; se ven los cobros cuadrados que entrarían y de dónde sale la comisión), ficha con **cuadrar → aprobar (reautenticación) → remitir**, cancelar, **exportar** con plantilla y la **comisión por omisión** de la compañía; escritorio y móvil.
L88. [L88 — Los dos ríos del Pulso](frontend/l88-rios.md): Pulso del día → **Paquetes en la calle** (Entrada, En almacén, Por despachar sin chofer, En ruta, Entregado hoy) y **Dinero COD** (Por cobrar, Cobrado, Cuadrado, Remesa lista), con barritas de 7 días y enlaces a donde se atiende cada tarjeta; permisos `pulse.orders` y `pulse.cod`; escritorio y móvil.
L89. [L89 — Radar de envíos abiertos y avisos de operación](frontend/l89-radar.md): Pulso del día → **Radar** (cuántas órdenes abiertas, grupos por pueblo o cliente con enlace a Órdenes filtrado, búsqueda por factura, orden, empaque o consignatario) y los avisos **órdenes sin chofer** y **COD sin cuadrar** de «Necesita tu atención»; escritorio y móvil.
29. [29 — Mensajes con el equipo de servicio al cliente](29-mensajes-con-el-cliente.md): Lote 104 (portal de clientes, 2026-10-17) — una conversación por persona del cliente con el equipo de servicio al cliente (designado por cliente o, sin equipo, quien tenga `clientmessages.reply`); el equipo puede escribirle primero a una persona desde el expediente; pestaña «Mensajes» en la app del cliente y bandeja «Mensajes de clientes» en la web; tope de 30 por hora.
30. [30 — Nueva orden desde el portal del cliente](30-nueva-orden-del-cliente.md): Lote 105 (2026-10-17) y **Lote 213 (2026-10-23)** — las personas del cliente con rol administrador u operador crean envíos desde la app con **los mismos campos que la web de la compañía** (servicio, fechas lista y límite, números si el cliente los asigna, consignatario con autocompletar y datos de solo lectura, tipo de paquete, COD, notas); **rápida** (web ancha, toda con el teclado) y **detallada** (web y celular, con ticket); entran directo al flujo normal; el cliente sale de la sesión; solo consulta no puede. Pantallas con capturas: [frontend/l213-portal-cliente.md](frontend/l213-portal-cliente.md).
31. [31 — Piezas faltantes y reclamaciones](31-reclamaciones.md): Lote 111 (2026-10-18) — el camino de una pieza faltante (Por verificar → Perdido → Reclamada → Resuelta), la reclamación REC-##### con orden, piezas, descripción, valor declarado y notas, resolverla (pagada con monto, rechazada o cerrada) y qué pasa cuando una pieza aparece en la estación de escaneo; permisos `claims.view` y `claims.manage`.
32. [32 — Devolución de órdenes](32-devolucion.md): Lote 112 (2026-10-18) — devolver una orden que no se pudo entregar: queda «Devuelta» (final) y se crea la orden de vuelta (recogido y entrega al revés) con las piezas que se devuelven, desde el botón de la ficha o escaneando «Devolver»; permiso `orders.return`; cierre del conteo con la lista de lo no devuelto.
33. [33 — Tipo de servicio «Pick up»](33-pick-up.md): Lote 114 (2026-10-18) — recojo y traigo: Sometido → Recogido → En almacén (final), sin ruta ni chofer; marcas «Pick up» y «Facturable» del tipo de servicio (Listas → Ajustar); un pick up facturable se cobra al llegar a En almacén.
34. [34 — Avisos al consignatario](34-avisos-al-consignatario.md): Lote 116 (2026-10-18) — el cliente prende el aviso y marca a cada consignatario (advertencia + bitácora + aviso de alta); correo con enlace de seguimiento por token cuando la orden sale En ruta, en intento fallido y en los estatus finales; baja definitiva del consignatario.
L111. [L111 — Reclamaciones (web del personal)](frontend/l111-reclamaciones.md): por verificar, marcar perdidas, crear la reclamación y resolverla; con capturas.
L112. [L112 y L113 — Devolución y devolver tras N intentos (web del personal)](frontend/l112-devolucion.md): la sugerencia en la ficha, el ajuste de la compañía, devolver una orden, el caso sin dirección y la orden de vuelta; con capturas.
L114. [L114 — Tipo de servicio «Pick up» (web del personal)](frontend/l114-pick-up.md): las marcas «Pick up» y «Facturable» y una orden que termina En almacén sin ruta; con capturas.
L115. [L115 — Cargo por devolución (web del personal)](frontend/l115-cargo-devolucion.md): los tres modos en el contrato y el cargo al devolver; con capturas.
L116. [L116 — Avisos al consignatario (app del cliente)](frontend/l116-avisos-consignatario.md): marcar a cada consignatario con la advertencia, el seguimiento público por enlace con token y la página de baja; con capturas.
L117. [L117 — Acceso del consignatario (app del cliente)](frontend/l117-acceso-consignatario.md): el cliente da acceso a un consignatario y lee y contesta sus mensajes; el consignatario ve sus avisos, sus envíos (solo lectura), le escribe a su cliente y apaga los avisos; con capturas.
35. [35 — Acceso del consignatario](35-acceso-del-consignatario.md): Lote 117 (2026-10-18) — el cliente le da acceso a un consignatario por invitación a un correo (enlace de 48 h, un solo uso); el consignatario entra sin MFA (contraseña + computadora de confianza) a su propio espacio: perfil (apaga y vuelve a prender los avisos que apagó él), bandeja de lo que se le avisó y mensajes con su cliente (117b); solo ve lo suyo.
L118. [L118 — Registrar la entrega desde la web (web del personal)](frontend/l118-registrar-entrega.md): el botón «Registrar entrega», el diálogo con la firma automática y el comprobante en la ficha; con capturas.
36. [36 — Registrar la entrega desde la web](36-registrar-entrega-web.md): Lote 118 (2026-10-18) — la orden pasa a Entregada con un comprobante firmado automáticamente por el usuario (permiso `orders.deliver`); la ubicación se busca aparte con Google, un solo intento de 30 s; sin fotos todavía.
L119. [L119 — Portal del cliente: comprobante, facturas, mis avisos y consignatarios (app del cliente)](frontend/l119-portal-facturas-avisos.md): el comprobante de entrega en la ficha, las facturas de solo lectura, las preferencias de aviso y la lista de consignatarios; con capturas.
37. [37 — Portal del cliente: facturas, mis avisos, comprobante de entrega y consignatarios](37-portal-facturas-avisos-comprobante.md): Lote 119 (2026-10-18) — facturas del cliente en su portal (solo lectura), preferencias de aviso por persona (la compañía manda; la persona apaga), el comprobante de entrega sin el nombre del usuario y la lista de consignatarios.
L120. [L120 — Portal del cliente: indicadores, mi perfil y mi contraseña (app del cliente)](frontend/l120-perfil-indicadores.md): los indicadores del Inicio, mi perfil con los datos de mi empresa en solo lectura y el cambio de contraseña; con capturas.
L121. [L121 — Roles y usuarios: pestañas Clientes y Consignatarios (web del personal)](frontend/l121-usuarios-portal.md): las personas de portal y los accesos de consignatarios de la compañía, con su tipo y sus acciones; con capturas.
L126. [L126 — Procesar entregas: la factura del cliente (web del personal)](frontend/l126-procesar-factura.md): el selector «¿Qué vas a subir?», la vista previa con el tipo de cada hoja, la advertencia del modo, la corrida y la ficha de la orden; con capturas.
38. [38 — Almacén de archivos: firma, fotos y documentos](38-almacen-de-archivos.md): Lote 127 (2026-10-18) — archivos cifrados por compañía con la referencia en la base; primer uso, el comprobante de entrega.
L127. [L127 — Comprobante de entrega: firma y fotos (web del personal)](frontend/l127-anejos-comprobante.md): miniaturas, agregar y quitar; con capturas.
L129. [L129 — Niveles de zona: Isla y Metro (web del personal)](frontend/l129-nivel-de-zona.md): niveles con chofer por omisión, zonas con nivel, ficha y filtros de órdenes; con capturas.
L130. [L130 — Campos personalizados en la búsqueda (web del personal)](frontend/l130-campos-en-busqueda.md): filtro del tipo del campo en las listas; con capturas.
L131. [L131 — Archivos con varias líneas por orden (web del personal)](frontend/l131-lineas-por-orden.md): reglas de línea de la plantilla de órdenes y vista previa con las líneas; con capturas.
39. [39 — Integraciones (carpeta y subida manual) y su bandeja](39-integraciones.md): Lote 132 (2026-10-19) — cuenta de servicio por integración con permisos por familia, corridas con hash de archivos, bandeja con corregir/reprocesar/descartar y avisos del sistema.
40. [40 — Avisos de salida](40-avisos-de-salida.md): Lote 143 (2026-10-20) — el dueño de la mercancía avisa qué quiere que el almacén saque; reserva en el acto, pendiente (backorder) que se reserva solo al entrar mercancía, despacho contra el aviso y deshacerlo.
L132. [L132 — Integraciones (web del personal)](frontend/l132-integraciones.md): lista, alta, historial, bandeja y corregir; con capturas.
L133. [L133 — Integración por correo (web del personal)](frontend/l133-correo.md): formulario del conector de correo; con captura.
L134. [L134 — Integraciones por SFTP y FTP (web del personal)](frontend/l134-sftp-ftp.md): lista y formulario del conector remoto; con capturas.
L135. [L135 — API para los clientes (web del personal)](frontend/l135-api-clientes.md): conector API, llaves con el secreto una sola vez y bitácora; con capturas.
L136. [L136 — Webhooks de salida y bandeja de salidas (web del personal)](frontend/l136-webhooks.md): gestión de webhooks, secreto una sola vez y salidas no entregadas; con capturas.
L137. [L137 — Formatos de archivo y salida de integraciones (web del personal)](frontend/l137-formatos.md): formato Excel/JSON/XML con mapeo por ruta (137a) e integraciones de salida por SFTP/FTP y API saliente con su bandeja (137b); con capturas.

> **Menú (2026-10-20, Lote 150):** Pulso del día va solo arriba; «Operación» ahora es **Transporte** (Envíos, Estación de escaneo, Sala de despacho, Monitoreo de ruta, Reclamaciones); **Ventas** y **Compras** están en Contabilidad; en Almacén, **Llegadas y salidas** reúne los avisos de llegada y de salida (antes pestañas de Recibo). El portal del cliente ya no aparece en el menú del personal.
41. [41 — Portal del cliente de almacén](41-portal-almacen.md): Lote 153 (2026-10-20) — existencias, productos, movimientos y valor del inventario del cliente (solo lectura); un acceso por compañía y cliente.
42. [42 — Búsqueda global («Buscar o ejecutar»)](42-busqueda-global.md): Lote 167 (2026-10-21) — la paleta busca registros por número o nombre (envíos, rutas, reclamaciones, clientes, almacenes, productos, documentos, facturas, teléfonos), abre solo con un resultado exacto y respeta permisos y módulos.
43. [43 — Contabilización de compras y de despachos](43-contabilizacion.md): Lote 181 (2026-10-21) — corridas CMP/DSP del costo congelado de lo propio que entró (recibos) y salió (despachos), generada → aceptada → exportada con la plantilla; lo de un cliente no se contabiliza.
L181. [L181 — Contabilización de compras y de despachos (web del personal)](frontend/l181-contabilizacion.md): la lista, «Generar corrida» con vista previa, la ficha, aceptar, exportar con la plantilla y cancelar; con capturas.
44. [44 — Recepción maestra («Recibir juntos»)](44-recepcion-maestra.md): Lotes 182-183 (2026-10-21) — varios avisos u órdenes de compra del mismo dueño y almacén que llegan juntos se abren y se confirman juntos (RCM-#####); cada documento conserva su recibo.
45. [45 — App móvil (chofer y personal)](45-app-movil.md): Lotes 213-217 (2026-10-24) — una sola app para choferes y personal; entra quien tiene `mobile.use` o es chofer; el inicio del personal muestra «Necesita tu atención» y el Pulso; «solo chofer» ve solo lo del chofer; Órdenes: buscar o escanear, ficha completa y completar como el chofer con `orders.deliver`; Lote 215: rutas de hoy y asignar en la calle con `trips.streetassign`; Lote 216: estación de escaneo de rutas con el Android con gatillo, que funciona sin señal (hasta 5000 envíos no completados); Lote 217: Clientes, Consignatarios y Almacén en consulta (solo lectura, con teléfonos, correos y mapas como enlaces; sin crédito, costos ni precios).
   **Lote 226 (2026-11-07, sección 2g):** Inicio → **Pedidos** (con `sales.create`): Mis pedidos y Nuevo pedido en cuatro pasos con firma y huella; el detalle está en el capítulo 48.
46. [46 — Kemi: la asistente de Teikem (web del personal y portal del cliente), con voz](46-kemi.md): Lote 218 (2026-10-24) — Kemi en el portal del cliente con las mismas funciones que en la web (globo del mensaje nuevo, panel, preguntar, dormir y arrastrar); hablarle con el micrófono (también en la web); un índice de ayuda por público (el cliente solo ve lo marcado `<!-- kemi:portal -->`); y un solo cerebro para la IA futura.
47. [47 — Listas de precios y ofertas](47-precios-y-ofertas.md): Lote 221 (2026-11-07), rehecho en el Lote 229 (2026-11-09) — el precio de lo que se vende sale de una oferta vigente, de una lista (del cliente o general) o del precio de venta del producto; desde el Lote 247 **gana siempre el precio más bajo** entre el del cliente, el de su cadena, la oferta y la lista general (capítulo 55); listas con vigencia, publicar, cruces, renglones y clientes (las listas no llevan ofertas); la **oferta es una entidad aparte** (nombre, foto, vigencia sin «hasta» = no vence, aplica a todos o a clientes escogidos, renglones con producto o kit existente o «Crear kit para esta oferta», borrador/publicar/desactivar) con sus **avisos de precio**; **kits de oferta con biblioteca** (Lote 231, 2026-11-10: se crean una vez, «Usar un kit anterior» con la composición en solo lectura y el precio editable —se sugiere el último— o «Crear un kit nuevo»; se venden solo mientras estén en una oferta publicada y vigente; un kit de venta permanente es una oferta sin fecha de fin; no aparecen en Productos e inventario); fotos (del renglón, del producto, de la primera pieza); el catálogo del pedido por marca; permiso `sales.pricelist`.
48. [48 — Pedido guiado (web y app móvil)](48-pedido-guiado.md): Lotes 223 y 226 (2026-11-07) — el pedido de vendedores en cuatro pasos (cliente, productos, entrega, autorización) que se guarda como borrador en cada paso; firma dibujada; «Enviar pedido» con contraseña (web) o huella (app); cliente nuevo como prospecto; Inicio → Pedidos en la app. Lotes 229 y 230: tarjetas de oferta con nombre y vigencia («Sin fecha de fin»), avisos de precio, foto en todo producto que la tenga y **«Cambiar»** en las piezas de un kit de oferta del carrito. Lotes 231 y 232: el kit de oferta sale solo como tarjeta y solo si está en una oferta vigente; el kit armado sale como un producto más. **Lote 238 (2026-11-11):** una sola forma de crear la orden con dos modos (Asistente / Formulario), recordado por persona en el servidor, con cambio de uno a otro mientras es borrador ([18 §27](18-ordenes-de-venta.md#27-modo-de-captura-asistente-o-formulario-lote-238)).
49. [49 — Facturas a QuickBooks (archivo IIF)](49-quickbooks.md): Lote 225 (2026-11-07) — pestaña QuickBooks de Órdenes de venta: facturas de venta por pasar, exportar el archivo IIF (clientes y productos nuevos, kits desglosados, IVU, términos), «¿Ya importaste estas N?», marcar a mano e histórico; Ajustes → Operación → QuickBooks; permisos `sales.quickbooks.*`.
50. [50 — Compañías enlazadas](50-companias-enlazadas.md): Lote 227 (2026-11-07) — una compañía despacha por otra como su cliente: proponer, aceptar (la otra, eligiendo su cliente), rechazar y terminar el enlace en Integraciones / API → «Compañías enlazadas»; la entrega de un despacho crea la orden de transporte en la compañía enlazada y trae de vuelta número, estatus y prueba de entrega; Reintentar y Revisar ahora; avisos; módulo `INTERCOMPANY` y permisos `intercompany.view` / `intercompany.manage`. En la orden de venta: [18 §24](18-ordenes-de-venta.md#24-entrega-por-la-compañía-enlazada-lote-227).
51. [51 — Análisis de ventas](51-analisis-de-ventas.md): Lote 241 (2026-11-12) — Análisis → Análisis de ventas: venta por representante y ruta contra la cuota con su conciliación, movimiento de productos (ABC, estado, promedios, cobertura, saldo proyectado, punto de reorden sugerido, tendencia, cliente principal), gráficos para presentar con «Imprimir presentación o guardar PDF» y exportar a Excel; puesta en marcha (rutas, representantes, clientes, líneas y marcas, cuotas, fecha de corte), importar el historial de QuickBooks con simulación, emparejar a mano y el comando `import-sales-history`; cifra «Venta del mes vs cuota» del Pulso; permisos `sales.analysis.view` / `sales.analysis.manage`. Panel «Representante de ventas» de la ficha: [02 §1.9](02-clientes-y-contratos.md#19-representante-de-ventas-en-la-ficha-lote-241).
52. [52 — Rutas de venta](52-rutas-de-venta.md): Lote 244 (2026-11-25) — una ruta de venta agrupa clientes y personas (un titular y apoyos, con historial: agregar, cerrar y anular); «Cadenas» es una ruta más; el representante exige usuario y queda de titular automático si su ruta no tiene; «Pasar rutas desde representantes» (con simulación); ficha del cliente con ruta propia o heredada y **vendedor preferido** (persona activa de la ruta del cliente; si deja de serlo, la ficha lo señala y no bloquea); **vendedor de la orden** (propuesto en el borrador, copia congelada al solicitar); cuota por ruta o por persona; análisis **«Por ruta»** (la vista por omisión; «Por representante» se conserva) con atribución y conciliación; fila «Ruta de venta sin titular» en «Necesita tu atención»; sin permisos nuevos (`sales.analysis.view` / `sales.analysis.manage`, `sales.create`).
53. [53 — Cadenas de clientes](53-cadenas.md): Lote 245 (2026-11-25) — una cadena (Walgreens, CVS…) agrupa clientes; un cliente pertenece a una sola cadena y una cadena no es una ruta de venta; Listas → Cadenas (lista y ficha: crear, editar, activar/desactivar con la guarda de «cero clientes activos»), agregar y quitar clientes, **alta masiva por nombre** («Agregar por nombre»: palabra completa, simulación con huella, excluir, mover, hasta 2000), panel «Cadena» de la ficha del cliente, filtro y columna «Cadena» en Clientes y en Órdenes de venta (la cadena actual del cliente), análisis **«Por cadena»** con conciliación y campo «Cadena» en Vistas, Gráficos e Indicadores; permiso `sales.chain` (ver con `sales.chain` / `clients.read` / `sales.view`), módulo `SALES_ORDERS`.
54. [54 — Compras: plantilla de importación e IIF a QuickBooks](54-compras-plantilla-quickbooks.md): Lote 246 (2026-11-25) — Compras → Importar con una **plantilla que define el usuario** (Sistema → Plantillas → «Órdenes de compra» o «Nueva plantilla» en el importador: proveedor, número de documento, fecha, SKU, cantidad y costo; las filas con el mismo número forman una orden; `BAD_VALUE`, `COST_CONFLICT` —el mismo SKU con costos distintos ahora bloquea—, no duplica por clave de importación ni lo que vuelve de QuickBooks, alta y envío en una sola operación); **origen** de la orden (Teikem, Excel / archivo, QuickBooks); **pasar las órdenes de compra a QuickBooks** con un archivo IIF (`PURCHORD`): exportar una, varias o todas, «¿Ya las importaste?» → «Sí, ya están» / «No pasó» / «Todavía no», marcar y quitar la marca, estados Por pasar / Exportada, por confirmar / En QuickBooks / Vino de QuickBooks / No se pasa, cuenta «Purchase Orders» en Ajustes; permiso `purchasing.quickbooks`, módulo `PURCHASING`. **El IIF de compras todavía no se probó contra un QuickBooks real.**
55. [55 — Precios especiales y ofertas por cliente y por cadena](55-precios-especiales-y-ofertas.md): Lote 247 (2026-11-26) — **gana siempre el precio más bajo** entre el precio del cliente, el de su cadena (si está activa), la oferta y la lista general (empate: cliente, cadena, oferta, general; el precio del producto no compite); panel **«Precios especiales»** en la ficha del cliente y de la cadena (producto o kit, precio **antes del IVU**, desde y hasta; «Se cobra hoy» con su origen; los de la cadena en solo lectura en la ficha del cliente; una lista dedicada oculta por dueño y vigencia); **cadenas en las listas de precios** y en las ofertas, con el interruptor «Ver también los precios especiales» y la lista dedicada bloqueada (422); **ofertas «Incluir» y «Excluir»** (clientes y cadenas; `ALL`/`INCLUDE`/`EXCLUDE`) y panel «Ofertas» de la cadena; el **origen del precio guardado en cada línea de la orden** (chip «Cadena X», «Precio especial», «Oferta X», «Precio manual»); aviso `SPECIAL_ABOVE_GENERAL` (también junto a cada línea de la ventana de la orden); el precio especial debe ser mayor que cero (400); agregar un precio a una lista dedicada en borrador la vuelve a publicar; el último cliente o cadena de una oferta «Incluir» no se quita (409); desactivar una cadena con precios u ofertas vigentes da 409; fuente de datos `SPECIAL_PRICE`; exenciones del IVU (estatal, municipal o total) se aplican después del precio; sin permisos ni estatus nuevos (`sales.view`, `sales.pricelist`), módulo `SALES_ORDERS`. Los avisos de precio, el nombre de la lista dedicada y la vigencia de la oferta se arman en la web en el idioma de la interfaz y con las fechas de la compañía (el servidor conserva el español como respaldo).
56. [56 — Documentos con vigencia, exención de IVU atada a su certificado y avisos de vencimiento](56-documentos-vigencia-ivu.md): Lote 248 (2026-11-26; Lote D del plan de Solutions) — **documentos del cliente con número y vigencia** («desde» y «hasta»; el «hasta» es obligatorio si el tipo «lleva vigencia»; estado calculado de la fecha: Vigente, Por vencer, Vencido, Renovado, Falta «hasta», Sin vigencia; edición con `rowVersion`); tipos nuevos de certificado de **exención de IVU estatal, municipal y total** con las marcas «Lleva vigencia» y «Es de impuestos» en Catálogos de valores; la **exención del cliente atada al documento que la respalda** (su número y su vigencia son los del documento; captura única «Nueva exención» o «Renovar», «¿Aplicar la exención de IVU?», «Vincular documento»; las exenciones de antes siguen valiendo igual y salen «Falta el documento»); guardas del documento que respalda una exención (no se quita mientras vale, 409; cambiar número o fechas exige `tax.manage`, 403); **exención de producto por temporada** (período con fechas, todos los productos o categorías y productos escogidos, motivo `EXEMPT_PRODUCT_PERIOD`); **aviso al vender** cuando la exención del cliente vence o venció (no bloquea); **avisos de vencimiento** con el trabajo diario `DOCUMENT_EXPIRY_SCAN` (umbrales 30, 15 y 5 por compañía, aviso diario después de vencido, «Avisar al cliente», eventos «Documento del cliente por vencer / vencido» y «Precio especial por vencer», sin repetir, tope de 500 por corrida); lista **«Documentos por vencer»** y fuente de datos `CLIENT_DOCUMENT`; la marca «Recibe avisos por correo» pasa a valer para todos los avisos al cliente. Sin permisos ni estatus nuevos (`clients.*`, `tax.manage`, `admin.tenant`), módulos `CATALOG`, `TAX` y `SALES_ORDERS`.
57. [57 — Modificaciones de órdenes de venta: cambiar una orden ya solicitada con la autorización del cliente](57-modificaciones-ordenes-venta.md): Lote 249 (2026-11-26; Lote E del plan de Solutions) — la **«Modificación de la orden»** (cantidad, precio, agregar y quitar líneas, IVU manual, forma de pago, entrega o recogido, consignatario y notas) con **quién autorizó en el cliente, cómo, cuándo, el motivo y la evidencia**, la foto de antes y después y los totales; vista previa sin escribir; lo permitido según la etapa de la mercancía (sin recolectar, recolectada con **reversa mínima**, empacada con **«Reabrir el empaque»**, ya salida o facturada solo con **orden interna de adición**); **IVU manual por línea** (solo esa línea; la exención del cliente sigue para las demás); **segunda aprobación** por compañía o cliente (`NONE`, `ALWAYS`, `ABOVE_AMOUNT`) con la bandeja «Por aprobar» y la huella de la orden (409); evidencia obligatoria; crédito (solo si el total sube); **unir la adición al envío** de su orden; guarda de **no deshacer una recolección ya facturada** (409); base de facturación **`ON_REQUEST`** (cuando el usuario lo decida); referencia «complementa FAC-…» en la línea y el MEMO del IIF; cuatro avisos y la fuente `SALES_ORDER_CHANGE`; el rol Ventas deja de cambiar órdenes solicitadas sin `sales.modify`. Permisos nuevos `sales.modify`, `sales.tax`, `sales.modify.approve` y `warehouse.reopen-pack` (167 en total), módulo `SALES_ORDERS`.
58. [58 — Numeración de los documentos de la compañía: patrones con fecha, cliente y consignatario](58-numeracion-documentos.md): Lotes 250 a 253 (2026-12-02) — Sistema → Ajustes de la compañía → «Numeración»: el patrón de cada uno de los 27 documentos (orden de compra, orden de venta, recibo, aviso de llegada, factura, ruta, reclamación…) con los comodines `{yyyy}` `{yy}` `{MM}` `{dd}` `{HH}` `{mm}` `{ss}` `{client}` `{consignee}`, reinicio del consecutivo (nunca, cada año, cada mes, cada día), «Siguiente número» solo hacia arriba y «Restablecer» (piden confirmar la identidad), los números por cliente (envío, factura del cliente `FCL-` y paquete) en la ficha del cliente, la carta de porte que se queda como está, y cada mensaje de error con su código HTTP.
L183. [L183 — Recepción maestra (web del personal)](frontend/l183-recepcion-maestra.md): la pestaña «Maestros», «Recibir juntos», la ficha con sus recibos y «Confirmar todo»; con capturas.
L218. [L218 — Kemi en el portal del cliente y hablarle](frontend/l218-kemi.md): el globo del mensaje nuevo, el panel, preguntarle escribiendo y hablando, dormirla; también el micrófono en la web del personal.
L219. [L219 — Contraseñas: ojito, mayúsculas, mensajes claros, marca y «¿Olvidó su contraseña?»](frontend/l219-contrasenas.md): el ojito en todo campo de contraseña, el aviso de mayúsculas, el mensaje que dice qué revisar, el logo arriba y recuperar la contraseña (también en el portal) sin saltarse la verificación en dos pasos.
L220. [L220 — Datos de la compañía y «Nueva compañía» en Ajustes](frontend/f9-ajustes-de-la-compania.md#9-teléfono-domicilio-dirección-postal-y-nueva-compañía-2026-10-26-lote-220): teléfono, domicilio y dirección postal, nombre/dominio/subdominio y activar-desactivar solo para la plataforma, y la ventana «Nueva compañía» que entra a la compañía nueva con los módulos base; con capturas.
L243. [L243 — Correo con la orden de venta completa (web del personal)](frontend/l243-correo-orden-venta.md): «Vista previa» del correo en Reglas de aviso (personal y cliente, español e inglés, claro y oscuro, celular), el Registro, «Recibe avisos por correo» en la ficha del cliente y la línea de ayuda en Ajustes → Ventas; con capturas.
L244. [L244 — Rutas de venta: «Por ruta», ficha del cliente y vendedor de la orden (web del personal)](frontend/l244-rutas-de-venta.md): la pestaña «Por ruta» con sus personas plegables y la conciliación, Gráficos con la cuota por ruta, el panel «Venta» de la ficha y el campo «Vendedor» de la orden; con capturas (claro/oscuro, es/en).
L245. [L245 — Cadenas de clientes (web del personal)](frontend/l245-cadenas.md): la lista y ficha de la cadena, «Agregar por nombre» con simulación y un cliente excluido, el filtro «Cadena» de Clientes y de Órdenes de venta y la pestaña «Por cadena» con sus clientes desplegados; con capturas.
L246. [L246 — Compras: plantilla de importación y QuickBooks (web del personal)](frontend/l246-compras.md): Sistema → Plantillas con la pestaña «Órdenes de compra», Importar con el origen «Plantilla», la lista de Compras con «Origen» y «QuickBooks», la ventana «Pasar órdenes de compra a QuickBooks», «¿Ya las importaste en QuickBooks?» y la ficha de la orden; con capturas (claro y oscuro).
L247. [L247 — Precios especiales y ofertas por cliente y por cadena (web del personal)](frontend/l247-precios-especiales.md): los paneles «Precios especiales» y «Ofertas» de la ficha de la cadena, «Precios especiales» de la ficha del cliente con los precios de su cadena en solo lectura, el interruptor y la lista dedicada en Precios y ofertas, el editor de la oferta con «Incluir» y «Excluir» y el origen de cada precio en la orden y en el pedido guiado; con capturas (español e inglés, claro y oscuro, escritorio y celular) y dos defectos visuales anotados.
L248. [L248 — Documentos con vigencia, exención de IVU y avisos de vencimiento (web del personal)](frontend/l248-documentos-ivu.md): «Documentos del cliente» con número, fechas y estado, el panel «Impuestos» de la ficha con la captura única de la exención, «Documentos por vencer», Contabilidad → Impuestos (documento, «Falta el documento», «Vincular documento» y «Exención por temporada»), Ajustes → Operación → «Avisos de vencimiento», las marcas del tipo de documento en Catálogos, «Documentos por vencer» en Avisos al cliente y el aviso al vender; con capturas (español e inglés, claro y oscuro, escritorio y celular).
L249. [L249 — Modificar una orden de venta, adición, «Por aprobar», reabrir el empaque y unir al envío (web del personal)](frontend/l249-modificar-orden.md): el asistente «Modificar orden» (Líneas con su «Mínimo», Términos, Autorización, Vista previa), el historial «Modificaciones» y su detalle, el aviso de la modificación pendiente, la pestaña «Por aprobar», la orden que solo admite adición y «Orden interna de adición», «Reabrir el empaque» y «Unir al envío de OV-…» en Almacén, los ajustes de la compañía y del cliente y el precio en el pedido guiado; con capturas (español e inglés, claro y oscuro, escritorio y celular).
L253. [L253 — Numeración de los documentos: la pestaña «Numeración» y el panel de numeración del cliente (web del personal)](frontend/l253-numeracion.md): la tabla por grupo con patrón, ejemplo en vivo, reinicio, siguiente número y «Restablecer»; el error del reinicio; el formato propio del cliente con `{consignee}` y el rechazo de `{client}`; con capturas.
