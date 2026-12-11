# Ejecución del libreto de almacén — 2026-12-01

**Qué es:** el libreto `docs/pruebas/libreto-almacen-depot.md` ejecutado de verdad, paso por paso, **por el API** (la web estaba apagada y no hay aparato físico), con el usuario que indica cada paso.
**Dónde:** API de pruebas `http://localhost:5080` (sin correo) · base local `Teikem` · compañía **Advance Depot** · almacén **ALM-DEPOT** · cliente **AxisCare**.
**Los datos quedaron como quedaron** (no se limpió nada), para verificarlos en pantalla y en el aparato.

**Cómo leer los resultados**

- **✔** = comprobado con la respuesta del API o con una consulta a la base.
- **✔ por API · ver en pantalla** = el paso es visual (un botón, un texto, un diálogo) o es una captura local del aparato; se comprobó su equivalente (permiso efectivo, rechazo 403, dato que baja al aparato) y **falta mirarlo** en la web o en un aparato. No es un ✔ de pantalla.
- **✘** = no salió como dice el libreto (ver Hallazgos).
- **No ejecutado** = no se pudo, con su motivo.

**Lo que NO se probó de ninguna forma:** nada de lo que se ve (textos, colores, diálogos, botones encendidos o apagados) ni la app del aparato en sí. Del aparato se ejecutaron las **mismas llamadas** que hace la app (registro, entrada con PIN, sincronización, recibir, recibir una parte, acomodar, tomar, reasignar, despachar, recolección maestra, despacho manual), pero no su pantalla, su cola sin señal ni sus validaciones locales.

## 1. Resumen

Total de pasos registrados: **215** → ✔ **132** · ✔ por API / ver en pantalla **77** · ✘ **2** · no ejecutados **4**.

| Sección | ✔ | ✔ por API · ver en pantalla | ✘ | No ejecutados |
|---|---|---|---|---|
| Preparación 1.2 (permisos P.1–P.9) | 4 | 5 | 0 | 0 |
| Preparación 1.4 (aparatos) | 4 | 1 | 0 | 0 |
| Libreto 1 | 7 | 7 | 0 | 0 |
| Libreto 2 | 9 | 4 | 0 | 0 |
| Libreto 3 | 22 | 1 | 0 | 0 |
| Libreto 4 | 9 | 2 | 0 | 1 (4.4) |
| Libreto 5 | 8 | 10 | 0 | 0 |
| Libreto 6 | 9 | 6 | 0 | 0 |
| Libreto 7 | 3 | 4 | 0 | 1 (7.8) |
| Libreto 8 | 18 | 14 | 1 (8.24) | 2 (8.14; 8.22) |
| Libreto 9 | 14 | 3 | 0 | 0 |
| Libreto 10 | 9 | 14 | 0 | 0 |
| Libreto 11 | 12 | 6 | 1 (11.10) | 0 |
| Anexo B (errores extra provocados) | 4 | 0 | 0 | 0 |

**En una frase:** recibir (web y aparato, completo, por partes y juntos), acomodar, asignar, tomar, reasignar y despachar funcionan como dice el libreto y el inventario cuadra al final; en la primera vuelta (2026-12-01) lo único que no se pudo hacer fue Empacar, por falta de tarifa; **en la segunda vuelta (2026-12-02), ya con el contrato PRUEBA-TARIFA-1 y `locations.read` en el rol del Supervisor, Empacar funcionó**: se crearon los envíos **ORD-00001** (E1), **ORD-00002** (carga S9 + S10) y **ORD-00003** (E3, que luego se eliminó).

> **Segunda vuelta (2026-12-02):** se volvieron a ejecutar 11.9, 11.10, 11.11, 11.12, 11.13 y 11.17. Los totales y las tablas de este informe ya incluyen ese resultado; cada paso repetido dice «(2.ª vuelta)» en el detalle. Quedan ✘ solo 8.24 y 11.10 (los dos por el libreto, no por el sistema).

**Inventario al terminar (cuadra con lo recibido menos lo despachado):**

| Producto | Recibido en la prueba | Salió | Existencia final | Reservado |
|---|---|---|---|---|
| P1 `10270KDRSV-1` | 98 | 21 | **77** | 1 (S11) |
| P2 `10136` | 39 | 9 | **30** | 1 (S12) |
| P3 `10209` | 27 | 2 | **25** | 8 (S2) |

De esa existencia, **14 de P1 y 8 de P3 siguen en la posición de recepción R1** con su tarea de acomodo pendiente (recibos de T1, T3, T5 y T6); el libreto no pide acomodarlas.


## 2. Hoja de seguimiento (sección 1.5 del libreto, llena)

**Productos:** P1 = `10270KDRSV-1` EXERCISE PEDDLE SILVER VEIN · **P2 = `10136` QUAD CANE** · **P3 = `10209` BARIATRIC ROLLATOR**. Los tres son de AxisCare, sin lote ni serie, sin código de barras (se teclea el SKU) y **empezaron en 0** de existencia.

**Aparatos registrados:** `PRUEBA-AP1` «PRUEBA Aparato 1» (Operador 1 y Supervisor) y `PRUEBA-AP2` «PRUEBA Aparato 2» (Operador 2). Están registrados por el API con un secreto que solo conoce esta prueba: **un aparato físico necesita su propio código de registro** (Sistema → Aparatos).

### Avisos de llegada

| Letra | Número | Referencia | Estado final | Asignado a | Recibo y acomodo | Quién lo hizo |
|---|---|---|---|---|---|---|
| A1 | LLE-00001 | PRUEBA-A1 | Recibida | PRUEBA Operador 1 | REC-00013 Acomodado | Supervisor crea · Operador 1 recibe y acomoda (web) |
| A1x | LLE-00002 | PRUEBA-A1X | Cancelada | — |  | Supervisor |
| A2 | LLE-00003 | PRUEBA-A2 | Recibida | — | REC-00014 Acomodado | Supervisor crea · Operador 1 (web, 2 tandas + cierre) |
| A3 | LLE-00004 | PRUEBA-A3 | Esperada | — | REC-00015 (eliminado) | Supervisor crea · Operador 1 abrió y eliminó el recibo |
| A4 | LLE-00005 | PRUEBA-A4 | Recibida | — | REC-00016 Acomodado | Supervisor crea · Operador 1 (web, cierre con faltante) |
| M1 | LLE-00006 | PRUEBA-M1 | Recibida | — | REC-00017 Acomodado | Operador 1 (web, carga RCM-00001) |
| M2 | LLE-00007 | PRUEBA-M2 | Recibida | — | REC-00018 Acomodado | Operador 1 (web, carga RCM-00001) |
| M3 | LLE-00008 | PRUEBA-M3 | Recibida | — | REC-00019 Acomodado | Operador 1 (web, carga RCM-00001) |
| M4 | LLE-00009 | PRUEBA-M4 | Esperada | — |  | Supervisor (carga RCM-00002 eliminada) |
| M5 | LLE-00010 | PRUEBA-M5 | Esperada | — |  | Supervisor (carga RCM-00002 eliminada) |
| N1 | LLE-00011 | PRUEBA-N1 | Recibida | PRUEBA Operador 1 | REC-00022 Acomodado | Operador 1 (aparato 1) |
| N1b | LLE-00012 | PRUEBA-N1B | Recibida | — | REC-00023 Acomodado | Operador 1 (aparato 1, reparto en 3 posiciones) |
| N2 | LLE-00013 | PRUEBA-N2 | Recibida | PRUEBA Operador 1 | REC-00024 Acomodado | Operador 1 (aparato 1, 2 partes + cierre) |
| N2b | LLE-00014 | PRUEBA-N2B | Esperada | — |  | Supervisor crea; nadie recibe |
| N3 | LLE-00015 | PRUEBA-N3 | Recibida | — | REC-00025 Acomodado | Operador 1 (aparato 1, carga RCM-00003) |
| N4 | LLE-00016 | PRUEBA-N4 | Recibida | — | REC-00026 Acomodado | Operador 1 (aparato 1, carga RCM-00003) |
| T1 | LLE-00017 | PRUEBA-T1 | Recibida | PRUEBA Operador 1 | REC-00027 Completado; acomodo pendiente [('10270KDRSV-1', 6.0, 'sin asignar')] | Operador 1 (aparato 1) |
| T2 | LLE-00018 | PRUEBA-T2 | Esperada | PRUEBA Operador 2 |  | nadie lo recibe |
| T3 | LLE-00019 | PRUEBA-T3 | Recibida | PRUEBA Operador 2 | REC-00028 Completado; acomodo pendiente [('10209', 6.0, 'sin asignar')] | Operador 2 lo tomó y recibió (aparato 2) |
| T4 | LLE-00020 | PRUEBA-T4 | Recibida | PRUEBA Operador 1 | REC-00030 Acomodado | Operador 1 recibe; acomodan Operador 1 (P1) y Operador 2 (P2, P3) |
| T5 | LLE-00021 | PRUEBA-T5 | Recibida | PRUEBA Operador 1 | REC-00029 Completado; acomodo pendiente [('10270KDRSV-1', 8.0, 'sin asignar')] | Operador 1 (parte de 4) + Operador 2 (cierre de 4) |
| T6 | LLE-00022 | PRUEBA-T6 (para 8.35) | Recibida | — | REC-00031 Completado; acomodo pendiente [('10209', 2.0, 'PRUEBA Operador 2')] | Supervisor (web) |

### Cargas recibidas (RCM)

