# Capítulo 06 — Inventario y almacén (Lote 6; Almacenes y ubicaciones ampliado en el Lote 11; Productos y Compras ampliados en el Lote 12; Recibo, Tareas y Recolección y empaque ampliados en el Lote 13; Inventario y Conteo cíclico ampliados en el Lote 14; Almacenes, Recibo y Tareas ampliados en el Lote 16: recibo directo a posición; Conteo cíclico ampliado en el Lote 21: conteo por producto, corrección, vista previa, cierre en bloque y posiciones provisionales; Almacenes y ubicaciones ampliado en el Lote 23: hojas de posición; Productos ampliado en el Lote 26: convertir a serie; Kits rehechos en los Lotes 231 (kit de oferta) y 232 (kit armado))

Este capítulo describe Almacenes y ubicaciones, Productos y categorías, Inventario (saldos, Kárdex con resumen y detalle, ajustes,
transferencias, conciliación automática con descuadres, genealogía y rastro de serie), Recepción (avisos de llegada y recibos, incluida la
recepción contra una orden de compra), la cola de Tareas de almacén (putaway dirigido y reabasto), Conteo cíclico,
Recolección y empaque ad hoc, Compras mínimas (proveedores, órdenes de compra y faltantes) y Cruce de plataforma (citas
y planes, en modo demo). Cada sección indica **qué hace**, **quién puede**, **cómo se usa**, las **validaciones**
con el mensaje exacto y el código HTTP, y los **estatus** con sus transiciones y efectos. Los mensajes están
verificados contra el código (`src/Teikem.Domain/Wms/*.cs`, `src/Teikem.Infrastructure/Wms/*.cs`,
`src/Teikem.Domain/Catalogs/PostalLocality.cs`, `src/Teikem.Infrastructure/Services/PostalLocalityService.cs`,
`src/Teikem.Infrastructure/Wms/{InventoryLedger,InventoryReconciler,InventoryReconciliationWorker}.cs`,
`src/Teikem.Api/Controllers/PostalLocalitiesController.cs`,
`src/Teikem.Infrastructure/Services/{Warehouse,WarehouseLayout,Product,ProductCategory,InventoryRead,
InventoryAdjustment,Traceability,InventoryReconciliation,Asn,Receipt,WarehouseTask,Replenishment,CycleCount,PickBatch,Supplier,
PurchaseOrder,PurchaseOrderReceiving,PurchaseShortage,DockAppointment,CrossDock}Service.cs`,
`src/Teikem.Infrastructure/Services/{PutawayTaskHandler,ReplenishTaskHandler,CountTaskHandler,CrossDockTaskHandler,
CrossDockReceiptParticipant,WarehouseTaskStatusEffect,DockAppointmentStatusEffect}.cs`,
`src/Teikem.Api/Controllers/{Warehouses,Products,ProductCategories,Inventory,InventoryDiscrepancies,Receipts,Asns,WarehouseTasks,
Attention,CycleCounts,PickBatches,Suppliers,PurchaseOrders,DockAppointments,CrossDockPlans}Controller.cs`). Las preguntas y
respuestas de cada mensaje están en [faq.md](faq.md).

Convenciones del capítulo:

- Los encabezados con historial propio (`Warehouse`, `Product`, `Asn`, `ReceiptHeader`, `PurchaseOrder`, `PickBatch`)
  se identifican por `publicId` (GUID) en la URL. Las hijas sin `TenantId` (`WarehouseZone`, `WarehouseBin`,
  `WarehouseDock`, `InventoryLot`, `PurchaseOrderLine`, `ReceiptLine`, `CycleCountLine`, `PickBatchLine`,
  `CrossDockAllocation`) se exponen por id entero **siempre bajo su padre ya filtrado**: una posición de otro
  almacén, una línea de otro recibo o una asignación de otro plan responden **404** como si no existieran (BOLA
  por id hijo, sin oráculo). `WarehouseTask`, `CycleCount` y `DockAppointment` no tienen `PublicId`: se exponen por
  id entero bajo el filtro de tenant.
- Ninguna solicitud lleva `TenantId`: sale siempre de la sesión (el JWT `tid`). Tampoco existe `InventoryScope` en
  el cuerpo de ninguna solicitud: en este lote todas las lecturas internas usan el alcance "todo el inventario"
  (`InventoryScope.Any`); el alcance por cliente dueño (`OwnerClientId`) queda listo como costura para el Portal
  del Lote 8.
- `InventoryLedger` es la **única** vía de escritura de `StockBalance`, `InventoryTransaction` y del estatus/
  ubicación de `InventorySerial`. `InventoryTransaction.Quantity` se guarda **con signo**: una recepción entra en
  positivo, un despacho o un cruce de plataforma salen en negativo, un ajuste entra o sale según lo capturado, y una
  transferencia es una sola fila con origen y destino distintos. Los servicios siempre pasan la **magnitud**
  (mayor que cero); el ledger decide el signo.
- Un error de validación responde `400` con `title` y, cuando aplica, `errors` (`{ campo: [mensaje] }`); un
  conflicto (duplicado, choque de concurrencia, número ya tomado) `409` `conflict`; inventario insuficiente `409`
  `insufficient_stock`; una regla de estatus, de capacidad o "todavía no procede" `422` `status_rule`; un recurso
  ajeno o inexistente `404` `not_found`; falta de permiso `403` `forbidden` (`Falta el permiso '{código}'.`); un
  módulo apagado `403` `module_disabled` (`El módulo '{clave}' no está habilitado para esta compañía.`).
- Módulos: **WMS_LOTSERIAL** (encendido por defecto) cubre almacenes, productos, inventario, recepción, tareas,
  conteo y recolección. **PURCHASING** (encendido por defecto) cubre proveedores, órdenes de compra y faltantes.
  **CROSSDOCK** (apagado por defecto, demo) cubre citas de plataforma y planes de cruce de plataforma; el tenant lo
  enciende desde Configuración de la compañía (acción sensible, exige reautenticación reciente).
- "Dueño del producto" (`Product.ClientId`, un cliente 3PL o `NULL` = propio del tenant) es un concepto distinto
  del tenant (`TenantId`, quién es dueño de los **datos**). "Recibo" es `ReceiptHeader`/`ReceiptLine`; "Ubicación" o
  "Posición" es `WarehouseBin`.
- **Formato de los números (Lote 16).** En la pantalla, las cantidades y el dinero llevan **coma de miles y punto decimal** (formato de Puerto
  Rico): `61,023` y `1,250.5`; el dinero lleva `$` (`$1,234.50`). Antes, en español, una cifra como `61.023` se leía como un decimal y las de 4 dígitos
  no llevaban separador. Es solo de presentación: el API sigue devolviendo números JSON (`61023`, `1250.5`) y los acepta igual. Las exportaciones a
  Excel conservan el número como número.

---

## 1. Almacenes y ubicaciones

Qué hace: mantiene el almacén y su jerarquía física — zonas tipadas, posiciones (pasillo-rack-nivel-posición) y
plataformas. El almacén nace **ACTIVE** y su baja es **definitiva** (estatus terminal): solo procede vacío y sin
documentos abiertos. Con un único almacén activo, las demás pantallas lo usan por defecto; con más de uno, hay que
indicarlo. Desde el Lote 11 (cambios de Almacén, tanda 1) además: cada posición puede tener un **cupo máximo** en
unidades y, con él, un estado de **ocupación**; cada zona muestra su ocupación (calculada, no guardada); el **código de
una zona se puede editar**; el listado de posiciones es **paginado** y se busca por código, zona, pasillo, rack, nivel o
posición; y hay un **lista de localidades postales** para llenar la ciudad, el estado, el código postal y el país
del almacén. Desde el Lote 16, cada almacén tiene además un **modo de recepción** (con acomodo o directo a posición) y una **posición de recepción
por defecto** (sección 1.4); el recibo directo se describe en la sección 4.1.

Quién puede: `inventory.view` (listar y consultar almacenes, zonas, posiciones y plataformas); `warehouse.manage`
(alta, edición, baja/reactivación de almacén, zonas, posiciones y plataformas, y el estatus manual de la plataforma). Módulo
**WMS_LOTSERIAL**. La lista de localidades postales (`GET /api/v1/postal-localities`) solo pide una sesión
iniciada: no exige permiso ni módulo.

Cómo se usa:
- `GET /api/v1/warehouses?includeInactive=` — por defecto solo los activos, con conteos de zonas/posiciones/
  plataformas, existencia y `zoneTypeCodes` (códigos de tipo de zona **distintos** de sus zonas activas, ordenados; una zona
  sin tipo no aporta código).
- `POST /api/v1/warehouses` — `{ "code": "ALM-02", "name": "Almacén secundario", "line1": "...", "city": "Toa Baja",
  "state": "PR", "postalCode": "00949", "country": "PR" }`. El país por defecto es `PR`. La ciudad, el estado y el
  código postal son texto libre para el API: la lista de localidades es una ayuda de captura de la pantalla, no una
  validación.
- `GET /api/v1/warehouses/{publicId}`, `PATCH /api/v1/warehouses/{publicId}` (edición en línea; `null` = sin
  cambio; `rowVersion` opcional).
- `POST /api/v1/warehouses/{publicId}/deactivate` — baja definitiva.
- Zonas: `GET/POST /api/v1/warehouses/{publicId}/zones` (`GET ?includeInactive=`), `PATCH .../zones/{zoneId}`
  (`{ "code": "PCK-2", "name": "Picking 2", "zoneType": "PICKING" }`; todo opcional, `null` = sin cambio,
  `"zoneType": ""` quita el tipo), `POST .../zones/{zoneId}/deactivate|reactivate`.
- Posiciones: `GET/POST /api/v1/warehouses/{publicId}/bins` (filtros en la sección 1.2),
  `PATCH .../bins/{binId}` (`{ "aisle": "A9", "maxCapacityQty": 40 }`; `"clearMaxCapacity": true` quita el cupo),
  `POST .../bins/{binId}/deactivate|reactivate`.
- Plataformas: `GET/POST /api/v1/warehouses/{publicId}/docks`, `PATCH .../docks/{dockId}`, `POST .../docks/{dockId}/
  status` (estatus manual), `POST .../docks/{dockId}/deactivate|reactivate`.
- Localidades postales: `GET /api/v1/postal-localities?search=&take=` (sección 1.3).

### 1.1 Zonas: código editable y ocupación

**Código editable.** `PATCH .../zones/{zoneId}` acepta `code`. Se recorta y se guarda en mayúsculas, con las mismas
reglas que al crear (letras, números, guion y guion bajo; máximo 30) y sigue siendo **único dentro del almacén**. Las
posiciones y los saldos apuntan a la zona por su id, así que cambiar el código no mueve posiciones ni existencias. Lo
que no se puede cambiar es el almacén de la zona: mandar `warehouseId` en el `PATCH` responde 400. El mensaje
`El código de la zona no se puede cambiar.` **ya no existe**. Mandar el mismo código que ya tiene la zona no cambia
nada. Editar una zona de un almacén dado de baja responde 422 (`El almacén está dado de baja; solo se consulta.`).

**Ocupación de la zona.** `GET .../zones` (y la ficha del almacén, `GET .../{publicId}`) devuelve por zona cifras
calculadas en una sola consulta; la capacidad de la zona **no se guarda**:

| Campo | Qué es |
|---|---|
| `binCount` | Posiciones **activas** de la zona |
| `occupiedBinCount` | Posiciones activas con existencia en mano mayor que cero |
| `capacityQty` | Suma del cupo de las posiciones activas **que tienen cupo** |
| `qtyOnHandInCapacityBins` | Existencia en mano de esas mismas posiciones (el numerador del porcentaje) |
| `qtyOnHand` | Existencia en mano de **todas** las posiciones de la zona |
| `binsWithoutCapacity` | Posiciones activas sin cupo configurado (quedan fuera del porcentaje) |

Porcentaje de ocupación de la zona = `qtyOnHandInCapacityBins / capacityQty`. Con `capacityQty = 0` no hay porcentaje: la
pantalla muestra la existencia total y "sin cupo configurado". La existencia usada es la **en mano** (incluye lo
reservado).

### 1.2 Posiciones: cupo máximo, ocupación y listado paginado

**Cupo máximo.** `maxCapacityQty` es un entero mayor que cero (unidades de producto que caben en la posición) o vacío
(`null` = sin cupo configurado). Se envía al crear (`POST .../bins`) y al editar (`PATCH .../bins/{binId}`); en el
`PATCH`, `null` deja el cupo como está y `"clearMaxCapacity": true` lo quita (si vienen los dos, gana quitar). En la base
lo protege `CK_WarehouseBin_MaxCapacityQty` (nulo o mayor que cero).

**Posición provisional (Lote 21).** Una posición creada desde un conteo por quien cuenta (`POST /api/v1/cycle-counts/{id}/bins`, ver el
capítulo de Conteo cíclico) nace con `isProvisional = true` (y `provisionalCycleCountId`, `provisionalCreatedAtUtc`): se usa ya, pero queda
visible para revisión. El listado acepta `?isProvisional=true|false`; el supervisor la confirma con
`POST .../bins/{binId}/confirm-provisional` (`warehouse.manage`; si no es provisional, 409 `La posición no está pendiente de revisión.`),
la edita con `PATCH` o la desactiva. La base lo guarda en `WarehouseBin.IsProvisional`, `ProvisionalCreatedBy`, `ProvisionalCreatedAtUtc` y
`ProvisionalCycleCountId`.

**Estado de ocupación** (`occupancy`). Es un cálculo, no un estatus guardado: no está en una lista ni tiene
transiciones. Compara la existencia en mano de la posición con su cupo:

| Código | Etiqueta en pantalla | Cuándo |
|---|---|---|
| `EMPTY` | Vacía | Existencia en mano igual a cero |
| `PARTIAL` | Parcial | Hay existencia y es menor que el cupo |
| `FULL` | Llena | Hay existencia y es igual o mayor que el cupo |
| `NO_CAPACITY` | Ocupada sin cupo | Hay existencia y la posición no tiene cupo |

**Listado** — `GET /api/v1/warehouses/{publicId}/bins` responde `{ "total": 3029, "skip": 0, "take": 100, "items": [...] }`
(antes del Lote 11 era un arreglo). `skip` mínimo 0; `take` por defecto 100, máximo 200 (0 o menos = 100; más de 200 =
200). Siempre ordena por código y, a igual código, por id. Filtros (todos opcionales, se combinan con "y"):

| Parámetro | Qué hace |
|---|---|
| `search` | Texto que **contiene** el código, el código de la zona, el pasillo, el rack, el nivel o la posición (sin distinguir mayúsculas). Antes solo miraba código y zona |
| `zoneId` | Una zona; si no es de este almacén responde 404 |
| `zoneIds` | Varias zonas (repetir el parámetro); un id ajeno simplemente no devuelve posiciones |
| `aisle`, `rack`, `level`, `position` | Cada parte **contiene** el texto |
| `productPublicIds` | Posiciones con existencia de alguno de esos productos |
| `occupancy` | Uno o varios de `EMPTY`, `PARTIAL`, `FULL`, `NO_CAPACITY` (repetir el parámetro o separarlos por comas) |
| `binIds` | Solo esas posiciones |
| `includeInactive` | Incluye las dadas de baja (por defecto no) |
| `onlyWithStock` | Solo con existencia en mano mayor que cero |

Ejemplo: `GET /api/v1/warehouses/{publicId}/bins?search=01-A&occupancy=PARTIAL&occupancy=FULL&skip=0&take=50`.

Cada posición trae `maxCapacityQty`, `occupancy`, `qtyOnHand`, `productCount` y, cuando `productCount` es exactamente 1,
`singleProductPublicId`, `singleProductSku` y `singleProductName`.

**Cupo en bloque** — `POST /api/v1/warehouses/{publicId}/bins/capacity` (permiso `warehouse.manage`, módulo
`WMS_LOTSERIAL`, igual que editar una posición). Fija o quita el cupo de **todas** las posiciones del almacén que cumplen
los filtros (sin paginar), en una sola transacción: o cambian todas o ninguna. Cuerpo:

| Campo | Qué hace |
|---|---|
| `zoneIds`, `aisle`, `rack`, `level`, `position`, `search`, `binIds`, `includeInactive` | Los mismos filtros del listado, con el mismo significado (las partes y `search` "contienen"; sin `includeInactive` quedan fuera las dadas de baja; un id de zona o de posición de otro almacén no coincide con nada) |
| `onlyWithoutCapacity` | Solo las posiciones que hoy no tienen cupo: no pisa ningún cupo ya capturado |
| `allBins` | Obligatorio (`true`) cuando no se envía ningún filtro de posiciones: evita cambiar todo el almacén por accidente |
| `maxCapacityQty` | Cupo a fijar (entero mayor que cero) |
| `clear` | `true` = quitar el cupo (quedan "sin cupo") |

Exactamente uno de `maxCapacityQty` o `clear: true`. Responde `{ "matched": 12, "changed": 9 }`: cuántas posiciones
cumplen los filtros y cuántas cambiaron de verdad (las que ya tenían ese cupo no se tocan). Cada posición cambiada queda
en la bitácora de auditoría como un cambio de almacén, igual que al editarla una por una. **Para saber de antemano
cuántas se afectarán**, pida el listado con los mismos filtros y `take=1`: su `total` es exactamente `matched`
(`GET .../bins?zoneIds=3&aisle=01&take=1`). Ejemplos: `{ "zoneIds": [3], "aisle": "01", "maxCapacityQty": 40 }`;
`{ "allBins": true, "onlyWithoutCapacity": true, "maxCapacityQty": 50 }`; `{ "binIds": [101, 102], "clear": true }`.
Almacén de otra compañía → 404; almacén dado de baja → 422 `El almacén está dado de baja; solo se consulta.`

El cuerpo se valida **antes** de buscar el almacén: un cuerpo inválido responde 400 aunque el almacén no exista o esté dado
de baja. Si hay varios errores a la vez (por ejemplo, sin valor y sin filtros), el 400 los trae todos, cada uno en su campo.
Los mensajes están en la tabla de validaciones de este capítulo. En la pantalla, el botón **Asignar cupo** de Posiciones y de
la pestaña Posiciones de la ficha del almacén arma este mismo cuerpo (ver el manual de pantallas, sección Posiciones).

**Cupo estimado desde la migración (Lote 12).** Las posiciones de Advance Depot llegan de la migración con un cupo estimado
del historial del WMS anterior: el mayor total que tuvo cada posición, redondeado hacia arriba a la decena (mínimo 10); sin
historial, la mediana de su pasillo, zona o almacén (solo si esa mediana sale de al menos 5 posiciones con historial).
Advance Solutions no recibe cupo. La migración nunca pisa un cupo ya capturado. Es una **estimación**: corríjala con el cupo
en bloque o editando la posición. La regla completa, el reporte `-cupos.csv` y el comportamiento de `--update` están en el
[capítulo 10, sección 4](10-migracion-de-datos.md).

### 1.3 Lista de localidades postales

`GET /api/v1/postal-localities?search=toa%20baja&take=30` devuelve un arreglo de
`{ id, city, postalCode, state, countryCode, country, municipality }`. Solo lectura, global (no depende de la compañía).

- **Contenido.** 42.522 códigos postales de la lista USPS: 42.346 de Estados Unidos y sus territorios (`countryCode`
  `US`) y 176 de Puerto Rico (`PR`). `city` es el nombre postal oficial del ZIP, en mayúsculas y sin acentos
  (`SABANA SECA`, `NEW YORK`). Solo en Puerto Rico viene `municipality` (con acentos): 00952 es `SABANA SECA` del
  municipio `Toa Baja`; 00631 es `CASTANER` del municipio `Lares`. `country` es el nombre del país en el idioma del usuario.
- **Búsqueda.** El texto se compara sin mayúsculas ni acentos (`mayaguez` encuentra `Mayagüez`). Si solo trae dígitos
  (y guion) se busca por **prefijo de código postal** (`0094` → 00949, 00950…). Si trae letras se busca en la ciudad
  postal **y** en el municipio: primero las que empiezan por el texto, luego las que tienen una palabra que empieza por
  él, luego las que lo contienen. A igual coincidencia, Puerto Rico va primero. Sin `search` devuelve las primeras por
  ciudad.
- **Tamaño.** `take` por defecto 20, máximo 100; la pantalla pide 30.
- **Memoria.** La lista se guarda en memoria del API una hora: un cambio directo en la tabla puede tardar hasta una
  hora en verse.
- **Cómo lo usa la pantalla.** Al elegir una localidad, el formulario del almacén guarda `city` (el **municipio** si lo
  hay —Puerto Rico—, si no la ciudad postal USPS), `postalCode`, `state` y `country`. El almacén guarda texto: no hay
  llave hacia la tabla de localidades.

### 1.4 Modo de recepción y posición de recepción por defecto (Lote 16)

Qué hace: decide **adónde entra la mercancía** cuando se confirma un recibo del almacén.

| Código | Etiqueta | Dónde entra la mercancía al confirmar | Tareas de acomodo |
|---|---|---|---|
| `PUTAWAY` | Con acomodo | En la **posición de recepción** (zona `STAGING`) | Una por línea; se acomoda después |
| `DIRECT` | Directo a posición | En la **posición destino de cada línea** | Ninguna |

El modo por defecto es `PUTAWAY` (un almacén sin valor se trata así). **Advance Solutions** (`ALM-SOL`), que solo tiene la posición `GENERAL` y
ninguna zona de recepción, se migró en `DIRECT`; **Advance Depot** (`ALM-DEPOT`) y la demo (`ALM-01`), en `PUTAWAY`. El modo del almacén es el de los
recibos **nuevos**: cada recibo guarda el modo con que se abrió (sección 4.1). **Cambiarlo no toca los recibos abiertos ni los acomodos pendientes**: los
recibos que ya estaban abiertos siguen como se abrieron y las tareas de acomodo siguen su curso.

**Posición de recepción por defecto.** Una posición de una zona `STAGING` o `CROSSDOCK` del almacén. La usan los recibos **con acomodo** (cuando el
encabezado no indica otra) y las líneas con cruce de plataforma de un recibo directo (sección 4.1). Si el almacén no tiene una, o la que tiene dejó de ser válida
(se dio de baja la posición o su zona), vale **la primera posición activa de una zona `STAGING`**, ordenando por código de zona y de posición. Se fija
después de crear el almacén (al crearlo aún no hay posiciones) y se puede quitar. En Advance Depot es `R1` (zona `STG`), no la primera por código de zona
(`S1` de "Embarque", que era lo que elegía el sistema antes del Lote 16).

Quién puede: `warehouse.manage` (fijar el modo y la posición por defecto); `inventory.view` (leerlos). Módulo **WMS_LOTSERIAL**.

Cómo se usa:
- Alta: `POST /api/v1/warehouses` con `"receivingMode": "DIRECT"`. Sin `receivingMode` queda `PUTAWAY`.
- Edición: `PATCH /api/v1/warehouses/{publicId}` con `{ "receivingMode": "DIRECT", "defaultReceivingBinId": 12, "rowVersion": "…" }`. `receivingMode`
  ausente o `null` = sin cambio (vale `PUTAWAY` o `DIRECT`, sin distinguir mayúsculas). `"clearDefaultReceivingBin": true` quita la posición por defecto.
- Lectura: `GET /api/v1/warehouses` y `GET /api/v1/warehouses/{publicId}` traen `receivingModeCode` (`PUTAWAY` o `DIRECT`), `receivingMode` (la etiqueta
  en el idioma del usuario), `defaultReceivingBinId` y `defaultReceivingBinCode` (`null` = la primera `STAGING`).
- Aparatos: el registro y el heartbeat del aparato traen `defaultWarehouseReceivingMode` (el modo del almacén por defecto del aparato; capítulo 9, sección 4).
- Migración (`import-legacy`): las claves `warehouse.receivingMode` (`PUTAWAY` o `DIRECT`) y `warehouse.defaultReceivingBin` (código de una posición de recepción del
  almacén) **solo se aplican al crear el almacén**: `--update` no las pisa.
- Análisis: las fuentes de almacenes y de recibos exponen los campos "Modo de recepción" (`ReceivingMode`) y "Código de modo de recepción" (`ReceivingModeCode`).

Pantalla: ficha del almacén → **Datos** → sección **Recepción** ([F6 — Almacenes](frontend/f6-almacen-e-inventario.md#ficha-del-almacén)).

### 1.5 Productos por posición (informe)

Qué es: un listado en **hoja carta**, con el **mismo formato del reporte de «Códigos de barras»** (encabezado y pie de marca, rejilla de 3 columnas con varios códigos
por página; 2026-10-10): cada posición abre un grupo con su título («Posición A-01 · Zona A · Pasillo 01 — 3 producto(s)») y debajo, en celdas, el código de barras de cada
producto que tiene (SKU en negrita, nombre y, si el producto tiene su propio código de barras, ese; si no, el SKU). Sirve para imprimirlo y
**escanear los códigos desde el papel** (por ejemplo, en un rack de 20 a 30 pies donde el producto o su etiqueta no se alcanzan a leer). Es un
listado de lo que hay **en el momento de generarlo**: no guarda ningún estado (no registra cuándo se imprimió ni avisa cuando una lista cambia).
Reemplaza a las "hojas de posición" del Lote 23 (ver `docs/lote24-decisiones.md`), que se quitaron.

Quién puede: `inventory.view`. Módulo **WMS_LOTSERIAL**, como el resto de Almacenes y ubicaciones.

**Cómo se usa:**

- `GET /api/v1/warehouses/{publicId}/bin-products` acepta **los mismos filtros** que el listado de posiciones (`search`, `zoneId`, `zoneIds`,
  `aisle`, `rack`, `level`, `position`, `productPublicIds`, `occupancy`, `binIds`, `includeInactive`, `onlyWithStock`, `isProvisional`) y pagina con
  `skip` y `take` (por defecto 50, máximo **200**: más de 200 es 400). Ordena por código de posición. Responde
  `{ total, skip, take, generatedAtUtc, items }`; cada posición trae `binId`, `code`, `zoneId`, `zoneCode`, `aisle`, `rack`, `level`, `position`,
  `isActive` y `products`: un renglón **por producto** (los lotes no se repiten) con existencia en mano mayor que cero, ordenados por SKU, con
  `productPublicId`, `sku`, `name` y `barcode` (vacío si el producto no tiene). El informe no lleva cantidades. Una posición sin productos trae
  `products` vacío. `generatedAtUtc` es el instante en que se leyeron los datos.
- Para imprimir todo un pasillo: `GET .../bin-products?aisle=A&take=200` y, si `total` es mayor que 200, seguir con `skip=200`, `skip=400`…

Datos guardados: ninguno nuevo. Las columnas `WarehouseBin.SheetPrintedAtUtc` y `WarehouseBin.SheetContentChangedAtUtc` del Lote 23 se quitaron del
esquema y del modelo; una base que ya las tenga puede dejarlas (son nulables y nadie las lee) o quitarlas con `ALTER TABLE dbo.WarehouseBin DROP COLUMN
SheetPrintedAtUtc, SheetContentChangedAtUtc;`.

Casos frecuentes:
- *"Una posición no sale en el informe."* Si no tiene productos con existencia no lleva códigos: con **Incluir posiciones vacías** se NOMBRA en un aviso del
  PDF («Posiciones sin productos (N): …») y sin él solo se cuenta. Si todo lo elegido está vacío no se genera nada. Un producto cuyo total en la posición, sumando lotes, es 0 no cuenta.
- *"Moví mercancía y el papel quedó viejo."* El informe no avisa: vuelva a generarlo cuando lo necesite.

**Sin tope de impresión (2026-10-10):** se imprimen todas las posiciones (o etiquetas, en las etiquetas de posición y de producto) que se pidan. Si son más de 500, la pantalla solo
avisa «Son N: el PDF será grande y puede tardar un poco. Se imprimen todas; no hay límite.» y no bloquea el botón. La lectura para exportar y para los informes **no tiene tope de cantidad**: lee todas las filas del filtro y, si
alguna vez se cortara, lo dice («Se exportaron las primeras N filas…»).

**«N productos» en la tabla de Posiciones (2026-10-10):** cuando una posición tiene más de un producto, la columna *Producto* dice «N productos» y ese texto es un enlace que abre
la ventana **Productos en {posición}** con SKU, producto, lote, en mano y disponible (`GET /inventory/balances?binIds=`).

**Exportar Posiciones (2026-10-10):** una posición con varios productos sale en **varias líneas, una por producto** (con una columna *SKU*; la columna *En mano* lleva lo de ese
producto en esa posición, lotes sumados). Las de 0 o 1 producto salen en una sola línea como siempre.

Pantalla: Almacén → **Posiciones** — botón **Productos por posición**, casillas y filtro **Pasillo**
([F15 — Productos por posición](frontend/f15-productos-por-posicion.md)).

### 1.6 Orden de salida del inventario (2026-10-05)

`GET /api/v1/inventory/exit-options?warehousePublicId=…&productPublicIds=…&skip=&take=` (`inventory.view`, módulo WMS_LOTSERIAL) devuelve, **por producto**, de dónde debe salir en el MISMO orden en que lo asigna la recolección
(`PickBatchRules.Eligible`, FEFO D14 por omisión —o FIFO si la compañía o el producto lo configuran, §2.2—: vence primero —los sin vencimiento al final—, luego tipo de zona picking < reserva < refrigerada < preparación y código de posición). Cada fila: `productPublicId`, `binId`, `binCode`, `zoneCode`,
`zoneTypeCode`, `lotId`, `lotNumber`, `expiryDate`, `available` (en mano − reservado) y `rank` (1 = sale primero, reinicia por producto). Solo posiciones **activas** y recolectables (sin cuarentena ni cruce de plataforma) con disponible mayor que
cero, de productos activos. `warehousePublicId` es obligatorio (400 `Indique el almacén.`; 404 `Almacén no encontrado.` si no existe o es de otra compañía); `productPublicIds` vacío = todos; página `{ total, skip, take, serverTimeUtc, items }`,
`take` ≤ 500 (por defecto 500). **Es la única implementación de esa regla**: la app de almacén la baja al aparato y la consulta en línea; ninguna pantalla vuelve a ordenar.

### 1.7 Almacén principal (Lote 235)

El **almacén principal** es el que la venta escoge por omisión cuando la compañía tiene varios almacenes activos (pedido guiado, «Nueva orden», app de vendedores y el API cuando no se manda almacén; [18 §26](18-ordenes-de-venta.md#26-almacén-de-la-orden-y-disponible-al-escoger-productos-lote-235)).

- **Uno solo por compañía.** Marcar un almacén como principal **desmarca el anterior**. Si ninguno está marcado, el principal es el **almacén activo más antiguo** (así ya funcionaba: nada cambia hasta que se escoja otro).
- **Dónde**: Almacén → **Almacenes**. En la lista, el principal lleva el distintivo **«Principal»** junto al nombre. En la ficha de un almacén que no lo es, el botón **«Hacer principal»** (permiso `warehouse.manage`); al hacerlo sale «{código} es ahora el almacén principal.».
- **API**: `PATCH /api/v1/warehouses/{publicId}` con `{ "isMain": true }` (`warehouse.manage`). El almacén viaja con `isMain` (verdadero en el principal, también cuando lo es por ser el más antiguo).
- **Dar de baja el principal** le quita la marca: pasa a serlo el activo más antiguo hasta que se marque otro.

| Caso | Mensaje exacto | HTTP |
|---|---|---|
| `isMain: false` (quitar la marca sin poner otra) | `Para cambiar el almacén principal, marque otro almacén como principal.` | 400 (`isMain`) |
| Marcar un almacén dado de baja | `El almacén está dado de baja; solo se consulta.` | 422 |

### Validaciones

| Campo / caso | Mensaje exacto | HTTP |
|---|---|---|
| `code` vacío (alta de almacén, zona o plataforma; también `PATCH` de zona con `"code": ""`) | `El código es obligatorio.` | 400 |
| `code` inválido o > 30 | `El código solo admite letras, números, guion y guion bajo (máximo 30).` | 400 |
| `name` vacío | `El nombre es obligatorio.` | 400 |
| Código de almacén repetido | `Ya existe un almacén con ese código.` | 409 |
| Código de zona repetido en el almacén (al crear **o al editar el código**) | `Ya existe una zona con ese código en el almacén.` | 409 |
| Código de posición repetido en el almacén | `Ya existe una posición con ese código en el almacén.` | 409 |
| Código de plataforma repetido en el almacén | `Ya existe una plataforma con ese código en el almacén.` | 409 |
| `PATCH` de almacén con `code` | `El código del almacén no se puede cambiar.` | 400 |
| `PATCH` de plataforma con `code` | `El código de la plataforma no se puede cambiar.` | 400 |
| `PATCH` de zona con `warehouseId` | `La zona no se puede mover a otro almacén.` | 400 |
| `PATCH` de posición con `code` o `zoneId` | `El código y la zona de la posición no se pueden cambiar.` | 400 |
| Posición sin código ni partes | `Indique el código de la posición o su pasillo/rack/nivel/posición.` | 400 |
| Parte de posición inválida o > 20 | `Pasillo, rack, nivel y posición solo admiten letras, números, guion y guion bajo (máximo 20 cada uno).` | 400 |
| Código de posición > 40 o inválido | `El código de la posición solo admite letras, números, guion y guion bajo (máximo 40).` | 400 |
| Sin zona al crear posición | `Indique la zona de la posición.` | 400 |
| `maxCapacityQty` ≤ 0 (alta o edición de posición, o cupo en bloque; el error va en `errors.maxCapacityQty`) | `El cupo máximo de la posición debe ser mayor que cero.` | 400 |
| Cupo en bloque sin `maxCapacityQty` ni `clear: true` (`errors.maxCapacityQty`) | `Indique el cupo máximo (maxCapacityQty) o clear: true para quitarlo.` | 400 |
| Cupo en bloque con `maxCapacityQty` y `clear: true` a la vez (`errors.clear`) | `Indique el cupo máximo o clear: true, no ambos.` | 400 |
| Cupo en bloque sin ningún filtro de posiciones y sin `allBins: true` (`errors.allBins`) | `Indique al menos un filtro de posiciones (zoneIds, aisle, rack, level, position, search o binIds) o allBins: true para aplicarlo a todo el almacén.` | 400 |
| `occupancy` desconocido en el listado de posiciones (el error va en `errors.occupancy`) | `Estado de ocupación desconocido: 'X'. Use EMPTY, PARTIAL, FULL o NO_CAPACITY.` | 400 |
| `zoneId` del listado que no es de este almacén | `Zona no encontrada.` | 404 |
| `zoneType` desconocido | `Tipo de zona desconocido: 'X'.` | 400 |
| `dockType` vacío/desconocido | `Indique el tipo de plataforma (INBOUND, OUTBOUND o BOTH).` / `Tipo de plataforma desconocido: 'X'.` | 400 |
| Estatus de plataforma no manual | `Estatus de plataforma no permitido: 'X'. Use FREE, OCCUPIED o MAINTENANCE.` | 400 |
| `maxWeightKg` ≤ 0 | `La capacidad de peso debe ser mayor que cero.` | 400 |
| `maxWeightKg` con más de 3 decimales o ≥ 10⁹ | `La capacidad de peso admite como máximo 9 enteros y 3 decimales.` | 400 |
| País desconocido | `País desconocido: 'X'.` | 400 |
| Baja de almacén con inventario o documentos abiertos | `El almacén {code} tiene inventario o documentos abiertos; no se puede dar de baja.` (`errors` por tipo: `inventory`, `receipts`, `cycleCounts`, `tasks`, `pickBatches`, `crossDockPlans`, `appointments`) | 409 |
| Almacén ya dado de baja | `El almacén está dado de baja; solo se consulta.` | 422 |
| Baja de posición con inventario | `La posición {code} tiene inventario; no se puede desactivar.` | 409 |
| Baja de posición con tareas abiertas | `La posición tiene tareas de almacén abiertas; complételas o cancélelas antes de desactivarla.` | 409 |
| Baja de zona con posiciones activas | `La zona tiene posiciones activas; desactívelas primero.` | 409 |
| Baja de plataforma con citas vigentes | `La plataforma tiene citas agendadas o en curso.` | 409 |
| Zona/plataforma inactiva al usarla | `La zona está inactiva; reactívela primero.` / `La plataforma está inactiva; reactívela primero.` | 422 |
| Almacén de otro tenant o inexistente | `Almacén no encontrado.` | 404 |
| Zona/posición/plataforma de otro almacén (o de otro tenant) | `Zona no encontrada.` / `Posición no encontrada.` / `Plataforma no encontrado.` | 404 |
| Operación sin `warehousePublicId` con más de un almacén activo | `Indique el almacén: la compañía tiene más de uno.` | 400 |
| Sin ningún almacén activo | `La compañía no tiene almacenes activos.` | 422 |
| `receivingMode` desconocido (alta o `PATCH` de almacén; el error va en `errors.receivingMode`) | `Modo de recepción desconocido: 'X'. Use PUTAWAY o DIRECT.` | 400 |
| `defaultReceivingBinId` de otro almacén o inexistente | `Posición no encontrada.` | 404 |
| `defaultReceivingBinId` en una zona que no es `STAGING` ni `CROSSDOCK` (el error va en `errors.defaultReceivingBinId`) | `La posición de recepción debe estar en una zona STAGING o CROSSDOCK.` | 400 |
| `defaultReceivingBinId` de una posición desactivada | `La posición de recepción está desactivada.` | 422 |
| `take` mayor que 200 en `GET .../bin-products` (en `errors.take`) | `Se pueden pedir como máximo 200 posiciones por consulta; use skip para pedir las siguientes.` | 400 |
| Almacén de otra compañía o inexistente en `bin-products` | `Almacén no encontrado.` | 404 |

Un `maxCapacityQty` mayor que 2.147.483.647 (el máximo de un entero de 32 bits) lo rechaza la pantalla; enviado
directo al API no se probó qué respuesta da.

### Estatus y transiciones

`WarehouseStatus`: **ACTIVE** (inicial) → **INACTIVE** (terminal, baja definitiva). No hay vuelta atrás: un
almacén inactivo solo se consulta.

`DockStatus`: **FREE** (inicial) ↔ **OCCUPIED** ↔ **MAINTENANCE** (todos laterales entre sí; `warehouse.manage`
los fija a mano). La llegada de una cita de plataforma (estatus `ARRIVED`) también ocupa la plataforma (`FREE→OCCUPIED`,
efecto `DockAppointmentStatusEffect`, sección 9); cerrarla (`COMPLETED`, `NO_SHOW` o `CANCELLED`) lo libera
(`OCCUPIED→FREE`) solo si no queda otra cita `ARRIVED` en esa plataforma. `MAINTENANCE` nunca lo toca el efecto
automático: solo el jefe de almacén a mano.

Zonas y posiciones: activa ↔ inactiva (`IsActive`, sin dominio de estatus propio). Se dan de baja con `warehouse.manage`;
la zona solo sin posiciones activas y la posición solo sin inventario ni tareas abiertas (ver la tabla de arriba). La
**ocupación** de una posición (`EMPTY`, `PARTIAL`, `FULL`, `NO_CAPACITY`) no es un estatus: cambia sola cuando cambia la
existencia o el cupo, no tiene transiciones ni efectos, y no bloquea ninguna acción (la baja de la posición depende de
que tenga inventario, no de su ocupación).

---

### 1b. Importar almacenes y posiciones con una plantilla (2026-10-21)

3.ª y 4.ª entidades del motor genérico de plantillas (ver §2b y §8b). **Quién puede:** `warehouse.manage` (módulo Inventario con lotes y series); ver las plantillas, `inventory.view`. Solo **crea**: lo que ya existe se rechaza por fila.

- **Almacenes:** Almacenes → **Importar** (`POST /api/v1/warehouses/import`; plantillas en `/api/v1/warehouses/import-templates`, Kind `WAREHOUSE`). Campos: `code` y `name` (obligatorios, siempre en columna), `line1`, `city`, `state`, `postalCode`, `country`, `receivingMode` (país, modo de recepción, pueblo, estado y código postal admiten valor por defecto). Reglas de cada fila: las del alta manual de almacenes (§1).
- **Posiciones:** Ubicaciones (con un almacén elegido) → **Importar** (`POST /api/v1/bins/import`; plantillas en `/api/v1/bins/import-templates`, Kind `BIN`). Campos: `warehouseCode` y `zoneCode` (en columna o como valor por defecto: un archivo de una sola zona), `code` o las partes `aisle`, `rack`, `level`, `position` (de las que sale el código), `maxWeightKg`, `maxCapacityQty`. El almacén y la zona se buscan por su código (activos). Reglas de cada fila: las del alta manual de posiciones (§1).

| Mensaje | HTTP / dónde | Qué hacer |
|---|---|---|
| «La plantilla debe incluir la columna code.» · «…la columna name.» | 400, plantilla de almacenes | Agregue esas columnas (no admiten valor por defecto). |
| «La plantilla debe incluir la columna warehouseCode o un valor por defecto para warehouseCode.» · «…zoneCode…» | 400, plantilla de posiciones | Agregue la columna o el valor por defecto. |
| «La plantilla debe incluir la columna code o las columnas de la posición (aisle, rack, level, position).» | 400, plantilla de posiciones | Falta cómo se arma el código de la posición. |
| «El código del almacén está repetido en el archivo.» · «La posición está repetida en el archivo.» | fila | El mismo código dos veces en el archivo. |
| «Almacén no encontrado por ese código.» · «Zona no encontrada por ese código en ese almacén.» | fila (posiciones) | Revise el código del almacén o de la zona (deben estar activos). |
| «Debe ser un número.» | fila (posiciones) | Peso o cupo máximo no numéricos. |
| Las demás reglas del alta manual (código repetido, código inválido, zona inactiva…) | fila | Ver §1. |

## 2. Productos y categorías

Qué hace: mantiene el maestro de SKU (propio del tenant o de un cliente 3PL), su tipo de seguimiento (sin lote/
serie, por lote o por serie), costo y precio, mínimos de inventario y de picking, y su categoría jerárquica.
También expone los lotes y las series de cada producto.

Quién puede: `inventory.view` (listar, ficha, lotes, series, categorías); `inventory.manage` (alta, edición, baja/
reactivación de producto y de categoría). Módulo **WMS_LOTSERIAL**.

Cómo se usa:
- `GET /api/v1/products?search=&categoryIds=&ownerClientPublicId=&ownOnly=&activeOnly=&warehousePublicId=&
  onlyAvailable=&skip=&take=` (`take` ≤ 200). Lote 12 agrega `warehousePublicIds`, `productPublicIds`, `name`, `brands`,
  `serialOnly` y `serialMissing` (ver "Marca, modelo y filtros de la lista", abajo); desde el ajuste del 2026-09-30, también
  `onlyOnHand`.
- `GET /api/v1/products/brands?search=` (Lote 12, `inventory.view`) — marcas distintas de la compañía, para el filtro Marca.
- `POST /api/v1/products` — `{ "sku": "PN", "name": "Producto normal", "trackingType": "NONE", "purchaseCost": 12.3456,
  "brand": "Acme", "model": "X-200" }` (`brand` y `model` son opcionales).
- `GET /api/v1/products/{publicId}`, `PATCH /api/v1/products/{publicId}`.
- `GET /api/v1/products/{publicId}/lots`, `GET /api/v1/products/{publicId}/serials?status=&search=`.
- `POST /api/v1/products/{publicId}/deactivate|reactivate`.
- `GET/POST /api/v1/product-categories`, `PATCH /api/v1/product-categories/{id}` (mover/renombrar), `POST .../{id}/
  deactivate|reactivate`.

**Nuevo producto y kits (Lotes 232 y 233).** Si la compañía **trabaja con kits armados** (Sistema → Ajustes → Operación → **Kits**; apagado por omisión, §8b.1a), el formulario de «Nuevo producto» empieza con la pregunta **«¿Lo que va a crear es un kit?»** (No por omisión). Con el ajuste apagado la pregunta **no aparece** y todo producto nuevo es normal. Un producto normal no ve nada de kits; con «Sí, es un kit» aparecen la composición y cuántos kits armar ahora (§8b). Los kits que se arman al pedir (de oferta) **no** se crean ni se ven aquí: viven en Contabilidad → Precios y ofertas (§8b.1).

### Empaque del producto (2026-10-09)

**Qué es (tres empaques desde el Lote 274, 2026-12-30).** Cada producto puede tener hasta **tres empaques**: el de **Recibo** (cómo llega), el de
**Almacenaje** (cómo se guarda y se cuenta) y el de **Despacho** (cómo sale). Cada uno es una unidad de empaque (Caja, Tarima, Paquete, Barril, Bulto,
Tambor, Rollo… de la lista editable *Unidad de medida*) más cuántas unidades base trae (Caja = 12; Tarima = 480). Los tres son **opcionales e
independientes**: ninguno hereda de otro y **vacío significa «Por unidad»** (la unidad base del producto). Se admite la misma unidad con distinta
cantidad (recibo en caja de 24, despacho en caja de 6) y no se exige que uno sea múltiplo de otro. **El inventario siempre se lleva en la unidad
base**: el empaque solo ayuda a capturar y a leer cantidades. Nada de lo guardado cambia.

**Quién y dónde.** `inventory.manage`, módulo de inventario (no hay permiso nuevo): Productos e inventario → *Nuevo/Editar producto* → bloque
**Empaque**, entre *Inventario* y *Precios*. Se puede cambiar aunque el producto ya tenga existencia y movimientos (la existencia en unidad base no
se mueve).

**La casilla «Mismo empaque para recibo, almacenaje y despacho».** Está **marcada por omisión** y no se guarda: al abrir la ficha sale marcada si los
tres empaques son iguales (también si los tres están vacíos).
- **Marcada**: se ve **un solo renglón** (**Empaque (opcional)** y **Unidades por empaque**) y lo que se escriba vale para los tres. Debajo dice «Lo
  que escriba vale para los tres.».
- **Desmarcada**: se abren **tres renglones** rotulados **Recibo**, **Almacenaje** y **Despacho**, que arrancan con el valor del renglón único, y
  debajo dice «Cada renglón va por su cuenta: cómo se recibe, cómo se guarda y se cuenta, y cómo se despacha.». Un renglón vacío dice **«Por
  unidad»**. Vaciar uno no toca los otros dos.
- **Volver a marcarla con renglones distintos** pide confirmar: **«¿Usar el mismo empaque para los tres?»** · «Almacenaje y despacho quedarán con el
  empaque de recibo (Tarima de 480).» · botones **Usar el de recibo** y **Cancelar**. Con *Cancelar* la casilla sigue desmarcada y nada cambia.

**Los casos.**

| Caso | Recibo | Almacenaje | Despacho | Se recibe | Se cuenta | Se despacha |
|---|---|---|---|---|---|---|
| Todo por unidad | vacío | vacío | vacío | unidad | unidad | unidad |
| Un empaque para todo (casilla marcada) | Caja de 12 | Caja de 12 | Caja de 12 | caja | caja | caja |
| Recibo por unidad, despacho por tarima | vacío | vacío | Tarima de 480 | unidad | unidad | tarima |
| Recibo por caja, guardo y despacho suelto | Caja de 12 | vacío | vacío | caja | unidad | unidad |
| Recibo y despacho por caja, guardo suelto | Caja de 12 | vacío | Caja de 12 | caja | **unidad** | caja |
| Tres distintos | Tarima de 480 | Caja de 12 | Paquete de 6 | tarima | caja | paquete |

«Se recibe / se cuenta / se despacha» es el empaque que la pantalla ofrece para capturar y con el que muestra el equivalente. **Capturar en unidades
siempre se puede.**

**Cuál se usa en cada pantalla.**

| Empaque | En la web | En el aparato de almacén |
|---|---|---|
| Recibo | Recibo: **Recibido** de cada línea y cada parte de **Repartir** (botón **Por empaque** y equivalente) | **Recibir** (calculadora y captura) |
| Almacenaje | Conteo cíclico (calculadora de la línea y **Por empaque** en «Agregar lo encontrado»); columna **Empaque** y equivalente del *Disponible* en la lista de productos | **Conteo** (por posición, abierto y por producto), **Transferir** y **Ajustar** |
| Despacho | Panel **Recolección**, detalle de la recolección, recolección por documento y por grupo, **aviso de salida** (nuevo, ficha, «Cambiar la cantidad» y «Despachar») y **despacho de la orden de venta** | Despacho manual, de órdenes de venta y de avisos de salida: **solo el equivalente** bajo la cantidad |

- **Por empaque** (web). Junto a la cantidad sale el botón **Por empaque** solo si el producto tiene el empaque de esa pantalla. Abre la ventana
  **«Cantidad por empaque: Tarima de 480»** con **Cuántos empaques (Tarima de 480)**, **Unidades sueltas** y, plegado, **Contar por filas y
  columnas** (la calculadora de estibas, contando empaques). **Usar el total (1440)** devuelve la cantidad **en unidades**; debajo dice «La cantidad
  queda en unidades: el inventario siempre se lleva en unidades.». Si algo no es un número: `Escriba números enteros en empaques, filas, columnas y
  fondo (el fondo, 1 o más) y un número en unidades sueltas.`
- **Equivalente.** Bajo la cantidad sale, en gris, «= 3 × Paquete de 6 + 2 sueltas». No sale si el producto va por unidad en esa pantalla o si la
  cantidad no llega a un empaque completo.
- **Lista de productos.** La columna **Empaque** («Caja de 12») y el equivalente del *Disponible* al pasar el cursor («= 3 Caja + 4») usan el
  empaque de **almacenaje**: un producto que se recibe por tarima pero se guarda suelto deja la columna vacía.
- **Ayuda de empaque y permiso (cambió con el Lote 276).** En el recibo, el conteo, la recolección y los avisos de salida, cada línea ya trae su
  empaque en la respuesta del API: **no hace falta `inventory.view`** para ver **Por empaque** y el equivalente. Sigue leyéndose del producto
  (`GET /api/v1/products?productPublicIds=…`, que exige `inventory.view`) solo en dos casos: una línea que se acaba de escoger y todavía no se
  guardó, y el **despacho desde la orden de venta**. En esos dos, quien no tiene el permiso captura en unidades, como siempre.
- **No muestran empaque (todavía):** en la web, Transferencias y ajustes; en el aparato, las devoluciones de venta y Acomodar. El **documento de
  despacho impreso (PDF)** sí imprime el equivalente desde el Lote 276
  ([73 §4.2](73-tablero-y-documento-de-despacho.md#42-qué-lleva)).
- **Pedidos y shopper.** La regla «Se vende solo por paquete» **ya no usa ningún empaque** (Lote 276): tiene su propia cantidad y va con el
  precio (ver abajo). En el pedido, un producto sin esa regla muestra como ayuda las unidades del empaque de despacho. El shopper de la oferta
  anuncia las unidades del paquete de la oferta si el renglón de la oferta es «Solo por paquete» (Lote 277; la regla de la ficha ya no cuenta ahí); si no, la *Presentación* del empaque de **despacho**.

**API.** `POST/PATCH /api/v1/products`:
- `packUom` / `packQty` (y `clearPack = true` en el PATCH para quitarlo) son el empaque de **recibo**.
- `storagePackUom` / `storagePackQty` / `clearStoragePack` y `dispatchPackUom` / `dispatchPackQty` / `clearDispatchPack` son los de almacenaje y
  despacho, todos opcionales.
- **Sin ninguno de esos seis campos** (la casilla marcada, un programa anterior o un APK anterior), lo que se diga de `packUom` / `packQty` /
  `clearPack` vale para **los tres**; si no se dice nada, nada cambia.
- **Con al menos uno** (basta `clearStoragePack = false`), cada empaque va por su cuenta: en el PATCH, `null` = sin cambio y `clear… = true` lo
  vacía; en el alta, el que no se indique queda por unidad (para «recibo en caja, lo demás suelto» se mandan `clearStoragePack` y
  `clearDispatchPack` en `true`).
- **Lectura** (lista, ficha y sincronización del aparato): `packUomCode` / `packUomName` / `packQty` (recibo), `storagePackUomCode` /
  `storagePackUomName` / `storagePackQty` y `dispatchPackUomCode` / `dispatchPackUomName` / `dispatchPackQty`. Vacío = por unidad.
- **Importación y exportación de productos**: campos nuevos `storagePackUom`, `storagePackQty`, `dispatchPackUom` y `dispatchPackQty` (ver
  [§2b](#2b-importar-productos-con-una-plantilla-2026-10-21)). **Vistas e indicadores**: la fuente de datos de productos trae `PackUom` y `PackQty`
  (recibo), `StoragePackUom` («Unidad de empaque de almacenaje»), `StoragePackQty` («Unidades por empaque de almacenaje»), `DispatchPackUom`
  («Unidad de empaque de despacho») y `DispatchPackQty` («Unidades por empaque de despacho»).

**Validaciones** (HTTP 400, con el campo del renglón que falla). Son las mismas reglas en los tres empaques:

| Caso | Recibo (`packUom` / `packQty`) | Almacenaje (`storagePackUom` / `storagePackQty`) | Despacho (`dispatchPackUom` / `dispatchPackQty`) |
|---|---|---|---|
| Unidades por empaque ≤ 0 o con más de 3 decimales (campo de la cantidad) | `Las unidades por empaque deben ser un número mayor que 0 (hasta 3 decimales).` | `Las unidades por empaque de almacenaje deben ser un número mayor que 0 (hasta 3 decimales).` | `Las unidades por empaque de despacho deben ser un número mayor que 0 (hasta 3 decimales).` |
| Cantidad sin unidad (campo de la unidad) | `Indique la unidad del empaque (caja, barril, paquete…).` | `Indique la unidad del empaque de almacenaje (caja, barril, paquete…).` | `Indique la unidad del empaque de despacho (caja, barril, paquete…).` |
| Unidad sin cantidad (campo de la cantidad) | `Indique cuántas unidades trae el empaque.` | `Indique cuántas unidades trae el empaque de almacenaje.` | `Indique cuántas unidades trae el empaque de despacho.` |
| Empaque igual a la unidad base (campo de la unidad) | `La unidad del empaque no puede ser la misma que la unidad base.` | `La unidad del empaque de almacenaje no puede ser la misma que la unidad base.` | `La unidad del empaque de despacho no puede ser la misma que la unidad base.` |
| Código de unidad inexistente (campo de la unidad) | `Unidad de empaque desconocida: '{code}'.` | `Unidad de empaque de almacenaje desconocida: '{code}'.` | `Unidad de empaque de despacho desconocida: '{code}'.` |

Con un solo empaque para los tres (casilla marcada o programa anterior) el error sale **una sola vez**, en `packUom` / `packQty`. La pantalla
valida lo mismo antes de guardar y pone cada mensaje en su renglón.

**Productos que ya existían y compatibilidad.**
- Al actualizar, el empaque que tenía cada producto se copió **una sola vez** a los tres (casilla marcada): se comportan igual que antes. Un
  producto sin empaque queda con los tres vacíos. Volver a correr la actualización no pisa lo que alguien haya vaciado o cambiado después.
- Un programa o una plantilla de importación anteriores, que solo conocen `packUom` / `packQty`, siguen funcionando: lo que manden vale para los
  tres.
- **Aparato de almacén.** La versión nueva guarda los tres empaques (base local v25) y **en la primera sincronización tras actualizar baja todos los
  productos completos** una vez. Un **APK anterior** solo conoce el empaque de recibo: sigue funcionando, pero ofrece el de **recibo** también en
  el conteo, Transferir y Ajustar, hasta que se instale la versión nueva. Detalle en
  [09 — Empaques del producto en el aparato](09-app-almacen.md#empaques-del-producto-en-el-aparato-lote-274-2026-12-30).

**Se vende solo por paquete (2026-12-15; cambió con el Lote 276, 2026-12-30).** Es una regla **del precio**, no del empaque. La casilla
**«Se vende solo por paquete»** ya **no está en el bloque Empaque**: está en el bloque **Precios**, junto a **Precio de venta**, con su campo
**«Unidades del paquete de venta»**.
- **Qué hace.** Encendida, cuando el precio de una orden de venta sale de **la ficha del producto**, la cantidad tiene que ser **múltiplo de esas
  unidades** (paquete de 6: 6, 12, 18… pero no 2). La cantidad sigue en unidad base y el precio sigue siendo por unidad. Si el precio sale de una
  **lista de precios**, de un **precio especial** o de una **oferta** (Lote 277), manda la regla de ese renglón, no la de la ficha
  ([47 §11](47-precios-y-ofertas.md#11-venta-por-paquete-en-los-precios-y-precio-propio-lote-276-2026-12-30)).
- **No depende del empaque.** Un producto sin empaque de recibo puede venderse de 6 en 6, y cambiar o quitar un empaque no toca la regla.
- **Cómo se usa.** Productos e inventario → *Nuevo/Editar producto* → bloque **Precios**: marque la casilla y escriba las unidades. El campo de
  las unidades se habilita con la casilla; desmarcarla lo vacía. Con una cantidad válida, debajo dice «En los pedidos se pide de 6 en 6.».
  Permiso `inventory.manage`.
- **API.** `sellByPack` y `salePackQty` en `POST/PATCH /api/v1/products` (`null` en el PATCH = sin cambio; `sellByPack: false` borra la
  cantidad). La lista y la ficha traen los dos. Un programa anterior que manda `sellByPack: true` sin `salePackQty` usa la cantidad que el
  producto ya tenía o, si no, las unidades del empaque de recibo.
- **Importación y exportación de productos.** Campos `sellByPack` (SÍ/NO, 1/0, true/false; vacío = sin cambio) y `salePackQty` (nuevo). Una
  plantilla anterior, sin `salePackQty`, sigue funcionando: usa las unidades del empaque de recibo.
- **Productos que ya la tenían.** Al actualizar conservaron la regla con las unidades de su empaque: se piden en los mismos múltiplos.
- Cómo se pide un producto así: capítulo [48 — Pedido guiado](48-pedido-guiado.md).

| Caso | Mensaje | HTTP |
|---|---|---|
| Casilla marcada sin las unidades | `Indique cuántas unidades trae el paquete de venta.` | 400 (`salePackQty`) |
| Unidades ≤ 0 o con más de 3 decimales | `Las unidades del paquete de venta deben ser un número mayor que 0 (hasta 3 decimales).` | 400 (`salePackQty`) |
| Llegan las unidades sin la casilla, en un producto que se vende suelto (solo por el API) | `Marque «Se vende solo por paquete» para indicar las unidades del paquete de venta.` | 400 (`sellByPack`) |
| Importación: el valor no es sí ni no | `Indique si se vende solo por paquete con SÍ o NO (también 1 o 0).` | fila con error (`sellByPack`) |

La pantalla avisa de los dos primeros antes de guardar, con el mismo texto. El mensaje «Para venderse solo por paquete, el producto debe tener un
empaque con sus unidades (mayor que 0).» **ya no existe**.

![Bloque Precios: «Se vende solo por paquete» marcada junto al precio de venta, «Unidades del paquete de venta» 6 y «En los pedidos se pide de 6 en 6.»](frontend/img/venta-paquete-precios-producto-es-escritorio.png)

**Calculadora con empaque.** Si el producto tiene empaque de **almacenaje**, en el conteo cada bloque (filas × columnas × fondo) se cuenta en
**Unidades** o en **Caja (de 12)** (campo **Contar en**), y aparece el campo **Sueltas (Caja)** además de **Sueltas**. Ejemplo: 3 × 4 × 2 cajas = 24
cajas × 12 = 288 unidades, + 2 cajas sueltas (24) + 5 sueltas = **317**. Debajo dice «Empaque: Caja de 12. El inventario sigue en unidades.». Lo que
se guarda es la cantidad total en unidades; la cuenta no se guarda. Sin empaque de almacenaje la calculadora solo cuenta unidades, aunque el
producto se reciba o se despache por caja.

### Filtro «Excluir no disponibles» (2026-10-09)

En Productos e inventario, un interruptor junto a los demás filtros. **Encendido**, la lista muestra solo los productos con **disponible mayor que 0** (en mano − reservado de todas las posiciones, o de los almacenes elegidos): la misma suma de la columna *Disponible*. Apagado, no filtra. Entra en *Exportar*, en los reportes PDF y en el informe de códigos de barras; *Limpiar* lo apaga. API: `GET /api/v1/products?hasAvailable=true` (`inventory.view`). Es el complemento de la tableta «No disponibles».

### Marca, modelo y filtros de la lista (Lote 12)

**Marca y modelo.** Dos campos de texto libre del producto, opcionales, de hasta 100 caracteres cada uno. Se recortan los
espacios de los extremos y un valor vacío se guarda como "sin valor". No hay lista de marcas: la marca es el texto que
se escribe, y `GET /api/v1/products/brands` devuelve las que ya usan los productos de la compañía (activos e inactivos),
sin repetir aunque difieran en mayúsculas, ordenadas sin distinguir mayúsculas y hasta 500. `?search=` filtra las marcas que
contienen el texto. Cada fila de la lista y la ficha traen `brand` y `model`.
- Alta (`POST`): `brand` y `model` son opcionales.
- Edición (`PATCH`): `brand` o `model` ausente o `null` = **sin cambio**; `""` (o solo espacios) = **quitarlo**; cualquier
  otro texto lo reemplaza. Se auditan como cualquier otro campo del producto.

**Filtros de `GET /api/v1/products`.** Todos son opcionales y se combinan con "y":

| Parámetro | Qué hace |
|---|---|
| `warehousePublicIds` (varios) y `warehousePublicId` | Se juntan sin repetir. **Acotan las cantidades** (en mano, reservado, disponible, bajo mínimo y series) de cada fila a esos almacenes; **no quitan productos** de la lista. Las excepciones son `onlyAvailable=true` y `onlyOnHand=true`, que sí dejan fuera a los productos sin disponible (o sin existencia en mano) en esos almacenes. Si alguno no es de su compañía o no existe, responde 404 `Almacén no encontrado.` |
| `productPublicIds` (varios) | Solo esos productos (el filtro "SKU" de la pantalla) |
| `name` | El nombre del producto **contiene** el texto, sin distinguir mayúsculas |
| `brands` (varios) | La marca es **igual** a alguna de las indicadas, sin distinguir mayúsculas |
| `categoryIds` | Sin cambio: incluye las subcategorías |
| `serialOnly=true` | Productos con rastreo por serie **o** que ya tienen números de serie registrados |
| `serialMissing=true` | Productos **activos** con rastreo por serie cuya existencia en mano es **mayor** que la cantidad de sus series `AVAILABLE` o `RESERVED` (les faltan series por capturar). Con almacenes indicados, ambas cantidades se miden en esos almacenes. La pantalla lo cuenta con `take=1` y lee `total` |
| `onlyOnHand=true` (ajuste del 2026-09-30) | Solo productos con **existencia en mano mayor que cero**: la suma de `QtyOnHand` de todas sus posiciones, **incluidas** cuarentena, cruce de plataforma y lo reservado. Con almacenes indicados, la existencia se mide en esos almacenes y, como `onlyAvailable`, **sí quita** de la lista a los productos sin existencia allí. Con `activeOnly=true` da "productos activos con existencia en mano": es lo que muestra la tabla al tocar el indicador "Unidades totales" |
| `unavailable=true` (2026-10-05, tableta *No disponibles*) | Solo productos **activos** cuyo disponible (en mano − reservado de todas sus posiciones, o de los almacenes indicados; sin saldo = 0) **no es mayor que cero**. Se lee con `take=1` y `total` |
| `activeOnly`, `onlyAvailable`, `belowMin` | Sin cambio. `onlyAvailable` no cuenta la existencia en zonas de cuarentena ni de cruce de plataforma y resta lo reservado; por eso un producto puede aparecer con `onlyOnHand` y no con `onlyAvailable` |

`GET /api/v1/inventory/transactions` (Kárdex) acepta además `brands` y `name` con el mismo significado; se combinan con
`productPublicIds` y `categoryIds`. El Reporte de ajustes de la pantalla Productos e inventario los usa para respetar los
filtros de la tabla.

### Validaciones

| Campo / caso | Mensaje exacto | HTTP |
|---|---|---|
| `sku` vacío | `El SKU es obligatorio.` | 400 |
| `sku` > 60 | `El SKU no puede exceder 60 caracteres.` | 400 |
| `sku` con espacios o caracteres de control | `El SKU no admite espacios ni caracteres de control.` | 400 |
| `PATCH` con `sku` | `El SKU del producto no se puede cambiar.` | 400 |
| `name` vacío / > 200 | `El nombre del producto es obligatorio.` / `El nombre no puede exceder 200 caracteres.` | 400 |
| `barcode` > 60 | `El código de barras no puede exceder 60 caracteres.` | 400 |
| `brand` > 100 caracteres, ya recortada (alta o edición; el error va en `errors.brand`) | `La marca no puede exceder 100 caracteres.` | 400 |
| `model` > 100 caracteres, ya recortado (alta o edición; el error va en `errors.model`) | `El modelo no puede exceder 100 caracteres.` | 400 |
| `warehousePublicId` o algún `warehousePublicIds` de la lista de productos que no existe o es de otra compañía | `Almacén no encontrado.` | 404 |
| SKU repetido para el mismo dueño | `Ya existe un producto con ese SKU para ese dueño.` | 409 |
| Código de barras repetido (producto activo) | `Ya existe un producto activo con ese código de barras.` | 409 |
| Costo/precio negativo | `El costo y el precio no pueden ser negativos.` | 400 |
| Costo/precio con más de 4 decimales | `El {campo} admite como máximo 4 decimales.` | 400 |
| Costo/precio fuera de rango | `El costo o el precio excede el máximo permitido.` | 400 |
| Peso/volumen negativo | `El peso y el volumen no pueden ser negativos.` | 400 |
| Peso con más de 3 decimales o ≥ 10⁹ | `El peso admite como máximo 3 decimales y debe ser menor que 1,000,000,000.` | 400 |
| Volumen con más de 4 decimales o ≥ 10⁸ | `El volumen admite como máximo 4 decimales y debe ser menor que 100,000,000.` | 400 |
| Mínimos negativos | `Los mínimos no pueden ser negativos.` | 400 |
| `maxPickQty` < `minPickQty` | `El máximo de la posición de picking debe ser mayor o igual al mínimo.` | 400 |
| `minPickQty` sin posición preferida en zona PICKING | `El mínimo de picking requiere una posición preferida en una zona PICKING.` | 400 |
| Posición preferida de otro almacén que el preferido | `La posición preferida debe pertenecer al almacén preferido.` | 400 |
| Cambiar seguimiento, unidad base o dueño con movimientos (para pasar un producto sin seguimiento a **serie** use "Convertir a serie", sección 2.1) | `No se puede cambiar {el tipo de seguimiento / la unidad de medida base / el dueño} de un producto que ya tiene movimientos.` | 409 |
| Baja con inventario en mano | `El producto {sku} tiene inventario en mano ({qty}); no se puede desactivar.` | 409 |
| Baja con documentos abiertos | `El producto {sku} está en recibos abiertos, tareas pendientes, recolecciones o conteos abiertos; ciérrelos antes de desactivarlo.` | 409 |
| Categoría: nombre vacío / > 150 | `El nombre de la categoría es obligatorio.` / `El nombre de la categoría no puede exceder 150 caracteres.` | 400 |
| Categoría como su propia ascendente | `Una categoría no puede ser su propia ascendente.` | 400 |
| Más de 5 niveles | `Las categorías admiten como máximo 5 niveles.` | 400 |
| Nombre de categoría repetido en el mismo nivel | `Ya existe una categoría con ese nombre en ese nivel.` | 409 |
| Baja de categoría con productos activos | `La categoría tiene productos activos.` | 409 |
| Baja de categoría con subcategorías activas | `La categoría tiene subcategorías activas; desactívelas primero.` | 409 |
| Producto de otro tenant, inexistente, o de otro dueño con `InventoryScope` fijado | `Producto no encontrado.` | 404 |

### Estatus

`Product.IsActive` (baja lógica, sin dominio de estatus propio): activo ↔ inactivo, con las guardas de arriba.
`InventoryLot.IsActive` y `InventorySerial` (ver sección 3) no tienen baja manual: se gobiernan por el ledger.

### 2.1 Convertir a serie (Lote 26, Rentas R0)

Qué hace: pasa un producto **sin seguimiento** (`NONE`) a seguimiento **por serie** (`SERIAL`) aunque ya tenga movimientos, dándole
un número de serie a **cada unidad en mano**. Es la **única** forma de cambiar el seguimiento de un producto con movimientos: la
edición normal (`PATCH`) lo sigue rechazando con 409 (regla D25). Pensado para los equipos de Advance Depot que llegaron de la
migración sin series y que se van a **rentar** (las rentas solo trabajan con equipos con serie).

Quién puede: hace falta **`inventory.manage`** (cambia el maestro del producto) **y `inventory.adjust`** (mueve inventario). Sin
`inventory.manage` el API responde 403 antes de empezar; con `inventory.manage` pero sin `inventory.adjust`, 403 `Falta el permiso
'inventory.adjust'.` (y queda un evento `PERMISSION_DENIED`). Módulo **WMS_LOTSERIAL**. La compañía sale de la sesión: un producto o una
posición de otra compañía dan 404.

Cómo se usa (servidor; en la web, el botón "Convertir a serie" de la ficha del producto, capítulo de pantallas [F17](frontend/f17-rentas.md) §2):
- `POST /api/v1/products/{publicId}/convert-to-serial`
  ```json
  { "positions": [
      { "binId": 12, "serialNumbers": ["SN-0001", "SN-0002"] },
      { "binId": 15, "serialNumbers": ["SN-0003"] } ],
    "notes": "Equipos de renta", "rowVersion": "AAAAAAAAB9E=" }
  ```
  Un renglón por **cada posición donde hay existencia** del producto, con **tantas series como unidades en mano** en esa posición
  (consulte las posiciones en `GET /api/v1/inventory/balances?productPublicIds=…`). `notes` es opcional (si no se escribe, los
  movimientos dicen "Conversión a serie"); `rowVersion` es opcional (el de la ficha: si otro usuario cambió el producto, 409). Si la
  misma posición viene en dos renglones, sus series se suman.
- Respuesta 200: `{ product, serialCount, movements: { transactions, balances } }` — la ficha del producto ya con `trackingTypeCode =
  "SERIAL"`, cuántas series se dieron de alta y los movimientos y saldos que tocó.
- Producto **sin existencia** (con o sin movimientos): se manda `{}` o `positions: []` y solo cambia el seguimiento.

Qué pasa por dentro (todo en **una sola transacción**: si algo falla no se escribe nada):
1. Se bloquea el producto y todos sus saldos (ningún otro movimiento del producto entra mientras se convierte).
2. Se verifica: el producto es sin seguimiento; **nada reservado**; sin documentos abiertos; cada posición con existencia tiene
   unidades enteras, sin lote, y el número de series capturadas es igual a sus unidades en mano.
3. Por cada posición, en el Kárdex: un **ajuste de salida** (`ADJUSTMENT −`) por todo el saldo sin serie y un **ajuste de entrada**
   (`ADJUSTMENT +1`) por cada serie, todos con el motivo de sistema **`TRACKING_CONVERSION` ("Conversión a serie")**. El neto es 0:
   **el en mano y el disponible de cada posición no cambian**. Cada serie nace `AVAILABLE` en su posición (historial de estatus de la
   serie: alta en Disponible).
4. El seguimiento del producto pasa a `SERIAL` (queda en la **auditoría** del producto: cambio de `TrackingTypeLookupId`).

Después de convertir, el producto se trabaja como cualquier producto con serie: ajustes, transferencias, recolecciones y recibos
piden las series. El motivo `TRACKING_CONVERSION` **no** se puede usar en un ajuste manual (400 `El motivo TRACKING_CONVERSION lo
asigna el sistema.`) y la pantalla de ajuste no lo ofrece.

#### Validaciones (convertir a serie)

| Caso | Mensaje exacto | HTTP |
|---|---|---|
| Una posición con existencia trae otro número de series que sus unidades en mano, o no viene en la solicitud (`{n}` = unidades en mano de la posición; `{m}` = series capturadas). Una posición **sin** existencia con series da el mismo mensaje con `{n}` = 0 | `Capture {n} número(s) de serie para {bin} (hay {m}).` | 400 |
| Renglón sin `binId` (`errors["positions[i].binId"]`) | `Indique la posición.` | 400 |
| Serie repetida en la solicitud (sin distinguir mayúsculas, aunque sea en otra posición) | `El número de serie {s} está repetido.` | 400 |
| Serie de más de 80 caracteres / más de 500 series en un renglón | `El número de serie {s} excede 80 caracteres.` / `Una línea admite como máximo 500 números de serie.` | 400 |
| `notes` de más de 300 caracteres | `Las notas admiten como máximo 300 caracteres.` | 400 |
| `rowVersion` que no es base64 | `rowVersion inválido: se espera el valor base64 devuelto por la ficha.` | 400 |
| Producto de otra compañía o inexistente | `Producto no encontrado.` | 404 |
| `binId` de otra compañía o inexistente | `Posición no encontrada.` | 404 |
| Sin `inventory.adjust` (con `inventory.manage`) | `Falta el permiso 'inventory.adjust'.` | 403 |
| Alguna posición del producto tiene unidades reservadas (recolección, cruce de plataforma u otra reserva) | `El producto {sku} tiene unidades reservadas; libérelas antes de convertirlo.` | 409 |
| El producto está en un recibo abierto, una tarea pendiente o en curso, una recolección que aún se puede eliminar o un conteo abierto (el mismo criterio que la baja del producto) | `El producto {sku} tiene recibos, tareas, recolecciones o conteos abiertos; termínelos antes de convertirlo.` | 409 |
| Otro usuario cambió el producto (con `rowVersion`) | `El registro fue modificado por otro usuario; recargue e intente de nuevo.` | 409 |
| Una serie capturada ya está en inventario / fue dada de baja (series que el producto ya tenía registradas) | `La serie {s} ya está en inventario.` / `La serie {s} fue dada de baja; no vuelve al inventario.` | 409 |
| El producto ya es por serie | `El producto {sku} ya se controla por serie.` | 422 |
| El producto es por lote | `Solo se convierten a serie productos sin seguimiento; {sku} se controla por lote.` | 422 |
| Una posición tiene existencia fraccionaria (por ejemplo 1.5) | `La existencia de {sku} en {bin} es {cantidad}; ajústela a unidades enteras antes de convertirlo.` | 422 |
| Existencia sin posición (solo en el almacén) o con lote | `La existencia de {sku} en {posición o almacén} no está en una posición sin lote; muévala o ajústela antes de convertirlo.` | 422 |
| Posición o almacén inactivos con existencia | `La posición {bin} está inactiva; no admite movimientos de inventario.` / `El almacén {código} está inactivo; no admite movimientos de inventario.` | 422 |

#### Estatus y efectos

No hay estatus propio: el producto conserva su `IsActive`. Cambia `TrackingType` de `NONE` a `SERIAL` (de una sola vía: un producto
por serie no vuelve a `NONE` si tiene movimientos). Cada serie nueva entra a `SerialStatus` en **Disponible** (`AVAILABLE`). Bloquea:
reservas, documentos abiertos y existencias no convertibles (tabla de arriba).

#### Casos frecuentes

- **Producto de Depot con 3 unidades en `01-A-24` y 1 en `02-B-10`**: capture 3 series para `01-A-24` y 1 para `02-B-10` en la misma
  solicitud. Si falta una, el API dice exactamente cuántas faltan en qué posición y no convierte nada.
- **Tiene unidades reservadas por una recolección**: empaque o elimine la recolección (o espere a que termine) y vuelva a intentar.
- **La existencia está mal** (no coincide con lo físico): primero haga el conteo cíclico o el ajuste, luego convierta.
- **Reportes**: los ajustes de la conversión aparecen en el Kárdex y en el Reporte de ajustes con el motivo "Conversión a serie"
  (salida y entradas por el mismo total, neto 0).

---

### 2.2 Rotación del inventario: FEFO o FIFO (2026-10-11, Lote 34)

Qué hace: define **de qué saldo sale primero la mercancía** cuando el sistema asigna una salida (recolección, despacho manual, reabasto de
la posición de picking y el orden de salida que baja al aparato). Hay dos métodos:

- **FEFO** (el de siempre y el de **todas las compañías existentes**): vence primero, sale primero; lo que no vence va al final.
- **FIFO**: **entra primero, sale primero**: sale antes el saldo cuya **primera entrada** es más vieja; un saldo sin fecha conocida va al final.

En los dos, el desempate es el mismo de antes: tipo de zona (picking, reserva, refrigerada, preparación), código de posición y lote. Cuarentena, cruce
de plataforma y la zona En renta nunca se asignan, con cualquiera de los dos métodos. Una posición o lote **explícitos** en la salida siguen mandando.

Dónde se configura (decisión del dueño, 2026-10-11):

- **Por compañía:** `PUT /api/v1/tenant/settings` con `{ "rotationMethod": "FIFO" }` (`admin.tenant`; sin el campo no cambia; `GET` la devuelve en
  `rotationMethod`, siempre con valor, `FEFO` por omisión).
- **Excepción por producto:** `rotationMethod` en el alta (`POST /api/v1/products`) y en `PATCH /api/v1/products/{publicId}`; en el `PATCH`, el campo
  vacío (`""`) **quita** la excepción (el producto vuelve al método de la compañía) y sin el campo no cambia. La ficha del producto lo devuelve en
  `rotationMethod` (`null` = sigue a la compañía). Manda **la excepción del producto**; si no hay, la de la compañía; si no, FEFO.
- Se escribe sin distinguir mayúsculas (`fifo` = `FIFO`). Cambiarlo queda en la bitácora de auditoría (compañía y producto) y vale **desde la siguiente
  asignación**; no mueve nada de lo ya recolectado ni de las tareas de reabasto ya creadas.

**La fecha de primera entrada de un saldo** (la que usa FIFO) la fija el sistema, no se captura: es el momento en que el saldo (producto, posición, lote)
recibió su primera existencia, o en que **volvió a llenarse desde cero**. Si llegan más unidades a un saldo que ya tiene existencia, **conserva la fecha más
vieja** (un saldo es una fila: se rota por saldo, no unidad por unidad). Una **transferencia entre posiciones hereda la fecha del origen**: cambiar
mercancía de lugar no la rejuvenece. Para el inventario que ya existía, la fecha se calculó una vez con la primera entrada que registra el Kárdex en esa posición
y lote (si no la hay, con la última actualización del saldo); un saldo sin ninguna fecha queda **al final** del orden FIFO.

Con FIFO, para un producto con lote y vencimiento, **la fecha de entrada manda sobre el vencimiento** (el vencimiento solo desempata). Si esa mezcla no
conviene para un producto que vence, déjalo como FEFO con su excepción.

| Caso | Mensaje exacto | HTTP |
|---|---|---|
| `rotationMethod` distinto de FEFO o FIFO (compañía, alta o edición de producto) | `El método de rotación debe ser FEFO o FIFO.` | 400 (campo `rotationMethod`) |
| Cambiar el de la compañía sin `admin.tenant` | respuesta estándar de permiso denegado | 403 |

Dónde se cambia en las pantallas (2026-10-11): **web, Ajustes de la compañía → Operación → «Rotación del inventario»** (selector FEFO / FIFO; exige `admin.tenant`, sin él es de solo lectura) y, para la excepción de un producto,
**Productos e inventario → ficha del producto → «Rotación»** (opciones «Igual que la compañía», FEFO y FIFO; al volver a «Igual que la compañía» se quita la excepción). La app del almacén **no** tiene pantallas de ajustes ni de edición de
productos, así que ahí no hay selector: sus pantallas de salida (selector de posiciones de Recolección, «Despachar») ya usan el orden que calcula el servidor y **respetan el método** sin cambios.

### 2.2b Dos métodos de rotación: con lote y sin lote (2026-10-20, Lote 142)

Qué cambia: el método de rotación de la compañía (§2.2) ahora son **dos campos**, porque FEFO necesita una fecha de vencimiento y solo los productos por lote la tienen.

| Campo (Ajustes de la compañía → Operación → «Rotación del inventario») | Aplica a | Opciones | Por omisión |
|---|---|---|---|
| **Método de rotación de la compañía (productos con lote)** — `rotationMethod` | Productos por lote | **FEFO** (vence primero) o **FIFO** (entra primero) | FEFO (no cambió ningún valor) |
| **Método de rotación de la compañía (productos sin lote ni series)** — `rotationMethodNoLot` | Productos sin seguimiento y por serie (no vencen) | **FIFO** (entra primero) o **Por posición** (`POSITION`) | **FIFO** |

- **Por posición:** sin mirar fechas, sale de la posición que toca por su zona (picking, luego reserva, refrigerada, preparación) y el código de la posición.
- **Las series se tratan como productos sin lote** (no expiran).
- **Excepción por producto** (se mantiene): en la ficha, «Rotación». Las opciones dependen del tipo del producto: con lote, FEFO o FIFO; sin lote ni series, FIFO o por posición; «Igual que la compañía» usa el campo de la compañía que le toca. Una excepción que no aplica al tipo (por ejemplo FEFO en un producto que se volvió sin lote) se **ignora** y manda la de la compañía.
- **Cambio de comportamiento:** los productos **sin lote** pasan de salir por el código de la posición (el desempate de FEFO sin vencimiento) a salir por **antigüedad** (FIFO). Quien quiera lo de antes elige «Por posición».
- «Sugerir / Obligar» (§2.3) aplica igual con cualquiera de los métodos. Lo usan la recolección, el despacho manual, la reserva de las órdenes de venta, el reabasto y el orden de salida del aparato.

| Caso | Mensaje exacto | HTTP |
|---|---|---|
| `rotationMethod` (productos con lote) distinto de FEFO o FIFO | `El método de rotación debe ser FEFO o FIFO.` | 400 (campo `rotationMethod`) |
| `rotationMethodNoLot` distinto de FIFO o POSITION | `El método de rotación de los productos sin lote debe ser FIFO o POSITION (por posición).` | 400 (campo `rotationMethodNoLot`) |
| Excepción de un producto con lote que no es FEFO ni FIFO | `Un producto con lote solo admite rotación FEFO o FIFO.` | 400 (campo `rotationMethod`) |
| Excepción de un producto sin lote ni series que no es FIFO ni POSITION | `Un producto sin lote ni series solo admite rotación FIFO o POSITION (por posición).` | 400 (campo `rotationMethod`) |

### 2.3 Rotación: sugerir u obligar en las salidas (2026-10-20, Lote 139)

Qué hace: el método de rotación (§2.2) dice **qué lote y qué posición tocan primero**; este ajuste dice **qué pasa si quien despacha quiere otro**. Aplica a la
**recolección** y al **despacho manual**, en la web y en el aparato de almacén. **No** aplica a transferencias ni a ajustes.

| Modo | Qué hace el sistema | Qué puede hacer quien despacha |
|---|---|---|
| **Sugerir** (`SUGGEST`, el de **todas las compañías existentes**) | Propone la posición y el lote que corresponden según FEFO o FIFO. | Cambiarlos. La pantalla le **advierte** que se salta la rotación y le dice de dónde debía salir. |
| **Obligar** (`ENFORCE`) | Escoge solo la posición y el lote y **reparte la cantidad** entre ellos en el orden de la rotación. | Nada: no hay selector de posición ni de lote. |

Dónde se configura: **web, Ajustes de la compañía → Operación → «Rotación del inventario» → «Cómo se aplica en las salidas»** (exige `admin.tenant`) o
`PUT /api/v1/tenant/settings` con `{ "rotationEnforcement": "ENFORCE" }`. `GET /api/v1/tenant/settings` lo devuelve en `rotationEnforcement`
(`SUGGEST` por omisión). Vale desde la siguiente salida; no cambia lo ya recolectado.

Cómo se ve:
- **Web, Recolección y Despacho manual.** En *sugerir*, la posición propuesta (la de rango 1 del servidor) aparece como «FEFO: A-01 · L-7»; si se escoge otra
  posición u otro lote sale en rojo «Se salta la rotación: debería salir de A-01 · L-7» y se puede continuar. En *obligar*, las columnas Posición y Lote
  dicen «Automática (rotación)», se esconde «Sugerir posiciones» y la web no manda posición ni lote (salvo en productos por serie, que se escogen una por una).
- **App de almacén, Despachar.** En *sugerir*, escanear una posición distinta de la propuesta abre «Se salta la rotación» con **Cancelar / Continuar**
  (antes, con un producto por lote, se rechazaba sin más; ahora se advierte y se deja decidir). En *obligar*, el campo de la posición desaparece: se
  teclea la cantidad, se ve «5 de A-01 · 2 de B-02» y un solo botón **«Sacar así»** agrega todas las partes. Sin señal usa la última respuesta del servidor
  y la copia de existencias del aparato; el servidor decide igual al recibir el despacho.
- **Servidor (API).** En *obligar*, una línea con `binId` o `lotId` explícitos solo se acepta si es **exactamente** lo que la rotación asigna (quien manda
  lo mismo que se le propuso pasa); si no, **409**. Las líneas sin posición ni lote se asignan solas. Los productos por serie no cambian.
  `GET /api/v1/inventory/exit-options` trae `rotationEnforcement` para que las pantallas lo sepan.

| Caso | Mensaje exacto | HTTP |
|---|---|---|
| `rotationEnforcement` distinto de SUGGEST o ENFORCE | `La aplicación de la rotación debe ser SUGGEST (sugerir) o ENFORCE (obligar).` | 400 (campo `rotationEnforcement`) |
| *Obligar* y la línea pide una posición o lote que la rotación no asigna | `La rotación es obligatoria: {SKU} debe salir de {posiciones}. No escoja posición ni lote; el sistema los asigna.` | 409 |
| Cambiarlo sin `admin.tenant` | respuesta estándar de permiso denegado | 403 |

### 2.4 Medidas y peso con su unidad, y el editor ancho (Lote 230, 2026-11-09)

**Qué hace.** El producto guarda **largo, ancho y alto** con la **unidad** en que se escribieron (pulgadas `IN`, centímetros `CM`, pies `FT` o
metros `M`) y el **peso** con la suya (libras `LB` o kilos `KG`). El volumen sigue guardándose en m³ y el peso en kg, así que posiciones, cupo y
reportes no cambian: `Product.WeightKg` y `Product.VolumeM3` conservan su significado (los lee el acomodo sugerido por capacidad de peso de la posición y la
ficha; tarifas, viajes, flotilla y órdenes de transporte tienen sus propios pesos y volúmenes).

**Quién puede.** Ver: `inventory.view`. Cambiar: `inventory.manage`. Módulo **WMS_LOTSERIAL**.

**Cómo se usa (pantalla).** Almacén → Productos e inventario → «Nuevo producto» o clic en un producto. La ventana es **ancha en escritorio** (menos
scroll) y agrupa los campos en bloques con título, en este orden:

1. **Foto** (Lote 229, ver [§2.5](#25-foto-del-producto-y-categoría-con-subcategoría-lote-229-2026-11-09)).
2. **Identificación**: SKU, nombre, unidad, **categoría** (se ve como ruta «Guantes → Nitrilo»; ver §2.5), marca y modelo.
3. **Inventario**: rastreo, dueño, rotación, código de barras, punto de reorden, almacén y posición por defecto,
   mínimo y máximo de picking, total y «Producto activo».
4. **Precios**: costo de compra y **precio de venta** (el precio de venta es el que se compara cuando se cambia una pieza de un kit al pedir: debe ser
   exactamente igual; [18 §17.1](18-ordenes-de-venta.md#171-cambiar-una-pieza-del-kit-al-pedir-lote-230)). **Impuesto** (Lote 237): **Gravable** (por omisión),
   **Exento** o **Tasa cero**; es la misma categoría de Contabilidad → Impuestos → Productos ([17 §4](17-impuestos.md#4-qué-paga-impuesto)). El campo solo sale
   si la compañía tiene el módulo **Impuestos**; lo cambia quien tiene **Administrar impuestos** (`tax.manage`) y los demás lo ven en solo lectura con la
   nota «Solo lo cambia quien administra los impuestos.». En un producto nuevo se guarda justo después de crearlo; si ese paso falla, el producto queda
   creado (como Gravable) y sale «El producto se guardó, pero el impuesto no: {motivo}».
5. **Medidas y peso**.
6. **Campos personalizados**, al final (el bloque se oculta si la compañía no tiene campos para productos).

«Más datos del producto» ya no existe: el código de barras y los mínimos de picking pasaron a Inventario, y el peso y el volumen a Medidas y peso. En el
celular queda una sola columna. La ayuda larga de **Rotación** y de **Unidades por empaque** está en el botón **«?»** junto a la etiqueta. Desde el Lote 274 (2026-12-30) el empaque ya no va en Inventario: tiene su propio bloque **Empaque**, entre Inventario y Precios, con la casilla «Mismo empaque para recibo, almacenaje y despacho» y, al final, «Se vende solo por paquete» ([Empaque del producto](#empaque-del-producto-2026-10-09)); con los tres renglones a la vista, *Unidades por empaque* no lleva el «?». Con un
producto que ya tiene movimientos, Unidad, Rastreo y Dueño siguen bloqueados; sin `inventory.manage` la ventana se abre como «Ver datos del producto»
(solo lectura).

En **Medidas y peso**:
- **Unidad de las medidas** (obligatoria): la pantalla **sugiere** la del producto o, si no tiene, la de la región de la compañía (Puerto Rico y
  Estados Unidos usan el sistema inglés: pulgadas y libras; otras regiones, el métrico: centímetros y kilos). Se puede cambiar **por producto**: lo
  chico, en pulgadas o centímetros; lo grande, en pies o metros.
- **Largo, ancho y alto** son de la **unidad base** (lo que se vende), no de la caja ni de la paleta; la pantalla lo dice.
- **Volumen:** con las **tres** medidas se **calcula** solo y no se puede editar (se ve en in³, cm³, ft³ o m³, con «Se guarda como … m³»). Si falta
  cualquiera, se escribe a mano en esa unidad cúbica. Un volumen escrito antes no se pierde por poner o quitar una medida suelta: solo se reemplaza
  cuando están las tres. Para algo muy chico en pulgadas el m³ guardado redondea (la columna lleva 4 decimales): conviene escribir las tres medidas, y el
  volumen exacto se ve en la unidad cúbica.
- **Peso** con su **unidad** (sugerida igual). Cambiar solo la unidad **no convierte** el número escrito: dice en qué unidad está.
- Vaciar una medida (o el peso) la quita.

**API.** `POST/PATCH /api/v1/products` con `length`, `width`, `height`, `dimensionUnit`, `weight`, `weightUnit` (y `volumeM3` si falta alguna
medida; con las tres se ignora y gana el cálculo); el detalle trae `measures` (medidas, unidad, volumen en su unidad cúbica, si es calculado, peso en su
unidad), `categoryPath` («Guantes / Nitrilo»), `categoryParentId` y `categoryParentName`. En el PATCH, `null` = sin cambio y `0` en una medida = quitarla.
`GET /api/v1/products/units-suggestion` (`inventory.view`) devuelve las unidades sugeridas. La **importación de productos** y la salida de productos
aceptan las columnas `length`, `width`, `height`, `dimensionUnit`, `weight` y `weightUnit` con la misma regla (celda vacía = sin cambio). Reglas completas
en [docs/lote230-decisiones.md](../lote230-decisiones.md).

| Caso | Mensaje exacto | HTTP |
|---|---|---|
| Medida negativa | `El largo no puede ser negativo.` (igual con «ancho» y «alto») | 400 |
| Medida con más de 4 decimales o demasiado grande | `El largo debe ser un número de hasta 4 decimales.` | 400 |
| Unidad de medidas inválida | `La unidad de las medidas debe ser IN (pulgadas), CM (centímetros), FT (pies) o M (metros).` | 400 |
| Unidad de peso inválida | `La unidad del peso debe ser LB (libras) o KG (kilos).` | 400 |
| Peso negativo / enorme | `El peso no puede ser negativo.` · `El peso es demasiado grande.` | 400 |
| Volumen calculado enorme | `El volumen calculado con el largo, el ancho y el alto es demasiado grande.` | 400 |

La pantalla avisa lo mismo antes de guardar (mismo texto, debajo del campo).

> **Capturas pendientes (Lotes 229 y 230).** Las capturas del editor de producto de [F6](frontend/f6-almacen-e-inventario.md) son anteriores a este
> editor por bloques (ancho, con «Foto» y «Medidas y peso»); hay que volver a tomarlas con el recorrido de Playwright.

### 2.5 Foto del producto y categoría con subcategoría (Lote 229, 2026-11-09)

**Foto del producto (Lote 229).** El producto guarda su propia foto (también los kits y los kits de una oferta). Es la foto que sale en el pedido
guiado, en las listas de precios y en las ofertas ([47 §5](47-precios-y-ofertas.md#5-fotos-del-producto-del-renglón-y-del-kit)).

- **Dónde:** el primer bloque del editor de producto, **Foto**. Un producto nuevo solo dice «Guarde el producto para ponerle foto.»: se pone después de crearlo.
- **Quién:** ver la foto, `inventory.view` o `sales.view` (el vendedor la ve aunque no tenga `inventory.view`); **poner, cambiar o quitar**, `inventory.manage`.
- **Cómo:** **Poner foto** / **Cambiar foto** / **Quitar foto**. Acepta **JPG, PNG o WEBP**; si el lado mayor pasa de 1200 px se reduce a 1200 px
  (la pantalla lo dice: «JPG, PNG o WEBP; se reduce a 1200 px. Es la foto que sale en el pedido, en las listas de precios y en las ofertas.»). Mientras
  sube se ve una vista previa; al terminar, «Foto guardada.» o «Foto quitada.». Quitarla solo la desliga: el archivo no se borra.
- **Kit sin foto propia:** se muestra la de la **primera pieza (por orden) que tenga foto** y la pantalla lo dice («Sin foto propia: se muestra la de
  la primera pieza del kit que tiene foto.»). Si ninguna pieza tiene foto, el cuadro dice «Sin foto».
- **Cuál se muestra** donde haya varias (renglón de lista u oferta → producto → primera pieza del kit): [47 §5](47-precios-y-ofertas.md#5-fotos-del-producto-del-renglón-y-del-kit).
- **API:** `GET /api/v1/products/{publicId}/image` (`inventory.view` o `sales.view`) → `imagePublicId` (la propia) y `effectiveImagePublicId` (la que se
  muestra); `POST` (multipart `file`) y `DELETE` (`inventory.manage`). El contenido se baja con `GET /files/{imagePublicId}`.

| Caso | Mensaje exacto | HTTP |
|---|---|---|
| Sin archivo | `Adjunte la foto.` | 400 (`file`) |
| No es JPG, PNG o WEBP (se mira el contenido, no la extensión) | `La foto debe ser una imagen JPG, PNG o WEBP.` | 400 (`file`) |
| Más grande que el tope del almacén de archivos (10 MB por omisión) | `El archivo no puede pasar de {n} MB.` | 400 |
| Almacén de archivos sin configurar | `El almacén de archivos no está configurado (Files:MasterKey); avise a soporte.` | 422 |
| Producto que no existe | `Producto no encontrado.` | 404 |

Antes de subir, la pantalla revisa el tipo y avisa con «La foto debe ser una imagen JPG, PNG o WEBP.». La importación de productos no tiene columna de foto.

**Categoría → subcategoría.** La categoría de un producto puede tener una **categoría superior** (hasta 5 niveles; Almacén → Productos e inventario →
pestaña **Categorías**, campo «Categoría superior»). Para los kits se usa **un nivel más**: *categoría → subcategoría* (p. ej. Guantes → Nitrilo). La
categoría dice **qué es** el producto; la **marca** va en Marca y el **modelo** en Modelo. En el editor, la categoría se escoge de una lista que
muestra la ruta completa («Guantes → Nitrilo») y se puede buscar por cualquier nivel. Importa porque **una pieza de un kit solo se sustituye por un
producto de la misma categoría exacta** (la subcategoría, si la tiene): si hoy hay marcas puestas como categoría, hay que recategorizar los
productos (se puede por la importación). Mensajes de las categorías: tabla de «Validaciones» de §2.

## 2b. Importar productos con una plantilla (2026-10-21)

Primera entidad del motor genérico de plantillas (dictado de Luis, 2026-10-19). **Quién puede:** `inventory.manage` (módulo Inventario con lotes y series); ver las plantillas, `inventory.view`.

**Cómo se usa:** Productos → **Importar**. Se elige (o crea con «Nueva plantilla» / «Crear formato estándar») la plantilla, se elige el archivo (CSV o .xlsx, hasta 5.000 filas / 2 MB) y se pulsa **Revisar**: no guarda nada y dice por fila si está bien o por qué se rechaza. **Importar N** guarda las filas válidas; una fila mala no frena a las demás. **Crea y actualiza (2026-11-05, pedido de Luis)**: un SKU nuevo se crea; un SKU que ya existe para ese dueño **se actualiza**. En la revisión la fila dice «Se actualizará» (`UPDATE`) y al confirmar «Actualizada» (`UPDATED`). En una actualización: la **celda vacía = sin cambio**; los **valores por defecto de la plantilla no se aplican** a lo que ya existe (solo a los nuevos); el SKU y el dueño identifican y no se cambian; el seguimiento, la unidad base y el dueño siguen sin poder cambiarse tras el primer movimiento (error en esa fila); un producto dado de baja se actualiza pero **no se reactiva**; el código de barras propio no cuenta como repetido.

**Plantilla (Kind `PRODUCT`):** `GET/POST /api/v1/products/import-templates`, `GET/PATCH …/{publicId}`, `POST …/{publicId}/deactivate|reactivate`, `GET …/fields`. También se administra en Integraciones → Plantillas (pestaña Productos). Campos: `sku` (obligatorio, siempre en columna), `name` (en columna o como valor por defecto), `ownerClientCode`, `baseUom`, `trackingType`, `weightKg`, `volumeM3`, `barcode`, `purchaseCost`, `salePrice`, `minQty`, `minPickQty`, `maxPickQty`, `brand`, `model`, `packUom`, `packQty` (empaque de **recibo**), `storagePackUom`, `storagePackQty`, `dispatchPackUom`, `dispatchPackQty` (Lote 274: empaques de almacenaje y de despacho; una plantilla **sin ninguno de estos cuatro** pone el empaque de la fila en los tres, como siempre; con al menos uno, cada empaque va por su cuenta: celda vacía = por unidad al crear y sin cambio al actualizar), `rotationMethod`, `category` (nombre de una categoría activa ya creada, o su ruta «Raíz / Hija»; no crea categorías; si el nombre se repite hay que usar la ruta). `sku` y `barcode` no admiten valor por defecto.

**Importar:** `POST /api/v1/products/import` (multipart: `templatePublicId`, `file`, `commit` false = revisar / true = crear). Cada fila trae `key` (el SKU), `label` (el nombre), `status` OK, UPDATE (actualiza), CREATED, UPDATED o ERROR y sus errores por campo (`errors`). El resultado trae además `created` y `updated`.

**Motor genérico:** productos y proveedores usan el mismo motor (`ImportEntities` + `EntityImportService`; ver §8b para proveedores). Una entidad nueva solo declara sus campos y reglas de grupo y cómo revisar y crear una fila.

| Mensaje | HTTP / dónde | Qué hacer |
|---|---|---|
| «Indique al menos una columna.» | 400, plantilla | La plantilla no tiene columnas. |
| «La plantilla debe incluir la columna sku.» | 400, plantilla | Agregue la columna sku. |
| «La plantilla debe incluir la columna name o un valor por defecto para name.» | 400, plantilla | Agregue la columna name o un nombre por defecto. |
| «Campo desconocido: X.» · «La posición N está repetida.» · «El campo X está repetido.» | 400, plantilla | Corrija la plantilla. |
| «El campo X no admite valor por defecto.» | 400, plantilla | sku y barcode traen su valor en cada fila. |
| «Elija el archivo a importar.» | 400 | No se envió archivo. |
| «El archivo no trae filas.» | 400 | Solo trae el encabezado. |
| «Ya existe un producto con ese SKU para ese dueño.» | fila | Ya no sale al importar (el SKU existente se actualiza); sigue saliendo al crear un producto a mano. |
| «El SKU está repetido en el archivo.» | fila | El mismo SKU y dueño dos veces en el archivo. |
| «Ya existe un producto activo con ese código de barras.» | fila | Código de barras de OTRO producto activo, o repetido en el archivo. |
| «No existe una categoría activa con ese nombre o ruta.» | fila, `category` | Escriba el nombre o la ruta «Raíz / Hija» de una categoría que exista y esté activa. |
| «Hay varias categorías con ese nombre: use la ruta completa (Raíz / Hija).» | fila, `category` | El nombre lo comparten varias categorías. |
| «Ese SKU es un kit de oferta: no se cambia por la importación de productos, sino en Contabilidad → Precios y ofertas.» | fila, `sku` | El SKU es de un kit de oferta (Lote 231): se cambia en la oferta, no por la importación. |
| «Debe ser un número.» | fila | Costo, precio, peso, volumen, mínimos o cantidad por empaque no numéricos. |
| «Cliente dueño no encontrado por ese código.» | fila | `ownerClientCode` no es el código de un cliente activo. |
| «Unidad de medida desconocida: 'X'.» · «Tipo de seguimiento desconocido: 'X'.» · «Unidad de empaque desconocida: 'X'.» | fila | Use un código del catálogo. |
| (las reglas del alta manual: SKU, nombre, código de barras, marca, modelo, costos, medidas…) | fila | Son las mismas del alta manual del producto. |

## 3. Inventario: saldos, Kárdex, ajustes, transferencias, conciliación y descuadres, genealogía y rastro de serie

Qué hace: expone el saldo por almacén/posición/lote, el Kárdex de solo lectura del ledger (con resumen, filtros y detalle de cada
movimiento), el ajuste manual con motivo de lista, la transferencia entre posiciones o almacenes, la genealogía de un lote, el rastro
de una serie y la **conciliación** Kárdex ↔ saldo, que ahora corre sola en segundo plano y guarda los **descuadres** que encuentra
(Lote 14). `InventoryLedger` es la única vía de escritura: **nadie** hace `UPDATE` sobre `InventoryTransaction` (una reversa siempre es
un movimiento nuevo) ni escribe `StockBalance` fuera de él.

La cantidad del ledger se guarda **con signo** (maestro L331: "cada despacho escribe movimiento negativo; cada
recepción, positivo"): `RECEIPT` entra (+), `ISSUE`/`CROSSDOCK` salen (−), `ADJUSTMENT` entra o sale según lo
capturado, `TRANSFER` es una sola fila con origen y destino. El disponible siempre es "en mano − reservado"
calculado en código (nunca la columna computada `QtyAvailable`).

Quién puede (módulo **WMS_LOTSERIAL**):

| Acción | Permiso |
|---|---|
| Saldos, Kárdex, resumen, detalle de un movimiento, dueños, búsqueda de posiciones, genealogía, rastro de serie y **ver** descuadres | `inventory.view` |
| Ajustar, transferir, "Ejecutar conciliación", estado de la revisión automática y **resolver** un descuadre (corregir o descartar) | `inventory.adjust` |
| "Crear conteo de esa posición" tras corregir un descuadre (es un conteo nuevo, sección 6) | `warehouse.count.capture` |
| Ver la sección "Necesita tu atención" del Pulso (los descuadres pendientes) | `pulse.attention` y `inventory.view` (capítulo 07, sección 4) |

**Día local.** Desde el Lote 14, los filtros de fecha `from` y `to` (día `AAAA-MM-DD`, `to` inclusivo) son **días de la compañía en hora de
Puerto Rico** (America/Puerto_Rico, UTC−4), no días UTC. Aplica al Kárdex, a su resumen, a los descuadres y a la lista de conteos.

### 3.1 Kárdex: filtros, resumen y detalle del movimiento

**Tipo «Acomodo» (2026-10-07).** Un movimiento que viene de una **tarea de acomodo** (PUTAWAY) se ve en el Kárdex como **«Acomodo»** (`typeCode = PUTAWAY`), no como «Transferencia»: así no se confunde con un traslado entre almacenes. Solo cambia lo que se ve: en el ledger el movimiento sigue siendo una TRANSFER con referencia a la tarea (`refEntity = WAREHOUSE_TASK`, «Tarea #n»), así que los saldos, la conciliación y la trazabilidad no cambian. El filtro **Tipo** ofrece «Acomodo»; **«Transferencia»** trae solo las transferencias que no son acomodos (las de Transferencias y ajustes, conteo, rentas…). Las transferencias de una tarea de reabasto siguen como Transferencia.

Cómo se usa:
- `GET /api/v1/inventory/balances?warehousePublicIds=&binIds=&productPublicIds=&categoryIds=&lotNumber=&
  includeZero=&onlyAvailable=&search=&skip=&take=` (`take` ≤ 200). La respuesta trae, además de las filas, `totalOnHand` y
  `totalAvailable` (las cifras "En mano" y "Disponible" del resumen de Saldos).
- `GET /api/v1/inventory/transactions?from=&to=&types=&warehousePublicIds=&binIds=&productPublicIds=&
  categoryIds=&lotNumber=&serialNumber=&refEntity=&refId=&search=&brands=&name=&ownerClientPublicIds=&includeOwn=&reasons=&
  direction=&fromWarehousePublicIds=&toWarehousePublicIds=&manualOnly=&skip=&take=` (más recientes primero).
- `GET /api/v1/inventory/transactions/summary?…` — **los mismos filtros** que la lista (sin `skip` ni `take`).
- `GET /api/v1/inventory/transactions/{id}` — detalle de un movimiento.
- `GET /api/v1/inventory/owners` — dueños para el filtro.
- `GET /api/v1/warehouses/bins/search?search=&warehousePublicIds=&includeInactive=&take=` — posiciones de todos los almacenes (o de los
  indicados) para el filtro Posición: `search` busca en el código de la posición o de su zona; `take` ≤ 50 (20 por defecto).

Filtros de la lista (todos se combinan con "y"; los de varios valores, con "o"):

| Filtro | Qué hace |
|---|---|
| `from`, `to` | Días locales de Puerto Rico, `to` inclusivo |
| `types` | Tipo de movimiento (`RECEIPT`, `ISSUE`, `TRANSFER`, `ADJUSTMENT`, `CROSSDOCK`) |
| `warehousePublicIds`, `binIds` | Movimientos que tocan esos almacenes o posiciones (de cualquiera de los dos lados) |
| `productPublicIds`, `categoryIds` | Producto o categoría (con sus subcategorías) |
| `lotNumber`, `serialNumber` | Lote o serie |
| `refEntity` + `refId` | Movimientos de un documento de origen (por ejemplo `CYCLE_COUNT` y el id del conteo) |
| `brands`, `name` | Marca del producto y texto del nombre (Lote 12) |
| `ownerClientPublicIds`, `includeOwn` | Dueño del producto: uno o varios clientes; `includeOwn=true` agrega los productos propios ("Propio") |
| `reasons` | Motivo del ajuste (uno o varios) |
| `direction` | `IN` (entradas) u `OUT` (salidas), con la misma perspectiva que `signedQuantity` |
| `fromWarehousePublicIds`, `toWarehousePublicIds` | Almacén de origen y de destino: cada uno se compara contra su lado del movimiento |
| `manualOnly` | Solo movimientos sin documento de referencia (hechos a mano) |
| `search` | Texto libre |

La fila del Kárdex trae `quantity` (la del ledger, con signo), `signedQuantity` (la misma cantidad desde la perspectiva del filtro),
`ownerName` (el cliente dueño o "Propio") y `categoryName`, además de posición de → a, lote, serie, motivo, nota, usuario y origen.

**Resumen.** Cuenta, con los mismos filtros, los **movimientos**, las **entradas** y **salidas** (cuántos movimientos y cuántas unidades)
y los **internos**. Sin filtro de ubicación, una transferencia es interna (no entra ni sale); con filtro de almacén o posición, es
entrada si llega desde fuera del filtro, salida si sale, e interna si los dos lados están dentro. Sin filtro de ubicación, `IN` es
cantidad mayor que cero que no sea transferencia, y `OUT`, cantidad menor que cero.

```
GET /api/v1/inventory/transactions/summary?from=2026-09-30&to=2026-09-30&productPublicIds=…
→ { "movements": 3, "inCount": 1, "inQty": 10, "outCount": 1, "outQty": 2, "internalCount": 1 }
```

**Detalle de un movimiento.** Devuelve la fila completa con dueño, categoría y vencimiento del lote; el **documento de origen** con su
número, estatus, fecha y parte (cliente o proveedor) y, para abrirlo, su `publicId` (recibo, recolección, orden de compra, orden de
transporte y producto) o su id (conteo); y los **movimientos relacionados**: los del mismo documento o, si el movimiento no tiene
documento, los del mismo asiento (mismo instante, usuario y producto). Tope de 200 (`relatedTruncated`). Documentos que resuelve:
recibo (`RECEIPT`), recolección (`PICK_BATCH`), conteo (`CYCLE_COUNT`), orden de compra (`PURCHASE_ORDER`), orden de transporte
(`TRANSPORT_ORDER`), tarea de almacén (`WAREHOUSE_TASK`, con su documento padre), producto (`PRODUCT`, el reabasto) y cruce de plataforma.

```
GET /api/v1/inventory/transactions/1658
→ { "transaction": { "id": 1658, "typeCode": "TRANSFER", "quantity": 3, … },
    "ownerName": "Propio", "categoryName": null, "lotExpiryDate": null,
    "document": null, "related": [ { "id": 1658, … } ], "relatedTruncated": false }
```

### 3.1b Fecha efectiva en el Kárdex (Lote 269)

- La columna **Fecha** (y **Hora**) del Kárdex es la fecha **efectiva** del movimiento: un recibo registrado con fecha anterior sale en ese día, a las 11:59 p. m. de la compañía. El filtro de fechas y el orden también usan la fecha efectiva.
- La columna **Registrado** trae el momento real de la captura solo cuando cae en otro día; el detalle del movimiento lo muestra como **Registrado el**.
- Detalle en el capítulo [76](76-fecha-del-documento.md).

### 3.2 Ajustes y transferencias

Cómo se usa:
- `POST /api/v1/inventory/adjustments` — `{ "productPublicId": "...", "warehousePublicId": "...", "binId": 5,
  "quantity": -2, "reason": "DAMAGE", "notes": "Caja aplastada en la plataforma" }` (positivo entra, negativo sale).
  **La nota es obligatoria** (ajuste del 2026-09-30): el API exige `notes` no vacía (después de quitar espacios), de hasta
  300 caracteres, para todo motivo que captura una persona (`DAMAGE`, `LOSS`, `FOUND`, `EXPIRED`, `PO_SHORTAGE`, `OTHER` y
  cualquier motivo que agregue la compañía). Aplica a las pantallas, a la app móvil y a las integraciones. **No la exigen**
  los ajustes que escribe el sistema, porque no pasan por este endpoint: la diferencia de un recibo (`RECEIPT_VARIANCE`), la
  de un conteo (`COUNT_VARIANCE`), la reversa al eliminar una recolección (`PICK_BATCH_REVERSAL`) y el saldo inicial de la
  migración (`OPENING_BALANCE`) y la conversión a serie (`TRACKING_CONVERSION`, Lote 26, sección 2.1). Tampoco la exigen la transferencia ni el "ajuste manual" con que se resuelve un faltante de
  compra (sección 8): ahí la nota sigue siendo opcional, porque el movimiento queda ligado a la orden y a su línea.
- `POST /api/v1/inventory/transfers` — `{ "productPublicId": "...", "fromBinId": 5, "toBinId": 8, "quantity": 3 }`
  (entre almacenes: agrega `fromWarehousePublicId`/`toWarehousePublicId`; con lote o serie: `lotId` y `serialNumbers`).

**Cómo captura la pantalla (Lote 14, D11).** El API no cambió: sigue recibiendo la cantidad con signo. La pantalla pide **Tipo de ajuste:
Subir o Bajar** (obligatorio) y una **cantidad positiva**, y pone el signo. Los **motivos dependen de la dirección** (regla **solo de la
pantalla**; el API acepta cualquier motivo que no sea de sistema con cualquiera de los dos signos):

| Motivo | Al subir | Al bajar |
|---|---|---|
| Encontrado (`FOUND`) | Sí | No |
| Daño (`DAMAGE`), Pérdida (`LOSS`), Vencido (`EXPIRED`) | No | Sí |
| Los demás motivos de lista que no son de sistema (por ejemplo `PO_SHORTAGE`, `OTHER`) | Sí | Sí |
| `RECEIPT_VARIANCE`, `COUNT_VARIANCE`, `PICK_BATCH_REVERSAL`, `OPENING_BALANCE`, `TRACKING_CONVERSION` (Lote 26), `KIT_ASSEMBLY` y `KIT_DISASSEMBLY` (Lote 232: «Armado de kit» y «Desarmado de kit», §8b) | Nunca (los asigna el sistema) | Nunca |

Al cambiar de dirección, un motivo que ya no vale se quita. El motivo se elige con un buscador. La pantalla muestra **"Disponible en la
posición: N"** y, al bajar, **no deja bajar más de lo disponible**. Un producto **por lote** pide el número de lote al subir y elige un
lote de los que hay en la posición al bajar; uno **por serie** pide las series al subir y elige las series que salen al bajar. El mismo
modal se usa en Transferencias y ajustes, en el Kárdex y en la ficha del producto ("Añadir ajuste").

La **transferencia** se captura en este orden: almacén y posición de **origen** → **ítem** (producto y lote, de lo que hay en esa
posición) → **series** (si el producto las lleva; la cantidad es el número de series) → almacén y posición de **destino** (por defecto,
el almacén de origen) → cantidad (con tope en lo disponible) → nota (opcional). Antes la pantalla no permitía transferir productos con
lote o con serie; ahora sí.

Una transferencia es una sola fila `TRANSFER` con origen y destino; un ajuste es una fila `ADJUSTMENT`. Los dos aparecen en el Kárdex
al instante y disparan la revisión automática de su producto (3.3).

### 3.3 Conciliación automática y descuadres

**Qué es un descuadre.** El Kárdex (la lista de movimientos) y el saldo (`StockBalance`) se escriben juntos en cada movimiento, así que
deben coincidir. Un **descuadre** es que, para una clave (producto, almacén, posición, lote), el saldo no es igual a lo que suman los
movimientos; o, en el **total del producto**, que la suma de sus saldos no es igual a la de sus movimientos sin contar transferencias.
**No es una diferencia física en el estante** (eso lo resuelve un conteo cíclico). En la operación normal casi nunca ocurre; aparece
tras un arreglo hecho directamente en la base de datos, una restauración, la migración o un error del sistema. **Un ajuste o un conteo
no lo arreglan**, porque mueven el Kárdex y el saldo en la misma cantidad: el descuadre se corrige llevando el saldo a lo que da el
Kárdex (el Kárdex manda) o se descarta con una nota.

**Cuándo se revisa.**
- **Sola, en segundo plano** (origen `EVENT`, "Automática (movimiento)"): unos 1,5 segundos después de cada movimiento del Kárdex, el
  sistema revisa el producto tocado (varios movimientos seguidos se agrupan; un producto revisado hace menos de 10 segundos espera).
  Nadie espera por ella. Si el servidor se reinicia, una revisión que estaba pendiente **se pierde**; la cubren el siguiente movimiento
  de ese producto y el botón "Ejecutar conciliación".
- **A pedido** (origen `MANUAL`): `POST /api/v1/inventory/reconciliation/run`, con `{ "productPublicIds": ["…"] }` (hasta 200 productos)
  o sin cuerpo para revisar **todos** los de la compañía. Devuelve `{ checkedAtUtc, productsChecked, balancesChecked, opened,
  stillOpen, selfCorrected, mismatches }`: cuántos abrió, cuántos siguen pendientes y cuántos se cerraron solos.
- **Al migrar** (origen `MIGRATION`): `import-legacy` concilia al final. Las órdenes de consola (`db-init`, `import-legacy`) no arrancan la
  revisión en segundo plano.
- El origen `SCHEDULED` ("Programada") ya existe en la lista, pero no hay barrido programado todavía.
- `GET /api/v1/inventory/reconciliation/status` (`inventory.adjust`) dice si la revisión automática está encendida, si está consumiendo,
  cuántos productos esperan (`pending`; 0 = al día), cuántos se han revisado (`processed`), cuántos avisos se descartaron por cola llena
  (`dropped`), cuántas revisiones fallaron (`failed`), la hora de la última (`lastProcessedAtUtc`) y el último error (`lastError`). Los
  contadores son por compañía y viven en memoria desde que arrancó el servidor. La configuración está en `Inventory:Reconciliation`
  (`Enabled`, `DebounceMs` 1500, `MaxBatchProducts` 500, `Capacity` 10000, `MinRecheckSeconds` 10).
- `GET /api/v1/inventory/reconciliation?productPublicId=` (`inventory.adjust`) conserva su forma: compara y muestra las diferencias,
  **sin guardarlas**; `mismatches: []` significa que el invariante se cumple.

**Reglas de la revisión.** Solo se guarda un descuadre que se confirma **bajo bloqueo** del producto (así un movimiento en vuelo no da
falsos positivos). Hay **a lo sumo un descuadre abierto por clave** (un índice único lo garantiza). Una revisión posterior actualiza las
cifras y suma una revisión (`checkCount`); si el saldo ya cuadra, cierra el descuadre como "Se corrigió solo". Un descuadre
**descartado** no se reabre mientras las cifras sean las mismas; con cifras distintas se abre uno nuevo. Uno **resuelto** o "Se corrigió
solo" que vuelve a ocurrir abre un descuadre nuevo. Si el descuadre es del total del producto, no se abre cuando el mismo producto ya
tiene descuadres por posición (el total sería ruido).

Cómo se ven y se resuelven:
- `GET /api/v1/inventory/discrepancies?status=&warehousePublicIds=&productPublicIds=&categoryIds=&binIds=&kinds=&from=&to=&skip=&take=` —
  paginado (`take` ≤ 200, 50 por defecto; los abiertos primero). `status` acepta `OPEN`, `RESOLVED`, `DISMISSED` y `SELF_CORRECTED`;
  `kinds`, `BALANCE` (saldo por posición) y `PRODUCT_TOTAL` (total del producto); `from` y `to`, días locales de detección. La respuesta
  trae `total` y `openCount` (pendientes con los mismos filtros salvo el estatus). Cada fila: producto, almacén, posición, lote, `ledgerQty`
  (lo que da el Kárdex), `balanceQty` (el saldo), `difference` (**saldo − Kárdex**; positiva = el saldo dice más de lo que dan los
  movimientos), estatus, origen, cuándo se detectó, cuántas veces se revisó, y si está cerrado, quién, cuándo, la nota y "corregido de → a".
- `GET /api/v1/inventory/discrepancies/{publicId}` — la ficha: el descuadre, lo reservado hoy, los últimos 20 movimientos de esa clave y el
  historial de estatus.
- `POST /api/v1/inventory/discrepancies/{publicId}/resolve` — `{ "action": "REBUILD_BALANCE", "notes": "Corregido tras la restauración",
  "rowVersion": "<el de la ficha>" }` o `{ "action": "DISMISS", "notes": "Conteo físico correcto; el saldo se ajustará en el cierre",
  "rowVersion": "…" }`. `notes` es obligatoria para descartar (hasta 500 caracteres); `rowVersion` es opcional pero protege contra un cambio
  simultáneo.

### Validaciones

| Campo / caso | Mensaje exacto | HTTP |
|---|---|---|
| Cantidad ≤ 0 | `La cantidad debe ser mayor que cero.` | 400 |
| Cantidad con más de 3 decimales | `La cantidad admite como máximo 3 decimales.` | 400 |
| Cantidad fuera de rango | `La cantidad excede el máximo permitido.` | 400 |
| Ajuste sin cantidad / cantidad = 0 | `Indique la cantidad del ajuste.` / `La cantidad del ajuste no puede ser cero.` | 400 |
| Ajuste sin motivo | `Indique el motivo del ajuste.` | 400 |
| Motivo reservado al sistema (`RECEIPT_VARIANCE`, `COUNT_VARIANCE`, `PICK_BATCH_REVERSAL`, `OPENING_BALANCE`, `TRACKING_CONVERSION`) | `El motivo {código} lo asigna el sistema.` | 400 |
| Ajuste sin nota, o con solo espacios (ajuste del 2026-09-30; el error va en `errors.notes`) | `Escriba una nota que explique el ajuste.` | 400 |
| Nota del ajuste o de la transferencia de más de 300 caracteres (`errors.notes`) | `Las notas admiten como máximo 300 caracteres.` | 400 |
| Motivo desconocido (también en el filtro `reasons` del Kárdex) | `Motivo de ajuste desconocido: 'X'.` | 400 |
| Producto controlado por lote sin lote | `El producto se controla por lote: indique el lote.` (o, en el ajuste, `El producto {sku} se controla por lote; indique el lote.`) | 400 |
| Producto sin lote/serie con lote indicado | `El producto no se controla por lote ni por serie: no indique lote.` | 400 |
| Producto con serie: cantidad no entera | `En productos con serie la cantidad debe ser entera.` | 400 |
| Series capturadas ≠ cantidad | `La cantidad debe ser igual al número de series capturadas.` | 400 |
| Producto sin serie con series indicadas | `El producto no se controla por serie: no indique números de serie.` | 400 |
| Transferencia al mismo origen y destino | `El origen y el destino no pueden ser la misma posición.` (o `La posición de origen y la de destino son la misma.`) | 400 |
| Transferencia sin origen/destino | `Indique la posición de origen.` / `Indique la posición de destino.` | 400 |
| Producto inactivo en una entrada | `El producto {sku} está inactivo; no admite entradas de inventario.` | 422 |
| Posición inactiva en un movimiento | `La posición {bin} está inactiva; no admite movimientos de inventario.` | 422 |
| Almacén inactivo en un movimiento | `El almacén {code} está inactivo; no admite movimientos de inventario.` | 422 |
| Salida por encima del disponible | `Inventario insuficiente de {sku} en {bin}: disponible {x}, solicitado {y}.` | 409 (`insufficient_stock`) |
| Liberar más reserva de la que hay | `La reserva a liberar excede lo reservado.` | 409 |
| Lote existente con otras fechas | `El lote {n} ya existe con otras fechas; corrija las fechas o use otro número de lote.` | 409 |
| Serie no disponible en la posición | `La serie {s} no está disponible en {bin}.` | 409 |
| Serie ya en inventario | `La serie {s} ya está en inventario.` | 409 |
| Serie dada de baja | `La serie {s} fue dada de baja; no vuelve al inventario.` | 409 |
| `desde` posterior a `hasta` (Kárdex y descuadres) | `La fecha 'desde' no puede ser posterior a la fecha 'hasta'.` | 400 |
| Tipo de movimiento desconocido en `types` | `Tipo de movimiento desconocido: 'X'.` | 400 |
| `direction` distinto de `IN` y `OUT` (Kárdex y resumen; `errors.direction`) | `La dirección debe ser IN (entradas) u OUT (salidas).` | 400 |
| Dueño (`ownerClientPublicIds`) que no existe o es de otra compañía | `Cliente no encontrado.` | 404 |
| Detalle de un movimiento que no existe o es de otra compañía | `Movimiento no encontrado.` | 404 |
| Lote/producto de otro tenant o de otro dueño (con `InventoryScope`) | `Lote no encontrado.` / `Producto no encontrado.` | 404 |
| "Ejecutar conciliación" con más de 200 productos (`errors.productPublicIds`) | `La conciliación manual admite como máximo 200 productos a la vez.` | 400 |
| "Ejecutar conciliación" con un producto que no existe | `Producto no encontrado.` | 404 |
| Filtro `kinds` de descuadres desconocido (`errors.kinds`) | `Tipo de descuadre desconocido: 'X'.` | 400 |
| Descuadre que no existe o es de otra compañía | `Descuadre no encontrado.` | 404 |
| Resolver sin acción o con otra distinta de las dos (`errors.action`) | `Indique la acción: REBUILD_BALANCE (corregir el saldo) o DISMISS (descartar).` | 400 |
| Descartar sin nota (`errors.notes`) | `Escriba una nota que explique por qué se descarta el descuadre.` | 400 |
| Nota de resolución de más de 500 caracteres (`errors.notes`) | `La nota admite como máximo 500 caracteres.` | 400 |
| `rowVersion` que no es base64 | `rowVersion inválido: se espera el valor base64 devuelto por la ficha.` | 400 |
| `rowVersion` que ya no es el vigente | `El registro fue modificado por otro usuario; recargue e intente de nuevo.` | 409 |
| Resolver un descuadre ya cerrado (Resuelto, Descartado o Se corrigió solo) | `El descuadre ya está cerrado; solo se consulta.` | 422 |
| Corregir el saldo de un descuadre del total del producto | `Este descuadre es del total del producto; no se corrige por posición. Corrija los descuadres por posición o descártelo con una nota.` | 422 |
| Corregir cuando el Kárdex da menos que lo reservado | `El Kárdex da {ledger} para {sku} en {bin}, menos que lo reservado ({reserved}); libere la reserva antes de corregir el saldo.` | 409 |
| Corregir cuando el Kárdex da un saldo negativo | `El Kárdex da un saldo negativo ({ledger}) para {sku} en {bin}; revise los movimientos antes de corregir el saldo.` | 409 |
| Dos revisiones abrieron el mismo descuadre a la vez | `La conciliación chocó con otra revisión simultánea; intente de nuevo.` | 409 |

Cuando un `400` trae un solo error, el mismo mensaje también viaja en `detail`, además de en `errors`.

Mensajes que solo se ven en la pantalla del ajuste y de la transferencia (no hay HTTP): `Elija si el ajuste sube o baja el
inventario.`, `La cantidad debe ser mayor que cero.`, `No puede bajar más de lo disponible en la posición ({qty}).`, `No puede transferir
más de lo disponible en la posición ({qty}).`, `Seleccione el lote.`, `Elija el ítem a transferir.` y `Elija al menos una serie.`; y, al
corregir un descuadre que ya cuadraba, el aviso `El saldo ya cuadraba; el descuadre se cerró solo.`

### Estatus y transiciones del descuadre

`InventoryDiscrepancyStatus`: **Pendiente** (`OPEN`, inicial) → **Resuelto** (`RESOLVED`), **Descartado** (`DISMISSED`) o **Se corrigió
solo** (`SELF_CORRECTED`); los tres últimos son terminales. Todas las transiciones pasan por `StatusService.TransitionAsync` y quedan en el
historial (`/api/v1/status/history/INVENTORY_DISCREPANCY/{id}`); el alta y los cambios de estatus también quedan en la auditoría.

| De → a | Quién | Qué valida | Efectos |
|---|---|---|---|
| (nuevo) → Pendiente | El sistema (revisión automática, migración) o quien ejecuta la conciliación (`inventory.adjust`) | La revisión lo **confirma bajo bloqueo**; no hay otro abierto de la misma clave; no hay uno descartado con las mismas cifras | Se guarda con las cifras del Kárdex y del saldo, el origen y el movimiento que lo destapó; el historial dice "Kárdex {l}, saldo {b}."; aparece en "Necesita tu atención" |
| Pendiente → Resuelto | `inventory.adjust`, acción `REBUILD_BALANCE` | Es un descuadre por posición; `rowVersion` vigente; el Kárdex no da negativo ni menos que lo reservado | El saldo toma lo que da el Kárdex, **sin escribir un movimiento**; se guardan "corregido de → a", quién, cuándo y la nota; sale de "Necesita tu atención"; la pantalla ofrece "Crear conteo de esa posición" |
| Pendiente → Descartado | `inventory.adjust`, acción `DISMISS` | Nota obligatoria de hasta 500 caracteres; `rowVersion` vigente | No mueve inventario; no se reabre mientras las cifras sean las mismas |
| Pendiente → Se corrigió solo | El sistema (una revisión encuentra el saldo cuadrado) o `inventory.adjust` al pedir "corregir" cuando ya cuadraba (responde 200) | — | Se cierra sin tocar el saldo. El historial dice "La revisión encontró el saldo cuadrado con el Kárdex." o, al corregir, la nota escrita o "El saldo ya cuadraba con el Kárdex al corregir." |

Qué queda bloqueado en cada estatus:

| Estatus | Se puede | No se puede |
|---|---|---|
| Pendiente | Corregir el saldo (solo por posición), descartar, dejar que otra revisión actualice las cifras o lo cierre solo | Corregir el total del producto (422); resolver con Kárdex negativo o menor que lo reservado (409) |
| Resuelto, Descartado, Se corrigió solo | Consultar la ficha y el historial | Resolver otra vez (422 "El descuadre ya está cerrado; solo se consulta."). Si el problema reaparece, se abre un descuadre nuevo (salvo el descartado con las mismas cifras) |

### Notas de lectura

- El Kárdex expone `quantity` (la del ledger, con signo) y `signedQuantity` (la misma perspectiva aplicada a un
  filtro de almacenes/posiciones: lo que sale del filtro es negativo, lo que entra es positivo, y lo interno o sin
  filtro de una `TRANSFER` vale 0).
- La genealogía de un lote arma sus destinos (orden, cliente, consignatario) leyendo el `Ref` de cada movimiento;
  la conciliación reconstruye `StockBalance` sumando el lado "To" y restando el lado "From" de cada fila del
  ledger (por clave) y, por producto, comparando la suma de `Quantity` sin `TRANSFER` contra `QtyOnHand`.
- **"Ajustes de inventario" salió del menú.** La pantalla antigua `/warehouse/inventory-adjustments` no mostraba ajustes: mostraba las
  órdenes de compra recibidas de forma incompleta. Desde el Lote 14 esa dirección lleva a Compras, y los faltantes se resuelven en la
  pestaña **Faltantes** de la ficha de cada orden de compra (sección 8). Los ajustes de inventario están ahora en **Transferencias y
  ajustes** y en el Kárdex.

---

## 4. Recepción: avisos de llegada (ASN) y recibos

Qué hace: recibe mercancía contra un aviso de llegada de un cliente 3PL, contra una orden de compra propia, en
modo ciego o como devolución. La cantidad recibida arranca igual a la esperada (se puede corregir antes de
confirmar). Al confirmar, se asienta el ledger (`RECEIPT` por lo esperado + `ADJUSTMENT RECEIPT_VARIANCE` por la
diferencia), la orden de compra avanza a `PARTIAL`/`RECEIVED`, el cruce de plataforma asignado se reparte y se crean
las tareas `PUTAWAY` del remanente con una posición sugerida.

### Asignar el aviso de llegada y el aviso de salida (Lote 171, 2026-10-21)

Igual que las tareas, el **aviso de llegada** (a quien lo va a **recibir**) y el **aviso de salida** (a quien lo va a **surtir**) se pueden asignar a una persona de la compañía. Es la base de «Mis tareas» en la app de almacén (lote siguiente). Solo se asigna un documento **abierto**: aviso de llegada *esperado*; aviso de salida *solicitado* o *parcial*.

- **Asignar / reasignar / quitar** (supervisión, `warehouse.manage`): web → Recibo → Avisos de llegada, botón **Asignar** de la fila; Avisos de salida, botón **Asignar** de la ficha. Elegir «Sin asignar» lo quita. La persona debe ser miembro activo de la compañía. API: `POST /api/v1/asns/{id}/assign` y `POST /api/v1/exit-notices/{publicId}/assign` con `{ "userId": 5 }` (`null` = quitar).
- **Tomar** (`warehouse.receive` para el aviso de llegada, `warehouse.pick` para el de salida): botón **Tomar** cuando nadie lo tiene asignado; queda asignado a quien lo toma. API: `POST …/take`. Uno asignado a otra persona **no se toma**: lo reasigna un supervisor.
- **Ver:** columna **Asignado a** en las dos listas, el dato en la ficha del aviso de salida, y el filtro **«Solo los asignados a mí»** (`assignedToMe=true`; también `assignedUserId=`).
- Nada se bloquea: un documento asignado a otra persona **se puede seguir recibiendo o despachando** por quien tenga el permiso (la asignación ordena el trabajo, no lo cierra).

| Caso | Mensaje exacto | HTTP |
|---|---|---|
| Persona que no es miembro activo | `El usuario no es miembro activo de la compañía.` (campo `userId`) | 400 |
| Aviso de llegada que ya no está esperado | `Solo se puede asignar un aviso de llegada que siga esperado.` | 422 |
| Aviso de salida cerrado o cancelado | `Solo se puede asignar un aviso de salida abierto (solicitado o parcial).` | 422 |
| Tomar uno asignado a otra persona | `Ese documento ya está asignado a otra persona; pídale a un supervisor que lo reasigne.` | 409 |
| Aviso inexistente (o de otro cliente) | `Aviso de llegada no encontrado.` / `Aviso de salida no encontrado.` | 404 |

### Número del aviso de llegada: LLE-##### (Lote 170, 2026-10-21)

Todo aviso de llegada tiene un **número propio por compañía**, `LLE-00001`, `LLE-00002`… (contador `ASN`, igual que `SAL-#####` del aviso de salida). Lo asigna el sistema al crearlo —lo cree el personal, el portal del cliente o la recepción contra una orden de compra— y **no se teclea ni se cambia**. Es único por compañía.

- **Dónde se ve:** pestaña Avisos de llegada (columna Aviso: `LLE-00012 · referencia`), el selector de aviso al abrir un recibo y la cita de muelle (web); «Mis avisos de llegada» del portal del cliente; el listado y el escáner de **Recibir** de la app de almacén (se puede escribir o escanear `LLE-00012`, además de la referencia); y los avisos de notificación (`{number}` ahora es `LLE-00012`, ya no `#12`).
- **Cómo se busca:** el filtro **«Referencia o número»** de la pestaña y el buscador de la app encuentran por un pedazo del número o de la referencia.
- **Avisos que ya existían:** al aplicar la actualización de la base (`db-update`) se numeran **en orden de creación, dentro de cada compañía** (`LLE-00001` al más viejo); el contador queda listo para seguir. La app de almacén vuelve a bajar los avisos una vez para traer el número.
- **API:** `AsnDto.number`; en el portal `PortalArrivalDto.number`; en la sincronización del aparato `SyncAsnDto.number`.

Lote 13 (Lote 3 del plan de cambios): el recibo tiene un ciclo de seis estatus que muestra en qué va (Esperado,
Recibiendo, Discrepancia, Completado, Completado con diferencia y Acomodado; ver "Estatus y transiciones"). Un recibo
ciego o de devolución se puede crear **solo con el encabezado** (sin líneas) y llenarse después; en esos recibos se puede
capturar también la **cantidad esperada** de cada línea para ver la diferencia. El encabezado lleva además **Transporte**
(`carrier`), **Referencia** (`reference`) y la **posición de recepción por defecto**, y se edita mientras el recibo está
abierto (`PATCH`). En ciegos y devoluciones la diferencia es informativa: al Kárdex entra **lo recibido** (un solo
`RECEIPT`, sin ajuste) y el recibo queda "Completado con diferencia". La pantalla (Recibo en maestro-detalle, con las pestañas
Recibos, Avisos de llegada y Acomodo pendiente) está descrita en el manual de pantallas:
[F6 — Recepción](frontend/f6-almacen-e-inventario.md#recepción-recibos-y-avisos-de-llegada).

Quién puede: `inventory.view` (listar y consultar); `warehouse.receive` (alta de ASN y de recibo, captura de
líneas, confirmar, cancelar/eliminar). Recibir contra una orden de compra exige **además** `purchasing.receive` y
el módulo **PURCHASING** encendido. Módulo **WMS_LOTSERIAL**.

Cómo se usa:
- `GET/POST /api/v1/asns`, `POST /api/v1/asns/{id}/cancel`.
- `GET /api/v1/receipts?warehousePublicId=&status=&types=&from=&to=&productPublicIds=&hasVariance=&search=&variance=&phase=`.
- `GET /api/v1/receipts/summary-by-warehouse` (2026-10-11, `inventory.view`): **recibos abiertos y por acomodar de TODOS los almacenes en una sola llamada** (también los inactivos): `[ { warehousePublicId, openCount, pendingPutawayCount } ]`.
  `openCount` = recibos en Esperado, Recibiendo o Discrepancia; `pendingPutawayCount` = Completado o Completado con diferencia; son los mismos totales que `GET /receipts?phase=OPEN` y `?phase=PENDING_PUTAWAY` con `take=1`,
  almacén por almacén (solo recibos activos de la compañía). Un almacén sin recibos sale con 0 y 0. Lo usa la pantalla de Ajustes de la compañía → Operación → «Recepción por almacén» (antes hacía dos consultas por almacén).
  Lote 13:
  - `phase` = fase del recibo: `OPEN` (Esperado, Recibiendo o Discrepancia), `PENDING_PUTAWAY` (Completado o
    Completado con diferencia: confirmados con acomodo por cerrar) o `DONE` (Acomodado). Es la base de la pestaña
    "Acomodo pendiente".
  - `variance` (se puede repetir; varias se combinan con "o"): `SHORT` = faltante (alguna línea recibió menos de lo
    esperado), `OVER` = sobrante (alguna recibió más, o una línea extra de un recibo con aviso u orden de compra recibió
    algo), `NONE` = sin diferencia (ninguna línea difiere).
  - `status` admite los seis códigos nuevos (`EXPECTED`, `RECEIVING`, `DISCREPANCY`, `RECEIVED`, `RECEIVED_VARIANCE`,
    `PUTAWAY`); `OPEN` ya no existe.
  - `search` busca además en el transporte y la referencia del recibo.
  - Cada fila trae además `carrier`, `reference`, `expectedDate` (la llegada esperada del aviso; si no tiene, la de la
    orden de compra), `defaultStagingBinId`/`defaultStagingBinCode`, `dockId`, `isOpen` y `pendingPutawayCount` (tareas
    de acomodo abiertas). La ficha trae `canDelete` (abierto y sin cruce de plataforma asignado).
- `POST /api/v1/receipts` — contra ASN (`asnId`), contra PO (`purchaseOrderPublicId`), ciego (`type: "BLIND"`,
  por defecto) o de devolución (`type: "RETURN"`), con `stagingBinId` opcional (si no, la primera posición activa
  de una zona `STAGING` del almacén). Lote 13: `stagingBinId` queda como **posición de recepción por defecto** del
  encabezado (la toman las líneas que se agreguen sin posición); `carrier` y `reference` (hasta 80 caracteres; vacío = sin
  dato). Un ciego o devolución **sin `lines`** crea solo el encabezado en **Esperado** (antes respondía 400); contra aviso u
  orden de compra nace en **Recibiendo** (o **Discrepancia** si lo capturado en `lines` difiere de lo esperado). En `lines`
  de un ciego o devolución se puede mandar `expectedQty`.
- `PATCH /api/v1/receipts/{publicId}` (Lote 13, `warehouse.receive`) — edita el encabezado de un recibo **abierto**
  (Esperado, Recibiendo o Discrepancia). `null` o ausente = no cambiar:
  - `type`: `BLIND` ↔ `RETURN`, solo en recibos sin aviso ni orden de compra;
  - `warehousePublicId`: solo sin aviso ni orden de compra y **sin líneas**; al cambiarlo se limpian la posición por
    defecto y la plataforma (el almacén nuevo debe estar activo y tener zona `STAGING`, igual que en el alta);
  - `stagingBinId` (posición `STAGING` o `CROSSDOCK` del almacén del recibo) o `clearStagingBin: true`;
  - `dockId` (plataforma del almacén del recibo) o `clearDock: true`;
  - `carrier` y `reference`: texto de hasta 80; `""` los borra;
  - `rowVersion`: el de la ficha; si el recibo cambió desde que se leyó → 409.
- `PUT /api/v1/receipts/{publicId}/lines/{lineId}` — captura cantidad recibida, lote y series. Lote 13: `expectedQty`
  (o `clearExpected: true`) solo en ciegos y devoluciones; `productPublicId` cambia el producto de una línea que **no**
  viene del aviso u orden de compra (mismo dueño que exige el alta de línea; el lote y las series del producto anterior se
  limpian si no se mandan nuevos).
- **Lote, vencimiento y series en la misma línea (web, 2026-10-20, Lote 140).** En un recibo sin documento (ciego o devolución), al escoger un producto **por lote**
  la propia línea muestra, debajo del producto, **Lote\* · Fabricación · Vencimiento**; con un producto **por serie** muestra el cuadro **«Series, una por renglón»**
  (lo recibido es el número de series). La línea se graba cuando ya están lo recibido y el lote (o las series) y se sale de esos campos; pasar del lote a las fechas
  **no** la graba antes de tiempo. Va en el mismo `POST …/lines` (`lot` y `serialNumbers`); no cambió el API. Mientras falte el lote (o las series) la línea queda
  «sin guardar» y Confirmar lo avisa. Una línea **ya guardada** (o la que viene de un aviso u orden de compra) sigue usando el ícono **«Lote y series»**.
  Los mensajes son los de siempre (`El producto … lleva lote…`, `La fecha de vencimiento no puede ser anterior a la de fabricación.`, series repetidas, etc.). **Lote 262:** el vencimiento
  ya es obligatorio en productos por lote (400 `El producto {sku} se controla por lote: indique la fecha de vencimiento del lote.`; ver [capítulo 71](71-recibo-lotes-y-reparto.md)).
- `POST/DELETE /api/v1/receipts/{publicId}/lines` (línea extra, solo recibos abiertos). Lote 13: `expectedQty` solo en
  ciegos y devoluciones; la línea sin `stagingBinId` toma la posición por defecto del encabezado (si no hay, la de otra
  línea o la primera `STAGING`).
- Cada alta, cambio o baja de línea **sincroniza el estatus** abierto: **Descargando** (antes «Recibiendo») si todo cuadra o solo falta recibir (el faltante es lo que aún se descarga), **Discrepancia** solo si alguna
  línea trae MÁS de lo esperado (sobrante) (con historial de cada cambio).
- `POST /api/v1/receipts/{publicId}/confirm` — confirma el recibo **completo** (no hay confirmación por línea). Lote 13:
  termina en **Completado** (`RECEIVED`) o, si alguna línea tiene diferencia, en **Completado con diferencia**
  (`RECEIVED_VARIANCE`); el comentario va en ese último paso del historial.
- Lote 8A (cola del aparato) — `POST /api/v1/receipts` con `confirm: true` crea, captura y confirma en una sola
  transacción. Contra un aviso (`asnId`) o una orden de compra (`purchaseOrderPublicId`), las `lines` de la solicitud
  se aplican sobre las líneas del documento: **lo escaneado manda** (por producto y, si trae lote, por lote); una línea
  del documento que la solicitud no menciona queda recibida en 0 (faltante visible) y un producto que no está en el
  documento entra como línea extra (no cuenta contra la orden de compra). Sin `lines` se recibe lo esperado, como en el
  alta por pasos. Mismas validaciones y mensajes que la captura por pasos, con la clave `lines[i]`.
- `DELETE /api/v1/receipts/{publicId}` — solo abiertos (Esperado, Recibiendo o Discrepancia) y sin cruce de plataforma
  asignado; es una baja lógica (el recibo deja de listarse, sus líneas se conservan).
- `GET /api/v1/asns` (Lote 13) — además de `warehousePublicId`, `status`, `clientPublicId` y `search`: `reference` (la
  referencia contiene el texto, sin distinguir mayúsculas) y `expectedFrom`/`expectedTo` (llegada esperada, ambos
  extremos incluidos; un aviso sin fecha no entra en el rango). Sigue devolviendo hasta 200 avisos (la app móvil los
  descarga así).
- Lote 16 (recibo directo a posición): `receivingMode` en el alta y en el `PATCH` del recibo; `targetBinId` o `targetBinCode` en cada línea;
  `GET /api/v1/receipts/{publicId}/lines/{lineId}/target-suggestions`; `POST /api/v1/receipts/{publicId}/targets/suggest`; y `includeLines=true` en la
  lista. Todo en la sección 4.1.

### Validaciones

| Campo / caso | Mensaje exacto | HTTP |
|---|---|---|
| Tipo desconocido | `Tipo de recepción desconocido: 'X'. Use ASN, BLIND o RETURN.` | 400 |
| Tipo `ASN` sin `asnId` ni `purchaseOrderPublicId` | `Un recibo con aviso de llegada se crea indicando el aviso (asnId) o la orden de compra (purchaseOrderPublicId).` | 400 |
| `asnId` y `purchaseOrderPublicId` a la vez | `Indique el aviso de llegada o la orden de compra, no ambos.` | 400 |
| Sin posición de recepción (sin zona `STAGING`; **no aplica a un recibo directo**, sección 4.1) | `El almacén no tiene una posición de recepción (zona STAGING); indíquela.` | 422 |
| Posición de recepción fuera de zona STAGING/CROSSDOCK | `La posición de recepción debe estar en una zona STAGING o CROSSDOCK.` | 400 |
| Almacén del ASN/PO distinto del indicado | `El aviso de llegada es de otro almacén.` / `La orden de compra es de otro almacén.` | 400 |
| ASN no `EXPECTED` | `El aviso de llegada no está pendiente de recibir.` | 422 |
| ASN con recibo abierto o confirmado | `El aviso de llegada ya tiene un recibo abierto o confirmado.` | 409 |
| PO no `SENT`/`PARTIAL` | `La orden de compra debe estar enviada o recibida parcial para recibir contra ella.` | 422 |
| PO sin pendiente | `La orden de compra no tiene cantidades pendientes de recibir.` | 422 |
| PO con un recibo ya abierto | `La orden de compra ya tiene un recibo abierto; confírmelo o elimínelo antes de recibir de nuevo.` | 409 |
| Producto de un cliente distinto del ASN | `El producto {sku} no pertenece al cliente del aviso de llegada.` | 400 |
| PO con producto de un cliente | `La orden de compra solo admite productos propios; {sku} pertenece a un cliente.` | 400 |
| Recibo ya confirmado (editar) | `El recibo {n} ya fue confirmado; no se puede modificar.` | 422 |
| Línea del aviso eliminada | `Las líneas del aviso de llegada no se eliminan; capture 0 como recibido.` | 400 |
| Línea con cruce de plataforma asignado | `La línea tiene asignaciones de cruce de plataforma; cancélelas antes de eliminarla.` | 409 |
| Recibo con cruce de plataforma asignado (eliminar) | `El recibo tiene asignaciones de cruce de plataforma; cancélelas antes de eliminarlo.` | 409 |
| Más de 200 líneas | `El recibo admite como máximo 200 líneas.` (aviso: `El aviso de llegada admite como máximo 200 líneas.`) | 400 |
| Sin líneas al confirmar | `El recibo no tiene líneas; agregue al menos una antes de confirmar.` | 422 |
| `receivedQty` ausente / negativo | `Indique la cantidad recibida.` / `La cantidad recibida no puede ser negativa.` | 400 |
| Cantidad esperada ≤ 0 (ASN) | `La cantidad esperada debe ser mayor que cero.` | 400 |
| Lote requerido / no admitido según seguimiento | `El producto {sku} se controla por lote: indique el lote.` / `El producto {sku} no se controla por lote; no indique lote.` | 400 |
| Serie: cantidad no entera / no coincide con lo capturado | `El producto {sku} se controla por serie: la cantidad debe ser entera.` / `El producto {sku} se controla por serie: capture {qty} número(s) de serie (hay {n}).` | 400 |
| Serie repetida | `El número de serie 'X' está repetido.` | 400 |
| Almacén inactivo | `El almacén está dado de baja; no admite recepciones.` | 422 |
| Producto inactivo | `El producto {sku} está dado de baja; no se puede recibir.` | 422 |
| Recibo de otro tenant o inexistente | `Recibo no encontrado.` | 404 |
| Segunda confirmación (recibo ya confirmado) | mismo `El recibo {n} ya fue confirmado; no se puede modificar.` | 422 |
| `confirm: true` en un ciego o devolución sin `lines` (Lote 13: sin `confirm` ya no es error) | `Indique al menos una línea.` | 400 |
| `expectedQty` en un recibo con aviso u orden de compra (Lote 13) | `La cantidad esperada solo se captura en recibos ciegos o de devolución; en uno con aviso de llegada u orden de compra viene del documento.` (clave `expectedQty`, `line.expectedQty` al agregar una línea o `lines[i].expectedQty` en el alta) | 400 |
| `expectedQty` negativo (Lote 13) | `La cantidad esperada no puede ser negativa.` (más de 3 decimales: `La cantidad admite como máximo 3 decimales.`; demasiado grande: `La cantidad excede el máximo permitido.`; producto por serie: `El producto {sku} se controla por serie: la cantidad debe ser entera.`) | 400 |
| Cambiar el producto de una línea del aviso u orden de compra (Lote 13) | `El producto de una línea del aviso de llegada o de la orden de compra no se puede cambiar.` | 400 |
| Cambiar el producto de una línea con cruce de plataforma asignado (Lote 13) | `La línea tiene asignaciones de cruce de plataforma; cancélelas antes de cambiar el producto.` | 409 |
| `PATCH` del tipo de un recibo con aviso u orden de compra (Lote 13) | `El tipo de un recibo con aviso de llegada u orden de compra no se puede cambiar.` | 400 |
| `PATCH` del almacén con documento o con líneas (Lote 13) | `El almacén solo se puede cambiar en un recibo sin aviso de llegada ni orden de compra y sin líneas.` | 400 |
| Transporte o referencia de más de 80 caracteres (Lote 13) | `El transporte admite como máximo 80 caracteres.` / `La referencia admite como máximo 80 caracteres.` | 400 |
| `PATCH` de un recibo confirmado (Lote 13) | `El recibo {n} ya fue confirmado; no se puede modificar.` | 422 |
| `PATCH` con un `rowVersion` viejo (Lote 13) | `El registro fue modificado por otro usuario; recargue e intente de nuevo.` | 409 |
| Plataforma de otro almacén (alta o `PATCH`) | `Plataforma no encontrado.` | 404 |
| Filtro `variance` desconocido (Lote 13) | `Diferencia desconocida: 'X'. Use SHORT, OVER o NONE.` | 400 |
| Filtro `phase` desconocido (Lote 13) | `Fase desconocida: 'X'. Use OPEN, PENDING_PUTAWAY o DONE.` | 400 |
| Número de lote vacío / de más de 60 caracteres | `Indique el número de lote.` / `El número de lote admite como máximo 60 caracteres.` | 400 |
| Vencimiento anterior a la fabricación | `La fecha de vencimiento no puede ser anterior a la de fabricación.` | 400 |
| Lote que ya existe con otras fechas | `El lote {n} ya existe con otras fechas; corrija las fechas o use otro número de lote.` | 409 |
| Serie vacía / de más de 80 caracteres / más de 500 por línea | `Los números de serie no pueden estar vacíos.` / `Cada número de serie admite como máximo 80 caracteres.` / `Una línea admite como máximo 500 números de serie.` | 400 |
| Producto sin serie con series capturadas | `El producto {sku} no se controla por serie; no capture números de serie.` | 400 |
| Cantidad (recibida o esperada) con más de 3 decimales / demasiado grande | `La cantidad admite como máximo 3 decimales.` / `La cantidad excede el máximo permitido.` | 400 |
| Confirmar con el seguimiento incompleto de una línea | los mensajes de lote y serie de arriba, en `errors["lines[i]"]` (título `Datos inválidos.`) | 400 |
| Confirmar con un `rowVersion` viejo | `El registro fue modificado por otro usuario; recargue e intente de nuevo.` | 409 |
| `rowVersion` que no es base64 (confirmar o `PATCH`) | `rowVersion inválido: se espera el valor base64 devuelto por la ficha.` | 400 |
| Línea de otro recibo o inexistente | `Línea del recibo no encontrada.` | 404 |
| Producto inexistente (línea nueva o cambio de producto) | `Producto no encontrado.` | 404 |
| Almacén inexistente o de otra compañía (alta o `PATCH`) | `Almacén no encontrado.` | 404 |
| Ciego o devolución sin `warehousePublicId` con más de un almacén activo / sin almacenes activos | `Indique el almacén: la compañía tiene más de uno.` (400, `errors.warehousePublicId`) / `La compañía no tiene almacenes activos.` (422) | 400 / 422 |
| Posición de recepción de otro almacén o inexistente (alta, línea o `PATCH`) | `Posición no encontrada.` | 404 |
| Posición de recepción desactivada | `La posición de recepción está desactivada.` | 422 |
| Aviso de llegada inexistente | `Aviso de llegada no encontrado.` | 404 |
| Aviso de llegada sin cliente | `Indique el cliente dueño de la mercancía del aviso de llegada.` | 400 |
| Aviso de llegada sin líneas / con más de 200 | `Indique al menos una línea.` / `El aviso de llegada admite como máximo 200 líneas.` (`errors.lines`) | 400 |
| Referencia del aviso de más de 80 caracteres | `La referencia admite como máximo 80 caracteres.` | 400 |
| Cancelar un aviso que ya no está pendiente | `El aviso de llegada no está pendiente de recibir.` | 422 |
| Cancelar un aviso que tiene un recibo | `El aviso de llegada tiene un recibo abierto; elimínelo antes de cancelar.` | 409 |
| Recibir contra PO sin `purchasing.receive` | `Falta el permiso 'purchasing.receive'.` | 403 |
| Recibir contra PO con módulo PURCHASING apagado | `El módulo 'PURCHASING' no está habilitado para esta compañía.` | 403 |

### Estatus y transiciones

`AsnStatus`: **EXPECTED** (inicial) → **RECEIVED** (al confirmar su recibo); **CANCELLED** (lateral desde
`EXPECTED`, solo si no tiene un recibo abierto — si lo tiene, `409` `El aviso de llegada tiene un recibo abierto;
elimínelo antes de cancelar.`).

`ReceiptStatus` (Lote 13; antes `OPEN` → `RECEIVED` → `PUTAWAY`):

| Código | Etiqueta | Tipo | Significado |
|---|---|---|---|
| `EXPECTED` | Esperado | inicial | Solo encabezado (ciego o devolución sin líneas). |
| `RECEIVING` | Descargando | etapa | Con líneas y todo cuadra, o solo falta recibir (se está descargando y acomodando por partes), o nada que comparar. |
| `DISCREPANCY` | Discrepancia | lateral | Alguna línea recibió MÁS de lo esperado. El faltante con el recibo abierto no lo es. |
| `RECEIVED` | Completado | etapa | Confirmado sin diferencia; acomodo pendiente. |
| `RECEIVED_VARIANCE` | Completado con diferencia | lateral | Confirmado con diferencia; acomodo pendiente. |
| `PUTAWAY` | Acomodado | terminal | Se cerró el último acomodo (o no hubo nada que acomodar). |

Transiciones (todas por el motor de estatus, con historial en `/api/v1/status/history/RECEIPT/{id}`; cada paso deja una fila):

| De → a | Quién | Qué valida | Efectos |
|---|---|---|---|
| (alta) → **Esperado** | `warehouse.receive` | Ciego o devolución sin `lines` y sin `confirm`. El almacén debe estar activo y tener una zona `STAGING` (o traer `stagingBinId`). | Crea el encabezado con número `REC-#####`, sin líneas. |
| (alta) → **Recibiendo** | `warehouse.receive`; contra una orden de compra, además `purchasing.receive` y el módulo PURCHASING | Contra aviso: aviso `EXPECTED` y sin recibo. Contra orden: `SENT` o `PARTIAL`, con pendiente y sin recibo abierto. Ciego o devolución con `lines`: todas las líneas cuadran. | Crea una línea por línea del documento (recibido = esperado); una orden de compra genera además su aviso. |
| (alta) → Recibiendo → **Discrepancia** | igual | `lines` con sobrante: lo recibido mayor que lo esperado. | Dos pasos en el historial. |
| Esperado → **Recibiendo** | quien guarda la línea (`warehouse.receive`) | La línea pasa las validaciones de captura. | Con sobrante, Esperado → Descargando → **Discrepancia** (dos pasos). |
| Recibiendo → **Discrepancia** | quien guarda la línea | Alguna línea con recibido MAYOR que el esperado. | — |
| Discrepancia → **Recibiendo** | quien guarda la línea | Ninguna línea con sobrante. | — |
| Recibiendo → **Completado** | `warehouse.receive` (`POST .../confirm`) | Recibo abierto (si no, 422); `rowVersion` vigente si se manda (409); al menos una línea (422); seguimiento de cada línea (400 por línea: lote con recibido mayor que 0, series iguales a la cantidad); con orden de compra, que siga recibible. | Ver "Efectos de confirmar". |
| Descargando o Discrepancia → **Completado con diferencia** (cerrar con faltante o con sobrante) | igual | igual | Ver "Efectos de confirmar". |
| Completado → **Acomodado** | el sistema (efecto de las tareas) | La última `PUTAWAY` del recibo llega a `DONE` o `CANCELLED` y no queda otra abierta. Iniciar y completar exigen `warehouse.receive`; asignar y cancelar, `warehouse.manage`. | — |
| Completado con diferencia → **Acomodado** | el sistema | igual | — |
| Completado o Completado con diferencia → **Acomodado** (directo) | el sistema, al confirmar | Ninguna `PUTAWAY` se creó: todo fue a cruce de plataforma, se recibió 0 o el recibo es **directo a posición** (sección 4.1). | — |
| Esperado, Recibiendo o Discrepancia → baja (`DELETE`) | `warehouse.receive` | Recibo abierto (si no, 422) y sin cruce de plataforma asignado (409). | Baja lógica (el recibo deja de listarse, las líneas se conservan). Un aviso nacido de una orden de compra se cancela; el de un cliente vuelve a quedar pendiente. |

**Efectos de confirmar** (una sola transacción):
- Kárdex: con aviso u orden de compra, `RECEIPT` por lo esperado más `ADJUSTMENT RECEIPT_VARIANCE` por la diferencia (D4; el
  ajuste del sistema no pide nota). En ciegos y devoluciones, un solo `RECEIPT` por lo **recibido**: la diferencia solo marca el
  estatus y `adjustmentTxnId` queda vacío.
- La orden de compra avanza a `PARTIAL` o `RECEIVED`; el aviso pasa a `RECEIVED`.
- Se reparte el cruce de plataforma asignado y se crean las `PUTAWAY` del remanente con una posición sugerida. En un recibo **directo** no hay `PUTAWAY`: la
  mercancía entra a la posición destino de cada línea (sección 4.1).
- El recibo guarda la fecha y el usuario de confirmación (`receivedAtUtc`, `receivedBy`) y Actividad reciente registra
  `RECEIPT_CONFIRMED` (tanto para Completado como para Completado con diferencia).
- El destino es **Completado con diferencia** si alguna línea tiene diferencia y ese estatus está encendido para la compañía; si no,
  **Completado**. El comentario del cuerpo va en el último paso del historial.

**Qué se puede hacer en cada estatus:**

| Estatus | Se puede | Queda bloqueado |
|---|---|---|
| Esperado | Editar el encabezado (`PATCH`), agregar líneas y borrar el recibo. | Confirmar: sin líneas responde `422` `El recibo no tiene líneas; agregue al menos una antes de confirmar.` |
| Recibiendo | Todo lo anterior, cambiar o quitar líneas, confirmar y asignar cruce de plataforma contra lo recibido de una línea. | — |
| Discrepancia | Igual que Recibiendo. La diferencia se corrige guardando las líneas o se confirma tal cual. | — |
| Completado | Consultar, trabajar sus tareas de acomodo y asignar cruce de plataforma contra el remanente con acomodo pendiente. | `PATCH`, alta, cambio y baja de líneas, confirmar y `DELETE`: `422` `El recibo {n} ya fue confirmado; no se puede modificar.` |
| Completado con diferencia | Igual que Completado. | Igual que Completado. |
| Acomodado | Consultar. | Igual que Completado. |

Un recibo abierto también bloquea acciones de otros documentos: cancelar, eliminar o cambiar las líneas de la orden de compra de la
que nació (`409` `La orden de compra tiene un recibo abierto; confírmelo o elimínelo antes de cancelar.` / `... elimínelo antes de
eliminar la orden de compra.` / `... confírmelo o elimínelo antes de cambiar sus líneas.`), cancelar su aviso (`409`), dar de baja
el producto de una de sus líneas o el almacén.

Por compañía y en bases existentes:

- Entradas laterales sembradas (la compañía las cambia en `/status/lateral-entries/RECEIPT`): Discrepancia desde
  Recibiendo; Completado con diferencia desde Recibiendo, Discrepancia y Esperado; Acomodado desde Completado con
  diferencia. Si la compañía **apaga** un estatus: sin Discrepancia la diferencia se queda en Recibiendo; sin Completado
  con diferencia se confirma como Completado; sin Recibiendo el recibo se queda en Esperado hasta confirmarse.
- Bases existentes: el seed pasa los recibos que estaban en `OPEN` a Recibiendo (con líneas) o Esperado (sin líneas),
  con la línea de historial "Lote 13: nuevo ciclo de estatus del recibo.", y retira `OPEN`.

Eliminar un recibo abierto (sin cruce de plataforma asignado): si nació de una PO, su ASN se **cancela**; si es de
cliente, el ASN vuelve a quedar `EXPECTED` (pendiente de recibir de nuevo). Un recibo en Esperado se borra igual.

Casos frecuentes (Lote 13):
- *Llegó un camión sin aviso*: cree un recibo ciego solo con encabezado (almacén, transporte, referencia), agregue las
  líneas a medida que cuenta y, si conoce lo esperado (por ejemplo, la factura del proveedor), captúrelo en cada línea
  para ver la diferencia antes de confirmar.
- *El recibo quedó en Discrepancia por error de captura*: corrija la cantidad; al quitar el sobrante vuelve solo a Descargando.
- *El recibo dice «Descargando» y aún faltan unidades (por ejemplo, quedan en el vagón)*: es lo normal. Siga capturando lo que baje; use «Confirmar tanda» para acomodar lo ya recibido sin cerrar el recibo, y «Confirmar recibo» cuando termine. Si cierra con unidades por llegar, lo que falta queda como diferencia y el recibo pasa a Completado con diferencia (se puede cerrar con faltante; aparece un aviso).
- *Buscar recibos con faltante todavía abiertos*: `GET /api/v1/receipts?phase=OPEN&variance=SHORT`.
- *Buscar lo que falta acomodar*: `GET /api/v1/receipts?phase=PENDING_PUTAWAY`; cada fila trae `pendingPutawayCount`.
- *Llegó menos de lo que decía la orden de compra*: capture lo recibido en la línea del documento (0 si no llegó); el recibo pasa
  se queda en Descargando (el faltante no es discrepancia mientras el recibo está abierto) y, al confirmar, a Completado con diferencia. El faltante contra la orden se resuelve después en Compras
  (sección 8), porque el recibo confirmado con diferencia cuenta como recibo confirmado para los faltantes.
- *Llegó algo que no venía en el aviso ni en la orden*: por la web no se puede agregar la línea; por el API es una línea extra
  (`POST .../lines`) que entra como ajuste `RECEIPT_VARIANCE` y no cuenta contra la orden.
- *Corregir el transporte o la referencia*: `PATCH /api/v1/receipts/{publicId}` con el `rowVersion` de la ficha; mientras el recibo
  esté abierto se puede repetir las veces que haga falta.

### 4.1 Recibo directo a posición (Lote 16)

Qué hace: en un recibo **directo a posición** la mercancía **no pasa por la posición de recepción**. Cada línea que recibe algo lleva su **posición destino** y,
al confirmar, entra ahí (Kárdex `RECEIPT` a esa posición; con aviso u orden de compra y diferencia, también el ajuste `RECEIPT_VARIANCE` en esa misma
posición), **sin tareas de acomodo**. El recibo pasa de Completado a **Acomodado** en el mismo momento. Un almacén sin zona `STAGING` (Advance Solutions)
puede recibir así. El modo del almacén y la posición de recepción por defecto están en la sección 1.4.

**El recibo guarda el modo con que se abrió.** La lista y la ficha traen `receivingModeCode` (`PUTAWAY` o `DIRECT`) y `receivingMode` (la etiqueta). Cambiar el
modo del almacén **no cambia los recibos ya abiertos**. Mientras el recibo está abierto (Esperado, Recibiendo o Discrepancia), quien puede recibir
(`warehouse.receive`) cambia el modo **solo de ese recibo**.

Quién puede: `warehouse.receive` (modo del recibo, posición destino de cada línea, "Usar posiciones sugeridas" y confirmar); `inventory.view` (ver las
sugerencias de una línea). Módulo **WMS_LOTSERIAL**. Recibir contra una orden de compra exige además `purchasing.receive` y el módulo **PURCHASING**.

Cómo se usa:
- **Abrir un recibo directo.** `POST /api/v1/receipts` con `receivingMode` (`PUTAWAY` o `DIRECT`, sin distinguir mayúsculas). Sin él, el recibo toma el modo del
  almacén. En directo **no se pide** la posición de recepción.
  ```json
  { "warehousePublicId": "…", "type": "BLIND", "receivingMode": "DIRECT",
    "lines": [ { "productPublicId": "…", "receivedQty": 8, "targetBinCode": "R-02" } ] }
  ```
- **Posición destino de una línea.** Por id (`targetBinId`) o por código (`targetBinCode`, el que escanea la app; se compara sin distinguir mayúsculas), **no ambos**.
  Va en `lines[]` del alta, en `POST …/lines` y en `PUT …/lines/{lineId}` (con `targetBinId`; `"clearTargetBin": true` la quita).
- **Cambiar el modo de un recibo abierto.** `PATCH /api/v1/receipts/{publicId}` con `{ "receivingMode": "PUTAWAY", "rowVersion": "…" }`. Pasar a "Con acomodo"
  exige una posición de recepción (la del encabezado o la del almacén). Si el recibo ya tenía destinos por línea, la tarea de acomodo de cada línea va a su destino.
- **Sugerencias de una línea.** `GET /api/v1/receipts/{publicId}/lines/{lineId}/target-suggestions?take=3` (`take` de 1 a 10; por defecto 5; uno mayor se
  toma como 10). Responde un arreglo:
  ```json
  [ { "binId": 41, "binCode": "R-02", "zoneCode": "RSV", "zoneTypeCode": "RESERVE", "reasonCode": "RESERVE_EMPTY",
      "reason": "Reserva vacía", "maxCapacityQty": 40, "qtyOnHand": 0, "claimedQty": 0, "freeQty": 40, "fits": true } ]
  ```
- **Usar posiciones sugeridas.** `POST /api/v1/receipts/{publicId}/targets/suggest` con `{ "rowVersion": "…" }` (opcional). Responde `{ "receipt": {…}, "assigned": 2,
  "withoutSuggestion": 1 }`: asigna la primera sugerida **donde cabe** a cada línea sin destino que lo necesita. **Nada se llena solo**: solo cuando se pide.
- **Confirmar.** `POST /api/v1/receipts/{publicId}/confirm`, igual que siempre.
- **Lista con líneas.** `GET /api/v1/receipts?includeLines=true` trae en `lines` las líneas de cada recibo de la página (las mismas de la ficha), en una sola
  consulta; sin el parámetro, `lines` es `null`. Lo usa la exportación de Recibos (manual de pantallas).

Campos y reglas:

| Campo | Regla |
|---|---|
| `receivingMode` (alta y `PATCH` del recibo) | `PUTAWAY` o `DIRECT`. Vacío o ausente = el del almacén (en el `PATCH`, sin cambio) |
| `targetBinId` / `targetBinCode` (línea) | Posición **del almacén del recibo**, **de guardado** (no `STAGING` ni `CROSSDOCK`; la **cuarentena sí**), activa y con su zona activa |
| `clearTargetBin` (`PUT` de la línea) | `true` quita el destino |
| Destino obligatorio | Al confirmar, en cada línea que recibe algo (recibido mayor que 0). No lo pide un producto **por lote sin lote** (no mueve inventario) ni una línea con cruce de plataforma asignado |
| Cantidad de la línea | Una línea entra a **una sola posición**. Lote 262: para dejar el mismo producto en varias posiciones (o varios lotes) se **reparte** la línea (`POST …/lines/{lineId}/split`, [capítulo 71](71-recibo-lotes-y-reparto.md)); también con aviso u orden de compra |

**Sugerencias y cupo.**
- La sugerencia es el acomodo dirigido de siempre: posición preferida del producto, mismo lote, mismo producto, picking vacía si el producto rota mucho (por las
  salidas de los últimos 30 días), reserva vacía y reserva con espacio. Razones: `PREFERRED`, `CONSOLIDATE_LOT`, `CONSOLIDATE`, `PICKING_FAST`, `RESERVE_EMPTY`,
  `RESERVE` (y, en devoluciones, `QUARANTINE_RETURN`). La cantidad es la recibida de la línea (si es 0, la esperada; si no, 1).
- **El cupo cuenta unidades.** Espacio libre = `cupo − existencia de la posición (todos los productos) − lo que otras líneas del mismo recibo ya destinan a esa posición`,
  nunca negativo; sin cupo configurado, `freeQty` es `null` y nunca excede. `fits` dice si la cantidad de la línea cabe. Las que caben van **primero**; las que
  exceden, al final con `fits: false`. La consolidación también mira las otras líneas del mismo producto en el recibo.
- **El cupo solo avisa** (D4). Se puede elegir una posición donde no cabe todo: la ficha de la línea trae `targetFreeQty` (el espacio libre; solo con el recibo
  abierto y un destino con cupo; no descuenta la propia línea) y la pantalla muestra "Excede el cupo de {bin}: caben {free}". No bloquea guardar ni confirmar; lo que sobre
  se transfiere después. Dos recibos abiertos a la vez no se ven entre sí: ambos pueden pasar el mismo cupo.
- "Usar posiciones sugeridas" **solo asigna donde cabe**. Una línea sin ninguna posición donde quepa queda sin destino y se cuenta en `withoutSuggestion`.
- **Desde el Lote 16, el acomodo dirigido de las tareas de siempre también respeta el cupo en unidades**: salta la posición donde la cantidad no cabe. Las posiciones de Advance
  Depot tienen cupos estimados (sección 1.2), así que las sugerencias de acomodo pueden cambiar.

**Devoluciones y cuarentena.** En un recibo de **devolución**, la primera sugerida es una posición de **cuarentena** si existe (`QUARANTINE_RETURN`, "Cuarentena (devolución)").
En los demás recibos la cuarentena no se sugiere, pero se puede elegir a mano.

**Cruce de plataforma.** Una línea con cruce de plataforma asignado **entra a la posición de recepción** como siempre y no exige destino; su remanente genera una tarea de
acomodo hacia su posición destino (o la sugerida). El recibo queda **Completado** hasta cerrar esa tarea (sección 9).

**Recibos de la app anterior.** La app nueva escanea la posición destino de cada línea (capítulo 9, sección 4). Un recibo de una app anterior, enviado de una vez (`confirm: true`)
sin `receivingMode` y sin ninguna posición destino en un almacén **directo**, se recibe **"Con acomodo"** (con tareas) y no se pierde.

### Validaciones (recibo directo)

| Campo / caso | Mensaje exacto | HTTP |
|---|---|---|
| `receivingMode` desconocido (alta o `PATCH` del recibo; `errors.receivingMode`) | `Modo de recepción desconocido: 'X'. Use PUTAWAY o DIRECT.` | 400 |
| Confirmar un recibo directo con una línea que recibe algo y no tiene destino (`errors["lines[i].targetBinId"]`; `i` es la posición de la línea, desde 0) | `Indique la posición destino de {sku}: el recibo entra directo a posición.` | 400 |
| Posición destino en una zona de recepción o de cruce de plataforma (al guardar la línea o al confirmar) | `La posición {code} está en una zona {zoneType}; la posición destino debe ser de guardado.` | 400 |
| `targetBinCode` que no existe en el almacén del recibo (`errors.targetBinCode`; en el alta, `errors["lines[i].targetBinCode"]`) | `La posición {code} no existe en el almacén del recibo.` | 400 |
| `targetBinId` y `targetBinCode` a la vez (`errors.targetBinId`) | `Indique la posición destino por id o por código, no ambos.` | 400 |
| `targetBinId` de otro almacén, de otra compañía o inexistente | `Posición no encontrada.` | 404 |
| Posición destino desactivada (al guardar la línea o al confirmar) | `La posición destino {code} está desactivada.` | 422 |
| Zona de la posición destino inactiva (al guardar la línea o al confirmar) | `La zona de la posición destino {code} está inactiva.` | 422 |
| Lote 262 — ya no es error: con aviso u orden de compra, el mismo producto con dos destinos distintos entra como dos líneas hermanas de la misma línea del documento (se retiró H11; [capítulo 71](71-recibo-lotes-y-reparto.md)) | (sin mensaje: 200) | 200 |
| `PATCH` del recibo a `PUTAWAY` sin posición de recepción (el almacén no tiene zona `STAGING` y el encabezado no la indica) | `El almacén no tiene una posición de recepción (zona STAGING); indíquela.` | 422 |
| Guardar una línea, cambiar el modo o "Usar posiciones sugeridas" en un recibo ya confirmado | `El recibo {n} ya fue confirmado; no se puede modificar.` | 422 |
| "Usar posiciones sugeridas" con un `rowVersion` viejo | `El registro fue modificado por otro usuario; recargue e intente de nuevo.` | 409 |
| Sugerencias de una línea que no es de este recibo | `Línea del recibo no encontrada.` | 404 |

Las claves de los errores de una línea siguen la forma de la solicitud: `targetBinId` o `targetBinCode` en el `PUT`, `line.…` al agregar una línea y `lines[i].…`
en el alta o al confirmar. Los demás mensajes de recibo (lote, series, cantidades) son los de la tabla de la sección 4.

### Estatus y transiciones (recibo directo)

Los estatus son los seis de la sección 4: **no hay estatus nuevos**. Lo que cambia es el final.

| De → a | Quién | Qué valida | Efectos |
|---|---|---|---|
| (alta) → **Esperado** o **Recibiendo** / **Discrepancia** | `warehouse.receive` | Almacén activo. **No** exige posición de recepción. Si el alta trae destinos, las reglas de la tabla de arriba | Crea el encabezado con el modo con que se abrió; igual que con acomodo |
| Esperado → **Recibiendo** ↔ **Discrepancia** | `warehouse.receive` | Cada línea guardada (el destino no cambia el estatus) | — |
| Recibiendo → **Completado** → **Acomodado** (un solo `confirm`) | `warehouse.receive` | Destino en cada línea que recibe algo (400 por línea); destino y zona activos (422); seguimiento de lote y serie | `RECEIPT` a cada destino; ninguna tarea; el historial deja **Recibiendo → Completado → Acomodado** (D7); Actividad reciente registra un solo "Recibo … confirmado" (D13) |
| Discrepancia → **Completado con diferencia** → **Acomodado** | `warehouse.receive` | Igual | Igual, más el ajuste `RECEIPT_VARIANCE` en el destino si hay aviso u orden de compra. Usa la entrada lateral sembrada `RECEIVED_VARIANCE → PUTAWAY`; si la compañía la quitó, el motor de estatus rechaza el paso (no se probó) |
| Recibiendo o Discrepancia → **Completado** o **Completado con diferencia** (**se queda ahí**) | el sistema | Alguna línea tiene cruce de plataforma asignado | Esa línea entra a la posición de recepción. Si queda remanente (lo recibido menos lo asignado al cruce), se crea una tarea de acomodo hacia su destino y el recibo **se queda** ahí hasta cerrarla; si todo fue al cruce, pasa a Acomodado en el mismo momento |

Qué queda bloqueado en cada estatus (recibo directo):

| Estatus | Se puede | Queda bloqueado |
|---|---|---|
| Esperado, Recibiendo, Discrepancia | Fijar, cambiar o quitar el destino de cada línea; "Usar posiciones sugeridas"; cambiar el modo **de este recibo**; confirmar | Confirmar sin destino en una línea que recibe algo: `400` con el mensaje de la tabla |
| Completado, Completado con diferencia (solo si hubo cruce de plataforma) | Consultar y trabajar las tareas del remanente | Destino, modo, "Usar posiciones sugeridas", alta y baja de líneas: `422` `El recibo {n} ya fue confirmado; no se puede modificar.` |
| Acomodado | Consultar | Igual que el anterior |

Casos frecuentes (Lote 16):
- *Quiero que un almacén reciba directo*: cambie su **Modo de recepción** (sección 1.4). Los recibos nuevos nacen directos; los abiertos conservan su modo.
- *Un recibo abierto debe acomodarse después*: cambie **solo ese recibo** a "Con acomodo" antes de confirmar (`PATCH` del recibo). Se crean las tareas de acomodo, hacia el destino de cada
  línea si lo tiene.
- *Llegó más de lo que cabe en la posición*: elija la posición igual (la pantalla avisa, no bloquea) y transfiera lo que sobre después (sección 3.2), o reparta la mercancía en dos líneas del
  mismo producto si el recibo es ciego o de devolución.
- *Una línea no tiene posición sugerida*: ninguna posición de guardado tiene espacio. Elija una a mano.
- *Un recibo directo no aparece en "Acomodo pendiente"*: es lo esperado; ahí solo aparecen los recibos anteriores al cambio de modo y los que tuvieron cruce de plataforma (sección 5).

### 4.3 Fecha de recepción del recibo (Lote 269)

- El encabezado del recibo (alta y edición) trae **Fecha de recepción**: hoy por omisión, editable, sin fechas futuras. Las líneas no llevan fecha.
- Sin el permiso `warehouse.receive_backdate` solo se puede ir hasta los **días hacia atrás** de la compañía (Ajustes → Operación → «Recibos con fecha anterior»; 7 por omisión). La pantalla avisa con el mismo mensaje del servidor (422) y no envía nada.
- Con tandas confirmadas la fecha queda fija. La ficha y la lista muestran la fecha, **Registrado el** y el distintivo **Con fecha anterior**.
- Reglas, mensajes y efectos en el capítulo [76](76-fecha-del-documento.md).

---

## 4b. Daños: lo que llegó dañado o se dañó en el almacén (2026-10-08)

**Qué hace.** Registra un daño con su causa y manda lo dañado a **cuarentena** (por defecto a la primera posición de una zona de tipo Cuarentena; también puede indicar **cualquier otra posición activa** del almacén) o le **da salida de una vez**. Lo que queda en cuarentena se **saca** después (**Dar salida**: tirado, devuelto, donado…) o se **recupera** a una posición de guardado. Todo movimiento de inventario lo hace el ledger (ajuste con motivo *Daño* o transferencia): queda en el Kárdex con la nota `DAN-00012 · {causa} · {nota}`. No hay fotos ni reclamos: la **causa** es solo informativa.

**Quién y dónde.** Permiso **Reportar y resolver daños** (`warehouse.damage`; lo trae «Operador de almacén»; módulo WMS). Web: **Almacén → Productos e inventario → pestaña Daños** (`/warehouse/products?tab=damage`; la dirección anterior `/warehouse/damage` redirige ahí) y el botón **Reportar daño** de la ficha de un recibo. App: tile **Daño** en Inicio (solo con ese permiso).

**Dos orígenes.**
- **Se dañó en el almacén** (la mercancía ya está en inventario): se indica la **posición donde estaba**. *Cuarentena* = transferencia de esa posición a la de cuarentena. *Dar salida* = ajuste negativo con motivo Daño.
- **Llegó dañado en un recibo** (esas unidades **no entran como buenas**): se indica el **recibo**. *Cuarentena* = esas unidades entran directo a la posición de cuarentena (ajuste positivo, motivo Daño). *Dar salida de una vez* = no entran al inventario; solo queda el reporte. Al confirmar el recibo, reciba solo lo bueno; lo dañado se reporta aparte (la diferencia contra lo esperado la ve como siempre). **Mejor: declare el daño en la propia línea del recibo** (ver «Daño declarado en la línea del recibo», abajo): así no hay que reportar nada aparte.

**Lo dañado no se vende, pero se cuenta.** Lo dañado que queda EN CUARENTENA sigue siendo existencia de esa posición: **se ve y se cuenta** en el conteo cíclico (el contador ve las cajas y el sistema las espera; no hay diferencia falsa). Lo que no puede pasar es que se despache:
- En una posición de una zona de **Cuarentena** (también *cruce de plataforma* o *renta*) ya está fuera de la asignación: el despacho, las sugerencias de salida y el reabasto no lo toman.
- En **cualquier otra posición** (guardado, recepción…), donde queda mezclado con lo bueno, el sistema **reserva** esas unidades (`QtyReserved`): la existencia no cambia, pero el **disponible** baja y no se asignan ni se despachan. La lista de Daños lo marca con «reservado (no se despacha)». La reserva se libera sola al **desechar** o **recuperar**.

**Causa:** *Vino así*, *Accidente en el camino*, *Accidente en el almacén*, *Otra* (lista `DamageCause`). Por defecto, un daño de recibo propone *Vino así* y uno del almacén *Accidente en el almacén*.

**Estatus** (`DamageStatus`): Reportado (inicial) → **En cuarentena** → **Con salida** (antes «Desechado») o **Recuperado** (terminales); también Reportado → Con salida cuando se le da salida de una vez. Un daño resuelto no se vuelve a resolver.

**Cómo se usa.**
1. *Reportar:* web (Productos e inventario → pestaña **Daños** → **Reportar daño**, o desde la ficha del recibo) o app (Inicio → **Daño**). Se elige origen, producto (y lote si el producto lleva lote), cantidad, causa y **Mandar a cuarentena / Dar salida de una vez** (esta última admite un destino final opcional). Al mandar a cuarentena la web pregunta **«Posición donde queda»** (opcional): vacía, es la primera posición de cuarentena activa del almacén por código; puede ser cualquier posición activa.
2. *Dar salida o recuperar lo que está en cuarentena:* en la lista de la pestaña Daños, íconos **Dar salida** (**destino final obligatorio** y nota opcional) y **Recuperar** (hay que elegir la posición de guardado; nunca de cuarentena, recepción, cruce de plataforma ni renta). La app solo reporta; resolver se hace en la web.
3. *Consultar:* la lista filtra por estatus, origen y búsqueda libre (SKU, producto o `DAN-00012`). La fuente de datos `DAMAGE_REPORT` queda disponible para vistas, indicadores y gráficos (por causa, origen, producto o estatus).

**Validaciones (mensaje exacto y código).**
| Situación | Mensaje | HTTP |
|---|---|---|
| Sin cantidad o ≤ 0 | `La cantidad dañada debe ser mayor que 0.` | 400 |
| Sin producto | `Indique el producto dañado.` | 400 |
| Sin causa | `Indique cómo ocurrió el daño.` | 400 |
| Sin destino | `Indique si lo dañado va a cuarentena o se le da salida.` | 400 |
| Destino desconocido | `Destino desconocido: '{valor}'. Use QUARANTINE o DISCARD.` | 400 |
| Origen recibo sin recibo | `Indique el recibo del que llegó dañado.` | 400 |
| Origen almacén sin posición | `Indique la posición donde está lo dañado.` | 400 |
| Nota de más de 300 caracteres | `La nota no puede pasar de 300 caracteres.` | 400 |
| Posición indicada desactivada | `La posición {código} está desactivada.` | 400 |
| Dar salida sin destino final | `Indique a dónde va lo que sale (tirado, devuelto al proveedor, donado…).` | 400 |
| Destino final que no está en la lista | `Destino final desconocido: '{valor}'.` | 400 |
| Recuperar sin posición | `Indique la posición a la que vuelve lo recuperado.` | 400 |
| Recuperar a zona no permitida | `La posición {código} está en una zona {tipo}; lo recuperado vuelve a una posición de guardado.` | 400 |
| Más de lo que hay en la posición | `Inventario insuficiente de {sku} en {posición}: disponible {x}, solicitado {y}.` | 409 |
| El almacén no tiene posición de cuarentena | `El almacén no tiene una posición de cuarentena activa; cree una en una zona de tipo Cuarentena.` | 422 |
| Producto con serie | `Los productos con serie todavía no se reportan aquí; use un ajuste de inventario con motivo Daño.` | 422 |
| Dar salida o recuperar algo que no está en cuarentena | `Solo se resuelve un daño que está en cuarentena.` | 422 |
| Daño, recibo, producto, posición o lote inexistente | `… no encontrado.` | 404 |

**Daño declarado en la línea del recibo (2026-10-08).** Al capturar la línea de un recibo, la app y la web permiten decir *«de lo recibido, vinieron N unidades dañadas»*: cantidad dañada, **razón** (lista *Vino así*, *Accidente en el camino*, *Accidente en el almacén*, *Otra*; con *Otra* hay que escribir la razón) y **dónde quedan** (una posición — por defecto la de cuarentena si existe, si no donde queda la línea —) o **dar salida de una vez**. Las dañadas **cuentan dentro de lo recibido** (recibí 100, 10 dañadas → recibidas 100, buenas 90). Al **confirmar** el recibo, el servidor crea un reporte `DAN-00012` por línea con daño (origen *Llegó dañado*, enlazado al recibo): las unidades entran con el resto de la línea y salen de ahí hacia la posición indicada (transferencia) o se descartan (ajuste negativo, motivo Daño); la **tarea de acomodo solo cuenta lo bueno**. Si la posición indicada es la misma donde aterrizó la línea no hay movimiento: el reporte queda *En cuarentena* ahí. En la web: ficha del recibo abierto → ícono **Unidades dañadas** de la fila (y **Quitar daño**); la fila muestra «3 dañadas · Q-01» y, ya confirmado, el `DAN-…`. Productos con serie: no se declaran aquí. Si el recibo es contra aviso u orden de compra y se captura el mismo producto en varias líneas, lo dañado se suma a la línea del documento.

Validaciones de la línea (`400`, bajo el campo `damagedQty` / `damageCause` / `damageNote`):
| Situación | Mensaje | HTTP |
|---|---|---|
| Más dañadas que recibidas | `La cantidad dañada no puede ser mayor que la cantidad recibida.` | 400 |
| Más de 3 decimales | `La cantidad dañada admite hasta 3 decimales.` | 400 |
| Cantidad dañada negativa | `La cantidad dañada debe ser mayor que 0.` | 400 |
| Sin razón | `Indique cómo ocurrió el daño.` | 400 |
| Razón *Otra* sin comentario | `Escriba la razón del daño cuando la causa es Otro.` | 400 |
| Producto con serie | `Los productos con serie todavía no se reportan aquí; use un ajuste de inventario con motivo Daño.` | 400 |
| Bajar lo recibido por debajo de lo dañado | `La cantidad dañada no puede ser mayor que la cantidad recibida.` | 400 |
| Posición del daño inexistente / desactivada | `… no encontrada.` (404) / `La posición {código} está desactivada.` | 404 / 422 |

**Destino final al dar salida (cuando vienen a recogerlo).** Sacar lo dañado de cuarentena **no es un despacho** (no hay orden de salida): se registra con **Dar salida** (antes «Desechar»: la palabra no se usa porque lo que sale no necesariamente se tira), que baja el inventario con un ajuste de motivo *Daño* y pide el **destino final** de la lista editable `DamageFinalDestination`: *Tirado*, *Devuelto al proveedor*, *Donado*, *Vendido como saldo* (Sistema → Listas puede agregar o renombrar). Queda en la nota del Kárdex (`DAN-00012 · Salida: Devuelto al proveedor · …`), en la lista de Daños (columna **Destino final**) y en la fuente de datos `DAMAGE_REPORT`. **También se pregunta al darle salida de una vez**: al reportar un daño (web y app) y al declarar el daño en la línea de un recibo (web y app), «Dar salida» pide **a dónde va** antes de confirmar (en la web es obligatorio; la app ofrece los cuatro destinos de fábrica —Tirado, Devuelto al proveedor, Donado, Vendido como saldo—; los destinos que la compañía agregue a la lista se escogen en la web). El servidor acepta el reporte sin destino (aparatos con la app anterior): queda vacío = tirado. En un recibo, el destino queda en el reporte `DAN-…` que se crea al confirmar.

**Casos frecuentes.** *Llegaron 100 y 10 venían rotas:* en la línea marque 10 dañadas (recibidas 100) con su razón; al confirmar quedan 90 buenas y 10 en cuarentena. También puede recibir 90 y reportar 10 aparte con origen «Llegó dañado» (a cuarentena o dar salida). *Se cayó una tarima en A-01:* reporte con origen «Se dañó en el almacén» y la posición A-01. *Lo mandé a cuarentena y se puede vender:* en la pestaña Daños, **Recuperar** a una posición de guardado. *Crear la zona de cuarentena:* Almacén → Posiciones → zona de tipo Cuarentena con al menos una posición.

## 5. Tareas de almacén: cola unificada, putaway dirigido y reabasto

Qué hace: una cola única de tareas por tipo (`PUTAWAY`, `REPLENISH`, `COUNT`, `CROSSDOCK`, y los tipos `PICK`/
`PACK`/`LOAD` que este lote no completa desde aquí). Cada tipo con handler declara su propio permiso y si se
completa desde esta pantalla o desde la suya (`COUNT` solo se completa reconciliando el conteo). El putaway
sugiere una posición según reglas de consolidación y una aproximación de rotación (alta/baja) por las salidas de
los últimos 30 días. El reabasto (bajo demanda) mueve inventario de `RESERVE` a la posición preferida de picking
cuando su disponible cae bajo el mínimo.

Quién puede: `inventory.view` (listar, ficha, sugerencias de putaway, e iniciar/completar junto con el permiso del
handler del tipo); `warehouse.manage` (asignar y cancelar); `warehouse.pick` (correr el reabasto). El permiso para
iniciar/completar depende del tipo: `PUTAWAY` → `warehouse.receive`, `REPLENISH` → `warehouse.pick`, `COUNT` →
`warehouse.count`, `CROSSDOCK` → `warehouse.crossdock`. Módulo **WMS_LOTSERIAL**.

Cómo se usa:
- `GET /api/v1/warehouse-tasks?warehousePublicId=&types=&status=&assignedToMe=&assignedUserId=&includeClosed=`
  — orden de la cola: prioridad ascendente, luego más antigua primero.
- `GET /api/v1/warehouse-tasks/putaway-suggestions?taskId=` o `?productPublicId=&warehousePublicId=&lotId=&
  quantity=&fromBinId=`.
- `POST /api/v1/warehouse-tasks/{id}/assign` — `{ "userId": 12 }` (null desasigna).
- `POST /api/v1/warehouse-tasks/{id}/start`.
- `POST /api/v1/warehouse-tasks/{id}/complete` — `{ "toBinId": 8, "quantity": 5, "serialNumbers": [...] }` (todo
  opcional: por defecto el destino/cantidad de la tarea).
- `POST /api/v1/warehouse-tasks/{id}/cancel` — solo `PUTAWAY`/`REPLENISH`.
- `POST /api/v1/warehouse-tasks/replenishment/run` — `{ "warehousePublicId": "..." }` (o el único activo).

Lote 13 (pantalla): en la aplicación web ya no hay una cola única de tareas. Cada tipo se trabaja en la pantalla a la que
pertenece: `PUTAWAY` en Recibo (pestaña "Acomodo pendiente" y el detalle del recibo), `REPLENISH` en Recolección y empaque
(pestaña "Reabasto"), `COUNT` en Conteo cíclico y `CROSSDOCK` en Cruce de plataforma. En todas, las acciones de cada fila son íconos
con tooltip: Asignar, Iniciar, Completar y Cancelar. Los permisos y endpoints de arriba no cambian. Ver
[F6 — Tareas de almacén](frontend/f6-almacen-e-inventario.md#tareas-de-almacén).

**Detalle de una tarea de acomodo repartido (2026-10-07).** La tarea guarda una sola posición destino, pero un acomodo repartido (la cantidad por posición del aparato o `POST /warehouse-tasks/{id}/distribute`) movió el inventario a varias. `WarehouseTaskDto.moves` trae **una línea por posición** tomada del ledger (`transactionId`, `fromBinCode`, `toBinCode`, `quantity`, `lotNumber`, `atUtc`); vacío mientras la tarea no mueva nada. En la lista de tareas y en el detalle del recibo la columna «De → a» dice **«R1 → 5 posiciones»** y debajo cada posición con su cantidad (`01-E-03 · 20, 01-E-04 · 20…`); con una sola posición se ve «De → a» como siempre.

**Acomodo pendiente en los almacenes directos (Lote 16).** Un recibo **directo a posición** (sección 4.1) no genera tareas `PUTAWAY`: la mercancía entra a su posición destino al
confirmar y el recibo pasa a Acomodado. Por eso, en un almacén directo, la pestaña "Acomodo pendiente" solo muestra (a) los recibos **anteriores al cambio de modo** que seguían con tareas,
(b) los recibos abiertos que se pasaron a "Con acomodo" y (c) los que tuvieron **cruce de plataforma**. Las tareas que ya existían **siguen** su curso. `GET /api/v1/warehouse-tasks/putaway-suggestions`
respeta ahora el **cupo en unidades** de la posición (salta donde no cabe) y trae `maxCapacityQty` y `freeQty` (`cupo − existencia`; `null` sin cupo). La pantalla avisa cuando el almacén filtrado es
directo.

### Validaciones

| Campo / caso | Mensaje exacto | HTTP |
|---|---|---|
| Tipo sin handler (`PICK`, `PACK`, `LOAD`) | `Las tareas de tipo {tipo} no se completan desde la cola.` | 422 |
| Tarea ya cerrada | `La tarea ya fue completada o cancelada.` | 422 |
| Tarea ya en proceso (al iniciar de nuevo) | `La tarea ya está en proceso.` | 422 |
| Asignado no es miembro activo | `El usuario no es miembro activo de la compañía.` | 400 |
| Cantidad a completar > la de la tarea | `La cantidad excede la de la tarea.` | 400 |
| Cantidad ≤ 0 / con más de 3 decimales | `La cantidad debe ser mayor que cero.` / `La cantidad admite como máximo 3 decimales.` | 400 |
| Sin posición de destino | `Indique la posición de destino.` | 400 |
| Destino igual al origen | `La posición de destino debe ser distinta de la de origen.` | 400 |
| Tarea sin posición de origen | `La tarea no tiene posición de origen; no se puede completar.` | 422 |
| Tarea sin cantidad | `La tarea no tiene cantidad; no se puede completar desde la cola.` | 422 |
| Producto con serie: cantidad no entera | `En productos con serie la cantidad debe ser entera.` | 400 |
| Series capturadas ≠ cantidad | `Indique exactamente {n} número(s) de serie.` | 400 |
| Serie repetida / de otra tarea | `Hay números de serie repetidos.` / `La tarea es de una serie específica; no indique otras series.` | 400 |
| `COUNT` completada desde la cola | `Las tareas de conteo se completan desde Conteo cíclico.` | 422 |
| Cancelar un tipo que no es `PUTAWAY`/`REPLENISH` | `Las tareas de tipo {tipo} se cancelan desde su pantalla, no desde la cola.` | 422 |
| Iniciar/completar sin el permiso del handler | `Falta el permiso '{warehouse.receive\|warehouse.pick\|warehouse.count\|warehouse.crossdock}'.` | 403 |
| Tarea de otro tenant o inexistente | `Almacén no encontrado.` (si el filtro de almacén no existe) o 404 genérico de la tarea | 404 |

### Estatus y transiciones

`WarehouseTaskStatus`: **PENDING** (inicial) → **IN_PROGRESS** → **DONE**; **CANCELLED** (lateral desde `PENDING`/
`IN_PROGRESS`, solo `PUTAWAY`/`REPLENISH` desde la cola). Completar por menos de lo pedido dentro dado en la tarea
deja un remanente como **tarea nueva** con el mismo `Ref` (mismo recibo/plan de origen). Efecto
`WarehouseTaskStatusEffect`: cuando la última `PUTAWAY` con `Ref RECEIPT` de un recibo llega a `DONE` o
`CANCELLED`, el recibo pasa `RECEIVED` o `RECEIVED_VARIANCE` → `PUTAWAY` (ver sección 4).

Reabasto: idempotente por almacén — una segunda corrida no crea tareas nuevas si ya hay una `REPLENISH` abierta
hacia la misma posición (`skippedWithOpenTask`), si no hay reserva disponible (`skippedNoReserve` — informativo, no
aparece como error) o si el disponible ya no está bajo el mínimo.

---

### 5.y Posición sugerida prellenada en la tarea de acomodo (Lote 271)

**Qué hace (pedido de Luis).** Cada tarea de acomodo abierta trae la posición que la web y la pistola **prellenan**: `suggestedBinId`, `suggestedBinCode` y `suggestedBy` en `GET /api/v1/warehouse-tasks` y `GET /api/v1/warehouse-tasks/{id}` (campos opcionales al final de la tarea; las tareas cerradas y las de otros tipos no los traen). Quién puede: lo mismo que ver la cola (`inventory.view`). El operario puede cambiarla o confirmarla; completar sigue igual (`POST /warehouse-tasks/{id}/complete`).

| `suggestedBy` | De dónde sale | Condiciones |
|---|---|---|
| `PREFERRED` | La **posición preferida** del producto (ficha del producto, almacén y posición preferidos) | La posición es de ese almacén y está activa (ella y su zona) |
| `LAST` | La **última posición** donde se acomodó ese producto en ese almacén (el movimiento más reciente de una tarea de acomodo) | Solo si no hay preferida usable; la posición está activa (ella y su zona) |
| (vacío) | Nada | Sin preferida ni acomodos anteriores: no se prellena nada |

- El cupo de la posición no la descarta: en el acomodo el cupo solo avisa, no bloquea (si no cabe, la pantalla avisa como siempre).
- Es aparte de las «posiciones sugeridas» del acomodo dirigido (`GET /warehouse-tasks/putaway-suggestions`), que siguen igual en la lista de la web.
- En la web (Completar tarea) la posición destino viene escogida y debajo dice «Sugerida: preferida (A-01). Puede cambiarla o escanear otra.» o «Sugerida: última usada (…)». En la pistola, ver el capítulo [09 §5](09-app-almacen.md#5-acomodar).

![Completar una tarea de acomodo con la posición sugerida prellenada](frontend/img/l271-web-acomodo-sugerida.png)

## 6. Conteo cíclico (modo informado)

Qué hace: toma una foto del sistema (saldo en mano por posición/producto/lote), captura lo contado (cantidad o
números de serie) y, al **confirmar**, ajusta contra el **saldo actual bloqueado** (no contra la foto): si el saldo
se movió desde que se tomó la foto, la línea queda marcada `systemQtyChanged` para revisión, pero el ajuste sigue
siendo correcto porque se calcula sobre el saldo real en ese instante. Desde el Lote 14:

- **Confirmar es un solo paso.** "Confirmar conteo y ajustar" lleva un conteo **Pendiente** (o **Contado**) directo a su estatus final:
  **Concordancia** si no hubo nada que ajustar, o **Diferencia** si se asentó al menos un movimiento.
- **"Conteo de lo cambiado".** Crea de una vez un conteo por cada posición que tuvo movimientos en una ventana de tiempo.
- La lista de conteos trae **el total** (ya no se corta en 200) y cada conteo dice su posición, su zona, su origen y a quién está asignado.

Quién puede (módulo **WMS_LOTSERIAL**):

| Acción | Permiso |
|---|---|
| Ver la lista y la ficha (a ciegas sin `warehouse.count`, ver el Lote 8A más abajo) | `inventory.view` |
| Alta manual, captura, agregar lo encontrado y terminar (conteo a ciegas de la app) | `warehouse.count.capture` (lo tiene implícito quien tiene `warehouse.count`) |
| **Confirmar** (reconciliar), refrescar la foto, eliminar, y **"Conteo de lo cambiado"** (vista previa y alta) | `warehouse.count` |
| Asignar el conteo a un usuario (`POST /api/v1/warehouse-tasks/{taskId}/assign`) | `warehouse.manage` |

"Lo cambiado" pide `warehouse.count` y no `warehouse.count.capture` porque crea muchos conteos de una vez. La web pide además
`admin.users` para listar a quién asignar.

Cómo se usa:
- `GET /api/v1/cycle-counts?warehousePublicIds=&status=&from=&to=&binIds=&productPublicIds=&categoryIds=&search=` — los 200 más
  recientes (se conserva por compatibilidad; **`from` y `to` son días locales de Puerto Rico** desde el Lote 14).
- `GET /api/v1/cycle-counts/page?…&zoneIds=&origins=&skip=&take=` — **la página con el total**: mismos filtros, más `zoneIds` (alguna
  línea en esas zonas) y `origins` (`MANUAL` "Selección", `CHANGES` "Lo cambiado"; `MANUAL` incluye los conteos anteriores al Lote 14, que
  no tenían origen). `take` de 1 a 200 (50 por defecto; fuera de rango se ajusta, no da error). Los más recientes primero. `status` acepta `OPEN`, `COUNTED`, `RECONCILED` y `RECONCILED_VARIANCE`, uno o
  varios. Cada fila trae `binCount` (posiciones distintas) y, si el conteo es de **una** posición, `binCode` y `zoneCode`; `originCode` y
  `origin`; la ventana `changesFromUtc` y `changesToUtc` (solo "lo cambiado"); `taskId` (la tarea COUNT, para asignarla) y
  `assignedToName`. Respuesta: `{ total, skip, take, items }`.
- `POST /api/v1/cycle-counts` — `{ "warehousePublicId": "...", "zoneIds": [...], "binIds": [...] }` (todo
  opcional: sin filtros toma todo el saldo en mano del almacén). Máximo 1000 líneas. Origen `MANUAL`.
  **`resumeOpen` (2026-10-07, lo usa la app):** con **una sola** posición en `binIds` y `resumeOpen: true`, si esa posición ya tiene un conteo **abierto** (Pendiente) cuyas líneas son todas de esa posición
  (no el de varias posiciones ni el de por producto), se **devuelve ese conteo** con `resumed: true` en vez de crear otro; si tiene asignado a otra persona → 409
  `Esa posición la está contando {Nombre} ({CC-#####}).`; si no tiene asignado, queda asignado a quien lo retoma. Cada línea trae ahora `checkState` (MATCH | RECOUNT | FINAL | null) para que el aparato sepa cuáles
  ya se verificaron. Sin `resumeOpen` (la web) todo sigue igual.
- `GET /api/v1/cycle-counts/{id}` — ficha en modo informado (foto, contado, diferencia informativa, series
  esperadas/contadas, saldo actual). Cada línea trae ahora `barcode` (el código de barras del producto, que el escáner de la web usa para
  llegar a la línea; no revela lo esperado, así que también llega a ciegas).
- `PUT /api/v1/cycle-counts/{id}/lines` — captura por línea (`countedQty` en NONE/LOT, `serialNumbers` en SERIAL).
- `POST /api/v1/cycle-counts/{id}/lines` — línea agregada a mano (lo encontrado sin foto previa).
- `POST /api/v1/cycle-counts/{id}/finish` — `OPEN → COUNTED`, exige todas las líneas capturadas (lo usa la app de almacén a ciegas).
- `POST /api/v1/cycle-counts/{id}/refresh` — re-fotografía las líneas con foto vieja y borra su captura.
- `POST /api/v1/cycle-counts/{id}/reconcile` — **"Confirmar conteo y ajustar"**: desde `OPEN` o `COUNTED`, asienta los ajustes y pasa a
  `RECONCILED_VARIANCE` ("Diferencia") o `RECONCILED` ("Concordancia").
- `DELETE /api/v1/cycle-counts/{id}` — solo `OPEN`. Cancela su tarea COUNT (`CANCELLED`, con fecha de cierre: deja de sumar antigüedad y el aparato la borra en su siguiente sincronización).

### Conteo de lo cambiado

Crea **un conteo Pendiente por cada posición** del almacén con movimientos en una ventana de tiempo, cada uno con su tarea COUNT y con
origen `CHANGES` ("Lo cambiado").

- `GET /api/v1/cycle-counts/changes-preview?warehousePublicId=&fromUtc=&toUtc=&zoneIds=&includeEmpty=` — vista previa: lo mismo que haría el
  alta, **sin escribir nada**.
- `POST /api/v1/cycle-counts/from-changes` — `{ "warehousePublicId": "...", "fromUtc": "2026-09-30T04:00:00Z", "toUtc": null,
  "zoneIds": [ … ], "includeEmpty": true }`. Todo es opcional: sin almacén se usa el único activo; sin fechas, la ventana por defecto; sin
  zonas, todo el almacén; `includeEmpty` es `true` por defecto.

Reglas (decisiones del dueño D2, D3 y D4):

| Regla | Detalle |
|---|---|
| Ventana por defecto | Desde el `changesToUtc` del último "lo cambiado" **de ese almacén**; **la primera vez, desde las 00:00 de hoy en hora de Puerto Rico**; hasta ahora. Las fechas se pueden cambiar antes de crear. "Hasta" no pasa de ahora y el rango no pasa de **31 días** (si la última generación es más vieja, la ventana empieza 31 días atrás) |
| Qué movimientos cuentan | Los que tocan el almacén, de cualquiera de los dos lados, **sin los que salen de un conteo** (un conteo no genera otro conteo) |
| Qué se cuenta en una posición | **Todo lo que hay en ella** (saldo mayor que cero) y, con `includeEmpty`, las claves que se movieron en la ventana y hoy están en cero (`SystemQty` 0, para confirmar que de verdad está vacía) |
| Qué posiciones se saltan | Las **inactivas** y las que ya tienen un conteo **Pendiente o Contado**. La vista previa dice cuántas de cada tipo, y cuántas no tienen nada que contar |
| Tope | **200 posiciones por vez.** Con más, no se crea nada y se piden fechas o zonas más cortas |
| Todo o nada | Todo se crea en **una sola transacción**: si algo falla, no queda ningún conteo a medias. Medido en la demo: 120 posiciones en 1,5 segundos |

La vista previa devuelve `fromUtc`, `toUtc`, `movements`, `positions` (los conteos que se crearían), `positionsWithOpenCount`,
`positionsInactive`, `positionsEmpty`, `lines`, `maxPositions`, `lastChangesToUtc` (la generación anterior; nulo la primera vez) y
**`problem`**: el mensaje exacto con el que el alta respondería 400 (nulo si se puede crear). El alta devuelve `{ window, counts }`, la
ventana usada y los conteos creados.

### Validaciones

| Campo / caso | Mensaje exacto | HTTP |
|---|---|---|
| Más de 1000 líneas seleccionadas | `El conteo admite como máximo 1000 líneas; acote los filtros.` | 400 |
| Filtros sin inventario en mano | `Los filtros no seleccionan inventario en mano para contar; amplíe los filtros o agregue líneas a mano.` | 400 |
| Conteo ya confirmado (Concordancia o Diferencia): editar, capturar, terminar, refrescar, agregar una línea, confirmar otra vez o eliminar | `El conteo ya fue reconciliado; solo se consulta.` | 422 |
| Terminar un conteo que ya está Contado | `El conteo ya se terminó; puede corregir la captura o reconciliarlo.` | 422 |
| Conteo sin líneas (terminar o confirmar) | `El conteo no tiene líneas.` | 422 |
| Producto con serie: cantidad suelta en vez de series | `En productos con serie se capturan los números de serie, no la cantidad.` | 400 |
| Producto sin serie con series capturadas | `El producto {sku} no se controla por serie; no capture números de serie.` | 400 |
| Línea repetida (posición, producto, lote) | `Esa posición, producto y lote ya están en el conteo.` | 409 |
| Cantidad contada negativa | `La cantidad contada no puede ser negativa.` | 400 |
| Terminar o confirmar sin todas las líneas capturadas | `Faltan {n} línea(s) por contar.` | 422 |
| Confirmar con lo contado < lo reservado | `El conteo de {sku} en {bin} ({contado}) es menor que lo reservado ({reservado}); libere la reserva antes de reconciliar.` (sin escribir nada) | 409 |
| `rowVersion` que ya no es el vigente | `El registro fue modificado por otro usuario; recargue e intente de nuevo.` | 409 |
| Eliminar un conteo ya Contado | `Solo se elimina un conteo abierto; este ya se terminó de contar.` | 422 |
| Almacén inactivo (alta y "lo cambiado") | `El almacén está inactivo.` | 422 |
| Con más de un almacén activo, sin indicar cuál | `Indique el almacén: la compañía tiene más de uno.` | 400 |
| Zona o posición que no es del almacén | `Zona no encontrada.` / `Posición no encontrada.` | 404 |
| Serie capturada en dos líneas del mismo conteo | `La serie {s} está capturada en más de una línea del conteo.` | 409 |
| Completar la tarea `COUNT` desde la cola | `Las tareas de conteo se completan desde Conteo cíclico.` | 422 |
| "Lo cambiado": `desde` posterior a `hasta` (`errors.fromUtc`) | `La fecha 'desde' no puede ser posterior a la fecha 'hasta'.` | 400 |
| "Lo cambiado": rango de más de 31 días (`errors.fromUtc`) | `El rango de "lo cambiado" admite como máximo 31 días.` | 400 |
| "Lo cambiado": ninguna posición activa con movimientos (`errors.filters`) | `No hubo movimientos en {almacén} entre {desde} y {hasta}; no hay posiciones que contar.` (fechas y horas locales, `dd/MM/aaaa HH:mm`) | 400 |
| "Lo cambiado": todas las posiciones ya tienen un conteo Pendiente o Contado (`errors.filters`) | `Las {n} posiciones con cambios ya tienen un conteo pendiente.` | 400 |
| "Lo cambiado": más de 200 posiciones (`errors.filters`) | `Hay {n} posiciones con cambios; se generan como máximo 200 a la vez. Acote el rango de fechas o las zonas.` | 400 |

En "lo cambiado", si las posiciones que quedan no tienen nada que contar, el alta responde con el mismo mensaje de "Los filtros no
seleccionan inventario en mano…" (`errors.filters`, 400).

Mensajes que solo se ven en la pantalla (no hay HTTP): `Ese código no está en este conteo. Use "Agregar lo encontrado" si el producto
está en la posición.`, `{n} líneas coinciden: elija la posición y el lote.`, `Hay cantidades que no se pudieron guardar; corríjalas antes de
confirmar.`, `Elija el almacén.` (en "Conteo de lo cambiado"), `El conteo ya fue confirmado; solo se consulta.` y `La web no confirma
conteos a ciegas.` (las razones por las que el botón **Confirmar conteo y ajustar** está deshabilitado, junto con `Faltan {n} línea(s) por
contar.` y `El conteo no tiene líneas.`).

### Estatus y transiciones

`CycleCountStatus`: **Pendiente** (`OPEN`, inicial) → **Contado** (`COUNTED`, solo cuando se cuenta a ciegas) → **Concordancia**
(`RECONCILED`) o **Diferencia** (`RECONCILED_VARIANCE`), los dos terminales. Desde Pendiente también se llega directo a Concordancia o
Diferencia (D8). Las etiquetas "Pendiente" y "Concordancia" reemplazan a "Abierto" y "Reconciliado" de antes; los conteos ya cerrados
con algún ajuste pasaron a **Diferencia** (con una fila de historial "Lote 14: conteo con diferencia.").

- **Concordancia**: al confirmar no se asentó ningún movimiento (lo contado coincide con el saldo actual en todas las líneas).
- **Diferencia**: al confirmar se asentó **al menos un movimiento** (un ajuste `COUNT_VARIANCE` o, en productos con serie, una baja, un alta
  o una transferencia). No significa lo mismo que una línea con varianza contra la foto: si el saldo cambió desde la foto y lo contado
  coincide con el saldo actual, no hay movimiento y el conteo queda en Concordancia.

| De → a | Quién | Qué valida | Efectos |
|---|---|---|---|
| (nuevo) → Pendiente | `warehouse.count.capture` (alta manual) o `warehouse.count` ("lo cambiado") | Almacén activo; a lo sumo 1000 líneas por conteo; en "lo cambiado", hasta 200 posiciones | Se toma la foto de cada línea; se crea una tarea COUNT por conteo; el origen queda en `MANUAL` o `CHANGES` |
| Pendiente → Contado | `warehouse.count.capture` (`POST /finish`; la app a ciegas) | Todas las líneas capturadas y al menos una línea | Solo cambia el estatus; la web no usa este paso |
| Pendiente o Contado → Concordancia | `warehouse.count` (`POST /reconcile`) | Todas las líneas contadas; lo contado no puede ser menor que lo reservado; una serie no puede estar en dos líneas; `rowVersion` vigente | No se asienta ningún movimiento; se guardan el saldo al confirmar por línea, la fecha y el usuario; la tarea COUNT pasa a `DONE` |
| Pendiente o Contado → Diferencia | `warehouse.count` (`POST /reconcile`) | Las mismas | Se asientan los ajustes `COUNT_VARIANCE` (contado − saldo actual) ligados al conteo, con su movimiento en el Kárdex; cada línea queda con su ajuste; la tarea COUNT pasa a `DONE`; el indicador "Conteos con diferencia" y el evento de Actividad `COUNT_RECONCILED` lo toman |

Qué queda bloqueado en cada estatus:

| Estatus | Se puede | No se puede |
|---|---|---|
| Pendiente | Capturar, agregar lo encontrado, refrescar la foto, terminar, confirmar, eliminar, asignar | — |
| Contado | Capturar, agregar lo encontrado, refrescar, confirmar | Terminar otra vez (422 "El conteo ya se terminó; puede corregir la captura o reconciliarlo.") y eliminar (422) |
| Concordancia, Diferencia | Consultar y ver el historial | Cualquier cambio (422 "El conteo ya fue reconciliado; solo se consulta.") |

Mientras un conteo está Pendiente o Contado, **su posición está ocupada**: "lo cambiado" la salta. Eliminar (`DELETE`, solo `OPEN`) cancela
su tarea `COUNT`.

### Lote 8A — conteo a ciegas (app de almacén)

El almacenista cuenta **sin ver lo esperado** y la confirmación se hace en la web con `warehouse.count`.

- Permiso nuevo `warehouse.count.capture` (categoría WAREHOUSE, "Capturar conteo (a ciegas)"): alta
  (`POST /api/v1/cycle-counts`), captura por línea (`PUT .../lines`), captura en lote (`PUT .../lines/batch`),
  agregar lo encontrado (`POST .../lines`) y terminar (`POST .../finish`). Quien tiene `warehouse.count` lo tiene
  implícito (los roles propios que ya contaban no pierden nada); el Operador de almacén lo trae en su plantilla.
- Refrescar, **confirmar** y eliminar siguen exigiendo `warehouse.count` (sin él: 403 `Falta el permiso ...`).
- Ficha y respuestas a ciegas: quien no tiene `warehouse.count` recibe `isBlind = true` y las cantidades esperadas
  de las líneas en `null` (`systemQty`, `varianceQty`, `currentQty`, `reconciledSystemQty`, `adjustedQty`;
  `expectedSerials` vacío), tanto en `GET /api/v1/cycle-counts/{id}` como en la respuesta de alta, captura y
  terminar. `onlyVariance` se ignora a ciegas.
- Solo lectura (`inventory.view` sin `warehouse.count.capture`) ve la ficha a ciegas pero no captura (403).
- A ciegas, el encabezado tampoco revela lo esperado: `count.varianceLines` y `count.netVariance` llegan en `null` en la
  ficha, en las respuestas de alta, captura, captura en lote y terminar, y en la lista `GET /api/v1/cycle-counts` y
  `GET /api/v1/cycle-counts/page` (con lo contado permitirían deducir lo esperado). Con `warehouse.count` nunca son `null`.
- En la web (Almacén → Conteo cíclico) esto cambia lo que ven los roles sin `warehouse.count` (Solo lectura,
  Facturación): la columna "Diferencia neta" ya no se muestra, porque el API ya no la envía. Antes veían la diferencia
  real. En la ficha, un valor `null` se pinta como "—", nunca como 0. **La web no confirma conteos a ciegas**: el botón queda
  deshabilitado con "La web no confirma conteos a ciegas.".
- Sincronización del aparato (`/api/v1/sync/*`, módulo WMS_LOTSERIAL, `inventory.view`): `GET /api/v1/sync/purchase-orders`
  exige además el módulo **PURCHASING** y `purchasing.view`, igual que `/api/v1/purchase-orders` (sin el permiso 403;
  con el módulo apagado 403 `El módulo 'PURCHASING' no está habilitado para esta compañía.`).

### Lote 21 — Conteo por producto, corrección del supervisor, vista previa, cierre en bloque y posiciones provisionales

Las posiciones del almacén no siempre están bien etiquetadas, así que además de contar **por posición** se cuenta **por producto**: se
escanea el producto, el sistema lista las posiciones donde dice que hay existencia y quien cuenta anota lo que encuentra en cada una.
El supervisor revisa en la web lo contado, corrige si hace falta, ve el efecto antes de confirmar y cierra de una vez los conteos que
cuadran. Lo que **no** cambia: la unidad del conteo sigue siendo la línea (posición × producto × lote); el ajuste se calcula contra el saldo
**actual** al confirmar y se asienta por el ledger; confirmar sigue siendo todo o nada y exige `warehouse.count`; quién ve las cantidades
del sistema sigue dependiendo del permiso de quien consulta (conteo a ciegas sin `warehouse.count`).

Quién puede (módulo **WMS_LOTSERIAL**):

| Acción | Endpoint | Permiso |
|---|---|---|
| Crear un conteo por producto | `POST /api/v1/cycle-counts` con `productPublicIds` (sin `binIds` ni `zoneIds`); con `allowEmpty: true` y un solo producto también si no tiene existencia | `warehouse.count.capture` |
| Capturar, recapturar o **corregir** una línea | `PUT /api/v1/cycle-counts/{id}/lines` y `.../lines/batch` | `warehouse.count.capture` |
| Crear una **posición provisional** desde el conteo | `POST /api/v1/cycle-counts/{id}/bins` | `warehouse.count.capture` |
| **Vista previa** de la reconciliación | `GET /api/v1/cycle-counts/{id}/reconcile-preview` | `warehouse.count` |
| Lista **Por revisar** | `GET /api/v1/cycle-counts/review` | `warehouse.count` |
| **Cerrar los que cuadran** | `POST /api/v1/cycle-counts/reconcile-matching` | `warehouse.count` |
| **Confirmar** una posición provisional | `POST /api/v1/warehouses/{publicId}/bins/{binId}/confirm-provisional` | `warehouse.manage` |
| Ver las posiciones provisionales | `GET /api/v1/warehouses/{publicId}/bins?isProvisional=true` | `inventory.view` |

**Conteo por producto.** Se crea con el almacén y los productos; el servidor arma una línea por cada posición y lote con existencia del
producto (el origen del conteo queda en `PRODUCT`, "Por producto"; con posiciones o zonas indicadas sigue siendo `MANUAL`). Cada línea trae
la posición (`binId`, `binCode`, `zoneCode`), el lote (`lotId`, `lotNumber`), el tipo de seguimiento (`trackingTypeCode`: `NONE`, `LOT` o
`SERIAL`) y el código de barras del producto. Un producto sin existencia en ninguna posición responde 400 con el mensaje de "los filtros
no seleccionan inventario", **salvo** que la solicitud lleve `allowEmpty: true` con **exactamente un producto** (sin `binIds`, `zoneIds` ni
`categoryIds`): entonces el conteo se crea **vacío** (origen `PRODUCT`, sin líneas, con su tarea COUNT) para registrar lo hallado donde el
sistema no tenía nada (así lo abre la app de almacén). Un conteo vacío acepta líneas nuevas (`PUT .../lines/batch` y `POST .../lines`, con
`binId` + producto + lote si lo lleva, también en una posición provisional), se puede borrar mientras esté abierto, no aparece en "Por
revisar" hasta tener líneas y **no se puede terminar ni reconciliar mientras siga vacío** (`El conteo no tiene líneas.`, 422). Con
`allowEmpty: false` (por defecto) nada cambia, y si el producto sí tiene existencia `allowEmpty` no cambia el resultado. Lo hallado donde el sistema no tenía nada se agrega como línea nueva (`PUT .../lines/batch` con `binId`,
`productPublicId` y, si el producto lleva lote, `lotId` o `lot.number`). Los productos con serie se cuentan por número de serie (la app
de almacén todavía no los captura; el servidor sí los admite).

**Captura original y corrección.** Cada línea guarda lo que se contó originalmente y quién y cuándo (`capturedQty`, `capturedByName`,
`capturedAtUtc`) y, si alguien la cambió después, quién y cuándo (`correctedByName`, `correctedAtUtc`, `wasCorrected`). `countedQty`
es siempre el valor **vigente**, el que se reconcilia. Reglas:

- La **primera captura** de una línea fija lo capturado originalmente.
- La **misma persona** puede volver a capturar mientras el conteo está **Pendiente**: reemplaza su captura (no es una corrección).
- Cualquier cambio hecho por **otra persona**, o por cualquiera una vez que el conteo está **Contado**, es una **corrección**: `countedQty`
  toma el valor nuevo, lo capturado originalmente se conserva y se anota quién corrigió y cuándo.
- Si el valor corregido vuelve a ser igual al capturado, la corrección se borra. Mandar otra vez el mismo valor no cambia nada.
- **Una línea corregida queda protegida** (decisión del dueño, 2026-10-03): solo quien la corrigió, o cualquier persona con `warehouse.count`,
  puede volver a cambiarla (sigue siendo una corrección y actualiza quién y cuándo). Cualquier otra persona con solo `warehouse.count.capture`
  (incluido el operario que la capturó originalmente) recibe **409** `La línea ya fue corregida por el supervisor; no se puede volver a capturar.`
  y la corrección no se toca. Reenviar el mismo valor vigente no cambia nada y no se rechaza. En la captura en lote
  (`PUT .../lines/batch`) las líneas corregidas **se omiten** y **las libres se guardan** (decisión del dueño, segundo bloque,
  2026-10-03): la respuesta es **200** con el conteo ya actualizado y un campo extra `skippedLines` (vacío/ausente si no se omitió
  ninguna) con, por cada línea omitida, `lineId`, `binCode`, `sku`, `lotNumber`, `sentQty` (lo que se mandó), `currentQty` (el valor
  vigente: el que dejó el supervisor; **nunca** la cantidad esperada, también a ciegas), `reasonCode` = `CORRECTED_BY_SUPERVISOR` y
  `message` = `La línea ya fue corregida por el supervisor; no se puede volver a capturar.` Si una línea libre del lote trae un error de
  validación (400), no se guarda nada del lote, como en toda captura. Solo cuando **todas** las líneas del lote están corregidas (no se
  pudo guardar nada) responde **409** `La línea ya fue corregida por el supervisor; no se puede volver a capturar. Renglón(es) del lote:
  2 (SKU-1). No se guardó nada.` (la lista trae el número de renglón, 1 es el primero, y el SKU). Reenviar el valor vigente de una línea
  corregida no cambia nada y no cuenta como omitida; quien corrigió y quien tiene `warehouse.count` siguen pudiendo. La captura de UNA
  línea (`PUT .../lines`) y agregar una línea no cambian: la línea corregida sigue dando 409. Las líneas sin corrección se recapturan como
  siempre. Al terminar el conteo (Contado) la regla es la misma.
- Borrar la captura (sin cantidad ni series) devuelve la línea a pendiente y borra también su evidencia.
- Una corrección **no es un ajuste ni una transferencia** y no mueve inventario: solo cambia la cantidad que se reconcilia. Toda captura y
  corrección queda en la bitácora de cambios (entidad `CYCLE_COUNT`).
- La evidencia llega también a quien consulta a ciegas: no revela lo que dice el sistema (`systemQty`, `currentQty` y los demás siguen en `null`).
- Al confirmar, el motivo del movimiento de una línea corregida lleva la evidencia, por ejemplo: `Conteo CC-00001 · contó 3 (Ana Pérez,
  2026-10-03 14:05) · corregido de 3 a 5 por Beto Ruiz (2026-10-03 15:00)` (fechas en la hora de la compañía; sin corrección el motivo es
  el de siempre, `Conteo CC-00001`).

**Vista previa de la reconciliación.** Calcula, con el mismo código que reconcilia y **sin escribir ni bloquear**, lo que pasaría si se
confirmara ahora. Por línea: posición y zona, producto, lote, existencia **actual** (`currentQty`) y reservada (`reservedQty`), lo
contado con su evidencia, el ajuste que se asentaría (`adjustmentQty`, con signo), el saldo resultante (`resultingQty`), cuántos
movimientos generaría, `systemQtyChanged` (la existencia se movió desde la foto) y el error que daría la confirmación (`error`: contado
menor que lo reservado). En productos con serie trae el plan: `serials.removals` (bajas), `serials.additions` (altas) y `serials.transfers`
(traslados). Las líneas sin contar salen con `isPending = true` (son un dato, no un error). Totales (`totals`): líneas, pendientes, con
diferencia, movimientos, líneas con error, `matches` y el estatus en que terminaría (`resultStatusCode`: `RECONCILED` o
`RECONCILED_VARIANCE`; `null` si todavía no se puede confirmar). **`matches` = el conteo cuadra**: tiene líneas, ninguna pendiente, ninguna con
error y contra la existencia actual no asentaría ningún movimiento. Un conteo ya confirmado no tiene vista previa (422).

**Por revisar.** La lista de conteos **Contados** (con `includeOpen=true`, también los Pendientes con todas sus líneas capturadas), más
recientes primero. Por conteo trae el encabezado y: quién contó (`countedByUserId`, `countedByName`; quien capturó más líneas, y
`countedByCount` personas en total), el primer producto por SKU (`firstProductSku`, `firstProductName`) y cuántos más (`otherProducts`),
`positions`, `lines`, `pendingLines`, `differingLines` (líneas que asentarían algo contra la existencia **actual**), `errorLines`, `movements`,
`correctedLines` y `matches`. Filtros: `warehousePublicId`, `countedByUserId`, `search` (número, SKU o nombre), `skip` y `take` (1 a 200, por
defecto 50). Se calcula por lotes (una consulta de líneas, saldos, productos y usuarios para toda la página).

**Cerrar los que cuadran.** `POST /api/v1/cycle-counts/reconcile-matching` con `warehousePublicId`, `ids`, `comment` e `includeOpen`
(todos opcionales). Mira los conteos Contados (o los indicados en `ids`) y **confirma solo los que cuadran**: terminan en
**Concordancia** sin asentar ningún movimiento, cada uno en su propia transacción y comprobando otra vez con los saldos bloqueados. "Cuadra"
se mide contra la existencia **actual**: una línea que se movió desde la foto y ahora asentaría algo **no** se cierra sola. Responde
`examined`, `closed` (`id`, `number`, `statusCode`, `lines`), `skipped` y `truncated`. Cada omitido trae `reasonCode`, `reason` (texto en
español) y `count`:

| `reasonCode` | Significa | `count` |
|---|---|---|
| `WouldPost` | Asentaría movimientos: queda para revisar | movimientos |
| `Errors` | Alguna línea daría error al confirmar (contado menor que lo reservado, serie repetida) | líneas con error |
| `Pending` | Tiene líneas sin contar | líneas pendientes |
| `Stale` | Cuadraba al mirarlo pero la existencia cambió antes de cerrarlo | — |
| `NotCounted` | Está Pendiente y no se pidió `includeOpen` (solo con `ids`) | — |
| `AlreadyReconciled` | Ya estaba confirmado | — |
| `NotFound` | El id no existe o no es de la compañía | — |
| `NoLines` | El conteo no tiene líneas | — |
| `Failed` | Otro error del conteo (el motivo viene en `reason`) | — |

Se miran hasta 200 conteos por llamada (`truncated = true` si había más). Los conteos de otra compañía nunca se ven ni se cierran.

**Posición provisional.** Si quien cuenta halla producto donde el sistema no tenía nada y la posición no existe, la crea desde el conteo
(`POST /api/v1/cycle-counts/{id}/bins` con `zoneId` y `code`, o `aisle`/`rack`/`level`/`position` para componer el código; mismas
validaciones que el alta de posición) sin detener el conteo. La posición queda activa y se puede usar de inmediato en el conteo y en el
inventario, pero marcada **provisional** (`isProvisional = true`, con `provisionalCycleCountId` y `provisionalCreatedAtUtc`) para que el
supervisor la revise: la **confirma** (`confirm-provisional`, quita la marca), la corrige (`PATCH`) o la desactiva (`deactivate`). El listado
de posiciones, la búsqueda de posiciones, la sincronización del aparato (`sync/bins`) y las líneas del conteo (`binIsProvisional`) la
muestran.

#### Validaciones (conteo por producto)

| Campo / caso | Mensaje exacto | HTTP |
|---|---|---|
| `allowEmpty` con posiciones, zonas, categorías, ningún producto o más de un producto | `Crear un conteo vacío (allowEmpty) solo aplica a un único producto, sin posiciones, zonas ni categorías.` (campo `allowEmpty`) | 400 |
| `allowEmpty` con un producto que no existe (o de otra compañía) | `Producto no encontrado.` | 404 |
| Terminar o reconciliar un conteo que sigue vacío | `El conteo no tiene líneas.` | 422 |
| Vista previa de un conteo ya confirmado | `El conteo ya fue reconciliado; solo se consulta.` | 422 |
| Vista previa, por revisar o cierre de un conteo de otra compañía | `Conteo no encontrado.` (en el cierre en bloque: omitido `NotFound`) | 404 |
| Crear posición provisional en un conteo ya confirmado | `El conteo ya fue reconciliado; no admite posiciones nuevas.` | 422 |
| Posición provisional sin zona | `Indique la zona de la posición.` | 400 |
| Posición provisional sin código ni partes | `Indique el código de la posición o su pasillo/rack/nivel/posición.` | 400 |
| Código con caracteres inválidos o de más de 40 | `El código de la posición solo admite letras, números, guion y guion bajo (máximo 40).` | 400 |
| Código repetido en el almacén (también contra una posición definitiva) | `Ya existe una posición con ese código en el almacén.` | 409 |
| Zona de otro almacén o inexistente | `Zona no encontrada.` | 404 |
| Zona inactiva | `La zona está inactiva; reactívela primero.` | 422 |
| Confirmar una posición que no es provisional | `La posición no está pendiente de revisión.` | 409 |
| Cierre en bloque con más de 200 `ids` | `Se revisan como máximo 200 conteos por vez; acote por almacén o por ids.` | 400 |
| Confirmar con líneas en error (contado menor que lo reservado) | `El conteo de {sku} en {posición} ({contado}) es menor que lo reservado ({reservado}); libere la reserva antes de reconciliar.` | 409 |
| Una serie capturada en dos líneas | `La serie {serie} está capturada en más de una línea del conteo.` | 400 |
| Sin el permiso | `Falta el permiso '{código}'.` | 403 |

Los omitidos del cierre en bloque llevan estos textos en `reason`: `Asentaría {n} movimiento(s); revíselo.`, `Faltan {n} línea(s) por
contar.`, `El conteo todavía no se termina de contar.`, `La existencia cambió mientras se cerraba; revíselo.`, `El conteo no existe.`,
`El conteo ya fue reconciliado; solo se consulta.` y `El conteo no tiene líneas.`

#### Estatus y efectos (conteo por producto)

No hay estatus nuevos. Corregir una cantidad no cambia el estatus ni mueve inventario; el cierre en bloque lleva cada conteo que cuadra de
**Contado** (o **Pendiente** con `includeOpen`) a **Concordancia** con la misma transición que "Confirmar conteo y ajustar" (historial,
tarea `COUNT` en `DONE`, `reconciledSystemQty` por línea). Un conteo que no cuadra no cambia. Crear una posición provisional solo se
permite con el conteo sin confirmar (Pendiente o Contado).

---

### 6.x Conteo abierto con varios productos y posición opcional (Lote 25)

Qué es: un conteo (origen **Por producto**, `PRODUCT`) que se **abre vacío** y al que se le van agregando productos, cada uno con su cantidad y
su posición. La posición sigue siendo parte de la línea (no cambia el esquema ni el ajuste al reconciliar); lo nuevo es que **quien cuenta no
tiene que elegirla**: el servidor propone la única posición donde el sistema tiene el producto.

Quién puede: `warehouse.count.capture` (abrir, consultar dónde está un producto, agregar y capturar); `warehouse.count` para reconciliar, como siempre.
Módulo **WMS_LOTSERIAL**.

**Abrir un conteo vacío.** `POST /api/v1/cycle-counts` con `{ "warehousePublicId": …, "allowEmpty": true }` y **sin productos, posiciones, zonas ni
categorías** crea un conteo `OPEN` de origen `PRODUCT` **sin líneas** (no es "todo el almacén") y su tarea COUNT. Con **un** producto y `allowEmpty`
funciona como antes (Lote 21, adenda). Con más de un producto, o con otros filtros, es 400 `allowEmpty`:
`Crear un conteo vacío (allowEmpty) solo aplica a uno o ningún producto, o a una sola posición, sin otras posiciones, zonas ni categorías.`

**Dónde está el producto.** `GET /api/v1/cycle-counts/{id}/product-bins?productPublicId=…` (`warehouse.count.capture`) devuelve una fila por
**posición y lote con existencia** en una posición activa del almacén del conteo: `binId`, `binCode`, `zoneCode`, `lotId`, `lotNumber` y `lineId` (la
línea que el conteo ya tiene ahí; `null` si todavía no). **Nunca lleva cantidades**, así que sirve igual al conteo a ciegas. 404 `Producto no
encontrado.` / `Conteo no encontrado.`

**Agregar una línea sin posición.** `POST /api/v1/cycle-counts/{id}/lines` ya no exige `binId`:
- una sola posición con existencia del producto (con el lote pedido, si se pidió) → se usa esa;
- ninguna → 400 en `binId`: `El producto {sku} no tiene existencia en ninguna posición del almacén; indique la posición donde lo encontró.`;
- varias → 400 en `binId`: `El producto {sku} está en varias posiciones ({códigos}); indique en cuál lo contó.`
Con `binId` todo sigue igual (404 posición, 422 posición inactiva, 409 si esa posición, producto y lote ya están en el conteo). El lote de captura
`PUT /lines/batch` **sí** sigue pidiendo `binId` por renglón nuevo (la app lo resuelve antes de encolar).

Casos frecuentes:
- *"Escanee dos veces el mismo producto."* Misma posición y lote: 409 `Esa posición, producto y lote ya están en el conteo.` (las pantallas abren la
  línea ya contada para corregir la cantidad; no suman ni duplican).
- *"El producto está en dos posiciones y conté en una."* Se agrega esa línea; la otra no cuenta: el ajuste al reconciliar solo toca las líneas del conteo.

Pantallas: app de almacén ([09 §7.2](09-app-almacen.md#72-contar-varios-productos-en-un-conteo-lote-25)) y web (Conteo cíclico → Nuevo conteo → Por producto sin
elegir producto; escáner del detalle).

### 6.w Calculadora de cantidad en el conteo de la web (2026-10-07)

En el panel del conteo (Conteo cíclico), junto a la cantidad de cada línea (no series) hay un botón **∑** («Calculadora de la línea {n}») y, dentro de la ventana de **Cantidad contada**, el botón **Calculadora**. Abre la misma forma de contar estibas que la app:
cada **bloque** es **Filas × Columnas × Fondo** (el fondo es cuántas hay una detrás de otra; en blanco vale 1) y se suman las **Sueltas**; **+ otro bloque** agrega otra estiba (✕ la quita).
Debajo salen la cuenta (`(5 × 3 × 2) + 10`) y el **Total**, que va llenando la cantidad a medida que se escribe; **Cantidad directa** vuelve al campo con ese número y **Guardar** (o Enter) guarda la cantidad como siempre (`PUT /cycle-counts/{id}/lines`): solo se guarda la cantidad, no la fórmula.

| Caso | Mensaje exacto |
|---|---|
| Un bloque con filas o columnas pero no ambas | `Cada bloque necesita filas y columnas.` |
| Algo que no es entero en filas, columnas o fondo (el fondo, 1 o más), o que no es número en sueltas | `Escriba números enteros en filas, columnas y fondo (el fondo, 1 o más) y un número en sueltas.` |
| Total mayor que 9 999 999 | `El total es demasiado grande.` |

**Empaque de almacenaje (Lote 274, 2026-12-30).** La calculadora del conteo ofrece **Contar en** Unidades o en el empaque solo si el producto tiene empaque de **almacenaje**; el de recibo y el de despacho no cuentan aquí (un producto que se recibe y se despacha por caja pero se guarda suelto se cuenta en unidades). En **«Agregar lo encontrado»**, bajo *Cantidad contada*, sale el botón **Por empaque** y el equivalente («= 2 × Caja de 12 + 2 sueltas»). Lo guardado sigue en unidades. Detalle en [Empaque del producto](#empaque-del-producto-2026-10-09).

Quién puede: quien puede capturar el conteo en la web (`warehouse.count`, conteo abierto). Módulo **WMS_LOTSERIAL**.

### 6.z Conteo informado al capturar: quién ve lo esperado al contar (tarea 25)

Qué hace: separa **ver lo esperado** del permiso **Contar**. El supervisor (permiso `warehouse.count`) lo ve desde el inicio, como siempre. Un **contador**
(solo `warehouse.count.capture`) puede ver, **después de aceptar la cantidad de cada línea**, si coincidió con lo esperado; lo esperado nunca se le muestra
antes de contar. Fuera del margen se le pide **recontar** sin decirle el esperado; tras recontar (o al coincidir) la línea se **cierra** y el contador ya no
puede cambiar esa cifra.

Quién lo configura: `admin.tenant` (la compañía) y `admin.users` (cada persona); módulo **WMS_LOTSERIAL**.

**Ajuste de la compañía** (Sistema → Ajustes → **Operación** → «Conteo cíclico: lo esperado al contar»; `PUT /api/v1/tenant/settings`):

| Campo | Valores | Qué hace |
|---|---|---|
| ¿Quién ve lo esperado al contar? (`countExpectedReveal`) | **Nadie** (`NONE`) · **Solo los marcados** (`MARKED`, valor por defecto) · **Todos** (`ALL`) | Nadie: nadie al contar en la app, **tampoco el supervisor** (la reconciliación en la web sigue mostrando lo esperado). Solo los marcados: los contadores con «Sí» en Usuarios. Todos: todos los contadores salvo los marcados con «No». |
| Margen para no pedir reconteo (%) (`countRecountTolerancePct`) | 0 a 100 (por defecto 0) | 0 = cualquier diferencia pide reconteo. Con 5, una cantidad dentro del 5 % de lo esperado se da por buena. |
| Mostrar el número esperado (`countRevealShowsNumber`) | Sí (por defecto) / No | Con No solo se dice «Coincide» o «No coincide». |
| Cerrar solo los conteos que cuadran (`countAutoCloseMatching`, 2026-10-10) | No (por defecto) / Sí | Con Sí, terminar un conteo que cuadra lo deja en Concordancia sin confirmarlo en la web (§6.9). |

**Marca por persona** (Sistema → Usuarios → acciones de la fila → «Ve lo esperado al contar: Sí / No / sin marcar»; `PUT /api/v1/users/{id}/count-see-expected`
con `{ "value": true | false | null }`): la columna «Ve lo esperado al contar» muestra Sí / No / —. Solo cuenta cuando la compañía está en «Solo los marcados» o «Todos».

| Compañía \ Usuario | sin marcar | No | Sí |
|---|---|---|---|
| **Nadie** | no ve | no ve | no ve |
| **Solo los marcados** | no ve | no ve | ve al capturar |
| **Todos** | ve al capturar | no ve | ve al capturar |

Cómo funciona (servidor): `POST /api/v1/cycle-counts/{id}/lines/{lineId}/check` con `{ "countedQty": n }` (permiso `warehouse.count.capture`). Responde `state`:
**MATCH** (dentro del margen; línea cerrada), **RECOUNT** (fuera del margen: recontar; **no** trae lo esperado) o **FINAL** (ya recontó; cerrada). `expectedQty` solo
llega con MATCH/FINAL y si la compañía muestra el número. Se guardan la primera y la última cifra verificadas (`firstCheckQty`, `lastCheckQty`; quedan en la bitácora de
cambios). Después de verificar, la captura de esa línea (`PUT …/lines` y `PUT …/lines/batch`) **solo acepta la última cifra verificada** (409 si es otra); quien tiene
`warehouse.count` siempre puede corregir. La ficha del conteo trae `reveal`: `FULL` (supervisor), `AT_CAPTURE` (contador habilitado) o `NONE`.

| Caso | Mensaje exacto | Código |
|---|---|---|
| El contador no está habilitado (compañía en «Nadie» o sin marcar/marcado «No») | `No está habilitado ver lo esperado al contar.` | 403 |
| La línea ya está cerrada (coincidió o ya se recontó) | `La línea ya se verificó; no se puede cambiar su cantidad.` | 409 |
| La línea ya la corrigió el supervisor | `La línea ya fue corregida por el supervisor; no se puede volver a capturar.` | 409 |
| Se intenta guardar otra cantidad distinta de la verificada | `La cantidad no es la que se verificó en la línea; no se puede cambiar después de ver el resultado.` | 409 |
| Producto con serie | `Los productos con serie no se verifican contra lo esperado.` | 400 (`lineId`) |
| Cantidad negativa o con más de 3 decimales | `La cantidad contada no puede ser negativa.` / `La cantidad admite como máximo 3 decimales.` | 400 (`countedQty`) |
| Margen fuera de 0–100 | `El margen de reconteo debe estar entre 0 y 100 %.` | 400 (`countRecountTolerancePct`) |
| Modo desconocido | `Modo desconocido: '{valor}'. Use NONE, MARKED o ALL.` | 400 (`countExpectedReveal`) |
| Conteo ya terminado o reconciliado | (los de siempre del conteo) | 422 |

Notas: con «Solo los marcados» o «Todos», un supervisor que también cuenta ve lo esperado desde el inicio (para contar a ciegas debe usar una persona o rol de solo captura). Con «Nadie»
el conteo desde la app llega a ciegas también para el supervisor (la app manda `forCounting=true` en `POST /cycle-counts` y `GET /cycle-counts/{id}`; la web no, y sigue viendo todo para reconciliar) y `…/check` responde 403 a todos. Los pasos de la app están en [09 §7.4](09-app-almacen.md#74-conteo-informado-al-capturar-tarea-25).

### 4.2 Reparto por posición en la web: recibo directo, Acomodar y despacho (2026-10-07)

La web ofrece lo mismo que la app de almacén para repartir cantidades grandes entre posiciones.

**Regla del reparto** (igual en servidor, app y web): con *N por posición* se llenan posiciones completas y, si sobra, **una posición más** recibe el resto; no se admiten más posiciones después de esa (`Con {per} por posición caben {max} posición(es) para {pending}; no hay más unidades por repartir.`, 400). Un aviso fijo en pantalla (se puede cerrar) avisa cuando el resto cae en la posición extra; cada fila tiene ✕ para quitarla. Si una posición no tiene espacio libre suficiente solo **avisa**, no bloquea.

- **Acomodar (tareas de almacén)** → al completar una tarea, interruptor «Repartir por posición»: cantidad por posición + posiciones (con buscador). Usa el endpoint `distribute` de la tarea. Permiso: el mismo de completar la tarea.
- **Recibo directo** → en la línea del recibo abierto, acción **Repartir** (icono de cuadrícula): la primera línea conserva lo recibido y su posición; las demás se agregan como líneas nuevas. Solo recibos ciegos o de devolución, productos sin serie. Se hace con llamadas seguidas (no es una sola transacción): si una falla, el mensaje lo indica y las anteriores quedan guardadas.
- **Despacho / recolección** → en una línea con producto y cantidad y sin posición, acción **Sugerir posiciones**: propone de qué posiciones sacar (por el orden de salida del almacén, respetando el lote si se indicó y lo ya asignado en otras líneas) y deja una línea por posición. Errores: `Elija el producto y escriba la cantidad para sugerir de dónde sacarla.`; `No alcanza la existencia: faltan {short}. Baje la cantidad.` No aplica a productos con serie.
- **Duplicar línea** (recibo directo a posición sin documento, y recolección y empaque): acción **Duplicar** en cada línea con producto (en recolección va entre *Sugerir posiciones* y *Quitar*). Crea debajo una línea con el mismo producto y cantidad y **sin posición** (ni lote ni series): se elige la posición de la copia (en el recibo, elegirla la guarda). No aplica a productos con serie ni a la fila vacía del final.

### 6.s Conteo de una posición hecho sin señal, aplicado al volver la señal (2026-10-11)

Qué hace: `POST /api/v1/cycle-counts/offline-bin` (`warehouse.count.capture`, módulo WMS_LOTSERIAL) aplica de una vez el conteo de UNA posición que el aparato hizo sin señal: **abre el conteo de la posición o retoma el que ya esté abierto,
captura lo contado y, si es suyo, lo termina**. Lo manda la app (cola de salida, con `Idempotency-Key`); con la misma clave devuelve la respuesta guardada y no duplica nada.

Cuerpo: `{ "warehousePublicId": "…", "binId": 7, "lines": [ { "binId": 7, "productPublicId": "…", "countedQty": 4, "lot": { "number": "L-9" } } ], "finish": true, "countedAtUtc": "2026-10-11T14:05:00Z" }`.
`lines` = lo contado (cada renglón con la posición y el producto, y el lote por número si lo hay; no se admite `lineId`: el aparato no conocía el conteo); `finish` por omisión es `true`; `countedAtUtc` = cuándo se contó (hora del aparato, solo para avisar de movimientos).
`?forCounting=true` deja la respuesta a ciegas si la compañía está en «Nadie» ver lo esperado (como el resto del conteo de la app).

Reglas (decisiones del dueño):
- Si la posición ya tiene un conteo abierto **de otro contador**, las líneas se **suman a ese conteo** y **no se termina** (`joined: true`, `finished: false`): lo sigue su dueño. Si es suyo o está libre, se retoma; si no hay, se abre uno nuevo (`created: true`).
- Lo contado se compara con la existencia **del servidor al reconciliar**, como siempre. Si hubo movimientos en la posición entre `countedAtUtc` y ahora, `movedSinceCounted: true` y, al terminarlo, el historial del conteo lleva el comentario `Contado sin señal; hubo movimientos en la posición desde que se contó.` (sin movimientos: `Contado sin señal.`). Una hora del aparato adelantada se limita a la del servidor.
- Que no se pueda terminar (p. ej. el servidor tiene líneas que el aparato no contó) **no falla**: lo contado queda guardado, el conteo queda abierto y la respuesta trae `finishMessage` (p. ej. `Faltan 1 línea(s) por contar.`).
- Respuesta: `{ count, created, joined, finished, movedSinceCounted, finishMessage }`.

| Caso | Mensaje exacto | HTTP |
|---|---|---|
| Sin `binId` | `Indique la posición.` (campo `binId`) | 400 |
| Sin líneas | `Indique las líneas a capturar.` (campo `lines`) | 400 |
| Un renglón de otra posición o con `lineId` | `Cada renglón del conteo debe ser de la posición indicada.` (campo `lines[i].binId`) | 400 |
| Almacén inactivo | `El almacén está inactivo.` | 422 |
| Posición, producto o almacén que no existen (o de otra compañía) | `Posición no encontrada.` / `Producto no encontrado.` / `Almacén no encontrado.` | 404 |
| Sin el permiso de capturar | respuesta estándar de permiso denegado | 403 |
| Las reglas de captura del lote (lote obligatorio, serie, cantidad inválida…) | las mismas de `PUT /cycle-counts/{id}/lines/batch` | 400 / 422 |

### 6.v Cancelar un conteo: permiso de capturar (2026-10-08)

Cancelar un conteo abierto (app: Cancelar en la pantalla del conteo; `DELETE /api/v1/cycle-counts/{id}`, 204) pide el mismo permiso que capturar y terminar: **Capturar conteo (a ciegas)** (`warehouse.count.capture`, que `warehouse.count` incluye). Un contador sin `warehouse.count` —que por eso no ve lo esperado— puede cancelar el conteo igual que lo captura y lo termina. Sin importar quién lo abrió.
- Un conteo ya terminado o reconciliado no se cancela, con ningún permiso → 422 `Solo se elimina un conteo abierto; este ya se terminó de contar.`
- Cancelar libera la posición y cierra la tarea de conteo, como siempre. Necesita señal.

### 6.y Equipos en renta y el conteo cíclico (Lote 28, Rentas R2, decisión D7)

Los equipos rentados siguen en el inventario, en la posición **EN-RENTA** (zona RENT, tipo "En renta"; capítulo 11). Esa posición
**no se cuenta** y una serie en renta encontrada en un conteo **bloquea** la reconciliación hasta registrar su devolución:

| Caso | Qué pasa | Mensaje | HTTP |
|---|---|---|---|
| Crear un conteo pidiendo la posición EN-RENTA o la zona RENT (`binIds`/`zoneIds`), o un conteo de "lo cambiado" con la zona RENT, o agregar una línea en EN-RENTA | No se crea / no se agrega | `La posición {bin} es de equipos en renta; no se cuenta.` | 422 |
| Conteo de todo el almacén, por producto o de "lo cambiado" sin zona | La posición EN-RENTA se salta sin error; `product-bins` y la posición por defecto tampoco la ofrecen | — | — |
| Se captura en otra posición una serie que está **En renta** | La vista previa marca la línea con el error y **reconciliar** responde 409 sin mover nada | `La serie {s} está en renta ({n}); registre su devolución antes de reconciliar el conteo.` ({n} = número REN de la renta abierta) | 409 |

Qué hacer: si el equipo de verdad volvió, registre su **devolución de renta** (capítulo 11 §5) y vuelva a capturar el conteo; si se
capturó por error, quite la serie de la captura y reconcilie.

### 6.9 Cierre automático al terminar si el conteo cuadra (2026-10-10)

Qué hace: con el ajuste encendido, **terminar** un conteo que **cuadra** lo confirma en el acto y lo deja en **Concordancia**, sin que nadie tenga que confirmarlo en la web. Pensado para el inventario masivo (miles de posiciones, un conteo por posición): solo los que tienen diferencia esperan en «Por revisar».

Quién lo configura: `admin.tenant`; módulo **WMS_LOTSERIAL**. Sistema → Ajustes → **Operación** → «Conteo cíclico: lo esperado al contar» → **Cerrar solo los conteos que cuadran** (`countAutoCloseMatching`, `PUT /api/v1/tenant/settings`). **Apagado por defecto**: las compañías existentes no cambian hasta que se enciende.

Cómo funciona: al terminar (`POST /api/v1/cycle-counts/{id}/finish`, por la app o la web) el conteo pasa a Contado y, enseguida, el servidor hace la misma comprobación y la misma reconciliación que «Cerrar los que cuadran» (con los saldos bloqueados):
- **Cuadra** (todas las líneas contadas, ninguna con error y, contra la existencia **actual**, no se asentaría ningún movimiento) → Concordancia, con fecha, la tarea COUNT en `DONE` y el comentario del historial `Cierre automático: el conteo cuadra.`. No se asienta ningún movimiento de inventario. «Confirmó» queda a nombre de quien terminó el conteo.
- **No cuadra** (hay diferencia, una línea quedaría por debajo de lo reservado, o la existencia cambió justo entonces) → queda **Contado**, igual que con el ajuste apagado, en «Por revisar». Terminar **nunca falla** por esto y no se muestra ningún error.
- El permiso de quien termina sigue siendo `warehouse.count.capture`: el cierre automático no le da poder de ajustar, porque solo cierra lo que no ajusta nada.
- «Cerrar los que cuadran» sigue disponible para los que quedaron Contados.


## 7. Recolección y empaque ad hoc (Pick & Pack)

Qué hace: recolecta inventario (por FEFO o con posición/lote/serie explícitos) hacia una recolección con número
`EMP-#####`, y "empacar" esa recolección crea una orden de transporte real con ese mismo número como número de
empaque. Eliminar una recolección revierte el inventario a su posición original.

El número `EMP-#####` se toma **antes** de contabilizar los despachos: la cabecera de la recolección se inserta
primero (con su número), y luego se asientan los `ISSUE` con la referencia ya puesta en el `INSERT` — nunca hay un
`UPDATE` sobre el ledger. Un faltante revierte también el número: los `EMP` quedan consecutivos y sin huecos.

Quién puede: `inventory.view` (listar y consultar); `warehouse.pick` (recolectar, empacar, eliminar). Empacar
exige **además** `orders.create`; eliminar una recolección ya empacada exige **además** `orders.cancel`. Módulo
**WMS_LOTSERIAL**.

Cómo se usa:
- `GET /api/v1/pick-batches?from=&to=&productPublicIds=&status=&orderNumber=&invoiceNumber=&search=&
  includeDeleted=` (las eliminadas se excluyen por defecto; la búsqueda `search` se aplica al final, sobre lo ya
  filtrado por `orderNumber`/`invoiceNumber`).
- `POST /api/v1/pick-batches` — `{ "warehousePublicId": "...", "lines": [{ "productPublicId": "...", "quantity": 5 }] }`.
- `POST /api/v1/pick-batches/{publicId}/pack` — `{ "order": { ... datos de la orden ... } }`. Sin `serviceType` (o sin
  `packageType` en un paquete) la orden toma el **predeterminado de la compañía**; si la compañía no lo tiene, 400 `El tipo
  de servicio es obligatorio.` (`errors.serviceType`) o `El tipo de paquete es obligatorio.` (`errors["packages[i].packageType"]`).
  Para saber de antemano si hay predeterminados (ajuste del 2026-09-30: la pantalla solo ofrece "Predeterminado de la
  compañía (…)" cuando existe), lea `GET /api/v1/tenant/settings`: `defaultServiceType` y `defaultPackageType` traen el
  código o `null`. Ese endpoint solo exige sesión (ningún permiso ni módulo), así que lo lee quien empaca; la etiqueta sale
  de la lista (`GET /api/v1/catalogs/ServiceType` y `.../PackageType`).
- Lote 8A (cola del aparato) — `POST /api/v1/pick-batches/collect-and-pack` — el mismo cuerpo de recolectar más
  `"pack": { "order": { ... } }`: recolecta y empaca en **una** transacción y responde `{ batch, order }`
  (`PickBatchPackResultDto`), con las mismas reglas, permisos y mensajes que los dos pasos. Si el empaque falla (por
  ejemplo `Cliente no encontrado.`, 404) no queda la recolección ni sale inventario, y el número `EMP` no se consume.
  Respeta `Idempotency-Key`. Mandar `pack` a `POST /api/v1/pick-batches` responde 400 `Para recolectar y empacar en
  una llamada use POST /api/v1/pick-batches/collect-and-pack.`; sin `pack` en `collect-and-pack` → 400 `Indique los
  datos de la orden que se crea al empacar.`.
- `DELETE /api/v1/pick-batches/{publicId}`.
- Lote 13 (pantalla): la lista y la captura comparten pantalla en dos paneles (ver
  [F6 — Recolección y empaque](frontend/f6-almacen-e-inventario.md#recolección-y-empaque)). La captura manda **una sola** llamada
  `POST /api/v1/pick-batches` con todas las líneas (hasta 100). En la lista, `orderNumber` y `invoiceNumber` buscan por contenido, sin
  distinguir mayúsculas (el filtro "No. de envío" sugiere números con `GET /api/v1/pick-batches?orderNumber=<texto>&take=20`). Cada
  fila trae `canPack` y `canDelete`; la pantalla ofrece Empacar y Eliminar solo cuando son verdaderos (y con `orders.cancel`, para
  eliminar una empacada).
- Lote 16 (selector de Posición de la captura): con un producto elegido, la lista ofrece **solo las posiciones donde ese producto tiene existencia disponible** (y, si se eligió lote, solo
  las de ese lote), cada una con lo disponible (`P-01 · PCK · 9 disp.`), en el mismo orden FEFO que usa el servidor al recolectar; la primera va marcada "Sugerida". Sin producto, el campo está
  apagado. Es una ayuda de pantalla: el API no cambió y sigue aceptando cualquier posición (si no alcanza, responde `Inventario insuficiente…`, 409).
- Desde la **app de almacén** (pantalla Despacho, [capítulo 9 §6](09-app-almacen.md#6-despacho-recolectar-y-empacar)) se usan los mismos
  dos endpoints, para inventario **propio** o de un **cliente 3PL** (un solo dueño por despacho):
  - **Completar despacho** (botón principal) manda `POST /api/v1/pick-batches` con las líneas: el inventario sale y queda una recolección
    `EMP-#####` en **Recolectada**, **sin orden, consignatario ni empaque** (se puede empacar después desde la web).
  - **Empacar** (opcional) manda `POST /api/v1/pick-batches/collect-and-pack` con `serviceType` `STANDARD`, un paquete `BOX` con los
    bultos indicados y `confirmNow: true`. Con inventario de un cliente 3PL la orden es de ese cliente; con inventario **propio** la app
    pregunta primero «¿A qué cliente se despacha?» (`GET /api/v1/clients`) y luego el consignatario de ese cliente
    (`GET /api/v1/locations?clientId=`).
  - Sin señal, cualquiera de las dos se guarda en la cola del aparato y se manda al volver la señal (con `Idempotency-Key`).

### Validaciones

| Campo / caso | Mensaje exacto | HTTP |
|---|---|---|
| Productos de más de un dueño en una recolección | `Una recolección solo puede tener productos de un mismo dueño.` | 400 |
| Empaque con entrega especial o chofer | `Un empaque no puede ser una entrega especial ni llevar chofer.` | 400 |
| Sin líneas | `Indique al menos una línea a recolectar.` | 400 |
| Línea sin producto | `Indique el producto.` (`errors["lines[i].productPublicId"]`) | 400 |
| Serie de más de 80 caracteres / más de 500 series en una línea | `Cada número de serie admite como máximo 80 caracteres.` / `Una línea admite como máximo 500 series.` | 400 |
| Almacén sin indicar con más de uno activo / sin almacenes activos | `Indique el almacén: la compañía tiene más de uno.` (400) / `La compañía no tiene almacenes activos.` (422) | 400 / 422 |
| Almacén inactivo | `El almacén está inactivo; no se puede recolectar.` | 422 |
| Más de 100 líneas | `La recolección admite como máximo 100 líneas.` | 400 |
| Cantidad ≤ 0 / con más de 3 decimales / fuera de rango | `La cantidad debe ser mayor que cero.` / `La cantidad admite como máximo 3 decimales.` / `La cantidad excede el máximo permitido.` | 400 |
| Producto con serie: cantidad ≠ series escaneadas | `En productos con serie la cantidad debe ser igual al número de series escaneadas.` | 400 |
| Serie repetida en la recolección | `La serie {s} está repetida en la recolección.` | 400 |
| Serie no disponible | `La serie {s} no está disponible en el almacén (no existe, ya salió o está en otra posición o lote).` | 409 |
| Producto con serie sin series indicadas | `El producto {sku} tiene serie: escanee las series a recolectar.` | 400 |
| Producto sin serie con series indicadas | `El producto {sku} no maneja serie.` | 400 |
| Producto sin lote con lote indicado | `El producto {sku} no maneja lote.` | 400 |
| Producto inactivo | `El producto {sku} está inactivo; no se puede recolectar.` | 422 |
| Posición inactiva o en zona no recolectable | `La posición {bin} está inactiva.` / `La posición {bin} está en una zona {tipo}; de ahí no se recolecta.` | 422 / 400 |
| Inventario insuficiente | `Inventario insuficiente de {sku} en {where}: disponible {x}, solicitado {y}.` (sin efecto parcial; el número EMP tampoco se consume) | 409 (`insufficient_stock`) |
| Orden del empaque de un cliente distinto del dueño | `La orden debe ser del cliente dueño del inventario ({cliente}).` | 400 |
| Empacar una recolección ya empacada | `La recolección {n} ya fue empacada.` | 422 |
| Eliminar una recolección cuya orden ya avanzó | `La orden de la recolección {n} ya avanzó a '{estatus}'; la recolección ya no se puede eliminar.` | 422 |
| Eliminar una recolección ya eliminada | `La recolección {n} fue eliminada; solo se consulta.` | 422 |
| Posición de reversa inactiva (eliminar) | `La posición {bin} de la recolección está inactiva; reactívela para eliminar la recolección y restaurar el inventario.` | 422 |
| Empacar sin datos de la orden (o `collect-and-pack` sin `pack`) | `Indique los datos del envío que se crea al empacar.` | 400 |
| Empacar sin tipo de servicio, en una compañía sin predeterminado | `El tipo de servicio es obligatorio.` (`errors.serviceType`) | 400 |
| Empacar un paquete sin tipo, en una compañía sin predeterminado | `El tipo de paquete es obligatorio.` (`errors["packages[i].packageType"]`) | 400 |
| Número de recolección o de orden ya tomado (concurrencia) | `Ya existe una recolección con ese número; intente de nuevo.` / `El envío ya está ligado a otra recolección.` | 409 |
| Empacar o eliminar con un `rowVersion` viejo | `El registro fue modificado por otro usuario; recargue e intente de nuevo.` | 409 |
| Empacar o eliminar con un `rowVersion` que no es base64 | `rowVersion inválido: se espera el valor base64 devuelto por la ficha.` | 400 |
| Empacar/eliminar sin `orders.create`/`orders.cancel` | `Falta el permiso 'orders.create'.` / `Falta el permiso 'orders.cancel'.` | 403 |
| Borrar desde **Órdenes** una orden nacida de un empaque | `Esta orden nació de la recolección {n}; elimínela desde Recolección y empaque para restaurar el inventario.` | 409 |

### Estatus y transiciones

`PickBatchStatus`: **COLLECTED** (inicial, tras recolectar) → **PACKED** (al empacar: crea la orden real y copia la
factura final al lote) → **CANCELLED** (terminal, al eliminar: revierte cada línea con `ADJUSTMENT
PICK_BATCH_REVERSAL` a su posición original y la serie vuelve a `AVAILABLE`). Se elimina siempre desde `COLLECTED`;
desde `PACKED` solo si su orden sigue **activa** y en la **etapa inicial** (si no, `422` con el mensaje de arriba).
Cancelar el envío nacida de un empaque **no** restaura el inventario por sí sola (la mercancía regresa con un
recibo `RETURN` aparte).

Lote 13 — el mismo ciclo, por transición (Empacar y Eliminar son íconos en la fila de la lista, y también botones del detalle):

| De → a | Quién | Qué valida | Efectos |
|---|---|---|---|
| (recolectar) → Recolectada | `warehouse.pick` | Almacén activo, un solo dueño, hasta 100 líneas, existencia disponible (409 sin efecto parcial), lote y series según el producto. | Número `EMP-#####`; un `ISSUE` por línea (FEFO si no se indica posición ni lote). |
| Recolectada → Empacada | `warehouse.pick` + `orders.create` | La recolección sigue Recolectada (422 `La recolección {n} ya fue empacada.`); cliente de la orden = dueño del inventario; datos de la orden; tipo de servicio y de paquete (o el predeterminado de la compañía); `rowVersion` si se manda. | Crea la orden de transporte real con el número de la recolección como número de empaque y copia la factura final. |
| Recolectada → Cancelada | `warehouse.pick` | Posiciones de reversa activas; `rowVersion` si se manda. | Reversa cada línea con `ADJUSTMENT PICK_BATCH_REVERSAL` a su posición original; la serie vuelve a `AVAILABLE`. |
| Empacada → Cancelada | `warehouse.pick` + `orders.cancel` | La orden creada sigue activa y en su etapa inicial (422 con el mensaje de arriba). | Borra también la orden y hace la misma reversa. |

Qué bloquea: una recolección Empacada no se vuelve a empacar; una Cancelada solo se consulta (`422` `La recolección {n} fue
eliminada; solo se consulta.`) y solo aparece en la lista con `includeDeleted`. La lista no ofrece Empacar (`canPack`) ni Eliminar
(`canDelete`) cuando el servidor los marca como falsos.

---

## 7a. Recolección y empaque por documento (Lote 173, 2026-10-21)

La lista de la derecha de **Recolección y empaque** se ve de dos maneras (selector arriba de la lista; va en la URL, `?view=moves` para la segunda):

- **Por documento** (por omisión): **una fila por aviso de salida, orden de venta o envío empacado**, con su avance y cuántas recolecciones tiene. Al abrir un documento, cada recolección que salió de una **recolección maestra** lleva una etiqueta **«Maestra RMA-…»**. Es la misma información de siempre, agrupada: no cambia ningún dato.
- **Por movimiento:** la lista de recolecciones y despachos manuales de siempre, con todos sus filtros (rango, estatus, producto, número de envío, factura, eliminadas, Tipo).

**Qué trae cada fila (por documento):** número y tipo (Aviso de salida / Orden de venta / Envío), cliente, estatus del documento, **avance** («Sacado 5 de 10», barra, «Por sacar 4» = reservado que falta recolectar, «Sin reservar 1» = pedido que espera inventario), número de **movimientos** y fecha de la **última recolección**. Un **envío** (el que nace al empacar) no tiene «pedido»: muestra solo lo recolectado. Filtros: **Tipo**, **«Solo con pendiente por sacar»** y el buscador (número o cliente). Ordenar y exportar usan todo el filtro.

**Abrir un documento** muestra el avance y sus **recolecciones como movimientos** (la más reciente primero: número y estatus, fecha, quién y cantidad); tocar una abre la ficha de esa recolección con sus acciones (Empacar, Eliminar).

**Lo que hay que recolectar (2026-11-11).** La ficha de un **aviso de salida** o de una **orden de venta** trae la sección **«Lo que hay que recolectar»**: una fila por renglón con el producto (SKU y nombre), **Pedido**, **Sacado**, **Por sacar** y **Sacar de** (la **posición**, el **lote** si lo tiene y la cantidad que el documento **ya reservó** ahí). La sugerencia es esa reserva, no un cálculo aparte. En una línea de **kit** salen sus **piezas** (lo que de verdad se saca) con la etiqueta «Kit {SKU}». Un **envío** ya empacado no la lleva (ya se recolectó).

![Ficha de una orden de venta: «Lo que hay que recolectar» con la posición reservada y el botón Recolectar](frontend/img/l238-ficha-que-recolectar.png)

**Botón «Recolectar»** (abajo en la ficha; permiso `warehouse.pick`; solo si hay algo reservado por sacar). Cierra la ficha y **llena el formulario «Recolección» de la izquierda**: el almacén de la reserva y **una línea por cada posición (y lote) reservada**, con su cantidad, más una línea vacía al final; sale el aviso «{número}: renglones cargados en el formulario. Revíselos y recolecte.» y **no se recolecta nada** hasta que la persona toque «Recolectar (bajar de inventario)». Si estaba activo el **Despacho manual**, se apaga. Un producto con **series** viene sin ellas (se escanean). Si una reserva no trae posición (dato viejo), va una sola línea con lo reservado y el servidor elige por FEFO.

![El formulario «Recolección» ya cargado con el producto, la cantidad y la posición reservadas, listo para revisar](frontend/img/l238-formulario-precargado.png)

**Qué documentos salen:** los abiertos con algo reservado por sacar (aunque todavía no tengan recolecciones) y los que ya tienen alguna recolección; uno cancelado sin recolecciones no. Cada recolección cuenta para **un** documento, con esta prioridad: aviso de salida, luego orden de venta, luego envío. Las recolecciones **eliminadas** (revertidas) no cuentan. Un **despacho manual** no tiene documento: se ve en «Por movimiento».

| Método y ruta | Permiso | Qué hace |
|---|---|---|
| `GET /api/v1/pick-batches/documents?kind=&status=&search=&pendingOnly=&skip=&take=` | `inventory.view` | Documentos con su avance y sus recolecciones. `kind`: `EXIT_NOTICE`, `SALES_ORDER` u `ORDER`. `take` hasta 200. 400 `Tipo de documento desconocido: «X». Use EXIT_NOTICE, SALES_ORDER u ORDER.` Desde 2026-11-11 cada documento trae `warehousePublicId` (el almacén de la reserva) y `lines` (renglones con `ordered`, `reserved`, `shipped`, `kitSku`, `trackingTypeCode`, `ownerClientPublicId` y `locations` con `binId`, `binCode`, `lotId`, `lotNumber`, `expiryDate`, `quantity`; solo avisos de salida y órdenes de venta). |

La lista de **recibos** por aviso llega con el recibo de varias tandas (C2): hoy cada aviso tiene un solo recibo, así que agruparla no cambiaría nada.

## 7b. Despacho manual (DMA-#####, 2026-10-11)

Qué hace: saca inventario del almacén **sin entrega** — una muestra, uso interno, un cliente que pasa a recoger, una venta de mostrador,
etc. — con un **motivo obligatorio** y una **nota libre**. Es un documento propio con numeración `DMA-#####` (contador propio por
compañía; **no** consume los números `EMP` de la recolección) y ficha consultable. Por dentro es la **misma salida** que la recolección
(§7): mismo orden de salida FEFO o posición/lote explícitos, mismas series escaneadas, mismo `ISSUE` en el Kárdex, mismo 409 sin efecto
parcial y la misma reversa al eliminarlo. No pide cliente ni consignatario; sirve para inventario **propio** o de **un cliente** (un solo
dueño por documento, igual que la recolección). **No es a ciegas**: la existencia se sigue mostrando como siempre. La web y la app usan
la misma operación.

Quién puede: `warehouse.issue` (nuevo; lo traen las plantillas **Operador de almacén** y **Admin de compañía**, y se agregó a esos dos
roles en cada compañía existente) para despachar, eliminar y leer los motivos; `inventory.view` para la lista y la ficha. Módulo
**WMS_LOTSERIAL** (el mismo de Recolección y empaque).

Cómo se usa:
- `GET /api/v1/manual-issues/reasons` — motivos activos y habilitados para la compañía, en el idioma del usuario (también sirve el
  lista genérica `GET /api/v1/catalogs/ManualIssueReason`). De sistema: `SAMPLE` Muestra, `INTERNAL_USE` Uso interno,
  `OWNER_PICKUP` Retiro del dueño, `CUSTOMER_PICKUP` Retiro del cliente, `SALE` Venta, `OTHER` Otro.
- `POST /api/v1/manual-issues` — despacha. Cuerpo: el de la recolección más `reasonCode` (obligatorio) y `note` (opcional, hasta 500):

  ```json
  {
    "warehousePublicId": "9c8ff3d1-ea5c-430e-a7b0-2a7319a1c092",
    "lines": [
      { "productPublicId": "3b4e80e7-deb7-47e7-9a39-1c7bc0ab492b", "quantity": 2 },
      { "productPublicId": "…", "quantity": 1, "binId": 1002, "lotId": 77 },
      { "productPublicId": "…", "quantity": 2, "serialNumbers": ["SN-1", "SN-2"] }
    ],
    "reasonCode": "SAMPLE",
    "note": "Feria de salud"
  }
  ```

  Responde 200 con la ficha (`PickBatchDto`, la misma de la recolección): `number` `DMA-00012`, `statusCode` `COLLECTED`,
  `isManual: true`, `reasonCode`, `reasonLabel` (con el nombre que la compañía le haya puesto), `note`, `ownerClientName` (cliente dueño
  del inventario; `null` = propio), `canPack: false`, `canDelete`, `lines` (posición, lote, serie, costo congelado y movimiento) y
  `rowVersion`. `reasonCode` no distingue mayúsculas (`sample` vale). `warehousePublicId` se puede omitir si la compañía tiene un solo
  almacén activo. Respeta `Idempotency-Key`: el reintento con la misma clave devuelve el mismo documento sin volver a sacar inventario.
- `GET /api/v1/manual-issues?from=&to=&productPublicIds=&status=&search=&includeDeleted=&skip=&take=` — lista paginada solo de despachos
  manuales (los mismos filtros que la lista de recolecciones).
- `GET /api/v1/manual-issues/{publicId}` — ficha (también de uno eliminado).
- `DELETE /api/v1/manual-issues/{publicId}` — cuerpo opcional `{ "comment": "…", "rowVersion": "…" }`; 204. Devuelve el inventario a su
  posición original (`ADJUSTMENT PICK_BATCH_REVERSAL`, la serie vuelve a disponible) y pasa a **Cancelada**.
- Lista de recolecciones: `GET /api/v1/pick-batches` gana `kind` = `MANUAL` (solo despachos manuales), `PACK` (solo recolecciones `EMP`)
  o `ALL` (**por omisión**: las dos). Cada fila trae `isManual`, `reasonCode`, `reasonLabel` y `note`, y la búsqueda `search` también
  encuentra el motivo y la nota. Desde `/pick-batches/{publicId}` también se ve la ficha de un despacho manual, y eliminarlo por esa ruta
  exige además `warehouse.issue`.
- Kárdex: cada `ISSUE` lleva la nota `DMA-00012 · Muestra` (número · motivo) y la referencia se lee **Despacho manual DMA-00012**; el
  detalle del movimiento muestra el documento con su motivo y su nota. La nota libre queda en la ficha, no en la nota del movimiento.
- Análisis: la fuente de datos de recolecciones (`PICK_BATCH`) incluye los despachos manuales con los campos **Despacho manual**
  (`IsManual`), **Código del motivo**, **Motivo del despacho manual** y **Nota**.
- Motivos editables: en **Sistema → Listas**, lista «Motivo del despacho manual», la compañía (`admin.catalogs`) cambia el nombre de
  un motivo o lo deshabilita con su override (igual que «Destino final de lo dañado»). Un motivo deshabilitado ya no se acepta al
  despachar, pero los documentos que ya lo usan lo siguen mostrando. Agregar un motivo nuevo lo hace el administrador de plataforma.

### Validaciones

| Campo / caso | Mensaje exacto | HTTP |
|---|---|---|
| Sin motivo (`reasonCode` vacío o ausente) | `Indique el motivo del despacho manual.` (`errors.reasonCode`) | 400 |
| Motivo que no existe, inactivo o deshabilitado por la compañía | `El motivo {CÓDIGO} no existe o está inactivo.` (`errors.reasonCode`) | 400 |
| Nota de más de 500 caracteres | `La nota admite como máximo 500 caracteres.` (`errors.note`) | 400 |
| Productos de más de un dueño | `Un despacho manual solo puede tener productos de un mismo dueño.` (`errors.lines`) | 400 |
| Inventario insuficiente | `Inventario insuficiente de {sku} en {where}: disponible {x}, solicitado {y}.` (sin efecto parcial; el número DMA no se consume) | 409 (`insufficient_stock`) |
| Número tomado (concurrencia) | `Ya existe un despacho manual con ese número; intente de nuevo.` | 409 |
| Empacar un despacho manual (`POST /pick-batches/{id}/pack`) | `El despacho manual {n} no se empaca: es una salida de inventario sin entrega.` | 422 |
| `kind` distinto de MANUAL, PACK o ALL | `El tipo debe ser MANUAL, PACK o ALL.` (`errors.kind`) | 400 |
| Ficha o eliminar por `/manual-issues` con el id de una recolección `EMP`, inexistente o ya eliminado | `Despacho manual no encontrado.` | 404 |
| Despachar, eliminar o leer los motivos por `/manual-issues` sin `warehouse.issue` (o ver la lista o la ficha sin `inventory.view`) | (sin cuerpo de la aplicación: lo rechaza la política del controlador; queda el evento `PERMISSION_DENIED`) | 403 |
| Eliminar un despacho manual por `DELETE /pick-batches/{id}` con `warehouse.pick` pero sin `warehouse.issue` | `Falta el permiso 'warehouse.issue'.` | 403 |
| Líneas: sin líneas, más de 100, cantidad, series, lote, posición, almacén o producto inactivo | Los mismos mensajes y códigos de la recolección (§7, Validaciones) | 400 / 404 / 409 / 422 |
| Eliminar con la posición de origen o el almacén inactivo, o el producto inactivo | `La posición {bin} de la recolección está inactiva; reactívela para eliminar la recolección y restaurar el inventario.` / el mensaje del Kárdex de almacén o producto inactivo | 422 |
| Eliminar con un `rowVersion` viejo | `El registro fue modificado por otro usuario; recargue e intente de nuevo.` | 409 |

### Estatus y transiciones

Usa el mismo `PickBatchStatus` de la recolección, sin la etapa Empacada:

| De → a | Quién | Qué valida | Efectos |
|---|---|---|---|
| (despachar) → Recolectada (`COLLECTED`) | `warehouse.issue` | Motivo y nota primero (antes de tocar inventario); luego todo lo de la recolección: almacén activo, un solo dueño, hasta 100 líneas, existencia (409 sin efecto parcial), lote y series. | Número `DMA-#####`; un `ISSUE` por porción con la nota `DMA-… · {motivo}`; costo congelado por línea. |
| Recolectada → Cancelada (`CANCELLED`) | `warehouse.issue` (por `/manual-issues`; por `/pick-batches` además `warehouse.pick`) | Posiciones de reversa activas; `rowVersion` si se manda. **No** pide `orders.cancel` ni mira órdenes (no tiene). | Reversa de cada línea a su posición original; la serie vuelve a disponible; queda para consulta con `includeDeleted`. |

Qué bloquea: un despacho manual **nunca** se empaca (`canPack` siempre falso; `collect-and-pack` nunca crea uno). Uno eliminado solo
se consulta. Un despacho manual **no** cuenta como documento abierto: no impide dar de baja el producto ni el almacén (queda en
Recolectada para siempre); después de esa baja ya no se puede eliminar (el Kárdex rechaza devolver inventario a un producto o almacén
inactivo, 422).

### Casos frecuentes

- **¿Por qué no uso «Ajustar»?** Un ajuste corrige una diferencia del inventario; un despacho manual es una salida real (con motivo,
  número y ficha) y aparece como `ISSUE` en el Kárdex, igual que lo que sale por una recolección.
- **¿Puedo convertirlo en orden?** No: si la mercancía va a un consignatario, use Recolección y empaque (§7).
- **Me equivoqué de cantidad.** Elimínelo (devuelve todo a su posición) y vuelva a despacharlo.

## 7c. Motivo por default del despacho manual (2026-10-11 b)

Qué hace: para no complicar el despacho en el aparato, la compañía elige **un motivo que la app y la web preseleccionan** al hacer un
despacho manual (§7b). El usuario lo puede cambiar antes de despachar. **El servidor sigue exigiendo motivo** en cada despacho: el default
solo preselecciona, no se aplica solo si el motivo llega vacío. La nota sigue siendo opcional y **sin texto** por omisión. Por omisión
ninguna compañía tiene motivo por default (nada preseleccionado, como hasta ahora).

Quién puede: cambiarlo, `admin.tenant` (Ajustes de la compañía); verlo, cualquier usuario de la compañía en los ajustes y quien tenga
`warehouse.issue` en la lista de motivos. El cambio queda en la **bitácora de auditoría** de la compañía (campo
`DefaultManualIssueReasonLookupId`, de → a).

Cómo se usa:
- `PUT /api/v1/tenant/settings` con `{ "defaultManualIssueReason": "SALE" }` — guarda el código de la lista «Motivo del despacho manual»
  (no distingue mayúsculas). `""` lo quita; sin el campo (o `null`) no cambia. `GET /api/v1/tenant/settings` lo devuelve en
  `defaultManualIssueReason` (código o `null`).
- `GET /api/v1/manual-issues/reasons` — cada motivo trae ahora `isDefault`; a lo sumo uno sale en `true`. La respuesta sigue siendo la
  misma lista (solo se agregó el campo):

  ```json
  [
    { "id": 1446, "entity": "ManualIssueReason", "code": "SAMPLE", "label": "Muestra", "sortOrder": 1, "isEnabled": true, "isActive": true, "isDefault": false },
    { "id": 1449, "entity": "ManualIssueReason", "code": "SALE", "label": "Venta", "sortOrder": 4, "isEnabled": true, "isActive": true, "isDefault": true }
  ]
  ```

**Si la compañía deshabilita el motivo después** (Sistema → Listas) o se inactiva: el default **se ignora** — ningún motivo sale con
`isDefault`, los ajustes muestran `defaultManualIssueReason: null` y el aparato no preselecciona nada — sin error y sin borrar lo guardado:
si se vuelve a habilitar, vuelve a ser el default. Guardar el resto de los ajustes (aunque la pantalla reenvíe el mismo código guardado)
no falla por eso.

| Campo / caso | Mensaje exacto | HTTP |
|---|---|---|
| `defaultManualIssueReason` con un código que no existe, inactivo o deshabilitado por la compañía | `El motivo {CÓDIGO} no existe o está inactivo.` (`errors.defaultManualIssueReason`; no se guarda ningún ajuste del envío) | 400 |
| Cambiar los ajustes sin `admin.tenant` | (sin cuerpo de la aplicación: lo rechaza la política; evento `PERMISSION_DENIED`) | 403 |
| Despachar sin motivo aunque haya default | `Indique el motivo del despacho manual.` (`errors.reasonCode`) | 400 |

---

## 7d. Categoría por defecto de los productos nuevos (2026-10-11 c)

Qué hace: la compañía elige **una categoría de producto que la pantalla de Productos preselecciona al crear un producto nuevo** (en Advance
Depot, **AxisCare**). El usuario la puede cambiar o quitar en el mismo formulario antes de guardar. **Solo preselecciona**: no se aplica
sola a un producto que se crea sin categoría por la API o por una importación, ni cambia productos que ya existen. Por omisión ninguna
compañía tiene categoría por defecto (el formulario arranca vacío, como hasta ahora).

Quién puede: cambiarla, `admin.tenant` (Ajustes de la compañía → Operación → «Productos nuevos: categoría por defecto», módulo
**WMS_LOTSERIAL**); verla, cualquier usuario con `inventory.view` (llega en la lista de categorías como `isDefault`). El cambio queda en la
**bitácora de auditoría** de la compañía (campo `DefaultProductCategoryId`, de → a).

Cómo se usa:
- `PUT /api/v1/tenant/settings` con `{ "defaultProductCategoryId": 12 }` — el id de una categoría **activa de la compañía**. `0` la quita;
  sin el campo (o `null`) no cambia. `GET /api/v1/tenant/settings` la devuelve en `defaultProductCategoryId` (id o `null`).
- `GET /api/v1/product-categories` (y la ficha de una categoría) trae ahora `isDefault`; a lo sumo una sale en `true`.
- En la pantalla de Productos, **Nuevo producto** llega con esa categoría elegida; **editar** un producto no la toca.

**Si la categoría por defecto se da de baja después:** el default **se ignora** (los ajustes muestran `defaultProductCategoryId: null` y la
pantalla no preselecciona nada), sin error y sin borrar lo guardado. Guardar el resto de los ajustes, aunque la pantalla reenvíe el mismo
id guardado, no falla por eso.

**Advance Depot.** La sección `2026-10-11 (c)` de `Diseño/logistica-db-update.sql` agrega la columna `Tenant.DefaultProductCategoryId` (con su FK
a `ProductCategory`) y, **solo para la compañía «Advance Depot» y solo si todavía está vacía**, la deja en la categoría **AxisCare**. La migración
de Depot creó esa categoría como `AxisCare` (junto); el SQL la busca ignorando espacios y mayúsculas (`Axis Care` también sirve). Si la
categoría no existe o está inactiva, **no hace nada**: se elige en Ajustes → Operación. Nunca pisa lo que el administrador ya eligió.

| Campo / caso | Mensaje exacto | HTTP |
|---|---|---|
| `defaultProductCategoryId` con un id que no existe, está inactivo o es de otra compañía | `La categoría por defecto no existe o está inactiva.` (`errors.defaultProductCategoryId`; no se guarda nada del resto) | 400 |
| Cambiar los ajustes sin `admin.tenant` | (sin cuerpo de la aplicación: lo rechaza la política; evento `PERMISSION_DENIED`) | 403 |

---

## 8. Compras: proveedores, órdenes de compra y faltantes

Qué hace: mantiene proveedores, órdenes de compra (con costo congelado por línea) y, tras cada recepción, permite
resolver el faltante pendiente de una línea (cerrar, reordenar o hacer un ajuste manual de inventario). Desde el Lote 14 los
faltantes se resuelven **solo desde la pestaña Faltantes de la ficha de la orden de compra**: la pantalla "Ajustes de inventario"
(`/warehouse/inventory-adjustments`, que mostraba las compras con recibo parcial) salió del menú y esa dirección lleva a Compras. Los
ajustes de inventario en sí están en la sección 3 (Transferencias y ajustes).

Quién puede: `purchasing.view` (listar, ficha, faltantes); `purchasing.manage` (alta, edición, enviar, cancelar,
eliminar de la orden de compra, y proveedores); `inventory.adjust` (resolver el faltante de una línea — `REORDER`
exige **además** `purchasing.manage`; `MANUAL_ADJUSTMENT` exige **además** el módulo **WMS_LOTSERIAL**). Módulo
**PURCHASING**.

Cómo se usa:
- `GET/POST /api/v1/suppliers`, `PATCH /api/v1/suppliers/{id}`, `POST .../{id}/deactivate|reactivate`.
- `GET /api/v1/purchase-orders?status=&supplierId=&warehousePublicId=&supplierIds=&warehousePublicIds=&from=&to=&search=`.
  Lote 12: `supplierIds` y `warehousePublicIds` aceptan varios valores y se juntan con los singulares sin repetir; la orden
  aparece si su proveedor es **cualquiera** de los indicados y su almacén es **cualquiera** de los indicados (los filtros
  distintos se combinan con "y"). Un id que no existe no da error: simplemente no coincide con ninguna orden.
- `POST /api/v1/purchase-orders` — `{ "supplierId": 1, "warehousePublicId": "...", "lines": [{ "productPublicId": "...",
  "qtyOrdered": 10, "unitCost": 2.5 }] }`. Nace `DRAFT`. Al menos una línea con cantidad mayor que cero. El almacén es
  **opcional en el API** solo si la compañía tiene un único almacén activo (se usa ése); con más de uno hay que indicarlo. La
  pantalla siempre lo pide.
- `PATCH /api/v1/purchase-orders/{publicId}` (fecha esperada, notas, reemplazo de líneas; controlado por la
  capacidad `EDIT_PURCHASE_ORDER`). Desde el ajuste del 2026-09-30 acepta también `supplierId` y `warehousePublicId` (los
  mismos identificadores del alta), **solo mientras la orden está en `DRAFT`** (ver abajo).
- `POST /api/v1/purchase-orders/{publicId}/send` — `DRAFT → SENT`.
- `POST /api/v1/purchase-orders/{publicId}/cancel` — desde `DRAFT`, `SENT` o `PARTIAL`, con comentario.
- `DELETE /api/v1/purchase-orders/{publicId}` — sin recepciones ni recibo abierto.
- `GET /api/v1/purchase-orders/shortages`, `GET .../{publicId}/shortage-lines`.
- `POST /api/v1/purchase-orders/{publicId}/lines/{lineId}/resolve` — `{ "action": "MANUAL_ADJUSTMENT", "quantity":
  1, "reason": "FOUND", "binId": 5 }` (o `"action": "CLOSE"` / `"REORDER"` sin cantidad: resuelven el pendiente
  completo).

### Validaciones

| Campo / caso | Mensaje exacto | HTTP |
|---|---|---|
| Nombre de proveedor repetido (activo) | `Ya existe un proveedor activo con ese nombre.` | 409 |
| Nombre de proveedor vacío | `El nombre del proveedor es obligatorio.` | 400 |
| Correo de proveedor inválido | `El correo electrónico no es válido.` | 400 |
| Teléfono de proveedor que no son dígitos (menos de 7, o más de 15 con el prefijo) (`errors.phone`) | `Teléfono inválido.` | 400 |
| Prefijo del teléfono del proveedor fuera de 1 a 4 dígitos (`errors.phoneCountryCallingCode`) | `Prefijo de país inválido: use de 1 a 4 dígitos, por ejemplo 1.` | 400 |
| Proveedor de otro tenant o inexistente | `Proveedor no encontrado.` | 404 |
| Sin líneas / más de 200 (alta y edición) | `La orden de compra debe tener al menos una línea.` / `La orden de compra admite como máximo 200 líneas.` | 400 |
| Alta sin proveedor (`errors.supplierId`) | `Indique el proveedor.` | 400 |
| Proveedor dado de baja | `El proveedor está dado de baja; no admite órdenes de compra nuevas.` | 422 |
| Almacén omitido y la compañía tiene más de un almacén activo (`errors.warehousePublicId`) | `Indique el almacén: la compañía tiene más de uno.` | 400 |
| Almacén omitido y la compañía no tiene almacenes activos | `La compañía no tiene almacenes activos.` | 422 |
| Almacén de la orden dado de baja | `El almacén está dado de baja; no admite órdenes de compra nuevas.` | 422 |
| `PATCH` con `number`, `orderDate`, `currency`, `status` o `statusCode` | `El campo number de la orden de compra no se puede cambiar.` (con el nombre del campo enviado) | 400 |
| `PATCH` con un `supplierId` o `warehousePublicId` **distinto** del actual en una orden que no está en `DRAFT` (ajuste del 2026-09-30; se revisa antes que la capacidad `EDIT_PURCHASE_ORDER`) | `El proveedor y el almacén solo se cambian mientras la orden de compra está en borrador.` | 409 |
| `PATCH` en `DRAFT` con un proveedor dado de baja / un almacén dado de baja | `El proveedor está dado de baja; no admite órdenes de compra nuevas.` / `El almacén está dado de baja; no admite órdenes de compra nuevas.` | 422 |
| `PATCH` con un `supplierId` o `warehousePublicId` de otra compañía o inexistente | `Proveedor no encontrado.` / `Almacén no encontrado.` | 404 |
| Producto de un cliente en la orden | `La orden de compra solo admite productos propios; {sku} pertenece a un cliente.` | 400 |
| Producto repetido en la orden | `El producto {sku} está repetido en la orden de compra.` | 400 |
| Producto inactivo en la orden | `El producto {sku} está inactivo; no admite órdenes de compra.` | 400 |
| `qtyOrdered` ≤ 0 / > 3 decimales | `La cantidad ordenada debe ser mayor que cero.` / `La cantidad admite como máximo 3 decimales.` | 400 |
| Producto con serie: cantidad no entera | `La cantidad de {sku} debe ser entera: el producto se controla por serie.` | 400 |
| Costo negativo / > 4 decimales | `El costo unitario no puede ser negativo.` / `El costo unitario admite como máximo 4 decimales.` | 400 |
| Costo omitido y sin costo de compra por defecto | `Indique el costo unitario de {sku}.` | 400 |
| Editar fuera de `DRAFT` sin la capacidad habilitada | `El estatus actual no permite la acción 'EDIT_PURCHASE_ORDER'.` | 422 |
| Línea con recepciones: se elimina, baja de lo recibido o cambia de costo | `La línea de {sku} ya tiene recepciones: no se elimina, no baja de lo recibido ({x}) y su costo no cambia.` | 400/409 |
| Línea sin recepciones pero ya usada en un aviso de llegada | `La línea de {sku} ya se usó en un aviso de llegada; no se elimina.` | 400/409 |
| Enviar una orden que no está en `DRAFT` | `Solo una orden de compra en borrador se envía.` | 422 |
| Cancelar una orden `RECEIVED` | `Una orden de compra recibida completa no se cancela.` | 422 |
| Cancelar una orden ya cancelada | `La orden de compra ya está cancelada.` | 422 |
| Cancelar con un recibo abierto | `La orden de compra tiene un recibo abierto; confírmelo o elimínelo antes de cancelar.` | 409 |
| Eliminar con recepciones | `Una orden de compra con recepciones no se elimina; cancélela.` | 409 |
| Eliminar una `CANCELLED` con recepciones | `Una orden de compra cancelada con recepciones se conserva con su bitácora; no se elimina.` | 409 |
| Eliminar una `RECEIVED` | `Una orden de compra recibida completa se conserva con su bitácora; no se elimina.` | 409 |
| Eliminar con un recibo abierto | `La orden de compra tiene un recibo abierto; elimínelo antes de eliminar la orden de compra.` | 409 |
| Faltante: acción desconocida | `Acción desconocida: use CLOSE, REORDER o MANUAL_ADJUSTMENT.` | 400 |
| Faltante: sin pendiente | `La línea ya no tiene faltante pendiente.` | 409 |
| `CLOSE`/`REORDER` con cantidad distinta del pendiente | `Cerrar y Reordenar resuelven el faltante completo ({pendiente}); para una parte use el ajuste manual.` | 400 |
| `MANUAL_ADJUSTMENT` sin cantidad / ≤ 0 | `Indique la cantidad del ajuste.` / `La cantidad del ajuste debe ser mayor que cero.` | 400 |
| `MANUAL_ADJUSTMENT` por encima del pendiente | `La cantidad del ajuste excede el faltante pendiente ({pendiente}).` | 400 |
| `MANUAL_ADJUSTMENT` sin nota (o solo espacios) | `Escriba una nota que explique el ajuste.` (en `errors.notes`) | 400 |
| Resolver faltante de una PO cancelada | `La orden de compra está cancelada; su faltante ya no se resuelve.` | 422 |
| Resolver faltante sin recepciones confirmadas | `La orden de compra todavía no tiene recepciones confirmadas.` | 422 |
| Orden de compra de otro tenant o inexistente | `Orden de compra` (404 genérico) | 404 |

**Proveedor y almacén de una orden (ajuste del 2026-09-30; antes, en el Lote 12, no cambiaban nunca).** Se eligen al crear
la orden y **se pueden cambiar mientras está en Borrador (`DRAFT`)** con el `PATCH`: `supplierId` y `warehousePublicId` son
opcionales (ausentes o `null` = sin cambio) y se validan igual que en el alta (proveedor y almacén activos de su compañía). Un
valor **igual** al actual no cuenta como cambio: se acepta en cualquier estatus y no se vuelve a validar (así una pantalla
puede mandar el formulario completo). Desde Enviada (`SENT`) quedan **fijos**: un valor distinto responde 409. Si la orden ya
se envió y el proveedor o el almacén están mal, cancélela y cree otra. En Borrador la orden todavía no tiene avisos de llegada
ni recibos (se crean al recibir, desde `SENT`), así que cambiar el almacén no afecta nada más: las líneas no dependen del
almacén. El cambio queda en la auditoría de la orden (`SupplierId` / `WarehouseId`), y respeta `rowVersion` como el resto del
`PATCH`. El teléfono del proveedor se guarda solo con dígitos (`phone`) y con su prefijo internacional (`phoneCountryCallingCode`, solo dígitos y sin «+»; el de la compañía si no se indica): el API quita el formato que reciba y la pantalla muestra el número con la máscara de la compañía (o «+593 991234567» si el prefijo es otro). Los proveedores que ya existían se limpiaron con el script del Lote 162.

### Estatus y transiciones

`PurchaseOrderStatus`: **DRAFT** (inicial) → **SENT** → **PARTIAL** → **RECEIVED** (terminal); **CANCELLED**
(terminal, permitido desde `DRAFT`, `SENT` **y** `PARTIAL` — sin regla lateral sembrada en el seed, así que el
motor de estatus lo permite desde cualquiera de esas tres, con el comentario en el historial). `RECEIVED` es
terminal: no se cancela. Recibir contra la orden avanza `SENT/PARTIAL → PARTIAL` (si queda pendiente) o `→
RECEIVED` (si no queda ninguna). Resolver el último faltante de una `PARTIAL` también la pasa a `RECEIVED`.

La **edición** (fechas, notas, líneas) no es una regla fija: la controla la capacidad `EDIT_PURCHASE_ORDER`
(`StatusCapability`), negada por defecto en `SENT`, `PARTIAL`, `RECEIVED` y `CANCELLED`. El tenant puede
habilitarla en `SENT`/`PARTIAL` desde `/api/v1/status/capabilities/PURCHASE_ORDER`; aun así, una línea con
recepciones sigue protegida (no se elimina, no baja de lo recibido, no cambia de costo).

### 8.1 Fecha de la orden y «Quitar fecha esperada» (Lote 269)

- El alta y la ficha de la orden de compra traen **Fecha de la orden**: hoy por omisión, editable, nunca posterior a hoy (400 «La fecha de la orden no puede ser posterior a hoy.»). En la ficha se cambia con la misma capacidad que el resto de la edición.
- Una orden marcada «en QuickBooks» no cambia de fecha: la pantalla lo avisa y muestra el 409 del servidor tal cual.
- **Quitar fecha esperada** deja la orden sin fecha esperada al guardar (`clearExpectedDate`).

---

## 8b. Kits: armado y de oferta (Lotes 68, 231 y 232, 2026-11-10)

Un **kit** es un producto formado por otros productos (por ejemplo, «Kit de limpieza» = 2 desinfectantes + 1 trapeador). Desde el **2026-11-10** hay **dos clases de kit**, con dueños y pantallas distintas. **Ya no existen** la pestaña **«Kit»** de la ficha del producto ni el botón **«Convertir en kit»** (Lote 231): un producto normal ya no se convierte en kit.

> **Capturas pendientes (Lotes 231 y 232).** Las capturas de la ficha y del editor de producto de [F6](frontend/f6-almacen-e-inventario.md) son anteriores a estos lotes: no muestran la pregunta «¿Lo que va a crear es un kit?», la composición del kit, la pestaña «Armados» ni sus ventanas «Armar kits» y «Desarmar». Hay que volver a tomarlas con el recorrido de Playwright. Tampoco hay captura de «Usar un kit anterior» ([47 §4.4](47-precios-y-ofertas.md#44-kits-de-oferta-y-la-biblioteca-lote-231)).

### 8b.1 Dos clases de kit, quién puede y dónde

| | **Kit armado** (Lote 232) | **Kit de oferta** (Lote 231) |
|---|---|---|
| Qué es | Un **producto con inventario propio**: se arma de antemano con sus piezas y queda en existencia | Un kit que **se arma al pedir**: no tiene existencia; al pedirlo se reservan y salen sus piezas |
| Dónde se crea | Almacén → **Productos e inventario** → **Nuevo producto** → «¿Lo que va a crear es un kit?» → «Sí, es un kit» | Contabilidad → **Precios y ofertas** → una oferta → «Usar un kit anterior» o «Crear un kit nuevo» ([47 §4.4](47-precios-y-ofertas.md#44-kits-de-oferta-y-la-biblioteca-lote-231)) |
| ¿Sale en Productos e inventario? | **Sí** (distintivo «Kit armado», pestaña «Armados») | **No**: vive en la biblioteca de kits de oferta |
| Existencia | Sí: **Armar** saca las piezas del inventario y mete los kits; **Desarmar** hace lo contrario | No tiene |
| Cuándo se vende | Como cualquier producto; sin existencia queda en **backorder** | **Solo** mientras esté en una oferta publicada y vigente para el cliente |
| Cambiar una pieza al pedir («Cambiar») y «Ajustable al pedir» | **No** | **Sí**, solo aquí |
| Quién puede | Ver: `inventory.view`. Crear y componer: `inventory.manage`. Armar y desarmar: `inventory.adjust` | Ver: `sales.view`. Crear, usar y cambiar: `sales.pricelist` |
| Módulo | Inventario con lotes y series (`WMS_LOTSERIAL`) | Órdenes de venta (`SALES_ORDERS`) |

- **¿Cuál uso?** Si las piezas se juntan **de antemano** y el kit se cuenta en el almacén (existencia, lotes, vencimientos, backorder), use un **kit armado**. Si el kit es una promoción que se junta **cuando el cliente lo pide**, use un **kit de oferta**. Un kit de venta permanente que no se arma antes es un **kit de oferta en una oferta sin fecha de fin**.
- Los permisos de la lista son los mismos del resto del inventario: **no se agregó ningún permiso** en los Lotes 231 y 232. Quien tiene `inventory.adjust` ya puede armar y desarmar (es el permiso del ajuste de inventario de la web).
- **Solo en la web.** La app del almacén no arma ni desarma kits.
- API del kit armado: `POST /api/v1/products` con `isAssembledKit: true`; `GET` y `PUT /api/v1/products/{publicId}/assembled-kit`; `GET` y `POST …/assembled-kit/assemblies`; `POST …/assembled-kit/assemblies/{assemblyPublicId}/disassemble`. API del kit de oferta: [47 §4.5](47-precios-y-ofertas.md#45-cómo-se-usa-api).

### 8b.1a El ajuste «La compañía trabaja con kits armados» (Lote 233, 2026-11-10)

Qué hace: cada compañía decide si **trabaja con kits armados**. **Por omisión: NO.** Mientras esté en NO, «Nuevo producto» **no muestra** el recuadro «¿Lo que va a crear es un kit?» y no se pueden crear kits armados. Con SÍ, el recuadro aparece y todo lo de §8b.2 funciona.

- **Dónde:** Sistema → **Ajustes** → pestaña **Operación** → panel **Kits** → interruptor **«La compañía trabaja con kits armados»**. Se guarda al tocarlo («Ajustes guardados»); no hay botón de guardar. El panel sale solo con el módulo Inventario con lotes y series (`WMS_LOTSERIAL`).
- **Quién puede:** cambiarlo, `admin.tenant` (sin él, el interruptor se ve pero no se cambia). Leerlo, cualquier usuario con sesión: por eso quien crea productos (`inventory.manage`) ve o no la pregunta sin necesitar otro permiso.
- **Apagarlo no rompe nada:** los kits armados que **ya existen** siguen igual: se ven, se editan, se **arman**, se **desarman**, se venden y se cuentan. Solo deja de poderse **crear** kits armados nuevos.
- **No toca los kits de oferta** (Contabilidad → Precios y ofertas): esos no dependen de este ajuste.
- **Cuánto tarda en verse:** quien cambia el ajuste lo ve al instante. Otra persona que ya tenía la pantalla abierta lo ve al recargar la página (los ajustes de la compañía se guardan en memoria hasta 10 minutos).
- **API:** `GET /api/v1/tenant/settings` devuelve `usesAssembledKits` (`true`/`false`); `PUT /api/v1/tenant/settings` con `{ "usesAssembledKits": true }` lo cambia (sin el campo, o `null`, no cambia). El cambio queda en la bitácora de auditoría de la compañía (campo `UsesAssembledKits`).
- **Regla del servidor:** con el ajuste apagado, `POST /api/v1/products` con `isAssembledKit: true` responde **422** con «La compañía no trabaja con kits armados: actívelo en Ajustes → Operación.» y no crea nada. Armar, desarmar y cambiar la composición de un kit que ya existe **no** dependen del ajuste.
- **Compañías que ya tenían kits armados** cuando se instaló el ajuste quedaron en SÍ (para no quitarles lo que ya usaban); todas las demás, en NO.

### 8b.2 Kit armado: cómo se usa (Lote 232)

#### Crear un kit armado

0. **Antes:** la compañía debe tener encendido **«La compañía trabaja con kits armados»** (§8b.1a). Si no, la pregunta del paso 1 no aparece.
1. **Almacén → Productos e inventario → Nuevo producto.** Arriba del formulario, la pregunta **«¿Lo que va a crear es un kit?»** con **No** (por omisión) y **«Sí, es un kit»**. Con «No» el producto es normal y no se ve nada de kits.
2. Con **«Sí»** aparecen ahí mismo: **Composición del kit** (**Piezas del kit**: producto y **cantidad por kit**, **Agregar pieza**) y **«¿Cuántos kits arma ahora?»**. El rastreo y el costo de compra dejan de ser campos que se escriben: salen como «Lo deciden las piezas» y «Sale de las piezas al armar».
3. Las piezas son productos **del mismo dueño de inventario que el kit**, **activos**, **sin serie** y que **no sean kits** (ni de oferta ni armados). De 1 a 50 piezas, sin repetir; la cantidad es mayor que cero y admite hasta 3 decimales. El buscador de piezas solo ofrece productos del dueño del kit.
4. **«¿Cuántos kits arma ahora?»** es opcional (con `inventory.adjust`): **Kits a armar ahora**, **Almacén donde se arman** (con un solo almacén activo queda escogido) y **Posición donde quedan los kits**. La pantalla dice «Con lo disponible en este almacén se pueden armar N (en un solo armado)» y, si hay más lotes, «Juntando lotes, en varios armados, alcanzan N». Es una cuenta orientativa: el servidor revisa de nuevo al guardar. Si lo deja vacío, el kit se crea **sin existencia** y se arma después desde su ficha.
5. Sin `inventory.adjust` el bloque de armar no se muestra («Armar kits pide el permiso de ajustar inventario: puede crear el kit y que alguien con ese permiso lo arme.»): el kit se crea sin existencia.
6. **Guardar.** Es todo o nada: si se pidió armar y el armado falla, **no se crea el producto**. Avisos: «Kit armado creado.» o «Kit armado creado y N kit(s) armados.».

**El rastreo lo deciden las piezas:** si **alguna** pieza se rastrea por lote, el kit se rastrea **por lote** (`LOT`); si ninguna, **sin lote** (`NONE`). No se escribe ni se cambia aparte. **El dueño** del kit es el de sus piezas.

Antes de enviar, la pantalla revisa lo que puede (pieza que es kit, con serie, inactiva, de otro dueño, más de 50) y muestra el mensaje del servidor; lo demás lo revisa el servidor. Mensajes propios de la pantalla para la tabla de piezas: «Un kit necesita al menos una pieza.», «Escoja el producto de cada pieza.», «La cantidad de cada pieza debe ser un número mayor que cero.» y «Una pieza viene repetida: ponga la cantidad en un solo renglón.».

#### Ver un kit armado

La ficha del producto lleva el distintivo **«Kit armado»** (la lista de productos también) y la pestaña **«Armados»**. En el editor, el bloque **Composición del kit** muestra las piezas, «Kits en existencia: N · disponibles: N», **«Se pueden armar»** por almacén («A: N en un armado · M juntando lotes») y el enlace **«Armar y desarmar»**. La existencia del kit aparece en Inventario, en el Kárdex y en los conteos como la de cualquier producto.

#### Armar

1. Ficha del kit → pestaña **Armados** → **Armar kits** (`inventory.adjust`).
2. Paso 1: **Cantidad de kits** (entero de 1 a 100,000), **Almacén**, **Posición donde quedan los kits** (no puede ser de cuarentena, renta ni cross-dock) y **Notas** (hasta 300 caracteres). Por cada pieza, **«De dónde sale»**: por omisión la sugerida por la rotación de siempre (FEFO/FIFO de la pieza o de la compañía); se puede escoger otra posición o lote. **Cada armado usa un solo lote por pieza** (puede salir de varias posiciones del mismo lote).
3. Paso 2: **Resumen antes de confirmar**: piezas que salen del inventario, kits que entran y la nota del costo. **Armar N kit(s)** confirma.
4. Aviso: «Armado ARM-00001: N kit(s) en A-01.» (con `inventory.value` agrega el costo).

**Qué pasa:** en **una sola transacción** salen las piezas de N kits del inventario («Armado de kit», una salida por cada toma) y entran N kits a la posición destino. **Nada queda «reservado»**: las piezas forman parte del kit y dejan de estar disponibles como piezas. Las piezas salen de lo **disponible** (en mano menos reservado), en posiciones activas del almacén escogido. Dos armados del mismo kit se hacen en fila; dos armados que comparten una pieza nunca dejan existencia negativa (el segundo recibe «Inventario insuficiente…» 409).

#### Desarmar

1. Ficha del kit → **Armados** → en la fila del armado, **Desarmar** (solo si le quedan kits por desarmar; `inventory.adjust`).
2. **Cantidad** (entero, hasta lo que **queda** de ese armado; se puede desarmar **una parte**), **Almacén donde están los kits** (por omisión el del armado), **Posición donde vuelven las piezas** (vacía = cada pieza vuelve a la posición de donde salió; **obligatoria** si los kits están en otro almacén) y **Notas**. Resumen: kits que salen y piezas que vuelven.
3. Aviso: «Desarmado DES-00001: N kit(s); las piezas volvieron a su lote.».

**Qué pasa:** salen N kits y **cada pieza vuelve a su mismo lote** (el del armado), a la posición escogida o a la original, **al costo con que salió**. **Solo se desarman kits disponibles de ese armado**: los reservados por una orden o ya despachados no se desarman. Los kits de armados distintos no se mezclan (con rastreo por lote); sin lote, los kits son intercambiables y se descuentan del armado escogido.

#### Lotes y vencimientos

- Si el kit va por lote, **cada armado crea un lote del kit** con el **mismo número del armado** (`ARM-00001`) y **vence con la pieza que vence primero**: el más cercano de los vencimientos de los lotes de las piezas que salieron (sin vencimiento si ninguna vence).
- Las líneas del armado **recuerdan el lote, la posición, la cantidad y el costo de cada pieza**; por eso al desarmar cada pieza regresa a su lote.
- **Un lote por pieza en cada armado.** Si el lote no alcanza para todos los kits, el mensaje dice para cuántos sí alcanza: arme esos con ese lote y el resto en otro armado con otro lote («Se pueden armar» muestra las dos cuentas: en un armado y juntando lotes).
- Al vender el kit (con lote) se reserva y despacha por la rotación de siempre, como cualquier producto con lote.

#### Costo y valor del inventario

- **Costo del kit = la suma del costo de las piezas que salieron**, según el método de valuación de la compañía (promedio o capas); el costo por kit es ese total entre los kits. Si ninguna pieza tenía costo, el costo del armado queda vacío.
- El **valor total del inventario no cambia** al armar ni al desarmar: lo que salió de las piezas es lo que valen los kits, y al desarmar las piezas vuelven al costo con que salieron.
- El costo solo se ve con `inventory.value` (sin él, la columna sale vacía).
- Si la compañía cambia de método de valuación después de armar, los costos guardados no se recalculan.
- Un kit que entra por un **ajuste manual o un conteo** (sin armado) se valúa como cualquier producto sin capa (su costo de compra, o sin costo) y no toca las piezas.

#### Historial: pestaña «Armados» y Kárdex

- Pestaña **«Armados»** (solo en un kit armado): explicación, existencia, «Se pueden armar», el botón **Armar kits** y el **Historial de armados**: **Armado** (ARM-#####), **Fecha**, **Quién**, **Kits**, **Quedan por desarmar**, **Almacén · posición**, **Lote del kit** (con su vencimiento), **Piezas (lote)**, **Costo** y **Desarmados** (DES-##### y cuántos). La tabla se ordena y se exporta completa (no solo la página que se ve).
- **Kárdex:** cada armado y desarmado deja movimientos con el motivo **«Armado de kit»** o **«Desarmado de kit»** (motivos que asigna el sistema: un ajuste manual no puede usarlos), el documento ARM-##### / DES-##### como origen y la nota «Armado de kit {SKU} · ARM-00001» o «Desarmado de kit {SKU} · DES-00001 · ARM-00001» (más su nota, si la escribió).

#### La composición ya no se cambia

Mientras el kit no tenga armados, movimientos ni existencia, la composición se puede corregir en el editor del producto (`inventory.manage`). **En cuanto tiene algún armado, algún movimiento o existencia/reserva** (también una existencia que vino de un ajuste), la composición queda fija: para otras piezas, **cree un kit nuevo**. El **rastreo** y el **dueño** del kit tampoco se cambian a mano (los deciden las piezas). La pantalla lo dice: «La composición ya no se cambia: cree un kit nuevo.» / «El kit ya tiene armados, movimientos o existencia.».

#### Vender un kit armado

Un kit armado **se vende como cualquier producto**: aparece en el pedido guiado y en la orden de venta como una línea normal (sin piezas debajo, sin «Cambiar» y sin «Ajustable al pedir»), se reserva y se despacha **el kit mismo** (no sus piezas) y se puede poner en listas de precios y en ofertas como cualquier producto. **Sin existencia** no alcanza el inventario y el pedido queda en **backorder**, igual que cualquier producto ([18 §6](18-ordenes-de-venta.md#6-solicitar-la-orden-validar-y-reservar-lote-58)). **No hay sustitución de piezas**: el kit armado ya las tiene dentro. Mandar piezas en su línea da `El producto {SKU} no es un kit.` (400).

### 8b.3 Reglas y mensajes

**Kit armado: composición (alta y `PUT …/assembled-kit`).**

| Caso | Mensaje exacto | HTTP |
|---|---|---|
| Alta de un kit armado con el ajuste de la compañía apagado (Lote 233, §8b.1a) | `La compañía no trabaja con kits armados: actívelo en Ajustes → Operación.` | 422 |
| Sin piezas | `Un kit necesita al menos un componente.` | 400 |
| Más de 50 piezas | `Un kit lleva como máximo 50 componentes.` | 400 |
| Pieza sin producto | `Indique el producto del componente.` | 400 |
| Cantidad de una pieza vacía o 0 | `La cantidad de cada componente debe ser mayor que cero.` | 400 |
| Cantidad con más de 3 decimales | `La cantidad admite como máximo 3 decimales.` | 400 |
| Producto repetido | `El componente {SKU} está repetido.` | 400 |
| El propio kit como pieza (al cambiar la composición) | `El kit {SKU} no puede ser componente de sí mismo.` | 400 |
| Una pieza que es un kit (de oferta o armado) | `{SKU} es un kit: un kit armado no lleva otro kit como pieza.` | 400 |
| Pieza inactiva | `El componente {SKU} está inactivo.` | 400 |
| Pieza de otro dueño de inventario | `El componente {SKU} es de otro dueño de inventario que el kit.` | 400 |
| Pieza que se rastrea por serie | `La pieza {SKU} se rastrea por serie: un kit armado no lleva piezas con serie en esta versión.` | 400 (alta y composición) · 422 (al armar) |
| Pieza que no existe | `Componente no encontrado.` | 404 |
| `trackingType` distinto del que deciden las piezas (alta por el API) | `El rastreo de un kit armado lo deciden sus piezas: debe ser {LOT o NONE} (LOT si alguna pieza se rastrea por lote; NONE si ninguna).` | 400 |
| Cambiar el rastreo del kit al editar el producto | `El rastreo de un kit armado lo deciden sus piezas: no se cambia aquí (cambie la composición mientras el kit no tenga armados, o cree un kit nuevo).` | 422 |
| Cambiar el dueño del kit al editar el producto | `El dueño de un kit armado es el de sus piezas: no se cambia (cree un kit nuevo con las piezas del otro dueño).` | 422 |
| Cambiar la composición de un kit con armados, movimientos o existencia | `El kit {SKU} ya tiene armados, movimientos o existencia: su composición no se puede cambiar. Cree un kit nuevo.` | 409 |
| Armar, desarmar o cambiar la composición de un producto que no es kit armado | `El producto {SKU} no es un kit armado.` | 422 |

**Armar.**

| Caso | Mensaje exacto | HTTP |
|---|---|---|
| Kit sin piezas | `El kit {SKU} no tiene piezas: agregue su composición antes de armar.` | 422 |
| Kit inactivo | `El producto {SKU} está inactivo; no admite entradas de inventario.` | 422 |
| Sin cantidad | `Indique cuántos kits.` | 400 |
| Cantidad no entera o menor o igual a 0 | `La cantidad de kits debe ser un número entero mayor que cero.` | 400 |
| Más de 100,000 kits | `Se arman o desarman como máximo 100,000 kits a la vez.` | 400 |
| Sin posición destino | `Indique la posición donde quedan los kits.` | 400 |
| Armar al crear el producto, sin posición | `Para armar kits al crear el producto indique la posición donde quedan.` | 400 |
| Posición de cuarentena, renta o cross-dock | `La posición {Q-01} es de cuarentena, en renta o de cross-dock: no se usa para armar ni desarmar kits.` | 422 |
| Posición inactiva | `La posición {K-01} está inactiva; no admite movimientos de inventario.` | 422 |
| Varios almacenes y no se indicó | `Indique el almacén: la compañía tiene más de uno.` | 400 |
| Posición, lote, producto o armado que no existe | `Posición no encontrada.` · `Lote no encontrado.` · `Producto no encontrado.` · `Armado no encontrado.` | 404 |
| Escoger un producto que no es pieza | `El producto indicado no es pieza de este kit.` | 400 |
| La misma pieza dos veces en la selección | `La pieza {SKU} está repetida en la selección.` | 400 |
| Lote en una pieza que no se rastrea por lote | `La pieza {SKU} no se rastrea por lote: no indique lote.` | 400 |
| El lote escogido (o sugerido) no alcanza | `El lote {A2} de {SKU} solo alcanza para 2 kit(s): hay 4 disponible y cada kit lleva 2. Arme 2 con ese lote y el resto en otro armado con otro lote.` · `El lote {A1} de {SKU} no alcanza para ningún kit: hay 0 disponible y cada kit lleva 2.` | 409 (`insufficient_stock`) |
| Pieza sin lote que no alcanza | `No hay suficiente {SKU} disponible en {W1} para 3 kit(s): hay 10 y se necesitan 12; alcanza para 2.` | 409 (`insufficient_stock`) |
| Dos armados a la vez sobre la misma pieza (el segundo) | `Inventario insuficiente de {SKU} en {bin}: disponible {x}, solicitado {y}.` | 409 (`insufficient_stock`) |
| Notas de más de 300 caracteres | `Las notas admiten como máximo 300 caracteres.` | 400 |
| Ajuste manual con el motivo «Armado de kit» o «Desarmado de kit» | `El motivo KIT_ASSEMBLY lo asigna el sistema.` (o `KIT_DISASSEMBLY`) | 400 |
| Sin `inventory.adjust` (armar, desarmar o armar al crear) | `Falta el permiso 'inventory.adjust'.` | 403 |

**Desarmar.**

| Caso | Mensaje exacto | HTTP |
|---|---|---|
| Más de lo que queda del armado | `Del armado ARM-00001 quedan 1 kit(s) por desarmar; pidió 2.` | 409 |
| Kits reservados o ya despachados (no disponibles) | `Solo hay 0 kit(s) disponible(s) del armado ARM-00001 en W1 y pidió desarmar 1. Los kits reservados por una orden o ya despachados no se desarman.` | 409 (`insufficient_stock`) |
| Los kits están en otro almacén y no se indicó la posición | `Indique la posición donde vuelven las piezas: los kits están en otro almacén que el del armado.` | 400 |
| Cantidad, posición, notas, almacén, permiso | los mismos de «Armar» | — |

### 8b.3a Qué se puede hacer con un kit armado, según su situación

El armado y el desarmado son **documentos de una sola pasada** (ARM-##### y DES-#####): no tienen estatus ni pasan por el motor de estatus. Lo que cambia es la situación del kit y la del armado.

| Situación del kit armado | Cambiar la composición | Armar | Desarmar | Vender |
|---|---|---|---|---|
| Recién creado, sin armados, movimientos ni existencia | Sí (`inventory.manage`) | Sí | No hay nada que desarmar | Sí, pero sin existencia queda en backorder |
| Con kits en existencia (por armado) | **No** (409, cree un kit nuevo) | Sí | Sí: los kits **disponibles** de cada armado, en parte o todos | Sí |
| Con kits reservados por una orden | No | Sí | Solo los kits no reservados | Sí, hasta lo disponible; el resto queda en backorder |
| Kits ya despachados o vendidos | No | Sí | Esos kits ya no se desarman | Según su existencia |
| Kit inactivo | — | **No** (422) | No se revisa | — |

| Situación de un armado (ARM-#####) | ¿Se puede desarmar? |
|---|---|
| Le quedan kits por desarmar (`Quedan por desarmar` mayor que 0) | Sí, hasta lo que queda y solo con kits disponibles de ese armado |
| Ya se desarmó por completo | No: `Del armado {número} quedan 0 kit(s) por desarmar; pidió N.` (409); la pantalla no ofrece «Desarmar» en esa fila |

### 8b.3b «No sustituible» (Lote 230, 2026-11-09)

**Qué hace.** Desde el Lote 231 esto vale **solo en el kit de oferta**. Por regla, **toda pieza de un kit de oferta es sustituible**: al pedir, el vendedor puede cambiarla por otro producto de la **misma categoría exacta**
(la subcategoría, si la tiene), con **exactamente el mismo precio de venta** y en la **misma cantidad**; el precio del kit no cambia. Lo que se marca es **lo
que no** se puede sustituir: la casilla **«No sustituible»** de la pieza. Detalle del uso al pedir: [18 §17.1](18-ordenes-de-venta.md#171-cambiar-una-pieza-del-kit-al-pedir-lote-230).
**Un kit armado no tiene esta casilla** (no hay sustitución: sus piezas ya están dentro).

**Quién y dónde.** `sales.pricelist`, en la ventana del kit de una oferta: **Contabilidad → Precios y ofertas → la oferta → «Crear un kit nuevo»** (o «Cambiar kit» mientras el kit no se haya usado): cada pieza lleva la casilla **«No sustituible»**, desmarcada por omisión («Al pedir, una pieza se puede cambiar por otra de la misma categoría y el mismo precio. Marque «No sustituible» en las que no.»). Desde el Lote 231 **ya no se pone en Productos**: la pestaña «Kit» del editor del producto no existe. Detalle: [47 §4.4](47-precios-y-ofertas.md#44-kits-de-oferta-y-la-biblioteca-lote-231).

**Reglas.**
- Una pieza **sin categoría** o **sin precio de venta** no tiene sustitutos (aunque no esté marcada): asigne la categoría y el precio de venta al
  producto ([§2.4](#24-medidas-y-peso-con-su-unidad-y-el-editor-ancho-lote-230-2026-11-09) y [§2.5](#25-foto-del-producto-y-categoría-con-subcategoría-lote-229-2026-11-09)).
- La marca se guarda **por pieza y por kit**: el mismo producto puede ser sustituible en un kit y no sustituible en otro. La marca cuenta como parte de la **composición**: una vez usado el kit, no se cambia.
- «**Ajustable al pedir**» **no cambia**: sigue permitiendo cambiar cantidades de las piezas en la orden sin tocar el precio, **solo en un kit de oferta**. Es independiente de la
  sustitución (se pueden usar las dos).
- No hay permiso aparte para sustituir: lo decide esta definición del kit y basta `sales.create` en el pedido.

**API.** `components[].notSubstitutable` (`true` = no sustituible) en `POST /api/v1/offers/kits`, `POST /api/v1/offers/{publicId}/kits` y `PATCH /api/v1/offers/kits/{productPublicId}`.

### 8b.3c Kit de oferta y kits viejos (Lote 231)

- **Kit de oferta.** Es un producto de tipo KIT **sin existencia** marcado como kit de oferta. Se crea, se reutiliza y se cambia **solo desde las ofertas** ([47 §4.4](47-precios-y-ofertas.md#44-kits-de-oferta-y-la-biblioteca-lote-231)). **No sale en Productos e inventario**: ni en la lista, ni en sus conteos y tabletas, ni en el filtro de marcas, ni en la exportación de la tabla, ni en la importación (no se actualiza por ahí), ni en lo que se manda a integraciones, ni en las vistas e indicadores de productos. Tampoco entra en el valor del inventario, los conteos cíclicos ni el Kárdex (no tiene saldos). Su **ficha por identificador** y las órdenes y facturas que lo usaron lo siguen nombrando.
- **Kits de los lotes 68 a 70 (sin marca de oferta).** No se conoce ninguno en las bases de datos; si existiera uno: se sigue vendiendo como antes (a su precio, con sus piezas, sin cambiar piezas ni ajustar al pedir) y solo se edita por el API (`PUT /api/v1/products/{publicId}/kit`), porque la pestaña «Kit» ya no existe.
- **`PUT /api/v1/products/{publicId}/kit` desde el Lote 231:**

| Caso | Mensaje exacto | HTTP |
|---|---|---|
| Convertir un producto normal en kit | `Un producto ya no se convierte en kit desde Productos: un kit que se arma al pedir se crea como kit de oferta en Contabilidad → Precios y ofertas.` | 422 |
| Cambiar o volver normal un kit de oferta | `El kit {SKU} es un kit de oferta: se cambia en Contabilidad → Precios y ofertas, no en Productos.` | 422 |

- **Reglas de las piezas de un kit de oferta** (y de un kit viejo):

| Situación | Mensaje | HTTP |
|---|---|---|
| Sin componentes | `Un kit necesita al menos un componente.` | 400 |
| Más de 50 componentes | `Un kit lleva como máximo 50 componentes.` | 400 |
| Cantidad de un componente 0 o vacía | `La cantidad de cada componente debe ser mayor que cero.` | 400 |
| Producto repetido | `El componente {SKU} está repetido.` | 400 |
| El kit como componente de sí mismo | `El kit {SKU} no puede ser componente de sí mismo.` | 400 |
| Un componente que ya es kit | `{SKU} es un kit: un kit no puede llevar otro kit como componente.` | 400 |
| Componente inactivo | `El componente {SKU} está inactivo.` | 400 |
| Componente de otro dueño de inventario | `El componente {SKU} es de otro dueño de inventario que el kit.` | 400 |
| Componente que no existe | `Componente no encontrado.` | 404 |
| Kit viejo: volverlo normal cuando una orden ya lo usó | `El kit {SKU} ya se usó en órdenes de venta: no se puede volver un producto normal.` | 409 |
| Kit viejo: convertir (solo por el API) un producto que tiene existencia | `{SKU} tiene existencia: no se puede convertir en kit mientras tenga existencia o reservas.` | 409 |
| Recibir, ajustar o mover existencia de un kit (de oferta o viejo) | `{SKU} es un kit: no tiene existencia propia. Los movimientos se hacen sobre sus componentes.` | 400 |

Un kit armado **sí** tiene existencia: esos movimientos son válidos en él.

### 8b.4 Para soporte

- **Ajuste «trabaja con kits armados» (Lote 233):** columna `Tenant.UsesAssembledKits` (BIT, 0 por omisión), sección «2026-11-10 — Lote 233» de `Diseño/logistica-db-update.sql` (idempotente; al crear la columna deja en 1 a las compañías que ya tenían algún producto `ASSEMBLED_KIT`). Si un usuario dice «no me sale la pregunta del kit», revise primero este ajuste. Solo lo consulta el alta (`AssembledKitService.CreateAsync`).
- **Kit armado (Lote 232):** el producto es de tipo `ASSEMBLED_KIT` (catálogo `ProductType`); su composición está en `ProductKitComponent`. Tablas `KitAssembly` y `KitAssemblyLine` (armados y lo que salió de cada pieza: lote, posición, cantidad por kit, cantidad, devuelta y costo) y `KitDisassembly` y `KitDisassemblyLine` (desarmados). Contadores por compañía `KITASSEMBLY` (ARM-#####) y `KITDISASSEMBLY` (DES-#####). Motivos de ajuste de sistema `KIT_ASSEMBLY` y `KIT_DISASSEMBLY`; EntityType `KIT_ASSEMBLY` y `KIT_DISASSEMBLY`. Sección «2026-11-10 — Lote 232» de `Diseño/logistica-db-update.sql` (idempotente, solo agrega).
- Armar y desarmar pasan por el libro de inventario (`InventoryLedger`) como movimientos de **ajuste** con esos motivos; el documento ARM/DES es el origen que ve el Kárdex. El bloqueo del encabezado del kit pone en fila dos armados del mismo kit.
- Cuántos kits se pueden armar: `canAssemble` (en un armado, un lote por pieza) y `canAssembleTotal` (juntando lotes) por almacén; se calculan leyendo saldos sin bloquear, así que son orientativos.
- **Kit de oferta (Lote 231):** columna `Product.IsOfferKit` (BIT) e índice filtrado `IX_Product_OfferKit`; la sección «2026-11-10 — Lote 231» de `Diseño/logistica-db-update.sql` marcó los kits que el Lote 229 había atado a una oferta. `Product.OfferId` **ya no se lee ni se escribe** (la columna se queda). Ver [47 §10](47-precios-y-ofertas.md#10-para-soporte).
- Lote 230: columna `ProductKitComponent.NotSubstitutable` (BIT, 0 = sustituible) y `SalesOrderLineComponent.SubstitutedProductId` (la pieza original cuando el vendedor la cambió; `ComponentProductId` guarda la pieza real); sección «2026-11-09 — Lote 230» de `Diseño/logistica-db-update.sql`.
- Lotes 68 a 70: tabla `ProductKitComponent` (kit → componente → cantidad, único por par) y columnas `Product.ProductTypeLookupId` (catálogo `ProductType`: STANDARD / KIT / ASSEMBLED_KIT; NULL = normal) y `Product.KitAdjustable`, sección **2026-10-16 (p)**.
- Un kit armado puede ser pieza de un kit de oferta: hoy el sistema solo rechaza como pieza el tipo KIT, así que no está bloqueado ni se probó.
- La app del almacén (aparato) no arma ni desarma; un kit armado se trata como un producto con lote. No se probó con el aparato.
- Cambios de tipo y de composición del producto quedan en la bitácora del producto; los armados y desarmados, en la bitácora con el tipo de entidad `KIT_ASSEMBLY` / `KIT_DISASSEMBLY`.

### 8b.5 Recolectar un kit (Lote 70)

`POST /api/v1/pick-batches` (y `collect-and-pack`, y el despacho manual) aceptan una línea con un **kit de oferta** (o un kit viejo, tipo KIT): se **explota** en una línea por componente (cantidad por kit × kits),
cada una con su posición por FEFO/FIFO como cualquier producto; todo en la misma recolección y la misma transacción. **Un kit armado no se explota**: se recolecta, se empaca y se despacha **el kit mismo**, como cualquier producto con su posición y su lote (Lote 232).

- En el Kárdex, cada salida lleva la nota `{KIT} × n · EMP-#####` (o `DMA-…` en un despacho manual).
- Las líneas de la recolección anotan el kit (`KitProductId`) y cuántos kits representa (`KitQuantity`, una sola vez por kit).
- Un kit se recolecta en **piezas enteras** y **no admite posición, lote ni series**; si no alcanza algún componente, 409 `insufficient_stock` con el faltante de ese componente y no sale nada.
- Eliminar la recolección devuelve todos los componentes a su posición (como siempre).
- Un kit y un componente suyo en la misma recolección **comparten el mismo saldo** (no se cuenta dos veces).

| Situación | Mensaje | HTTP |
|---|---|---|
| Posición, lote o series en una línea de kit | `Un kit se recolecta por sus componentes: no se escoge posición, lote ni series.` | 400 |
| Cantidad con decimales | `El kit {SKU} se pide en piezas enteras.` | 400 |
| Kit sin componentes | `El kit {SKU} no tiene componentes: defínalos antes de venderlo.` | 400 |
| No alcanza un componente | el mensaje de inventario insuficiente de ese componente | 409 |

La pantalla de Recolección todavía no ofrece kits en su selector (muestra productos con existencia): se usan desde las órdenes de venta o por el API.

### 8b. Importar proveedores con una plantilla (2026-10-21)

Segunda entidad del motor genérico de plantillas. **Quién puede:** `purchasing.manage` (módulo Compras); ver las plantillas, `purchasing.view`.

**Cómo se usa:** Compras → Proveedores → **Importar**: igual que en Productos (§2b): plantilla, archivo CSV o .xlsx, **Revisar** (no guarda nada) e **Importar N** (crea las filas válidas). **Solo crea**: un proveedor activo con el mismo nombre se rechaza.

**Plantilla (Kind `SUPPLIER`):** `GET/POST /api/v1/suppliers/import-templates`, `GET/PATCH …/{publicId}`, `POST …/{publicId}/deactivate|reactivate`, `GET …/fields`; también en Integraciones → Plantillas (pestaña Proveedores). Campos: `name` (obligatorio, siempre en columna), `contactName`, `phone`, `phoneCountryCallingCode`, `email`, `paymentTerm`, `notes`. `name`, `contactName`, `phone` y `email` no admiten valor por defecto. **Importar:** `POST /api/v1/suppliers/import` (multipart: `templatePublicId`, `file`, `commit`).

| Mensaje | HTTP / dónde | Qué hacer |
|---|---|---|
| «La plantilla debe incluir la columna name.» | 400, plantilla | Agregue la columna name. |
| «El campo name no admite valor por defecto.» (y contactName, phone, email) | 400, plantilla | Esos datos trae cada fila. |
| «El proveedor está repetido en el archivo.» | fila | El mismo nombre dos veces en el archivo. |
| «Ya existe un proveedor activo con ese nombre.» (y las demás reglas del alta manual: correo, teléfono, condición de pago, largos) | fila | Son las mismas del alta manual de proveedores (§8). |

## 9. Cruce de plataforma (demo): citas y planes

Qué hace: agenda citas de plataforma (llegada/salida) y arma planes de cruce de plataforma que asignan líneas de recibos
**abiertos** (se reparten al confirmar el recibo, con el faltante outbound visible por asignación) o **confirmados**
(reduce directamente el putaway pendiente). Lo asignado en la zona de staging queda **reservado** en el ledger
(no lo toma ninguna recolección, putaway ni transferencia) hasta que se mueve o se cancela.

Este módulo es una **demostración funcional**: viene **apagado** por defecto para el tenant.

**Recibos directos (Lote 16).** La asignación contra un recibo **ya confirmado** (el modo "b" de las asignaciones) depende del acomodo pendiente: reduce la tarea `PUTAWAY` que queda por hacer. Un recibo
**directo** confirmado no tiene tareas de acomodo (la mercancía ya está en su posición destino), así que **no admite** asignaciones de cruce de plataforma después de confirmar. Por el código, el servidor
responde 422 `El recibo de la línea no admite asignaciones (eliminado o sin putaway pendiente).` si la línea no tiene posición de recepción, o 409 `La cantidad excede lo disponible para cruce de plataforma (0).`
(no se probó en un recibo real). Para cruzar mercancía en un almacén directo, asigne el cruce **mientras el recibo está abierto** (el modo "a" de las asignaciones): la línea con cruce entra a la posición de recepción, no exige destino y su remanente genera la
tarea de acomodo hacia su destino (sección 4.1).

Quién puede: `inventory.view` (listar y consultar); `warehouse.crossdock` (agendar/reprogramar/cambiar estatus de
citas; crear plan, asignar, cancelar asignación, mover, completar). Módulo **CROSSDOCK** (apagado por defecto).

Cómo se usa:
- `GET /api/v1/dock-appointments?warehousePublicId=&dockId=&fromUtc=&toUtc=&status=`.
- `POST /api/v1/dock-appointments` — `{ "warehousePublicId": "...", "dockId": 1, "direction": "INBOUND",
  "scheduledStartUtc": "...", "asnId": 3 }` (o `tripPublicId`, nunca ambos).
- `PATCH /api/v1/dock-appointments/{id}`, `POST .../{id}/status`.
- `GET/POST /api/v1/cross-dock-plans`, `GET .../{id}/candidates`.
- `POST /api/v1/cross-dock-plans/{id}/allocations` — `{ "receiptLineId": 10, "orderPublicId": "...", "quantity": 4 }`.
- `DELETE /api/v1/cross-dock-plans/{id}/allocations/{allocationId}?comment=`.
- `POST /api/v1/cross-dock-plans/{id}/allocations/{allocationId}/move`.
- `POST /api/v1/cross-dock-plans/{id}/complete`.
- El movimiento también se dispara desde la cola: `POST /api/v1/warehouse-tasks/{id}/complete` sobre la tarea
  `CROSSDOCK` (exige que la cantidad completada sea exactamente la confirmada).

### Validaciones

| Campo / caso | Mensaje exacto | HTTP |
|---|---|---|
| Módulo apagado | `El módulo 'CROSSDOCK' no está habilitado para esta compañía.` | 403 |
| Solapamiento en la plataforma | `La plataforma ya tiene una cita que se solapa con ese horario.` | 409 |
| Fin no posterior al inicio | `El fin de la cita debe ser posterior a su inicio.` | 400 |
| Fuera del horizonte (ayer a +90 días) | `La cita debe agendarse entre ayer y los próximos 90 días.` | 400 |
| Dirección incompatible con el tipo de plataforma | `La plataforma es de tipo {tipo}; no admite citas de {dirección}.` | 400 |
| Aviso de llegada y viaje a la vez | `Una cita se enlaza a un aviso de llegada o a un viaje, no a ambos.` | 400 |
| Aviso de llegada con dirección de salida | `Una cita de un aviso de llegada debe ser de entrada (INBOUND).` | 400 |
| Reprogramar una cita que no está agendada | `La cita solo se reprograma mientras está agendada.` | 422 |
| Cantidad de asignación ≤ 0 / > 3 decimales / no entera con serie | `La cantidad debe ser mayor que cero.` / `La cantidad admite como máximo 3 decimales.` / `En productos con serie la cantidad debe ser entera.` | 400 |
| Asignación por encima de lo disponible | `La cantidad excede lo disponible para cruce de plataforma ({disponible}).` | 409 |
| Orden no apta para asignación (cancelada, entregada, de baja) | `La orden no admite asignaciones (cancelada, entregada o dada de baja).` | 400 |
| Zona de staging fuera de tipo CROSSDOCK/STAGING | `La zona de staging del plan debe ser de tipo CROSSDOCK o STAGING.` | 400 |
| Mover con el recibo todavía abierto | `La recepción de la línea todavía no se confirma; la mercancía se mueve después de confirmar.` | 422 |
| Mover una asignación sin nada confirmado | `La asignación no recibió mercancía al confirmar; cancélela.` | 422 |
| Completar la tarea `CROSSDOCK` con una cantidad distinta de la confirmada | `La tarea de cruce de plataforma se completa por la cantidad confirmada ({qty}).` | 400 |
| Completar el plan con asignaciones pendientes | `Mueva o cancele las asignaciones pendientes antes de completar el plan.` | 422 |
| Plan ya completado | `El plan ya fue completado.` | 422 |
| Plataforma inactiva | `La plataforma está inactiva; reactívela o elija otra.` | 422 |
| Cita/plan/asignación de otro tenant o inexistente | `Cita no encontrada.` / `Plan de cruce de plataforma no encontrado.` / `Asignación no encontrada.` | 404 |

### Estatus y transiciones

`AppointmentStatus`: **SCHEDULED** (inicial) → **ARRIVED** → **COMPLETED** (terminal); **NO_SHOW** (lateral,
motivo en el comentario del historial) y **CANCELLED** (terminal) desde `SCHEDULED`. Efecto
`DockAppointmentStatusEffect`: `ARRIVED` ocupa la plataforma (`FREE→OCCUPIED`); `COMPLETED`/`NO_SHOW`/`CANCELLED` lo
liberan (`OCCUPIED→FREE`) si no queda otra cita `ARRIVED` en él.

`CrossDockStatus`: **OPEN** (inicial) → **ALLOCATED** (con la primera asignación) → **COMPLETED** (terminal, solo
si ninguna asignación sigue `PLANNED`).

`AllocationStatus`: **PLANNED** (inicial) → **MOVED** (terminal, tras el `CROSSDOCK` que saca la mercancía del
inventario) o **CANCELLED** (terminal, libera la reserva; si ya tenía algo confirmado, ese remanente vuelve a
`PUTAWAY`).

---

## 10. Permisos y módulos (resumen)

| Permiso | Categoría | Qué habilita |
|---|---|---|
| `inventory.view` | WAREHOUSE | Ver almacenes, productos, inventario, recibos, tareas, conteos, recolecciones, citas y planes de cruce de plataforma |
| `inventory.manage` | WAREHOUSE | Gestionar productos y categorías (y la composición de un kit armado, Lote 232) |
| `inventory.adjust` | WAREHOUSE | Ajustar/transferir inventario, armar y desarmar kits (Lote 232), conciliar ("Ejecutar conciliación", estado de la revisión automática), resolver descuadres, resolver faltantes de compra |
| `warehouse.manage` | WAREHOUSE | Gestionar almacenes, zonas, posiciones, plataformas; asignar/cancelar tareas |
| `warehouse.receive` | WAREHOUSE | Recibir mercancía (ASN y recibos); completar tareas `PUTAWAY` |
| `warehouse.pick` | WAREHOUSE | Recolectar y empacar; completar tareas `REPLENISH`; correr el reabasto |
| `warehouse.count` | WAREHOUSE | Conteo cíclico completo, incluidas la confirmación ("Confirmar conteo y ajustar"), "Conteo de lo cambiado" y, desde el Lote 21, la vista previa de la reconciliación, "Por revisar" y "Cerrar los que cuadran" |
| `warehouse.count.capture` | WAREHOUSE | Lote 8A: contar a ciegas (alta, captura, lo encontrado y terminar) sin ver lo esperado ni reconciliar; implícito en `warehouse.count`. Lote 21: también crear una posición provisional desde el conteo |
| `warehouse.crossdock` | WAREHOUSE | Citas y planes de cruce de plataforma; completar tareas `CROSSDOCK` |
| `purchasing.view` | PURCHASING | Ver proveedores y órdenes de compra |
| `purchasing.manage` | PURCHASING | Gestionar proveedores y órdenes de compra |
| `purchasing.receive` | PURCHASING | Recibir mercancía contra una orden de compra (existía desde antes de este lote) |

Plantillas de rol: `inventory.view` lo reciben además el Operador de almacén, Solo lectura y Facturación; los
otros tres permisos `WAREHOUSE` nuevos (`inventory.manage`, `inventory.adjust`, `warehouse.manage`) solo los tiene
el administrador del tenant por defecto.

Módulos: **WMS_LOTSERIAL** y **PURCHASING** vienen encendidos por defecto; **CROSSDOCK** apagado (demo).

Lote 14: un permiso nuevo, `pulse.attention` (categoría PULSE), para ver "Necesita tu atención" en el Pulso (capítulo 07, sección 4);
la plantilla del Operador de almacén, Facturación, Solo lectura y el administrador lo traen, y una sola vez se propagó a los roles
de compañía que ya tenían `inventory.view`. Los descuadres los ve `inventory.view` y los resuelve `inventory.adjust`; "lo cambiado" pide
`warehouse.count`. `GET /api/v1/warehouses/bins/search` pide `inventory.view`. El total es de 66 permisos.

Lote 16: no hay permisos ni módulos nuevos (el total de permisos no cambia). `GET /api/v1/receipts/{publicId}/lines/{lineId}/target-suggestions` pide `inventory.view`; `POST
/api/v1/receipts/{publicId}/targets/suggest`, `warehouse.receive`; el modo de recepción del almacén y su posición por defecto, `warehouse.manage`; el modo del recibo y el
destino de cada línea, `warehouse.receive`. La prueba de seguridad de controladores pasa de 121 a 123 acciones.

Informe Productos por posición: no hay permisos ni módulos nuevos. `GET /api/v1/warehouses/{publicId}/bin-products` pide `inventory.view`, módulo
**WMS_LOTSERIAL** (reemplaza a `bin-sheets` y `bin-sheets/mark-printed` del Lote 23). La prueba de seguridad de controladores pasa de 130 a 129 acciones.

Lote 26 (Rentas R0): `POST /api/v1/products/{publicId}/convert-to-serial` pide `inventory.manage` en el controlador e `inventory.adjust` en el
servicio, módulo **WMS_LOTSERIAL**. No hay permisos ni módulos nuevos; la prueba de seguridad de controladores pasa de 130 a 131 acciones.

Lote 12: `GET /api/v1/products/brands` pide `inventory.view` (como la lista de productos) y `POST
/api/v1/warehouses/{publicId}/bins/capacity` pide `warehouse.manage` (como editar una posición). No hay permisos nuevos.

Excepción (Lote 11): `GET /api/v1/postal-localities` (lista de ciudades y códigos postales) no pide permiso ni módulo, solo una
sesión iniciada. La pantalla solo lo consulta cuando alguien con `warehouse.manage` abre el selector de ciudad al crear o
editar un almacén.

## Capa de costo del recibo (Lote 147, 2026-10-20)
Al **confirmar** un recibo, cada línea con cantidad recibida congela su **costo unitario** y de dónde salió: **«Costo de la orden de compra»** (si el recibo viene de una orden de compra), **«Precio del aviso de llegada»** (si el aviso trae precio) o **«Costo del producto»** (el costo de compra del catálogo). Se ve en la columna **Costo unitario** de un recibo confirmado (el origen, al pasar el cursor). Cambiar después el costo del producto, el precio del aviso o el costo de la orden **no** cambia el costo ya congelado.
- **Precio en el aviso de llegada (opcional):** en *Nuevo aviso de llegada*, columna «Precio unitario (opcional)» por línea; solo avisos de un cliente. Error 400: «El precio unitario debe ser cero o mayor y de 4 decimales como máximo.» / «El precio unitario excede el máximo permitido.»
- Los recibos confirmados antes de esta versión no tienen costo congelado.

## Valuación del inventario (Lote 148, 2026-10-20)
- **Método (Ajustes de la compañía → Operación → «Valuación del inventario»):** *Costo promedio* (por omisión) o *Por capas (lo primero que entró)*. Se basa en el costo congelado de cada recibo (ver «Capa de costo del recibo»). Cambiarlo afecta las salidas y los reportes **nuevos**; lo ya registrado no se reescribe.
- **Costo de las salidas:** al recolectar, despachar manualmente o despachar una venta o un aviso de salida, el costo unitario que se congela en la línea es el promedio de lo recibido o el de la capa más vieja que aún queda, según el método. Sin capas (inventario anterior), es el costo del producto.
- **Reporte «Valor del inventario»** (Productos e inventario → pestaña **Valor del inventario**; permiso `inventory.value`, que traen Administrador y Facturación): por producto con existencia, lo que hay en mano, su costo unitario y su valor; totales de todo el filtro (valor, unidades, **unidades sin costo**, método). Filtros: almacén y buscador (SKU o nombre). Se puede exportar completo. Una fila con «Sin costo» tiene unidades sin costo en ningún lado: capture el costo de compra del producto.

## El recibo exige documento (Lote 149, 2026-10-20)
Ajustes de la compañía → Operación → **Entradas** → «El recibo exige documento»: *Libre* (por omisión), *Aviso de llegada u orden de compra*, *Solo aviso de llegada* o *Solo orden de compra*. Con cualquier valor distinto de Libre no se puede crear un recibo **a ciegas** ni una **devolución manual** (HTTP 409): «La compañía exige recibir contra un documento (aviso de llegada u orden de compra). Escójalo; no se puede recibir sin documento.» (o la variante «…contra un aviso de llegada…» / «…contra una orden de compra…»). Si el documento no es del tipo exigido: «La compañía exige recibir contra un aviso de llegada de un cliente, no contra una orden de compra.» / «La compañía exige recibir contra una orden de compra, no contra el aviso de llegada de un cliente.» Los recibos de una devolución de venta no se ven afectados.

## Precio del producto en el aviso de llegada (2026-10-20)

Al elegir el producto en una línea del aviso de llegada, el **precio unitario** se precarga con el costo que tiene el producto (si no se había escrito otro). Al guardar el aviso (`POST /asns`, campo `unitPrice` y `updateProductPrice` por línea):
- Si el producto **no tiene costo** (vacío o cero) y la línea trae un precio mayor que cero, el producto toma ese precio (si varias líneas son del mismo producto, gana la primera). El cambio queda en la auditoría del producto.
- Si el producto ya tiene un costo **distinto** al escrito, la pantalla muestra «ⓘ El producto tiene guardado X; este precio es distinto.» (no bloquea). Quien tiene `inventory.manage` ve la casilla «Actualizar el precio del producto con este»; marcándola, el producto toma el precio escrito.
- Si es igual, no se toca nada. Una capa de costo ya congelada nunca cambia.

Error: 403 «Actualizar el precio del producto requiere el permiso de administrar inventario.» (se pidió actualizar sin `inventory.manage`).

### Lo mismo en la orden de compra

La línea de la orden de compra (alta y edición, `POST/PATCH /purchase-orders`, `unitCost` y `updateProductPrice`) funciona igual: el costo se precarga con el del producto elegido; el producto sin costo toma el escrito en la primera línea que lo trae; con otro costo guardado aparece el aviso «ⓘ El producto tiene guardado X; este precio es distinto.» y, con `inventory.manage`, la casilla «Actualizar el precio del producto con este». Si el costo se omite, la línea usa el del producto y nada cambia. Mismo 403 sin el permiso.

## Aviso de llegada: lote, vencimiento y edición (Lote 157, 2026-10-20)

**Para qué es el lote en la línea.** El cliente anuncia *qué lote* viene en esa línea y *cuándo vence*, para que el receptor compare contra lo que llega y para que el lote nazca ya con su vencimiento al recibir (antes el receptor lo capturaba a mano). Por eso **solo sale en productos por lote**: en uno sin lote no aparece ni el lote ni el vencimiento. El vencimiento solo se acepta junto con el número de lote (400 «El vencimiento solo se indica junto con el número de lote.»). **Lote 262:** el lote sigue siendo opcional, pero si la línea lo trae, el vencimiento es obligatorio (400 «Indique el vencimiento del lote.» en `lines[i].expiryDate`); al recibir, un producto por lote siempre exige lote y vencimiento ([capítulo 71](71-recibo-lotes-y-reparto.md)).

**Editar antes de que llegue** (`PATCH /asns/{id}`, `warehouse.receive`; botón «Editar» en la lista de avisos): se cambian el almacén (por si se recibe en otro), la referencia, la llegada esperada y/o las líneas (se reemplazan todas, con las mismas reglas del alta). El cliente no cambia. Solo mientras el aviso siga esperado y sin recibo abierto; con un recibo abierto, 409 «El aviso de llegada tiene un recibo abierto; elimínelo antes de editarlo.»; cancelado o ya recibido, 422 «El aviso de llegada no está pendiente de recibir.»; uno nacido de una orden de compra, 409 «Un aviso de llegada nacido de una orden de compra se cambia en la orden de compra.»

**Avisos (Reglas de aviso):** Aviso de llegada solicitado, modificado, recibido y cancelado (manual 14).

## Kárdex: filtro de zona y barra pareja (Lote 159)

El Kárdex tiene un filtro **Zona** (entre Almacén y Posición; selección múltiple con buscador; ofrece las zonas de los almacenes elegidos o de todos). `GET /inventory/transactions` y `/transactions/summary` aceptan `zoneIds` y lo resuelven a las posiciones de esas zonas (junto con posiciones elegidas deben cumplirse las dos). La barra de filtros reparte los 14 filtros en columnas iguales (5 en pantalla ancha) para que las filas queden parejas. En Saldos y Conciliación el filtro de zona **sí se aplica** desde 2026-10-21: `GET /inventory/balances` y `GET /inventory/discrepancies` aceptan `zoneIds` (las posiciones de esas zonas; en Conciliación, el total de un producto sin posición queda fuera).

**Tareas de acomodo (Lote 160):** ya no se cancelan desde la pantalla. La mercancía de un recibo confirmado ya está recibida (el aviso o la orden quedan como recibidos): una tarea de acomodo solo se asigna, se inicia y se completa (o se reparte en varias posiciones); para moverla a otro lado después se hace una transferencia. Se pueden hacer a nivel del recibo («Asignar todas», «Iniciar todas», «Completar todas»). El reabasto sí se sigue pudiendo cancelar.

## Recibo con tandas (Lote 174, 2026-10-21)

**Qué es.** Cuando el camión llega por partes, el recibo se puede **confirmar por tandas**: cada tanda mete al inventario (posición de recepción) lo recibido hasta ese momento y saca sus tareas de acomodo, **y el recibo sigue abierto** para lo que falte. La **confirmación final** de siempre asienta el resto, cierra el recibo y marca el aviso como recibido. Un recibo que nunca usa tandas se comporta exactamente igual que antes.

**Quién puede.** Permiso `warehouse.receive`, módulo Almacén. Pantalla: Recibo → ficha del recibo → botón **«Confirmar tanda»** (encima de «Confirmar recibo»). Endpoint: `POST /api/v1/receipts/{id}/confirm-batch` (cuerpo opcional con `comment` y `rowVersion`).

**Cómo se usa.**
1. Capture lo recibido en cada línea como siempre.
2. Pulse «Confirmar tanda»: entra al inventario lo recibido y aún no confirmado de cada línea; se crea una tarea de acomodo por línea con esas unidades. Se registra la tanda (número, quién, cuándo, líneas y unidades) en «Tandas confirmadas».
3. Siga capturando (suba lo recibido de la línea) y confirme otra tanda, o cierre con «Confirmar recibo».

**Qué entra y qué espera.** Entran a la tanda las líneas con unidades nuevas. **Lote 187:** los productos con **número de serie** entran cuando la línea tiene **una serie por cada unidad recibida** (se asientan solo las series nuevas), y el **daño declarado se reporta con la tanda** (reporte DAN; esas unidades no se acomodan). **Esperan la confirmación final**: las series incompletas y las líneas con **cruce de muelle** asignado (la pantalla lo indica: «esperan la confirmación final»).

**Cómo se asienta.** Una tanda registra la entrada (RECEIPT) hasta lo esperado de la línea y, si se recibe de más, el exceso como ajuste de diferencia de recibo. **El faltante no se asienta en una tanda**; se asienta, si queda, en la confirmación final (igual que antes). Lo asentado entre tandas y cierre siempre suma exactamente lo recibido. La orden de compra recibe cada tanda por separado (queda «Recibida parcial» hasta que se complete). El costo de la línea se congela en la primera tanda.

**Qué se bloquea con tandas confirmadas.**
- No se puede bajar lo recibido de una línea por debajo de lo ya confirmado en tandas, ni cambiar su producto o lote, ni quitarla, ni eliminar el recibo.
- El daño declarado de una línea (total) no puede quedar por debajo de lo ya reportado en tandas ni sumar más que lo recibido; las series ya asentadas no se cambian ni se quitan.
- Un recibo **directo** a posición no admite tandas (cada línea ya entra a su posición al confirmar).

**Estatus.** La tanda no cambia el estatus (el recibo sigue Recibiendo o Discrepancia). En la confirmación final el recibo pasa a Recibido (o Recibido con diferencia); si ya no queda ninguna tarea de acomodo abierta pasa a Acomodado de inmediato, y si quedan tareas de tandas abiertas pasa a Acomodado cuando se complete la última.

**Mensajes y códigos.**
| Situación | Mensaje | HTTP |
|---|---|---|
| Recibo directo | `Un recibo directo no admite tandas: cada línea ya entra a su posición destino al confirmar.` | 422 |
| Sin unidades nuevas | `No hay unidades nuevas por confirmar: capture lo recibido en al menos una línea antes de confirmar una tanda.` | 422 |
| Bajar lo recibido de lo confirmado | `No se puede dejar lo recibido por debajo de lo ya confirmado en tandas.` (`receivedQty`) | 400 |
| Cambiar producto/lote o quitar la línea | `La línea ya tiene unidades confirmadas en tandas: no se puede cambiar su producto ni su lote, ni quitarla del recibo.` | 409 |
| Eliminar un recibo con tandas | `El recibo ya tiene tandas confirmadas: no se puede eliminar.` | 409 |
| Lote faltante en una línea de la tanda | el mismo error por línea (`lines[i]`) de la confirmación final | 400 |

**Casos frecuentes.** Ver las preguntas de «Recibo con tandas» en el FAQ.

## Recolección maestra: varios documentos, un envío (Lote 176, 2026-10-21)

**Qué es.** La **recolección maestra** reúne varios documentos —órdenes de venta y/o avisos de salida— **del mismo cliente y almacén** que se recolectan **juntos** y salen en **un solo envío**. Cada documento conserva su propia recolección (sus movimientos, su reserva, su estatus y su avance, como siempre); la maestra es el documento que los junta, con un número EMP-##### (el del envío), y muestra **todos los movimientos**: de qué posición salió qué, con su lote y para cuál documento.

**Reglas decididas por el dueño.**
- Se arma **al recolectar**: se eligen los documentos y se recolecta todo junto. **No se suman documentos después**; si llega otro, se crea otra recolección.
- **Un solo cliente y un solo destino**: documentos de clientes distintos no se mezclan. Si se quieren destinos distintos, se hacen recolecciones distintas.
- De **2 a 20 documentos**. Sin indicar líneas se recolecta **todo lo reservado** de cada documento; también se pueden indicar líneas, cantidades, posición y lote (igual que el despacho de un documento).

**Quién puede.** Recolectar, empacar y eliminar: permiso `warehouse.pick` (empacar además `orders.create`; eliminar una empacada, `orders.cancel`), módulo Almacén (con órdenes de venta, también ese módulo). Ver: `inventory.view`.

**Endpoints.** `POST /api/v1/pick-batches/groups` (recolectar), `GET /api/v1/pick-batches/groups` (lista; filtros `search`, `status`), `GET /api/v1/pick-batches/groups/{id}` (ficha con documentos y movimientos), `POST /api/v1/pick-batches/groups/{id}/pack` (empacar: UN envío), `DELETE /api/v1/pick-batches/groups/{id}` (eliminar).

**Estatus.** COLLECTED (recolectada) → PACKED (empacada, con su envío) y CANCELLED (eliminada). Lo deriva de sus recolecciones.

**Qué cambia en las recolecciones sueltas.** Una recolección que pertenece a una maestra **no se empaca ni se elimina empacada por separado**: se hace desde la maestra (el empaque crea un solo envío para todas; eliminar deshace todas). Eliminar una recolección de la maestra **antes de empacar** sí se puede (solo esa).

**Eliminar la maestra.** Deshace **todas** sus recolecciones: el inventario vuelve a su posición original y cada documento recupera su reserva (y su estatus). Si ya estaba empacada, también se elimina su envío, **solo si sigue en la etapa inicial**.

**Mensajes y códigos.**
| Situación | Mensaje | HTTP |
|---|---|---|
| Menos de 2 documentos | `Elija al menos dos documentos para recolectar juntos; para uno solo use el despacho normal.` | 400 |
| Más de 20 | `Una recolección maestra admite como máximo 20 documentos.` | 400 |
| Documento repetido | `El mismo documento está repetido.` | 400 |
| Tipo desconocido | `Tipo de documento desconocido: «X». Use SALES_ORDER o EXIT_NOTICE.` | 400 |
| Otro cliente | `Los documentos deben ser del mismo cliente: «A» y «B» son de clientes distintos. Haga recolecciones separadas.` | 400 |
| Otro almacén | `Los documentos deben ser del mismo almacén: «A» y «B» son de almacenes distintos.` | 400 |
| Documento inexistente | `Orden de venta no encontrada.` / `Aviso de salida no encontrado.` | 404 |
| Sin nada reservado | `«X» no tiene nada reservado por sacar.` | 422 |
| Inventario insuficiente | el de siempre (`insufficient_stock`), sin efecto parcial | 409 |
| Empacar una ya empacada o eliminada | `La recolección X ya está empacada o eliminada.` | 422 |
| Empacar/eliminar suelta una recolección de la maestra | `La recolección X pertenece a la recolección maestra Y: empáquela o elimínela desde la maestra.` | 422 |
| Eliminar con el envío ya avanzado | `La recolección X no se puede eliminar: su envío ya está en «estatus».` | 422 |

### Pantallas de la recolección maestra (Lote 177)

**Dónde.** Almacén → Recolección y empaque → lista de la derecha. Ahora tiene tres vistas: **Por documento**, **Maestras** (nueva) y **Por movimiento**; la vista va en la dirección (`?view=groups`).

**Recolectar juntos** (permiso `warehouse.pick`). En «Por documento», botón **«Recolectar juntos»**: abre la lista de avisos de salida y órdenes de venta con inventario reservado por sacar. Marque los que salen juntos (mínimo 2, máximo 20) y pulse **«Recolectar juntos (N)»**. Al marcar el primero, los de **otro cliente quedan deshabilitados** (una maestra es de un solo cliente y un solo destino). Se recolecta **todo lo reservado** de cada uno; la nota es opcional. Al terminar se abre la ficha de la maestra creada. Los errores del servidor (cliente distinto, nada reservado, inventario insuficiente) salen en el mismo diálogo y no se recolecta nada.

**Vista «Maestras».** Número, cliente, documentos que reúne, cantidad, estatus (Recolectada / Empacada / Eliminada), envío y fecha. Filtro por estatus y buscador (número, cliente o número de un documento). Ordenar y exportar usan todo el filtro.

**Ficha de la maestra** (clic en la fila). Resumen (cliente, almacén, recolectada por/cuándo, cantidad, envío, nota), los **documentos** que reúne y **todos los movimientos agrupados por documento**: producto, **de qué posición salió**, lote y cantidad. Acciones: **Empacar** (`warehouse.pick` + `orders.create`; abre el formulario de empaque de siempre y crea **un solo envío** para toda la maestra) y **Eliminar** (`warehouse.pick`; deshace todas las recolecciones y, si estaba empacada, su envío mientras siga en la etapa inicial; pide `orders.cancel`).

**Qué verá en las recolecciones sueltas.** La ficha de una recolección que pertenece a una maestra ya no ofrece Empacar (se hace desde la maestra) y trae el número de su maestra.

### Avisos de salida en Vistas, indicadores y gráficos (2026-10-21)

Los avisos de salida son ahora una **fuente de datos** más (`EXIT_NOTICE`, «Avisos de salida») para armar vistas, indicadores y gráficos (Análisis). Una fila por aviso con: número, cliente, almacén, referencia, destino, estatus, **Abierto** (solicitado o parcial), **Con pendiente** (alguna línea espera inventario), **Atrasado** (abierto y con fecha requerida anterior a hoy), **Asignado**, fechas, líneas, unidades pedidas / reservadas / despachadas / pendientes y **Cumplimiento (%)** (solo en avisos despachados por completo). Se lee con `inventory.view` y requiere el módulo de almacén con lotes/series. No viene ninguna vista de sistema armada: cada compañía crea las suyas (por ejemplo, «Avisos atrasados» = Abierto y Atrasado).

## 8a. Importar órdenes de compra (Lote 239)

<!-- kemi:staff -->

**Qué es.** Almacén → **Órdenes de compra** → botón **«Importar»** (arriba, junto a «Nueva orden de compra»). Un **solo importador** con un **origen**: **Archivo genérico (CSV o Excel)** o **QuickBooks**. Nuevos orígenes se agregarán a la misma pantalla.

**Idea de fondo.** Una orden de compra dice que **se compró**; **no mueve el inventario** (el inventario sube con el **recibo**, [capítulo 44](44-recepcion-maestra.md)). Por eso importar órdenes nunca toca el inventario.

**Quién.** **`purchasing.manage`**, módulo **PURCHASING**. Endpoint: **`POST /api/v1/purchase-orders/import`** (multipart: `file`, `source` = `GENERIC` o `QUICKBOOKS`, `status` = `DRAFT` o `SENT`, `warehousePublicId` si la compañía tiene más de un almacén, `commit`). Archivo: CSV o .xlsx de hasta 2 MB; máximo 2000 órdenes.

**Cómo se usa.**
1. Elija el **origen** y el **estatus** de las órdenes importadas: **Borrador**, o **Completada** (= **enviada**, lista para recibir contra ella; **no recibe nada**). Con varios almacenes, elija el almacén.
2. Elija el archivo y pulse **«Revisar»**: no guarda nada. Muestra cada orden con su estado y el motivo.
3. Pulse **«Importar N»** para crear las órdenes **Listas**.

**Estados de cada orden en el resultado.**

| Estado | Significa |
|---|---|
| Lista / Creada | Todos sus productos y su proveedor existen; se crea (o ya se creó) con número PO-##### |
| **Bloqueada** | Falta un producto o el proveedor (o una línea no pasa las reglas del alta): **no se crea** y el motivo sale en la fila |
| Ya importada | Una orden con el mismo proveedor y número ya se importó antes; no se duplica |
| Omitida | En QuickBooks, un tipo que no es orden ni factura de compra (recibo de mercancía, crédito) |

**Reglas de productos y proveedores.**
- El producto se busca por **SKU** ignorando mayúsculas, espacios, guiones y signos: «NECH 1001» de QuickBooks es el «NECH-1001» de Teikem; «PD-23*36/15/10» es «PD-23-36/15/10». Se avisa en la fila («El SKU … del archivo se tomó como … de Teikem»).
- **Producto que no existe → la orden se bloquea.** Nunca se da de alta un producto a medias (el archivo no trae unidad de medida, seguimiento, impuesto ni códigos de barras). Dé de alta el producto con ese SKU (Productos e inventario, o su importación) y **vuelva a importar el mismo archivo**: lo ya importado no se repite.
- **Proveedor que no existe → la orden se bloquea** con el mismo criterio (el nombre se compara sin distinguir mayúsculas ni signos).
- SKU parecidos se sugieren en el mensaje («SKU parecidos en Teikem: 53310, 53350»). Un SKU combinado de QuickBooks como `53310/53350` hay que separarlo.
- Una línea con **cantidad 0** se omite (aviso); un producto que viene en varias líneas de la misma orden se **suma** en una (aviso); un costo vacío toma el costo de compra del producto.
- Solo productos propios y activos, cantidad entera con serie, costo con máximo 4 decimales: los mensajes son los del alta manual de la orden de compra.
- **«Descargar lo que falta»** baja un CSV con los SKU faltantes (descripción, cantidad total, último costo) y los proveedores que faltan, listo para darlos de alta.

**Archivo de QuickBooks.** Exportación de compras de QuickBooks Desktop con las columnas **Type, Date, Num, Name (o Source Name), Item, Qty y Cost Price** (la primera columna vacía y las filas de proveedor y «Total …» se ignoran). La celda **Item** trae «SKU (Descripción)». Se importan los tipos **Purchase Order** y **Bill**; **Item Receipt** y **Credit** se omiten. La fecha es la de la orden; **Deliv Date** pasa a fecha esperada (si es anterior a la de la orden se ignora con aviso).

**Archivo genérico.** Una fila por línea con las columnas **Supplier, Number, Date, SKU, Qty, Cost** (opcionales: **Expected Date**, **Description**; también se reconocen sus nombres en español). Las filas con el mismo proveedor y número forman una orden.

**Errores del importador (mensaje exacto).** 400 «El origen de la importación no es válido: use GENERIC o QUICKBOOKS.» · 400 «El estatus de las órdenes importadas debe ser DRAFT (borrador) o SENT (enviada).» · 400 «Elija el archivo a importar.» · 400 «El archivo no tiene la columna 'X'.» · 400 «La orden no trae ninguna línea con cantidad mayor que cero.» (por orden) · 400 «El archivo trae más de 2000 órdenes; divídalo e impórtelo por partes.» · 400 «Indique el almacén: la compañía tiene más de uno.»

**Identidad para no duplicar.** La orden creada guarda en sus **notas** la marca `[QB:proveedor|número]` (o `[IMP:…]` en el genérico). Si se borra la orden importada, el mismo archivo la vuelve a crear.

### 2.6 «La compañía maneja fotos de productos», miniatura en la lista y foto ampliable (Lote 240, 2026-11-12)

<!-- kemi:staff -->

**Ajuste de la compañía.** Ajustes → Operación → **Fotos** → **«La compañía maneja fotos de productos»** (permiso **`admin.tenant`**, módulo del almacén; **encendido por omisión**, como era). Se guarda al instante. Es por compañía: no todos los almacenes quieren manejar fotos.

| Con el ajuste **encendido** | Con el ajuste **apagado** |
|---|---|
| Se puede subir la foto en la ficha del producto, en las ofertas y en las listas de precios | **No se puede subir** (422: «La compañía no maneja fotos de productos; actívelo en Ajustes → Operación para subirlas.») |
| La foto sale en la lista de productos, la ficha, el pedido guiado (web y celular) y las ofertas | **Ninguna pantalla ni app las muestra**: desaparecen la columna de foto, el bloque «Foto» del producto, los recuadros de foto del pedido y de las ofertas |

Apagarlo **no borra** las fotos ya subidas: se ocultan y **reaparecen al volver a encenderlo**. El API deja de devolver los identificadores de foto (`imagePublicId` y sus equivalentes), así que ninguna app nueva ni vieja las muestra; `GET /api/v1/tenant/settings` trae `productPhotosEnabled` y el catálogo de venta trae `photosEnabled`.

**Miniatura en «Productos e inventario».** Con las fotos encendidas, la lista tiene una **primera columna** con la miniatura del producto, **del alto de la fila** (no una foto grande). Un producto sin foto muestra un recuadro vacío del mismo tamaño (las filas no cambian de alto). Un kit sin foto muestra la de su primera pieza con foto.

**Ampliar con un clic.** En **todo lugar donde se muestra una foto de producto** (la lista, la ficha del producto, las ofertas y las listas de precios, el pedido guiado y la orden) **un clic en la foto la abre grande ahí mismo**, sobre la pantalla; se cierra con la **X**, con un clic fuera o con **Esc**. Es un **clic**, no el mouse encima (el «hover» estorba al recorrer una lista). En el celular, un toque en la foto de la oferta la amplía.

**Para soporte.** Si un usuario dice «no me salen las fotos» o «no puedo subir la foto», revise primero este ajuste. El ajuste vive en `Tenant.ProductPhotosEnabled` (BIT, 1 por omisión; sección «2026-11-12 — Lote 240» de `Diseño/logistica-db-update.sql`). El corte está en un solo punto del servidor (`PriceListQueries.FilePublicIdsAsync`) y en los tres lugares que suben fotos (producto, oferta y renglón de lista).

### 7a. Despachar una orden de venta o un aviso de salida desde «Recolección y empaque» (Lote 242, 2026-11-12)

<!-- kemi:staff -->

**Qué es.** En **Almacén → Recolección y empaque**, panel **Por documento**, la ficha de una **orden de venta** o de un **aviso de salida** con algo **reservado por sacar** tiene el botón **«Despachar»** (naranja, abajo a la derecha). Es el **mismo despacho** de Ventas → la orden → «Despachar» ([capítulo 18 §10](18-ordenes-de-venta.md)) y de Llegadas y salidas → Salidas → «Despachar» (aviso): **consume la reserva, baja el inventario de las posiciones reservadas y crea la recolección `EMP-#####` enlazada al documento**. El almacén ya no tiene que salir de esta pantalla para sacar la mercancía.

**Quién.** **`warehouse.pick`**, módulo **WMS_LOTSERIAL** (y SALES_ORDERS para órdenes de venta). Sin ese permiso el botón no sale.

**Cómo se usa (orden de venta).**
1. Abra el documento (clic en su número): la ficha dice **«Lo que hay que recolectar»** (producto, pedido, sacado, por sacar y la posición y lote reservados; un kit sale por sus piezas).
2. Pulse **«Despachar»**: se abre **«Despachar la orden OV-#####»**, con lo reservado por línea (se puede **despachar por partes**: deje en cada línea la cantidad que sale ahora; opcionalmente una nota) → **«Despachar»**.
3. Sale el inventario y aparece **«¿Qué sigue con lo despachado?»**: **«Retiro: el cliente lo recoge (listo)»** (ahí termina), **«Entrega: crear la orden de transporte…»** (abre el **Empacar** con los datos de la orden) o **«Decidirlo después»** (la entrega también se puede crear después, desde la lista de despachos de la orden).
4. Al terminar la ficha se cierra y la lista se actualiza sola: la orden pasa a **Despachada** («Sacado 5 de 5») y la ficha muestra su recolección.

**Aviso de salida.** Igual: **«Despachar»** abre **«Despachar contra SAL-#####»** (todo lo reservado con un clic, o **«Ajustar cantidades»**).

**«Despachar» frente a «Recolectar» (importante).** Son cosas distintas y la ficha lo dice debajo de la tabla:
- **«Despachar»** saca la mercancía **contra la orden** y la deja despachada (usa la reserva).
- **«Recolectar»** (Lote 238) solo **llena el formulario «Recolección» de la izquierda** con lo reservado para que lo revise; ese formulario crea una **recolección manual**, que **no usa la reserva** de la orden ni cambia su estatus. Úselo para recolecciones manuales, no para sacar una orden.

**Y «Empacar».** Empacar (acción de cada recolección) **crea la orden de transporte (el envío)** a partir de lo recolectado; solo hace falta cuando la orden va a **entrega**. Con **retiro** no se empaca.

**Qué no ofrece «Despachar».** Un envío ya empacado (tipo «Envío»), un documento sin nada reservado por sacar, o quien no tiene `warehouse.pick`. Los errores son los del despacho de siempre (por ejemplo «No se puede despachar más de lo reservado: {SKU} tiene {n} reservadas.», 409).

**Para soporte.** No hay endpoint nuevo: la ficha usa `POST /api/v1/sales-orders/{publicId}/dispatch` y `POST /api/v1/exit-notices/{publicId}/dispatch`. El **despacho manual sin documento** (interruptor «Despacho manual (sin entrega)» del panel «Recolección», con motivo y documento DMA) sigue siendo el de la izquierda; el aparato tiene las tres pantallas equivalentes (despacho manual, órdenes de venta y avisos de salida).
