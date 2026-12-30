// Lote 8A-app — esquema de la base local (expo-sqlite). Ver docs/mobile/app-almacen-plan.md §1 "Base local".
// Migraciones por PRAGMA user_version: cada versión agrega su bloque de SQL; nunca se reescribe uno ya publicado.
export const SCHEMA_VERSION = 25

export const MIGRATIONS: readonly string[] = [
  // v1: kv, catálogos sincronizados, documentos abiertos, cola de salida y marcas de agua.
  `
  CREATE TABLE IF NOT EXISTS kv (
    key TEXT PRIMARY KEY NOT NULL,
    value TEXT
  );

  CREATE TABLE IF NOT EXISTS product (
    id INTEGER PRIMARY KEY NOT NULL,
    public_id TEXT NOT NULL UNIQUE,
    sku TEXT NOT NULL,
    name TEXT NOT NULL,
    barcode TEXT,
    tracking_type_code TEXT,
    base_uom_code TEXT,
    category_id INTEGER,
    owner_client_public_id TEXT,
    owner_name TEXT,
    preferred_bin_id INTEGER,
    is_active INTEGER NOT NULL DEFAULT 1
  );
  CREATE INDEX IF NOT EXISTS ix_product_barcode ON product(barcode);
  CREATE INDEX IF NOT EXISTS ix_product_sku ON product(sku);

  CREATE TABLE IF NOT EXISTS bin (
    id INTEGER PRIMARY KEY NOT NULL,
    code TEXT NOT NULL,
    warehouse_public_id TEXT NOT NULL,
    zone_id INTEGER,
    zone_code TEXT,
    zone_name TEXT,
    zone_type_code TEXT,
    aisle TEXT,
    rack TEXT,
    level TEXT,
    position TEXT,
    is_active INTEGER NOT NULL DEFAULT 1
  );
  CREATE INDEX IF NOT EXISTS ix_bin_code ON bin(code);
  CREATE INDEX IF NOT EXISTS ix_bin_warehouse ON bin(warehouse_public_id);

  CREATE TABLE IF NOT EXISTS product_category (
    id INTEGER PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    parent_id INTEGER,
    is_active INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE IF NOT EXISTS purchase_order (
    id INTEGER PRIMARY KEY NOT NULL,
    public_id TEXT NOT NULL UNIQUE,
    number TEXT NOT NULL,
    warehouse_public_id TEXT NOT NULL,
    supplier_name TEXT,
    status_code TEXT,
    expected_date TEXT,
    is_active INTEGER NOT NULL DEFAULT 1
  );
  CREATE INDEX IF NOT EXISTS ix_purchase_order_number ON purchase_order(number);

  CREATE TABLE IF NOT EXISTS purchase_order_line (
    id INTEGER PRIMARY KEY NOT NULL,
    purchase_order_id INTEGER NOT NULL,
    product_public_id TEXT NOT NULL,
    sku TEXT,
    product_name TEXT,
    qty_ordered REAL NOT NULL DEFAULT 0,
    qty_received REAL NOT NULL DEFAULT 0,
    qty_pending REAL NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS ix_po_line_order ON purchase_order_line(purchase_order_id);

  CREATE TABLE IF NOT EXISTS asn (
    id INTEGER PRIMARY KEY NOT NULL,
    warehouse_public_id TEXT NOT NULL,
    client_public_id TEXT,
    client_name TEXT,
    purchase_order_public_id TEXT,
    purchase_order_number TEXT,
    reference TEXT,
    expected_date TEXT,
    status_code TEXT,
    is_active INTEGER NOT NULL DEFAULT 1
  );
  CREATE INDEX IF NOT EXISTS ix_asn_po_number ON asn(purchase_order_number);
  CREATE INDEX IF NOT EXISTS ix_asn_reference ON asn(reference);

  CREATE TABLE IF NOT EXISTS asn_line (
    id INTEGER PRIMARY KEY NOT NULL,
    asn_id INTEGER NOT NULL,
    product_public_id TEXT NOT NULL,
    sku TEXT,
    product_name TEXT,
    expected_qty REAL NOT NULL DEFAULT 0,
    lot_number TEXT,
    purchase_order_line_id INTEGER
  );
  CREATE INDEX IF NOT EXISTS ix_asn_line_asn ON asn_line(asn_id);

  CREATE TABLE IF NOT EXISTS warehouse_task (
    id INTEGER PRIMARY KEY NOT NULL,
    type_code TEXT,
    status_code TEXT,
    warehouse_public_id TEXT NOT NULL,
    product_public_id TEXT,
    sku TEXT,
    product_name TEXT,
    lot_id INTEGER,
    lot_number TEXT,
    quantity REAL,
    from_bin_id INTEGER,
    from_bin_code TEXT,
    to_bin_id INTEGER,
    to_bin_code TEXT,
    ref_entity_code TEXT,
    is_active INTEGER NOT NULL DEFAULT 1
  );
  CREATE INDEX IF NOT EXISTS ix_task_warehouse ON warehouse_task(warehouse_public_id);
  CREATE INDEX IF NOT EXISTS ix_task_type ON warehouse_task(type_code);

  -- Recibo local en curso (uno por vez por aparato; se borra al confirmar o cancelar).
  CREATE TABLE IF NOT EXISTS local_receipt (
    id INTEGER PRIMARY KEY NOT NULL,
    warehouse_public_id TEXT NOT NULL,
    purchase_order_public_id TEXT,
    asn_id INTEGER,
    doc_label TEXT,
    created_at_utc TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS local_receipt_line (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    receipt_id INTEGER NOT NULL,
    product_public_id TEXT NOT NULL,
    sku TEXT,
    product_name TEXT,
    tracking_type_code TEXT,
    received_qty REAL NOT NULL,
    lot_number TEXT,
    expiry_date TEXT,
    serial_numbers TEXT,
    FOREIGN KEY (receipt_id) REFERENCES local_receipt(id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS ix_local_receipt_line_receipt ON local_receipt_line(receipt_id);

  -- Cola de operaciones pendientes de enviar (motor de sincronización, kernel/sync/engine.ts).
  CREATE TABLE IF NOT EXISTS outbox (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    idempotency_key TEXT NOT NULL UNIQUE,
    kind TEXT NOT NULL,
    method TEXT NOT NULL,
    path TEXT NOT NULL,
    body TEXT NOT NULL,
    created_at_utc TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    attempts INTEGER NOT NULL DEFAULT 0,
    last_error TEXT,
    result_json TEXT
  );
  CREATE INDEX IF NOT EXISTS ix_outbox_status ON outbox(status, created_at_utc);

  -- Marca de agua de la bajada por diferencia (kernel/sync/engine.ts), una fila por recurso.
  CREATE TABLE IF NOT EXISTS sync_watermark (
    resource TEXT PRIMARY KEY NOT NULL,
    since_utc TEXT,
    last_run_utc TEXT
  );
  `,
  // v2 (segunda entrega): Despacho y Conteo empiezan con una llamada en línea (reclaman un recurso compartido: el
  // producto sale de una posición real, el conteo bloquea la posición para otros) y de ahí en adelante trabajan sin
  // señal; sus documentos locales sobreviven a cerrar la app igual que local_receipt. Consultar guarda una copia con
  // fecha de lo último que preguntó en línea, para poder responder "de hace N min" sin red.
  `
  -- Despacho (recolectar y empacar): un despacho local a la vez, igual que el recibo.
  CREATE TABLE IF NOT EXISTS local_pick (
    id INTEGER PRIMARY KEY NOT NULL,
    warehouse_public_id TEXT NOT NULL,
    client_public_id TEXT,
    client_name TEXT,
    created_at_utc TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS local_pick_line (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    pick_id INTEGER NOT NULL,
    product_public_id TEXT NOT NULL,
    sku TEXT,
    product_name TEXT,
    quantity REAL NOT NULL,
    from_bin_code TEXT NOT NULL,
    from_bin_id INTEGER,
    serial_numbers TEXT,
    FOREIGN KEY (pick_id) REFERENCES local_pick(id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS ix_local_pick_line_pick ON local_pick_line(pick_id);

  -- Conteo: el conteo en sí (count_id) ya existe en el servidor desde que se escanea la posición (POST /cycle-counts,
  -- en línea, reclama la posición); las líneas capturadas se guardan aquí y se mandan en lote al terminar.
  CREATE TABLE IF NOT EXISTS local_count (
    id INTEGER PRIMARY KEY NOT NULL,
    count_id INTEGER NOT NULL,
    warehouse_public_id TEXT NOT NULL,
    bin_id INTEGER NOT NULL,
    bin_code TEXT,
    is_blind INTEGER NOT NULL DEFAULT 1,
    created_at_utc TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS local_count_line (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    local_count_id INTEGER NOT NULL,
    line_id INTEGER,
    product_public_id TEXT NOT NULL,
    sku TEXT,
    product_name TEXT,
    system_qty REAL,
    counted_qty REAL NOT NULL,
    serial_numbers TEXT,
    is_extra INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY (local_count_id) REFERENCES local_count(id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS ix_local_count_line_count ON local_count_line(local_count_id);

  -- Consultar: última respuesta en línea de saldos, por si se repite la pregunta sin red ("datos de hace N min").
  CREATE TABLE IF NOT EXISTS balance_cache (
    cache_key TEXT PRIMARY KEY NOT NULL,
    payload_json TEXT NOT NULL,
    fetched_at_utc TEXT NOT NULL
  );
  `,
  // v3 (Lote 16, recibo directo a posición): el recibo guarda el modo con que se abrió (copia del modo del almacén del
  // aparato; NULL = recibo abierto antes de actualizar la app, se manda sin modo y el servidor lo trata "con acomodo") y
  // cada línea su posición destino escaneada. Las posiciones del almacén se guardan en la tabla `bin` de la v1 (existía
  // desde el principio para el catálogo sincronizado, pero nadie la llenaba): la llena kernel/sync/download.ts desde
  // GET /sync/bins y Recibir valida contra ella sin señal. Índice por almacén y código sin distinguir mayúsculas.
  `
  ALTER TABLE local_receipt ADD COLUMN receiving_mode TEXT;
  ALTER TABLE local_receipt_line ADD COLUMN target_bin_code TEXT;
  CREATE INDEX IF NOT EXISTS ix_bin_warehouse_code ON bin(warehouse_public_id, code COLLATE NOCASE);
  `,
  // v4 (Lote A4, "Contar por producto", docs/conteo-por-producto-diseno.md): un conteo local puede ser por POSICIÓN (como
  // antes) o por PRODUCTO (varias posiciones). La posición del conteo pasa a ser opcional (bin_id deja de ser NOT NULL) y
  // cada línea guarda la suya (bin_id, bin_code), su lote (lot_id, lot_number y, para un lote nuevo de "Otra posición",
  // lot_expiry_date) y si la posición es provisional; counted_qty admite NULL = espacio en blanco (se manda como 0).
  // SQLite no quita un NOT NULL con ALTER: se reconstruyen las dos tablas copiando todo (las líneas de un conteo por posición
  // en curso heredan la posición de su conteo). Con las llaves foráneas apagadas (si no, borrar la tabla vieja borraría en
  // cascada las líneas) y en una transacción, que también fija user_version: o queda migrada entera o no se toca.
  `
  PRAGMA foreign_keys = OFF;
  BEGIN;
  CREATE TABLE local_count_v4 (
    id INTEGER PRIMARY KEY NOT NULL,
    count_id INTEGER NOT NULL,
    warehouse_public_id TEXT NOT NULL,
    mode TEXT NOT NULL DEFAULT 'BIN',
    bin_id INTEGER,
    bin_code TEXT,
    product_public_id TEXT,
    sku TEXT,
    product_name TEXT,
    tracking_type_code TEXT,
    is_blind INTEGER NOT NULL DEFAULT 1,
    created_at_utc TEXT NOT NULL
  );
  INSERT INTO local_count_v4 (id, count_id, warehouse_public_id, mode, bin_id, bin_code, is_blind, created_at_utc)
    SELECT id, count_id, warehouse_public_id, 'BIN', bin_id, bin_code, is_blind, created_at_utc FROM local_count;

  CREATE TABLE local_count_line_v4 (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    local_count_id INTEGER NOT NULL,
    line_id INTEGER,
    product_public_id TEXT NOT NULL,
    sku TEXT,
    product_name TEXT,
    system_qty REAL,
    counted_qty REAL,
    serial_numbers TEXT,
    is_extra INTEGER NOT NULL DEFAULT 0,
    bin_id INTEGER,
    bin_code TEXT,
    lot_id INTEGER,
    lot_number TEXT,
    lot_expiry_date TEXT,
    is_provisional_bin INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY (local_count_id) REFERENCES local_count(id) ON DELETE CASCADE
  );
  INSERT INTO local_count_line_v4 (id, local_count_id, line_id, product_public_id, sku, product_name, system_qty, counted_qty,
                                   serial_numbers, is_extra, bin_id, bin_code)
    SELECT l.id, l.local_count_id, l.line_id, l.product_public_id, l.sku, l.product_name, l.system_qty, l.counted_qty,
           l.serial_numbers, l.is_extra, c.bin_id, c.bin_code
    FROM local_count_line l LEFT JOIN local_count c ON c.id = l.local_count_id;

  DROP TABLE local_count_line;
  DROP TABLE local_count;
  ALTER TABLE local_count_v4 RENAME TO local_count;
  ALTER TABLE local_count_line_v4 RENAME TO local_count_line;
  CREATE INDEX IF NOT EXISTS ix_local_count_line_count ON local_count_line(local_count_id);
  PRAGMA user_version = 4;
  COMMIT;
  PRAGMA foreign_keys = ON;
  `,
  // v5 (Lote A4, adenda 5d): la tabla `bin` guarda si la posición es provisional ("pendiente de revisión", la crea el operario
  // desde un conteo): GET /sync/bins ya lo trae (isProvisional) y la descarga lo copia. Solo se agrega la columna (los datos se
  // conservan, por defecto 0). Como las posiciones ya descargadas no la traen, se borra la marca de agua de las posiciones para
  // que la próxima sincronización las baje completas una vez y quede puesta la marca de las que ya eran provisionales.
  `
  ALTER TABLE bin ADD COLUMN is_provisional INTEGER NOT NULL DEFAULT 0;
  DELETE FROM sync_watermark WHERE resource LIKE 'bins:%';
  `,
  // v6 (2026-10-05, orden de salida): copia del aparato de GET /inventory/exit-options del almacén por defecto: por producto, las
  // existencias DISPONIBLES en el orden de salida del servidor (rank 1 = sale primero, FEFO), para sugerir/exigir de dónde sale lo que se
  // despacha también sin señal. Es una foto (se reemplaza completa o por producto), no una bajada por diferencia.
  `
  CREATE TABLE IF NOT EXISTS stock_exit (
    warehouse_public_id TEXT NOT NULL,
    product_public_id TEXT NOT NULL,
    rank INTEGER NOT NULL,
    bin_id INTEGER NOT NULL,
    bin_code TEXT NOT NULL,
    zone_code TEXT,
    zone_type_code TEXT,
    lot_id INTEGER,
    lot_number TEXT,
    expiry_date TEXT,
    available REAL NOT NULL,
    PRIMARY KEY (warehouse_public_id, product_public_id, rank)
  );
  `,
  // v7 (2026-10-08, daño en el recibo): la línea capturada puede traer unidades dañadas (de las recibidas): cuántas, la causa del catálogo, el
  // comentario (causa Otra), la posición donde se dejan (NULL = que decida el servidor) o si se desechan de una vez. Viajan con la línea en la cola.
  `
  ALTER TABLE local_receipt_line ADD COLUMN damaged_qty REAL NOT NULL DEFAULT 0;
  ALTER TABLE local_receipt_line ADD COLUMN damage_cause TEXT;
  ALTER TABLE local_receipt_line ADD COLUMN damage_note TEXT;
  ALTER TABLE local_receipt_line ADD COLUMN damage_bin_code TEXT;
  ALTER TABLE local_receipt_line ADD COLUMN damage_discard INTEGER NOT NULL DEFAULT 0;
  `,
  // v8 (2026-10-09): a dónde va lo dañado cuando se le da salida de una vez en Recibir (tirado, devuelto al proveedor, donado, vendido como saldo).
  `
  ALTER TABLE local_receipt_line ADD COLUMN damage_destination TEXT;
  `,
  // v9 (2026-10-09, empaque por producto): unidad de empaque (Caja, Barril…) y cuántas unidades base trae. Solo para capturar y leer cantidades:
  // lo guardado y el inventario siguen en unidades base. Como los productos ya descargados no lo traen, se borra la marca de agua de productos
  // para que la próxima sincronización los baje completos una vez.
  `
  ALTER TABLE product ADD COLUMN pack_uom_code TEXT;
  ALTER TABLE product ADD COLUMN pack_uom_name TEXT;
  ALTER TABLE product ADD COLUMN pack_qty REAL;
  DELETE FROM sync_watermark WHERE resource = 'products' OR resource LIKE 'products:%';
  `,
  // v10 (2026-10-10, señal débil): saldos por posición del almacén (GET /sync/balances, por diferencia con marca de agua `balances:{almacén}`),
  // para que Consultar, Conteo, Acomodar, Transferir, Ajustar y Daño muestren al instante lo que hay y se pongan al día en segundo plano. El
  // producto, la posición y el tipo de zona se leen uniendo con `product` y `bin`. Es una copia: el servidor manda (el ledger).
  `
  CREATE TABLE IF NOT EXISTS stock_balance (
    id INTEGER PRIMARY KEY NOT NULL,
    warehouse_public_id TEXT NOT NULL,
    bin_id INTEGER,
    product_id INTEGER NOT NULL,
    product_public_id TEXT NOT NULL,
    lot_id INTEGER,
    lot_number TEXT,
    lot_expiry_date TEXT,
    qty_on_hand REAL NOT NULL,
    qty_reserved REAL NOT NULL,
    updated_at_utc TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS ix_stock_balance_bin ON stock_balance(warehouse_public_id, bin_id);
  CREATE INDEX IF NOT EXISTS ix_stock_balance_product ON stock_balance(warehouse_public_id, product_public_id);
  `,
  // v11 (2026-10-11, despacho manual DMA): el efecto exacto que una operación de la cola puso en los saldos locales (JSON de deltas por posición,
  // producto y lote, kernel/warehouse/balanceProjection.ts). El despacho manual manda la posición SIN lote (el servidor saca por FEFO dentro de ella),
  // así que el lote que se descontó en el aparato se decide al encolar y se guarda aquí para deshacerlo o volver a sumarlo exactamente igual.
  // NULL = el efecto se deriva del cuerpo (Transferir, Ajustar y las filas anteriores a esta versión).
  `
  ALTER TABLE outbox ADD COLUMN projection_json TEXT;
  `,
  // v12 (2026-10-11, señal débil: capacidad sin servidor): el cupo de la posición (GET /sync/bins ya lo trae en maxCapacityQty). Con él y los saldos locales,
  // Acomodar y Recibir calculan el espacio libre en el aparato (cupo − existencia) sin preguntar al servidor. NULL = sin cupo. Como las posiciones ya
  // descargadas no lo traen, se borra la marca de agua de las posiciones para que la próxima sincronización las baje completas una vez.
  // `capacity_known` = 1 cuando el cupo (aunque sea NULL = sin cupo) ya vino del servidor: antes de eso, NULL no significa «sin cupo» sino «no se sabe», y
  // el espacio libre se le pregunta al servidor como siempre.
  `
  ALTER TABLE bin ADD COLUMN max_capacity_qty INTEGER;
  ALTER TABLE bin ADD COLUMN capacity_known INTEGER NOT NULL DEFAULT 0;
  DELETE FROM sync_watermark WHERE resource LIKE 'bins:%';
  `,
  // v13 (2026-10-11, señal débil: despachar sin señal): los clientes a quienes se puede despachar y los consignatarios / localizaciones que la orden acepta
  // (GET /sync/clients y /sync/consignee-locations, por diferencia con marcas de agua `clients` y `consignee_locations`). Con ellos, «Empacar» en un despacho de
  // inventario PROPIO elige cliente y consignatario sin red. Es una copia: lo que el servidor da de baja (isActive = false) se borra del aparato.
  `
  CREATE TABLE IF NOT EXISTS client (
    public_id TEXT PRIMARY KEY NOT NULL,
    id INTEGER NOT NULL,
    name TEXT NOT NULL,
    code TEXT
  );
  CREATE TABLE IF NOT EXISTS consignee_location (
    public_id TEXT PRIMARY KEY NOT NULL,
    id INTEGER NOT NULL,
    client_public_id TEXT,
    name TEXT NOT NULL,
    code TEXT,
    city TEXT
  );
  CREATE INDEX IF NOT EXISTS ix_consignee_location_client ON consignee_location(client_public_id);
  `,
  // v14 (2026-10-15, Lote 65: despachar contra una orden de venta): las órdenes de venta por despachar (GET /sync/sales-orders: solicitadas o despachadas parciales con
  // algo reservado), con sus líneas y de qué posición y lote reservó el sistema cada parte (la guía del despacho). Es una copia que se reemplaza completa en cada
  // sincronización (llegan todas las abiertas): lo que ya no está en el servidor se borra del aparato.
  `
  CREATE TABLE IF NOT EXISTS sales_order (
    id INTEGER PRIMARY KEY NOT NULL,
    public_id TEXT NOT NULL,
    number TEXT NOT NULL,
    warehouse_public_id TEXT NOT NULL,
    client_name TEXT,
    consignee_name TEXT,
    status_code TEXT,
    required_date TEXT,
    requested_at_utc TEXT
  );
  CREATE INDEX IF NOT EXISTS ix_sales_order_warehouse ON sales_order(warehouse_public_id);
  CREATE TABLE IF NOT EXISTS sales_order_line (
    id INTEGER PRIMARY KEY NOT NULL,
    sales_order_id INTEGER NOT NULL,
    product_public_id TEXT NOT NULL,
    sku TEXT,
    product_name TEXT,
    qty_ordered REAL NOT NULL,
    qty_reserved REAL NOT NULL,
    qty_shipped REAL NOT NULL,
    qty_backordered REAL NOT NULL
  );
  CREATE INDEX IF NOT EXISTS ix_sales_order_line_order ON sales_order_line(sales_order_id);
  CREATE TABLE IF NOT EXISTS sales_order_reservation (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sales_order_line_id INTEGER NOT NULL,
    bin_id INTEGER NOT NULL,
    bin_code TEXT NOT NULL,
    lot_id INTEGER,
    lot_number TEXT,
    quantity REAL NOT NULL
  );
  CREATE INDEX IF NOT EXISTS ix_sales_order_reservation_line ON sales_order_reservation(sales_order_line_id);
  `,
  // v15 (2026-10-16, Lote 71: kits en las órdenes de venta): una línea de kit se pide en kits pero lo reservado es de sus componentes. La línea sabe que es de un kit, cada reserva dice
  // de qué componente es y la tabla sales_order_component guarda cuántas piezas lleva cada kit. Misma regla: la copia se reemplaza completa en cada sincronización.
  `
  ALTER TABLE sales_order_line ADD COLUMN is_kit INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE sales_order_reservation ADD COLUMN product_public_id TEXT;
  ALTER TABLE sales_order_reservation ADD COLUMN sku TEXT;
  ALTER TABLE sales_order_reservation ADD COLUMN product_name TEXT;
  CREATE TABLE IF NOT EXISTS sales_order_component (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sales_order_line_id INTEGER NOT NULL,
    product_public_id TEXT NOT NULL,
    sku TEXT,
    product_name TEXT,
    qty_per_kit REAL NOT NULL
  );
  CREATE INDEX IF NOT EXISTS ix_sales_order_component_line ON sales_order_component(sales_order_line_id);
  `,
  // v16 (2026-10-16, Lote 83: recibir una devolución de venta): las devoluciones autorizadas (o recibidas en parte con algo pendiente) del almacén (GET /sync/sales-returns), con lo
  // que falta por recibir de cada línea. Misma regla que las órdenes de venta: la copia se reemplaza completa en cada sincronización (llegan todas las abiertas).
  `
  CREATE TABLE IF NOT EXISTS sales_return (
    id INTEGER PRIMARY KEY NOT NULL,
    public_id TEXT NOT NULL,
    number TEXT NOT NULL,
    warehouse_public_id TEXT NOT NULL,
    client_name TEXT,
    order_number TEXT,
    status_code TEXT,
    note TEXT,
    requested_at_utc TEXT
  );
  CREATE INDEX IF NOT EXISTS ix_sales_return_warehouse ON sales_return(warehouse_public_id);
  CREATE TABLE IF NOT EXISTS sales_return_line (
    id INTEGER PRIMARY KEY NOT NULL,
    sales_return_id INTEGER NOT NULL,
    product_public_id TEXT NOT NULL,
    sku TEXT,
    product_name TEXT,
    tracking_type_code TEXT,
    qty_requested REAL NOT NULL,
    qty_received REAL NOT NULL,
    qty_damaged REAL NOT NULL
  );
  CREATE INDEX IF NOT EXISTS ix_sales_return_line_return ON sales_return_line(sales_return_id);
  `,
  // v17 (2026-10-20, Lote 146: despachar contra un aviso de salida): los avisos de salida por despachar (GET /sync/exit-notices: solicitados o parciales con algo reservado), con
  // sus líneas y de qué posición y lote reservó el sistema cada parte. Como las órdenes de venta pero sin kits ni consignatario: la copia se reemplaza completa en cada sincronización.
  `
  CREATE TABLE IF NOT EXISTS exit_notice (
    id INTEGER PRIMARY KEY NOT NULL,
    public_id TEXT NOT NULL,
    number TEXT NOT NULL,
    warehouse_public_id TEXT NOT NULL,
    client_name TEXT,
    reference TEXT,
    destination TEXT,
    status_code TEXT,
    required_date TEXT,
    requested_at_utc TEXT
  );
  CREATE INDEX IF NOT EXISTS ix_exit_notice_warehouse ON exit_notice(warehouse_public_id);
  CREATE TABLE IF NOT EXISTS exit_notice_line (
    id INTEGER PRIMARY KEY NOT NULL,
    exit_notice_id INTEGER NOT NULL,
    product_public_id TEXT NOT NULL,
    sku TEXT,
    product_name TEXT,
    qty_ordered REAL NOT NULL,
    qty_reserved REAL NOT NULL,
    qty_shipped REAL NOT NULL,
    qty_backordered REAL NOT NULL
  );
  CREATE INDEX IF NOT EXISTS ix_exit_notice_line_notice ON exit_notice_line(exit_notice_id);
  CREATE TABLE IF NOT EXISTS exit_notice_reservation (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    exit_notice_line_id INTEGER NOT NULL,
    bin_id INTEGER NOT NULL,
    bin_code TEXT NOT NULL,
    lot_id INTEGER,
    lot_number TEXT,
    quantity REAL NOT NULL
  );
  CREATE INDEX IF NOT EXISTS ix_exit_notice_reservation_line ON exit_notice_reservation(exit_notice_line_id);
  `,
  // v18 (2026-10-21, Lote 170): el aviso de llegada tiene número LLE-#####. Se guarda para mostrarlo y buscarlo; como los avisos ya descargados no lo traen, se borra la marca de agua
  // de avisos para que la próxima sincronización los baje completos una vez.
  `
  ALTER TABLE asn ADD COLUMN number TEXT;
  CREATE INDEX IF NOT EXISTS ix_asn_number ON asn(number);
  DELETE FROM sync_watermark WHERE resource = 'asns' OR resource LIKE 'asns:%';
  `,
  // v19 (2026-10-21, Lote 172): «Mis tareas». El aviso de llegada y el aviso de salida traen a quién se asignaron (assigned_to_user_id; NULL = sin asignar). Como los avisos de llegada ya descargados no lo traen,
  // se borra la marca de agua de avisos para bajarlos completos una vez (los avisos de salida se reemplazan completos en cada sincronización).
  `
  ALTER TABLE asn ADD COLUMN assigned_to_user_id INTEGER;
  ALTER TABLE exit_notice ADD COLUMN assigned_to_user_id INTEGER;
  DELETE FROM sync_watermark WHERE resource = 'asns' OR resource LIKE 'asns:%';
  `,
  // v20 (2026-10-21, Lote 184: recibir juntos): el «camión» en curso (una sola fila) y la llave con que cada recibo local viaja a la cola: los recibos que llegan con la misma llave entran a la misma recepción
  // maestra del servidor. owner_key fija el dueño con el primer documento (el cliente del aviso, o OWN para lo propio).
  `
  CREATE TABLE IF NOT EXISTS receive_truck (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    group_key TEXT NOT NULL,
    warehouse_public_id TEXT NOT NULL,
    owner_key TEXT,
    docs INTEGER NOT NULL DEFAULT 0,
    started_at_utc TEXT NOT NULL
  );
  ALTER TABLE local_receipt ADD COLUMN group_key TEXT;
  `,
  // v21 (2026-10-21, Lote 186: recibo por partes): lo ya asentado por tandas de cada línea del aviso (el servidor lo manda en las líneas); se pide el catálogo de avisos otra vez para traerlo.
  `
  ALTER TABLE asn_line ADD COLUMN posted_qty REAL NOT NULL DEFAULT 0;
  DELETE FROM sync_watermark WHERE resource = 'asns' OR resource LIKE 'asns:%';
  `,
  // v22 (2026-10-21, Lote 195): la orden de compra y la orden de venta también se asignan a una persona (assigned_to_user_id; NULL = sin asignar). Se vuelve a pedir el catálogo de órdenes de compra para traerlo.
  `
  ALTER TABLE purchase_order ADD COLUMN assigned_to_user_id INTEGER;
  ALTER TABLE sales_order ADD COLUMN assigned_to_user_id INTEGER;
  DELETE FROM sync_watermark WHERE resource = 'purchaseOrders';
  `,
  // v23 (2026-12-09, Lote 262): el vencimiento del lote de cada línea del aviso ('YYYY-MM-DD'; NULL = sin lote o sin fecha), para proponer lote y vencimiento al recibir.
  // Los avisos ya descargados no lo traen: se borra la marca de agua de avisos para bajarlos completos una vez.
  `
  ALTER TABLE asn_line ADD COLUMN expiry_date TEXT;
  DELETE FROM sync_watermark WHERE resource = 'asns' OR resource LIKE 'asns:%';
  `,
  // v24 (2026-12-09, Lote 265: despacho por orden en la pistola): de cada orden de venta, el día en que sale ('YYYY-MM-DD'; NULL = sale hoy), su zona y nivel de despacho, su lugar en el
  // tablero de la web (board_rank, 1 = la primera; NULL = sin lugar), si es urgente, si espera la aprobación del cliente nuevo (no se despacha) y el número del documento de despacho
  // impreso (DSP-#####, para encontrarla escaneando el papel). Las órdenes se reemplazan completas en cada sincronización: no hace falta borrar marcas de agua.
  `
  ALTER TABLE sales_order ADD COLUMN dispatch_date TEXT;
  ALTER TABLE sales_order ADD COLUMN zone_code TEXT;
  ALTER TABLE sales_order ADD COLUMN zone_group_code TEXT;
  ALTER TABLE sales_order ADD COLUMN board_rank INTEGER;
  ALTER TABLE sales_order ADD COLUMN is_urgent INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE sales_order ADD COLUMN awaiting_client_approval INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE sales_order ADD COLUMN dispatch_doc_number TEXT;
  `,
  // v25 (2026-12-30, empaques del producto): además del empaque de RECIBO (pack_*, el de siempre), el de ALMACENAJE (conteo, transferir, ajustar) y el de
  // DESPACHO, cada uno opcional (NULL = por unidad). Los productos ya descargados arrancan con el de recibo en los tres —lo mismo que hizo el servidor al
  // crear sus columnas—, para que vacío nunca signifique «todavía no lo sé». Y como el servidor copió sus datos por SQL sin marcar los productos como
  // cambiados, la bajada por diferencia no los traería: se borra la marca de agua de productos para que la próxima sincronización los baje completos una vez.
  `
  ALTER TABLE product ADD COLUMN storage_pack_uom_code TEXT;
  ALTER TABLE product ADD COLUMN storage_pack_uom_name TEXT;
  ALTER TABLE product ADD COLUMN storage_pack_qty REAL;
  ALTER TABLE product ADD COLUMN dispatch_pack_uom_code TEXT;
  ALTER TABLE product ADD COLUMN dispatch_pack_uom_name TEXT;
  ALTER TABLE product ADD COLUMN dispatch_pack_qty REAL;
  UPDATE product SET storage_pack_uom_code = pack_uom_code, storage_pack_uom_name = pack_uom_name, storage_pack_qty = pack_qty,
                     dispatch_pack_uom_code = pack_uom_code, dispatch_pack_uom_name = pack_uom_name, dispatch_pack_qty = pack_qty;
  DELETE FROM sync_watermark WHERE resource = 'products' OR resource LIKE 'products:%';
  `,
]