| Número | Qué es | Estado final |
|---|---|---|
| RCM-00001 | M1 + M2 + M3 (web, Operador 1) | Confirmada, 3 de 3 |
| RCM-00002 | M4 + M5 (web, Supervisor) | Eliminada |
| RCM-00003 | N3 + N4 (aparato, Operador 1) | Confirmada, 2 de 2 |

### Avisos de salida

| Letra | Número | Referencia | Estado final | Asignado a | Líneas · recolecciones | Nota |
|---|---|---|---|---|---|---|
| S1 | SAL-00001 | PRUEBA-S1 | Despachado | PRUEBA Operador 1 | 10270KDRSV-1 pedido 5 reservado 0 despachado 5; 10136 pedido 3 reservado 0 despachado 3 · EMP-00061, EMP-00062 | Despachado (web, Operador 1, en dos despachos) |
| S2 | SAL-00002 | PRUEBA-S2 | Solicitado | — | 10209 pedido 8 reservado 8 despachado 0 ·  | Solicitado, P3×8 reservado (cantidad cambiada de 500 a 8), sin asignar |
| S3 | SAL-00003 | PRUEBA-S3 | Cancelado | — | 10270KDRSV-1 pedido 1000 reservado 0 despachado 0 (cerrada) ·  | Cancelado (línea cerrada con faltante y luego cancelado para liberar P1) |
| S4 | SAL-00004 | PRUEBA-S4 | Cancelado | — | 10136 pedido 1 reservado 0 despachado 0 ·  | Cancelado |
| S5 | SAL-00005 | PRUEBA-S5 | Despachado | PRUEBA Operador 1 | 10270KDRSV-1 pedido 4 reservado 0 despachado 4; 10136 pedido 2 reservado 0 despachado 2 · EMP-00063 | Despachado (aparato, Operador 1) |
| S6 | SAL-00006 | PRUEBA-S6 | Despachado | PRUEBA Operador 1 | 10270KDRSV-1 pedido 6 reservado 0 despachado 6 · EMP-00064, EMP-00065 | Despachado (aparato, en dos partes 4 + 2) |
| S7 | SAL-00007 | PRUEBA-S7 | Despachado | PRUEBA Operador 1 | 10136 pedido 3 reservado 0 despachado 3 · EMP-00066 | Despachado (recolección maestra, aparato) |
| S8 | SAL-00008 | PRUEBA-S8 | Despachado | PRUEBA Operador 1 | 10209 pedido 2 reservado 0 despachado 2 · EMP-00067 | Despachado (recolección maestra, aparato) |
| S9 | SAL-00009 | PRUEBA-S9 | Despachado | — | 10270KDRSV-1 pedido 1 reservado 0 despachado 1 · EMP-00071 | Despachado (carga recolectada, web) |
| S10 | SAL-00010 | PRUEBA-S10 | Despachado | — | 10136 pedido 1 reservado 0 despachado 1 · EMP-00072 | Despachado (carga recolectada, web) |
| S11 | SAL-00011 | PRUEBA-S11 | Solicitado | — | 10270KDRSV-1 pedido 1 reservado 1 despachado 0 · EMP-00074 | Solicitado, con su reserva (carga eliminada) |
| S12 | SAL-00012 | PRUEBA-S12 | Solicitado | — | 10136 pedido 1 reservado 1 despachado 0 · EMP-00075 | Solicitado, con su reserva (carga eliminada) |

### Recolecciones, cargas recolectadas y despacho manual

| Letra | Número | Estado final |
|---|---|---|
| CARGA-10C | EMP-00068 | Recolectada, sin empacar (S7 + S8) |
| DMA | DMA-00017 | despacho manual P1×2, motivo Muestra (aparato, Operador 1) |
| E1 | EMP-00069 | (2.ª vuelta) **Empacada** → envío **ORD-00001** · factura FAC-00001 · Sometido |
| E2 | EMP-00070 | Eliminada (inventario devuelto) |
| CARGA-11 | EMP-00073 | (2.ª vuelta) **Empacada** (S9 + S10) → un solo envío **ORD-00002** · factura FAC-00002 · Sometido |
| CARGA-11b | EMP-00076 | Eliminada (S11 + S12 recuperaron su reserva) |
| E3 | EMP-00077 | (2.ª vuelta) P1×1: empacada → envío ORD-00003 y eliminada por el Supervisor; inventario devuelto; ORD-00003 dado de baja |

## 3. Hallazgos

Ninguno se arregló: solo se registran.

### 3.1 Error del sistema

No se encontró ninguno confirmado. Hay dos cosas del comportamiento que conviene que el dueño decida si son las que quiere (3.4).

### 3.2 Condición de la base (no es un error; impide el paso)

| # | Paso | Qué se hizo | Respuesta exacta | Qué esperaba el libreto |
|---|---|---|---|---|
| H1 — **RESUELTO en la 2.ª vuelta** | **11.11** Empacar E1 (y **11.17** empacar la carga) | [Supervisor] `POST /pick-batches/{id}/pack` con cliente AxisCare, servicio Estándar, 1 paquete Caja, 3 piezas, 2 kg, consignatario «AxisCare» del directorio. Igual con la carga EMP-00073. | **422** «No hay tarifa vigente para STANDARD/BOX; configure la tarifa en el contrato del cliente antes de confirmar.» | «Empacada: se creó el envío {orden}.» |
| | | **Causa:** Advance Depot no tiene **ningún contrato ni tarifa** en esta base (0 contratos, 0 tarjetas de tarifa, 0 envíos, las 85 recolecciones anteriores están todas sin empacar). Empacar crea y confirma un envío, y confirmar exige tarifa. Arrastraba 11.12 y 11.13. **2.ª vuelta (2026-12-02):** con el contrato **PRUEBA-TARIFA-1** (tarifa fija STANDARD/BOX) empacar responde 200: E1 → **ORD-00001**, carga EMP-00073 → **ORD-00002** (un solo envío), E3 → ORD-00003. | | |
| H2 | **4.4**, **7.8**, parte de **10.15** | No hay cómo probar «de otro dueño» ni «de otro almacén». | — | Bloqueo con «De otro dueño…» / «De otro almacén.» |
| | | **Causa:** Advance Depot tiene un solo cliente (AxisCare) y un solo almacén. En 11.8 sí se pudo probar «dos dueños» mezclando P1 con `LABEL`, un producto propio de la compañía: 400 «Una recolección solo puede tener productos de un mismo dueño.» | | |

### 3.3 El libreto (o el script de datos) está mal o desactualizado

| # | Paso | Qué se hizo | Respuesta exacta | Qué dice el libreto | Qué corregir |
|---|---|---|---|---|---|
| L1 | **11.10** | [Supervisor] Empacar con Factura **FAC-PRUEBA-1**. | **400** «El número de factura lo asigna Teikem para este cliente; déjelo en blanco.» | Llenar «Factura FAC-PRUEBA-1». | AxisCare no asigna su número de factura: el libreto debe dejar la factura en blanco (o usar un cliente que la asigne). **Sigue igual en la 2.ª vuelta** (mismo 400); con la factura en blanco Teikem asignó FAC-00001 y FAC-00002. |
| L2 — **RESUELTO en la 2.ª vuelta** | **11.9 / 11.10** | [Supervisor] `GET /locations?clientId=AxisCare` (lo que llama el modal para la lista «Del directorio»). | **403** | «un consignatario del directorio». | Al rol **PRUEBA Supervisor de almacén** le falta `locations.read`: en pantalla la lista «Del directorio» no le va a cargar. Agregar el permiso al script de datos o cambiar el paso a consignatario «Nuevo». **2.ª vuelta:** el rol ya tiene `locations.read`; `GET /locations` como Supervisor → 200 con «Advance Depot» y «AxisCare». Falta que quede en `scripts/pruebas/preparar-datos-libreto-almacen.sql` si no se puso ahí. |
| L3 | **9.9** | [Supervisor] S3 con P1 × 1000 y «Cerrar con faltante». | **200**; línea Cerrada, pendiente 0; el aviso sigue **Solicitado** con **93 reservados**. | «Si el aviso no despachó nada y todas sus líneas se cierran, pasa a Cancelado.» | S3 reserva **todo** el P1 disponible y, cerrado con faltante, lo conserva (lo reservado «sigue para despacharse»). Así los libretos 10 y 11 se quedan sin P1. Se canceló S3 para seguir (variante, paso 9.9b). El libreto debe cancelar S3 al final de 9.9 o pedir un producto que no se use después. |
| L4 | **8.24** | [Supervisor] Mira las tareas de acomodo de los recibos de T1 y T3. | Las tareas nacen **sin asignar** (también en 2.8, 3.5, 5.12, 8.29). | «las tareas de acomodo están asignadas al Operador 1 / Operador 2 (quedan a nombre de quien confirmó)». | El sistema asigna el acomodo a quien lo **inicia o completa**, no a quien confirma el recibo (así lo dice también el manual `09-app-almacen.md`). Corregir 8.24; en 8.29 la respuesta a «anota cuál» es **sin asignar**. |
| L5 | **8.4, 8.6, 8.9, 8.10, 8.12** | Operador 1 y 2: «Ver lo que nadie tiene asignado». | Salen **6** documentos, no 2. | «(2)»: T3 y T4. | Los libretos 3, 4 y 6 dejan sin asignar A3, M4, M5 y N2b. O el libreto los cierra antes del 8, o no fija el número. |
| L6 | **1.3** y **9.2** | Guardar vacío. | El API devuelve el error de cliente y el de líneas; **no** devuelve «Elija el almacén.» (con un solo almacén activo lo toma solo). | Tres mensajes, incluido el de almacén. | Ese texto es del formulario web: verificar en pantalla (guía, punto 3). |
| L7 | **9.14** | [Operador 1] Despachar P2 = 4 con 3 reservados. | **409** «No se puede despachar más de lo reservado de 10136 (3). Reserve primero el pendiente.» | «No puede despachar más de lo reservado.» | El texto corto debe de ser la validación del formulario; el del servidor es otro. Verificar en pantalla cuál sale (guía, punto 17). Lo mismo en 10.5 con el aparato. |
| L8 | **Sección 1.1** | Primera entrada de cada usuario. | **403** `legal_acceptance_required` en todo el API hasta aceptar. | Lo menciona de pasada. | Ya quedó aceptado para los cuatro usuarios (versión 2026-10-21.1): **en pantalla ya no les va a pedir aceptar**. |

