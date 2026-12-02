# Avance — ejecución del libreto de almacén (por el API)

Actualizado: 2026-12-02 01:29 · API de pruebas `localhost:5080` · base local `Teikem` · Advance Depot

Nota: «✔ por API · a verificar en pantalla» = se comprobó el equivalente por el API o la base; lo visual queda para la revisión en pantalla.

| Sección | ✔ | ✔ por API / ver en pantalla | ✘ | No ejecutados |
|---|---|---|---|---|
| Preparación 1.2 | 4 | 5 | 0 | 0 |
| Preparación 1.4 | 4 | 1 | 0 | 0 |
| Libreto 1 | 7 | 7 | 0 | 0 |
| Libreto 2 | 9 | 4 | 0 | 0 |
| Libreto 3 | 22 | 1 | 0 | 0 |
| Libreto 4 | 9 | 2 | 0 | 1 |
| Libreto 5 | 8 | 10 | 0 | 0 |
| Libreto 6 | 9 | 6 | 0 | 0 |
| Libreto 7 | 3 | 4 | 0 | 1 |
| Libreto 8 | 18 | 14 | 1 | 2 |
| Libreto 9 | 14 | 3 | 0 | 0 |
| Libreto 10 | 9 | 14 | 0 | 0 |
| Libreto 11 | 12 | 6 | 1 | 0 |
| Anexo B (extra) | 4 | 0 | 0 | 0 |

## Documentos

| Letra | Número | Recibo / otros | Nota |
|---|---|---|---|
| A1 | LLE-00001 | REC-00013  |  |
| A1x | LLE-00002 |   |  |
| A2 | LLE-00003 | REC-00014  |  |
| A3 | LLE-00004 | REC-00015 (eliminado)  | Esperada, sin recibo |
| A4 | LLE-00005 | REC-00016  |  |
| M1 | LLE-00006 | REC-00017 (carga RCM-00001) |  |
| M2 | LLE-00007 | REC-00018 (carga RCM-00001) |  |
| M3 | LLE-00008 | REC-00019 (carga RCM-00001) |  |
| RCM-1 | RCM-00001 |   | carga de M1+M2+M3 |
| M4 | LLE-00009 |   | Esperada (carga eliminada) |
| M5 | LLE-00010 |   | Esperada (carga eliminada) |
| RCM-2 | RCM-00002 |   | eliminada (M4+M5) |
| N1 | LLE-00011 | REC-00022  |  |
| N1b | LLE-00012 | REC-00023  |  |
| N2 | LLE-00013 | REC-00024  |  |
| N2b | LLE-00014 |   | Esperada (recibo cancelado en el aparato: nada se envió) |
| N3 | LLE-00015 | REC-00025  |  |
| N4 | LLE-00016 | REC-00026  |  |
| RCM-3 | RCM-00003 |   | carga de N3+N4 (aparato) |
| T1 | LLE-00017 | REC-00027  |  |
| T2 | LLE-00018 |   |  |
| T3 | LLE-00019 | REC-00028  |  |
| T4 | LLE-00020 | REC-00030  |  |
| T5 | LLE-00021 | REC-00029  |  |
| T6 | LLE-00022 | REC-00031  | recibo Completado; 1 tarea de acomodo Pendiente asignada al Operador 2 |
| S1 | SAL-00001 |  EMP-00061 y EMP-00062 | Despachado (web, Operador 1, en dos despachos) |
| S2 | SAL-00002 |   | Solicitado, P3×8 reservado (cantidad cambiada de 500 a 8), sin asignar |
| S3 | SAL-00003 |   | Cancelado (línea cerrada con faltante y luego cancelado para liberar P1) |
| S4 | SAL-00004 |   | Cancelado |
| S5 | SAL-00005 |  EMP-00063 | Despachado (aparato, Operador 1) |
| S6 | SAL-00006 |  EMP-00064 y EMP-00065 | Despachado (aparato, en dos partes 4 + 2) |
| S7 | SAL-00007 |  carga EMP-00068 | Despachado (recolección maestra, aparato) |
| S8 | SAL-00008 |  carga EMP-00068 | Despachado (recolección maestra, aparato) |
| CARGA-10C | EMP-00068 |   | Recolectada, sin empacar (S7 + S8) |
| DMA | DMA-00017 |   | despacho manual P1×2, motivo Muestra (aparato, Operador 1) |
| E1 | EMP-00069 |   | (2.ª vuelta) EMPACADA → envío ORD-00001 · factura FAC-00001 · Sometido |
| E2 | EMP-00070 |   | Eliminada (inventario devuelto) |
| S9 | SAL-00009 |  carga EMP-00073 | Despachado (carga recolectada, web) |
| S10 | SAL-00010 |  carga EMP-00073 | Despachado (carga recolectada, web) |
| CARGA-11 | EMP-00073 |   | (2.ª vuelta) EMPACADA (S9 + S10) → un solo envío ORD-00002 · factura FAC-00002 |
| S11 | SAL-00011 |   | Solicitado, con su reserva (carga eliminada) |
| S12 | SAL-00012 |   | Solicitado, con su reserva (carga eliminada) |
| CARGA-11b | EMP-00076 |   | Eliminada (S11 + S12 recuperaron su reserva) |
| E3 | EMP-00077 |   | (2.ª vuelta) empacada → envío ORD-00003 y eliminada por el Supervisor; inventario devuelto |

## Preparación 1.2

| Paso | Resultado | Detalle |
|---|---|---|
| P.1 | ✔ | GET /roles como Administrador: 11 roles, entre ellos PRUEBA Supervisor de almacén y PRUEBA Operador de almacén (antes hubo que aceptar los términos: 403 legal_acceptance_required) |
| P.2 | ✔ por API · a verificar en pantalla | rol PRUEBA Supervisor de almacén: 50 permisos; tiene todos los ✔ de la columna Supervisor (las dos tablas de 1.2). La agrupación por categoría solo se ve en pantalla |
| P.3 | ✔ | rol PRUEBA Operador de almacén: 42 permisos; sin warehouse.manage, exitnotice.create, warehouse.app.viewall, warehouse.app.reassign, orders.*, warehouse.adjust; con los 4 que usa el libreto |
| P.4 | ✔ | GET /users?q=PRUEBA: los cuatro usuarios, activos, membresía ACTIVE |
| P.5 | ✔ | roles: Supervisor → PRUEBA Supervisor de almacén; Operador 1 y 2 → PRUEBA Operador de almacén; Administrador → TenantAdmin; extraPermissions vacío en los cuatro |
| P.6 | ✔ por API · a verificar en pantalla | /me del Supervisor: tiene warehouse.receive, warehouse.manage, exitnotice.create y pickbatches.view (botones solo en pantalla) |
| P.7 | ✔ por API · a verificar en pantalla | /me del Operador 1: sin warehouse.manage ni exitnotice.create; POST /asns/{id}/assign como Operador 1 → 403 |
| P.8 | ✔ por API · a verificar en pantalla | entrada al aparato como Supervisor (PIN): tiene warehouse.app.viewall y warehouse.app.reassign; se comprueba de verdad en el libreto 8 |
| P.9 | ✔ por API · a verificar en pantalla | entrada al aparato como Operador 1: sin warehouse.app.viewall ni warehouse.app.reassign |

