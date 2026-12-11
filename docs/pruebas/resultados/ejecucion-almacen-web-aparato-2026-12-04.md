# Libreto de almacén: cobertura web ↔ aparato — 2026-12-04

**Pedido de Luis:** «lo que se hace en el aparato también tiene que probarse en la aplicación (la web); es un script de prueba, hay que probarlo TODO».
**Qué se hizo:** se inventarió lo que existe en el aparato (`app-almacen`) y en la web (`web-app`), se agregaron al libreto `docs/pruebas/libreto-almacen-depot.md` los libretos **13 a 19** y una **«Matriz de cobertura web ↔ aparato»**, se amplió el script de datos y se ejecutó lo ejecutable por API y por Playwright en una base desechable.

## 1. Inventario (función → web → aparato → libreto)

| Función | Web (ruta / permiso) | Aparato (pantalla / permiso) | Libreto antes | Libreto ahora |
|---|---|---|---|---|
| Avisos de llegada (crear, editar, cancelar) | Llegadas y salidas (`warehouse.receive`) | no existe (los recibe) | 1 | 1 |
| Asignar / Tomar / Reasignar | «Asignar» (`warehouse.manage`) | Mis tareas, «Tomar», «Reasignar» (`warehouse.app.*`) | 8 | 8 |
| Recibir completo, por partes, juntos | Recibo | Recibir | 2-4 y 5-7 | igual |
| Acomodar | Recibo → tareas de acomodo | Acomodar | 2.8-2.11, 5.13… | igual (en la matriz) |
| Avisos de salida (crear) | Llegadas y salidas (`exitnotice.create`) | no existe | 9 | 9 |
| Despachar un aviso de salida | «Despachar» del aviso | Despacho | 9, 10 | igual |
| Despacho manual sin documento (DMA) | Recolección y empaque, interruptor «Despacho manual (sin entrega)» (`warehouse.issue`) | Despacho → «Despachar sin documento» | solo aparato (10D) | **17** (pareja) |
| Recolectar y empacar (crea envío) | Recolección y empaque (`warehouse.pick`, `orders.create`) | Despacho → «Despachar sin documento» → «Empacar» | solo web (11) | **18** (gemelo del 11) |
| Consultar existencias y posiciones | Kárdex de movimientos → Saldos; Posiciones | Consultar | ninguno | **13** |
| Transferir entre posiciones | Transferencias y ajustes → Transferir (`inventory.adjust`) | Consultar → Mover (`warehouse.transfer`) | ninguno | **14** |
| Ajustar cantidad | Transferencias y ajustes → Ajustar (`inventory.adjust`) | Ajustar, o botón de la fila de Consultar (`warehouse.adjust`) | ninguno | **15** |
| Daños: reportar | Productos e inventario → Daños | Daño (`warehouse.damage`) | ninguno | **16** |
| Daños: dar salida / recuperar | Daños | no existe (decisión de diseño) | ninguno | 16.8-16.11 (solo web) |
| Conteo cíclico | Conteo cíclico (`warehouse.count.capture`, `warehouse.count`) | Conteo | ninguno | **19** |
| Numeración | Ajustes de la compañía | no existe | 12 | 12 |
| Kits, cross-dock, almacenes y posiciones (administración) | sí | no existe | ninguno | matriz: solo web, **sin libreto** (pendiente) |
| Despachar órdenes de venta, devoluciones de venta, recibir contra OC | sí (con sus módulos) | Órdenes de venta, Devoluciones, Recibir contra OC | ninguno | matriz: **no probado** (módulos que Advance Depot no trae en esta base) |

## 2. Qué se agregó

- `docs/pruebas/libreto-almacen-depot.md`: libretos 13 (consultar), 14 (transferir), 15 (ajustar), 16 (daños), 17 (despacho manual), 18 (recolectar y empacar en el aparato) y 19 (conteo cíclico); sección «Matriz de cobertura web ↔ aparato»; encabezado, «Mapa de libretos», hoja de seguimiento (B1, B3, D1-D3, DM1-DM2, E4, C1) y anexo D actualizados.
- `scripts/pruebas/preparar-datos-libreto-almacen.sql`: sección **P** (idempotente, dentro de la misma transacción): zona «PRUEBA» con las posiciones vacías `PRUEBA-B2` y `PRUEBA-B3`, y, solo si el almacén no tiene posición de cuarentena activa, zona «PRUEBA-Q» con `PRUEBA-Q1`. Sin existencias, sin candados por nombre de base; la advertencia de «solo pruebas» sigue en el encabezado.

## 3. Cómo se verificó