### 3.4 Para que el dueño decida (comportamiento visto, no necesariamente error)

1. **El aviso de salida reserva mercancía que todavía está en la posición de recepción R1** (recibida pero sin acomodar). Visto en 9.6: S2 (P3 × 500) reservó 10 + 9 de posiciones de guardado **y 8 de R1**. Al bajar la cantidad a 8 soltó lo de R1. Si un despacho no debe salir de recepción, esto habría que revisarlo.
2. **Lo asignado a otra persona sí llega al aparato de quien no tiene «ver todo».** La sincronización (`GET /sync/asns`, `/sync/exit-notices`) le manda **todos** los documentos del almacén a cualquier operador; ocultar lo de otros lo hace la app. El servidor tampoco impide recibir un documento asignado a otro (8.27: el Operador 2 cerró T5, asignado al Operador 1), que es lo que el libreto llama «la asignación no bloquea». Solo se anota para que conste que el filtro no es del servidor.
4. **Al eliminar una recolección empacada, el envío no queda «Cancelado» sino dado de baja** (2.ª vuelta, 11.13): ORD-00003 quedó inactivo, fuera de la lista de Envíos, y su estatus sigue diciendo «Sometido». El libreto dice «la orden se cancela». Solo para que conste cómo se ve.
3. **Un producto que el aviso no trae, mandado al servidor, entra como línea extra** (así está documentado en el API). El rechazo «solo se recibe lo que dice el documento» (5.9) es solo del aparato. No se ejecutó contra el servidor para no meter inventario de más.

## 4. Guía de verificación para Luis

Todos los usuarios entran con la contraseña genérica del libreto; en esta base no piden segundo paso y **ya no piden aceptar los términos**. La web y el aparato deben apuntar al API con la base local `Teikem`.

### A. En la web

**Con el Administrador** (`teikem+prueba-depot-admin@cerevelo.com`)

1. **Sistema → Roles y usuarios → Roles.** Abrir **PRUEBA Supervisor de almacén** y **PRUEBA Operador de almacén**: los permisos deben verse agrupados por categoría, con el «entrar y ver» de cada pantalla arriba y lo demás con sangría (P.2). El Operador no debe tener «Gestionar almacenes y tareas» ni «Crear… avisos de salida» (P.3).
2. **Sistema → Aparatos.** Deben estar **PRUEBA-AP1 «PRUEBA Aparato 1»** y **PRUEBA-AP2 «PRUEBA Aparato 2»**, registrados, almacén ALM-DEPOT. Para un aparato físico: crear un aparato nuevo y usar su código de 8 caracteres.

**Con el Supervisor** (`teikem+prueba-depot-supervisor@cerevelo.com`)

3. **Almacén → Llegadas y salidas → Avisos de llegada.** Título «Llegadas y salidas» con dos pestañas. Pulsar **Nuevo aviso** y **Guardar** vacío: deben salir los tres mensajes, incluido **«Elija el almacén.»** (el API no lo da; ver L6). Cancelar.
4. En la lista deben estar **LLE-00001 a LLE-00022**. Mirar en particular:
   - **LLE-00001 · PRUEBA-A1**: Recibida, «Asignado a» PRUEBA Operador 1, enlace a **REC-00013**.
   - **LLE-00002 · PRUEBA-A1X**: Cancelada, sin Recibir ni Editar.
   - **LLE-00004 (A3), LLE-00009 (M4), LLE-00010 (M5), LLE-00014 (N2b)**: Esperada, sin asignar, con **Recibir**, **Editar**, **Asignar** y **Cancelar aviso**.
   - **LLE-00018 · PRUEBA-T2**: Esperada, asignado a **PRUEBA Operador 2**.
   - **LLE-00019 · PRUEBA-T3**: Recibida, asignado a PRUEBA Operador 2 (lo tomó desde el aparato).
5. Marcar **Solo los asignados a mí**: no debe salir ninguno. Desmarcar.
6. En **LLE-00004** pulsar **Asignar**: el modal debe titularse «Asignar LLE-00004» y ofrecer «Sin asignar». Cerrar sin guardar (o asignarlo, da igual).
7. En **LLE-00014** pulsar **Cancelar aviso**: el diálogo debe decir «¿Cancelar el aviso de llegada #… ? Ya no se podrá recibir contra él.». Cerrar sin confirmar.
8. **Almacén → Recibo.** Abrir estos recibos y comparar:
   - **REC-00013** (A1): **Acomodado**; P1 15/15 y P2 10/10; dos tareas Completada por PRUEBA Operador 1 (R1 → 02-A-23 y R1 → 01-A-24).
   - **REC-00014** (A2): **Acomodado**; «Tandas confirmadas»: Tanda 1 · PRUEBA Operador 1 · 11 u. en 2 línea(s) y Tanda 2 · 5 u. en 1 línea(s); cuatro tareas Completada (P1 5 + 5 + 5 y P3 6).
   - **REC-00016** (A4): **Acomodado** después de **Completado con diferencia**; P2 esperado 10, recibido 7, «Falta 3».
   - **REC-00018** (M2): etiqueta «Carga RCM-00001», esperado 6, recibido 5; transporte CAMION-03, referencia CARGA-PRUEBA-1.
   - **REC-00024** (N2, hecho con el aparato): Acomodado; Tanda 1 y Tanda 2 de 5 u. cada una; tres tareas de P1 × 5.
   - **REC-00029** (T5): **Completado**; «Tanda 1 · PRUEBA Operador 1 · 4 u.»; recibido 8; **una** tarea de acomodo **Pendiente** de P1 × 8, sin asignar (la parte de 4 y el cierre de 4 quedaron en una sola tarea).
   - **REC-00030** (T4): Acomodado; P1 acomodada por **PRUEBA Operador 1**; P2 y P3 por **PRUEBA Operador 2**.
   - **REC-00031** (T6): Completado; una tarea **Pendiente** de P3 × 2 **asignada a PRUEBA Operador 2**.
   - **REC-00027** (T1) y **REC-00028** (T3): Completado, cada uno con una tarea **Pendiente sin asignar** (P1 × 6 y P3 × 6). Aquí se ve el hallazgo L4.
   - **REC-00015** no debe existir (se eliminó).
9. En **REC-00013** pulsar **Historial** (reloj): Esperado → Descargando → Completado → Acomodado. (El recorrido Esperado → Descargando → Discrepancia → Descargando de 3.19 se comprobó por el API en REC-00015, que ya no existe.)
10. **Recibo → pestaña Cargas.** **RCM-00001** Confirmada, 3 documentos, «3 de 3 recibos confirmados»; **RCM-00003** Confirmada, 2 documentos (N3 y N4, hechos con el aparato); **RCM-00002** Eliminada (o no aparece).
11. **Recibo → Acomodo pendiente.** Deben estar REC-00027, REC-00028, REC-00029 y REC-00031 (más el REC-00005, que es real y ajeno a la prueba). En REC-00027 probar **Asignar** de la tarea → Operador 1, y que el botón **Asignar todas** exista.
12. **Para ver «Descargando», «Discrepancia» y los botones de tandas en vivo** (3.2 a 3.6 y 3.17, que quedaron solo por API): con el Operador 1, **Recibir** en **LLE-00004** (P2 × 4) → Crear recibo. Poner Recibido **2**: debe decir «Falta 2» en color neutro, el aviso «Faltan unidades por recibir…» y estatus **Descargando**; «Confirmar tanda» activo con «2 unidades nuevas por confirmar…». Poner **6**: «+2» en rojo, aviso «Lo recibido difiere de lo esperado…» y estatus **Discrepancia**. Volver a **4**: vuelve solo a Descargando.
13. **Productos e inventario.** Buscar los tres productos; existencia total: **`10270KDRSV-1` = 77**, **`10136` = 30**, **`10209` = 25**. Por posición: P1 en 01-B-24 (8), 01-C-24 (10), 02-A-23 (1, reservado 1), 02-B-23 (17), 02-C-24 (20), 03-B-23 (5), 03-B-25 (2) y **R1 (14)**; P2 en 01-A-24 (2), 01-C-23 (6, reservado 1), 01-C-24 (5), 02-B-24 (17); P3 en 01-B-23 (8, reservado 8), 03-A-23 (9) y **R1 (8)**.
14. **Almacén → Posiciones → R1.** El cupo máximo debe ser **410** (se bajó a 8 para el libreto 6 y se devolvió).
15. **Llegadas y salidas → Avisos de salida.** Deben estar **SAL-00001 a SAL-00012**:
    - **SAL-00001 (S1)**: Despachado, Pedido 8, Despachado 8, asignado a PRUEBA Operador 1; en la ficha, «Despachos»: EMP-00061 (5) y EMP-00062 (3).
    - **SAL-00002 (S2)**: Solicitado, P3 pedido 8, **Reservado 8, Pendiente 0**; con **Cambiar cantidad** y **Cerrar con faltante** en la línea. El filtro **Solo con pendiente** ya **no** debe traerlo.
    - **SAL-00003 (S3)**: Cancelado, línea con la marca «Cerrada». **SAL-00004 (S4)**: Cancelado.
    - **SAL-00005 a SAL-00008 (S5–S8)**: Despachado, asignados a PRUEBA Operador 1 (hechos con el aparato). SAL-00006 tiene dos despachos: EMP-00064 (4) y EMP-00065 (2).
    - **SAL-00009 y SAL-00010 (S9, S10)**: Despachado.
    - **SAL-00011 y SAL-00012 (S11, S12)**: Solicitado, con 1 reservado cada uno (su carga se eliminó).