## Preparación 1.4

| Paso | Resultado | Detalle |
|---|---|---|
| 1.4.1 | ✔ | POST /devices como Administrador ×2: PRUEBA-AP1 «PRUEBA Aparato 1» y PRUEBA-AP2 «PRUEBA Aparato 2»; código de registro de 8 caracteres, vence en 24 h (el Supervisor recibe 403) |
| 1.4.2 | ✔ | POST /devices/enroll con cada código → 200 (Advance Depot, ALM-DEPOT, PUTAWAY); repetir el mismo código → 401 «El código de registro no es válido o venció.» |
| 1.4.3 | ✔ | entrada con nombre + PIN de Operador 1, Operador 2 y Supervisor → 200; PIN equivocado → 401 «PIN incorrecto.» (no se probó el bloqueo de 15 minutos para no bloquear al usuario) |
| 1.4.4 | ✔ por API · a verificar en pantalla | GET /warehouses desde el aparato: un solo almacén, ALM-DEPOT, modo «Con acomodo», posición de recepción R1; los mosaicos solo en un aparato |
| 1.4.5 | ✔ | POST /auth/device/users: PRUEBA Operador 1, PRUEBA Operador 2 y PRUEBA Supervisor de almacén (más dos usuarios reales con PIN) |

## Libreto 1

| Paso | Resultado | Detalle |
|---|---|---|
| 1.1 | ✔ por API · a verificar en pantalla | GET asns como Supervisor 200, 0 avisos; titulo y pestañas solo en pantalla |
| 1.2 | ✔ por API · a verificar en pantalla | modal solo en pantalla; el Supervisor tiene warehouse.receive |
| 1.3 | ✔ por API · a verificar en pantalla | API 400: «Indique el cliente dueño de la mercancía del aviso de llegada.» y (con cliente, sin líneas) «Indique al menos una línea.»; «Elija el almacén.» no lo devuelve el API (sin almacén usa el único activo): ese texto es validación del formulario web |
| 1.4 | ✔ por API · a verificar en pantalla | selector de producto solo en pantalla |
| 1.6 | ✔ | API 400 lines[1].expectedQty: «La cantidad esperada debe ser mayor que cero.» |
| 1.5 | ✔ por API · a verificar en pantalla | líneas P1×15 y P2×8 aceptadas; precio unitario devuelto=[None, None] (los productos no tienen costo en la base); filtro de productos por cliente solo en pantalla |
| 1.7 | ✔ | LLE-00001 · PRUEBA-A1, estatus Esperada (EXPECTED), esperado 23.0, 2 líneas, postedQty 0 |
| 1.8 | ✔ por API · a verificar en pantalla | el PATCH del aviso no admite cambiar el cliente (AsnUpdateRequest no trae ClientPublicId); el formulario se ve en pantalla |
| 1.9 | ✔ | PATCH 200; esperado total 25.0 |
| 1.10 | ✔ | assign 200; asignado a PRUEBA Operador 1; (negativo) el Operador 1 intentando asignar recibe 403 |
| 1.11 | ✔ | assignedToMe como Operador 1 → ['LLE-00001'] |
| 1.12 | ✔ | LLE-00002 creado, Esperada |
| 1.13 | ✔ por API · a verificar en pantalla | diálogo de confirmación solo en pantalla |
| 1.14 | ✔ | cancel 200: Cancelada (CANCELLED) |

## Libreto 2

| Paso | Resultado | Detalle |
|---|---|---|
| 2.1 | ✔ por API · a verificar en pantalla | navegación y modal solo en pantalla |
| 2.2 | ✔ por API · a verificar en pantalla | texto del campo solo en pantalla; se crea sin stagingBinId y el API usa R1 |
| 2.3 | ✔ | carrier CAMION-01 y reference BL-A1 guardados en el encabezado |
| 2.4 | ✔ | REC-00013 creado, Descargando (RECEIVING); esperado 15/10, recibido 15/10; el aviso enlaza REC-00013 |
| 2.5 | ✔ | aviso A1 sigue Esperada |
| 2.6 | ✔ por API · a verificar en pantalla | botones solo en pantalla |
| 2.7 | ✔ por API · a verificar en pantalla | diálogo solo en pantalla |
| 2.8 | ✔ | confirm 200 (la respuesta se perdió por un error de mi script; releído): REC-00013 Completado(RECEIVED) lineas=[('10270KDRSV-1', 15.0, 15.0, 0.0, 0.0), ('10136', 10.0, 10.0, 0.0, 0.0)] tareas=[(24, '10270KDRSV-1', 15.0, 'R1', '02-A-23', 'PENDING', None), (25, '10136', 10.0, 'R1', '01-A-24', 'PENDING', None)] tandas=[]; aviso Recibida |
| 2.9 | ✔ | start x2 → [200, 200]; [('10270KDRSV-1', 'En proceso', 'PRUEBA Operador 1'), ('10136', 'En proceso', 'PRUEBA Operador 1')] |
| 2.10 | ✔ | complete x2 → [(200, '02-A-23'), (200, '01-A-24')] |
| 2.11 | ✔ | recibo Acomodado (PUTAWAY); tareas ['Completada', 'Completada'] (código DONE) |
| 2.12 | ✔ | existencia P1=15.0 P2=10.0 (antes 0 y 0) |
| 2.13 | ✔ | 422 «El aviso de llegada no está pendiente de recibir.» |

## Libreto 3