- Base desechable `Teikem_almacen_web` (`db-init` con Windows auth, `Brevo__ApiKey` vacía). La compañía demo ya se llama «Advance Depot»; se le renombró el almacén a `ALM-DEPOT` y la posición de staging a `R1`, y se crearon por API el cliente AxisCare, los tres productos (P1 `10270KDRSV-1`, P2 `10136`, P3 `10209`), un consignatario, dos aparatos y 30/20/15 unidades acomodadas (recibo por API).
- Script de datos: corrido **dos veces** con `sqlcmd -S "localhost,1433" -E -C -f 65001 -b -I -d Teikem_almacen_web`: la primera crea 2 roles, 4 usuarios, el contrato `PRUEBA-TARIFA-1` y las posiciones; la segunda no crea nada. La rama de `PRUEBA-Q1` se probó apagando `Q-01` (creó `PRUEBA-Q1`; segunda corrida, 0 creadas).
- API de pruebas en `http://localhost:5086` sin correo (Windows auth; el `scripts/api-para-pruebas.ps1` no sirve para una base nueva porque usa el login SQL `teikem_user`, que no tiene acceso a ella). Login con los usuarios PRUEBA, aparato con nombre + PIN `2846`.
- Resultados por API (todos coinciden con lo que dice el libreto, salvo lo listado en 4): saldos iguales en web y aparato (13); transferir por web y por aparato, misma posición (400), de más (409), a cuarentena (422), movimientos con usuario (14); ajustar sin nota (400 «Escriba una nota que explique el ajuste.»), bajar de más (409), cuarentena (422), el operador sin `warehouse.adjust` recibe 403 en el aparato (15); daño del almacén y de recibo desde el aparato, desde la web, recuperar, dar salida con y sin destino, resolver dos veces (422) (16); despacho manual sin motivo (400), DMA-, eliminar, 99999 (409) (17); empacar desde el aparato: el Operador recibe 403 «Falta el permiso 'orders.create'.», el Supervisor crea EMP-00001, ORD-00001 y FCL-00001 (18); conteo creado en la web y retomado/contado/terminado por el aparato, confirmar sin contar (422 «Faltan 1 línea(s) por contar.»), confirmar → **Diferencia** con ajuste «Diferencia de conteo», «lo cambiado» (6 conteos, repetir da 400), cancelar, conteo por producto → **Concordancia** (19).
- Playwright (Chromium, Vite en `:5173` contra el API `:5086`, sin correo): se manejaron de verdad con el usuario del libreto el modal **Transferir** (vacío, misma posición, de más, éxito «Transferencia registrada.») y el modal **Ajustar** (vacío, motivos al bajar, sin nota, éxito «Ajuste registrado (-1).»), y se miraron las capturas de Transferencias y ajustes, Daños, Conteo cíclico (lista, «Nuevo conteo», «Conteo de lo cambiado»), Kárdex → Saldos, Posiciones y Recolección y empaque (interruptor de despacho manual, vista Por movimiento) en **1440 px** y, las pantallas de lista, en **360 px**: sin scroll horizontal de página en ninguna (`scrollWidth − clientWidth = 0`) y se ven bien. Capturas en el scratchpad de la sesión (no se guardan en el repo).

## 4. Errores reales del producto (no se arreglaron; se anotan en el libreto, pasos 15.4 y 17.5)

1. **El modal «Ajuste de inventario» de la web ofrece motivos que son del sistema** (menor). Al bajar, la lista trae «Inventario físico», «Armado de kit» y «Desarmado de kit»; si se elige uno, el servidor responde 400 «El motivo KIT_ASSEMBLY lo asigna el sistema.» (idem `PHYSICAL_COUNT`). Causa: `SYSTEM_RESERVED_REASONS` en `web-app/src/features/warehouse/adjustmentReasons.ts` solo lista 5 de los motivos de sistema (faltan `KIT_ASSEMBLY`, `KIT_DISASSEMBLY`, `PHYSICAL_COUNT`) frente a `AdjustmentRules.SystemReasons` del API.
2. **Columna «Cliente» de un despacho manual dice «Propio»** (texto) en Recolección y empaque → Por movimiento, aunque el producto es de AxisCare; la ficha por API (`/manual-issues`) sí trae `ownerClientName` = AxisCare.
3. *(no es defecto, es regla de pantalla)* el API acepta «Encontrado» con cantidad negativa; el manual ya lo dice («regla solo de la pantalla»).

Descuidos del libreto corregidos mientras se verificaba: textos y orden de campos del modal de transferir y de ajustar, nombre del filtro de despachos manuales («Tipo = Despachos manuales», no «Solo manuales»), cómo se ve el contenido de una posición (enlace «N productos»), destino obligatorio al dar salida en el aparato, conteo informado (no a ciegas) para los roles de prueba.

## 5. No verificado (necesita un aparato físico o un ambiente distinto)

- Toda la **pantalla del aparato**: textos, botones, avisos, la cola sin señal y las validaciones locales (los pasos del aparato de los libretos 13 a 19 son las mismas llamadas que hace la app, comprobadas por API; falta mirarlos en un Zebra o emulador), incluido el modo avión (13.8, 8.14, 8.22).
- Los **textos exactos de la web** de Daños (flujo completo de «Reportar daño» y de «Recuperar»/«Dar salida»), del interruptor de despacho manual hasta «Despachar», de la ficha del conteo (captura, confirmar, «Por revisar») y de Empacar se tomaron de `es.json` y de la API; solo se recorrieron entera por Playwright Transferir y Ajustar.
- En una base **restaurada de producción** (posiciones, productos y nombres reales de Advance Depot) no se corrió nada de estos libretos; «lo cambiado» (19.11) creará allí un conteo por cada posición tocada hoy.
- **Conteo a ciegas**, productos con **lote o serie**, Órdenes de venta, Devoluciones y Compras (no hay esos módulos en la base desechable).

## 6. Decisiones que necesita Luis

1. **Kits y cross-dock** existen solo en la web: ¿se escribe un libreto web propio para cada uno o se acepta la nota de la matriz?
2. **Órdenes de venta, Devoluciones de venta y recibir contra OC** en el aparato: ¿Advance Depot en producción trae esos módulos? Si sí, hay que prepararles datos (orden de venta autorizada, devolución, OC) y escribir su libreto gemelo.
3. **Daños (dar salida y recuperar)** son solo de la web; el aparato solo reporta. ¿Está bien que sea así, o el supervisor debe poder resolver desde el aparato?
4. ¿Se corrigen los dos defectos de la sección 4 (son del producto: un cambio de una línea en la web y una columna de la lista)?
5. El rol de prueba del operador trae `warehouse.count`, así que el libreto 19 cuenta «informado». ¿Se quiere un cuarto usuario/rol sin ese permiso para probar el conteo **a ciegas**?