16. Pulsar **Nuevo aviso de salida**: debe verse la ayuda «No se rechaza por falta de existencia…» y, al guardar vacío, «Escoja el cliente dueño de la mercancía.» y el error de almacén. Cancelar.
17. En **SAL-00011** pulsar **Despachar**: «Se despachará todo lo reservado: 1 unidades en 1 líneas.» → **Ajustar cantidades** → escribir **2**: ver qué mensaje sale (el libreto dice «No puede despachar más de lo reservado.»; el servidor contesta otro texto, L7). Cerrar sin despachar.
18. En **SAL-00012** pulsar **Cancelar aviso**: leer el diálogo «Se cancela el aviso SAL-…: se libera lo que tenía reservado y se borra el pendiente. No se puede deshacer.». Cerrar sin confirmar.
19. **Almacén → Recolección y empaque.**
    - **Por documento:** SAL-00001 «Sacado 8 de 8» con EMP-00061 y EMP-00062; SAL-00005 con EMP-00063 sin empacar.
    - **Cargas:** **EMP-00068** (S7 + S8, hecha con el aparato) **Recolectada**, sin empacar; **EMP-00073** (S9 + S10) **Empacada** con el envío **ORD-00002** (2.ª vuelta); ambas con sus movimientos «de dónde salió». **EMP-00076** eliminada.
    - **Por movimiento:** **EMP-00069** (E1): P1 × 3 desde 02-A-23, **Empacada**, «Envío: ORD-00001 · Factura: FAC-00001» (2.ª vuelta). **EMP-00070** (E2): Eliminada. **EMP-00077** (E3): Eliminada (se empacó como ORD-00003 y se eliminó). **DMA-00017**: despacho manual, P1 × 2 desde 01-B-24, motivo **Muestra**.
20. **Empacar (ejecutado en la 2.ª vuelta).** 
    - **Envíos:** deben estar **ORD-00001** (AxisCare, consignatario AxisCare · Pepsi Ind.Pk. · Toa Baja, Estándar, «Caja ×3», 3 piezas, 2 kg, Sometido, número de empaque EMP-00069, factura FAC-00001) y **ORD-00002** (carga EMP-00073, «Caja ×2», Sometido, factura FAC-00002). **ORD-00003 no debe aparecer** (se eliminó con su recolección).
    - **Ver el modal en vivo:** en la carga **EMP-00068** (S7 + S8, sin empacar) pulsar **Empacar**: revisar los campos (Cliente del envío, Tipo de servicio, Consignatario «Del directorio» / «Nuevo», Número de envío, Factura del cliente, Paquetes, Notas); la lista **«Del directorio»** ahora debe cargar con «AxisCare». Escribir una factura (por ejemplo FAC-PRUEBA-1): debe salir **«El número de factura lo asigna Teikem para este cliente; déjelo en blanco.»** (L1). Con la factura en blanco, **Empacar y crear envío** → «Empacada: se creó el envío ORD-0000N.»
    - **Eliminar una empacada (11.13):** en **EMP-00069** pulsar **Eliminar**: como ORD-00001 sigue en Sometido, se elimina y el envío se da de baja (P1 vuelve a subir 3). Si antes se mueve ORD-00001 de estatus en Envíos, debe salir «La orden de la recolección … ya avanzó a '…'; la recolección ya no se puede eliminar.» (**esa rama no se probó**).

**Con el Operador 1** (`teikem+prueba-depot-operador1@cerevelo.com`)

21. **Almacén → Llegadas y salidas.** Debe ver la lista con **Recibir** y **Tomar**, y **no** ver **Asignar** ni, en la pestaña de salida, **Nuevo aviso de salida** (P.7). Con **Solo los asignados a mí** no debe salir ningún aviso por recibir (los suyos ya están recibidos).
22. **Recolección y empaque.** Debe poder recolectar y eliminar, y **no** debe poder empacar (el API le contesta 403 «Falta el permiso 'orders.create'.»): ver si el botón **Empacar** no aparece o avisa.
23. **Recolección y empaque → Reabasto.** Lista de tareas (vacía) y el botón «Correr reabasto» (no se pulsó).

### B. En el aparato (hace falta uno físico o el emulador)

Registrar el aparato con un código nuevo (punto 2) y entrar con nombre + PIN.

24. **«¿Quién eres?»**: deben salir PRUEBA Operador 1, PRUEBA Operador 2 y PRUEBA Supervisor de almacén (y dos usuarios reales con PIN). Con un PIN equivocado: «PIN incorrecto.» (el bloqueo de 15 minutos no se probó).
25. **Operador 1 → Mis tareas.** «Por recibir»: nada asignado a él. **«Ver lo que nadie tiene asignado (4)»**: LLE-00004, LLE-00009, LLE-00010 y LLE-00014, cada uno con **Tomar**. **No** debe ver LLE-00018 (T2, del Operador 2), ni «Ver lo asignado a otras personas», ni **Reasignar**. En «Por despachar», sin asignar: SAL-00002, SAL-00011 y SAL-00012.
26. **Operador 2 → Mis tareas.** «Por recibir (1)»: **LLE-00018 · PRUEBA-T2**. En **Acomodar**: la tarea de **P3 × 2** (recibo REC-00031) como «Asignada a ti», y las tres sin asignar (P1 × 6, P3 × 6, P1 × 8).
27. **Supervisor → Mis tareas.** Sección **«Ver lo asignado a otras personas»** con LLE-00018 «Asignado a: PRUEBA Operador 2» y el botón **Reasignar**; al tocarlo, la lista de personas y «Sin asignar».
28. **Recibir de verdad en el aparato** (lo que solo se hizo por API): con el Operador 2, **Recibir** → LLE-00018 (P2 × 6). Comprobar: «Lo que dice el documento», cantidad en 1 al tocar el renglón, **Agregar**, **Quitar** con su diálogo, un SKU que no está en el aviso («Ese producto … no está en …»), los tres botones **Recibir una parte / Confirmar recibo / Cancelar recibo** con sus ayudas, «Recibo enviado a la cola» y **Sincronizar ahora** → «Todo enviado.».
29. **Staging lleno** (6.2): poner el cupo de R1 en 8 (web, Posiciones), sincronizar y capturar 10 en un aviso: debe salir la advertencia amarilla «Lo capturado (10) no cabe en el staging (libre: …)». Ojo: R1 tiene hoy 22 unidades sin acomodar, así que el «libre» saldrá en 0. Devolver el cupo a 410.
30. **Seleccionar varios** en Recibir (7.1–7.3) con LLE-00009 y LLE-00010: título «LLE-… + LLE-…» y una sola pantalla.
31. **Acomodar** (5.13–5.16, 5.18): con el Operador 1, tomar la tarea de P1 × 8: «Posición sugerida», «Pendiente de acomodar: 8», y el reparto con «Cantidad por posición».
32. **Despacho** (10.1–10.9, 10.14–10.17, 10.20–10.22): con el Operador 1, abrir SAL-00011 o SAL-00012: «Falta por sacar», posición reservada, el tope «No puedes sacar más de lo reservado (1).», «Ya sacado», **Terminar** → **Despachar**. **Seleccionar varios** con los dos. Y **Despachar sin documento** (debe verse: la compañía no exige documento) con sus motivos.
33. **Sin señal** (8.14 y 8.22, no ejecutados): en modo avión, **Tomar** no debe poderse y **Reasignar** debe decir «Para reasignar hace falta señal.».
34. **Dos tomando lo mismo** (8.13): comprobado por el API (409 «Ese documento ya está asignado a otra persona; pídale a un supervisor que lo reasigne.»); en el aparato, con dos sesiones y la lista vieja en una.
35. **El asignado a otro** (8.26): con el Operador 1, escribir **PRUEBA-T2** en Recibir: ver si el aparato deja abrirlo aunque sea del Operador 2 (el diseño dice que la asignación no bloquea).

## 5. Qué quedó sin ejecutar y por qué

| Paso | Motivo |
|---|---|
| **4.4**, **7.8** (y la parte «otro cliente» de 10.15) | La base tiene un solo cliente y un solo almacén en Advance Depot. |
| **8.14**, **8.22** | «Sin señal» solo existe en un aparato físico (modo avión). |
| **11.11, 11.12, 11.13, 11.17** | **Ya ejecutados en la 2.ª vuelta (2026-12-02)**, con tarifa. De 11.13 solo queda sin probar la rama «la orden ya avanzó de estatus» (exige mover el envío en Envíos/Despacho, fuera de este libreto). |
| **«Correr reabasto»** (11.19) | Opcional; habría creado tareas sobre el inventario real de la copia. Solo se listó. |
| **Bloqueo del PIN por 15 minutos** (1.4, paso 3) | No se provocó para no bloquear a un usuario de la prueba; sí se probó «PIN incorrecto.» una vez. |
| **5.9 contra el servidor** | La validación es local del aparato; mandarlo habría metido inventario de más. |
| **Todo lo visual y lo local del aparato** | 77 pasos quedaron «✔ por API · ver en pantalla»: van en la guía de la sección 4. |