| Paso | Resultado | Detalle |
|---|---|---|
| 3.1 | ✔ | REC-00014 Descargando(RECEIVING) lineas=[('10270KDRSV-1', 15.0, 15.0, 0.0, 0.0), ('10209', 6.0, 6.0, 0.0, 0.0)] tareas=[] tandas=[] |
| 3.2 | ✔ | 200 REC-00014 Descargando(RECEIVING) lineas=[('10270KDRSV-1', 15.0, 5.0, -10.0, 0.0), ('10209', 6.0, 6.0, 0.0, 0.0)] tareas=[] tandas=[] (diferencia P1 -10.0; textos y color solo en pantalla) |
| 3.3 | ✔ por API · a verificar en pantalla | ayuda del botón solo en pantalla; hay 11 unidades sin asentar (5+6) |
| 3.4 | ✔ | confirm-batch 200  |
| 3.5 | ✔ | REC-00014 Descargando(RECEIVING) lineas=[('10270KDRSV-1', 15.0, 5.0, -10.0, 5.0), ('10209', 6.0, 6.0, 0.0, 6.0)] tareas=[(26, '10270KDRSV-1', 5.0, 'R1', '02-A-23', 'PENDING', None), (27, '10209', 6.0, 'R1', '01-B-23', 'PENDING', None)] tandas=[(1, 'PRUEBA Operador 1', 11.0, 2)] |
| 3.6 | ✔ | segunda tanda sin unidades nuevas → 422 «No hay unidades nuevas por confirmar: capture lo recibido en al menos una línea antes de confirmar una tanda.» (botón apagado solo en pantalla) |
| 3.7 | ✔ | REC-00014 Descargando(RECEIVING) lineas=[('10270KDRSV-1', 15.0, 5.0, -10.0, 5.0), ('10209', 6.0, 6.0, 0.0, 6.0)] tareas=[(26, '10270KDRSV-1', 5.0, 'R1', '02-A-23', 'DONE', 'PRUEBA Operador 1'), (27, '10209', 6.0, 'R1', '01-B-23', 'DONE', 'PRUEBA Operador 1')] tandas=[(1, 'PRUEBA Operador 1', 11.0, 2)] |
| 3.8 | ✔ | 200 P1 recibido 10, diferencia -5.0, asentado 5.0 |
| 3.9 | ✔ | REC-00014 Descargando(RECEIVING) lineas=[('10270KDRSV-1', 15.0, 10.0, -5.0, 10.0), ('10209', 6.0, 6.0, 0.0, 6.0)] tareas=[(26, '10270KDRSV-1', 5.0, 'R1', '02-A-23', 'DONE', 'PRUEBA Operador 1'), (27, '10209', 6.0, 'R1', '01-B-23', 'DONE', 'PRUEBA Operador 1'), (28, '10270KDRSV-1', 5.0, 'R1', '01-B-24', 'PENDING', None)] tandas=[(1, 'PRUEBA Operador 1', 11.0, 2), (2, 'PRUEBA Operador 1', 5.0, 1)] |
| 3.10 | ✔ | 400 «Datos inválidos.» {"receivedQty": ["No se puede dejar lo recibido por debajo de lo ya confirmado en tandas."]} |
| 3.11 | ✔ | REC-00014 Descargando(RECEIVING) lineas=[('10270KDRSV-1', 15.0, 10.0, -5.0, 10.0), ('10209', 6.0, 6.0, 0.0, 6.0)] tareas=[(26, '10270KDRSV-1', 5.0, 'R1', '02-A-23', 'DONE', 'PRUEBA Operador 1'), (27, '10209', 6.0, 'R1', '01-B-23', 'DONE', 'PRUEBA Operador 1'), (28, '10270KDRSV-1', 5.0, 'R1', '01-B-24', 'DONE', 'PRUEBA Operador 1')] tandas=[(1, 'PRUEBA Operador 1', 11.0, 2), (2, 'PRUEBA Operador 1', 5.0, 1)] |
| 3.12 | ✔ | diferencias [0.0, 0.0] |
| 3.13 | ✔ | 200 REC-00014 Completado(RECEIVED) lineas=[('10270KDRSV-1', 15.0, 15.0, 0.0, 10.0), ('10209', 6.0, 6.0, 0.0, 6.0)] tareas=[(26, '10270KDRSV-1', 5.0, 'R1', '02-A-23', 'DONE', 'PRUEBA Operador 1'), (27, '10209', 6.0, 'R1', '01-B-23', 'DONE', 'PRUEBA Operador 1'), (28, '10270KDRSV-1', 5.0, 'R1', '01-B-24', 'DONE', 'PRUEBA Operador 1'), (29, '10270KDRSV-1', 5.0, 'R1', '01-B-24', 'PENDING', None)] tandas=[(1, 'PRUEBA Operador 1', 11.0, 2), (2, 'PRUEBA Operador 1', 5.0, 1)]; aviso Recibida |
| 3.14 | ✔ | Acomodado; filtro status=PUTAWAY lo encuentra: True |
| 3.15 | ✔ | P1 +15.0, P3 +6.0; movimientos: [('10270KDRSV-1', 5.0, '02-A-23'), ('10209', 6.0, '01-B-23'), ('10270KDRSV-1', 5.0, '01-B-24'), ('10270KDRSV-1', 5.0, '01-B-24')] |
| 3.16 | ✔ | REC-00015 Descargando(RECEIVING) lineas=[('10136', 4.0, 4.0, 0.0, 0.0)] tareas=[] tandas=[] |
| 3.17 | ✔ | 200 REC-00015 Discrepancia(DISCREPANCY) lineas=[('10136', 4.0, 6.0, 2.0, 0.0)] tareas=[] tandas=[] |
| 3.18 | ✔ | 200 REC-00015 Descargando(RECEIVING) lineas=[('10136', 4.0, 4.0, 0.0, 0.0)] tareas=[] tandas=[] |
| 3.19 | ✔ | historial por API (status/history/RECEIPT): Esperado → Descargando → Discrepancia → Descargando, por PRUEBA Operador 1 |
| 3.20 | ✔ | eliminar recibo REC-00015 → 204; aviso A3 Esperada, recibo enlazado: None |
| 3.21 | ✔ | REC-00016 Descargando(RECEIVING) lineas=[('10136', 10.0, 7.0, -3.0, 0.0)] tareas=[] tandas=[] |
| 3.22 | ✔ | 200 REC-00016 Completado con diferencia(RECEIVED_VARIANCE) lineas=[('10136', 10.0, 7.0, -3.0, 0.0)] tareas=[(30, '10136', 7.0, 'R1', '01-C-23', 'PENDING', None)] tandas=[]; aviso Recibida; P2 +7.0 |
| 3.23 | ✔ | REC-00016 Acomodado(PUTAWAY) lineas=[('10136', 10.0, 7.0, -3.0, 0.0)] tareas=[(30, '10136', 7.0, 'R1', '01-C-23', 'DONE', 'PRUEBA Operador 1')] tandas=[] |