## 6. Cosas que se hicieron fuera de la letra del libreto (para que no sorprendan)

- Se **aceptaron los términos** con los cuatro usuarios de prueba (el API lo exige antes de cualquier otra llamada).
- Se **canceló S3** (SAL-00003) después de cerrarlo con faltante, para liberar el P1 (L3).
- Se creó un aviso extra **LLE-00022 · PRUEBA-T6** (P3 × 2) para el paso 8.35, y **N1b** (LLE-00012) para la variante 5.18.
- **T2** se dejó asignado otra vez al **Operador 2** al final de 8.21 (el libreto lo permite).
- El **recibo de A3** (REC-00015) se eliminó en 3.20 (el libreto da a elegir).
- En la 1.ª vuelta el consignatario «AxisCare» del directorio se tomó con el Administrador (L2); en la 2.ª lo leyó el propio Supervisor.
- **2.ª vuelta:** para 11.13 se creó una recolección extra **E3 = EMP-00077** (P1 × 1), se empacó (ORD-00003) y se eliminó, en vez de eliminar E1; así E1 queda empacada con ORD-00001 para verla en pantalla. El contrato **PRUEBA-TARIFA-1** y el permiso `locations.read` no los puse yo: ya estaban al empezar la 2.ª vuelta.
- Se provocaron además los errores del anexo B que no tienen paso propio: cancelar un aviso con recibo abierto (409), eliminar un recibo con tandas (409), asignar a quien no es miembro (400) y cancelar un aviso de salida ya despachado (422): los cuatro con el mensaje exacto del anexo.
- Los guiones y la bitácora de llamadas de esta ejecución están fuera del repositorio, en la carpeta temporal de la sesión.


## 7. Detalle paso por paso

### Preparación 1.2 (permisos P.1–P.9)

| Paso | Resultado | Detalle (respuesta del API o consulta) |
|---|---|---|
| P.1 | ✔ | GET /roles como Administrador: 11 roles, entre ellos PRUEBA Supervisor de almacén y PRUEBA Operador de almacén (antes hubo que aceptar los términos: 403 legal_acceptance_required) |
| P.2 | ✔ por API · ver en pantalla | rol PRUEBA Supervisor de almacén: 50 permisos; tiene todos los ✔ de la columna Supervisor (las dos tablas de 1.2). La agrupación por categoría solo se ve en pantalla |
| P.3 | ✔ | rol PRUEBA Operador de almacén: 42 permisos; sin warehouse.manage, exitnotice.create, warehouse.app.viewall, warehouse.app.reassign, orders.*, warehouse.adjust; con los 4 que usa el libreto |
| P.4 | ✔ | GET /users?q=PRUEBA: los cuatro usuarios, activos, membresía ACTIVE |
| P.5 | ✔ | roles: Supervisor → PRUEBA Supervisor de almacén; Operador 1 y 2 → PRUEBA Operador de almacén; Administrador → TenantAdmin; extraPermissions vacío en los cuatro |
| P.6 | ✔ por API · ver en pantalla | /me del Supervisor: tiene warehouse.receive, warehouse.manage, exitnotice.create y pickbatches.view (botones solo en pantalla) |
| P.7 | ✔ por API · ver en pantalla | /me del Operador 1: sin warehouse.manage ni exitnotice.create; POST /asns/{id}/assign como Operador 1 → 403 |
| P.8 | ✔ por API · ver en pantalla | entrada al aparato como Supervisor (PIN): tiene warehouse.app.viewall y warehouse.app.reassign; se comprueba de verdad en el libreto 8 |
| P.9 | ✔ por API · ver en pantalla | entrada al aparato como Operador 1: sin warehouse.app.viewall ni warehouse.app.reassign |

### Preparación 1.4 (aparatos)

| Paso | Resultado | Detalle (respuesta del API o consulta) |
|---|---|---|
| 1.4.1 | ✔ | POST /devices como Administrador ×2: PRUEBA-AP1 «PRUEBA Aparato 1» y PRUEBA-AP2 «PRUEBA Aparato 2»; código de registro de 8 caracteres, vence en 24 h (el Supervisor recibe 403) |
| 1.4.2 | ✔ | POST /devices/enroll con cada código → 200 (Advance Depot, ALM-DEPOT, PUTAWAY); repetir el mismo código → 401 «El código de registro no es válido o venció.» |
| 1.4.3 | ✔ | entrada con nombre + PIN de Operador 1, Operador 2 y Supervisor → 200; PIN equivocado → 401 «PIN incorrecto.» (no se probó el bloqueo de 15 minutos para no bloquear al usuario) |
| 1.4.4 | ✔ por API · ver en pantalla | GET /warehouses desde el aparato: un solo almacén, ALM-DEPOT, modo «Con acomodo», posición de recepción R1; los mosaicos solo en un aparato |
| 1.4.5 | ✔ | POST /auth/device/users: PRUEBA Operador 1, PRUEBA Operador 2 y PRUEBA Supervisor de almacén (más dos usuarios reales con PIN) |

### Libreto 1

| Paso | Resultado | Detalle (respuesta del API o consulta) |
|---|---|---|
| 1.1 | ✔ por API · ver en pantalla | GET asns como Supervisor 200, 0 avisos; titulo y pestañas solo en pantalla |
| 1.2 | ✔ por API · ver en pantalla | modal solo en pantalla; el Supervisor tiene warehouse.receive |
| 1.3 | ✔ por API · ver en pantalla | API 400: «Indique el cliente dueño de la mercancía del aviso de llegada.» y (con cliente, sin líneas) «Indique al menos una línea.»; «Elija el almacén.» no lo devuelve el API (sin almacén usa el único activo): ese texto es validación del formulario web |
| 1.4 | ✔ por API · ver en pantalla | selector de producto solo en pantalla |
| 1.6 | ✔ | API 400 lines[1].expectedQty: «La cantidad esperada debe ser mayor que cero.» |
| 1.5 | ✔ por API · ver en pantalla | líneas P1×15 y P2×8 aceptadas; precio unitario devuelto=[None, None] (los productos no tienen costo en la base); filtro de productos por cliente solo en pantalla |
| 1.7 | ✔ | LLE-00001 · PRUEBA-A1, estatus Esperada (EXPECTED), esperado 23.0, 2 líneas, postedQty 0 |
| 1.8 | ✔ por API · ver en pantalla | el PATCH del aviso no admite cambiar el cliente (AsnUpdateRequest no trae ClientPublicId); el formulario se ve en pantalla |
| 1.9 | ✔ | PATCH 200; esperado total 25.0 |
| 1.10 | ✔ | assign 200; asignado a PRUEBA Operador 1; (negativo) el Operador 1 intentando asignar recibe 403 |
| 1.11 | ✔ | assignedToMe como Operador 1 → ['LLE-00001'] |
| 1.12 | ✔ | LLE-00002 creado, Esperada |
| 1.13 | ✔ por API · ver en pantalla | diálogo de confirmación solo en pantalla |
| 1.14 | ✔ | cancel 200: Cancelada (CANCELLED) |

### Libreto 2

| Paso | Resultado | Detalle (respuesta del API o consulta) |
|---|---|---|
| 2.1 | ✔ por API · ver en pantalla | navegación y modal solo en pantalla |
| 2.2 | ✔ por API · ver en pantalla | texto del campo solo en pantalla; se crea sin stagingBinId y el API usa R1 |
| 2.3 | ✔ | carrier CAMION-01 y reference BL-A1 guardados en el encabezado |
| 2.4 | ✔ | REC-00013 creado, Descargando (RECEIVING); esperado 15/10, recibido 15/10; el aviso enlaza REC-00013 |
| 2.5 | ✔ | aviso A1 sigue Esperada |
| 2.6 | ✔ por API · ver en pantalla | botones solo en pantalla |
| 2.7 | ✔ por API · ver en pantalla | diálogo solo en pantalla |
| 2.8 | ✔ | confirm 200 (la respuesta se perdió por un error de mi script; releído): REC-00013 Completado(RECEIVED) lineas=[('10270KDRSV-1', 15.0, 15.0, 0.0, 0.0), ('10136', 10.0, 10.0, 0.0, 0.0)] tareas=[(24, '10270KDRSV-1', 15.0, 'R1', '02-A-23', 'PENDING', None), (25, '10136', 10.0, 'R1', '01-A-24', 'PENDING', None)] tandas=[]; aviso Recibida |
| 2.9 | ✔ | start x2 → [200, 200]; [('10270KDRSV-1', 'En proceso', 'PRUEBA Operador 1'), ('10136', 'En proceso', 'PRUEBA Operador 1')] |
| 2.10 | ✔ | complete x2 → [(200, '02-A-23'), (200, '01-A-24')] |
| 2.11 | ✔ | recibo Acomodado (PUTAWAY); tareas ['Completada', 'Completada'] (código DONE) |
| 2.12 | ✔ | existencia P1=15.0 P2=10.0 (antes 0 y 0) |
| 2.13 | ✔ | 422 «El aviso de llegada no está pendiente de recibir.» |

### Libreto 3