## Libreto 4

| Paso | Resultado | Detalle |
|---|---|---|
| 4.1 | ✔ por API · a verificar en pantalla | botón activo/apagado solo en pantalla; hay 4 avisos por recibir (A3, M1, M2, M3) |
| 4.2 | ✔ por API · a verificar en pantalla | diálogo solo en pantalla |
| 4.3 | ✔ | 400 «Elija al menos dos documentos para recibir juntos; para uno solo use el recibo normal.» {"documents": ["Elija al menos dos documentos para recibir juntos; para uno solo use el recibo normal."]} |
| 4.4 | no ejecutado | condición de la base: Advance Depot tiene un solo cliente (AxisCare) y un solo almacén; no hay aviso de otro dueño ni de otro almacén que bloquear |
| 4.5 | ✔ | Carga RCM-00001 abierta (OPEN): dueño AxisCare, almacén ALM-DEPOT, 0 de 3 confirmados, recibos ['REC-00017', 'REC-00018', 'REC-00019']; nota guardada |
| 4.6 | ✔ | lista de cargas: RCM-00001 OPEN, 3 documentos, recibido/esperado 20.0/20.0 |
| 4.7 | ✔ | REC-00018 Descargando(RECEIVING) lineas=[('10136', 6.0, 6.0, 0.0, 0.0)] tareas=[] tandas=[]; etiqueta de carga: RCM-00001; transporte CAMION-03, referencia CARGA-PRUEBA-1 |
| 4.8 | ✔ | REC-00018 Descargando(RECEIVING) lineas=[('10136', 6.0, 5.0, -1.0, 0.0)] tareas=[] tandas=[] |
| 4.9 | ✔ | confirmar todo → 200 CONFIRMED |
| 4.10 | ✔ | recibos {'M1': 'RECEIVED', 'M2': 'RECEIVED_VARIANCE', 'M3': 'RECEIVED'}; carga CONFIRMED 3 de 3; avisos {'M1': 'RECEIVED', 'M2': 'RECEIVED', 'M3': 'RECEIVED'} |
| 4.11 | ✔ | acomodo pendiente listaba ['REC-00019', 'REC-00018', 'REC-00017', 'REC-00005']; tras iniciar y completar: {'M1': 'PUTAWAY', 'M2': 'PUTAWAY', 'M3': 'PUTAWAY'} |
| 4.12 | ✔ | RCM-00002 abierta con M4 y M5 y eliminada → 204; avisos Esperada/Esperada sin recibo; la carga queda CANCELLED |

## Libreto 5

| Paso | Resultado | Detalle |
|---|---|---|
| 5.1 | ✔ por API · a verificar en pantalla | sync del aparato como Operador 1: asignados a él ['LLE-00011'] (Por recibir 1); el rótulo «Llega …» solo en el aparato |
| 5.2 | ✔ por API · a verificar en pantalla | pantalla Recibir solo en el aparato; N1 llega en la sincronización con assignedToUserId = Operador 1 |
| 5.3 | ✔ por API · a verificar en pantalla | búsqueda local por referencia PRUEBA-N1 → ['LLE-00011']; almacén PUTAWAY (Con acomodo) |
| 5.4 | ✔ por API · a verificar en pantalla | líneas bajadas: [('10270KDRSV-1', 12.0, 0.0), ('10136', 6.0, 0.0)] (Esperado 12/6 · Recibido 0) |
| 5.5 | ✔ por API · a verificar en pantalla | captura local en el aparato (no hay llamada al API hasta confirmar) |
| 5.6 | ✔ por API · a verificar en pantalla | captura local en el aparato (no hay llamada al API hasta confirmar) |
| 5.7 | ✔ por API · a verificar en pantalla | captura local en el aparato (no hay llamada al API hasta confirmar) |
| 5.8 | ✔ por API · a verificar en pantalla | captura local en el aparato (no hay llamada al API hasta confirmar) |
| 5.9 | ✔ por API · a verificar en pantalla | validación local del aparato; NO se mandó al servidor (el API, por diseño, acepta un producto fuera del documento como línea extra y eso habría metido inventario) |
| 5.10 | ✔ | POST /receipts (confirm=true, cola del aparato) → 200 REC-00022 Completado(RECEIVED) lineas=[('10270KDRSV-1', 12.0, 12.0, 0.0, 0.0), ('10136', 6.0, 6.0, 0.0, 0.0)] tareas=[(34, '10270KDRSV-1', 12.0, 'R1', '02-B-23', 'PENDING', None), (35, '10136', 6.0, 'R1', '02-B-23', 'PENDING', None)] tandas=[] |
| 5.11 | ✔ | el envío de la cola fue aceptado (200); el texto «Todo enviado.» solo en el aparato |
| 5.12 | ✔ | REC-00022 Completado(RECEIVED) lineas=[('10270KDRSV-1', 12.0, 12.0, 0.0, 0.0), ('10136', 6.0, 6.0, 0.0, 0.0)] tareas=[(34, '10270KDRSV-1', 12.0, 'R1', '02-B-23', 'PENDING', None), (35, '10136', 6.0, 'R1', '02-B-23', 'PENDING', None)] tandas=[]; aviso Recibida |
| 5.13 | ✔ por API · a verificar en pantalla | cola de acomodo en el aparato: [('10270KDRSV-1', 12.0, 'R1', 'ALM-DEPOT', None), ('10136', 6.0, 'R1', 'ALM-DEPOT', None)] |
| 5.14 | ✔ | sugerencias: [('02-B-23', 'Reserva vacía'), ('02-B-24', 'Reserva vacía'), ('02-C-24', 'Reserva vacía')]; pendiente de acomodar 12.0 |
| 5.15 | ✔ | 200 P1 quedó en 02-B-23 |
| 5.16 | ✔ | 200 P2 quedó en 02-B-24; tareas abiertas de ese recibo: 0 (quedan en la cola del almacén las tareas reales de REC-00005, ajenas a la prueba) |
| 5.17 | ✔ | REC-00022 Acomodado(PUTAWAY) lineas=[('10270KDRSV-1', 12.0, 12.0, 0.0, 0.0), ('10136', 6.0, 6.0, 0.0, 0.0)] tareas=[(34, '10270KDRSV-1', 12.0, 'R1', '02-B-23', 'DONE', 'PRUEBA Operador 1'), (35, '10136', 6.0, 'R1', '02-B-24', 'DONE', 'PRUEBA Operador 1')] tandas=[] |
| 5.18 | ✔ | N1b LLE-00012 recibido en el aparato (REC-00023); reparto de 5 por posición → movimientos [('02-C-24', 5.0), ('03-B-23', 5.0), ('03-B-25', 2.0)]; recibo Acomodado |