| Paso | Resultado | Detalle (respuesta del API o consulta) |
|---|---|---|
| 3.1 | ✔ | REC-00014 Descargando(RECEIVING) lineas=[('10270KDRSV-1', 15.0, 15.0, 0.0, 0.0), ('10209', 6.0, 6.0, 0.0, 0.0)] tareas=[] tandas=[] |
| 3.2 | ✔ | 200 REC-00014 Descargando(RECEIVING) lineas=[('10270KDRSV-1', 15.0, 5.0, -10.0, 0.0), ('10209', 6.0, 6.0, 0.0, 0.0)] tareas=[] tandas=[] (diferencia P1 -10.0; textos y color solo en pantalla) |
| 3.3 | ✔ por API · ver en pantalla | ayuda del botón solo en pantalla; hay 11 unidades sin asentar (5+6) |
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

### Libreto 4

| Paso | Resultado | Detalle (respuesta del API o consulta) |
|---|---|---|
| 4.1 | ✔ por API · ver en pantalla | botón activo/apagado solo en pantalla; hay 4 avisos por recibir (A3, M1, M2, M3) |
| 4.2 | ✔ por API · ver en pantalla | diálogo solo en pantalla |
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

### Libreto 5

| Paso | Resultado | Detalle (respuesta del API o consulta) |
|---|---|---|
| 5.1 | ✔ por API · ver en pantalla | sync del aparato como Operador 1: asignados a él ['LLE-00011'] (Por recibir 1); el rótulo «Llega …» solo en el aparato |
| 5.2 | ✔ por API · ver en pantalla | pantalla Recibir solo en el aparato; N1 llega en la sincronización con assignedToUserId = Operador 1 |
| 5.3 | ✔ por API · ver en pantalla | búsqueda local por referencia PRUEBA-N1 → ['LLE-00011']; almacén PUTAWAY (Con acomodo) |
| 5.4 | ✔ por API · ver en pantalla | líneas bajadas: [('10270KDRSV-1', 12.0, 0.0), ('10136', 6.0, 0.0)] (Esperado 12/6 · Recibido 0) |
| 5.5 | ✔ por API · ver en pantalla | captura local en el aparato (no hay llamada al API hasta confirmar) |
| 5.6 | ✔ por API · ver en pantalla | captura local en el aparato (no hay llamada al API hasta confirmar) |
| 5.7 | ✔ por API · ver en pantalla | captura local en el aparato (no hay llamada al API hasta confirmar) |
| 5.8 | ✔ por API · ver en pantalla | captura local en el aparato (no hay llamada al API hasta confirmar) |
| 5.9 | ✔ por API · ver en pantalla | validación local del aparato; NO se mandó al servidor (el API, por diseño, acepta un producto fuera del documento como línea extra y eso habría metido inventario) |
| 5.10 | ✔ | POST /receipts (confirm=true, cola del aparato) → 200 REC-00022 Completado(RECEIVED) lineas=[('10270KDRSV-1', 12.0, 12.0, 0.0, 0.0), ('10136', 6.0, 6.0, 0.0, 0.0)] tareas=[(34, '10270KDRSV-1', 12.0, 'R1', '02-B-23', 'PENDING', None), (35, '10136', 6.0, 'R1', '02-B-23', 'PENDING', None)] tandas=[] |
| 5.11 | ✔ | el envío de la cola fue aceptado (200); el texto «Todo enviado.» solo en el aparato |
| 5.12 | ✔ | REC-00022 Completado(RECEIVED) lineas=[('10270KDRSV-1', 12.0, 12.0, 0.0, 0.0), ('10136', 6.0, 6.0, 0.0, 0.0)] tareas=[(34, '10270KDRSV-1', 12.0, 'R1', '02-B-23', 'PENDING', None), (35, '10136', 6.0, 'R1', '02-B-23', 'PENDING', None)] tandas=[]; aviso Recibida |
| 5.13 | ✔ por API · ver en pantalla | cola de acomodo en el aparato: [('10270KDRSV-1', 12.0, 'R1', 'ALM-DEPOT', None), ('10136', 6.0, 'R1', 'ALM-DEPOT', None)] |
| 5.14 | ✔ | sugerencias: [('02-B-23', 'Reserva vacía'), ('02-B-24', 'Reserva vacía'), ('02-C-24', 'Reserva vacía')]; pendiente de acomodar 12.0 |
| 5.15 | ✔ | 200 P1 quedó en 02-B-23 |
| 5.16 | ✔ | 200 P2 quedó en 02-B-24; tareas abiertas de ese recibo: 0 (quedan en la cola del almacén las tareas reales de REC-00005, ajenas a la prueba) |
| 5.17 | ✔ | REC-00022 Acomodado(PUTAWAY) lineas=[('10270KDRSV-1', 12.0, 12.0, 0.0, 0.0), ('10136', 6.0, 6.0, 0.0, 0.0)] tareas=[(34, '10270KDRSV-1', 12.0, 'R1', '02-B-23', 'DONE', 'PRUEBA Operador 1'), (35, '10136', 6.0, 'R1', '02-B-24', 'DONE', 'PRUEBA Operador 1')] tandas=[] |
| 5.18 | ✔ | N1b LLE-00012 recibido en el aparato (REC-00023); reparto de 5 por posición → movimientos [('02-C-24', 5.0), ('03-B-23', 5.0), ('03-B-25', 2.0)]; recibo Acomodado |

### Libreto 6

| Paso | Resultado | Detalle (respuesta del API o consulta) |
|---|---|---|
| 6.0 | ✔ | (preparación) el Supervisor pone el cupo de R1 en 8 (original 410) → 200 cupo 8 |
| 6.1 | ✔ por API · ver en pantalla | N2 LLE-00013 bajado al aparato: [('10270KDRSV-1', 15.0, 0.0)] |
| 6.2 | ✔ por API · ver en pantalla | el cupo de R1 quedó en 8 por el API durante la prueba (R1 vacío → libre 8); la sincronización de posiciones le manda el cupo al aparato (ahora: 410). La advertencia amarilla al capturar 10 es un cálculo local: solo en el aparato |
| 6.3 | ✔ por API · ver en pantalla | captura local; 5 ≤ 8, sin advertencia |
| 6.4 | ✔ por API · ver en pantalla | botones solo en el aparato |
| 6.5 | ✔ | POST /receipts/part → 200 REC-00024 Descargando(RECEIVING) lineas=[('10270KDRSV-1', 15.0, 5.0, -10.0, 5.0)] tareas=[(37, '10270KDRSV-1', 5.0, 'R1', '02-B-23', 'PENDING', None)] tandas=[(1, 'PRUEBA Operador 1', 5.0, 1)] |
| 6.6 | ✔ | REC-00024 Descargando(RECEIVING) lineas=[('10270KDRSV-1', 15.0, 5.0, -10.0, 5.0)] tareas=[(37, '10270KDRSV-1', 5.0, 'R1', '02-B-23', 'PENDING', None)] tandas=[(1, 'PRUEBA Operador 1', 5.0, 1)]; aviso Esperada |
| 6.7 | ✔ | acomodo en el aparato: [('10270KDRSV-1', 5.0, 200, '02-B-23')] |
| 6.8 | ✔ por API · ver en pantalla | el aparato vuelve a bajar N2 con ya recibido 5.0 de 15.0 |
| 6.9 | ✔ | 200 REC-00024 Descargando(RECEIVING) lineas=[('10270KDRSV-1', 15.0, 10.0, -5.0, 10.0)] tareas=[(37, '10270KDRSV-1', 5.0, 'R1', '02-B-23', 'DONE', 'PRUEBA Operador 1'), (38, '10270KDRSV-1', 5.0, 'R1', '02-C-24', 'PENDING', None)] tandas=[(1, 'PRUEBA Operador 1', 5.0, 1), (2, 'PRUEBA Operador 1', 5.0, 1)] |
| 6.10 | ✔ | [('10270KDRSV-1', 5.0, 200, '02-C-24')]; recibo Descargando |
| 6.11 | ✔ | 200 REC-00024 Completado(RECEIVED) lineas=[('10270KDRSV-1', 15.0, 15.0, 0.0, 10.0)] tareas=[(37, '10270KDRSV-1', 5.0, 'R1', '02-B-23', 'DONE', 'PRUEBA Operador 1'), (38, '10270KDRSV-1', 5.0, 'R1', '02-C-24', 'DONE', 'PRUEBA Operador 1'), (39, '10270KDRSV-1', 5.0, 'R1', '02-C-24', 'PENDING', None)] tandas=[(1, 'PRUEBA Operador 1', 5.0, 1), (2, 'PRUEBA Operador 1', 5.0, 1)]; aviso Recibida |
| 6.12 | ✔ | [('10270KDRSV-1', 5.0, 200, '02-C-24')]; recibo Acomodado; P1 +15.0 |
| 6.13 | ✔ por API · ver en pantalla | «Cancelar recibo» es local del aparato (no manda nada): N2b LLE-00014 creado y sin recibo en el servidor (Esperada); el diálogo solo en el aparato |
| 6.14 | ✔ | cupo de R1 devuelto a 410 |

### Libreto 7

| Paso | Resultado | Detalle (respuesta del API o consulta) |
|---|---|---|
| 7.1 | ✔ por API · ver en pantalla | sin asignar a la vista del Operador 1: ['LLE-00004', 'LLE-00009', 'LLE-00010', 'LLE-00014', 'LLE-00015', 'LLE-00016'] |
| 7.2 | ✔ por API · ver en pantalla | selección múltiple solo en el aparato |
| 7.3 | ✔ por API · ver en pantalla | pantalla única solo en el aparato |
| 7.4 | ✔ por API · ver en pantalla | captura local |
| 7.5 | ✔ | dos POST /receipts con la misma llave de camión → 200 / 200  |
| 7.6 | ✔ | carga RCM-00003: CONFIRMED, miembros [('REC-00025', 'LLE-00015', 'Completado'), ('REC-00026', 'LLE-00016', 'Completado')]; avisos RECEIVED/RECEIVED |
| 7.7 | ✔ | [('10136', 6.0, 200, '02-B-24'), ('10209', 4.0, 200, '03-A-23')]; recibos ['PUTAWAY', 'PUTAWAY'] |
| 7.8 | no ejecutado | condición de la base: no hay avisos de otro cliente dueño en Advance Depot (un solo cliente) |

### Libreto 8

| Paso | Resultado | Detalle (respuesta del API o consulta) |
|---|---|---|
| 8.1 | ✔ | cinco avisos Esperada: {'T1': 'LLE-00017', 'T2': 'LLE-00018', 'T3': 'LLE-00019', 'T4': 'LLE-00020', 'T5': 'LLE-00021'} |
| 8.2 | ✔ | asignados: {'T1': 'PRUEBA Operador 1', 'T2': 'PRUEBA Operador 2', 'T3': None, 'T4': None, 'T5': 'PRUEBA Operador 1'} |
| 8.3 | ✔ | filtro «Solo los asignados a mí» como Supervisor → 0 avisos |
| 8.4 | ✔ por API · ver en pantalla | Operador 1: asignados ['LLE-00017', 'LLE-00021']; sin asignar ['LLE-00004', 'LLE-00009', 'LLE-00010', 'LLE-00014', 'LLE-00019', 'LLE-00020'] (son 6, no 2: además de T3 y T4 siguen sin asignar A3, M4, M5 y N2b que dejaron los libretos 3, 4 y 6). OJO: el servidor manda al aparato TODOS los avisos ([('LLE-00018', 19)] incluido T2); ocultar lo de otros lo hace la app |
| 8.5 | ✔ por API · ver en pantalla | color del mosaico y rótulos solo en el aparato |
| 8.6 | ✔ por API · ver en pantalla | Operador 2 (Aparato 2): asignados ['LLE-00018']; sin asignar 6 |
| 8.7 | ✔ por API · ver en pantalla | Supervisor en el aparato: asignado a otras personas [('LLE-00017', 'PRUEBA Operador 1'), ('LLE-00018', 'PRUEBA Operador 2'), ('LLE-00021', 'PRUEBA Operador 1')]; GET assignees 200 |
| 8.8 | ✔ por API · ver en pantalla | Operador 1 en el aparato: GET assignees → 403; intentar reasignar T2 → 403 |
| 8.9 | ✔ por API · ver en pantalla | ayuda y botones solo en el aparato |
| 8.10 | ✔ | Tomar T3 → 200; Operador 2 ahora tiene ['LLE-00018', 'LLE-00019'] |
| 8.11 | ✔ | web: T3 asignado a PRUEBA Operador 2 |
| 8.12 | ✔ por API · ver en pantalla | Operador 1: asignados ['LLE-00017', 'LLE-00021']; T3 ya no está entre los libres; T4 sí |
| 8.13 | ✔ | Operador 1 toma T4 → 200; Operador 2 toma T4 → 409 «Ese documento ya está asignado a otra persona; pídale a un supervisor que lo reasigne.»; el Supervisor lo devuelve a Sin asignar → 200 |
| 8.14 | no ejecutado | solo con un aparato físico (modo avión) |
| 8.15 | ✔ por API · ver en pantalla | botón Reasignar solo en el aparato; el Supervisor tiene warehouse.app.reassign + viewall |
| 8.16 | ✔ por API · ver en pantalla | lista de personas para reasignar: ['Administrador Advance', 'Daniel Montañez', 'Jarvis Rodriguez', 'Luis Casado', 'Neda L. Ramos', 'PRUEBA Administrador Depot', 'PRUEBA Operador 1', 'PRUEBA Operador 2', 'PRUEBA Supervisor de almacén'] |
| 8.17 | ✔ | reasignar T2 desde el aparato (sesión de PIN del Supervisor) → 200, asignado a PRUEBA Operador 1 |
| 8.18 | ✔ | web: T2 asignado a PRUEBA Operador 1 |
| 8.19 | ✔ por API · ver en pantalla | Operador 1: ['LLE-00017', 'LLE-00018', 'LLE-00021'] |
| 8.20 | ✔ por API · ver en pantalla | Operador 2: ['LLE-00019'] |
| 8.21 | ✔ | T2 a Sin asignar → 200; lo ven libre los dos operadores: True; después se volvió a asignar al Operador 2 → 200 |
| 8.22 | no ejecutado | solo con un aparato físico (modo avión) |
| 8.23 | ✔ | Operador 1 (Aparato 1) recibe T1 → 200 REC-00027; Operador 2 (Aparato 2) recibe T3 → 200 REC-00028 |
| 8.24 | ✘ | recibos REC-00027 y REC-00028 Completado, avisos Recibida, recibido por ['REC-00027/PRUEBA Operador 1\r', 'REC-00028/PRUEBA Operador 2']; PERO las tareas de acomodo quedan SIN asignar ([None, None]), no a nombre de quien confirmó como dice el libreto |
| 8.25 | ✔ | REC-00029 Descargando(RECEIVING) lineas=[('10270KDRSV-1', 8.0, 4.0, -4.0, 4.0)] tareas=[(44, '10270KDRSV-1', 4.0, 'R1', '02-C-24', 'PENDING', None)] tandas=[(1, 'PRUEBA Operador 1', 4.0, 1)] |
| 8.26 | ✔ por API · ver en pantalla | T5 llega al Aparato 2 con ya recibido 4.0 de 8 (asignado al Operador 1). Si la app deja ABRIRLO por referencia a quien no ve todo solo se sabe en el aparato. La autoasignación al capturar (take MOBILE_RECEIVE) responde 409 «Ese documento ya está asignado a otra persona; pídale a un supervisor que lo reasigne.» |
| 8.27 | ✔ | Operador 2 confirma los 4 restantes («Confirmar recibo») → 200 REC-00029 Completado(RECEIVED) lineas=[('10270KDRSV-1', 8.0, 8.0, 0.0, 4.0)] tareas=[(44, '10270KDRSV-1', 8.0, 'R1', '02-C-24', 'PENDING', None)] tandas=[(1, 'PRUEBA Operador 1', 4.0, 1)] |
| 8.28 | ✔ | Operador 1 recibe T4 completo → 200 REC-00030 (al capturar la primera línea la app lo toma: take → 200) |
| 8.29 | ✔ | tres tareas Pendiente; asignadas a: [('10270KDRSV-1', None), ('10136', None), ('10209', None)] → quedaron SIN ASIGNAR |
| 8.30 | ✔ | {'10270KDRSV-1': 'PRUEBA Operador 1', '10136': 'PRUEBA Operador 2', '10209': 'PRUEBA Operador 2'} (negativo: el Operador 1 intentando asignar una tarea → 403) |
| 8.31 | ✔ por API · ver en pantalla | acomodos asignados al Operador 1: ['10270KDRSV-1'] |
| 8.32 | ✔ por API · ver en pantalla | acomodos asignados al Operador 2: ['10136', '10209'] |
| 8.33 | ✔ | [('op1', 'P1', 200, '02-C-24'), ('op2', 'P2', 200, '02-B-24'), ('op2', 'P3', 200, '03-A-23')] |
| 8.34 | ✔ | recibo Acomodado; tareas {'10270KDRSV-1': ('DONE', 'PRUEBA Operador 1'), '10136': ('DONE', 'PRUEBA Operador 2'), '10209': ('DONE', 'PRUEBA Operador 2')} |
| 8.35 | ✔ | recibo REC-00031 (aviso LLE-00022, P3×2): tarea 48 asignada al Operador 1 (la ve: True) y reasignada al Operador 2 por la web → Operador 1 la ve: False; Operador 2 la ve: True. La tarea queda PENDIENTE a nombre del Operador 2 |

### Libreto 9

| Paso | Resultado | Detalle (respuesta del API o consulta) |
|---|---|---|
| 9.1 | ✔ por API · ver en pantalla | modal y ayuda solo en pantalla; el Supervisor tiene exitnotice.create |
| 9.2 | ✔ por API · ver en pantalla | POST vacío → 400 «Escoja el cliente dueño de la mercancía.» {"clientPublicId": ["Escoja el cliente dueño de la mercancía."]}; con cliente y sin líneas → 400 «Agregue al menos un producto al aviso de salida.» {"lines": ["Agregue al menos un producto al aviso de salida."]}. (El API no exige almacén cuando hay uno solo: el error de almacén es del formulario.) Negativo: el Operador 1 creando un aviso de salida → 403 |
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
| 9.12 | ✔ por API · ver en pantalla | ventana solo en pantalla; S1 tiene reservado 8.0 unidades en 2 líneas y canDispatch=True |
| 9.13 | ✔ | despacho EMP-00061 → 200; S1 Despachado parcial; despachado 5.0  |
| 9.14 | ✔ | P2 = 4 con 3 reservados → 409 «No se puede despachar más de lo reservado de 10136 (3). Reserve primero el pendiente.» (el texto corto del libreto «No puede despachar más de lo reservado.» es la validación del formulario web: a verificar en pantalla) |
| 9.15 | ✔ | despacho EMP-00062 → 200; S1 Despachado; despachos [('EMP-00061', 'COLLECTED', 5.0), ('EMP-00062', 'COLLECTED', 3.0)] |
| 9.16 | ✔ | GET pick-batches/documents: SAL-00001 Despachado, sacado 8 de 8, recolecciones EMP-00061 (5) y EMP-00062 (3), Recolectada, por PRUEBA Operador 1 |