## Libreto 6

| Paso | Resultado | Detalle |
|---|---|---|
| 6.0 | ✔ | (preparación) el Supervisor pone el cupo de R1 en 8 (original 410) → 200 cupo 8 |
| 6.1 | ✔ por API · a verificar en pantalla | N2 LLE-00013 bajado al aparato: [('10270KDRSV-1', 15.0, 0.0)] |
| 6.2 | ✔ por API · a verificar en pantalla | el cupo de R1 quedó en 8 por el API durante la prueba (R1 vacío → libre 8); la sincronización de posiciones le manda el cupo al aparato (ahora: 410). La advertencia amarilla al capturar 10 es un cálculo local: solo en el aparato |
| 6.3 | ✔ por API · a verificar en pantalla | captura local; 5 ≤ 8, sin advertencia |
| 6.4 | ✔ por API · a verificar en pantalla | botones solo en el aparato |
| 6.5 | ✔ | POST /receipts/part → 200 REC-00024 Descargando(RECEIVING) lineas=[('10270KDRSV-1', 15.0, 5.0, -10.0, 5.0)] tareas=[(37, '10270KDRSV-1', 5.0, 'R1', '02-B-23', 'PENDING', None)] tandas=[(1, 'PRUEBA Operador 1', 5.0, 1)] |
| 6.6 | ✔ | REC-00024 Descargando(RECEIVING) lineas=[('10270KDRSV-1', 15.0, 5.0, -10.0, 5.0)] tareas=[(37, '10270KDRSV-1', 5.0, 'R1', '02-B-23', 'PENDING', None)] tandas=[(1, 'PRUEBA Operador 1', 5.0, 1)]; aviso Esperada |
| 6.7 | ✔ | acomodo en el aparato: [('10270KDRSV-1', 5.0, 200, '02-B-23')] |
| 6.8 | ✔ por API · a verificar en pantalla | el aparato vuelve a bajar N2 con ya recibido 5.0 de 15.0 |
| 6.9 | ✔ | 200 REC-00024 Descargando(RECEIVING) lineas=[('10270KDRSV-1', 15.0, 10.0, -5.0, 10.0)] tareas=[(37, '10270KDRSV-1', 5.0, 'R1', '02-B-23', 'DONE', 'PRUEBA Operador 1'), (38, '10270KDRSV-1', 5.0, 'R1', '02-C-24', 'PENDING', None)] tandas=[(1, 'PRUEBA Operador 1', 5.0, 1), (2, 'PRUEBA Operador 1', 5.0, 1)] |
| 6.10 | ✔ | [('10270KDRSV-1', 5.0, 200, '02-C-24')]; recibo Descargando |
| 6.11 | ✔ | 200 REC-00024 Completado(RECEIVED) lineas=[('10270KDRSV-1', 15.0, 15.0, 0.0, 10.0)] tareas=[(37, '10270KDRSV-1', 5.0, 'R1', '02-B-23', 'DONE', 'PRUEBA Operador 1'), (38, '10270KDRSV-1', 5.0, 'R1', '02-C-24', 'DONE', 'PRUEBA Operador 1'), (39, '10270KDRSV-1', 5.0, 'R1', '02-C-24', 'PENDING', None)] tandas=[(1, 'PRUEBA Operador 1', 5.0, 1), (2, 'PRUEBA Operador 1', 5.0, 1)]; aviso Recibida |
| 6.12 | ✔ | [('10270KDRSV-1', 5.0, 200, '02-C-24')]; recibo Acomodado; P1 +15.0 |
| 6.13 | ✔ por API · a verificar en pantalla | «Cancelar recibo» es local del aparato (no manda nada): N2b LLE-00014 creado y sin recibo en el servidor (Esperada); el diálogo solo en el aparato |
| 6.14 | ✔ | cupo de R1 devuelto a 410 |

## Libreto 7

| Paso | Resultado | Detalle |
|---|---|---|
| 7.1 | ✔ por API · a verificar en pantalla | sin asignar a la vista del Operador 1: ['LLE-00004', 'LLE-00009', 'LLE-00010', 'LLE-00014', 'LLE-00015', 'LLE-00016'] |
| 7.2 | ✔ por API · a verificar en pantalla | selección múltiple solo en el aparato |
| 7.3 | ✔ por API · a verificar en pantalla | pantalla única solo en el aparato |
| 7.4 | ✔ por API · a verificar en pantalla | captura local |
| 7.5 | ✔ | dos POST /receipts con la misma llave de camión → 200 / 200  |
| 7.6 | ✔ | carga RCM-00003: CONFIRMED, miembros [('REC-00025', 'LLE-00015', 'Completado'), ('REC-00026', 'LLE-00016', 'Completado')]; avisos RECEIVED/RECEIVED |
| 7.7 | ✔ | [('10136', 6.0, 200, '02-B-24'), ('10209', 4.0, 200, '03-A-23')]; recibos ['PUTAWAY', 'PUTAWAY'] |
| 7.8 | no ejecutado | condición de la base: no hay avisos de otro cliente dueño en Advance Depot (un solo cliente) |

## Libreto 8

| Paso | Resultado | Detalle |
|---|---|---|
| 8.1 | ✔ | cinco avisos Esperada: {'T1': 'LLE-00017', 'T2': 'LLE-00018', 'T3': 'LLE-00019', 'T4': 'LLE-00020', 'T5': 'LLE-00021'} |
| 8.2 | ✔ | asignados: {'T1': 'PRUEBA Operador 1', 'T2': 'PRUEBA Operador 2', 'T3': None, 'T4': None, 'T5': 'PRUEBA Operador 1'} |
| 8.3 | ✔ | filtro «Solo los asignados a mí» como Supervisor → 0 avisos |
| 8.4 | ✔ por API · a verificar en pantalla | Operador 1: asignados ['LLE-00017', 'LLE-00021']; sin asignar ['LLE-00004', 'LLE-00009', 'LLE-00010', 'LLE-00014', 'LLE-00019', 'LLE-00020'] (son 6, no 2: además de T3 y T4 siguen sin asignar A3, M4, M5 y N2b que dejaron los libretos 3, 4 y 6). OJO: el servidor manda al aparato TODOS los avisos ([('LLE-00018', 19)] incluido T2); ocultar lo de otros lo hace la app |
| 8.5 | ✔ por API · a verificar en pantalla | color del mosaico y rótulos solo en el aparato |
| 8.6 | ✔ por API · a verificar en pantalla | Operador 2 (Aparato 2): asignados ['LLE-00018']; sin asignar 6 |
| 8.7 | ✔ por API · a verificar en pantalla | Supervisor en el aparato: asignado a otras personas [('LLE-00017', 'PRUEBA Operador 1'), ('LLE-00018', 'PRUEBA Operador 2'), ('LLE-00021', 'PRUEBA Operador 1')]; GET assignees 200 |
| 8.8 | ✔ por API · a verificar en pantalla | Operador 1 en el aparato: GET assignees → 403; intentar reasignar T2 → 403 |
| 8.9 | ✔ por API · a verificar en pantalla | ayuda y botones solo en el aparato |
| 8.10 | ✔ | Tomar T3 → 200; Operador 2 ahora tiene ['LLE-00018', 'LLE-00019'] |
| 8.11 | ✔ | web: T3 asignado a PRUEBA Operador 2 |
| 8.12 | ✔ por API · a verificar en pantalla | Operador 1: asignados ['LLE-00017', 'LLE-00021']; T3 ya no está entre los libres; T4 sí |
| 8.13 | ✔ | Operador 1 toma T4 → 200; Operador 2 toma T4 → 409 «Ese documento ya está asignado a otra persona; pídale a un supervisor que lo reasigne.»; el Supervisor lo devuelve a Sin asignar → 200 |
| 8.14 | no ejecutado | solo con un aparato físico (modo avión) |
| 8.15 | ✔ por API · a verificar en pantalla | botón Reasignar solo en el aparato; el Supervisor tiene warehouse.app.reassign + viewall |
| 8.16 | ✔ por API · a verificar en pantalla | lista de personas para reasignar: ['Administrador Advance', 'Daniel Montañez', 'Jarvis Rodriguez', 'Luis Casado', 'Neda L. Ramos', 'PRUEBA Administrador Depot', 'PRUEBA Operador 1', 'PRUEBA Operador 2', 'PRUEBA Supervisor de almacén'] |
| 8.17 | ✔ | reasignar T2 desde el aparato (sesión de PIN del Supervisor) → 200, asignado a PRUEBA Operador 1 |
| 8.18 | ✔ | web: T2 asignado a PRUEBA Operador 1 |
| 8.19 | ✔ por API · a verificar en pantalla | Operador 1: ['LLE-00017', 'LLE-00018', 'LLE-00021'] |
| 8.20 | ✔ por API · a verificar en pantalla | Operador 2: ['LLE-00019'] |
| 8.21 | ✔ | T2 a Sin asignar → 200; lo ven libre los dos operadores: True; después se volvió a asignar al Operador 2 → 200 |
| 8.22 | no ejecutado | solo con un aparato físico (modo avión) |
| 8.23 | ✔ | Operador 1 (Aparato 1) recibe T1 → 200 REC-00027; Operador 2 (Aparato 2) recibe T3 → 200 REC-00028 |
| 8.24 | ✘ | recibos REC-00027 y REC-00028 Completado, avisos Recibida, recibido por ['REC-00027/PRUEBA Operador 1\r', 'REC-00028/PRUEBA Operador 2']; PERO las tareas de acomodo quedan SIN asignar ([None, None]), no a nombre de quien confirmó como dice el libreto |
| 8.25 | ✔ | REC-00029 Descargando(RECEIVING) lineas=[('10270KDRSV-1', 8.0, 4.0, -4.0, 4.0)] tareas=[(44, '10270KDRSV-1', 4.0, 'R1', '02-C-24', 'PENDING', None)] tandas=[(1, 'PRUEBA Operador 1', 4.0, 1)] |
| 8.26 | ✔ por API · a verificar en pantalla | T5 llega al Aparato 2 con ya recibido 4.0 de 8 (asignado al Operador 1). Si la app deja ABRIRLO por referencia a quien no ve todo solo se sabe en el aparato. La autoasignación al capturar (take MOBILE_RECEIVE) responde 409 «Ese documento ya está asignado a otra persona; pídale a un supervisor que lo reasigne.» |
| 8.27 | ✔ | Operador 2 confirma los 4 restantes («Confirmar recibo») → 200 REC-00029 Completado(RECEIVED) lineas=[('10270KDRSV-1', 8.0, 8.0, 0.0, 4.0)] tareas=[(44, '10270KDRSV-1', 8.0, 'R1', '02-C-24', 'PENDING', None)] tandas=[(1, 'PRUEBA Operador 1', 4.0, 1)] |
| 8.28 | ✔ | Operador 1 recibe T4 completo → 200 REC-00030 (al capturar la primera línea la app lo toma: take → 200) |
| 8.29 | ✔ | tres tareas Pendiente; asignadas a: [('10270KDRSV-1', None), ('10136', None), ('10209', None)] → quedaron SIN ASIGNAR |
| 8.30 | ✔ | {'10270KDRSV-1': 'PRUEBA Operador 1', '10136': 'PRUEBA Operador 2', '10209': 'PRUEBA Operador 2'} (negativo: el Operador 1 intentando asignar una tarea → 403) |
| 8.31 | ✔ por API · a verificar en pantalla | acomodos asignados al Operador 1: ['10270KDRSV-1'] |
| 8.32 | ✔ por API · a verificar en pantalla | acomodos asignados al Operador 2: ['10136', '10209'] |
| 8.33 | ✔ | [('op1', 'P1', 200, '02-C-24'), ('op2', 'P2', 200, '02-B-24'), ('op2', 'P3', 200, '03-A-23')] |
| 8.34 | ✔ | recibo Acomodado; tareas {'10270KDRSV-1': ('DONE', 'PRUEBA Operador 1'), '10136': ('DONE', 'PRUEBA Operador 2'), '10209': ('DONE', 'PRUEBA Operador 2')} |
| 8.35 | ✔ | recibo REC-00031 (aviso LLE-00022, P3×2): tarea 48 asignada al Operador 1 (la ve: True) y reasignada al Operador 2 por la web → Operador 1 la ve: False; Operador 2 la ve: True. La tarea queda PENDIENTE a nombre del Operador 2 |

## Libreto 9