### Libreto 10

| Paso | Resultado | Detalle (respuesta del API o consulta) |
|---|---|---|
| 10.1 | ✔ por API · ver en pantalla | avisos de salida asignados al Operador 1 en el aparato: ['SAL-00005', 'SAL-00006', 'SAL-00007', 'SAL-00008']; sin asignar: ['SAL-00002']; la compañía no exige documento (dispatchRequirement FREE) → debe verse «Despachar sin documento» |
| 10.2 | ✔ por API · ver en pantalla | S5 SAL-00005 en el aparato; falta por sacar: [('10270KDRSV-1', 4.0, [('02-A-23', 4.0)]), ('10136', 2.0, [('01-A-24', 2.0)])] |
| 10.3 | ✔ por API · ver en pantalla | posición reservada por el sistema para P1: 02-A-23 |
| 10.4 | ✔ por API · ver en pantalla | reservado en esa posición: 4.0 |
| 10.5 | ✔ por API · ver en pantalla | el tope «No puedes sacar más de lo reservado (4).» es validación local del aparato; mandando 9 al servidor igual lo rechaza: 409 «No se puede despachar más de lo reservado de 10270KDRSV-1 (4). Reserve primero el pendiente.» |
| 10.6 | ✔ por API · ver en pantalla | captura local |
| 10.7 | ✔ por API · ver en pantalla | captura local |
| 10.8 | ✔ por API · ver en pantalla | resumen solo en el aparato |
| 10.9 | ✔ | POST dispatch (cola del aparato) → 200 EMP-00063 |
| 10.10 | ✔ | S5 Despachado; despachos [('EMP-00063', 6.0)]; P1 −4.0, P2 −2.0; en Por documento: [('EMP-00063', 'Recolectada')] |
| 10.11 | ✔ | S6: sacar 4 de 6 → 200 EMP-00064 |
| 10.12 | ✔ | S6 Despachado parcial; despachado 4.0; reservado 2.0 |
| 10.13 | ✔ | sacar los 2 restantes → 200 EMP-00065; S6 Despachado |
| 10.14 | ✔ por API · ver en pantalla | ayuda solo en el aparato |
| 10.15 | ✔ por API · ver en pantalla | selección solo en el aparato (no hay avisos de otro cliente en la base) |
| 10.16 | ✔ por API · ver en pantalla | banner solo en el aparato |
| 10.17 | ✔ por API · ver en pantalla | captura local |
| 10.18 | ✔ | POST pick-batches/groups → 200 EMP-00068 |
| 10.19 | ✔ | carga recolectada EMP-00068 estatus COLLECTED; S7 Despachado, S8 Despachado |
| 10.20 | ✔ por API · ver en pantalla | pantalla solo en el aparato; la compañía tiene dispatchRequirement = FREE |
| 10.21 | ✔ por API · ver en pantalla | captura local |
| 10.22 | ✔ | motivos: ['Muestra', 'Uso interno', 'Retiro del dueño', 'Retiro del cliente', 'Venta', 'Otro'] |
| 10.23 | ✔ | POST manual-issues → 200 DMA-00017; P1 −2.0 |

### Libreto 11

| Paso | Resultado | Detalle (respuesta del API o consulta) |
|---|---|---|
| 11.1 | ✔ por API · ver en pantalla | como Operador 1: Por documento 200 (6), Cargas 200 (1), Por movimiento 200 (84); títulos y pestañas solo en pantalla |
| 11.2 | ✔ por API · ver en pantalla | grilla y nota solo en pantalla |
| 11.3 | ✔ por API · ver en pantalla | opciones de salida de P1 (GET inventory/exit-options → 200); el selector solo se ve en pantalla |
| 11.4 | ✔ | EMP-00069 Recolectada; P1 −3.0; salió de [('10270KDRSV-1', 3.0, '02-A-23')] |
| 11.5 | ✔ | lista Por movimiento: EMP-00069 Recolectada total 3.0 |
| 11.6 | ✔ | 400 «Datos inválidos.» {"lines": ["Indique al menos una línea a recolectar."]} |
| 11.7 | ✔ | 409 «Inventario insuficiente de 10270KDRSV-1 en ALM-DEPOT: disponible 78, solicitado 99999.» (code insufficient_stock) |
| 11.8 | ✔ | P1 (AxisCare) + LABEL (producto propio de la compañía; no hay otro cliente) → 400 «Una recolección solo puede tener productos de un mismo dueño.» {"lines": ["Una recolección solo puede tener productos de un mismo dueño."]} |
| 11.9 | ✔ por API · ver en pantalla | (2.ª vuelta, 2026-12-02) modal solo en pantalla; E1 canPack=True. El directorio ya carga para el Supervisor: GET /locations → 200, ['Advance Depot (COMPANY)', 'AxisCare (DELIVERY)'] |
| 11.10 | ✘ | (2.ª vuelta, 2026-12-02) directorio: ya funciona (consignatario «AxisCare» leído con el Supervisor). Factura FAC-PRUEBA-1: el API sigue rechazando → 400 «El número de factura lo asigna Teikem para este cliente; déjelo en blanco.» {"clientInvoiceNumber": ["El número de factura lo asigna Teikem para este cliente; déjelo en blanco."]} (AxisCare no asigna su número de factura). Se empaca con la factura en blanco |
| 11.11 | ✔ | (2.ª vuelta, 2026-12-02) [Supervisor] empacar E1 EMP-00069 (AxisCare · Estándar · consignatario «AxisCare» del directorio · 1 paquete Caja, 3 piezas, 2 kg · factura en blanco) → 200; E1 pasa a Empacada; se creó el envío ORD-00001 (factura FAC-00001 asignada por Teikem), estatus Sometido. En la 1.ª vuelta: 422 por falta de tarifa |
| 11.12 | ✔ | (2.ª vuelta, 2026-12-02) [Supervisor] GET orders/ORD-00001 → 200; Sometido; cliente AxisCare; consignatario AxisCare, Pepsi Ind.Pk., Toa Baja; paquetes [('Caja', 3, 2.0)]; número de empaque EMP-00069; en la lista de Envíos aparecen 1 envío(s) |
| 11.13 | ✔ | (2.ª vuelta, 2026-12-02) variante: para conservar E1 empacada (ORD-00001) se creó otra recolección E3 EMP-00077 (P1×1, Operador 1); el Supervisor la empacó → envío ORD-00003 (Sometido) y luego la eliminó → 204; recolección Eliminada; el envío ORD-00003 queda dado de baja (inactivo: ya no sale en la lista de Envíos; su estatus sigue diciendo Sometido, no «Cancelado»); P1 77 → 76 → 77 (el inventario vuelve). Negativo: el Operador 1 eliminando la empacada → 403 «Falta el permiso 'orders.cancel'.». La otra rama («La orden… ya avanzó a '…'») no se probó: exige mover el envío de estatus en Envíos/Despacho |
| 11.14 | ✔ | E2 EMP-00070 (P2×2) creada (P2 31.0 → 29.0) y eliminada → 204 ; P2 vuelve a 31.0; estatus Eliminada |
| 11.15 | ✔ por API · ver en pantalla | S9 SAL-00009 y S10 SAL-00010 creados por el Supervisor; diálogo solo en pantalla |
| 11.16 | ✔ | carga recolectada EMP-00073 → 200; documentos [('SAL-00009', 'EMP-00071', 1.0), ('SAL-00010', 'EMP-00072', 1.0)]; de dónde salió [('10270KDRSV-1', 1.0, '02-A-23'), ('10136', 1.0, '01-C-23')] |
| 11.17 | ✔ | (2.ª vuelta, 2026-12-02) [Supervisor] empacar la carga EMP-00073 (S9 + S10; Caja, 2 piezas, 2 kg) → 200 ; carga PACKED; UN solo envío: ORD-00002 (factura FAC-00002); envíos en total en la compañía: 2 (negativo: el Operador 1 empacando la carga → 403 «Falta el permiso 'orders.create'.») |
| 11.18 | ✔ | carga EMP-00076 (S11 + S12) creada y eliminada → 204 ; existencia/reserva {'P1': (77.0, 1.0), 'P2': (30.0, 1.0), 'P3': (25.0, 8.0)} → {'P1': (76.0, 0.0), 'P2': (29.0, 0.0), 'P3': (25.0, 8.0)} → {'P1': (77.0, 1.0), 'P2': (30.0, 1.0), 'P3': (25.0, 8.0)}; S11 Solicitado reservado 1.0; S12 Solicitado reservado 1.0 |
| 11.19 | ✔ por API · ver en pantalla | lista de tareas de reabasto como Operador 1 → 200, 0 tareas; NO se pulsó «Correr reabasto» (opcional; crearía tareas sobre el inventario real de la copia) |

### Anexo B (errores extra provocados)

| Paso | Resultado | Detalle (respuesta del API o consulta) |
|---|---|---|
| B.cancelar-con-recibo | ✔ | 409 «El aviso de llegada tiene un recibo abierto; elimínelo antes de cancelar.» |
| B.eliminar-con-tandas | ✔ | 409 «El recibo ya tiene tandas confirmadas: no se puede eliminar.» |
| B.asignar-no-miembro | ✔ | asignar T2 a un usuario de otra compañía → 400 «El usuario no es miembro activo de la compañía.» {"userId": ["El usuario no es miembro activo de la compañía."]} |
| B.cancelar-despachado | ✔ | cancelar S1 ya despachado → 422 «Solo se puede cancelar un aviso de salida solicitado que no se haya despachado.» |