| Paso | Resultado | Detalle |
|---|---|---|
| 9.1 | ✔ por API · a verificar en pantalla | modal y ayuda solo en pantalla; el Supervisor tiene exitnotice.create |
| 9.2 | ✔ por API · a verificar en pantalla | POST vacío → 400 «Escoja el cliente dueño de la mercancía.» {"clientPublicId": ["Escoja el cliente dueño de la mercancía."]}; con cliente y sin líneas → 400 «Agregue al menos un producto al aviso de salida.» {"lines": ["Agregue al menos un producto al aviso de salida."]}. (El API no exige almacén cuando hay uno solo: el error de almacén es del formulario.) Negativo: el Operador 1 creando un aviso de salida → 403 |
| 9.3 | ✔ | datos de S1 aceptados |
| 9.4 | ✔ | SAL-00001 Solicitado; pedido 8.0, despachado 0.0 |
| 9.5 | ✔ | líneas (sku, pedido, reservado, pendiente, despachado, cerrada): [('10270KDRSV-1', 5, 5, 0, 0, False), ('10136', 3, 3, 0, 0, False)] |
| 9.6 | ✔ | 200 SAL-00002 creado con pendiente: [('10209', 500, 27.0, 473.0, 0, False)] |
| 9.7 | ✔ | S2: reservado 27.0 (lo que había de P3), pendiente 473.0; filtro «Solo con pendiente» → ['SAL-00002'] |
| 9.8 | ✔ | 200 [('10209', 8, 8.0, 0.0, 0.0, False)] |
| 9.9 | ✔ | S3 SAL-00003 (P1×1000): reservó 93 y dejó 907 pendientes; «Cerrar con faltante» → 200, línea Cerrada, pendiente 0. El aviso sigue Solicitado con 93 reservados (no pasa a Cancelado porque tiene reserva por despachar). OJO: así S3 se queda con TODO el P1 disponible y los libretos 10 y 11 no tendrían P1 |
| 9.9b | ✔ | (variante) el Supervisor cancela S3 para liberar el P1 → 200 Cancelado; P1 reservado vuelve a 5.0 |
| 9.10 | ✔ | S4 SAL-00004 → 200 Cancelado; P2 reservado queda en 3.0 (se liberó la unidad) |
| 9.11 | ✔ | asignar S1 → 200, asignado a PRUEBA Operador 1 (negativo: el Operador 1 asignando → 403) |
| 9.12 | ✔ por API · a verificar en pantalla | ventana solo en pantalla; S1 tiene reservado 8.0 unidades en 2 líneas y canDispatch=True |
| 9.13 | ✔ | despacho EMP-00061 → 200; S1 Despachado parcial; despachado 5.0  |
| 9.14 | ✔ | P2 = 4 con 3 reservados → 409 «No se puede despachar más de lo reservado de 10136 (3). Reserve primero el pendiente.» (el texto corto del libreto «No puede despachar más de lo reservado.» es la validación del formulario web: a verificar en pantalla) |
| 9.15 | ✔ | despacho EMP-00062 → 200; S1 Despachado; despachos [('EMP-00061', 'COLLECTED', 5.0), ('EMP-00062', 'COLLECTED', 3.0)] |
| 9.16 | ✔ | GET pick-batches/documents: SAL-00001 Despachado, sacado 8 de 8, recolecciones EMP-00061 (5) y EMP-00062 (3), Recolectada, por PRUEBA Operador 1 |

## Libreto 10

| Paso | Resultado | Detalle |
|---|---|---|
| 10.1 | ✔ por API · a verificar en pantalla | avisos de salida asignados al Operador 1 en el aparato: ['SAL-00005', 'SAL-00006', 'SAL-00007', 'SAL-00008']; sin asignar: ['SAL-00002']; la compañía no exige documento (dispatchRequirement FREE) → debe verse «Despachar sin documento» |
| 10.2 | ✔ por API · a verificar en pantalla | S5 SAL-00005 en el aparato; falta por sacar: [('10270KDRSV-1', 4.0, [('02-A-23', 4.0)]), ('10136', 2.0, [('01-A-24', 2.0)])] |
| 10.3 | ✔ por API · a verificar en pantalla | posición reservada por el sistema para P1: 02-A-23 |
| 10.4 | ✔ por API · a verificar en pantalla | reservado en esa posición: 4.0 |
| 10.5 | ✔ por API · a verificar en pantalla | el tope «No puedes sacar más de lo reservado (4).» es validación local del aparato; mandando 9 al servidor igual lo rechaza: 409 «No se puede despachar más de lo reservado de 10270KDRSV-1 (4). Reserve primero el pendiente.» |
| 10.6 | ✔ por API · a verificar en pantalla | captura local |
| 10.7 | ✔ por API · a verificar en pantalla | captura local |
| 10.8 | ✔ por API · a verificar en pantalla | resumen solo en el aparato |
| 10.9 | ✔ | POST dispatch (cola del aparato) → 200 EMP-00063 |
| 10.10 | ✔ | S5 Despachado; despachos [('EMP-00063', 6.0)]; P1 −4.0, P2 −2.0; en Por documento: [('EMP-00063', 'Recolectada')] |
| 10.11 | ✔ | S6: sacar 4 de 6 → 200 EMP-00064 |
| 10.12 | ✔ | S6 Despachado parcial; despachado 4.0; reservado 2.0 |
| 10.13 | ✔ | sacar los 2 restantes → 200 EMP-00065; S6 Despachado |
| 10.14 | ✔ por API · a verificar en pantalla | ayuda solo en el aparato |
| 10.15 | ✔ por API · a verificar en pantalla | selección solo en el aparato (no hay avisos de otro cliente en la base) |
| 10.16 | ✔ por API · a verificar en pantalla | banner solo en el aparato |
| 10.17 | ✔ por API · a verificar en pantalla | captura local |
| 10.18 | ✔ | POST pick-batches/groups → 200 EMP-00068 |
| 10.19 | ✔ | carga recolectada EMP-00068 estatus COLLECTED; S7 Despachado, S8 Despachado |
| 10.20 | ✔ por API · a verificar en pantalla | pantalla solo en el aparato; la compañía tiene dispatchRequirement = FREE |
| 10.21 | ✔ por API · a verificar en pantalla | captura local |
| 10.22 | ✔ | motivos: ['Muestra', 'Uso interno', 'Retiro del dueño', 'Retiro del cliente', 'Venta', 'Otro'] |
| 10.23 | ✔ | POST manual-issues → 200 DMA-00017; P1 −2.0 |

## Libreto 11

| Paso | Resultado | Detalle |
|---|---|---|
| 11.1 | ✔ por API · a verificar en pantalla | como Operador 1: Por documento 200 (6), Cargas 200 (1), Por movimiento 200 (84); títulos y pestañas solo en pantalla |
| 11.2 | ✔ por API · a verificar en pantalla | grilla y nota solo en pantalla |
| 11.3 | ✔ por API · a verificar en pantalla | opciones de salida de P1 (GET inventory/exit-options → 200); el selector solo se ve en pantalla |
| 11.4 | ✔ | EMP-00069 Recolectada; P1 −3.0; salió de [('10270KDRSV-1', 3.0, '02-A-23')] |
| 11.5 | ✔ | lista Por movimiento: EMP-00069 Recolectada total 3.0 |
| 11.6 | ✔ | 400 «Datos inválidos.» {"lines": ["Indique al menos una línea a recolectar."]} |
| 11.7 | ✔ | 409 «Inventario insuficiente de 10270KDRSV-1 en ALM-DEPOT: disponible 78, solicitado 99999.» (code insufficient_stock) |
| 11.8 | ✔ | P1 (AxisCare) + LABEL (producto propio de la compañía; no hay otro cliente) → 400 «Una recolección solo puede tener productos de un mismo dueño.» {"lines": ["Una recolección solo puede tener productos de un mismo dueño."]} |
| 11.9 | ✔ por API · a verificar en pantalla | (2.ª vuelta, 2026-12-02) modal solo en pantalla; E1 canPack=True. El directorio ya carga para el Supervisor: GET /locations → 200, ['Advance Depot (COMPANY)', 'AxisCare (DELIVERY)'] |
| 11.10 | ✘ | (2.ª vuelta, 2026-12-02) directorio: ya funciona (consignatario «AxisCare» leído con el Supervisor). Factura FAC-PRUEBA-1: el API sigue rechazando → 400 «El número de factura lo asigna Teikem para este cliente; déjelo en blanco.» {"clientInvoiceNumber": ["El número de factura lo asigna Teikem para este cliente; déjelo en blanco."]} (AxisCare no asigna su número de factura). Se empaca con la factura en blanco |
| 11.11 | ✔ | (2.ª vuelta, 2026-12-02) [Supervisor] empacar E1 EMP-00069 (AxisCare · Estándar · consignatario «AxisCare» del directorio · 1 paquete Caja, 3 piezas, 2 kg · factura en blanco) → 200; E1 pasa a Empacada; se creó el envío ORD-00001 (factura FAC-00001 asignada por Teikem), estatus Sometido. En la 1.ª vuelta: 422 por falta de tarifa |
| 11.12 | ✔ | (2.ª vuelta, 2026-12-02) [Supervisor] GET orders/ORD-00001 → 200; Sometido; cliente AxisCare; consignatario AxisCare, Pepsi Ind.Pk., Toa Baja; paquetes [('Caja', 3, 2.0)]; número de empaque EMP-00069; en la lista de Envíos aparecen 1 envío(s) |
| 11.13 | ✔ | (2.ª vuelta, 2026-12-02) variante: para conservar E1 empacada (ORD-00001) se creó otra recolección E3 EMP-00077 (P1×1, Operador 1); el Supervisor la empacó → envío ORD-00003 (Sometido) y luego la eliminó → 204; recolección Eliminada; el envío ORD-00003 queda dado de baja (inactivo: ya no sale en la lista de Envíos; su estatus sigue diciendo Sometido, no «Cancelado»); P1 77 → 76 → 77 (el inventario vuelve). Negativo: el Operador 1 eliminando la empacada → 403 «Falta el permiso 'orders.cancel'.». La otra rama («La orden… ya avanzó a '…'») no se probó: exige mover el envío de estatus en Envíos/Despacho |
| 11.14 | ✔ | E2 EMP-00070 (P2×2) creada (P2 31.0 → 29.0) y eliminada → 204 ; P2 vuelve a 31.0; estatus Eliminada |
| 11.15 | ✔ por API · a verificar en pantalla | S9 SAL-00009 y S10 SAL-00010 creados por el Supervisor; diálogo solo en pantalla |
| 11.16 | ✔ | carga recolectada EMP-00073 → 200; documentos [('SAL-00009', 'EMP-00071', 1.0), ('SAL-00010', 'EMP-00072', 1.0)]; de dónde salió [('10270KDRSV-1', 1.0, '02-A-23'), ('10136', 1.0, '01-C-23')] |
| 11.17 | ✔ | (2.ª vuelta, 2026-12-02) [Supervisor] empacar la carga EMP-00073 (S9 + S10; Caja, 2 piezas, 2 kg) → 200 ; carga PACKED; UN solo envío: ORD-00002 (factura FAC-00002); envíos en total en la compañía: 2 (negativo: el Operador 1 empacando la carga → 403 «Falta el permiso 'orders.create'.») |
| 11.18 | ✔ | carga EMP-00076 (S11 + S12) creada y eliminada → 204 ; existencia/reserva {'P1': (77.0, 1.0), 'P2': (30.0, 1.0), 'P3': (25.0, 8.0)} → {'P1': (76.0, 0.0), 'P2': (29.0, 0.0), 'P3': (25.0, 8.0)} → {'P1': (77.0, 1.0), 'P2': (30.0, 1.0), 'P3': (25.0, 8.0)}; S11 Solicitado reservado 1.0; S12 Solicitado reservado 1.0 |
| 11.19 | ✔ por API · a verificar en pantalla | lista de tareas de reabasto como Operador 1 → 200, 0 tareas; NO se pulsó «Correr reabasto» (opcional; crearía tareas sobre el inventario real de la copia) |

## Anexo B (extra)

| Paso | Resultado | Detalle |
|---|---|---|
| B.cancelar-con-recibo | ✔ | 409 «El aviso de llegada tiene un recibo abierto; elimínelo antes de cancelar.» |
| B.eliminar-con-tandas | ✔ | 409 «El recibo ya tiene tandas confirmadas: no se puede eliminar.» |
| B.asignar-no-miembro | ✔ | asignar T2 a un usuario de otra compañía → 400 «El usuario no es miembro activo de la compañía.» {"userId": ["El usuario no es miembro activo de la compañía."]} |
| B.cancelar-despachado | ✔ | cancelar S1 ya despachado → 422 «Solo se puede cancelar un aviso de salida solicitado que no se haya despachado.» |
