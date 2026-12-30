/* ============================================================================
   TEIKEM — CAMBIOS A LA BASE DE DATOS DESDE LA PUESTA EN PRODUCCIÓN (2026-10-09)
   ESTRUCTURA Y DATOS en UN SOLO archivo, IDEMPOTENTE: se puede correr cuantas veces
   haga falta (db-init y db-update lo aplican después de estructura y seed).
   ----------------------------------------------------------------------------
   Reglas:
   - logistica-db-estructura.sql y logistica-db-seed.sql están CONGELADOS: no se editan.
     Todo cambio nuevo (tablas, columnas, índices, vistas, catálogos, permisos, datos)
     se AGREGA AL FINAL de este archivo, en una sección con su fecha y descripción.
   - Cada sección debe poder correr dos veces sin daño:
       columnas : IF COL_LENGTH('dbo.T','C') IS NULL ALTER TABLE ...
       tablas   : IF OBJECT_ID('dbo.T','U') IS NULL CREATE TABLE ...
       datos    : MERGE o IF NOT EXISTS ... INSERT
   - Lotes separados con GO. Las FKs respetan el orden de capas. No se borra nada con datos.
   - Las secciones ya publicadas no se reescriben: si algo cambia, se agrega otra sección.
   ============================================================================ */

/* ----------------------------------------------------------------------------
   2026-10-10 — Permiso warehouse.transfer (transferir inventario entre posiciones del
   mismo almacén desde el aparato). inventory.adjust lo implica (PermissionCatalog.Implied).
   El PermissionSeeder (código) lo siembra igual y lo propaga a los roles de los tenants;
   esta sección deja el espejo en la base.
   ---------------------------------------------------------------------------- */
IF NOT EXISTS (SELECT 1 FROM dbo.Permission WHERE Code = 'warehouse.transfer')
    INSERT INTO dbo.Permission (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES ('warehouse.transfer',
            (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'WAREHOUSE'),
            N'{"es":"Transferir inventario entre posiciones (aparato)","en":"Transfer stock between bins (device)"}', 1);
GO

-- Plantilla de sistema WarehouseOperator (TenantId NULL): recibe el permiso
INSERT INTO dbo.RolePermission (RoleId, PermissionId)
SELECT r.RoleId, p.PermissionId
FROM dbo.Role r
JOIN dbo.Permission p ON p.Code = 'warehouse.transfer'
WHERE r.TenantId IS NULL AND r.Name = 'WarehouseOperator'
  AND NOT EXISTS (SELECT 1 FROM dbo.RolePermission rp WHERE rp.RoleId = r.RoleId AND rp.PermissionId = p.PermissionId);
GO

/* ----------------------------------------------------------------------------
   2026-10-10 — Permiso warehouse.adjust (ajustar la CANTIDAD de una posición desde el aparato;
   sube o baja, nunca mueve). NINGUNA plantilla de rol lo trae: el administrador lo asigna a un
   rol propio (Sistema → Roles). TenantAdmin lo recibe por "todos" (PermissionSeeder).
   ---------------------------------------------------------------------------- */
IF NOT EXISTS (SELECT 1 FROM dbo.Permission WHERE Code = 'warehouse.adjust')
    INSERT INTO dbo.Permission (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES ('warehouse.adjust',
            (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'WAREHOUSE'),
            N'{"es":"Ajustar la cantidad de una posición (aparato)","en":"Adjust a bin''s quantity (device)"}', 1);
GO

/* ----------------------------------------------------------------------------
   2026-10-10 (b) — Corrección: los permisos warehouse.transfer y warehouse.adjust no llegaron a los roles YA
   CLONADOS de cada compañía. El PermissionSeeder solo propaga a los roles clonados los códigos que son NUEVOS
   para la plantilla en su corrida, y la sección anterior ya los había puesto en la plantilla (WarehouseOperator)
   o en la base antes de que corriera, así que "Operador de almacén" y "Admin de compañía" de cada compañía
   quedaron sin ellos y el aparato no mostraba Transferir ni Ajustar.
   - warehouse.transfer → roles de compañía "WarehouseOperator" y "TenantAdmin".
   - warehouse.adjust   → solo "TenantAdmin" (ninguna otra plantilla lo trae; el administrador lo asigna a un rol propio).
   Solo AGREGA (nunca quita). Idempotente.
   ---------------------------------------------------------------------------- */
INSERT INTO dbo.RolePermission (RoleId, PermissionId)
SELECT r.RoleId, p.PermissionId
FROM dbo.Role r
JOIN dbo.Permission p ON p.Code = 'warehouse.transfer'
WHERE r.TenantId IS NOT NULL AND r.Name IN ('WarehouseOperator', 'TenantAdmin')
  AND NOT EXISTS (SELECT 1 FROM dbo.RolePermission rp WHERE rp.RoleId = r.RoleId AND rp.PermissionId = p.PermissionId);
GO

INSERT INTO dbo.RolePermission (RoleId, PermissionId)
SELECT r.RoleId, p.PermissionId
FROM dbo.Role r
JOIN dbo.Permission p ON p.Code = 'warehouse.adjust'
WHERE r.TenantId IS NOT NULL AND r.Name = 'TenantAdmin'
  AND NOT EXISTS (SELECT 1 FROM dbo.RolePermission rp WHERE rp.RoleId = r.RoleId AND rp.PermissionId = p.PermissionId);
GO

/* ----------------------------------------------------------------------------
   2026-10-10 — Conteo cíclico: cierre automático al terminar si el conteo cuadra.
   Ajuste de compañía Tenant.CountAutoCloseMatching (APAGADO por defecto: las compañías ya en producción no cambian de
   comportamiento hasta que el administrador lo enciende en Ajustes de la compañía → Operaciones). Encendido, terminar un
   conteo que cuadra (todo contado y nada que ajustar contra el saldo actual) lo deja en Concordancia sin pasar por la web.
   Idempotente.
   ---------------------------------------------------------------------------- */
IF COL_LENGTH('dbo.Tenant', 'CountAutoCloseMatching') IS NULL
    ALTER TABLE dbo.Tenant ADD CountAutoCloseMatching BIT NOT NULL
        CONSTRAINT DF_Tenant_CountAutoCloseMatching DEFAULT 0;
GO

/* ----------------------------------------------------------------------------
   2026-10-11 — Despacho manual (DMA-#####): salida de inventario SIN entrega, con motivo obligatorio,
   nota libre, numeración propia y permiso propio. Reutiliza la recolección (dbo.PickBatch): una fila con
   ManualIssueReasonId NO NULO es un despacho manual (nunca se empaca).
   - Contador MANUALISSUE (DMA-#####, por tenant, ClientId NULL): se amplía CK_NumberSequence_Kind. La fila
     del contador la crea el API (NumberSequenceService.EnsureAsync); no consume PACKBATCH (EMP).
   - dbo.PickBatch: ManualIssueReasonId (FK a LookupCode, Entity='ManualIssueReason') y Note NVARCHAR(500);
     índice filtrado para el filtro kind=MANUAL de la lista.
   - Catálogo ManualIssueReason (editable por compañía en Sistema → Catálogos, como DamageFinalDestination):
     SAMPLE Muestra, INTERNAL_USE Uso interno, CUSTOMER_PICKUP Retiro del cliente, SALE Venta, OTHER Otro.
   - Permiso warehouse.issue → plantillas WarehouseOperator y TenantAdmin Y los roles YA CLONADOS de cada
     compañía con esos nombres (el PermissionSeeder no lo propagaría: esta sección ya lo pone en la plantilla).
   Solo AGREGA (nunca quita). Idempotente.
   ---------------------------------------------------------------------------- */
IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_NumberSequence_Kind' AND parent_object_id = OBJECT_ID('dbo.NumberSequence')
           AND definition NOT LIKE '%MANUALISSUE%')
BEGIN
    ALTER TABLE dbo.NumberSequence DROP CONSTRAINT CK_NumberSequence_Kind;
    ALTER TABLE dbo.NumberSequence ADD CONSTRAINT CK_NumberSequence_Kind CHECK (Kind IN ('ORDER','INVOICE','PACKAGE','PACKBATCH','WORKORDER','TRIP','RECEIPT','CYCLECOUNT','CROSSDOCK','PURCHASE','RENTAL','RENTALRETURN','MANUALISSUE'));
END
GO

IF COL_LENGTH('dbo.PickBatch', 'ManualIssueReasonId') IS NULL
    ALTER TABLE dbo.PickBatch ADD ManualIssueReasonId INT NULL;
GO
IF COL_LENGTH('dbo.PickBatch', 'Note') IS NULL
    ALTER TABLE dbo.PickBatch ADD Note NVARCHAR(500) NULL;
GO
IF OBJECT_ID('dbo.FK_PickBatch_ManualIssueReason', 'F') IS NULL
    ALTER TABLE dbo.PickBatch ADD CONSTRAINT FK_PickBatch_ManualIssueReason FOREIGN KEY (ManualIssueReasonId) REFERENCES dbo.LookupCode(LookupCodeId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_PickBatch_Tenant_Manual' AND object_id = OBJECT_ID('dbo.PickBatch'))
    CREATE INDEX IX_PickBatch_Tenant_Manual ON dbo.PickBatch(TenantId, CollectedAtUtc) INCLUDE (ManualIssueReasonId) WHERE ManualIssueReasonId IS NOT NULL;
GO

-- Catálogo ManualIssueReason (dominio global de sistema; la compañía renombra o deshabilita con su override)
MERGE dbo.CatalogDomain AS t
USING (SELECT N'ManualIssueReason' AS DomainKey) AS s ON t.DomainKey = s.DomainKey
WHEN NOT MATCHED THEN
    INSERT (DomainKey, Scope, LabelJson, IsSystem, IsActive)
    VALUES (N'ManualIssueReason', 1, N'{"es":"Motivo del despacho manual","en":"Manual issue reason"}', 1, 1);
GO

MERGE dbo.LookupCode AS t
USING (VALUES
    (N'SAMPLE',          N'{"es":"Muestra","en":"Sample"}',                 1),
    (N'INTERNAL_USE',    N'{"es":"Uso interno","en":"Internal use"}',        2),
    (N'CUSTOMER_PICKUP', N'{"es":"Retiro del cliente","en":"Customer pickup"}', 3),
    (N'SALE',            N'{"es":"Venta","en":"Sale"}',                     4),
    (N'OTHER',           N'{"es":"Otro","en":"Other"}',                     9)
) AS s (Code, LabelJson, Srt)
ON t.Entity = N'ManualIssueReason' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (N'ManualIssueReason', s.Code, s.LabelJson, s.Srt, 1, 1);
GO

-- Permiso warehouse.issue
IF NOT EXISTS (SELECT 1 FROM dbo.Permission WHERE Code = 'warehouse.issue')
    INSERT INTO dbo.Permission (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES ('warehouse.issue',
            (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'WAREHOUSE'),
            N'{"es":"Despacho manual (salida sin entrega)","en":"Manual issue (stock out without delivery)"}', 1);
GO

-- Plantillas de sistema (TenantId NULL) y roles ya clonados de cada compañía: WarehouseOperator y TenantAdmin
INSERT INTO dbo.RolePermission (RoleId, PermissionId)
SELECT r.RoleId, p.PermissionId
FROM dbo.Role r
JOIN dbo.Permission p ON p.Code = 'warehouse.issue'
WHERE r.Name IN ('WarehouseOperator', 'TenantAdmin')
  AND NOT EXISTS (SELECT 1 FROM dbo.RolePermission rp WHERE rp.RoleId = r.RoleId AND rp.PermissionId = p.PermissionId);
GO

/* ----------------------------------------------------------------------------
   2026-10-11 (b) — Motivo por default del despacho manual, por compañía (Ajustes de la compañía).
   Para no complicar el despacho en el aparato: la app y la web PRESELECCIONAN este motivo; el servidor
   sigue exigiendo motivo en cada despacho. NULL = sin default (así quedan todas las compañías: no se
   siembra ningún valor). Si la compañía luego deshabilita o se inactiva ese motivo, el API lo ignora
   (no preselecciona) sin borrarlo.
   - dbo.Tenant.DefaultManualIssueReasonLookupId INT NULL, FK a LookupCode (Entity='ManualIssueReason').
   Solo AGREGA (nunca quita). Idempotente.
   ---------------------------------------------------------------------------- */
IF COL_LENGTH('dbo.Tenant', 'DefaultManualIssueReasonLookupId') IS NULL
    ALTER TABLE dbo.Tenant ADD DefaultManualIssueReasonLookupId INT NULL;
GO
IF OBJECT_ID('dbo.FK_Tenant_DefaultManualIssueReason', 'F') IS NULL
    ALTER TABLE dbo.Tenant ADD CONSTRAINT FK_Tenant_DefaultManualIssueReason
        FOREIGN KEY (DefaultManualIssueReasonLookupId) REFERENCES dbo.LookupCode(LookupCodeId);
GO

/* ----------------------------------------------------------------------------
   2026-10-11 (c) — Categoría por defecto de los productos NUEVOS, por compañía (Ajustes de la compañía → Operación).
   Tenant.DefaultProductCategoryId (NULL = ninguna): la pantalla de Productos la preselecciona al crear un producto; la API no
   la aplica sola. FK a ProductCategory (para quitarla se pone NULL; las categorías se dan de baja con IsActive = 0).
   Idempotente.
   ---------------------------------------------------------------------------- */
IF COL_LENGTH('dbo.Tenant', 'DefaultProductCategoryId') IS NULL
    ALTER TABLE dbo.Tenant ADD DefaultProductCategoryId INT NULL;
GO

IF OBJECT_ID('dbo.FK_Tenant_DefaultProductCategory', 'F') IS NULL
    ALTER TABLE dbo.Tenant ADD CONSTRAINT FK_Tenant_DefaultProductCategory
        FOREIGN KEY (DefaultProductCategoryId) REFERENCES dbo.ProductCategory(ProductCategoryId);
GO

/* Advance Depot: la categoría por defecto es AxisCare. La migración de Depot la creó como «AxisCare» (junto); se busca ignorando
   espacios y mayúsculas («Axis Care» también sirve). Solo se llena si todavía está vacía (nunca pisa lo que el administrador ya eligió)
   y si la categoría existe y está activa: si no existe, no hace nada y se elige en Ajustes → Operación. */
UPDATE t
SET t.DefaultProductCategoryId = c.ProductCategoryId
FROM dbo.Tenant t
JOIN dbo.ProductCategory c ON c.TenantId = t.TenantId AND c.IsActive = 1
WHERE t.Name = N'Advance Depot'
  AND t.DefaultProductCategoryId IS NULL
  AND REPLACE(c.Name, N' ', N'') = N'AxisCare';
GO

/* ----------------------------------------------------------------------------
   2026-10-11 (d) — Cerrar una ruta (Lote 33): permiso trips.close.
   POST /api/v1/trips/{id}/complete (IN_PROGRESS -> COMPLETED) solo si todas las ordenes de la ruta terminaron.
   - Permiso trips.close -> plantillas Dispatcher y TenantAdmin Y los roles YA CLONADOS de cada compania con esos nombres
     (el PermissionSeeder no lo propagaria). Solo AGREGA (nunca quita). Idempotente.
   ---------------------------------------------------------------------------- */
IF NOT EXISTS (SELECT 1 FROM dbo.Permission WHERE Code = 'trips.close')
    INSERT INTO dbo.Permission (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES ('trips.close',
            (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'TRIPS'),
            N'{"es":"Cerrar rutas","en":"Close trips"}', 1);
GO

INSERT INTO dbo.RolePermission (RoleId, PermissionId)
SELECT r.RoleId, p.PermissionId
FROM dbo.Role r
JOIN dbo.Permission p ON p.Code = 'trips.close'
WHERE r.Name IN ('Dispatcher', 'TenantAdmin')
  AND NOT EXISTS (SELECT 1 FROM dbo.RolePermission rp WHERE rp.RoleId = r.RoleId AND rp.PermissionId = p.PermissionId);
GO

/* ----------------------------------------------------------------------------
   2026-10-11 (e) — Rotacion del inventario FEFO / FIFO configurable (Lote 34).
   - dbo.Tenant.RotationMethod VARCHAR(10) NOT NULL DEFAULT 'FEFO' (CHECK FEFO|FIFO): metodo de la compania; FEFO para todas las existentes
     (asi era siempre).
   - dbo.Product.RotationMethod VARCHAR(10) NULL (CHECK FEFO|FIFO): excepcion del producto; NULL = el de la compania.
   - dbo.StockBalance.FirstReceivedAtUtc DATETIME2 NULL: fecha de PRIMERA ENTRADA del saldo (la usa FIFO; la fija el ledger). Se rellena
     una sola vez con la primera entrada que registra el Kardex en esa posicion/lote (si no hay, con UpdatedAtUtc); un saldo sin fecha
     queda al final del orden FIFO.
   Solo AGREGA (nunca quita). Idempotente.
   ---------------------------------------------------------------------------- */
IF COL_LENGTH('dbo.Tenant', 'RotationMethod') IS NULL
    ALTER TABLE dbo.Tenant ADD RotationMethod VARCHAR(10) NOT NULL CONSTRAINT DF_Tenant_RotationMethod DEFAULT 'FEFO';
GO
IF OBJECT_ID('dbo.CK_Tenant_RotationMethod', 'C') IS NULL
    ALTER TABLE dbo.Tenant ADD CONSTRAINT CK_Tenant_RotationMethod CHECK (RotationMethod IN ('FEFO', 'FIFO'));
GO
IF COL_LENGTH('dbo.Product', 'RotationMethod') IS NULL
    ALTER TABLE dbo.Product ADD RotationMethod VARCHAR(10) NULL;
GO
IF OBJECT_ID('dbo.CK_Product_RotationMethod', 'C') IS NULL
    ALTER TABLE dbo.Product ADD CONSTRAINT CK_Product_RotationMethod CHECK (RotationMethod IS NULL OR RotationMethod IN ('FEFO', 'FIFO'));
GO
IF COL_LENGTH('dbo.StockBalance', 'FirstReceivedAtUtc') IS NULL
    ALTER TABLE dbo.StockBalance ADD FirstReceivedAtUtc DATETIME2 NULL;
GO

UPDATE sb
SET sb.FirstReceivedAtUtc = COALESCE(
        (SELECT MIN(t.CreatedAtUtc)
         FROM dbo.InventoryTransaction t
         WHERE t.ProductId = sb.ProductId AND t.ToWarehouseId = sb.WarehouseId
           AND ISNULL(t.ToBinId, -1) = ISNULL(sb.WarehouseBinId, -1) AND ISNULL(t.LotId, -1) = ISNULL(sb.LotId, -1)),
        sb.UpdatedAtUtc)
FROM dbo.StockBalance sb
WHERE sb.FirstReceivedAtUtc IS NULL AND sb.QtyOnHand > 0;
GO

/* ----------------------------------------------------------------------------
   2026-10-11 (f) — Importación CSV de consignatarios (Lote 38, F-B). Reutiliza dbo.ImportTemplate/dbo.ImportBatch con
   Kind='CONSIGNEE'. ImportBatch.ClientId pasa a NULL (lote de compartidos o con cliente por fila); los lotes ORDER siguen
   exigiendo cliente (CK_ImportBatch_OrderClient). Se quita y se recrea IX_ImportBatch_Client (depende de la columna).
   Solo AGREGA. Idempotente.
   ---------------------------------------------------------------------------- */
IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('dbo.ImportBatch') AND name = 'ClientId' AND is_nullable = 0)
BEGIN
    IF EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_ImportBatch_Client' AND object_id = OBJECT_ID('dbo.ImportBatch'))
        DROP INDEX IX_ImportBatch_Client ON dbo.ImportBatch;
    ALTER TABLE dbo.ImportBatch ALTER COLUMN ClientId INT NULL;
END
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_ImportBatch_Client' AND object_id = OBJECT_ID('dbo.ImportBatch'))
    CREATE INDEX IX_ImportBatch_Client ON dbo.ImportBatch(TenantId, ClientId);
GO
IF OBJECT_ID('dbo.CK_ImportBatch_OrderClient', 'C') IS NULL
    ALTER TABLE dbo.ImportBatch ADD CONSTRAINT CK_ImportBatch_OrderClient CHECK (Kind <> 'ORDER' OR ClientId IS NOT NULL);
GO

/* ----------------------------------------------------------------------------
   2026-10-11 (g) — Motivo de despacho manual «Retiro del dueño» (OWNER_PICKUP). Va aquí y no dentro de la sección publicada del
   despacho manual porque el MERGE de aquella solo INSERTA lo que falta: en una base que ya la corrió no habría reordenado nada.
   - Agrega OWNER_PICKUP (sistema, activo) y deja el orden SAMPLE 1, INTERNAL_USE 2, OWNER_PICKUP 3, CUSTOMER_PICKUP 4, SALE 5, OTHER 9.
   Solo toca el orden de los motivos de sistema (no el nombre ni el estado que una compañía haya puesto con su override). Idempotente.
   ---------------------------------------------------------------------------- */
MERGE dbo.LookupCode AS t
USING (VALUES
    (N'SAMPLE',          N'{"es":"Muestra","en":"Sample"}',                 1),
    (N'INTERNAL_USE',    N'{"es":"Uso interno","en":"Internal use"}',        2),
    (N'OWNER_PICKUP',    N'{"es":"Retiro del dueño","en":"Owner pickup"}',   3),
    (N'CUSTOMER_PICKUP', N'{"es":"Retiro del cliente","en":"Customer pickup"}', 4),
    (N'SALE',            N'{"es":"Venta","en":"Sale"}',                     5),
    (N'OTHER',           N'{"es":"Otro","en":"Other"}',                     9)
) AS s (Code, LabelJson, Srt)
ON t.Entity = N'ManualIssueReason' AND t.InternalCode = s.Code
WHEN MATCHED AND t.SortOrder <> s.Srt THEN
    UPDATE SET SortOrder = s.Srt
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (N'ManualIssueReason', s.Code, s.LabelJson, s.Srt, 1, 1);
GO

/* ----------------------------------------------------------------------------
   2026-10-12 (a) — Ver precios de las órdenes (Lote 39): permiso orders.view_price.
   Sin él, el API oculta el monto cotizado de las órdenes (lista, ficha, confirmar/reprecio, Análisis), responde 403 en
   GET /orders/{id}/quote y quita las cifras del crédito del 422 credit_exceeded. El monto COD sigue visible.
   - Permiso orders.view_price (categoría ORDERS) -> plantillas TenantAdmin y Billing Y los roles YA CLONADOS de cada
     compañía con esos nombres (el PermissionSeeder no lo propagaría: esta sección ya lo pone en la plantilla).
   Solo AGREGA (nunca quita). Idempotente.
   ---------------------------------------------------------------------------- */
IF NOT EXISTS (SELECT 1 FROM dbo.Permission WHERE Code = 'orders.view_price')
    INSERT INTO dbo.Permission (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES ('orders.view_price',
            (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'ORDERS'),
            N'{"es":"Ver precios de las órdenes","en":"View order prices"}', 1);
GO

INSERT INTO dbo.RolePermission (RoleId, PermissionId)
SELECT r.RoleId, p.PermissionId
FROM dbo.Role r
JOIN dbo.Permission p ON p.Code = 'orders.view_price'
WHERE r.Name IN ('TenantAdmin', 'Billing')
  AND NOT EXISTS (SELECT 1 FROM dbo.RolePermission rp WHERE rp.RoleId = r.RoleId AND rp.PermissionId = p.PermissionId);
GO

/* ----------------------------------------------------------------------------
   2026-10-12 (b) — Índices para buscar sin recorrer TransportOrder ni Trip (verificación del Lote 41 con varias compañías
   y volumen sintético: docs/lote41-decisiones.md). El filtro global de tenant de EF llega a SQL como
   "(@bypass = 1 OR TenantId = @tid)" y con ese OR SQL Server no puede buscar por los índices que empiezan por TenantId:
   estas búsquedas recorrían la tabla completa con las filas de TODAS las compañías (y, con READ COMMITTED de bloqueo,
   chocaban con las escrituras de otras compañías). Cada índice empieza por una columna que ya identifica la fila:
   - IX_TransportOrder_PublicId / IX_Trip_PublicId: orden o ruta por PublicId (ficha, agregar/quitar de ruta, bloqueo de la
     ruta por PublicId). Medido a 508 mil órdenes / 10 mil rutas: 17.291 -> 6 lecturas y 202 -> 4.
   - IX_Order_Client_Balance: saldo de crédito del cliente al crear o confirmar una orden (Σ QuotedAmount de las órdenes en
     curso del cliente), dentro de la transacción del alta. Filtrado igual que la consulta para que nada más lo use. Medido:
     17.291 -> 156 lecturas; con 4 compañías creando órdenes a la vez, de 175-202 interbloqueos a 0.
   - IX_Order_OrderNumber / IX_Order_PackBatchNumber / IX_Order_ClientInvoiceNumber: búsqueda exacta del escaneo
     (número de orden, empaque o factura) y revisión de factura repetida. Medido: 17.506 -> 12 lecturas.
   - IX_Trip_PlanDate: rutas de un día (otras rutas del mismo chofer o vehículo en la ficha, rutas abiertas de la zona en el
     escaneo, lista del día). Medido: 204 -> 18 lecturas; sin él, «Planificar el día» de una compañía hacía esperar hasta
     1,3 s a las escrituras de rutas de OTRA compañía (bloqueo de página sobre Trip).
   No son únicos a propósito (los únicos por compañía ya existen): solo AGREGAN. Idempotente.
   ---------------------------------------------------------------------------- */
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_TransportOrder_PublicId' AND object_id = OBJECT_ID('dbo.TransportOrder'))
    CREATE INDEX IX_TransportOrder_PublicId ON dbo.TransportOrder(PublicId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Trip_PublicId' AND object_id = OBJECT_ID('dbo.Trip'))
    CREATE INDEX IX_Trip_PublicId ON dbo.Trip(PublicId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Order_Client_Balance' AND object_id = OBJECT_ID('dbo.TransportOrder'))
    CREATE INDEX IX_Order_Client_Balance ON dbo.TransportOrder(ClientId, StatusCodeId) INCLUDE (TenantId, QuotedAmount)
        WHERE IsActive = 1 AND QuotedAmount IS NOT NULL;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Order_OrderNumber' AND object_id = OBJECT_ID('dbo.TransportOrder'))
    CREATE INDEX IX_Order_OrderNumber ON dbo.TransportOrder(OrderNumber) WHERE IsActive = 1;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Order_PackBatchNumber' AND object_id = OBJECT_ID('dbo.TransportOrder'))
    CREATE INDEX IX_Order_PackBatchNumber ON dbo.TransportOrder(PackBatchNumber) WHERE IsActive = 1;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Order_ClientInvoiceNumber' AND object_id = OBJECT_ID('dbo.TransportOrder'))
    CREATE INDEX IX_Order_ClientInvoiceNumber ON dbo.TransportOrder(ClientInvoiceNumber) WHERE IsActive = 1;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Trip_PlanDate' AND object_id = OBJECT_ID('dbo.Trip'))
    CREATE INDEX IX_Trip_PlanDate ON dbo.Trip(PlanDate) INCLUDE (TenantId, DriverId, VehicleId, DispatchZoneId, StatusCodeId)
        WHERE IsActive = 1;
GO

/* ----------------------------------------------------------------------------
   2026-10-12 (c) — Índice de la lista de órdenes por compañía (Lote 42: filtro de tenant buscable; docs/lote42-decisiones.md).
   Desde el Lote 42 el filtro global de tenant de EF llega a SQL como "[t].[TenantId] = @tid" (sin el OR del bypass), así que
   SQL Server ya puede buscar por los índices que empiezan por TenantId. La lista de órdenes (más recientes primero: ORDER BY
   CreatedAtUtc DESC, TransportOrderId DESC), sus COUNT y sus filtros por estatus, servicio, cliente, fechas y códigos seguían
   recorriendo TransportOrder completo (17.255 páginas a 508 mil órdenes) y ordenándolo en cada página: con este índice leen
   solo las filas de la compañía, ya ordenadas. Medido (508 mil órdenes, 4 compañías): página 1 17.255 -> 318 lecturas;
   COUNT por estatus 17.255 -> 133/895; COUNT de búsqueda de la compañía chica 264.039 -> 14.994; «Ordenar todo lo filtrado»
   (10.000 filas) 16,4 s -> 2,5 s. Filtrado por IsActive = 1 como la lista. No es único: solo AGREGA. Idempotente.
   ---------------------------------------------------------------------------- */
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Order_Tenant_Created' AND object_id = OBJECT_ID('dbo.TransportOrder'))
    CREATE INDEX IX_Order_Tenant_Created ON dbo.TransportOrder(TenantId, CreatedAtUtc DESC, TransportOrderId DESC)
        INCLUDE (ClientId, StatusCodeId, ServiceTypeLookupId, OrderNumber, ClientInvoiceNumber, PackBatchNumber) WHERE IsActive = 1;
GO

/* ----------------------------------------------------------------------------
   2026-10-12 (d) — Impresoras y plantillas de label (Lote 43, F-G1).
   La impresora es un PERFIL de impresión de la compañía. El servidor nunca abre conexiones a impresoras: imprime el navegador,
   DIRECTO a la impresora de la computadora con QZ Tray (QZ_TRAY, instalado en cada PC) o, de respaldo, con el PDF y el diálogo
   del navegador (BROWSER).
   - dbo.Printer: nombre (único entre las activas), nombre en el sistema (el exacto de Windows/macOS que usa QZ Tray; NULL = el
     nombre), modelo, nota, uso LABEL | DOCUMENT (fijo después del alta), conexión BROWSER | QZ_TRAY, tamaño 4X6 | 4X4 | 4X2
     (labels) o LETTER (documentos), «Girar 90°», predeterminada por uso (una entre las activas) y activa.
   - dbo.LabelTemplate: nombre (único entre las activas), construcción del label en JSON canónico (la valida el API) y
     predeterminada (una por compañía entre las activas).
   - dbo.Tenant.PrintLabelsDirect BIT NOT NULL DEFAULT 0: ajuste de la compañía «Imprimir labels directo a la impresora» (apagado:
     ninguna compañía cambia de comportamiento hasta que lo enciende).
   - dbo.Client.AutoPrintInvoice BIT NOT NULL DEFAULT 0: bandera por cliente «Imprimir la factura automáticamente» (solo la
     bandera; la impresión de la factura llega con facturación).
   - EntityType PRINTER y LABEL_TEMPLATE (bitácora).
   - Permiso printers.manage (categoría ADMIN) -> plantilla TenantAdmin Y los roles YA CLONADOS de cada compañía con ese nombre
     (el PermissionSeeder no lo propagaría: esta sección ya lo pone en la plantilla).
   Primera tabla creada en este archivo: el IF y el CREATE TABLE van en la MISMA línea. Solo AGREGA (nunca quita). Idempotente.
   ---------------------------------------------------------------------------- */
IF OBJECT_ID(N'dbo.Printer', N'U') IS NULL CREATE TABLE dbo.Printer (
    PrinterId      INT IDENTITY(1,1) CONSTRAINT PK_Printer PRIMARY KEY,
    PublicId       UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_Printer_PublicId DEFAULT NEWID(),
    TenantId       INT NOT NULL CONSTRAINT FK_Printer_Tenant REFERENCES dbo.Tenant(TenantId),
    Name           NVARCHAR(80) NOT NULL,
    SystemName     NVARCHAR(200) NULL,
    Model          NVARCHAR(80) NULL,
    Notes          NVARCHAR(300) NULL,
    Purpose        VARCHAR(10) NOT NULL,
    ConnectionType VARCHAR(12) NOT NULL CONSTRAINT DF_Printer_ConnectionType DEFAULT 'BROWSER',
    MediaSize      VARCHAR(10) NOT NULL,
    RotateMedia    BIT NOT NULL CONSTRAINT DF_Printer_RotateMedia DEFAULT 0,
    IsDefault      BIT NOT NULL CONSTRAINT DF_Printer_IsDefault DEFAULT 0,
    IsActive       BIT NOT NULL CONSTRAINT DF_Printer_IsActive DEFAULT 1,
    CreatedAtUtc   DATETIME2 NOT NULL CONSTRAINT DF_Printer_CreatedAtUtc DEFAULT SYSUTCDATETIME(),
    CreatedBy      INT NULL CONSTRAINT FK_Printer_CreatedBy REFERENCES dbo.AspNetUsers(Id),
    UpdatedAtUtc   DATETIME2 NULL,
    UpdatedBy      INT NULL CONSTRAINT FK_Printer_UpdatedBy REFERENCES dbo.AspNetUsers(Id),
    RowVersion     ROWVERSION,
    CONSTRAINT UQ_Printer_PublicId UNIQUE (PublicId),
    CONSTRAINT CK_Printer_Purpose CHECK (Purpose IN ('LABEL', 'DOCUMENT')),
    CONSTRAINT CK_Printer_Connection CHECK (ConnectionType IN ('BROWSER', 'QZ_TRAY')),
    CONSTRAINT CK_Printer_Media CHECK ((Purpose = 'LABEL' AND MediaSize IN ('4X6', '4X4', '4X2')) OR (Purpose = 'DOCUMENT' AND MediaSize = 'LETTER'))
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_Printer_Name' AND object_id = OBJECT_ID('dbo.Printer'))
    CREATE UNIQUE INDEX UX_Printer_Name ON dbo.Printer(TenantId, Name) WHERE IsActive = 1;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_Printer_Default' AND object_id = OBJECT_ID('dbo.Printer'))
    CREATE UNIQUE INDEX UX_Printer_Default ON dbo.Printer(TenantId, Purpose) WHERE IsDefault = 1 AND IsActive = 1;
GO

IF OBJECT_ID(N'dbo.LabelTemplate', N'U') IS NULL CREATE TABLE dbo.LabelTemplate (
    LabelTemplateId INT IDENTITY(1,1) CONSTRAINT PK_LabelTemplate PRIMARY KEY,
    PublicId        UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_LabelTemplate_PublicId DEFAULT NEWID(),
    TenantId        INT NOT NULL CONSTRAINT FK_LabelTemplate_Tenant REFERENCES dbo.Tenant(TenantId),
    Name            NVARCHAR(80) NOT NULL,
    LayoutJson      NVARCHAR(2000) NOT NULL,
    IsDefault       BIT NOT NULL CONSTRAINT DF_LabelTemplate_IsDefault DEFAULT 0,
    IsActive        BIT NOT NULL CONSTRAINT DF_LabelTemplate_IsActive DEFAULT 1,
    CreatedAtUtc    DATETIME2 NOT NULL CONSTRAINT DF_LabelTemplate_CreatedAtUtc DEFAULT SYSUTCDATETIME(),
    CreatedBy       INT NULL CONSTRAINT FK_LabelTemplate_CreatedBy REFERENCES dbo.AspNetUsers(Id),
    UpdatedAtUtc    DATETIME2 NULL,
    UpdatedBy       INT NULL CONSTRAINT FK_LabelTemplate_UpdatedBy REFERENCES dbo.AspNetUsers(Id),
    RowVersion      ROWVERSION,
    CONSTRAINT UQ_LabelTemplate_PublicId UNIQUE (PublicId)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_LabelTemplate_Name' AND object_id = OBJECT_ID('dbo.LabelTemplate'))
    CREATE UNIQUE INDEX UX_LabelTemplate_Name ON dbo.LabelTemplate(TenantId, Name) WHERE IsActive = 1;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_LabelTemplate_Default' AND object_id = OBJECT_ID('dbo.LabelTemplate'))
    CREATE UNIQUE INDEX UX_LabelTemplate_Default ON dbo.LabelTemplate(TenantId) WHERE IsDefault = 1 AND IsActive = 1;
GO

IF COL_LENGTH('dbo.Tenant', 'PrintLabelsDirect') IS NULL
    ALTER TABLE dbo.Tenant ADD PrintLabelsDirect BIT NOT NULL CONSTRAINT DF_Tenant_PrintLabelsDirect DEFAULT 0;
GO
IF COL_LENGTH('dbo.Client', 'AutoPrintInvoice') IS NULL
    ALTER TABLE dbo.Client ADD AutoPrintInvoice BIT NOT NULL CONSTRAINT DF_Client_AutoPrintInvoice DEFAULT 0;
GO

-- EntityType de la bitácora (el último sembrado es DAMAGE_REPORT, orden 87)
MERGE dbo.LookupCode AS t
USING (VALUES
    (N'PRINTER',        N'{"es":"Impresora","en":"Printer"}',                 88),
    (N'LABEL_TEMPLATE', N'{"es":"Plantilla de label","en":"Label template"}', 89)
) AS s (Code, LabelJson, Srt)
ON t.Entity = N'EntityType' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (N'EntityType', s.Code, s.LabelJson, s.Srt, 1, 1);
GO

-- Permiso printers.manage
IF NOT EXISTS (SELECT 1 FROM dbo.Permission WHERE Code = 'printers.manage')
    INSERT INTO dbo.Permission (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES ('printers.manage',
            (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'ADMIN'),
            N'{"es":"Gestionar impresoras y plantillas de label","en":"Manage printers & label templates"}', 1);
GO

-- Plantilla de sistema (TenantId NULL) y roles ya clonados de cada compañía: TenantAdmin
INSERT INTO dbo.RolePermission (RoleId, PermissionId)
SELECT r.RoleId, p.PermissionId
FROM dbo.Role r
JOIN dbo.Permission p ON p.Code = 'printers.manage'
WHERE r.Name IN ('TenantAdmin')
  AND NOT EXISTS (SELECT 1 FROM dbo.RolePermission rp WHERE rp.RoleId = r.RoleId AND rp.PermissionId = p.PermissionId);
GO

/* ----------------------------------------------------------------------------
   2026-10-12 (e) — Escaneo por número de paquete (Lote 44, F-G2). El label de cada paquete lleva en el código de barras el número
   de su paquete (dbo.CargoLine.PackageNumber); la estación de escaneo y GET /orders/lookup lo buscan como cuarta precedencia
   (después de número de orden, empaque y factura) y solo cuando los tres primeros no coinciden. Este índice hace esa búsqueda
   exacta sin recorrer las líneas de carga de todas las compañías. Filtrado como la consulta (líneas activas con número).
   No es único a propósito: el contador de paquetes es por cliente y un número tecleado puede repetirse (el escaneo lo trata
   como ambiguo con su mensaje). Solo AGREGA. Idempotente.
   ---------------------------------------------------------------------------- */
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_CargoLine_PackageNumber' AND object_id = OBJECT_ID('dbo.CargoLine'))
    CREATE INDEX IX_CargoLine_PackageNumber ON dbo.CargoLine(PackageNumber) INCLUDE (TransportOrderId)
        WHERE IsActive = 1 AND PackageNumber IS NOT NULL;
GO

/* ----------------------------------------------------------------------------
   2026-10-12 — Filtro Usuario del Kárdex (docs/kardex-filtro-usuario-diseno.md). Las opciones del filtro leen los usuarios distintos de los
   movimientos de la compañía (InventoryTransaction.CreatedBy) y el filtro es una condición más sobre esa columna; este índice evita recorrer
   todo el libro de movimientos. Solo AGREGA. Idempotente.
   ---------------------------------------------------------------------------- */
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_InvTxn_Tenant_CreatedBy' AND object_id = OBJECT_ID('dbo.InventoryTransaction'))
    CREATE INDEX IX_InvTxn_Tenant_CreatedBy ON dbo.InventoryTransaction(TenantId, CreatedBy);
GO

/* ----------------------------------------------------------------------------
   2026-10-12 — IP preferida / red de confianza (docs/ip-preferida-mfa-diseno.md). Una compañía carga las IPs o rangos de sus localidades; quien
   inicia sesión desde una de ellas no recibe el pedido del código MFA al entrar (la contraseña sí; las acciones sensibles siguen pidiendo MFA).
   - dbo.TenantTrustedNetwork: la lista por compañía (IP o rango normalizado, activa, vencimiento opcional, nota y quién confirmó que es solo red interna).
   - dbo.Tenant.TrustedNetworkMaxEntries: máximo de entradas por compañía (NULL = sin tope).
   - SecurityEventType TRUSTED_NETWORK: alta, cambio y baja de entradas en la bitácora de seguridad.
   Solo AGREGA. Idempotente.
   ---------------------------------------------------------------------------- */
IF OBJECT_ID('dbo.TenantTrustedNetwork', 'U') IS NULL CREATE TABLE dbo.TenantTrustedNetwork (
    TenantTrustedNetworkId INT IDENTITY(1,1) CONSTRAINT PK_TenantTrustedNetwork PRIMARY KEY,
    PublicId UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_TenantTrustedNetwork_PublicId DEFAULT NEWID(),
    TenantId INT NOT NULL CONSTRAINT FK_TenantTrustedNetwork_Tenant REFERENCES dbo.Tenant(TenantId),
    Name NVARCHAR(100) NOT NULL,
    Cidr VARCHAR(50) NOT NULL,
    IsActive BIT NOT NULL CONSTRAINT DF_TenantTrustedNetwork_IsActive DEFAULT 1,
    ExpiresAtUtc DATETIME2 NULL,
    Note NVARCHAR(300) NULL,
    InternalOnlyConfirmedByUserId INT NULL,
    InternalOnlyConfirmedAtUtc DATETIME2 NULL,
    CreatedAtUtc DATETIME2 NOT NULL CONSTRAINT DF_TenantTrustedNetwork_CreatedAtUtc DEFAULT SYSUTCDATETIME(),
    CreatedBy INT NULL,
    CONSTRAINT UQ_TenantTrustedNetwork UNIQUE (TenantId, Cidr),
    CONSTRAINT UX_TenantTrustedNetwork_PublicId UNIQUE (PublicId)
);
GO

IF COL_LENGTH('dbo.Tenant', 'TrustedNetworkMaxEntries') IS NULL
    ALTER TABLE dbo.Tenant ADD TrustedNetworkMaxEntries INT NULL;
GO
IF OBJECT_ID('dbo.CK_Tenant_TrustedNetworkMaxEntries', 'C') IS NULL
    ALTER TABLE dbo.Tenant ADD CONSTRAINT CK_Tenant_TrustedNetworkMaxEntries CHECK (TrustedNetworkMaxEntries IS NULL OR TrustedNetworkMaxEntries >= 0);
GO

MERGE dbo.LookupCode AS t
USING (VALUES (N'TRUSTED_NETWORK', N'{"es":"Red de confianza","en":"Trusted network"}', 12)) AS s (Code, LabelJson, Srt)
ON t.Entity = N'SecurityEventType' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (N'SecurityEventType', s.Code, s.LabelJson, s.Srt, 1, 1);
GO

/* ----------------------------------------------------------------------------
   2026-10-12 — Ajuste múltiple AJM-###### (docs/ajuste-multiple-diseno.md): poner al día el inventario de un almacén por producto y posición,
   varias a la vez, en UNA operación (todo o nada). Cada línea con diferencia genera un movimiento de tipo Ajuste como el ajuste normal, con motivo
   PHYSICAL_COUNT («Inventario físico», lo asigna el sistema) y este documento como origen (RefEntityType MULTI_ADJUSTMENT).
   - dbo.MultiAdjustment (cabecera) y dbo.MultiAdjustmentLine (producto, posición, lote, cantidad del sistema al guardar, contada, diferencia y el movimiento).
   - Contador MULTIADJUST (AJM-######, por tenant, ClientId NULL): se amplía CK_NumberSequence_Kind. La fila del contador la crea el API.
   - Catálogos: AdjustmentReason PHYSICAL_COUNT y EntityType MULTI_ADJUSTMENT.
   - Permiso inventory.adjust.multi: NO se agrega a ningún rol (el administrador lo da a un rol propio desde Roles).
   Solo AGREGA. Idempotente.
   ---------------------------------------------------------------------------- */
IF OBJECT_ID('dbo.MultiAdjustment', 'U') IS NULL CREATE TABLE dbo.MultiAdjustment (
    MultiAdjustmentId INT IDENTITY(1,1) CONSTRAINT PK_MultiAdjustment PRIMARY KEY,
    PublicId UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_MultiAdjustment_PublicId DEFAULT NEWID(),
    TenantId INT NOT NULL CONSTRAINT FK_MultiAdjustment_Tenant REFERENCES dbo.Tenant(TenantId),
    WarehouseId INT NOT NULL CONSTRAINT FK_MultiAdjustment_Warehouse REFERENCES dbo.Warehouse(WarehouseId),
    Number NVARCHAR(40) NOT NULL,
    Notes NVARCHAR(300) NOT NULL,
    LineCount INT NOT NULL CONSTRAINT DF_MultiAdjustment_LineCount DEFAULT 0,
    ProductCount INT NOT NULL CONSTRAINT DF_MultiAdjustment_ProductCount DEFAULT 0,
    UnitsUp DECIMAL(16,3) NOT NULL CONSTRAINT DF_MultiAdjustment_UnitsUp DEFAULT 0,
    UnitsDown DECIMAL(16,3) NOT NULL CONSTRAINT DF_MultiAdjustment_UnitsDown DEFAULT 0,
    CreatedAtUtc DATETIME2 NOT NULL CONSTRAINT DF_MultiAdjustment_CreatedAtUtc DEFAULT SYSUTCDATETIME(),
    CreatedBy INT NULL,
    CONSTRAINT UX_MultiAdjustment_PublicId UNIQUE (PublicId),
    CONSTRAINT UQ_MultiAdjustment_Number UNIQUE (TenantId, Number)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_MultiAdjustment_Tenant_Date' AND object_id = OBJECT_ID('dbo.MultiAdjustment'))
    CREATE INDEX IX_MultiAdjustment_Tenant_Date ON dbo.MultiAdjustment(TenantId, CreatedAtUtc);
GO
IF OBJECT_ID('dbo.MultiAdjustmentLine', 'U') IS NULL CREATE TABLE dbo.MultiAdjustmentLine (
    MultiAdjustmentLineId BIGINT IDENTITY(1,1) CONSTRAINT PK_MultiAdjustmentLine PRIMARY KEY,
    MultiAdjustmentId INT NOT NULL CONSTRAINT FK_MultiAdjustmentLine_Doc REFERENCES dbo.MultiAdjustment(MultiAdjustmentId),
    ProductId INT NOT NULL CONSTRAINT FK_MultiAdjustmentLine_Product REFERENCES dbo.Product(ProductId),
    WarehouseBinId INT NOT NULL CONSTRAINT FK_MultiAdjustmentLine_Bin REFERENCES dbo.WarehouseBin(WarehouseBinId),
    LotId INT NULL CONSTRAINT FK_MultiAdjustmentLine_Lot REFERENCES dbo.InventoryLot(LotId),
    SystemQty DECIMAL(16,3) NOT NULL,
    CountedQty DECIMAL(16,3) NOT NULL,
    Difference DECIMAL(17,3) NOT NULL,
    InventoryTransactionId BIGINT NULL
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_MultiAdjustmentLine_Doc' AND object_id = OBJECT_ID('dbo.MultiAdjustmentLine'))
    CREATE INDEX IX_MultiAdjustmentLine_Doc ON dbo.MultiAdjustmentLine(MultiAdjustmentId);
GO

IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_NumberSequence_Kind' AND parent_object_id = OBJECT_ID('dbo.NumberSequence')
           AND definition NOT LIKE '%MULTIADJUST%')
BEGIN
    ALTER TABLE dbo.NumberSequence DROP CONSTRAINT CK_NumberSequence_Kind;
    ALTER TABLE dbo.NumberSequence ADD CONSTRAINT CK_NumberSequence_Kind CHECK (Kind IN ('ORDER','INVOICE','PACKAGE','PACKBATCH','WORKORDER','TRIP','RECEIPT','CYCLECOUNT','CROSSDOCK','PURCHASE','RENTAL','RENTALRETURN','MANUALISSUE','MULTIADJUST'));
END
GO

MERGE dbo.LookupCode AS t
USING (VALUES (N'PHYSICAL_COUNT', N'{"es":"Inventario físico","en":"Physical inventory"}', 12)) AS s (Code, LabelJson, Srt)
ON t.Entity = N'AdjustmentReason' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (N'AdjustmentReason', s.Code, s.LabelJson, s.Srt, 1, 1);
GO
MERGE dbo.LookupCode AS t
USING (VALUES (N'MULTI_ADJUSTMENT', N'{"es":"Ajuste múltiple","en":"Multi-adjustment"}', 90)) AS s (Code, LabelJson, Srt)
ON t.Entity = N'EntityType' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (N'EntityType', s.Code, s.LabelJson, s.Srt, 1, 1);
GO

IF NOT EXISTS (SELECT 1 FROM dbo.Permission WHERE Code = 'inventory.adjust.multi')
    INSERT INTO dbo.Permission (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES ('inventory.adjust.multi',
            (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'WAREHOUSE'),
            N'{"es":"Ajuste múltiple de inventario","en":"Multi-position inventory adjustment"}', 1);
GO

/* ----------------------------------------------------------------------------
   2026-10-12 — Eliminar posiciones (docs/posiciones-eliminar-diseno.md): «Desactivar» es temporal (IsActive = 0, se reactiva) y «Eliminar» es
   definitivo (IsRemoved = 1, siempre inactiva, no se reactiva y su código queda libre). La fila se conserva: la posición la referencian saldos,
   movimientos, series, tareas, conteos, recibos, daños, rentas y descuadres.
   - dbo.WarehouseBin: IsRemoved, RemovedAtUtc, RemovedBy y CHECK (IsRemoved = 0 OR IsActive = 0).
   - La unicidad del código (por zona y por almacén) pasa a ser SOLO entre las no eliminadas: UQ_WarehouseBin y UQ_WarehouseBin_WhCode dejan de ser
     restricciones y son índices únicos filtrados con el mismo nombre (las llaves foráneas apuntan a UQ_WarehouseBin_IdWh, que no cambia).
   Solo AGREGA / reemplaza esos dos índices. Idempotente.
   ---------------------------------------------------------------------------- */
IF COL_LENGTH('dbo.WarehouseBin', 'IsRemoved') IS NULL
    ALTER TABLE dbo.WarehouseBin ADD IsRemoved BIT NOT NULL CONSTRAINT DF_WarehouseBin_IsRemoved DEFAULT 0;
GO
IF COL_LENGTH('dbo.WarehouseBin', 'RemovedAtUtc') IS NULL
    ALTER TABLE dbo.WarehouseBin ADD RemovedAtUtc DATETIME2 NULL;
GO
IF COL_LENGTH('dbo.WarehouseBin', 'RemovedBy') IS NULL
    ALTER TABLE dbo.WarehouseBin ADD RemovedBy INT NULL CONSTRAINT FK_WarehouseBin_RemovedBy REFERENCES dbo.AspNetUsers(Id);
GO
IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_WarehouseBin_Removed' AND parent_object_id = OBJECT_ID('dbo.WarehouseBin'))
    ALTER TABLE dbo.WarehouseBin ADD CONSTRAINT CK_WarehouseBin_Removed CHECK (IsRemoved = 0 OR IsActive = 0);
GO
IF EXISTS (SELECT 1 FROM sys.key_constraints WHERE name = 'UQ_WarehouseBin' AND parent_object_id = OBJECT_ID('dbo.WarehouseBin'))
    ALTER TABLE dbo.WarehouseBin DROP CONSTRAINT UQ_WarehouseBin;
GO
IF EXISTS (SELECT 1 FROM sys.key_constraints WHERE name = 'UQ_WarehouseBin_WhCode' AND parent_object_id = OBJECT_ID('dbo.WarehouseBin'))
    ALTER TABLE dbo.WarehouseBin DROP CONSTRAINT UQ_WarehouseBin_WhCode;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UQ_WarehouseBin' AND object_id = OBJECT_ID('dbo.WarehouseBin'))
    CREATE UNIQUE INDEX UQ_WarehouseBin ON dbo.WarehouseBin (WarehouseZoneId, Code) WHERE IsRemoved = 0;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UQ_WarehouseBin_WhCode' AND object_id = OBJECT_ID('dbo.WarehouseBin'))
    CREATE UNIQUE INDEX UQ_WarehouseBin_WhCode ON dbo.WarehouseBin (WarehouseId, Code) WHERE IsRemoved = 0;
GO

/* ----------------------------------------------------------------------------
   2026-10-12 — «Muelle» pasa a «Plataforma» en el módulo de almacén (decisión de Luis): etiquetas en español de la base de datos.
   Cambia SOLO el texto en español del JSON de etiquetas (el inglés conserva «dock»): descripción del módulo CROSSDOCK, nombres de los dominios
   DockType / DockDirection / DockStatus, los tipos de entidad Muelle / Cita de muelle / Asignación de cruce de muelle, el tipo de movimiento
   Cruce de muelle, el evento de actividad «Cruce de muelle completado» y el estatus de plataforma «Ocupado» → «Ocupada».
   Idempotente: solo toca filas que todavía dicen «muelle».
   ---------------------------------------------------------------------------- */
UPDATE dbo.ModuleDefinition
SET Description = REPLACE(REPLACE(Description, N'Muelle', N'Plataforma'), N'muelle', N'plataforma')
WHERE ModuleKey = 'CROSSDOCK' AND Description LIKE N'%uelle%';
GO
UPDATE dbo.CatalogDomain
SET LabelJson = REPLACE(REPLACE(LabelJson, N'Muelle', N'Plataforma'), N'muelle', N'plataforma')
WHERE DomainKey IN ('DockType', 'DockDirection', 'DockStatus') AND LabelJson LIKE N'%uelle%';
GO
UPDATE dbo.LookupCode
SET LabelJson = REPLACE(REPLACE(LabelJson, N'Muelle', N'Plataforma'), N'muelle', N'plataforma')
WHERE LabelJson LIKE N'%uelle%'
  AND ((Entity = 'EntityType' AND InternalCode IN ('WAREHOUSE_DOCK', 'DOCK_APPOINTMENT', 'CROSSDOCK_ALLOCATION', 'CROSSDOCK_PLAN'))
       OR (Entity = 'InventoryTxnType' AND InternalCode = 'CROSSDOCK')
       OR (Entity = 'ActivityEventType' AND InternalCode = 'CROSSDOCK_COMPLETED'));
GO
UPDATE dbo.StatusCode
SET LabelJson = REPLACE(LabelJson, N'"es":"Ocupado"', N'"es":"Ocupada"')
WHERE Entity = 'DockStatus' AND InternalCode = 'OCCUPIED' AND LabelJson LIKE N'%"es":"Ocupado"%';
GO

/* ----------------------------------------------------------------------------
   2026-10-12 — Duración de la sesión en MINUTOS (la pantalla la pide en horas con decimales: 24 = 1 día, 0.25 = 15 minutos).
   dbo.Tenant: SessionMinutes y DeviceSessionMinutes (NULL = sin configurar: vale SessionDays / DeviceSessionDays × 1440, lo de siempre) y su CHECK
   (1 minuto a 365 días). Los días no se tocan: al guardar minutos el sistema también deja los días equivalentes. Solo AGREGA. Idempotente.
   ---------------------------------------------------------------------------- */
IF COL_LENGTH('dbo.Tenant', 'SessionMinutes') IS NULL
    ALTER TABLE dbo.Tenant ADD SessionMinutes INT NULL;
GO
IF COL_LENGTH('dbo.Tenant', 'DeviceSessionMinutes') IS NULL
    ALTER TABLE dbo.Tenant ADD DeviceSessionMinutes INT NULL;
GO
IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_Tenant_SessionMinutes' AND parent_object_id = OBJECT_ID('dbo.Tenant'))
    ALTER TABLE dbo.Tenant ADD CONSTRAINT CK_Tenant_SessionMinutes CHECK ((SessionMinutes IS NULL OR SessionMinutes BETWEEN 1 AND 525600) AND (DeviceSessionMinutes IS NULL OR DeviceSessionMinutes BETWEEN 1 AND 525600));
GO

/* ----------------------------------------------------------------------------
   2026-10-13 — Importación de consignatarios, mejoras (Lote 45, F-B2; docs/lote45-decisiones.md).
   - dbo.Location.ContactName: persona de contacto del consignatario (opcional, 150). El teléfono sigue siendo un ContactPoint.
   - dbo.ImportTemplate.DefaultClientId: cliente por defecto de la importación con esa plantilla («todo el archivo es del
     cliente X»; la fila con su propio cliente manda). NULL = compartidos. No limita el uso (eso sigue siendo ClientId).
   - Las columnas «No usar» y las columnas unidas viajan en ColumnsJson (sin cambio de estructura). Sin permisos nuevos.
   Solo AGREGA. Idempotente.
   ---------------------------------------------------------------------------- */
IF COL_LENGTH('dbo.Location', 'ContactName') IS NULL
    ALTER TABLE dbo.Location ADD ContactName NVARCHAR(150) NULL;
GO
IF COL_LENGTH('dbo.ImportTemplate', 'DefaultClientId') IS NULL
    ALTER TABLE dbo.ImportTemplate ADD DefaultClientId INT NULL CONSTRAINT FK_ImportTemplate_DefaultClient REFERENCES dbo.Client(ClientId);
GO

/* ----------------------------------------------------------------------------
   2026-10-14 — Catálogo de códigos postales con tipo, distrito y geolocalización; variantes de mapeo en las plantillas de
   importación de consignatarios (Lote 46, F-B3; docs/lote46-decisiones.md).
   - dbo.PostalLocality: columnas que llena el script de DATOS aparte Diseño/logistica-db-zip-catalog.sql (se corre a mano,
     después de esta sección; fuentes USPS «Zip Locale Detail» y GeoNames, CC BY 4.0):
       ZipClass     tipo del ZIP: STANDARD (normal, de entrega), PO_BOX (apartados), UNIQUE (único de una entidad, de entrega)
                    o MILITARY (APO/FPO); NULL = sin clasificar (el script de datos no se ha corrido o el ZIP no está en la fuente).
       LocaleType   tipo de oficina USPS (una letra); DistrictName / DistrictNo: distrito postal.
       Latitude / Longitude (grados, 6 decimales) y GeoAccuracy (precisión GeoNames); NULL si la fuente no las trae.
     Índice IX_PostalLocality_PostalCode (el script de datos cruza por ZIP; la importación lee el catálogo en memoria).
     Una dirección de ENTREGA (consignatario) usa solo STANDARD y UNIQUE; una dirección POSTAL puede usar todos.
   - dbo.ImportTemplate.VariantsJson: variantes de mapeo de una plantilla CONSIGNEE (condición por fila y columnas propias);
     NULL = una sola variante (ColumnsJson), lo de siempre.
   Solo AGREGA. Idempotente. Sin permisos nuevos (nada que propagar).
   ---------------------------------------------------------------------------- */
IF COL_LENGTH('dbo.PostalLocality', 'ZipClass') IS NULL
    ALTER TABLE dbo.PostalLocality ADD ZipClass VARCHAR(10) NULL;
GO
IF COL_LENGTH('dbo.PostalLocality', 'LocaleType') IS NULL
    ALTER TABLE dbo.PostalLocality ADD LocaleType CHAR(1) NULL;
GO
IF COL_LENGTH('dbo.PostalLocality', 'DistrictName') IS NULL
    ALTER TABLE dbo.PostalLocality ADD DistrictName NVARCHAR(40) NULL;
GO
IF COL_LENGTH('dbo.PostalLocality', 'DistrictNo') IS NULL
    ALTER TABLE dbo.PostalLocality ADD DistrictNo VARCHAR(3) NULL;
GO
IF COL_LENGTH('dbo.PostalLocality', 'Latitude') IS NULL
    ALTER TABLE dbo.PostalLocality ADD Latitude DECIMAL(9,6) NULL;
GO
IF COL_LENGTH('dbo.PostalLocality', 'Longitude') IS NULL
    ALTER TABLE dbo.PostalLocality ADD Longitude DECIMAL(9,6) NULL;
GO
IF COL_LENGTH('dbo.PostalLocality', 'GeoAccuracy') IS NULL
    ALTER TABLE dbo.PostalLocality ADD GeoAccuracy TINYINT NULL;
GO
IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_PostalLocality_ZipClass' AND parent_object_id = OBJECT_ID('dbo.PostalLocality'))
    ALTER TABLE dbo.PostalLocality ADD CONSTRAINT CK_PostalLocality_ZipClass CHECK (ZipClass IS NULL OR ZipClass IN ('STANDARD','PO_BOX','UNIQUE','MILITARY'));
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_PostalLocality_PostalCode' AND object_id = OBJECT_ID('dbo.PostalLocality'))
    CREATE INDEX IX_PostalLocality_PostalCode ON dbo.PostalLocality (PostalCode);
GO
IF COL_LENGTH('dbo.ImportTemplate', 'VariantsJson') IS NULL
    ALTER TABLE dbo.ImportTemplate ADD VariantsJson NVARCHAR(MAX) NULL;
GO
/* ----------------------------------------------------------------------------
   2026-10-14 (b) — Fuera del catálogo los ZIP que ya no existen (pedido de Luis).
   El catálogo sembrado (logistica-db-seed.sql, congelado) traía 1.250 ZIP que NO figuran en el archivo oficial del correo de EE. UU. (Zip Locale Detail,
   41.486 ZIP) —entre ellos 00636 y 00930 de Puerto Rico— y 26 ZIP militares que el boletín postal 22708 (julio de 2026) da por cerrados. Contraste: zip-codes.com no
   tiene 00636, 00930, 01133, 10072 ni 44322. Como el seed vuelve a insertarlos cada vez que se aplica, se borran aquí (update.sql corre después del seed).
   Nada referencia dbo.PostalLocality por clave foránea (los almacenes copian la dirección como texto). Idempotente: si ya no están, no hace nada.
   ---------------------------------------------------------------------------- */
DELETE FROM dbo.PostalLocality WHERE PostalCode IN (
'00636',
'00930',
'01133',
'01195',
'01470',
'01471',
'01477',
'01517',
'01580',
'01582',
'01654',
'01806',
'01807',
'01808',
'02031',
'02207',
'02216',
'02228',
'02239',
'02266',
'02295',
'02340',
'02565',
'02573',
'02636',
'02783',
'02854',
'03107',
'03274',
'03805',
'04075',
'04123',
'04124',
'04467',
'04846',
'05144',
'05544',
'06087',
'06245',
'06386',
'06454',
'06497',
'06650',
'06749',
'06814',
'06816',
'06817',
'06832',
'06842',
'06859',
'06920',
'06921',
'06922',
'06925',
'06928',
'07182',
'07194',
'07309',
'07477',
'07709',
'07829',
'07983',
'08905',
'08922',
'08988',
'09000',
'09001',
'09003',
'09004',
'09006',
'09007',
'09011',
'09013',
'09014',
'09028',
'09031',
'09033',
'09036',
'09038',
'09042',
'09045',
'09051',
'09054',
'09055',
'09056',
'09058',
'09059',
'09063',
'09074',
'09075',
'09076',
'09080',
'09081',
'09086',
'09088',
'09089',
'09090',
'09092',
'09099',
'09100',
'09102',
'09107',
'09110',
'09131',
'09137',
'09138',
'09139',
'09143',
'09165',
'09166',
'09169',
'09172',
'09177',
'09182',
'09183',
'09185',
'09186',
'09201',
'09212',
'09225',
'09226',
'09229',
'09237',
'09244',
'09245',
'09252',
'09262',
'09264',
'09267',
'09300',
'09302',
'09304',
'09305',
'09306',
'09308',
'09310',
'09311',
'09312',
'09313',
'09314',
'09316',
'09318',
'09319',
'09320',
'09322',
'09323',
'09324',
'09327',
'09328',
'09330',
'09331',
'09332',
'09333',
'09334',
'09336',
'09337',
'09338',
'09339',
'09340',
'09342',
'09344',
'09346',
'09347',
'09348',
'09350',
'09351',
'09352',
'09353',
'09354',
'09355',
'09356',
'09358',
'09359',
'09360',
'09361',
'09362',
'09363',
'09364',
'09365',
'09367',
'09368',
'09369',
'09370',
'09371',
'09372',
'09373',
'09374',
'09375',
'09376',
'09377',
'09378',
'09379',
'09380',
'09381',
'09382',
'09383',
'09384',
'09386',
'09387',
'09388',
'09389',
'09390',
'09391',
'09393',
'09394',
'09396',
'09397',
'09399',
'09402',
'09409',
'09420',
'09496',
'09499',
'09515',
'09549',
'09557',
'09574',
'09589',
'09593',
'09601',
'09605',
'09607',
'09611',
'09612',
'09617',
'09619',
'09626',
'09631',
'09644',
'09702',
'09703',
'09713',
'09721',
'09740',
'09746',
'09747',
'09757',
'09758',
'09771',
'09789',
'09790',
'09798',
'09807',
'09811',
'09819',
'09825',
'09835',
'09841',
'09843',
'09852',
'09855',
'09858',
'09865',
'09868',
'09871',
'09872',
'09873',
'09874',
'09875',
'09876',
'09880',
'09888',
'09890',
'10015',
'10046',
'10047',
'10048',
'10072',
'10079',
'10082',
'10094',
'10095',
'10096',
'10098',
'10099',
'10149',
'10161',
'10184',
'10196',
'10197',
'10200',
'10257',
'10292',
'10499',
'10557',
'10558',
'10571',
'10572',
'10943',
'11025',
'11026',
'11027',
'11041',
'11043',
'11044',
'11051',
'11052',
'11053',
'11054',
'11055',
'11099',
'11240',
'11244',
'11248',
'11254',
'11255',
'11381',
'11390',
'11535',
'11536',
'11592',
'11594',
'11595',
'11597',
'11708',
'11736',
'11750',
'11774',
'11819',
'11854',
'11855',
'12252',
'12256',
'12593',
'13837',
'14645',
'14664',
'14673',
'14683',
'14925',
'15123',
'15263',
'15266',
'15273',
'15285',
'15288',
'15740',
'16021',
'16215',
'16532',
'16533',
'16534',
'16554',
'16918',
'17008',
'17012',
'17091',
'17270',
'17326',
'17354',
'17415',
'17583',
'17738',
'17767',
'17773',
'17839',
'17883',
'17942',
'18010',
'18025',
'18050',
'18175',
'18373',
'18448',
'18514',
'18522',
'18690',
'18924',
'18926',
'19080',
'19088',
'19089',
'19098',
'19099',
'19371',
'19388',
'19420',
'19483',
'19485',
'19487',
'19488',
'19489',
'19542',
'19640',
'19887',
'19889',
'20023',
'20046',
'20051',
'20088',
'20097',
'20098',
'20107',
'20193',
'20199',
'20307',
'20409',
'20532',
'20558',
'20635',
'20643',
'21098',
'21260',
'21261',
'21265',
'21268',
'21274',
'21280',
'21283',
'21288',
'21606',
'21681',
'21682',
'21683',
'21684',
'21685',
'21686',
'21687',
'21688',
'21748',
'22047',
'22092',
'22093',
'22120',
'22184',
'22218',
'22222',
'22223',
'22229',
'22234',
'22321',
'22336',
'22721',
'23101',
'23240',
'23512',
'23520',
'23521',
'23825',
'24042',
'24043',
'24044',
'24045',
'24048',
'24468',
'24512',
'24544',
'24842',
'24961',
'25429',
'25926',
'25965',
'26461',
'27151',
'27156',
'27220',
'27321',
'27322',
'27395',
'27480',
'27564',
'27621',
'27854',
'28250',
'28674',
'29318',
'29390',
'29391',
'29430',
'29573',
'29698',
'30073',
'30163',
'30219',
'30270',
'30330',
'30347',
'30376',
'30379',
'30386',
'30387',
'30389',
'30390',
'30399',
'30447',
'30544',
'30596',
'30612',
'30811',
'30911',
'30913',
'31084',
'31120',
'31144',
'31191',
'31195',
'31196',
'31197',
'31198',
'31199'
);
GO
DELETE FROM dbo.PostalLocality WHERE PostalCode IN (
'31209',
'31212',
'31297',
'31760',
'32026',
'32072',
'32215',
'32230',
'32237',
'32267',
'32290',
'32395',
'32454',
'32590',
'32592',
'32613',
'32782',
'32890',
'32893',
'32898',
'33072',
'33107',
'33110',
'33111',
'33121',
'33148',
'33151',
'33159',
'33336',
'33337',
'33349',
'33439',
'33447',
'33651',
'33661',
'33662',
'33663',
'33690',
'33737',
'33900',
'33911',
'34006',
'34043',
'34050',
'34076',
'34079',
'34098',
'34099',
'34278',
'35041',
'35144',
'35225',
'35230',
'35237',
'35240',
'35245',
'35263',
'35277',
'35278',
'35279',
'35280',
'35281',
'35286',
'35289',
'35299',
'35468',
'35485',
'36023',
'36045',
'36061',
'36133',
'36134',
'36210',
'36449',
'36457',
'36462',
'36501',
'36515',
'36621',
'36622',
'36625',
'36630',
'36641',
'36690',
'36721',
'36762',
'36802',
'36859',
'36872',
'37237',
'37245',
'37247',
'37248',
'37249',
'37990',
'38110',
'38142',
'38147',
'38165',
'38227',
'38609',
'38628',
'38630',
'38669',
'38675',
'38749',
'38926',
'38945',
'38955',
'38958',
'39072',
'39081',
'39107',
'39235',
'39250',
'39271',
'39754',
'40366',
'40386',
'40446',
'40495',
'40754',
'40931',
'40999',
'41065',
'41307',
'41313',
'41333',
'41338',
'41362',
'41433',
'41459',
'41747',
'42084',
'42283',
'42287',
'42375',
'42403',
'42731',
'43032',
'43098',
'43163',
'43196',
'43198',
'43265',
'43299',
'43306',
'43307',
'43550',
'43618',
'43789',
'44178',
'44185',
'44189',
'44322',
'44393',
'44399',
'44486',
'44488',
'44631',
'44845',
'44999',
'45025',
'45026',
'45043',
'45110',
'45138',
'45145',
'45228',
'45400',
'45408',
'45418',
'45427',
'45454',
'45463',
'46211',
'46223',
'46266',
'46274',
'46275',
'46291',
'46295',
'46296',
'46604',
'46620',
'47139',
'47261',
'47430',
'47439',
'47490',
'47614',
'47727',
'47739',
'47741',
'47744',
'47811',
'47812',
'47830',
'47856',
'47864',
'47934',
'47935',
'47936',
'47937',
'47938',
'47939',
'47984',
'48391',
'48559',
'48736',
'48769',
'48802',
'48863',
'48921',
'48950',
'49069',
'49121',
'49550',
'49790',
'50347',
'50397',
'50706',
'51344',
'51602',
'52204',
'52319',
'52350',
'52538',
'53199',
'53244',
'53267',
'53268',
'53407',
'53778',
'53779',
'53789',
'53927',
'54010',
'54182',
'54404',
'54432',
'54434',
'54439',
'54472',
'54640',
'54818',
'54834',
'54934',
'54990',
'55002',
'55161',
'55165',
'55166',
'55168',
'55169',
'55171',
'55172',
'55175',
'55177',
'55187',
'55188',
'55191',
'55348',
'55365',
'55380',
'55383',
'55392',
'55393',
'55394',
'55399',
'55460',
'55468',
'55472',
'55473',
'55478',
'55550',
'55551',
'55552',
'55553',
'55554',
'55555',
'55556',
'55557',
'55558',
'55559',
'55560',
'55561',
'55562',
'55563',
'55564',
'55565',
'55566',
'55567',
'55568',
'55570',
'55571',
'55573',
'55574',
'55575',
'55576',
'55578',
'55579',
'55580',
'55581',
'55582',
'55583',
'55584',
'55585',
'55586',
'55587',
'55588',
'55589',
'55590',
'55591',
'55594',
'55595',
'55596',
'55597',
'55598',
'55701',
'55747',
'55942',
'55988',
'56006',
'56177',
'56430',
'56456',
'56478',
'56682',
'56901',
'56902',
'56904',
'56915',
'56920',
'56933',
'56944',
'56945',
'56950',
'56965',
'56972',
'57056',
'57079',
'57188',
'57189',
'57192',
'57194',
'57195',
'57196',
'57253',
'58319',
'59773',
'60001',
'60049',
'60092',
'60125',
'60170',
'60209',
'60290',
'60570',
'60597',
'60663',
'60679',
'62224',
'62247',
'62435',
'62713',
'62721',
'62746',
'62805',
'62855',
'62857',
'62955',
'62971',
'63001',
'63182',
'63190',
'63196',
'63198',
'63464',
'63938',
'63963',
'64172',
'64183',
'64185',
'64192',
'64193',
'64194',
'64447',
'64789',
'64869',
'64944',
'65701',
'65776',
'66019',
'66077',
'66279',
'66628',
'66637',
'66642',
'66652',
'66653',
'66692',
'66759',
'68009',
'68120',
'68155',
'68181',
'69190',
'70140',
'70149',
'70500',
'70595',
'70883',
'71208',
'71768',
'71844',
'71951',
'72105',
'72189',
'72198',
'72439',
'73094',
'73185',
'73193',
'73197',
'73198',
'73199',
'73451',
'73454',
'74183',
'74184',
'74189',
'74194',
'74542',
'75037',
'75245',
'75258',
'75286',
'75310',
'75323',
'75334',
'75340',
'75343',
'75344',
'75353',
'75363',
'75364',
'75386',
'75387',
'75388',
'75396',
'76299',
'76505',
'76545',
'76546',
'76795',
'77097',
'77209',
'77246',
'77247',
'77250',
'77260',
'77276',
'77278',
'77285',
'77286',
'77294',
'77296',
'77298',
'77709',
'77869',
'78049',
'78262',
'78275',
'78286',
'78287',
'78461',
'78470',
'78471',
'78472',
'78473',
'78474',
'78475',
'78476',
'78477',
'78478',
'78769',
'78780',
'78781',
'78785',
'78786',
'78788',
'78789',
'78798',
'79187',
'79320',
'79405',
'79990',
'80028',
'80244'
);
GO
DELETE FROM dbo.PostalLocality WHERE PostalCode IN (
'80251',
'80252',
'80262',
'80271',
'80279',
'80280',
'80281',
'80291',
'80295',
'80321',
'80322',
'80323',
'80328',
'80329',
'80940',
'80943',
'80944',
'80945',
'81075',
'81127',
'81134',
'81153',
'81247',
'82008',
'83230',
'83601',
'83721',
'83727',
'83730',
'83731',
'83733',
'83757',
'84136',
'84141',
'84144',
'84184',
'84189',
'84244',
'84407',
'84717',
'85025',
'85039',
'85055',
'85065',
'85073',
'85075',
'85077',
'85096',
'85097',
'85098',
'85099',
'85217',
'85218',
'85219',
'85220',
'85221',
'85222',
'85223',
'85227',
'85228',
'85230',
'85231',
'85232',
'85235',
'85237',
'85238',
'85239',
'85240',
'85241',
'85242',
'85243',
'85245',
'85247',
'85272',
'85273',
'85278',
'85279',
'85289',
'85290',
'85291',
'85292',
'85293',
'85294',
'85313',
'85662',
'85671',
'85720',
'85722',
'85777',
'86330',
'86555',
'87165',
'88516',
'88901',
'88905',
'89026',
'89067',
'89159',
'89164',
'89185',
'89405',
'89452',
'89555',
'89802',
'89824',
'90090',
'90101',
'90102',
'90103',
'90233',
'90261',
'90313',
'90397',
'90398',
'90612',
'90659',
'90834',
'90835',
'90845',
'90888',
'90899',
'91131',
'91191',
'91329',
'91363',
'91388',
'91399',
'91495',
'91496',
'91497',
'91526',
'91611',
'91612',
'91795',
'91797',
'91798',
'91799',
'91841',
'91947',
'91990',
'92090',
'92133',
'92162',
'92164',
'92184',
'92190',
'92194',
'92292',
'92326',
'92412',
'92414',
'92424',
'92515',
'92709',
'92710',
'92712',
'92725',
'92825',
'92850',
'93093',
'93381',
'93382',
'93780',
'93784',
'94013',
'94101',
'94106',
'94135',
'94136',
'94138',
'94150',
'94152',
'94153',
'94154',
'94155',
'94156',
'94162',
'94171',
'94175',
'94199',
'94207',
'94208',
'94211',
'94234',
'94245',
'94246',
'94282',
'94286',
'94291',
'94625',
'95250',
'95314',
'95887',
'96200',
'96203',
'96207',
'96217',
'96219',
'96220',
'96221',
'96258',
'96259',
'96267',
'96275',
'96313',
'96323',
'96330',
'96343',
'96348',
'96372',
'96373',
'96378',
'96400',
'96426',
'96427',
'96444',
'96447',
'96501',
'96509',
'96510',
'96512',
'96513',
'96514',
'96518',
'96522',
'96536',
'96538',
'96541',
'96544',
'96546',
'96547',
'96606',
'96608',
'96609',
'96614',
'96617',
'96621',
'96622',
'96624',
'96634',
'96687',
'96827',
'96835',
'96919',
'97255',
'97258',
'97259',
'97271',
'97272',
'97299',
'97313',
'97372',
'97425',
'97427',
'97428',
'97472',
'97482',
'98054',
'98132',
'98151',
'98171',
'98184',
'98189',
'98205',
'98442',
'98450',
'98455',
'98460',
'98477',
'98492',
'98667',
'98929',
'99107',
'99165',
'99299',
'99779'
);
GO
/* ----------------------------------------------------------------------------
   2026-10-14 (c) — «Catálogo» pasa a «Listas» (pedido de Luis: «catálogo» se confunde con otras cosas): etiquetas de la base de datos.
   Módulo CATALOG (menú): Catálogo / Catalog -> Listas / Lists. Tipos de entidad: «Valor de catálogo» -> «Valor de lista», «Lista de catálogo / Catalog list»
   -> «Lista de valores / Value list». Tipo de campo personalizado «Referencia a catálogo» -> «Referencia a lista». Permiso admin.catalogs:
   «Gestionar catálogos / Manage catalogs» -> «Gestionar listas / Manage lists». Los códigos internos (CATALOG, admin.catalogs) NO cambian.
   Idempotente: solo toca filas que todavía dicen «catálogo».
   ---------------------------------------------------------------------------- */
UPDATE dbo.ModuleDefinition SET Name = N'Listas', NameEn = N'Lists'
WHERE ModuleKey = 'CATALOG' AND (Name <> N'Listas' OR NameEn <> N'Lists');
GO
UPDATE dbo.LookupCode
SET LabelJson = REPLACE(REPLACE(REPLACE(REPLACE(LabelJson, N'Valor de catálogo', N'Valor de lista'), N'Lista de catálogo', N'Lista de valores'), N'Catalog list', N'Value list'), N'Referencia a catálogo', N'Referencia a lista')
WHERE ((Entity = 'EntityType' AND InternalCode IN ('LOOKUP_CODE', 'CATALOG_DOMAIN')) OR (Entity = 'CustomFieldDataType' AND InternalCode = 'LOOKUP_REF'))
  AND (LabelJson LIKE N'%catálogo%' OR LabelJson LIKE N'%Catalog list%' OR LabelJson LIKE N'%Catalog reference%');
GO
UPDATE dbo.LookupCode
SET LabelJson = REPLACE(LabelJson, N'Catalog reference', N'List reference')
WHERE Entity = 'CustomFieldDataType' AND InternalCode = 'LOOKUP_REF' AND LabelJson LIKE N'%Catalog reference%';
GO
UPDATE dbo.Permission
SET LabelJson = REPLACE(REPLACE(LabelJson, N'Gestionar catálogos', N'Gestionar listas'), N'Manage catalogs', N'Manage lists')
WHERE Code = 'admin.catalogs' AND (LabelJson LIKE N'%catálogos%' OR LabelJson LIKE N'%Manage catalogs%');
GO
/* ----------------------------------------------------------------------------
   2026-10-14 (d) — «Imprimir los labels automáticamente» por cliente (Lote 48): dbo.Client.AutoPrintLabels BIT NOT NULL DEFAULT 0.
   Bandera del cliente (sender), como AutoPrintInvoice: al guardar una orden de ese cliente en la pantalla de órdenes, sus labels salen solos aunque
   el interruptor «Label al guardar» de la estación esté apagado. Apagada por defecto: ningún cliente cambia de comportamiento. Idempotente.
   Además el punto de recogido por defecto (Client.DefaultPickupLocationId) ya puede ser la dirección física o la postal del cliente, no solo un
   punto PICKUP/BOTH: no cambia el esquema (la FK apunta a dbo.Location).
   ---------------------------------------------------------------------------- */
IF COL_LENGTH('dbo.Client', 'AutoPrintLabels') IS NULL
    ALTER TABLE dbo.Client ADD AutoPrintLabels BIT NOT NULL CONSTRAINT DF_Client_AutoPrintLabels DEFAULT 0;
GO
/* ----------------------------------------------------------------------------
   2026-10-14 (e) — Módulos nuevos (Lote 49, P2.3): SALES_ORDERS (órdenes de venta), TAX (impuestos, IVU) y BILLING (facturación).
   Solo se DEFINEN en dbo.ModuleDefinition: ninguna compañía los tiene encendidos todavía (se encienden por compañía en
   Sistema → Módulos cuando cada uno se construya: P3 impuestos, P4 ventas). Dependencias: SALES_ORDERS -> WMS_LOTSERIAL (descuenta
   inventario); BILLING -> SALES_ORDERS; TAX no depende de nadie (lo usan las ventas y la facturación cuando están encendidas).
   Notificaciones (P2.1) NO es un módulo: va siempre disponible bajo SYSTEM (permiso notifications.manage). Idempotente: MERGE por clave;
   no toca IsCore ni lo que cada compañía tenga encendido.
   ---------------------------------------------------------------------------- */
MERGE dbo.ModuleDefinition AS t
USING (VALUES
 ('SALES_ORDERS', N'Órdenes de venta', N'Sales orders', N'Ventas de productos con pedido, picking, entrega y cobro', N'Dinero', 'WMS_LOTSERIAL', 100),
 ('TAX', N'Impuestos (IVU)', N'Taxes (IVU)', N'Tasas, categorías de producto, exenciones del cliente e informe de impuestos', N'Dinero', NULL, 110),
 ('BILLING', N'Facturación', N'Billing', N'Facturas y notas de crédito de ventas y servicios', N'Dinero', 'SALES_ORDERS', 120)
) AS s(ModuleKey, Name, NameEn, Description, Category, DependsOnModuleKey, SortOrder)
ON t.ModuleKey = s.ModuleKey
WHEN MATCHED THEN UPDATE SET Name = s.Name, NameEn = s.NameEn, Description = s.Description, Category = s.Category, DependsOnModuleKey = s.DependsOnModuleKey, SortOrder = s.SortOrder, IsActive = 1
WHEN NOT MATCHED THEN INSERT (ModuleKey, Name, NameEn, Description, Category, DependsOnModuleKey, SortOrder) VALUES (s.ModuleKey, s.Name, s.NameEn, s.Description, s.Category, s.DependsOnModuleKey, s.SortOrder);
GO
/* ----------------------------------------------------------------------------
   2026-10-14 (f) — Trabajos programados por compañía (Lote 50, P2.2). Motor propio simple (sin Hangfire/Quartz):
   - dbo.ScheduledJob: una fila por (compañía, trabajo): interruptor, horario (INTERVAL cada N segundos | DAILY a una hora local),
     próxima corrida, último resultado y el RECLAMO (LockedBy/LockedUntilUtc) con el que varias copias del API no duplican la corrida.
   - dbo.ScheduledJobRun: historial de corridas (el trabajo JOB_RUN_PURGE conserva las últimas 100 por trabajo).
   - EntityType SCHEDULED_JOB (bitácora).
   - Permiso jobs.manage (categoría ADMIN) -> TenantAdmin de la plantilla Y de los roles YA CLONADOS de cada compañía.
   Las filas por compañía las crea el propio sistema al arrancar (con el horario por omisión): este script no siembra datos.
   Solo AGREGA (nunca quita). Idempotente.
   ---------------------------------------------------------------------------- */
IF OBJECT_ID(N'dbo.ScheduledJob', N'U') IS NULL CREATE TABLE dbo.ScheduledJob (
    ScheduledJobId      INT IDENTITY(1,1) CONSTRAINT PK_ScheduledJob PRIMARY KEY,
    TenantId            INT NOT NULL CONSTRAINT FK_ScheduledJob_Tenant REFERENCES dbo.Tenant(TenantId),
    JobKey              VARCHAR(60) NOT NULL,
    IsEnabled           BIT NOT NULL CONSTRAINT DF_ScheduledJob_IsEnabled DEFAULT 0,
    ScheduleKind        VARCHAR(10) NOT NULL CONSTRAINT DF_ScheduledJob_ScheduleKind DEFAULT 'INTERVAL',
    IntervalSeconds     INT NULL,
    DailyAt             TIME(0) NULL,
    NextRunUtc          DATETIME2 NULL,
    ManualRequested     BIT NOT NULL CONSTRAINT DF_ScheduledJob_ManualRequested DEFAULT 0,
    LastStartedUtc      DATETIME2 NULL,
    LastFinishedUtc     DATETIME2 NULL,
    LastStatus          VARCHAR(10) NOT NULL CONSTRAINT DF_ScheduledJob_LastStatus DEFAULT 'NEVER',
    LastMessage         NVARCHAR(400) NULL,
    LastError           NVARCHAR(1000) NULL,
    ConsecutiveFailures INT NOT NULL CONSTRAINT DF_ScheduledJob_ConsecutiveFailures DEFAULT 0,
    LockedBy            NVARCHAR(80) NULL,
    LockedUntilUtc      DATETIME2 NULL,
    CreatedAtUtc        DATETIME2 NOT NULL CONSTRAINT DF_ScheduledJob_CreatedAtUtc DEFAULT SYSUTCDATETIME(),
    CreatedBy           INT NULL CONSTRAINT FK_ScheduledJob_CreatedBy REFERENCES dbo.AspNetUsers(Id),
    UpdatedAtUtc        DATETIME2 NULL,
    UpdatedBy           INT NULL CONSTRAINT FK_ScheduledJob_UpdatedBy REFERENCES dbo.AspNetUsers(Id),
    RowVersion          ROWVERSION,
    CONSTRAINT CK_ScheduledJob_Kind CHECK (ScheduleKind IN ('INTERVAL', 'DAILY')),
    CONSTRAINT CK_ScheduledJob_Status CHECK (LastStatus IN ('NEVER', 'OK', 'FAILED', 'RUNNING')),
    CONSTRAINT CK_ScheduledJob_Schedule CHECK ((ScheduleKind = 'INTERVAL' AND IntervalSeconds BETWEEN 60 AND 604800 AND DailyAt IS NULL) OR (ScheduleKind = 'DAILY' AND DailyAt IS NOT NULL AND IntervalSeconds IS NULL))
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_ScheduledJob_Key' AND object_id = OBJECT_ID('dbo.ScheduledJob'))
    CREATE UNIQUE INDEX UX_ScheduledJob_Key ON dbo.ScheduledJob(TenantId, JobKey);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_ScheduledJob_Due' AND object_id = OBJECT_ID('dbo.ScheduledJob'))
    CREATE INDEX IX_ScheduledJob_Due ON dbo.ScheduledJob(NextRunUtc) INCLUDE (TenantId, JobKey, IsEnabled, ManualRequested, LockedUntilUtc);
GO

IF OBJECT_ID(N'dbo.ScheduledJobRun', N'U') IS NULL CREATE TABLE dbo.ScheduledJobRun (
    ScheduledJobRunId BIGINT IDENTITY(1,1) CONSTRAINT PK_ScheduledJobRun PRIMARY KEY,
    TenantId          INT NOT NULL CONSTRAINT FK_ScheduledJobRun_Tenant REFERENCES dbo.Tenant(TenantId),
    JobKey            VARCHAR(60) NOT NULL,
    StartedUtc        DATETIME2 NOT NULL,
    FinishedUtc       DATETIME2 NULL,
    Status            VARCHAR(10) NOT NULL CONSTRAINT DF_ScheduledJobRun_Status DEFAULT 'RUNNING',
    TriggeredBy       VARCHAR(10) NOT NULL CONSTRAINT DF_ScheduledJobRun_TriggeredBy DEFAULT 'SCHEDULE',
    Message           NVARCHAR(400) NULL,
    Error             NVARCHAR(1000) NULL,
    InstanceId        NVARCHAR(80) NOT NULL,
    CONSTRAINT CK_ScheduledJobRun_Status CHECK (Status IN ('RUNNING', 'OK', 'FAILED')),
    CONSTRAINT CK_ScheduledJobRun_Trigger CHECK (TriggeredBy IN ('SCHEDULE', 'MANUAL'))
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_ScheduledJobRun_Job' AND object_id = OBJECT_ID('dbo.ScheduledJobRun'))
    CREATE INDEX IX_ScheduledJobRun_Job ON dbo.ScheduledJobRun(TenantId, JobKey, ScheduledJobRunId);
GO

-- EntityType de la bitácora
MERGE dbo.LookupCode AS t
USING (VALUES
    (N'SCHEDULED_JOB', N'{"es":"Trabajo programado","en":"Scheduled job"}', 120)
) AS s (Code, LabelJson, Srt)
ON t.Entity = N'EntityType' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (N'EntityType', s.Code, s.LabelJson, s.Srt, 1, 1);
GO

-- Permiso jobs.manage
IF NOT EXISTS (SELECT 1 FROM dbo.Permission WHERE Code = 'jobs.manage')
    INSERT INTO dbo.Permission (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES ('jobs.manage',
            (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'ADMIN'),
            N'{"es":"Gestionar los trabajos programados","en":"Manage scheduled jobs"}', 1);
GO

-- Plantilla de sistema (TenantId NULL) y roles ya clonados de cada compañía: TenantAdmin
INSERT INTO dbo.RolePermission (RoleId, PermissionId)
SELECT r.RoleId, p.PermissionId
FROM dbo.Role r
JOIN dbo.Permission p ON p.Code = 'jobs.manage'
WHERE r.Name IN ('TenantAdmin')
  AND NOT EXISTS (SELECT 1 FROM dbo.RolePermission rp WHERE rp.RoleId = r.RoleId AND rp.PermissionId = p.PermissionId);
GO
/* ----------------------------------------------------------------------------
   2026-10-14 (g) — Avisos / notificaciones (Lote 51). «Cuando pase el evento X, avisar a estos destinatarios por estos canales.»
   - dbo.NotificationRule (regla por compañía), NotificationRuleChannel (plantilla por canal: asunto y texto en JSON es/en),
     NotificationRuleRecipient (rol, usuario, correo o teléfono suelto).
   - dbo.NotificationOutbox: cola que se escribe en la MISMA transacción de la operación; la procesa un servicio de fondo con reclamo
     atómico y reintentos (1, 5 y 30 min). NotificationLog: cada envío (cola x regla x canal x destinatario; único = idempotente).
   - dbo.UserNotification: bandeja del usuario (canal APP, la campanita). dbo.UserNotificationPref: eventos silenciados por usuario.
   - El catálogo de EVENTOS vive en código (no hay tabla): cada módulo registra los suyos.
   - EntityType NOTIFICATION_RULE (bitácora). Permiso notifications.manage (categoría ADMIN) -> TenantAdmin de la plantilla Y de los
     roles YA CLONADOS de cada compañía. Los avisos no son un módulo: van bajo SYSTEM.
   Solo AGREGA (nunca quita). Idempotente. Autocontenida: no depende de otras secciones nuevas de este archivo.
   ---------------------------------------------------------------------------- */
IF OBJECT_ID(N'dbo.NotificationRule', N'U') IS NULL CREATE TABLE dbo.NotificationRule (
    NotificationRuleId INT IDENTITY(1,1) CONSTRAINT PK_NotificationRule PRIMARY KEY,
    PublicId           UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_NotificationRule_PublicId DEFAULT NEWID(),
    TenantId           INT NOT NULL CONSTRAINT FK_NotificationRule_Tenant REFERENCES dbo.Tenant(TenantId),
    EventCode          VARCHAR(60) NOT NULL,
    Name               NVARCHAR(100) NOT NULL,
    IsActive           BIT NOT NULL CONSTRAINT DF_NotificationRule_IsActive DEFAULT 0,
    CreatedAtUtc       DATETIME2 NOT NULL CONSTRAINT DF_NotificationRule_CreatedAtUtc DEFAULT SYSUTCDATETIME(),
    CreatedBy          INT NULL CONSTRAINT FK_NotificationRule_CreatedBy REFERENCES dbo.AspNetUsers(Id),
    UpdatedAtUtc       DATETIME2 NULL,
    UpdatedBy          INT NULL CONSTRAINT FK_NotificationRule_UpdatedBy REFERENCES dbo.AspNetUsers(Id),
    RowVersion         ROWVERSION,
    CONSTRAINT UQ_NotificationRule_PublicId UNIQUE (PublicId)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_NotificationRule_Name' AND object_id = OBJECT_ID('dbo.NotificationRule'))
    CREATE UNIQUE INDEX UX_NotificationRule_Name ON dbo.NotificationRule(TenantId, Name);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_NotificationRule_Event' AND object_id = OBJECT_ID('dbo.NotificationRule'))
    CREATE INDEX IX_NotificationRule_Event ON dbo.NotificationRule(TenantId, EventCode, IsActive);
GO

IF OBJECT_ID(N'dbo.NotificationRuleChannel', N'U') IS NULL CREATE TABLE dbo.NotificationRuleChannel (
    NotificationRuleChannelId INT IDENTITY(1,1) CONSTRAINT PK_NotificationRuleChannel PRIMARY KEY,
    TenantId           INT NOT NULL CONSTRAINT FK_NotificationRuleChannel_Tenant REFERENCES dbo.Tenant(TenantId),
    NotificationRuleId INT NOT NULL CONSTRAINT FK_NotificationRuleChannel_Rule REFERENCES dbo.NotificationRule(NotificationRuleId),
    Channel            VARCHAR(10) NOT NULL,
    IsEnabled          BIT NOT NULL CONSTRAINT DF_NotificationRuleChannel_IsEnabled DEFAULT 0,
    SubjectJson        NVARCHAR(1000) NULL,
    BodyJson           NVARCHAR(4000) NULL,
    CONSTRAINT CK_NotificationRuleChannel_Channel CHECK (Channel IN ('EMAIL', 'SMS', 'APP', 'PUSH'))
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_NotificationRuleChannel' AND object_id = OBJECT_ID('dbo.NotificationRuleChannel'))
    CREATE UNIQUE INDEX UX_NotificationRuleChannel ON dbo.NotificationRuleChannel(NotificationRuleId, Channel);
GO

IF OBJECT_ID(N'dbo.NotificationRuleRecipient', N'U') IS NULL CREATE TABLE dbo.NotificationRuleRecipient (
    NotificationRuleRecipientId INT IDENTITY(1,1) CONSTRAINT PK_NotificationRuleRecipient PRIMARY KEY,
    TenantId           INT NOT NULL CONSTRAINT FK_NotificationRuleRecipient_Tenant REFERENCES dbo.Tenant(TenantId),
    NotificationRuleId INT NOT NULL CONSTRAINT FK_NotificationRuleRecipient_Rule REFERENCES dbo.NotificationRule(NotificationRuleId),
    Kind               VARCHAR(10) NOT NULL,
    RoleId             INT NULL CONSTRAINT FK_NotificationRuleRecipient_Role REFERENCES dbo.Role(RoleId),
    UserId             INT NULL CONSTRAINT FK_NotificationRuleRecipient_User REFERENCES dbo.AspNetUsers(Id),
    Value              NVARCHAR(200) NULL,
    CONSTRAINT CK_NotificationRuleRecipient_Kind CHECK (
        (Kind = 'ROLE' AND RoleId IS NOT NULL AND UserId IS NULL AND Value IS NULL) OR
        (Kind = 'USER' AND UserId IS NOT NULL AND RoleId IS NULL AND Value IS NULL) OR
        (Kind IN ('EMAIL', 'PHONE') AND Value IS NOT NULL AND RoleId IS NULL AND UserId IS NULL))
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_NotificationRuleRecipient_Rule' AND object_id = OBJECT_ID('dbo.NotificationRuleRecipient'))
    CREATE INDEX IX_NotificationRuleRecipient_Rule ON dbo.NotificationRuleRecipient(NotificationRuleId);
GO

IF OBJECT_ID(N'dbo.NotificationOutbox', N'U') IS NULL CREATE TABLE dbo.NotificationOutbox (
    NotificationOutboxId BIGINT IDENTITY(1,1) CONSTRAINT PK_NotificationOutbox PRIMARY KEY,
    TenantId        INT NOT NULL CONSTRAINT FK_NotificationOutbox_Tenant REFERENCES dbo.Tenant(TenantId),
    EventCode       VARCHAR(60) NOT NULL,
    PayloadJson     NVARCHAR(4000) NULL,
    DedupKey        VARCHAR(100) NULL,
    Status          VARCHAR(10) NOT NULL CONSTRAINT DF_NotificationOutbox_Status DEFAULT 'PENDING',
    Attempts        INT NOT NULL CONSTRAINT DF_NotificationOutbox_Attempts DEFAULT 0,
    NextAttemptUtc  DATETIME2 NOT NULL CONSTRAINT DF_NotificationOutbox_NextAttemptUtc DEFAULT SYSUTCDATETIME(),
    LockedBy        NVARCHAR(80) NULL,
    LockedUntilUtc  DATETIME2 NULL,
    LastError       NVARCHAR(1000) NULL,
    CreatedAtUtc    DATETIME2 NOT NULL CONSTRAINT DF_NotificationOutbox_CreatedAtUtc DEFAULT SYSUTCDATETIME(),
    CreatedBy       INT NULL CONSTRAINT FK_NotificationOutbox_CreatedBy REFERENCES dbo.AspNetUsers(Id),
    ProcessedUtc    DATETIME2 NULL,
    CONSTRAINT CK_NotificationOutbox_Status CHECK (Status IN ('PENDING', 'DONE', 'FAILED'))
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_NotificationOutbox_Due' AND object_id = OBJECT_ID('dbo.NotificationOutbox'))
    CREATE INDEX IX_NotificationOutbox_Due ON dbo.NotificationOutbox(Status, NextAttemptUtc) INCLUDE (TenantId, LockedUntilUtc);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_NotificationOutbox_Dedup' AND object_id = OBJECT_ID('dbo.NotificationOutbox'))
    CREATE UNIQUE INDEX UX_NotificationOutbox_Dedup ON dbo.NotificationOutbox(TenantId, EventCode, DedupKey) WHERE DedupKey IS NOT NULL;
GO

IF OBJECT_ID(N'dbo.NotificationLog', N'U') IS NULL CREATE TABLE dbo.NotificationLog (
    NotificationLogId BIGINT IDENTITY(1,1) CONSTRAINT PK_NotificationLog PRIMARY KEY,
    TenantId             INT NOT NULL CONSTRAINT FK_NotificationLog_Tenant REFERENCES dbo.Tenant(TenantId),
    NotificationOutboxId BIGINT NOT NULL CONSTRAINT FK_NotificationLog_Outbox REFERENCES dbo.NotificationOutbox(NotificationOutboxId),
    NotificationRuleId   INT NOT NULL CONSTRAINT FK_NotificationLog_Rule REFERENCES dbo.NotificationRule(NotificationRuleId),
    EventCode            VARCHAR(60) NOT NULL,
    Channel              VARCHAR(10) NOT NULL,
    Recipient            NVARCHAR(200) NOT NULL,
    Status               VARCHAR(10) NOT NULL CONSTRAINT DF_NotificationLog_Status DEFAULT 'PENDING',
    Error                NVARCHAR(1000) NULL,
    Attempts             INT NOT NULL CONSTRAINT DF_NotificationLog_Attempts DEFAULT 0,
    CreatedAtUtc         DATETIME2 NOT NULL CONSTRAINT DF_NotificationLog_CreatedAtUtc DEFAULT SYSUTCDATETIME(),
    SentAtUtc            DATETIME2 NULL,
    CONSTRAINT CK_NotificationLog_Channel CHECK (Channel IN ('EMAIL', 'SMS', 'APP', 'PUSH')),
    CONSTRAINT CK_NotificationLog_Status CHECK (Status IN ('PENDING', 'SENT', 'FAILED', 'SKIPPED'))
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_NotificationLog_Delivery' AND object_id = OBJECT_ID('dbo.NotificationLog'))
    CREATE UNIQUE INDEX UX_NotificationLog_Delivery ON dbo.NotificationLog(NotificationOutboxId, NotificationRuleId, Channel, Recipient);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_NotificationLog_Tenant' AND object_id = OBJECT_ID('dbo.NotificationLog'))
    CREATE INDEX IX_NotificationLog_Tenant ON dbo.NotificationLog(TenantId, CreatedAtUtc);
GO

IF OBJECT_ID(N'dbo.UserNotification', N'U') IS NULL CREATE TABLE dbo.UserNotification (
    UserNotificationId   BIGINT IDENTITY(1,1) CONSTRAINT PK_UserNotification PRIMARY KEY,
    TenantId             INT NOT NULL CONSTRAINT FK_UserNotification_Tenant REFERENCES dbo.Tenant(TenantId),
    UserId               INT NOT NULL CONSTRAINT FK_UserNotification_User REFERENCES dbo.AspNetUsers(Id),
    EventCode            VARCHAR(60) NOT NULL,
    Title                NVARCHAR(200) NOT NULL,
    Body                 NVARCHAR(1000) NULL,
    LinkUrl              NVARCHAR(300) NULL,
    IsRead               BIT NOT NULL CONSTRAINT DF_UserNotification_IsRead DEFAULT 0,
    CreatedAtUtc         DATETIME2 NOT NULL CONSTRAINT DF_UserNotification_CreatedAtUtc DEFAULT SYSUTCDATETIME(),
    ReadAtUtc            DATETIME2 NULL,
    NotificationOutboxId BIGINT NULL CONSTRAINT FK_UserNotification_Outbox REFERENCES dbo.NotificationOutbox(NotificationOutboxId),
    NotificationRuleId   INT NULL CONSTRAINT FK_UserNotification_Rule REFERENCES dbo.NotificationRule(NotificationRuleId)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_UserNotification_Inbox' AND object_id = OBJECT_ID('dbo.UserNotification'))
    CREATE INDEX IX_UserNotification_Inbox ON dbo.UserNotification(TenantId, UserId, IsRead, UserNotificationId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_UserNotification_Delivery' AND object_id = OBJECT_ID('dbo.UserNotification'))
    CREATE UNIQUE INDEX UX_UserNotification_Delivery ON dbo.UserNotification(NotificationOutboxId, NotificationRuleId, UserId) WHERE NotificationOutboxId IS NOT NULL AND NotificationRuleId IS NOT NULL;
GO

IF OBJECT_ID(N'dbo.UserNotificationPref', N'U') IS NULL CREATE TABLE dbo.UserNotificationPref (
    UserNotificationPrefId INT IDENTITY(1,1) CONSTRAINT PK_UserNotificationPref PRIMARY KEY,
    TenantId   INT NOT NULL CONSTRAINT FK_UserNotificationPref_Tenant REFERENCES dbo.Tenant(TenantId),
    UserId     INT NOT NULL CONSTRAINT FK_UserNotificationPref_User REFERENCES dbo.AspNetUsers(Id),
    EventCode  VARCHAR(60) NOT NULL,
    IsMuted    BIT NOT NULL CONSTRAINT DF_UserNotificationPref_IsMuted DEFAULT 0
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_UserNotificationPref' AND object_id = OBJECT_ID('dbo.UserNotificationPref'))
    CREATE UNIQUE INDEX UX_UserNotificationPref ON dbo.UserNotificationPref(TenantId, UserId, EventCode);
GO

-- EntityType de la bitácora
MERGE dbo.LookupCode AS t
USING (VALUES
    (N'NOTIFICATION_RULE', N'{"es":"Regla de aviso","en":"Notification rule"}', 121)
) AS s (Code, LabelJson, Srt)
ON t.Entity = N'EntityType' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (N'EntityType', s.Code, s.LabelJson, s.Srt, 1, 1);
GO

-- Permiso notifications.manage
IF NOT EXISTS (SELECT 1 FROM dbo.Permission WHERE Code = 'notifications.manage')
    INSERT INTO dbo.Permission (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES ('notifications.manage',
            (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'ADMIN'),
            N'{"es":"Gestionar las reglas de aviso","en":"Manage notification rules"}', 1);
GO

-- Plantilla de sistema (TenantId NULL) y roles ya clonados de cada compañía: TenantAdmin
INSERT INTO dbo.RolePermission (RoleId, PermissionId)
SELECT r.RoleId, p.PermissionId
FROM dbo.Role r
JOIN dbo.Permission p ON p.Code = 'notifications.manage'
WHERE r.Name IN ('TenantAdmin')
  AND NOT EXISTS (SELECT 1 FROM dbo.RolePermission rp WHERE rp.RoleId = r.RoleId AND rp.PermissionId = p.PermissionId);
GO
/* ----------------------------------------------------------------------------
   2026-10-15 (h) — Mensajería interna con hilos (Lote 53). Un mensaje se puede contestar y el hilo se conserva; entre dos personas
   (DIRECT, único por pareja) o de grupo (GROUP: varias personas o un rol «en foto»). No es un chat en vivo, pero la entrega es inmediata
   por la conexión en vivo de la web (SignalR) y, sin sesión, el mensaje queda pendiente hasta que la persona entra.
   - dbo.MessageThread (hilo y resumen del último mensaje), dbo.MessageThreadMember (participantes, hasta dónde leyó cada uno, silenciado,
     si salió), dbo.Message (los mensajes: nunca se editan ni se borran) y dbo.UserPresence («visto por última vez» de la web abierta).
   - Permiso messages.use (categoría ADMIN) -> TODOS los roles ya existentes (plantillas y roles clonados o propios de cada compañía):
     la idea es que todos se puedan escribir; un administrador puede quitárselo a un rol.
   Solo AGREGA (nunca quita). Idempotente. Autocontenida: no depende de otras secciones nuevas de este archivo.
   ---------------------------------------------------------------------------- */
IF OBJECT_ID(N'dbo.MessageThread', N'U') IS NULL CREATE TABLE dbo.MessageThread (
    MessageThreadId     BIGINT IDENTITY(1,1) CONSTRAINT PK_MessageThread PRIMARY KEY,
    PublicId            UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_MessageThread_PublicId DEFAULT NEWID(),
    TenantId            INT NOT NULL CONSTRAINT FK_MessageThread_Tenant REFERENCES dbo.Tenant(TenantId),
    Kind                VARCHAR(10) NOT NULL,
    Title               NVARCHAR(100) NULL,
    DirectKey           VARCHAR(40) NULL,
    CreatedBy           INT NOT NULL CONSTRAINT FK_MessageThread_CreatedBy REFERENCES dbo.AspNetUsers(Id),
    CreatedAtUtc        DATETIME2 NOT NULL CONSTRAINT DF_MessageThread_CreatedAtUtc DEFAULT SYSUTCDATETIME(),
    LastMessageId       BIGINT NOT NULL CONSTRAINT DF_MessageThread_LastMessageId DEFAULT 0,
    LastMessageAtUtc    DATETIME2 NOT NULL CONSTRAINT DF_MessageThread_LastMessageAtUtc DEFAULT SYSUTCDATETIME(),
    LastMessagePreview  NVARCHAR(200) NULL,
    LastSenderId        INT NULL CONSTRAINT FK_MessageThread_LastSender REFERENCES dbo.AspNetUsers(Id),
    CONSTRAINT UQ_MessageThread_PublicId UNIQUE (PublicId),
    CONSTRAINT CK_MessageThread_Kind CHECK ((Kind = 'DIRECT' AND DirectKey IS NOT NULL AND Title IS NULL) OR (Kind = 'GROUP' AND DirectKey IS NULL))
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_MessageThread_Direct' AND object_id = OBJECT_ID('dbo.MessageThread'))
    CREATE UNIQUE INDEX UX_MessageThread_Direct ON dbo.MessageThread(TenantId, DirectKey) WHERE DirectKey IS NOT NULL;
GO

IF OBJECT_ID(N'dbo.MessageThreadMember', N'U') IS NULL CREATE TABLE dbo.MessageThreadMember (
    MessageThreadMemberId BIGINT IDENTITY(1,1) CONSTRAINT PK_MessageThreadMember PRIMARY KEY,
    TenantId             INT NOT NULL CONSTRAINT FK_MessageThreadMember_Tenant REFERENCES dbo.Tenant(TenantId),
    MessageThreadId      BIGINT NOT NULL CONSTRAINT FK_MessageThreadMember_Thread REFERENCES dbo.MessageThread(MessageThreadId),
    UserId               INT NOT NULL CONSTRAINT FK_MessageThreadMember_User REFERENCES dbo.AspNetUsers(Id),
    JoinedAtUtc          DATETIME2 NOT NULL CONSTRAINT DF_MessageThreadMember_JoinedAtUtc DEFAULT SYSUTCDATETIME(),
    JoinedAfterMessageId BIGINT NOT NULL CONSTRAINT DF_MessageThreadMember_JoinedAfter DEFAULT 0,
    LastReadMessageId    BIGINT NOT NULL CONSTRAINT DF_MessageThreadMember_LastRead DEFAULT 0,
    IsMuted              BIT NOT NULL CONSTRAINT DF_MessageThreadMember_IsMuted DEFAULT 0,
    LeftAtUtc            DATETIME2 NULL
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_MessageThreadMember' AND object_id = OBJECT_ID('dbo.MessageThreadMember'))
    CREATE UNIQUE INDEX UX_MessageThreadMember ON dbo.MessageThreadMember(MessageThreadId, UserId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_MessageThreadMember_User' AND object_id = OBJECT_ID('dbo.MessageThreadMember'))
    CREATE INDEX IX_MessageThreadMember_User ON dbo.MessageThreadMember(TenantId, UserId, LeftAtUtc) INCLUDE (MessageThreadId, LastReadMessageId, JoinedAfterMessageId, IsMuted);
GO

IF OBJECT_ID(N'dbo.Message', N'U') IS NULL CREATE TABLE dbo.Message (
    MessageId       BIGINT IDENTITY(1,1) CONSTRAINT PK_Message PRIMARY KEY,
    TenantId        INT NOT NULL CONSTRAINT FK_Message_Tenant REFERENCES dbo.Tenant(TenantId),
    MessageThreadId BIGINT NOT NULL CONSTRAINT FK_Message_Thread REFERENCES dbo.MessageThread(MessageThreadId),
    SenderId        INT NOT NULL CONSTRAINT FK_Message_Sender REFERENCES dbo.AspNetUsers(Id),
    Body            NVARCHAR(2000) NOT NULL,
    CreatedAtUtc    DATETIME2 NOT NULL CONSTRAINT DF_Message_CreatedAtUtc DEFAULT SYSUTCDATETIME()
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Message_Thread' AND object_id = OBJECT_ID('dbo.Message'))
    CREATE INDEX IX_Message_Thread ON dbo.Message(MessageThreadId, MessageId) INCLUDE (SenderId);
GO

IF OBJECT_ID(N'dbo.UserPresence', N'U') IS NULL CREATE TABLE dbo.UserPresence (
    UserId      INT NOT NULL CONSTRAINT PK_UserPresence PRIMARY KEY CONSTRAINT FK_UserPresence_User REFERENCES dbo.AspNetUsers(Id),
    LastSeenUtc DATETIME2 NOT NULL
);
GO

-- Permiso messages.use
IF NOT EXISTS (SELECT 1 FROM dbo.Permission WHERE Code = 'messages.use')
    INSERT INTO dbo.Permission (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES ('messages.use',
            (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'ADMIN'),
            N'{"es":"Usar la mensajería interna","en":"Use internal messaging"}', 1);
GO

-- A TODOS los roles ya existentes: plantillas de sistema (TenantId NULL) y los de cada compañía (clonados o propios)
INSERT INTO dbo.RolePermission (RoleId, PermissionId)
SELECT r.RoleId, p.PermissionId
FROM dbo.Role r
JOIN dbo.Permission p ON p.Code = 'messages.use'
WHERE NOT EXISTS (SELECT 1 FROM dbo.RolePermission rp WHERE rp.RoleId = r.RoleId AND rp.PermissionId = p.PermissionId);
GO
/* ----------------------------------------------------------------------------
   2026-10-15 (i) — Avisos manuales (Lote 54). Quien tenga el permiso notifications.send envía un aviso a personas, a roles o a todos; no se
   responde. Cada persona lo recibe en su campanita (dbo.UserNotification, ahora con AnnouncementId para mostrar «De Ana») y dbo.Announcement
   es el historial de lo enviado (a quién, cuántas personas).
   - dbo.Announcement (por compañía; nunca se edita ni se borra) y dbo.UserNotification.AnnouncementId (NULL = los avisos de las reglas).
   - Permiso notifications.send (categoría ADMIN) -> TenantAdmin de la plantilla Y de los roles YA CLONADOS de cada compañía (el administrador se
     lo asigna a quien quiera; no se da a otros roles por omisión).
   Solo AGREGA (nunca quita). Idempotente. Depende de la sección (g) (dbo.UserNotification).
   ---------------------------------------------------------------------------- */
IF OBJECT_ID(N'dbo.Announcement', N'U') IS NULL CREATE TABLE dbo.Announcement (
    AnnouncementId  BIGINT IDENTITY(1,1) CONSTRAINT PK_Announcement PRIMARY KEY,
    PublicId        UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_Announcement_PublicId DEFAULT NEWID(),
    TenantId        INT NOT NULL CONSTRAINT FK_Announcement_Tenant REFERENCES dbo.Tenant(TenantId),
    Title           NVARCHAR(150) NOT NULL,
    Body            NVARCHAR(1000) NULL,
    SentBy          INT NOT NULL CONSTRAINT FK_Announcement_SentBy REFERENCES dbo.AspNetUsers(Id),
    SentAtUtc       DATETIME2 NOT NULL CONSTRAINT DF_Announcement_SentAtUtc DEFAULT SYSUTCDATETIME(),
    ToAll           BIT NOT NULL CONSTRAINT DF_Announcement_ToAll DEFAULT 0,
    AudienceText    NVARCHAR(300) NOT NULL,
    RecipientCount  INT NOT NULL CONSTRAINT DF_Announcement_RecipientCount DEFAULT 0,
    CONSTRAINT UQ_Announcement_PublicId UNIQUE (PublicId)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Announcement_Tenant' AND object_id = OBJECT_ID('dbo.Announcement'))
    CREATE INDEX IX_Announcement_Tenant ON dbo.Announcement(TenantId, AnnouncementId);
GO
IF COL_LENGTH('dbo.UserNotification', 'AnnouncementId') IS NULL
    ALTER TABLE dbo.UserNotification ADD AnnouncementId BIGINT NULL CONSTRAINT FK_UserNotification_Announcement REFERENCES dbo.Announcement(AnnouncementId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_UserNotification_Announcement' AND object_id = OBJECT_ID('dbo.UserNotification'))
    CREATE INDEX IX_UserNotification_Announcement ON dbo.UserNotification(AnnouncementId) WHERE AnnouncementId IS NOT NULL;
GO

-- Permiso notifications.send
IF NOT EXISTS (SELECT 1 FROM dbo.Permission WHERE Code = 'notifications.send')
    INSERT INTO dbo.Permission (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES ('notifications.send',
            (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'ADMIN'),
            N'{"es":"Enviar avisos a otras personas","en":"Send notices to other people"}', 1);
GO

-- Plantilla de sistema (TenantId NULL) y roles ya clonados de cada compañía: TenantAdmin
INSERT INTO dbo.RolePermission (RoleId, PermissionId)
SELECT r.RoleId, p.PermissionId
FROM dbo.Role r
JOIN dbo.Permission p ON p.Code = 'notifications.send'
WHERE r.Name IN ('TenantAdmin')
  AND NOT EXISTS (SELECT 1 FROM dbo.RolePermission rp WHERE rp.RoleId = r.RoleId AND rp.PermissionId = p.PermissionId);
GO

/* ----------------------------------------------------------------------------
   2026-10-15 (j) — Impuestos / IVU (Lote 55, P3). Todo es configuración: ninguna tasa ni regla va fija en código.
   - dbo.TaxRate + dbo.TaxRateComponent: tasas por compañía con vigencia (EffectiveFrom/To) y componentes (estatal, municipal…). Una tasa NO se
     edita: se cierra su vigencia y se crea otra con el mismo Code.
   - dbo.TenantTaxSetting (una fila por compañía): precios con impuesto incluido, redondeo por línea o por documento y tasa por omisión.
   - dbo.TaxChargeRule: qué tipos de cargo (flete, manejo…) pagan impuesto. dbo.ClientTaxExemption: exenciones (certificado) de clientes.
   - dbo.Product.TaxCategoryLookupId (catálogo TaxCategory: TAXABLE / EXEMPT / ZERO_RATE; NULL = gravable).
   - dbo.InvoiceLine: columnas de copia del impuesto (TaxRateId, TaxRatePct, TaxAmount, IsTaxExempt) para cuando se construya la facturación.
   - Permiso tax.manage (categoría BILLING) -> TenantAdmin de la plantilla Y de los roles YA CLONADOS de cada compañía. EntityType TAX_RATE,
     TAX_EXEMPTION y TAX_SETTING (bitácora).
   No siembra tasas ni cifras legales (las define el contador de la compañía). Solo AGREGA (nunca quita). Idempotente.
   ---------------------------------------------------------------------------- */
IF OBJECT_ID(N'dbo.TaxRate', N'U') IS NULL CREATE TABLE dbo.TaxRate (
    TaxRateId     INT IDENTITY(1,1) CONSTRAINT PK_TaxRate PRIMARY KEY,
    PublicId      UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_TaxRate_PublicId DEFAULT NEWID(),
    TenantId      INT NOT NULL CONSTRAINT FK_TaxRate_Tenant REFERENCES dbo.Tenant(TenantId),
    Code          VARCHAR(30) NOT NULL,
    Name          NVARCHAR(100) NOT NULL,
    [Percent]     DECIMAL(9,4) NOT NULL,
    EffectiveFrom DATE NOT NULL,
    EffectiveTo   DATE NULL,
    CreatedAtUtc  DATETIME2 NOT NULL CONSTRAINT DF_TaxRate_CreatedAtUtc DEFAULT SYSUTCDATETIME(),
    CreatedBy     INT NULL,
    UpdatedAtUtc  DATETIME2 NULL,
    UpdatedBy     INT NULL,
    CONSTRAINT UQ_TaxRate_PublicId UNIQUE (PublicId),
    CONSTRAINT CK_TaxRate_Percent CHECK ([Percent] >= 0 AND [Percent] <= 100),
    CONSTRAINT CK_TaxRate_Dates CHECK (EffectiveTo IS NULL OR EffectiveTo >= EffectiveFrom)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_TaxRate_Code_From' AND object_id = OBJECT_ID('dbo.TaxRate'))
    CREATE UNIQUE INDEX UX_TaxRate_Code_From ON dbo.TaxRate(TenantId, Code, EffectiveFrom);
GO

IF OBJECT_ID(N'dbo.TaxRateComponent', N'U') IS NULL CREATE TABLE dbo.TaxRateComponent (
    TaxRateComponentId INT IDENTITY(1,1) CONSTRAINT PK_TaxRateComponent PRIMARY KEY,
    TenantId   INT NOT NULL CONSTRAINT FK_TaxRateComponent_Tenant REFERENCES dbo.Tenant(TenantId),
    TaxRateId  INT NOT NULL CONSTRAINT FK_TaxRateComponent_Rate REFERENCES dbo.TaxRate(TaxRateId),
    Code       VARCHAR(30) NOT NULL,
    Name       NVARCHAR(100) NOT NULL,
    [Percent]  DECIMAL(9,4) NOT NULL,
    SortOrder  INT NOT NULL CONSTRAINT DF_TaxRateComponent_SortOrder DEFAULT 0,
    CONSTRAINT CK_TaxRateComponent_Percent CHECK ([Percent] >= 0 AND [Percent] <= 100)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_TaxRateComponent_Code' AND object_id = OBJECT_ID('dbo.TaxRateComponent'))
    CREATE UNIQUE INDEX UX_TaxRateComponent_Code ON dbo.TaxRateComponent(TaxRateId, Code);
GO

IF OBJECT_ID(N'dbo.TenantTaxSetting', N'U') IS NULL CREATE TABLE dbo.TenantTaxSetting (
    TenantTaxSettingId INT IDENTITY(1,1) CONSTRAINT PK_TenantTaxSetting PRIMARY KEY,
    TenantId        INT NOT NULL CONSTRAINT FK_TenantTaxSetting_Tenant REFERENCES dbo.Tenant(TenantId),
    PricesIncludeTax BIT NOT NULL CONSTRAINT DF_TenantTaxSetting_Incl DEFAULT 0,
    RoundingMode    VARCHAR(10) NOT NULL CONSTRAINT DF_TenantTaxSetting_Round DEFAULT 'LINE',
    DefaultRateCode VARCHAR(30) NULL,
    CreatedAtUtc    DATETIME2 NOT NULL CONSTRAINT DF_TenantTaxSetting_CreatedAtUtc DEFAULT SYSUTCDATETIME(),
    CreatedBy       INT NULL,
    UpdatedAtUtc    DATETIME2 NULL,
    UpdatedBy       INT NULL,
    CONSTRAINT CK_TenantTaxSetting_Round CHECK (RoundingMode IN ('LINE','DOCUMENT'))
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_TenantTaxSetting_Tenant' AND object_id = OBJECT_ID('dbo.TenantTaxSetting'))
    CREATE UNIQUE INDEX UX_TenantTaxSetting_Tenant ON dbo.TenantTaxSetting(TenantId);
GO

IF OBJECT_ID(N'dbo.TaxChargeRule', N'U') IS NULL CREATE TABLE dbo.TaxChargeRule (
    TaxChargeRuleId    INT IDENTITY(1,1) CONSTRAINT PK_TaxChargeRule PRIMARY KEY,
    TenantId           INT NOT NULL CONSTRAINT FK_TaxChargeRule_Tenant REFERENCES dbo.Tenant(TenantId),
    ChargeTypeLookupId INT NOT NULL CONSTRAINT FK_TaxChargeRule_ChargeType REFERENCES dbo.LookupCode(LookupCodeId),
    IsTaxable          BIT NOT NULL CONSTRAINT DF_TaxChargeRule_IsTaxable DEFAULT 0
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_TaxChargeRule' AND object_id = OBJECT_ID('dbo.TaxChargeRule'))
    CREATE UNIQUE INDEX UX_TaxChargeRule ON dbo.TaxChargeRule(TenantId, ChargeTypeLookupId);
GO

IF OBJECT_ID(N'dbo.ClientTaxExemption', N'U') IS NULL CREATE TABLE dbo.ClientTaxExemption (
    ClientTaxExemptionId INT IDENTITY(1,1) CONSTRAINT PK_ClientTaxExemption PRIMARY KEY,
    PublicId          UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_ClientTaxExemption_PublicId DEFAULT NEWID(),
    TenantId          INT NOT NULL CONSTRAINT FK_ClientTaxExemption_Tenant REFERENCES dbo.Tenant(TenantId),
    ClientId          INT NOT NULL CONSTRAINT FK_ClientTaxExemption_Client REFERENCES dbo.Client(ClientId),
    ExemptionType     NVARCHAR(60) NOT NULL,
    CertificateNumber NVARCHAR(60) NOT NULL,
    ValidFrom         DATE NOT NULL,
    ValidTo           DATE NULL,
    Notes             NVARCHAR(300) NULL,
    IsActive          BIT NOT NULL CONSTRAINT DF_ClientTaxExemption_IsActive DEFAULT 1,
    CreatedAtUtc      DATETIME2 NOT NULL CONSTRAINT DF_ClientTaxExemption_CreatedAtUtc DEFAULT SYSUTCDATETIME(),
    CreatedBy         INT NULL,
    UpdatedAtUtc      DATETIME2 NULL,
    UpdatedBy         INT NULL,
    CONSTRAINT UQ_ClientTaxExemption_PublicId UNIQUE (PublicId),
    CONSTRAINT CK_ClientTaxExemption_Dates CHECK (ValidTo IS NULL OR ValidTo >= ValidFrom)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_ClientTaxExemption_Client' AND object_id = OBJECT_ID('dbo.ClientTaxExemption'))
    CREATE INDEX IX_ClientTaxExemption_Client ON dbo.ClientTaxExemption(TenantId, ClientId, ValidFrom);
GO

-- Producto: categoría de impuesto (NULL = gravable)
IF COL_LENGTH('dbo.Product', 'TaxCategoryLookupId') IS NULL
    ALTER TABLE dbo.Product ADD TaxCategoryLookupId INT NULL CONSTRAINT FK_Product_TaxCategory REFERENCES dbo.LookupCode(LookupCodeId);
GO

-- Línea de factura: copia del impuesto con que se calculó (la facturación aún no está construida; queda lista)
IF OBJECT_ID(N'dbo.InvoiceLine', N'U') IS NOT NULL AND COL_LENGTH('dbo.InvoiceLine', 'TaxRateId') IS NULL
    ALTER TABLE dbo.InvoiceLine ADD TaxRateId INT NULL CONSTRAINT FK_InvoiceLine_TaxRate REFERENCES dbo.TaxRate(TaxRateId);
GO
IF OBJECT_ID(N'dbo.InvoiceLine', N'U') IS NOT NULL AND COL_LENGTH('dbo.InvoiceLine', 'TaxRatePct') IS NULL
    ALTER TABLE dbo.InvoiceLine ADD TaxRatePct DECIMAL(9,4) NULL;
GO
IF OBJECT_ID(N'dbo.InvoiceLine', N'U') IS NOT NULL AND COL_LENGTH('dbo.InvoiceLine', 'TaxAmount') IS NULL
    ALTER TABLE dbo.InvoiceLine ADD TaxAmount DECIMAL(18,4) NOT NULL CONSTRAINT DF_InvoiceLine_TaxAmount DEFAULT 0;
GO
IF OBJECT_ID(N'dbo.InvoiceLine', N'U') IS NOT NULL AND COL_LENGTH('dbo.InvoiceLine', 'IsTaxExempt') IS NULL
    ALTER TABLE dbo.InvoiceLine ADD IsTaxExempt BIT NOT NULL CONSTRAINT DF_InvoiceLine_IsTaxExempt DEFAULT 0;
GO

-- Catálogo TaxCategory (dominio global de sistema; la compañía renombra con su override)
MERGE dbo.CatalogDomain AS t
USING (SELECT N'TaxCategory' AS DomainKey) AS s ON t.DomainKey = s.DomainKey
WHEN NOT MATCHED THEN
    INSERT (DomainKey, Scope, LabelJson, IsSystem, IsActive)
    VALUES (N'TaxCategory', 1, N'{"es":"Categoría de impuesto","en":"Tax category"}', 1, 1);
GO
MERGE dbo.LookupCode AS t
USING (VALUES
    (N'TAXABLE',   N'{"es":"Gravable","en":"Taxable"}',            1),
    (N'EXEMPT',    N'{"es":"Exento","en":"Exempt"}',               2),
    (N'ZERO_RATE', N'{"es":"Tasa cero","en":"Zero rate"}',         3)
) AS s (Code, LabelJson, Srt)
ON t.Entity = N'TaxCategory' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (N'TaxCategory', s.Code, s.LabelJson, s.Srt, 1, 1);
GO

-- EntityType de la bitácora
MERGE dbo.LookupCode AS t
USING (VALUES
    (N'TAX_RATE',      N'{"es":"Tasa de impuesto","en":"Tax rate"}',            122),
    (N'TAX_EXEMPTION', N'{"es":"Exención de impuesto","en":"Tax exemption"}',   123),
    (N'TAX_SETTING',   N'{"es":"Reglas de impuestos","en":"Tax settings"}',     124)
) AS s (Code, LabelJson, Srt)
ON t.Entity = N'EntityType' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (N'EntityType', s.Code, s.LabelJson, s.Srt, 1, 1);
GO

-- Permiso tax.manage
IF NOT EXISTS (SELECT 1 FROM dbo.Permission WHERE Code = 'tax.manage')
    INSERT INTO dbo.Permission (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES ('tax.manage',
            (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'BILLING'),
            N'{"es":"Administrar impuestos (tasas, exenciones)","en":"Manage taxes (rates, exemptions)"}', 1);
GO

-- Plantilla de sistema (TenantId NULL) y roles ya clonados de cada compañía: TenantAdmin
INSERT INTO dbo.RolePermission (RoleId, PermissionId)
SELECT r.RoleId, p.PermissionId
FROM dbo.Role r
JOIN dbo.Permission p ON p.Code = 'tax.manage'
WHERE r.Name IN ('TenantAdmin')
  AND NOT EXISTS (SELECT 1 FROM dbo.RolePermission rp WHERE rp.RoleId = r.RoleId AND rp.PermissionId = p.PermissionId);
GO

/* ----------------------------------------------------------------------------
   2026-10-15 (k) — Órdenes de venta (Lote 57, P4 parte S1). El documento que viaja de Ventas a Almacén (OV-#####).
   - dbo.SalesOrder, dbo.SalesOrderLine (con copia del impuesto) y dbo.SalesOrderReservation (qué saldo reservó cada línea).
   - Contador SALESORDER (OV-#####, por compañía, ClientId NULL): se amplía CK_NumberSequence_Kind. La fila del contador la crea el API.
   - Dominio de estatus SalesOrderStatus (DRAFT inicial -> REQUESTED -> PARTIAL -> SHIPPED; CANCELLED) y EntityType SALES_ORDER.
   - Permisos sales.view, sales.create, sales.cancel, sales.price y sales.backorder (categoría ORDERS) -> TenantAdmin de la plantilla Y de los roles
     YA CLONADOS; el Operador de almacén recibe sales.view y sales.backorder. La plantilla de rol «Ventas» la crea el API al arrancar.
   Solo AGREGA (nunca quita). Idempotente. El módulo SALES_ORDERS (sección e) viene apagado: se enciende por compañía.
   ---------------------------------------------------------------------------- */
IF OBJECT_ID(N'dbo.SalesOrder', N'U') IS NULL CREATE TABLE dbo.SalesOrder (
    SalesOrderId   INT IDENTITY(1,1) CONSTRAINT PK_SalesOrder PRIMARY KEY,
    PublicId       UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_SalesOrder_PublicId DEFAULT NEWID(),
    TenantId       INT NOT NULL CONSTRAINT FK_SalesOrder_Tenant REFERENCES dbo.Tenant(TenantId),
    Number         NVARCHAR(40) NOT NULL,
    WarehouseId    INT NOT NULL CONSTRAINT FK_SalesOrder_Warehouse REFERENCES dbo.Warehouse(WarehouseId),
    ClientId       INT NOT NULL CONSTRAINT FK_SalesOrder_Client REFERENCES dbo.Client(ClientId),
    ConsigneeId    INT NULL CONSTRAINT FK_SalesOrder_Consignee REFERENCES dbo.Location(LocationId),
    RequestedBy    INT NULL CONSTRAINT FK_SalesOrder_RequestedBy REFERENCES dbo.AspNetUsers(Id),
    RequestedDate  DATE NOT NULL,
    RequiredDate   DATE NULL,
    CurrencyLookupId INT NULL CONSTRAINT FK_SalesOrder_Currency REFERENCES dbo.LookupCode(LookupCodeId),
    Notes          NVARCHAR(500) NULL,
    Subtotal       DECIMAL(18,4) NOT NULL CONSTRAINT DF_SalesOrder_Subtotal DEFAULT 0,
    TaxAmount      DECIMAL(18,4) NOT NULL CONSTRAINT DF_SalesOrder_TaxAmount DEFAULT 0,
    StatusCodeId   INT NOT NULL CONSTRAINT FK_SalesOrder_Status REFERENCES dbo.StatusCode(StatusCodeId),
    RequestedAtUtc DATETIME2 NULL,
    CreatedAtUtc   DATETIME2 NOT NULL CONSTRAINT DF_SalesOrder_CreatedAtUtc DEFAULT SYSUTCDATETIME(),
    CreatedBy      INT NULL,
    UpdatedAtUtc   DATETIME2 NULL,
    UpdatedBy      INT NULL,
    RowVersion     ROWVERSION,
    CONSTRAINT UQ_SalesOrder_PublicId UNIQUE (PublicId),
    CONSTRAINT UQ_SalesOrder_Number UNIQUE (TenantId, Number)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_SalesOrder_Client' AND object_id = OBJECT_ID('dbo.SalesOrder'))
    CREATE INDEX IX_SalesOrder_Client ON dbo.SalesOrder(TenantId, ClientId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_SalesOrder_Status' AND object_id = OBJECT_ID('dbo.SalesOrder'))
    CREATE INDEX IX_SalesOrder_Status ON dbo.SalesOrder(TenantId, StatusCodeId);
GO

IF OBJECT_ID(N'dbo.SalesOrderLine', N'U') IS NULL CREATE TABLE dbo.SalesOrderLine (
    SalesOrderLineId INT IDENTITY(1,1) CONSTRAINT PK_SalesOrderLine PRIMARY KEY,
    TenantId       INT NOT NULL CONSTRAINT FK_SalesOrderLine_Tenant REFERENCES dbo.Tenant(TenantId),
    SalesOrderId   INT NOT NULL CONSTRAINT FK_SalesOrderLine_Order REFERENCES dbo.SalesOrder(SalesOrderId),
    [LineNo]       INT NOT NULL,
    ProductId      INT NOT NULL CONSTRAINT FK_SalesOrderLine_Product REFERENCES dbo.Product(ProductId),
    LotId          INT NULL CONSTRAINT FK_SalesOrderLine_Lot REFERENCES dbo.InventoryLot(LotId),
    QtyOrdered     DECIMAL(14,3) NOT NULL,
    QtyReserved    DECIMAL(14,3) NOT NULL CONSTRAINT DF_SalesOrderLine_QtyReserved DEFAULT 0,
    QtyBackordered DECIMAL(14,3) NOT NULL CONSTRAINT DF_SalesOrderLine_QtyBackordered DEFAULT 0,
    QtyShipped     DECIMAL(14,3) NOT NULL CONSTRAINT DF_SalesOrderLine_QtyShipped DEFAULT 0,
    QtyInvoiced    DECIMAL(14,3) NOT NULL CONSTRAINT DF_SalesOrderLine_QtyInvoiced DEFAULT 0,
    QtyReturned    DECIMAL(14,3) NOT NULL CONSTRAINT DF_SalesOrderLine_QtyReturned DEFAULT 0,
    QtyCredited    DECIMAL(14,3) NOT NULL CONSTRAINT DF_SalesOrderLine_QtyCredited DEFAULT 0,
    IsClosed       BIT NOT NULL CONSTRAINT DF_SalesOrderLine_IsClosed DEFAULT 0,
    UnitPrice      DECIMAL(18,4) NOT NULL CONSTRAINT DF_SalesOrderLine_UnitPrice DEFAULT 0,
    TaxRateId      INT NULL CONSTRAINT FK_SalesOrderLine_TaxRate REFERENCES dbo.TaxRate(TaxRateId),
    TaxRatePct     DECIMAL(9,4) NOT NULL CONSTRAINT DF_SalesOrderLine_TaxRatePct DEFAULT 0,
    TaxAmount      DECIMAL(18,4) NOT NULL CONSTRAINT DF_SalesOrderLine_TaxAmount DEFAULT 0,
    IsTaxExempt    BIT NOT NULL CONSTRAINT DF_SalesOrderLine_IsTaxExempt DEFAULT 0,
    CONSTRAINT CK_SalesOrderLine_Qty CHECK (QtyOrdered > 0 AND QtyReserved >= 0 AND QtyBackordered >= 0 AND QtyShipped >= 0)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_SalesOrderLine_No' AND object_id = OBJECT_ID('dbo.SalesOrderLine'))
    CREATE UNIQUE INDEX UX_SalesOrderLine_No ON dbo.SalesOrderLine(SalesOrderId, [LineNo]);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_SalesOrderLine_Product' AND object_id = OBJECT_ID('dbo.SalesOrderLine'))
    CREATE INDEX IX_SalesOrderLine_Product ON dbo.SalesOrderLine(TenantId, ProductId);
GO

IF OBJECT_ID(N'dbo.SalesOrderReservation', N'U') IS NULL CREATE TABLE dbo.SalesOrderReservation (
    SalesOrderReservationId INT IDENTITY(1,1) CONSTRAINT PK_SalesOrderReservation PRIMARY KEY,
    TenantId         INT NOT NULL CONSTRAINT FK_SalesOrderReservation_Tenant REFERENCES dbo.Tenant(TenantId),
    SalesOrderLineId INT NOT NULL CONSTRAINT FK_SalesOrderReservation_Line REFERENCES dbo.SalesOrderLine(SalesOrderLineId),
    WarehouseId      INT NOT NULL CONSTRAINT FK_SalesOrderReservation_Warehouse REFERENCES dbo.Warehouse(WarehouseId),
    WarehouseBinId   INT NOT NULL CONSTRAINT FK_SalesOrderReservation_Bin REFERENCES dbo.WarehouseBin(WarehouseBinId),
    LotId            INT NULL CONSTRAINT FK_SalesOrderReservation_Lot REFERENCES dbo.InventoryLot(LotId),
    Quantity         DECIMAL(14,3) NOT NULL,
    CONSTRAINT CK_SalesOrderReservation_Qty CHECK (Quantity > 0)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_SalesOrderReservation_Line' AND object_id = OBJECT_ID('dbo.SalesOrderReservation'))
    CREATE INDEX IX_SalesOrderReservation_Line ON dbo.SalesOrderReservation(SalesOrderLineId);
GO

-- Contador SALESORDER (OV-#####)
IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_NumberSequence_Kind' AND parent_object_id = OBJECT_ID('dbo.NumberSequence')
           AND definition NOT LIKE '%SALESORDER%')
BEGIN
    ALTER TABLE dbo.NumberSequence DROP CONSTRAINT CK_NumberSequence_Kind;
    ALTER TABLE dbo.NumberSequence ADD CONSTRAINT CK_NumberSequence_Kind CHECK (Kind IN ('ORDER','INVOICE','PACKAGE','PACKBATCH','WORKORDER','TRIP','RECEIPT','CYCLECOUNT','CROSSDOCK','PURCHASE','RENTAL','RENTALRETURN','MANUALISSUE','MULTIADJUST','SALESORDER'));
END
GO

-- Dominio de estatus SalesOrderStatus y sus estatus
MERGE dbo.CatalogDomain AS t
USING (SELECT N'SalesOrderStatus' AS DomainKey) AS s ON t.DomainKey = s.DomainKey
WHEN NOT MATCHED THEN
    INSERT (DomainKey, Scope, LabelJson, IsSystem, IsActive)
    VALUES (N'SalesOrderStatus', 2, N'{"es":"Estatus de la orden de venta","en":"Sales order status"}', 1, 1);
GO
MERGE dbo.StatusCode AS t
USING (
    SELECT v.Code, v.LabelJson, v.Color, v.Srt, v.Init, k.LookupCodeId AS StageKindLookupId
    FROM (VALUES
        (N'DRAFT',     N'{"es":"Borrador","en":"Draft"}',                    '#9CA3AF', 1, 1, 'PIPELINE'),
        (N'REQUESTED', N'{"es":"Solicitada","en":"Requested"}',              '#3B82F6', 2, 0, 'PIPELINE'),
        (N'PARTIAL',   N'{"es":"Despachada parcial","en":"Partially shipped"}', '#F59E0B', 3, 0, 'PIPELINE'),
        (N'SHIPPED',   N'{"es":"Despachada","en":"Shipped"}',                '#10B981', 4, 0, 'TERMINAL'),
        (N'CANCELLED', N'{"es":"Cancelada","en":"Cancelled"}',               '#6B7280', 5, 0, 'TERMINAL')
    ) AS v (Code, LabelJson, Color, Srt, Init, Kind)
    JOIN dbo.LookupCode k ON k.Entity = N'StageKind' AND k.InternalCode = v.Kind
) AS s
ON t.Entity = N'SalesOrderStatus' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, ColorHex, SortOrder, StageKindLookupId, IsInitial, IsActive)
    VALUES (N'SalesOrderStatus', s.Code, s.LabelJson, s.Color, s.Srt, s.StageKindLookupId, s.Init, 1);
GO

-- EntityType de la bitácora y del historial de estatus
MERGE dbo.LookupCode AS t
USING (VALUES
    (N'SALES_ORDER', N'{"es":"Orden de venta","en":"Sales order"}', 125)
) AS s (Code, LabelJson, Srt)
ON t.Entity = N'EntityType' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (N'EntityType', s.Code, s.LabelJson, s.Srt, 1, 1);
GO

-- Permisos
MERGE dbo.Permission AS t
USING (VALUES
    ('sales.view',      N'{"es":"Ver órdenes de venta","en":"View sales orders"}'),
    ('sales.create',    N'{"es":"Crear, editar y solicitar órdenes de venta","en":"Create, edit and request sales orders"}'),
    ('sales.cancel',    N'{"es":"Cancelar órdenes de venta","en":"Cancel sales orders"}'),
    ('sales.price',     N'{"es":"Cambiar el precio en las órdenes de venta","en":"Change the price on sales orders"}'),
    ('sales.backorder', N'{"es":"Surtir y cerrar backorders","en":"Fulfill and close backorders"}')
) AS s (Code, LabelJson)
ON t.Code = s.Code
WHEN NOT MATCHED THEN
    INSERT (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES (s.Code, (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'ORDERS'), s.LabelJson, 1);
GO

-- TenantAdmin (plantilla y roles clonados): los cinco
INSERT INTO dbo.RolePermission (RoleId, PermissionId)
SELECT r.RoleId, p.PermissionId
FROM dbo.Role r
JOIN dbo.Permission p ON p.Code IN ('sales.view','sales.create','sales.cancel','sales.price','sales.backorder')
WHERE r.Name IN ('TenantAdmin')
  AND NOT EXISTS (SELECT 1 FROM dbo.RolePermission rp WHERE rp.RoleId = r.RoleId AND rp.PermissionId = p.PermissionId);
GO
-- Operador de almacén (plantilla y roles clonados): ver y surtir backorders
INSERT INTO dbo.RolePermission (RoleId, PermissionId)
SELECT r.RoleId, p.PermissionId
FROM dbo.Role r
JOIN dbo.Permission p ON p.Code IN ('sales.view','sales.backorder')
WHERE r.Name IN ('WarehouseOperator')
  AND NOT EXISTS (SELECT 1 FROM dbo.RolePermission rp WHERE rp.RoleId = r.RoleId AND rp.PermissionId = p.PermissionId);
GO

/* ----------------------------------------------------------------------------
   2026-10-15 (l) — Despachar contra la orden de venta (Lote 61, P4 parte S2). Dos columnas opcionales que enlazan la recolección con la orden:
   - dbo.PickBatch.SalesOrderId (la orden que atiende la recolección) y dbo.PickBatchLine.SalesOrderLineId (la línea de la orden que atendió).
   NULL = recolección normal. Solo AGREGA. Idempotente. Depende de la sección (k).
   ---------------------------------------------------------------------------- */
IF COL_LENGTH('dbo.PickBatch', 'SalesOrderId') IS NULL
    ALTER TABLE dbo.PickBatch ADD SalesOrderId INT NULL CONSTRAINT FK_PickBatch_SalesOrder REFERENCES dbo.SalesOrder(SalesOrderId);
GO
IF COL_LENGTH('dbo.PickBatchLine', 'SalesOrderLineId') IS NULL
    ALTER TABLE dbo.PickBatchLine ADD SalesOrderLineId INT NULL CONSTRAINT FK_PickBatchLine_SalesOrderLine REFERENCES dbo.SalesOrderLine(SalesOrderLineId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_PickBatch_SalesOrder' AND object_id = OBJECT_ID('dbo.PickBatch'))
    CREATE INDEX IX_PickBatch_SalesOrder ON dbo.PickBatch(SalesOrderId) WHERE SalesOrderId IS NOT NULL;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_PickBatchLine_SalesOrderLine' AND object_id = OBJECT_ID('dbo.PickBatchLine'))
    CREATE INDEX IX_PickBatchLine_SalesOrderLine ON dbo.PickBatchLine(SalesOrderLineId) WHERE SalesOrderLineId IS NOT NULL;
GO

/* ----------------------------------------------------------------------------
   2026-10-15 (m) — Entrega de una orden de venta (Lote 62, P4 parte S2). dbo.TransportOrder.SalesOrderId (opcional): la orden de venta de la que nació la entrega.
   NULL = orden de transporte normal. Solo AGREGA. Idempotente. Depende de la sección (k).
   ---------------------------------------------------------------------------- */
IF COL_LENGTH('dbo.TransportOrder', 'SalesOrderId') IS NULL
    ALTER TABLE dbo.TransportOrder ADD SalesOrderId INT NULL CONSTRAINT FK_TransportOrder_SalesOrder REFERENCES dbo.SalesOrder(SalesOrderId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_TransportOrder_SalesOrder' AND object_id = OBJECT_ID('dbo.TransportOrder'))
    CREATE INDEX IX_TransportOrder_SalesOrder ON dbo.TransportOrder(SalesOrderId) WHERE SalesOrderId IS NOT NULL;
GO

/* ----------------------------------------------------------------------------
   2026-10-15 (n) — Ajuste de estatus de la orden de venta (Lote 62): «Despachada parcial» (PARTIAL) y «Despachada» (SHIPPED) pasan a ser etapas LATERALES.
   El motor de estatus solo deja avanzar de una etapa del pipeline a la siguiente y un terminal no admite más transiciones; deshacer una recolección (la reversa)
   tiene que reabrir una orden despachada, y una lateral puede volver a la etapa del pipeline de la que salió (SOLICITADA). Solo cambia la clase de etapa de esos dos
   estatus. Idempotente. Depende de la sección (k).
   ---------------------------------------------------------------------------- */
UPDATE s SET StageKindLookupId = k.LookupCodeId
FROM dbo.StatusCode s
JOIN dbo.LookupCode k ON k.Entity = N'StageKind' AND k.InternalCode = N'LATERAL'
WHERE s.Entity = N'SalesOrderStatus' AND s.InternalCode IN (N'PARTIAL', N'SHIPPED') AND s.StageKindLookupId <> k.LookupCodeId;
GO

/* ----------------------------------------------------------------------------
   2026-10-16 (o) — Análisis de órdenes de venta (Lote 67, P4 parte S4). EntityType SALES_ORDER_LINE: la base de las vistas sobre las líneas de las órdenes de venta
   (la fuente de datos SALES_ORDER_LINE). Solo AGREGA. Idempotente. Depende de la sección (k). Los indicadores, el gráfico y las vistas de sistema los siembra el
   código por compañía (SystemAnalyticsSeeder), igual que los de Rentas.
   ---------------------------------------------------------------------------- */
MERGE dbo.LookupCode AS t
USING (VALUES
    (N'SALES_ORDER_LINE', N'{"es":"Línea de orden de venta","en":"Sales order line"}', 126)
) AS s (Code, LabelJson, Srt)
ON t.Entity = N'EntityType' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (N'EntityType', s.Code, s.LabelJson, s.Srt, 1, 1);
GO

/* ----------------------------------------------------------------------------
   2026-10-16 (p) — Kits (Lote 68, P4-T). Un kit es un producto que se arma al pedir con otros productos y NO tiene existencia ni movimientos propios.
   - Catálogo ProductType (STANDARD / KIT) y dbo.Product.ProductTypeLookupId (NULL = producto normal) + dbo.Product.KitAdjustable (el kit se puede ajustar al pedir).
   - dbo.ProductKitComponent: kit -> componente -> cantidad (único por par; sin kits dentro de kits lo valida el servicio).
   Solo AGREGA. Idempotente.
   ---------------------------------------------------------------------------- */
MERGE dbo.CatalogDomain AS t
USING (SELECT N'ProductType' AS DomainKey) AS s ON t.DomainKey = s.DomainKey
WHEN NOT MATCHED THEN
    INSERT (DomainKey, Scope, LabelJson, IsSystem, IsActive)
    VALUES (N'ProductType', 1, N'{"es":"Tipo de producto","en":"Product type"}', 1, 1);
GO
MERGE dbo.LookupCode AS t
USING (VALUES
    (N'STANDARD', N'{"es":"Producto","en":"Product"}', 1),
    (N'KIT',      N'{"es":"Kit","en":"Kit"}',          2)
) AS s (Code, LabelJson, Srt)
ON t.Entity = N'ProductType' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (N'ProductType', s.Code, s.LabelJson, s.Srt, 1, 1);
GO
IF COL_LENGTH('dbo.Product', 'ProductTypeLookupId') IS NULL
    ALTER TABLE dbo.Product ADD ProductTypeLookupId INT NULL CONSTRAINT FK_Product_ProductType REFERENCES dbo.LookupCode(LookupCodeId);
GO
IF COL_LENGTH('dbo.Product', 'KitAdjustable') IS NULL
    ALTER TABLE dbo.Product ADD KitAdjustable BIT NOT NULL CONSTRAINT DF_Product_KitAdjustable DEFAULT 0;
GO
IF OBJECT_ID(N'dbo.ProductKitComponent', N'U') IS NULL CREATE TABLE dbo.ProductKitComponent (
    ProductKitComponentId INT IDENTITY(1,1) CONSTRAINT PK_ProductKitComponent PRIMARY KEY,
    TenantId           INT NOT NULL CONSTRAINT FK_ProductKitComponent_Tenant REFERENCES dbo.Tenant(TenantId),
    KitProductId       INT NOT NULL CONSTRAINT FK_ProductKitComponent_Kit REFERENCES dbo.Product(ProductId),
    ComponentProductId INT NOT NULL CONSTRAINT FK_ProductKitComponent_Component REFERENCES dbo.Product(ProductId),
    Quantity           DECIMAL(16,3) NOT NULL,
    SortOrder          INT NOT NULL CONSTRAINT DF_ProductKitComponent_SortOrder DEFAULT 0,
    CONSTRAINT CK_ProductKitComponent_Qty CHECK (Quantity > 0),
    CONSTRAINT CK_ProductKitComponent_NotSelf CHECK (KitProductId <> ComponentProductId)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UQ_ProductKitComponent' AND object_id = OBJECT_ID('dbo.ProductKitComponent'))
    CREATE UNIQUE INDEX UQ_ProductKitComponent ON dbo.ProductKitComponent(KitProductId, ComponentProductId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_ProductKitComponent_Component' AND object_id = OBJECT_ID('dbo.ProductKitComponent'))
    CREATE INDEX IX_ProductKitComponent_Component ON dbo.ProductKitComponent(ComponentProductId);
GO

/* ----------------------------------------------------------------------------
   2026-10-16 (q) — Órdenes de venta con kits (Lote 69, P4-T). Depende de las secciones (k), (l) y (p).
   - dbo.SalesOrderLineComponent: la FOTO de los componentes de un kit en cada línea de la orden (cantidad por kit); se borra con la línea.
   - dbo.SalesOrderReservation.ProductId (opcional): el producto que se reservó; NULL = el de la línea (filas anteriores); en una línea de kit es el componente.
   - dbo.PickBatchLine.KitProductId / KitQuantity (opcionales): la línea de recolección que salió de un kit y cuántos kits representa (para deshacer en kits).
   Solo AGREGA. Idempotente.
   ---------------------------------------------------------------------------- */
IF OBJECT_ID(N'dbo.SalesOrderLineComponent', N'U') IS NULL CREATE TABLE dbo.SalesOrderLineComponent (
    SalesOrderLineComponentId INT IDENTITY(1,1) CONSTRAINT PK_SalesOrderLineComponent PRIMARY KEY,
    TenantId           INT NOT NULL CONSTRAINT FK_SalesOrderLineComponent_Tenant REFERENCES dbo.Tenant(TenantId),
    SalesOrderLineId   INT NOT NULL CONSTRAINT FK_SalesOrderLineComponent_Line REFERENCES dbo.SalesOrderLine(SalesOrderLineId) ON DELETE CASCADE,
    ComponentProductId INT NOT NULL CONSTRAINT FK_SalesOrderLineComponent_Product REFERENCES dbo.Product(ProductId),
    Quantity           DECIMAL(16,3) NOT NULL,
    CONSTRAINT CK_SalesOrderLineComponent_Qty CHECK (Quantity > 0)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UQ_SalesOrderLineComponent' AND object_id = OBJECT_ID('dbo.SalesOrderLineComponent'))
    CREATE UNIQUE INDEX UQ_SalesOrderLineComponent ON dbo.SalesOrderLineComponent(SalesOrderLineId, ComponentProductId);
GO
IF COL_LENGTH('dbo.SalesOrderReservation', 'ProductId') IS NULL
    ALTER TABLE dbo.SalesOrderReservation ADD ProductId INT NULL CONSTRAINT FK_SalesOrderReservation_Product REFERENCES dbo.Product(ProductId);
GO
IF COL_LENGTH('dbo.PickBatchLine', 'KitProductId') IS NULL
    ALTER TABLE dbo.PickBatchLine ADD KitProductId INT NULL CONSTRAINT FK_PickBatchLine_KitProduct REFERENCES dbo.Product(ProductId);
GO
IF COL_LENGTH('dbo.PickBatchLine', 'KitQuantity') IS NULL
    ALTER TABLE dbo.PickBatchLine ADD KitQuantity DECIMAL(14,3) NULL;
GO

/* ----------------------------------------------------------------------------
   2026-10-16 (r) — Facturación (Lote 72, P5). Completa las tablas BillingRun, Invoice, InvoiceLine y Payment del DDL original:
   - dbo.BillingRun: ClientId (corrida de un solo cliente), Note, ReviewedBy/ReviewedAtUtc y ExportedAtUtc/ExportedBy.
   - dbo.Invoice: Notes.
   - dbo.InvoiceLine: SalesOrderLineId (la línea de orden de venta que se facturó), OriginalUnitAmount (el monto calculado antes de un ajuste manual) y AdjustmentNote.
   - dbo.Tenant: SalesBillingTrigger (ON_DISPATCH | ON_DELIVERY: cuándo se factura el producto vendido) e InvoiceDueDays (días hasta el vencimiento).
   - Estatus CANCELLED (terminal) de BillingRunStatus (una corrida generada o revisada se cancela y libera lo que había facturado).
   - Contador BILLINVOICE (FAC-#####), EntityType BILLING_RUN y permiso billing.view (a quien ya tiene generar, aprobar o exportar facturación).
   Solo AGREGA. Idempotente.
   ---------------------------------------------------------------------------- */
IF COL_LENGTH('dbo.BillingRun', 'ClientId') IS NULL
    ALTER TABLE dbo.BillingRun ADD ClientId INT NULL CONSTRAINT FK_BillingRun_Client REFERENCES dbo.Client(ClientId);
GO
IF COL_LENGTH('dbo.BillingRun', 'Note') IS NULL
    ALTER TABLE dbo.BillingRun ADD Note NVARCHAR(500) NULL;
GO
IF COL_LENGTH('dbo.BillingRun', 'ReviewedBy') IS NULL
    ALTER TABLE dbo.BillingRun ADD ReviewedBy INT NULL CONSTRAINT FK_BillingRun_ReviewedBy REFERENCES dbo.AspNetUsers(Id);
GO
IF COL_LENGTH('dbo.BillingRun', 'ReviewedAtUtc') IS NULL
    ALTER TABLE dbo.BillingRun ADD ReviewedAtUtc DATETIME2 NULL;
GO
IF COL_LENGTH('dbo.BillingRun', 'ExportedAtUtc') IS NULL
    ALTER TABLE dbo.BillingRun ADD ExportedAtUtc DATETIME2 NULL;
GO
IF COL_LENGTH('dbo.BillingRun', 'ExportedBy') IS NULL
    ALTER TABLE dbo.BillingRun ADD ExportedBy INT NULL CONSTRAINT FK_BillingRun_ExportedBy REFERENCES dbo.AspNetUsers(Id);
GO
IF COL_LENGTH('dbo.Invoice', 'Notes') IS NULL
    ALTER TABLE dbo.Invoice ADD Notes NVARCHAR(500) NULL;
GO
IF COL_LENGTH('dbo.InvoiceLine', 'SalesOrderLineId') IS NULL
    ALTER TABLE dbo.InvoiceLine ADD SalesOrderLineId INT NULL CONSTRAINT FK_InvoiceLine_SalesOrderLine REFERENCES dbo.SalesOrderLine(SalesOrderLineId);
GO
IF COL_LENGTH('dbo.InvoiceLine', 'OriginalUnitAmount') IS NULL
    ALTER TABLE dbo.InvoiceLine ADD OriginalUnitAmount DECIMAL(18,4) NULL;
GO
IF COL_LENGTH('dbo.InvoiceLine', 'AdjustmentNote') IS NULL
    ALTER TABLE dbo.InvoiceLine ADD AdjustmentNote NVARCHAR(250) NULL;
GO
IF COL_LENGTH('dbo.Tenant', 'SalesBillingTrigger') IS NULL
    ALTER TABLE dbo.Tenant ADD SalesBillingTrigger VARCHAR(12) NOT NULL CONSTRAINT DF_Tenant_SalesBillingTrigger DEFAULT 'ON_DISPATCH';
GO
IF COL_LENGTH('dbo.Tenant', 'InvoiceDueDays') IS NULL
    ALTER TABLE dbo.Tenant ADD InvoiceDueDays INT NOT NULL CONSTRAINT DF_Tenant_InvoiceDueDays DEFAULT 30;
GO
IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_Tenant_SalesBillingTrigger')
    ALTER TABLE dbo.Tenant ADD CONSTRAINT CK_Tenant_SalesBillingTrigger CHECK (SalesBillingTrigger IN ('ON_DISPATCH','ON_DELIVERY'));
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Invoice_PublicId' AND object_id = OBJECT_ID('dbo.Invoice'))
    CREATE INDEX IX_Invoice_PublicId ON dbo.Invoice(PublicId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Invoice_Run' AND object_id = OBJECT_ID('dbo.Invoice'))
    CREATE INDEX IX_Invoice_Run ON dbo.Invoice(BillingRunId) WHERE BillingRunId IS NOT NULL;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_InvoiceLine_SalesOrderLine' AND object_id = OBJECT_ID('dbo.InvoiceLine'))
    CREATE INDEX IX_InvoiceLine_SalesOrderLine ON dbo.InvoiceLine(SalesOrderLineId) WHERE SalesOrderLineId IS NOT NULL;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Payment_Invoice' AND object_id = OBJECT_ID('dbo.Payment'))
    CREATE INDEX IX_Payment_Invoice ON dbo.Payment(InvoiceId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_BillingRun_Status' AND object_id = OBJECT_ID('dbo.BillingRun'))
    CREATE INDEX IX_BillingRun_Status ON dbo.BillingRun(TenantId, StatusCodeId);
GO

-- Contador de facturas: el CHECK de los tipos de contador se vuelve a crear con BILLINVOICE
IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_NumberSequence_Kind' AND definition NOT LIKE '%BILLINVOICE%')
    ALTER TABLE dbo.NumberSequence DROP CONSTRAINT CK_NumberSequence_Kind;
GO
IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_NumberSequence_Kind')
    ALTER TABLE dbo.NumberSequence ADD CONSTRAINT CK_NumberSequence_Kind CHECK (Kind IN ('ORDER','INVOICE','PACKAGE','PACKBATCH','WORKORDER','TRIP','RECEIPT','CYCLECOUNT','CROSSDOCK','PURCHASE','RENTAL','RENTALRETURN','MANUALISSUE','MULTIADJUST','SALESORDER','BILLINVOICE'));
GO

-- EntityType de la corrida de facturación
MERGE dbo.LookupCode AS t
USING (VALUES
    (N'BILLING_RUN', N'{"es":"Corrida de facturación","en":"Billing run"}', 127)
) AS s (Code, LabelJson, Srt)
ON t.Entity = N'EntityType' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (N'EntityType', s.Code, s.LabelJson, s.Srt, 1, 1);
GO

-- Estatus CANCELLED (terminal) de la corrida de facturación
MERGE dbo.StatusCode AS t
USING (
    SELECT N'CANCELLED' AS Code, N'{"es":"Cancelada","en":"Cancelled"}' AS LabelJson, '#6B7280' AS Color, 5 AS Srt, k.LookupCodeId AS StageKindLookupId
    FROM dbo.LookupCode k WHERE k.Entity = N'StageKind' AND k.InternalCode = N'TERMINAL'
) AS s
ON t.Entity = N'BillingRunStatus' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, ColorHex, SortOrder, StageKindLookupId, IsInitial, IsActive)
    VALUES (N'BillingRunStatus', s.Code, s.LabelJson, s.Color, s.Srt, s.StageKindLookupId, 0, 1);
GO

-- Permiso billing.view
MERGE dbo.Permission AS t
USING (VALUES ('billing.view', N'{"es":"Ver facturación","en":"View billing"}')) AS s (Code, LabelJson)
ON t.Code = s.Code
WHEN NOT MATCHED THEN
    INSERT (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES (s.Code, (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'BILLING'), s.LabelJson, 1);
GO
-- A todo rol (plantilla y clonados) que ya genera, aprueba o exporta facturación, y al administrador de la compañía
INSERT INTO dbo.RolePermission (RoleId, PermissionId)
SELECT DISTINCT r.RoleId, v.PermissionId
FROM dbo.Role r
JOIN dbo.Permission v ON v.Code = 'billing.view'
WHERE (r.Name = 'TenantAdmin' OR EXISTS (
          SELECT 1 FROM dbo.RolePermission rp JOIN dbo.Permission p ON p.PermissionId = rp.PermissionId
          WHERE rp.RoleId = r.RoleId AND p.Code IN ('billing.generate','billing.approve','billing.export')))
  AND NOT EXISTS (SELECT 1 FROM dbo.RolePermission x WHERE x.RoleId = r.RoleId AND x.PermissionId = v.PermissionId);
GO

-- =====================================================================================================================
-- 2026-10-16 (s) Lote 74 — flete de las órdenes de transporte en la facturación
-- TransportOrder.FreightInvoiced: el flete de la orden ya está en una factura no anulada (se reclama al generar la corrida bajo bloqueo de la orden
-- y se libera al cancelar la corrida o anular la factura). Las líneas de factura ya traen TransportOrderId, RateComponentId y ChargeType desde el diseño original.
-- =====================================================================================================================
IF COL_LENGTH('dbo.TransportOrder', 'FreightInvoiced') IS NULL
    ALTER TABLE dbo.TransportOrder ADD FreightInvoiced BIT NOT NULL CONSTRAINT DF_TransportOrder_FreightInvoiced DEFAULT 0;
GO

-- =====================================================================================================================
-- 2026-10-16 (t) Lote 75 — pagos de las facturas y estado de cuenta
-- Payment: quién lo registró y la anulación (un pago no se borra: se anula con motivo y deja de contar en el saldo).
-- =====================================================================================================================
IF COL_LENGTH('dbo.Payment', 'RecordedBy') IS NULL ALTER TABLE dbo.Payment ADD RecordedBy INT NULL;
GO
IF COL_LENGTH('dbo.Payment', 'VoidedAtUtc') IS NULL ALTER TABLE dbo.Payment ADD VoidedAtUtc DATETIME2 NULL;
GO
IF COL_LENGTH('dbo.Payment', 'VoidedBy') IS NULL ALTER TABLE dbo.Payment ADD VoidedBy INT NULL;
GO
IF COL_LENGTH('dbo.Payment', 'VoidReason') IS NULL ALTER TABLE dbo.Payment ADD VoidReason NVARCHAR(250) NULL;
GO

-- =====================================================================================================================
-- 2026-10-16 (u) Lote 77 — plantillas de exportación a contabilidad
-- ExportTemplate: formato (CSV/TXT), delimitador, formato de fecha, encabezado y columnas (JSON) por compañía y alcance (hoy BILLING). Una plantilla no se borra: se desactiva (IsActive = 0).
-- El nombre no se repite entre las activas de un alcance. EntityType EXPORT_TEMPLATE para la bitácora.
-- =====================================================================================================================
IF OBJECT_ID(N'dbo.ExportTemplate', N'U') IS NULL CREATE TABLE dbo.ExportTemplate (
    ExportTemplateId INT IDENTITY(1,1) PRIMARY KEY,
    PublicId UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_ExportTemplate_PublicId DEFAULT NEWID(),
    TenantId INT NOT NULL REFERENCES dbo.Tenant(TenantId),
    Scope VARCHAR(20) NOT NULL,
    Name NVARCHAR(80) NOT NULL,
    Format VARCHAR(3) NOT NULL CONSTRAINT CK_ExportTemplate_Format CHECK (Format IN ('CSV','TXT')),
    Delimiter NCHAR(1) NOT NULL,
    DateFormat VARCHAR(10) NOT NULL CONSTRAINT CK_ExportTemplate_DateFormat CHECK (DateFormat IN ('YYYY-MM-DD','MM/DD/YYYY','DD/MM/YYYY')),
    IncludeHeader BIT NOT NULL CONSTRAINT DF_ExportTemplate_Header DEFAULT 1,
    ColumnsJson NVARCHAR(MAX) NOT NULL,
    IsActive BIT NOT NULL CONSTRAINT DF_ExportTemplate_IsActive DEFAULT 1,
    CreatedAtUtc DATETIME2 NOT NULL CONSTRAINT DF_ExportTemplate_Created DEFAULT SYSUTCDATETIME(),
    CreatedBy INT NULL, UpdatedAtUtc DATETIME2 NULL, UpdatedBy INT NULL,
    RowVersion ROWVERSION
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_ExportTemplate_PublicId' AND object_id = OBJECT_ID('dbo.ExportTemplate')) CREATE INDEX IX_ExportTemplate_PublicId ON dbo.ExportTemplate(PublicId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_ExportTemplate_Name' AND object_id = OBJECT_ID('dbo.ExportTemplate')) CREATE UNIQUE INDEX UX_ExportTemplate_Name ON dbo.ExportTemplate(TenantId, Scope, Name) WHERE IsActive = 1;
GO
MERGE dbo.LookupCode AS t
USING (VALUES
    (N'EXPORT_TEMPLATE', N'{"es":"Plantilla de exportación","en":"Export template"}', 128)
) AS s (Code, LabelJson, Srt)
ON t.Entity = N'EntityType' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (N'EntityType', s.Code, s.LabelJson, s.Srt, 1, 1);
GO

-- =====================================================================================================================
-- 2026-10-16 (v) Lote 79 (P6) — notas de crédito
-- CreditNote / CreditNoteLine / CreditApplication; dominio de estatus CreditNoteStatus (DRAFT -> APPROVED -> APPLIED; VOID), catálogo CreditReason, EntityType CREDIT_NOTE,
-- contador CREDITNOTE (NC-#####) y permiso billing.credit (a quien ya aprueba facturación y al administrador de la compañía, también en los roles ya clonados). Solo AGREGA. Idempotente.
-- =====================================================================================================================
IF OBJECT_ID(N'dbo.CreditNote', N'U') IS NULL CREATE TABLE dbo.CreditNote (
    CreditNoteId INT IDENTITY(1,1) PRIMARY KEY,
    PublicId UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_CreditNote_PublicId DEFAULT NEWID(),
    TenantId INT NOT NULL REFERENCES dbo.Tenant(TenantId),
    CreditNumber NVARCHAR(30) NOT NULL,
    ClientId INT NOT NULL REFERENCES dbo.Client(ClientId),
    InvoiceId INT NULL REFERENCES dbo.Invoice(InvoiceId),
    ExternalInvoiceRef NVARCHAR(80) NULL,
    ReasonLookupId INT NOT NULL REFERENCES dbo.LookupCode(LookupCodeId),
    CurrencyLookupId INT NOT NULL REFERENCES dbo.LookupCode(LookupCodeId),
    StatusCodeId INT NOT NULL REFERENCES dbo.StatusCode(StatusCodeId),
    Subtotal DECIMAL(18,4) NOT NULL CONSTRAINT DF_CreditNote_Subtotal DEFAULT 0,
    TaxAmount DECIMAL(18,4) NOT NULL CONSTRAINT DF_CreditNote_Tax DEFAULT 0,
    Note NVARCHAR(500) NULL,
    ApprovedBy INT NULL, ApprovedAtUtc DATETIME2 NULL,
    CreatedAtUtc DATETIME2 NOT NULL CONSTRAINT DF_CreditNote_Created DEFAULT SYSUTCDATETIME(),
    CreatedBy INT NULL, UpdatedAtUtc DATETIME2 NULL, UpdatedBy INT NULL,
    RowVersion ROWVERSION
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_CreditNote_PublicId' AND object_id = OBJECT_ID('dbo.CreditNote')) CREATE INDEX IX_CreditNote_PublicId ON dbo.CreditNote(PublicId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_CreditNote_Number' AND object_id = OBJECT_ID('dbo.CreditNote')) CREATE UNIQUE INDEX UX_CreditNote_Number ON dbo.CreditNote(TenantId, CreditNumber);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_CreditNote_Client' AND object_id = OBJECT_ID('dbo.CreditNote')) CREATE INDEX IX_CreditNote_Client ON dbo.CreditNote(TenantId, ClientId, StatusCodeId);
GO
IF OBJECT_ID(N'dbo.CreditNoteLine', N'U') IS NULL CREATE TABLE dbo.CreditNoteLine (
    CreditNoteLineId INT IDENTITY(1,1) PRIMARY KEY,
    CreditNoteId INT NOT NULL REFERENCES dbo.CreditNote(CreditNoteId),
    InvoiceLineId INT NULL REFERENCES dbo.InvoiceLine(InvoiceLineId),
    ProductId INT NULL REFERENCES dbo.Product(ProductId),
    ChargeTypeLookupId INT NULL REFERENCES dbo.LookupCode(LookupCodeId),
    Description NVARCHAR(250) NOT NULL,
    Quantity DECIMAL(14,3) NOT NULL CONSTRAINT DF_CreditNoteLine_Qty DEFAULT 1,
    UnitAmount DECIMAL(18,4) NOT NULL,
    TaxRateId INT NULL REFERENCES dbo.TaxRate(TaxRateId),
    TaxRatePct DECIMAL(9,4) NULL,
    TaxAmount DECIMAL(18,4) NOT NULL CONSTRAINT DF_CreditNoteLine_Tax DEFAULT 0,
    IsTaxExempt BIT NOT NULL CONSTRAINT DF_CreditNoteLine_Exempt DEFAULT 0
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_CreditNoteLine_InvoiceLine' AND object_id = OBJECT_ID('dbo.CreditNoteLine')) CREATE INDEX IX_CreditNoteLine_InvoiceLine ON dbo.CreditNoteLine(InvoiceLineId) WHERE InvoiceLineId IS NOT NULL;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_CreditNoteLine_Note' AND object_id = OBJECT_ID('dbo.CreditNoteLine')) CREATE INDEX IX_CreditNoteLine_Note ON dbo.CreditNoteLine(CreditNoteId);
GO
IF OBJECT_ID(N'dbo.CreditApplication', N'U') IS NULL CREATE TABLE dbo.CreditApplication (
    CreditApplicationId INT IDENTITY(1,1) PRIMARY KEY,
    TenantId INT NOT NULL REFERENCES dbo.Tenant(TenantId),
    CreditNoteId INT NOT NULL REFERENCES dbo.CreditNote(CreditNoteId),
    InvoiceId INT NOT NULL REFERENCES dbo.Invoice(InvoiceId),
    Amount DECIMAL(18,4) NOT NULL CONSTRAINT CK_CreditApplication_Amount CHECK (Amount > 0),
    AppliedAtUtc DATETIME2 NOT NULL CONSTRAINT DF_CreditApplication_At DEFAULT SYSUTCDATETIME(),
    AppliedBy INT NULL
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_CreditApplication_Invoice' AND object_id = OBJECT_ID('dbo.CreditApplication')) CREATE INDEX IX_CreditApplication_Invoice ON dbo.CreditApplication(InvoiceId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_CreditApplication_Note' AND object_id = OBJECT_ID('dbo.CreditApplication')) CREATE INDEX IX_CreditApplication_Note ON dbo.CreditApplication(CreditNoteId);
GO

-- Dominio de estatus CreditNoteStatus y sus estatus (VOID se alcanza desde borrador o aprobada: entrada lateral permitida desde cualquier etapa)
MERGE dbo.CatalogDomain AS t
USING (SELECT N'CreditNoteStatus' AS DomainKey) AS s ON t.DomainKey = s.DomainKey
WHEN NOT MATCHED THEN
    INSERT (DomainKey, Scope, LabelJson, IsSystem, IsActive)
    VALUES (N'CreditNoteStatus', 2, N'{"es":"Estatus de la nota de crédito","en":"Credit note status"}', 1, 1);
GO
MERGE dbo.StatusCode AS t
USING (
    SELECT v.Code, v.LabelJson, v.Color, v.Srt, v.Init, k.LookupCodeId AS StageKindLookupId
    FROM (VALUES
        (N'DRAFT',    N'{"es":"Borrador","en":"Draft"}',    '#9CA3AF', 1, 1, 'PIPELINE'),
        (N'APPROVED', N'{"es":"Aprobada","en":"Approved"}', '#3B82F6', 2, 0, 'PIPELINE'),
        (N'APPLIED',  N'{"es":"Aplicada","en":"Applied"}',  '#059669', 3, 0, 'TERMINAL'),
        (N'VOID',     N'{"es":"Anulada","en":"Void"}',      '#6B7280', 4, 0, 'TERMINAL')
    ) AS v (Code, LabelJson, Color, Srt, Init, Kind)
    JOIN dbo.LookupCode k ON k.Entity = N'StageKind' AND k.InternalCode = v.Kind
) AS s
ON t.Entity = N'CreditNoteStatus' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, ColorHex, SortOrder, StageKindLookupId, IsInitial, IsActive)
    VALUES (N'CreditNoteStatus', s.Code, s.LabelJson, s.Color, s.Srt, s.StageKindLookupId, s.Init, 1);
GO

-- Catálogo de motivos de la nota de crédito
MERGE dbo.CatalogDomain AS t
USING (SELECT N'CreditReason' AS DomainKey) AS s ON t.DomainKey = s.DomainKey
WHEN NOT MATCHED THEN
    INSERT (DomainKey, Scope, LabelJson, IsSystem, IsActive)
    VALUES (N'CreditReason', 1, N'{"es":"Motivo de la nota de crédito","en":"Credit note reason"}', 1, 1);
GO
MERGE dbo.LookupCode AS t
USING (VALUES
    (N'RETURN',           N'{"es":"Devolución","en":"Return"}',                       1),
    (N'PRICE_ADJUSTMENT', N'{"es":"Ajuste de precio","en":"Price adjustment"}',       2),
    (N'SERVICE_FAILURE',  N'{"es":"Falla del servicio","en":"Service failure"}',      3),
    (N'BILLING_ERROR',    N'{"es":"Error de facturación","en":"Billing error"}',      4)
) AS s (Code, LabelJson, Srt)
ON t.Entity = N'CreditReason' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (N'CreditReason', s.Code, s.LabelJson, s.Srt, 1, 1);
GO

-- EntityType de la bitácora y del historial de estatus
MERGE dbo.LookupCode AS t
USING (VALUES
    (N'CREDIT_NOTE', N'{"es":"Nota de crédito","en":"Credit note"}', 129)
) AS s (Code, LabelJson, Srt)
ON t.Entity = N'EntityType' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (N'EntityType', s.Code, s.LabelJson, s.Srt, 1, 1);
GO

-- Contador de notas de crédito: el CHECK de los tipos de contador se vuelve a crear con CREDITNOTE
IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_NumberSequence_Kind' AND definition NOT LIKE '%CREDITNOTE%')
    ALTER TABLE dbo.NumberSequence DROP CONSTRAINT CK_NumberSequence_Kind;
GO
IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_NumberSequence_Kind')
    ALTER TABLE dbo.NumberSequence ADD CONSTRAINT CK_NumberSequence_Kind CHECK (Kind IN ('ORDER','INVOICE','PACKAGE','PACKBATCH','WORKORDER','TRIP','RECEIPT','CYCLECOUNT','CROSSDOCK','PURCHASE','RENTAL','RENTALRETURN','MANUALISSUE','MULTIADJUST','SALESORDER','BILLINVOICE','CREDITNOTE'));
GO

-- Permiso billing.credit
MERGE dbo.Permission AS t
USING (VALUES ('billing.credit', N'{"es":"Notas de crédito","en":"Credit notes"}')) AS s (Code, LabelJson)
ON t.Code = s.Code
WHEN NOT MATCHED THEN
    INSERT (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES (s.Code, (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'BILLING'), s.LabelJson, 1);
GO
-- A todo rol (plantilla y clonados) que ya aprueba facturación, y al administrador de la compañía
INSERT INTO dbo.RolePermission (RoleId, PermissionId)
SELECT DISTINCT r.RoleId, v.PermissionId
FROM dbo.Role r
JOIN dbo.Permission v ON v.Code = 'billing.credit'
WHERE (r.Name = 'TenantAdmin' OR EXISTS (
          SELECT 1 FROM dbo.RolePermission rp JOIN dbo.Permission p ON p.PermissionId = rp.PermissionId
          WHERE rp.RoleId = r.RoleId AND p.Code = 'billing.approve'))
  AND NOT EXISTS (SELECT 1 FROM dbo.RolePermission x WHERE x.RoleId = r.RoleId AND x.PermissionId = v.PermissionId);
GO

-- =====================================================================================================================
-- 2026-10-16 (w) Lote 81 (P6) — devoluciones de venta
-- SalesReturn / SalesReturnLine; dominio de estatus SalesReturnStatus (REQUESTED -> AUTHORIZED -> RECEIVED -> CREDITED; REJECTED y CANCELLED), catálogo ReturnReason, causa de daño CUSTOMER_RETURN,
-- EntityType SALES_RETURN, contador SALESRETURN (DV-#####), Tenant.SalesReturnWindowDays, ReceiptHeader.SalesReturnId, CreditNote.SalesReturnId y los permisos sales.return y sales.return.authorize.
-- Solo AGREGA. Idempotente.
-- =====================================================================================================================
IF COL_LENGTH('dbo.Tenant', 'SalesReturnWindowDays') IS NULL
    ALTER TABLE dbo.Tenant ADD SalesReturnWindowDays INT NOT NULL CONSTRAINT DF_Tenant_SalesReturnWindowDays DEFAULT 30;
GO
IF OBJECT_ID(N'dbo.SalesReturn', N'U') IS NULL CREATE TABLE dbo.SalesReturn (
    SalesReturnId INT IDENTITY(1,1) PRIMARY KEY,
    PublicId UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_SalesReturn_PublicId DEFAULT NEWID(),
    TenantId INT NOT NULL REFERENCES dbo.Tenant(TenantId),
    Number NVARCHAR(30) NOT NULL,
    SalesOrderId INT NOT NULL REFERENCES dbo.SalesOrder(SalesOrderId),
    ClientId INT NOT NULL REFERENCES dbo.Client(ClientId),
    WarehouseId INT NOT NULL REFERENCES dbo.Warehouse(WarehouseId),
    ReasonLookupId INT NOT NULL REFERENCES dbo.LookupCode(LookupCodeId),
    StatusCodeId INT NOT NULL REFERENCES dbo.StatusCode(StatusCodeId),
    Note NVARCHAR(500) NULL,
    RequestedBy INT NULL,
    RequestedAtUtc DATETIME2 NOT NULL CONSTRAINT DF_SalesReturn_Requested DEFAULT SYSUTCDATETIME(),
    OutsideWindow BIT NOT NULL CONSTRAINT DF_SalesReturn_Outside DEFAULT 0,
    AuthorizedBy INT NULL, AuthorizedAtUtc DATETIME2 NULL, AuthorizationNote NVARCHAR(500) NULL,
    ReceivedAtUtc DATETIME2 NULL,
    CreatedAtUtc DATETIME2 NOT NULL CONSTRAINT DF_SalesReturn_Created DEFAULT SYSUTCDATETIME(),
    CreatedBy INT NULL, UpdatedAtUtc DATETIME2 NULL, UpdatedBy INT NULL,
    RowVersion ROWVERSION
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_SalesReturn_PublicId' AND object_id = OBJECT_ID('dbo.SalesReturn')) CREATE INDEX IX_SalesReturn_PublicId ON dbo.SalesReturn(PublicId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_SalesReturn_Number' AND object_id = OBJECT_ID('dbo.SalesReturn')) CREATE UNIQUE INDEX UX_SalesReturn_Number ON dbo.SalesReturn(TenantId, Number);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_SalesReturn_Order' AND object_id = OBJECT_ID('dbo.SalesReturn')) CREATE INDEX IX_SalesReturn_Order ON dbo.SalesReturn(TenantId, SalesOrderId);
GO
IF OBJECT_ID(N'dbo.SalesReturnLine', N'U') IS NULL CREATE TABLE dbo.SalesReturnLine (
    SalesReturnLineId INT IDENTITY(1,1) PRIMARY KEY,
    SalesReturnId INT NOT NULL REFERENCES dbo.SalesReturn(SalesReturnId),
    SalesOrderLineId INT NOT NULL REFERENCES dbo.SalesOrderLine(SalesOrderLineId),
    ProductId INT NOT NULL REFERENCES dbo.Product(ProductId),
    QtyRequested DECIMAL(14,3) NOT NULL,
    QtyReceived DECIMAL(14,3) NOT NULL CONSTRAINT DF_SalesReturnLine_Received DEFAULT 0,
    QtyDamaged DECIMAL(14,3) NOT NULL CONSTRAINT DF_SalesReturnLine_Damaged DEFAULT 0,
    QtyCredited DECIMAL(14,3) NOT NULL CONSTRAINT DF_SalesReturnLine_Credited DEFAULT 0
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_SalesReturnLine_OrderLine' AND object_id = OBJECT_ID('dbo.SalesReturnLine')) CREATE INDEX IX_SalesReturnLine_OrderLine ON dbo.SalesReturnLine(SalesOrderLineId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_SalesReturnLine_Return' AND object_id = OBJECT_ID('dbo.SalesReturnLine')) CREATE INDEX IX_SalesReturnLine_Return ON dbo.SalesReturnLine(SalesReturnId);
GO
IF COL_LENGTH('dbo.ReceiptHeader', 'SalesReturnId') IS NULL
    ALTER TABLE dbo.ReceiptHeader ADD SalesReturnId INT NULL CONSTRAINT FK_ReceiptHeader_SalesReturn REFERENCES dbo.SalesReturn(SalesReturnId);
GO
IF COL_LENGTH('dbo.CreditNote', 'SalesReturnId') IS NULL
    ALTER TABLE dbo.CreditNote ADD SalesReturnId INT NULL CONSTRAINT FK_CreditNote_SalesReturn REFERENCES dbo.SalesReturn(SalesReturnId);
GO

-- Dominio de estatus SalesReturnStatus y sus estatus (REJECTED y CANCELLED se alcanzan desde una etapa anterior: entrada lateral permitida desde cualquier etapa)
MERGE dbo.CatalogDomain AS t
USING (SELECT N'SalesReturnStatus' AS DomainKey) AS s ON t.DomainKey = s.DomainKey
WHEN NOT MATCHED THEN
    INSERT (DomainKey, Scope, LabelJson, IsSystem, IsActive)
    VALUES (N'SalesReturnStatus', 2, N'{"es":"Estatus de la devolución de venta","en":"Sales return status"}', 1, 1);
GO
MERGE dbo.StatusCode AS t
USING (
    SELECT v.Code, v.LabelJson, v.Color, v.Srt, v.Init, k.LookupCodeId AS StageKindLookupId
    FROM (VALUES
        (N'REQUESTED',  N'{"es":"Solicitada","en":"Requested"}',   '#9CA3AF', 1, 1, 'PIPELINE'),
        (N'AUTHORIZED', N'{"es":"Autorizada","en":"Authorized"}',  '#3B82F6', 2, 0, 'PIPELINE'),
        (N'RECEIVED',   N'{"es":"Recibida","en":"Received"}',      '#F59E0B', 3, 0, 'PIPELINE'),
        (N'CREDITED',   N'{"es":"Acreditada","en":"Credited"}',    '#059669', 4, 0, 'TERMINAL'),
        (N'REJECTED',   N'{"es":"Rechazada","en":"Rejected"}',     '#EF4444', 5, 0, 'TERMINAL'),
        (N'CANCELLED',  N'{"es":"Cancelada","en":"Cancelled"}',    '#6B7280', 6, 0, 'TERMINAL')
    ) AS v (Code, LabelJson, Color, Srt, Init, Kind)
    JOIN dbo.LookupCode k ON k.Entity = N'StageKind' AND k.InternalCode = v.Kind
) AS s
ON t.Entity = N'SalesReturnStatus' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, ColorHex, SortOrder, StageKindLookupId, IsInitial, IsActive)
    VALUES (N'SalesReturnStatus', s.Code, s.LabelJson, s.Color, s.Srt, s.StageKindLookupId, s.Init, 1);
GO

-- Catálogo de motivos de la devolución
MERGE dbo.CatalogDomain AS t
USING (SELECT N'ReturnReason' AS DomainKey) AS s ON t.DomainKey = s.DomainKey
WHEN NOT MATCHED THEN
    INSERT (DomainKey, Scope, LabelJson, IsSystem, IsActive)
    VALUES (N'ReturnReason', 1, N'{"es":"Motivo de la devolución","en":"Return reason"}', 1, 1);
GO
MERGE dbo.LookupCode AS t
USING (VALUES
    (N'DAMAGED',    N'{"es":"Dañado","en":"Damaged"}',                         1),
    (N'WRONG_ITEM', N'{"es":"Equivocado","en":"Wrong item"}',                  2),
    (N'NOT_NEEDED', N'{"es":"No lo necesitaba o sobrante","en":"Not needed or surplus"}', 3),
    (N'EXPIRED',    N'{"es":"Vencido","en":"Expired"}',                        4),
    (N'OTHER',      N'{"es":"Otro","en":"Other"}',                             5)
) AS s (Code, LabelJson, Srt)
ON t.Entity = N'ReturnReason' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (N'ReturnReason', s.Code, s.LabelJson, s.Srt, 1, 1);
GO

-- Causa de daño «Devolución de cliente»
MERGE dbo.LookupCode AS t
USING (VALUES (N'CUSTOMER_RETURN', N'{"es":"Devolución de cliente","en":"Customer return"}', 5)) AS s (Code, LabelJson, Srt)
ON t.Entity = N'DamageCause' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (N'DamageCause', s.Code, s.LabelJson, s.Srt, 1, 1);
GO

-- EntityType de la bitácora y del historial de estatus
MERGE dbo.LookupCode AS t
USING (VALUES
    (N'SALES_RETURN', N'{"es":"Devolución de venta","en":"Sales return"}', 130)
) AS s (Code, LabelJson, Srt)
ON t.Entity = N'EntityType' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (N'EntityType', s.Code, s.LabelJson, s.Srt, 1, 1);
GO

-- Contador de devoluciones: el CHECK de los tipos de contador se vuelve a crear con SALESRETURN
IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_NumberSequence_Kind' AND definition NOT LIKE '%SALESRETURN%')
    ALTER TABLE dbo.NumberSequence DROP CONSTRAINT CK_NumberSequence_Kind;
GO
IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_NumberSequence_Kind')
    ALTER TABLE dbo.NumberSequence ADD CONSTRAINT CK_NumberSequence_Kind CHECK (Kind IN ('ORDER','INVOICE','PACKAGE','PACKBATCH','WORKORDER','TRIP','RECEIPT','CYCLECOUNT','CROSSDOCK','PURCHASE','RENTAL','RENTALRETURN','MANUALISSUE','MULTIADJUST','SALESORDER','BILLINVOICE','CREDITNOTE','SALESRETURN'));
GO

-- Permisos sales.return y sales.return.authorize
MERGE dbo.Permission AS t
USING (VALUES
    ('sales.return',           N'{"es":"Pedir devoluciones de venta","en":"Request sales returns"}'),
    ('sales.return.authorize', N'{"es":"Autorizar devoluciones de venta","en":"Authorize sales returns"}')
) AS s (Code, LabelJson)
ON t.Code = s.Code
WHEN NOT MATCHED THEN
    INSERT (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES (s.Code, (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'ORDERS'), s.LabelJson, 1);
GO
-- sales.return: a todo rol (plantilla y clonados) que ya crea órdenes de venta y al administrador de la compañía
INSERT INTO dbo.RolePermission (RoleId, PermissionId)
SELECT DISTINCT r.RoleId, v.PermissionId
FROM dbo.Role r
JOIN dbo.Permission v ON v.Code = 'sales.return'
WHERE (r.Name = 'TenantAdmin' OR EXISTS (
          SELECT 1 FROM dbo.RolePermission rp JOIN dbo.Permission p ON p.PermissionId = rp.PermissionId
          WHERE rp.RoleId = r.RoleId AND p.Code = 'sales.create'))
  AND NOT EXISTS (SELECT 1 FROM dbo.RolePermission x WHERE x.RoleId = r.RoleId AND x.PermissionId = v.PermissionId);
GO
-- sales.return.authorize: al administrador de la compañía y a quien ya cancela órdenes de venta (supervisión)
INSERT INTO dbo.RolePermission (RoleId, PermissionId)
SELECT DISTINCT r.RoleId, v.PermissionId
FROM dbo.Role r
JOIN dbo.Permission v ON v.Code = 'sales.return.authorize'
WHERE (r.Name = 'TenantAdmin' OR EXISTS (
          SELECT 1 FROM dbo.RolePermission rp JOIN dbo.Permission p ON p.PermissionId = rp.PermissionId
          WHERE rp.RoleId = r.RoleId AND p.Code = 'sales.cancel'))
  AND NOT EXISTS (SELECT 1 FROM dbo.RolePermission x WHERE x.RoleId = r.RoleId AND x.PermissionId = v.PermissionId);
GO

-- =====================================================================================================================
-- 2026-10-17 (x) Lote 84 (P8) — COD: cobro contra entrega y reconciliación por hojas escaneadas
-- CodCollection (ya existía en el DDL original) gana quién lo cobró, quién lo cuadró y en qué corrida; tablas CodReconcileRun / CodReconcileItem (cada corrida de reconciliación con los códigos que
-- se procesaron y su resultado); EntityType COD_COLLECTION de la bitácora. Solo AGREGA. Idempotente.
-- =====================================================================================================================
IF COL_LENGTH('dbo.CodCollection', 'CollectedBy') IS NULL
    ALTER TABLE dbo.CodCollection ADD CollectedBy INT NULL;
GO
IF COL_LENGTH('dbo.CodCollection', 'ReconciledBy') IS NULL
    ALTER TABLE dbo.CodCollection ADD ReconciledBy INT NULL;
GO
IF OBJECT_ID(N'dbo.CodReconcileRun', N'U') IS NULL CREATE TABLE dbo.CodReconcileRun (
    CodReconcileRunId INT IDENTITY(1,1) PRIMARY KEY,
    PublicId UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_CodReconcileRun_PublicId DEFAULT NEWID(),
    TenantId INT NOT NULL REFERENCES dbo.Tenant(TenantId),
    Source NVARCHAR(300) NULL,
    Total INT NOT NULL CONSTRAINT DF_CodReconcileRun_Total DEFAULT 0,
    Reconciled INT NOT NULL CONSTRAINT DF_CodReconcileRun_Reconciled DEFAULT 0,
    Issues INT NOT NULL CONSTRAINT DF_CodReconcileRun_Issues DEFAULT 0,
    CreatedAtUtc DATETIME2 NOT NULL CONSTRAINT DF_CodReconcileRun_Created DEFAULT SYSUTCDATETIME(),
    CreatedBy INT NULL
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_CodReconcileRun_PublicId' AND object_id = OBJECT_ID('dbo.CodReconcileRun')) CREATE INDEX IX_CodReconcileRun_PublicId ON dbo.CodReconcileRun(PublicId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_CodReconcileRun_Tenant' AND object_id = OBJECT_ID('dbo.CodReconcileRun')) CREATE INDEX IX_CodReconcileRun_Tenant ON dbo.CodReconcileRun(TenantId, CreatedAtUtc);
GO
IF OBJECT_ID(N'dbo.CodReconcileItem', N'U') IS NULL CREATE TABLE dbo.CodReconcileItem (
    CodReconcileItemId INT IDENTITY(1,1) PRIMARY KEY,
    CodReconcileRunId INT NOT NULL REFERENCES dbo.CodReconcileRun(CodReconcileRunId),
    Code NVARCHAR(80) NOT NULL,
    Source NVARCHAR(300) NULL,
    Result NVARCHAR(30) NOT NULL,
    TransportOrderId INT NULL REFERENCES dbo.TransportOrder(TransportOrderId),
    Amount DECIMAL(18,4) NOT NULL CONSTRAINT DF_CodReconcileItem_Amount DEFAULT 0,
    Collections INT NOT NULL CONSTRAINT DF_CodReconcileItem_Collections DEFAULT 0
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_CodReconcileItem_Run' AND object_id = OBJECT_ID('dbo.CodReconcileItem')) CREATE INDEX IX_CodReconcileItem_Run ON dbo.CodReconcileItem(CodReconcileRunId);
GO
IF COL_LENGTH('dbo.CodCollection', 'ReconcileRunId') IS NULL
    ALTER TABLE dbo.CodCollection ADD ReconcileRunId INT NULL CONSTRAINT FK_CodCollection_ReconcileRun REFERENCES dbo.CodReconcileRun(CodReconcileRunId);
GO

-- EntityType de la bitácora del cobro
MERGE dbo.LookupCode AS t
USING (VALUES
    (N'COD_COLLECTION', N'{"es":"Cobro COD","en":"COD collection"}', 140)
) AS s (Code, LabelJson, Srt)
ON t.Entity = N'EntityType' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (N'EntityType', s.Code, s.LabelJson, s.Srt, 1, 1);
GO

-- =====================================================================================================================
-- 2026-10-17 (y) Lote 86 (P8) — remesa COD al cliente
-- CodRemittanceBatch / CodRemittanceLine (ya existían en el DDL original; NetRemitted y NetAmount son columnas calculadas); comisión por omisión de la compañía (Tenant.CodDefaultCommissionPct, 8 %);
-- EntityType COD_REMITTANCE (bitácora e historial de estatus); contador CODREMIT (REM-#####). Solo AGREGA. Idempotente.
-- =====================================================================================================================
IF COL_LENGTH('dbo.Tenant', 'CodDefaultCommissionPct') IS NULL
    ALTER TABLE dbo.Tenant ADD CodDefaultCommissionPct DECIMAL(5,2) NOT NULL CONSTRAINT DF_Tenant_CodDefaultCommissionPct DEFAULT 8;
GO
MERGE dbo.LookupCode AS t
USING (VALUES
    (N'COD_REMITTANCE', N'{"es":"Remesa COD","en":"COD remittance"}', 150)
) AS s (Code, LabelJson, Srt)
ON t.Entity = N'EntityType' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (N'EntityType', s.Code, s.LabelJson, s.Srt, 1, 1);
GO
-- Contador de remesas: el CHECK de los tipos de contador se vuelve a crear con CODREMIT
IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_NumberSequence_Kind' AND definition NOT LIKE '%CODREMIT%')
    ALTER TABLE dbo.NumberSequence DROP CONSTRAINT CK_NumberSequence_Kind;
GO
IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_NumberSequence_Kind')
    ALTER TABLE dbo.NumberSequence ADD CONSTRAINT CK_NumberSequence_Kind CHECK (Kind IN ('ORDER','INVOICE','PACKAGE','PACKBATCH','WORKORDER','TRIP','RECEIPT','CYCLECOUNT','CROSSDOCK','PURCHASE','RENTAL','RENTALRETURN','MANUALISSUE','MULTIADJUST','SALESORDER','BILLINVOICE','CREDITNOTE','SALESRETURN','CODREMIT'));
GO

-- =====================================================================================================================
-- 2026-10-17 (z) Lote 88 (P12) — los dos ríos del Pulso: permisos pulse.orders (río «Paquetes en la calle») y pulse.cod (río «Dinero COD»)
-- A los roles que ya existen (plantillas y clonados, por nombre): Despachador, Facturación y Solo lectura → pulse.orders; Facturación y Solo lectura → pulse.cod; el administrador de la compañía los recibe por
-- «todos los permisos». Solo AGREGA. Idempotente.
-- =====================================================================================================================
MERGE dbo.Permission AS t
USING (VALUES
    ('pulse.orders', N'{"es":"Ver el río Paquetes en la calle del Pulso","en":"See the Packages on the street river"}'),
    ('pulse.cod',    N'{"es":"Ver el río Dinero COD del Pulso","en":"See the COD money river"}')
) AS s (Code, LabelJson)
ON t.Code = s.Code
WHEN NOT MATCHED THEN
    INSERT (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES (s.Code, (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'PULSE'), s.LabelJson, 1);
GO
INSERT INTO dbo.RolePermission (RoleId, PermissionId)
SELECT DISTINCT r.RoleId, p.PermissionId
FROM dbo.Role r
JOIN dbo.Permission p ON (p.Code = 'pulse.orders' AND r.Name IN ('TenantAdmin', 'Dispatcher', 'Billing', 'ReadOnly'))
                      OR (p.Code = 'pulse.cod' AND r.Name IN ('TenantAdmin', 'Billing', 'ReadOnly'))
WHERE NOT EXISTS (SELECT 1 FROM dbo.RolePermission x WHERE x.RoleId = r.RoleId AND x.PermissionId = p.PermissionId);
GO

-- =====================================================================================================================
-- 2026-10-17 (aa) Lote 90 (P12) — fotos diarias de indicadores
-- KpiDailySnapshot ya existía en el DDL original; aquí se siembran las claves de indicador (dominio KpiKey) que guarda el trabajo KPI_SNAPSHOT (órdenes por etapa y dinero COD). El trabajo mismo lo crea el ejecutor de
-- trabajos programados con su horario de fábrica (23:55). Solo AGREGA. Idempotente.
-- =====================================================================================================================
MERGE dbo.LookupCode AS t
USING (VALUES
    (N'ORDERS_CREATED',        N'{"es":"Órdenes nuevas del día","en":"New orders of the day"}',               10),
    (N'ORDERS_IN_WAREHOUSE',   N'{"es":"Órdenes en almacén","en":"Orders in warehouse"}',                     11),
    (N'ORDERS_UNASSIGNED',     N'{"es":"Órdenes sin chofer","en":"Orders without a driver"}',                 12),
    (N'ORDERS_ON_ROUTE',       N'{"es":"Órdenes en ruta","en":"Orders on route"}',                            13),
    (N'ORDERS_DELIVERED',      N'{"es":"Órdenes entregadas del día","en":"Orders delivered in the day"}',     14),
    (N'ORDERS_OPEN',           N'{"es":"Órdenes abiertas","en":"Open orders"}',                               15),
    (N'COD_TO_COLLECT',        N'{"es":"COD por cobrar","en":"COD to collect"}',                              16),
    (N'COD_COLLECTED',         N'{"es":"COD cobrado sin cuadrar","en":"COD collected, not reconciled"}',      17),
    (N'COD_RECONCILED',        N'{"es":"COD cuadrado sin remesa","en":"COD reconciled, no remittance"}',      18),
    (N'COD_REMITTANCE_READY',  N'{"es":"Remesas listas (neto)","en":"Remittances ready (net)"}',              19)
) AS s (Code, LabelJson, Srt)
ON t.Entity = N'KpiKey' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (N'KpiKey', s.Code, s.LabelJson, s.Srt, 1, 1);
GO

-- =====================================================================================================================
-- 2026-10-17 (ab) Lote 91 (P12) — «Actividad reciente» para Operación y Contabilidad
-- Catálogo ActivityEventType de las pestañas Operación (órdenes y rutas) y Contabilidad (facturación y COD); el almacén ya tenía el suyo en el seed original. Qué transición produce cada
-- evento vive en código (OperationsActivityProvider, BillingActivityProvider, CodActivityProvider). Solo AGREGA. Idempotente.
-- =====================================================================================================================
MERGE dbo.LookupCode AS t
USING (
    SELECT v.Code, N'{"es":"' + v.Es + N'","en":"' + v.En + N'"}' AS LabelJson,
           N'{"module":"' + v.Module + N'","mandatory":' + CASE v.Mandatory WHEN 1 THEN N'true' ELSE N'false' END
             + N',"defaultOn":' + CASE v.DefaultOn WHEN 1 THEN N'true' ELSE N'false' END + N'}' AS ExtraJson,
           v.Srt
    FROM (VALUES
    (N'ORDER_DELIVERED', N'Orden entregada', N'Order delivered', N'OPERATIONS', 0, 1, 101),
    (N'ORDER_FAILED', N'Orden fallida', N'Order failed', N'OPERATIONS', 1, 1, 102),
    (N'ORDER_CANCELLED', N'Orden cancelada', N'Order cancelled', N'OPERATIONS', 1, 1, 103),
    (N'ORDER_ON_HOLD', N'Orden en pausa', N'Order on hold', N'OPERATIONS', 0, 1, 104),
    (N'TRIP_DISPATCHED', N'Ruta despachada', N'Trip dispatched', N'OPERATIONS', 0, 1, 105),
    (N'TRIP_COMPLETED', N'Ruta completada', N'Trip completed', N'OPERATIONS', 0, 1, 106),
    (N'TRIP_CANCELLED', N'Ruta cancelada', N'Trip cancelled', N'OPERATIONS', 1, 1, 107),
    (N'INVOICE_ISSUED', N'Factura emitida', N'Invoice issued', N'ACCOUNTING', 0, 1, 201),
    (N'INVOICE_PAID', N'Factura pagada', N'Invoice paid', N'ACCOUNTING', 0, 1, 202),
    (N'INVOICE_OVERDUE', N'Factura vencida', N'Invoice overdue', N'ACCOUNTING', 1, 1, 203),
    (N'INVOICE_VOIDED', N'Factura anulada', N'Invoice voided', N'ACCOUNTING', 1, 1, 204),
    (N'PAYMENT_RECORDED', N'Pago registrado', N'Payment recorded', N'ACCOUNTING', 0, 1, 205),
    (N'PAYMENT_VOIDED', N'Pago anulado', N'Payment voided', N'ACCOUNTING', 1, 1, 206),
    (N'BILLING_RUN_APPROVED', N'Corrida de facturación aprobada', N'Billing run approved', N'ACCOUNTING', 1, 1, 207),
    (N'COD_COLLECTED', N'Cobro COD registrado', N'COD collection recorded', N'ACCOUNTING', 0, 1, 211),
    (N'COD_RECONCILED', N'Cobro COD cuadrado', N'COD collection reconciled', N'ACCOUNTING', 0, 1, 212),
    (N'COD_REMITTANCE_APPROVED', N'Remesa COD aprobada', N'COD remittance approved', N'ACCOUNTING', 1, 1, 213),
    (N'COD_REMITTED', N'Remesa COD remitida', N'COD remittance sent', N'ACCOUNTING', 1, 1, 214)
    ) v(Code, Es, En, Module, Mandatory, DefaultOn, Srt)
) AS s ON t.Entity = N'ActivityEventType' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, ExtraJson, SortOrder, IsSystem, IsActive)
    VALUES (N'ActivityEventType', s.Code, s.LabelJson, s.ExtraJson, s.Srt, 1, 1);
GO

-- =====================================================================================================================
-- 2026-10-17 (ac) Lote 92 (P12) — informes programados por correo
-- ReportDefinition ya traía ScheduleCron y DeliveryEmails; se agregan el período que se envía y el resultado del último envío. El trabajo REPORT_DELIVERY se registra solo (trabajos programados).
-- Solo AGREGA. Idempotente.
-- =====================================================================================================================
IF COL_LENGTH('dbo.ReportDefinition', 'DeliveryRangeMode') IS NULL
    ALTER TABLE dbo.ReportDefinition ADD DeliveryRangeMode NVARCHAR(20) NULL;
GO
IF COL_LENGTH('dbo.ReportDefinition', 'LastDeliveryUtc') IS NULL
    ALTER TABLE dbo.ReportDefinition ADD LastDeliveryUtc DATETIME2 NULL;
GO
IF COL_LENGTH('dbo.ReportDefinition', 'LastDeliveryStatus') IS NULL
    ALTER TABLE dbo.ReportDefinition ADD LastDeliveryStatus NVARCHAR(20) NULL;
GO
IF COL_LENGTH('dbo.ReportDefinition', 'LastDeliveryMessage') IS NULL
    ALTER TABLE dbo.ReportDefinition ADD LastDeliveryMessage NVARCHAR(400) NULL;
GO

-- =====================================================================================================================
-- 2026-10-17 (ad) Lote 93 (P9) — intentos de entrega
-- Tabla DeliveryAttempt (una fila por intento de entrega de una orden: número, chofer, resultado y razón de fallo); es la fuente de verdad de la liquidación a choferes. Un intento no se borra: se anula
-- (IsActive 0, con motivo). EntityType DELIVERY_ATTEMPT para la bitácora. Solo AGREGA. Idempotente.
-- =====================================================================================================================
IF OBJECT_ID(N'dbo.DeliveryAttempt', N'U') IS NULL CREATE TABLE dbo.DeliveryAttempt (
    DeliveryAttemptId INT IDENTITY(1,1) PRIMARY KEY,
    PublicId UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_DeliveryAttempt_PublicId DEFAULT NEWID(),
    TenantId INT NOT NULL REFERENCES dbo.Tenant(TenantId),
    TransportOrderId INT NOT NULL REFERENCES dbo.TransportOrder(TransportOrderId),
    AttemptNumber INT NOT NULL,
    DriverId INT NULL REFERENCES dbo.Driver(DriverId),
    TripId INT NULL REFERENCES dbo.Trip(TripId),
    AttemptedAtUtc DATETIME2 NOT NULL,
    Delivered BIT NOT NULL,
    FailureReasonLookupId INT NULL REFERENCES dbo.LookupCode(LookupCodeId),
    Notes NVARCHAR(400) NULL,
    Source NVARCHAR(20) NOT NULL,
    RecordedBy INT NULL,
    IsActive BIT NOT NULL CONSTRAINT DF_DeliveryAttempt_IsActive DEFAULT 1,
    VoidedAtUtc DATETIME2 NULL,
    VoidedBy INT NULL,
    VoidReason NVARCHAR(400) NULL,
    SettledRunId INT NULL,
    CreatedAtUtc DATETIME2 NOT NULL CONSTRAINT DF_DeliveryAttempt_Created DEFAULT SYSUTCDATETIME(),
    CONSTRAINT CK_DeliveryAttempt_Number CHECK (AttemptNumber >= 1)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_DeliveryAttempt_PublicId' AND object_id = OBJECT_ID('dbo.DeliveryAttempt')) CREATE UNIQUE INDEX IX_DeliveryAttempt_PublicId ON dbo.DeliveryAttempt(PublicId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_DeliveryAttempt_Order_Number' AND object_id = OBJECT_ID('dbo.DeliveryAttempt')) CREATE UNIQUE INDEX UX_DeliveryAttempt_Order_Number ON dbo.DeliveryAttempt(TransportOrderId, AttemptNumber) WHERE IsActive = 1;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_DeliveryAttempt_Order' AND object_id = OBJECT_ID('dbo.DeliveryAttempt')) CREATE INDEX IX_DeliveryAttempt_Order ON dbo.DeliveryAttempt(TransportOrderId, AttemptNumber);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_DeliveryAttempt_Driver' AND object_id = OBJECT_ID('dbo.DeliveryAttempt')) CREATE INDEX IX_DeliveryAttempt_Driver ON dbo.DeliveryAttempt(TenantId, DriverId, AttemptedAtUtc);
GO
MERGE dbo.LookupCode AS t
USING (VALUES
    (N'DELIVERY_ATTEMPT', N'{"es":"Intento de entrega","en":"Delivery attempt"}', 160)
) AS s (Code, LabelJson, Srt)
ON t.Entity = N'EntityType' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (N'EntityType', s.Code, s.LabelJson, s.Srt, 1, 1);
GO

-- =====================================================================================================================
-- 2026-10-17 (ae) Lote 94 (P9) — liquidación a choferes
-- Tablas nuevas DriverSettlementRun / DriverSettlementLine (el DDL original trae CarrierSettlement / SettlementLine, otro diseño; no se tocan). DeliveryAttempt.SettledRunId y DriverTrip.SettlementRunId
-- reservan lo que una corrida ya pagó. Dominio de estatus DriverSettlementStatus (GENERATED, REVIEWED, APPROVED, EXPORTED, CANCELLED), EntityType DRIVER_SETTLEMENT, contador DRIVERSETTLE (LIQ-#####) y
-- permisos driverpay.approve y driverpay.export (a TenantAdmin). Solo AGREGA. Idempotente.
-- =====================================================================================================================
IF OBJECT_ID(N'dbo.DriverSettlementRun', N'U') IS NULL CREATE TABLE dbo.DriverSettlementRun (
    DriverSettlementRunId INT IDENTITY(1,1) PRIMARY KEY,
    PublicId UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_DriverSettlementRun_PublicId DEFAULT NEWID(),
    TenantId INT NOT NULL REFERENCES dbo.Tenant(TenantId),
    Number NVARCHAR(40) NOT NULL,
    DriverId INT NULL REFERENCES dbo.Driver(DriverId),
    PeriodStart DATE NOT NULL,
    PeriodEnd DATE NOT NULL,
    StatusCodeId INT NOT NULL REFERENCES dbo.StatusCode(StatusCodeId),
    PayoutFormulaCode NVARCHAR(40) NOT NULL,
    CurrencyLookupId INT NOT NULL REFERENCES dbo.LookupCode(LookupCodeId),
    LineCount INT NOT NULL CONSTRAINT DF_DriverSettlementRun_LineCount DEFAULT 0,
    TotalAmount DECIMAL(18,4) NOT NULL CONSTRAINT DF_DriverSettlementRun_Total DEFAULT 0,
    SkippedNoDriver INT NOT NULL CONSTRAINT DF_DriverSettlementRun_Skipped DEFAULT 0,
    Note NVARCHAR(500) NULL,
    GeneratedAtUtc DATETIME2 NOT NULL CONSTRAINT DF_DriverSettlementRun_Generated DEFAULT SYSUTCDATETIME(),
    GeneratedBy INT NULL,
    ReviewedBy INT NULL, ReviewedAtUtc DATETIME2 NULL,
    ApprovedBy INT NULL, ApprovedAtUtc DATETIME2 NULL,
    ExportedBy INT NULL, ExportedAtUtc DATETIME2 NULL,
    RowVersion ROWVERSION NOT NULL,
    CONSTRAINT CK_DriverSettlementRun_Period CHECK (PeriodEnd >= PeriodStart)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_DriverSettlementRun_PublicId' AND object_id = OBJECT_ID('dbo.DriverSettlementRun')) CREATE INDEX IX_DriverSettlementRun_PublicId ON dbo.DriverSettlementRun(PublicId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UQ_DriverSettlementRun_Number' AND object_id = OBJECT_ID('dbo.DriverSettlementRun')) CREATE UNIQUE INDEX UQ_DriverSettlementRun_Number ON dbo.DriverSettlementRun(TenantId, Number);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_DriverSettlementRun_Status' AND object_id = OBJECT_ID('dbo.DriverSettlementRun')) CREATE INDEX IX_DriverSettlementRun_Status ON dbo.DriverSettlementRun(TenantId, StatusCodeId);
GO
IF OBJECT_ID(N'dbo.DriverSettlementLine', N'U') IS NULL CREATE TABLE dbo.DriverSettlementLine (
    DriverSettlementLineId INT IDENTITY(1,1) PRIMARY KEY,
    TenantId INT NOT NULL REFERENCES dbo.Tenant(TenantId),
    DriverSettlementRunId INT NOT NULL REFERENCES dbo.DriverSettlementRun(DriverSettlementRunId),
    DriverId INT NOT NULL REFERENCES dbo.Driver(DriverId),
    Kind NVARCHAR(20) NOT NULL,
    ServiceDate DATE NOT NULL,
    TransportOrderId INT NULL REFERENCES dbo.TransportOrder(TransportOrderId),
    DriverTripId INT NULL REFERENCES dbo.DriverTrip(DriverTripId),
    Description NVARCHAR(250) NOT NULL,
    AttemptCount INT NOT NULL CONSTRAINT DF_DriverSettlementLine_Attempts DEFAULT 0,
    BreakdownJson NVARCHAR(2000) NULL,
    RateMissing BIT NOT NULL CONSTRAINT DF_DriverSettlementLine_RateMissing DEFAULT 0,
    CalculatedAmount DECIMAL(18,4) NOT NULL,
    Amount DECIMAL(18,4) NOT NULL,
    AdjustmentNote NVARCHAR(250) NULL,
    AdjustedBy INT NULL,
    AdjustedAtUtc DATETIME2 NULL,
    CONSTRAINT CK_DriverSettlementLine_Kind CHECK (Kind IN ('DELIVERY','TRIP'))
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_DriverSettlementLine_Run' AND object_id = OBJECT_ID('dbo.DriverSettlementLine')) CREATE INDEX IX_DriverSettlementLine_Run ON dbo.DriverSettlementLine(DriverSettlementRunId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'FK_DeliveryAttempt_SettledRun')
    ALTER TABLE dbo.DeliveryAttempt ADD CONSTRAINT FK_DeliveryAttempt_SettledRun FOREIGN KEY (SettledRunId) REFERENCES dbo.DriverSettlementRun(DriverSettlementRunId);
GO
IF COL_LENGTH('dbo.DriverTrip', 'SettlementRunId') IS NULL
    ALTER TABLE dbo.DriverTrip ADD SettlementRunId INT NULL CONSTRAINT FK_DriverTrip_SettlementRun REFERENCES dbo.DriverSettlementRun(DriverSettlementRunId);
GO

-- Dominio de estatus DriverSettlementStatus y sus estatus
MERGE dbo.CatalogDomain AS t
USING (SELECT N'DriverSettlementStatus' AS DomainKey) AS s ON t.DomainKey = s.DomainKey
WHEN NOT MATCHED THEN
    INSERT (DomainKey, Scope, LabelJson, IsSystem, IsActive)
    VALUES (N'DriverSettlementStatus', 2, N'{"es":"Estatus de la liquidación a choferes","en":"Driver settlement status"}', 1, 1);
GO
MERGE dbo.StatusCode AS t
USING (
    SELECT v.Code, v.LabelJson, v.Color, v.Srt, v.Init, k.LookupCodeId AS StageKindLookupId
    FROM (VALUES
        (N'GENERATED', N'{"es":"Generada","en":"Generated"}',  '#9CA3AF', 1, 1, 'PIPELINE'),
        (N'REVIEWED',  N'{"es":"Revisada","en":"Reviewed"}',   '#F59E0B', 2, 0, 'PIPELINE'),
        (N'APPROVED',  N'{"es":"Aprobada","en":"Approved"}',   '#3B82F6', 3, 0, 'PIPELINE'),
        (N'EXPORTED',  N'{"es":"Exportada","en":"Exported"}',  '#059669', 4, 0, 'TERMINAL'),
        (N'CANCELLED', N'{"es":"Cancelada","en":"Cancelled"}', '#6B7280', 5, 0, 'TERMINAL')
    ) AS v (Code, LabelJson, Color, Srt, Init, Kind)
    JOIN dbo.LookupCode k ON k.Entity = N'StageKind' AND k.InternalCode = v.Kind
) AS s
ON t.Entity = N'DriverSettlementStatus' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, ColorHex, SortOrder, StageKindLookupId, IsInitial, IsActive)
    VALUES (N'DriverSettlementStatus', s.Code, s.LabelJson, s.Color, s.Srt, s.StageKindLookupId, s.Init, 1);
GO

-- EntityType de la bitácora y del historial de estatus
MERGE dbo.LookupCode AS t
USING (VALUES
    (N'DRIVER_SETTLEMENT', N'{"es":"Liquidación a choferes","en":"Driver settlement"}', 170)
) AS s (Code, LabelJson, Srt)
ON t.Entity = N'EntityType' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (N'EntityType', s.Code, s.LabelJson, s.Srt, 1, 1);
GO

-- Contador de liquidaciones: el CHECK de los tipos de contador se vuelve a crear con DRIVERSETTLE
IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_NumberSequence_Kind' AND definition NOT LIKE '%DRIVERSETTLE%')
    ALTER TABLE dbo.NumberSequence DROP CONSTRAINT CK_NumberSequence_Kind;
GO
IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_NumberSequence_Kind')
    ALTER TABLE dbo.NumberSequence ADD CONSTRAINT CK_NumberSequence_Kind CHECK (Kind IN ('ORDER','INVOICE','PACKAGE','PACKBATCH','WORKORDER','TRIP','RECEIPT','CYCLECOUNT','CROSSDOCK','PURCHASE','RENTAL','RENTALRETURN','MANUALISSUE','MULTIADJUST','SALESORDER','BILLINVOICE','CREDITNOTE','SALESRETURN','CODREMIT','DRIVERSETTLE'));
GO

-- Permisos driverpay.approve y driverpay.export (al administrador de la compañía, plantilla y clonados)
MERGE dbo.Permission AS t
USING (VALUES
    ('driverpay.approve', N'{"es":"Aprobar liquidaciones a choferes","en":"Approve driver settlements"}'),
    ('driverpay.export',  N'{"es":"Exportar liquidaciones a choferes","en":"Export driver settlements"}')
) AS s (Code, LabelJson)
ON t.Code = s.Code
WHEN NOT MATCHED THEN
    INSERT (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES (s.Code, (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'FLEET'), s.LabelJson, 1);
GO
INSERT INTO dbo.RolePermission (RoleId, PermissionId)
SELECT DISTINCT r.RoleId, p.PermissionId
FROM dbo.Role r
JOIN dbo.Permission p ON p.Code IN ('driverpay.approve', 'driverpay.export') AND r.Name = 'TenantAdmin'
WHERE NOT EXISTS (SELECT 1 FROM dbo.RolePermission x WHERE x.RoleId = r.RoleId AND x.PermissionId = p.PermissionId);
GO

-- =====================================================================================================================
-- 2026-10-17 (af) Lote 97 (P10) — número de conduce (waybill number)
-- TransportOrder.WaybillNumber: el identificador ÚNICO de cada orden de entrega en la compañía (CND-#######), que usan el cliente y el consignatario. Lo genera Teikem al crear la orden (contador WAYBILL por
-- compañía). Las órdenes que ya existen lo reciben aquí, en orden de creación (por compañía), y el contador queda en el siguiente. Índice único entre las órdenes activas. Solo AGREGA. Idempotente.
-- =====================================================================================================================
IF COL_LENGTH('dbo.TransportOrder', 'WaybillNumber') IS NULL
    ALTER TABLE dbo.TransportOrder ADD WaybillNumber NVARCHAR(40) NULL;
GO
-- el contador: el CHECK de los tipos de contador se vuelve a crear con WAYBILL
IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_NumberSequence_Kind' AND definition NOT LIKE '%WAYBILL%')
    ALTER TABLE dbo.NumberSequence DROP CONSTRAINT CK_NumberSequence_Kind;
GO
IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_NumberSequence_Kind')
    ALTER TABLE dbo.NumberSequence ADD CONSTRAINT CK_NumberSequence_Kind CHECK (Kind IN ('ORDER','INVOICE','PACKAGE','PACKBATCH','WORKORDER','TRIP','RECEIPT','CYCLECOUNT','CROSSDOCK','PURCHASE','RENTAL','RENTALRETURN','MANUALISSUE','MULTIADJUST','SALESORDER','BILLINVOICE','CREDITNOTE','SALESRETURN','CODREMIT','DRIVERSETTLE','WAYBILL'));
GO
-- las órdenes existentes (incluidas las dadas de baja: su número no se reutiliza) reciben su conduce en orden de creación
IF EXISTS (SELECT 1 FROM dbo.TransportOrder WHERE WaybillNumber IS NULL)
BEGIN
    ;WITH base AS (
        SELECT o.TransportOrderId,
               COALESCE((SELECT MAX(TRY_CAST(SUBSTRING(x.WaybillNumber, 5, 20) AS BIGINT)) FROM dbo.TransportOrder x WHERE x.TenantId = o.TenantId AND x.WaybillNumber LIKE 'CND-%'), 0) AS MaxDone,
               ROW_NUMBER() OVER (PARTITION BY o.TenantId ORDER BY o.TransportOrderId) AS Rn
        FROM dbo.TransportOrder o WHERE o.WaybillNumber IS NULL
    )
    UPDATE o SET WaybillNumber = 'CND-' + RIGHT('0000000' + CAST(b.MaxDone + b.Rn AS VARCHAR(20)), 7)
    FROM dbo.TransportOrder o JOIN base b ON b.TransportOrderId = o.TransportOrderId;
END
GO
-- el contador de cada compañía queda en el siguiente número libre
MERGE dbo.NumberSequence AS t
USING (SELECT TenantId, MAX(TRY_CAST(SUBSTRING(WaybillNumber, 5, 20) AS BIGINT)) + 1 AS NextValue FROM dbo.TransportOrder WHERE WaybillNumber LIKE 'CND-%' GROUP BY TenantId) AS s
ON t.TenantId = s.TenantId AND t.Kind = 'WAYBILL' AND t.ClientId IS NULL
WHEN MATCHED AND t.NextValue < s.NextValue THEN UPDATE SET NextValue = s.NextValue
WHEN NOT MATCHED THEN INSERT (TenantId, Kind, ClientId, NextValue) VALUES (s.TenantId, 'WAYBILL', NULL, s.NextValue);
GO
IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('dbo.TransportOrder') AND name = 'WaybillNumber' AND is_nullable = 1)
    ALTER TABLE dbo.TransportOrder ALTER COLUMN WaybillNumber NVARCHAR(40) NOT NULL;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_Order_Waybill' AND object_id = OBJECT_ID('dbo.TransportOrder'))
    CREATE UNIQUE INDEX UX_Order_Waybill ON dbo.TransportOrder(TenantId, WaybillNumber) WHERE IsActive = 1;
GO

-- =====================================================================================================================
-- 2026-10-17 (ag) Lote 98 (P10) — avisos al cliente
-- ClientNotificationSetting (qué avisos y por qué canal los quiere cada cliente: lo decide la compañía; sin fila = apagado), ClientNotificationEvent (los hechos que se avisan, solo de clientes con el aviso encendido),
-- ClientNotification (el resumen que se manda y que ve el portal del cliente) y ClientNotificationDelivery (cada envío por canal y destinatario, con su resultado y reintentos). EntityType de la configuración para la
-- bitácora. Solo AGREGA. Idempotente.
-- =====================================================================================================================
IF OBJECT_ID(N'dbo.ClientNotificationSetting', N'U') IS NULL CREATE TABLE dbo.ClientNotificationSetting (
    ClientNotificationSettingId INT IDENTITY(1,1) PRIMARY KEY,
    TenantId INT NOT NULL REFERENCES dbo.Tenant(TenantId),
    ClientId INT NOT NULL REFERENCES dbo.Client(ClientId),
    Kind NVARCHAR(30) NOT NULL,
    EmailEnabled BIT NOT NULL CONSTRAINT DF_ClientNotificationSetting_Email DEFAULT 0,
    AppEnabled BIT NOT NULL CONSTRAINT DF_ClientNotificationSetting_App DEFAULT 0,
    SmsEnabled BIT NOT NULL CONSTRAINT DF_ClientNotificationSetting_Sms DEFAULT 0,
    ExtraEmails NVARCHAR(400) NULL,
    ExtraPhones NVARCHAR(400) NULL,
    UpdatedAtUtc DATETIME2 NOT NULL CONSTRAINT DF_ClientNotificationSetting_Updated DEFAULT SYSUTCDATETIME(),
    UpdatedBy INT NULL,
    CONSTRAINT CK_ClientNotificationSetting_Kind CHECK (Kind IN ('PICKED_UP','OUT_FOR_DELIVERY','DELIVERED','COD_PROCESSED','INVOICE_ISSUED'))
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UQ_ClientNotificationSetting' AND object_id = OBJECT_ID('dbo.ClientNotificationSetting')) CREATE UNIQUE INDEX UQ_ClientNotificationSetting ON dbo.ClientNotificationSetting(TenantId, ClientId, Kind);
GO
IF OBJECT_ID(N'dbo.ClientNotification', N'U') IS NULL CREATE TABLE dbo.ClientNotification (
    ClientNotificationId BIGINT IDENTITY(1,1) PRIMARY KEY,
    PublicId UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_ClientNotification_PublicId DEFAULT NEWID(),
    TenantId INT NOT NULL REFERENCES dbo.Tenant(TenantId),
    ClientId INT NOT NULL REFERENCES dbo.Client(ClientId),
    Kind NVARCHAR(30) NOT NULL,
    Subject NVARCHAR(200) NOT NULL,
    BodyText NVARCHAR(2000) NOT NULL,
    SummaryJson NVARCHAR(1000) NULL,
    InPortal BIT NOT NULL CONSTRAINT DF_ClientNotification_InPortal DEFAULT 0,
    CreatedAtUtc DATETIME2 NOT NULL CONSTRAINT DF_ClientNotification_Created DEFAULT SYSUTCDATETIME()
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_ClientNotification_Client' AND object_id = OBJECT_ID('dbo.ClientNotification')) CREATE INDEX IX_ClientNotification_Client ON dbo.ClientNotification(TenantId, ClientId, CreatedAtUtc DESC);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_ClientNotification_PublicId' AND object_id = OBJECT_ID('dbo.ClientNotification')) CREATE UNIQUE INDEX IX_ClientNotification_PublicId ON dbo.ClientNotification(PublicId);
GO
IF OBJECT_ID(N'dbo.ClientNotificationEvent', N'U') IS NULL CREATE TABLE dbo.ClientNotificationEvent (
    ClientNotificationEventId BIGINT IDENTITY(1,1) PRIMARY KEY,
    TenantId INT NOT NULL REFERENCES dbo.Tenant(TenantId),
    ClientId INT NOT NULL REFERENCES dbo.Client(ClientId),
    Kind NVARCHAR(30) NOT NULL,
    TransportOrderId INT NULL REFERENCES dbo.TransportOrder(TransportOrderId),
    TripId INT NULL REFERENCES dbo.Trip(TripId),
    RefId INT NULL,
    Pieces INT NOT NULL CONSTRAINT DF_ClientNotificationEvent_Pieces DEFAULT 0,
    OccurredAtUtc DATETIME2 NOT NULL CONSTRAINT DF_ClientNotificationEvent_Occurred DEFAULT SYSUTCDATETIME(),
    NotificationId BIGINT NULL REFERENCES dbo.ClientNotification(ClientNotificationId)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_ClientNotificationEvent_Pending' AND object_id = OBJECT_ID('dbo.ClientNotificationEvent')) CREATE INDEX IX_ClientNotificationEvent_Pending ON dbo.ClientNotificationEvent(TenantId, ClientId, Kind) WHERE NotificationId IS NULL;
GO
IF OBJECT_ID(N'dbo.ClientNotificationDelivery', N'U') IS NULL CREATE TABLE dbo.ClientNotificationDelivery (
    ClientNotificationDeliveryId BIGINT IDENTITY(1,1) PRIMARY KEY,
    TenantId INT NOT NULL REFERENCES dbo.Tenant(TenantId),
    ClientNotificationId BIGINT NOT NULL REFERENCES dbo.ClientNotification(ClientNotificationId),
    Channel NVARCHAR(10) NOT NULL,
    Recipient NVARCHAR(200) NOT NULL,
    Status NVARCHAR(10) NOT NULL,
    Message NVARCHAR(400) NULL,
    Attempts INT NOT NULL CONSTRAINT DF_ClientNotificationDelivery_Attempts DEFAULT 0,
    NextAttemptUtc DATETIME2 NULL,
    SentAtUtc DATETIME2 NULL,
    CONSTRAINT CK_ClientNotificationDelivery_Status CHECK (Status IN ('PENDING','SENT','SKIPPED','FAILED'))
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_ClientNotificationDelivery_Notification' AND object_id = OBJECT_ID('dbo.ClientNotificationDelivery')) CREATE INDEX IX_ClientNotificationDelivery_Notification ON dbo.ClientNotificationDelivery(ClientNotificationId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_ClientNotificationDelivery_Pending' AND object_id = OBJECT_ID('dbo.ClientNotificationDelivery')) CREATE INDEX IX_ClientNotificationDelivery_Pending ON dbo.ClientNotificationDelivery(TenantId, NextAttemptUtc) WHERE Status = 'PENDING';
GO
MERGE dbo.LookupCode AS t
USING (VALUES
    (N'CLIENT_NOTIFICATION_SETTING', N'{"es":"Avisos del cliente","en":"Client notifications"}', 180)
) AS s (Code, LabelJson, Srt)
ON t.Entity = N'EntityType' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (N'EntityType', s.Code, s.LabelJson, s.Srt, 1, 1);
GO


-- =====================================================================================================================
-- (ah) 2026-10-17 — Lote 99: aceptación del documento legal único («Política de privacidad y términos de uso»). Tabla global por usuario (sin TenantId):
-- quién aceptó qué versión, cuándo y desde dónde. Al cambiar la versión vigente en el código, todos vuelven a aceptar; los usuarios existentes (sin filas) aceptan en su siguiente ingreso.
-- =====================================================================================================================
IF OBJECT_ID(N'dbo.LegalAcceptance', N'U') IS NULL CREATE TABLE dbo.LegalAcceptance (
    LegalAcceptanceId BIGINT IDENTITY(1,1) PRIMARY KEY,
    UserId INT NOT NULL REFERENCES dbo.AspNetUsers(Id),
    Version NVARCHAR(20) NOT NULL,
    Lang NVARCHAR(5) NOT NULL CONSTRAINT DF_LegalAcceptance_Lang DEFAULT N'es',
    IpAddress NVARCHAR(64) NULL,
    UserAgent NVARCHAR(400) NULL,
    AcceptedAtUtc DATETIME2 NOT NULL CONSTRAINT DF_LegalAcceptance_Accepted DEFAULT SYSUTCDATETIME()
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_LegalAcceptance_User' AND object_id = OBJECT_ID('dbo.LegalAcceptance')) CREATE INDEX IX_LegalAcceptance_User ON dbo.LegalAcceptance(UserId, Version);
GO

-- =====================================================================================================================
-- (ai) 2026-10-17 — Lote 100: bloqueo de cuenta con espera que crece (1, 5, 15 y 60 min). LockoutLevel = cuántos bloqueos seguidos lleva la cuenta;
-- LockoutLevelAtUtc = cuándo fue el último (pasadas 24 horas sin otro bloqueo se empieza de nuevo).
-- =====================================================================================================================
IF COL_LENGTH('dbo.AspNetUsers', 'LockoutLevel') IS NULL
    ALTER TABLE dbo.AspNetUsers ADD LockoutLevel INT NOT NULL CONSTRAINT DF_AspNetUsers_LockoutLevel DEFAULT 0;
GO
IF COL_LENGTH('dbo.AspNetUsers', 'LockoutLevelAtUtc') IS NULL
    ALTER TABLE dbo.AspNetUsers ADD LockoutLevelAtUtc DATETIME2 NULL;
GO

-- =====================================================================================================================
-- (aj) 2026-10-17 — Lote 100: computadoras de confianza. Una computadora que no se reconoce se confirma por correo y queda de confianza 30 días sin uso. Solo el resumen (SHA-256)
-- de la marca secreta del navegador y del enlace del correo; tabla global por usuario (sin TenantId).
-- =====================================================================================================================
IF OBJECT_ID(N'dbo.TrustedBrowser', N'U') IS NULL CREATE TABLE dbo.TrustedBrowser (
    TrustedBrowserId BIGINT IDENTITY(1,1) PRIMARY KEY,
    PublicId UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_TrustedBrowser_PublicId DEFAULT NEWID(),
    UserId INT NOT NULL REFERENCES dbo.AspNetUsers(Id),
    TokenHash NVARCHAR(64) NOT NULL,
    ConfirmHash NVARCHAR(64) NULL,
    LinkExpiresAtUtc DATETIME2 NULL,
    EmailSentAtUtc DATETIME2 NULL,
    Label NVARCHAR(80) NOT NULL CONSTRAINT DF_TrustedBrowser_Label DEFAULT N'',
    IpAddress NVARCHAR(64) NULL,
    UserAgent NVARCHAR(400) NULL,
    CreatedAtUtc DATETIME2 NOT NULL CONSTRAINT DF_TrustedBrowser_Created DEFAULT SYSUTCDATETIME(),
    ConfirmedAtUtc DATETIME2 NULL,
    LastUsedAtUtc DATETIME2 NULL,
    ExpiresAtUtc DATETIME2 NULL,
    RevokedAtUtc DATETIME2 NULL
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_TrustedBrowser_UserToken' AND object_id = OBJECT_ID('dbo.TrustedBrowser')) CREATE UNIQUE INDEX UX_TrustedBrowser_UserToken ON dbo.TrustedBrowser(UserId, TokenHash);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_TrustedBrowser_PublicId' AND object_id = OBJECT_ID('dbo.TrustedBrowser')) CREATE UNIQUE INDEX UX_TrustedBrowser_PublicId ON dbo.TrustedBrowser(PublicId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_TrustedBrowser_Confirm' AND object_id = OBJECT_ID('dbo.TrustedBrowser')) CREATE INDEX IX_TrustedBrowser_Confirm ON dbo.TrustedBrowser(ConfirmHash) WHERE ConfirmHash IS NOT NULL;
GO

-- =====================================================================================================================
-- (ak) 2026-10-17 — Lote 101: acceso del portal por cliente. RefreshToken.PortalClientId = el cliente con el que entró un usuario de portal (se conserva al renovar la sesión);
-- TrustedBrowser.MfaVerifiedAtUtc = cuándo se escribió el código del segundo paso desde esa computadora (los portales no lo repiten por 30 días); TrustedBrowser.SingleUse = «No confiar en esta computadora» (un solo ingreso).
-- =====================================================================================================================
IF COL_LENGTH('dbo.RefreshToken', 'PortalClientId') IS NULL
    ALTER TABLE dbo.RefreshToken ADD PortalClientId INT NULL;
GO
IF COL_LENGTH('dbo.TrustedBrowser', 'MfaVerifiedAtUtc') IS NULL
    ALTER TABLE dbo.TrustedBrowser ADD MfaVerifiedAtUtc DATETIME2 NULL;
GO
IF COL_LENGTH('dbo.TrustedBrowser', 'SingleUse') IS NULL
    ALTER TABLE dbo.TrustedBrowser ADD SingleUse BIT NOT NULL CONSTRAINT DF_TrustedBrowser_SingleUse DEFAULT 0;
GO

-- =====================================================================================================================
-- (al) 2026-10-17 — Lote 103: seguimiento público «¿Cómo va mi orden?». Tenant.TrackingSlug = identificador corto de la dirección pública de la compañía (el conduce se repite entre compañías, así que la página
-- necesita saber de cuál es); NULL = el seguimiento público está APAGADO. No se enciende solo para ninguna compañía existente: lo enciende su administrador (Ajustes de la compañía).
-- =====================================================================================================================
IF COL_LENGTH('dbo.Tenant', 'TrackingSlug') IS NULL
    ALTER TABLE dbo.Tenant ADD TrackingSlug NVARCHAR(40) NULL;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_Tenant_TrackingSlug' AND object_id = OBJECT_ID('dbo.Tenant')) CREATE UNIQUE INDEX UX_Tenant_TrackingSlug ON dbo.Tenant(TrackingSlug) WHERE TrackingSlug IS NOT NULL;
GO

-- =====================================================================================================================
-- (am) 2026-10-17 — Lote 104 (portal de clientes): mensajes del portal con el equipo de servicio al cliente.
-- ClientConversation = la conversación de UNA persona de un cliente con el equipo (una por persona, se crea con el primer mensaje); ClientMessage = sus mensajes (nunca se editan ni se borran);
-- ClientServiceTeamMember = el equipo de cada cliente (sin filas = lo atiende quien tenga clientmessages.reply). Permisos clientmessages.reply y clientmessages.manage (al administrador de la compañía:
-- plantilla y clonados). Solo AGREGA. Idempotente.
-- =====================================================================================================================
IF OBJECT_ID(N'dbo.ClientConversation', N'U') IS NULL CREATE TABLE dbo.ClientConversation (
    ClientConversationId BIGINT IDENTITY(1,1) PRIMARY KEY,
    PublicId UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_ClientConversation_PublicId DEFAULT NEWID(),
    TenantId INT NOT NULL REFERENCES dbo.Tenant(TenantId),
    ClientId INT NOT NULL REFERENCES dbo.Client(ClientId),
    PortalUserId INT NOT NULL REFERENCES dbo.AspNetUsers(Id),
    StartedBy VARCHAR(10) NOT NULL,
    CreatedAtUtc DATETIME2 NOT NULL CONSTRAINT DF_ClientConversation_Created DEFAULT SYSUTCDATETIME(),
    LastMessageId BIGINT NOT NULL CONSTRAINT DF_ClientConversation_LastId DEFAULT 0,
    LastMessageAtUtc DATETIME2 NOT NULL CONSTRAINT DF_ClientConversation_LastAt DEFAULT SYSUTCDATETIME(),
    LastMessagePreview NVARCHAR(200) NULL,
    LastSenderKind VARCHAR(10) NULL,
    TeamLastReadMessageId BIGINT NOT NULL CONSTRAINT DF_ClientConversation_TeamRead DEFAULT 0,
    ClientLastReadMessageId BIGINT NOT NULL CONSTRAINT DF_ClientConversation_ClientRead DEFAULT 0,
    CONSTRAINT CK_ClientConversation_StartedBy CHECK (StartedBy IN ('CLIENT','STAFF'))
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UQ_ClientConversation_PublicId' AND object_id = OBJECT_ID('dbo.ClientConversation')) CREATE UNIQUE INDEX UQ_ClientConversation_PublicId ON dbo.ClientConversation(PublicId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_ClientConversation_Person' AND object_id = OBJECT_ID('dbo.ClientConversation')) CREATE UNIQUE INDEX UX_ClientConversation_Person ON dbo.ClientConversation(TenantId, ClientId, PortalUserId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_ClientConversation_Last' AND object_id = OBJECT_ID('dbo.ClientConversation')) CREATE INDEX IX_ClientConversation_Last ON dbo.ClientConversation(TenantId, LastMessageAtUtc DESC);
GO
IF OBJECT_ID(N'dbo.ClientMessage', N'U') IS NULL CREATE TABLE dbo.ClientMessage (
    ClientMessageId BIGINT IDENTITY(1,1) PRIMARY KEY,
    TenantId INT NOT NULL REFERENCES dbo.Tenant(TenantId),
    ClientConversationId BIGINT NOT NULL REFERENCES dbo.ClientConversation(ClientConversationId),
    SenderKind VARCHAR(10) NOT NULL,
    SenderUserId INT NOT NULL REFERENCES dbo.AspNetUsers(Id),
    Body NVARCHAR(2000) NOT NULL,
    CreatedAtUtc DATETIME2 NOT NULL CONSTRAINT DF_ClientMessage_Created DEFAULT SYSUTCDATETIME(),
    CONSTRAINT CK_ClientMessage_Sender CHECK (SenderKind IN ('CLIENT','STAFF'))
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_ClientMessage_Conversation' AND object_id = OBJECT_ID('dbo.ClientMessage')) CREATE INDEX IX_ClientMessage_Conversation ON dbo.ClientMessage(ClientConversationId, ClientMessageId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_ClientMessage_Sender' AND object_id = OBJECT_ID('dbo.ClientMessage')) CREATE INDEX IX_ClientMessage_Sender ON dbo.ClientMessage(SenderUserId, CreatedAtUtc);
GO
IF OBJECT_ID(N'dbo.ClientServiceTeamMember', N'U') IS NULL CREATE TABLE dbo.ClientServiceTeamMember (
    ClientServiceTeamMemberId INT IDENTITY(1,1) PRIMARY KEY,
    TenantId INT NOT NULL REFERENCES dbo.Tenant(TenantId),
    ClientId INT NOT NULL REFERENCES dbo.Client(ClientId),
    UserId INT NOT NULL REFERENCES dbo.AspNetUsers(Id),
    AddedAtUtc DATETIME2 NOT NULL CONSTRAINT DF_ClientServiceTeamMember_Added DEFAULT SYSUTCDATETIME(),
    AddedBy INT NULL
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_ClientServiceTeamMember' AND object_id = OBJECT_ID('dbo.ClientServiceTeamMember')) CREATE UNIQUE INDEX UX_ClientServiceTeamMember ON dbo.ClientServiceTeamMember(TenantId, ClientId, UserId);
GO
MERGE dbo.Permission AS t
USING (VALUES
    ('clientmessages.reply',  N'{"es":"Atender los mensajes de los clientes","en":"Handle client messages"}'),
    ('clientmessages.manage', N'{"es":"Designar el equipo de servicio al cliente","en":"Manage the customer service team"}')
) AS s (Code, LabelJson)
ON t.Code = s.Code
WHEN NOT MATCHED THEN
    INSERT (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES (s.Code, (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'CLIENTS'), s.LabelJson, 1);
GO
INSERT INTO dbo.RolePermission (RoleId, PermissionId)
SELECT DISTINCT r.RoleId, p.PermissionId
FROM dbo.Role r
JOIN dbo.Permission p ON p.Code IN ('clientmessages.reply', 'clientmessages.manage') AND r.Name = 'TenantAdmin'
WHERE NOT EXISTS (SELECT 1 FROM dbo.RolePermission x WHERE x.RoleId = r.RoleId AND x.PermissionId = p.PermissionId);
GO

/* =========================================================================
   2026-10-17 (an) — Lote 106: nuevo flujo de estatus de la orden de transporte (dictado por Luis; el del seed original era solo un ejemplo).
   Sometida → Recogida → Sin asignar → Asignada → En tránsito → Entregada (terminal); Intento fallido (lateral); Cancelada y En almacén (terminales).
   Se renombra EN SITIO (conserva ids e historial): DRAFT→SUBMITTED, INBOUND→UNASSIGNED, PLANNED→ASSIGNED; se BORRAN CONFIRMED, ARRIVED, ON_HOLD y PARTIAL (nada en producción); FAILED pasa a «Intento fallido». Idempotente. Sin órdenes en producción que remapear.
   ========================================================================= */
DECLARE @PIPE INT = (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity='StageKind' AND InternalCode='PIPELINE');
DECLARE @TERM INT = (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity='StageKind' AND InternalCode='TERMINAL');

UPDATE dbo.StatusCode SET InternalCode='SUBMITTED', LabelJson=N'{"es":"Sometida","en":"Submitted"}', SortOrder=1, ColorHex='#9CA3AF', IsInitial=1, IsActive=1
WHERE Entity='OrderStatus' AND InternalCode='DRAFT' AND NOT EXISTS (SELECT 1 FROM dbo.StatusCode x WHERE x.Entity='OrderStatus' AND x.InternalCode='SUBMITTED');
UPDATE dbo.StatusCode SET InternalCode='UNASSIGNED', LabelJson=N'{"es":"Sin asignar","en":"Unassigned"}', SortOrder=3, ColorHex='#8B5CF6'
WHERE Entity='OrderStatus' AND InternalCode='INBOUND' AND NOT EXISTS (SELECT 1 FROM dbo.StatusCode x WHERE x.Entity='OrderStatus' AND x.InternalCode='UNASSIGNED');
UPDATE dbo.StatusCode SET InternalCode='ASSIGNED', LabelJson=N'{"es":"Asignada","en":"Assigned"}', SortOrder=4, ColorHex='#0EA5E9'
WHERE Entity='OrderStatus' AND InternalCode='PLANNED' AND NOT EXISTS (SELECT 1 FROM dbo.StatusCode x WHERE x.Entity='OrderStatus' AND x.InternalCode='ASSIGNED');

UPDATE dbo.StatusCode SET LabelJson=N'{"es":"Sometida","en":"Submitted"}', SortOrder=1, ColorHex='#9CA3AF', IsInitial=1, IsActive=1, StageKindLookupId=@PIPE WHERE Entity='OrderStatus' AND InternalCode='SUBMITTED';
UPDATE dbo.StatusCode SET LabelJson=N'{"es":"Recogida","en":"Picked up"}', SortOrder=2 WHERE Entity='OrderStatus' AND InternalCode='PICKUP';
UPDATE dbo.StatusCode SET LabelJson=N'{"es":"Sin asignar","en":"Unassigned"}', SortOrder=3, IsActive=1 WHERE Entity='OrderStatus' AND InternalCode='UNASSIGNED';
UPDATE dbo.StatusCode SET LabelJson=N'{"es":"Asignada","en":"Assigned"}', SortOrder=4, IsActive=1 WHERE Entity='OrderStatus' AND InternalCode='ASSIGNED';
UPDATE dbo.StatusCode SET SortOrder=5 WHERE Entity='OrderStatus' AND InternalCode='IN_TRANSIT';
UPDATE dbo.StatusCode SET LabelJson=N'{"es":"Intento fallido","en":"Failed attempt"}', ColorHex='#EF4444', SortOrder=22 WHERE Entity='OrderStatus' AND InternalCode='FAILED';

IF NOT EXISTS (SELECT 1 FROM dbo.StatusCode WHERE Entity='OrderStatus' AND InternalCode='IN_WAREHOUSE')
    INSERT INTO dbo.StatusCode (Entity, InternalCode, LabelJson, ColorHex, SortOrder, StageKindLookupId, IsInitial, IsActive)
    VALUES ('OrderStatus','IN_WAREHOUSE', N'{"es":"En almacén","en":"In warehouse"}', '#14B8A6', 9, @TERM, 0, 1);

/* Se BORRAN los cuatro estatus que ya no existen (Luis, 2026-10-17: «bórralo, no hay nada en producción»). Antes se remapea lo que pudiera referenciarlos en bases de desarrollo:
   CONFIRMED→PICKUP, ARRIVED→IN_TRANSIT, ON_HOLD y PARTIAL→FAILED; y se quitan sus filas de capacidades, entradas laterales y ajustes por compañía. Idempotente. */
DECLARE @old TABLE (StatusCodeId INT PRIMARY KEY, NewId INT NULL);
INSERT INTO @old (StatusCodeId, NewId)
SELECT s.StatusCodeId,
       (SELECT TOP 1 n.StatusCodeId FROM dbo.StatusCode n WHERE n.Entity='OrderStatus' AND n.InternalCode =
            CASE s.InternalCode WHEN 'CONFIRMED' THEN 'PICKUP' WHEN 'ARRIVED' THEN 'IN_TRANSIT' ELSE 'FAILED' END)
FROM dbo.StatusCode s WHERE s.Entity='OrderStatus' AND s.InternalCode IN ('CONFIRMED','ARRIVED','ON_HOLD','PARTIAL');

UPDATE o SET o.StatusCodeId = x.NewId FROM dbo.TransportOrder o JOIN @old x ON x.StatusCodeId = o.StatusCodeId;
UPDATE h SET h.FromStatusCodeId = x.NewId FROM dbo.EntityStatusHistory h JOIN @old x ON x.StatusCodeId = h.FromStatusCodeId;
UPDATE h SET h.ToStatusCodeId = x.NewId FROM dbo.EntityStatusHistory h JOIN @old x ON x.StatusCodeId = h.ToStatusCodeId;
DELETE c FROM dbo.StatusCapability c JOIN @old x ON x.StatusCodeId = c.StatusCodeId;
DELETE l FROM dbo.StatusLateralEntry l JOIN @old x ON x.StatusCodeId IN (l.LateralStatusCodeId, l.FromStatusCodeId);
DELETE v FROM dbo.StatusCodeOverride v JOIN @old x ON x.StatusCodeId = v.StatusCodeId;
DELETE s FROM dbo.StatusCode s JOIN @old x ON x.StatusCodeId = s.StatusCodeId;
GO

/* Capacidades por defecto (TenantId NULL): solo se EDITA en Sometida (EDIT_CARGO sin fila de bloqueo = permitido), se recotiza solo en Sometida, y En almacén (terminal) no permite nada. */
DELETE c FROM dbo.StatusCapability c
JOIN dbo.StatusCode s ON s.StatusCodeId = c.StatusCodeId AND s.Entity='OrderStatus' AND s.InternalCode='SUBMITTED'
JOIN dbo.LookupCode cap ON cap.LookupCodeId = c.CapabilityLookupId AND cap.Entity='Capability' AND cap.InternalCode='REPRICE'
JOIN dbo.LookupCode et ON et.LookupCodeId = c.EntityTypeLookupId AND et.Entity='EntityType' AND et.InternalCode='TRANSPORT_ORDER'
WHERE c.TenantId IS NULL;
GO
MERGE dbo.StatusCapability AS t
USING (
    SELECT et.LookupCodeId AS EntityTypeLookupId, s.StatusCodeId, c.LookupCodeId AS CapabilityLookupId
    FROM dbo.LookupCode et
    CROSS JOIN dbo.StatusCode s
    CROSS JOIN dbo.LookupCode c
    WHERE et.Entity='EntityType' AND et.InternalCode='TRANSPORT_ORDER'
      AND s.Entity='OrderStatus' AND s.InternalCode='IN_WAREHOUSE'
      AND c.Entity='Capability' AND c.InternalCode IN ('EDIT_CARGO','REPRICE','CANCEL','ASSIGN_TRIP')
) AS s
ON t.TenantId IS NULL AND t.EntityTypeLookupId = s.EntityTypeLookupId AND t.StatusCodeId = s.StatusCodeId AND t.CapabilityLookupId = s.CapabilityLookupId
WHEN NOT MATCHED THEN
    INSERT (TenantId, EntityTypeLookupId, StatusCodeId, CapabilityLookupId, IsAllowed)
    VALUES (NULL, s.EntityTypeLookupId, s.StatusCodeId, s.CapabilityLookupId, 0);
GO

/* Informes, indicadores y gráficos de órdenes que filtran por los códigos viejos. */
UPDATE dbo.IndicatorDefinition SET FilterJson = REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(FilterJson, '"CONFIRMED"', '"SUBMITTED"'), '"DRAFT"', '"SUBMITTED"'), '"INBOUND"', '"UNASSIGNED"'), '"PLANNED"', '"ASSIGNED"'), '"ARRIVED"', '"FAILED"'), '"ON_HOLD"', '"FAILED"')
WHERE DataSourceKey = 'TRANSPORT_ORDER' AND FilterJson IS NOT NULL AND (FilterJson LIKE '%"CONFIRMED"%' OR FilterJson LIKE '%"DRAFT"%' OR FilterJson LIKE '%"INBOUND"%' OR FilterJson LIKE '%"PLANNED"%' OR FilterJson LIKE '%"ARRIVED"%' OR FilterJson LIKE '%"ON_HOLD"%');
UPDATE dbo.ChartDefinition SET FilterJson = REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(FilterJson, '"CONFIRMED"', '"SUBMITTED"'), '"DRAFT"', '"SUBMITTED"'), '"INBOUND"', '"UNASSIGNED"'), '"PLANNED"', '"ASSIGNED"'), '"ARRIVED"', '"FAILED"'), '"ON_HOLD"', '"FAILED"')
WHERE DataSourceKey = 'TRANSPORT_ORDER' AND FilterJson IS NOT NULL AND (FilterJson LIKE '%"CONFIRMED"%' OR FilterJson LIKE '%"DRAFT"%' OR FilterJson LIKE '%"INBOUND"%' OR FilterJson LIKE '%"PLANNED"%' OR FilterJson LIKE '%"ARRIVED"%' OR FilterJson LIKE '%"ON_HOLD"%');
UPDATE r SET FilterJson = REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(r.FilterJson, '"CONFIRMED"', '"SUBMITTED"'), '"DRAFT"', '"SUBMITTED"'), '"INBOUND"', '"UNASSIGNED"'), '"PLANNED"', '"ASSIGNED"'), '"ARRIVED"', '"FAILED"'), '"ON_HOLD"', '"FAILED"')
FROM dbo.ReportDefinition r
JOIN dbo.LookupCode et ON et.LookupCodeId = r.BaseEntityTypeLookupId AND et.InternalCode = 'TRANSPORT_ORDER'
WHERE r.FilterJson IS NOT NULL AND (r.FilterJson LIKE '%"CONFIRMED"%' OR r.FilterJson LIKE '%"DRAFT"%' OR r.FilterJson LIKE '%"INBOUND"%' OR r.FilterJson LIKE '%"PLANNED"%' OR r.FilterJson LIKE '%"ARRIVED"%' OR r.FilterJson LIKE '%"ON_HOLD"%');
GO

/* =========================================================================
   2026-10-17 (ao) — Lote 106: permiso orders.reopen (reabrir una orden en estatus final: Entregada, Cancelada, En almacén…). Se propaga a los roles TenantAdmin ya clonados (solo agregar).
   ========================================================================= */
MERGE dbo.Permission AS t
USING (VALUES
    ('orders.reopen', N'{"es":"Reabrir órdenes en estatus final","en":"Reopen orders in a final status"}')
) AS s (Code, LabelJson)
ON t.Code = s.Code
WHEN NOT MATCHED THEN
    INSERT (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES (s.Code, (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'ORDERS'), s.LabelJson, 1);
GO
INSERT INTO dbo.RolePermission (RoleId, PermissionId)
SELECT DISTINCT r.RoleId, p.PermissionId
FROM dbo.Role r
JOIN dbo.Permission p ON p.Code = 'orders.reopen' AND r.Name = 'TenantAdmin'
WHERE NOT EXISTS (SELECT 1 FROM dbo.RolePermission x WHERE x.RoleId = r.RoleId AND x.PermissionId = p.PermissionId);
GO

/* =========================================================================
   2026-10-17 (ap) — Lote 107: estatus «brincado». Un escaneo que lleva la orden más adelante registra los estatus del medio con la misma fecha y hora y esta marca.
   ========================================================================= */
IF COL_LENGTH('dbo.EntityStatusHistory', 'IsSkipped') IS NULL
    ALTER TABLE dbo.EntityStatusHistory ADD IsSkipped BIT NOT NULL CONSTRAINT DF_EntityStatusHistory_IsSkipped DEFAULT 0;
GO

/* =========================================================================
   2026-10-18 (aq) — Lote 109: piezas. Cada pieza (paquete) de una orden tiene su propio número único (el del label); se crean al someter la orden.
   ========================================================================= */
IF OBJECT_ID(N'dbo.OrderPiece', N'U') IS NULL CREATE TABLE dbo.OrderPiece (
    OrderPieceId     INT IDENTITY(1,1) PRIMARY KEY,
    TenantId         INT NOT NULL REFERENCES dbo.Tenant(TenantId),
    TransportOrderId INT NOT NULL REFERENCES dbo.TransportOrder(TransportOrderId),
    CargoLineId      INT NOT NULL REFERENCES dbo.CargoLine(CargoLineId),
    Sequence         INT NOT NULL,
    PackageNumber    NVARCHAR(40) NOT NULL,
    IsActive         BIT NOT NULL CONSTRAINT DF_OrderPiece_IsActive DEFAULT 1,
    CreatedAtUtc     DATETIME2 NOT NULL CONSTRAINT DF_OrderPiece_Created DEFAULT SYSUTCDATETIME()
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_OrderPiece_Order' AND object_id = OBJECT_ID('dbo.OrderPiece'))
    CREATE INDEX IX_OrderPiece_Order ON dbo.OrderPiece (TransportOrderId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_OrderPiece_Number' AND object_id = OBJECT_ID('dbo.OrderPiece'))
    CREATE UNIQUE INDEX UX_OrderPiece_Number ON dbo.OrderPiece (TenantId, PackageNumber) WHERE IsActive = 1;
GO

/* =========================================================================
   2026-10-18 (ar) — Lote 110: escaneo por pieza. Cada pieza se registra por acción (PICKUP, ARRIVE, ROUTE, DEPART) y una pieza que no se escaneó queda faltante «Por verificar».
   ========================================================================= */
IF COL_LENGTH('dbo.OrderPiece', 'MissingStatus') IS NULL ALTER TABLE dbo.OrderPiece ADD MissingStatus VARCHAR(20) NULL;
GO
IF COL_LENGTH('dbo.OrderPiece', 'MissingAtUtc') IS NULL ALTER TABLE dbo.OrderPiece ADD MissingAtUtc DATETIME2 NULL;
GO
IF OBJECT_ID(N'dbo.OrderPieceScan', N'U') IS NULL CREATE TABLE dbo.OrderPieceScan (
    OrderPieceScanId BIGINT IDENTITY(1,1) PRIMARY KEY,
    TenantId         INT NOT NULL REFERENCES dbo.Tenant(TenantId),
    OrderPieceId     INT NOT NULL REFERENCES dbo.OrderPiece(OrderPieceId),
    Action           VARCHAR(10) NOT NULL,
    ScannedAtUtc     DATETIME2 NOT NULL CONSTRAINT DF_OrderPieceScan_At DEFAULT SYSUTCDATETIME(),
    ScannedBy        INT NULL
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_OrderPieceScan_Piece_Action' AND object_id = OBJECT_ID('dbo.OrderPieceScan'))
    CREATE UNIQUE INDEX UX_OrderPieceScan_Piece_Action ON dbo.OrderPieceScan (OrderPieceId, Action);
GO

/* =========================================================================
   2026-10-18 (as) — Lote 111: reclamaciones. Las piezas faltantes pasan Por verificar → Perdido → Reclamada → Resuelta; la reclamación (REC-#####) junta las piezas perdidas de una orden, con su valor declarado y su resolución.
   Dominio de estatus ClaimStatus (CLAIMED inicial → RESOLVED terminal), EntityType CLAIM, permisos claims.view y claims.manage (propagados a los TenantAdmin ya clonados).
   ========================================================================= */
IF OBJECT_ID(N'dbo.Claim', N'U') IS NULL CREATE TABLE dbo.Claim (
    ClaimId          INT IDENTITY(1,1) PRIMARY KEY,
    PublicId         UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_Claim_PublicId DEFAULT NEWID(),
    TenantId         INT NOT NULL REFERENCES dbo.Tenant(TenantId),
    Number           NVARCHAR(30) NOT NULL,
    TransportOrderId INT NOT NULL REFERENCES dbo.TransportOrder(TransportOrderId),
    ClientId         INT NOT NULL REFERENCES dbo.Client(ClientId),
    StatusCodeId     INT NOT NULL REFERENCES dbo.StatusCode(StatusCodeId),
    Description      NVARCHAR(500) NOT NULL,
    DeclaredValue    DECIMAL(14,2) NULL,
    Notes            NVARCHAR(1000) NULL,
    Resolution       VARCHAR(10) NULL,
    AmountPaid       DECIMAL(14,2) NULL,
    ResolutionNotes  NVARCHAR(1000) NULL,
    IsActive         BIT NOT NULL CONSTRAINT DF_Claim_IsActive DEFAULT 1,
    CreatedAtUtc     DATETIME2 NOT NULL CONSTRAINT DF_Claim_Created DEFAULT SYSUTCDATETIME(),
    CreatedBy        INT NULL,
    ResolvedAtUtc    DATETIME2 NULL,
    ResolvedBy       INT NULL,
    RowVersion       ROWVERSION,
    CONSTRAINT CK_Claim_Resolution CHECK (Resolution IS NULL OR Resolution IN ('PAID','REJECTED','CLOSED'))
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_Claim_Number' AND object_id = OBJECT_ID('dbo.Claim'))
    CREATE UNIQUE INDEX UX_Claim_Number ON dbo.Claim (TenantId, Number);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Claim_Order' AND object_id = OBJECT_ID('dbo.Claim'))
    CREATE INDEX IX_Claim_Order ON dbo.Claim (TransportOrderId);
GO
IF COL_LENGTH('dbo.OrderPiece', 'ClaimId') IS NULL ALTER TABLE dbo.OrderPiece ADD ClaimId INT NULL REFERENCES dbo.Claim(ClaimId);
GO
IF COL_LENGTH('dbo.OrderPiece', 'ReappearedAtUtc') IS NULL ALTER TABLE dbo.OrderPiece ADD ReappearedAtUtc DATETIME2 NULL;
GO
IF COL_LENGTH('dbo.OrderPiece', 'ReappearedAction') IS NULL ALTER TABLE dbo.OrderPiece ADD ReappearedAction VARCHAR(10) NULL;
GO

MERGE dbo.CatalogDomain AS t
USING (SELECT N'ClaimStatus' AS DomainKey) AS s ON t.DomainKey = s.DomainKey
WHEN NOT MATCHED THEN
    INSERT (DomainKey, Scope, LabelJson, IsSystem, IsActive)
    VALUES (N'ClaimStatus', 2, N'{"es":"Estatus de la reclamación","en":"Claim status"}', 1, 1);
GO
MERGE dbo.StatusCode AS t
USING (
    SELECT v.Code, v.LabelJson, v.Color, v.Srt, v.Init, k.LookupCodeId AS StageKindLookupId
    FROM (VALUES
        (N'CLAIMED',  N'{"es":"Reclamada","en":"Claimed"}',  '#F59E0B', 1, 1, 'PIPELINE'),
        (N'RESOLVED', N'{"es":"Resuelta","en":"Resolved"}',  '#10B981', 2, 0, 'TERMINAL')
    ) AS v (Code, LabelJson, Color, Srt, Init, Kind)
    JOIN dbo.LookupCode k ON k.Entity = N'StageKind' AND k.InternalCode = v.Kind
) AS s
ON t.Entity = N'ClaimStatus' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, ColorHex, SortOrder, StageKindLookupId, IsInitial, IsActive)
    VALUES (N'ClaimStatus', s.Code, s.LabelJson, s.Color, s.Srt, s.StageKindLookupId, s.Init, 1);
GO
MERGE dbo.LookupCode AS t
USING (VALUES (N'CLAIM', N'{"es":"Reclamación","en":"Claim"}', 130)) AS s (Code, LabelJson, Srt)
ON t.Entity = N'EntityType' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (N'EntityType', s.Code, s.LabelJson, s.Srt, 1, 1);
GO
MERGE dbo.Permission AS t
USING (VALUES
    ('claims.view',   N'{"es":"Ver los faltantes y las reclamaciones","en":"View missing pieces and claims"}'),
    ('claims.manage', N'{"es":"Marcar piezas como perdidas, reclamar y resolver reclamaciones","en":"Mark pieces as lost, claim and resolve claims"}')
) AS s (Code, LabelJson)
ON t.Code = s.Code
WHEN NOT MATCHED THEN
    INSERT (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES (s.Code, (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'ORDERS'), s.LabelJson, 1);
GO
INSERT INTO dbo.RolePermission (RoleId, PermissionId)
SELECT DISTINCT r.RoleId, p.PermissionId
FROM dbo.Role r
JOIN dbo.Permission p ON p.Code IN ('claims.view', 'claims.manage') AND r.Name = 'TenantAdmin'
WHERE NOT EXISTS (SELECT 1 FROM dbo.RolePermission x WHERE x.RoleId = r.RoleId AND x.PermissionId = p.PermissionId);
GO

/* =========================================================================
   2026-10-18 (at) — Lote 112: Devolución. Estatus final OrderStatus «Devuelta» (RETURNED), permiso orders.return (propagado a los TenantAdmin ya clonados) y TransportOrder.ReturnOfOrderId (la orden de vuelta apunta a la que devolvió).
   ========================================================================= */
IF NOT EXISTS (SELECT 1 FROM dbo.StatusCode WHERE Entity = N'OrderStatus' AND InternalCode = N'RETURNED')
    INSERT INTO dbo.StatusCode (Entity, InternalCode, LabelJson, ColorHex, SortOrder, StageKindLookupId, IsInitial, IsActive)
    VALUES (N'OrderStatus', N'RETURNED', N'{"es":"Devuelta","en":"Returned"}', '#F97316', 10, (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'StageKind' AND InternalCode = 'TERMINAL'), 0, 1);
GO
MERGE dbo.StatusCapability AS t
USING (
    SELECT et.LookupCodeId AS EntityTypeLookupId, s.StatusCodeId, c.LookupCodeId AS CapabilityLookupId
    FROM dbo.LookupCode et
    CROSS JOIN dbo.StatusCode s
    CROSS JOIN dbo.LookupCode c
    WHERE et.Entity = 'EntityType' AND et.InternalCode = 'TRANSPORT_ORDER'
      AND s.Entity = 'OrderStatus' AND s.InternalCode = 'RETURNED'
      AND c.Entity = 'Capability' AND c.InternalCode IN ('EDIT_CARGO', 'REPRICE', 'CANCEL', 'ASSIGN_TRIP')
) AS s
ON t.TenantId IS NULL AND t.EntityTypeLookupId = s.EntityTypeLookupId AND t.StatusCodeId = s.StatusCodeId AND t.CapabilityLookupId = s.CapabilityLookupId
WHEN NOT MATCHED THEN
    INSERT (TenantId, EntityTypeLookupId, StatusCodeId, CapabilityLookupId, IsAllowed)
    VALUES (NULL, s.EntityTypeLookupId, s.StatusCodeId, s.CapabilityLookupId, 0);
GO
IF COL_LENGTH('dbo.TransportOrder', 'ReturnOfOrderId') IS NULL ALTER TABLE dbo.TransportOrder ADD ReturnOfOrderId INT NULL REFERENCES dbo.TransportOrder(TransportOrderId);
GO
MERGE dbo.Permission AS t
USING (VALUES
    ('orders.return', N'{"es":"Devolver órdenes (crear la orden de vuelta)","en":"Return orders (create the return order)"}')
) AS s (Code, LabelJson)
ON t.Code = s.Code
WHEN NOT MATCHED THEN
    INSERT (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES (s.Code, (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'ORDERS'), s.LabelJson, 1);
GO
INSERT INTO dbo.RolePermission (RoleId, PermissionId)
SELECT DISTINCT r.RoleId, p.PermissionId
FROM dbo.Role r
JOIN dbo.Permission p ON p.Code = 'orders.return' AND r.Name = 'TenantAdmin'
WHERE NOT EXISTS (SELECT 1 FROM dbo.RolePermission x WHERE x.RoleId = r.RoleId AND x.PermissionId = p.PermissionId);
GO

/* =========================================================================
   2026-10-18 (au) — Lote 113: «Devolver tras N intentos». Por compañía (Tenant.ReturnSuggestAfterAttempts, por omisión 2; 0 = sin sugerencia): cuando una orden lleva N intentos fallidos se SUGIERE devolverla (marca y mensaje); nunca bloquea.
   ========================================================================= */
IF COL_LENGTH('dbo.Tenant', 'ReturnSuggestAfterAttempts') IS NULL ALTER TABLE dbo.Tenant ADD ReturnSuggestAfterAttempts INT NOT NULL CONSTRAINT DF_Tenant_ReturnSuggest DEFAULT 2 CONSTRAINT CK_Tenant_ReturnSuggest CHECK (ReturnSuggestAfterAttempts BETWEEN 0 AND 20);
GO

/* =========================================================================
   2026-10-18 (av) — Lote 114: tipo de servicio «Pick up» (recojo y traigo): Sometida → Recogida → En almacén (final). La marca vive en el ExtraJson del tipo de servicio {"pickUp":true,"billable":true}
   (billable = interruptor «facturable»; se edita en Listas, por compañía con su ajuste propio). Se siembra el tipo PICK_UP.
   ========================================================================= */
MERGE dbo.LookupCode AS t
USING (SELECT N'ServiceType' AS Entity, N'PICK_UP' AS InternalCode) AS s ON t.Entity = s.Entity AND t.InternalCode = s.InternalCode AND t.TenantId IS NULL
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, ExtraJson, SortOrder, IsSystem, IsActive)
    VALUES (N'ServiceType', N'PICK_UP', N'{"es":"Pick up","en":"Pick up"}', N'{"pickUp":true,"billable":true}', 5, 1, 1);
GO

/* =========================================================================
   2026-10-18 (aw) — Lote 115: cargo por devolución (opcional por contrato del cliente). Modo ORDER (monto único por orden devuelta, a todos los tipos de paquete), PACKAGE_TYPE (monto por cada tipo de paquete devuelto,
   tabla ContractReturnFee) o PIECE (monto por cada pieza devuelta). La orden devuelta guarda lo que se le cobra (TransportOrder.ReturnFeeAmount) y se factura aparte del flete (ReturnFeeInvoiced, InvoiceLine.IsReturnFee).
   ========================================================================= */
IF COL_LENGTH('dbo.Contract', 'ReturnFeeMode') IS NULL ALTER TABLE dbo.Contract ADD ReturnFeeMode VARCHAR(12) NULL CONSTRAINT CK_Contract_ReturnFeeMode CHECK (ReturnFeeMode IS NULL OR ReturnFeeMode IN ('ORDER','PACKAGE_TYPE','PIECE'));
GO
IF COL_LENGTH('dbo.Contract', 'ReturnFeeAmount') IS NULL ALTER TABLE dbo.Contract ADD ReturnFeeAmount DECIMAL(14,2) NULL;
GO
IF OBJECT_ID(N'dbo.ContractReturnFee', N'U') IS NULL CREATE TABLE dbo.ContractReturnFee (
    ContractReturnFeeId  INT IDENTITY(1,1) PRIMARY KEY,
    ContractId           INT NOT NULL REFERENCES dbo.Contract(ContractId),
    PackageTypeLookupId  INT NOT NULL REFERENCES dbo.LookupCode(LookupCodeId),
    Amount               DECIMAL(14,2) NOT NULL CONSTRAINT CK_ContractReturnFee_Amount CHECK (Amount >= 0),
    IsActive             BIT NOT NULL CONSTRAINT DF_ContractReturnFee_IsActive DEFAULT 1
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_ContractReturnFee' AND object_id = OBJECT_ID('dbo.ContractReturnFee'))
    CREATE UNIQUE INDEX UX_ContractReturnFee ON dbo.ContractReturnFee (ContractId, PackageTypeLookupId) WHERE IsActive = 1;
GO
IF COL_LENGTH('dbo.TransportOrder', 'ReturnFeeAmount') IS NULL ALTER TABLE dbo.TransportOrder ADD ReturnFeeAmount DECIMAL(14,2) NULL;
GO
IF COL_LENGTH('dbo.TransportOrder', 'ReturnFeeInvoiced') IS NULL ALTER TABLE dbo.TransportOrder ADD ReturnFeeInvoiced BIT NOT NULL CONSTRAINT DF_TransportOrder_ReturnFeeInvoiced DEFAULT 0;
GO
IF COL_LENGTH('dbo.InvoiceLine', 'IsReturnFee') IS NULL ALTER TABLE dbo.InvoiceLine ADD IsReturnFee BIT NOT NULL CONSTRAINT DF_InvoiceLine_IsReturnFee DEFAULT 0;
GO

/* =========================================================================
   2026-10-18 (ax) — Lote 116: avisos al consignatario (docs/p12). EL CLIENTE (no la compañía) prende el aviso al consignatario (Client.NotifyConsignee, idioma Client.NoticeLang) y marca, por consignatario, si acepta correo y/o texto
   (Location.NoticeEmailOptIn / NoticeSmsOptIn), con advertencia y bitácora (ConsigneeNoticeConsent). Los avisos salen por la tabla ConsigneeNotice (cola con reintentos; un aviso de alta CONSENT y los de estatus STATUS) con un enlace al
   avance de la orden por TOKEN propio (TransportOrder.TrackToken) y un enlace de baja (ConsigneeNotice.Token → ConsigneeUnsubscribe).
   ========================================================================= */
IF COL_LENGTH('dbo.Client', 'NotifyConsignee') IS NULL ALTER TABLE dbo.Client ADD NotifyConsignee BIT NOT NULL CONSTRAINT DF_Client_NotifyConsignee DEFAULT 0;
GO
IF COL_LENGTH('dbo.Client', 'NoticeLang') IS NULL ALTER TABLE dbo.Client ADD NoticeLang VARCHAR(2) NULL;
GO
IF COL_LENGTH('dbo.Location', 'NoticeEmailOptIn') IS NULL ALTER TABLE dbo.Location ADD NoticeEmailOptIn BIT NOT NULL CONSTRAINT DF_Location_NoticeEmailOptIn DEFAULT 0;
GO
IF COL_LENGTH('dbo.Location', 'NoticeSmsOptIn') IS NULL ALTER TABLE dbo.Location ADD NoticeSmsOptIn BIT NOT NULL CONSTRAINT DF_Location_NoticeSmsOptIn DEFAULT 0;
GO
IF COL_LENGTH('dbo.TransportOrder', 'TrackToken') IS NULL ALTER TABLE dbo.TransportOrder ADD TrackToken VARCHAR(64) NULL;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_TransportOrder_TrackToken' AND object_id = OBJECT_ID('dbo.TransportOrder'))
    CREATE UNIQUE INDEX UX_TransportOrder_TrackToken ON dbo.TransportOrder (TrackToken) WHERE TrackToken IS NOT NULL;
GO
IF OBJECT_ID(N'dbo.ConsigneeNoticeConsent', N'U') IS NULL CREATE TABLE dbo.ConsigneeNoticeConsent (
    ConsigneeNoticeConsentId INT IDENTITY(1,1) PRIMARY KEY,
    TenantId        INT NOT NULL REFERENCES dbo.Tenant(TenantId),
    ClientId        INT NOT NULL REFERENCES dbo.Client(ClientId),
    LocationId      INT NOT NULL REFERENCES dbo.Location(LocationId),
    Channel         VARCHAR(5) NOT NULL,
    Accepted        BIT NOT NULL,
    Contact         NVARCHAR(200) NOT NULL,
    WarningAccepted BIT NOT NULL,
    Source          VARCHAR(10) NOT NULL,
    ChangedBy       INT NULL,
    ChangedAtUtc    DATETIME2 NOT NULL CONSTRAINT DF_ConsigneeNoticeConsent_At DEFAULT SYSUTCDATETIME(),
    CONSTRAINT CK_ConsigneeNoticeConsent_Channel CHECK (Channel IN ('EMAIL','SMS')),
    CONSTRAINT CK_ConsigneeNoticeConsent_Source CHECK (Source IN ('CLIENT','CONSIGNEE'))
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_ConsigneeNoticeConsent_Location' AND object_id = OBJECT_ID('dbo.ConsigneeNoticeConsent'))
    CREATE INDEX IX_ConsigneeNoticeConsent_Location ON dbo.ConsigneeNoticeConsent (LocationId, ChangedAtUtc);
GO
IF OBJECT_ID(N'dbo.ConsigneeNotice', N'U') IS NULL CREATE TABLE dbo.ConsigneeNotice (
    ConsigneeNoticeId INT IDENTITY(1,1) PRIMARY KEY,
    TenantId          INT NOT NULL REFERENCES dbo.Tenant(TenantId),
    ClientId          INT NOT NULL REFERENCES dbo.Client(ClientId),
    LocationId        INT NOT NULL REFERENCES dbo.Location(LocationId),
    TransportOrderId  INT NULL REFERENCES dbo.TransportOrder(TransportOrderId),
    Kind              VARCHAR(8) NOT NULL,
    Channel           VARCHAR(5) NOT NULL,
    Contact           NVARCHAR(200) NOT NULL,
    StatusCode        VARCHAR(40) NULL,
    Lang              VARCHAR(2) NOT NULL,
    Token             VARCHAR(64) NOT NULL,
    Status            VARCHAR(8) NOT NULL CONSTRAINT DF_ConsigneeNotice_Status DEFAULT 'PENDING',
    Attempts          INT NOT NULL CONSTRAINT DF_ConsigneeNotice_Attempts DEFAULT 0,
    NextAttemptUtc    DATETIME2 NULL,
    SentAtUtc         DATETIME2 NULL,
    Message           NVARCHAR(400) NULL,
    CreatedAtUtc      DATETIME2 NOT NULL CONSTRAINT DF_ConsigneeNotice_Created DEFAULT SYSUTCDATETIME(),
    CONSTRAINT CK_ConsigneeNotice_Kind CHECK (Kind IN ('STATUS','CONSENT')),
    CONSTRAINT CK_ConsigneeNotice_Channel CHECK (Channel IN ('EMAIL','SMS')),
    CONSTRAINT CK_ConsigneeNotice_Status CHECK (Status IN ('PENDING','SENT','SKIPPED','FAILED'))
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_ConsigneeNotice_Token' AND object_id = OBJECT_ID('dbo.ConsigneeNotice'))
    CREATE UNIQUE INDEX UX_ConsigneeNotice_Token ON dbo.ConsigneeNotice (Token);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_ConsigneeNotice_Pending' AND object_id = OBJECT_ID('dbo.ConsigneeNotice'))
    CREATE INDEX IX_ConsigneeNotice_Pending ON dbo.ConsigneeNotice (Status, NextAttemptUtc);
GO
IF OBJECT_ID(N'dbo.ConsigneeUnsubscribe', N'U') IS NULL CREATE TABLE dbo.ConsigneeUnsubscribe (
    ConsigneeUnsubscribeId INT IDENTITY(1,1) PRIMARY KEY,
    TenantId     INT NOT NULL REFERENCES dbo.Tenant(TenantId),
    Channel      VARCHAR(5) NOT NULL,
    Contact      NVARCHAR(200) NOT NULL,
    AtUtc        DATETIME2 NOT NULL CONSTRAINT DF_ConsigneeUnsubscribe_At DEFAULT SYSUTCDATETIME(),
    CONSTRAINT CK_ConsigneeUnsubscribe_Channel CHECK (Channel IN ('EMAIL','SMS'))
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_ConsigneeUnsubscribe' AND object_id = OBJECT_ID('dbo.ConsigneeUnsubscribe'))
    CREATE UNIQUE INDEX UX_ConsigneeUnsubscribe ON dbo.ConsigneeUnsubscribe (TenantId, Channel, Contact);
GO

/* =========================================================================
   2026-10-18 (ay) — Lote 117: acceso del consignatario (docs/p10-portal-diseno.md). El CLIENTE invita al consignatario por correo; la fila de PortalUser lleva el consignatario (LocationId, una localización de entrega
   del cliente) y el rol de portal CONSIGNEE. El consignatario entra al portal con contraseña + computadora de confianza (sin MFA) y solo ve y cambia lo suyo.
   ========================================================================= */
IF COL_LENGTH('dbo.PortalUser', 'LocationId') IS NULL ALTER TABLE dbo.PortalUser ADD LocationId INT NULL CONSTRAINT FK_PortalUser_Location REFERENCES dbo.Location(LocationId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_PortalUser_Location' AND object_id = OBJECT_ID('dbo.PortalUser'))
    CREATE INDEX IX_PortalUser_Location ON dbo.PortalUser (LocationId) WHERE LocationId IS NOT NULL;
GO
MERGE dbo.LookupCode AS t
USING (VALUES (N'CONSIGNEE', N'{"es":"Consignatario","en":"Consignee"}', 4)) AS s (Code, LabelJson, Srt)
ON t.Entity = N'PortalRole' AND t.InternalCode = s.Code AND t.TenantId IS NULL
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (N'PortalRole', s.Code, s.LabelJson, s.Srt, 1, 1);
GO

/* =========================================================================
   2026-10-18 (az) — Lote 117b: mensajes del consignatario con su cliente (dictado por Luis). ConsigneeConversation = la conversación de UNA persona de un consignatario con su cliente (la abre el consignatario con su primer
   mensaje; del lado del cliente la contestan sus administradores y operadores); ConsigneeMessage = sus mensajes (nunca se editan ni se borran).
   ========================================================================= */
IF OBJECT_ID(N'dbo.ConsigneeConversation', N'U') IS NULL CREATE TABLE dbo.ConsigneeConversation (
    ConsigneeConversationId BIGINT IDENTITY(1,1) PRIMARY KEY,
    PublicId UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_ConsigneeConversation_PublicId DEFAULT NEWID(),
    TenantId INT NOT NULL REFERENCES dbo.Tenant(TenantId),
    ClientId INT NOT NULL REFERENCES dbo.Client(ClientId),
    LocationId INT NOT NULL REFERENCES dbo.Location(LocationId),
    ConsigneeUserId INT NOT NULL REFERENCES dbo.AspNetUsers(Id),
    CreatedAtUtc DATETIME2 NOT NULL CONSTRAINT DF_ConsigneeConversation_Created DEFAULT SYSUTCDATETIME(),
    LastMessageId BIGINT NOT NULL CONSTRAINT DF_ConsigneeConversation_LastId DEFAULT 0,
    LastMessageAtUtc DATETIME2 NOT NULL CONSTRAINT DF_ConsigneeConversation_LastAt DEFAULT SYSUTCDATETIME(),
    LastMessagePreview NVARCHAR(200) NULL,
    LastSenderKind VARCHAR(10) NULL,
    ClientLastReadMessageId BIGINT NOT NULL CONSTRAINT DF_ConsigneeConversation_ClientRead DEFAULT 0,
    ConsigneeLastReadMessageId BIGINT NOT NULL CONSTRAINT DF_ConsigneeConversation_ConsigneeRead DEFAULT 0
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UQ_ConsigneeConversation_PublicId' AND object_id = OBJECT_ID('dbo.ConsigneeConversation')) CREATE UNIQUE INDEX UQ_ConsigneeConversation_PublicId ON dbo.ConsigneeConversation(PublicId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_ConsigneeConversation_Person' AND object_id = OBJECT_ID('dbo.ConsigneeConversation')) CREATE UNIQUE INDEX UX_ConsigneeConversation_Person ON dbo.ConsigneeConversation(TenantId, ClientId, LocationId, ConsigneeUserId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_ConsigneeConversation_Last' AND object_id = OBJECT_ID('dbo.ConsigneeConversation')) CREATE INDEX IX_ConsigneeConversation_Last ON dbo.ConsigneeConversation(TenantId, ClientId, LastMessageAtUtc);
GO
IF OBJECT_ID(N'dbo.ConsigneeMessage', N'U') IS NULL CREATE TABLE dbo.ConsigneeMessage (
    ConsigneeMessageId BIGINT IDENTITY(1,1) PRIMARY KEY,
    TenantId INT NOT NULL REFERENCES dbo.Tenant(TenantId),
    ConsigneeConversationId BIGINT NOT NULL REFERENCES dbo.ConsigneeConversation(ConsigneeConversationId),
    SenderKind VARCHAR(10) NOT NULL,
    SenderUserId INT NOT NULL REFERENCES dbo.AspNetUsers(Id),
    Body NVARCHAR(2000) NOT NULL,
    CreatedAtUtc DATETIME2 NOT NULL CONSTRAINT DF_ConsigneeMessage_Created DEFAULT SYSUTCDATETIME(),
    CONSTRAINT CK_ConsigneeMessage_Sender CHECK (SenderKind IN ('CONSIGNEE','CLIENT'))
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_ConsigneeMessage_Conversation' AND object_id = OBJECT_ID('dbo.ConsigneeMessage')) CREATE INDEX IX_ConsigneeMessage_Conversation ON dbo.ConsigneeMessage(ConsigneeConversationId, ConsigneeMessageId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_ConsigneeMessage_Sender' AND object_id = OBJECT_ID('dbo.ConsigneeMessage')) CREATE INDEX IX_ConsigneeMessage_Sender ON dbo.ConsigneeMessage(SenderUserId, CreatedAtUtc);
GO

/* =========================================================================
   2026-10-18 (ba) — Corrección del Lote 111: las reclamaciones se guardaban con PublicId = 00000000-0000-0000-0000-000000000000 (EF mandaba el Guid vacío y el DEFAULT NEWID() no entraba), así que abrir o resolver una
   reclamación por su identificador actuaba sobre otra. Se les asigna un identificador propio. Idempotente.
   ========================================================================= */
UPDATE dbo.Claim SET PublicId = NEWID() WHERE PublicId = '00000000-0000-0000-0000-000000000000';
GO

/* =========================================================================
   2026-10-18 (bb) — Lote 118: registrar la entrega desde la web (dictado de Luis). Tabla DeliveryProof (el comprobante: quién recibió, cuándo, quién lo registró, la firma automática del usuario y el estado de la
   geocodificación asíncrona con Google), permiso orders.deliver (a TenantAdmin; Luis designa a quién más) y EntityType DELIVERY_PROOF para la bitácora. A lo sumo un comprobante vigente por orden. Solo AGREGA. Idempotente.
   ========================================================================= */
IF OBJECT_ID(N'dbo.DeliveryProof', N'U') IS NULL CREATE TABLE dbo.DeliveryProof (
    DeliveryProofId INT IDENTITY(1,1) PRIMARY KEY,
    PublicId UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_DeliveryProof_PublicId DEFAULT NEWID(),
    TenantId INT NOT NULL REFERENCES dbo.Tenant(TenantId),
    TransportOrderId INT NOT NULL REFERENCES dbo.TransportOrder(TransportOrderId),
    DeliveredAtUtc DATETIME2 NOT NULL,
    RecipientName NVARCHAR(150) NOT NULL,
    Notes NVARCHAR(500) NULL,
    Source VARCHAR(20) NOT NULL CONSTRAINT DF_DeliveryProof_Source DEFAULT 'STAFF_WEB',
    RecordedBy INT NOT NULL,
    SignedByUserId INT NOT NULL,
    SignatureKind VARCHAR(20) NOT NULL CONSTRAINT DF_DeliveryProof_Signature DEFAULT 'USER',
    GeoStatus VARCHAR(12) NOT NULL CONSTRAINT DF_DeliveryProof_GeoStatus DEFAULT 'NONE',
    GeoAccuracy VARCHAR(8) NULL,
    Latitude DECIMAL(9,6) NULL,
    Longitude DECIMAL(9,6) NULL,
    GeoCheckedAtUtc DATETIME2 NULL,
    IsActive BIT NOT NULL CONSTRAINT DF_DeliveryProof_IsActive DEFAULT 1,
    CreatedAtUtc DATETIME2 NOT NULL CONSTRAINT DF_DeliveryProof_Created DEFAULT SYSUTCDATETIME(),
    CONSTRAINT CK_DeliveryProof_Source CHECK (Source IN ('STAFF_WEB','DRIVER_APP')),
    CONSTRAINT CK_DeliveryProof_Signature CHECK (SignatureKind IN ('USER','RECIPIENT')),
    CONSTRAINT CK_DeliveryProof_GeoStatus CHECK (GeoStatus IN ('NONE','FROM_STOP','PENDING','RUNNING','OK','NOT_FOUND','FAILED'))
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_DeliveryProof_PublicId' AND object_id = OBJECT_ID('dbo.DeliveryProof')) CREATE UNIQUE INDEX IX_DeliveryProof_PublicId ON dbo.DeliveryProof(PublicId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_DeliveryProof_Order' AND object_id = OBJECT_ID('dbo.DeliveryProof')) CREATE UNIQUE INDEX UX_DeliveryProof_Order ON dbo.DeliveryProof(TransportOrderId) WHERE IsActive = 1;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_DeliveryProof_Geo' AND object_id = OBJECT_ID('dbo.DeliveryProof')) CREATE INDEX IX_DeliveryProof_Geo ON dbo.DeliveryProof(GeoStatus, GeoCheckedAtUtc) WHERE GeoStatus IN ('PENDING','RUNNING');
GO
MERGE dbo.LookupCode AS t
USING (VALUES
    (N'DELIVERY_PROOF', N'{"es":"Comprobante de entrega","en":"Proof of delivery"}', 161)
) AS s (Code, LabelJson, Srt)
ON t.Entity = N'EntityType' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (N'EntityType', s.Code, s.LabelJson, s.Srt, 1, 1);
GO
MERGE dbo.Permission AS t
USING (VALUES
    ('orders.deliver', N'{"es":"Registrar la entrega de una orden desde la web","en":"Register an order delivery from the web"}')
) AS s (Code, LabelJson)
ON t.Code = s.Code
WHEN NOT MATCHED THEN
    INSERT (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES (s.Code, (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'ORDERS'), s.LabelJson, 1);
GO
INSERT INTO dbo.RolePermission (RoleId, PermissionId)
SELECT DISTINCT r.RoleId, p.PermissionId
FROM dbo.Role r
JOIN dbo.Permission p ON p.Code = 'orders.deliver' AND r.Name = 'TenantAdmin'
WHERE NOT EXISTS (SELECT 1 FROM dbo.RolePermission x WHERE x.RoleId = r.RoleId AND x.PermissionId = p.PermissionId);
GO

/* =========================================================================
   2026-10-18 (bc) — Lote 119 (P10): preferencias de aviso de cada persona del portal (dictado de Luis: una pantalla para configurarlo). La COMPAÑÍA decide qué avisos recibe el cliente y por qué canal (techo); cada persona del
   portal solo puede APAGAR lo que quiera dejar de recibir: una fila por persona y aviso con sus interruptores (por omisión, encendido). Solo AGREGA. Idempotente.
   ========================================================================= */
IF OBJECT_ID(N'dbo.PortalNoticePref', N'U') IS NULL CREATE TABLE dbo.PortalNoticePref (
    PortalNoticePrefId INT IDENTITY(1,1) PRIMARY KEY,
    TenantId INT NOT NULL REFERENCES dbo.Tenant(TenantId),
    PortalUserId INT NOT NULL REFERENCES dbo.PortalUser(PortalUserId),
    Kind VARCHAR(30) NOT NULL,
    EmailEnabled BIT NOT NULL CONSTRAINT DF_PortalNoticePref_Email DEFAULT 1,
    AppEnabled BIT NOT NULL CONSTRAINT DF_PortalNoticePref_App DEFAULT 1,
    UpdatedAtUtc DATETIME2 NOT NULL CONSTRAINT DF_PortalNoticePref_Updated DEFAULT SYSUTCDATETIME()
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UQ_PortalNoticePref' AND object_id = OBJECT_ID('dbo.PortalNoticePref')) CREATE UNIQUE INDEX UQ_PortalNoticePref ON dbo.PortalNoticePref(PortalUserId, Kind);
GO

/* =========================================================================
   2026-10-18 (bd) — Lote 126: PROCESAMIENTO DE LA FACTURA del cliente (dictado de Luis). La factura del cliente viaja con la orden (su número está en ClientInvoiceNumber; si no
   viene, le pegan un label). Cuando la orden ya se entregó, la factura se PROCESA como «second check»: en la pantalla de leer hojas se sube el documento (o se teclea el número) y
   el sistema valida. Sea hoja de COD (que además cuadra el cobro) o solo cotejo, la orden guarda cuándo se procesó su factura, quién y con qué lote de lectura (CodReconcileRun:
   el archivo y la fila de cada hoja). Una sola vez por orden. El contrato puede cobrar el cotejo (apagado por omisión). Sin órdenes ficticias. Solo AGREGA. Idempotente.
   ========================================================================= */
IF COL_LENGTH('dbo.TransportOrder', 'InvoiceProcessedAtUtc') IS NULL ALTER TABLE dbo.TransportOrder ADD InvoiceProcessedAtUtc DATETIME2 NULL;
GO
IF COL_LENGTH('dbo.TransportOrder', 'InvoiceProcessedBy') IS NULL ALTER TABLE dbo.TransportOrder ADD InvoiceProcessedBy INT NULL;
GO
IF COL_LENGTH('dbo.TransportOrder', 'InvoiceProcessRunId') IS NULL ALTER TABLE dbo.TransportOrder ADD InvoiceProcessRunId INT NULL CONSTRAINT FK_TransportOrder_InvoiceProcessRun REFERENCES dbo.CodReconcileRun(CodReconcileRunId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_TransportOrder_InvoiceProcessRun' AND object_id = OBJECT_ID('dbo.TransportOrder')) CREATE INDEX IX_TransportOrder_InvoiceProcessRun ON dbo.TransportOrder(InvoiceProcessRunId) WHERE InvoiceProcessRunId IS NOT NULL;
GO
IF COL_LENGTH('dbo.Contract', 'BillInvoiceCheck') IS NULL ALTER TABLE dbo.Contract ADD BillInvoiceCheck BIT NOT NULL CONSTRAINT DF_Contract_BillInvoiceCheck DEFAULT 0;
GO
IF COL_LENGTH('dbo.Contract', 'InvoiceCheckFee') IS NULL ALTER TABLE dbo.Contract ADD InvoiceCheckFee DECIMAL(14,2) NULL;
GO

/* =========================================================================
   2026-10-18 (be) — Lote 126: tipo de cargo «Cotejo de factura» (INVOICE_CHECK) para la línea de factura que cobra el procesamiento de la factura del cliente cuando el contrato
   lo tiene encendido (Contract.BillInvoiceCheck / InvoiceCheckFee). Solo datos. Idempotente.
   ========================================================================= */
MERGE dbo.LookupCode AS t
USING (VALUES
    (N'INVOICE_CHECK', N'{"es":"Cotejo de factura","en":"Invoice check"}', 9)
) AS s (Code, LabelJson, Srt)
ON t.Entity = N'ChargeType' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (N'ChargeType', s.Code, s.LabelJson, s.Srt, 1, 1);
GO

/* =========================================================================
   2026-10-18 (bg) — Lote 127: ALMACÉN DE ARCHIVOS (dictado de Luis): la firma del que recibió, las fotos de la entrega o de un daño y los documentos se guardan como ARCHIVOS cifrados en el
   almacén del servidor (IFileStore; llave por compañía) y en la base solo la REFERENCIA: a quién pertenece (EntityType + id, el patrón polimórfico de ContactPoint), la clase, nombre, tipo,
   tamaño, hash y la llave en el almacén. Se sirven solo por el API con el permiso del dueño; se quitan en lógico. Solo AGREGA. Idempotente.
   ========================================================================= */
IF OBJECT_ID(N'dbo.StoredFile', N'U') IS NULL CREATE TABLE dbo.StoredFile (
    StoredFileId INT IDENTITY(1,1) PRIMARY KEY,
    PublicId UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_StoredFile_PublicId DEFAULT NEWID(),
    TenantId INT NOT NULL REFERENCES dbo.Tenant(TenantId),
    OwnerEntityLookupId INT NOT NULL REFERENCES dbo.LookupCode(LookupCodeId),
    OwnerId INT NOT NULL,
    Kind VARCHAR(30) NOT NULL,
    FileName NVARCHAR(200) NOT NULL,
    ContentType VARCHAR(100) NOT NULL,
    SizeBytes BIGINT NOT NULL,
    Sha256 CHAR(64) NOT NULL,
    StorageKey NVARCHAR(300) NOT NULL,
    IsEncrypted BIT NOT NULL CONSTRAINT DF_StoredFile_Encrypted DEFAULT 1,
    UploadedBy INT NULL,
    IsActive BIT NOT NULL CONSTRAINT DF_StoredFile_IsActive DEFAULT 1,
    CreatedAtUtc DATETIME2 NOT NULL CONSTRAINT DF_StoredFile_Created DEFAULT SYSUTCDATETIME(),
    CONSTRAINT CK_StoredFile_Kind CHECK (Kind IN ('SIGNATURE','DELIVERY_PHOTO','DAMAGE_PHOTO','DOCUMENT'))
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_StoredFile_PublicId' AND object_id = OBJECT_ID('dbo.StoredFile')) CREATE UNIQUE INDEX UX_StoredFile_PublicId ON dbo.StoredFile(PublicId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_StoredFile_Owner' AND object_id = OBJECT_ID('dbo.StoredFile')) CREATE INDEX IX_StoredFile_Owner ON dbo.StoredFile(OwnerEntityLookupId, OwnerId) INCLUDE (IsActive, Kind);
GO
MERGE dbo.LookupCode AS t
USING (VALUES
    (N'STORED_FILE', N'{"es":"Archivo","en":"File"}', 162)
) AS s (Code, LabelJson, Srt)
ON t.Entity = N'EntityType' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (N'EntityType', s.Code, s.LabelJson, s.Srt, 1, 1);
GO

/* =========================================================================
   2026-10-19 (bh) — Lote 129: NIVEL DE ZONA (Isla/Metro; dictado de Luis). ZoneGroup = grupo de zonas por compañía (código, nombre, orden, chofer por omisión del nivel). La zona de despacho
   gana su nivel (ZoneGroupId); la orden guarda la zona de su parada de entrega (DeliveryZoneId, resuelta por ZIP y pueblo) y de ahí sale su nivel para listas, filtros y vistas. Las tarifas
   del chofer (por pieza) y del contrato ganan un nivel OPCIONAL: con nivel aplican solo a las órdenes de ese nivel y ganan sobre la general; los índices únicos de «una sola fila abierta»
   se rehacen incluyendo el nivel (NULL cuenta como un valor). Solo AGREGA. Idempotente.
   ========================================================================= */
IF OBJECT_ID(N'dbo.ZoneGroup', N'U') IS NULL CREATE TABLE dbo.ZoneGroup (
    ZoneGroupId INT IDENTITY(1,1) PRIMARY KEY,
    TenantId INT NOT NULL REFERENCES dbo.Tenant(TenantId),
    Code NVARCHAR(20) NOT NULL,
    Name NVARCHAR(120) NULL,
    SortOrder INT NOT NULL CONSTRAINT DF_ZoneGroup_Sort DEFAULT 0,
    DefaultDriverId INT NULL REFERENCES dbo.Driver(DriverId),
    IsActive BIT NOT NULL CONSTRAINT DF_ZoneGroup_IsActive DEFAULT 1,
    CONSTRAINT UQ_ZoneGroup UNIQUE (TenantId, Code)
);
GO
IF COL_LENGTH('dbo.DispatchZone', 'ZoneGroupId') IS NULL ALTER TABLE dbo.DispatchZone ADD ZoneGroupId INT NULL CONSTRAINT FK_DispatchZone_ZoneGroup REFERENCES dbo.ZoneGroup(ZoneGroupId);
GO
IF COL_LENGTH('dbo.TransportOrder', 'DeliveryZoneId') IS NULL ALTER TABLE dbo.TransportOrder ADD DeliveryZoneId INT NULL CONSTRAINT FK_TransportOrder_DeliveryZone REFERENCES dbo.DispatchZone(DispatchZoneId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_TransportOrder_DeliveryZone' AND object_id = OBJECT_ID('dbo.TransportOrder')) CREATE INDEX IX_TransportOrder_DeliveryZone ON dbo.TransportOrder(DeliveryZoneId) WHERE DeliveryZoneId IS NOT NULL;
GO
IF COL_LENGTH('dbo.DriverDeliveryRate', 'ZoneGroupId') IS NULL ALTER TABLE dbo.DriverDeliveryRate ADD ZoneGroupId INT NULL CONSTRAINT FK_DriverDeliveryRate_ZoneGroup REFERENCES dbo.ZoneGroup(ZoneGroupId);
GO
IF EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UQ_DriverDeliveryRate_Open' AND object_id = OBJECT_ID('dbo.DriverDeliveryRate')) DROP INDEX UQ_DriverDeliveryRate_Open ON dbo.DriverDeliveryRate;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UQ_DriverDeliveryRate_Open2' AND object_id = OBJECT_ID('dbo.DriverDeliveryRate'))
    CREATE UNIQUE INDEX UQ_DriverDeliveryRate_Open2 ON dbo.DriverDeliveryRate(DriverId, ServiceTypeLookupId, PackageTypeLookupId, ZoneGroupId) WHERE EffectiveTo IS NULL AND IsActive = 1;
GO
IF COL_LENGTH('dbo.RateComponent', 'ZoneGroupId') IS NULL ALTER TABLE dbo.RateComponent ADD ZoneGroupId INT NULL CONSTRAINT FK_RateComponent_ZoneGroup REFERENCES dbo.ZoneGroup(ZoneGroupId);
GO
IF EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UQ_RateComponent_Open' AND object_id = OBJECT_ID('dbo.RateComponent')) DROP INDEX UQ_RateComponent_Open ON dbo.RateComponent;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UQ_RateComponent_Open2' AND object_id = OBJECT_ID('dbo.RateComponent'))
    CREATE UNIQUE INDEX UQ_RateComponent_Open2 ON dbo.RateComponent(TenantId, ContractId, ComponentTypeLookupId, ServiceTypeLookupId, PackageTypeLookupId, ZoneGroupId) WHERE EffectiveTo IS NULL AND IsActive = 1;
GO
MERGE dbo.LookupCode AS t
USING (VALUES
    (N'ZONE_GROUP', N'{"es":"Nivel de zona","en":"Zone level"}', 163)
) AS s (Code, LabelJson, Srt)
ON t.Entity = N'EntityType' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (N'EntityType', s.Code, s.LabelJson, s.Srt, 1, 1);
GO

/* =========================================================================
   2026-10-19 (bi) — Lote 131 (P11): archivos con VARIAS líneas por orden (caso AxisCare, para cualquier cliente). La plantilla de órdenes gana MultiLine (agrupa las filas por número de orden)
   y LineRulesJson (reglas que dicen qué líneas NO son pieza: descripción o factura; todo lo demás es pieza). Solo AGREGA. Idempotente.
   ========================================================================= */
IF COL_LENGTH('dbo.ImportTemplate', 'MultiLine') IS NULL
    ALTER TABLE dbo.ImportTemplate ADD MultiLine BIT NOT NULL CONSTRAINT DF_ImportTemplate_MultiLine DEFAULT 0;
GO
IF COL_LENGTH('dbo.ImportTemplate', 'LineRulesJson') IS NULL
    ALTER TABLE dbo.ImportTemplate ADD LineRulesJson NVARCHAR(MAX) NULL;
GO

/* =========================================================================
   2026-10-19 (bj) — Lote 132 (P11): INTEGRACIONES. dbo.Integration (de dónde o a dónde van los datos, con qué plantilla y cuándo; con su CUENTA DE SERVICIO y su rol),
   dbo.IntegrationRun (bitácora de corridas), dbo.IntegrationFileLog (archivos procesados con su hash SHA-256: el mismo contenido no se procesa dos veces) y dbo.IntegrationInboxItem
   (la bandeja de lo que no se pudo procesar solo: motivo exacto y datos tal como llegaron, para corregir y reprocesar; el detalle se purga pasados los días de retención).
   NotificationRule.ScopeKey: regla de aviso administrada por una integración (solo dispara con los avisos de esa integración).
   Módulo INTEGRATIONS (apagado: se enciende por compañía) y permisos integrations.view / .create / .create.transport / .create.warehouse / .create.files / .manage / .inbox
   -> TenantAdmin de la plantilla Y de los roles YA CLONADOS de cada compañía. EntityTypes INTEGRATION e INTEGRATION_INBOX. Solo AGREGA. Idempotente.
   ========================================================================= */
IF OBJECT_ID(N'dbo.Integration', N'U') IS NULL CREATE TABLE dbo.Integration (
    IntegrationId       INT IDENTITY(1,1) CONSTRAINT PK_Integration PRIMARY KEY,
    PublicId            UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_Integration_PublicId DEFAULT NEWID(),
    TenantId            INT NOT NULL CONSTRAINT FK_Integration_Tenant REFERENCES dbo.Tenant(TenantId),
    Name                NVARCHAR(120) NOT NULL,
    Description         NVARCHAR(400) NULL,
    Direction           VARCHAR(10) NOT NULL CONSTRAINT DF_Integration_Direction DEFAULT 'INBOUND',
    ClientId            INT NULL CONSTRAINT FK_Integration_Client REFERENCES dbo.Client(ClientId),
    ConnectorKind       VARCHAR(20) NOT NULL CONSTRAINT DF_Integration_Connector DEFAULT 'MANUAL',
    ConnectorConfigJson NVARCHAR(MAX) NULL,
    SecretEnc           VARBINARY(MAX) NULL,
    ImportTemplateId    INT NULL CONSTRAINT FK_Integration_Template REFERENCES dbo.ImportTemplate(ImportTemplateId),
    ScheduleKind        VARCHAR(10) NOT NULL CONSTRAINT DF_Integration_ScheduleKind DEFAULT 'MANUAL',
    IntervalSeconds     INT NULL,
    NextRunUtc          DATETIME2 NULL,
    ScopesJson          NVARCHAR(MAX) NOT NULL CONSTRAINT DF_Integration_Scopes DEFAULT '[]',
    ServiceUserId       INT NULL CONSTRAINT FK_Integration_ServiceUser REFERENCES dbo.AspNetUsers(Id),
    ServiceRoleId       INT NULL CONSTRAINT FK_Integration_ServiceRole REFERENCES dbo.Role(RoleId),
    NotifyUserIdsJson   NVARCHAR(MAX) NOT NULL CONSTRAINT DF_Integration_Notify DEFAULT '[]',
    NotifyRuleId        INT NULL,
    RetentionDays       INT NOT NULL CONSTRAINT DF_Integration_Retention DEFAULT 30,
    IsActive            BIT NOT NULL CONSTRAINT DF_Integration_IsActive DEFAULT 1,
    LastStartedUtc      DATETIME2 NULL,
    LastFinishedUtc     DATETIME2 NULL,
    LastStatus          VARCHAR(10) NOT NULL CONSTRAINT DF_Integration_LastStatus DEFAULT 'NEVER',
    LastMessage         NVARCHAR(400) NULL,
    LockedBy            NVARCHAR(80) NULL,
    LockedUntilUtc      DATETIME2 NULL,
    CreatedAtUtc        DATETIME2 NOT NULL CONSTRAINT DF_Integration_CreatedAtUtc DEFAULT SYSUTCDATETIME(),
    CreatedBy           INT NULL CONSTRAINT FK_Integration_CreatedBy REFERENCES dbo.AspNetUsers(Id),
    UpdatedAtUtc        DATETIME2 NULL,
    UpdatedBy           INT NULL CONSTRAINT FK_Integration_UpdatedBy REFERENCES dbo.AspNetUsers(Id),
    RowVersion          ROWVERSION,
    CONSTRAINT UQ_Integration_Name UNIQUE (TenantId, Name),
    CONSTRAINT UQ_Integration_PublicId UNIQUE (PublicId),
    CONSTRAINT CK_Integration_Direction CHECK (Direction IN ('INBOUND', 'OUTBOUND')),
    CONSTRAINT CK_Integration_Connector CHECK (ConnectorKind IN ('FOLDER', 'MANUAL', 'EMAIL', 'SFTP')),
    CONSTRAINT CK_Integration_Schedule CHECK ((ScheduleKind = 'MANUAL' AND IntervalSeconds IS NULL) OR (ScheduleKind = 'INTERVAL' AND IntervalSeconds BETWEEN 60 AND 604800)),
    CONSTRAINT CK_Integration_Status CHECK (LastStatus IN ('NEVER', 'RUNNING', 'OK', 'PARTIAL', 'FAILED')),
    CONSTRAINT CK_Integration_Retention CHECK (RetentionDays BETWEEN 1 AND 365)
);
GO
IF OBJECT_ID(N'dbo.IntegrationRun', N'U') IS NULL CREATE TABLE dbo.IntegrationRun (
    IntegrationRunId    BIGINT IDENTITY(1,1) CONSTRAINT PK_IntegrationRun PRIMARY KEY,
    TenantId            INT NOT NULL CONSTRAINT FK_IntegrationRun_Tenant REFERENCES dbo.Tenant(TenantId),
    IntegrationId       INT NOT NULL CONSTRAINT FK_IntegrationRun_Integration REFERENCES dbo.Integration(IntegrationId),
    StartedUtc          DATETIME2 NOT NULL CONSTRAINT DF_IntegrationRun_Started DEFAULT SYSUTCDATETIME(),
    FinishedUtc         DATETIME2 NULL,
    Status              VARCHAR(10) NOT NULL CONSTRAINT DF_IntegrationRun_Status DEFAULT 'RUNNING',
    TriggeredBy         VARCHAR(10) NOT NULL CONSTRAINT DF_IntegrationRun_Trigger DEFAULT 'MANUAL',
    TriggeredByUserId   INT NULL CONSTRAINT FK_IntegrationRun_User REFERENCES dbo.AspNetUsers(Id),
    FilesRead           INT NOT NULL CONSTRAINT DF_IntegrationRun_Files DEFAULT 0,
    OrdersCreated       INT NOT NULL CONSTRAINT DF_IntegrationRun_Orders DEFAULT 0,
    Rejected            INT NOT NULL CONSTRAINT DF_IntegrationRun_Rejected DEFAULT 0,
    Message             NVARCHAR(1000) NULL,
    CONSTRAINT CK_IntegrationRun_Status CHECK (Status IN ('RUNNING', 'OK', 'PARTIAL', 'FAILED'))
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_IntegrationRun_Integration' AND object_id = OBJECT_ID('dbo.IntegrationRun'))
    CREATE INDEX IX_IntegrationRun_Integration ON dbo.IntegrationRun(TenantId, IntegrationId, IntegrationRunId DESC);
GO
IF OBJECT_ID(N'dbo.IntegrationFileLog', N'U') IS NULL CREATE TABLE dbo.IntegrationFileLog (
    IntegrationFileLogId BIGINT IDENTITY(1,1) CONSTRAINT PK_IntegrationFileLog PRIMARY KEY,
    TenantId            INT NOT NULL CONSTRAINT FK_IntegrationFileLog_Tenant REFERENCES dbo.Tenant(TenantId),
    IntegrationId       INT NOT NULL CONSTRAINT FK_IntegrationFileLog_Integration REFERENCES dbo.Integration(IntegrationId),
    IntegrationRunId    BIGINT NOT NULL CONSTRAINT FK_IntegrationFileLog_Run REFERENCES dbo.IntegrationRun(IntegrationRunId),
    FileName            NVARCHAR(260) NOT NULL,
    Sha256              CHAR(64) NOT NULL,
    SizeBytes           BIGINT NOT NULL CONSTRAINT DF_IntegrationFileLog_Size DEFAULT 0,
    Result              VARCHAR(12) NOT NULL CONSTRAINT DF_IntegrationFileLog_Result DEFAULT 'PROCESSED',
    Message             NVARCHAR(1000) NULL,
    OrdersCreated       INT NOT NULL CONSTRAINT DF_IntegrationFileLog_Orders DEFAULT 0,
    Rejected            INT NOT NULL CONSTRAINT DF_IntegrationFileLog_Rejected DEFAULT 0,
    ProcessedUtc        DATETIME2 NOT NULL CONSTRAINT DF_IntegrationFileLog_Processed DEFAULT SYSUTCDATETIME(),
    CONSTRAINT CK_IntegrationFileLog_Result CHECK (Result IN ('PROCESSED', 'DUPLICATE', 'FAILED', 'REPROCESSED'))
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_IntegrationFileLog_Hash' AND object_id = OBJECT_ID('dbo.IntegrationFileLog'))
    CREATE UNIQUE INDEX UX_IntegrationFileLog_Hash ON dbo.IntegrationFileLog(IntegrationId, Sha256) WHERE Result = 'PROCESSED';
GO
IF OBJECT_ID(N'dbo.IntegrationInboxItem', N'U') IS NULL CREATE TABLE dbo.IntegrationInboxItem (
    IntegrationInboxItemId BIGINT IDENTITY(1,1) CONSTRAINT PK_IntegrationInboxItem PRIMARY KEY,
    TenantId            INT NOT NULL CONSTRAINT FK_IntegrationInbox_Tenant REFERENCES dbo.Tenant(TenantId),
    IntegrationId       INT NOT NULL CONSTRAINT FK_IntegrationInbox_Integration REFERENCES dbo.Integration(IntegrationId),
    IntegrationRunId    BIGINT NOT NULL CONSTRAINT FK_IntegrationInbox_Run REFERENCES dbo.IntegrationRun(IntegrationRunId),
    IntegrationFileLogId BIGINT NULL CONSTRAINT FK_IntegrationInbox_File REFERENCES dbo.IntegrationFileLog(IntegrationFileLogId),
    SourceRow           INT NULL,
    ReferenceKey        NVARCHAR(80) NULL,
    Reason              NVARCHAR(1000) NOT NULL,
    DataJson            NVARCHAR(MAX) NULL,
    Status              VARCHAR(12) NOT NULL CONSTRAINT DF_IntegrationInbox_Status DEFAULT 'PENDING',
    CreatedAtUtc        DATETIME2 NOT NULL CONSTRAINT DF_IntegrationInbox_Created DEFAULT SYSUTCDATETIME(),
    ResolvedAtUtc       DATETIME2 NULL,
    ResolvedBy          INT NULL CONSTRAINT FK_IntegrationInbox_ResolvedBy REFERENCES dbo.AspNetUsers(Id),
    Note                NVARCHAR(400) NULL,
    OrderPublicId       UNIQUEIDENTIFIER NULL,
    RowVersion          ROWVERSION,
    CONSTRAINT CK_IntegrationInbox_Status CHECK (Status IN ('PENDING', 'REPROCESSED', 'DISCARDED'))
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_IntegrationInbox_Status' AND object_id = OBJECT_ID('dbo.IntegrationInboxItem'))
    CREATE INDEX IX_IntegrationInbox_Status ON dbo.IntegrationInboxItem(TenantId, IntegrationId, Status, IntegrationInboxItemId DESC);
GO
IF COL_LENGTH('dbo.NotificationRule', 'ScopeKey') IS NULL ALTER TABLE dbo.NotificationRule ADD ScopeKey VARCHAR(40) NULL;
GO
MERGE dbo.LookupCode AS t
USING (VALUES
    (N'INTEGRATION', N'{"es":"Integración","en":"Integration"}', 164),
    (N'INTEGRATION_INBOX', N'{"es":"Bandeja de integración","en":"Integration inbox"}', 165)
) AS s (Code, LabelJson, Srt)
ON t.Entity = N'EntityType' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (N'EntityType', s.Code, s.LabelJson, s.Srt, 1, 1);
GO
MERGE dbo.ModuleDefinition AS t
USING (VALUES
 ('INTEGRATIONS', N'Integraciones', N'Integrations', N'Entrada y salida de datos por carpeta, correo, SFTP y API, con bandeja de lo que no se pudo procesar', N'Sistema', NULL, 130)
) AS s(ModuleKey, Name, NameEn, Description, Category, DependsOnModuleKey, SortOrder)
ON t.ModuleKey = s.ModuleKey
WHEN MATCHED THEN UPDATE SET Name = s.Name, NameEn = s.NameEn, Description = s.Description, Category = s.Category, DependsOnModuleKey = s.DependsOnModuleKey, SortOrder = s.SortOrder, IsActive = 1
WHEN NOT MATCHED THEN INSERT (ModuleKey, Name, NameEn, Description, Category, DependsOnModuleKey, SortOrder) VALUES (s.ModuleKey, s.Name, s.NameEn, s.Description, s.Category, s.DependsOnModuleKey, s.SortOrder);
GO
-- Permisos (categoría ADMIN)
MERGE dbo.Permission AS t
USING (VALUES
    ('integrations.view', N'{"es":"Ver las integraciones y su historial","en":"View integrations and their history"}'),
    ('integrations.create', N'{"es":"Crear integraciones (base; además el permiso de cada familia)","en":"Create integrations (base; plus each family''s permission)"}'),
    ('integrations.create.transport', N'{"es":"Crear integraciones de transporte (órdenes, tracking, facturas, consignatarios, perfil)","en":"Create transport integrations (orders, tracking, invoices, consignees, profile)"}'),
    ('integrations.create.warehouse', N'{"es":"Crear integraciones de almacén (inventario, productos, recibo, despacho, ajustes, transferencias, órdenes de compra y venta)","en":"Create warehouse integrations (inventory, products, receiving, dispatch, adjustments, transfers, purchase and sales orders)"}'),
    ('integrations.create.files', N'{"es":"Crear integraciones por archivo (carpeta, SFTP, correo)","en":"Create file integrations (folder, SFTP, email)"}'),
    ('integrations.manage', N'{"es":"Administrar integraciones (editar, apagar, correr ahora)","en":"Manage integrations (edit, turn off, run now)"}'),
    ('integrations.inbox', N'{"es":"Trabajar la bandeja de las integraciones (corregir, reprocesar, descartar)","en":"Work the integrations inbox (fix, reprocess, discard)"}')
) AS s (Code, LabelJson)
ON t.Code = s.Code
WHEN NOT MATCHED THEN INSERT (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES (s.Code, (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'ADMIN'), s.LabelJson, 1);
GO
-- Plantilla de sistema (TenantId NULL) y roles ya clonados de cada compañía: TenantAdmin
INSERT INTO dbo.RolePermission (RoleId, PermissionId)
SELECT r.RoleId, p.PermissionId
FROM dbo.Role r
JOIN dbo.Permission p ON p.Code LIKE 'integrations.%'
WHERE r.Name IN ('TenantAdmin')
  AND NOT EXISTS (SELECT 1 FROM dbo.RolePermission rp WHERE rp.RoleId = r.RoleId AND rp.PermissionId = p.PermissionId);
GO

/* =========================================================================
   2026-10-19 (bk) — Lote 134 (P11): conector FTP (además de SFTP). El CHECK de dbo.Integration.ConnectorKind ahora admite 'FTP'. Solo AMPLÍA. Idempotente.
   ========================================================================= */
IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_Integration_Connector' AND parent_object_id = OBJECT_ID('dbo.Integration') AND definition NOT LIKE '%''FTP''%')
BEGIN
    ALTER TABLE dbo.Integration DROP CONSTRAINT CK_Integration_Connector;
END
GO
IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_Integration_Connector' AND parent_object_id = OBJECT_ID('dbo.Integration'))
    ALTER TABLE dbo.Integration ADD CONSTRAINT CK_Integration_Connector CHECK (ConnectorKind IN ('FOLDER', 'MANUAL', 'EMAIL', 'SFTP', 'FTP'));
GO

/* =========================================================================
   2026-10-19 (bl) — Lote 135 (P11): API DE LOS CLIENTES. El conector 'API' (el cliente llama a Teikem con una llave), dbo.IntegrationApiKey (llave pública tk_…, hash SHA-256 del secreto, límite
   de uso por minuto, vencimiento, revocación) y dbo.IntegrationApiLog (bitácora de cada solicitud, 30 días). Solo AMPLÍA. Idempotente.
   ========================================================================= */
IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_Integration_Connector' AND parent_object_id = OBJECT_ID('dbo.Integration') AND definition NOT LIKE '%''API''%')
    ALTER TABLE dbo.Integration DROP CONSTRAINT CK_Integration_Connector;
GO
IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_Integration_Connector' AND parent_object_id = OBJECT_ID('dbo.Integration'))
    ALTER TABLE dbo.Integration ADD CONSTRAINT CK_Integration_Connector CHECK (ConnectorKind IN ('FOLDER', 'MANUAL', 'EMAIL', 'SFTP', 'FTP', 'API'));
GO
IF OBJECT_ID(N'dbo.IntegrationApiKey', N'U') IS NULL CREATE TABLE dbo.IntegrationApiKey (
    IntegrationApiKeyId INT IDENTITY(1,1) CONSTRAINT PK_IntegrationApiKey PRIMARY KEY,
    TenantId            INT NOT NULL CONSTRAINT FK_IntegrationApiKey_Tenant REFERENCES dbo.Tenant(TenantId),
    IntegrationId       INT NOT NULL CONSTRAINT FK_IntegrationApiKey_Integration REFERENCES dbo.Integration(IntegrationId),
    KeyId               VARCHAR(40) NOT NULL,
    SecretHash          CHAR(64) NOT NULL,
    SecretLast4         VARCHAR(4) NOT NULL,
    Label               NVARCHAR(80) NOT NULL,
    RateLimitPerMinute  INT NOT NULL CONSTRAINT DF_IntegrationApiKey_Rate DEFAULT 60,
    IsActive            BIT NOT NULL CONSTRAINT DF_IntegrationApiKey_IsActive DEFAULT 1,
    ExpiresAtUtc        DATETIME2 NULL,
    LastUsedUtc         DATETIME2 NULL,
    CreatedAtUtc        DATETIME2 NOT NULL CONSTRAINT DF_IntegrationApiKey_Created DEFAULT SYSUTCDATETIME(),
    CreatedBy           INT NULL CONSTRAINT FK_IntegrationApiKey_CreatedBy REFERENCES dbo.AspNetUsers(Id),
    RevokedAtUtc        DATETIME2 NULL,
    RevokedBy           INT NULL CONSTRAINT FK_IntegrationApiKey_RevokedBy REFERENCES dbo.AspNetUsers(Id),
    CONSTRAINT UQ_IntegrationApiKey_KeyId UNIQUE (KeyId),
    CONSTRAINT CK_IntegrationApiKey_Rate CHECK (RateLimitPerMinute BETWEEN 1 AND 6000)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_IntegrationApiKey_Integration' AND object_id = OBJECT_ID('dbo.IntegrationApiKey'))
    CREATE INDEX IX_IntegrationApiKey_Integration ON dbo.IntegrationApiKey(TenantId, IntegrationId);
GO
IF OBJECT_ID(N'dbo.IntegrationApiLog', N'U') IS NULL CREATE TABLE dbo.IntegrationApiLog (
    IntegrationApiLogId BIGINT IDENTITY(1,1) CONSTRAINT PK_IntegrationApiLog PRIMARY KEY,
    TenantId            INT NOT NULL CONSTRAINT FK_IntegrationApiLog_Tenant REFERENCES dbo.Tenant(TenantId),
    IntegrationApiKeyId INT NOT NULL CONSTRAINT FK_IntegrationApiLog_Key REFERENCES dbo.IntegrationApiKey(IntegrationApiKeyId),
    CreatedAtUtc        DATETIME2 NOT NULL CONSTRAINT DF_IntegrationApiLog_Created DEFAULT SYSUTCDATETIME(),
    Method              VARCHAR(8) NOT NULL,
    Path                NVARCHAR(300) NOT NULL,
    StatusCode          INT NOT NULL,
    DurationMs          INT NOT NULL CONSTRAINT DF_IntegrationApiLog_Ms DEFAULT 0
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_IntegrationApiLog_Key' AND object_id = OBJECT_ID('dbo.IntegrationApiLog'))
    CREATE INDEX IX_IntegrationApiLog_Key ON dbo.IntegrationApiLog(TenantId, IntegrationApiKeyId, IntegrationApiLogId DESC);
GO

/* =========================================================================
   2026-10-19 (bm) — Lote 136 (P11): WEBHOOKS DE SALIDA. dbo.IntegrationWebhook (URL del cliente, eventos, secreto de firma HMAC cifrado, suspensión automática, quitado lógico) y
   dbo.IntegrationWebhookDelivery (cada salida: cuerpo, intentos, siguiente intento; la bandeja de «salidas no entregadas» son las UNDELIVERED; se purga a los 30 días). Solo AMPLÍA. Idempotente.
   ========================================================================= */
IF OBJECT_ID(N'dbo.IntegrationWebhook', N'U') IS NULL CREATE TABLE dbo.IntegrationWebhook (
    IntegrationWebhookId INT IDENTITY(1,1) CONSTRAINT PK_IntegrationWebhook PRIMARY KEY,
    PublicId             UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_IntegrationWebhook_Public DEFAULT NEWID(),
    TenantId             INT NOT NULL CONSTRAINT FK_IntegrationWebhook_Tenant REFERENCES dbo.Tenant(TenantId),
    IntegrationId        INT NOT NULL CONSTRAINT FK_IntegrationWebhook_Integration REFERENCES dbo.Integration(IntegrationId),
    Url                  NVARCHAR(500) NOT NULL,
    EventsJson           NVARCHAR(400) NOT NULL CONSTRAINT DF_IntegrationWebhook_Events DEFAULT '[]',
    SecretEnc            VARBINARY(400) NOT NULL,
    SecretLast4          VARCHAR(4) NOT NULL,
    IsActive             BIT NOT NULL CONSTRAINT DF_IntegrationWebhook_IsActive DEFAULT 1,
    ConsecutiveFailures  INT NOT NULL CONSTRAINT DF_IntegrationWebhook_Failures DEFAULT 0,
    SuspendedAtUtc       DATETIME2 NULL,
    LastDeliveryUtc      DATETIME2 NULL,
    LastStatus           VARCHAR(12) NULL,
    CreatedAtUtc         DATETIME2 NOT NULL CONSTRAINT DF_IntegrationWebhook_Created DEFAULT SYSUTCDATETIME(),
    CreatedBy            INT NULL CONSTRAINT FK_IntegrationWebhook_CreatedBy REFERENCES dbo.AspNetUsers(Id),
    RemovedAtUtc         DATETIME2 NULL,
    CONSTRAINT UQ_IntegrationWebhook_Public UNIQUE (PublicId)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_IntegrationWebhook_Integration' AND object_id = OBJECT_ID('dbo.IntegrationWebhook'))
    CREATE INDEX IX_IntegrationWebhook_Integration ON dbo.IntegrationWebhook(TenantId, IntegrationId);
GO
IF OBJECT_ID(N'dbo.IntegrationWebhookDelivery', N'U') IS NULL CREATE TABLE dbo.IntegrationWebhookDelivery (
    IntegrationWebhookDeliveryId BIGINT IDENTITY(1,1) CONSTRAINT PK_IntegrationWebhookDelivery PRIMARY KEY,
    TenantId             INT NOT NULL CONSTRAINT FK_IntegrationWebhookDelivery_Tenant REFERENCES dbo.Tenant(TenantId),
    IntegrationWebhookId INT NOT NULL CONSTRAINT FK_IntegrationWebhookDelivery_Webhook REFERENCES dbo.IntegrationWebhook(IntegrationWebhookId),
    EventId              UNIQUEIDENTIFIER NOT NULL,
    EventType            VARCHAR(40) NOT NULL,
    PayloadJson          NVARCHAR(MAX) NOT NULL,
    Status               VARCHAR(12) NOT NULL CONSTRAINT DF_IntegrationWebhookDelivery_Status DEFAULT 'PENDING',
    AttemptCount         INT NOT NULL CONSTRAINT DF_IntegrationWebhookDelivery_Attempts DEFAULT 0,
    NextAttemptUtc       DATETIME2 NOT NULL CONSTRAINT DF_IntegrationWebhookDelivery_Next DEFAULT SYSUTCDATETIME(),
    LastAttemptUtc       DATETIME2 NULL,
    ResponseCode         INT NULL,
    Error                NVARCHAR(500) NULL,
    CreatedAtUtc         DATETIME2 NOT NULL CONSTRAINT DF_IntegrationWebhookDelivery_Created DEFAULT SYSUTCDATETIME(),
    DeliveredAtUtc       DATETIME2 NULL,
    ResolvedBy           INT NULL CONSTRAINT FK_IntegrationWebhookDelivery_ResolvedBy REFERENCES dbo.AspNetUsers(Id),
    CONSTRAINT CK_IntegrationWebhookDelivery_Status CHECK (Status IN ('PENDING', 'DELIVERED', 'UNDELIVERED', 'DISCARDED'))
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_IntegrationWebhookDelivery_Due' AND object_id = OBJECT_ID('dbo.IntegrationWebhookDelivery'))
    CREATE INDEX IX_IntegrationWebhookDelivery_Due ON dbo.IntegrationWebhookDelivery(TenantId, Status, NextAttemptUtc);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_IntegrationWebhookDelivery_Webhook' AND object_id = OBJECT_ID('dbo.IntegrationWebhookDelivery'))
    CREATE INDEX IX_IntegrationWebhookDelivery_Webhook ON dbo.IntegrationWebhookDelivery(TenantId, IntegrationWebhookId, IntegrationWebhookDeliveryId);
GO

/* =========================================================================
   2026-10-19 (bn) — Lote 137 (P11): FORMATO DEL ARCHIVO DE UNA INTEGRACIÓN (hoja de Excel, JSON y XML con mapeo por ruta). dbo.Integration.FormatJson (NULL = CSV como siempre). Solo AMPLÍA. Idempotente.
   ========================================================================= */
IF COL_LENGTH('dbo.Integration', 'FormatJson') IS NULL ALTER TABLE dbo.Integration ADD FormatJson NVARCHAR(MAX) NULL;
GO

/* =========================================================================
   2026-10-19 (bo) — Lote 137b (P11): INTEGRACIONES DE SALIDA. dbo.Integration.OutputJson (qué manda: estatus, disparador, formato, columnas y la API saliente), el conector 'HTTP' (API saliente genérica),
   dbo.IntegrationOutput (cada envío: contenido ya armado, intentos y siguiente intento; los UNDELIVERED son la bandeja de salidas) y dbo.IntegrationOutputOrder (las órdenes que esperan ir en un envío).
   Solo AMPLÍA. Idempotente.
   ========================================================================= */
IF COL_LENGTH('dbo.Integration', 'OutputJson') IS NULL ALTER TABLE dbo.Integration ADD OutputJson NVARCHAR(MAX) NULL;
GO
IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_Integration_Connector' AND parent_object_id = OBJECT_ID('dbo.Integration') AND definition NOT LIKE '%''HTTP''%')
    ALTER TABLE dbo.Integration DROP CONSTRAINT CK_Integration_Connector;
GO
IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_Integration_Connector' AND parent_object_id = OBJECT_ID('dbo.Integration'))
    ALTER TABLE dbo.Integration ADD CONSTRAINT CK_Integration_Connector CHECK (ConnectorKind IN ('FOLDER', 'MANUAL', 'EMAIL', 'SFTP', 'FTP', 'API', 'HTTP'));
GO
IF OBJECT_ID(N'dbo.IntegrationOutput', N'U') IS NULL CREATE TABLE dbo.IntegrationOutput (
    IntegrationOutputId BIGINT IDENTITY(1,1) CONSTRAINT PK_IntegrationOutput PRIMARY KEY,
    TenantId       INT NOT NULL CONSTRAINT FK_IntegrationOutput_Tenant REFERENCES dbo.Tenant(TenantId),
    IntegrationId  INT NOT NULL CONSTRAINT FK_IntegrationOutput_Integration REFERENCES dbo.Integration(IntegrationId),
    FileName       NVARCHAR(160) NOT NULL,
    Format         VARCHAR(4) NOT NULL,
    OrderCount     INT NOT NULL CONSTRAINT DF_IntegrationOutput_Orders DEFAULT 0,
    Content        NVARCHAR(MAX) NOT NULL,
    SizeBytes      INT NOT NULL CONSTRAINT DF_IntegrationOutput_Size DEFAULT 0,
    Status         VARCHAR(12) NOT NULL CONSTRAINT DF_IntegrationOutput_Status DEFAULT 'PENDING',
    AttemptCount   INT NOT NULL CONSTRAINT DF_IntegrationOutput_Attempts DEFAULT 0,
    NextAttemptUtc DATETIME2 NOT NULL CONSTRAINT DF_IntegrationOutput_Next DEFAULT SYSUTCDATETIME(),
    LastAttemptUtc DATETIME2 NULL,
    ResponseCode   INT NULL,
    Error          NVARCHAR(500) NULL,
    CreatedAtUtc   DATETIME2 NOT NULL CONSTRAINT DF_IntegrationOutput_Created DEFAULT SYSUTCDATETIME(),
    SentAtUtc      DATETIME2 NULL,
    ResolvedBy     INT NULL CONSTRAINT FK_IntegrationOutput_ResolvedBy REFERENCES dbo.AspNetUsers(Id),
    CONSTRAINT CK_IntegrationOutput_Status CHECK (Status IN ('PENDING', 'SENT', 'UNDELIVERED', 'DISCARDED')),
    CONSTRAINT CK_IntegrationOutput_Format CHECK (Format IN ('CSV', 'JSON', 'XML'))
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_IntegrationOutput_Due' AND object_id = OBJECT_ID('dbo.IntegrationOutput'))
    CREATE INDEX IX_IntegrationOutput_Due ON dbo.IntegrationOutput(TenantId, Status, NextAttemptUtc);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_IntegrationOutput_Integration' AND object_id = OBJECT_ID('dbo.IntegrationOutput'))
    CREATE INDEX IX_IntegrationOutput_Integration ON dbo.IntegrationOutput(TenantId, IntegrationId, IntegrationOutputId);
GO
IF OBJECT_ID(N'dbo.IntegrationOutputOrder', N'U') IS NULL CREATE TABLE dbo.IntegrationOutputOrder (
    IntegrationOutputOrderId BIGINT IDENTITY(1,1) CONSTRAINT PK_IntegrationOutputOrder PRIMARY KEY,
    TenantId            INT NOT NULL CONSTRAINT FK_IntegrationOutputOrder_Tenant REFERENCES dbo.Tenant(TenantId),
    IntegrationId       INT NOT NULL CONSTRAINT FK_IntegrationOutputOrder_Integration REFERENCES dbo.Integration(IntegrationId),
    TransportOrderId    INT NOT NULL CONSTRAINT FK_IntegrationOutputOrder_Order REFERENCES dbo.TransportOrder(TransportOrderId),
    StatusCode          VARCHAR(30) NOT NULL,
    QueuedAtUtc         DATETIME2 NOT NULL CONSTRAINT DF_IntegrationOutputOrder_Queued DEFAULT SYSUTCDATETIME(),
    IntegrationOutputId BIGINT NULL CONSTRAINT FK_IntegrationOutputOrder_Output REFERENCES dbo.IntegrationOutput(IntegrationOutputId)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_IntegrationOutputOrder_Queue' AND object_id = OBJECT_ID('dbo.IntegrationOutputOrder'))
    CREATE INDEX IX_IntegrationOutputOrder_Queue ON dbo.IntegrationOutputOrder(TenantId, IntegrationId, IntegrationOutputId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_IntegrationOutputOrder_Open' AND object_id = OBJECT_ID('dbo.IntegrationOutputOrder'))
    CREATE UNIQUE INDEX UX_IntegrationOutputOrder_Open ON dbo.IntegrationOutputOrder(IntegrationId, TransportOrderId, StatusCode) WHERE IntegrationOutputId IS NULL;
GO

/* ----------------------------------------------------------------------------
   2026-10-20 — Rotacion obligatoria o sugerida en las salidas.
   - dbo.Tenant.RotationEnforcement VARCHAR(10) NOT NULL DEFAULT 'SUGGEST' (CHECK SUGGEST|ENFORCE): SUGGEST = el sistema propone el lote/posicion que
     toca y se puede cambiar (las pantallas advierten); ENFORCE = el sistema escoge solo y el servidor rechaza (409) una posicion o lote distintos.
     SUGGEST para todas las companias existentes (asi era siempre). Solo AGREGA. Idempotente.
   ---------------------------------------------------------------------------- */
IF COL_LENGTH('dbo.Tenant', 'RotationEnforcement') IS NULL
    ALTER TABLE dbo.Tenant ADD RotationEnforcement VARCHAR(10) NOT NULL CONSTRAINT DF_Tenant_RotationEnforcement DEFAULT 'SUGGEST';
GO
IF OBJECT_ID('dbo.CK_Tenant_RotationEnforcement', 'C') IS NULL
    ALTER TABLE dbo.Tenant ADD CONSTRAINT CK_Tenant_RotationEnforcement CHECK (RotationEnforcement IN ('SUGGEST', 'ENFORCE'));
GO

/* ----------------------------------------------------------------------------
   2026-10-20 — Avisos de inventario (Lote 141).
   - dbo.Tenant.InventoryExpiryWarnDays INT NOT NULL DEFAULT 30 (1 a 365): dias de anticipacion del aviso de lotes por vencer.
   - dbo.Tenant.InventoryNoMovementDays INT NOT NULL DEFAULT 90 (1 a 3650): dias sin movimientos del aviso de productos sin movimiento.
   Solo AGREGA. Idempotente. Los eventos (INVENTORY_*) y el trabajo INVENTORY_ALERT_SCAN se registran desde codigo: no hay datos que sembrar.
   ---------------------------------------------------------------------------- */
IF COL_LENGTH('dbo.Tenant', 'InventoryExpiryWarnDays') IS NULL
    ALTER TABLE dbo.Tenant ADD InventoryExpiryWarnDays INT NOT NULL CONSTRAINT DF_Tenant_InventoryExpiryWarnDays DEFAULT 30;
GO
IF COL_LENGTH('dbo.Tenant', 'InventoryNoMovementDays') IS NULL
    ALTER TABLE dbo.Tenant ADD InventoryNoMovementDays INT NOT NULL CONSTRAINT DF_Tenant_InventoryNoMovementDays DEFAULT 90;
GO
IF OBJECT_ID('dbo.CK_Tenant_InventoryExpiryWarnDays', 'C') IS NULL
    ALTER TABLE dbo.Tenant ADD CONSTRAINT CK_Tenant_InventoryExpiryWarnDays CHECK (InventoryExpiryWarnDays BETWEEN 1 AND 365);
GO
IF OBJECT_ID('dbo.CK_Tenant_InventoryNoMovementDays', 'C') IS NULL
    ALTER TABLE dbo.Tenant ADD CONSTRAINT CK_Tenant_InventoryNoMovementDays CHECK (InventoryNoMovementDays BETWEEN 1 AND 3650);
GO

/* ----------------------------------------------------------------------------
   2026-10-20 — Rotacion por tipo de producto: con lote (FEFO o FIFO) y sin lote ni series (FIFO o por posicion).
   - dbo.Tenant.RotationMethodNoLot VARCHAR(10) NOT NULL DEFAULT 'FIFO' (CHECK FIFO|POSITION): metodo de los productos SIN lote y por serie (no vencen).
     dbo.Tenant.RotationMethod (FEFO|FIFO) pasa a ser el de los productos CON lote; no cambia ningun valor existente.
   - dbo.Product.RotationMethod: la excepcion del producto ahora admite tambien POSITION (CHECK FEFO|FIFO|POSITION). Una excepcion que no aplica al tipo del
     producto (p. ej. FEFO en uno sin lote) se ignora al resolver y manda el de la compania para ese tipo.
   Solo AGREGA o AMPLIA un CHECK. Idempotente.
   ---------------------------------------------------------------------------- */
IF COL_LENGTH('dbo.Tenant', 'RotationMethodNoLot') IS NULL
    ALTER TABLE dbo.Tenant ADD RotationMethodNoLot VARCHAR(10) NOT NULL CONSTRAINT DF_Tenant_RotationMethodNoLot DEFAULT 'FIFO';
GO
IF OBJECT_ID('dbo.CK_Tenant_RotationMethodNoLot', 'C') IS NULL
    ALTER TABLE dbo.Tenant ADD CONSTRAINT CK_Tenant_RotationMethodNoLot CHECK (RotationMethodNoLot IN ('FIFO', 'POSITION'));
GO
IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_Product_RotationMethod' AND parent_object_id = OBJECT_ID('dbo.Product') AND definition NOT LIKE '%POSITION%')
    ALTER TABLE dbo.Product DROP CONSTRAINT CK_Product_RotationMethod;
GO
IF OBJECT_ID('dbo.CK_Product_RotationMethod', 'C') IS NULL
    ALTER TABLE dbo.Product ADD CONSTRAINT CK_Product_RotationMethod CHECK (RotationMethod IS NULL OR RotationMethod IN ('FEFO', 'FIFO', 'POSITION'));
GO

/* ----------------------------------------------------------------------------
   2026-10-20 — Aviso de salida (Lote 143): el dueño de la mercancia (un cliente de almacen) avisa que quiere que el almacen saque. Sin precio.
   - dbo.ExitNotice, dbo.ExitNoticeLine (reservado / pendiente / despachado) y dbo.ExitNoticeReservation (que saldo reservo cada linea; el ledger reserva por saldo).
   - dbo.PickBatch.ExitNoticeId y dbo.PickBatchLine.ExitNoticeLineId enlazan la recoleccion con el aviso que atiende (NULL = recoleccion normal).
   - Contador EXITNOTICE (SAL-#####, por compania, ClientId NULL): se amplia CK_NumberSequence_Kind. La fila del contador la crea el API.
   - Dominio de estatus ExitNoticeStatus (REQUESTED inicial -> PARTIAL -> SHIPPED; CANCELLED) y EntityType EXIT_NOTICE.
   - Permiso exitnotice.create (crear, modificar, cancelar y atender el pendiente); ver usa inventory.view y despachar warehouse.pick. Se agrega a los roles ya
     clonados (TenantAdmin y WarehouseOperator). Solo AGREGA. Idempotente. El modulo es WMS_LOTSERIAL (ya existe).
   ---------------------------------------------------------------------------- */
IF OBJECT_ID(N'dbo.ExitNotice', N'U') IS NULL CREATE TABLE dbo.ExitNotice (
    ExitNoticeId   INT IDENTITY(1,1) CONSTRAINT PK_ExitNotice PRIMARY KEY,
    PublicId       UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_ExitNotice_PublicId DEFAULT NEWID(),
    TenantId       INT NOT NULL CONSTRAINT FK_ExitNotice_Tenant REFERENCES dbo.Tenant(TenantId),
    Number         VARCHAR(40) NOT NULL,
    WarehouseId    INT NOT NULL CONSTRAINT FK_ExitNotice_Warehouse REFERENCES dbo.Warehouse(WarehouseId),
    ClientId       INT NOT NULL CONSTRAINT FK_ExitNotice_Client REFERENCES dbo.Client(ClientId),
    Reference      NVARCHAR(80) NULL,
    Destination    NVARCHAR(200) NULL,
    RequestedBy    INT NULL CONSTRAINT FK_ExitNotice_RequestedBy REFERENCES dbo.AspNetUsers(Id),
    RequestedDate  DATE NOT NULL,
    RequiredDate   DATE NULL,
    Notes          NVARCHAR(500) NULL,
    StatusCodeId   INT NOT NULL CONSTRAINT FK_ExitNotice_Status REFERENCES dbo.StatusCode(StatusCodeId),
    RequestedAtUtc DATETIME2 NULL,
    CreatedAtUtc   DATETIME2 NOT NULL CONSTRAINT DF_ExitNotice_CreatedAtUtc DEFAULT SYSUTCDATETIME(),
    CreatedBy      INT NULL CONSTRAINT FK_ExitNotice_CreatedBy REFERENCES dbo.AspNetUsers(Id),
    UpdatedAtUtc   DATETIME2 NULL,
    UpdatedBy      INT NULL CONSTRAINT FK_ExitNotice_UpdatedBy REFERENCES dbo.AspNetUsers(Id),
    RowVersion     ROWVERSION NOT NULL,
    CONSTRAINT UQ_ExitNotice_PublicId UNIQUE (PublicId),
    CONSTRAINT UQ_ExitNotice_Number UNIQUE (TenantId, Number)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_ExitNotice_Client' AND object_id = OBJECT_ID('dbo.ExitNotice'))
    CREATE INDEX IX_ExitNotice_Client ON dbo.ExitNotice(TenantId, ClientId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_ExitNotice_Status' AND object_id = OBJECT_ID('dbo.ExitNotice'))
    CREATE INDEX IX_ExitNotice_Status ON dbo.ExitNotice(TenantId, StatusCodeId);
GO
IF OBJECT_ID(N'dbo.ExitNoticeLine', N'U') IS NULL CREATE TABLE dbo.ExitNoticeLine (
    ExitNoticeLineId INT IDENTITY(1,1) CONSTRAINT PK_ExitNoticeLine PRIMARY KEY,
    TenantId       INT NOT NULL CONSTRAINT FK_ExitNoticeLine_Tenant REFERENCES dbo.Tenant(TenantId),
    ExitNoticeId   INT NOT NULL CONSTRAINT FK_ExitNoticeLine_Notice REFERENCES dbo.ExitNotice(ExitNoticeId),
    [LineNo]       INT NOT NULL,
    ProductId      INT NOT NULL CONSTRAINT FK_ExitNoticeLine_Product REFERENCES dbo.Product(ProductId),
    LotId          INT NULL CONSTRAINT FK_ExitNoticeLine_Lot REFERENCES dbo.InventoryLot(LotId),
    QtyOrdered     DECIMAL(14,3) NOT NULL,
    QtyReserved    DECIMAL(14,3) NOT NULL CONSTRAINT DF_ExitNoticeLine_QtyReserved DEFAULT 0,
    QtyBackordered DECIMAL(14,3) NOT NULL CONSTRAINT DF_ExitNoticeLine_QtyBackordered DEFAULT 0,
    QtyShipped     DECIMAL(14,3) NOT NULL CONSTRAINT DF_ExitNoticeLine_QtyShipped DEFAULT 0,
    IsClosed       BIT NOT NULL CONSTRAINT DF_ExitNoticeLine_IsClosed DEFAULT 0,
    CONSTRAINT CK_ExitNoticeLine_Qty CHECK (QtyOrdered > 0 AND QtyReserved >= 0 AND QtyBackordered >= 0 AND QtyShipped >= 0)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_ExitNoticeLine_No' AND object_id = OBJECT_ID('dbo.ExitNoticeLine'))
    CREATE UNIQUE INDEX UX_ExitNoticeLine_No ON dbo.ExitNoticeLine(ExitNoticeId, [LineNo]);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_ExitNoticeLine_Product' AND object_id = OBJECT_ID('dbo.ExitNoticeLine'))
    CREATE INDEX IX_ExitNoticeLine_Product ON dbo.ExitNoticeLine(TenantId, ProductId);
GO
IF OBJECT_ID(N'dbo.ExitNoticeReservation', N'U') IS NULL CREATE TABLE dbo.ExitNoticeReservation (
    ExitNoticeReservationId INT IDENTITY(1,1) CONSTRAINT PK_ExitNoticeReservation PRIMARY KEY,
    TenantId         INT NOT NULL CONSTRAINT FK_ExitNoticeReservation_Tenant REFERENCES dbo.Tenant(TenantId),
    ExitNoticeLineId INT NOT NULL CONSTRAINT FK_ExitNoticeReservation_Line REFERENCES dbo.ExitNoticeLine(ExitNoticeLineId),
    WarehouseId      INT NOT NULL CONSTRAINT FK_ExitNoticeReservation_Warehouse REFERENCES dbo.Warehouse(WarehouseId),
    WarehouseBinId   INT NOT NULL CONSTRAINT FK_ExitNoticeReservation_Bin REFERENCES dbo.WarehouseBin(WarehouseBinId),
    LotId            INT NULL CONSTRAINT FK_ExitNoticeReservation_Lot REFERENCES dbo.InventoryLot(LotId),
    Quantity         DECIMAL(14,3) NOT NULL,
    CONSTRAINT CK_ExitNoticeReservation_Qty CHECK (Quantity > 0)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_ExitNoticeReservation_Line' AND object_id = OBJECT_ID('dbo.ExitNoticeReservation'))
    CREATE INDEX IX_ExitNoticeReservation_Line ON dbo.ExitNoticeReservation(ExitNoticeLineId);
GO

IF COL_LENGTH('dbo.PickBatch', 'ExitNoticeId') IS NULL
    ALTER TABLE dbo.PickBatch ADD ExitNoticeId INT NULL CONSTRAINT FK_PickBatch_ExitNotice REFERENCES dbo.ExitNotice(ExitNoticeId);
GO
IF COL_LENGTH('dbo.PickBatchLine', 'ExitNoticeLineId') IS NULL
    ALTER TABLE dbo.PickBatchLine ADD ExitNoticeLineId INT NULL CONSTRAINT FK_PickBatchLine_ExitNoticeLine REFERENCES dbo.ExitNoticeLine(ExitNoticeLineId);
GO

-- Contador EXITNOTICE (SAL-#####)
IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_NumberSequence_Kind' AND parent_object_id = OBJECT_ID('dbo.NumberSequence')
           AND definition NOT LIKE '%EXITNOTICE%')
BEGIN
    ALTER TABLE dbo.NumberSequence DROP CONSTRAINT CK_NumberSequence_Kind;
    ALTER TABLE dbo.NumberSequence ADD CONSTRAINT CK_NumberSequence_Kind CHECK (Kind IN ('ORDER','INVOICE','PACKAGE','PACKBATCH','WORKORDER','TRIP','RECEIPT','CYCLECOUNT','CROSSDOCK','PURCHASE','RENTAL','RENTALRETURN','MANUALISSUE','MULTIADJUST','SALESORDER','BILLINVOICE','CREDITNOTE','SALESRETURN','CODREMIT','DRIVERSETTLE','WAYBILL','EXITNOTICE'));
END
GO

-- Dominio de estatus ExitNoticeStatus y sus estatus
MERGE dbo.CatalogDomain AS t
USING (SELECT N'ExitNoticeStatus' AS DomainKey) AS s ON t.DomainKey = s.DomainKey
WHEN NOT MATCHED THEN
    INSERT (DomainKey, Scope, LabelJson, IsSystem, IsActive)
    VALUES (N'ExitNoticeStatus', 2, N'{"es":"Estatus del aviso de salida","en":"Exit notice status"}', 1, 1);
GO
MERGE dbo.StatusCode AS t
USING (
    SELECT v.Code, v.LabelJson, v.Color, v.Srt, v.Init, k.LookupCodeId AS StageKindLookupId
    FROM (VALUES
        (N'REQUESTED', N'{"es":"Solicitado","en":"Requested"}',                 '#3B82F6', 1, 1, 'PIPELINE'),
        -- PARTIAL y SHIPPED son LATERALES (como en la orden de venta): deshacer una recoleccion reabre el aviso
        (N'PARTIAL',   N'{"es":"Despachado parcial","en":"Partially shipped"}', '#F59E0B', 2, 0, 'LATERAL'),
        (N'SHIPPED',   N'{"es":"Despachado","en":"Shipped"}',                   '#10B981', 3, 0, 'LATERAL'),
        (N'CANCELLED', N'{"es":"Cancelado","en":"Cancelled"}',                  '#6B7280', 4, 0, 'TERMINAL')
    ) AS v (Code, LabelJson, Color, Srt, Init, Kind)
    JOIN dbo.LookupCode k ON k.Entity = N'StageKind' AND k.InternalCode = v.Kind
) AS s
ON t.Entity = N'ExitNoticeStatus' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, ColorHex, SortOrder, StageKindLookupId, IsInitial, IsActive)
    VALUES (N'ExitNoticeStatus', s.Code, s.LabelJson, s.Color, s.Srt, s.StageKindLookupId, s.Init, 1);
GO

-- EntityType de la bitacora y del historial de estatus
MERGE dbo.LookupCode AS t
USING (VALUES
    (N'EXIT_NOTICE', N'{"es":"Aviso de salida","en":"Exit notice"}', 127)
) AS s (Code, LabelJson, Srt)
ON t.Entity = N'EntityType' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (N'EntityType', s.Code, s.LabelJson, s.Srt, 1, 1);
GO

-- Permiso exitnotice.create
MERGE dbo.Permission AS t
USING (VALUES
    ('exitnotice.create', N'{"es":"Crear, modificar y cancelar avisos de salida y atender su pendiente","en":"Create, edit and cancel exit notices and handle their backorder"}')
) AS s (Code, LabelJson)
ON t.Code = s.Code
WHEN NOT MATCHED THEN
    INSERT (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES (s.Code, (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'WAREHOUSE'), s.LabelJson, 1);
GO
-- TenantAdmin y operador de almacen (plantilla y roles YA clonados): el PermissionSeeder solo propaga a los roles lo que es nuevo en su corrida
INSERT INTO dbo.RolePermission (RoleId, PermissionId)
SELECT r.RoleId, p.PermissionId
FROM dbo.Role r
JOIN dbo.Permission p ON p.Code = 'exitnotice.create'
WHERE r.Name IN ('TenantAdmin', 'WarehouseOperator')
  AND NOT EXISTS (SELECT 1 FROM dbo.RolePermission rp WHERE rp.RoleId = r.RoleId AND rp.PermissionId = p.PermissionId);
GO

/* ----------------------------------------------------------------------------
   2026-10-20 — El despacho exige documento (Lote 145).
   - dbo.Tenant.DispatchRequirement VARCHAR(15) NOT NULL DEFAULT 'FREE' (CHECK FREE|ANY_DOCUMENT|EXIT_NOTICE|SALES_ORDER): FREE = como siempre; los demas
     rechazan (409) el despacho manual sin documento. Empacar queda fuera. FREE para todas las companias existentes. Solo AGREGA. Idempotente.
   ---------------------------------------------------------------------------- */
IF COL_LENGTH('dbo.Tenant', 'DispatchRequirement') IS NULL
    ALTER TABLE dbo.Tenant ADD DispatchRequirement VARCHAR(15) NOT NULL CONSTRAINT DF_Tenant_DispatchRequirement DEFAULT 'FREE';
GO
IF OBJECT_ID('dbo.CK_Tenant_DispatchRequirement', 'C') IS NULL
    ALTER TABLE dbo.Tenant ADD CONSTRAINT CK_Tenant_DispatchRequirement CHECK (DispatchRequirement IN ('FREE', 'ANY_DOCUMENT', 'EXIT_NOTICE', 'SALES_ORDER'));
GO

/* ----------------------------------------------------------------------------
   2026-10-20 — Capa de costo por linea de recibo (Lote 147).
   - dbo.AsnLine.UnitPrice DECIMAL(18,4) NULL: precio unitario opcional del aviso de llegada (solo avisos de un cliente).
   - dbo.ReceiptLine.UnitCost DECIMAL(18,4) NULL y CostSource VARCHAR(10) NULL (PO|ASN|PRODUCT): costo congelado al confirmar el recibo (la linea ES la capa).
     Prioridad: costo de la linea de la orden de compra > precio del aviso > Product.PurchaseCost. Sin sincronizacion en ningun sentido.
   Los recibos ya confirmados quedan sin capa (NULL): no se inventa costo historico. Solo AGREGA. Idempotente.
   ---------------------------------------------------------------------------- */
IF COL_LENGTH('dbo.AsnLine', 'UnitPrice') IS NULL
    ALTER TABLE dbo.AsnLine ADD UnitPrice DECIMAL(18,4) NULL;
GO
IF OBJECT_ID('dbo.CK_AsnLine_UnitPrice', 'C') IS NULL
    ALTER TABLE dbo.AsnLine ADD CONSTRAINT CK_AsnLine_UnitPrice CHECK (UnitPrice IS NULL OR UnitPrice >= 0);
GO
IF COL_LENGTH('dbo.ReceiptLine', 'UnitCost') IS NULL
    ALTER TABLE dbo.ReceiptLine ADD UnitCost DECIMAL(18,4) NULL;
GO
IF COL_LENGTH('dbo.ReceiptLine', 'CostSource') IS NULL
    ALTER TABLE dbo.ReceiptLine ADD CostSource VARCHAR(10) NULL;
GO
IF OBJECT_ID('dbo.CK_ReceiptLine_Cost', 'C') IS NULL
    ALTER TABLE dbo.ReceiptLine ADD CONSTRAINT CK_ReceiptLine_Cost CHECK ((UnitCost IS NULL AND CostSource IS NULL) OR (UnitCost >= 0 AND CostSource IN ('PO', 'ASN', 'PRODUCT')));
GO

/* ----------------------------------------------------------------------------
   2026-10-20 — Valuacion del inventario (Lote 148).
   - dbo.Tenant.ValuationMethod VARCHAR(10) NOT NULL DEFAULT 'AVERAGE' (CHECK AVERAGE|LAYERS): costo promedio (por omision) o por capas (lo primero que entro). Con el, el
     costo congelado de las salidas sale de las capas del Lote 147 y el reporte «Valor del inventario» valua lo que hay en mano. AVERAGE para todas las companias existentes.
   - Permiso inventory.value (ver el valor del inventario, con costos): TenantAdmin y Billing (plantilla y roles YA clonados; el PermissionSeeder solo propaga lo nuevo en su corrida).
   Solo AGREGA. Idempotente.
   ---------------------------------------------------------------------------- */
IF COL_LENGTH('dbo.Tenant', 'ValuationMethod') IS NULL
    ALTER TABLE dbo.Tenant ADD ValuationMethod VARCHAR(10) NOT NULL CONSTRAINT DF_Tenant_ValuationMethod DEFAULT 'AVERAGE';
GO
IF OBJECT_ID('dbo.CK_Tenant_ValuationMethod', 'C') IS NULL
    ALTER TABLE dbo.Tenant ADD CONSTRAINT CK_Tenant_ValuationMethod CHECK (ValuationMethod IN ('AVERAGE', 'LAYERS'));
GO
MERGE dbo.Permission AS t
USING (VALUES
    ('inventory.value', N'{"es":"Ver el valor del inventario","en":"View inventory value"}')
) AS s (Code, LabelJson)
ON t.Code = s.Code
WHEN NOT MATCHED THEN
    INSERT (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES (s.Code, (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'WAREHOUSE'), s.LabelJson, 1);
GO
INSERT INTO dbo.RolePermission (RoleId, PermissionId)
SELECT r.RoleId, p.PermissionId
FROM dbo.Role r
JOIN dbo.Permission p ON p.Code = 'inventory.value'
WHERE r.Name IN ('TenantAdmin', 'Billing')
  AND NOT EXISTS (SELECT 1 FROM dbo.RolePermission rp WHERE rp.RoleId = r.RoleId AND rp.PermissionId = p.PermissionId);
GO

/* ----------------------------------------------------------------------------
   2026-10-20 — El recibo exige documento (Lote 149).
   - dbo.Tenant.ReceiptRequirement VARCHAR(15) NOT NULL DEFAULT 'FREE' (CHECK FREE|ANY_DOCUMENT|ASN|PURCHASE_ORDER): FREE = como siempre; los demas rechazan (409) el recibo
     a ciegas o la devolucion manual sin documento, o contra un documento de otro tipo. Los recibos de una devolucion de venta quedan fuera. FREE para todas las companias existentes.
   Solo AGREGA. Idempotente.
   ---------------------------------------------------------------------------- */
IF COL_LENGTH('dbo.Tenant', 'ReceiptRequirement') IS NULL
    ALTER TABLE dbo.Tenant ADD ReceiptRequirement VARCHAR(15) NOT NULL CONSTRAINT DF_Tenant_ReceiptRequirement DEFAULT 'FREE';
GO
IF OBJECT_ID('dbo.CK_Tenant_ReceiptRequirement', 'C') IS NULL
    ALTER TABLE dbo.Tenant ADD CONSTRAINT CK_Tenant_ReceiptRequirement CHECK (ReceiptRequirement IN ('FREE', 'ANY_DOCUMENT', 'ASN', 'PURCHASE_ORDER'));
GO

/* ----------------------------------------------------------------------------
   2026-10-20 — Permiso de ACCESO por item del menu (Lote 152).
   - Categoria nueva MENU («Acceso al menu», orden 0) con los 44 permisos de entrada, en el orden del menu: los 16 que ya existian y servian (orders.view, trips.scan, trips.view, claims.view, rental.view,
     sales.view, purchasing.view, billing.view, cod.view, driverpay.view, clients.read, locations.read, fleet.view, integrations.view, notifications.send, admin.audit) se MUEVEN a esa categoria con su codigo
     y su etiqueta nueva, y se crean 28 (pulse.view, dispatch.view, warehouses.view, bins.view, products.view, suppliers.view, notices.view, receipts.view, pickbatches.view, adjustments.view, counts.view,
     crossdock.view, kardex.view, purchaseaccounting.view, dispatchaccounting.view, tax.view, drivers.view, reports.view, customfields.view, indicators.view, charts.view, printers.view, users.view,
     devices.view, catalogs.view, notifications.view, jobs.view, settings.view).
   - Nadie pierde un item: cada rol (plantillas y ya clonados) que tenia el permiso que antes daba la entrada recibe los nuevos que lo reemplazan; pulse.view lo reciben todos los roles. Solo AGREGA a los roles.
   Idempotente.
   ---------------------------------------------------------------------------- */
IF NOT EXISTS (SELECT 1 FROM dbo.LookupCode WHERE Entity = N'PermissionCategory' AND InternalCode = N'MENU')
    INSERT INTO dbo.LookupCode (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (N'PermissionCategory', N'MENU', N'{"es":"Acceso al menú","en":"Menu access"}', 0, 1, 1);
GO
MERGE dbo.Permission AS t
USING (VALUES
    ('pulse.view', N'{"es":"Pulso del día: entrar y ver","en":"Day pulse: open and view"}'),
    ('orders.view', N'{"es":"Envíos: entrar y ver","en":"Shipments: open and view"}'),
    ('trips.scan', N'{"es":"Estación de escaneo: entrar y ver","en":"Scan station: open and view"}'),
    ('dispatch.view', N'{"es":"Sala de despacho: entrar y ver","en":"Dispatch room: open and view"}'),
    ('trips.view', N'{"es":"Monitoreo de ruta: entrar y ver","en":"Route monitor: open and view"}'),
    ('claims.view', N'{"es":"Reclamaciones: entrar y ver","en":"Claims: open and view"}'),
    ('warehouses.view', N'{"es":"Almacenes: entrar y ver","en":"Warehouses: open and view"}'),
    ('bins.view', N'{"es":"Posiciones: entrar y ver","en":"Bins: open and view"}'),
    ('products.view', N'{"es":"Productos e inventario: entrar y ver","en":"Products & inventory: open and view"}'),
    ('suppliers.view', N'{"es":"Proveedores: entrar y ver","en":"Suppliers: open and view"}'),
    ('notices.view', N'{"es":"Llegadas y salidas: entrar y ver","en":"Arrivals & departures: open and view"}'),
    ('receipts.view', N'{"es":"Recibo: entrar y ver","en":"Receiving: open and view"}'),
    ('pickbatches.view', N'{"es":"Recolección y empaque: entrar y ver","en":"Picking & packing: open and view"}'),
    ('adjustments.view', N'{"es":"Transferencias y ajustes: entrar y ver","en":"Transfers & adjustments: open and view"}'),
    ('counts.view', N'{"es":"Conteo cíclico: entrar y ver","en":"Cycle count: open and view"}'),
    ('crossdock.view', N'{"es":"Cruce de plataforma: entrar y ver","en":"Cross-dock: open and view"}'),
    ('rental.view', N'{"es":"Rentas: entrar y ver","en":"Rentals: open and view"}'),
    ('kardex.view', N'{"es":"Kárdex de movimientos: entrar y ver","en":"Movement ledger: open and view"}'),
    ('purchasing.view', N'{"es":"Compras: entrar y ver","en":"Purchases: open and view"}'),
    ('purchaseaccounting.view', N'{"es":"Contabilización de compras: entrar y ver","en":"Purchase accounting: open and view"}'),
    ('sales.view', N'{"es":"Ventas: entrar y ver","en":"Sales: open and view"}'),
    ('dispatchaccounting.view', N'{"es":"Contabilización de despachos: entrar y ver","en":"Dispatch accounting: open and view"}'),
    ('billing.view', N'{"es":"Facturación: entrar y ver","en":"Billing: open and view"}'),
    ('cod.view', N'{"es":"Procesar entregas: entrar y ver","en":"Process deliveries: open and view"}'),
    ('driverpay.view', N'{"es":"Liquidación a choferes: entrar y ver","en":"Driver settlement: open and view"}'),
    ('tax.view', N'{"es":"Impuestos: entrar y ver","en":"Taxes: open and view"}'),
    ('clients.read', N'{"es":"Clientes y contratos: entrar y ver","en":"Clients & contracts: open and view"}'),
    ('locations.read', N'{"es":"Consignatarios: entrar y ver","en":"Consignees: open and view"}'),
    ('drivers.view', N'{"es":"Choferes y tarifas: entrar y ver","en":"Drivers & rates: open and view"}'),
    ('fleet.view', N'{"es":"Flota y mantenimiento: entrar y ver","en":"Fleet & maintenance: open and view"}'),
    ('reports.view', N'{"es":"Vistas e informes: entrar y ver","en":"Views & reports: open and view"}'),
    ('customfields.view', N'{"es":"Campos personalizados: entrar y ver","en":"Custom fields: open and view"}'),
    ('indicators.view', N'{"es":"Indicadores: entrar y ver","en":"Indicators: open and view"}'),
    ('charts.view', N'{"es":"Gráficos: entrar y ver","en":"Charts: open and view"}'),
    ('printers.view', N'{"es":"Impresoras y labels: entrar y ver","en":"Printers & labels: open and view"}'),
    ('users.view', N'{"es":"Roles y usuarios: entrar y ver","en":"Roles & users: open and view"}'),
    ('devices.view', N'{"es":"Aparatos móviles: entrar y ver","en":"Mobile devices: open and view"}'),
    ('catalogs.view', N'{"es":"Listas de valores: entrar y ver","en":"Value lists: open and view"}'),
    ('integrations.view', N'{"es":"Integraciones / API: entrar y ver","en":"Integrations / API: open and view"}'),
    ('notifications.view', N'{"es":"Reglas de aviso: entrar y ver","en":"Notification rules: open and view"}'),
    ('notifications.send', N'{"es":"Enviar avisos: entrar y ver","en":"Send notices: open and view"}'),
    ('jobs.view', N'{"es":"Trabajos programados: entrar y ver","en":"Scheduled jobs: open and view"}'),
    ('admin.audit', N'{"es":"Seguridad y auditoría: entrar y ver","en":"Security & audit: open and view"}'),
    ('settings.view', N'{"es":"Ajustes de la compañía: entrar y ver","en":"Tenant settings: open and view"}')
) AS s (Code, LabelJson)
ON t.Code = s.Code
WHEN MATCHED THEN
    UPDATE SET LabelJson = s.LabelJson,
               CategoryLookupId = (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'MENU')
WHEN NOT MATCHED THEN
    INSERT (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES (s.Code, (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'MENU'), s.LabelJson, 1);
GO
-- 2026-10-21 (Lote 185): estas dos migraciones de datos (acceso por ítem y pulse.view) se aplican UNA SOLA VEZ (marca dbo.AppliedMigration). Antes se repetían en cada db-update y devolvían a un rol el
-- acceso que el administrador le había quitado. En las bases que ya las tenían se aplican una última vez y desde ahí lo quitado se queda quitado.
IF OBJECT_ID(N'dbo.AppliedMigration', N'U') IS NULL CREATE TABLE dbo.AppliedMigration (Code VARCHAR(60) NOT NULL PRIMARY KEY, AppliedAtUtc DATETIME2 NOT NULL CONSTRAINT DF_AppliedMigration_At DEFAULT SYSUTCDATETIME());
GO
IF NOT EXISTS (SELECT 1 FROM dbo.AppliedMigration WHERE Code = 'L152_MENU_GRANTS')
BEGIN
-- el permiso que antes daba la entrada => los de acceso que lo reemplazan (a todos los roles, plantillas y clonados)
INSERT INTO dbo.RolePermission (RoleId, PermissionId)
SELECT DISTINCT rp.RoleId, pn.PermissionId
FROM (VALUES
    ('inventory.view', 'warehouses.view'),
    ('inventory.view', 'bins.view'),
    ('inventory.view', 'products.view'),
    ('inventory.view', 'notices.view'),
    ('inventory.view', 'receipts.view'),
    ('inventory.view', 'pickbatches.view'),
    ('inventory.view', 'adjustments.view'),
    ('inventory.view', 'counts.view'),
    ('inventory.view', 'crossdock.view'),
    ('inventory.view', 'kardex.view'),
    ('purchasing.view', 'suppliers.view'),
    ('purchasing.view', 'purchaseaccounting.view'),
    ('trips.dispatch', 'dispatch.view'),
    ('billing.export', 'dispatchaccounting.view'),
    ('tax.manage', 'tax.view'),
    ('fleet.view', 'drivers.view'),
    ('analytics.view', 'reports.view'),
    ('analytics.view', 'indicators.view'),
    ('analytics.view', 'charts.view'),
    ('admin.customfields', 'customfields.view'),
    ('printers.manage', 'printers.view'),
    ('admin.users', 'users.view'),
    ('admin.roles', 'users.view'),
    ('devices.manage', 'devices.view'),
    ('admin.catalogs', 'catalogs.view'),
    ('notifications.manage', 'notifications.view'),
    ('jobs.manage', 'jobs.view'),
    ('admin.tenant', 'settings.view')
) AS g (OldCode, NewCode)
JOIN dbo.Permission po ON po.Code = g.OldCode
JOIN dbo.Permission pn ON pn.Code = g.NewCode
JOIN dbo.RolePermission rp ON rp.PermissionId = po.PermissionId
WHERE NOT EXISTS (SELECT 1 FROM dbo.RolePermission x WHERE x.RoleId = rp.RoleId AND x.PermissionId = pn.PermissionId);
-- pulse.view: todos los roles
INSERT INTO dbo.RolePermission (RoleId, PermissionId)
SELECT r.RoleId, p.PermissionId
FROM dbo.Role r
JOIN dbo.Permission p ON p.Code = 'pulse.view'
WHERE NOT EXISTS (SELECT 1 FROM dbo.RolePermission x WHERE x.RoleId = r.RoleId AND x.PermissionId = p.PermissionId);
INSERT INTO dbo.AppliedMigration (Code) VALUES ('L152_MENU_GRANTS');
END
GO
/* ----------------------------------------------------------------------------
   2026-10-20 (Lote 156) — Lo que el cliente puede crear solo desde su portal: dbo.Client.PortalCanCreateProducts / PortalCanCreateArrivals / PortalCanCreateExits
   (BIT NOT NULL DEFAULT 0). Las enciende el administrador de la compañía por cliente; apagadas por defecto: ningún cliente cambia de comportamiento. Idempotente.
   ---------------------------------------------------------------------------- */
IF COL_LENGTH('dbo.Client', 'PortalCanCreateProducts') IS NULL
    ALTER TABLE dbo.Client ADD PortalCanCreateProducts BIT NOT NULL CONSTRAINT DF_Client_PortalCanCreateProducts DEFAULT 0;
GO
IF COL_LENGTH('dbo.Client', 'PortalCanCreateArrivals') IS NULL
    ALTER TABLE dbo.Client ADD PortalCanCreateArrivals BIT NOT NULL CONSTRAINT DF_Client_PortalCanCreateArrivals DEFAULT 0;
GO
IF COL_LENGTH('dbo.Client', 'PortalCanCreateExits') IS NULL
    ALTER TABLE dbo.Client ADD PortalCanCreateExits BIT NOT NULL CONSTRAINT DF_Client_PortalCanCreateExits DEFAULT 0;
GO
/* ----------------------------------------------------------------------------
   2026-10-20 (Lote 157) — Vencimiento del lote en la línea del aviso de llegada: dbo.AsnLine.ExpiryDate DATE NULL. Solo con número de lote en un producto por lote; al recibir, el lote nace con
   esa fecha (antes el receptor la capturaba). Idempotente.
   ---------------------------------------------------------------------------- */
IF COL_LENGTH('dbo.AsnLine', 'ExpiryDate') IS NULL
    ALTER TABLE dbo.AsnLine ADD ExpiryDate DATE NULL;
GO
/* ----------------------------------------------------------------------------
   2026-10-20 (Lote 162) — Teléfonos: solo dígitos + prefijo internacional aparte (dictado de Luis).
   - dbo.ContactPoint.CountryCallingCode VARCHAR(4) NULL: prefijo del teléfono, solo dígitos y sin «+» ('1', '593'); null en los correos.
   - dbo.Supplier.PhoneCountryCallingCode VARCHAR(4) NULL: lo mismo para su teléfono.
   - Limpieza de lo ya guardado (idempotente: solo toca filas con prefijo vacío y un teléfono que, quitado el formato, son puros dígitos):
     el número queda sin formato y el prefijo es el de la compañía (dbo.Tenant.PhoneCountryCode sin «+»), o el «1» si venía «+1…» o con 11 dígitos
     empezando en 1 (con prefijo 1). Lo que traiga texto (extensión, letras) o un «+» con otro país NO se toca: queda con prefijo vacío para revisión manual.
   ---------------------------------------------------------------------------- */
IF COL_LENGTH('dbo.ContactPoint', 'CountryCallingCode') IS NULL
    ALTER TABLE dbo.ContactPoint ADD CountryCallingCode VARCHAR(4) NULL;
GO
IF COL_LENGTH('dbo.Supplier', 'PhoneCountryCallingCode') IS NULL
    ALTER TABLE dbo.Supplier ADD PhoneCountryCallingCode VARCHAR(4) NULL;
GO
;WITH P AS (
    SELECT cp.ContactPointId, cp.Value, REPLACE(t.PhoneCountryCode, '+', '') AS DefCc,
           REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(LTRIM(RTRIM(cp.Value)), ' ', ''), '-', ''), '(', ''), ')', ''), '.', ''), '+', '') AS Digits,
           CASE WHEN LTRIM(cp.Value) LIKE '+%' THEN 1 ELSE 0 END AS HasPlus
    FROM dbo.ContactPoint cp
    JOIN dbo.LookupCode lc ON lc.LookupCodeId = cp.ContactTypeLookupId AND lc.Entity = 'ContactType' AND lc.InternalCode IN ('PHONE', 'MOBILE', 'FAX', 'WHATSAPP')
    JOIN dbo.Tenant t ON t.TenantId = cp.TenantId
    WHERE cp.CountryCallingCode IS NULL
), R AS (
    SELECT ContactPointId, Digits, DefCc, HasPlus,
           CASE WHEN HasPlus = 1 AND Digits LIKE '1%' AND LEN(Digits) = 11 THEN '1'
                WHEN HasPlus = 1 AND DefCc <> '1' AND Digits LIKE DefCc + '%' THEN DefCc
                WHEN HasPlus = 0 THEN DefCc END AS Cc
    FROM P
    WHERE Digits <> '' AND Digits NOT LIKE '%[^0-9]%' AND LEN(Digits) BETWEEN 7 AND 15
)
UPDATE cp SET
    CountryCallingCode = R.Cc,
    Value = CASE WHEN R.Cc = '1' AND LEN(R.Digits) = 11 AND R.Digits LIKE '1%' THEN SUBSTRING(R.Digits, 2, 10)
                 WHEN R.HasPlus = 1 THEN SUBSTRING(R.Digits, LEN(R.Cc) + 1, 20)
                 ELSE R.Digits END
FROM dbo.ContactPoint cp
JOIN R ON R.ContactPointId = cp.ContactPointId
WHERE R.Cc IS NOT NULL;
GO
-- Proveedores: mismo criterio que arriba (solo filas con prefijo vacío y un teléfono que, sin formato, son puros dígitos).
;WITH Sp AS (
    SELECT s.SupplierId, REPLACE(t.PhoneCountryCode, '+', '') AS DefCc,
           REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(LTRIM(RTRIM(s.Phone)), ' ', ''), '-', ''), '(', ''), ')', ''), '.', ''), '+', '') AS Digits,
           CASE WHEN LTRIM(s.Phone) LIKE '+%' THEN 1 ELSE 0 END AS HasPlus
    FROM dbo.Supplier s
    JOIN dbo.Tenant t ON t.TenantId = s.TenantId
    WHERE s.PhoneCountryCallingCode IS NULL AND s.Phone IS NOT NULL
), R AS (
    SELECT SupplierId, Digits, HasPlus,
           CASE WHEN HasPlus = 1 AND Digits LIKE '1%' AND LEN(Digits) = 11 THEN '1'
                WHEN HasPlus = 1 AND DefCc <> '1' AND Digits LIKE DefCc + '%' THEN DefCc
                WHEN HasPlus = 0 THEN DefCc END AS Cc
    FROM Sp
    WHERE Digits <> '' AND Digits NOT LIKE '%[^0-9]%' AND LEN(Digits) BETWEEN 7 AND 15
)
UPDATE s SET
    PhoneCountryCallingCode = R.Cc,
    Phone = CASE WHEN R.Cc = '1' AND LEN(R.Digits) = 11 AND R.Digits LIKE '1%' THEN SUBSTRING(R.Digits, 2, 10)
                 WHEN R.HasPlus = 1 THEN SUBSTRING(R.Digits, LEN(R.Cc) + 1, 20)
                 ELSE R.Digits END
FROM dbo.Supplier s
JOIN R ON R.SupplierId = s.SupplierId
WHERE R.Cc IS NOT NULL;
GO
/* ----------------------------------------------------------------------------
   2026-10-20 (Lote 164) — Reclamaciones: el número pasa de REC-##### a RCL-##### (el recibo se queda con REC-#####; antes los dos compartían prefijo).
   Solo renombra las reclamaciones que todavía traen REC-. Idempotente (la segunda corrida no encuentra ninguna).
   ---------------------------------------------------------------------------- */
UPDATE dbo.Claim SET Number = 'RCL-' + SUBSTRING(Number, 5, 40) WHERE Number LIKE 'REC-%';
GO
/* ----------------------------------------------------------------------------
   2026-10-20 (Lote 165) — Estatus del envío en masculino (dictado de Luis: «orden» pasa a «envío»): Sometido, Recogido, Asignado, Entregado, Cancelado, Devuelto.
   Solo cambia la etiqueta en español (LabelJson); los códigos y las demás columnas no se tocan. Idempotente. «Sin asignar», «En tránsito», «Intento fallido» y «En almacén» no cambian.
   ---------------------------------------------------------------------------- */
UPDATE dbo.StatusCode SET LabelJson = N'{"es":"Sometido","en":"Submitted"}'  WHERE Entity = 'OrderStatus' AND InternalCode = 'SUBMITTED' AND LabelJson <> N'{"es":"Sometido","en":"Submitted"}';
UPDATE dbo.StatusCode SET LabelJson = N'{"es":"Recogido","en":"Picked up"}'    WHERE Entity = 'OrderStatus' AND InternalCode = 'PICKUP' AND LabelJson <> N'{"es":"Recogido","en":"Picked up"}';
UPDATE dbo.StatusCode SET LabelJson = N'{"es":"Asignado","en":"Assigned"}'     WHERE Entity = 'OrderStatus' AND InternalCode = 'ASSIGNED' AND LabelJson <> N'{"es":"Asignado","en":"Assigned"}';
UPDATE dbo.StatusCode SET LabelJson = N'{"es":"Entregado","en":"Delivered"}'   WHERE Entity = 'OrderStatus' AND InternalCode = 'DELIVERED' AND LabelJson <> N'{"es":"Entregado","en":"Delivered"}';
UPDATE dbo.StatusCode SET LabelJson = N'{"es":"Cancelado","en":"Cancelled"}'   WHERE Entity = 'OrderStatus' AND InternalCode = 'CANCELLED' AND LabelJson <> N'{"es":"Cancelado","en":"Cancelled"}';
UPDATE dbo.StatusCode SET LabelJson = N'{"es":"Devuelto","en":"Returned"}'     WHERE Entity = 'OrderStatus' AND InternalCode = 'RETURNED' AND LabelJson <> N'{"es":"Devuelto","en":"Returned"}';
GO
/* ----------------------------------------------------------------------------
   2026-10-20 (Lote 166) — Nombres sembrados del sistema en «envío» (dictado de Luis): el reporte «Órdenes» y los indicadores y gráficos de sistema de transporte cambian de nombre y descripción.
   Solo toca filas de sistema (IsSystem = 1) y no pisa un nombre que la compañía ya tenga. Idempotente: la segunda corrida no encuentra los nombres viejos.
   ---------------------------------------------------------------------------- */
UPDATE d SET d.Name = N'Envíos', d.DescriptionJson = N'{"es":"Envíos de transporte con empaque, consignatario, estatus y COD","en":"Transport shipments with pack batch, consignee, status and COD"}' FROM dbo.ReportDefinition d WHERE d.IsSystem = 1 AND d.Name = N'Órdenes' AND NOT EXISTS (SELECT 1 FROM dbo.ReportDefinition x WHERE x.TenantId = d.TenantId AND x.Name = N'Envíos');
UPDATE d SET d.Name = N'Envíos en curso', d.DescriptionJson = N'{"es":"Envíos activos confirmados y aún no entregados","en":"Active shipments confirmed and not yet delivered"}' FROM dbo.IndicatorDefinition d WHERE d.IsSystem = 1 AND d.Name = N'Órdenes en curso' AND NOT EXISTS (SELECT 1 FROM dbo.IndicatorDefinition x WHERE x.TenantId = d.TenantId AND x.Name = N'Envíos en curso');
UPDATE d SET d.Name = N'Envíos sin chofer asignado', d.DescriptionJson = N'{"es":"Envíos activos pendientes de despacho sin ruta con chofer ni entrega especial asignada","en":"Active shipments pending dispatch without a driver"}' FROM dbo.IndicatorDefinition d WHERE d.IsSystem = 1 AND d.Name = N'Órdenes sin chofer asignado' AND NOT EXISTS (SELECT 1 FROM dbo.IndicatorDefinition x WHERE x.TenantId = d.TenantId AND x.Name = N'Envíos sin chofer asignado');
UPDATE d SET d.Name = N'Envíos en excepción', d.DescriptionJson = N'{"es":"Envíos activos en espera, entrega parcial o fallida","en":"Active shipments on hold, partial or failed"}' FROM dbo.IndicatorDefinition d WHERE d.IsSystem = 1 AND d.Name = N'Órdenes en excepción' AND NOT EXISTS (SELECT 1 FROM dbo.IndicatorDefinition x WHERE x.TenantId = d.TenantId AND x.Name = N'Envíos en excepción');
UPDATE d SET d.Name = N'Envíos con SLA en riesgo', d.DescriptionJson = N'{"es":"Envíos abiertos a punto de pasar el SLA de su contrato o que ya lo pasaron","en":"Open shipments about to miss their contract SLA or already past it"}' FROM dbo.IndicatorDefinition d WHERE d.IsSystem = 1 AND d.Name = N'Órdenes con SLA en riesgo' AND NOT EXISTS (SELECT 1 FROM dbo.IndicatorDefinition x WHERE x.TenantId = d.TenantId AND x.Name = N'Envíos con SLA en riesgo');
UPDATE d SET d.Name = N'Envíos por estatus', d.DescriptionJson = N'{"es":"Distribución de los envíos de los últimos 30 días por estatus","en":"Shipments of the last 30 days by status"}' FROM dbo.ChartDefinition d WHERE d.IsSystem = 1 AND d.Name = N'Órdenes por estatus' AND NOT EXISTS (SELECT 1 FROM dbo.ChartDefinition x WHERE x.TenantId = d.TenantId AND x.Name = N'Envíos por estatus');
UPDATE d SET d.Name = N'Envíos por estado del SLA', d.DescriptionJson = N'{"es":"Envíos de los últimos 30 días con SLA, por estado (a tiempo, en riesgo, vencido, cumplido, fuera de SLA)","en":"Shipments of the last 30 days with an SLA, by state (on track, at risk, past due, met, missed)"}' FROM dbo.ChartDefinition d WHERE d.IsSystem = 1 AND d.Name = N'Órdenes por estado del SLA' AND NOT EXISTS (SELECT 1 FROM dbo.ChartDefinition x WHERE x.TenantId = d.TenantId AND x.Name = N'Envíos por estado del SLA');
UPDATE dbo.IndicatorDefinition SET DescriptionJson = N'{"es":"Suma del COD pendiente de cobro de los envíos activos no cancelados","en":"Sum of pending COD of active, non-cancelled shipments"}' WHERE IsSystem = 1 AND Name = N'COD por cobrar' AND DescriptionJson <> N'{"es":"Suma del COD pendiente de cobro de los envíos activos no cancelados","en":"Sum of pending COD of active, non-cancelled shipments"}';
UPDATE dbo.IndicatorDefinition SET DescriptionJson = N'{"es":"Porcentaje de los envíos entregados en los últimos 30 días (con SLA) que se entregaron dentro del plazo de su contrato","en":"Share of shipments delivered in the last 30 days (with an SLA) delivered within their contract deadline"}' WHERE IsSystem = 1 AND Name = N'Entregas dentro del SLA' AND DescriptionJson <> N'{"es":"Porcentaje de los envíos entregados en los últimos 30 días (con SLA) que se entregaron dentro del plazo de su contrato","en":"Share of shipments delivered in the last 30 days (with an SLA) delivered within their contract deadline"}';
GO
/* ----------------------------------------------------------------------------
   2026-10-21 (Lote 167) — Búsqueda global («Buscar o ejecutar»): índices para encontrar por prefijo sin recorrer la tabla.
   - dbo.ContactPoint (Value) para buscar por teléfono (los teléfonos se guardan solo con dígitos).
   - dbo.WarehouseBin (Code) para buscar una posición por código sin saber su almacén ni su zona.
   Idempotente.
   ---------------------------------------------------------------------------- */
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_ContactPoint_Value' AND object_id = OBJECT_ID('dbo.ContactPoint'))
    CREATE INDEX IX_ContactPoint_Value ON dbo.ContactPoint (Value) WHERE IsActive = 1;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_WarehouseBin_Code' AND object_id = OBJECT_ID('dbo.WarehouseBin'))
    CREATE INDEX IX_WarehouseBin_Code ON dbo.WarehouseBin (Code) WHERE IsRemoved = 0;
GO
/* ----------------------------------------------------------------------------
   2026-10-21 (Lote 168) — Avisos de flota (documentos de vehiculos y choferes por vencer o vencidos; mantenimiento proximo o vencido).
   - dbo.Tenant.FleetDocWarnDays INT NOT NULL DEFAULT 30 (1 a 365): dias de anticipacion del aviso de documentos por vencer.
   Solo AGREGA. Idempotente. Los eventos (FLEET_*) y el trabajo FLEET_ALERT_SCAN se registran desde codigo: no hay datos que sembrar.
   ---------------------------------------------------------------------------- */
IF COL_LENGTH('dbo.Tenant', 'FleetDocWarnDays') IS NULL
    ALTER TABLE dbo.Tenant ADD FleetDocWarnDays INT NOT NULL CONSTRAINT DF_Tenant_FleetDocWarnDays DEFAULT 30;
GO
IF OBJECT_ID('dbo.CK_Tenant_FleetDocWarnDays', 'C') IS NULL
    ALTER TABLE dbo.Tenant ADD CONSTRAINT CK_Tenant_FleetDocWarnDays CHECK (FleetDocWarnDays BETWEEN 1 AND 365);
GO
/* ----------------------------------------------------------------------------
   2026-10-21 (pendiente de la migración de Colavora §3) — Descripción larga de la línea de carga.
   - dbo.CargoLine.Description pasa de NVARCHAR(250) a NVARCHAR(MAX): el contenido de un envío (p. ej. los ítems de AxisCare, decenas por orden)
     va dentro de la descripción de la línea del paquete, no como una línea por ítem. Ningún índice incluye la columna.
   Idempotente: solo cambia si todavía no es MAX.
   ---------------------------------------------------------------------------- */
IF COL_LENGTH('dbo.CargoLine', 'Description') <> -1
    ALTER TABLE dbo.CargoLine ALTER COLUMN Description NVARCHAR(MAX) NOT NULL;
GO
/* ----------------------------------------------------------------------------
   2026-10-21 (Lote 170) — Numero del aviso de llegada (A5): LLE-##### por compania.
   - dbo.Asn.Number NVARCHAR(40) NOT NULL, unico por compania (UX_Asn_Number). Los avisos que ya existian se numeran en orden de creacion (por compania).
   - Contador ASN en dbo.NumberSequence (ClientId NULL): se amplia CK_NumberSequence_Kind y, para las companias con avisos, la fila del contador queda lista para seguir despues del ultimo numero.
   Solo AGREGA y completa. Idempotente.
   ---------------------------------------------------------------------------- */
IF COL_LENGTH('dbo.Asn', 'Number') IS NULL
    ALTER TABLE dbo.Asn ADD Number NVARCHAR(40) NULL;
GO
IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_NumberSequence_Kind' AND parent_object_id = OBJECT_ID('dbo.NumberSequence')
           AND definition NOT LIKE '%''ASN''%')
BEGIN
    ALTER TABLE dbo.NumberSequence DROP CONSTRAINT CK_NumberSequence_Kind;
    ALTER TABLE dbo.NumberSequence ADD CONSTRAINT CK_NumberSequence_Kind CHECK (Kind IN ('ORDER','INVOICE','PACKAGE','PACKBATCH','WORKORDER','TRIP','RECEIPT','CYCLECOUNT','CROSSDOCK','PURCHASE','RENTAL','RENTALRETURN','MANUALISSUE','MULTIADJUST','SALESORDER','BILLINVOICE','CREDITNOTE','SALESRETURN','CODREMIT','DRIVERSETTLE','WAYBILL','EXITNOTICE','ASN'));
END
GO
IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('dbo.Asn') AND name = 'Number' AND is_nullable = 1)
BEGIN
    -- los avisos existentes, en orden de creacion dentro de cada compania
    ;WITH n AS (SELECT AsnId, ROW_NUMBER() OVER (PARTITION BY TenantId ORDER BY AsnId) AS rn FROM dbo.Asn WHERE Number IS NULL)
    UPDATE a SET a.Number = 'LLE-' + RIGHT('00000' + CAST(n.rn AS VARCHAR(10)), 5)
    FROM dbo.Asn a JOIN n ON n.AsnId = a.AsnId;

    -- el contador de cada compania sigue despues del ultimo numero
    INSERT INTO dbo.NumberSequence (TenantId, Kind, ClientId, NextValue)
    SELECT a.TenantId, 'ASN', NULL, COUNT(*) + 1
    FROM dbo.Asn a
    WHERE NOT EXISTS (SELECT 1 FROM dbo.NumberSequence s WHERE s.TenantId = a.TenantId AND s.Kind = 'ASN' AND s.ClientId IS NULL)
    GROUP BY a.TenantId;

    ALTER TABLE dbo.Asn ALTER COLUMN Number NVARCHAR(40) NOT NULL;
END
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_Asn_Number' AND object_id = OBJECT_ID('dbo.Asn'))
    CREATE UNIQUE INDEX UX_Asn_Number ON dbo.Asn (TenantId, Number);
GO
/* ----------------------------------------------------------------------------
   2026-10-21 (Lote 171) — Asignar el aviso de llegada y el aviso de salida a una persona (B2): «Mis tareas» de la app.
   - dbo.Asn.AssignedToUserId INT NULL y dbo.ExitNotice.AssignedToUserId INT NULL (quien lo va a recibir / surtir; NULL = sin asignar).
   Solo AGREGA. Idempotente. Con llave foranea a dbo.AspNetUsers (igual que dbo.WarehouseTask.AssignedToUserId).
   ---------------------------------------------------------------------------- */
IF COL_LENGTH('dbo.Asn', 'AssignedToUserId') IS NULL
    ALTER TABLE dbo.Asn ADD AssignedToUserId INT NULL CONSTRAINT FK_Asn_AssignedTo REFERENCES dbo.AspNetUsers(Id);
GO
IF COL_LENGTH('dbo.ExitNotice', 'AssignedToUserId') IS NULL
    ALTER TABLE dbo.ExitNotice ADD AssignedToUserId INT NULL CONSTRAINT FK_ExitNotice_AssignedTo REFERENCES dbo.AspNetUsers(Id);
GO
/* ----------------------------------------------------------------------------
   2026-10-21 — Servicio y paquete por omisión de cada cliente (entrada rápida de envíos, dictado de Luis).
   - dbo.Client.DefaultServiceTypeLookupId / DefaultPackageTypeLookupId INT NULL → dbo.LookupCode: lo que la entrada rápida ya trae puesto al elegir
     el cliente (NULL = los de la compañía: Tenant.DefaultServiceTypeLookupId / DefaultPackageTypeLookupId).
   Solo AGREGA. Idempotente.
   ---------------------------------------------------------------------------- */
IF COL_LENGTH('dbo.Client', 'DefaultServiceTypeLookupId') IS NULL
    ALTER TABLE dbo.Client ADD DefaultServiceTypeLookupId INT NULL CONSTRAINT FK_Client_DefaultServiceType REFERENCES dbo.LookupCode(LookupCodeId);
GO
IF COL_LENGTH('dbo.Client', 'DefaultPackageTypeLookupId') IS NULL
    ALTER TABLE dbo.Client ADD DefaultPackageTypeLookupId INT NULL CONSTRAINT FK_Client_DefaultPackageType REFERENCES dbo.LookupCode(LookupCodeId);
GO
/* ----------------------------------------------------------------------------
   2026-10-21 (Lote 174) — Recibo con tandas (C2): confirmaciones parciales de un recibo (el camión que llega por partes).
   - dbo.ReceiptLine.PostedQty DECIMAL(16,3) NOT NULL DEFAULT 0: lo ya asentado en el inventario por tandas.
   - dbo.ReceiptBatch: una fila por tanda (numero consecutivo por recibo, quien y cuando, lineas y unidades).
   Los recibos ya confirmados quedan con PostedQty = 0 y sin tandas (se comportan como siempre). Solo AGREGA. Idempotente.
   ---------------------------------------------------------------------------- */
IF COL_LENGTH('dbo.ReceiptLine', 'PostedQty') IS NULL
    ALTER TABLE dbo.ReceiptLine ADD PostedQty DECIMAL(16,3) NOT NULL CONSTRAINT DF_ReceiptLine_PostedQty DEFAULT 0;
GO
IF OBJECT_ID('dbo.ReceiptBatch', 'U') IS NULL CREATE TABLE dbo.ReceiptBatch (
    ReceiptBatchId  INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_ReceiptBatch PRIMARY KEY,
    ReceiptHeaderId INT NOT NULL CONSTRAINT FK_ReceiptBatch_Receipt REFERENCES dbo.ReceiptHeader(ReceiptHeaderId),
    BatchNumber     INT NOT NULL,
    ConfirmedAtUtc  DATETIME2(3) NOT NULL,
    ConfirmedBy     INT NULL,
    Comment         NVARCHAR(300) NULL,
    LineCount       INT NOT NULL,
    UnitCount       DECIMAL(16,3) NOT NULL
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_ReceiptBatch_Number' AND object_id = OBJECT_ID('dbo.ReceiptBatch'))
    CREATE UNIQUE INDEX UX_ReceiptBatch_Number ON dbo.ReceiptBatch (ReceiptHeaderId, BatchNumber);
GO
/* ----------------------------------------------------------------------------
   2026-10-21 (Lote 175) — Recibir por partes desde el aparato: dbo.ReceiptBatch.ClientKey UNIQUEIDENTIFIER NULL (id del envio de la cola; el reintento
   del mismo envio no suma dos veces; unico donde no es NULL). Solo AGREGA. Idempotente.
   ---------------------------------------------------------------------------- */
IF COL_LENGTH('dbo.ReceiptBatch', 'ClientKey') IS NULL
    ALTER TABLE dbo.ReceiptBatch ADD ClientKey UNIQUEIDENTIFIER NULL;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_ReceiptBatch_ClientKey' AND object_id = OBJECT_ID('dbo.ReceiptBatch'))
    CREATE UNIQUE INDEX UX_ReceiptBatch_ClientKey ON dbo.ReceiptBatch (ClientKey) WHERE ClientKey IS NOT NULL;
GO
/* ----------------------------------------------------------------------------
   2026-10-21 — Label de FACTURA (dictado de Luis): las plantillas de label tienen un TIPO.
   - dbo.LabelTemplate.Kind VARCHAR(10) NOT NULL DEFAULT 'PIECE' (PIECE = label de cada pieza; INVOICE = label de la factura: un código de barras con el número de
     la factura, uno por envío). Las que ya existen son PIECE.
   - UX_LabelTemplate_Name pasa a (TenantId, Kind, Name) y UX_LabelTemplate_Default a (TenantId, Kind): el nombre es único por tipo y hay UNA predeterminada por
     compañía y tipo (la de pieza y la de factura).
   Idempotente.
   ---------------------------------------------------------------------------- */
IF COL_LENGTH('dbo.LabelTemplate', 'Kind') IS NULL
    ALTER TABLE dbo.LabelTemplate ADD Kind VARCHAR(10) NOT NULL CONSTRAINT DF_LabelTemplate_Kind DEFAULT 'PIECE';
GO
IF OBJECT_ID('dbo.CK_LabelTemplate_Kind', 'C') IS NULL
    ALTER TABLE dbo.LabelTemplate ADD CONSTRAINT CK_LabelTemplate_Kind CHECK (Kind IN ('PIECE', 'INVOICE'));
GO
IF EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_LabelTemplate_Name' AND object_id = OBJECT_ID('dbo.LabelTemplate'))
   AND NOT EXISTS (SELECT 1 FROM sys.index_columns ic JOIN sys.indexes i ON i.object_id = ic.object_id AND i.index_id = ic.index_id JOIN sys.columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id
                   WHERE i.name = 'UX_LabelTemplate_Name' AND i.object_id = OBJECT_ID('dbo.LabelTemplate') AND c.name = 'Kind')
    DROP INDEX UX_LabelTemplate_Name ON dbo.LabelTemplate;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_LabelTemplate_Name' AND object_id = OBJECT_ID('dbo.LabelTemplate'))
    CREATE UNIQUE INDEX UX_LabelTemplate_Name ON dbo.LabelTemplate(TenantId, Kind, Name) WHERE IsActive = 1;
GO
IF EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_LabelTemplate_Default' AND object_id = OBJECT_ID('dbo.LabelTemplate'))
   AND NOT EXISTS (SELECT 1 FROM sys.index_columns ic JOIN sys.indexes i ON i.object_id = ic.object_id AND i.index_id = ic.index_id JOIN sys.columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id
                   WHERE i.name = 'UX_LabelTemplate_Default' AND i.object_id = OBJECT_ID('dbo.LabelTemplate') AND c.name = 'Kind')
    DROP INDEX UX_LabelTemplate_Default ON dbo.LabelTemplate;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_LabelTemplate_Default' AND object_id = OBJECT_ID('dbo.LabelTemplate'))
    CREATE UNIQUE INDEX UX_LabelTemplate_Default ON dbo.LabelTemplate(TenantId, Kind) WHERE IsDefault = 1 AND IsActive = 1;
GO
/* ----------------------------------------------------------------------------
   2026-10-21 (Lote 176) — Recoleccion maestra (C3/C4): varios documentos (ordenes de venta y/o avisos de salida) DEL MISMO CLIENTE y almacen que se recolectan juntos y salen
   en UN solo envio.
   - dbo.PickGroup: el documento maestro (numero EMP-##### del contador PACKBATCH = el del envio, almacen, cliente, nota, quien/cuando, el envio al empacar).
   - dbo.PickBatch.PickGroupId INT NULL -> dbo.PickGroup: cada documento conserva su recoleccion; las del grupo comparten el envio, asi que UX_PickBatch_Order se recrea
     sin las del grupo (PickGroupId IS NULL) y el envio unico del grupo es UX_PickGroup_Order.
   Los datos existentes no cambian (ninguna recoleccion tiene grupo). Solo AGREGA (el indice se recrea con la misma regla). Idempotente.
   ---------------------------------------------------------------------------- */
IF OBJECT_ID('dbo.PickGroup', 'U') IS NULL CREATE TABLE dbo.PickGroup (
    PickGroupId      INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_PickGroup PRIMARY KEY,
    PublicId         UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_PickGroup_PublicId DEFAULT NEWID(),
    TenantId         INT NOT NULL,
    WarehouseId      INT NOT NULL,
    ClientId         INT NOT NULL,
    Number           NVARCHAR(40) NOT NULL,
    Note             NVARCHAR(500) NULL,
    CollectedAtUtc   DATETIME2 NOT NULL CONSTRAINT DF_PickGroup_CollectedAt DEFAULT SYSUTCDATETIME(),
    CollectedBy      INT NULL,
    TransportOrderId INT NULL,
    PackedAtUtc      DATETIME2 NULL,
    PackedBy         INT NULL,
    IsActive         BIT NOT NULL CONSTRAINT DF_PickGroup_IsActive DEFAULT 1,
    RowVersion       ROWVERSION,
    CONSTRAINT UQ_PickGroup_Number UNIQUE (TenantId, Number),
    CONSTRAINT UQ_PickGroup_IdTenant UNIQUE (PickGroupId, TenantId),
    CONSTRAINT FK_PickGroup_Warehouse FOREIGN KEY (WarehouseId, TenantId) REFERENCES dbo.Warehouse(WarehouseId, TenantId),
    CONSTRAINT FK_PickGroup_Order FOREIGN KEY (TransportOrderId, TenantId) REFERENCES dbo.TransportOrder(TransportOrderId, TenantId)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_PickGroup_Order' AND object_id = OBJECT_ID('dbo.PickGroup'))
    CREATE UNIQUE INDEX UX_PickGroup_Order ON dbo.PickGroup (TransportOrderId) WHERE TransportOrderId IS NOT NULL AND IsActive = 1;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_PickGroup_Tenant_Date' AND object_id = OBJECT_ID('dbo.PickGroup'))
    CREATE INDEX IX_PickGroup_Tenant_Date ON dbo.PickGroup (TenantId, CollectedAtUtc);
GO
IF COL_LENGTH('dbo.PickBatch', 'PickGroupId') IS NULL
    ALTER TABLE dbo.PickBatch ADD PickGroupId INT NULL CONSTRAINT FK_PickBatch_Group REFERENCES dbo.PickGroup(PickGroupId);
GO
IF EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_PickBatch_Order' AND object_id = OBJECT_ID('dbo.PickBatch') AND filter_definition NOT LIKE '%PickGroupId%')
    DROP INDEX UX_PickBatch_Order ON dbo.PickBatch;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_PickBatch_Order' AND object_id = OBJECT_ID('dbo.PickBatch'))
    CREATE UNIQUE INDEX UX_PickBatch_Order ON dbo.PickBatch (TransportOrderId) WHERE TransportOrderId IS NOT NULL AND IsActive = 1 AND PickGroupId IS NULL;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_PickBatch_Group' AND object_id = OBJECT_ID('dbo.PickBatch'))
    CREATE INDEX IX_PickBatch_Group ON dbo.PickBatch (PickGroupId) WHERE PickGroupId IS NOT NULL;
GO
/* ----------------------------------------------------------------------------
   2026-10-21 (Lote 181, H1) — Contabilización de compras y de despachos.
   - dbo.AccountingRun / dbo.AccountingRunLine: la corrida (CMP-##### de compras, DSP-##### de despachos) y sus líneas, que copian el costo ya congelado
     (capa del recibo; costo de la salida). El índice único filtrado UX_AccountingRunLine_Source impide que una línea esté en dos corridas vivas.
   - Dominio de estatus AccountingRunStatus (GENERATED, ACCEPTED, EXPORTED, CANCELLED) y EntityType ACCOUNTING_RUN.
   - Contadores ACCTPURCH y ACCTDISP (CK_NumberSequence_Kind se amplía).
   Solo AGREGA. Idempotente.
   ---------------------------------------------------------------------------- */
IF OBJECT_ID(N'dbo.AccountingRun', N'U') IS NULL CREATE TABLE dbo.AccountingRun (
    AccountingRunId INT IDENTITY(1,1) PRIMARY KEY,
    PublicId UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_AccountingRun_PublicId DEFAULT NEWID(),
    TenantId INT NOT NULL REFERENCES dbo.Tenant(TenantId),
    Kind VARCHAR(10) NOT NULL CONSTRAINT CK_AccountingRun_Kind CHECK (Kind IN ('PURCHASES','DISPATCHES')),
    Number NVARCHAR(40) NOT NULL,
    PeriodStart DATE NOT NULL,
    PeriodEnd DATE NOT NULL,
    StatusCodeId INT NOT NULL REFERENCES dbo.StatusCode(StatusCodeId),
    CurrencyLookupId INT NOT NULL REFERENCES dbo.LookupCode(LookupCodeId),
    LineCount INT NOT NULL CONSTRAINT DF_AccountingRun_LineCount DEFAULT 0,
    TotalAmount DECIMAL(18,4) NOT NULL CONSTRAINT DF_AccountingRun_Total DEFAULT 0,
    UnpricedLineCount INT NOT NULL CONSTRAINT DF_AccountingRun_Unpriced DEFAULT 0,
    Note NVARCHAR(500) NULL,
    GeneratedAtUtc DATETIME2 NOT NULL CONSTRAINT DF_AccountingRun_Generated DEFAULT SYSUTCDATETIME(),
    GeneratedBy INT NULL,
    AcceptedAtUtc DATETIME2 NULL, AcceptedBy INT NULL,
    ExportedAtUtc DATETIME2 NULL, ExportedBy INT NULL,
    RowVersion ROWVERSION NOT NULL,
    CONSTRAINT CK_AccountingRun_Period CHECK (PeriodEnd >= PeriodStart)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_AccountingRun_PublicId' AND object_id = OBJECT_ID('dbo.AccountingRun')) CREATE INDEX IX_AccountingRun_PublicId ON dbo.AccountingRun(PublicId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UQ_AccountingRun_Number' AND object_id = OBJECT_ID('dbo.AccountingRun')) CREATE UNIQUE INDEX UQ_AccountingRun_Number ON dbo.AccountingRun(TenantId, Number);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_AccountingRun_Kind_Status' AND object_id = OBJECT_ID('dbo.AccountingRun')) CREATE INDEX IX_AccountingRun_Kind_Status ON dbo.AccountingRun(TenantId, Kind, StatusCodeId);
GO
IF OBJECT_ID(N'dbo.AccountingRunLine', N'U') IS NULL CREATE TABLE dbo.AccountingRunLine (
    AccountingRunLineId INT IDENTITY(1,1) PRIMARY KEY,
    TenantId INT NOT NULL REFERENCES dbo.Tenant(TenantId),
    AccountingRunId INT NOT NULL REFERENCES dbo.AccountingRun(AccountingRunId),
    SourceType VARCHAR(12) NOT NULL CONSTRAINT CK_AccountingRunLine_Source CHECK (SourceType IN ('RECEIPT_LINE','PICK_LINE')),
    SourceId INT NOT NULL,
    DocDate DATE NOT NULL,
    DocumentNumber NVARCHAR(60) NOT NULL,
    ReferenceNumber NVARCHAR(60) NULL,
    PartyName NVARCHAR(200) NULL,
    WarehouseCode NVARCHAR(20) NULL,
    ProductId INT NOT NULL REFERENCES dbo.Product(ProductId),
    Sku NVARCHAR(60) NOT NULL,
    ProductName NVARCHAR(200) NOT NULL,
    LotNumber NVARCHAR(60) NULL,
    Quantity DECIMAL(16,3) NOT NULL,
    UnitCost DECIMAL(18,4) NULL,
    TotalCost DECIMAL(18,4) NULL,
    CostSource NVARCHAR(10) NULL,
    IsActive BIT NOT NULL CONSTRAINT DF_AccountingRunLine_IsActive DEFAULT 1
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_AccountingRunLine_Run' AND object_id = OBJECT_ID('dbo.AccountingRunLine')) CREATE INDEX IX_AccountingRunLine_Run ON dbo.AccountingRunLine(AccountingRunId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_AccountingRunLine_Source' AND object_id = OBJECT_ID('dbo.AccountingRunLine'))
    CREATE UNIQUE INDEX UX_AccountingRunLine_Source ON dbo.AccountingRunLine (SourceType, SourceId) WHERE IsActive = 1;
GO
MERGE dbo.CatalogDomain AS t
USING (SELECT N'AccountingRunStatus' AS DomainKey) AS s ON t.DomainKey = s.DomainKey
WHEN NOT MATCHED THEN
    INSERT (DomainKey, Scope, LabelJson, IsSystem, IsActive)
    VALUES (N'AccountingRunStatus', 2, N'{"es":"Estatus de la corrida de contabilización","en":"Accounting run status"}', 1, 1);
GO
MERGE dbo.StatusCode AS t
USING (
    SELECT v.Code, v.LabelJson, v.Color, v.Srt, v.Init, k.LookupCodeId AS StageKindLookupId
    FROM (VALUES
        (N'GENERATED', N'{"es":"Generada","en":"Generated"}',  '#9CA3AF', 1, 1, 'PIPELINE'),
        (N'ACCEPTED',  N'{"es":"Aceptada","en":"Accepted"}',   '#3B82F6', 2, 0, 'PIPELINE'),
        (N'EXPORTED',  N'{"es":"Exportada","en":"Exported"}',  '#059669', 3, 0, 'TERMINAL'),
        (N'CANCELLED', N'{"es":"Cancelada","en":"Cancelled"}', '#6B7280', 4, 0, 'TERMINAL')
    ) AS v (Code, LabelJson, Color, Srt, Init, Kind)
    JOIN dbo.LookupCode k ON k.Entity = N'StageKind' AND k.InternalCode = v.Kind
) AS s
ON t.Entity = N'AccountingRunStatus' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, ColorHex, SortOrder, StageKindLookupId, IsInitial, IsActive)
    VALUES (N'AccountingRunStatus', s.Code, s.LabelJson, s.Color, s.Srt, s.StageKindLookupId, s.Init, 1);
GO
MERGE dbo.LookupCode AS t
USING (VALUES
    (N'ACCOUNTING_RUN', N'{"es":"Corrida de contabilización","en":"Accounting run"}', 175)
) AS s (Code, LabelJson, Srt)
ON t.Entity = N'EntityType' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (N'EntityType', s.Code, s.LabelJson, s.Srt, 1, 1);
GO
IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_NumberSequence_Kind' AND parent_object_id = OBJECT_ID('dbo.NumberSequence')
           AND definition NOT LIKE '%''ACCTDISP''%')
BEGIN
    ALTER TABLE dbo.NumberSequence DROP CONSTRAINT CK_NumberSequence_Kind;
    ALTER TABLE dbo.NumberSequence ADD CONSTRAINT CK_NumberSequence_Kind CHECK (Kind IN ('ORDER','INVOICE','PACKAGE','PACKBATCH','WORKORDER','TRIP','RECEIPT','CYCLECOUNT','CROSSDOCK','PURCHASE','RENTAL','RENTALRETURN','MANUALISSUE','MULTIADJUST','SALESORDER','BILLINVOICE','CREDITNOTE','SALESRETURN','CODREMIT','DRIVERSETTLE','WAYBILL','EXITNOTICE','ASN','ACCTPURCH','ACCTDISP'));
END
GO
/* ----------------------------------------------------------------------------
   2026-10-21 (Lote 182, C4) — Recepción maestra: varios documentos del mismo dueño que llegan juntos.
   - dbo.ReceiptGroup (RCM-#####): la maestra; dbo.ReceiptHeader.ReceiptGroupId la liga a sus recibos (cada documento conserva su recibo de siempre).
   - Contador RECEIPTGROUP (CK_NumberSequence_Kind se amplía).
   Solo AGREGA. Idempotente.
   ---------------------------------------------------------------------------- */
IF OBJECT_ID(N'dbo.ReceiptGroup', N'U') IS NULL CREATE TABLE dbo.ReceiptGroup (
    ReceiptGroupId INT IDENTITY(1,1) PRIMARY KEY,
    PublicId UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_ReceiptGroup_PublicId DEFAULT NEWID(),
    TenantId INT NOT NULL REFERENCES dbo.Tenant(TenantId),
    WarehouseId INT NOT NULL,
    ClientId INT NULL,
    Number NVARCHAR(40) NOT NULL,
    Note NVARCHAR(500) NULL,
    CreatedAtUtc DATETIME2 NOT NULL CONSTRAINT DF_ReceiptGroup_Created DEFAULT SYSUTCDATETIME(),
    CreatedBy INT NULL,
    IsActive BIT NOT NULL CONSTRAINT DF_ReceiptGroup_IsActive DEFAULT 1,
    RowVersion ROWVERSION NOT NULL,
    CONSTRAINT UQ_ReceiptGroup_Number UNIQUE (TenantId, Number),
    CONSTRAINT UQ_ReceiptGroup_IdTenant UNIQUE (ReceiptGroupId, TenantId),
    CONSTRAINT FK_ReceiptGroup_Warehouse FOREIGN KEY (WarehouseId, TenantId) REFERENCES dbo.Warehouse(WarehouseId, TenantId)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_ReceiptGroup_Tenant_Date' AND object_id = OBJECT_ID('dbo.ReceiptGroup')) CREATE INDEX IX_ReceiptGroup_Tenant_Date ON dbo.ReceiptGroup (TenantId, CreatedAtUtc);
GO
IF COL_LENGTH('dbo.ReceiptHeader', 'ReceiptGroupId') IS NULL
    ALTER TABLE dbo.ReceiptHeader ADD ReceiptGroupId INT NULL CONSTRAINT FK_ReceiptHeader_Group REFERENCES dbo.ReceiptGroup(ReceiptGroupId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Receipt_Group' AND object_id = OBJECT_ID('dbo.ReceiptHeader'))
    CREATE INDEX IX_Receipt_Group ON dbo.ReceiptHeader (ReceiptGroupId) WHERE ReceiptGroupId IS NOT NULL;
GO
IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_NumberSequence_Kind' AND parent_object_id = OBJECT_ID('dbo.NumberSequence')
           AND definition NOT LIKE '%''RECEIPTGROUP''%')
BEGIN
    ALTER TABLE dbo.NumberSequence DROP CONSTRAINT CK_NumberSequence_Kind;
    ALTER TABLE dbo.NumberSequence ADD CONSTRAINT CK_NumberSequence_Kind CHECK (Kind IN ('ORDER','INVOICE','PACKAGE','PACKBATCH','WORKORDER','TRIP','RECEIPT','CYCLECOUNT','CROSSDOCK','PURCHASE','RENTAL','RENTALRETURN','MANUALISSUE','MULTIADJUST','SALESORDER','BILLINVOICE','CREDITNOTE','SALESRETURN','CODREMIT','DRIVERSETTLE','WAYBILL','EXITNOTICE','ASN','ACCTPURCH','ACCTDISP','RECEIPTGROUP'));
END
GO
/* ----------------------------------------------------------------------------
   2026-10-21 (Lote 184, C4) — Recibir juntos desde el aparato: llave de la maestra.
   - dbo.ReceiptGroup.ClientKey: la llave del camión que arma el aparato; los recibos que llegan con la misma llave entran a la misma maestra (índice único filtrado).
   Solo AGREGA. Idempotente.
   ---------------------------------------------------------------------------- */
IF COL_LENGTH('dbo.ReceiptGroup', 'ClientKey') IS NULL
    ALTER TABLE dbo.ReceiptGroup ADD ClientKey UNIQUEIDENTIFIER NULL;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_ReceiptGroup_ClientKey' AND object_id = OBJECT_ID('dbo.ReceiptGroup'))
    CREATE UNIQUE INDEX UX_ReceiptGroup_ClientKey ON dbo.ReceiptGroup (TenantId, ClientKey) WHERE ClientKey IS NOT NULL;
GO

/* ----------------------------------------------------------------------------
   2026-10-21 — Integraciones de SALIDA de un catálogo (productos…), dictado de Luis: la plantilla de la entidad (columna -> campo) sirve también para SACAR datos por SFTP/FTP/HTTP,
   por horario y al cambiar.
   - dbo.Integration.EntityKind VARCHAR(20) NULL: la entidad que manda (PRODUCT); NULL = envios del cliente (Lote 137b). La plantilla va en ImportTemplateId.
   - dbo.IntegrationOutputEntity: los registros del catalogo que cambiaron y esperan ir en un envio (IntegrationOutputId NULL = aun sin envio); un registro pendiente por integracion.
   Solo AGREGA. Idempotente.
   ---------------------------------------------------------------------------- */
IF COL_LENGTH('dbo.Integration', 'EntityKind') IS NULL ALTER TABLE dbo.Integration ADD EntityKind VARCHAR(20) NULL;
GO
IF OBJECT_ID(N'dbo.IntegrationOutputEntity', N'U') IS NULL CREATE TABLE dbo.IntegrationOutputEntity (
    IntegrationOutputEntityId BIGINT IDENTITY(1,1) CONSTRAINT PK_IntegrationOutputEntity PRIMARY KEY,
    TenantId            INT NOT NULL CONSTRAINT FK_IntegrationOutputEntity_Tenant REFERENCES dbo.Tenant(TenantId),
    IntegrationId       INT NOT NULL CONSTRAINT FK_IntegrationOutputEntity_Integration REFERENCES dbo.Integration(IntegrationId),
    EntityId            INT NOT NULL,
    QueuedAtUtc         DATETIME2 NOT NULL CONSTRAINT DF_IntegrationOutputEntity_Queued DEFAULT SYSUTCDATETIME(),
    IntegrationOutputId BIGINT NULL CONSTRAINT FK_IntegrationOutputEntity_Output REFERENCES dbo.IntegrationOutput(IntegrationOutputId)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_IntegrationOutputEntity_Queue' AND object_id = OBJECT_ID('dbo.IntegrationOutputEntity'))
    CREATE INDEX IX_IntegrationOutputEntity_Queue ON dbo.IntegrationOutputEntity(TenantId, IntegrationId, IntegrationOutputId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_IntegrationOutputEntity_Open' AND object_id = OBJECT_ID('dbo.IntegrationOutputEntity'))
    CREATE UNIQUE INDEX UX_IntegrationOutputEntity_Open ON dbo.IntegrationOutputEntity(IntegrationId, EntityId) WHERE IntegrationOutputId IS NULL;
GO

/* ----------------------------------------------------------------------------
   2026-10-21 (Lote 187) — Series y daño por partes (C2): dbo.ReceiptLine.DamageReportedQty = de DamagedQty, las unidades que ya tienen su reporte
   de daño (el daño se reporta en la tanda que recibe las unidades dañadas). Los recibos ya reportados quedan con DamageReportedQty = DamagedQty.
   Solo AGREGA. Idempotente.
   ---------------------------------------------------------------------------- */
IF COL_LENGTH('dbo.ReceiptLine', 'DamageReportedQty') IS NULL
    ALTER TABLE dbo.ReceiptLine ADD DamageReportedQty DECIMAL(16,3) NOT NULL CONSTRAINT DF_ReceiptLine_DamageReportedQty DEFAULT 0;
GO
UPDATE dbo.ReceiptLine SET DamageReportedQty = DamagedQty WHERE DamageReportId IS NOT NULL AND DamageReportedQty = 0 AND DamagedQty > 0;
GO

/* ----------------------------------------------------------------------------
   2026-10-21 (Lote 193) — Permiso warehouse.pick.any: ver y despachar en el aparato CUALQUIER documento (también los que no están asignados);
   sin él, el aparato solo muestra lo asignado a la persona. Para no cambiarle el trabajo a nadie, lo reciben todos los roles (plantillas y los ya clonados
   de cada compañía) que ya tienen warehouse.pick; el administrador lo quita de los roles que no deban. Solo AGREGA. Idempotente.
   ---------------------------------------------------------------------------- */
IF NOT EXISTS (SELECT 1 FROM dbo.Permission WHERE Code = 'warehouse.pick.any')
    INSERT INTO dbo.Permission (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES ('warehouse.pick.any',
            (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'WAREHOUSE'),
            N'{"es":"Despachar cualquier documento en el aparato (no solo los asignados)","en":"Dispatch any document on the device (not only assigned ones)"}', 1);
GO
IF NOT EXISTS (SELECT 1 FROM dbo.AppliedMigration WHERE Code = 'L193_PICK_ANY')
BEGIN
    INSERT INTO dbo.RolePermission (RoleId, PermissionId)
    SELECT rp.RoleId, any1.PermissionId
    FROM dbo.RolePermission rp
    JOIN dbo.Permission pick ON pick.PermissionId = rp.PermissionId AND pick.Code = 'warehouse.pick'
    JOIN dbo.Permission any1 ON any1.Code = 'warehouse.pick.any'
    WHERE NOT EXISTS (SELECT 1 FROM dbo.RolePermission x WHERE x.RoleId = rp.RoleId AND x.PermissionId = any1.PermissionId);
    INSERT INTO dbo.AppliedMigration (Code) VALUES ('L193_PICK_ANY');
END
GO

/* ----------------------------------------------------------------------------
   2026-10-21 (Lote 195) — Asignar la orden de compra (a quien la va a recibir) y la orden de venta (a quien la va a despachar) a una persona, como ya se hace con el aviso de
   llegada y el de salida (Lote 171): dbo.PurchaseOrder.AssignedToUserId y dbo.SalesOrder.AssignedToUserId INT NULL (NULL = sin asignar), con llave foránea a dbo.AspNetUsers.
   Solo AGREGA. Idempotente.
   ---------------------------------------------------------------------------- */
IF COL_LENGTH('dbo.PurchaseOrder', 'AssignedToUserId') IS NULL
    ALTER TABLE dbo.PurchaseOrder ADD AssignedToUserId INT NULL CONSTRAINT FK_PurchaseOrder_AssignedTo REFERENCES dbo.AspNetUsers(Id);
GO
IF COL_LENGTH('dbo.SalesOrder', 'AssignedToUserId') IS NULL
    ALTER TABLE dbo.SalesOrder ADD AssignedToUserId INT NULL CONSTRAINT FK_SalesOrder_AssignedTo REFERENCES dbo.AspNetUsers(Id);
GO

/* ----------------------------------------------------------------------------
   2026-10-21 (Lote 199) — Permisos del aparato de almacén: warehouse.app.viewall («Ver todo en el aparato»: también lo asignado a otras personas) y warehouse.app.reassign
   («Reasignar desde el aparato»; exige ver todo). Los administradores (TenantAdmin) los reciben: se propagan a los roles que ya tienen driverpay.approve (que solo trae TenantAdmin por
   omisión), plantillas y clonados. Al supervisor del almacén se los da el administrador desde Sistema → Roles. Solo AGREGA. Idempotente.
   ---------------------------------------------------------------------------- */
IF NOT EXISTS (SELECT 1 FROM dbo.Permission WHERE Code = 'warehouse.app.viewall')
    INSERT INTO dbo.Permission (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES ('warehouse.app.viewall',
            (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'WAREHOUSE'),
            N'{"es":"Ver todo en el aparato (también lo asignado a otras personas)","en":"See everything on the device (also what is assigned to others)"}', 1);
GO
IF NOT EXISTS (SELECT 1 FROM dbo.Permission WHERE Code = 'warehouse.app.reassign')
    INSERT INTO dbo.Permission (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES ('warehouse.app.reassign',
            (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'WAREHOUSE'),
            N'{"es":"Reasignar desde el aparato (exige ver todo)","en":"Reassign from the device (requires see-everything)"}', 1);
GO
IF NOT EXISTS (SELECT 1 FROM dbo.AppliedMigration WHERE Code = 'L199_APP_VIEWALL_REASSIGN')
BEGIN
    INSERT INTO dbo.RolePermission (RoleId, PermissionId)
    SELECT rp.RoleId, np.PermissionId
    FROM dbo.RolePermission rp
    JOIN dbo.Permission hallmark ON hallmark.PermissionId = rp.PermissionId AND hallmark.Code = 'driverpay.approve'
    JOIN dbo.Permission np ON np.Code IN ('warehouse.app.viewall', 'warehouse.app.reassign')
    WHERE NOT EXISTS (SELECT 1 FROM dbo.RolePermission x WHERE x.RoleId = rp.RoleId AND x.PermissionId = np.PermissionId);
    INSERT INTO dbo.AppliedMigration (Code) VALUES ('L199_APP_VIEWALL_REASSIGN');
END
GO

/* ----------------------------------------------------------------------------
   2026-10-22 (Lote 200) — Permisos por sección y en orden lógico (Luis). Cada permiso de acceso al menú («entrar y ver») deja el grupo «Acceso al menú» y pasa a la categoría de su sección
   (Transporte, Almacén, Facturación…); las rutas (TRIPS) pasan a Transporte; las ventas, las compras, procesar entregas (COD) y la liquidación a choferes pasan a Facturación. La categoría ORDERS
   se llama ahora «Transporte». Las categorías vacías (Acceso al menú, Trips, Compras, COD) quedan sin uso. El ORDEN de cada pantalla lo da el servidor (PermissionDisplayOrder), no el alfabeto.
   El sembrador de permisos hace lo mismo al arrancar; aquí se deja también en SQL para que db-update no regrese el MERGE de arriba a «Acceso al menú». Solo cambia etiquetas y categorías. Idempotente.
   ---------------------------------------------------------------------------- */
UPDATE dbo.LookupCode SET LabelJson = N'{"es":"Transporte","en":"Transport"}'
WHERE Entity = N'PermissionCategory' AND InternalCode = N'ORDERS' AND LabelJson <> N'{"es":"Transporte","en":"Transport"}';
GO
UPDATE p SET CategoryLookupId = c.LookupCodeId
FROM dbo.Permission p
JOIN (VALUES
        (N'adjustments.view', N'WAREHOUSE'),
        (N'admin.audit', N'ADMIN'),
        (N'admin.catalogs', N'ADMIN'),
        (N'admin.customfields', N'ADMIN'),
        (N'admin.roles', N'ADMIN'),
        (N'admin.statusconfig', N'ADMIN'),
        (N'admin.tenant', N'ADMIN'),
        (N'admin.users', N'ADMIN'),
        (N'analytics.dates', N'ANALYTICS'),
        (N'analytics.manage', N'ANALYTICS'),
        (N'analytics.view', N'ANALYTICS'),
        (N'billing.approve', N'BILLING'),
        (N'billing.credit', N'BILLING'),
        (N'billing.export', N'BILLING'),
        (N'billing.generate', N'BILLING'),
        (N'billing.view', N'BILLING'),
        (N'bins.view', N'WAREHOUSE'),
        (N'catalogs.view', N'ADMIN'),
        (N'charts.view', N'ANALYTICS'),
        (N'claims.manage', N'ORDERS'),
        (N'claims.view', N'ORDERS'),
        (N'clientmessages.manage', N'CLIENTS'),
        (N'clientmessages.reply', N'CLIENTS'),
        (N'clients.create', N'CLIENTS'),
        (N'clients.read', N'CLIENTS'),
        (N'clients.update', N'CLIENTS'),
        (N'cod.collect', N'BILLING'),
        (N'cod.reconcile', N'BILLING'),
        (N'cod.remit', N'BILLING'),
        (N'cod.view', N'BILLING'),
        (N'contacts.manage', N'ADMIN'),
        (N'contracts.create', N'CLIENTS'),
        (N'contracts.read', N'CLIENTS'),
        (N'contracts.update', N'CLIENTS'),
        (N'counts.view', N'WAREHOUSE'),
        (N'crossdock.view', N'WAREHOUSE'),
        (N'customfields.view', N'ADMIN'),
        (N'devices.manage', N'SECURITY'),
        (N'devices.view', N'SECURITY'),
        (N'dispatch.view', N'ORDERS'),
        (N'dispatchaccounting.view', N'BILLING'),
        (N'driverpay.approve', N'BILLING'),
        (N'driverpay.export', N'BILLING'),
        (N'driverpay.manage', N'BILLING'),
        (N'driverpay.view', N'BILLING'),
        (N'drivers.view', N'FLEET'),
        (N'exitnotice.create', N'WAREHOUSE'),
        (N'fleet.maintenance', N'FLEET'),
        (N'fleet.manage', N'FLEET'),
        (N'fleet.view', N'FLEET'),
        (N'indicators.view', N'ANALYTICS'),
        (N'integrations.create', N'ADMIN'),
        (N'integrations.create.files', N'ADMIN'),
        (N'integrations.create.transport', N'ADMIN'),
        (N'integrations.create.warehouse', N'ADMIN'),
        (N'integrations.inbox', N'ADMIN'),
        (N'integrations.manage', N'ADMIN'),
        (N'integrations.view', N'ADMIN'),
        (N'inventory.adjust', N'WAREHOUSE'),
        (N'inventory.adjust.multi', N'WAREHOUSE'),
        (N'inventory.manage', N'WAREHOUSE'),
        (N'inventory.value', N'WAREHOUSE'),
        (N'inventory.view', N'WAREHOUSE'),
        (N'jobs.manage', N'ADMIN'),
        (N'jobs.view', N'ADMIN'),
        (N'kardex.view', N'WAREHOUSE'),
        (N'locations.create', N'CLIENTS'),
        (N'locations.read', N'CLIENTS'),
        (N'locations.update', N'CLIENTS'),
        (N'messages.use', N'ADMIN'),
        (N'notices.view', N'WAREHOUSE'),
        (N'notifications.manage', N'ADMIN'),
        (N'notifications.send', N'ADMIN'),
        (N'notifications.view', N'ADMIN'),
        (N'orders.cancel', N'ORDERS'),
        (N'orders.create', N'ORDERS'),
        (N'orders.credit_override', N'ORDERS'),
        (N'orders.deliver', N'ORDERS'),
        (N'orders.edit', N'ORDERS'),
        (N'orders.reopen', N'ORDERS'),
        (N'orders.return', N'ORDERS'),
        (N'orders.view', N'ORDERS'),
        (N'orders.view_price', N'ORDERS'),
        (N'pickbatches.view', N'WAREHOUSE'),
        (N'portalusers.manage', N'CLIENTS'),
        (N'printers.manage', N'ADMIN'),
        (N'printers.view', N'ADMIN'),
        (N'products.view', N'WAREHOUSE'),
        (N'pulse.activity', N'PULSE'),
        (N'pulse.attention', N'PULSE'),
        (N'pulse.charts', N'PULSE'),
        (N'pulse.cod', N'PULSE'),
        (N'pulse.indicators', N'PULSE'),
        (N'pulse.orders', N'PULSE'),
        (N'pulse.organize_company', N'PULSE'),
        (N'pulse.view', N'PULSE'),
        (N'pulse.warehouse', N'PULSE'),
        (N'purchaseaccounting.view', N'BILLING'),
        (N'purchasing.manage', N'BILLING'),
        (N'purchasing.receive', N'BILLING'),
        (N'purchasing.view', N'BILLING'),
        (N'receipts.view', N'WAREHOUSE'),
        (N'rental.billing', N'RENTAL'),
        (N'rental.extend', N'RENTAL'),
        (N'rental.maintenance', N'RENTAL'),
        (N'rental.manage', N'RENTAL'),
        (N'rental.return', N'RENTAL'),
        (N'rental.view', N'RENTAL'),
        (N'reports.view', N'ANALYTICS'),
        (N'sales.backorder', N'BILLING'),
        (N'sales.cancel', N'BILLING'),
        (N'sales.create', N'BILLING'),
        (N'sales.price', N'BILLING'),
        (N'sales.return', N'BILLING'),
        (N'sales.return.authorize', N'BILLING'),
        (N'sales.view', N'BILLING'),
        (N'settings.view', N'ADMIN'),
        (N'suppliers.view', N'BILLING'),
        (N'tax.manage', N'BILLING'),
        (N'tax.view', N'BILLING'),
        (N'trips.close', N'ORDERS'),
        (N'trips.dispatch', N'ORDERS'),
        (N'trips.optimize', N'ORDERS'),
        (N'trips.plan', N'ORDERS'),
        (N'trips.scan', N'ORDERS'),
        (N'trips.view', N'ORDERS'),
        (N'users.view', N'ADMIN'),
        (N'warehouse.adjust', N'WAREHOUSE'),
        (N'warehouse.app.reassign', N'WAREHOUSE'),
        (N'warehouse.app.viewall', N'WAREHOUSE'),
        (N'warehouse.count', N'WAREHOUSE'),
        (N'warehouse.count.capture', N'WAREHOUSE'),
        (N'warehouse.crossdock', N'WAREHOUSE'),
        (N'warehouse.damage', N'WAREHOUSE'),
        (N'warehouse.issue', N'WAREHOUSE'),
        (N'warehouse.manage', N'WAREHOUSE'),
        (N'warehouse.pick', N'WAREHOUSE'),
        (N'warehouse.pick.any', N'WAREHOUSE'),
        (N'warehouse.receive', N'WAREHOUSE'),
        (N'warehouse.transfer', N'WAREHOUSE'),
        (N'warehouses.view', N'WAREHOUSE')
     ) v(Code, Category) ON v.Code = p.Code
JOIN dbo.LookupCode c ON c.Entity = N'PermissionCategory' AND c.InternalCode = v.Category
WHERE p.CategoryLookupId <> c.LookupCodeId;
GO
UPDATE dbo.Permission SET LabelJson = N'{"es":"Planificar rutas","en":"Plan routes"}' WHERE Code = 'trips.plan' AND LabelJson <> N'{"es":"Planificar rutas","en":"Plan routes"}';
UPDATE dbo.Permission SET LabelJson = N'{"es":"Despachar rutas","en":"Dispatch routes"}' WHERE Code = 'trips.dispatch' AND LabelJson <> N'{"es":"Despachar rutas","en":"Dispatch routes"}';
GO

/* ----------------------------------------------------------------------------
   2026-10-22 (Lote 200) — Imprimir el label (y la factura) al crear el envío es POR CLIENTE (dbo.Client.AutoPrintLabels y AutoPrintInvoice, ficha del cliente → Perfil), no un ajuste de la compañía.
   Para no cambiarle el trabajo a nadie, las compañías que tenían encendido «Imprimir labels directo a la impresora» (dbo.Tenant.PrintLabelsDirect) pasan ese valor a cada uno de sus clientes UNA vez
   (el ajuste de la compañía deja de usarse; la columna se queda, no se borra). Solo enciende; nunca apaga. Marca en dbo.AppliedMigration. Idempotente.
   ---------------------------------------------------------------------------- */
IF NOT EXISTS (SELECT 1 FROM dbo.AppliedMigration WHERE Code = 'L200_AUTOPRINT_PER_CLIENT')
BEGIN
    UPDATE c SET AutoPrintLabels = 1
    FROM dbo.Client c
    JOIN dbo.Tenant t ON t.TenantId = c.TenantId
    WHERE t.PrintLabelsDirect = 1 AND c.AutoPrintLabels = 0;
    INSERT INTO dbo.AppliedMigration (Code) VALUES ('L200_AUTOPRINT_PER_CLIENT');
END
GO

/* ----------------------------------------------------------------------------
   2026-10-22 (Lote 200, b) — Dos permisos de EDITAR que faltaban (Luis: «ver es una cosa y trastearlo es otra»): suppliers.manage («Proveedores: crear y editar») y purchaseaccounting.manage
   («Contabilización de compras: generar, aceptar, cancelar y exportar»). Hasta hoy los daba purchasing.manage, que se sigue aceptando; los roles que ya tienen purchasing.manage reciben los dos
   para no cambiarle el trabajo a nadie. Solo AGREGA. Idempotente (marca en dbo.AppliedMigration).
   ---------------------------------------------------------------------------- */
IF NOT EXISTS (SELECT 1 FROM dbo.Permission WHERE Code = 'suppliers.manage')
    INSERT INTO dbo.Permission (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES ('suppliers.manage', (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'BILLING'),
            N'{"es":"Proveedores: crear y editar","en":"Suppliers: create and edit"}', 1);
GO
IF NOT EXISTS (SELECT 1 FROM dbo.Permission WHERE Code = 'purchaseaccounting.manage')
    INSERT INTO dbo.Permission (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES ('purchaseaccounting.manage', (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'BILLING'),
            N'{"es":"Contabilización de compras: generar, aceptar, cancelar y exportar","en":"Purchase accounting: generate, accept, cancel and export"}', 1);
GO
IF NOT EXISTS (SELECT 1 FROM dbo.AppliedMigration WHERE Code = 'L200_SUPPLIERS_PURCHACCT_MANAGE')
BEGIN
    INSERT INTO dbo.RolePermission (RoleId, PermissionId)
    SELECT rp.RoleId, np.PermissionId
    FROM dbo.RolePermission rp
    JOIN dbo.Permission pm ON pm.PermissionId = rp.PermissionId AND pm.Code = 'purchasing.manage'
    JOIN dbo.Permission np ON np.Code IN ('suppliers.manage', 'purchaseaccounting.manage')
    WHERE NOT EXISTS (SELECT 1 FROM dbo.RolePermission x WHERE x.RoleId = rp.RoleId AND x.PermissionId = np.PermissionId);
    INSERT INTO dbo.AppliedMigration (Code) VALUES ('L200_SUPPLIERS_PURCHACCT_MANAGE');
END
GO
/* ----------------------------------------------------------------------------
   2026-10-21 — Orden de los estatus del cliente (dictado de Luis): Prospecto -> Activo, con Suspendido como desvio reversible (antes Activo -> Prospecto, al reves).
   dbo.StatusCode.SortOrder de ClientStatus: PROSPECT = 1, ACTIVE = 2, SUSPENDED = 3. El estatus inicial sigue siendo ACTIVE (el cliente nuevo nace Activo). Solo cambia el orden; idempotente.
   ---------------------------------------------------------------------------- */
UPDATE dbo.StatusCode SET SortOrder = 1 WHERE Entity = 'ClientStatus' AND InternalCode = 'PROSPECT' AND SortOrder <> 1;
UPDATE dbo.StatusCode SET SortOrder = 2 WHERE Entity = 'ClientStatus' AND InternalCode = 'ACTIVE' AND SortOrder <> 2;
UPDATE dbo.StatusCode SET SortOrder = 3 WHERE Entity = 'ClientStatus' AND InternalCode = 'SUSPENDED' AND SortOrder <> 3;
GO

/* ----------------------------------------------------------------------------
   2026-10-22 (Lote 200, c) — Más permisos de EDITAR separados de «entrar y ver»: warehouses.manage («Almacenes: crear y editar (incluye muelles)»), bins.manage («Posiciones: crear, editar y eliminar
   (incluye zonas)») y dispatchaccounting.manage («Contabilización de despachos: generar, aceptar, cancelar y exportar»). Los permisos de antes (warehouse.manage, billing.generate, billing.export) se siguen
   aceptando; los roles que los tenían reciben los nuevos para no cambiarle el trabajo a nadie. Solo AGREGA. Idempotente (marca en dbo.AppliedMigration).
   ---------------------------------------------------------------------------- */
IF NOT EXISTS (SELECT 1 FROM dbo.Permission WHERE Code = 'warehouses.manage')
    INSERT INTO dbo.Permission (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES ('warehouses.manage', (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'WAREHOUSE'),
            N'{"es":"Almacenes: crear y editar (incluye muelles)","en":"Warehouses: create and edit (includes docks)"}', 1);
GO
IF NOT EXISTS (SELECT 1 FROM dbo.Permission WHERE Code = 'bins.manage')
    INSERT INTO dbo.Permission (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES ('bins.manage', (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'WAREHOUSE'),
            N'{"es":"Posiciones: crear, editar y eliminar (incluye zonas)","en":"Bins: create, edit and remove (includes zones)"}', 1);
GO
IF NOT EXISTS (SELECT 1 FROM dbo.Permission WHERE Code = 'dispatchaccounting.manage')
    INSERT INTO dbo.Permission (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES ('dispatchaccounting.manage', (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'BILLING'),
            N'{"es":"Contabilización de despachos: generar, aceptar, cancelar y exportar","en":"Dispatch accounting: generate, accept, cancel and export"}', 1);
GO
IF NOT EXISTS (SELECT 1 FROM dbo.AppliedMigration WHERE Code = 'L200_WAREHOUSES_BINS_DISPATCHACCT_MANAGE')
BEGIN
    INSERT INTO dbo.RolePermission (RoleId, PermissionId)
    SELECT rp.RoleId, np.PermissionId
    FROM dbo.RolePermission rp
    JOIN dbo.Permission pm ON pm.PermissionId = rp.PermissionId AND pm.Code = 'warehouse.manage'
    JOIN dbo.Permission np ON np.Code IN ('warehouses.manage', 'bins.manage')
    WHERE NOT EXISTS (SELECT 1 FROM dbo.RolePermission x WHERE x.RoleId = rp.RoleId AND x.PermissionId = np.PermissionId);
    INSERT INTO dbo.RolePermission (RoleId, PermissionId)
    SELECT DISTINCT rp.RoleId, np.PermissionId
    FROM dbo.RolePermission rp
    JOIN dbo.Permission pm ON pm.PermissionId = rp.PermissionId AND pm.Code IN ('billing.generate', 'billing.export')
    JOIN dbo.Permission np ON np.Code = 'dispatchaccounting.manage'
    WHERE NOT EXISTS (SELECT 1 FROM dbo.RolePermission x WHERE x.RoleId = rp.RoleId AND x.PermissionId = np.PermissionId);
    INSERT INTO dbo.AppliedMigration (Code) VALUES ('L200_WAREHOUSES_BINS_DISPATCHACCT_MANAGE');
END
GO

-- ============================================================================================================================
-- 2026-10-21 — Recibo: «Descargando» y la discrepancia solo con sobrante.
-- El estatus RECEIVING pasa a llamarse «Descargando» (Unloading): el recibo sigue abierto mientras se descarga y se acomoda por partes.
-- DISCREPANCY ya no marca el faltante con el recibo abierto (lo que falta puede ser lo que aún no se baja del vagón): solo el sobrante.
-- Los recibos abiertos en DISCREPANCY que solo tienen faltante (ninguna línea con más recibido que esperado) vuelven a RECEIVING, con historial.
-- Idempotente: la etiqueta se compara antes de escribir y, sin recibos por devolver, no inserta nada.
-- ============================================================================================================================
UPDATE dbo.StatusCode SET LabelJson = N'{"es":"Descargando","en":"Unloading"}'
WHERE Entity = 'ReceiptStatus' AND InternalCode = 'RECEIVING' AND LabelJson <> N'{"es":"Descargando","en":"Unloading"}';
GO
DECLARE @RcDisc INT = (SELECT StatusCodeId FROM dbo.StatusCode WHERE Entity = 'ReceiptStatus' AND InternalCode = 'DISCREPANCY');
DECLARE @RcRecv INT = (SELECT StatusCodeId FROM dbo.StatusCode WHERE Entity = 'ReceiptStatus' AND InternalCode = 'RECEIVING');
DECLARE @RcEnt  INT = (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'EntityType' AND InternalCode = 'RECEIPT');
IF @RcDisc IS NOT NULL AND @RcRecv IS NOT NULL AND @RcEnt IS NOT NULL
BEGIN
    DECLARE @Back TABLE (ReceiptHeaderId INT PRIMARY KEY, TenantId INT);
    INSERT INTO @Back (ReceiptHeaderId, TenantId)
    SELECT r.ReceiptHeaderId, r.TenantId
    FROM dbo.ReceiptHeader r
    WHERE r.StatusCodeId = @RcDisc
      AND NOT EXISTS (SELECT 1 FROM dbo.ReceiptLine l
                      WHERE l.ReceiptHeaderId = r.ReceiptHeaderId AND l.ExpectedQty IS NOT NULL AND l.ReceivedQty > l.ExpectedQty);
    INSERT INTO dbo.EntityStatusHistory (TenantId, EntityTypeLookupId, EntityId, FromStatusCodeId, ToStatusCodeId, Comment, ChangedAtUtc, ChangedBy)
    SELECT b.TenantId, @RcEnt, b.ReceiptHeaderId, @RcDisc, @RcRecv, N'El faltante con el recibo abierto es «Descargando», no discrepancia.', SYSUTCDATETIME(), NULL
    FROM @Back b;
    UPDATE r SET StatusCodeId = @RcRecv FROM dbo.ReceiptHeader r JOIN @Back b ON b.ReceiptHeaderId = r.ReceiptHeaderId;
END
GO

/* ----------------------------------------------------------------------------
   2026-10-22 — Bitácora: la zona y la posición del almacén tienen su propio tipo (antes se guardaban como WAREHOUSE con el número de la posición,
   y se leía «Almacén #12 actualizado»). Solo se agregan los tipos; lo ya guardado no se reescribe.
   ---------------------------------------------------------------------------- */
MERGE dbo.LookupCode AS t
USING (VALUES
    (N'WAREHOUSE_ZONE', N'{"es":"Zona de almacén","en":"Warehouse zone"}',         90),
    (N'WAREHOUSE_BIN',  N'{"es":"Posición de almacén","en":"Warehouse bin"}',      91)
) AS s (Code, LabelJson, Srt)
ON t.Entity = N'EntityType' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (N'EntityType', s.Code, s.LabelJson, s.Srt, 1, 1);
GO

/* ----------------------------------------------------------------------------
   2026-10-22 — Etiqueta en inglés de bins.manage: «remove» en lugar de «delete» (solo el texto; el permiso no cambia).
   ---------------------------------------------------------------------------- */
UPDATE dbo.Permission
SET LabelJson = N'{"es":"Posiciones: crear, editar y eliminar (incluye zonas)","en":"Bins: create, edit and remove (includes zones)"}'
WHERE Code = 'bins.manage' AND JSON_VALUE(LabelJson, '$.en') <> N'Bins: create, edit and remove (includes zones)';
GO

/* ----------------------------------------------------------------------------
   2026-10-22 — Logo en la pantalla de entrada según la dirección (pedido de Luis): dominio propio y subdominio de la plataforma por compañía.
   - dbo.Tenant.CustomDomain NVARCHAR(253) NULL (logistica.miempresa.com) y dbo.Tenant.Subdomain NVARCHAR(63) NULL (depot → depot.teikem.com).
   - Índices únicos filtrados: una dirección pertenece a una sola compañía. Los fija solo el administrador de la plataforma.
   Solo estructura; no toca datos.
   ---------------------------------------------------------------------------- */
IF COL_LENGTH('dbo.Tenant', 'CustomDomain') IS NULL
    ALTER TABLE dbo.Tenant ADD CustomDomain NVARCHAR(253) NULL;
GO
IF COL_LENGTH('dbo.Tenant', 'Subdomain') IS NULL
    ALTER TABLE dbo.Tenant ADD Subdomain NVARCHAR(63) NULL;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_Tenant_CustomDomain' AND object_id = OBJECT_ID('dbo.Tenant'))
    CREATE UNIQUE INDEX UX_Tenant_CustomDomain ON dbo.Tenant (CustomDomain) WHERE CustomDomain IS NOT NULL;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_Tenant_Subdomain' AND object_id = OBJECT_ID('dbo.Tenant'))
    CREATE UNIQUE INDEX UX_Tenant_Subdomain ON dbo.Tenant (Subdomain) WHERE Subdomain IS NOT NULL;
GO

/* ----------------------------------------------------------------------------
   2026-10-22 — Ubicación (latitud y longitud) de las paradas de una ruta con Google (pedido de Luis): se busca SOLO cuando la parada entra a una ruta, en segundo plano, con un tope mensual de
   consultas (GoogleMaps:MonthlyCap, a nivel de aplicación) y sin repetir lo ya buscado por dirección.
   - dbo.OrderStop.GeoStatus / GeoCheckedAtUtc: en qué va la búsqueda de esa parada (RUNNING, OK, NOT_FOUND, FAILED); NULL = todavía no se ha intentado. Columnas técnicas (como GeoPoint, no se mapean en EF).
   - dbo.AddressGeocode: lo ya buscado por dirección y compañía (SHA-256 de la dirección normalizada): la misma dirección no se vuelve a pagar. Solo guarda OK y NOT_FOUND.
   - dbo.GeocodeUsage: cuántas consultas a Google se han hecho en el mes (una fila por mes); el tope se aplica con un UPDATE atómico.
   Solo estructura; no toca datos.
   ---------------------------------------------------------------------------- */
IF COL_LENGTH('dbo.OrderStop', 'GeoStatus') IS NULL
    ALTER TABLE dbo.OrderStop ADD GeoStatus VARCHAR(12) NULL;
GO
IF COL_LENGTH('dbo.OrderStop', 'GeoCheckedAtUtc') IS NULL
    ALTER TABLE dbo.OrderStop ADD GeoCheckedAtUtc DATETIME2 NULL;
GO
IF OBJECT_ID(N'dbo.AddressGeocode', N'U') IS NULL CREATE TABLE dbo.AddressGeocode (
        AddressGeocodeId INT IDENTITY(1,1) NOT NULL CONSTRAINT PK_AddressGeocode PRIMARY KEY,
        TenantId     INT NOT NULL CONSTRAINT FK_AddressGeocode_Tenant REFERENCES dbo.Tenant(TenantId),
        AddressKey   CHAR(64) NOT NULL,
        Status       VARCHAR(12) NOT NULL,                     -- OK | NOT_FOUND
        Latitude     DECIMAL(9,6) NULL,
        Longitude    DECIMAL(9,6) NULL,
        Confidence   VARCHAR(10) NULL,                         -- HIGH | MEDIUM | LOW
        Attempts     INT NOT NULL CONSTRAINT DF_AddressGeocode_Attempts DEFAULT 1,
        CheckedAtUtc DATETIME2 NOT NULL,
        CONSTRAINT UQ_AddressGeocode UNIQUE (TenantId, AddressKey)
    );
GO
IF OBJECT_ID(N'dbo.GeocodeUsage', N'U') IS NULL CREATE TABLE dbo.GeocodeUsage (
        UsageMonth CHAR(7) NOT NULL CONSTRAINT PK_GeocodeUsage PRIMARY KEY,     -- 2026-10
        Calls      INT NOT NULL CONSTRAINT DF_GeocodeUsage_Calls DEFAULT 0
    );
GO

/* ----------------------------------------------------------------------------
   2026-10-23 — App del chofer, etapa 1: aceptar el manifiesto y no aceptar envíos con motivo.
   - dbo.Trip.AcceptedAtUtc / AcceptedBy: cuándo y quién (el usuario del chofer) aceptó el manifiesto desde la app.
   - dbo.TripOrderDecline: cada envío que el chofer no aceptó, con su motivo y nota (historial; el envío vuelve a «Sin asignar»).
   - Lista «Motivos de no aceptación» (TripDeclineReason), editable por compañía en Listas.
   - EntityType TRIP_ORDER_DECLINE (bitácora) y permiso driverapp.use (al rol Chofer y a los roles ya clonados que se llaman «Driver»).
   ---------------------------------------------------------------------------- */
IF COL_LENGTH('dbo.Trip', 'AcceptedAtUtc') IS NULL
    ALTER TABLE dbo.Trip ADD AcceptedAtUtc DATETIME2 NULL;
GO
IF COL_LENGTH('dbo.Trip', 'AcceptedBy') IS NULL
    ALTER TABLE dbo.Trip ADD AcceptedBy INT NULL;
GO
IF OBJECT_ID('dbo.TripOrderDecline', 'U') IS NULL CREATE TABLE dbo.TripOrderDecline (
    TripOrderDeclineId INT IDENTITY(1,1) PRIMARY KEY,
    PublicId           UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_TripOrderDecline_PublicId DEFAULT NEWID(),
    TenantId           INT NOT NULL CONSTRAINT FK_TripOrderDecline_Tenant REFERENCES dbo.Tenant(TenantId),
    TripId             INT NOT NULL CONSTRAINT FK_TripOrderDecline_Trip REFERENCES dbo.Trip(TripId),
    TransportOrderId   INT NOT NULL CONSTRAINT FK_TripOrderDecline_Order REFERENCES dbo.TransportOrder(TransportOrderId),
    DriverId           INT NULL,
    ReasonLookupId     INT NOT NULL CONSTRAINT FK_TripOrderDecline_Reason REFERENCES dbo.LookupCode(LookupCodeId),
    Note               NVARCHAR(300) NULL,
    DeclinedAtUtc      DATETIME2 NOT NULL CONSTRAINT DF_TripOrderDecline_At DEFAULT SYSUTCDATETIME(),
    DeclinedBy         INT NULL
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_TripOrderDecline_PublicId' AND object_id = OBJECT_ID('dbo.TripOrderDecline'))
    CREATE UNIQUE INDEX UX_TripOrderDecline_PublicId ON dbo.TripOrderDecline (PublicId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_TripOrderDecline_Trip' AND object_id = OBJECT_ID('dbo.TripOrderDecline'))
    CREATE INDEX IX_TripOrderDecline_Trip ON dbo.TripOrderDecline (TenantId, TripId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_TripOrderDecline_Order' AND object_id = OBJECT_ID('dbo.TripOrderDecline'))
    CREATE INDEX IX_TripOrderDecline_Order ON dbo.TripOrderDecline (TransportOrderId);
GO
MERGE dbo.CatalogDomain AS t
USING (SELECT N'TripDeclineReason' AS DomainKey) AS s ON t.DomainKey = s.DomainKey
WHEN NOT MATCHED THEN
    INSERT (DomainKey, Scope, LabelJson, IsSystem, IsActive)
    VALUES (N'TripDeclineReason', 1, N'{"es":"Motivos de no aceptación","en":"Decline reasons"}', 1, 1);
GO
MERGE dbo.LookupCode AS t
USING (VALUES
    (N'NO_SPACE',     N'{"es":"No hay espacio en el vehículo","en":"No room in the vehicle"}',   1),
    (N'DAMAGED',      N'{"es":"El envío está dañado","en":"The shipment is damaged"}',            2),
    (N'OUT_OF_ZONE',  N'{"es":"Queda fuera de mi zona","en":"It is outside my zone"}',            3),
    (N'MISSING_DOCS', N'{"es":"Faltan documentos","en":"Documents are missing"}',                  4),
    (N'OTHER',        N'{"es":"Otro","en":"Other"}',                                                9)
) AS s (Code, LabelJson, Srt)
ON t.Entity = N'TripDeclineReason' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (N'TripDeclineReason', s.Code, s.LabelJson, s.Srt, 1, 1);
GO
MERGE dbo.LookupCode AS t
USING (VALUES (N'TRIP_ORDER_DECLINE', N'{"es":"Envío no aceptado por el chofer","en":"Shipment declined by the driver"}', 92)) AS s (Code, LabelJson, Srt)
ON t.Entity = N'EntityType' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (N'EntityType', s.Code, s.LabelJson, s.Srt, 1, 1);
GO
IF NOT EXISTS (SELECT 1 FROM dbo.Permission WHERE Code = 'driverapp.use')
    INSERT INTO dbo.Permission (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES ('driverapp.use', (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'ORDERS'),
            N'{"es":"App del chofer: usarla","en":"Driver app: use it"}', 1);
GO
IF NOT EXISTS (SELECT 1 FROM dbo.AppliedMigration WHERE Code = 'L203_DRIVERAPP_USE')
BEGIN
    INSERT INTO dbo.RolePermission (RoleId, PermissionId)
    SELECT r.RoleId, p.PermissionId
    FROM dbo.Role r
    JOIN dbo.Permission p ON p.Code = 'driverapp.use'
    WHERE r.TenantId IS NOT NULL AND r.Name = 'Driver'
      AND NOT EXISTS (SELECT 1 FROM dbo.RolePermission x WHERE x.RoleId = r.RoleId AND x.PermissionId = p.PermissionId);
    INSERT INTO dbo.AppliedMigration (Code) VALUES ('L203_DRIVERAPP_USE');
END
GO

/* ----------------------------------------------------------------------------
   2026-10-23 (b) — App del chofer: acceso y sesión.
   - Tipo de usuario DRIVER («Chofer, solo app»): inicia sesión únicamente en la app del chofer; la web lo rechaza.
   - dbo.Tenant.DriverSessionMinutes INT NULL: sesión del chofer en la app por compañía (NULL = vale la sesión general); el tope lo fija DriverApp:MaxSessionMinutes (appsettings).
   - dbo.RefreshToken.IsDriverApp BIT NOT NULL DEFAULT 0: marca la sesión de la app del chofer (una sola sesión da acceso a todas las compañías donde es chofer).
   ---------------------------------------------------------------------------- */
MERGE dbo.LookupCode AS t
USING (VALUES (N'DRIVER', N'{"es":"Chofer (solo app)","en":"Driver (app only)"}', 4)) AS s (Code, LabelJson, Srt)
ON t.Entity = N'UserKind' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (N'UserKind', s.Code, s.LabelJson, s.Srt, 1, 1);
GO
IF COL_LENGTH('dbo.Tenant', 'DriverSessionMinutes') IS NULL
    ALTER TABLE dbo.Tenant ADD DriverSessionMinutes INT NULL;
GO
IF COL_LENGTH('dbo.RefreshToken', 'IsDriverApp') IS NULL
    ALTER TABLE dbo.RefreshToken ADD IsDriverApp BIT NOT NULL CONSTRAINT DF_RefreshToken_IsDriverApp DEFAULT 0;
GO

/* ----------------------------------------------------------------------------
   2026-10-23 (c) — App del chofer: seguimiento de la ruta (GPS).
   - Los puntos se guardan en dbo.DriverLocationPing (la tabla que ya lee el monitor), ligados a la ruta en curso del chofer.
   - dbo.DriverTrackingEvent: avisos del seguimiento (STARTED, STOPPED_BY_DRIVER, PERMISSION_LOST, RESUMED) para distinguir «lo apagó» de «sin señal».
   - Los valores (distancia mínima, intervalo máximo, envío, retención de 10 días) son globales en appsettings: DriverApp:Tracking.
   ---------------------------------------------------------------------------- */
IF OBJECT_ID('dbo.DriverTrackingEvent', 'U') IS NULL CREATE TABLE dbo.DriverTrackingEvent (
    DriverTrackingEventId BIGINT IDENTITY(1,1) PRIMARY KEY,
    TenantId              INT NOT NULL CONSTRAINT FK_DriverTrackingEvent_Tenant REFERENCES dbo.Tenant(TenantId),
    DriverId              INT NOT NULL CONSTRAINT FK_DriverTrackingEvent_Driver REFERENCES dbo.Driver(DriverId),
    TripId                INT NULL CONSTRAINT FK_DriverTrackingEvent_Trip REFERENCES dbo.Trip(TripId),
    EventType             NVARCHAR(30) NOT NULL,
    OccurredAtUtc         DATETIME2 NOT NULL,
    ReceivedAtUtc         DATETIME2 NOT NULL CONSTRAINT DF_DriverTrackingEvent_Received DEFAULT SYSUTCDATETIME()
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_DriverTrackingEvent_Driver' AND object_id = OBJECT_ID('dbo.DriverTrackingEvent'))
    CREATE INDEX IX_DriverTrackingEvent_Driver ON dbo.DriverTrackingEvent (TenantId, DriverId, OccurredAtUtc);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_DriverTrackingEvent_Trip' AND object_id = OBJECT_ID('dbo.DriverTrackingEvent'))
    CREATE INDEX IX_DriverTrackingEvent_Trip ON dbo.DriverTrackingEvent (TripId, OccurredAtUtc);
GO

/* ----------------------------------------------------------------------------
   2026-10-23 (d) — App del chofer: bandeja de avisos.
   - dbo.DriverNotice: aviso para el chofer (lo escribe la oficina o lo genera el sistema, p. ej. «Nuevo manifiesto» al despachar); se marca leído desde la app; se purga a los 60 días.
   - EntityType DRIVER_NOTICE (bitácora).
   ---------------------------------------------------------------------------- */
IF OBJECT_ID('dbo.DriverNotice', 'U') IS NULL CREATE TABLE dbo.DriverNotice (
    DriverNoticeId INT IDENTITY(1,1) PRIMARY KEY,
    PublicId       UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_DriverNotice_PublicId DEFAULT NEWID(),
    TenantId       INT NOT NULL CONSTRAINT FK_DriverNotice_Tenant REFERENCES dbo.Tenant(TenantId),
    DriverId       INT NOT NULL CONSTRAINT FK_DriverNotice_Driver REFERENCES dbo.Driver(DriverId),
    Kind           NVARCHAR(30) NOT NULL,
    Title          NVARCHAR(120) NOT NULL,
    Body           NVARCHAR(1000) NULL,
    TripId         INT NULL CONSTRAINT FK_DriverNotice_Trip REFERENCES dbo.Trip(TripId),
    CreatedBy      INT NULL,
    CreatedAtUtc   DATETIME2 NOT NULL CONSTRAINT DF_DriverNotice_Created DEFAULT SYSUTCDATETIME(),
    ReadAtUtc      DATETIME2 NULL
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_DriverNotice_PublicId' AND object_id = OBJECT_ID('dbo.DriverNotice'))
    CREATE UNIQUE INDEX UX_DriverNotice_PublicId ON dbo.DriverNotice (PublicId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_DriverNotice_Driver' AND object_id = OBJECT_ID('dbo.DriverNotice'))
    CREATE INDEX IX_DriverNotice_Driver ON dbo.DriverNotice (TenantId, DriverId, CreatedAtUtc);
GO
MERGE dbo.LookupCode AS t
USING (VALUES (N'DRIVER_NOTICE', N'{"es":"Aviso al chofer","en":"Driver notice"}')) AS s (Code, LabelJson)
ON t.Entity = N'EntityType' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (N'EntityType', s.Code, s.LabelJson, 93, 1, 1);
GO

/* ----------------------------------------------------------------------------
   2026-10-23 (e) — App del chofer: el GPS del teléfono al entregar o marcar «no entregado» se guarda siempre (aunque el chofer haya apagado el seguimiento de la ruta),
   aparte de la dirección, con la distancia a la dirección de entrega.
   - dbo.DeliveryProof.DistanceFromStopMeters; dbo.DeliveryAttempt.Latitude / Longitude / DistanceFromStopMeters.
   ---------------------------------------------------------------------------- */
IF COL_LENGTH('dbo.DeliveryProof', 'DistanceFromStopMeters') IS NULL
    ALTER TABLE dbo.DeliveryProof ADD DistanceFromStopMeters INT NULL;
GO
IF COL_LENGTH('dbo.DeliveryAttempt', 'Latitude') IS NULL
    ALTER TABLE dbo.DeliveryAttempt ADD Latitude DECIMAL(9,6) NULL;
GO
IF COL_LENGTH('dbo.DeliveryAttempt', 'Longitude') IS NULL
    ALTER TABLE dbo.DeliveryAttempt ADD Longitude DECIMAL(9,6) NULL;
GO
IF COL_LENGTH('dbo.DeliveryAttempt', 'DistanceFromStopMeters') IS NULL
    ALTER TABLE dbo.DeliveryAttempt ADD DistanceFromStopMeters INT NULL;
GO

/* ----------------------------------------------------------------------------
   2026-10-23 (f) — App del chofer: firma y foto obligatorias por cliente (como en Colavora).
   - dbo.Client.RequireDeliverySignature / RequireDeliveryPhoto BIT NOT NULL DEFAULT 0.
   ---------------------------------------------------------------------------- */
IF COL_LENGTH('dbo.Client', 'RequireDeliverySignature') IS NULL
    ALTER TABLE dbo.Client ADD RequireDeliverySignature BIT NOT NULL CONSTRAINT DF_Client_RequireDeliverySignature DEFAULT 0;
GO
IF COL_LENGTH('dbo.Client', 'RequireDeliveryPhoto') IS NULL
    ALTER TABLE dbo.Client ADD RequireDeliveryPhoto BIT NOT NULL CONSTRAINT DF_Client_RequireDeliveryPhoto DEFAULT 0;
GO

/* ----------------------------------------------------------------------------
   2026-10-23 (g) — App del chofer: avisos emergentes (push, Firebase). dbo.DriverNotice.PushedAtUtc: cuándo salió el aviso al teléfono (NULL = pendiente).
   Los avisos que ya existían se marcan como enviados (no se avisa de lo viejo).
   ---------------------------------------------------------------------------- */
IF COL_LENGTH('dbo.DriverNotice', 'PushedAtUtc') IS NULL
BEGIN
    ALTER TABLE dbo.DriverNotice ADD PushedAtUtc DATETIME2 NULL;
    EXEC('UPDATE dbo.DriverNotice SET PushedAtUtc = SYSUTCDATETIME() WHERE PushedAtUtc IS NULL');
END
GO

/* ----------------------------------------------------------------------------
   2026-10-23 (h) — Rutas de recogida: dbo.Trip.Kind NVARCHAR(10) NOT NULL DEFAULT 'DELIVERY' ('DELIVERY' = entregas, lo de siempre; 'PICKUP' = recogidas).
   ---------------------------------------------------------------------------- */
IF COL_LENGTH('dbo.Trip', 'Kind') IS NULL
    ALTER TABLE dbo.Trip ADD Kind NVARCHAR(10) NOT NULL CONSTRAINT DF_Trip_Kind DEFAULT 'DELIVERY';
GO

/* ----------------------------------------------------------------------------
   2026-10-23 (i) — Mensajería con el chofer (Lote 212).
   - dbo.UserTenant.MessagingMode: FULL (ve a todos) | OFFICE (solo ve a las personas FULL) | NONE (sin mensajería). Los usuarios ligados a un chofer pasan a OFFICE.
   - dbo.Message.RefEntity / RefPublicId: la orden o ruta de la que habla el mensaje (la tarjeta del hilo).
   - dbo.EntityResponsible: responsables de una entidad (ruta, zona de despacho…), patrón polimórfico EntityLookupId + EntityId.
   ---------------------------------------------------------------------------- */
IF COL_LENGTH('dbo.UserTenant', 'MessagingMode') IS NULL
BEGIN
    ALTER TABLE dbo.UserTenant ADD MessagingMode VARCHAR(10) NOT NULL CONSTRAINT DF_UserTenant_MessagingMode DEFAULT 'FULL';
    EXEC('ALTER TABLE dbo.UserTenant ADD CONSTRAINT CK_UserTenant_MessagingMode CHECK (MessagingMode IN (''FULL'',''OFFICE'',''NONE''))');
    EXEC('UPDATE ut SET MessagingMode = ''OFFICE'' FROM dbo.UserTenant ut WHERE EXISTS (SELECT 1 FROM dbo.Driver d WHERE d.UserId = ut.UserId AND d.TenantId = ut.TenantId)');
END
GO
IF COL_LENGTH('dbo.Message', 'RefEntity') IS NULL
    ALTER TABLE dbo.Message ADD RefEntity VARCHAR(20) NULL, RefPublicId UNIQUEIDENTIFIER NULL;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Message_Ref' AND object_id = OBJECT_ID('dbo.Message'))
    CREATE INDEX IX_Message_Ref ON dbo.Message(TenantId, RefEntity, RefPublicId) WHERE RefPublicId IS NOT NULL;
GO
IF OBJECT_ID(N'dbo.EntityResponsible', N'U') IS NULL CREATE TABLE dbo.EntityResponsible (
    EntityResponsibleId INT IDENTITY(1,1) PRIMARY KEY,
    TenantId INT NOT NULL REFERENCES dbo.Tenant(TenantId),
    EntityLookupId INT NOT NULL REFERENCES dbo.LookupCode(LookupCodeId),
    EntityId INT NOT NULL,
    UserId INT NOT NULL REFERENCES dbo.AspNetUsers(Id),
    CreatedBy INT NULL,
    CreatedAtUtc DATETIME2 NOT NULL CONSTRAINT DF_EntityResponsible_Created DEFAULT SYSUTCDATETIME(),
    IsActive BIT NOT NULL CONSTRAINT DF_EntityResponsible_IsActive DEFAULT 1
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_EntityResponsible' AND object_id = OBJECT_ID('dbo.EntityResponsible'))
    CREATE UNIQUE INDEX UX_EntityResponsible ON dbo.EntityResponsible(TenantId, EntityLookupId, EntityId, UserId);
GO

/* ----------------------------------------------------------------------------
   2026-10-23 (k) — Propuestas de cierre de las integraciones (lectores ORDER_COMPLETION): dbo.IntegrationProposal. Una propuesta = «llevar la orden X a PICKUP/DELIVERED porque este documento lo dice»;
   una persona la confirma o la rechaza (o el lector AUTO la aplica). La orden solo cambia por el servicio de estatus. Estatus: PENDING, CONFIRMED, APPLIED, REJECTED, FAILED.
   ---------------------------------------------------------------------------- */
IF OBJECT_ID(N'dbo.IntegrationProposal', N'U') IS NULL CREATE TABLE dbo.IntegrationProposal (
    IntegrationProposalId BIGINT IDENTITY(1,1) CONSTRAINT PK_IntegrationProposal PRIMARY KEY,
    PublicId            UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_IntegrationProposal_PublicId DEFAULT NEWID(),
    TenantId            INT NOT NULL CONSTRAINT FK_IntegrationProposal_Tenant REFERENCES dbo.Tenant(TenantId),
    IntegrationId       INT NOT NULL CONSTRAINT FK_IntegrationProposal_Integration REFERENCES dbo.Integration(IntegrationId),
    IntegrationRunId    BIGINT NOT NULL CONSTRAINT FK_IntegrationProposal_Run REFERENCES dbo.IntegrationRun(IntegrationRunId),
    IntegrationFileLogId BIGINT NULL CONSTRAINT FK_IntegrationProposal_File REFERENCES dbo.IntegrationFileLog(IntegrationFileLogId),
    Kind                VARCHAR(20) NOT NULL CONSTRAINT DF_IntegrationProposal_Kind DEFAULT 'COMPLETE_ORDER',
    TransportOrderId    INT NOT NULL CONSTRAINT FK_IntegrationProposal_Order REFERENCES dbo.TransportOrder(TransportOrderId),
    ReferenceKey        NVARCHAR(80) NOT NULL,
    ToStatus            VARCHAR(20) NOT NULL,
    Status              VARCHAR(12) NOT NULL CONSTRAINT DF_IntegrationProposal_Status DEFAULT 'PENDING',
    Summary             NVARCHAR(500) NOT NULL,
    EvidenceJson        NVARCHAR(MAX) NULL,
    Message             NVARCHAR(1000) NULL,
    CreatedAtUtc        DATETIME2 NOT NULL CONSTRAINT DF_IntegrationProposal_Created DEFAULT SYSUTCDATETIME(),
    DecidedAtUtc        DATETIME2 NULL,
    DecidedBy           INT NULL CONSTRAINT FK_IntegrationProposal_DecidedBy REFERENCES dbo.AspNetUsers(Id),
    Note                NVARCHAR(400) NULL,
    RowVersion          ROWVERSION,
    CONSTRAINT CK_IntegrationProposal_Status CHECK (Status IN ('PENDING', 'CONFIRMED', 'APPLIED', 'REJECTED', 'FAILED'))
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UQ_IntegrationProposal_PublicId' AND object_id = OBJECT_ID('dbo.IntegrationProposal'))
    CREATE UNIQUE INDEX UQ_IntegrationProposal_PublicId ON dbo.IntegrationProposal(PublicId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_IntegrationProposal_Status' AND object_id = OBJECT_ID('dbo.IntegrationProposal'))
    CREATE INDEX IX_IntegrationProposal_Status ON dbo.IntegrationProposal(TenantId, Status, IntegrationProposalId DESC);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_IntegrationProposal_Order' AND object_id = OBJECT_ID('dbo.IntegrationProposal'))
    CREATE INDEX IX_IntegrationProposal_Order ON dbo.IntegrationProposal(TenantId, TransportOrderId, ToStatus);
GO

/* ----------------------------------------------------------------------------
   2026-10-23 (j) — Mensajería con el chofer, parte B (Lote 212).
   - dbo.MessageAttachment: fotos del chat (referencia; el contenido vive cifrado en el almacén de archivos). State ACTIVE | ARCHIVED | DELETED.
   - dbo.Tenant.MessagePhotoDays (30) / MessagePhotoAction ('DELETE' | 'ARCHIVE'): cuánto viven las fotos del chat y qué se hace al vencer.
   - dbo.MessageThread.FollowsRoleId: grupo «vivo» de un rol (uno por rol y compañía). dbo.MessageThreadMember.ViaRole: entró POR TENER el rol (la sincronización lo saca si lo pierde).
   ---------------------------------------------------------------------------- */
IF OBJECT_ID(N'dbo.MessageAttachment', N'U') IS NULL CREATE TABLE dbo.MessageAttachment (
    MessageAttachmentId BIGINT IDENTITY(1,1) PRIMARY KEY,
    PublicId UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_MessageAttachment_PublicId DEFAULT NEWID(),
    TenantId INT NOT NULL REFERENCES dbo.Tenant(TenantId),
    MessageId BIGINT NOT NULL REFERENCES dbo.Message(MessageId),
    ContentType VARCHAR(100) NOT NULL,
    SizeBytes BIGINT NOT NULL,
    Sha256 CHAR(64) NOT NULL,
    StorageKey NVARCHAR(300) NULL,
    ThumbStorageKey NVARCHAR(300) NULL,
    State VARCHAR(10) NOT NULL CONSTRAINT DF_MessageAttachment_State DEFAULT 'ACTIVE',
    CreatedAtUtc DATETIME2 NOT NULL CONSTRAINT DF_MessageAttachment_Created DEFAULT SYSUTCDATETIME(),
    RemovedAtUtc DATETIME2 NULL,
    CONSTRAINT CK_MessageAttachment_State CHECK (State IN ('ACTIVE','ARCHIVED','DELETED'))
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_MessageAttachment_PublicId' AND object_id = OBJECT_ID('dbo.MessageAttachment'))
    CREATE UNIQUE INDEX UX_MessageAttachment_PublicId ON dbo.MessageAttachment(PublicId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_MessageAttachment_Message' AND object_id = OBJECT_ID('dbo.MessageAttachment'))
    CREATE INDEX IX_MessageAttachment_Message ON dbo.MessageAttachment(MessageId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_MessageAttachment_Purge' AND object_id = OBJECT_ID('dbo.MessageAttachment'))
    CREATE INDEX IX_MessageAttachment_Purge ON dbo.MessageAttachment(TenantId, State, CreatedAtUtc);
GO
IF COL_LENGTH('dbo.Tenant', 'MessagePhotoDays') IS NULL
BEGIN
    ALTER TABLE dbo.Tenant ADD MessagePhotoDays INT NOT NULL CONSTRAINT DF_Tenant_MessagePhotoDays DEFAULT 30;
    EXEC('ALTER TABLE dbo.Tenant ADD CONSTRAINT CK_Tenant_MessagePhotoDays CHECK (MessagePhotoDays BETWEEN 1 AND 3650)');
END
GO
IF COL_LENGTH('dbo.Tenant', 'MessagePhotoAction') IS NULL
BEGIN
    ALTER TABLE dbo.Tenant ADD MessagePhotoAction VARCHAR(10) NOT NULL CONSTRAINT DF_Tenant_MessagePhotoAction DEFAULT 'DELETE';
    EXEC('ALTER TABLE dbo.Tenant ADD CONSTRAINT CK_Tenant_MessagePhotoAction CHECK (MessagePhotoAction IN (''DELETE'',''ARCHIVE''))');
END
GO
IF COL_LENGTH('dbo.MessageThreadMember', 'ViaRole') IS NULL
    ALTER TABLE dbo.MessageThreadMember ADD ViaRole BIT NOT NULL CONSTRAINT DF_MessageThreadMember_ViaRole DEFAULT 0;
GO
IF COL_LENGTH('dbo.MessageThread', 'FollowsRoleId') IS NULL
    ALTER TABLE dbo.MessageThread ADD FollowsRoleId INT NULL;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_MessageThread_Role' AND object_id = OBJECT_ID('dbo.MessageThread'))
    CREATE UNIQUE INDEX UX_MessageThread_Role ON dbo.MessageThread(TenantId, FollowsRoleId) WHERE FollowsRoleId IS NOT NULL;
GO

/* ----------------------------------------------------------------------------
   2026-10-23 (l) — Mensajería del chofer (Lote 212 C): todo rol que usa la app del chofer (driverapp.use) puede usar la mensajería (messages.use).
   Solo AGREGA. Los roles de chofer clonados antes de que la plantilla lo trajera no lo tenían.
   ---------------------------------------------------------------------------- */
INSERT INTO dbo.RolePermission (RoleId, PermissionId)
SELECT DISTINCT rp.RoleId, pm.PermissionId
FROM dbo.RolePermission rp
JOIN dbo.Permission pd ON pd.PermissionId = rp.PermissionId AND pd.Code = 'driverapp.use'
JOIN dbo.Permission pm ON pm.Code = 'messages.use'
WHERE NOT EXISTS (SELECT 1 FROM dbo.RolePermission x WHERE x.RoleId = rp.RoleId AND x.PermissionId = pm.PermissionId);
GO

/* ----------------------------------------------------------------------------
   2026-10-23 (m) — Integraciones: confianza del OCR de cada documento leído. dbo.IntegrationFileLog.OcrConfidence TINYINT NULL (0–100, la de los números del documento; NULL = no pasó por OCR) y
   ReadDoubtful BIT NOT NULL DEFAULT 0 (quedó por debajo de la confianza mínima del lector: se avisa que se verifique lo creado).
   ---------------------------------------------------------------------------- */
IF COL_LENGTH('dbo.IntegrationFileLog', 'OcrConfidence') IS NULL ALTER TABLE dbo.IntegrationFileLog ADD OcrConfidence TINYINT NULL;
GO
IF COL_LENGTH('dbo.IntegrationFileLog', 'ReadDoubtful') IS NULL ALTER TABLE dbo.IntegrationFileLog ADD ReadDoubtful BIT NOT NULL CONSTRAINT DF_IntegrationFileLog_ReadDoubtful DEFAULT 0;
GO

/* ----------------------------------------------------------------------------
   2026-10-24 (m) — App móvil (Lote 213): la app del chofer crece para el personal.
   - Permiso mobile.use («App móvil: usarla», categoría ORDERS): a los roles ya clonados que tienen driverapp.use o trips.dispatch y a los TenantAdmin. Solo AGREGA.
   - dbo.UserPushDevice: el teléfono de una persona del personal para los avisos emergentes (por compañía). Los choferes siguen en dbo.DriverDevice.
   ---------------------------------------------------------------------------- */
IF NOT EXISTS (SELECT 1 FROM dbo.Permission WHERE Code = 'mobile.use')
    INSERT INTO dbo.Permission (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES ('mobile.use', (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'ORDERS'),
            N'{"es":"App móvil: usarla","en":"Mobile app: use it"}', 1);
GO
IF NOT EXISTS (SELECT 1 FROM dbo.AppliedMigration WHERE Code = 'L213_MOBILE_USE')
BEGIN
    INSERT INTO dbo.RolePermission (RoleId, PermissionId)
    SELECT DISTINCT r.RoleId, pm.PermissionId
    FROM dbo.Role r
    JOIN dbo.Permission pm ON pm.Code = 'mobile.use'
    WHERE r.IsActive = 1
      AND (r.Name = 'TenantAdmin'
           OR EXISTS (SELECT 1 FROM dbo.RolePermission rp JOIN dbo.Permission p ON p.PermissionId = rp.PermissionId WHERE rp.RoleId = r.RoleId AND p.Code IN ('driverapp.use', 'trips.dispatch')))
      AND NOT EXISTS (SELECT 1 FROM dbo.RolePermission x WHERE x.RoleId = r.RoleId AND x.PermissionId = pm.PermissionId);
    INSERT INTO dbo.AppliedMigration (Code) VALUES ('L213_MOBILE_USE');
END
GO
IF OBJECT_ID(N'dbo.UserPushDevice', N'U') IS NULL CREATE TABLE dbo.UserPushDevice (
    UserPushDeviceId INT IDENTITY(1,1) PRIMARY KEY,
    TenantId INT NOT NULL REFERENCES dbo.Tenant(TenantId),
    UserId INT NOT NULL REFERENCES dbo.AspNetUsers(Id),
    PlatformLookupId INT NOT NULL REFERENCES dbo.LookupCode(LookupCodeId),
    PushToken NVARCHAR(400) NULL,
    AppVersion NVARCHAR(20) NULL,
    LastSeenUtc DATETIME2 NULL,
    IsActive BIT NOT NULL CONSTRAINT DF_UserPushDevice_IsActive DEFAULT 1
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_UserPushDevice_Token' AND object_id = OBJECT_ID('dbo.UserPushDevice'))
    CREATE UNIQUE INDEX UX_UserPushDevice_Token ON dbo.UserPushDevice(TenantId, PushToken) WHERE PushToken IS NOT NULL AND IsActive = 1;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_UserPushDevice_User' AND object_id = OBJECT_ID('dbo.UserPushDevice'))
    CREATE INDEX IX_UserPushDevice_User ON dbo.UserPushDevice(TenantId, UserId);
GO

/* ----------------------------------------------------------------------------
   2026-10-24 (n) — Asignar en la calle (Lote 215).
   - Permiso trips.streetassign («Asignar órdenes a rutas desde la calle (app móvil)», categoría ORDERS): solo a los roles TenantAdmin ya clonados; cada compañía se lo da después a quien quiera
     en Sistema → Roles (no se reparte por trips.dispatch: ese es del almacén). Solo AGREGA.
   ---------------------------------------------------------------------------- */
IF NOT EXISTS (SELECT 1 FROM dbo.Permission WHERE Code = 'trips.streetassign')
    INSERT INTO dbo.Permission (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES ('trips.streetassign', (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'ORDERS'),
            N'{"es":"Asignar órdenes a rutas desde la calle (app móvil)","en":"Assign orders to routes from the street (mobile app)"}', 1);
GO
IF NOT EXISTS (SELECT 1 FROM dbo.AppliedMigration WHERE Code = 'L215_STREETASSIGN')
BEGIN
    INSERT INTO dbo.RolePermission (RoleId, PermissionId)
    SELECT DISTINCT r.RoleId, pm.PermissionId
    FROM dbo.Role r
    JOIN dbo.Permission pm ON pm.Code = 'trips.streetassign'
    WHERE r.IsActive = 1 AND r.Name = 'TenantAdmin'
      AND NOT EXISTS (SELECT 1 FROM dbo.RolePermission x WHERE x.RoleId = r.RoleId AND x.PermissionId = pm.PermissionId);
    INSERT INTO dbo.AppliedMigration (Code) VALUES ('L215_STREETASSIGN');
END
GO

/* ----------------------------------------------------------------------------
   2026-10-24 (o) — «Ya lo leí» de las integraciones de correo en el log de Teikem: dbo.IntegrationMailLog. Una fila por correo atendido (clave que da el lector del buzón) e integración;
   así el buzón no se toca (no se marca leído ni se mueve) y cada correo se atiende una sola vez. Solo AGREGA una tabla.
   ---------------------------------------------------------------------------- */
IF OBJECT_ID(N'dbo.IntegrationMailLog', N'U') IS NULL CREATE TABLE dbo.IntegrationMailLog (
    IntegrationMailLogId BIGINT IDENTITY(1,1) CONSTRAINT PK_IntegrationMailLog PRIMARY KEY,
    TenantId            INT NOT NULL CONSTRAINT FK_IntegrationMailLog_Tenant REFERENCES dbo.Tenant(TenantId),
    IntegrationId       INT NOT NULL CONSTRAINT FK_IntegrationMailLog_Integration REFERENCES dbo.Integration(IntegrationId),
    IntegrationRunId    BIGINT NULL CONSTRAINT FK_IntegrationMailLog_Run REFERENCES dbo.IntegrationRun(IntegrationRunId),
    MessageKey          NVARCHAR(300) NOT NULL,
    ProcessedUtc        DATETIME2 NOT NULL CONSTRAINT DF_IntegrationMailLog_Processed DEFAULT SYSUTCDATETIME()
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_IntegrationMailLog_Key' AND object_id = OBJECT_ID('dbo.IntegrationMailLog'))
    CREATE UNIQUE INDEX UX_IntegrationMailLog_Key ON dbo.IntegrationMailLog(IntegrationId, MessageKey);
GO

/* ----------------------------------------------------------------------------
   2026-10-25 — Resumen único del día de los avisos al cliente: dbo.Client.NoticeDigestHour = la hora local (0–23) a la que el cliente recibe su resumen del día
   (transporte: recogido, en ruta, entregado; almacén: llegada recibida, salida despachada). NULL = la de la compañía por omisión (18). Solo AGREGA una columna.
   Los avisos nuevos del almacén (WH_RECEIVED, WH_DISPATCHED) no necesitan datos: el aviso se configura por cliente igual que los demás (sin fila = apagado).
   ---------------------------------------------------------------------------- */
IF COL_LENGTH(N'dbo.Client', N'NoticeDigestHour') IS NULL
    ALTER TABLE dbo.Client ADD NoticeDigestHour INT NULL CONSTRAINT CK_Client_NoticeDigestHour CHECK (NoticeDigestHour IS NULL OR (NoticeDigestHour BETWEEN 0 AND 23));
GO

/* ----------------------------------------------------------------------------
   2026-10-26 — Facturación (BILLING) deja de depender de Órdenes de venta (SALES_ORDERS), y con ellas de Almacén (WMS_LOTSERIAL). La dependencia venía del diseño original
   (facturar = vender producto despachado), pero desde el Lote 74 la corrida de facturación también factura el FLETE de las órdenes de transporte y el COD, que no usan ventas ni
   inventario: una compañía de transporte puede encender Facturación sola. Si la compañía tiene Órdenes de venta encendido, la venta de producto se sigue facturando igual.
   Va después de las secciones que definen el módulo (el MERGE de 2026-10-14 (e) lo vuelve a poner cada corrida). Solo cambia una columna de la definición; no toca lo encendido por compañía.
   ---------------------------------------------------------------------------- */
UPDATE dbo.ModuleDefinition SET DependsOnModuleKey = NULL WHERE ModuleKey = N'BILLING' AND DependsOnModuleKey IS NOT NULL;
GO

/* ----------------------------------------------------------------------------
   2026-10-26 (b) — El módulo de Transporte (LTL_GROUND, «Última milla terrestre») deja de ser núcleo: se puede apagar por compañía (p. ej. Advance Depot, que solo es almacén, y las
   compañías que vengan sin transporte). Se le pone nombre claro, y el Cobro contra entrega (COD) pasa a depender de él (el COD es del transporte: se apaga en cascada). Las compañías que ya
   lo tienen encendido (todas) siguen igual: apagarlo es una decisión del administrador de la plataforma en Sistema → Módulos. Va después del seed, que vuelve a marcarlo como núcleo en cada
   corrida. Solo cambia la definición de dos módulos; no toca lo encendido por compañía.
   ---------------------------------------------------------------------------- */
UPDATE dbo.ModuleDefinition SET IsCore = 0, Name = N'Transporte (última milla terrestre)', NameEn = N'Transport (ground last mile)' WHERE ModuleKey = N'LTL_GROUND';
UPDATE dbo.ModuleDefinition SET DependsOnModuleKey = N'LTL_GROUND' WHERE ModuleKey = N'COD' AND ISNULL(DependsOnModuleKey, N'') <> N'LTL_GROUND';
GO

/* ----------------------------------------------------------------------------
   2026-10-26 — Datos de la compañía (pantalla de Ajustes → General y alta de compañía nueva).
   1) AGREGA a dbo.Tenant: PhoneNumber (teléfono, para cartas y documentos), CorporateLocationId (domicilio físico) y BillingLocationId (dirección postal; NULL = la misma que la física).
      Son filas de dbo.Location como cualquier otra (ClientId NULL, tipos CORPORATE / BILLING), igual que las direcciones de un cliente.
   2) QUITA lo que ya no se usa: SessionDays y DeviceSessionDays (la vida de la sesión vive en SessionMinutes / DeviceSessionMinutes; antes de borrar las columnas se copia su valor a los
      minutos donde estén sin configurar, para que ninguna compañía cambie de duración) y TrackingSlug con su índice (el seguimiento público viaja en el enlace de cada aviso).
   ---------------------------------------------------------------------------- */
IF COL_LENGTH(N'dbo.Tenant', N'PhoneNumber') IS NULL
    ALTER TABLE dbo.Tenant ADD PhoneNumber NVARCHAR(30) NULL;
GO
IF COL_LENGTH(N'dbo.Tenant', N'CorporateLocationId') IS NULL
    ALTER TABLE dbo.Tenant ADD CorporateLocationId INT NULL CONSTRAINT FK_Tenant_CorporateLocation REFERENCES dbo.Location(LocationId);
GO
IF COL_LENGTH(N'dbo.Tenant', N'BillingLocationId') IS NULL
    ALTER TABLE dbo.Tenant ADD BillingLocationId INT NULL CONSTRAINT FK_Tenant_BillingLocation REFERENCES dbo.Location(LocationId);
GO
IF COL_LENGTH(N'dbo.Tenant', N'SessionDays') IS NOT NULL
BEGIN
    EXEC(N'UPDATE dbo.Tenant SET SessionMinutes = SessionDays * 1440 WHERE SessionMinutes IS NULL AND SessionDays > 0');
    EXEC(N'UPDATE dbo.Tenant SET DeviceSessionMinutes = DeviceSessionDays * 1440 WHERE DeviceSessionMinutes IS NULL AND DeviceSessionDays > 0');
    DECLARE @drop NVARCHAR(MAX) = N'';
    SELECT @drop += N'ALTER TABLE dbo.Tenant DROP CONSTRAINT ' + QUOTENAME(dc.name) + N';'
      FROM sys.default_constraints dc JOIN sys.columns c ON c.default_object_id = dc.object_id AND c.object_id = dc.parent_object_id
     WHERE dc.parent_object_id = OBJECT_ID(N'dbo.Tenant') AND c.name IN (N'SessionDays', N'DeviceSessionDays');
    SELECT @drop += N'ALTER TABLE dbo.Tenant DROP CONSTRAINT ' + QUOTENAME(cc.name) + N';'
      FROM sys.check_constraints cc
     WHERE cc.parent_object_id = OBJECT_ID(N'dbo.Tenant') AND (cc.definition LIKE N'%SessionDays%' OR cc.definition LIKE N'%DeviceSessionDays%');
    SET @drop += N'ALTER TABLE dbo.Tenant DROP COLUMN SessionDays, DeviceSessionDays;';
    EXEC(@drop);
END
GO
IF EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'UX_Tenant_TrackingSlug' AND object_id = OBJECT_ID(N'dbo.Tenant'))
    DROP INDEX UX_Tenant_TrackingSlug ON dbo.Tenant;
GO
IF COL_LENGTH(N'dbo.Tenant', N'TrackingSlug') IS NOT NULL
    ALTER TABLE dbo.Tenant DROP COLUMN TrackingSlug;
GO
/* 2026-10-26 (continuación) — tipos de localización para las dos direcciones de la compañía (la corporativa y la postal de un CLIENTE no pueden ser compartidas, así que la compañía usa los suyos):
   COMPANY = domicilio de la compañía, COMPANY_POSTAL = su dirección postal. No aparecen como almacén, recogida ni consignatario. Idempotente. */
MERGE dbo.LookupCode AS t
USING (VALUES
    (N'COMPANY',        N'{"es":"Domicilio de la compañía","en":"Company address"}',              6),
    (N'COMPANY_POSTAL', N'{"es":"Dirección postal de la compañía","en":"Company mailing address"}', 7)
) AS s (Code, LabelJson, Srt)
ON t.Entity = N'LocationType' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (N'LocationType', s.Code, s.LabelJson, s.Srt, 1, 1);
GO

/* ----------------------------------------------------------------------------
   2026-11-07 — Lote 221 (P1 del pedido de vendedores): listas de precios y ofertas.
   - dbo.PriceList: lista de precios (nombre, vigencia desde/hasta, publicada o borrador, aplica a todos los clientes o a los escogidos). Nunca DELETE: IsActive = 0.
   - dbo.PriceListItem: renglón (producto o kit → precio, foto opcional = StoredFile del producto). Quitar = IsActive = 0 (único por lista y producto entre los activos).
   - dbo.PriceListClient: clientes de una lista que no es general. Quitar = IsActive = 0.
   - dbo.Product: IsPromotion (solo kits: la oferta), PromoFrom / PromoTo (vigencia de la oferta, opcionales) y PromoImageFileId (su foto).
   - EntityType PRICE_LIST (bitácora) y permiso sales.pricelist («Listas de precios y ofertas: crearlas y cambiarlas», categoría BILLING) al administrador de la
     compañía (plantilla y roles YA clonados; una sola vez, marca L221_SALES_PRICELIST). Solo AGREGA.
   ---------------------------------------------------------------------------- */
IF OBJECT_ID(N'dbo.PriceList', N'U') IS NULL CREATE TABLE dbo.PriceList (
    PriceListId   INT IDENTITY(1,1) CONSTRAINT PK_PriceList PRIMARY KEY,
    PublicId      UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_PriceList_PublicId DEFAULT NEWID(),
    TenantId      INT NOT NULL CONSTRAINT FK_PriceList_Tenant REFERENCES dbo.Tenant(TenantId),
    Name          NVARCHAR(120) NOT NULL,
    ValidFrom     DATE NOT NULL,
    ValidTo       DATE NULL,
    IsPublished   BIT NOT NULL CONSTRAINT DF_PriceList_IsPublished DEFAULT 0,
    AppliesToAll  BIT NOT NULL CONSTRAINT DF_PriceList_AppliesToAll DEFAULT 1,
    Notes         NVARCHAR(500) NULL,
    IsActive      BIT NOT NULL CONSTRAINT DF_PriceList_IsActive DEFAULT 1,
    CreatedAtUtc  DATETIME2 NOT NULL CONSTRAINT DF_PriceList_Created DEFAULT SYSUTCDATETIME(),
    CreatedBy     INT NULL,
    UpdatedAtUtc  DATETIME2 NULL,
    UpdatedBy     INT NULL,
    RowVersion    ROWVERSION,
    CONSTRAINT CK_PriceList_Dates CHECK (ValidTo IS NULL OR ValidTo >= ValidFrom)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UQ_PriceList_PublicId' AND object_id = OBJECT_ID('dbo.PriceList'))
    CREATE UNIQUE INDEX UQ_PriceList_PublicId ON dbo.PriceList(PublicId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_PriceList_Tenant' AND object_id = OBJECT_ID('dbo.PriceList'))
    CREATE INDEX IX_PriceList_Tenant ON dbo.PriceList(TenantId, IsActive, IsPublished);
GO
IF OBJECT_ID(N'dbo.PriceListItem', N'U') IS NULL CREATE TABLE dbo.PriceListItem (
    PriceListItemId INT IDENTITY(1,1) CONSTRAINT PK_PriceListItem PRIMARY KEY,
    TenantId        INT NOT NULL CONSTRAINT FK_PriceListItem_Tenant REFERENCES dbo.Tenant(TenantId),
    PriceListId     INT NOT NULL CONSTRAINT FK_PriceListItem_List REFERENCES dbo.PriceList(PriceListId),
    ProductId       INT NOT NULL CONSTRAINT FK_PriceListItem_Product REFERENCES dbo.Product(ProductId),
    Price           DECIMAL(18,4) NOT NULL,
    ImageFileId     INT NULL CONSTRAINT FK_PriceListItem_Image REFERENCES dbo.StoredFile(StoredFileId),
    IsActive        BIT NOT NULL CONSTRAINT DF_PriceListItem_IsActive DEFAULT 1,
    CreatedAtUtc    DATETIME2 NOT NULL CONSTRAINT DF_PriceListItem_Created DEFAULT SYSUTCDATETIME(),
    CONSTRAINT CK_PriceListItem_Price CHECK (Price >= 0)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_PriceListItem_Product' AND object_id = OBJECT_ID('dbo.PriceListItem'))
    CREATE UNIQUE INDEX UX_PriceListItem_Product ON dbo.PriceListItem(PriceListId, ProductId) WHERE IsActive = 1;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_PriceListItem_Product' AND object_id = OBJECT_ID('dbo.PriceListItem'))
    CREATE INDEX IX_PriceListItem_Product ON dbo.PriceListItem(TenantId, ProductId);
GO
IF OBJECT_ID(N'dbo.PriceListClient', N'U') IS NULL CREATE TABLE dbo.PriceListClient (
    PriceListClientId INT IDENTITY(1,1) CONSTRAINT PK_PriceListClient PRIMARY KEY,
    TenantId          INT NOT NULL CONSTRAINT FK_PriceListClient_Tenant REFERENCES dbo.Tenant(TenantId),
    PriceListId       INT NOT NULL CONSTRAINT FK_PriceListClient_List REFERENCES dbo.PriceList(PriceListId),
    ClientId          INT NOT NULL CONSTRAINT FK_PriceListClient_Client REFERENCES dbo.Client(ClientId),
    IsActive          BIT NOT NULL CONSTRAINT DF_PriceListClient_IsActive DEFAULT 1,
    CreatedAtUtc      DATETIME2 NOT NULL CONSTRAINT DF_PriceListClient_Created DEFAULT SYSUTCDATETIME()
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_PriceListClient_Client' AND object_id = OBJECT_ID('dbo.PriceListClient'))
    CREATE UNIQUE INDEX UX_PriceListClient_Client ON dbo.PriceListClient(PriceListId, ClientId) WHERE IsActive = 1;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_PriceListClient_Client' AND object_id = OBJECT_ID('dbo.PriceListClient'))
    CREATE INDEX IX_PriceListClient_Client ON dbo.PriceListClient(TenantId, ClientId);
GO
IF COL_LENGTH(N'dbo.Product', N'IsPromotion') IS NULL
    ALTER TABLE dbo.Product ADD IsPromotion BIT NOT NULL CONSTRAINT DF_Product_IsPromotion DEFAULT 0;
GO
IF COL_LENGTH(N'dbo.Product', N'PromoFrom') IS NULL
    ALTER TABLE dbo.Product ADD PromoFrom DATE NULL;
GO
IF COL_LENGTH(N'dbo.Product', N'PromoTo') IS NULL
    ALTER TABLE dbo.Product ADD PromoTo DATE NULL;
GO
IF COL_LENGTH(N'dbo.Product', N'PromoImageFileId') IS NULL
    ALTER TABLE dbo.Product ADD PromoImageFileId INT NULL CONSTRAINT FK_Product_PromoImage REFERENCES dbo.StoredFile(StoredFileId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_Product_PromoDates')
    ALTER TABLE dbo.Product ADD CONSTRAINT CK_Product_PromoDates CHECK (PromoFrom IS NULL OR PromoTo IS NULL OR PromoTo >= PromoFrom);
GO
MERGE dbo.LookupCode AS t
USING (VALUES
    (N'PRICE_LIST', N'{"es":"Lista de precios","en":"Price list"}', 185)
) AS s (Code, LabelJson, Srt)
ON t.Entity = N'EntityType' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (N'EntityType', s.Code, s.LabelJson, s.Srt, 1, 1);
GO
IF NOT EXISTS (SELECT 1 FROM dbo.Permission WHERE Code = 'sales.pricelist')
    INSERT INTO dbo.Permission (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES ('sales.pricelist', (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'BILLING'),
            N'{"es":"Listas de precios y ofertas: crearlas y cambiarlas","en":"Price lists and offers: create and change them"}', 1);
GO
IF NOT EXISTS (SELECT 1 FROM dbo.AppliedMigration WHERE Code = 'L221_SALES_PRICELIST')
BEGIN
    INSERT INTO dbo.RolePermission (RoleId, PermissionId)
    SELECT DISTINCT r.RoleId, pm.PermissionId
    FROM dbo.Role r
    JOIN dbo.Permission pm ON pm.Code = 'sales.pricelist'
    WHERE r.IsActive = 1 AND r.Name = 'TenantAdmin'
      AND NOT EXISTS (SELECT 1 FROM dbo.RolePermission x WHERE x.RoleId = r.RoleId AND x.PermissionId = pm.PermissionId);
    INSERT INTO dbo.AppliedMigration (Code) VALUES ('L221_SALES_PRICELIST');
END
GO

/* ----------------------------------------------------------------------------
   2026-11-07 — Lote 222 (P2 del pedido de vendedores): la orden con sus datos nuevos, el envío, el cliente prospecto y sus permisos.
   - dbo.SalesOrder: IsUrgent, DeliveryMode (DELIVERY | PICKUP; NULL = se deduce del consignatario), PaymentMethodLookupId (catálogo SalesPaymentMethod),
     PaymentTermLookupId (PaymentTerm, solo con crédito), PaymentChanged, ShippingCharge / ShippingTaxAmount / ShippingReasonLookupId (catálogo ShippingReason) /
     ShippingInvoiced, IsConsignment, AuthorizedByName, SignatureFileId (StoredFile), SubmittedWithAuth (BIOMETRIC | PASSWORD) y AwaitingClientApproval.
   - dbo.Client: MerchantRegistration (SURI), ShippingMode (NULL = la de la compañía | FREE | OWN), ShippingCharge, ShippingFreeFrom, RequireOrderSignature.
   - dbo.Tenant (Ajustes → Operación → Ventas): SalesShippingCharge (NULL = sin cargo), SalesShippingFreeFrom (NULL = sin mínimo), SalesShippingTaxable.
   - dbo.InvoiceLine.SalesOrderId: la línea del cargo de envío de una orden de venta (tipo de cargo SHIPPING).
   - dbo.ClientDocument: cliente → StoredFile con su tipo (catálogo ClientDocumentType: MERCHANT_REGISTRATION, RESELLER_CERTIFICATE, OTHER). Quitar = IsActive = 0.
   - EntityType CLIENT_DOCUMENT; catálogos SalesPaymentMethod, ClientDocumentType y ShippingReason; tipo de cargo SHIPPING.
   - Permisos sales.approve_client (BILLING), clients.create_basic (CLIENTS) y pulse.sales (PULSE): a los roles YA clonados TenantAdmin (los tres) y Sales
     (clients.create_basic y pulse.sales), una sola vez (marca L222_SALES_PROSPECT). Las plantillas «Supervisor de ventas» y «Oficina de ventas» las crea el sembrador
     de permisos (PermissionCatalog). Solo AGREGA.
   ---------------------------------------------------------------------------- */
IF COL_LENGTH(N'dbo.SalesOrder', N'IsUrgent') IS NULL
    ALTER TABLE dbo.SalesOrder ADD IsUrgent BIT NOT NULL CONSTRAINT DF_SalesOrder_IsUrgent DEFAULT 0;
GO
IF COL_LENGTH(N'dbo.SalesOrder', N'DeliveryMode') IS NULL
    ALTER TABLE dbo.SalesOrder ADD DeliveryMode VARCHAR(10) NULL CONSTRAINT CK_SalesOrder_DeliveryMode CHECK (DeliveryMode IN ('DELIVERY', 'PICKUP'));
GO
IF COL_LENGTH(N'dbo.SalesOrder', N'PaymentMethodLookupId') IS NULL
    ALTER TABLE dbo.SalesOrder ADD PaymentMethodLookupId INT NULL CONSTRAINT FK_SalesOrder_PaymentMethod REFERENCES dbo.LookupCode(LookupCodeId);
GO
IF COL_LENGTH(N'dbo.SalesOrder', N'PaymentTermLookupId') IS NULL
    ALTER TABLE dbo.SalesOrder ADD PaymentTermLookupId INT NULL CONSTRAINT FK_SalesOrder_PaymentTerm REFERENCES dbo.LookupCode(LookupCodeId);
GO
IF COL_LENGTH(N'dbo.SalesOrder', N'PaymentChanged') IS NULL
    ALTER TABLE dbo.SalesOrder ADD PaymentChanged BIT NOT NULL CONSTRAINT DF_SalesOrder_PaymentChanged DEFAULT 0;
GO
IF COL_LENGTH(N'dbo.SalesOrder', N'ShippingCharge') IS NULL
    ALTER TABLE dbo.SalesOrder ADD ShippingCharge DECIMAL(18,2) NOT NULL CONSTRAINT DF_SalesOrder_ShippingCharge DEFAULT 0;
GO
IF COL_LENGTH(N'dbo.SalesOrder', N'ShippingTaxAmount') IS NULL
    ALTER TABLE dbo.SalesOrder ADD ShippingTaxAmount DECIMAL(18,4) NOT NULL CONSTRAINT DF_SalesOrder_ShippingTaxAmount DEFAULT 0;
GO
IF COL_LENGTH(N'dbo.SalesOrder', N'ShippingReasonLookupId') IS NULL
    ALTER TABLE dbo.SalesOrder ADD ShippingReasonLookupId INT NULL CONSTRAINT FK_SalesOrder_ShippingReason REFERENCES dbo.LookupCode(LookupCodeId);
GO
IF COL_LENGTH(N'dbo.SalesOrder', N'ShippingInvoiced') IS NULL
    ALTER TABLE dbo.SalesOrder ADD ShippingInvoiced BIT NOT NULL CONSTRAINT DF_SalesOrder_ShippingInvoiced DEFAULT 0;
GO
IF COL_LENGTH(N'dbo.SalesOrder', N'IsConsignment') IS NULL
    ALTER TABLE dbo.SalesOrder ADD IsConsignment BIT NOT NULL CONSTRAINT DF_SalesOrder_IsConsignment DEFAULT 0;
GO
IF COL_LENGTH(N'dbo.SalesOrder', N'AuthorizedByName') IS NULL
    ALTER TABLE dbo.SalesOrder ADD AuthorizedByName NVARCHAR(150) NULL;
GO
IF COL_LENGTH(N'dbo.SalesOrder', N'SignatureFileId') IS NULL
    ALTER TABLE dbo.SalesOrder ADD SignatureFileId INT NULL CONSTRAINT FK_SalesOrder_Signature REFERENCES dbo.StoredFile(StoredFileId);
GO
IF COL_LENGTH(N'dbo.SalesOrder', N'SubmittedWithAuth') IS NULL
    ALTER TABLE dbo.SalesOrder ADD SubmittedWithAuth VARCHAR(10) NULL CONSTRAINT CK_SalesOrder_SubmittedWithAuth CHECK (SubmittedWithAuth IN ('BIOMETRIC', 'PASSWORD'));
GO
IF COL_LENGTH(N'dbo.SalesOrder', N'AwaitingClientApproval') IS NULL
    ALTER TABLE dbo.SalesOrder ADD AwaitingClientApproval BIT NOT NULL CONSTRAINT DF_SalesOrder_AwaitingClientApproval DEFAULT 0;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_SalesOrder_Urgent' AND object_id = OBJECT_ID('dbo.SalesOrder'))
    CREATE INDEX IX_SalesOrder_Urgent ON dbo.SalesOrder(TenantId, StatusCodeId) WHERE IsUrgent = 1;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_SalesOrder_AwaitingClient' AND object_id = OBJECT_ID('dbo.SalesOrder'))
    CREATE INDEX IX_SalesOrder_AwaitingClient ON dbo.SalesOrder(TenantId, ClientId) WHERE AwaitingClientApproval = 1;
GO
IF COL_LENGTH(N'dbo.Client', N'MerchantRegistration') IS NULL
    ALTER TABLE dbo.Client ADD MerchantRegistration NVARCHAR(50) NULL;
GO
IF COL_LENGTH(N'dbo.Client', N'ShippingMode') IS NULL
    ALTER TABLE dbo.Client ADD ShippingMode VARCHAR(10) NULL CONSTRAINT CK_Client_ShippingMode CHECK (ShippingMode IN ('FREE', 'OWN'));
GO
IF COL_LENGTH(N'dbo.Client', N'ShippingCharge') IS NULL
    ALTER TABLE dbo.Client ADD ShippingCharge DECIMAL(18,2) NULL CONSTRAINT CK_Client_ShippingCharge CHECK (ShippingCharge IS NULL OR ShippingCharge > 0);
GO
IF COL_LENGTH(N'dbo.Client', N'ShippingFreeFrom') IS NULL
    ALTER TABLE dbo.Client ADD ShippingFreeFrom DECIMAL(18,2) NULL CONSTRAINT CK_Client_ShippingFreeFrom CHECK (ShippingFreeFrom IS NULL OR ShippingFreeFrom >= 0);
GO
IF COL_LENGTH(N'dbo.Client', N'RequireOrderSignature') IS NULL
    ALTER TABLE dbo.Client ADD RequireOrderSignature BIT NOT NULL CONSTRAINT DF_Client_RequireOrderSignature DEFAULT 0;
GO
IF COL_LENGTH(N'dbo.Tenant', N'SalesShippingCharge') IS NULL
    ALTER TABLE dbo.Tenant ADD SalesShippingCharge DECIMAL(18,2) NULL CONSTRAINT CK_Tenant_SalesShippingCharge CHECK (SalesShippingCharge IS NULL OR SalesShippingCharge > 0);
GO
IF COL_LENGTH(N'dbo.Tenant', N'SalesShippingFreeFrom') IS NULL
    ALTER TABLE dbo.Tenant ADD SalesShippingFreeFrom DECIMAL(18,2) NULL CONSTRAINT CK_Tenant_SalesShippingFreeFrom CHECK (SalesShippingFreeFrom IS NULL OR SalesShippingFreeFrom >= 0);
GO
IF COL_LENGTH(N'dbo.Tenant', N'SalesShippingTaxable') IS NULL
    ALTER TABLE dbo.Tenant ADD SalesShippingTaxable BIT NOT NULL CONSTRAINT DF_Tenant_SalesShippingTaxable DEFAULT 0;
GO
IF COL_LENGTH(N'dbo.InvoiceLine', N'SalesOrderId') IS NULL
    ALTER TABLE dbo.InvoiceLine ADD SalesOrderId INT NULL CONSTRAINT FK_InvoiceLine_SalesOrder REFERENCES dbo.SalesOrder(SalesOrderId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_InvoiceLine_SalesOrder' AND object_id = OBJECT_ID('dbo.InvoiceLine'))
    CREATE INDEX IX_InvoiceLine_SalesOrder ON dbo.InvoiceLine(SalesOrderId) WHERE SalesOrderId IS NOT NULL;
GO
IF OBJECT_ID(N'dbo.ClientDocument', N'U') IS NULL CREATE TABLE dbo.ClientDocument (
    ClientDocumentId     INT IDENTITY(1,1) CONSTRAINT PK_ClientDocument PRIMARY KEY,
    PublicId             UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_ClientDocument_PublicId DEFAULT NEWID(),
    TenantId             INT NOT NULL CONSTRAINT FK_ClientDocument_Tenant REFERENCES dbo.Tenant(TenantId),
    ClientId             INT NOT NULL CONSTRAINT FK_ClientDocument_Client REFERENCES dbo.Client(ClientId),
    StoredFileId         INT NOT NULL CONSTRAINT FK_ClientDocument_File REFERENCES dbo.StoredFile(StoredFileId),
    DocumentTypeLookupId INT NOT NULL CONSTRAINT FK_ClientDocument_Type REFERENCES dbo.LookupCode(LookupCodeId),
    Notes                NVARCHAR(300) NULL,
    IsActive             BIT NOT NULL CONSTRAINT DF_ClientDocument_IsActive DEFAULT 1,
    CreatedAtUtc         DATETIME2 NOT NULL CONSTRAINT DF_ClientDocument_Created DEFAULT SYSUTCDATETIME(),
    CreatedBy            INT NULL
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_ClientDocument_PublicId' AND object_id = OBJECT_ID('dbo.ClientDocument'))
    CREATE UNIQUE INDEX UX_ClientDocument_PublicId ON dbo.ClientDocument(PublicId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_ClientDocument_Client' AND object_id = OBJECT_ID('dbo.ClientDocument'))
    CREATE INDEX IX_ClientDocument_Client ON dbo.ClientDocument(TenantId, ClientId);
GO
MERGE dbo.CatalogDomain AS t
USING (VALUES
    (N'SalesPaymentMethod', N'{"es":"Formas de pago de la venta","en":"Sales payment methods"}'),
    (N'ClientDocumentType', N'{"es":"Tipos de documento del cliente","en":"Client document types"}'),
    (N'ShippingReason',     N'{"es":"Motivos del cargo de envío","en":"Shipping charge reasons"}')
) AS s (DomainKey, LabelJson) ON t.DomainKey = s.DomainKey
WHEN NOT MATCHED THEN
    INSERT (DomainKey, Scope, LabelJson, IsSystem, IsActive)
    VALUES (s.DomainKey, 1, s.LabelJson, 1, 1);
GO
MERGE dbo.LookupCode AS t
USING (VALUES
    (N'SalesPaymentMethod', N'COD_CHECK',   N'{"es":"Contra entrega: cheque","en":"COD: check"}',                    1),
    (N'SalesPaymentMethod', N'COD_CASH',    N'{"es":"Contra entrega: efectivo","en":"COD: cash"}',                   2),
    (N'SalesPaymentMethod', N'COD_ACH',     N'{"es":"Contra entrega: ACH","en":"COD: ACH"}',                         3),
    (N'SalesPaymentMethod', N'CREDIT',      N'{"es":"Crédito","en":"Credit"}',                                        4),
    (N'SalesPaymentMethod', N'CONSIGNMENT', N'{"es":"Consignación","en":"Consignment"}',                              5),
    (N'ClientDocumentType', N'MERCHANT_REGISTRATION', N'{"es":"Registro de comerciante (SURI)","en":"Merchant registration (SURI)"}', 1),
    (N'ClientDocumentType', N'RESELLER_CERTIFICATE',  N'{"es":"Certificado de revendedor","en":"Reseller certificate"}',          2),
    (N'ClientDocumentType', N'OTHER',                 N'{"es":"Otro","en":"Other"}',                                               9),
    (N'ShippingReason', N'COMPANY_RULE', N'{"es":"Cargo de envío","en":"Shipping charge"}',                                       1),
    (N'ShippingReason', N'CLIENT_FREE',  N'{"es":"Sin cargo por acuerdo con el cliente","en":"No charge by agreement with the client"}', 2),
    (N'ShippingReason', N'CLIENT_RULE',  N'{"es":"Cargo de envío del cliente","en":"Client shipping charge"}',                     3),
    (N'ShippingReason', N'AMOUNT',       N'{"es":"Gratis por monto","en":"Free by amount"}',                                      4),
    (N'ShippingReason', N'PICKUP',       N'{"es":"Recogido: sin envío","en":"Pickup: no shipping"}',                               5),
    (N'ChargeType',     N'SHIPPING',     N'{"es":"Cargo de envío","en":"Shipping charge"}',                                       9),
    (N'EntityType',     N'CLIENT_DOCUMENT', N'{"es":"Documento del cliente","en":"Client document"}',                            186)
) AS s (Entity, Code, LabelJson, Srt)
ON t.Entity = s.Entity AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (s.Entity, s.Code, s.LabelJson, s.Srt, 1, 1);
GO
IF NOT EXISTS (SELECT 1 FROM dbo.Permission WHERE Code = 'sales.approve_client')
    INSERT INTO dbo.Permission (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES ('sales.approve_client', (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'BILLING'),
            N'{"es":"Aprobar o rechazar clientes nuevos (prospectos)","en":"Approve or reject new clients (prospects)"}', 1);
GO
IF NOT EXISTS (SELECT 1 FROM dbo.Permission WHERE Code = 'clients.create_basic')
    INSERT INTO dbo.Permission (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES ('clients.create_basic', (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'CLIENTS'),
            N'{"es":"Alta mínima de clientes desde el pedido (nacen prospecto)","en":"Quick client sign-up from an order (born as prospect)"}', 1);
GO
IF NOT EXISTS (SELECT 1 FROM dbo.Permission WHERE Code = 'pulse.sales')
    INSERT INTO dbo.Permission (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES ('pulse.sales', (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'PULSE'),
            N'{"es":"Ver el panel Ventas del Pulso","en":"See the Sales panel"}', 1);
GO
IF NOT EXISTS (SELECT 1 FROM dbo.AppliedMigration WHERE Code = 'L222_SALES_PROSPECT')
BEGIN
    -- el administrador de la compañía: los tres
    INSERT INTO dbo.RolePermission (RoleId, PermissionId)
    SELECT DISTINCT r.RoleId, pm.PermissionId
    FROM dbo.Role r
    JOIN dbo.Permission pm ON pm.Code IN ('sales.approve_client', 'clients.create_basic', 'pulse.sales')
    WHERE r.IsActive = 1 AND r.TenantId IS NOT NULL AND r.Name = 'TenantAdmin'
      AND NOT EXISTS (SELECT 1 FROM dbo.RolePermission x WHERE x.RoleId = r.RoleId AND x.PermissionId = pm.PermissionId);
    -- Ventas (el vendedor): alta mínima del cliente nuevo y el panel Ventas
    INSERT INTO dbo.RolePermission (RoleId, PermissionId)
    SELECT DISTINCT r.RoleId, pm.PermissionId
    FROM dbo.Role r
    JOIN dbo.Permission pm ON pm.Code IN ('clients.create_basic', 'pulse.sales')
    WHERE r.IsActive = 1 AND r.TenantId IS NOT NULL AND r.Name = 'Sales'
      AND NOT EXISTS (SELECT 1 FROM dbo.RolePermission x WHERE x.RoleId = r.RoleId AND x.PermissionId = pm.PermissionId);
    INSERT INTO dbo.AppliedMigration (Code) VALUES ('L222_SALES_PROSPECT');
END
GO

/* ----------------------------------------------------------------------------
   2026-11-07 — Lote 225 (P5 del pedido de vendedores): QuickBooks Desktop (archivo IIF).
   - dbo.Invoice: QuickBooksAt / QuickBooksBy (la marca «en QuickBooks»: cuándo y quién; NULL = por pasar) y QuickBooksExportedAt (la última vez que salió en un
     archivo; no la marca). Índice filtrado de las por pasar.
   - dbo.Client.QuickBooksSentAt y dbo.Product.QuickBooksSentAt: ya mandados a QuickBooks (se ponen al marcar o confirmar su primera factura; NULL = nuevo).
   - dbo.Tenant (Ajustes → Operación → QuickBooks): QuickBooksReceivableAccount, QuickBooksSalesAccount, QuickBooksCostAccount, QuickBooksInventoryAccount,
     QuickBooksTaxAccount, QuickBooksTaxItem, QuickBooksShippingItem (NULL = el valor por omisión) y QuickBooksTermsJson (término de Teikem → nombre en QuickBooks).
   - Permisos sales.quickbooks.view, sales.quickbooks.mark y sales.quickbooks.export (BILLING) a los roles YA clonados TenantAdmin y SalesOffice («Oficina de
     ventas»), una sola vez (marca L225_SALES_QUICKBOOKS). Las plantillas las pone el sembrador de permisos (PermissionCatalog). Solo AGREGA.
   ---------------------------------------------------------------------------- */
IF COL_LENGTH(N'dbo.Invoice', N'QuickBooksAt') IS NULL
    ALTER TABLE dbo.Invoice ADD QuickBooksAt DATETIME2 NULL;
GO
IF COL_LENGTH(N'dbo.Invoice', N'QuickBooksBy') IS NULL
    ALTER TABLE dbo.Invoice ADD QuickBooksBy INT NULL;
GO
IF COL_LENGTH(N'dbo.Invoice', N'QuickBooksExportedAt') IS NULL
    ALTER TABLE dbo.Invoice ADD QuickBooksExportedAt DATETIME2 NULL;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Invoice_QuickBooksPending' AND object_id = OBJECT_ID('dbo.Invoice'))
    CREATE INDEX IX_Invoice_QuickBooksPending ON dbo.Invoice(TenantId, StatusCodeId) WHERE QuickBooksAt IS NULL;
GO
IF COL_LENGTH(N'dbo.Client', N'QuickBooksSentAt') IS NULL
    ALTER TABLE dbo.Client ADD QuickBooksSentAt DATETIME2 NULL;
GO
IF COL_LENGTH(N'dbo.Product', N'QuickBooksSentAt') IS NULL
    ALTER TABLE dbo.Product ADD QuickBooksSentAt DATETIME2 NULL;
GO
IF COL_LENGTH(N'dbo.Tenant', N'QuickBooksReceivableAccount') IS NULL
    ALTER TABLE dbo.Tenant ADD QuickBooksReceivableAccount NVARCHAR(159) NULL;
GO
IF COL_LENGTH(N'dbo.Tenant', N'QuickBooksSalesAccount') IS NULL
    ALTER TABLE dbo.Tenant ADD QuickBooksSalesAccount NVARCHAR(159) NULL;
GO
IF COL_LENGTH(N'dbo.Tenant', N'QuickBooksCostAccount') IS NULL
    ALTER TABLE dbo.Tenant ADD QuickBooksCostAccount NVARCHAR(159) NULL;
GO
IF COL_LENGTH(N'dbo.Tenant', N'QuickBooksInventoryAccount') IS NULL
    ALTER TABLE dbo.Tenant ADD QuickBooksInventoryAccount NVARCHAR(159) NULL;
GO
IF COL_LENGTH(N'dbo.Tenant', N'QuickBooksTaxAccount') IS NULL
    ALTER TABLE dbo.Tenant ADD QuickBooksTaxAccount NVARCHAR(159) NULL;
GO
IF COL_LENGTH(N'dbo.Tenant', N'QuickBooksTaxItem') IS NULL
    ALTER TABLE dbo.Tenant ADD QuickBooksTaxItem NVARCHAR(31) NULL;
GO
IF COL_LENGTH(N'dbo.Tenant', N'QuickBooksShippingItem') IS NULL
    ALTER TABLE dbo.Tenant ADD QuickBooksShippingItem NVARCHAR(31) NULL;
GO
IF COL_LENGTH(N'dbo.Tenant', N'QuickBooksTermsJson') IS NULL
    ALTER TABLE dbo.Tenant ADD QuickBooksTermsJson NVARCHAR(2000) NULL;
GO
IF NOT EXISTS (SELECT 1 FROM dbo.Permission WHERE Code = 'sales.quickbooks.view')
    INSERT INTO dbo.Permission (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES ('sales.quickbooks.view', (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'BILLING'),
            N'{"es":"QuickBooks: ver las facturas por pasar","en":"QuickBooks: see the invoices to pass"}', 1);
GO
IF NOT EXISTS (SELECT 1 FROM dbo.Permission WHERE Code = 'sales.quickbooks.mark')
    INSERT INTO dbo.Permission (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES ('sales.quickbooks.mark', (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'BILLING'),
            N'{"es":"QuickBooks: marcar facturas como ya pasadas","en":"QuickBooks: mark invoices as passed"}', 1);
GO
IF NOT EXISTS (SELECT 1 FROM dbo.Permission WHERE Code = 'sales.quickbooks.export')
    INSERT INTO dbo.Permission (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES ('sales.quickbooks.export', (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'BILLING'),
            N'{"es":"QuickBooks: exportar el archivo y confirmar lo importado","en":"QuickBooks: export the file and confirm what was imported"}', 1);
GO
IF NOT EXISTS (SELECT 1 FROM dbo.AppliedMigration WHERE Code = 'L225_SALES_QUICKBOOKS')
BEGIN
    -- el administrador de la compañía y la «Oficina de ventas»: los tres
    INSERT INTO dbo.RolePermission (RoleId, PermissionId)
    SELECT DISTINCT r.RoleId, pm.PermissionId
    FROM dbo.Role r
    JOIN dbo.Permission pm ON pm.Code IN ('sales.quickbooks.view', 'sales.quickbooks.mark', 'sales.quickbooks.export')
    WHERE r.IsActive = 1 AND r.TenantId IS NOT NULL AND r.Name IN ('TenantAdmin', 'SalesOffice')
      AND NOT EXISTS (SELECT 1 FROM dbo.RolePermission x WHERE x.RoleId = r.RoleId AND x.PermissionId = pm.PermissionId);
    INSERT INTO dbo.AppliedMigration (Code) VALUES ('L225_SALES_QUICKBOOKS');
END
GO

/* ----------------------------------------------------------------------------
   2026-11-07 — Lote 224 (P6 del pedido de vendedores): consignación.
   - dbo.ConsignmentPayment (nueva): pago de una factura en consignación → monto, fecha del pago (día de la compañía), método (PaymentMethod), referencia, quién y cuándo;
     PaymentId = el pago de la factura que generó (NULL = la factura ya estaba pagada: solo se informa lo vendido). No se borra: se anula (VoidedAtUtc, VoidedBy, VoidReason).
   - Permiso billing.consignment.pay (BILLING) a los roles YA clonados TenantAdmin y SalesOffice («Oficina de ventas»), una sola vez (marca L224_CONSIGNMENT). La plantilla
     la pone el sembrador de permisos (PermissionCatalog). Solo AGREGA.
   - «Ventas (30 días)» y «Ventas por día» de fábrica pasan a la fuente SALES_REVENUE (lo vendido: lo consignado cuenta solo al pagarse, en la fecha del pago), solo si siguen
     exactamente como se sembraron (la fuente SALES_ORDER, su campo y su filtro de entonces).
   ---------------------------------------------------------------------------- */
IF OBJECT_ID(N'dbo.ConsignmentPayment', N'U') IS NULL CREATE TABLE dbo.ConsignmentPayment (
    ConsignmentPaymentId  INT IDENTITY(1,1) CONSTRAINT PK_ConsignmentPayment PRIMARY KEY,
    PublicId              UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_ConsignmentPayment_PublicId DEFAULT NEWID(),
    TenantId              INT NOT NULL CONSTRAINT FK_ConsignmentPayment_Tenant REFERENCES dbo.Tenant(TenantId),
    InvoiceId             INT NOT NULL CONSTRAINT FK_ConsignmentPayment_Invoice REFERENCES dbo.Invoice(InvoiceId),
    PaymentId             INT NULL CONSTRAINT FK_ConsignmentPayment_Payment REFERENCES dbo.Payment(PaymentId),
    Amount                DECIMAL(18,4) NOT NULL,
    PaidDate              DATE NOT NULL,
    PaymentMethodLookupId INT NOT NULL CONSTRAINT FK_ConsignmentPayment_Method REFERENCES dbo.LookupCode(LookupCodeId),
    Reference             NVARCHAR(80) NULL,
    RecordedBy            INT NULL,
    RecordedAtUtc         DATETIME2 NOT NULL CONSTRAINT DF_ConsignmentPayment_Recorded DEFAULT SYSUTCDATETIME(),
    VoidedAtUtc           DATETIME2 NULL,
    VoidedBy              INT NULL,
    VoidReason            NVARCHAR(250) NULL,
    CONSTRAINT CK_ConsignmentPayment_Amount CHECK (Amount > 0)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_ConsignmentPayment_PublicId' AND object_id = OBJECT_ID('dbo.ConsignmentPayment'))
    CREATE UNIQUE INDEX UX_ConsignmentPayment_PublicId ON dbo.ConsignmentPayment(PublicId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_ConsignmentPayment_Invoice' AND object_id = OBJECT_ID('dbo.ConsignmentPayment'))
    CREATE INDEX IX_ConsignmentPayment_Invoice ON dbo.ConsignmentPayment(TenantId, InvoiceId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_ConsignmentPayment_PaidDate' AND object_id = OBJECT_ID('dbo.ConsignmentPayment'))
    CREATE INDEX IX_ConsignmentPayment_PaidDate ON dbo.ConsignmentPayment(TenantId, PaidDate);
GO
IF NOT EXISTS (SELECT 1 FROM dbo.Permission WHERE Code = 'billing.consignment.pay')
    INSERT INTO dbo.Permission (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES ('billing.consignment.pay', (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'BILLING'),
            N'{"es":"Consignación: registrar pagos","en":"Consignment: record payments"}', 1);
GO
IF NOT EXISTS (SELECT 1 FROM dbo.AppliedMigration WHERE Code = 'L224_CONSIGNMENT')
BEGIN
    -- el administrador de la compañía y la «Oficina de ventas»
    INSERT INTO dbo.RolePermission (RoleId, PermissionId)
    SELECT DISTINCT r.RoleId, pm.PermissionId
    FROM dbo.Role r
    JOIN dbo.Permission pm ON pm.Code = 'billing.consignment.pay'
    WHERE r.IsActive = 1 AND r.TenantId IS NOT NULL AND r.Name IN ('TenantAdmin', 'SalesOffice')
      AND NOT EXISTS (SELECT 1 FROM dbo.RolePermission x WHERE x.RoleId = r.RoleId AND x.PermissionId = pm.PermissionId);
    INSERT INTO dbo.AppliedMigration (Code) VALUES ('L224_CONSIGNMENT');
END
GO
UPDATE dbo.IndicatorDefinition
SET DataSourceKey = N'SALES_REVENUE', FieldKey = N'Amount', FilterJson = NULL,
    DescriptionJson = N'{"es":"Lo vendido en los últimos 30 días: órdenes de venta confirmadas y pagos de consignación (lo consignado cuenta al pagarse)","en":"Sold in the last 30 days: confirmed sales orders and consignment payments (consignment counts when paid)"}'
WHERE IsSystem = 1 AND Name = N'Ventas (30 días)' AND DataSourceKey = N'SALES_ORDER' AND FieldKey = N'Total'
  AND FilterJson = N'{"and":[{"field":"StatusCode","op":"in","value":["REQUESTED","PARTIAL","SHIPPED"]}]}';
GO
UPDATE dbo.ChartDefinition
SET DataSourceKey = N'SALES_REVENUE', GroupByField = N'SoldAtUtc', FieldKey = N'Amount', FilterJson = NULL,
    DescriptionJson = N'{"es":"Tendencia diaria de lo vendido (lo consignado cuenta en la fecha de su pago)","en":"Daily trend of what was sold (consignment counts on its payment date)"}'
WHERE IsSystem = 1 AND Name = N'Ventas por día' AND DataSourceKey = N'SALES_ORDER' AND GroupByField = N'CreatedAtUtc' AND FieldKey = N'Total'
  AND FilterJson = N'{"and":[{"field":"StatusCode","op":"in","value":["REQUESTED","PARTIAL","SHIPPED"]}]}';
GO

/* ----------------------------------------------------------------------------
   2026-11-07 — Lote 227 (P7 del pedido de vendedores): compañías enlazadas (puente entre compañías, módulo INTERCOMPANY).
   - Módulo INTERCOMPANY «Compañías enlazadas» (depende de INTEGRATIONS; solo se DEFINE: no se enciende en ninguna compañía).
   - dbo.TenantLink (nueva): «la compañía cliente (ClientTenantId) es cliente de la que da el transporte (ProviderTenantId)», con el Client del proveedor que la representa
     (ProviderClientId), estado PROPOSED | ACTIVE | REJECTED | ENDED, quién y cuándo propuso, respondió y terminó. No lleva TenantId: es de las dos compañías (el servicio la
     lee siempre por la compañía del principal). A lo sumo un enlace propuesto o activo por compañía cliente; un cliente del proveedor representa a una sola compañía activa.
     Nunca se borra: se termina o se rechaza.
   - dbo.TenantLinkOrder (nueva, de la compañía cliente): despacho (PickBatch) y orden de venta de aquí ↔ orden de transporte creada en la otra compañía; única por despacho
     (idempotencia), con lo que se manda (RequestJson), el estado del envío (PENDING | CREATED | FAILED, intentos, error, reclamo) y la foto que se trae de vuelta (número,
     estatus, final, entregada a quién y cuándo).
   - EntityType TENANT_LINK (bitácora) y TENANT_LINK_ORDER (origen de la orden creada en la otra compañía).
   - Permisos intercompany.view e intercompany.manage (ADMIN) a los roles YA clonados TenantAdmin, una sola vez (marca L227_INTERCOMPANY). La plantilla la pone el
     sembrador de permisos (PermissionCatalog). Solo AGREGA.
   ---------------------------------------------------------------------------- */
MERGE dbo.ModuleDefinition AS t
USING (VALUES
 ('INTERCOMPANY', N'Compañías enlazadas', N'Linked companies', N'Una compañía despacha por otra como su cliente: la entrega crea la orden de transporte en la compañía enlazada y trae de vuelta su estatus y la prueba de entrega', N'Sistema', 'INTEGRATIONS', 135)
) AS s(ModuleKey, Name, NameEn, Description, Category, DependsOnModuleKey, SortOrder)
ON t.ModuleKey = s.ModuleKey
WHEN MATCHED THEN UPDATE SET Name = s.Name, NameEn = s.NameEn, Description = s.Description, Category = s.Category, DependsOnModuleKey = s.DependsOnModuleKey, SortOrder = s.SortOrder, IsActive = 1
WHEN NOT MATCHED THEN INSERT (ModuleKey, Name, NameEn, Description, Category, DependsOnModuleKey, SortOrder) VALUES (s.ModuleKey, s.Name, s.NameEn, s.Description, s.Category, s.DependsOnModuleKey, s.SortOrder);
GO
MERGE dbo.LookupCode AS t
USING (VALUES
    (N'TENANT_LINK', N'{"es":"Enlace entre compañías","en":"Company link"}', 186),
    (N'TENANT_LINK_ORDER', N'{"es":"Entrega por compañía enlazada","en":"Delivery by linked company"}', 187)
) AS s (Code, LabelJson, Srt)
ON t.Entity = N'EntityType' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (N'EntityType', s.Code, s.LabelJson, s.Srt, 1, 1);
GO
IF OBJECT_ID(N'dbo.TenantLink', N'U') IS NULL CREATE TABLE dbo.TenantLink (
    TenantLinkId       INT IDENTITY(1,1) CONSTRAINT PK_TenantLink PRIMARY KEY,
    PublicId           UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_TenantLink_PublicId DEFAULT NEWID(),
    ClientTenantId     INT NOT NULL CONSTRAINT FK_TenantLink_ClientTenant REFERENCES dbo.Tenant(TenantId),
    ProviderTenantId   INT NOT NULL CONSTRAINT FK_TenantLink_ProviderTenant REFERENCES dbo.Tenant(TenantId),
    ProviderClientId   INT NULL CONSTRAINT FK_TenantLink_ProviderClient REFERENCES dbo.Client(ClientId),
    Status             VARCHAR(20) NOT NULL CONSTRAINT DF_TenantLink_Status DEFAULT 'PROPOSED',
    ProposedByTenantId INT NOT NULL,
    ProposedBy         INT NULL,
    ProposedAtUtc      DATETIME2 NOT NULL CONSTRAINT DF_TenantLink_Proposed DEFAULT SYSUTCDATETIME(),
    Note               NVARCHAR(250) NULL,
    RespondedBy        INT NULL,
    RespondedAtUtc     DATETIME2 NULL,
    ResponseNote       NVARCHAR(250) NULL,
    EndedByTenantId    INT NULL,
    EndedBy            INT NULL,
    EndedAtUtc         DATETIME2 NULL,
    EndReason          NVARCHAR(250) NULL,
    RowVersion         ROWVERSION,
    CONSTRAINT CK_TenantLink_Status CHECK (Status IN ('PROPOSED','ACTIVE','REJECTED','ENDED')),
    CONSTRAINT CK_TenantLink_TwoCompanies CHECK (ClientTenantId <> ProviderTenantId),
    CONSTRAINT CK_TenantLink_Proposer CHECK (ProposedByTenantId IN (ClientTenantId, ProviderTenantId)),
    CONSTRAINT CK_TenantLink_ActiveClient CHECK (Status <> 'ACTIVE' OR ProviderClientId IS NOT NULL)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_TenantLink_PublicId' AND object_id = OBJECT_ID('dbo.TenantLink'))
    CREATE UNIQUE INDEX UX_TenantLink_PublicId ON dbo.TenantLink(PublicId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_TenantLink_ClientOpen' AND object_id = OBJECT_ID('dbo.TenantLink'))
    CREATE UNIQUE INDEX UX_TenantLink_ClientOpen ON dbo.TenantLink(ClientTenantId) WHERE Status IN ('PROPOSED','ACTIVE');
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_TenantLink_ProviderClient' AND object_id = OBJECT_ID('dbo.TenantLink'))
    CREATE UNIQUE INDEX UX_TenantLink_ProviderClient ON dbo.TenantLink(ProviderTenantId, ProviderClientId) WHERE Status = 'ACTIVE' AND ProviderClientId IS NOT NULL;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_TenantLink_Provider' AND object_id = OBJECT_ID('dbo.TenantLink'))
    CREATE INDEX IX_TenantLink_Provider ON dbo.TenantLink(ProviderTenantId, Status);
GO
IF OBJECT_ID(N'dbo.TenantLinkOrder', N'U') IS NULL CREATE TABLE dbo.TenantLinkOrder (
    TenantLinkOrderId       INT IDENTITY(1,1) CONSTRAINT PK_TenantLinkOrder PRIMARY KEY,
    PublicId                UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_TenantLinkOrder_PublicId DEFAULT NEWID(),
    TenantId                INT NOT NULL CONSTRAINT FK_TenantLinkOrder_Tenant REFERENCES dbo.Tenant(TenantId),
    TenantLinkId            INT NOT NULL CONSTRAINT FK_TenantLinkOrder_Link REFERENCES dbo.TenantLink(TenantLinkId),
    SalesOrderId            INT NOT NULL CONSTRAINT FK_TenantLinkOrder_SalesOrder REFERENCES dbo.SalesOrder(SalesOrderId),
    PickBatchId             INT NOT NULL CONSTRAINT FK_TenantLinkOrder_PickBatch REFERENCES dbo.PickBatch(PickBatchId),
    ProviderTenantId        INT NOT NULL CONSTRAINT FK_TenantLinkOrder_ProviderTenant REFERENCES dbo.Tenant(TenantId),
    RequestJson             NVARCHAR(MAX) NOT NULL,
    State                   VARCHAR(20) NOT NULL CONSTRAINT DF_TenantLinkOrder_State DEFAULT 'PENDING',
    Attempts                INT NOT NULL CONSTRAINT DF_TenantLinkOrder_Attempts DEFAULT 0,
    LastError               NVARCHAR(1000) NULL,
    NextAttemptUtc          DATETIME2 NULL,
    ClaimToken              UNIQUEIDENTIFIER NULL,
    ClaimedUntilUtc         DATETIME2 NULL,
    ProviderOrderId         INT NULL CONSTRAINT FK_TenantLinkOrder_ProviderOrder REFERENCES dbo.TransportOrder(TransportOrderId),
    ProviderOrderPublicId   UNIQUEIDENTIFIER NULL,
    ProviderOrderNumber     NVARCHAR(40) NULL,
    ProviderStatusCode      VARCHAR(40) NULL,
    ProviderStatusLabelJson NVARCHAR(400) NULL,
    IsFinal                 BIT NOT NULL CONSTRAINT DF_TenantLinkOrder_IsFinal DEFAULT 0,
    DeliveredAtUtc          DATETIME2 NULL,
    DeliveredTo             NVARCHAR(150) NULL,
    LastSyncedAtUtc         DATETIME2 NULL,
    CreatedAtUtc            DATETIME2 NOT NULL CONSTRAINT DF_TenantLinkOrder_Created DEFAULT SYSUTCDATETIME(),
    CreatedBy               INT NULL,
    CONSTRAINT CK_TenantLinkOrder_State CHECK (State IN ('PENDING','CREATED','FAILED')),
    CONSTRAINT CK_TenantLinkOrder_Created CHECK (State <> 'CREATED' OR ProviderOrderId IS NOT NULL)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_TenantLinkOrder_PublicId' AND object_id = OBJECT_ID('dbo.TenantLinkOrder'))
    CREATE UNIQUE INDEX UX_TenantLinkOrder_PublicId ON dbo.TenantLinkOrder(PublicId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_TenantLinkOrder_PickBatch' AND object_id = OBJECT_ID('dbo.TenantLinkOrder'))
    CREATE UNIQUE INDEX UX_TenantLinkOrder_PickBatch ON dbo.TenantLinkOrder(PickBatchId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_TenantLinkOrder_SalesOrder' AND object_id = OBJECT_ID('dbo.TenantLinkOrder'))
    CREATE INDEX IX_TenantLinkOrder_SalesOrder ON dbo.TenantLinkOrder(TenantId, SalesOrderId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_TenantLinkOrder_Sync' AND object_id = OBJECT_ID('dbo.TenantLinkOrder'))
    CREATE INDEX IX_TenantLinkOrder_Sync ON dbo.TenantLinkOrder(TenantId, State, IsFinal);
GO
IF NOT EXISTS (SELECT 1 FROM dbo.Permission WHERE Code = 'intercompany.view')
    INSERT INTO dbo.Permission (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES ('intercompany.view', (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'ADMIN'),
            N'{"es":"Compañías enlazadas: ver los enlaces y sus entregas","en":"Linked companies: see the links and their deliveries"}', 1);
GO
IF NOT EXISTS (SELECT 1 FROM dbo.Permission WHERE Code = 'intercompany.manage')
    INSERT INTO dbo.Permission (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES ('intercompany.manage', (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'ADMIN'),
            N'{"es":"Compañías enlazadas: proponer, aceptar, rechazar y terminar enlaces","en":"Linked companies: propose, accept, reject and end links"}', 1);
GO
IF NOT EXISTS (SELECT 1 FROM dbo.AppliedMigration WHERE Code = 'L227_INTERCOMPANY')
BEGIN
    -- el administrador de la compañía: los dos
    INSERT INTO dbo.RolePermission (RoleId, PermissionId)
    SELECT DISTINCT r.RoleId, pm.PermissionId
    FROM dbo.Role r
    JOIN dbo.Permission pm ON pm.Code IN ('intercompany.view', 'intercompany.manage')
    WHERE r.IsActive = 1 AND r.TenantId IS NOT NULL AND r.Name = 'TenantAdmin'
      AND NOT EXISTS (SELECT 1 FROM dbo.RolePermission x WHERE x.RoleId = r.RoleId AND x.PermissionId = pm.PermissionId);
    INSERT INTO dbo.AppliedMigration (Code) VALUES ('L227_INTERCOMPANY');
END
GO

/* ----------------------------------------------------------------------------
   2026-11-09 — Lote 230: dimensiones y peso del producto con su unidad, y sustitución de piezas de un kit (docs/ofertas-kits-fotos-diseno.md §6, §6b, §8, §9).
   - dbo.Product: Length, Width, Height (DECIMAL(12,4), >= 0, NULL) de la unidad base, tal como se escribieron, en DimensionUnit ('IN','CM','FT','M');
     WeightUnit ('LB','KG') = la unidad en que se escribió el peso. WeightKg y VolumeM3 NO cambian: siguen siendo la verdad interna en kg y m³ (con las tres
     medidas el servicio calcula VolumeM3).
   - dbo.ProductKitComponent.NotSubstitutable (BIT, 0 = sustituible): la pieza no se puede cambiar en una orden de venta.
   - dbo.SalesOrderLineComponent.SubstitutedProductId (NULL): la pieza original del kit que sustituye la pieza real (ComponentProductId) de la línea.
   Solo agrega columnas y restricciones; no toca datos.
   ---------------------------------------------------------------------------- */
IF COL_LENGTH('dbo.Product', 'Length') IS NULL ALTER TABLE dbo.Product ADD Length DECIMAL(12,4) NULL;
GO
IF COL_LENGTH('dbo.Product', 'Width') IS NULL ALTER TABLE dbo.Product ADD Width DECIMAL(12,4) NULL;
GO
IF COL_LENGTH('dbo.Product', 'Height') IS NULL ALTER TABLE dbo.Product ADD Height DECIMAL(12,4) NULL;
GO
IF COL_LENGTH('dbo.Product', 'DimensionUnit') IS NULL ALTER TABLE dbo.Product ADD DimensionUnit VARCHAR(2) NULL;
GO
IF COL_LENGTH('dbo.Product', 'WeightUnit') IS NULL ALTER TABLE dbo.Product ADD WeightUnit VARCHAR(2) NULL;
GO
IF OBJECT_ID('dbo.CK_Product_Dimensions', 'C') IS NULL
    ALTER TABLE dbo.Product ADD CONSTRAINT CK_Product_Dimensions CHECK ((Length IS NULL OR Length >= 0) AND (Width IS NULL OR Width >= 0) AND (Height IS NULL OR Height >= 0));
GO
IF OBJECT_ID('dbo.CK_Product_DimensionUnit', 'C') IS NULL
    ALTER TABLE dbo.Product ADD CONSTRAINT CK_Product_DimensionUnit CHECK (DimensionUnit IS NULL OR DimensionUnit IN ('IN', 'CM', 'FT', 'M'));
GO
IF OBJECT_ID('dbo.CK_Product_WeightUnit', 'C') IS NULL
    ALTER TABLE dbo.Product ADD CONSTRAINT CK_Product_WeightUnit CHECK (WeightUnit IS NULL OR WeightUnit IN ('LB', 'KG'));
GO
IF COL_LENGTH('dbo.ProductKitComponent', 'NotSubstitutable') IS NULL
    ALTER TABLE dbo.ProductKitComponent ADD NotSubstitutable BIT NOT NULL CONSTRAINT DF_ProductKitComponent_NotSubstitutable DEFAULT 0;
GO
IF COL_LENGTH('dbo.SalesOrderLineComponent', 'SubstitutedProductId') IS NULL
    ALTER TABLE dbo.SalesOrderLineComponent ADD SubstitutedProductId INT NULL CONSTRAINT FK_SalesOrderLineComponent_Substituted REFERENCES dbo.Product(ProductId);
GO

/* ----------------------------------------------------------------------------
   2026-11-09 — Lote 229: ofertas como entidad aparte, kits de oferta y foto del producto (docs/ofertas-kits-fotos-diseno.md §1–§4, §7, §8).
   - dbo.Offer (nueva): oferta (nombre, foto ImageFileId, vigencia desde/hasta —hasta NULL = no vence—, publicada o borrador, aplica a todos o a clientes escogidos,
     notas). Nunca se borra: IsActive = 0.
   - dbo.OfferItem (nueva): renglón (producto o kit → precio de oferta, foto opcional). Quitar = IsActive = 0 (único por oferta y producto entre los activos).
   - dbo.OfferClient (nueva): clientes de una oferta que no es para todos. Quitar = IsActive = 0.
   - dbo.Product: ImageFileId (la foto del producto, StoredFile) y OfferId (el kit fue creado para esa oferta: solo se vende mientras ella esté publicada y vigente).
   - Datos: la foto de promoción del lote 221 (PromoImageFileId) se copia a la foto del producto donde ésta falte. Las columnas IsPromotion/PromoFrom/PromoTo/
     PromoImageFileId se quedan (ya no se leen en ventas).
   - EntityType OFFER (bitácora y dueño de las fotos de la oferta). Sin permisos nuevos: ver = sales.view, cambiar = sales.pricelist. Solo AGREGA.
   ---------------------------------------------------------------------------- */
IF OBJECT_ID(N'dbo.Offer', N'U') IS NULL CREATE TABLE dbo.Offer (
    OfferId       INT IDENTITY(1,1) CONSTRAINT PK_Offer PRIMARY KEY,
    PublicId      UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_Offer_PublicId DEFAULT NEWID(),
    TenantId      INT NOT NULL CONSTRAINT FK_Offer_Tenant REFERENCES dbo.Tenant(TenantId),
    Name          NVARCHAR(120) NOT NULL,
    ValidFrom     DATE NOT NULL,
    ValidTo       DATE NULL,
    IsPublished   BIT NOT NULL CONSTRAINT DF_Offer_IsPublished DEFAULT 0,
    AppliesToAll  BIT NOT NULL CONSTRAINT DF_Offer_AppliesToAll DEFAULT 1,
    ImageFileId   INT NULL CONSTRAINT FK_Offer_Image REFERENCES dbo.StoredFile(StoredFileId),
    Notes         NVARCHAR(500) NULL,
    IsActive      BIT NOT NULL CONSTRAINT DF_Offer_IsActive DEFAULT 1,
    CreatedAtUtc  DATETIME2 NOT NULL CONSTRAINT DF_Offer_Created DEFAULT SYSUTCDATETIME(),
    CreatedBy     INT NULL,
    UpdatedAtUtc  DATETIME2 NULL,
    UpdatedBy     INT NULL,
    RowVersion    ROWVERSION,
    CONSTRAINT CK_Offer_Dates CHECK (ValidTo IS NULL OR ValidTo >= ValidFrom)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UQ_Offer_PublicId' AND object_id = OBJECT_ID('dbo.Offer'))
    CREATE UNIQUE INDEX UQ_Offer_PublicId ON dbo.Offer(PublicId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Offer_Tenant' AND object_id = OBJECT_ID('dbo.Offer'))
    CREATE INDEX IX_Offer_Tenant ON dbo.Offer(TenantId, IsActive, IsPublished);
GO
IF OBJECT_ID(N'dbo.OfferItem', N'U') IS NULL CREATE TABLE dbo.OfferItem (
    OfferItemId   INT IDENTITY(1,1) CONSTRAINT PK_OfferItem PRIMARY KEY,
    TenantId      INT NOT NULL CONSTRAINT FK_OfferItem_Tenant REFERENCES dbo.Tenant(TenantId),
    OfferId       INT NOT NULL CONSTRAINT FK_OfferItem_Offer REFERENCES dbo.Offer(OfferId),
    ProductId     INT NOT NULL CONSTRAINT FK_OfferItem_Product REFERENCES dbo.Product(ProductId),
    Price         DECIMAL(18,4) NOT NULL,
    ImageFileId   INT NULL CONSTRAINT FK_OfferItem_Image REFERENCES dbo.StoredFile(StoredFileId),
    IsActive      BIT NOT NULL CONSTRAINT DF_OfferItem_IsActive DEFAULT 1,
    CreatedAtUtc  DATETIME2 NOT NULL CONSTRAINT DF_OfferItem_Created DEFAULT SYSUTCDATETIME(),
    CONSTRAINT CK_OfferItem_Price CHECK (Price >= 0)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_OfferItem_Product' AND object_id = OBJECT_ID('dbo.OfferItem'))
    CREATE UNIQUE INDEX UX_OfferItem_Product ON dbo.OfferItem(OfferId, ProductId) WHERE IsActive = 1;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_OfferItem_Product' AND object_id = OBJECT_ID('dbo.OfferItem'))
    CREATE INDEX IX_OfferItem_Product ON dbo.OfferItem(TenantId, ProductId);
GO
IF OBJECT_ID(N'dbo.OfferClient', N'U') IS NULL CREATE TABLE dbo.OfferClient (
    OfferClientId INT IDENTITY(1,1) CONSTRAINT PK_OfferClient PRIMARY KEY,
    TenantId      INT NOT NULL CONSTRAINT FK_OfferClient_Tenant REFERENCES dbo.Tenant(TenantId),
    OfferId       INT NOT NULL CONSTRAINT FK_OfferClient_Offer REFERENCES dbo.Offer(OfferId),
    ClientId      INT NOT NULL CONSTRAINT FK_OfferClient_Client REFERENCES dbo.Client(ClientId),
    IsActive      BIT NOT NULL CONSTRAINT DF_OfferClient_IsActive DEFAULT 1,
    CreatedAtUtc  DATETIME2 NOT NULL CONSTRAINT DF_OfferClient_Created DEFAULT SYSUTCDATETIME()
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_OfferClient_Client' AND object_id = OBJECT_ID('dbo.OfferClient'))
    CREATE UNIQUE INDEX UX_OfferClient_Client ON dbo.OfferClient(OfferId, ClientId) WHERE IsActive = 1;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_OfferClient_Client' AND object_id = OBJECT_ID('dbo.OfferClient'))
    CREATE INDEX IX_OfferClient_Client ON dbo.OfferClient(TenantId, ClientId);
GO
IF COL_LENGTH(N'dbo.Product', N'ImageFileId') IS NULL
    ALTER TABLE dbo.Product ADD ImageFileId INT NULL CONSTRAINT FK_Product_Image REFERENCES dbo.StoredFile(StoredFileId);
GO
IF COL_LENGTH(N'dbo.Product', N'OfferId') IS NULL
    ALTER TABLE dbo.Product ADD OfferId INT NULL CONSTRAINT FK_Product_Offer REFERENCES dbo.Offer(OfferId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Product_Offer' AND object_id = OBJECT_ID('dbo.Product'))
    CREATE INDEX IX_Product_Offer ON dbo.Product(OfferId) WHERE OfferId IS NOT NULL;
GO
-- la foto de promoción (lote 221) pasa a ser la foto del producto donde éste no tenga una (idempotente: solo llena las vacías)
UPDATE dbo.Product SET ImageFileId = PromoImageFileId WHERE ImageFileId IS NULL AND PromoImageFileId IS NOT NULL;
GO
MERGE dbo.LookupCode AS t
USING (VALUES
    (N'OFFER', N'{"es":"Oferta","en":"Offer"}', 188)
) AS s (Code, LabelJson, Srt)
ON t.Entity = N'EntityType' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (N'EntityType', s.Code, s.LabelJson, s.Srt, 1, 1);
GO

/* ----------------------------------------------------------------------------
   2026-11-10 — Lote 231: kit de oferta con biblioteca (docs/ofertas-kits-fotos-diseno.md §10–§12).
   - dbo.Product.IsOfferKit (BIT, 0 por omisión): el producto es un kit de OFERTA de la biblioteca de kits de oferta (tipo KIT sin existencia que se arma al pedir).
     No aparece en Productos e inventario; una oferta lo usa con un renglón (OfferItem) y solo se vende mientras esté en alguna oferta publicada y vigente.
   - dbo.Product.OfferId (lote 229) deja de usarse: la columna se queda. Datos: un kit que tenía OfferId pasa a ser kit de oferta (solo marca los que faltan).
   - Índice filtrado para leer la biblioteca. Sin permisos nuevos (ver = sales.view, cambiar = sales.pricelist). Solo AGREGA.
   ---------------------------------------------------------------------------- */
IF COL_LENGTH(N'dbo.Product', N'IsOfferKit') IS NULL
    ALTER TABLE dbo.Product ADD IsOfferKit BIT NOT NULL CONSTRAINT DF_Product_IsOfferKit DEFAULT 0;
GO
UPDATE dbo.Product SET IsOfferKit = 1 WHERE OfferId IS NOT NULL AND IsOfferKit = 0;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Product_OfferKit' AND object_id = OBJECT_ID('dbo.Product'))
    CREATE INDEX IX_Product_OfferKit ON dbo.Product(TenantId, Sku) WHERE IsOfferKit = 1;
GO

/* ----------------------------------------------------------------------------
   2026-11-10 — Lote 232: KIT ARMADO, producto con inventario propio; armar y desarmar (docs/ofertas-kits-fotos-diseno.md §10–§12; docs/lote232-decisiones.md).
   - Catálogo ProductType: ASSEMBLED_KIT («Kit armado»). Su composición vive en dbo.ProductKitComponent (la misma tabla del kit de oferta).
   - Motivos de ajuste de SISTEMA: KIT_ASSEMBLY («Armado de kit») y KIT_DISASSEMBLY («Desarmado de kit»): un armado es movimiento real (salen las piezas, entran
     los kits), sin tipo de movimiento nuevo (Ajuste) ni nada «reservado».
   - EntityType KIT_ASSEMBLY y KIT_DISASSEMBLY (auditoría y origen de los movimientos).
   - Contadores por compañía KITASSEMBLY (ARM-#####, también el número del lote del kit) y KITDISASSEMBLY (DES-#####): se amplía CK_NumberSequence_Kind.
   - dbo.KitAssembly (+ dbo.KitAssemblyLine: de qué posición y lote salió cuánto de cada pieza, a qué costo y lo que ya volvió) y dbo.KitDisassembly
     (+ dbo.KitDisassemblyLine: lo que volvió de cada pieza, a qué lote, posición y costo).
   - Sin permisos nuevos: armar y desarmar piden inventory.adjust; la composición, inventory.manage. Solo AGREGA. Idempotente.
   ---------------------------------------------------------------------------- */
MERGE dbo.LookupCode AS t
USING (VALUES (N'ASSEMBLED_KIT', N'{"es":"Kit armado","en":"Assembled kit"}', 3)) AS s (Code, LabelJson, Srt)
ON t.Entity = N'ProductType' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (N'ProductType', s.Code, s.LabelJson, s.Srt, 1, 1);
GO
MERGE dbo.LookupCode AS t
USING (VALUES
    (N'KIT_ASSEMBLY',    N'{"es":"Armado de kit","en":"Kit assembly"}',       13),
    (N'KIT_DISASSEMBLY', N'{"es":"Desarmado de kit","en":"Kit disassembly"}', 14)
) AS s (Code, LabelJson, Srt)
ON t.Entity = N'AdjustmentReason' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (N'AdjustmentReason', s.Code, s.LabelJson, s.Srt, 1, 1);
GO
MERGE dbo.LookupCode AS t
USING (VALUES
    (N'KIT_ASSEMBLY',    N'{"es":"Armado de kit","en":"Kit assembly"}',       189),
    (N'KIT_DISASSEMBLY', N'{"es":"Desarmado de kit","en":"Kit disassembly"}', 190)
) AS s (Code, LabelJson, Srt)
ON t.Entity = N'EntityType' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (N'EntityType', s.Code, s.LabelJson, s.Srt, 1, 1);
GO
IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_NumberSequence_Kind' AND parent_object_id = OBJECT_ID('dbo.NumberSequence')
           AND definition NOT LIKE '%''KITDISASSEMBLY''%')
BEGIN
    ALTER TABLE dbo.NumberSequence DROP CONSTRAINT CK_NumberSequence_Kind;
    ALTER TABLE dbo.NumberSequence ADD CONSTRAINT CK_NumberSequence_Kind CHECK (Kind IN ('ORDER','INVOICE','PACKAGE','PACKBATCH','WORKORDER','TRIP','RECEIPT','CYCLECOUNT','CROSSDOCK','PURCHASE','RENTAL','RENTALRETURN','MANUALISSUE','MULTIADJUST','SALESORDER','BILLINVOICE','CREDITNOTE','SALESRETURN','CODREMIT','DRIVERSETTLE','WAYBILL','EXITNOTICE','ASN','ACCTPURCH','ACCTDISP','RECEIPTGROUP','KITASSEMBLY','KITDISASSEMBLY'));
END
GO
IF OBJECT_ID(N'dbo.KitAssembly', N'U') IS NULL CREATE TABLE dbo.KitAssembly (
    KitAssemblyId   INT IDENTITY(1,1) CONSTRAINT PK_KitAssembly PRIMARY KEY,
    PublicId        UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_KitAssembly_PublicId DEFAULT NEWID(),
    TenantId        INT NOT NULL CONSTRAINT FK_KitAssembly_Tenant REFERENCES dbo.Tenant(TenantId),
    Number          NVARCHAR(40) NOT NULL,
    KitProductId    INT NOT NULL CONSTRAINT FK_KitAssembly_Kit REFERENCES dbo.Product(ProductId),
    WarehouseId     INT NOT NULL CONSTRAINT FK_KitAssembly_Warehouse REFERENCES dbo.Warehouse(WarehouseId),
    ToBinId         INT NOT NULL CONSTRAINT FK_KitAssembly_Bin REFERENCES dbo.WarehouseBin(WarehouseBinId),
    KitLotId        INT NULL CONSTRAINT FK_KitAssembly_Lot REFERENCES dbo.InventoryLot(LotId),
    Quantity        DECIMAL(16,3) NOT NULL,
    DisassembledQty DECIMAL(16,3) NOT NULL CONSTRAINT DF_KitAssembly_Disassembled DEFAULT 0,
    UnitCost        DECIMAL(18,4) NULL,
    TotalCost       DECIMAL(18,4) NULL,
    Notes           NVARCHAR(300) NULL,
    CreatedAtUtc    DATETIME2 NOT NULL CONSTRAINT DF_KitAssembly_CreatedAtUtc DEFAULT SYSUTCDATETIME(),
    CreatedBy       INT NULL,
    CONSTRAINT CK_KitAssembly_Qty CHECK (Quantity > 0),
    CONSTRAINT CK_KitAssembly_Disassembled CHECK (DisassembledQty >= 0 AND DisassembledQty <= Quantity)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_KitAssembly_PublicId' AND object_id = OBJECT_ID('dbo.KitAssembly'))
    CREATE UNIQUE INDEX UX_KitAssembly_PublicId ON dbo.KitAssembly(PublicId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UQ_KitAssembly_Number' AND object_id = OBJECT_ID('dbo.KitAssembly'))
    CREATE UNIQUE INDEX UQ_KitAssembly_Number ON dbo.KitAssembly(TenantId, Number);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_KitAssembly_Kit' AND object_id = OBJECT_ID('dbo.KitAssembly'))
    CREATE INDEX IX_KitAssembly_Kit ON dbo.KitAssembly(TenantId, KitProductId, CreatedAtUtc);
GO
IF OBJECT_ID(N'dbo.KitAssemblyLine', N'U') IS NULL CREATE TABLE dbo.KitAssemblyLine (
    KitAssemblyLineId      INT IDENTITY(1,1) CONSTRAINT PK_KitAssemblyLine PRIMARY KEY,
    TenantId               INT NOT NULL CONSTRAINT FK_KitAssemblyLine_Tenant REFERENCES dbo.Tenant(TenantId),
    KitAssemblyId          INT NOT NULL CONSTRAINT FK_KitAssemblyLine_Doc REFERENCES dbo.KitAssembly(KitAssemblyId),
    ComponentProductId     INT NOT NULL CONSTRAINT FK_KitAssemblyLine_Product REFERENCES dbo.Product(ProductId),
    LotId                  INT NULL CONSTRAINT FK_KitAssemblyLine_Lot REFERENCES dbo.InventoryLot(LotId),
    FromBinId              INT NOT NULL CONSTRAINT FK_KitAssemblyLine_Bin REFERENCES dbo.WarehouseBin(WarehouseBinId),
    QtyPerKit              DECIMAL(16,3) NOT NULL,
    Quantity               DECIMAL(16,3) NOT NULL,
    ReturnedQty            DECIMAL(16,3) NOT NULL CONSTRAINT DF_KitAssemblyLine_Returned DEFAULT 0,
    UnitCost               DECIMAL(18,4) NULL,
    InventoryTransactionId BIGINT NULL,
    CONSTRAINT CK_KitAssemblyLine_Qty CHECK (Quantity > 0 AND QtyPerKit > 0),
    CONSTRAINT CK_KitAssemblyLine_Returned CHECK (ReturnedQty >= 0 AND ReturnedQty <= Quantity)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_KitAssemblyLine_Doc' AND object_id = OBJECT_ID('dbo.KitAssemblyLine'))
    CREATE INDEX IX_KitAssemblyLine_Doc ON dbo.KitAssemblyLine(KitAssemblyId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_KitAssemblyLine_Component' AND object_id = OBJECT_ID('dbo.KitAssemblyLine'))
    CREATE INDEX IX_KitAssemblyLine_Component ON dbo.KitAssemblyLine(TenantId, ComponentProductId);
GO
IF OBJECT_ID(N'dbo.KitDisassembly', N'U') IS NULL CREATE TABLE dbo.KitDisassembly (
    KitDisassemblyId INT IDENTITY(1,1) CONSTRAINT PK_KitDisassembly PRIMARY KEY,
    PublicId         UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_KitDisassembly_PublicId DEFAULT NEWID(),
    TenantId         INT NOT NULL CONSTRAINT FK_KitDisassembly_Tenant REFERENCES dbo.Tenant(TenantId),
    Number           NVARCHAR(40) NOT NULL,
    KitAssemblyId    INT NOT NULL CONSTRAINT FK_KitDisassembly_Assembly REFERENCES dbo.KitAssembly(KitAssemblyId),
    KitProductId     INT NOT NULL CONSTRAINT FK_KitDisassembly_Kit REFERENCES dbo.Product(ProductId),
    WarehouseId      INT NOT NULL CONSTRAINT FK_KitDisassembly_Warehouse REFERENCES dbo.Warehouse(WarehouseId),
    KitLotId         INT NULL CONSTRAINT FK_KitDisassembly_Lot REFERENCES dbo.InventoryLot(LotId),
    Quantity         DECIMAL(16,3) NOT NULL,
    Notes            NVARCHAR(300) NULL,
    CreatedAtUtc     DATETIME2 NOT NULL CONSTRAINT DF_KitDisassembly_CreatedAtUtc DEFAULT SYSUTCDATETIME(),
    CreatedBy        INT NULL,
    CONSTRAINT CK_KitDisassembly_Qty CHECK (Quantity > 0)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_KitDisassembly_PublicId' AND object_id = OBJECT_ID('dbo.KitDisassembly'))
    CREATE UNIQUE INDEX UX_KitDisassembly_PublicId ON dbo.KitDisassembly(PublicId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UQ_KitDisassembly_Number' AND object_id = OBJECT_ID('dbo.KitDisassembly'))
    CREATE UNIQUE INDEX UQ_KitDisassembly_Number ON dbo.KitDisassembly(TenantId, Number);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_KitDisassembly_Assembly' AND object_id = OBJECT_ID('dbo.KitDisassembly'))
    CREATE INDEX IX_KitDisassembly_Assembly ON dbo.KitDisassembly(KitAssemblyId);
GO
IF OBJECT_ID(N'dbo.KitDisassemblyLine', N'U') IS NULL CREATE TABLE dbo.KitDisassemblyLine (
    KitDisassemblyLineId   INT IDENTITY(1,1) CONSTRAINT PK_KitDisassemblyLine PRIMARY KEY,
    TenantId               INT NOT NULL CONSTRAINT FK_KitDisassemblyLine_Tenant REFERENCES dbo.Tenant(TenantId),
    KitDisassemblyId       INT NOT NULL CONSTRAINT FK_KitDisassemblyLine_Doc REFERENCES dbo.KitDisassembly(KitDisassemblyId),
    KitAssemblyLineId      INT NOT NULL CONSTRAINT FK_KitDisassemblyLine_AssemblyLine REFERENCES dbo.KitAssemblyLine(KitAssemblyLineId),
    ComponentProductId     INT NOT NULL CONSTRAINT FK_KitDisassemblyLine_Product REFERENCES dbo.Product(ProductId),
    LotId                  INT NULL CONSTRAINT FK_KitDisassemblyLine_Lot REFERENCES dbo.InventoryLot(LotId),
    ToBinId                INT NOT NULL CONSTRAINT FK_KitDisassemblyLine_Bin REFERENCES dbo.WarehouseBin(WarehouseBinId),
    Quantity               DECIMAL(16,3) NOT NULL,
    UnitCost               DECIMAL(18,4) NULL,
    InventoryTransactionId BIGINT NULL,
    CONSTRAINT CK_KitDisassemblyLine_Qty CHECK (Quantity > 0)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_KitDisassemblyLine_Doc' AND object_id = OBJECT_ID('dbo.KitDisassemblyLine'))
    CREATE INDEX IX_KitDisassemblyLine_Doc ON dbo.KitDisassemblyLine(KitDisassemblyId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_KitDisassemblyLine_Component' AND object_id = OBJECT_ID('dbo.KitDisassemblyLine'))
    CREATE INDEX IX_KitDisassemblyLine_Component ON dbo.KitDisassemblyLine(TenantId, ComponentProductId);
GO

/* ----------------------------------------------------------------------------
   2026-11-10 — Lote 233: parámetro de la compañía «La compañía trabaja con kits armados» (docs/lote233-decisiones.md).
   - dbo.Tenant.UsesAssembledKits (BIT, 0 por omisión): con 0, «Nuevo producto» no pregunta «¿Lo que va a crear es un kit?» y el alta de un kit armado se rechaza (422).
     Se cambia en Sistema → Ajustes → Operación → Kits (admin.tenant). Los kits armados que ya existan siguen funcionando; no toca los kits de oferta.
   - Las compañías que YA tienen algún kit armado (producto de tipo ASSEMBLED_KIT) quedan en 1 al crear la columna, para no quitarles lo que ya usan
     (solo en la corrida que crea la columna: después manda lo que la compañía ponga en Ajustes).
   - Solo AGREGA. Idempotente.
   ---------------------------------------------------------------------------- */
IF COL_LENGTH(N'dbo.Tenant', N'UsesAssembledKits') IS NULL
BEGIN
    ALTER TABLE dbo.Tenant ADD UsesAssembledKits BIT NOT NULL CONSTRAINT DF_Tenant_UsesAssembledKits DEFAULT 0;
    EXEC(N'UPDATE t SET t.UsesAssembledKits = 1
           FROM dbo.Tenant t
           WHERE EXISTS (SELECT 1 FROM dbo.Product p
                         JOIN dbo.LookupCode lc ON lc.LookupCodeId = p.ProductTypeLookupId
                         WHERE p.TenantId = t.TenantId AND lc.Entity = N''ProductType'' AND lc.InternalCode = N''ASSEMBLED_KIT'');');
END
GO

/* ----------------------------------------------------------------------------
   2026-11-10 — Lote 234: las ofertas ya no tienen «borrador» (docs/lote234-decisiones.md).
   - Una oferta nueva nace publicada (lo hace el API). Aquí se publican, UNA sola vez (marca L234_OFFER_NO_DRAFT), las ofertas ACTIVAS que estaban en borrador:
     desde ahora valen según sus fechas (las desactivadas no se tocan). Las listas de precios no cambian (siguen con borrador y publicar).
   - Solo cambia datos (dbo.Offer.IsPublished). Idempotente.
   ---------------------------------------------------------------------------- */
IF NOT EXISTS (SELECT 1 FROM dbo.AppliedMigration WHERE Code = 'L234_OFFER_NO_DRAFT')
BEGIN
    UPDATE dbo.Offer SET IsPublished = 1, UpdatedAtUtc = SYSUTCDATETIME() WHERE IsActive = 1 AND IsPublished = 0;
    INSERT INTO dbo.AppliedMigration (Code) VALUES ('L234_OFFER_NO_DRAFT');
END
GO

/* ----------------------------------------------------------------------------
   2026-11-10 — Lote 235: «Almacén principal» (docs/lote235-decisiones.md).
   - dbo.Warehouse.IsMain (BIT, 0 por omisión): el almacén que la venta escoge por omisión cuando la compañía tiene varios (pedido guiado, «Nueva orden», app de
     vendedores y el API cuando no se manda almacén). Se marca en Almacén → Almacenes («Hacer principal»): marcar uno desmarca el otro.
   - Uno solo por compañía (índice único filtrado UX_Warehouse_Main). Si ninguno está marcado, el principal es el almacén activo más antiguo (lo decide el API);
     por eso aquí NO se marca ninguno: lo que hoy pasa (se toma el más antiguo) sigue igual hasta que la compañía escoja otro.
   - Solo AGREGA. Idempotente.
   ---------------------------------------------------------------------------- */
IF COL_LENGTH(N'dbo.Warehouse', N'IsMain') IS NULL
    ALTER TABLE dbo.Warehouse ADD IsMain BIT NOT NULL CONSTRAINT DF_Warehouse_IsMain DEFAULT 0;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_Warehouse_Main' AND object_id = OBJECT_ID('dbo.Warehouse'))
    EXEC(N'CREATE UNIQUE INDEX UX_Warehouse_Main ON dbo.Warehouse(TenantId) WHERE IsMain = 1;');
GO

/* ----------------------------------------------------------------------------
   2026-11-10 — Lote 237: exención del cliente POR COMPONENTES (docs/lote237-decisiones.md).
   - dbo.ClientTaxExemption.Scope (NVARCHAR(20), 'ALL' por omisión): 'ALL' = la exención quita TODO el impuesto (como siempre; así quedan las que ya existen);
     'COMPONENTS' = quita solo los componentes de la tasa que nombra ComponentCodes (p. ej. el municipal del IVU) y el resto se cobra.
   - dbo.ClientTaxExemption.ComponentCodes (NVARCHAR(310), NULL): códigos de componente (TaxRateComponent.Code) en mayúsculas, ordenados y separados por coma
     («CITY» o «CITY,STATE»; hasta 10). NULL cuando Scope = 'ALL'. Lo normaliza el API.
   - CK_ClientTaxExemption_Scope: el alcance es uno de los dos y los componentes van solo con 'COMPONENTS'.
   - Solo AGREGA. Idempotente. No toca permisos (sigue siendo tax.manage) ni datos existentes.
   ---------------------------------------------------------------------------- */
IF COL_LENGTH(N'dbo.ClientTaxExemption', N'Scope') IS NULL
    ALTER TABLE dbo.ClientTaxExemption ADD Scope NVARCHAR(20) NOT NULL CONSTRAINT DF_ClientTaxExemption_Scope DEFAULT N'ALL';
GO
IF COL_LENGTH(N'dbo.ClientTaxExemption', N'ComponentCodes') IS NULL
    ALTER TABLE dbo.ClientTaxExemption ADD ComponentCodes NVARCHAR(310) NULL;
GO
IF OBJECT_ID(N'dbo.CK_ClientTaxExemption_Scope', N'C') IS NULL
    EXEC(N'ALTER TABLE dbo.ClientTaxExemption ADD CONSTRAINT CK_ClientTaxExemption_Scope CHECK (
               (Scope = N''ALL'' AND ComponentCodes IS NULL)
            OR (Scope = N''COMPONENTS'' AND ComponentCodes IS NOT NULL AND LEN(ComponentCodes) > 0));');
GO

/* ----------------------------------------------------------------------------
   2026-11-11 — Preferencias propias de cada persona (dbo.UserPreference): el modo de captura de órdenes de venta («sales.entryMode»: wizard | full) y el
   último almacén que usó («warehouse.last»: PublicId del almacén). Una fila por (compañía, usuario, clave). Las claves permitidas las valida el API
   (UserPreferenceKeys). Solo AGREGA. Idempotente.
   ---------------------------------------------------------------------------- */
IF OBJECT_ID(N'dbo.UserPreference', N'U') IS NULL CREATE TABLE dbo.UserPreference (
        UserPreferenceId INT IDENTITY(1,1) PRIMARY KEY,
        TenantId     INT NOT NULL REFERENCES dbo.Tenant(TenantId),
        UserId       INT NOT NULL REFERENCES dbo.AspNetUsers(Id),
        PrefKey      NVARCHAR(60)  NOT NULL,
        PrefValue    NVARCHAR(200) NOT NULL,
        UpdatedAtUtc DATETIME2 NOT NULL CONSTRAINT DF_UserPreference_UpdatedAtUtc DEFAULT SYSUTCDATETIME()
    );
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UQ_UserPreference' AND object_id = OBJECT_ID('dbo.UserPreference'))
    EXEC(N'CREATE UNIQUE INDEX UQ_UserPreference ON dbo.UserPreference(TenantId, UserId, PrefKey);');
GO

/* ----------------------------------------------------------------------------
   2026-11-12 (Lote 240) — «La compañía maneja fotos de productos» (Ajustes → Operación → Fotos): dbo.Tenant.ProductPhotosEnabled (BIT, 1 por omisión = como era).
   Con 0 no se suben fotos de productos, ofertas ni listas de precios y ninguna pantalla ni app las muestra; las fotos ya subidas se conservan. Solo AGREGA. Idempotente.
   ---------------------------------------------------------------------------- */
IF COL_LENGTH(N'dbo.Tenant', N'ProductPhotosEnabled') IS NULL
    ALTER TABLE dbo.Tenant ADD ProductPhotosEnabled BIT NOT NULL CONSTRAINT DF_Tenant_ProductPhotosEnabled DEFAULT 1;
GO

/* ----------------------------------------------------------------------------
   2026-11-12 — Lote 241: «Análisis de ventas» (docs/lote241-decisiones.md).
   - Tablas nuevas: dbo.SalesRoute (rutas: Cadenas, Norte, Metro…), dbo.SalesRep (representantes: nombre, ruta, usuario opcional), dbo.SalesQuota (cuota de un
     representante por mes en dólares; un mes sin cuota vale la del anterior más reciente), dbo.ProductLine y dbo.ProductLineBrand («distribuidor o línea» y sus marcas;
     una marca en UNA línea), dbo.SalesAnalysisSetting (fecha de corte, días de entrega y nivel de servicio por compañía), dbo.SalesHistoryBatch, dbo.SalesHistoryLine y
     dbo.PurchaseHistoryLine (historial de QuickBooks importado tal cual, por lote) y dbo.SalesHistoryAlias (enlaces a mano de nombres sin emparejar).
   - dbo.Client.SalesRepId: el representante del cliente (la venta del cliente es de él).
   - Índice dbo.Invoice(TenantId, IssueDate) para leer las facturas por fecha.
   - EntityType SALES_ROUTE, SALES_REP, SALES_QUOTA, PRODUCT_LINE y SALES_ANALYSIS (bitácora) y SALES_ANALYSIS_LINE (la fuente de datos «Líneas de venta para
     análisis»: sin él no se pueden crear Vistas sobre ella).
   - Permisos sales.analysis.view y sales.analysis.manage (BILLING) a los roles YA clonados: TenantAdmin y SalesSupervisor los dos; SalesOffice ver (marca
     L241_SALES_ANALYSIS_PERMS). Las plantillas las pone el sembrador de permisos (PermissionCatalog). Solo AGREGA.
   - Migración de datos, UNA sola vez (marca L241_SALES_REP_FROM_FIELD): los valores del campo personalizado «Representante» (sales_rep) de los clientes que dejó la
     importación de QuickBooks pasan a dbo.SalesRep y enlazan Client.SalesRepId (solo clientes sin representante). El campo personalizado se deja.
   - Idempotente.
   ---------------------------------------------------------------------------- */
IF OBJECT_ID(N'dbo.SalesRoute', N'U') IS NULL CREATE TABLE dbo.SalesRoute (
    SalesRouteId INT IDENTITY(1,1) CONSTRAINT PK_SalesRoute PRIMARY KEY,
    TenantId     INT NOT NULL CONSTRAINT FK_SalesRoute_Tenant REFERENCES dbo.Tenant(TenantId),
    Name         NVARCHAR(100) NOT NULL,
    SortOrder    INT NOT NULL CONSTRAINT DF_SalesRoute_SortOrder DEFAULT 100,
    IsActive     BIT NOT NULL CONSTRAINT DF_SalesRoute_IsActive DEFAULT 1
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_SalesRoute_Name' AND object_id = OBJECT_ID('dbo.SalesRoute'))
    EXEC(N'CREATE UNIQUE INDEX UX_SalesRoute_Name ON dbo.SalesRoute(TenantId, Name) WHERE IsActive = 1;');
GO
IF OBJECT_ID(N'dbo.SalesRep', N'U') IS NULL CREATE TABLE dbo.SalesRep (
    SalesRepId   INT IDENTITY(1,1) CONSTRAINT PK_SalesRep PRIMARY KEY,
    TenantId     INT NOT NULL CONSTRAINT FK_SalesRep_Tenant REFERENCES dbo.Tenant(TenantId),
    Name         NVARCHAR(100) NOT NULL,
    SalesRouteId INT NULL CONSTRAINT FK_SalesRep_Route REFERENCES dbo.SalesRoute(SalesRouteId),
    UserId       INT NULL CONSTRAINT FK_SalesRep_User REFERENCES dbo.AspNetUsers(Id),
    IsActive     BIT NOT NULL CONSTRAINT DF_SalesRep_IsActive DEFAULT 1
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_SalesRep_Name' AND object_id = OBJECT_ID('dbo.SalesRep'))
    EXEC(N'CREATE UNIQUE INDEX UX_SalesRep_Name ON dbo.SalesRep(TenantId, Name) WHERE IsActive = 1;');
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_SalesRep_Route' AND object_id = OBJECT_ID('dbo.SalesRep'))
    CREATE INDEX IX_SalesRep_Route ON dbo.SalesRep(SalesRouteId) WHERE SalesRouteId IS NOT NULL;
GO
IF OBJECT_ID(N'dbo.SalesQuota', N'U') IS NULL CREATE TABLE dbo.SalesQuota (
    SalesQuotaId INT IDENTITY(1,1) CONSTRAINT PK_SalesQuota PRIMARY KEY,
    TenantId     INT NOT NULL CONSTRAINT FK_SalesQuota_Tenant REFERENCES dbo.Tenant(TenantId),
    SalesRepId   INT NOT NULL CONSTRAINT FK_SalesQuota_Rep REFERENCES dbo.SalesRep(SalesRepId),
    [Month]      DATE NOT NULL,
    Amount       DECIMAL(18,2) NOT NULL,
    IsActive     BIT NOT NULL CONSTRAINT DF_SalesQuota_IsActive DEFAULT 1,
    CONSTRAINT CK_SalesQuota_Amount CHECK (Amount >= 0),
    CONSTRAINT CK_SalesQuota_Month CHECK (DAY([Month]) = 1)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_SalesQuota_RepMonth' AND object_id = OBJECT_ID('dbo.SalesQuota'))
    CREATE UNIQUE INDEX UX_SalesQuota_RepMonth ON dbo.SalesQuota(TenantId, SalesRepId, [Month]);
GO
IF OBJECT_ID(N'dbo.ProductLine', N'U') IS NULL CREATE TABLE dbo.ProductLine (
    ProductLineId INT IDENTITY(1,1) CONSTRAINT PK_ProductLine PRIMARY KEY,
    TenantId      INT NOT NULL CONSTRAINT FK_ProductLine_Tenant REFERENCES dbo.Tenant(TenantId),
    Name          NVARCHAR(100) NOT NULL,
    SortOrder     INT NOT NULL CONSTRAINT DF_ProductLine_SortOrder DEFAULT 100,
    IsActive      BIT NOT NULL CONSTRAINT DF_ProductLine_IsActive DEFAULT 1
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_ProductLine_Name' AND object_id = OBJECT_ID('dbo.ProductLine'))
    EXEC(N'CREATE UNIQUE INDEX UX_ProductLine_Name ON dbo.ProductLine(TenantId, Name) WHERE IsActive = 1;');
GO
IF OBJECT_ID(N'dbo.ProductLineBrand', N'U') IS NULL CREATE TABLE dbo.ProductLineBrand (
    ProductLineBrandId INT IDENTITY(1,1) CONSTRAINT PK_ProductLineBrand PRIMARY KEY,
    TenantId           INT NOT NULL CONSTRAINT FK_ProductLineBrand_Tenant REFERENCES dbo.Tenant(TenantId),
    ProductLineId      INT NOT NULL CONSTRAINT FK_ProductLineBrand_Line REFERENCES dbo.ProductLine(ProductLineId),
    Brand              NVARCHAR(100) NOT NULL
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_ProductLineBrand_Brand' AND object_id = OBJECT_ID('dbo.ProductLineBrand'))
    CREATE UNIQUE INDEX UX_ProductLineBrand_Brand ON dbo.ProductLineBrand(TenantId, Brand);
GO
IF OBJECT_ID(N'dbo.SalesAnalysisSetting', N'U') IS NULL CREATE TABLE dbo.SalesAnalysisSetting (
    TenantId      INT NOT NULL CONSTRAINT PK_SalesAnalysisSetting PRIMARY KEY CONSTRAINT FK_SalesAnalysisSetting_Tenant REFERENCES dbo.Tenant(TenantId),
    CutoffDate    DATE NULL,
    LeadTimeDays  INT NOT NULL CONSTRAINT DF_SalesAnalysisSetting_Lead DEFAULT 5,
    ServiceLevelZ DECIMAL(6,3) NOT NULL CONSTRAINT DF_SalesAnalysisSetting_Z DEFAULT 1.645,
    UpdatedAtUtc  DATETIME2 NOT NULL CONSTRAINT DF_SalesAnalysisSetting_At DEFAULT SYSUTCDATETIME(),
    UpdatedBy     INT NULL,
    CONSTRAINT CK_SalesAnalysisSetting_Lead CHECK (LeadTimeDays BETWEEN 1 AND 365),
    CONSTRAINT CK_SalesAnalysisSetting_Z CHECK (ServiceLevelZ > 0 AND ServiceLevelZ <= 4)
);
GO
IF OBJECT_ID(N'dbo.SalesHistoryBatch', N'U') IS NULL CREATE TABLE dbo.SalesHistoryBatch (
    SalesHistoryBatchId INT IDENTITY(1,1) CONSTRAINT PK_SalesHistoryBatch PRIMARY KEY,
    PublicId            UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_SalesHistoryBatch_PublicId DEFAULT NEWID(),
    TenantId            INT NOT NULL CONSTRAINT FK_SalesHistoryBatch_Tenant REFERENCES dbo.Tenant(TenantId),
    Kind                VARCHAR(10) NOT NULL,
    FileName            NVARCHAR(260) NOT NULL,
    FileHash            CHAR(64) NOT NULL,
    DateFrom            DATE NULL,
    DateTo              DATE NULL,
    LineCount           INT NOT NULL CONSTRAINT DF_SalesHistoryBatch_Lines DEFAULT 0,
    TotalAmount         DECIMAL(18,2) NOT NULL CONSTRAINT DF_SalesHistoryBatch_Total DEFAULT 0,
    Source              VARCHAR(10) NOT NULL CONSTRAINT DF_SalesHistoryBatch_Source DEFAULT 'CLI',
    ImportedAtUtc       DATETIME2 NOT NULL CONSTRAINT DF_SalesHistoryBatch_At DEFAULT SYSUTCDATETIME(),
    ImportedBy          INT NULL,
    IsActive            BIT NOT NULL CONSTRAINT DF_SalesHistoryBatch_IsActive DEFAULT 1,
    ReplacedAtUtc       DATETIME2 NULL,
    CONSTRAINT CK_SalesHistoryBatch_Kind CHECK (Kind IN ('SALES', 'PURCHASES'))
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_SalesHistoryBatch_Hash' AND object_id = OBJECT_ID('dbo.SalesHistoryBatch'))
    CREATE INDEX IX_SalesHistoryBatch_Hash ON dbo.SalesHistoryBatch(TenantId, Kind, FileHash);
GO
IF OBJECT_ID(N'dbo.SalesHistoryLine', N'U') IS NULL CREATE TABLE dbo.SalesHistoryLine (
    SalesHistoryLineId  BIGINT IDENTITY(1,1) CONSTRAINT PK_SalesHistoryLine PRIMARY KEY,
    TenantId            INT NOT NULL CONSTRAINT FK_SalesHistoryLine_Tenant REFERENCES dbo.Tenant(TenantId),
    SalesHistoryBatchId INT NOT NULL CONSTRAINT FK_SalesHistoryLine_Batch REFERENCES dbo.SalesHistoryBatch(SalesHistoryBatchId),
    SourceLine          INT NOT NULL,
    TxnDate             DATE NOT NULL,
    TxnType             NVARCHAR(30) NOT NULL,
    DocNumber           NVARCHAR(40) NULL,
    Memo                NVARCHAR(250) NULL,
    ClientNameRaw       NVARCHAR(200) NOT NULL,
    ClientId            INT NULL CONSTRAINT FK_SalesHistoryLine_Client REFERENCES dbo.Client(ClientId),
    Section             NVARCHAR(60) NULL,
    ItemRaw             NVARCHAR(300) NOT NULL,
    ItemSku             NVARCHAR(100) NOT NULL,
    ProductId           INT NULL CONSTRAINT FK_SalesHistoryLine_Product REFERENCES dbo.Product(ProductId),
    Quantity            DECIMAL(18,4) NOT NULL,
    UnitPrice           DECIMAL(18,5) NULL,
    Amount              DECIMAL(18,2) NOT NULL,
    LineClass           VARCHAR(10) NOT NULL,
    CONSTRAINT CK_SalesHistoryLine_Class CHECK (LineClass IN ('PRODUCT', 'DISCOUNT', 'SHIPPING', 'OTHER'))
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_SalesHistoryLine_Date' AND object_id = OBJECT_ID('dbo.SalesHistoryLine'))
    CREATE INDEX IX_SalesHistoryLine_Date ON dbo.SalesHistoryLine(TenantId, TxnDate) INCLUDE (ClientId, ProductId, LineClass, Quantity, Amount);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_SalesHistoryLine_Product' AND object_id = OBJECT_ID('dbo.SalesHistoryLine'))
    CREATE INDEX IX_SalesHistoryLine_Product ON dbo.SalesHistoryLine(TenantId, ProductId, TxnDate);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_SalesHistoryLine_Client' AND object_id = OBJECT_ID('dbo.SalesHistoryLine'))
    CREATE INDEX IX_SalesHistoryLine_Client ON dbo.SalesHistoryLine(TenantId, ClientId, TxnDate);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_SalesHistoryLine_Batch' AND object_id = OBJECT_ID('dbo.SalesHistoryLine'))
    CREATE INDEX IX_SalesHistoryLine_Batch ON dbo.SalesHistoryLine(SalesHistoryBatchId);
GO
IF OBJECT_ID(N'dbo.PurchaseHistoryLine', N'U') IS NULL CREATE TABLE dbo.PurchaseHistoryLine (
    PurchaseHistoryLineId BIGINT IDENTITY(1,1) CONSTRAINT PK_PurchaseHistoryLine PRIMARY KEY,
    TenantId              INT NOT NULL CONSTRAINT FK_PurchaseHistoryLine_Tenant REFERENCES dbo.Tenant(TenantId),
    SalesHistoryBatchId   INT NOT NULL CONSTRAINT FK_PurchaseHistoryLine_Batch REFERENCES dbo.SalesHistoryBatch(SalesHistoryBatchId),
    SourceLine            INT NOT NULL,
    TxnDate               DATE NOT NULL,
    TxnType               NVARCHAR(30) NOT NULL,
    DocNumber             NVARCHAR(40) NULL,
    SupplierNameRaw       NVARCHAR(200) NOT NULL,
    ItemRaw               NVARCHAR(300) NOT NULL,
    ItemSku               NVARCHAR(100) NOT NULL,
    ProductId             INT NULL CONSTRAINT FK_PurchaseHistoryLine_Product REFERENCES dbo.Product(ProductId),
    Quantity              DECIMAL(18,4) NOT NULL,
    UnitCost              DECIMAL(18,5) NULL,
    Amount                DECIMAL(18,2) NOT NULL
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_PurchaseHistoryLine_Date' AND object_id = OBJECT_ID('dbo.PurchaseHistoryLine'))
    CREATE INDEX IX_PurchaseHistoryLine_Date ON dbo.PurchaseHistoryLine(TenantId, TxnDate) INCLUDE (ProductId, Quantity, Amount);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_PurchaseHistoryLine_Product' AND object_id = OBJECT_ID('dbo.PurchaseHistoryLine'))
    CREATE INDEX IX_PurchaseHistoryLine_Product ON dbo.PurchaseHistoryLine(TenantId, ProductId, TxnDate);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_PurchaseHistoryLine_Batch' AND object_id = OBJECT_ID('dbo.PurchaseHistoryLine'))
    CREATE INDEX IX_PurchaseHistoryLine_Batch ON dbo.PurchaseHistoryLine(SalesHistoryBatchId);
GO
IF OBJECT_ID(N'dbo.SalesHistoryAlias', N'U') IS NULL CREATE TABLE dbo.SalesHistoryAlias (
    SalesHistoryAliasId INT IDENTITY(1,1) CONSTRAINT PK_SalesHistoryAlias PRIMARY KEY,
    TenantId            INT NOT NULL CONSTRAINT FK_SalesHistoryAlias_Tenant REFERENCES dbo.Tenant(TenantId),
    Kind                VARCHAR(10) NOT NULL,
    RawKey              NVARCHAR(300) NOT NULL,
    ClientId            INT NULL CONSTRAINT FK_SalesHistoryAlias_Client REFERENCES dbo.Client(ClientId),
    ProductId           INT NULL CONSTRAINT FK_SalesHistoryAlias_Product REFERENCES dbo.Product(ProductId),
    CreatedAtUtc        DATETIME2 NOT NULL CONSTRAINT DF_SalesHistoryAlias_At DEFAULT SYSUTCDATETIME(),
    CreatedBy           INT NULL,
    CONSTRAINT CK_SalesHistoryAlias_Kind CHECK ((Kind = 'CLIENT' AND ClientId IS NOT NULL) OR (Kind = 'PRODUCT' AND ProductId IS NOT NULL))
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_SalesHistoryAlias_Key' AND object_id = OBJECT_ID('dbo.SalesHistoryAlias'))
    CREATE UNIQUE INDEX UX_SalesHistoryAlias_Key ON dbo.SalesHistoryAlias(TenantId, Kind, RawKey);
GO
IF COL_LENGTH(N'dbo.Client', N'SalesRepId') IS NULL
    ALTER TABLE dbo.Client ADD SalesRepId INT NULL CONSTRAINT FK_Client_SalesRep REFERENCES dbo.SalesRep(SalesRepId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Client_SalesRep' AND object_id = OBJECT_ID('dbo.Client'))
    CREATE INDEX IX_Client_SalesRep ON dbo.Client(TenantId, SalesRepId) WHERE SalesRepId IS NOT NULL;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Invoice_IssueDate' AND object_id = OBJECT_ID('dbo.Invoice'))
    CREATE INDEX IX_Invoice_IssueDate ON dbo.Invoice(TenantId, IssueDate) INCLUDE (StatusCodeId, ClientId, IsActive, InvoiceNumber);
GO
MERGE dbo.LookupCode AS t
USING (VALUES
    (N'SALES_ROUTE',    N'{"es":"Ruta de venta","en":"Sales route"}',               191),
    (N'SALES_REP',      N'{"es":"Representante de ventas","en":"Sales rep"}',       192),
    (N'SALES_QUOTA',    N'{"es":"Cuota de ventas","en":"Sales quota"}',             193),
    (N'PRODUCT_LINE',   N'{"es":"Línea de productos","en":"Product line"}',         194),
    (N'SALES_ANALYSIS', N'{"es":"Análisis de ventas","en":"Sales analysis"}',       195),
    (N'SALES_ANALYSIS_LINE', N'{"es":"Líneas de venta para análisis","en":"Sales lines for analysis"}', 196)
) AS s (Code, LabelJson, Srt)
ON t.Entity = N'EntityType' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (N'EntityType', s.Code, s.LabelJson, s.Srt, 1, 1);
GO
IF NOT EXISTS (SELECT 1 FROM dbo.Permission WHERE Code = 'sales.analysis.view')
    INSERT INTO dbo.Permission (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES ('sales.analysis.view', (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'BILLING'),
            N'{"es":"Análisis de ventas: ver","en":"Sales analysis: view"}', 1);
GO
IF NOT EXISTS (SELECT 1 FROM dbo.Permission WHERE Code = 'sales.analysis.manage')
    INSERT INTO dbo.Permission (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES ('sales.analysis.manage', (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'BILLING'),
            N'{"es":"Análisis de ventas: rutas, representantes, cuotas, líneas e importar el historial","en":"Sales analysis: routes, reps, quotas, lines and history import"}', 1);
GO
IF NOT EXISTS (SELECT 1 FROM dbo.AppliedMigration WHERE Code = 'L241_SALES_ANALYSIS_PERMS')
BEGIN
    -- el administrador de la compañía y el supervisor de ventas: ver y administrar
    INSERT INTO dbo.RolePermission (RoleId, PermissionId)
    SELECT DISTINCT r.RoleId, pm.PermissionId
    FROM dbo.Role r
    JOIN dbo.Permission pm ON pm.Code IN ('sales.analysis.view', 'sales.analysis.manage')
    WHERE r.IsActive = 1 AND r.TenantId IS NOT NULL AND r.Name IN ('TenantAdmin', 'SalesSupervisor')
      AND NOT EXISTS (SELECT 1 FROM dbo.RolePermission x WHERE x.RoleId = r.RoleId AND x.PermissionId = pm.PermissionId);
    -- la oficina de ventas: ver
    INSERT INTO dbo.RolePermission (RoleId, PermissionId)
    SELECT DISTINCT r.RoleId, pm.PermissionId
    FROM dbo.Role r
    JOIN dbo.Permission pm ON pm.Code = 'sales.analysis.view'
    WHERE r.IsActive = 1 AND r.TenantId IS NOT NULL AND r.Name = 'SalesOffice'
      AND NOT EXISTS (SELECT 1 FROM dbo.RolePermission x WHERE x.RoleId = r.RoleId AND x.PermissionId = pm.PermissionId);
    INSERT INTO dbo.AppliedMigration (Code) VALUES ('L241_SALES_ANALYSIS_PERMS');
END
GO
IF NOT EXISTS (SELECT 1 FROM dbo.AppliedMigration WHERE Code = 'L241_SALES_REP_FROM_FIELD')
BEGIN
    -- 1) un representante por cada valor distinto del campo «Representante» (sales_rep) de los clientes, por compañía
    INSERT INTO dbo.SalesRep (TenantId, Name, IsActive)
    SELECT DISTINCT v.TenantId, LEFT(LTRIM(RTRIM(v.ValueText)), 100), 1
    FROM dbo.CustomFieldValue v
    JOIN dbo.CustomFieldDefinition d ON d.CustomFieldDefinitionId = v.CustomFieldDefinitionId
    JOIN dbo.LookupCode et ON et.LookupCodeId = d.EntityTypeLookupId AND et.Entity = N'EntityType' AND et.InternalCode = N'CLIENT'
    WHERE d.FieldKey = N'sales_rep' AND v.ValueText IS NOT NULL AND LTRIM(RTRIM(v.ValueText)) <> N''
      AND NOT EXISTS (SELECT 1 FROM dbo.SalesRep r WHERE r.TenantId = v.TenantId AND r.IsActive = 1 AND r.Name = LEFT(LTRIM(RTRIM(v.ValueText)), 100));
    -- 2) cada cliente sin representante queda con el de su campo
    UPDATE c SET c.SalesRepId = r.SalesRepId
    FROM dbo.Client c
    JOIN dbo.CustomFieldValue v ON v.EntityId = c.ClientId AND v.TenantId = c.TenantId
    JOIN dbo.CustomFieldDefinition d ON d.CustomFieldDefinitionId = v.CustomFieldDefinitionId AND d.FieldKey = N'sales_rep'
    JOIN dbo.LookupCode et ON et.LookupCodeId = d.EntityTypeLookupId AND et.Entity = N'EntityType' AND et.InternalCode = N'CLIENT'
    JOIN dbo.SalesRep r ON r.TenantId = c.TenantId AND r.IsActive = 1 AND r.Name = LEFT(LTRIM(RTRIM(v.ValueText)), 100)
    WHERE c.SalesRepId IS NULL AND v.ValueText IS NOT NULL AND LTRIM(RTRIM(v.ValueText)) <> N'';
    INSERT INTO dbo.AppliedMigration (Code) VALUES ('L241_SALES_REP_FROM_FIELD');
END
GO

/* ----------------------------------------------------------------------------
   2026-11-24 — Lote 243 (Lote G del plan de Solutions): correo con la orden de venta al solicitarla (docs/lote243-decisiones.md).
   - dbo.NotificationRuleRecipient: CK_NotificationRuleRecipient_Kind admite Kind 'CONTEXT' (destinatario que sale del propio aviso:
     Value = la clave que declara el evento, p. ej. SELLER «Vendedor de la orden» o CLIENT «Cliente de la orden»; RoleId y UserId NULL).
     Mismo patrón que CK_NumberSequence_Kind: el DROP solo corre si la definición vigente NO menciona CONTEXT y el ADD solo si el CHECK
     no existe. Las filas actuales (ROLE, USER, EMAIL, PHONE) siguen cumpliendo el CHECK nuevo. Claves futuras no necesitan SQL.
   - dbo.ClientContact.ReceivesEmailNotifications («Recibe avisos por correo», plan §3.4, adelantada del Lote D): el contacto marcado,
     activo y con correo recibe la copia al cliente del correo de la orden.
   - Sin permisos nuevos, sin datos, sin reglas de aviso sembradas (la regla nace apagada) y sin DELETE.
   Solo AGREGA. Idempotente.
   ---------------------------------------------------------------------------- */
IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_NotificationRuleRecipient_Kind' AND parent_object_id = OBJECT_ID('dbo.NotificationRuleRecipient')
           AND definition NOT LIKE '%CONTEXT%')
    ALTER TABLE dbo.NotificationRuleRecipient DROP CONSTRAINT CK_NotificationRuleRecipient_Kind;
GO
IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_NotificationRuleRecipient_Kind' AND parent_object_id = OBJECT_ID('dbo.NotificationRuleRecipient'))
    ALTER TABLE dbo.NotificationRuleRecipient ADD CONSTRAINT CK_NotificationRuleRecipient_Kind CHECK (
        (Kind = 'ROLE' AND RoleId IS NOT NULL AND UserId IS NULL AND Value IS NULL) OR
        (Kind = 'USER' AND UserId IS NOT NULL AND RoleId IS NULL AND Value IS NULL) OR
        (Kind IN ('EMAIL', 'PHONE', 'CONTEXT') AND Value IS NOT NULL AND RoleId IS NULL AND UserId IS NULL));
GO
IF COL_LENGTH(N'dbo.ClientContact', N'ReceivesEmailNotifications') IS NULL
    ALTER TABLE dbo.ClientContact ADD ReceivesEmailNotifications BIT NOT NULL CONSTRAINT DF_ClientContact_ReceivesEmailNotifications DEFAULT 0;
GO

/* ----------------------------------------------------------------------------
   2026-11-25 — Lote 244 (Lote A del plan de rutas): rutas de venta, titular y apoyos, vendedor preferido, cuota por ruta o persona, copia en la orden (docs/lote244-decisiones.md).
   - dbo.SalesRoute: UQ_SalesRoute_IdTenant (SalesRouteId, TenantId), destino de las FK compuestas (como UQ_Client_IdTenant): una ruta de otra compañía no se
     puede colgar de nada.
   - Tabla nueva dbo.SalesRouteAssignment (personas de la ruta): un usuario de Teikem como titular (IsPrimary) o apoyo, con vigencia [ValidFrom, ValidTo) en días.
     Nunca se borra: cerrar = ValidTo; anular = IsActive 0 con ValidTo (CK_SalesRouteAssignment_Void), así una anulada no ocupa los índices de vigentes.
     UX_SalesRouteAssignment_Primary: un solo titular vigente por ruta; UX_SalesRouteAssignment_Open: una sola fila vigente por persona y ruta.
   - dbo.SalesQuota: cuota por ruta además de por representante. UX_SalesQuota_RepMonth se rehace FILTRADO con el MISMO nombre (la guarda del Lote 241 lo salta en
     cada corrida; el índice viejo, sin filtro, se quita solo si has_filter = 0), SalesRepId pasa a NULL (solo si sigue NOT NULL), SalesRouteId nueva con
     FK_SalesQuota_Route compuesta, CK_SalesQuota_Target (representante o ruta, uno de los dos) y UX_SalesQuota_RouteMonth filtrado.
   - dbo.Client: SalesRouteId (ruta directa; NULL = la de su representante) con FK compuesta y PreferredSalesUserId (vendedor preferido, usuario de Teikem).
   - dbo.SalesOrder: SalesRouteId, SellerUserId y SalesCopyAtUtc (la copia congelada al solicitar). Las órdenes de antes quedan en NULL: no se rellenan.
   - dbo.SalesAnalysisSetting.QuotaBy: REP (por persona, lo de siempre) o ROUTE (por ruta), REP por omisión.
   - dbo.SalesRep: UX_SalesRep_User (un usuario en UN solo representante activo por compañía), SOLO si hoy no hay repetidos; si los hay, un aviso (PRINT) y se
     crea en la siguiente corrida, cuando se corrijan.
   - EntityType SALES_ROUTE_ASSIGNMENT (auditoría y fuente de datos «Personas de la ruta»). Sin permisos nuevos.
   - Migración de datos, UNA sola vez (marca L244_SALES_ROUTES_FROM_REPS): cada cliente sin ruta toma la de su representante activo (si la ruta está activa);
     en cada ruta activa sin titular vigente con EXACTAMENTE un representante activo cuyo usuario es persona activa de la compañía (usuario activo + membresía
     ACTIVE), ese usuario queda de titular; con dos o más, todos de apoyo (el administrador escoge al titular). Vigentes desde el primer día del mes más antiguo
     con historial, facturas o cuotas de la compañía (sin datos: desde ayer). Avisa (PRINT) cuántos clientes, titulares y apoyos quedaron y qué representantes
     activos no tienen usuario. No crea rutas ni toca órdenes, representantes ni Client.SalesRepId.
   Solo AGREGA (el único índice que se quita se vuelve a crear con el mismo nombre). Idempotente.
   ---------------------------------------------------------------------------- */
IF NOT EXISTS (SELECT 1 FROM sys.key_constraints WHERE name = 'UQ_SalesRoute_IdTenant' AND parent_object_id = OBJECT_ID('dbo.SalesRoute'))
    ALTER TABLE dbo.SalesRoute ADD CONSTRAINT UQ_SalesRoute_IdTenant UNIQUE (SalesRouteId, TenantId);
GO
IF OBJECT_ID(N'dbo.SalesRouteAssignment', N'U') IS NULL CREATE TABLE dbo.SalesRouteAssignment (
    SalesRouteAssignmentId INT IDENTITY(1,1) CONSTRAINT PK_SalesRouteAssignment PRIMARY KEY,
    TenantId               INT NOT NULL CONSTRAINT FK_SalesRouteAssignment_Tenant REFERENCES dbo.Tenant(TenantId),
    SalesRouteId           INT NOT NULL,
    UserId                 INT NOT NULL CONSTRAINT FK_SalesRouteAssignment_User REFERENCES dbo.AspNetUsers(Id),
    IsPrimary              BIT NOT NULL,
    ValidFrom              DATE NOT NULL,
    ValidTo                DATE NULL,
    IsActive               BIT NOT NULL CONSTRAINT DF_SalesRouteAssignment_IsActive DEFAULT 1,
    CreatedAtUtc           DATETIME2 NOT NULL CONSTRAINT DF_SalesRouteAssignment_At DEFAULT SYSUTCDATETIME(),
    CreatedBy              INT NULL,
    ClosedAtUtc            DATETIME2 NULL,
    ClosedBy               INT NULL,
    VoidedAtUtc            DATETIME2 NULL,
    VoidedBy               INT NULL,
    RowVersion             ROWVERSION NOT NULL,
    CONSTRAINT FK_SalesRouteAssignment_Route FOREIGN KEY (SalesRouteId, TenantId) REFERENCES dbo.SalesRoute(SalesRouteId, TenantId),
    CONSTRAINT CK_SalesRouteAssignment_Dates CHECK (ValidTo IS NULL OR ValidTo >= ValidFrom),
    CONSTRAINT CK_SalesRouteAssignment_Void CHECK (IsActive = 1 OR ValidTo IS NOT NULL)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_SalesRouteAssignment_Primary' AND object_id = OBJECT_ID('dbo.SalesRouteAssignment'))
    EXEC(N'CREATE UNIQUE INDEX UX_SalesRouteAssignment_Primary ON dbo.SalesRouteAssignment(TenantId, SalesRouteId) WHERE IsPrimary = 1 AND ValidTo IS NULL;');
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_SalesRouteAssignment_Open' AND object_id = OBJECT_ID('dbo.SalesRouteAssignment'))
    EXEC(N'CREATE UNIQUE INDEX UX_SalesRouteAssignment_Open ON dbo.SalesRouteAssignment(TenantId, SalesRouteId, UserId) WHERE ValidTo IS NULL;');
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_SalesRouteAssignment_User' AND object_id = OBJECT_ID('dbo.SalesRouteAssignment'))
    CREATE INDEX IX_SalesRouteAssignment_User ON dbo.SalesRouteAssignment(TenantId, UserId) WHERE ValidTo IS NULL;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_SalesRouteAssignment_Route' AND object_id = OBJECT_ID('dbo.SalesRouteAssignment'))
    CREATE INDEX IX_SalesRouteAssignment_Route ON dbo.SalesRouteAssignment(TenantId, SalesRouteId, ValidFrom) INCLUDE (UserId, IsPrimary, ValidTo, IsActive);
GO
-- cuota por ruta: (1) el índice único del 241 (sin filtro) se quita solo mientras no tenga filtro; (3) vuelve con el MISMO nombre, filtrado
IF EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_SalesQuota_RepMonth' AND object_id = OBJECT_ID('dbo.SalesQuota') AND has_filter = 0)
    DROP INDEX UX_SalesQuota_RepMonth ON dbo.SalesQuota;
GO
IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('dbo.SalesQuota') AND name = 'SalesRepId' AND is_nullable = 0)
    ALTER TABLE dbo.SalesQuota ALTER COLUMN SalesRepId INT NULL;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_SalesQuota_RepMonth' AND object_id = OBJECT_ID('dbo.SalesQuota'))
    EXEC(N'CREATE UNIQUE INDEX UX_SalesQuota_RepMonth ON dbo.SalesQuota(TenantId, SalesRepId, [Month]) WHERE SalesRepId IS NOT NULL;');
GO
IF COL_LENGTH(N'dbo.SalesQuota', N'SalesRouteId') IS NULL
    ALTER TABLE dbo.SalesQuota ADD SalesRouteId INT NULL;
GO
IF OBJECT_ID(N'dbo.FK_SalesQuota_Route', N'F') IS NULL
    ALTER TABLE dbo.SalesQuota ADD CONSTRAINT FK_SalesQuota_Route FOREIGN KEY (SalesRouteId, TenantId) REFERENCES dbo.SalesRoute(SalesRouteId, TenantId);
GO
IF OBJECT_ID(N'dbo.CK_SalesQuota_Target', N'C') IS NULL
    ALTER TABLE dbo.SalesQuota ADD CONSTRAINT CK_SalesQuota_Target CHECK ((SalesRepId IS NOT NULL AND SalesRouteId IS NULL) OR (SalesRepId IS NULL AND SalesRouteId IS NOT NULL));
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_SalesQuota_RouteMonth' AND object_id = OBJECT_ID('dbo.SalesQuota'))
    EXEC(N'CREATE UNIQUE INDEX UX_SalesQuota_RouteMonth ON dbo.SalesQuota(TenantId, SalesRouteId, [Month]) WHERE SalesRouteId IS NOT NULL;');
GO
IF COL_LENGTH(N'dbo.Client', N'SalesRouteId') IS NULL
    ALTER TABLE dbo.Client ADD SalesRouteId INT NULL;
GO
IF OBJECT_ID(N'dbo.FK_Client_SalesRoute', N'F') IS NULL
    ALTER TABLE dbo.Client ADD CONSTRAINT FK_Client_SalesRoute FOREIGN KEY (SalesRouteId, TenantId) REFERENCES dbo.SalesRoute(SalesRouteId, TenantId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Client_SalesRoute' AND object_id = OBJECT_ID('dbo.Client'))
    CREATE INDEX IX_Client_SalesRoute ON dbo.Client(TenantId, SalesRouteId) WHERE SalesRouteId IS NOT NULL;
GO
IF COL_LENGTH(N'dbo.Client', N'PreferredSalesUserId') IS NULL
    ALTER TABLE dbo.Client ADD PreferredSalesUserId INT NULL CONSTRAINT FK_Client_PreferredSalesUser REFERENCES dbo.AspNetUsers(Id);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Client_PreferredSalesUser' AND object_id = OBJECT_ID('dbo.Client'))
    CREATE INDEX IX_Client_PreferredSalesUser ON dbo.Client(TenantId, PreferredSalesUserId) WHERE PreferredSalesUserId IS NOT NULL;
GO
IF COL_LENGTH(N'dbo.SalesOrder', N'SalesRouteId') IS NULL
    ALTER TABLE dbo.SalesOrder ADD SalesRouteId INT NULL;
GO
IF OBJECT_ID(N'dbo.FK_SalesOrder_SalesRoute', N'F') IS NULL
    ALTER TABLE dbo.SalesOrder ADD CONSTRAINT FK_SalesOrder_SalesRoute FOREIGN KEY (SalesRouteId, TenantId) REFERENCES dbo.SalesRoute(SalesRouteId, TenantId);
GO
IF COL_LENGTH(N'dbo.SalesOrder', N'SellerUserId') IS NULL
    ALTER TABLE dbo.SalesOrder ADD SellerUserId INT NULL CONSTRAINT FK_SalesOrder_Seller REFERENCES dbo.AspNetUsers(Id);
GO
IF COL_LENGTH(N'dbo.SalesOrder', N'SalesCopyAtUtc') IS NULL
    ALTER TABLE dbo.SalesOrder ADD SalesCopyAtUtc DATETIME2 NULL;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_SalesOrder_SalesRoute' AND object_id = OBJECT_ID('dbo.SalesOrder'))
    CREATE INDEX IX_SalesOrder_SalesRoute ON dbo.SalesOrder(TenantId, SalesRouteId) WHERE SalesRouteId IS NOT NULL;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_SalesOrder_Seller' AND object_id = OBJECT_ID('dbo.SalesOrder'))
    CREATE INDEX IX_SalesOrder_Seller ON dbo.SalesOrder(TenantId, SellerUserId) WHERE SellerUserId IS NOT NULL;
GO
IF COL_LENGTH(N'dbo.SalesAnalysisSetting', N'QuotaBy') IS NULL
    ALTER TABLE dbo.SalesAnalysisSetting ADD QuotaBy VARCHAR(10) NOT NULL CONSTRAINT DF_SalesAnalysisSetting_QuotaBy DEFAULT 'REP';
GO
IF OBJECT_ID(N'dbo.CK_SalesAnalysisSetting_QuotaBy', N'C') IS NULL
    ALTER TABLE dbo.SalesAnalysisSetting ADD CONSTRAINT CK_SalesAnalysisSetting_QuotaBy CHECK (QuotaBy IN ('REP', 'ROUTE'));
GO
-- un usuario en UN solo representante activo por compañía: solo si hoy no hay repetidos (si los hay, se avisa y se crea en la siguiente corrida)
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_SalesRep_User' AND object_id = OBJECT_ID('dbo.SalesRep'))
BEGIN
    IF NOT EXISTS (SELECT TenantId, UserId FROM dbo.SalesRep WHERE UserId IS NOT NULL AND IsActive = 1 GROUP BY TenantId, UserId HAVING COUNT(*) > 1)
        EXEC(N'CREATE UNIQUE INDEX UX_SalesRep_User ON dbo.SalesRep(TenantId, UserId) WHERE UserId IS NOT NULL AND IsActive = 1;');
    ELSE
        PRINT N'Lote 244: hay representantes activos que comparten el mismo usuario en una compañía; UX_SalesRep_User se creará en la siguiente corrida, cuando se corrijan.';
END
GO
MERGE dbo.LookupCode AS t
USING (VALUES
    (N'SALES_ROUTE_ASSIGNMENT', N'{"es":"Personas de la ruta (titular y apoyo)","en":"Route people (primary and support)"}', 197)
) AS s (Code, LabelJson, Srt)
ON t.Entity = N'EntityType' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (N'EntityType', s.Code, s.LabelJson, s.Srt, 1, 1);
GO
IF NOT EXISTS (SELECT 1 FROM dbo.AppliedMigration WHERE Code = 'L244_SALES_ROUTES_FROM_REPS')
BEGIN
    DECLARE @xactAbortWasOn BIT = CASE WHEN (@@OPTIONS & 16384) = 16384 THEN 1 ELSE 0 END;
    SET XACT_ABORT ON;
    BEGIN TRAN;

    DECLARE @yesterday DATE = CAST(DATEADD(DAY, -1, SYSUTCDATETIME()) AS DATE);
    DECLARE @routed INT = 0, @primaries INT = 0, @supports INT = 0, @noUser NVARCHAR(MAX);

    -- 1) cada cliente sin ruta toma la de su representante activo, si la ruta está activa (siempre dentro de la misma compañía)
    UPDATE c SET c.SalesRouteId = r.SalesRouteId
    FROM dbo.Client c
    JOIN dbo.SalesRep r ON r.SalesRepId = c.SalesRepId AND r.TenantId = c.TenantId AND r.IsActive = 1
    JOIN dbo.SalesRoute ro ON ro.SalesRouteId = r.SalesRouteId AND ro.TenantId = c.TenantId AND ro.IsActive = 1
    WHERE c.SalesRouteId IS NULL;
    SET @routed = @@ROWCOUNT;

    -- 2) desde cuándo valen las asignaciones de cada compañía: el primer día del mes más antiguo con historial (lotes activos), facturas activas o cuotas
    --    activas; sin datos, ayer; nunca después de ayer
    DECLARE @from TABLE (TenantId INT NOT NULL PRIMARY KEY, ValidFrom DATE NOT NULL);
    INSERT INTO @from (TenantId, ValidFrom)
    SELECT t.TenantId,
           CASE WHEN m.D IS NULL OR DATEFROMPARTS(YEAR(m.D), MONTH(m.D), 1) > @yesterday THEN @yesterday
                ELSE DATEFROMPARTS(YEAR(m.D), MONTH(m.D), 1) END
    FROM (SELECT DISTINCT TenantId FROM dbo.SalesRoute WHERE IsActive = 1) t
    OUTER APPLY (
        SELECT MIN(x.D) AS D FROM (
            SELECT MIN(l.TxnDate) FROM dbo.SalesHistoryLine l
            JOIN dbo.SalesHistoryBatch b ON b.SalesHistoryBatchId = l.SalesHistoryBatchId AND b.TenantId = l.TenantId AND b.IsActive = 1
            WHERE l.TenantId = t.TenantId
            UNION ALL
            SELECT MIN(i.IssueDate) FROM dbo.Invoice i WHERE i.TenantId = t.TenantId AND i.IsActive = 1
            UNION ALL
            SELECT MIN(q.[Month]) FROM dbo.SalesQuota q WHERE q.TenantId = t.TenantId AND q.IsActive = 1
        ) x (D)
    ) m;

    -- 3) candidatos: representantes activos de rutas activas cuyo usuario es persona activa de la compañía (usuario activo + membresía ACTIVE)
    DECLARE @cand TABLE (TenantId INT NOT NULL, SalesRouteId INT NOT NULL, UserId INT NOT NULL, PRIMARY KEY (TenantId, SalesRouteId, UserId));
    INSERT INTO @cand (TenantId, SalesRouteId, UserId)
    SELECT DISTINCT r.TenantId, r.SalesRouteId, r.UserId
    FROM dbo.SalesRep r
    JOIN dbo.SalesRoute ro ON ro.SalesRouteId = r.SalesRouteId AND ro.TenantId = r.TenantId AND ro.IsActive = 1
    JOIN dbo.AspNetUsers u ON u.Id = r.UserId AND u.IsActive = 1
    JOIN dbo.UserTenant ut ON ut.UserId = r.UserId AND ut.TenantId = r.TenantId
    WHERE r.IsActive = 1 AND r.UserId IS NOT NULL
      AND ut.StatusCodeId IN (SELECT s.StatusCodeId FROM dbo.StatusCode s WHERE s.Entity = N'MembershipStatus' AND s.InternalCode = N'ACTIVE');

    -- 4) ruta sin titular vigente con EXACTAMENTE un candidato: ese es el titular
    INSERT INTO dbo.SalesRouteAssignment (TenantId, SalesRouteId, UserId, IsPrimary, ValidFrom, IsActive)
    SELECT c.TenantId, c.SalesRouteId, c.UserId, 1, f.ValidFrom, 1
    FROM @cand c
    JOIN @from f ON f.TenantId = c.TenantId
    WHERE (SELECT COUNT(*) FROM @cand o WHERE o.TenantId = c.TenantId AND o.SalesRouteId = c.SalesRouteId) = 1
      AND NOT EXISTS (SELECT 1 FROM dbo.SalesRouteAssignment a WHERE a.TenantId = c.TenantId AND a.SalesRouteId = c.SalesRouteId AND a.ValidTo IS NULL
                      AND (a.IsPrimary = 1 OR a.UserId = c.UserId));
    SET @primaries = @@ROWCOUNT;

    -- 5) ruta con dos o más candidatos: todos de apoyo (el administrador escoge al titular)
    INSERT INTO dbo.SalesRouteAssignment (TenantId, SalesRouteId, UserId, IsPrimary, ValidFrom, IsActive)
    SELECT c.TenantId, c.SalesRouteId, c.UserId, 0, f.ValidFrom, 1
    FROM @cand c
    JOIN @from f ON f.TenantId = c.TenantId
    WHERE (SELECT COUNT(*) FROM @cand o WHERE o.TenantId = c.TenantId AND o.SalesRouteId = c.SalesRouteId) >= 2
      AND NOT EXISTS (SELECT 1 FROM dbo.SalesRouteAssignment a WHERE a.TenantId = c.TenantId AND a.SalesRouteId = c.SalesRouteId AND a.UserId = c.UserId
                      AND a.ValidTo IS NULL);
    SET @supports = @@ROWCOUNT;

    -- 6) el aviso para el administrador
    SELECT @noUser = STRING_AGG(CAST(CONCAT(N'[', r.TenantId, N'] ', r.Name) AS NVARCHAR(MAX)), N', ')
    FROM dbo.SalesRep r WHERE r.IsActive = 1 AND r.UserId IS NULL;
    PRINT CONCAT(N'Lote 244: ', @routed, N' clientes tomaron la ruta de su representante; ', @primaries, N' titulares y ', @supports, N' apoyos.');
    IF @noUser IS NOT NULL
        PRINT CONCAT(N'Lote 244: representantes activos sin usuario (asígnenles uno para que cuenten como personas de la ruta): ', @noUser);

    INSERT INTO dbo.AppliedMigration (Code) VALUES ('L244_SALES_ROUTES_FROM_REPS');
    COMMIT;
    IF @xactAbortWasOn = 0 SET XACT_ABORT OFF;
END
GO

/* ----------------------------------------------------------------------------
   2026-11-25 — Lote 245: Cadenas de clientes (Lote B del plan docs/plan-rutas-cadenas-precios-ivu-modificaciones.md, §3.2) (docs/lote245-decisiones.md).
   - Tabla nueva dbo.ClientChain (Walgreens, CVS…): nombre único entre las ACTIVAS de la compañía (UX_ClientChain_Name filtrado; el servicio además compara sin
     mayúsculas, acentos, puntos ni comas), notas, activa (IsActive; sin estatus) y RowVersion. Sin código. UQ_ClientChain_IdTenant (ClientChainId, TenantId) es el
     destino de la FK compuesta, como UQ_Client_IdTenant.
   - dbo.Client.ChainId: la cadena del cliente (una sola; NULL = sin cadena) con FK_Client_Chain COMPUESTA (ChainId, TenantId): un cliente no puede apuntar a la
     cadena de otra compañía. Todos los clientes de hoy quedan sin cadena; no se crea ninguna cadena sola. Una cadena NO es una ruta ni cambia la ruta del cliente.
   - EntityType CLIENT_CHAIN (bitácora y fuente de datos «Cadenas de clientes»).
   - Permiso sales.chain (BILLING) a los roles YA clonados TenantAdmin y SalesSupervisor (marca LB_CLIENT_CHAIN_PERMS); las plantillas las pone el sembrador
     de permisos (PermissionCatalog).
   Solo AGREGA. Idempotente.
   ---------------------------------------------------------------------------- */
IF OBJECT_ID(N'dbo.ClientChain', N'U') IS NULL CREATE TABLE dbo.ClientChain (
    ClientChainId INT IDENTITY(1,1) CONSTRAINT PK_ClientChain PRIMARY KEY,
    PublicId      UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_ClientChain_PublicId DEFAULT NEWID(),
    TenantId      INT NOT NULL CONSTRAINT FK_ClientChain_Tenant REFERENCES dbo.Tenant(TenantId),
    Name          NVARCHAR(100) NOT NULL,
    Notes         NVARCHAR(500) NULL,
    IsActive      BIT NOT NULL CONSTRAINT DF_ClientChain_IsActive DEFAULT 1,
    CreatedAtUtc  DATETIME2 NOT NULL CONSTRAINT DF_ClientChain_CreatedAtUtc DEFAULT SYSUTCDATETIME(),
    CreatedBy     INT NULL,
    UpdatedAtUtc  DATETIME2 NULL,
    UpdatedBy     INT NULL,
    RowVersion    ROWVERSION NOT NULL,
    CONSTRAINT UQ_ClientChain_IdTenant UNIQUE (ClientChainId, TenantId),
    CONSTRAINT CK_ClientChain_Name CHECK (LEN(LTRIM(RTRIM(Name))) > 0)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_ClientChain_Name' AND object_id = OBJECT_ID('dbo.ClientChain'))
    CREATE UNIQUE INDEX UX_ClientChain_Name ON dbo.ClientChain(TenantId, Name) WHERE IsActive = 1;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_ClientChain_PublicId' AND object_id = OBJECT_ID('dbo.ClientChain'))
    CREATE UNIQUE INDEX UX_ClientChain_PublicId ON dbo.ClientChain(PublicId);
GO
IF COL_LENGTH(N'dbo.Client', N'ChainId') IS NULL
    ALTER TABLE dbo.Client ADD ChainId INT NULL;
GO
IF OBJECT_ID(N'dbo.FK_Client_Chain', N'F') IS NULL
    ALTER TABLE dbo.Client ADD CONSTRAINT FK_Client_Chain FOREIGN KEY (ChainId, TenantId) REFERENCES dbo.ClientChain(ClientChainId, TenantId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Client_Chain' AND object_id = OBJECT_ID('dbo.Client'))
    CREATE INDEX IX_Client_Chain ON dbo.Client(TenantId, ChainId) WHERE ChainId IS NOT NULL;
GO
MERGE dbo.LookupCode AS t
USING (VALUES
    (N'CLIENT_CHAIN', N'{"es":"Cadena de clientes","en":"Client chain"}', 198)
) AS s (Code, LabelJson, Srt)
ON t.Entity = N'EntityType' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (N'EntityType', s.Code, s.LabelJson, s.Srt, 1, 1);
GO
IF NOT EXISTS (SELECT 1 FROM dbo.Permission WHERE Code = 'sales.chain')
    INSERT INTO dbo.Permission (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES ('sales.chain', (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'BILLING'),
            N'{"es":"Cadenas de clientes: crear, editar, asignar clientes y alta masiva","en":"Client chains: create, edit, assign clients and bulk assign"}', 1);
GO
IF NOT EXISTS (SELECT 1 FROM dbo.AppliedMigration WHERE Code = 'LB_CLIENT_CHAIN_PERMS')
BEGIN
    -- el administrador de la compañía y el supervisor de ventas (solo agrega, nunca quita)
    INSERT INTO dbo.RolePermission (RoleId, PermissionId)
    SELECT DISTINCT r.RoleId, pm.PermissionId
    FROM dbo.Role r
    JOIN dbo.Permission pm ON pm.Code = 'sales.chain'
    WHERE r.IsActive = 1 AND r.TenantId IS NOT NULL AND r.Name IN ('TenantAdmin', 'SalesSupervisor')
      AND NOT EXISTS (SELECT 1 FROM dbo.RolePermission x WHERE x.RoleId = r.RoleId AND x.PermissionId = pm.PermissionId);
    INSERT INTO dbo.AppliedMigration (Code) VALUES ('LB_CLIENT_CHAIN_PERMS');
END
GO

/* ----------------------------------------------------------------------------
   2026-11-25 — Lote 246 (Lote F del plan de Solutions): Compras — plantilla de importación del usuario (ImportTemplate Kind PURCHASE_ORDER) y exportación IIF
   (PURCHORD) de órdenes de compra a QuickBooks Desktop (docs/lote246-decisiones.md).
   - dbo.ImportTemplate: SIN cambio de estructura (Kind NVARCHAR(20) sin CHECK admite 'PURCHASE_ORDER'; ClientId/DefaultClientId/MultiLine no aplican).
   - LookupCode PurchaseOrderOrigin: TEIKEM, EXCEL, QUICKBOOKS (de dónde nació la orden; NULL se lee como TEIKEM).
   - dbo.PurchaseOrder: OriginLookupId; ImportKey (identidad de importación; antes solo la marca de Notes); QuickBooksAt/QuickBooksBy (marca «en QuickBooks»);
     QuickBooksExportedAt/QuickBooksExportedBy (último archivo y quién lo sacó; no marca). CHECK CK_PurchaseOrder_QbBy y CK_PurchaseOrder_QbExportedBy.
     Índices IX_PurchaseOrder_QuickBooksPending y UX_PurchaseOrder_ImportKey (este, DESPUÉS de cargar las claves).
   - dbo.Supplier.QuickBooksSentAt (proveedor ya mandado); dbo.Tenant.QuickBooksPurchaseOrderAccount (NULL = 'Purchase Orders').
   - Datos, una sola vez: origen e ImportKey de las órdenes existentes por la marca de sus notas (L246_PO_ORIGIN); proveedores que ya existen en QuickBooks
     (con órdenes de origen QUICKBOOKS o en el historial de compras de QuickBooks, dbo.PurchaseHistoryLine) quedan como ya mandados (L246_SUPPLIER_QB_SENT).
   - Permiso purchasing.quickbooks (BILLING) a los roles YA clonados TenantAdmin y Billing, una sola vez (L246_PURCHASING_QUICKBOOKS); las plantillas las pone el
     sembrador de permisos (PermissionCatalog).
   Solo AGREGA (sin borrar registros ni quitar objetos). Idempotente.
   ---------------------------------------------------------------------------- */
MERGE dbo.CatalogDomain AS t
USING (VALUES
    (N'PurchaseOrderOrigin', N'{"es":"Origen de la orden de compra","en":"Purchase order origin"}')
) AS s (DomainKey, LabelJson) ON t.DomainKey = s.DomainKey
WHEN NOT MATCHED THEN
    INSERT (DomainKey, Scope, LabelJson, IsSystem, IsActive)
    VALUES (s.DomainKey, 1, s.LabelJson, 1, 1);
GO
MERGE dbo.LookupCode AS t
USING (VALUES
    (N'TEIKEM',     N'{"es":"Teikem","en":"Teikem"}',                   10),
    (N'EXCEL',      N'{"es":"Excel / archivo","en":"Excel / file"}',    20),
    (N'QUICKBOOKS', N'{"es":"QuickBooks","en":"QuickBooks"}',           30)
) AS s (Code, LabelJson, Srt)
ON t.Entity = N'PurchaseOrderOrigin' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (N'PurchaseOrderOrigin', s.Code, s.LabelJson, s.Srt, 1, 1);
GO
IF COL_LENGTH(N'dbo.PurchaseOrder', N'OriginLookupId') IS NULL
    ALTER TABLE dbo.PurchaseOrder ADD OriginLookupId INT NULL CONSTRAINT FK_PurchaseOrder_Origin REFERENCES dbo.LookupCode(LookupCodeId);
GO
IF COL_LENGTH(N'dbo.PurchaseOrder', N'ImportKey') IS NULL
    ALTER TABLE dbo.PurchaseOrder ADD ImportKey NVARCHAR(250) NULL;
GO
IF COL_LENGTH(N'dbo.PurchaseOrder', N'QuickBooksAt') IS NULL
    ALTER TABLE dbo.PurchaseOrder ADD QuickBooksAt DATETIME2 NULL;
GO
IF COL_LENGTH(N'dbo.PurchaseOrder', N'QuickBooksBy') IS NULL
    ALTER TABLE dbo.PurchaseOrder ADD QuickBooksBy INT NULL;
GO
IF COL_LENGTH(N'dbo.PurchaseOrder', N'QuickBooksExportedAt') IS NULL
    ALTER TABLE dbo.PurchaseOrder ADD QuickBooksExportedAt DATETIME2 NULL;
GO
IF COL_LENGTH(N'dbo.PurchaseOrder', N'QuickBooksExportedBy') IS NULL
    ALTER TABLE dbo.PurchaseOrder ADD QuickBooksExportedBy INT NULL;
GO
IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_PurchaseOrder_QbBy' AND parent_object_id = OBJECT_ID('dbo.PurchaseOrder'))
    ALTER TABLE dbo.PurchaseOrder ADD CONSTRAINT CK_PurchaseOrder_QbBy CHECK (QuickBooksBy IS NULL OR QuickBooksAt IS NOT NULL);
GO
IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_PurchaseOrder_QbExportedBy' AND parent_object_id = OBJECT_ID('dbo.PurchaseOrder'))
    ALTER TABLE dbo.PurchaseOrder ADD CONSTRAINT CK_PurchaseOrder_QbExportedBy CHECK (QuickBooksExportedBy IS NULL OR QuickBooksExportedAt IS NOT NULL);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_PurchaseOrder_QuickBooksPending' AND object_id = OBJECT_ID('dbo.PurchaseOrder'))
    CREATE INDEX IX_PurchaseOrder_QuickBooksPending ON dbo.PurchaseOrder(TenantId, StatusCodeId) INCLUDE (OriginLookupId, QuickBooksExportedAt)
    WHERE QuickBooksAt IS NULL AND IsActive = 1;
GO
IF NOT EXISTS (SELECT 1 FROM dbo.AppliedMigration WHERE Code = 'L246_PO_ORIGIN')
BEGIN
    DECLARE @qb INT = (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = N'PurchaseOrderOrigin' AND InternalCode = N'QUICKBOOKS');
    DECLARE @xl INT = (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = N'PurchaseOrderOrigin' AND InternalCode = N'EXCEL');
    DECLARE @tk INT = (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = N'PurchaseOrderOrigin' AND InternalCode = N'TEIKEM');
    -- origen por la marca que el Lote 239 dejó en las notas ([QB:…] = de QuickBooks; [IMP:…] = de un archivo); el resto nació en Teikem
    UPDATE dbo.PurchaseOrder SET OriginLookupId = @qb WHERE OriginLookupId IS NULL AND Notes LIKE N'%\[QB:%' ESCAPE N'\';
    UPDATE dbo.PurchaseOrder SET OriginLookupId = @xl WHERE OriginLookupId IS NULL AND Notes LIKE N'%\[IMP:%' ESCAPE N'\';
    UPDATE dbo.PurchaseOrder SET OriginLookupId = @tk WHERE OriginLookupId IS NULL;
    -- ImportKey = la marca sin corchetes («QB:PROVEEDOR|NÚMERO» / «IMP:…»), solo la primera orden ACTIVA de cada marca (no choca con el índice único)
    WITH m AS (
        SELECT p.PurchaseOrderId, p.TenantId,
               SUBSTRING(p.Notes, s.Pos + 1, CASE WHEN e.Pos > s.Pos + 1 THEN e.Pos - s.Pos - 1 ELSE 0 END) AS K
        FROM dbo.PurchaseOrder p
        CROSS APPLY (SELECT COALESCE(NULLIF(CHARINDEX(N'[QB:', p.Notes), 0), NULLIF(CHARINDEX(N'[IMP:', p.Notes), 0)) AS Pos) s
        CROSS APPLY (SELECT CASE WHEN s.Pos IS NULL THEN 0 ELSE CHARINDEX(N']', p.Notes, s.Pos) END AS Pos) e
        WHERE p.IsActive = 1 AND p.ImportKey IS NULL AND s.Pos IS NOT NULL AND e.Pos > s.Pos + 1
    ), r AS (
        SELECT PurchaseOrderId, K, ROW_NUMBER() OVER (PARTITION BY TenantId, LEFT(K, 250) ORDER BY PurchaseOrderId) AS Rn FROM m
    )
    UPDATE p SET ImportKey = LEFT(r.K, 250)
    FROM dbo.PurchaseOrder p JOIN r ON r.PurchaseOrderId = p.PurchaseOrderId
    WHERE r.Rn = 1
      AND NOT EXISTS (SELECT 1 FROM dbo.PurchaseOrder x WHERE x.TenantId = p.TenantId AND x.IsActive = 1 AND x.ImportKey = LEFT(r.K, 250));
    INSERT INTO dbo.AppliedMigration (Code) VALUES ('L246_PO_ORIGIN');
END
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_PurchaseOrder_ImportKey' AND object_id = OBJECT_ID('dbo.PurchaseOrder'))
    CREATE UNIQUE INDEX UX_PurchaseOrder_ImportKey ON dbo.PurchaseOrder(TenantId, ImportKey) WHERE ImportKey IS NOT NULL AND IsActive = 1;
GO
IF COL_LENGTH(N'dbo.Supplier', N'QuickBooksSentAt') IS NULL
    ALTER TABLE dbo.Supplier ADD QuickBooksSentAt DATETIME2 NULL;
GO
IF COL_LENGTH(N'dbo.Tenant', N'QuickBooksPurchaseOrderAccount') IS NULL
    ALTER TABLE dbo.Tenant ADD QuickBooksPurchaseOrderAccount NVARCHAR(159) NULL;
GO
IF NOT EXISTS (SELECT 1 FROM dbo.AppliedMigration WHERE Code = 'L246_SUPPLIER_QB_SENT')
BEGIN
    -- proveedores que ya existen en QuickBooks: tienen órdenes importadas de QuickBooks o salen (mismo nombre, recortado y sin distinguir mayúsculas) en el
    -- historial de compras de QuickBooks de SU compañía (Lote 241). Así el primer archivo no los manda como nuevos.
    DECLARE @qbo INT = (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = N'PurchaseOrderOrigin' AND InternalCode = N'QUICKBOOKS');
    UPDATE s SET QuickBooksSentAt = SYSUTCDATETIME()
    FROM dbo.Supplier s
    WHERE s.QuickBooksSentAt IS NULL
      AND (EXISTS (SELECT 1 FROM dbo.PurchaseOrder p WHERE p.TenantId = s.TenantId AND p.SupplierId = s.SupplierId AND p.OriginLookupId = @qbo)
        OR EXISTS (SELECT 1 FROM dbo.PurchaseHistoryLine h WHERE h.TenantId = s.TenantId AND UPPER(LTRIM(RTRIM(h.SupplierNameRaw))) = UPPER(LTRIM(RTRIM(s.Name)))));
    INSERT INTO dbo.AppliedMigration (Code) VALUES ('L246_SUPPLIER_QB_SENT');
END
GO
IF NOT EXISTS (SELECT 1 FROM dbo.Permission WHERE Code = 'purchasing.quickbooks')
    INSERT INTO dbo.Permission (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES ('purchasing.quickbooks', (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'BILLING'),
            N'{"es":"Compras: pasar órdenes de compra a QuickBooks","en":"Purchases: pass purchase orders to QuickBooks"}', 1);
GO
IF NOT EXISTS (SELECT 1 FROM dbo.AppliedMigration WHERE Code = 'L246_PURCHASING_QUICKBOOKS')
BEGIN
    -- el administrador de la compañía y Facturación (que ya administra compras); solo agrega, nunca quita
    INSERT INTO dbo.RolePermission (RoleId, PermissionId)
    SELECT DISTINCT r.RoleId, pm.PermissionId
    FROM dbo.Role r
    JOIN dbo.Permission pm ON pm.Code = 'purchasing.quickbooks'
    WHERE r.IsActive = 1 AND r.TenantId IS NOT NULL AND r.Name IN ('TenantAdmin', 'Billing')
      AND NOT EXISTS (SELECT 1 FROM dbo.RolePermission x WHERE x.RoleId = r.RoleId AND x.PermissionId = pm.PermissionId);
    INSERT INTO dbo.AppliedMigration (Code) VALUES ('L246_PURCHASING_QUICKBOOKS');
END
GO

/* ----------------------------------------------------------------------------
   2026-11-25 — Lote 247: Precios especiales y ofertas por cliente y por cadena (Lote C del plan docs/plan-rutas-cadenas-precios-ivu-modificaciones.md, §3.2) (docs/lote247-decisiones.md).
   - dbo.PriceList: UQ_PriceList_IdTenant y dbo.Offer: UQ_Offer_IdTenant (Id, TenantId), destino de las FK compuestas por compañía (patrón UQ_SalesRoute_IdTenant).
   - Tabla nueva dbo.PriceListChain (cadenas de una lista que no es general) y dbo.OfferChain (cadenas incluidas o excluidas de una oferta), con FK COMPUESTAS a la
     lista u oferta y a la cadena (ClientChain), UX_*_Chain (una fila activa por cadena) e IX_*_Chain (TenantId, ChainId). Quitar = IsActive 0.
   - dbo.PriceList.SpecialClientId / SpecialChainId: la lista DEDICADA, el precio especial de un cliente o de una cadena, con FK compuestas (UQ_Client_IdTenant y
     UQ_ClientChain_IdTenant), CK_PriceList_SpecialOwner (un solo dueño y, con dueño, AppliesToAll = 0) y UX_PriceList_SpecialClient / UX_PriceList_SpecialChain
     (una dedicada activa por dueño y vigencia; el índice único trata ValidTo NULL como valor).
   - dbo.Offer.AudienceMode (ALL / INCLUDE / EXCLUDE, ALL por omisión). Datos, una sola vez (marca L247_OFFER_AUDIENCE): las ofertas con AppliesToAll = 0 pasan a
     INCLUDE (las de AppliesToAll = 1 se quedan en ALL). Después, CK_Offer_AudienceMode ata AudienceMode y AppliesToAll (ALL ⇔ 1).
   - dbo.SalesOrderLine: PriceSource, PriceListId, OfferId, PriceChainId y ResolvedUnitPrice (copia del origen del precio de la línea; sin CHECK de códigos) con FK
     compuestas a la lista, la oferta y la cadena. Las líneas de antes quedan en NULL: no se rellenan.
   - EntityType SPECIAL_PRICE (fuente de datos «Precios especiales», orden 199). Las tablas nuevas auditan con PRICE_LIST y OFFER, que ya existen.
   - Sin permisos nuevos (se usan sales.view y sales.pricelist): nada que propagar a los roles ya clonados.
   Solo AGREGA. Idempotente.
   ---------------------------------------------------------------------------- */
IF NOT EXISTS (SELECT 1 FROM sys.key_constraints WHERE name = 'UQ_PriceList_IdTenant' AND parent_object_id = OBJECT_ID('dbo.PriceList'))
    ALTER TABLE dbo.PriceList ADD CONSTRAINT UQ_PriceList_IdTenant UNIQUE (PriceListId, TenantId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.key_constraints WHERE name = 'UQ_Offer_IdTenant' AND parent_object_id = OBJECT_ID('dbo.Offer'))
    ALTER TABLE dbo.Offer ADD CONSTRAINT UQ_Offer_IdTenant UNIQUE (OfferId, TenantId);
GO
IF OBJECT_ID(N'dbo.PriceListChain', N'U') IS NULL CREATE TABLE dbo.PriceListChain (
    PriceListChainId INT IDENTITY(1,1) CONSTRAINT PK_PriceListChain PRIMARY KEY,
    TenantId         INT NOT NULL CONSTRAINT FK_PriceListChain_Tenant REFERENCES dbo.Tenant(TenantId),
    PriceListId      INT NOT NULL,
    ChainId          INT NOT NULL,
    IsActive         BIT NOT NULL CONSTRAINT DF_PriceListChain_IsActive DEFAULT 1,
    CreatedAtUtc     DATETIME2 NOT NULL CONSTRAINT DF_PriceListChain_At DEFAULT SYSUTCDATETIME(),
    CONSTRAINT FK_PriceListChain_List FOREIGN KEY (PriceListId, TenantId) REFERENCES dbo.PriceList(PriceListId, TenantId),
    CONSTRAINT FK_PriceListChain_Chain FOREIGN KEY (ChainId, TenantId) REFERENCES dbo.ClientChain(ClientChainId, TenantId)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_PriceListChain_Chain' AND object_id = OBJECT_ID('dbo.PriceListChain'))
    EXEC(N'CREATE UNIQUE INDEX UX_PriceListChain_Chain ON dbo.PriceListChain(PriceListId, ChainId) WHERE IsActive = 1;');
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_PriceListChain_Chain' AND object_id = OBJECT_ID('dbo.PriceListChain'))
    CREATE INDEX IX_PriceListChain_Chain ON dbo.PriceListChain(TenantId, ChainId);
GO
IF OBJECT_ID(N'dbo.OfferChain', N'U') IS NULL CREATE TABLE dbo.OfferChain (
    OfferChainId INT IDENTITY(1,1) CONSTRAINT PK_OfferChain PRIMARY KEY,
    TenantId     INT NOT NULL CONSTRAINT FK_OfferChain_Tenant REFERENCES dbo.Tenant(TenantId),
    OfferId      INT NOT NULL,
    ChainId      INT NOT NULL,
    IsActive     BIT NOT NULL CONSTRAINT DF_OfferChain_IsActive DEFAULT 1,
    CreatedAtUtc DATETIME2 NOT NULL CONSTRAINT DF_OfferChain_At DEFAULT SYSUTCDATETIME(),
    CONSTRAINT FK_OfferChain_Offer FOREIGN KEY (OfferId, TenantId) REFERENCES dbo.Offer(OfferId, TenantId),
    CONSTRAINT FK_OfferChain_Chain FOREIGN KEY (ChainId, TenantId) REFERENCES dbo.ClientChain(ClientChainId, TenantId)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_OfferChain_Chain' AND object_id = OBJECT_ID('dbo.OfferChain'))
    EXEC(N'CREATE UNIQUE INDEX UX_OfferChain_Chain ON dbo.OfferChain(OfferId, ChainId) WHERE IsActive = 1;');
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_OfferChain_Chain' AND object_id = OBJECT_ID('dbo.OfferChain'))
    CREATE INDEX IX_OfferChain_Chain ON dbo.OfferChain(TenantId, ChainId);
GO
-- lista dedicada (precio especial) de un cliente o de una cadena
IF COL_LENGTH(N'dbo.PriceList', N'SpecialClientId') IS NULL
    ALTER TABLE dbo.PriceList ADD SpecialClientId INT NULL;
GO
IF COL_LENGTH(N'dbo.PriceList', N'SpecialChainId') IS NULL
    ALTER TABLE dbo.PriceList ADD SpecialChainId INT NULL;
GO
IF OBJECT_ID(N'dbo.FK_PriceList_SpecialClient', N'F') IS NULL
    EXEC(N'ALTER TABLE dbo.PriceList ADD CONSTRAINT FK_PriceList_SpecialClient FOREIGN KEY (SpecialClientId, TenantId) REFERENCES dbo.Client(ClientId, TenantId);');
GO
IF OBJECT_ID(N'dbo.FK_PriceList_SpecialChain', N'F') IS NULL
    EXEC(N'ALTER TABLE dbo.PriceList ADD CONSTRAINT FK_PriceList_SpecialChain FOREIGN KEY (SpecialChainId, TenantId) REFERENCES dbo.ClientChain(ClientChainId, TenantId);');
GO
IF OBJECT_ID(N'dbo.CK_PriceList_SpecialOwner', N'C') IS NULL
    EXEC(N'ALTER TABLE dbo.PriceList ADD CONSTRAINT CK_PriceList_SpecialOwner CHECK ((SpecialClientId IS NULL OR SpecialChainId IS NULL) AND ((SpecialClientId IS NULL AND SpecialChainId IS NULL) OR AppliesToAll = 0));');
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_PriceList_SpecialClient' AND object_id = OBJECT_ID('dbo.PriceList'))
    EXEC(N'CREATE UNIQUE INDEX UX_PriceList_SpecialClient ON dbo.PriceList(TenantId, SpecialClientId, ValidFrom, ValidTo) WHERE IsActive = 1 AND SpecialClientId IS NOT NULL;');
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_PriceList_SpecialChain' AND object_id = OBJECT_ID('dbo.PriceList'))
    EXEC(N'CREATE UNIQUE INDEX UX_PriceList_SpecialChain ON dbo.PriceList(TenantId, SpecialChainId, ValidFrom, ValidTo) WHERE IsActive = 1 AND SpecialChainId IS NOT NULL;');
GO
-- público de la oferta: ALL / INCLUDE / EXCLUDE
IF COL_LENGTH(N'dbo.Offer', N'AudienceMode') IS NULL
    ALTER TABLE dbo.Offer ADD AudienceMode NVARCHAR(10) NOT NULL CONSTRAINT DF_Offer_AudienceMode DEFAULT N'ALL';
GO
IF NOT EXISTS (SELECT 1 FROM dbo.AppliedMigration WHERE Code = 'L247_OFFER_AUDIENCE')
BEGIN
    -- las ofertas de clientes escogidos pasan a INCLUDE; las de todos se quedan en ALL
    EXEC(N'UPDATE dbo.Offer SET AudienceMode = N''INCLUDE'' WHERE AppliesToAll = 0 AND AudienceMode = N''ALL'';');
    INSERT INTO dbo.AppliedMigration (Code) VALUES ('L247_OFFER_AUDIENCE');
END
GO
IF OBJECT_ID(N'dbo.CK_Offer_AudienceMode', N'C') IS NULL
    EXEC(N'ALTER TABLE dbo.Offer ADD CONSTRAINT CK_Offer_AudienceMode CHECK ((AudienceMode = N''ALL'' AND AppliesToAll = 1) OR (AudienceMode IN (N''INCLUDE'', N''EXCLUDE'') AND AppliesToAll = 0));');
GO
-- copia del origen del precio en la línea de la orden de venta
IF COL_LENGTH(N'dbo.SalesOrderLine', N'PriceSource') IS NULL
    ALTER TABLE dbo.SalesOrderLine ADD PriceSource NVARCHAR(20) NULL;
GO
IF COL_LENGTH(N'dbo.SalesOrderLine', N'PriceListId') IS NULL
    ALTER TABLE dbo.SalesOrderLine ADD PriceListId INT NULL;
GO
IF COL_LENGTH(N'dbo.SalesOrderLine', N'OfferId') IS NULL
    ALTER TABLE dbo.SalesOrderLine ADD OfferId INT NULL;
GO
IF COL_LENGTH(N'dbo.SalesOrderLine', N'PriceChainId') IS NULL
    ALTER TABLE dbo.SalesOrderLine ADD PriceChainId INT NULL;
GO
IF COL_LENGTH(N'dbo.SalesOrderLine', N'ResolvedUnitPrice') IS NULL
    ALTER TABLE dbo.SalesOrderLine ADD ResolvedUnitPrice DECIMAL(18,4) NULL;
GO
IF OBJECT_ID(N'dbo.FK_SalesOrderLine_PriceList', N'F') IS NULL
    EXEC(N'ALTER TABLE dbo.SalesOrderLine ADD CONSTRAINT FK_SalesOrderLine_PriceList FOREIGN KEY (PriceListId, TenantId) REFERENCES dbo.PriceList(PriceListId, TenantId);');
GO
IF OBJECT_ID(N'dbo.FK_SalesOrderLine_Offer', N'F') IS NULL
    EXEC(N'ALTER TABLE dbo.SalesOrderLine ADD CONSTRAINT FK_SalesOrderLine_Offer FOREIGN KEY (OfferId, TenantId) REFERENCES dbo.Offer(OfferId, TenantId);');
GO
IF OBJECT_ID(N'dbo.FK_SalesOrderLine_PriceChain', N'F') IS NULL
    EXEC(N'ALTER TABLE dbo.SalesOrderLine ADD CONSTRAINT FK_SalesOrderLine_PriceChain FOREIGN KEY (PriceChainId, TenantId) REFERENCES dbo.ClientChain(ClientChainId, TenantId);');
GO
MERGE dbo.LookupCode AS t
USING (VALUES
    (N'SPECIAL_PRICE', N'{"es":"Precios especiales","en":"Special prices"}', 199)
) AS s (Code, LabelJson, Srt)
ON t.Entity = N'EntityType' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (N'EntityType', s.Code, s.LabelJson, s.Srt, 1, 1);
GO

/* ----------------------------------------------------------------------------
   2026-11-27 — Lote 248 (Lote D del plan docs/plan-rutas-cadenas-precios-ivu-modificaciones.md §3.3–3.4): documentos del cliente con vigencia, exención de IVU atada a
   su documento, exención de producto por temporada y avisos de vencimiento (docs/lote248-decisiones.md).
   - dbo.ClientDocument: DocumentNumber (60), ValidFrom/ValidTo (vigencia, bordes incluidos), UpdatedAtUtc/UpdatedBy y RowVersion. CK_ClientDocument_Dates («hasta» no
     antes de «desde»), UQ_ClientDocument_IdTenantClient (ClientDocumentId, TenantId, ClientId: destino de la FK compuesta de la exención) e IX_ClientDocument_ValidTo
     (filtrado, para la lista «Documentos por vencer» y el escaneo diario). Los documentos que ya existen quedan sin número ni fechas.
   - dbo.ClientTaxExemption.ClientDocumentId: el documento que respalda la exención, con FK_ClientTaxExemption_Document COMPUESTA (documento, compañía y cliente: no
     se puede atar el certificado de otro cliente ni de otra compañía) y UX_ClientTaxExemption_Document (un documento respalda a lo más UNA exención activa). Las
     exenciones que ya existen quedan con NULL («falta el documento») y siguen valiendo EXACTAMENTE igual: no cambia ningún monto (marca informativa
     L248_EXEMPTIONS_WITHOUT_DOCUMENT).
   - dbo.Tenant: DocExpiryThresholdDays ('30,15,5'), DocExpiryDailyAfterExpiry (0) y DocExpiryNotifyClient (0), con CK_Tenant_DocExpiryThresholdDays (solo dígitos,
     comas y el signo menos). Las compañías que ya existen toman los valores por omisión.
   - LookupCode ClientDocumentType: IVU_EXEMPTION_STATE, IVU_EXEMPTION_CITY e IVU_EXEMPTION_TOTAL con las marcas {"requiresValidTo":true,"isTax":true};
     RESELLER_CERTIFICATE gana {"requiresValidTo":false,"isTax":true} solo si su ExtraJson está vacío (nunca pisa un valor editado).
   - EntityType TAX_EXEMPTION_PERIOD (bitácora del período de exención por temporada, orden 200).
   - Tablas nuevas dbo.TaxExemptionPeriod (nombre, motivo, vigencia, alcance ALL/SELECTED, RowVersion), dbo.TaxExemptionPeriodProduct y
     dbo.TaxExemptionPeriodCategory, con FK COMPUESTAS por compañía al período, al producto (UQ_Product_IdTenant) y a la categoría (UQ_ProductCategory_IdTenant) y
     UX filtrados por IsActive = 1. Quitar un destino = IsActive 0, nunca DELETE.
   - CK_ClientNotificationSetting_Kind se amplía con DOCUMENT_EXPIRING y, de paso, con WH_RECEIVED y WH_DISPATCHED (los avisos de almacén del 2026-10-25, que el
     CHECK del Lote 98 nunca admitió). Las filas que ya existen cumplen el CHECK nuevo.
   - Sin permisos nuevos (clients.read/update/create_basic, tax.manage, sales.create/view, admin.tenant): nada que propagar a los roles ya clonados. Sin reglas de
     aviso sembradas ni filas de ScheduledJob (el ejecutor crea DOCUMENT_EXPIRY_SCAN por compañía con su horario por omisión).
   Solo AGREGA (y amplía un CHECK). Idempotente.
   ---------------------------------------------------------------------------- */
-- documentos del cliente: número y vigencia
IF COL_LENGTH(N'dbo.ClientDocument', N'DocumentNumber') IS NULL
    ALTER TABLE dbo.ClientDocument ADD DocumentNumber NVARCHAR(60) NULL;
GO
IF COL_LENGTH(N'dbo.ClientDocument', N'ValidFrom') IS NULL
    ALTER TABLE dbo.ClientDocument ADD ValidFrom DATE NULL;
GO
IF COL_LENGTH(N'dbo.ClientDocument', N'ValidTo') IS NULL
    ALTER TABLE dbo.ClientDocument ADD ValidTo DATE NULL;
GO
IF COL_LENGTH(N'dbo.ClientDocument', N'UpdatedAtUtc') IS NULL
    ALTER TABLE dbo.ClientDocument ADD UpdatedAtUtc DATETIME2 NULL;
GO
IF COL_LENGTH(N'dbo.ClientDocument', N'UpdatedBy') IS NULL
    ALTER TABLE dbo.ClientDocument ADD UpdatedBy INT NULL;
GO
IF COL_LENGTH(N'dbo.ClientDocument', N'RowVersion') IS NULL
    ALTER TABLE dbo.ClientDocument ADD RowVersion ROWVERSION NOT NULL;
GO
IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_ClientDocument_Dates' AND parent_object_id = OBJECT_ID('dbo.ClientDocument'))
    EXEC(N'ALTER TABLE dbo.ClientDocument ADD CONSTRAINT CK_ClientDocument_Dates CHECK (ValidTo IS NULL OR ValidFrom IS NULL OR ValidTo >= ValidFrom);');
GO
IF NOT EXISTS (SELECT 1 FROM sys.key_constraints WHERE name = 'UQ_ClientDocument_IdTenantClient' AND parent_object_id = OBJECT_ID('dbo.ClientDocument'))
    ALTER TABLE dbo.ClientDocument ADD CONSTRAINT UQ_ClientDocument_IdTenantClient UNIQUE (ClientDocumentId, TenantId, ClientId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_ClientDocument_ValidTo' AND object_id = OBJECT_ID('dbo.ClientDocument'))
    EXEC(N'CREATE INDEX IX_ClientDocument_ValidTo ON dbo.ClientDocument(TenantId, ValidTo) INCLUDE (ClientId, DocumentTypeLookupId) WHERE IsActive = 1 AND ValidTo IS NOT NULL;');
GO
-- exención de IVU atada a su documento (NULL = exención vieja «falta el documento»: la FK no se verifica con NULL y sigue valiendo)
IF COL_LENGTH(N'dbo.ClientTaxExemption', N'ClientDocumentId') IS NULL
    ALTER TABLE dbo.ClientTaxExemption ADD ClientDocumentId INT NULL;
GO
IF OBJECT_ID(N'dbo.FK_ClientTaxExemption_Document', N'F') IS NULL
    EXEC(N'ALTER TABLE dbo.ClientTaxExemption ADD CONSTRAINT FK_ClientTaxExemption_Document FOREIGN KEY (ClientDocumentId, TenantId, ClientId) REFERENCES dbo.ClientDocument(ClientDocumentId, TenantId, ClientId);');
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_ClientTaxExemption_Document' AND object_id = OBJECT_ID('dbo.ClientTaxExemption'))
    EXEC(N'CREATE UNIQUE INDEX UX_ClientTaxExemption_Document ON dbo.ClientTaxExemption(ClientDocumentId) WHERE ClientDocumentId IS NOT NULL AND IsActive = 1;');
GO
-- ajustes de los avisos de vencimiento de la compañía (mismo patrón que FleetDocWarnDays, Lote 168)
IF COL_LENGTH(N'dbo.Tenant', N'DocExpiryThresholdDays') IS NULL
    ALTER TABLE dbo.Tenant ADD DocExpiryThresholdDays NVARCHAR(60) NOT NULL CONSTRAINT DF_Tenant_DocExpiryThresholdDays DEFAULT N'30,15,5';
GO
IF COL_LENGTH(N'dbo.Tenant', N'DocExpiryDailyAfterExpiry') IS NULL
    ALTER TABLE dbo.Tenant ADD DocExpiryDailyAfterExpiry BIT NOT NULL CONSTRAINT DF_Tenant_DocExpiryDailyAfterExpiry DEFAULT 0;
GO
IF COL_LENGTH(N'dbo.Tenant', N'DocExpiryNotifyClient') IS NULL
    ALTER TABLE dbo.Tenant ADD DocExpiryNotifyClient BIT NOT NULL CONSTRAINT DF_Tenant_DocExpiryNotifyClient DEFAULT 0;
GO
IF OBJECT_ID(N'dbo.CK_Tenant_DocExpiryThresholdDays', N'C') IS NULL
    EXEC(N'ALTER TABLE dbo.Tenant ADD CONSTRAINT CK_Tenant_DocExpiryThresholdDays CHECK (DocExpiryThresholdDays NOT LIKE N''%[^0-9,-]%'');');
GO
-- tipos de documento del cliente: los certificados de exención de IVU y las marcas «lleva vigencia» / «es de impuestos»
MERGE dbo.LookupCode AS t
USING (VALUES
    (N'IVU_EXEMPTION_STATE',  N'{"es":"Certificado de exención de IVU estatal","en":"IVU exemption certificate (state)"}',                                  3, N'{"requiresValidTo":true,"isTax":true}'),
    (N'IVU_EXEMPTION_CITY',   N'{"es":"Certificado de exención de IVU municipal","en":"IVU exemption certificate (municipal)"}',                              4, N'{"requiresValidTo":true,"isTax":true}'),
    (N'IVU_EXEMPTION_TOTAL',  N'{"es":"Certificado de exención de IVU total (estatal y municipal)","en":"IVU exemption certificate (total: state and municipal)"}', 5, N'{"requiresValidTo":true,"isTax":true}'),
    (N'RESELLER_CERTIFICATE', N'{"es":"Certificado de revendedor","en":"Reseller certificate"}',                                                            2, N'{"requiresValidTo":false,"isTax":true}')
) AS s (Code, LabelJson, Srt, Extra)
ON t.Entity = N'ClientDocumentType' AND t.InternalCode = s.Code
WHEN MATCHED AND t.ExtraJson IS NULL AND t.InternalCode = N'RESELLER_CERTIFICATE' THEN
    UPDATE SET ExtraJson = s.Extra, UpdatedAtUtc = SYSUTCDATETIME()
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, ExtraJson, SortOrder, IsSystem, IsActive)
    VALUES (N'ClientDocumentType', s.Code, s.LabelJson, s.Extra, s.Srt, 1, 1);
GO
MERGE dbo.LookupCode AS t
USING (VALUES
    (N'TAX_EXEMPTION_PERIOD', N'{"es":"Período de exención de impuesto","en":"Tax exemption period"}', 200)
) AS s (Code, LabelJson, Srt)
ON t.Entity = N'EntityType' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (N'EntityType', s.Code, s.LabelJson, s.Srt, 1, 1);
GO
-- exención de producto por temporada
IF OBJECT_ID(N'dbo.TaxExemptionPeriod', N'U') IS NULL CREATE TABLE dbo.TaxExemptionPeriod (
    TaxExemptionPeriodId INT IDENTITY(1,1) CONSTRAINT PK_TaxExemptionPeriod PRIMARY KEY,
    PublicId             UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_TaxExemptionPeriod_PublicId DEFAULT NEWID(),
    TenantId             INT NOT NULL CONSTRAINT FK_TaxExemptionPeriod_Tenant REFERENCES dbo.Tenant(TenantId),
    Name                 NVARCHAR(100) NOT NULL,
    Reason               NVARCHAR(300) NOT NULL,
    ValidFrom            DATE NOT NULL,
    ValidTo              DATE NOT NULL,
    Scope                NVARCHAR(20) NOT NULL CONSTRAINT DF_TaxExemptionPeriod_Scope DEFAULT N'ALL',
    IsActive             BIT NOT NULL CONSTRAINT DF_TaxExemptionPeriod_IsActive DEFAULT 1,
    CreatedAtUtc         DATETIME2 NOT NULL CONSTRAINT DF_TaxExemptionPeriod_CreatedAtUtc DEFAULT SYSUTCDATETIME(),
    CreatedBy            INT NULL,
    UpdatedAtUtc         DATETIME2 NULL,
    UpdatedBy            INT NULL,
    RowVersion           ROWVERSION NOT NULL,
    CONSTRAINT UQ_TaxExemptionPeriod_IdTenant UNIQUE (TaxExemptionPeriodId, TenantId),
    CONSTRAINT CK_TaxExemptionPeriod_Dates CHECK (ValidTo >= ValidFrom),
    CONSTRAINT CK_TaxExemptionPeriod_Scope CHECK (Scope IN (N'ALL', N'SELECTED')),
    CONSTRAINT CK_TaxExemptionPeriod_Name CHECK (LEN(LTRIM(RTRIM(Name))) > 0),
    CONSTRAINT CK_TaxExemptionPeriod_Reason CHECK (LEN(LTRIM(RTRIM(Reason))) > 0)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_TaxExemptionPeriod_PublicId' AND object_id = OBJECT_ID('dbo.TaxExemptionPeriod'))
    CREATE UNIQUE INDEX UX_TaxExemptionPeriod_PublicId ON dbo.TaxExemptionPeriod(PublicId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_TaxExemptionPeriod_Dates' AND object_id = OBJECT_ID('dbo.TaxExemptionPeriod'))
    CREATE INDEX IX_TaxExemptionPeriod_Dates ON dbo.TaxExemptionPeriod(TenantId, ValidFrom, ValidTo) WHERE IsActive = 1;
GO
IF OBJECT_ID(N'dbo.TaxExemptionPeriodProduct', N'U') IS NULL CREATE TABLE dbo.TaxExemptionPeriodProduct (
    TaxExemptionPeriodProductId INT IDENTITY(1,1) CONSTRAINT PK_TaxExemptionPeriodProduct PRIMARY KEY,
    TenantId                    INT NOT NULL CONSTRAINT FK_TaxExemptionPeriodProduct_Tenant REFERENCES dbo.Tenant(TenantId),
    TaxExemptionPeriodId        INT NOT NULL,
    ProductId                   INT NOT NULL,
    IsActive                    BIT NOT NULL CONSTRAINT DF_TaxExemptionPeriodProduct_IsActive DEFAULT 1,
    CreatedAtUtc                DATETIME2 NOT NULL CONSTRAINT DF_TaxExemptionPeriodProduct_CreatedAtUtc DEFAULT SYSUTCDATETIME(),
    CreatedBy                   INT NULL,
    CONSTRAINT FK_TaxExemptionPeriodProduct_Period FOREIGN KEY (TaxExemptionPeriodId, TenantId) REFERENCES dbo.TaxExemptionPeriod(TaxExemptionPeriodId, TenantId),
    CONSTRAINT FK_TaxExemptionPeriodProduct_Product FOREIGN KEY (ProductId, TenantId) REFERENCES dbo.Product(ProductId, TenantId)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_TaxExemptionPeriodProduct' AND object_id = OBJECT_ID('dbo.TaxExemptionPeriodProduct'))
    CREATE UNIQUE INDEX UX_TaxExemptionPeriodProduct ON dbo.TaxExemptionPeriodProduct(TaxExemptionPeriodId, ProductId) WHERE IsActive = 1;
GO
IF OBJECT_ID(N'dbo.TaxExemptionPeriodCategory', N'U') IS NULL CREATE TABLE dbo.TaxExemptionPeriodCategory (
    TaxExemptionPeriodCategoryId INT IDENTITY(1,1) CONSTRAINT PK_TaxExemptionPeriodCategory PRIMARY KEY,
    TenantId                     INT NOT NULL CONSTRAINT FK_TaxExemptionPeriodCategory_Tenant REFERENCES dbo.Tenant(TenantId),
    TaxExemptionPeriodId         INT NOT NULL,
    ProductCategoryId            INT NOT NULL,
    IsActive                     BIT NOT NULL CONSTRAINT DF_TaxExemptionPeriodCategory_IsActive DEFAULT 1,
    CreatedAtUtc                 DATETIME2 NOT NULL CONSTRAINT DF_TaxExemptionPeriodCategory_CreatedAtUtc DEFAULT SYSUTCDATETIME(),
    CreatedBy                    INT NULL,
    CONSTRAINT FK_TaxExemptionPeriodCategory_Period FOREIGN KEY (TaxExemptionPeriodId, TenantId) REFERENCES dbo.TaxExemptionPeriod(TaxExemptionPeriodId, TenantId),
    CONSTRAINT FK_TaxExemptionPeriodCategory_Category FOREIGN KEY (ProductCategoryId, TenantId) REFERENCES dbo.ProductCategory(ProductCategoryId, TenantId)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_TaxExemptionPeriodCategory' AND object_id = OBJECT_ID('dbo.TaxExemptionPeriodCategory'))
    CREATE UNIQUE INDEX UX_TaxExemptionPeriodCategory ON dbo.TaxExemptionPeriodCategory(TaxExemptionPeriodId, ProductCategoryId) WHERE IsActive = 1;
GO
-- avisos al cliente: el CHECK de la clase admite DOCUMENT_EXPIRING (y los de almacén WH_RECEIVED / WH_DISPATCHED que le faltaban)
IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_ClientNotificationSetting_Kind' AND parent_object_id = OBJECT_ID('dbo.ClientNotificationSetting')
           AND (definition NOT LIKE '%DOCUMENT_EXPIRING%' OR definition NOT LIKE '%WH_RECEIVED%' OR definition NOT LIKE '%WH_DISPATCHED%'))
    ALTER TABLE dbo.ClientNotificationSetting DROP CONSTRAINT CK_ClientNotificationSetting_Kind;
GO
IF OBJECT_ID(N'dbo.ClientNotificationSetting', N'U') IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_ClientNotificationSetting_Kind' AND parent_object_id = OBJECT_ID('dbo.ClientNotificationSetting'))
    ALTER TABLE dbo.ClientNotificationSetting ADD CONSTRAINT CK_ClientNotificationSetting_Kind
        CHECK (Kind IN ('PICKED_UP','OUT_FOR_DELIVERY','DELIVERED','WH_RECEIVED','WH_DISPATCHED','COD_PROCESSED','INVOICE_ISSUED','DOCUMENT_EXPIRING'));
GO
-- marca informativa: cuántas exenciones activas quedan «falta el documento» (no cambia ningún dato ni ningún monto)
IF NOT EXISTS (SELECT 1 FROM dbo.AppliedMigration WHERE Code = 'L248_EXEMPTIONS_WITHOUT_DOCUMENT')
BEGIN
    DECLARE @n INT = (SELECT COUNT(*) FROM dbo.ClientTaxExemption WHERE IsActive = 1 AND ClientDocumentId IS NULL);
    PRINT CONCAT(N'Lote 248: ', @n, N' exenciones activas quedan marcadas «falta el documento»; siguen valiendo hasta su «hasta» y salen en «Documentos por vencer».');
    INSERT INTO dbo.AppliedMigration (Code) VALUES ('L248_EXEMPTIONS_WITHOUT_DOCUMENT');
END
GO

/* ----------------------------------------------------------------------------
   2026-11-27 — Lote 249: Edición de la orden de venta con autorización (Lote E del plan docs/plan-rutas-cadenas-precios-ivu-modificaciones.md §3.5) (docs/lote249-decisiones.md).
   - dbo.SalesOrder: UQ_SalesOrder_IdTenant (SalesOrderId, TenantId), destino de las FK compuestas; ParentSalesOrderId (la orden de la que esta es la ADICIÓN) con
     FK_SalesOrder_Parent COMPUESTA, CK_SalesOrder_ParentNotSelf e IX_SalesOrder_Parent (filtrado). Las órdenes que ya existen quedan en NULL.
   - dbo.SalesOrderLine, IVU manual de la línea: TaxReason (30; compartida con el Lote D: solo si falta), TaxOverrideNote (250), TaxComputedRatePct,
     TaxComputedAmount, TaxOverrideBy y TaxOverrideAtUtc, con CK_SalesOrderLine_TaxOverride (con MANUAL_OVERRIDE se exigen la nota y lo que daba el cálculo).
     Las líneas que ya existen quedan sin IVU manual.
   - CK_SalesOrderLine_Qty se RELAJA para la línea quitada por una modificación: QtyOrdered = 0 solo si la línea está cerrada (IsClosed = 1) y sin reservado,
     backorder ni despachado. Los datos de hoy cumplen la nueva (es más amplia).
   - CK_Tenant_SalesBillingTrigger se AMPLÍA con ON_REQUEST (se factura cuando el usuario lo decida, después de solicitada la orden; respuesta de Luis
     2026-11-26). Las compañías que ya existen siguen con su valor.
   - dbo.Tenant: SalesChangeApprovalMode ('NONE' por omisión | 'ALWAYS' | 'ABOVE_AMOUNT'), SalesChangeApprovalAmount y SalesChangeAttachmentRequired (0), con
     CK_Tenant_SalesChangeApproval. dbo.Client: las mismas tres columnas, NULL = hereda de la compañía, con CK_Client_SalesChangeApproval.
   - Dominio de estatus SalesOrderChangeStatus: PENDING_APPROVAL (inicial) → APPLIED; REJECTED y WITHDRAWN (terminales) solo desde PENDING_APPROVAL
     (StatusLateralEntry de omisión). Dominio de catálogo SalesChangeChannel (PHONE, EMAIL, IN_PERSON, MESSAGE): cómo autorizó el cliente.
   - EntityType SALES_ORDER_CHANGE (bitácora y fuente de datos «Modificaciones de órdenes de venta», orden 201).
   - Tabla nueva dbo.SalesOrderChange (la modificación: quién la registró, quién autorizó del cliente y cómo, la foto antes y después, los efectos, los
     totales y la segunda aprobación), con FK COMPUESTAS a la orden y a la adición, UX_SalesOrderChange_Pending (UNA sola pendiente por orden, garantizada
     en la base) y UX_SalesOrderChange_Attachment (un adjunto respalda una sola modificación).
   - Permisos sales.modify, sales.tax, sales.modify.approve (BILLING) y warehouse.reopen-pack (WAREHOUSE), propagados UNA vez (marca L249_SALES_CHANGE_PERMS)
     a los roles YA clonados: sales.modify a TenantAdmin, SalesSupervisor y SalesOffice; sales.tax y sales.modify.approve a TenantAdmin y SalesSupervisor;
     warehouse.reopen-pack a TenantAdmin. Las plantillas las pone el sembrador desde PermissionCatalog.
   - Sin migración de datos. Unir al envío de la orden y la reversa mínima usan PickGroup, que ya existe.
   Solo AGREGA (y relaja o amplía dos CHECK). Idempotente.
   ---------------------------------------------------------------------------- */
-- la orden de venta como destino de las FK compuestas y la orden madre de una adición
IF NOT EXISTS (SELECT 1 FROM sys.key_constraints WHERE name = 'UQ_SalesOrder_IdTenant' AND parent_object_id = OBJECT_ID('dbo.SalesOrder'))
    ALTER TABLE dbo.SalesOrder ADD CONSTRAINT UQ_SalesOrder_IdTenant UNIQUE (SalesOrderId, TenantId);
GO
IF COL_LENGTH(N'dbo.SalesOrder', N'ParentSalesOrderId') IS NULL
    ALTER TABLE dbo.SalesOrder ADD ParentSalesOrderId INT NULL;
GO
IF OBJECT_ID(N'dbo.FK_SalesOrder_Parent', N'F') IS NULL
    EXEC(N'ALTER TABLE dbo.SalesOrder ADD CONSTRAINT FK_SalesOrder_Parent FOREIGN KEY (ParentSalesOrderId, TenantId) REFERENCES dbo.SalesOrder(SalesOrderId, TenantId);');
GO
IF OBJECT_ID(N'dbo.CK_SalesOrder_ParentNotSelf', N'C') IS NULL
    EXEC(N'ALTER TABLE dbo.SalesOrder ADD CONSTRAINT CK_SalesOrder_ParentNotSelf CHECK (ParentSalesOrderId IS NULL OR ParentSalesOrderId <> SalesOrderId);');
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_SalesOrder_Parent' AND object_id = OBJECT_ID('dbo.SalesOrder'))
    EXEC(N'CREATE INDEX IX_SalesOrder_Parent ON dbo.SalesOrder(TenantId, ParentSalesOrderId) WHERE ParentSalesOrderId IS NOT NULL;');
GO
-- IVU manual de la línea (TaxReason la comparte el Lote D: si ya existe, no se toca)
IF COL_LENGTH(N'dbo.SalesOrderLine', N'TaxReason') IS NULL
    ALTER TABLE dbo.SalesOrderLine ADD TaxReason NVARCHAR(30) NULL;
GO
IF COL_LENGTH(N'dbo.SalesOrderLine', N'TaxOverrideNote') IS NULL
    ALTER TABLE dbo.SalesOrderLine ADD TaxOverrideNote NVARCHAR(250) NULL;
GO
IF COL_LENGTH(N'dbo.SalesOrderLine', N'TaxComputedRatePct') IS NULL
    ALTER TABLE dbo.SalesOrderLine ADD TaxComputedRatePct DECIMAL(9,4) NULL;
GO
IF COL_LENGTH(N'dbo.SalesOrderLine', N'TaxComputedAmount') IS NULL
    ALTER TABLE dbo.SalesOrderLine ADD TaxComputedAmount DECIMAL(18,4) NULL;
GO
IF COL_LENGTH(N'dbo.SalesOrderLine', N'TaxOverrideBy') IS NULL
    ALTER TABLE dbo.SalesOrderLine ADD TaxOverrideBy INT NULL;
GO
IF COL_LENGTH(N'dbo.SalesOrderLine', N'TaxOverrideAtUtc') IS NULL
    ALTER TABLE dbo.SalesOrderLine ADD TaxOverrideAtUtc DATETIME2 NULL;
GO
IF OBJECT_ID(N'dbo.CK_SalesOrderLine_TaxOverride', N'C') IS NULL
    EXEC(N'ALTER TABLE dbo.SalesOrderLine ADD CONSTRAINT CK_SalesOrderLine_TaxOverride CHECK (TaxReason IS NULL OR TaxReason <> N''MANUAL_OVERRIDE'' OR (TaxOverrideNote IS NOT NULL AND TaxComputedRatePct IS NOT NULL AND TaxComputedAmount IS NOT NULL));');
GO
-- la línea quitada por una modificación queda en 0, cerrada y sin reservado, backorder ni despachado (el CHECK de antes exigía QtyOrdered > 0)
IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_SalesOrderLine_Qty' AND parent_object_id = OBJECT_ID('dbo.SalesOrderLine')
           AND definition NOT LIKE '%IsClosed%')
    ALTER TABLE dbo.SalesOrderLine DROP CONSTRAINT CK_SalesOrderLine_Qty;
GO
IF OBJECT_ID(N'dbo.SalesOrderLine', N'U') IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_SalesOrderLine_Qty' AND parent_object_id = OBJECT_ID('dbo.SalesOrderLine'))
    ALTER TABLE dbo.SalesOrderLine ADD CONSTRAINT CK_SalesOrderLine_Qty
        CHECK ((QtyOrdered > 0 OR (QtyOrdered = 0 AND IsClosed = 1 AND QtyReserved = 0 AND QtyBackordered = 0 AND QtyShipped = 0))
               AND QtyReserved >= 0 AND QtyBackordered >= 0 AND QtyShipped >= 0);
GO
-- facturación de las órdenes de venta: ON_REQUEST (cuando el usuario lo decida) además de ON_DISPATCH y ON_DELIVERY
IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_Tenant_SalesBillingTrigger' AND parent_object_id = OBJECT_ID('dbo.Tenant')
           AND definition NOT LIKE '%ON_REQUEST%')
    ALTER TABLE dbo.Tenant DROP CONSTRAINT CK_Tenant_SalesBillingTrigger;
GO
IF COL_LENGTH(N'dbo.Tenant', N'SalesBillingTrigger') IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_Tenant_SalesBillingTrigger' AND parent_object_id = OBJECT_ID('dbo.Tenant'))
    EXEC(N'ALTER TABLE dbo.Tenant ADD CONSTRAINT CK_Tenant_SalesBillingTrigger CHECK (SalesBillingTrigger IN (''ON_DISPATCH'',''ON_DELIVERY'',''ON_REQUEST''));');
GO
-- segunda aprobación de las modificaciones: ajustes de la compañía y del cliente (NULL en el cliente = hereda)
IF COL_LENGTH(N'dbo.Tenant', N'SalesChangeApprovalMode') IS NULL
    ALTER TABLE dbo.Tenant ADD SalesChangeApprovalMode NVARCHAR(12) NOT NULL CONSTRAINT DF_Tenant_SalesChangeApprovalMode DEFAULT N'NONE';
GO
IF COL_LENGTH(N'dbo.Tenant', N'SalesChangeApprovalAmount') IS NULL
    ALTER TABLE dbo.Tenant ADD SalesChangeApprovalAmount DECIMAL(18,2) NULL;
GO
IF COL_LENGTH(N'dbo.Tenant', N'SalesChangeAttachmentRequired') IS NULL
    ALTER TABLE dbo.Tenant ADD SalesChangeAttachmentRequired BIT NOT NULL CONSTRAINT DF_Tenant_SalesChangeAttachmentRequired DEFAULT 0;
GO
IF OBJECT_ID(N'dbo.CK_Tenant_SalesChangeApproval', N'C') IS NULL
    EXEC(N'ALTER TABLE dbo.Tenant ADD CONSTRAINT CK_Tenant_SalesChangeApproval CHECK (SalesChangeApprovalMode IN (N''NONE'',N''ALWAYS'',N''ABOVE_AMOUNT'') AND (SalesChangeApprovalMode <> N''ABOVE_AMOUNT'' OR ISNULL(SalesChangeApprovalAmount, 0) > 0));');
GO
-- reparación: una base que ya corrió la versión anterior de esta sección conserva el CHECK sin ISNULL (NULL > 0 es UNKNOWN y pasa)
IF OBJECT_ID(N'dbo.CK_Tenant_SalesChangeApproval', N'C') IS NOT NULL AND (SELECT definition FROM sys.check_constraints WHERE name = N'CK_Tenant_SalesChangeApproval' AND parent_object_id = OBJECT_ID(N'dbo.Tenant')) NOT LIKE N'%isnull%'
BEGIN
    ALTER TABLE dbo.Tenant DROP CONSTRAINT CK_Tenant_SalesChangeApproval;
    EXEC(N'ALTER TABLE dbo.Tenant ADD CONSTRAINT CK_Tenant_SalesChangeApproval CHECK (SalesChangeApprovalMode IN (N''NONE'',N''ALWAYS'',N''ABOVE_AMOUNT'') AND (SalesChangeApprovalMode <> N''ABOVE_AMOUNT'' OR ISNULL(SalesChangeApprovalAmount, 0) > 0));');
END
GO
IF COL_LENGTH(N'dbo.Client', N'SalesChangeApprovalMode') IS NULL
    ALTER TABLE dbo.Client ADD SalesChangeApprovalMode NVARCHAR(12) NULL;
GO
IF COL_LENGTH(N'dbo.Client', N'SalesChangeApprovalAmount') IS NULL
    ALTER TABLE dbo.Client ADD SalesChangeApprovalAmount DECIMAL(18,2) NULL;
GO
IF COL_LENGTH(N'dbo.Client', N'SalesChangeAttachmentRequired') IS NULL
    ALTER TABLE dbo.Client ADD SalesChangeAttachmentRequired BIT NULL;
GO
IF OBJECT_ID(N'dbo.CK_Client_SalesChangeApproval', N'C') IS NULL
    EXEC(N'ALTER TABLE dbo.Client ADD CONSTRAINT CK_Client_SalesChangeApproval CHECK (SalesChangeApprovalMode IS NULL OR (SalesChangeApprovalMode IN (N''NONE'',N''ALWAYS'',N''ABOVE_AMOUNT'') AND (SalesChangeApprovalMode <> N''ABOVE_AMOUNT'' OR ISNULL(SalesChangeApprovalAmount, 0) > 0)));');
GO
-- reparación: una base que ya corrió la versión anterior de esta sección conserva el CHECK sin ISNULL (NULL > 0 es UNKNOWN y pasa)
IF OBJECT_ID(N'dbo.CK_Client_SalesChangeApproval', N'C') IS NOT NULL AND (SELECT definition FROM sys.check_constraints WHERE name = N'CK_Client_SalesChangeApproval' AND parent_object_id = OBJECT_ID(N'dbo.Client')) NOT LIKE N'%isnull%'
BEGIN
    ALTER TABLE dbo.Client DROP CONSTRAINT CK_Client_SalesChangeApproval;
    EXEC(N'ALTER TABLE dbo.Client ADD CONSTRAINT CK_Client_SalesChangeApproval CHECK (SalesChangeApprovalMode IS NULL OR (SalesChangeApprovalMode IN (N''NONE'',N''ALWAYS'',N''ABOVE_AMOUNT'') AND (SalesChangeApprovalMode <> N''ABOVE_AMOUNT'' OR ISNULL(SalesChangeApprovalAmount, 0) > 0)));');
END
GO
-- dominio de estatus de la modificación y sus estatus
MERGE dbo.CatalogDomain AS t
USING (SELECT N'SalesOrderChangeStatus' AS DomainKey) AS s ON t.DomainKey = s.DomainKey
WHEN NOT MATCHED THEN
    INSERT (DomainKey, Scope, LabelJson, IsSystem, IsActive)
    VALUES (N'SalesOrderChangeStatus', 2, N'{"es":"Estatus de la modificación de orden de venta","en":"Sales order change status"}', 1, 1);
GO
MERGE dbo.StatusCode AS t
USING (
    SELECT v.Code, v.LabelJson, v.Color, v.Srt, v.Init, k.LookupCodeId AS StageKindLookupId
    FROM (VALUES
        (N'PENDING_APPROVAL', N'{"es":"Pendiente de aprobar","en":"Pending approval"}', '#F59E0B', 1, 1, 'PIPELINE'),
        (N'APPLIED',          N'{"es":"Aplicada","en":"Applied"}',                     '#10B981', 2, 0, 'TERMINAL'),
        (N'REJECTED',         N'{"es":"Rechazada","en":"Rejected"}',                   '#EF4444', 3, 0, 'TERMINAL'),
        (N'WITHDRAWN',        N'{"es":"Retirada","en":"Withdrawn"}',                   '#6B7280', 4, 0, 'TERMINAL')
    ) AS v (Code, LabelJson, Color, Srt, Init, Kind)
    JOIN dbo.LookupCode k ON k.Entity = N'StageKind' AND k.InternalCode = v.Kind
) AS s
ON t.Entity = N'SalesOrderChangeStatus' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, ColorHex, SortOrder, StageKindLookupId, IsInitial, IsActive)
    VALUES (N'SalesOrderChangeStatus', s.Code, s.LabelJson, s.Color, s.Srt, s.StageKindLookupId, s.Init, 1);
GO
-- canal por el que autorizó el cliente
MERGE dbo.CatalogDomain AS t
USING (VALUES
    (N'SalesChangeChannel', N'{"es":"Canal de autorización de la modificación","en":"Sales change authorization channel"}')
) AS s (DomainKey, LabelJson) ON t.DomainKey = s.DomainKey
WHEN NOT MATCHED THEN
    INSERT (DomainKey, Scope, LabelJson, IsSystem, IsActive)
    VALUES (s.DomainKey, 1, s.LabelJson, 1, 1);
GO
MERGE dbo.LookupCode AS t
USING (VALUES
    (N'PHONE',     N'{"es":"Por teléfono","en":"By phone"}',   10),
    (N'EMAIL',     N'{"es":"Por correo","en":"By email"}',     20),
    (N'IN_PERSON', N'{"es":"En persona","en":"In person"}',    30),
    (N'MESSAGE',   N'{"es":"Por mensaje","en":"By message"}',  40)
) AS s (Code, LabelJson, Srt)
ON t.Entity = N'SalesChangeChannel' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (N'SalesChangeChannel', s.Code, s.LabelJson, s.Srt, 1, 1);
GO
MERGE dbo.LookupCode AS t
USING (VALUES
    (N'SALES_ORDER_CHANGE', N'{"es":"Modificación de orden de venta","en":"Sales order change"}', 201)
) AS s (Code, LabelJson, Srt)
ON t.Entity = N'EntityType' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (N'EntityType', s.Code, s.LabelJson, s.Srt, 1, 1);
GO
-- Rechazada y Retirada solo desde Pendiente de aprobar (regla de omisión; la compañía la puede pisar)
MERGE dbo.StatusLateralEntry AS t
USING (
    SELECT et.LookupCodeId AS EntityTypeLookupId, lat.StatusCodeId AS LateralStatusCodeId, frm.StatusCodeId AS FromStatusCodeId
    FROM dbo.LookupCode et
    CROSS JOIN dbo.StatusCode lat
    CROSS JOIN dbo.StatusCode frm
    WHERE et.Entity = N'EntityType' AND et.InternalCode = N'SALES_ORDER_CHANGE'
      AND lat.Entity = N'SalesOrderChangeStatus' AND lat.InternalCode IN (N'REJECTED', N'WITHDRAWN')
      AND frm.Entity = N'SalesOrderChangeStatus' AND frm.InternalCode = N'PENDING_APPROVAL'
) AS s
ON t.TenantId IS NULL AND t.EntityTypeLookupId = s.EntityTypeLookupId AND t.LateralStatusCodeId = s.LateralStatusCodeId AND t.FromStatusCodeId = s.FromStatusCodeId
WHEN NOT MATCHED THEN
    INSERT (TenantId, EntityTypeLookupId, LateralStatusCodeId, FromStatusCodeId, IsAllowed)
    VALUES (NULL, s.EntityTypeLookupId, s.LateralStatusCodeId, s.FromStatusCodeId, 1);
GO
-- la modificación de la orden de venta
IF OBJECT_ID(N'dbo.SalesOrderChange', N'U') IS NULL CREATE TABLE dbo.SalesOrderChange (
    SalesOrderChangeId            INT IDENTITY(1,1) CONSTRAINT PK_SalesOrderChange PRIMARY KEY,
    PublicId                      UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_SalesOrderChange_PublicId DEFAULT NEWID(),
    TenantId                      INT NOT NULL CONSTRAINT FK_SalesOrderChange_Tenant REFERENCES dbo.Tenant(TenantId),
    SalesOrderId                  INT NOT NULL,
    ChangeNo                      INT NOT NULL,
    Kind                          NVARCHAR(10) NOT NULL,
    StatusCodeId                  INT NOT NULL CONSTRAINT FK_SalesOrderChange_Status REFERENCES dbo.StatusCode(StatusCodeId),
    IsPending                     BIT NOT NULL CONSTRAINT DF_SalesOrderChange_IsPending DEFAULT 0,
    RegisteredBy                  INT NOT NULL,
    RegisteredAtUtc               DATETIME2 NOT NULL,
    AuthorizedByName              NVARCHAR(150) NOT NULL,
    AuthorizedByTitle             NVARCHAR(100) NULL,
    AuthorizedByContactId         INT NULL CONSTRAINT FK_SalesOrderChange_Contact REFERENCES dbo.ClientContact(ClientContactId),
    AuthorizationChannelLookupId  INT NOT NULL CONSTRAINT FK_SalesOrderChange_Channel REFERENCES dbo.LookupCode(LookupCodeId),
    AuthorizedAtUtc               DATETIME2 NOT NULL,
    Reason                        NVARCHAR(500) NOT NULL,
    AttachmentFileId              INT NULL CONSTRAINT FK_SalesOrderChange_Attachment REFERENCES dbo.StoredFile(StoredFileId),
    RequestJson                   NVARCHAR(MAX) NOT NULL,
    BeforeJson                    NVARCHAR(MAX) NOT NULL,
    AfterJson                     NVARCHAR(MAX) NOT NULL,
    EffectsJson                   NVARCHAR(MAX) NULL,
    Summary                       NVARCHAR(500) NULL,
    TotalBefore                   DECIMAL(18,2) NOT NULL,
    TotalAfter                    DECIMAL(18,2) NOT NULL,
    TotalDelta                    DECIMAL(18,2) NOT NULL,
    LinesAdded                    INT NOT NULL CONSTRAINT DF_SalesOrderChange_LinesAdded DEFAULT 0,
    LinesRemoved                  INT NOT NULL CONSTRAINT DF_SalesOrderChange_LinesRemoved DEFAULT 0,
    LinesChanged                  INT NOT NULL CONSTRAINT DF_SalesOrderChange_LinesChanged DEFAULT 0,
    ReversedBatchCount            INT NOT NULL CONSTRAINT DF_SalesOrderChange_ReversedBatchCount DEFAULT 0,
    HasPriceChange                BIT NOT NULL CONSTRAINT DF_SalesOrderChange_HasPriceChange DEFAULT 0,
    HasTaxOverride                BIT NOT NULL CONSTRAINT DF_SalesOrderChange_HasTaxOverride DEFAULT 0,
    HasTermsChange                BIT NOT NULL CONSTRAINT DF_SalesOrderChange_HasTermsChange DEFAULT 0,
    ReopenedPack                  BIT NOT NULL CONSTRAINT DF_SalesOrderChange_ReopenedPack DEFAULT 0,
    CreditOverride                BIT NOT NULL CONSTRAINT DF_SalesOrderChange_CreditOverride DEFAULT 0,
    RequiresApproval              BIT NOT NULL CONSTRAINT DF_SalesOrderChange_RequiresApproval DEFAULT 0,
    ApprovalRule                  NVARCHAR(12) NULL,
    BaseFingerprint               CHAR(64) NOT NULL,
    DecidedBy                     INT NULL,
    DecidedAtUtc                  DATETIME2 NULL,
    DecisionNote                  NVARCHAR(500) NULL,
    AppliedAtUtc                  DATETIME2 NULL,
    AdditionSalesOrderId          INT NULL,
    CreatedAtUtc                  DATETIME2 NOT NULL CONSTRAINT DF_SalesOrderChange_CreatedAtUtc DEFAULT SYSUTCDATETIME(),
    CreatedBy                     INT NULL,
    UpdatedAtUtc                  DATETIME2 NULL,
    UpdatedBy                     INT NULL,
    RowVersion                    ROWVERSION NOT NULL,
    CONSTRAINT FK_SalesOrderChange_Order FOREIGN KEY (SalesOrderId, TenantId) REFERENCES dbo.SalesOrder(SalesOrderId, TenantId),
    CONSTRAINT FK_SalesOrderChange_Addition FOREIGN KEY (AdditionSalesOrderId, TenantId) REFERENCES dbo.SalesOrder(SalesOrderId, TenantId),
    CONSTRAINT CK_SalesOrderChange_Kind CHECK (Kind IN (N'MODIFY', N'ADDITION')),
    CONSTRAINT CK_SalesOrderChange_Addition CHECK (Kind = N'ADDITION' OR AdditionSalesOrderId IS NULL),
    CONSTRAINT CK_SalesOrderChange_Text CHECK (LEN(LTRIM(RTRIM(AuthorizedByName))) > 0 AND LEN(LTRIM(RTRIM(Reason))) > 0),
    CONSTRAINT UQ_SalesOrderChange_No UNIQUE (SalesOrderId, ChangeNo)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_SalesOrderChange_PublicId' AND object_id = OBJECT_ID('dbo.SalesOrderChange'))
    CREATE UNIQUE INDEX UX_SalesOrderChange_PublicId ON dbo.SalesOrderChange(PublicId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_SalesOrderChange_Pending' AND object_id = OBJECT_ID('dbo.SalesOrderChange'))
    EXEC(N'CREATE UNIQUE INDEX UX_SalesOrderChange_Pending ON dbo.SalesOrderChange(SalesOrderId) WHERE IsPending = 1;');
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_SalesOrderChange_PendingTenant' AND object_id = OBJECT_ID('dbo.SalesOrderChange'))
    EXEC(N'CREATE INDEX IX_SalesOrderChange_PendingTenant ON dbo.SalesOrderChange(TenantId, RegisteredAtUtc) WHERE IsPending = 1;');
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_SalesOrderChange_Registered' AND object_id = OBJECT_ID('dbo.SalesOrderChange'))
    CREATE INDEX IX_SalesOrderChange_Registered ON dbo.SalesOrderChange(TenantId, RegisteredAtUtc);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_SalesOrderChange_Attachment' AND object_id = OBJECT_ID('dbo.SalesOrderChange'))
    EXEC(N'CREATE UNIQUE INDEX UX_SalesOrderChange_Attachment ON dbo.SalesOrderChange(AttachmentFileId) WHERE AttachmentFileId IS NOT NULL;');
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_SalesOrderChange_Addition' AND object_id = OBJECT_ID('dbo.SalesOrderChange'))
    EXEC(N'CREATE INDEX IX_SalesOrderChange_Addition ON dbo.SalesOrderChange(AdditionSalesOrderId) WHERE AdditionSalesOrderId IS NOT NULL;');
GO
-- permisos nuevos
IF NOT EXISTS (SELECT 1 FROM dbo.Permission WHERE Code = 'sales.modify')
    INSERT INTO dbo.Permission (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES ('sales.modify', (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'BILLING'),
            N'{"es":"Modificar órdenes de venta ya solicitadas (con quién autorizó y cómo)","en":"Modify requested sales orders (with who authorized and how)"}', 1);
GO
IF NOT EXISTS (SELECT 1 FROM dbo.Permission WHERE Code = 'sales.tax')
    INSERT INTO dbo.Permission (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES ('sales.tax', (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'BILLING'),
            N'{"es":"Cambiar el impuesto de una línea de venta (con motivo)","en":"Change the tax of a sales line (with a reason)"}', 1);
GO
IF NOT EXISTS (SELECT 1 FROM dbo.Permission WHERE Code = 'sales.modify.approve')
    INSERT INTO dbo.Permission (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES ('sales.modify.approve', (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'BILLING'),
            N'{"es":"Dar la segunda aprobación a modificaciones de órdenes de venta","en":"Give the second approval to sales order changes"}', 1);
GO
IF NOT EXISTS (SELECT 1 FROM dbo.Permission WHERE Code = 'warehouse.reopen-pack')
    INSERT INTO dbo.Permission (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES ('warehouse.reopen-pack', (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'WAREHOUSE'),
            N'{"es":"Reabrir un empaque (anula su envío en la etapa inicial)","en":"Reopen a pack (voids its shipment in the initial stage)"}', 1);
GO
IF NOT EXISTS (SELECT 1 FROM dbo.AppliedMigration WHERE Code = 'L249_SALES_CHANGE_PERMS')
BEGIN
    -- a los roles YA clonados de cada compañía (solo agrega, nunca quita)
    INSERT INTO dbo.RolePermission (RoleId, PermissionId)
    SELECT DISTINCT r.RoleId, pm.PermissionId
    FROM (VALUES
        ('sales.modify',          'TenantAdmin'),
        ('sales.modify',          'SalesSupervisor'),
        ('sales.modify',          'SalesOffice'),
        ('sales.tax',             'TenantAdmin'),
        ('sales.tax',             'SalesSupervisor'),
        ('sales.modify.approve',  'TenantAdmin'),
        ('sales.modify.approve',  'SalesSupervisor'),
        ('warehouse.reopen-pack', 'TenantAdmin')
    ) AS g (Code, RoleName)
    JOIN dbo.Permission pm ON pm.Code = g.Code
    JOIN dbo.Role r ON r.Name = g.RoleName
    WHERE r.IsActive = 1 AND r.TenantId IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM dbo.RolePermission x WHERE x.RoleId = r.RoleId AND x.PermissionId = pm.PermissionId);
    INSERT INTO dbo.AppliedMigration (Code) VALUES ('L249_SALES_CHANGE_PERMS');
END
GO

/* ----------------------------------------------------------------------------
   2026-12-01 — Plantillas de los roles de ventas (Sales, SalesSupervisor, SalesOffice) desde el SQL.
   Hasta hoy solo las creaba el API al arrancar (PermissionSeeder, con PermissionCatalog.RoleTemplates): una base recién restaurada y actualizada con
   db-update no las tenía hasta que el API arrancaba. Aquí se crean si faltan, con el mismo nombre, descripción y permisos de PermissionCatalog.
   Idempotente: la plantilla que ya existe no se toca; a sus permisos solo se les AGREGA lo que falte, nunca se quita. No clona nada a las compañías.
   ---------------------------------------------------------------------------- */
INSERT INTO dbo.Role (TenantId, Name, DescriptionJson, IsSystem, IsActive)
SELECT NULL, t.Name, t.DescriptionJson, 1, 1
FROM (VALUES
    (N'Sales',           N'{"es":"Ventas","en":"Sales"}'),
    (N'SalesSupervisor', N'{"es":"Supervisor de ventas","en":"Sales supervisor"}'),
    (N'SalesOffice',     N'{"es":"Oficina de ventas","en":"Sales office"}')
) AS t (Name, DescriptionJson)
WHERE NOT EXISTS (SELECT 1 FROM dbo.Role r WHERE r.TenantId IS NULL AND r.Name = t.Name);
GO
INSERT INTO dbo.RolePermission (RoleId, PermissionId)
SELECT r.RoleId, pm.PermissionId
FROM (VALUES
    ('Sales', 'sales.view'), ('Sales', 'sales.create'), ('Sales', 'sales.cancel'), ('Sales', 'sales.return'),
    ('Sales', 'inventory.view'), ('Sales', 'clients.read'), ('Sales', 'clients.create_basic'), ('Sales', 'pulse.sales'),
    ('SalesSupervisor', 'sales.pricelist'), ('SalesSupervisor', 'sales.approve_client'), ('SalesSupervisor', 'sales.view'),
    ('SalesSupervisor', 'clients.read'), ('SalesSupervisor', 'clients.update'), ('SalesSupervisor', 'pulse.sales'),
    ('SalesSupervisor', 'sales.analysis.view'), ('SalesSupervisor', 'sales.analysis.manage'), ('SalesSupervisor', 'sales.chain'),
    ('SalesSupervisor', 'sales.modify'), ('SalesSupervisor', 'sales.tax'), ('SalesSupervisor', 'sales.modify.approve'),
    ('SalesOffice', 'sales.view'), ('SalesOffice', 'sales.create'), ('SalesOffice', 'pulse.sales'),
    ('SalesOffice', 'sales.quickbooks.view'), ('SalesOffice', 'sales.quickbooks.mark'), ('SalesOffice', 'sales.quickbooks.export'),
    ('SalesOffice', 'billing.consignment.pay'), ('SalesOffice', 'sales.analysis.view'), ('SalesOffice', 'sales.modify')
) AS g (RoleName, Code)
JOIN dbo.Role r ON r.TenantId IS NULL AND r.Name = g.RoleName
JOIN dbo.Permission pm ON pm.Code = g.Code
WHERE NOT EXISTS (SELECT 1 FROM dbo.RolePermission x WHERE x.RoleId = r.RoleId AND x.PermissionId = pm.PermissionId);
GO

/* ----------------------------------------------------------------------------
   2026-12-02 — Lote 250: Numeración de los documentos de la compañía (Lote A del plan docs/plan-numeracion-documentos-compania.md, v4) (docs/lote250-decisiones.md).
   - dbo.TenantNumbering (patrón y reinicio de cada documento de la compañía; sin fila = el de fábrica): único UQ_TenantNumbering (TenantId, Kind),
     CHECK CK_TenantNumbering_Reset (NEVER, YEAR, MONTH, DAY). Auditada: EntityType TENANT_NUMBERING.
   - dbo.NumberSequence.PeriodKey VARCHAR(8) NOT NULL DEFAULT '' (clave de período del contador: '', '2026', '202612' o '20261202') y el único
     UQ_NumberSequence pasa a (TenantId, Kind, ClientId, PeriodKey). Las filas que ya existen quedan con '' y siguen donde iban (no se toca NextValue).
   - CK_NumberSequence_Kind admite CLAIM: la reclamación deja de numerarse con su id y pasa a su propio contador; el contador de cada compañía
     queda en el siguiente número libre después de la última reclamación (RCL-#####).
   - Números a NVARCHAR(40): ExitNotice.Number (era VARCHAR(40)), SalesReturn.Number, Claim.Number y CreditNote.CreditNumber (eran NVARCHAR(30)).
     Su único se quita y se vuelve a crear igual alrededor del cambio (los datos no cambian).
   Solo agrega o ensancha; no borra datos. Idempotente.
   ---------------------------------------------------------------------------- */
IF COL_LENGTH('dbo.NumberSequence', 'PeriodKey') IS NULL
    ALTER TABLE dbo.NumberSequence ADD PeriodKey VARCHAR(8) NOT NULL CONSTRAINT DF_NumberSequence_PeriodKey DEFAULT '';
GO
-- el único viejo (TenantId, Kind, ClientId) se cambia por el que incluye la clave de período
IF EXISTS (SELECT 1 FROM sys.key_constraints WHERE name = 'UQ_NumberSequence' AND parent_object_id = OBJECT_ID('dbo.NumberSequence'))
   AND NOT EXISTS (SELECT 1 FROM sys.key_constraints k
                   JOIN sys.index_columns ic ON ic.object_id = k.parent_object_id AND ic.index_id = k.unique_index_id
                   JOIN sys.columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id
                   WHERE k.name = 'UQ_NumberSequence' AND k.parent_object_id = OBJECT_ID('dbo.NumberSequence') AND c.name = 'PeriodKey')
    ALTER TABLE dbo.NumberSequence DROP CONSTRAINT UQ_NumberSequence;
GO
IF NOT EXISTS (SELECT 1 FROM sys.key_constraints WHERE name = 'UQ_NumberSequence' AND parent_object_id = OBJECT_ID('dbo.NumberSequence'))
    ALTER TABLE dbo.NumberSequence ADD CONSTRAINT UQ_NumberSequence UNIQUE (TenantId, Kind, ClientId, PeriodKey);
GO
IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_NumberSequence_PeriodKey' AND parent_object_id = OBJECT_ID('dbo.NumberSequence'))
    ALTER TABLE dbo.NumberSequence ADD CONSTRAINT CK_NumberSequence_PeriodKey CHECK (LEN(PeriodKey) IN (0, 4, 6, 8) AND PeriodKey NOT LIKE '%[^0-9]%');
GO
-- tipo de contador CLAIM (reclamación)
IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_NumberSequence_Kind' AND parent_object_id = OBJECT_ID('dbo.NumberSequence')
           AND definition NOT LIKE '%CLAIM%')
    ALTER TABLE dbo.NumberSequence DROP CONSTRAINT CK_NumberSequence_Kind;
GO
IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_NumberSequence_Kind' AND parent_object_id = OBJECT_ID('dbo.NumberSequence'))
    ALTER TABLE dbo.NumberSequence ADD CONSTRAINT CK_NumberSequence_Kind CHECK (Kind IN ('ORDER','INVOICE','PACKAGE','PACKBATCH','WORKORDER','TRIP','RECEIPT','CYCLECOUNT','CROSSDOCK','PURCHASE','RENTAL','RENTALRETURN','MANUALISSUE','MULTIADJUST','SALESORDER','BILLINVOICE','CREDITNOTE','SALESRETURN','CODREMIT','DRIVERSETTLE','WAYBILL','EXITNOTICE','ASN','ACCTPURCH','ACCTDISP','RECEIPTGROUP','KITASSEMBLY','KITDISASSEMBLY','CLAIM'));
GO
-- el contador CLAIM de cada compañía con reclamaciones queda en el siguiente número libre (las viejas son RCL- + id con ceros)
MERGE dbo.NumberSequence AS t
USING (SELECT TenantId, MAX(TRY_CAST(SUBSTRING(Number, 5, 40) AS BIGINT)) + 1 AS NextValue
       FROM dbo.Claim WHERE Number LIKE 'RCL-%' GROUP BY TenantId
       HAVING MAX(TRY_CAST(SUBSTRING(Number, 5, 40) AS BIGINT)) IS NOT NULL) AS s
ON t.TenantId = s.TenantId AND t.Kind = 'CLAIM' AND t.ClientId IS NULL AND t.PeriodKey = ''
WHEN MATCHED AND t.NextValue < s.NextValue THEN UPDATE SET NextValue = s.NextValue
WHEN NOT MATCHED THEN INSERT (TenantId, Kind, ClientId, PeriodKey, NextValue) VALUES (s.TenantId, 'CLAIM', NULL, '', s.NextValue);
GO
-- patrón y reinicio de cada documento de la compañía
IF OBJECT_ID(N'dbo.TenantNumbering', N'U') IS NULL CREATE TABLE dbo.TenantNumbering (
    TenantNumberingId INT IDENTITY(1,1) CONSTRAINT PK_TenantNumbering PRIMARY KEY,
    TenantId          INT NOT NULL CONSTRAINT FK_TenantNumbering_Tenant REFERENCES dbo.Tenant(TenantId),
    Kind              VARCHAR(20) NOT NULL,
    Pattern           NVARCHAR(80) NOT NULL,
    ResetPeriod       VARCHAR(10) NOT NULL CONSTRAINT DF_TenantNumbering_ResetPeriod DEFAULT 'NEVER',
    UpdatedAtUtc      DATETIME2 NOT NULL CONSTRAINT DF_TenantNumbering_UpdatedAtUtc DEFAULT SYSUTCDATETIME(),
    UpdatedBy         INT NULL CONSTRAINT FK_TenantNumbering_UpdatedBy REFERENCES dbo.AspNetUsers(Id),
    CONSTRAINT UQ_TenantNumbering UNIQUE (TenantId, Kind),
    CONSTRAINT CK_TenantNumbering_Reset CHECK (ResetPeriod IN ('NEVER','YEAR','MONTH','DAY')),
    CONSTRAINT CK_TenantNumbering_Pattern CHECK (LEN(LTRIM(RTRIM(Pattern))) > 0)
);
GO
MERGE dbo.LookupCode AS t
USING (VALUES
    (N'TENANT_NUMBERING', N'{"es":"Numeración de documentos de la compañía","en":"Company document numbering"}', 202)
) AS s (Code, LabelJson, Srt)
ON t.Entity = N'EntityType' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (N'EntityType', s.Code, s.LabelJson, s.Srt, 1, 1);
GO
-- números a NVARCHAR(40): aviso de salida (era VARCHAR(40); su único es una restricción)
IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('dbo.ExitNotice') AND name = 'Number' AND (system_type_id <> TYPE_ID('nvarchar') OR max_length < 80))
BEGIN
    IF EXISTS (SELECT 1 FROM sys.key_constraints WHERE name = 'UQ_ExitNotice_Number' AND parent_object_id = OBJECT_ID('dbo.ExitNotice'))
        ALTER TABLE dbo.ExitNotice DROP CONSTRAINT UQ_ExitNotice_Number;
    ALTER TABLE dbo.ExitNotice ALTER COLUMN Number NVARCHAR(40) NOT NULL;
END
GO
IF NOT EXISTS (SELECT 1 FROM sys.key_constraints WHERE name = 'UQ_ExitNotice_Number' AND parent_object_id = OBJECT_ID('dbo.ExitNotice'))
    ALTER TABLE dbo.ExitNotice ADD CONSTRAINT UQ_ExitNotice_Number UNIQUE (TenantId, Number);
GO
-- devolución de venta (NVARCHAR(30) → 40)
IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('dbo.SalesReturn') AND name = 'Number' AND max_length < 80)
BEGIN
    IF EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_SalesReturn_Number' AND object_id = OBJECT_ID('dbo.SalesReturn'))
        DROP INDEX UX_SalesReturn_Number ON dbo.SalesReturn;
    ALTER TABLE dbo.SalesReturn ALTER COLUMN Number NVARCHAR(40) NOT NULL;
END
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_SalesReturn_Number' AND object_id = OBJECT_ID('dbo.SalesReturn'))
    CREATE UNIQUE INDEX UX_SalesReturn_Number ON dbo.SalesReturn(TenantId, Number);
GO
-- reclamación (NVARCHAR(30) → 40)
IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('dbo.Claim') AND name = 'Number' AND max_length < 80)
BEGIN
    IF EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_Claim_Number' AND object_id = OBJECT_ID('dbo.Claim'))
        DROP INDEX UX_Claim_Number ON dbo.Claim;
    ALTER TABLE dbo.Claim ALTER COLUMN Number NVARCHAR(40) NOT NULL;
END
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_Claim_Number' AND object_id = OBJECT_ID('dbo.Claim'))
    CREATE UNIQUE INDEX UX_Claim_Number ON dbo.Claim (TenantId, Number);
GO
-- nota de crédito (NVARCHAR(30) → 40)
IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID('dbo.CreditNote') AND name = 'CreditNumber' AND max_length < 80)
BEGIN
    IF EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_CreditNote_Number' AND object_id = OBJECT_ID('dbo.CreditNote'))
        DROP INDEX UX_CreditNote_Number ON dbo.CreditNote;
    ALTER TABLE dbo.CreditNote ALTER COLUMN CreditNumber NVARCHAR(40) NOT NULL;
END
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_CreditNote_Number' AND object_id = OBJECT_ID('dbo.CreditNote'))
    CREATE UNIQUE INDEX UX_CreditNote_Number ON dbo.CreditNote(TenantId, CreditNumber);
GO

/* ----------------------------------------------------------------------------
   2026-12-02 — Mensajes bilingües F2 (P1): idioma preferido guardado en el servidor (docs/plan-mensajes-bilingues.md §2-6 y §6.4).
   - dbo.AspNetUsers.PreferredLang NVARCHAR(2) NULL con CHECK CK_AspNetUsers_PreferredLang ('es' o 'en', en minúsculas): cubre al personal, a los usuarios del
     portal y a los choferes que entran con usuario. Se llena al iniciar sesión si está vacía (con el idioma de la pantalla) y con PUT /api/v1/me/language.
   - dbo.Driver.PreferredLang NVARCHAR(2) NULL con CHECK CK_Driver_PreferredLang ('es' o 'en'): el chofer sin usuario.
   Los registros que ya existen quedan en NULL (caen al idioma del cliente o de la compañía hasta que la persona inicie sesión).
   Solo agrega; no borra ni cambia datos. Idempotente.
   ---------------------------------------------------------------------------- */
IF COL_LENGTH(N'dbo.AspNetUsers', N'PreferredLang') IS NULL
    ALTER TABLE dbo.AspNetUsers ADD PreferredLang NVARCHAR(2) NULL;
GO
IF OBJECT_ID(N'dbo.CK_AspNetUsers_PreferredLang', N'C') IS NULL
    ALTER TABLE dbo.AspNetUsers ADD CONSTRAINT CK_AspNetUsers_PreferredLang CHECK (PreferredLang IS NULL OR PreferredLang COLLATE Latin1_General_BIN IN (N'es', N'en'));
GO
IF COL_LENGTH(N'dbo.Driver', N'PreferredLang') IS NULL
    ALTER TABLE dbo.Driver ADD PreferredLang NVARCHAR(2) NULL;
GO
IF OBJECT_ID(N'dbo.CK_Driver_PreferredLang', N'C') IS NULL
    ALTER TABLE dbo.Driver ADD CONSTRAINT CK_Driver_PreferredLang CHECK (PreferredLang IS NULL OR PreferredLang COLLATE Latin1_General_BIN IN (N'es', N'en'));
GO

/* ----------------------------------------------------------------------------
   2026-12-02 — Mensajes bilingües: nadie se queda sin idioma (decisiones de Luis del 2026-12-02; reemplazan lo de F2 donde choquen).
   Toda persona (personal, portal, chofer), todo cliente y toda compañía tienen idioma siempre ('es' o 'en').
   - dbo.Tenant.DefaultLangCode (ya NOT NULL DEFAULT 'es'): un valor en mayúsculas o con espacios ('EN') se pasa a minúsculas; cualquier otro que no
     sea es/en queda 'es'. Luego CHECK CK_Tenant_DefaultLangCode ('es' o 'en', en minúsculas), solo si no existe.
   - dbo.Client.NoticeLang: NULL (o un valor que no es es/en) toma el idioma de su compañía; pasa a VARCHAR(2) NOT NULL DEFAULT 'es' con CHECK CK_Client_NoticeLang.
   - dbo.AspNetUsers.PreferredLang: NULL toma, en este orden, el idioma del cliente de su acceso al portal (Client.NoticeLang, ya lleno), el de su compañía
     predeterminada (DefaultTenantId), el de la compañía de su primera membresía (UserTenant) o 'es'. Pasa a NVARCHAR(2) NOT NULL DEFAULT 'es'.
   - dbo.Driver.PreferredLang: NULL toma el idioma de su compañía. Pasa a NVARCHAR(2) NOT NULL DEFAULT 'es'.
   Los CHECK CK_AspNetUsers_PreferredLang y CK_Driver_PreferredLang de la sección F2 se quitan solo para cambiar la columna y se vuelven a crear (mismo
   nombre, 'es' o 'en' en minúsculas). Solo llena lo vacío: no pisa ningún idioma ya elegido. Idempotente (sys.columns.is_nullable, OBJECT_ID, COLUMNPROPERTY).
   ---------------------------------------------------------------------------- */
UPDATE dbo.Tenant SET DefaultLangCode = LOWER(LTRIM(RTRIM(DefaultLangCode)))
WHERE LOWER(LTRIM(RTRIM(DefaultLangCode))) IN ('es', 'en') AND DefaultLangCode COLLATE Latin1_General_BIN NOT IN ('es', 'en');
UPDATE dbo.Tenant SET DefaultLangCode = 'es'
WHERE DefaultLangCode IS NULL OR DefaultLangCode COLLATE Latin1_General_BIN NOT IN ('es', 'en');
GO
IF OBJECT_ID(N'dbo.CK_Tenant_DefaultLangCode', N'C') IS NULL
   AND NOT EXISTS (SELECT 1 FROM dbo.Tenant WHERE DefaultLangCode COLLATE Latin1_General_BIN NOT IN ('es', 'en'))
    ALTER TABLE dbo.Tenant ADD CONSTRAINT CK_Tenant_DefaultLangCode CHECK (DefaultLangCode COLLATE Latin1_General_BIN IN ('es', 'en'));
GO
-- Cliente: el idioma de los avisos que falta (o no sirve) es el de su compañía
UPDATE dbo.Client SET NoticeLang = LOWER(LTRIM(RTRIM(NoticeLang)))
WHERE LOWER(LTRIM(RTRIM(NoticeLang))) IN ('es', 'en') AND NoticeLang COLLATE Latin1_General_BIN NOT IN ('es', 'en');
UPDATE c SET NoticeLang = CASE WHEN t.DefaultLangCode COLLATE Latin1_General_BIN IN ('es', 'en') THEN t.DefaultLangCode ELSE 'es' END
FROM dbo.Client c JOIN dbo.Tenant t ON t.TenantId = c.TenantId
WHERE c.NoticeLang IS NULL OR c.NoticeLang COLLATE Latin1_General_BIN NOT IN ('es', 'en');
GO
IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.Client') AND name = N'NoticeLang' AND is_nullable = 1)
BEGIN
    UPDATE dbo.Client SET NoticeLang = 'es' WHERE NoticeLang IS NULL;   -- lo que se haya creado entre el lote anterior y este
    ALTER TABLE dbo.Client ALTER COLUMN NoticeLang VARCHAR(2) NOT NULL;
END
GO
IF NOT EXISTS (SELECT 1 FROM sys.default_constraints WHERE parent_object_id = OBJECT_ID(N'dbo.Client') AND parent_column_id = COLUMNPROPERTY(OBJECT_ID(N'dbo.Client'), N'NoticeLang', 'ColumnId'))
    ALTER TABLE dbo.Client ADD CONSTRAINT DF_Client_NoticeLang DEFAULT 'es' FOR NoticeLang;
GO
IF OBJECT_ID(N'dbo.CK_Client_NoticeLang', N'C') IS NULL
    ALTER TABLE dbo.Client ADD CONSTRAINT CK_Client_NoticeLang CHECK (NoticeLang COLLATE Latin1_General_BIN IN ('es', 'en'));
GO
-- Personas con usuario: 1) usuario del portal → el idioma del cliente de su acceso (el activo primero)
UPDATE u SET PreferredLang = pc.NoticeLang
FROM dbo.AspNetUsers u
CROSS APPLY (SELECT TOP (1) c.NoticeLang FROM dbo.PortalUser p JOIN dbo.Client c ON c.ClientId = p.ClientId
             WHERE p.UserId = u.Id ORDER BY p.IsActive DESC, p.PortalUserId) pc
WHERE u.PreferredLang IS NULL AND pc.NoticeLang COLLATE Latin1_General_BIN IN ('es', 'en');
-- 2) su compañía predeterminada
UPDATE u SET PreferredLang = t.DefaultLangCode
FROM dbo.AspNetUsers u JOIN dbo.Tenant t ON t.TenantId = u.DefaultTenantId
WHERE u.PreferredLang IS NULL AND t.DefaultLangCode COLLATE Latin1_General_BIN IN ('es', 'en');
-- 3) la compañía de su primera membresía
UPDATE u SET PreferredLang = m.DefaultLangCode
FROM dbo.AspNetUsers u
CROSS APPLY (SELECT TOP (1) t.DefaultLangCode FROM dbo.UserTenant ut JOIN dbo.Tenant t ON t.TenantId = ut.TenantId
             WHERE ut.UserId = u.Id ORDER BY ut.IsDefault DESC, ut.UserTenantId) m
WHERE u.PreferredLang IS NULL AND m.DefaultLangCode COLLATE Latin1_General_BIN IN ('es', 'en');
-- 4) sin compañía: español
UPDATE dbo.AspNetUsers SET PreferredLang = N'es' WHERE PreferredLang IS NULL;
GO
IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.AspNetUsers') AND name = N'PreferredLang' AND is_nullable = 1)
BEGIN
    UPDATE dbo.AspNetUsers SET PreferredLang = N'es' WHERE PreferredLang IS NULL;
    IF OBJECT_ID(N'dbo.CK_AspNetUsers_PreferredLang', N'C') IS NOT NULL ALTER TABLE dbo.AspNetUsers DROP CONSTRAINT CK_AspNetUsers_PreferredLang;
    ALTER TABLE dbo.AspNetUsers ALTER COLUMN PreferredLang NVARCHAR(2) NOT NULL;
END
GO
IF NOT EXISTS (SELECT 1 FROM sys.default_constraints WHERE parent_object_id = OBJECT_ID(N'dbo.AspNetUsers') AND parent_column_id = COLUMNPROPERTY(OBJECT_ID(N'dbo.AspNetUsers'), N'PreferredLang', 'ColumnId'))
    ALTER TABLE dbo.AspNetUsers ADD CONSTRAINT DF_AspNetUsers_PreferredLang DEFAULT N'es' FOR PreferredLang;
GO
IF OBJECT_ID(N'dbo.CK_AspNetUsers_PreferredLang', N'C') IS NULL
    ALTER TABLE dbo.AspNetUsers ADD CONSTRAINT CK_AspNetUsers_PreferredLang CHECK (PreferredLang COLLATE Latin1_General_BIN IN (N'es', N'en'));
GO
-- Chofer: el idioma de su compañía
UPDATE d SET PreferredLang = CASE WHEN t.DefaultLangCode COLLATE Latin1_General_BIN IN ('es', 'en') THEN t.DefaultLangCode ELSE N'es' END
FROM dbo.Driver d JOIN dbo.Tenant t ON t.TenantId = d.TenantId
WHERE d.PreferredLang IS NULL;
GO
IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.Driver') AND name = N'PreferredLang' AND is_nullable = 1)
BEGIN
    UPDATE dbo.Driver SET PreferredLang = N'es' WHERE PreferredLang IS NULL;
    IF OBJECT_ID(N'dbo.CK_Driver_PreferredLang', N'C') IS NOT NULL ALTER TABLE dbo.Driver DROP CONSTRAINT CK_Driver_PreferredLang;
    ALTER TABLE dbo.Driver ALTER COLUMN PreferredLang NVARCHAR(2) NOT NULL;
END
GO
IF NOT EXISTS (SELECT 1 FROM sys.default_constraints WHERE parent_object_id = OBJECT_ID(N'dbo.Driver') AND parent_column_id = COLUMNPROPERTY(OBJECT_ID(N'dbo.Driver'), N'PreferredLang', 'ColumnId'))
    ALTER TABLE dbo.Driver ADD CONSTRAINT DF_Driver_PreferredLang DEFAULT N'es' FOR PreferredLang;
GO
IF OBJECT_ID(N'dbo.CK_Driver_PreferredLang', N'C') IS NULL
    ALTER TABLE dbo.Driver ADD CONSTRAINT CK_Driver_PreferredLang CHECK (PreferredLang COLLATE Latin1_General_BIN IN (N'es', N'en'));
GO

/* ----------------------------------------------------------------------------
   2026-12-03 — Mensajes bilingües F6 (M1): anuncios con versión en inglés opcional (docs/plan-mensajes-bilingues.md §6.3).
   - dbo.Announcement.TitleEn NVARCHAR(150) NULL y dbo.Announcement.BodyEn NVARCHAR(1000) NULL: la versión en inglés del aviso manual. Title/Body siguen
     siendo el texto principal (el único si se escribió un solo idioma; el español si se escribieron los dos). Con TitleEn, cada persona recibe en su
     campanita la versión de su idioma preferido; sin TitleEn, todas reciben el principal.
   Los anuncios ya guardados quedan con TitleEn/BodyEn en NULL (no se migran). Solo agrega; no borra ni cambia datos. Idempotente (COL_LENGTH).
   ---------------------------------------------------------------------------- */
IF COL_LENGTH(N'dbo.Announcement', N'TitleEn') IS NULL
    ALTER TABLE dbo.Announcement ADD TitleEn NVARCHAR(150) NULL;
GO
IF COL_LENGTH(N'dbo.Announcement', N'BodyEn') IS NULL
    ALTER TABLE dbo.Announcement ADD BodyEn NVARCHAR(1000) NULL;
GO

/* ----------------------------------------------------------------------------
   2026-12-04 — App móvil (Advance App) para el personal de ventas y de almacén (pedido de Luis).
   - Permiso mobile.use a las plantillas de rol Sales, SalesSupervisor, SalesOffice y WarehouseOperator: se agrega a esos roles YA clonados en cada
     compañía (por nombre). Las plantillas de código (PermissionCatalog.RoleTemplates) ya lo traen para las compañías nuevas.
   - Solo AGREGA y se aplica UNA sola vez (AppliedMigration): si después un administrador se lo quita a un rol, no se le vuelve a poner.
   - El mismo bloque, sin la marca de una sola vez, está en scripts/mobile-use-roles.sql para correrlo a mano.
   ---------------------------------------------------------------------------- */
IF NOT EXISTS (SELECT 1 FROM dbo.AppliedMigration WHERE Code = 'MOBILE_USE_VENTAS_ALMACEN_20261204')
BEGIN
    INSERT INTO dbo.RolePermission (RoleId, PermissionId)
    SELECT DISTINCT r.RoleId, pm.PermissionId
    FROM dbo.Role r
    JOIN dbo.Permission pm ON pm.Code = 'mobile.use'
    WHERE r.IsActive = 1
      AND r.Name IN ('Sales', 'SalesSupervisor', 'SalesOffice', 'WarehouseOperator')
      AND NOT EXISTS (SELECT 1 FROM dbo.RolePermission x WHERE x.RoleId = r.RoleId AND x.PermissionId = pm.PermissionId);
    INSERT INTO dbo.AppliedMigration (Code) VALUES ('MOBILE_USE_VENTAS_ALMACEN_20261204');
END
GO

/* ----------------------------------------------------------------------------
   2026-12-04 — Lote 256: Ruta del vendedor en campo (docs/lote256-diseno.md, docs/lote256-decisiones.md).
   - dbo.Client: ubicación conocida del cliente (GeoLatitude/GeoLongitude DECIMAL(9,6), GeoUpdatedAtUtc, GeoUpdatedBy, GeoSource 'FIELD_VISIT'). La llena la
     llegada MANUAL del vendedor a un cliente («Llegué a un cliente»). No es el GeoPoint de dbo.Location (direcciones de recogida/entrega). Todo NULL al empezar.
   - dbo.SalesFieldSession: la jornada del vendedor (TRACK = persígueme, CHECKIN = solo llegadas), una sola ABIERTA por usuario y compañía
     (UX_SalesFieldSession_Open filtrado); EndReason USER o AUTO_CLOSED (abrir otra cierra la anterior).
   - dbo.SalesFieldPing: puntos del camino (BIGINT; se borran a los 60 días, SalesField:RetentionDays). Índice por (jornada, hora). Sin auditoría.
   - dbo.SalesFieldVisit: visitas a clientes (MANUAL o SUGGESTED), distancia a la ubicación que tenía el cliente y la ubicación anterior si se actualizó.
   - EntityType SALES_FIELD (bitácora de jornadas y visitas).
   - Permiso sales.fieldtrack (BILLING) a los roles YA clonados de cada compañía que tienen sales.create o sales.analysis.manage, y a TenantAdmin (una sola vez,
     marca L256_SALES_FIELDTRACK_PERMS; solo agrega). Las plantillas las pone el sembrador de permisos (PermissionCatalog).
   Solo AGREGA. Idempotente.
   ---------------------------------------------------------------------------- */
IF COL_LENGTH(N'dbo.Client', N'GeoLatitude') IS NULL
    ALTER TABLE dbo.Client ADD GeoLatitude DECIMAL(9,6) NULL;
GO
IF COL_LENGTH(N'dbo.Client', N'GeoLongitude') IS NULL
    ALTER TABLE dbo.Client ADD GeoLongitude DECIMAL(9,6) NULL;
GO
IF COL_LENGTH(N'dbo.Client', N'GeoUpdatedAtUtc') IS NULL
    ALTER TABLE dbo.Client ADD GeoUpdatedAtUtc DATETIME2 NULL;
GO
IF COL_LENGTH(N'dbo.Client', N'GeoUpdatedBy') IS NULL
    ALTER TABLE dbo.Client ADD GeoUpdatedBy INT NULL;
GO
IF COL_LENGTH(N'dbo.Client', N'GeoSource') IS NULL
    ALTER TABLE dbo.Client ADD GeoSource NVARCHAR(20) NULL;
GO
IF OBJECT_ID(N'dbo.CK_Client_Geo', N'C') IS NULL
    ALTER TABLE dbo.Client ADD CONSTRAINT CK_Client_Geo CHECK ((GeoLatitude IS NULL AND GeoLongitude IS NULL)
        OR (GeoLatitude IS NOT NULL AND GeoLongitude IS NOT NULL AND GeoLatitude BETWEEN -90 AND 90 AND GeoLongitude BETWEEN -180 AND 180));
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_Client_Geo' AND object_id = OBJECT_ID('dbo.Client'))
    CREATE INDEX IX_Client_Geo ON dbo.Client(TenantId, GeoLatitude, GeoLongitude) WHERE GeoLatitude IS NOT NULL;
GO
IF OBJECT_ID(N'dbo.SalesFieldSession', N'U') IS NULL CREATE TABLE dbo.SalesFieldSession (
    SalesFieldSessionId INT IDENTITY(1,1) CONSTRAINT PK_SalesFieldSession PRIMARY KEY,
    PublicId            UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_SalesFieldSession_PublicId DEFAULT NEWID(),
    TenantId            INT NOT NULL CONSTRAINT FK_SalesFieldSession_Tenant REFERENCES dbo.Tenant(TenantId),
    UserId              INT NOT NULL CONSTRAINT FK_SalesFieldSession_User REFERENCES dbo.AspNetUsers(Id),
    SalesRepId          INT NULL CONSTRAINT FK_SalesFieldSession_Rep REFERENCES dbo.SalesRep(SalesRepId),
    Mode                NVARCHAR(10) NOT NULL,
    StartedAtUtc        DATETIME2 NOT NULL,
    EndedAtUtc          DATETIME2 NULL,
    EndReason           NVARCHAR(20) NULL,
    StartLat            DECIMAL(9,6) NULL,
    StartLng            DECIMAL(9,6) NULL,
    EndLat              DECIMAL(9,6) NULL,
    EndLng              DECIMAL(9,6) NULL,
    IsActive            BIT NOT NULL CONSTRAINT DF_SalesFieldSession_IsActive DEFAULT 1,
    CONSTRAINT CK_SalesFieldSession_Mode CHECK (Mode IN (N'TRACK', N'CHECKIN')),
    CONSTRAINT CK_SalesFieldSession_EndReason CHECK (EndReason IS NULL OR EndReason IN (N'USER', N'AUTO_CLOSED')),
    CONSTRAINT CK_SalesFieldSession_End CHECK ((EndedAtUtc IS NULL AND EndReason IS NULL) OR (EndedAtUtc IS NOT NULL AND EndReason IS NOT NULL AND EndedAtUtc >= StartedAtUtc))
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_SalesFieldSession_PublicId' AND object_id = OBJECT_ID('dbo.SalesFieldSession'))
    CREATE UNIQUE INDEX UX_SalesFieldSession_PublicId ON dbo.SalesFieldSession(PublicId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_SalesFieldSession_Open' AND object_id = OBJECT_ID('dbo.SalesFieldSession'))
    CREATE UNIQUE INDEX UX_SalesFieldSession_Open ON dbo.SalesFieldSession(TenantId, UserId) WHERE EndedAtUtc IS NULL AND IsActive = 1;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_SalesFieldSession_Started' AND object_id = OBJECT_ID('dbo.SalesFieldSession'))
    CREATE INDEX IX_SalesFieldSession_Started ON dbo.SalesFieldSession(TenantId, StartedAtUtc) INCLUDE (UserId);
GO
IF OBJECT_ID(N'dbo.SalesFieldPing', N'U') IS NULL CREATE TABLE dbo.SalesFieldPing (
    SalesFieldPingId    BIGINT IDENTITY(1,1) CONSTRAINT PK_SalesFieldPing PRIMARY KEY,
    TenantId            INT NOT NULL CONSTRAINT FK_SalesFieldPing_Tenant REFERENCES dbo.Tenant(TenantId),
    SalesFieldSessionId INT NOT NULL CONSTRAINT FK_SalesFieldPing_Session REFERENCES dbo.SalesFieldSession(SalesFieldSessionId),
    CapturedAtUtc       DATETIME2 NOT NULL,
    Latitude            DECIMAL(9,6) NOT NULL,
    Longitude           DECIMAL(9,6) NOT NULL,
    AccuracyM           DECIMAL(8,1) NULL,
    SpeedMps            DECIMAL(8,2) NULL,
    CONSTRAINT CK_SalesFieldPing_Coords CHECK (Latitude BETWEEN -90 AND 90 AND Longitude BETWEEN -180 AND 180)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_SalesFieldPing_Session' AND object_id = OBJECT_ID('dbo.SalesFieldPing'))
    CREATE INDEX IX_SalesFieldPing_Session ON dbo.SalesFieldPing(SalesFieldSessionId, CapturedAtUtc);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_SalesFieldPing_Captured' AND object_id = OBJECT_ID('dbo.SalesFieldPing'))
    CREATE INDEX IX_SalesFieldPing_Captured ON dbo.SalesFieldPing(TenantId, CapturedAtUtc);
GO
IF OBJECT_ID(N'dbo.SalesFieldVisit', N'U') IS NULL CREATE TABLE dbo.SalesFieldVisit (
    SalesFieldVisitId     INT IDENTITY(1,1) CONSTRAINT PK_SalesFieldVisit PRIMARY KEY,
    PublicId              UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_SalesFieldVisit_PublicId DEFAULT NEWID(),
    TenantId              INT NOT NULL CONSTRAINT FK_SalesFieldVisit_Tenant REFERENCES dbo.Tenant(TenantId),
    SalesFieldSessionId   INT NOT NULL CONSTRAINT FK_SalesFieldVisit_Session REFERENCES dbo.SalesFieldSession(SalesFieldSessionId),
    ClientId              INT NOT NULL CONSTRAINT FK_SalesFieldVisit_Client REFERENCES dbo.Client(ClientId),
    ArrivedAtUtc          DATETIME2 NOT NULL,
    LeftAtUtc             DATETIME2 NULL,
    Latitude              DECIMAL(9,6) NOT NULL,
    Longitude             DECIMAL(9,6) NOT NULL,
    AccuracyM             DECIMAL(8,1) NULL,
    Source                NVARCHAR(10) NOT NULL,
    DistanceToClientM     INT NULL,
    ClientLocationUpdated BIT NOT NULL CONSTRAINT DF_SalesFieldVisit_ClientLocationUpdated DEFAULT 0,
    PrevClientLat         DECIMAL(9,6) NULL,
    PrevClientLng         DECIMAL(9,6) NULL,
    Note                  NVARCHAR(500) NULL,
    IsActive              BIT NOT NULL CONSTRAINT DF_SalesFieldVisit_IsActive DEFAULT 1,
    CONSTRAINT CK_SalesFieldVisit_Source CHECK (Source IN (N'MANUAL', N'SUGGESTED')),
    CONSTRAINT CK_SalesFieldVisit_Coords CHECK (Latitude BETWEEN -90 AND 90 AND Longitude BETWEEN -180 AND 180),
    CONSTRAINT CK_SalesFieldVisit_Left CHECK (LeftAtUtc IS NULL OR LeftAtUtc >= ArrivedAtUtc)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_SalesFieldVisit_PublicId' AND object_id = OBJECT_ID('dbo.SalesFieldVisit'))
    CREATE UNIQUE INDEX UX_SalesFieldVisit_PublicId ON dbo.SalesFieldVisit(PublicId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_SalesFieldVisit_Session' AND object_id = OBJECT_ID('dbo.SalesFieldVisit'))
    CREATE INDEX IX_SalesFieldVisit_Session ON dbo.SalesFieldVisit(SalesFieldSessionId, ArrivedAtUtc);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_SalesFieldVisit_Client' AND object_id = OBJECT_ID('dbo.SalesFieldVisit'))
    CREATE INDEX IX_SalesFieldVisit_Client ON dbo.SalesFieldVisit(TenantId, ClientId, ArrivedAtUtc);
GO
MERGE dbo.LookupCode AS t
USING (VALUES
    (N'SALES_FIELD', N'{"es":"Ruta del vendedor en campo","en":"Sales rep field route"}', 203)
) AS s (Code, LabelJson, Srt)
ON t.Entity = N'EntityType' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (N'EntityType', s.Code, s.LabelJson, s.Srt, 1, 1);
GO
IF NOT EXISTS (SELECT 1 FROM dbo.Permission WHERE Code = 'sales.fieldtrack')
    INSERT INTO dbo.Permission (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES ('sales.fieldtrack', (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'BILLING'),
            N'{"es":"Registrar la ruta de visitas desde la app","en":"Record the visit route from the app"}', 1);
GO
IF NOT EXISTS (SELECT 1 FROM dbo.AppliedMigration WHERE Code = 'L256_SALES_FIELDTRACK_PERMS')
BEGIN
    -- a los roles YA clonados de cada compañía que capturan ventas (sales.create) o administran el análisis (sales.analysis.manage), y al administrador
    -- de la compañía (solo agrega, nunca quita)
    INSERT INTO dbo.RolePermission (RoleId, PermissionId)
    SELECT DISTINCT r.RoleId, pm.PermissionId
    FROM dbo.Role r
    JOIN dbo.Permission pm ON pm.Code = 'sales.fieldtrack'
    WHERE r.IsActive = 1 AND r.TenantId IS NOT NULL
      AND (r.Name = 'TenantAdmin'
           OR EXISTS (SELECT 1 FROM dbo.RolePermission rp JOIN dbo.Permission p2 ON p2.PermissionId = rp.PermissionId
                      WHERE rp.RoleId = r.RoleId AND p2.Code IN ('sales.create', 'sales.analysis.manage')))
      AND NOT EXISTS (SELECT 1 FROM dbo.RolePermission x WHERE x.RoleId = r.RoleId AND x.PermissionId = pm.PermissionId);
    INSERT INTO dbo.AppliedMigration (Code) VALUES ('L256_SALES_FIELDTRACK_PERMS');
END
GO

/* ----------------------------------------------------------------------------
   2026-12-08 — Lote 257: Cuentas por cobrar y morosidad (docs/lote257-diseno.md, docs/lote257-decisiones.md).
   - dbo.ArImportBatch: cada reporte «Facturas abiertas» de QuickBooks CONFIRMADO (archivo, huella SHA-256, fecha de corte, quién y cuándo, conteos y totales). La foto
     vigente es el lote activo más reciente; los anteriores quedan inactivos y se conservan.
   - dbo.ArOpenItem: las filas con saldo del lote (INVOICE, PAYMENT, CREDIT_MEMO, OTHER; saldo negativo = crédito), su cliente, la factura de Teikem conciliada
     (MATCHED), externa (EXTERNAL) o sin emparejar (UNMATCHED) y la diferencia de vencimiento con Teikem.
   - dbo.Invoice: estado de cobro según QuickBooks (CollectionState OPEN / PAID_QB / TO_CONFIRM; NULL = sin conciliar), cuándo, con qué lote y quién.
   - dbo.ArInvoiceEvent: historial de esos cambios (de → a, lote, nota, cuándo, quién).
   - dbo.Tenant: bloqueo de órdenes de venta por vencido (OverdueGuardMode OFF por omisión | WARN | BLOCK; gracia 5 días y 30 para términos inmediatos; mínimo 25.00;
     edad máxima del reporte 7 días). dbo.Client: excepción OverdueGuard (INHERIT por omisión | WARN | BLOCK | NEVER).
   - EntityType AR_ITEM (bitácora de lotes e historial de cobro).
   - Permisos sales.receivables.import y orders.overdue_override (BILLING). Se propagan a los roles YA clonados de cada compañía (una sola vez, marca
     L257_RECEIVABLES_PERMS; solo agrega): sales.receivables.import a los que tienen sales.analysis.manage y a TenantAdmin; orders.overdue_override a los que tienen
     orders.credit_override y a TenantAdmin. Las plantillas las pone el sembrador de permisos (PermissionCatalog).
   Solo AGREGA. Idempotente.
   ---------------------------------------------------------------------------- */
IF OBJECT_ID(N'dbo.ArImportBatch', N'U') IS NULL CREATE TABLE dbo.ArImportBatch (
    ArImportBatchId  INT IDENTITY(1,1) CONSTRAINT PK_ArImportBatch PRIMARY KEY,
    PublicId         UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_ArImportBatch_PublicId DEFAULT NEWID(),
    TenantId         INT NOT NULL CONSTRAINT FK_ArImportBatch_Tenant REFERENCES dbo.Tenant(TenantId),
    FileName         NVARCHAR(260) NOT NULL,
    Sha256           CHAR(64) NOT NULL,
    CutoffDate       DATE NOT NULL,
    ImportedAtUtc    DATETIME2 NOT NULL,
    ImportedBy       INT NULL CONSTRAINT FK_ArImportBatch_User REFERENCES dbo.AspNetUsers(Id),
    ItemCount        INT NOT NULL CONSTRAINT DF_ArImportBatch_ItemCount DEFAULT 0,
    MatchedCount     INT NOT NULL CONSTRAINT DF_ArImportBatch_MatchedCount DEFAULT 0,
    ExternalCount    INT NOT NULL CONSTRAINT DF_ArImportBatch_ExternalCount DEFAULT 0,
    UnmatchedCount   INT NOT NULL CONSTRAINT DF_ArImportBatch_UnmatchedCount DEFAULT 0,
    ToConfirmCount   INT NOT NULL CONSTRAINT DF_ArImportBatch_ToConfirmCount DEFAULT 0,
    MarkedPaidCount  INT NOT NULL CONSTRAINT DF_ArImportBatch_MarkedPaidCount DEFAULT 0,
    CreditCount      INT NOT NULL CONSTRAINT DF_ArImportBatch_CreditCount DEFAULT 0,
    TotalOpen        DECIMAL(18,2) NOT NULL CONSTRAINT DF_ArImportBatch_TotalOpen DEFAULT 0,
    TotalOverdue     DECIMAL(18,2) NOT NULL CONSTRAINT DF_ArImportBatch_TotalOverdue DEFAULT 0,
    TotalCredits     DECIMAL(18,2) NOT NULL CONSTRAINT DF_ArImportBatch_TotalCredits DEFAULT 0,
    ReportTotal      DECIMAL(18,2) NULL,
    IsActive         BIT NOT NULL CONSTRAINT DF_ArImportBatch_IsActive DEFAULT 1,
    ReplacedAtUtc    DATETIME2 NULL,
    CONSTRAINT CK_ArImportBatch_Sha256 CHECK (LEN(Sha256) = 64)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_ArImportBatch_PublicId' AND object_id = OBJECT_ID('dbo.ArImportBatch'))
    CREATE UNIQUE INDEX UX_ArImportBatch_PublicId ON dbo.ArImportBatch(PublicId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_ArImportBatch_Tenant' AND object_id = OBJECT_ID('dbo.ArImportBatch'))
    CREATE INDEX IX_ArImportBatch_Tenant ON dbo.ArImportBatch(TenantId, IsActive, ImportedAtUtc) INCLUDE (CutoffDate, Sha256);
GO
IF OBJECT_ID(N'dbo.ArOpenItem', N'U') IS NULL CREATE TABLE dbo.ArOpenItem (
    ArOpenItemId     INT IDENTITY(1,1) CONSTRAINT PK_ArOpenItem PRIMARY KEY,
    TenantId         INT NOT NULL CONSTRAINT FK_ArOpenItem_Tenant REFERENCES dbo.Tenant(TenantId),
    ArImportBatchId  INT NOT NULL CONSTRAINT FK_ArOpenItem_Batch REFERENCES dbo.ArImportBatch(ArImportBatchId),
    SourceLine       INT NOT NULL CONSTRAINT DF_ArOpenItem_SourceLine DEFAULT 0,
    ItemType         NVARCHAR(20) NOT NULL,
    DocNumber        NVARCHAR(40) NULL,
    DocDate          DATE NOT NULL,
    DueDate          DATE NULL,
    NameRaw          NVARCHAR(200) NOT NULL,
    ClientId         INT NULL CONSTRAINT FK_ArOpenItem_Client REFERENCES dbo.Client(ClientId),
    TermsRaw         NVARCHAR(40) NULL,
    PoNumber         NVARCHAR(40) NULL,
    AgingDays        INT NULL,
    OpenBalance      DECIMAL(18,2) NOT NULL,
    InvoiceId        INT NULL CONSTRAINT FK_ArOpenItem_Invoice REFERENCES dbo.Invoice(InvoiceId),
    Origin           NVARCHAR(20) NOT NULL,
    DueDateTeikem    DATE NULL,
    DueDateDiff      BIT NOT NULL CONSTRAINT DF_ArOpenItem_DueDateDiff DEFAULT 0,
    CONSTRAINT CK_ArOpenItem_ItemType CHECK (ItemType IN (N'INVOICE', N'PAYMENT', N'CREDIT_MEMO', N'OTHER')),
    CONSTRAINT CK_ArOpenItem_Origin CHECK (Origin IN (N'MATCHED', N'EXTERNAL', N'UNMATCHED')),
    CONSTRAINT CK_ArOpenItem_Matched CHECK ((Origin = N'MATCHED' AND InvoiceId IS NOT NULL AND ClientId IS NOT NULL) OR (Origin <> N'MATCHED' AND InvoiceId IS NULL)),
    CONSTRAINT CK_ArOpenItem_Unmatched CHECK (Origin <> N'UNMATCHED' OR ClientId IS NULL)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_ArOpenItem_Batch' AND object_id = OBJECT_ID('dbo.ArOpenItem'))
    CREATE INDEX IX_ArOpenItem_Batch ON dbo.ArOpenItem(TenantId, ArImportBatchId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_ArOpenItem_Client' AND object_id = OBJECT_ID('dbo.ArOpenItem'))
    CREATE INDEX IX_ArOpenItem_Client ON dbo.ArOpenItem(TenantId, ClientId) INCLUDE (ArImportBatchId, OpenBalance, DueDate, DocDate);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_ArOpenItem_DocNumber' AND object_id = OBJECT_ID('dbo.ArOpenItem'))
    CREATE INDEX IX_ArOpenItem_DocNumber ON dbo.ArOpenItem(TenantId, DocNumber);
GO
IF COL_LENGTH(N'dbo.Invoice', N'CollectionState') IS NULL
    ALTER TABLE dbo.Invoice ADD CollectionState NVARCHAR(20) NULL;
GO
IF COL_LENGTH(N'dbo.Invoice', N'CollectionAtUtc') IS NULL
    ALTER TABLE dbo.Invoice ADD CollectionAtUtc DATETIME2 NULL;
GO
IF COL_LENGTH(N'dbo.Invoice', N'CollectionBatchId') IS NULL
    ALTER TABLE dbo.Invoice ADD CollectionBatchId INT NULL CONSTRAINT FK_Invoice_CollectionBatch REFERENCES dbo.ArImportBatch(ArImportBatchId);
GO
IF COL_LENGTH(N'dbo.Invoice', N'CollectionBy') IS NULL
    ALTER TABLE dbo.Invoice ADD CollectionBy INT NULL;
GO
IF OBJECT_ID(N'dbo.CK_Invoice_CollectionState', N'C') IS NULL
    ALTER TABLE dbo.Invoice ADD CONSTRAINT CK_Invoice_CollectionState CHECK (CollectionState IS NULL OR CollectionState IN (N'OPEN', N'PAID_QB', N'TO_CONFIRM'));
GO
IF OBJECT_ID(N'dbo.ArInvoiceEvent', N'U') IS NULL CREATE TABLE dbo.ArInvoiceEvent (
    ArInvoiceEventId INT IDENTITY(1,1) CONSTRAINT PK_ArInvoiceEvent PRIMARY KEY,
    TenantId         INT NOT NULL CONSTRAINT FK_ArInvoiceEvent_Tenant REFERENCES dbo.Tenant(TenantId),
    InvoiceId        INT NOT NULL CONSTRAINT FK_ArInvoiceEvent_Invoice REFERENCES dbo.Invoice(InvoiceId),
    FromState        NVARCHAR(20) NULL,
    ToState          NVARCHAR(20) NOT NULL,
    ArImportBatchId  INT NULL CONSTRAINT FK_ArInvoiceEvent_Batch REFERENCES dbo.ArImportBatch(ArImportBatchId),
    Note             NVARCHAR(500) NULL,
    AtUtc            DATETIME2 NOT NULL,
    [By]             INT NULL,
    CONSTRAINT CK_ArInvoiceEvent_From CHECK (FromState IS NULL OR FromState IN (N'OPEN', N'PAID_QB', N'TO_CONFIRM')),
    CONSTRAINT CK_ArInvoiceEvent_To CHECK (ToState IN (N'OPEN', N'PAID_QB', N'TO_CONFIRM'))
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_ArInvoiceEvent_Invoice' AND object_id = OBJECT_ID('dbo.ArInvoiceEvent'))
    CREATE INDEX IX_ArInvoiceEvent_Invoice ON dbo.ArInvoiceEvent(TenantId, InvoiceId, AtUtc);
GO
IF COL_LENGTH(N'dbo.Tenant', N'OverdueGuardMode') IS NULL
    ALTER TABLE dbo.Tenant ADD OverdueGuardMode NVARCHAR(10) NOT NULL CONSTRAINT DF_Tenant_OverdueGuardMode DEFAULT N'OFF';
GO
IF COL_LENGTH(N'dbo.Tenant', N'OverdueGraceDays') IS NULL
    ALTER TABLE dbo.Tenant ADD OverdueGraceDays INT NOT NULL CONSTRAINT DF_Tenant_OverdueGraceDays DEFAULT 5;
GO
IF COL_LENGTH(N'dbo.Tenant', N'OverdueGraceDaysImmediate') IS NULL
    ALTER TABLE dbo.Tenant ADD OverdueGraceDaysImmediate INT NOT NULL CONSTRAINT DF_Tenant_OverdueGraceDaysImmediate DEFAULT 30;
GO
IF COL_LENGTH(N'dbo.Tenant', N'OverdueMinAmount') IS NULL
    ALTER TABLE dbo.Tenant ADD OverdueMinAmount DECIMAL(18,2) NOT NULL CONSTRAINT DF_Tenant_OverdueMinAmount DEFAULT 25;
GO
IF COL_LENGTH(N'dbo.Tenant', N'OverdueMaxStaleDays') IS NULL
    ALTER TABLE dbo.Tenant ADD OverdueMaxStaleDays INT NOT NULL CONSTRAINT DF_Tenant_OverdueMaxStaleDays DEFAULT 7;
GO
IF OBJECT_ID(N'dbo.CK_Tenant_OverdueGuard', N'C') IS NULL
    ALTER TABLE dbo.Tenant ADD CONSTRAINT CK_Tenant_OverdueGuard CHECK (OverdueGuardMode IN (N'OFF', N'WARN', N'BLOCK')
        AND OverdueGraceDays BETWEEN 0 AND 365 AND OverdueGraceDaysImmediate BETWEEN 0 AND 365
        AND OverdueMinAmount BETWEEN 0 AND 1000000 AND OverdueMaxStaleDays BETWEEN 1 AND 365);
GO
IF COL_LENGTH(N'dbo.Client', N'OverdueGuard') IS NULL
    ALTER TABLE dbo.Client ADD OverdueGuard NVARCHAR(10) NOT NULL CONSTRAINT DF_Client_OverdueGuard DEFAULT N'INHERIT';
GO
IF OBJECT_ID(N'dbo.CK_Client_OverdueGuard', N'C') IS NULL
    ALTER TABLE dbo.Client ADD CONSTRAINT CK_Client_OverdueGuard CHECK (OverdueGuard IN (N'INHERIT', N'WARN', N'BLOCK', N'NEVER'));
GO
MERGE dbo.LookupCode AS t
USING (VALUES
    (N'AR_ITEM', N'{"es":"Cuentas por cobrar (reporte de QuickBooks)","en":"Accounts receivable (QuickBooks report)"}', 204)
) AS s (Code, LabelJson, Srt)
ON t.Entity = N'EntityType' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (N'EntityType', s.Code, s.LabelJson, s.Srt, 1, 1);
GO
IF NOT EXISTS (SELECT 1 FROM dbo.Permission WHERE Code = 'sales.receivables.import')
    INSERT INTO dbo.Permission (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES ('sales.receivables.import', (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'BILLING'),
            N'{"es":"Importar el reporte de cobros de QuickBooks y enlazar sus nombres","en":"Import the QuickBooks collections report and link its names"}', 1);
GO
IF NOT EXISTS (SELECT 1 FROM dbo.Permission WHERE Code = 'orders.overdue_override')
    INSERT INTO dbo.Permission (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES ('orders.overdue_override', (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'BILLING'),
            N'{"es":"Autorizar órdenes de venta a clientes con facturas vencidas","en":"Authorize sales orders for clients with overdue invoices"}', 1);
GO
IF NOT EXISTS (SELECT 1 FROM dbo.AppliedMigration WHERE Code = 'L257_RECEIVABLES_PERMS')
BEGIN
    -- a los roles YA clonados de cada compañía (solo agrega, nunca quita): importar el reporte a quien administra el análisis de ventas (sales.analysis.manage) y al
    -- administrador de la compañía; autorizar el vencido a quien autoriza el crédito (orders.credit_override) y al administrador de la compañía
    INSERT INTO dbo.RolePermission (RoleId, PermissionId)
    SELECT DISTINCT r.RoleId, pm.PermissionId
    FROM dbo.Role r
    JOIN dbo.Permission pm ON pm.Code = 'sales.receivables.import'
    WHERE r.IsActive = 1 AND r.TenantId IS NOT NULL
      AND (r.Name = 'TenantAdmin'
           OR EXISTS (SELECT 1 FROM dbo.RolePermission rp JOIN dbo.Permission p2 ON p2.PermissionId = rp.PermissionId
                      WHERE rp.RoleId = r.RoleId AND p2.Code = 'sales.analysis.manage'))
      AND NOT EXISTS (SELECT 1 FROM dbo.RolePermission x WHERE x.RoleId = r.RoleId AND x.PermissionId = pm.PermissionId);
    INSERT INTO dbo.RolePermission (RoleId, PermissionId)
    SELECT DISTINCT r.RoleId, pm.PermissionId
    FROM dbo.Role r
    JOIN dbo.Permission pm ON pm.Code = 'orders.overdue_override'
    WHERE r.IsActive = 1 AND r.TenantId IS NOT NULL
      AND (r.Name = 'TenantAdmin'
           OR EXISTS (SELECT 1 FROM dbo.RolePermission rp JOIN dbo.Permission p2 ON p2.PermissionId = rp.PermissionId
                      WHERE rp.RoleId = r.RoleId AND p2.Code = 'orders.credit_override'))
      AND NOT EXISTS (SELECT 1 FROM dbo.RolePermission x WHERE x.RoleId = r.RoleId AND x.PermissionId = pm.PermissionId);
    INSERT INTO dbo.AppliedMigration (Code) VALUES ('L257_RECEIVABLES_PERMS');
END
GO

/* ----------------------------------------------------------------------------
   2026-12-08 — Lote 258: Autorización de ventas a clientes con facturas vencidas (docs/lote258-diseno.md, docs/lote258-decisiones.md).
   - dbo.SalesOrderAuthRequest: solicitud de autorización de una orden de venta en borrador cuyo cliente está bloqueado por vencido (Lote 257). Tipo OVERDUE; estado
     PENDING | APPROVED | REJECTED | EXPIRED | WITHDRAWN; foto al pedirla (vencido, días de la factura más vieja, total de la orden); cuándo caduca; quién decidió, cuándo
     y la nota; la promesa de pago creada al autorizarla. UX_SalesOrderAuthRequest_Pending: UNA sola PENDING por orden.
   - dbo.ClientOverdueAuthorization: promesa de pago (cliente, válida hasta una fecha, monto máximo OBLIGATORIO > 0, lo usado, nota, quién y cuándo, revocada por quién
     y cuándo). UX_ClientOverdueAuthorization_Open: UNA sola abierta (sin revocar) por cliente.
   - dbo.UserOverdueAuthLimit: tope de autorización de una persona (MaxAmount > 0; una fila por persona y compañía; sin fila activa = sin tope).
   - dbo.Tenant.AuthRequestExpiryHours: horas para que caduque una solicitud pendiente (48 por omisión; 1 a 720).
   - EntityType SALES_AUTH (bitácora de solicitudes, promesas y topes).
   - Los eventos de aviso SALES_AUTH_REQUESTED / SALES_AUTH_DECIDED y el trabajo SALES_AUTH_EXPIRY (cada 15 minutos) viven en el código, como todos los eventos y
     trabajos (el catálogo de eventos y el ejecutor de trabajos crean lo suyo por compañía): aquí no se siembran. No hay permiso nuevo (orders.overdue_override es del
     Lote 257).
   Solo AGREGA. Idempotente.
   ---------------------------------------------------------------------------- */
IF COL_LENGTH(N'dbo.Tenant', N'AuthRequestExpiryHours') IS NULL
    ALTER TABLE dbo.Tenant ADD AuthRequestExpiryHours INT NOT NULL CONSTRAINT DF_Tenant_AuthRequestExpiryHours DEFAULT 48;
GO
IF OBJECT_ID(N'dbo.CK_Tenant_AuthRequestExpiryHours', N'C') IS NULL
    ALTER TABLE dbo.Tenant ADD CONSTRAINT CK_Tenant_AuthRequestExpiryHours CHECK (AuthRequestExpiryHours BETWEEN 1 AND 720);
GO
IF OBJECT_ID(N'dbo.ClientOverdueAuthorization', N'U') IS NULL CREATE TABLE dbo.ClientOverdueAuthorization (
    ClientOverdueAuthorizationId INT IDENTITY(1,1) CONSTRAINT PK_ClientOverdueAuthorization PRIMARY KEY,
    PublicId         UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_ClientOverdueAuthorization_PublicId DEFAULT NEWID(),
    TenantId         INT NOT NULL CONSTRAINT FK_ClientOverdueAuthorization_Tenant REFERENCES dbo.Tenant(TenantId),
    ClientId         INT NOT NULL CONSTRAINT FK_ClientOverdueAuthorization_Client REFERENCES dbo.Client(ClientId),
    ValidUntil       DATE NOT NULL,
    MaxAmount        DECIMAL(18,2) NOT NULL,
    UsedAmount       DECIMAL(18,2) NOT NULL CONSTRAINT DF_ClientOverdueAuthorization_UsedAmount DEFAULT 0,
    Note             NVARCHAR(500) NULL,
    GrantedBy        INT NOT NULL CONSTRAINT FK_ClientOverdueAuthorization_GrantedBy REFERENCES dbo.AspNetUsers(Id),
    GrantedAtUtc     DATETIME2 NOT NULL,
    RevokedAtUtc     DATETIME2 NULL,
    RevokedBy        INT NULL CONSTRAINT FK_ClientOverdueAuthorization_RevokedBy REFERENCES dbo.AspNetUsers(Id),
    RevokeNote       NVARCHAR(500) NULL,
    IsActive         BIT NOT NULL CONSTRAINT DF_ClientOverdueAuthorization_IsActive DEFAULT 1,
    CONSTRAINT CK_ClientOverdueAuthorization_Amounts CHECK (MaxAmount > 0 AND MaxAmount <= 100000000 AND UsedAmount >= 0),
    CONSTRAINT CK_ClientOverdueAuthorization_Revoked CHECK ((RevokedAtUtc IS NULL AND RevokedBy IS NULL) OR RevokedAtUtc IS NOT NULL)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_ClientOverdueAuthorization_PublicId' AND object_id = OBJECT_ID('dbo.ClientOverdueAuthorization'))
    CREATE UNIQUE INDEX UX_ClientOverdueAuthorization_PublicId ON dbo.ClientOverdueAuthorization(PublicId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_ClientOverdueAuthorization_Open' AND object_id = OBJECT_ID('dbo.ClientOverdueAuthorization'))
    EXEC(N'CREATE UNIQUE INDEX UX_ClientOverdueAuthorization_Open ON dbo.ClientOverdueAuthorization(TenantId, ClientId) WHERE RevokedAtUtc IS NULL AND IsActive = 1;');
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_ClientOverdueAuthorization_Client' AND object_id = OBJECT_ID('dbo.ClientOverdueAuthorization'))
    CREATE INDEX IX_ClientOverdueAuthorization_Client ON dbo.ClientOverdueAuthorization(TenantId, ClientId, GrantedAtUtc);
GO
IF OBJECT_ID(N'dbo.SalesOrderAuthRequest', N'U') IS NULL CREATE TABLE dbo.SalesOrderAuthRequest (
    SalesOrderAuthRequestId INT IDENTITY(1,1) CONSTRAINT PK_SalesOrderAuthRequest PRIMARY KEY,
    PublicId         UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_SalesOrderAuthRequest_PublicId DEFAULT NEWID(),
    TenantId         INT NOT NULL CONSTRAINT FK_SalesOrderAuthRequest_Tenant REFERENCES dbo.Tenant(TenantId),
    SalesOrderId     INT NOT NULL CONSTRAINT FK_SalesOrderAuthRequest_Order REFERENCES dbo.SalesOrder(SalesOrderId),
    ClientId         INT NOT NULL CONSTRAINT FK_SalesOrderAuthRequest_Client REFERENCES dbo.Client(ClientId),
    Kind             NVARCHAR(20) NOT NULL CONSTRAINT DF_SalesOrderAuthRequest_Kind DEFAULT N'OVERDUE',
    Status           NVARCHAR(20) NOT NULL CONSTRAINT DF_SalesOrderAuthRequest_Status DEFAULT N'PENDING',
    RequestedBy      INT NOT NULL CONSTRAINT FK_SalesOrderAuthRequest_RequestedBy REFERENCES dbo.AspNetUsers(Id),
    RequestedAtUtc   DATETIME2 NOT NULL,
    RequestNote      NVARCHAR(500) NULL,
    OverdueAmount    DECIMAL(18,2) NOT NULL CONSTRAINT DF_SalesOrderAuthRequest_OverdueAmount DEFAULT 0,
    OldestDaysOverdue INT NULL,
    OrderTotal       DECIMAL(18,2) NOT NULL CONSTRAINT DF_SalesOrderAuthRequest_OrderTotal DEFAULT 0,
    ExpiresAtUtc     DATETIME2 NOT NULL,
    DecidedBy        INT NULL CONSTRAINT FK_SalesOrderAuthRequest_DecidedBy REFERENCES dbo.AspNetUsers(Id),
    DecidedAtUtc     DATETIME2 NULL,
    DecisionNote     NVARCHAR(500) NULL,
    ClientAuthorizationId INT NULL CONSTRAINT FK_SalesOrderAuthRequest_ClientAuthorization REFERENCES dbo.ClientOverdueAuthorization(ClientOverdueAuthorizationId),
    CONSTRAINT CK_SalesOrderAuthRequest_Kind CHECK (Kind IN (N'OVERDUE')),
    CONSTRAINT CK_SalesOrderAuthRequest_Status CHECK (Status IN (N'PENDING', N'APPROVED', N'REJECTED', N'EXPIRED', N'WITHDRAWN')),
    CONSTRAINT CK_SalesOrderAuthRequest_Decided CHECK ((Status = N'PENDING' AND DecidedAtUtc IS NULL) OR (Status <> N'PENDING' AND DecidedAtUtc IS NOT NULL)),
    CONSTRAINT CK_SalesOrderAuthRequest_Amounts CHECK (OverdueAmount >= 0 AND OrderTotal >= 0)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_SalesOrderAuthRequest_PublicId' AND object_id = OBJECT_ID('dbo.SalesOrderAuthRequest'))
    CREATE UNIQUE INDEX UX_SalesOrderAuthRequest_PublicId ON dbo.SalesOrderAuthRequest(PublicId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_SalesOrderAuthRequest_Pending' AND object_id = OBJECT_ID('dbo.SalesOrderAuthRequest'))
    EXEC(N'CREATE UNIQUE INDEX UX_SalesOrderAuthRequest_Pending ON dbo.SalesOrderAuthRequest(SalesOrderId) WHERE Status = N''PENDING'';');
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_SalesOrderAuthRequest_Status' AND object_id = OBJECT_ID('dbo.SalesOrderAuthRequest'))
    CREATE INDEX IX_SalesOrderAuthRequest_Status ON dbo.SalesOrderAuthRequest(TenantId, Status, ExpiresAtUtc) INCLUDE (SalesOrderId, ClientId, RequestedBy);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_SalesOrderAuthRequest_RequestedBy' AND object_id = OBJECT_ID('dbo.SalesOrderAuthRequest'))
    CREATE INDEX IX_SalesOrderAuthRequest_RequestedBy ON dbo.SalesOrderAuthRequest(TenantId, RequestedBy, RequestedAtUtc);
GO
IF OBJECT_ID(N'dbo.UserOverdueAuthLimit', N'U') IS NULL CREATE TABLE dbo.UserOverdueAuthLimit (
    UserOverdueAuthLimitId INT IDENTITY(1,1) CONSTRAINT PK_UserOverdueAuthLimit PRIMARY KEY,
    TenantId         INT NOT NULL CONSTRAINT FK_UserOverdueAuthLimit_Tenant REFERENCES dbo.Tenant(TenantId),
    UserId           INT NOT NULL CONSTRAINT FK_UserOverdueAuthLimit_User REFERENCES dbo.AspNetUsers(Id),
    MaxAmount        DECIMAL(18,2) NOT NULL,
    UpdatedBy        INT NULL CONSTRAINT FK_UserOverdueAuthLimit_UpdatedBy REFERENCES dbo.AspNetUsers(Id),
    UpdatedAtUtc     DATETIME2 NOT NULL,
    IsActive         BIT NOT NULL CONSTRAINT DF_UserOverdueAuthLimit_IsActive DEFAULT 1,
    CONSTRAINT CK_UserOverdueAuthLimit_Amount CHECK (MaxAmount > 0 AND MaxAmount <= 100000000)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_UserOverdueAuthLimit_User' AND object_id = OBJECT_ID('dbo.UserOverdueAuthLimit'))
    CREATE UNIQUE INDEX UX_UserOverdueAuthLimit_User ON dbo.UserOverdueAuthLimit(TenantId, UserId);
GO
MERGE dbo.LookupCode AS t
USING (VALUES
    (N'SALES_AUTH', N'{"es":"Autorización de ventas con vencido (solicitudes, promesas de pago y topes)","en":"Overdue sales authorization (requests, payment promises and limits)"}', 205)
) AS s (Code, LabelJson, Srt)
ON t.Entity = N'EntityType' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (N'EntityType', s.Code, s.LabelJson, s.Srt, 1, 1);
GO

/* ----------------------------------------------------------------------------
   2026-12-08 — Lote 259: IIF de QuickBooks con el IVU por componente (docs/lote259-decisiones.md).
   - dbo.Tenant.QuickBooksTaxItemsJson (Ajustes → Operación → QuickBooks, «Ítem de impuesto por componente»): código del componente de IVU de las tasas de la compañía
     (STATE, CITY…) → nombre del ítem de impuesto en QuickBooks, en JSON ({"CITY":"Sales Tax Municipal","STATE":"Sales Tax Estatal"}). NULL = sin mapa: el IVU de cada
     factura sigue saliendo en UNA línea con el ítem de IVU de siempre (QuickBooksTaxItem). Mismo patrón que QuickBooksTermsJson (Lote 225).
   - No hay permiso nuevo (los ajustes de QuickBooks se cambian con admin.tenant, como siempre) ni datos que cargar.
   Solo AGREGA. Idempotente.
   ---------------------------------------------------------------------------- */
IF COL_LENGTH(N'dbo.Tenant', N'QuickBooksTaxItemsJson') IS NULL
    ALTER TABLE dbo.Tenant ADD QuickBooksTaxItemsJson NVARCHAR(2000) NULL;
GO

/* ----------------------------------------------------------------------------
   2026-12-09 — Lote 260: La forma de pago de una orden de venta no puede ser más flexible que la del perfil del cliente (docs/lote260-decisiones.md).
   - dbo.SalesOrder.PaymentChangeNote NVARCHAR(300) NULL: el motivo con que alguien con sales.payment.loosen escogió una forma de pago MÁS FLEXIBLE que el término de
     pago del perfil del cliente. NULL = no se aflojó (las órdenes de antes del lote quedan así; no se rellenan).
   - Permiso sales.payment.loosen (BILLING) «Cambiar la forma de pago de una orden a una más flexible». Por ahora solo lo traen el supervisor de ventas (SalesSupervisor)
     y el administrador de la compañía (TenantAdmin): se agrega a esas dos plantillas y se propaga a los roles YA clonados de cada compañía con ese mismo nombre
     (una sola vez, marca L260_PAYMENT_LOOSEN_PERM; solo agrega, nunca quita). Ventas (Sales) y Oficina de ventas (SalesOffice) NO lo reciben.
   Solo AGREGA. Idempotente.
   ---------------------------------------------------------------------------- */
IF COL_LENGTH(N'dbo.SalesOrder', N'PaymentChangeNote') IS NULL
    ALTER TABLE dbo.SalesOrder ADD PaymentChangeNote NVARCHAR(300) NULL;
GO
IF NOT EXISTS (SELECT 1 FROM dbo.Permission WHERE Code = 'sales.payment.loosen')
    INSERT INTO dbo.Permission (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES ('sales.payment.loosen', (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'BILLING'),
            N'{"es":"Cambiar la forma de pago de una orden a una más flexible","en":"Change an order''s payment method to a more flexible one"}', 1);
GO
IF NOT EXISTS (SELECT 1 FROM dbo.AppliedMigration WHERE Code = 'L260_PAYMENT_LOOSEN_PERM')
BEGIN
    -- las plantillas (TenantId NULL) y los roles YA clonados de cada compañía que se llaman como ellas: TenantAdmin y SalesSupervisor (solo agrega)
    INSERT INTO dbo.RolePermission (RoleId, PermissionId)
    SELECT DISTINCT r.RoleId, pm.PermissionId
    FROM dbo.Role r
    JOIN dbo.Permission pm ON pm.Code = 'sales.payment.loosen'
    WHERE r.IsActive = 1 AND r.Name IN ('TenantAdmin', 'SalesSupervisor')
      AND NOT EXISTS (SELECT 1 FROM dbo.RolePermission x WHERE x.RoleId = r.RoleId AND x.PermissionId = pm.PermissionId);
    INSERT INTO dbo.AppliedMigration (Code) VALUES ('L260_PAYMENT_LOOSEN_PERM');
END
GO

/* ----------------------------------------------------------------------------
   2026-12-09 — Lote 261: Confirmación del envío del pedido de venta (docs/lote261-decisiones.md).
   - dbo.Tenant.SalesSubmitReauthMode NVARCHAR(16) NOT NULL DEFAULT 'ALWAYS' (política de seguridad de la compañía, Ajustes → Seguridad): cómo se confirma «Enviar pedido».
     ALWAYS (por omisión, como hasta hoy: contraseña y código MFA en cada envío; la huella en el teléfono con la verificación reciente de la sesión) | WINDOW (el primer
     envío pide contraseña y MFA y renueva la verificación de la sesión; los siguientes, dentro de la ventana Aal2WindowMinutes, se confirman con authMethod = SESSION sin
     pedir nada) | TRUSTED_NETWORK (desde la red de confianza de la compañía, con la función encendida y la persona elegible como en el inicio de sesión, el envío con
     contraseña NO pide el código MFA; fuera de esa red, como ALWAYS). CHECK CK_Tenant_SalesSubmitReauthMode. Las compañías existentes quedan en ALWAYS (sin cambio).
   - dbo.SalesOrder.SubmittedWithAuth: el CHECK CK_SalesOrder_SubmittedWithAuth (Lote 223) se vuelve a crear con SESSION (BIOMETRIC | PASSWORD | SESSION).
   - No hay permiso nuevo (el ajuste se cambia con admin.tenant como el resto de la política; GET /sales-orders/submit-auth pide sales.create) ni datos que cargar.
   Solo AGREGA. Idempotente.
   ---------------------------------------------------------------------------- */
IF COL_LENGTH(N'dbo.Tenant', N'SalesSubmitReauthMode') IS NULL
    ALTER TABLE dbo.Tenant ADD SalesSubmitReauthMode NVARCHAR(16) NOT NULL CONSTRAINT DF_Tenant_SalesSubmitReauthMode DEFAULT N'ALWAYS';
GO
IF OBJECT_ID(N'dbo.CK_Tenant_SalesSubmitReauthMode', N'C') IS NULL
    ALTER TABLE dbo.Tenant ADD CONSTRAINT CK_Tenant_SalesSubmitReauthMode CHECK (SalesSubmitReauthMode IN (N'ALWAYS', N'WINDOW', N'TRUSTED_NETWORK'));
GO
IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_SalesOrder_SubmittedWithAuth' AND parent_object_id = OBJECT_ID(N'dbo.SalesOrder') AND definition NOT LIKE '%SESSION%')
    ALTER TABLE dbo.SalesOrder DROP CONSTRAINT CK_SalesOrder_SubmittedWithAuth;
GO
IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_SalesOrder_SubmittedWithAuth' AND parent_object_id = OBJECT_ID(N'dbo.SalesOrder'))
    ALTER TABLE dbo.SalesOrder ADD CONSTRAINT CK_SalesOrder_SubmittedWithAuth CHECK (SubmittedWithAuth IN ('BIOMETRIC', 'PASSWORD', 'SESSION'));
GO

/* ----------------------------------------------------------------------------
   2026-12-09 — Lote 262: Recibo con lotes obligatorios y recibo repartido en varias posiciones y lotes (docs/lote262-decisiones.md).
   - Índice filtrado IX_ReceiptLine_AsnLine sobre dbo.ReceiptLine(AsnLineId) INCLUDE (ReceivedQty, PostedQty) WHERE AsnLineId IS NOT NULL: una línea del aviso de
     llegada (o de la orden de compra) puede recibirse ahora en varias líneas «hermanas» del recibo (otra posición, otro lote); el servicio reparte lo esperado entre
     ellas y la sincronización del aparato suma lo asentado por línea del aviso. ReceiptLine.AsnLineId nunca fue único: no cambia la estructura de la tabla.
   - El vencimiento obligatorio de los productos por lote es una regla del servidor: no hay columnas, permisos ni datos nuevos. ANTES de desplegar, correr la consulta
     de diagnóstico de docs/lote262-decisiones.md (lotes con existencia y sin vencimiento, recibos abiertos y avisos con lote sin vencimiento).
   Solo AGREGA. Idempotente.
   ---------------------------------------------------------------------------- */
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_ReceiptLine_AsnLine' AND object_id = OBJECT_ID('dbo.ReceiptLine'))
    CREATE INDEX IX_ReceiptLine_AsnLine ON dbo.ReceiptLine(AsnLineId) INCLUDE (ReceivedQty, PostedQty) WHERE AsnLineId IS NOT NULL;
GO

/* ----------------------------------------------------------------------------
   2026-12-09 — Lote 263: Despacho por orden: modo de despacho, zonas con hora de corte y día de despacho de la orden de venta (docs/lote263-decisiones.md).
   - dbo.Tenant.SalesDispatchMode VARCHAR(10) NOT NULL DEFAULT 'BATCH' (Ajustes → Operación → Ventas): BATCH (por lotes, como hasta hoy) | ORDER (por orden).
     CHECK CK_Tenant_SalesDispatchMode. Las compañías existentes quedan en BATCH (sin cambio).
   - dbo.ZoneGroup.CutoffTime TIME(0) NULL: hora de corte del nivel de zona (NULL = sin corte, como Metro). Una orden solicitada hasta esa hora INCLUSIVE sale ese día;
     después, el siguiente día hábil. UNA SOLA VEZ (marca L263_ISLA_CUTOFF) se le pone 11:00 a los niveles ISLA que no tengan corte; si después alguien lo quita o lo
     cambia, el script no lo vuelve a poner.
   - dbo.Client.ForcedDispatchZoneId INT NULL (FK_Client_ForcedDispatchZone → DispatchZone): zona de despacho forzada del cliente; gana sobre la del consignatario.
   - dbo.SalesOrder.DispatchZoneId INT NULL (FK_SalesOrder_DispatchZone → DispatchZone) y dbo.SalesOrder.DispatchDate DATE NULL: la zona de la orden (forzada del cliente o
     por código postal y pueblo del consignatario; NULL en recogida o sin zona) y el día en que sale (fijado al solicitar o autorizar). Las órdenes de antes quedan en
     NULL (no se rellenan; «Asignar zona» en Zonas de despacho les pone la zona a las solicitadas y parciales).
   - Índice IX_SalesOrder_DispatchBoard (TenantId, StatusCodeId, DispatchDate) INCLUDE (DispatchZoneId, IsUrgent, RequestedAtUtc) para el tablero de despacho.
   - No hay permiso nuevo (el modo se cambia con admin.tenant; la hora de corte con fleet.manage; la zona forzada con clients.update) ni estatus nuevos.
   Solo AGREGA. Idempotente.
   ---------------------------------------------------------------------------- */
IF COL_LENGTH(N'dbo.Tenant', N'SalesDispatchMode') IS NULL
    ALTER TABLE dbo.Tenant ADD SalesDispatchMode VARCHAR(10) NOT NULL CONSTRAINT DF_Tenant_SalesDispatchMode DEFAULT 'BATCH';
GO
IF OBJECT_ID(N'dbo.CK_Tenant_SalesDispatchMode', N'C') IS NULL
    ALTER TABLE dbo.Tenant ADD CONSTRAINT CK_Tenant_SalesDispatchMode CHECK (SalesDispatchMode IN ('BATCH', 'ORDER'));
GO
IF COL_LENGTH(N'dbo.ZoneGroup', N'CutoffTime') IS NULL
    ALTER TABLE dbo.ZoneGroup ADD CutoffTime TIME(0) NULL;
GO
IF COL_LENGTH(N'dbo.Client', N'ForcedDispatchZoneId') IS NULL
    ALTER TABLE dbo.Client ADD ForcedDispatchZoneId INT NULL CONSTRAINT FK_Client_ForcedDispatchZone REFERENCES dbo.DispatchZone(DispatchZoneId);
GO
IF COL_LENGTH(N'dbo.SalesOrder', N'DispatchZoneId') IS NULL
    ALTER TABLE dbo.SalesOrder ADD DispatchZoneId INT NULL CONSTRAINT FK_SalesOrder_DispatchZone REFERENCES dbo.DispatchZone(DispatchZoneId);
GO
IF COL_LENGTH(N'dbo.SalesOrder', N'DispatchDate') IS NULL
    ALTER TABLE dbo.SalesOrder ADD DispatchDate DATE NULL;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_SalesOrder_DispatchBoard' AND object_id = OBJECT_ID('dbo.SalesOrder'))
    CREATE INDEX IX_SalesOrder_DispatchBoard ON dbo.SalesOrder(TenantId, StatusCodeId, DispatchDate) INCLUDE (DispatchZoneId, IsUrgent, RequestedAtUtc);
GO
IF NOT EXISTS (SELECT 1 FROM dbo.AppliedMigration WHERE Code = 'L263_ISLA_CUTOFF')
BEGIN
    -- el nivel ISLA de cada compañía (código exacto, como lo crea la migración de Colavora) sale a las 11:00 si no tenía corte; Metro y los demás quedan sin corte
    UPDATE dbo.ZoneGroup SET CutoffTime = '11:00' WHERE Code = N'ISLA' AND CutoffTime IS NULL;
    INSERT INTO dbo.AppliedMigration (Code) VALUES ('L263_ISLA_CUTOFF');
END
GO

/* ----------------------------------------------------------------------------
   2026-12-09 — Lote 264: Despacho por orden: tablero, documento de despacho DSP-##### y aviso al almacén (docs/lote264-decisiones.md).
   - dbo.SalesDispatchDocument: el documento de despacho de una orden de venta (número DSP-##### asignado en la PRIMERA impresión, uno por orden; PrintCount sube en
     cada impresión, con quién y cuándo). Únicos UQ_SalesDispatchDocument_Order (TenantId, SalesOrderId) y UQ_SalesDispatchDocument_Number (TenantId, Number);
     FK compuesta FK_SalesDispatchDocument_Order (SalesOrderId, TenantId) → SalesOrder; CHECK CK_SalesDispatchDocument_PrintCount (>= 0). Nunca se borra.
   - CK_NumberSequence_Kind admite DISPATCHDOC (el contador del documento de despacho; patrón de fábrica DSP-#####, configurable en Ajustes → Numeración).
   - dbo.NotificationRuleChannel.SingleMessage BIT NOT NULL DEFAULT 0: «Un solo correo para todos» (solo el canal EMAIL): un correo por grupo con todos en «Para»
     y un solo renglón en el Registro de avisos. Las reglas que ya existen quedan en 0 (un correo por persona, como siempre).
   - El evento SALES_ORDER_TO_DISPATCH («Orden de venta por despachar (almacén)») vive en código; sus dos reglas administradas (campana activa y correo al grupo
     apagado) las crea el servidor solo, con la primera orden que se solicite en cada compañía. Sin permisos ni estatus nuevos.
   Solo AGREGA. Idempotente.
   ---------------------------------------------------------------------------- */
IF OBJECT_ID(N'dbo.SalesDispatchDocument', N'U') IS NULL CREATE TABLE dbo.SalesDispatchDocument (
    SalesDispatchDocumentId INT IDENTITY(1,1) CONSTRAINT PK_SalesDispatchDocument PRIMARY KEY,
    PublicId                UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_SalesDispatchDocument_PublicId DEFAULT NEWID(),
    TenantId                INT NOT NULL CONSTRAINT FK_SalesDispatchDocument_Tenant REFERENCES dbo.Tenant(TenantId),
    SalesOrderId            INT NOT NULL,
    Number                  NVARCHAR(40) NOT NULL,
    IssuedAtUtc             DATETIME2 NOT NULL CONSTRAINT DF_SalesDispatchDocument_IssuedAtUtc DEFAULT SYSUTCDATETIME(),
    IssuedBy                INT NULL CONSTRAINT FK_SalesDispatchDocument_IssuedBy REFERENCES dbo.AspNetUsers(Id),
    PrintCount              INT NOT NULL CONSTRAINT DF_SalesDispatchDocument_PrintCount DEFAULT 0,
    LastPrintedAtUtc        DATETIME2 NULL,
    LastPrintedBy           INT NULL CONSTRAINT FK_SalesDispatchDocument_LastPrintedBy REFERENCES dbo.AspNetUsers(Id),
    RowVersion              ROWVERSION NOT NULL,
    CONSTRAINT UQ_SalesDispatchDocument_PublicId UNIQUE (PublicId),
    CONSTRAINT UQ_SalesDispatchDocument_Order UNIQUE (TenantId, SalesOrderId),
    CONSTRAINT UQ_SalesDispatchDocument_Number UNIQUE (TenantId, Number),
    CONSTRAINT FK_SalesDispatchDocument_Order FOREIGN KEY (SalesOrderId, TenantId) REFERENCES dbo.SalesOrder(SalesOrderId, TenantId),
    CONSTRAINT CK_SalesDispatchDocument_PrintCount CHECK (PrintCount >= 0)
);
GO
-- tipo de contador DISPATCHDOC (documento de despacho)
IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_NumberSequence_Kind' AND parent_object_id = OBJECT_ID('dbo.NumberSequence')
           AND definition NOT LIKE '%DISPATCHDOC%')
    ALTER TABLE dbo.NumberSequence DROP CONSTRAINT CK_NumberSequence_Kind;
GO
IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_NumberSequence_Kind' AND parent_object_id = OBJECT_ID('dbo.NumberSequence'))
    ALTER TABLE dbo.NumberSequence ADD CONSTRAINT CK_NumberSequence_Kind CHECK (Kind IN ('ORDER','INVOICE','PACKAGE','PACKBATCH','WORKORDER','TRIP','RECEIPT','CYCLECOUNT','CROSSDOCK','PURCHASE','RENTAL','RENTALRETURN','MANUALISSUE','MULTIADJUST','SALESORDER','BILLINVOICE','CREDITNOTE','SALESRETURN','CODREMIT','DRIVERSETTLE','WAYBILL','EXITNOTICE','ASN','ACCTPURCH','ACCTDISP','RECEIPTGROUP','KITASSEMBLY','KITDISASSEMBLY','CLAIM','DISPATCHDOC'));
GO
IF COL_LENGTH(N'dbo.NotificationRuleChannel', N'SingleMessage') IS NULL
    ALTER TABLE dbo.NotificationRuleChannel ADD SingleMessage BIT NOT NULL CONSTRAINT DF_NotificationRuleChannel_SingleMessage DEFAULT 0;
GO

/* ----------------------------------------------------------------------------
   2026-12-09 — Lote 266: Pedido de venta sin conexión en la app del vendedor — servidor y contrato (docs/lote266-decisiones.md).
   - dbo.SalesOrder.ClientOrderKey UNIQUEIDENTIFIER NULL: la clave del pedido creada en el teléfono (UUID); repetir la subida nunca duplica la orden. NULL = la orden no
     vino de la app sin conexión (todas las de antes del lote).
   - dbo.SalesOrder.ClientRevision INT NULL: la revisión del pedido del teléfono que quedó aplicada (una igual o menor no se vuelve a aplicar).
   - dbo.SalesOrder.CapturedOfflineAtUtc DATETIME2 NULL: cuándo se tomó el pedido en el teléfono.
   - Índice único filtrado UX_SalesOrder_ClientOrderKey (TenantId, ClientOrderKey) WHERE ClientOrderKey IS NOT NULL: una sola orden por clave en cada compañía (dos
     subidas a la vez con la misma clave: la segunda choca con el índice y relee la primera).
   - dbo.Tenant.SalesOfflineMaxAgeHours INT NOT NULL DEFAULT 72 (Ajustes → Operación → Ventas): horas que vale la descarga de ventas del teléfono para tomar pedidos sin
     conexión; CHECK CK_Tenant_SalesOfflineMaxAgeHours (1 a 720). Las compañías existentes quedan en 72.
   - Permiso sales.offline (BILLING) «Tomar pedidos sin conexión» / «Take orders offline». Se agrega a las plantillas Sales, SalesOffice, SalesSupervisor y TenantAdmin y
     se propaga, UNA sola vez (marca L266_SALES_OFFLINE_PERM), a los roles YA clonados de cada compañía con esos nombres y a todo rol activo que ya tenga sales.create
     (los endpoints exigen los dos). Solo agrega, nunca quita.
   - No hay estatus nuevos (el pedido usa los de la orden de venta vía StatusService) ni datos que cargar.
   Solo AGREGA. Idempotente.
   ---------------------------------------------------------------------------- */
IF COL_LENGTH(N'dbo.SalesOrder', N'ClientOrderKey') IS NULL
    ALTER TABLE dbo.SalesOrder ADD ClientOrderKey UNIQUEIDENTIFIER NULL;
GO
IF COL_LENGTH(N'dbo.SalesOrder', N'ClientRevision') IS NULL
    ALTER TABLE dbo.SalesOrder ADD ClientRevision INT NULL;
GO
IF COL_LENGTH(N'dbo.SalesOrder', N'CapturedOfflineAtUtc') IS NULL
    ALTER TABLE dbo.SalesOrder ADD CapturedOfflineAtUtc DATETIME2 NULL;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_SalesOrder_ClientOrderKey' AND object_id = OBJECT_ID('dbo.SalesOrder'))
    EXEC(N'CREATE UNIQUE INDEX UX_SalesOrder_ClientOrderKey ON dbo.SalesOrder(TenantId, ClientOrderKey) WHERE ClientOrderKey IS NOT NULL;');
GO
IF COL_LENGTH(N'dbo.Tenant', N'SalesOfflineMaxAgeHours') IS NULL
    ALTER TABLE dbo.Tenant ADD SalesOfflineMaxAgeHours INT NOT NULL CONSTRAINT DF_Tenant_SalesOfflineMaxAgeHours DEFAULT 72;
GO
IF OBJECT_ID(N'dbo.CK_Tenant_SalesOfflineMaxAgeHours', N'C') IS NULL
    ALTER TABLE dbo.Tenant ADD CONSTRAINT CK_Tenant_SalesOfflineMaxAgeHours CHECK (SalesOfflineMaxAgeHours BETWEEN 1 AND 720);
GO
IF NOT EXISTS (SELECT 1 FROM dbo.Permission WHERE Code = 'sales.offline')
    INSERT INTO dbo.Permission (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES ('sales.offline', (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'BILLING'),
            N'{"es":"Tomar pedidos sin conexión","en":"Take orders offline"}', 1);
GO
IF NOT EXISTS (SELECT 1 FROM dbo.AppliedMigration WHERE Code = 'L266_SALES_OFFLINE_PERM')
BEGIN
    -- las plantillas (TenantId NULL) y los roles YA clonados de cada compañía que se llaman como ellas, más todo rol activo que ya tenga sales.create (solo agrega)
    INSERT INTO dbo.RolePermission (RoleId, PermissionId)
    SELECT DISTINCT r.RoleId, pm.PermissionId
    FROM dbo.Role r
    JOIN dbo.Permission pm ON pm.Code = 'sales.offline'
    WHERE r.IsActive = 1
      AND (r.Name IN ('Sales', 'SalesOffice', 'SalesSupervisor', 'TenantAdmin')
           OR EXISTS (SELECT 1 FROM dbo.RolePermission c JOIN dbo.Permission pc ON pc.PermissionId = c.PermissionId
                      WHERE c.RoleId = r.RoleId AND pc.Code = 'sales.create'))
      AND NOT EXISTS (SELECT 1 FROM dbo.RolePermission x WHERE x.RoleId = r.RoleId AND x.PermissionId = pm.PermissionId);
    INSERT INTO dbo.AppliedMigration (Code) VALUES ('L266_SALES_OFFLINE_PERM');
END
GO

/* ----------------------------------------------------------------------------
   2026-12-10 (Lote 269) — Fecha del documento en recibo y orden de compra (docs/lote269-diseno.md, docs/lote269-decisiones.md).
   - dbo.ReceiptHeader.ReceivedDate DATE NULL: la fecha del documento elegida para el recibo (día de la compañía). NULL = «el día en que se confirme» (como antes del
     lote). Al confirmar, ReceivedAtUtc pasa a ser la fecha EFECTIVA: ahora si la fecha es hoy; 23:59:59 hora de la compañía de ese día si es anterior.
   - dbo.ReceiptHeader.ConfirmedAtUtc DATETIME2 NULL: el momento REAL de la confirmación. Los recibos ya confirmados se respaldan con su ReceivedAtUtc (sin
     conversión de zona); los abiertos quedan en NULL.
   - dbo.InventoryTransaction.EffectiveAtUtc DATETIME2 NULL: instante efectivo del movimiento cuando es anterior a la captura (NULL = CreatedAtUtc; CreatedAtUtc y
     CreatedBy siguen siendo el momento y la persona reales) + índice filtrado IX_InvTxn_Effective (ProductId, EffectiveAtUtc) WHERE EffectiveAtUtc IS NOT NULL.
     No se tocan movimientos, saldos, lotes ni capas ya creados.
   - dbo.Tenant.ReceiptBackdateDays INT NOT NULL DEFAULT 7 (Ajustes → Operación → Almacén): días hacia atrás para fechar un recibo sin el permiso de abajo;
     CHECK CK_Tenant_ReceiptBackdateDays (0 a 365). Las compañías existentes quedan en 7.
   - Permiso warehouse.receive_backdate (WAREHOUSE) «Recibir con fecha anterior al límite» / «Receive with a date before the limit». Se propaga UNA sola vez
     (marca L269_RECEIVE_BACKDATE_PERM) a las plantillas y a los roles YA clonados de cada compañía que tengan warehouse.manage, más TenantAdmin (por nombre).
     Solo agrega, nunca quita.
   - Sin estatus nuevos. Solo AGREGA. Idempotente.
   ---------------------------------------------------------------------------- */
IF COL_LENGTH(N'dbo.ReceiptHeader', N'ReceivedDate') IS NULL
    ALTER TABLE dbo.ReceiptHeader ADD ReceivedDate DATE NULL;
GO
IF COL_LENGTH(N'dbo.ReceiptHeader', N'ConfirmedAtUtc') IS NULL
    ALTER TABLE dbo.ReceiptHeader ADD ConfirmedAtUtc DATETIME2 NULL;
GO
UPDATE dbo.ReceiptHeader SET ConfirmedAtUtc = ReceivedAtUtc WHERE ReceivedAtUtc IS NOT NULL AND ConfirmedAtUtc IS NULL;
GO
IF COL_LENGTH(N'dbo.InventoryTransaction', N'EffectiveAtUtc') IS NULL
    ALTER TABLE dbo.InventoryTransaction ADD EffectiveAtUtc DATETIME2 NULL;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_InvTxn_Effective' AND object_id = OBJECT_ID('dbo.InventoryTransaction'))
    EXEC(N'CREATE INDEX IX_InvTxn_Effective ON dbo.InventoryTransaction(ProductId, EffectiveAtUtc) WHERE EffectiveAtUtc IS NOT NULL;');
GO
IF COL_LENGTH(N'dbo.Tenant', N'ReceiptBackdateDays') IS NULL
    ALTER TABLE dbo.Tenant ADD ReceiptBackdateDays INT NOT NULL CONSTRAINT DF_Tenant_ReceiptBackdateDays DEFAULT 7;
GO
IF OBJECT_ID(N'dbo.CK_Tenant_ReceiptBackdateDays', N'C') IS NULL
    ALTER TABLE dbo.Tenant ADD CONSTRAINT CK_Tenant_ReceiptBackdateDays CHECK (ReceiptBackdateDays BETWEEN 0 AND 365);
GO
IF NOT EXISTS (SELECT 1 FROM dbo.Permission WHERE Code = 'warehouse.receive_backdate')
    INSERT INTO dbo.Permission (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES ('warehouse.receive_backdate', (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'WAREHOUSE'),
            N'{"es":"Recibir con fecha anterior al límite","en":"Receive with a date before the limit"}', 1);
GO
IF NOT EXISTS (SELECT 1 FROM dbo.AppliedMigration WHERE Code = 'L269_RECEIVE_BACKDATE_PERM')
BEGIN
    -- las plantillas (TenantId NULL) y los roles YA clonados de cada compañía que tengan warehouse.manage, más TenantAdmin (solo agrega)
    INSERT INTO dbo.RolePermission (RoleId, PermissionId)
    SELECT DISTINCT r.RoleId, pm.PermissionId
    FROM dbo.Role r
    JOIN dbo.Permission pm ON pm.Code = 'warehouse.receive_backdate'
    WHERE r.IsActive = 1
      AND (r.Name = 'TenantAdmin'
           OR EXISTS (SELECT 1 FROM dbo.RolePermission c JOIN dbo.Permission pc ON pc.PermissionId = c.PermissionId
                      WHERE c.RoleId = r.RoleId AND pc.Code = 'warehouse.manage'))
      AND NOT EXISTS (SELECT 1 FROM dbo.RolePermission x WHERE x.RoleId = r.RoleId AND x.PermissionId = pm.PermissionId);
    INSERT INTO dbo.AppliedMigration (Code) VALUES ('L269_RECEIVE_BACKDATE_PERM');
END
GO

/* ----------------------------------------------------------------------------
   2026-12-10 (Lote 271) — Todos los vendedores con sales.create y sales.offline (pedido de Luis; docs/lote271-decisiones.md).
   - Agrega sales.create y sales.offline a las plantillas de rol de ventas (TenantId NULL: Sales, SalesOffice, SalesSupervisor) y a los roles YA clonados de cada
     compañía que vienen de esas plantillas (mismo nombre), activos. Antes del lote, SalesSupervisor no traía sales.create (ni sus clones).
   - UNA sola vez (marca L271_SELLERS_CREATE_OFFLINE). Solo agrega, nunca quita. Sin estructura ni estatus nuevos. Idempotente.
   ---------------------------------------------------------------------------- */
IF NOT EXISTS (SELECT 1 FROM dbo.AppliedMigration WHERE Code = 'L271_SELLERS_CREATE_OFFLINE')
BEGIN
    INSERT INTO dbo.RolePermission (RoleId, PermissionId)
    SELECT DISTINCT r.RoleId, pm.PermissionId
    FROM dbo.Role r
    JOIN dbo.Permission pm ON pm.Code IN ('sales.create', 'sales.offline')
    WHERE r.IsActive = 1
      AND r.Name IN ('Sales', 'SalesOffice', 'SalesSupervisor')
      AND NOT EXISTS (SELECT 1 FROM dbo.RolePermission x WHERE x.RoleId = r.RoleId AND x.PermissionId = pm.PermissionId);
    INSERT INTO dbo.AppliedMigration (Code) VALUES ('L271_SELLERS_CREATE_OFFLINE');
END
GO

/* ----------------------------------------------------------------------------
   2026-12-10 (Lote 272) — Vistas de sistema del Kárdex por la FECHA EFECTIVA (pedido de Luis: «actualizar los reportes»; docs/lote272-decisiones.md).
   - Desde el Lote 269 la fuente INVENTORY_TRANSACTION filtra y cuenta por EffectiveAtUtc («Fecha y hora»: la del documento cuando se fechó antes de su captura;
     si no, CreatedAtUtc), pero las vistas de sistema 'Kárdex de movimientos' y 'Ajustes de inventario' seguían mostrando y ordenando por CreatedAtUtc
     («Registrado el»). Aquí pasan a EffectiveAtUtc como primera columna y orden (descendente; a igual fecha efectiva, lo registrado más tarde primero) y
     CreatedAtUtc queda como columna secundaria, al final (después de Usuario).
   - Solo UPDATE de ColumnsJson y SortJson de las vistas DE SISTEMA (IsSystem = 1, fuente INVENTORY_TRANSACTION, nombre exacto) que conserven EXACTAMENTE la
     definición original (las que sembró SystemAnalyticsSeeder): nada que una compañía haya creado o copiado se toca. Nombre, descripción, filtro y agrupación
     no cambian. Indicadores y gráficos de movimientos ya van por la fecha efectiva (DateField de la fuente); 'Recepciones con diferencia' ya ordena por
     ReceivedAtUtc, que desde el Lote 269 es la fecha efectiva del recibo: no se tocan.
   - UNA sola vez (marca L272_REPORT_EFFECTIVE_DATE). Sin estructura ni permisos nuevos. Idempotente.
   ---------------------------------------------------------------------------- */
IF NOT EXISTS (SELECT 1 FROM dbo.AppliedMigration WHERE Code = 'L272_REPORT_EFFECTIVE_DATE')
BEGIN
    DECLARE @L272Txn INT = (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'EntityType' AND InternalCode = 'INVENTORY_TRANSACTION');
    DECLARE @L272OldSort NVARCHAR(200) = N'[{"field":"CreatedAtUtc","dir":"desc"}]';
    DECLARE @L272NewSort NVARCHAR(200) = N'[{"field":"EffectiveAtUtc","dir":"desc"},{"field":"CreatedAtUtc","dir":"desc"}]';

    UPDATE dbo.ReportDefinition
    SET ColumnsJson = N'["EffectiveAtUtc","TxnType","Sku","ProductName","Quantity","Position","LotNumber","SerialNumber","RefLabel","Reason","UserName","CreatedAtUtc"]',
        SortJson = @L272NewSort, UpdatedAtUtc = SYSUTCDATETIME()
    WHERE IsSystem = 1 AND BaseEntityTypeLookupId = @L272Txn AND Name = N'Kárdex de movimientos'
      AND ColumnsJson = N'["CreatedAtUtc","TxnType","Sku","ProductName","Quantity","Position","LotNumber","SerialNumber","RefLabel","Reason","UserName"]'
      AND SortJson = @L272OldSort;

    UPDATE dbo.ReportDefinition
    SET ColumnsJson = N'["EffectiveAtUtc","Sku","ProductName","Quantity","Position","LotNumber","Reason","RefLabel","UserName","CreatedAtUtc"]',
        SortJson = @L272NewSort, UpdatedAtUtc = SYSUTCDATETIME()
    WHERE IsSystem = 1 AND BaseEntityTypeLookupId = @L272Txn AND Name = N'Ajustes de inventario'
      AND ColumnsJson = N'["CreatedAtUtc","Sku","ProductName","Quantity","Position","LotNumber","Reason","RefLabel","UserName"]'
      AND SortJson = @L272OldSort;

    INSERT INTO dbo.AppliedMigration (Code) VALUES ('L272_REPORT_EFFECTIVE_DATE');
END
GO

/* ----------------------------------------------------------------------------
   2026-12-11 (Lote 273) — Los vendedores ven los consignatarios del cliente: permiso locations.read («Ver consignatarios») (pedido de Luis).
   - Sin él, en «Nuevo pedido» → «Entrega» → «¿A dónde?» el vendedor solo veía la dirección física del cliente (casi ningún cliente la trae) y no podía escoger una
     dirección de entrega: «El cliente no tiene dirección física: escoge otra o márcalo como recogido.».
   - Agrega locations.read a las plantillas de rol de ventas (TenantId NULL: Sales, SalesOffice, SalesSupervisor) y a los roles YA clonados de cada compañía con
     esos nombres o que ya tengan sales.create (activos). UNA sola vez (marca L273_SALES_LOCATIONS_READ). Solo agrega, nunca quita. Sin estructura nueva. Idempotente.
   ---------------------------------------------------------------------------- */
IF NOT EXISTS (SELECT 1 FROM dbo.AppliedMigration WHERE Code = 'L273_SALES_LOCATIONS_READ')
BEGIN
    INSERT INTO dbo.RolePermission (RoleId, PermissionId)
    SELECT DISTINCT r.RoleId, pm.PermissionId
    FROM dbo.Role r
    JOIN dbo.Permission pm ON pm.Code = 'locations.read'
    WHERE r.IsActive = 1
      AND (r.Name IN ('Sales', 'SalesOffice', 'SalesSupervisor')
           OR EXISTS (SELECT 1 FROM dbo.RolePermission sc JOIN dbo.Permission pc ON pc.PermissionId = sc.PermissionId WHERE sc.RoleId = r.RoleId AND pc.Code = 'sales.create'))
      AND NOT EXISTS (SELECT 1 FROM dbo.RolePermission x WHERE x.RoleId = r.RoleId AND x.PermissionId = pm.PermissionId);
    INSERT INTO dbo.AppliedMigration (Code) VALUES ('L273_SALES_LOCATIONS_READ');
END
GO

/* ----------------------------------------------------------------------------
   2026-12-15 — Medio del pedido (requerimiento 11 de docs/ventas-y-rutas-plan-2026-12-15.md): por qué medio se recibió la orden de venta.
   - dbo.SalesOrder.OrderMediumLookupId (INT NULL, FK a LookupCode; NULL = no se dijo). Lo deja el vendedor al tomar el pedido (web y app); las adiciones y las
     modificaciones conservan el de la orden. Las órdenes de antes quedan en NULL (no se rellenan).
   - Catálogo SalesOrderMedium: IN_PERSON (Visita presencial), PHONE (Llamada telefónica), MESSAGE (Mensaje de texto / WhatsApp), EMAIL (Correo), OTHER (Otro).
   - Sin permisos nuevos (viaja con sales.create como el resto del pedido). Solo agrega. Idempotente.
   ---------------------------------------------------------------------------- */
IF COL_LENGTH(N'dbo.SalesOrder', N'OrderMediumLookupId') IS NULL
    ALTER TABLE dbo.SalesOrder ADD OrderMediumLookupId INT NULL CONSTRAINT FK_SalesOrder_OrderMedium REFERENCES dbo.LookupCode(LookupCodeId);
GO
MERGE dbo.CatalogDomain AS t
USING (VALUES
    (N'SalesOrderMedium', N'{"es":"Medios del pedido de venta","en":"Sales order mediums"}')
) AS s (DomainKey, LabelJson) ON t.DomainKey = s.DomainKey
WHEN NOT MATCHED THEN
    INSERT (DomainKey, Scope, LabelJson, IsSystem, IsActive)
    VALUES (s.DomainKey, 1, s.LabelJson, 1, 1);
GO
MERGE dbo.LookupCode AS t
USING (VALUES
    (N'IN_PERSON', N'{"es":"Visita presencial","en":"In-person visit"}',              10),
    (N'PHONE',     N'{"es":"Llamada telefónica","en":"Phone call"}',                  20),
    (N'MESSAGE',   N'{"es":"Mensaje de texto / WhatsApp","en":"Text message / WhatsApp"}', 30),
    (N'EMAIL',     N'{"es":"Correo","en":"Email"}',                                    40),
    (N'OTHER',     N'{"es":"Otro","en":"Other"}',                                      90)
) AS s (Code, LabelJson, Srt)
ON t.Entity = N'SalesOrderMedium' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (N'SalesOrderMedium', s.Code, s.LabelJson, s.Srt, 1, 1);
GO

/* ----------------------------------------------------------------------------
   2026-12-15 — Visita sin rastreo GPS (requerimiento 5 de docs/ventas-y-rutas-plan-2026-12-15.md): el vendedor registra una visita a un cliente desde la app
   («Ruta de visitas» → «Registrar visita») SIN activar el GPS ni abrir una jornada de rastreo.
   - dbo.SalesFieldVisit.Latitude/Longitude pasan a NULL: las dos NULL = visita «sin rastreo» (no toca la ubicación del cliente ni sale en el mapa del informe).
     CK_SalesFieldVisit_Coords se rehace: las dos o ninguna, y en rango.
   - dbo.SalesFieldSession admite el modo NOTRACK («Sin rastreo»): la jornada del día que junta las visitas registradas sin jornada abierta; la crea el servidor
     ya cerrada (de la primera llegada a la última salida o llegada) y nunca se abre. CK_SalesFieldSession_Mode se rehace con TRACK, CHECKIN y NOTRACK.
   - Sin permisos nuevos (sales.fieldtrack, como el resto de la ruta). Las visitas y jornadas que ya existen no cambian. Idempotente.
   ---------------------------------------------------------------------------- */
IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.SalesFieldVisit') AND name IN (N'Latitude', N'Longitude') AND is_nullable = 0)
BEGIN
    IF OBJECT_ID(N'dbo.CK_SalesFieldVisit_Coords', N'C') IS NOT NULL
        ALTER TABLE dbo.SalesFieldVisit DROP CONSTRAINT CK_SalesFieldVisit_Coords;
    ALTER TABLE dbo.SalesFieldVisit ALTER COLUMN Latitude DECIMAL(9,6) NULL;
    ALTER TABLE dbo.SalesFieldVisit ALTER COLUMN Longitude DECIMAL(9,6) NULL;
END
GO
IF OBJECT_ID(N'dbo.CK_SalesFieldVisit_Coords', N'C') IS NULL
    ALTER TABLE dbo.SalesFieldVisit ADD CONSTRAINT CK_SalesFieldVisit_Coords CHECK ((Latitude IS NULL AND Longitude IS NULL)
        OR (Latitude IS NOT NULL AND Longitude IS NOT NULL AND Latitude BETWEEN -90 AND 90 AND Longitude BETWEEN -180 AND 180));
GO
IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = N'CK_SalesFieldSession_Mode' AND parent_object_id = OBJECT_ID(N'dbo.SalesFieldSession')
           AND definition NOT LIKE N'%NOTRACK%')
    ALTER TABLE dbo.SalesFieldSession DROP CONSTRAINT CK_SalesFieldSession_Mode;
GO
IF OBJECT_ID(N'dbo.CK_SalesFieldSession_Mode', N'C') IS NULL
    ALTER TABLE dbo.SalesFieldSession ADD CONSTRAINT CK_SalesFieldSession_Mode CHECK (Mode IN (N'TRACK', N'CHECKIN', N'NOTRACK'));
GO

/* ----------------------------------------------------------------------------
   2026-12-15 — Venta por paquete (requerimiento 6 de docs/ventas-y-rutas-plan-2026-12-15.md): un producto marcado «Se vende solo por paquete» se pide en
   múltiplos de las unidades de su empaque (paquete de 6: 6, 12, 18… pero no 2). La cantidad sigue en unidad base; el empaque de los demás productos sigue
   siendo solo informativo.
   - dbo.Product.SellByPack (BIT NOT NULL, DEFAULT 0): todos los productos de antes quedan en 0 (no cambia nada hasta que alguien la marque).
   - CK_Product_SellByPack: solo encendida con empaque (PackQty > 0).
   - Sin permisos nuevos (se edita con el producto: inventory.manage). Solo agrega. Idempotente.
   ---------------------------------------------------------------------------- */
IF COL_LENGTH(N'dbo.Product', N'SellByPack') IS NULL
    ALTER TABLE dbo.Product ADD SellByPack BIT NOT NULL CONSTRAINT DF_Product_SellByPack DEFAULT 0;
GO
IF OBJECT_ID(N'dbo.CK_Product_SellByPack', N'C') IS NULL
    ALTER TABLE dbo.Product ADD CONSTRAINT CK_Product_SellByPack CHECK (SellByPack = 0 OR (PackQty IS NOT NULL AND PackQty > 0));
GO

/* ----------------------------------------------------------------------------
   2026-12-15 — El vendedor solo ve SUS ventas: permiso sales.viewall «Ver las ventas de todos los vendedores» (pendiente del 2026-12-11, «ventas del
   vendedor» punto 2; tanda 2 de docs/ventas-y-rutas-plan-2026-12-15.md).
   - Sin él, quien tiene sales.view solo ve, busca, exporta y suma las órdenes de venta que son suyas (es el vendedor de la orden o quien la capturó); con él,
     todas, como antes.
   - Para que el filtro solo le caiga al rol de VENDEDOR, se da UNA sola vez (marca D20261215_SALES_VIEWALL) a todo rol ACTIVO (plantillas TenantId NULL y
     roles ya clonados de cada compañía) que ya tenga sales.view o se llame como las plantillas que lo traen (SalesOffice, SalesSupervisor, WarehouseOperator,
     TenantAdmin), MENOS los que se llaman «Sales» (la plantilla del vendedor y sus clones). Así nadie más pierde órdenes que ya veía.
   - Las compañías nuevas lo reciben al clonar las plantillas (PermissionCatalog.RoleTemplates). Solo agrega, nunca quita. Sin estructura nueva. Idempotente.
   ---------------------------------------------------------------------------- */
IF NOT EXISTS (SELECT 1 FROM dbo.Permission WHERE Code = 'sales.viewall')
    INSERT INTO dbo.Permission (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES ('sales.viewall', (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'BILLING'),
            N'{"es":"Ver las ventas de todos los vendedores","en":"View the sales of all sellers"}', 1);
GO
IF NOT EXISTS (SELECT 1 FROM dbo.AppliedMigration WHERE Code = 'D20261215_SALES_VIEWALL')
BEGIN
    INSERT INTO dbo.RolePermission (RoleId, PermissionId)
    SELECT DISTINCT r.RoleId, pm.PermissionId
    FROM dbo.Role r
    JOIN dbo.Permission pm ON pm.Code = 'sales.viewall'
    WHERE r.IsActive = 1
      AND r.Name <> N'Sales'
      AND (r.Name IN (N'SalesOffice', N'SalesSupervisor', N'WarehouseOperator', N'TenantAdmin')
           OR EXISTS (SELECT 1 FROM dbo.RolePermission sv JOIN dbo.Permission pv ON pv.PermissionId = sv.PermissionId WHERE sv.RoleId = r.RoleId AND pv.Code = 'sales.view'))
      AND NOT EXISTS (SELECT 1 FROM dbo.RolePermission x WHERE x.RoleId = r.RoleId AND x.PermissionId = pm.PermissionId);
    INSERT INTO dbo.AppliedMigration (Code) VALUES ('D20261215_SALES_VIEWALL');
END
GO

/* ----------------------------------------------------------------------------
   2026-12-15 — Autorización del cambio de término de pago (requerimiento 2 de docs/ventas-y-rutas-plan-2026-12-15.md, «Cambio de término de pago y autorización»).
   - dbo.SalesOrderAuthRequest admite la clase PAYMENT_TERM: el vendedor (con sales.payment.loosen) escogió un término DISTINTO del perfil del cliente y sometió la
     orden; la orden queda solicitada (reserva y sigue su curso) pero no se despacha ni se factura hasta que alguien con sales.payment.approve apruebe el cambio.
     Rechazada, caducada o retirada: la orden vuelve a la forma de pago del perfil del cliente. CK_SalesOrderAuthRequest_Kind se rehace con OVERDUE y PAYMENT_TERM.
   - Columnas nuevas (NULL en las de vencido y en las de antes): PaymentMethodLookupId y PaymentTermLookupId (la forma y el término pedidos) y
     ClientPaymentTermLookupId (el término del perfil del cliente al pedirla), FK a LookupCode.
   - UX_SalesOrderAuthRequest_Pending se rehace por (SalesOrderId, Kind): una orden puede tener a la vez UNA pendiente por vencido y UNA por término de pago.
   - Permiso sales.payment.approve (BILLING) «Aprobar cambios de término de pago»: a las plantillas TenantAdmin, SalesSupervisor y SalesOffice (TenantId NULL) y a los
     roles YA clonados de cada compañía con esos nombres (activos), UNA sola vez (marca D20261215_PAYMENT_APPROVE). No se le da a un rol por tener sales.payment.loosen
     (el vendedor que cambia el término no se lo aprueba él mismo). Solo agrega, nunca quita. Idempotente.
   ---------------------------------------------------------------------------- */
IF COL_LENGTH(N'dbo.SalesOrderAuthRequest', N'PaymentMethodLookupId') IS NULL
    ALTER TABLE dbo.SalesOrderAuthRequest ADD PaymentMethodLookupId INT NULL CONSTRAINT FK_SalesOrderAuthRequest_PaymentMethod REFERENCES dbo.LookupCode(LookupCodeId);
GO
IF COL_LENGTH(N'dbo.SalesOrderAuthRequest', N'PaymentTermLookupId') IS NULL
    ALTER TABLE dbo.SalesOrderAuthRequest ADD PaymentTermLookupId INT NULL CONSTRAINT FK_SalesOrderAuthRequest_PaymentTerm REFERENCES dbo.LookupCode(LookupCodeId);
GO
IF COL_LENGTH(N'dbo.SalesOrderAuthRequest', N'ClientPaymentTermLookupId') IS NULL
    ALTER TABLE dbo.SalesOrderAuthRequest ADD ClientPaymentTermLookupId INT NULL CONSTRAINT FK_SalesOrderAuthRequest_ClientPaymentTerm REFERENCES dbo.LookupCode(LookupCodeId);
GO
IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = N'CK_SalesOrderAuthRequest_Kind' AND parent_object_id = OBJECT_ID(N'dbo.SalesOrderAuthRequest')
           AND definition NOT LIKE N'%PAYMENT_TERM%')
    ALTER TABLE dbo.SalesOrderAuthRequest DROP CONSTRAINT CK_SalesOrderAuthRequest_Kind;
GO
IF OBJECT_ID(N'dbo.CK_SalesOrderAuthRequest_Kind', N'C') IS NULL
    ALTER TABLE dbo.SalesOrderAuthRequest ADD CONSTRAINT CK_SalesOrderAuthRequest_Kind CHECK (Kind IN (N'OVERDUE', N'PAYMENT_TERM'));
GO
IF EXISTS (SELECT 1 FROM sys.indexes i WHERE i.name = 'UX_SalesOrderAuthRequest_Pending' AND i.object_id = OBJECT_ID('dbo.SalesOrderAuthRequest')
           AND NOT EXISTS (SELECT 1 FROM sys.index_columns ic JOIN sys.columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id
                           WHERE ic.object_id = i.object_id AND ic.index_id = i.index_id AND c.name = 'Kind'))
    DROP INDEX UX_SalesOrderAuthRequest_Pending ON dbo.SalesOrderAuthRequest;
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_SalesOrderAuthRequest_Pending' AND object_id = OBJECT_ID('dbo.SalesOrderAuthRequest'))
    EXEC(N'CREATE UNIQUE INDEX UX_SalesOrderAuthRequest_Pending ON dbo.SalesOrderAuthRequest(SalesOrderId, Kind) WHERE Status = N''PENDING'';');
GO
IF NOT EXISTS (SELECT 1 FROM dbo.Permission WHERE Code = 'sales.payment.approve')
    INSERT INTO dbo.Permission (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES ('sales.payment.approve', (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'BILLING'),
            N'{"es":"Aprobar cambios de término de pago","en":"Approve payment term changes"}', 1);
GO
IF NOT EXISTS (SELECT 1 FROM dbo.AppliedMigration WHERE Code = 'D20261215_PAYMENT_APPROVE')
BEGIN
    INSERT INTO dbo.RolePermission (RoleId, PermissionId)
    SELECT DISTINCT r.RoleId, pm.PermissionId
    FROM dbo.Role r
    JOIN dbo.Permission pm ON pm.Code = 'sales.payment.approve'
    WHERE r.IsActive = 1
      AND r.Name IN (N'TenantAdmin', N'SalesSupervisor', N'SalesOffice')
      AND NOT EXISTS (SELECT 1 FROM dbo.RolePermission x WHERE x.RoleId = r.RoleId AND x.PermissionId = pm.PermissionId);
    INSERT INTO dbo.AppliedMigration (Code) VALUES ('D20261215_PAYMENT_APPROVE');
END
GO

/* ----------------------------------------------------------------------------
   2026-12-15 — Ajuste de precios por producto y cliente (requerimiento 7 de docs/ventas-y-rutas-plan-2026-12-15.md, «Precio mínimo»).
   - dbo.PriceListItem.AllowSellerAdjust (BIT NOT NULL, DEFAULT 0) y dbo.PriceListItem.MinPrice (DECIMAL(18,4) NULL): en el precio especial de un CLIENTE
     (renglón de su lista dedicada), «Permitir ajuste del vendedor» y su «Precio mínimo». El vendedor (aun sin sales.price) puede bajar el precio de esa
     línea hasta el mínimo; nadie (tampoco con sales.price) registra un precio por debajo del mínimo. Lo valida el servidor (SalesPriceFloorRules).
   - CK_PriceListItem_MinPrice: sin ajuste, sin mínimo; con ajuste, mínimo > 0 y no mayor que el precio del renglón.
   - Todos los renglones de antes quedan sin ajuste (no cambia nada hasta que alguien lo marque). Sin permisos nuevos (se configura con sales.pricelist).
     Solo agrega. Idempotente.
   ---------------------------------------------------------------------------- */
IF COL_LENGTH(N'dbo.PriceListItem', N'AllowSellerAdjust') IS NULL
    ALTER TABLE dbo.PriceListItem ADD AllowSellerAdjust BIT NOT NULL CONSTRAINT DF_PriceListItem_AllowSellerAdjust DEFAULT 0;
GO
IF COL_LENGTH(N'dbo.PriceListItem', N'MinPrice') IS NULL
    ALTER TABLE dbo.PriceListItem ADD MinPrice DECIMAL(18,4) NULL;
GO
IF OBJECT_ID(N'dbo.CK_PriceListItem_MinPrice', N'C') IS NULL
    ALTER TABLE dbo.PriceListItem ADD CONSTRAINT CK_PriceListItem_MinPrice CHECK ((AllowSellerAdjust = 0 AND MinPrice IS NULL)
        OR (AllowSellerAdjust = 1 AND MinPrice IS NOT NULL AND MinPrice > 0 AND MinPrice <= Price));
GO

/* ----------------------------------------------------------------------------
   2026-12-15 — Pedidos parciales (requerimiento 9 de docs/ventas-y-rutas-plan-2026-12-15.md, «Confirmar parcial»).
   - dbo.SalesOrderLine.QtyPendingConfirm (DECIMAL(14,3) NOT NULL, DEFAULT 0): lo que el cliente todavía tiene que confirmar. QtyOrdered pasa a ser SOLO lo
     confirmado (lo de antes queda igual: por confirmar 0 = la línea va completa, que es la omisión). La parte por confirmar no reserva, no se recolecta, no se
     factura, no suma al total ni al impuesto y no cuenta como vendida (SalesPendingConfirmRules). NO es el backorder.
   - dbo.SalesOrder.PendingConfirmQty (DECIMAL(14,3) NOT NULL, DEFAULT 0): copia de la suma de lo por confirmar de sus líneas (distintivo «Con líneas por
     confirmar» y bitácora de cada confirmación o descarte).
   - CK_SalesOrderLine_Qty se RELAJA otra vez: pedido 0 también si la línea está entera por confirmar (QtyPendingConfirm > 0), sin reservado, backorder ni
     despachado. CK_SalesOrderLine_PendingConfirm y CK_SalesOrder_PendingConfirm: nada negativo.
   - Sin permisos nuevos (confirmar y descartar: el dueño del pedido con sales.create o quien tenga sales.modify). Solo agrega. Idempotente.
   ---------------------------------------------------------------------------- */
IF COL_LENGTH(N'dbo.SalesOrderLine', N'QtyPendingConfirm') IS NULL
    ALTER TABLE dbo.SalesOrderLine ADD QtyPendingConfirm DECIMAL(14,3) NOT NULL CONSTRAINT DF_SalesOrderLine_QtyPendingConfirm DEFAULT 0;
GO
IF COL_LENGTH(N'dbo.SalesOrder', N'PendingConfirmQty') IS NULL
    ALTER TABLE dbo.SalesOrder ADD PendingConfirmQty DECIMAL(14,3) NOT NULL CONSTRAINT DF_SalesOrder_PendingConfirmQty DEFAULT 0;
GO
IF OBJECT_ID(N'dbo.CK_SalesOrderLine_PendingConfirm', N'C') IS NULL
    EXEC(N'ALTER TABLE dbo.SalesOrderLine ADD CONSTRAINT CK_SalesOrderLine_PendingConfirm CHECK (QtyPendingConfirm >= 0);');
GO
IF OBJECT_ID(N'dbo.CK_SalesOrder_PendingConfirm', N'C') IS NULL
    EXEC(N'ALTER TABLE dbo.SalesOrder ADD CONSTRAINT CK_SalesOrder_PendingConfirm CHECK (PendingConfirmQty >= 0);');
GO
-- la línea entera por confirmar queda con pedido 0 SIN cerrar (el CHECK del Lote 249 solo admitía el 0 de la línea quitada, cerrada)
IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_SalesOrderLine_Qty' AND parent_object_id = OBJECT_ID('dbo.SalesOrderLine')
           AND definition NOT LIKE '%QtyPendingConfirm%')
    ALTER TABLE dbo.SalesOrderLine DROP CONSTRAINT CK_SalesOrderLine_Qty;
GO
IF OBJECT_ID(N'dbo.SalesOrderLine', N'U') IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_SalesOrderLine_Qty' AND parent_object_id = OBJECT_ID('dbo.SalesOrderLine'))
    EXEC(N'ALTER TABLE dbo.SalesOrderLine ADD CONSTRAINT CK_SalesOrderLine_Qty
        CHECK ((QtyOrdered > 0 OR (QtyOrdered = 0 AND (IsClosed = 1 OR QtyPendingConfirm > 0) AND QtyReserved = 0 AND QtyBackordered = 0 AND QtyShipped = 0))
               AND QtyReserved >= 0 AND QtyBackordered >= 0 AND QtyShipped >= 0);');
GO

/* ----------------------------------------------------------------------------
   2026-12-15 — Duración de la visita y pedido ligado a la visita (requerimiento 12 de docs/ventas-y-rutas-plan-2026-12-15.md).
   - dbo.SalesFieldVisit.TimeSource (NVARCHAR(10) NULL; CK: NULL o 'MANUAL'): MANUAL = el vendedor corrigió la fecha o las horas de llegada y salida (PATCH
     api/v1/sales-field/visits/{id}); NULL = las horas registradas. TimesEditedAtUtc / TimesEditedBy = cuándo y quién las corrigió (el antes y el después van a la
     bitácora SALES_FIELD). La duración NO se guarda: se calcula siempre igual (MEASURED, ESTIMATED o MANUAL, SalesVisitDurationRules).
   - dbo.SalesOrder.FieldVisitId (INT NULL, FK a dbo.SalesFieldVisit): la visita en que se tomó el pedido (la manda la app al crearlo o se liga sola al solicitar
     con la visita del mismo cliente y vendedor ese día). Índice filtrado IX_SalesOrder_FieldVisit. Las órdenes de antes quedan sin visita (no se rellenan).
   Solo AGREGA. Idempotente. Sin permisos nuevos.
   ---------------------------------------------------------------------------- */
IF COL_LENGTH(N'dbo.SalesFieldVisit', N'TimeSource') IS NULL
    ALTER TABLE dbo.SalesFieldVisit ADD TimeSource NVARCHAR(10) NULL;
GO
IF COL_LENGTH(N'dbo.SalesFieldVisit', N'TimesEditedAtUtc') IS NULL
    ALTER TABLE dbo.SalesFieldVisit ADD TimesEditedAtUtc DATETIME2 NULL;
GO
IF COL_LENGTH(N'dbo.SalesFieldVisit', N'TimesEditedBy') IS NULL
    ALTER TABLE dbo.SalesFieldVisit ADD TimesEditedBy INT NULL CONSTRAINT FK_SalesFieldVisit_TimesEditedBy REFERENCES dbo.AspNetUsers(Id);
GO
IF OBJECT_ID(N'dbo.CK_SalesFieldVisit_TimeSource', N'C') IS NULL
    ALTER TABLE dbo.SalesFieldVisit ADD CONSTRAINT CK_SalesFieldVisit_TimeSource CHECK (TimeSource IS NULL OR TimeSource = N'MANUAL');
GO
IF COL_LENGTH(N'dbo.SalesOrder', N'FieldVisitId') IS NULL
    ALTER TABLE dbo.SalesOrder ADD FieldVisitId INT NULL CONSTRAINT FK_SalesOrder_FieldVisit REFERENCES dbo.SalesFieldVisit(SalesFieldVisitId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_SalesOrder_FieldVisit' AND object_id = OBJECT_ID('dbo.SalesOrder'))
    CREATE INDEX IX_SalesOrder_FieldVisit ON dbo.SalesOrder(FieldVisitId) WHERE FieldVisitId IS NOT NULL;
GO

/* ----------------------------------------------------------------------------
   2026-12-15 — Informe diario de visitas (requerimientos 1, 12 y 14 de docs/ventas-y-rutas-plan-2026-12-15.md: «PLANTILLA RESUMIDA – INFORME DIARIO DE VENTAS»
   del cliente; el informe de visitas y la plantilla son el mismo informe). El vendedor toca, no escribe: por cada visita contesta qué hizo, con quién habló, por
   qué no hubo orden, el inventario del cliente y la competencia, el cobro y una nota; el día se SOMETE (avisa al supervisor) cuando no quedan pendientes.
   - Catálogos LookupCode: SalesVisitAction (ORDER, OFFER, FOLLOWUP, COLLECTION, INFO_SENT, PHONE_CLOSE, PROPOSAL_SENT), SalesVisitContactRole (BUYER,
     PHARMACY_COUNTER, FLOOR, OWNER, MANAGER, NOBODY), SalesVisitNoOrderReason (HAS_STOCK, NO_SPACE, OTHER_SUPPLIER, INVENTORY_CLOSE, NO_AUTHORIZED, EVALUATING,
     COME_BACK) y SalesVisitCompetitorPlace (PHARMACY_COUNTER = recetario, FLOOR = piso).
   - Estatus SalesDailyVisitReportStatus: DRAFT (inicial) y SUBMITTED (StatusService; reabrir = un paso atrás con motivo). EntityType SALES_VISIT_REPORT.
   - Tablas: dbo.SalesDailyVisitReport (uno por vendedor, día y compañía), dbo.SalesVisitReport (el formulario de una visita, 1:1 con SalesFieldVisit mientras esté
     activo) con sus listas dbo.SalesVisitReportAction / SalesVisitReportInventory / SalesVisitReportCompetitor, y los catálogos de cada compañía
     dbo.VisitInventoryCategory (Monitores, Tirillas, Lancetas, Lanzadores por omisión) y dbo.CompetitorBrand (QC, Leader, Cardinal Health, Good Neighbor,
     Lucky, McPrice, Qyusi, U por omisión), sembrados aquí para las compañías que ya existen (las nuevas los reciben solos al abrir el catálogo).
   - Permiso sales.visitreport.review (BILLING) «Revisar informes de visitas»: lista, detalle, PDF y reabrir. A las plantillas TenantAdmin, SalesSupervisor y
     SalesOffice (TenantId NULL) y a los roles YA clonados de cada compañía con esos nombres o que ya tengan sales.analysis.manage (activos), UNA sola vez (marca
     D20261215_VISITREPORT_REVIEW). Quien vende usa sales.fieldtrack (sin cambios). Solo agrega, nunca quita. Idempotente.
   ---------------------------------------------------------------------------- */
MERGE dbo.CatalogDomain AS t
USING (VALUES
    (N'SalesVisitAction',          N'{"es":"Acciones de la visita","en":"Visit actions"}'),
    (N'SalesVisitContactRole',     N'{"es":"Con quién habló en la visita","en":"Who the rep spoke with"}'),
    (N'SalesVisitNoOrderReason',   N'{"es":"Razones de no orden","en":"No-order reasons"}'),
    (N'SalesVisitCompetitorPlace', N'{"es":"Lugar de la competencia","en":"Competition placement"}')
) AS s (DomainKey, LabelJson) ON t.DomainKey = s.DomainKey
WHEN NOT MATCHED THEN
    INSERT (DomainKey, Scope, LabelJson, IsSystem, IsActive)
    VALUES (s.DomainKey, 1, s.LabelJson, 1, 1);
GO
MERGE dbo.LookupCode AS t
USING (VALUES
    (N'SalesVisitAction', N'ORDER',            N'{"es":"Tomé orden","en":"Took an order"}',                         10),
    (N'SalesVisitAction', N'OFFER',            N'{"es":"Presenté la oferta","en":"Presented the offer"}',          20),
    (N'SalesVisitAction', N'FOLLOWUP',         N'{"es":"Seguimiento","en":"Follow-up"}',                            30),
    (N'SalesVisitAction', N'COLLECTION',       N'{"es":"Recogí cheque/cobro","en":"Collected a check/payment"}',   40),
    (N'SalesVisitAction', N'INFO_SENT',        N'{"es":"Envié información","en":"Sent information"}',              50),
    (N'SalesVisitAction', N'PHONE_CLOSE',      N'{"es":"Cierre telefónico","en":"Phone close"}',                    60),
    (N'SalesVisitAction', N'PROPOSAL_SENT',    N'{"es":"Propuesta enviada","en":"Proposal sent"}',                  70),
    (N'SalesVisitContactRole', N'BUYER',            N'{"es":"Compradora","en":"Buyer"}',                         10),
    (N'SalesVisitContactRole', N'PHARMACY_COUNTER', N'{"es":"Recetario","en":"Pharmacy counter"}',               20),
    (N'SalesVisitContactRole', N'FLOOR',            N'{"es":"Piso","en":"Store floor"}',                         30),
    (N'SalesVisitContactRole', N'OWNER',            N'{"es":"Dueño","en":"Owner"}',                              40),
    (N'SalesVisitContactRole', N'MANAGER',          N'{"es":"Encargado","en":"Manager"}',                        50),
    (N'SalesVisitContactRole', N'NOBODY',           N'{"es":"Nadie disponible","en":"Nobody available"}',        90),
    (N'SalesVisitNoOrderReason', N'HAS_STOCK',       N'{"es":"Tiene inventario","en":"Has stock"}',                           10),
    (N'SalesVisitNoOrderReason', N'NO_SPACE',        N'{"es":"No hay espacio","en":"No shelf space"}',                        20),
    (N'SalesVisitNoOrderReason', N'OTHER_SUPPLIER',  N'{"es":"Compra a otro suplidor","en":"Buys from another supplier"}',    30),
    (N'SalesVisitNoOrderReason', N'INVENTORY_CLOSE', N'{"es":"Cierre de inventario","en":"Inventory close"}',                 40),
    (N'SalesVisitNoOrderReason', N'NO_AUTHORIZED',   N'{"es":"Sin persona autorizada","en":"Nobody authorized"}',             50),
    (N'SalesVisitNoOrderReason', N'EVALUATING',      N'{"es":"Evalúa la oferta","en":"Evaluating the offer"}',                60),
    (N'SalesVisitNoOrderReason', N'COME_BACK',       N'{"es":"Volver otro día","en":"Come back another day"}',                70),
    (N'SalesVisitCompetitorPlace', N'PHARMACY_COUNTER', N'{"es":"En recetario","en":"At the pharmacy counter"}', 10),
    (N'SalesVisitCompetitorPlace', N'FLOOR',            N'{"es":"En piso","en":"On the floor"}',                  20),
    (N'EntityType', N'SALES_VISIT_REPORT', N'{"es":"Informe diario de visitas","en":"Daily visit report"}', 204)
) AS s (Entity, Code, LabelJson, Srt)
ON t.Entity = s.Entity AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (s.Entity, s.Code, s.LabelJson, s.Srt, 1, 1);
GO
MERGE dbo.CatalogDomain AS t
USING (SELECT N'SalesDailyVisitReportStatus' AS DomainKey) AS s ON t.DomainKey = s.DomainKey
WHEN NOT MATCHED THEN
    INSERT (DomainKey, Scope, LabelJson, IsSystem, IsActive)
    VALUES (N'SalesDailyVisitReportStatus', 2, N'{"es":"Estatus del informe diario de visitas","en":"Daily visit report status"}', 1, 1);
GO
MERGE dbo.StatusCode AS t
USING (
    SELECT v.Code, v.LabelJson, v.Color, v.Srt, v.Init, k.LookupCodeId AS StageKindLookupId
    FROM (VALUES
        (N'DRAFT',     N'{"es":"Borrador","en":"Draft"}',      '#F59E0B', 1, 1, 'PIPELINE'),
        (N'SUBMITTED', N'{"es":"Sometido","en":"Submitted"}',  '#10B981', 2, 0, 'PIPELINE')
    ) AS v (Code, LabelJson, Color, Srt, Init, Kind)
    JOIN dbo.LookupCode k ON k.Entity = N'StageKind' AND k.InternalCode = v.Kind
) AS s
ON t.Entity = N'SalesDailyVisitReportStatus' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, ColorHex, SortOrder, StageKindLookupId, IsInitial, IsActive)
    VALUES (N'SalesDailyVisitReportStatus', s.Code, s.LabelJson, s.Color, s.Srt, s.StageKindLookupId, s.Init, 1);
GO
IF OBJECT_ID(N'dbo.VisitInventoryCategory', N'U') IS NULL CREATE TABLE dbo.VisitInventoryCategory (
    VisitInventoryCategoryId INT IDENTITY(1,1) CONSTRAINT PK_VisitInventoryCategory PRIMARY KEY,
    PublicId                 UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_VisitInventoryCategory_PublicId DEFAULT NEWID(),
    TenantId                 INT NOT NULL CONSTRAINT FK_VisitInventoryCategory_Tenant REFERENCES dbo.Tenant(TenantId),
    Code                     NVARCHAR(6) NOT NULL,
    LabelJson                NVARCHAR(400) NOT NULL,
    SortOrder                INT NOT NULL CONSTRAINT DF_VisitInventoryCategory_SortOrder DEFAULT 100,
    IsActive                 BIT NOT NULL CONSTRAINT DF_VisitInventoryCategory_IsActive DEFAULT 1,
    CreatedAtUtc             DATETIME2 NOT NULL CONSTRAINT DF_VisitInventoryCategory_CreatedAtUtc DEFAULT SYSUTCDATETIME(),
    CONSTRAINT CK_VisitInventoryCategory_Sort CHECK (SortOrder BETWEEN 0 AND 9999)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_VisitInventoryCategory_PublicId' AND object_id = OBJECT_ID('dbo.VisitInventoryCategory'))
    CREATE UNIQUE INDEX UX_VisitInventoryCategory_PublicId ON dbo.VisitInventoryCategory(PublicId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_VisitInventoryCategory_Code' AND object_id = OBJECT_ID('dbo.VisitInventoryCategory'))
    CREATE UNIQUE INDEX UX_VisitInventoryCategory_Code ON dbo.VisitInventoryCategory(TenantId, Code);
GO
IF OBJECT_ID(N'dbo.CompetitorBrand', N'U') IS NULL CREATE TABLE dbo.CompetitorBrand (
    CompetitorBrandId INT IDENTITY(1,1) CONSTRAINT PK_CompetitorBrand PRIMARY KEY,
    PublicId          UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_CompetitorBrand_PublicId DEFAULT NEWID(),
    TenantId          INT NOT NULL CONSTRAINT FK_CompetitorBrand_Tenant REFERENCES dbo.Tenant(TenantId),
    Name              NVARCHAR(60) NOT NULL,
    SortOrder         INT NOT NULL CONSTRAINT DF_CompetitorBrand_SortOrder DEFAULT 100,
    IsActive          BIT NOT NULL CONSTRAINT DF_CompetitorBrand_IsActive DEFAULT 1,
    CreatedAtUtc      DATETIME2 NOT NULL CONSTRAINT DF_CompetitorBrand_CreatedAtUtc DEFAULT SYSUTCDATETIME(),
    CONSTRAINT CK_CompetitorBrand_Sort CHECK (SortOrder BETWEEN 0 AND 9999)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_CompetitorBrand_PublicId' AND object_id = OBJECT_ID('dbo.CompetitorBrand'))
    CREATE UNIQUE INDEX UX_CompetitorBrand_PublicId ON dbo.CompetitorBrand(PublicId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_CompetitorBrand_Name' AND object_id = OBJECT_ID('dbo.CompetitorBrand'))
    CREATE UNIQUE INDEX UX_CompetitorBrand_Name ON dbo.CompetitorBrand(TenantId, Name);
GO
IF OBJECT_ID(N'dbo.SalesDailyVisitReport', N'U') IS NULL CREATE TABLE dbo.SalesDailyVisitReport (
    SalesDailyVisitReportId INT IDENTITY(1,1) CONSTRAINT PK_SalesDailyVisitReport PRIMARY KEY,
    PublicId                UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_SalesDailyVisitReport_PublicId DEFAULT NEWID(),
    TenantId                INT NOT NULL CONSTRAINT FK_SalesDailyVisitReport_Tenant REFERENCES dbo.Tenant(TenantId),
    UserId                  INT NOT NULL CONSTRAINT FK_SalesDailyVisitReport_User REFERENCES dbo.AspNetUsers(Id),
    ReportDate              DATE NOT NULL,
    StatusCodeId            INT NOT NULL CONSTRAINT FK_SalesDailyVisitReport_Status REFERENCES dbo.StatusCode(StatusCodeId),
    RouteNote               NVARCHAR(300) NULL,
    Conclusion              NVARCHAR(1000) NULL,
    SubmittedAtUtc          DATETIME2 NULL,
    SubmittedBy             INT NULL CONSTRAINT FK_SalesDailyVisitReport_SubmittedBy REFERENCES dbo.AspNetUsers(Id),
    ReopenedAtUtc           DATETIME2 NULL,
    ReopenedBy              INT NULL CONSTRAINT FK_SalesDailyVisitReport_ReopenedBy REFERENCES dbo.AspNetUsers(Id),
    ReopenReason            NVARCHAR(500) NULL,
    CreatedAtUtc            DATETIME2 NOT NULL CONSTRAINT DF_SalesDailyVisitReport_CreatedAtUtc DEFAULT SYSUTCDATETIME(),
    CreatedBy               INT NULL,
    UpdatedAtUtc            DATETIME2 NULL,
    UpdatedBy               INT NULL,
    RowVersion              ROWVERSION NOT NULL
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_SalesDailyVisitReport_PublicId' AND object_id = OBJECT_ID('dbo.SalesDailyVisitReport'))
    CREATE UNIQUE INDEX UX_SalesDailyVisitReport_PublicId ON dbo.SalesDailyVisitReport(PublicId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_SalesDailyVisitReport_Day' AND object_id = OBJECT_ID('dbo.SalesDailyVisitReport'))
    CREATE UNIQUE INDEX UX_SalesDailyVisitReport_Day ON dbo.SalesDailyVisitReport(TenantId, UserId, ReportDate);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_SalesDailyVisitReport_Date' AND object_id = OBJECT_ID('dbo.SalesDailyVisitReport'))
    CREATE INDEX IX_SalesDailyVisitReport_Date ON dbo.SalesDailyVisitReport(TenantId, ReportDate) INCLUDE (UserId, StatusCodeId);
GO
IF OBJECT_ID(N'dbo.SalesVisitReport', N'U') IS NULL CREATE TABLE dbo.SalesVisitReport (
    SalesVisitReportId    INT IDENTITY(1,1) CONSTRAINT PK_SalesVisitReport PRIMARY KEY,
    PublicId              UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_SalesVisitReport_PublicId DEFAULT NEWID(),
    TenantId              INT NOT NULL CONSTRAINT FK_SalesVisitReport_Tenant REFERENCES dbo.Tenant(TenantId),
    SalesFieldVisitId     INT NOT NULL CONSTRAINT FK_SalesVisitReport_Visit REFERENCES dbo.SalesFieldVisit(SalesFieldVisitId),
    ContactRoleLookupId   INT NULL CONSTRAINT FK_SalesVisitReport_ContactRole REFERENCES dbo.LookupCode(LookupCodeId),
    ContactName           NVARCHAR(100) NULL,
    NoOrderReasonLookupId INT NULL CONSTRAINT FK_SalesVisitReport_NoOrderReason REFERENCES dbo.LookupCode(LookupCodeId),
    FollowUpDate          DATE NULL,
    CollectionAmount      DECIMAL(18,2) NULL,
    Note                  NVARCHAR(1000) NULL,
    IsActive              BIT NOT NULL CONSTRAINT DF_SalesVisitReport_IsActive DEFAULT 1,
    CreatedAtUtc          DATETIME2 NOT NULL CONSTRAINT DF_SalesVisitReport_CreatedAtUtc DEFAULT SYSUTCDATETIME(),
    CreatedBy             INT NULL,
    UpdatedAtUtc          DATETIME2 NULL,
    UpdatedBy             INT NULL,
    CONSTRAINT CK_SalesVisitReport_Collection CHECK (CollectionAmount IS NULL OR (CollectionAmount >= 0 AND CollectionAmount < 1000000))
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_SalesVisitReport_PublicId' AND object_id = OBJECT_ID('dbo.SalesVisitReport'))
    CREATE UNIQUE INDEX UX_SalesVisitReport_PublicId ON dbo.SalesVisitReport(PublicId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_SalesVisitReport_Visit' AND object_id = OBJECT_ID('dbo.SalesVisitReport'))
    CREATE UNIQUE INDEX UX_SalesVisitReport_Visit ON dbo.SalesVisitReport(SalesFieldVisitId) WHERE IsActive = 1;
GO
IF OBJECT_ID(N'dbo.SalesVisitReportAction', N'U') IS NULL CREATE TABLE dbo.SalesVisitReportAction (
    SalesVisitReportActionId INT IDENTITY(1,1) CONSTRAINT PK_SalesVisitReportAction PRIMARY KEY,
    TenantId                 INT NOT NULL CONSTRAINT FK_SalesVisitReportAction_Tenant REFERENCES dbo.Tenant(TenantId),
    SalesVisitReportId       INT NOT NULL CONSTRAINT FK_SalesVisitReportAction_Report REFERENCES dbo.SalesVisitReport(SalesVisitReportId),
    ActionLookupId           INT NOT NULL CONSTRAINT FK_SalesVisitReportAction_Action REFERENCES dbo.LookupCode(LookupCodeId)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_SalesVisitReportAction' AND object_id = OBJECT_ID('dbo.SalesVisitReportAction'))
    CREATE UNIQUE INDEX UX_SalesVisitReportAction ON dbo.SalesVisitReportAction(SalesVisitReportId, ActionLookupId);
GO
IF OBJECT_ID(N'dbo.SalesVisitReportInventory', N'U') IS NULL CREATE TABLE dbo.SalesVisitReportInventory (
    SalesVisitReportInventoryId INT IDENTITY(1,1) CONSTRAINT PK_SalesVisitReportInventory PRIMARY KEY,
    TenantId                    INT NOT NULL CONSTRAINT FK_SalesVisitReportInventory_Tenant REFERENCES dbo.Tenant(TenantId),
    SalesVisitReportId          INT NOT NULL CONSTRAINT FK_SalesVisitReportInventory_Report REFERENCES dbo.SalesVisitReport(SalesVisitReportId),
    VisitInventoryCategoryId    INT NOT NULL CONSTRAINT FK_SalesVisitReportInventory_Category REFERENCES dbo.VisitInventoryCategory(VisitInventoryCategoryId),
    Quantity                    INT NOT NULL,
    CONSTRAINT CK_SalesVisitReportInventory_Qty CHECK (Quantity BETWEEN 0 AND 99999)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_SalesVisitReportInventory' AND object_id = OBJECT_ID('dbo.SalesVisitReportInventory'))
    CREATE UNIQUE INDEX UX_SalesVisitReportInventory ON dbo.SalesVisitReportInventory(SalesVisitReportId, VisitInventoryCategoryId);
GO
IF OBJECT_ID(N'dbo.SalesVisitReportCompetitor', N'U') IS NULL CREATE TABLE dbo.SalesVisitReportCompetitor (
    SalesVisitReportCompetitorId INT IDENTITY(1,1) CONSTRAINT PK_SalesVisitReportCompetitor PRIMARY KEY,
    TenantId                     INT NOT NULL CONSTRAINT FK_SalesVisitReportCompetitor_Tenant REFERENCES dbo.Tenant(TenantId),
    SalesVisitReportId           INT NOT NULL CONSTRAINT FK_SalesVisitReportCompetitor_Report REFERENCES dbo.SalesVisitReport(SalesVisitReportId),
    PlaceLookupId                INT NOT NULL CONSTRAINT FK_SalesVisitReportCompetitor_Place REFERENCES dbo.LookupCode(LookupCodeId),
    CompetitorBrandId            INT NULL CONSTRAINT FK_SalesVisitReportCompetitor_Brand REFERENCES dbo.CompetitorBrand(CompetitorBrandId),
    OtherName                    NVARCHAR(60) NULL,
    CONSTRAINT CK_SalesVisitReportCompetitor_Brand CHECK ((CompetitorBrandId IS NOT NULL AND OtherName IS NULL) OR (CompetitorBrandId IS NULL AND OtherName IS NOT NULL))
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_SalesVisitReportCompetitor_Report' AND object_id = OBJECT_ID('dbo.SalesVisitReportCompetitor'))
    CREATE INDEX IX_SalesVisitReportCompetitor_Report ON dbo.SalesVisitReportCompetitor(SalesVisitReportId);
GO
-- catálogos por omisión de las compañías que ya existen (solo a las que no tienen ninguno; una compañía nueva los recibe al abrir el catálogo)
INSERT INTO dbo.VisitInventoryCategory (TenantId, Code, LabelJson, SortOrder)
SELECT t.TenantId, d.Code, d.LabelJson, d.Srt
FROM dbo.Tenant t
CROSS JOIN (VALUES
    (N'M',  N'{"es":"Monitores","en":"Meters"}',          10),
    (N'T',  N'{"es":"Tirillas","en":"Test strips"}',      20),
    (N'L',  N'{"es":"Lancetas","en":"Lancets"}',          30),
    (N'LD', N'{"es":"Lanzadores","en":"Lancing devices"}', 40)
) AS d (Code, LabelJson, Srt)
WHERE NOT EXISTS (SELECT 1 FROM dbo.VisitInventoryCategory x WHERE x.TenantId = t.TenantId);
GO
INSERT INTO dbo.CompetitorBrand (TenantId, Name, SortOrder)
SELECT t.TenantId, d.Name, d.Srt
FROM dbo.Tenant t
CROSS JOIN (VALUES
    (N'QC', 10), (N'Leader', 20), (N'Cardinal Health', 30), (N'Good Neighbor', 40), (N'Lucky', 50), (N'McPrice', 60), (N'Qyusi', 70), (N'U', 80)
) AS d (Name, Srt)
WHERE NOT EXISTS (SELECT 1 FROM dbo.CompetitorBrand x WHERE x.TenantId = t.TenantId);
GO
IF NOT EXISTS (SELECT 1 FROM dbo.Permission WHERE Code = 'sales.visitreport.review')
    INSERT INTO dbo.Permission (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES ('sales.visitreport.review', (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'BILLING'),
            N'{"es":"Revisar informes de visitas","en":"Review visit reports"}', 1);
GO
IF NOT EXISTS (SELECT 1 FROM dbo.AppliedMigration WHERE Code = 'D20261215_VISITREPORT_REVIEW')
BEGIN
    INSERT INTO dbo.RolePermission (RoleId, PermissionId)
    SELECT DISTINCT r.RoleId, pm.PermissionId
    FROM dbo.Role r
    JOIN dbo.Permission pm ON pm.Code = 'sales.visitreport.review'
    WHERE r.IsActive = 1
      AND (r.Name IN (N'TenantAdmin', N'SalesSupervisor', N'SalesOffice')
           OR EXISTS (SELECT 1 FROM dbo.RolePermission sm JOIN dbo.Permission pc ON pc.PermissionId = sm.PermissionId WHERE sm.RoleId = r.RoleId AND pc.Code = 'sales.analysis.manage'))
      AND NOT EXISTS (SELECT 1 FROM dbo.RolePermission x WHERE x.RoleId = r.RoleId AND x.PermissionId = pm.PermissionId);
    INSERT INTO dbo.AppliedMigration (Code) VALUES ('D20261215_VISITREPORT_REVIEW');
END
GO
/* ----------------------------------------------------------------------------
   2026-12-17 — Correos enviados (pedido de Luis): se cuentan los correos que salen, el administrador de la plataforma pone límites con aviso al 80 % y al
   100 %, y escoge el NOMBRE de la variable de entorno que tiene la llave de Brevo (global y, si quiere, por compañía). Tablas de PLATAFORMA (no son de
   ninguna compañía; solo el administrador de la plataforma las ve):
   - dbo.EmailUsageDay: totales por día UTC, compañía que manda (NULL = sin compañía, p. ej. el primer ingreso), cuenta de Brevo (AccountKey = nombre de la
     variable con que salió, 'Brevo:ApiKey' si cayó a la configuración, 'SMTP' el buzón local), tipo de correo y canal (PROVIDER = Brevo, el único que cuenta
     contra los límites; LOCAL = Mailpit; NONE = sin llave, solo log). Destinatarios, correos y fallidos. Ni contenido, ni direcciones, ni llaves.
   - dbo.EmailUsageLimit: nombre, ámbito (PLATFORM toda la plataforma, TENANT una compañía, BREVO_ACCOUNT una cuenta de Brevo), período (DAY, WEEK de lunes a
     domingo, MONTH; calendario UTC), tope en destinatarios y activo. Eliminar = DeletedAtUtc (nunca DELETE).
   - dbo.EmailUsageAlert: un aviso por límite, período y umbral (80/100); el índice único impide repetirlo aunque dos envíos crucen a la vez.
   - dbo.BrevoAccountSetting: el nombre de la variable de entorno (TenantId NULL = global; con compañía = la pisa). La llave NUNCA se guarda aquí.
   - EntityType BREVO_ACCOUNT_SETTING para la bitácora del nombre de la variable. Idempotente.
   ---------------------------------------------------------------------------- */
IF OBJECT_ID(N'dbo.EmailUsageDay', N'U') IS NULL CREATE TABLE dbo.EmailUsageDay (
    EmailUsageDayId  BIGINT IDENTITY(1,1) CONSTRAINT PK_EmailUsageDay PRIMARY KEY,
    UsageDate        DATE NOT NULL,
    SenderTenantId   INT NULL CONSTRAINT FK_EmailUsageDay_Tenant REFERENCES dbo.Tenant(TenantId),
    AccountKey       VARCHAR(80) NOT NULL CONSTRAINT DF_EmailUsageDay_AccountKey DEFAULT '',
    Kind             VARCHAR(30) NOT NULL,
    Channel          VARCHAR(10) NOT NULL,
    Recipients       INT NOT NULL CONSTRAINT DF_EmailUsageDay_Recipients DEFAULT 0,
    Messages         INT NOT NULL CONSTRAINT DF_EmailUsageDay_Messages DEFAULT 0,
    FailedRecipients INT NOT NULL CONSTRAINT DF_EmailUsageDay_FailedRecipients DEFAULT 0,
    FailedMessages   INT NOT NULL CONSTRAINT DF_EmailUsageDay_FailedMessages DEFAULT 0,
    UpdatedAtUtc     DATETIME2 NOT NULL CONSTRAINT DF_EmailUsageDay_UpdatedAtUtc DEFAULT SYSUTCDATETIME(),
    CONSTRAINT CK_EmailUsageDay_Channel CHECK (Channel IN ('PROVIDER', 'LOCAL', 'NONE')),
    CONSTRAINT CK_EmailUsageDay_Counts CHECK (Recipients >= 0 AND Messages >= 0 AND FailedRecipients >= 0 AND FailedMessages >= 0)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_EmailUsageDay_Key' AND object_id = OBJECT_ID('dbo.EmailUsageDay'))
    CREATE UNIQUE INDEX UX_EmailUsageDay_Key ON dbo.EmailUsageDay(UsageDate, SenderTenantId, AccountKey, Kind, Channel);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_EmailUsageDay_Tenant' AND object_id = OBJECT_ID('dbo.EmailUsageDay'))
    CREATE INDEX IX_EmailUsageDay_Tenant ON dbo.EmailUsageDay(SenderTenantId, UsageDate);
GO
IF OBJECT_ID(N'dbo.EmailUsageLimit', N'U') IS NULL CREATE TABLE dbo.EmailUsageLimit (
    EmailUsageLimitId INT IDENTITY(1,1) CONSTRAINT PK_EmailUsageLimit PRIMARY KEY,
    PublicId          UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_EmailUsageLimit_PublicId DEFAULT NEWID(),
    Name              NVARCHAR(100) NOT NULL,
    Scope             VARCHAR(15) NOT NULL,
    ScopeTenantId     INT NULL CONSTRAINT FK_EmailUsageLimit_Tenant REFERENCES dbo.Tenant(TenantId),
    ScopeAccountKey   VARCHAR(80) NULL,
    Period            VARCHAR(10) NOT NULL,
    Cap               INT NOT NULL,
    IsActive          BIT NOT NULL CONSTRAINT DF_EmailUsageLimit_IsActive DEFAULT 1,
    CreatedAtUtc      DATETIME2 NOT NULL CONSTRAINT DF_EmailUsageLimit_CreatedAtUtc DEFAULT SYSUTCDATETIME(),
    CreatedBy         INT NULL,
    UpdatedAtUtc      DATETIME2 NULL,
    UpdatedBy         INT NULL,
    DeletedAtUtc      DATETIME2 NULL,
    DeletedBy         INT NULL,
    CONSTRAINT CK_EmailUsageLimit_Scope CHECK (Scope IN ('PLATFORM', 'TENANT', 'BREVO_ACCOUNT')),
    CONSTRAINT CK_EmailUsageLimit_Period CHECK (Period IN ('DAY', 'WEEK', 'MONTH')),
    CONSTRAINT CK_EmailUsageLimit_Cap CHECK (Cap BETWEEN 1 AND 10000000),
    CONSTRAINT CK_EmailUsageLimit_Target CHECK (
        (Scope = 'PLATFORM' AND ScopeTenantId IS NULL AND ScopeAccountKey IS NULL)
        OR (Scope = 'TENANT' AND ScopeTenantId IS NOT NULL AND ScopeAccountKey IS NULL)
        OR (Scope = 'BREVO_ACCOUNT' AND ScopeTenantId IS NULL AND ScopeAccountKey IS NOT NULL))
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_EmailUsageLimit_PublicId' AND object_id = OBJECT_ID('dbo.EmailUsageLimit'))
    CREATE UNIQUE INDEX UX_EmailUsageLimit_PublicId ON dbo.EmailUsageLimit(PublicId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_EmailUsageLimit_Name' AND object_id = OBJECT_ID('dbo.EmailUsageLimit'))
    CREATE UNIQUE INDEX UX_EmailUsageLimit_Name ON dbo.EmailUsageLimit(Name) WHERE DeletedAtUtc IS NULL;
GO
IF OBJECT_ID(N'dbo.EmailUsageAlert', N'U') IS NULL CREATE TABLE dbo.EmailUsageAlert (
    EmailUsageAlertId BIGINT IDENTITY(1,1) CONSTRAINT PK_EmailUsageAlert PRIMARY KEY,
    EmailUsageLimitId INT NOT NULL CONSTRAINT FK_EmailUsageAlert_Limit REFERENCES dbo.EmailUsageLimit(EmailUsageLimitId),
    Period            VARCHAR(10) NOT NULL,
    PeriodStart       DATE NOT NULL,
    Threshold         INT NOT NULL,
    Consumed          INT NOT NULL,
    Cap               INT NOT NULL,
    CreatedAtUtc      DATETIME2 NOT NULL CONSTRAINT DF_EmailUsageAlert_CreatedAtUtc DEFAULT SYSUTCDATETIME(),
    BellCount         INT NOT NULL CONSTRAINT DF_EmailUsageAlert_BellCount DEFAULT 0,
    EmailsSent        INT NOT NULL CONSTRAINT DF_EmailUsageAlert_EmailsSent DEFAULT 0,
    EmailsFailed      INT NOT NULL CONSTRAINT DF_EmailUsageAlert_EmailsFailed DEFAULT 0,
    EmailStatus       VARCHAR(12) NOT NULL,
    EmailError        NVARCHAR(400) NULL,
    CONSTRAINT CK_EmailUsageAlert_Threshold CHECK (Threshold IN (80, 100)),
    CONSTRAINT CK_EmailUsageAlert_EmailStatus CHECK (EmailStatus IN ('SENT', 'FAILED', 'SKIPPED', 'SUPERSEDED'))
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_EmailUsageAlert_Once' AND object_id = OBJECT_ID('dbo.EmailUsageAlert'))
    CREATE UNIQUE INDEX UX_EmailUsageAlert_Once ON dbo.EmailUsageAlert(EmailUsageLimitId, Period, PeriodStart, Threshold);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_EmailUsageAlert_Created' AND object_id = OBJECT_ID('dbo.EmailUsageAlert'))
    CREATE INDEX IX_EmailUsageAlert_Created ON dbo.EmailUsageAlert(CreatedAtUtc);
GO
IF OBJECT_ID(N'dbo.BrevoAccountSetting', N'U') IS NULL CREATE TABLE dbo.BrevoAccountSetting (
    BrevoAccountSettingId INT IDENTITY(1,1) CONSTRAINT PK_BrevoAccountSetting PRIMARY KEY,
    TenantId              INT NULL CONSTRAINT FK_BrevoAccountSetting_Tenant REFERENCES dbo.Tenant(TenantId),
    ApiKeyVariable        VARCHAR(67) NULL,
    UpdatedAtUtc          DATETIME2 NOT NULL CONSTRAINT DF_BrevoAccountSetting_UpdatedAtUtc DEFAULT SYSUTCDATETIME(),
    UpdatedBy             INT NULL,
    CONSTRAINT CK_BrevoAccountSetting_Variable CHECK (ApiKeyVariable IS NULL
        OR (ApiKeyVariable LIKE 'Brevo[_][_]%' AND LEN(ApiKeyVariable) BETWEEN 8 AND 67 AND ApiKeyVariable NOT LIKE '%[^A-Za-z0-9_]%'))
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_BrevoAccountSetting_Tenant' AND object_id = OBJECT_ID('dbo.BrevoAccountSetting'))
    CREATE UNIQUE INDEX UX_BrevoAccountSetting_Tenant ON dbo.BrevoAccountSetting(TenantId);
GO
MERGE dbo.LookupCode AS t
USING (VALUES
    (N'EntityType', N'BREVO_ACCOUNT_SETTING', N'{"es":"Cuenta de Brevo (nombre de la variable)","en":"Brevo account (variable name)"}', 205)
) AS s (Entity, Code, LabelJson, Srt)
ON t.Entity = s.Entity AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (s.Entity, s.Code, s.LabelJson, s.Srt, 1, 1);
GO
/* ----------------------------------------------------------------------------
   2026-12-23 — Shopper (circular) de la oferta (pedido de Luis; docs/manual/81-shopper-de-la-oferta.md):
   - dbo.Offer.FinePrint (letras pequeñas, hasta 1000) y dbo.Offer.FlyerTitle (titular; NULL = el nombre de la oferta).
   - dbo.OfferItem.PriceText (texto adicional de precio, «3 x $6» o «c/u», hasta 60), FinePrint (letras pequeñas del renglón, de varias líneas, hasta 300) y Highlight
     (dato especial, hasta 40): textos libres; se imprimen tal cual y no cambian lo que cobra la orden (OfferItem.Price por unidad).
   - dbo.Tenant.OfferFinePrintDefault: las letras pequeñas que se proponen al crear una oferta.
   Todo opcional (NULL). Solo AGREGA. Idempotente.
   ---------------------------------------------------------------------------- */
IF COL_LENGTH(N'dbo.Offer', N'FinePrint') IS NULL
    ALTER TABLE dbo.Offer ADD FinePrint NVARCHAR(1000) NULL;
GO
IF COL_LENGTH(N'dbo.Offer', N'FlyerTitle') IS NULL
    ALTER TABLE dbo.Offer ADD FlyerTitle NVARCHAR(120) NULL;
GO
IF COL_LENGTH(N'dbo.OfferItem', N'PriceText') IS NULL
    ALTER TABLE dbo.OfferItem ADD PriceText NVARCHAR(60) NULL;
GO
IF COL_LENGTH(N'dbo.OfferItem', N'FinePrint') IS NULL
    ALTER TABLE dbo.OfferItem ADD FinePrint NVARCHAR(300) NULL;
GO
IF COL_LENGTH(N'dbo.OfferItem', N'Highlight') IS NULL
    ALTER TABLE dbo.OfferItem ADD Highlight NVARCHAR(40) NULL;
GO
IF COL_LENGTH(N'dbo.Tenant', N'OfferFinePrintDefault') IS NULL
    ALTER TABLE dbo.Tenant ADD OfferFinePrintDefault NVARCHAR(1000) NULL;
GO
/* ----------------------------------------------------------------------------
   2026-12-23 — Sugerencias de ofertas (pedido de Luis): el sistema sugiere ofertas con reglas sobre los datos de la compañía (lotes por vencer, sin movimiento,
   sobreinventario, ventas en caída, margen alto, producto nuevo, clientes que dejaron de comprar, clientes inactivos, se compran juntos, baja penetración,
   temporada y ofertas que funcionaron) y una persona decide. Se calcula al pedirlo: aquí solo se guardan los criterios y lo que se descarta.
   - dbo.OfferSuggestionSetting (nueva): los criterios de cada compañía (una fila; sin fila valen los valores por omisión, los mismos DEFAULT de aquí).
   - dbo.OfferSuggestionDismissal (nueva): un tipo de sugerencia descartado para un producto hasta una fecha (quién, cuándo y por qué). Uno activo por compañía,
     producto y tipo. Restaurar = IsActive 0. Nunca DELETE.
   - EntityType OFFER_SUGGESTION para la bitácora. Sin permisos nuevos: ver, descartar, cambiar criterios y crear la oferta = sales.pricelist. Idempotente.
   ---------------------------------------------------------------------------- */
IF OBJECT_ID(N'dbo.OfferSuggestionSetting', N'U') IS NULL CREATE TABLE dbo.OfferSuggestionSetting (
    TenantId              INT NOT NULL CONSTRAINT PK_OfferSuggestionSetting PRIMARY KEY CONSTRAINT FK_OfferSuggestionSetting_Tenant REFERENCES dbo.Tenant(TenantId),
    ExpiringDays          INT NOT NULL CONSTRAINT DF_OfferSuggestionSetting_ExpiringDays DEFAULT 60,
    NoMovementDays        INT NOT NULL CONSTRAINT DF_OfferSuggestionSetting_NoMovementDays DEFAULT 60,
    OverstockMonths       INT NOT NULL CONSTRAINT DF_OfferSuggestionSetting_OverstockMonths DEFAULT 6,
    SalesDropPercent      INT NOT NULL CONSTRAINT DF_OfferSuggestionSetting_SalesDropPercent DEFAULT 40,
    MinVolumeUnits        INT NOT NULL CONSTRAINT DF_OfferSuggestionSetting_MinVolumeUnits DEFAULT 10,
    HighMarginPercent     INT NOT NULL CONSTRAINT DF_OfferSuggestionSetting_HighMarginPercent DEFAULT 50,
    SlowMonthlyUnits      INT NOT NULL CONSTRAINT DF_OfferSuggestionSetting_SlowMonthlyUnits DEFAULT 10,
    NewProductDays        INT NOT NULL CONSTRAINT DF_OfferSuggestionSetting_NewProductDays DEFAULT 90,
    NewProductMaxClients  INT NOT NULL CONSTRAINT DF_OfferSuggestionSetting_NewProductMaxClients DEFAULT 3,
    LapsedPercent         INT NOT NULL CONSTRAINT DF_OfferSuggestionSetting_LapsedPercent DEFAULT 150,
    InactiveClientDays    INT NOT NULL CONSTRAINT DF_OfferSuggestionSetting_InactiveClientDays DEFAULT 60,
    PairMinOrders         INT NOT NULL CONSTRAINT DF_OfferSuggestionSetting_PairMinOrders DEFAULT 5,
    PairConfidencePercent INT NOT NULL CONSTRAINT DF_OfferSuggestionSetting_PairConfidencePercent DEFAULT 50,
    PenetrationPercent    INT NOT NULL CONSTRAINT DF_OfferSuggestionSetting_PenetrationPercent DEFAULT 60,
    SeasonWeeks           INT NOT NULL CONSTRAINT DF_OfferSuggestionSetting_SeasonWeeks DEFAULT 6,
    SeasonLiftPercent     INT NOT NULL CONSTRAINT DF_OfferSuggestionSetting_SeasonLiftPercent DEFAULT 50,
    RepeatLiftPercent     INT NOT NULL CONSTRAINT DF_OfferSuggestionSetting_RepeatLiftPercent DEFAULT 30,
    DiscountLow           INT NOT NULL CONSTRAINT DF_OfferSuggestionSetting_DiscountLow DEFAULT 10,
    DiscountMedium        INT NOT NULL CONSTRAINT DF_OfferSuggestionSetting_DiscountMedium DEFAULT 15,
    DiscountHigh          INT NOT NULL CONSTRAINT DF_OfferSuggestionSetting_DiscountHigh DEFAULT 25,
    MinMarginPercent      INT NOT NULL CONSTRAINT DF_OfferSuggestionSetting_MinMarginPercent DEFAULT 5,
    DismissDays           INT NOT NULL CONSTRAINT DF_OfferSuggestionSetting_DismissDays DEFAULT 30,
    OfferDays             INT NOT NULL CONSTRAINT DF_OfferSuggestionSetting_OfferDays DEFAULT 14,
    UpdatedAtUtc          DATETIME2 NOT NULL CONSTRAINT DF_OfferSuggestionSetting_UpdatedAtUtc DEFAULT SYSUTCDATETIME(),
    UpdatedBy             INT NULL,
    CONSTRAINT CK_OfferSuggestionSetting_Ranges CHECK (
        ExpiringDays BETWEEN 1 AND 365 AND NoMovementDays BETWEEN 7 AND 365 AND OverstockMonths BETWEEN 1 AND 60 AND SalesDropPercent BETWEEN 5 AND 100
        AND MinVolumeUnits BETWEEN 1 AND 1000000 AND HighMarginPercent BETWEEN 1 AND 1000 AND SlowMonthlyUnits BETWEEN 1 AND 1000000
        AND NewProductDays BETWEEN 15 AND 365 AND NewProductMaxClients BETWEEN 0 AND 1000 AND LapsedPercent BETWEEN 100 AND 1000
        AND InactiveClientDays BETWEEN 7 AND 365 AND PairMinOrders BETWEEN 2 AND 10000 AND PairConfidencePercent BETWEEN 1 AND 100
        AND PenetrationPercent BETWEEN 1 AND 99 AND SeasonWeeks BETWEEN 1 AND 12 AND SeasonLiftPercent BETWEEN 5 AND 1000 AND RepeatLiftPercent BETWEEN 5 AND 1000
        AND MinMarginPercent BETWEEN 0 AND 500 AND DismissDays BETWEEN 1 AND 365 AND OfferDays BETWEEN 1 AND 365),
    CONSTRAINT CK_OfferSuggestionSetting_Discounts CHECK (DiscountLow >= 1 AND DiscountMedium >= DiscountLow AND DiscountHigh >= DiscountMedium AND DiscountHigh <= 90)
);
GO
IF OBJECT_ID(N'dbo.OfferSuggestionDismissal', N'U') IS NULL CREATE TABLE dbo.OfferSuggestionDismissal (
    OfferSuggestionDismissalId INT IDENTITY(1,1) CONSTRAINT PK_OfferSuggestionDismissal PRIMARY KEY,
    TenantId        INT NOT NULL CONSTRAINT FK_OfferSuggestionDismissal_Tenant REFERENCES dbo.Tenant(TenantId),
    ProductId       INT NOT NULL CONSTRAINT FK_OfferSuggestionDismissal_Product REFERENCES dbo.Product(ProductId),
    SuggestionType  VARCHAR(20) NOT NULL,
    Reason          NVARCHAR(300) NULL,
    DismissedUntil  DATE NOT NULL,
    DismissedAtUtc  DATETIME2 NOT NULL CONSTRAINT DF_OfferSuggestionDismissal_DismissedAtUtc DEFAULT SYSUTCDATETIME(),
    DismissedBy     INT NULL,
    IsActive        BIT NOT NULL CONSTRAINT DF_OfferSuggestionDismissal_IsActive DEFAULT 1,
    RestoredAtUtc   DATETIME2 NULL,
    RestoredBy      INT NULL,
    CONSTRAINT CK_OfferSuggestionDismissal_Type CHECK (SuggestionType IN ('EXPIRING', 'NO_MOVEMENT', 'OVERSTOCK', 'SALES_DROP', 'HIGH_MARGIN_SLOW', 'NEW_NO_TRACTION',
        'LAPSED_BUYERS', 'INACTIVE_CLIENTS', 'BOUGHT_TOGETHER', 'LOW_PENETRATION', 'SEASONAL', 'REPEAT_OFFER'))
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_OfferSuggestionDismissal_Active' AND object_id = OBJECT_ID('dbo.OfferSuggestionDismissal'))
    CREATE UNIQUE INDEX UX_OfferSuggestionDismissal_Active ON dbo.OfferSuggestionDismissal(TenantId, ProductId, SuggestionType) WHERE IsActive = 1;
GO
MERGE dbo.LookupCode AS t
USING (VALUES
    (N'EntityType', N'OFFER_SUGGESTION', N'{"es":"Sugerencias de ofertas","en":"Offer suggestions"}', 206)
) AS s (Entity, Code, LabelJson, Srt)
ON t.Entity = s.Entity AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (s.Entity, s.Code, s.LabelJson, s.Srt, 1, 1);
GO
/* ----------------------------------------------------------------------------
   2026-12-30 — Empaques del producto: recibo, almacenaje y despacho (parte 1 de docs/empaques-y-venta-por-paquete-diseno.md).
   - dbo.Product.PackUomLookupId / PackQty se quedan y pasan a ser el empaque de RECIBO.
   - dbo.Product.StoragePackUomLookupId / StoragePackQty (ALMACENAJE: conteo y equivalente del disponible) y DispatchPackUomLookupId / DispatchPackQty (DESPACHO):
     opcionales, cada par «ambos o ninguno» con cantidad mayor que 0 (CK_Product_StoragePack y CK_Product_DispatchPack, como CK_Product_Pack). Son independientes:
     vacío = por unidad base.
   - El empaque que ya tenía cada producto se copia a los dos pares nuevos SOLO al crear sus columnas: correr esto otra vez no pisa lo que alguien haya vaciado o cambiado. Un
     producto con la unidad y sin cantidad válida (escrito directo en la base; CK_Product_Pack lo deja pasar con PackQty NULL) no se copia.
   - Se aplica SOLO con db-update (o db-init), que corre el archivo entero en UNA transacción: el ALTER y su paso de datos van juntos. A mano, lote por lote, un fallo a la mitad
     dejaría la columna creada sin sus datos, y volver a correrlo ya no los pasaría.
   - El inventario sigue SIEMPRE en unidad base. Sin permisos nuevos (se edita con el producto: inventory.manage). Solo agrega. Idempotente.
   ---------------------------------------------------------------------------- */
IF COL_LENGTH(N'dbo.Product', N'StoragePackUomLookupId') IS NULL
BEGIN
    ALTER TABLE dbo.Product ADD
        StoragePackUomLookupId INT NULL CONSTRAINT FK_Product_StoragePackUom REFERENCES dbo.LookupCode(LookupCodeId),   -- Entity='UnitOfMeasure'
        StoragePackQty         DECIMAL(16,3) NULL;   -- unidades base por empaque
    -- por EXEC: las columnas nacen en este mismo lote
    EXEC(N'UPDATE dbo.Product SET StoragePackUomLookupId = PackUomLookupId, StoragePackQty = PackQty WHERE PackUomLookupId IS NOT NULL AND PackQty > 0;');
END
GO
IF COL_LENGTH(N'dbo.Product', N'DispatchPackUomLookupId') IS NULL
BEGIN
    ALTER TABLE dbo.Product ADD
        DispatchPackUomLookupId INT NULL CONSTRAINT FK_Product_DispatchPackUom REFERENCES dbo.LookupCode(LookupCodeId),   -- Entity='UnitOfMeasure'
        DispatchPackQty         DECIMAL(16,3) NULL;
    EXEC(N'UPDATE dbo.Product SET DispatchPackUomLookupId = PackUomLookupId, DispatchPackQty = PackQty WHERE PackUomLookupId IS NOT NULL AND PackQty > 0;');
END
GO
IF OBJECT_ID(N'dbo.CK_Product_StoragePack', N'C') IS NULL
    ALTER TABLE dbo.Product ADD CONSTRAINT CK_Product_StoragePack CHECK ((StoragePackUomLookupId IS NULL AND StoragePackQty IS NULL) OR (StoragePackUomLookupId IS NOT NULL AND StoragePackQty IS NOT NULL AND StoragePackQty > 0));
GO
IF OBJECT_ID(N'dbo.CK_Product_DispatchPack', N'C') IS NULL
    ALTER TABLE dbo.Product ADD CONSTRAINT CK_Product_DispatchPack CHECK ((DispatchPackUomLookupId IS NULL AND DispatchPackQty IS NULL) OR (DispatchPackUomLookupId IS NOT NULL AND DispatchPackQty IS NOT NULL AND DispatchPackQty > 0));
GO
/* ----------------------------------------------------------------------------
   2026-12-30 — Exención temporal del IVU por componente: estatal o municipal (parte 4 de docs/empaques-y-venta-por-paquete-diseno.md, «5 bis»).
   - dbo.TaxExemptionPeriod.TaxScope (NVARCHAR(20), 'ALL' por omisión): 'ALL' = el período quita TODO el impuesto del renglón (como siempre; así quedan los períodos
     que ya existen: ninguno cambia); 'COMPONENTS' = quita solo los componentes de la tasa que nombra ComponentCodes (p. ej. el estatal) y el resto se cobra.
     No se confunde con Scope, que dice QUÉ PRODUCTOS cubre (todos o los escogidos).
   - dbo.TaxExemptionPeriod.ComponentCodes (NVARCHAR(310), NULL): el mismo formato de dbo.ClientTaxExemption.ComponentCodes: códigos de componente
     (TaxRateComponent.Code) en mayúsculas, ordenados y separados por coma («CITY» o «CITY,STATE»; hasta 10). NULL con TaxScope = 'ALL'. Lo normaliza el API.
   - CK_TaxExemptionPeriod_TaxScope: el alcance es uno de los dos y los componentes van solo (y siempre) con 'COMPONENTS'.
   - El motivo nuevo del renglón (SalesOrderLine.TaxReason = EXEMPT_PRODUCT_PERIOD_PARTIAL) cabe en la columna que ya existe. Sin permisos nuevos (tax.manage).
   - Solo AGREGA. Idempotente.
   ---------------------------------------------------------------------------- */
IF COL_LENGTH(N'dbo.TaxExemptionPeriod', N'TaxScope') IS NULL
    ALTER TABLE dbo.TaxExemptionPeriod ADD TaxScope NVARCHAR(20) NOT NULL CONSTRAINT DF_TaxExemptionPeriod_TaxScope DEFAULT N'ALL';
GO
IF COL_LENGTH(N'dbo.TaxExemptionPeriod', N'ComponentCodes') IS NULL
    ALTER TABLE dbo.TaxExemptionPeriod ADD ComponentCodes NVARCHAR(310) NULL;
GO
IF OBJECT_ID(N'dbo.CK_TaxExemptionPeriod_TaxScope', N'C') IS NULL
    EXEC(N'ALTER TABLE dbo.TaxExemptionPeriod ADD CONSTRAINT CK_TaxExemptionPeriod_TaxScope CHECK (
               (TaxScope = N''ALL'' AND ComponentCodes IS NULL)
            OR (TaxScope = N''COMPONENTS'' AND ComponentCodes IS NOT NULL AND LEN(ComponentCodes) > 0));');
GO
/* ----------------------------------------------------------------------------
   2026-12-30 — Venta por paquete en los precios y «precio propio» (parte 2 de docs/empaques-y-venta-por-paquete-diseno.md, sección 4).
   «Se vende solo por paquete» es una regla del PRECIO, con su propia cantidad: ya no depende de ningún empaque del producto, y al pedir sale de donde sale el precio.
   - dbo.Product.SalePackQty (DECIMAL(18,3) NULL): unidades base del paquete de VENTA, la regla del precio de la ficha. Obligatoria y > 0 con SellByPack = 1; NULL sin ella.
     Al crear la columna (una sola vez) los productos que ya se vendían por paquete quedan con SalePackQty = PackQty: se piden en los mismos múltiplos.
   - CK_Product_SellByPack se REEMPLAZA conservando el nombre: antes exigía el empaque (PackQty > 0); ahora, SalePackQty. Conserva el nombre a propósito: la sección del
     2026-12-15 lo vuelve a crear con la regla vieja si no lo encuentra, y fallaría con un producto que se vende por paquete y no tiene empaque.
   - dbo.PriceListItem.SellByPack (BIT, DEFAULT 0) y SalePackQty (DECIMAL(18,3) NULL), con la misma regla (CK_PriceListItem_SalePack): la de cada precio de lista (general, de
     cliente, de cadena y precios especiales). Al crearlas (una sola vez), los renglones de los productos que ya se vendían por paquete heredan la regla de su ficha: si no,
     al salir el precio de una lista esos productos empezarían a venderse sueltos.
   - dbo.Client.PricePolicy y dbo.ClientChain.PricePolicy (NVARCHAR(10), DEFAULT 'LOWEST'): 'LOWEST' = el precio más bajo que aplique (como siempre: así quedan todos);
     'OWN' = lo que está en SU lista vigente va a ese precio aunque haya otro más bajo o una oferta.
   - Sin permisos nuevos (inventory.manage, sales.pricelist, clients.update y sales.chain, los de siempre). Idempotente: correr esto otra vez no pisa lo que se haya cambiado.
   - Se aplica SOLO con db-update (o db-init), que corre el archivo entero en UNA transacción: el ALTER y su paso de datos van juntos. A mano, lote por lote, un fallo a la mitad
     dejaría la columna creada sin sus datos, y volver a correrlo ya no los pasaría.
   ---------------------------------------------------------------------------- */
IF COL_LENGTH(N'dbo.Product', N'SalePackQty') IS NULL
BEGIN
    ALTER TABLE dbo.Product ADD SalePackQty DECIMAL(18,3) NULL;
    -- por EXEC: la columna nace en este mismo lote
    EXEC(N'UPDATE dbo.Product SET SalePackQty = PackQty WHERE SellByPack = 1;');
END
GO
IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = N'CK_Product_SellByPack' AND parent_object_id = OBJECT_ID(N'dbo.Product') AND definition NOT LIKE N'%SalePackQty%')
    ALTER TABLE dbo.Product DROP CONSTRAINT CK_Product_SellByPack;
GO
IF OBJECT_ID(N'dbo.CK_Product_SellByPack', N'C') IS NULL
    ALTER TABLE dbo.Product ADD CONSTRAINT CK_Product_SellByPack CHECK ((SellByPack = 0 AND SalePackQty IS NULL) OR (SellByPack = 1 AND SalePackQty IS NOT NULL AND SalePackQty > 0));
GO
IF COL_LENGTH(N'dbo.PriceListItem', N'SellByPack') IS NULL
BEGIN
    ALTER TABLE dbo.PriceListItem ADD
        SellByPack  BIT NOT NULL CONSTRAINT DF_PriceListItem_SellByPack DEFAULT 0,
        SalePackQty DECIMAL(18,3) NULL;   -- unidades base por paquete de venta
    EXEC(N'UPDATE i SET SellByPack = 1, SalePackQty = p.SalePackQty
           FROM dbo.PriceListItem i JOIN dbo.Product p ON p.ProductId = i.ProductId
           WHERE p.SellByPack = 1;');
END
GO
IF OBJECT_ID(N'dbo.CK_PriceListItem_SalePack', N'C') IS NULL
    ALTER TABLE dbo.PriceListItem ADD CONSTRAINT CK_PriceListItem_SalePack CHECK ((SellByPack = 0 AND SalePackQty IS NULL) OR (SellByPack = 1 AND SalePackQty IS NOT NULL AND SalePackQty > 0));
GO
IF COL_LENGTH(N'dbo.Client', N'PricePolicy') IS NULL
    ALTER TABLE dbo.Client ADD PricePolicy NVARCHAR(10) NOT NULL CONSTRAINT DF_Client_PricePolicy DEFAULT N'LOWEST';
GO
IF OBJECT_ID(N'dbo.CK_Client_PricePolicy', N'C') IS NULL
    ALTER TABLE dbo.Client ADD CONSTRAINT CK_Client_PricePolicy CHECK (PricePolicy IN (N'LOWEST', N'OWN'));
GO
IF COL_LENGTH(N'dbo.ClientChain', N'PricePolicy') IS NULL
    ALTER TABLE dbo.ClientChain ADD PricePolicy NVARCHAR(10) NOT NULL CONSTRAINT DF_ClientChain_PricePolicy DEFAULT N'LOWEST';
GO
IF OBJECT_ID(N'dbo.CK_ClientChain_PricePolicy', N'C') IS NULL
    ALTER TABLE dbo.ClientChain ADD CONSTRAINT CK_ClientChain_PricePolicy CHECK (PricePolicy IN (N'LOWEST', N'OWN'));
GO
/* ----------------------------------------------------------------------------
   2026-12-30 — Precio por paquete en la oferta, con descuento por renglón (parte 3 de docs/empaques-y-venta-por-paquete-diseno.md, sección 5).
   Cada renglón de una oferta se vende suelto, suelto o por paquete, o solo por paquete. El renglón del pedido y de la factura es UNO solo, al precio por unidad, y el ahorro va como
   descuento en dinero del renglón completo: neto = cantidad × precio − descuento. El IVU y todo total salen del neto.
   - dbo.OfferItem.PackQty (DECIMAL(18,3)) y PackPrice (DECIMAL(18,4), el precio TOTAL del paquete): los dos o ninguno, > 0 (CK_OfferItem_Pack). PackOnly (BIT, DEFAULT 0): solo por
     paquete; exige el paquete (CK_OfferItem_PackOnly). El % de descuento no se guarda.
     PASO DE DATOS, una sola vez (al crear las columnas): los renglones ACTIVOS de TODAS las ofertas (también en borrador, desactivadas o vencidas: se pueden reactivar o extender)
     cuyo producto tiene «Se vende solo por paquete» en su ficha quedan con PackQty = SalePackQty, PackPrice = Price × SalePackQty (a 4 decimales, sin redondear al centavo) y
     PackOnly = 1: ahora la forma de venta la dice la oferta que gana y, sin esto, se venderían sueltos. Siguen en los mismos múltiplos y al mismo precio (paquete sin descuento:
     PackPriceRules.NoSaving). Un renglón a precio 0 no lleva paquete.
   - dbo.SalesOrderLine.DiscountAmount (DECIMAL(18,2), DEFAULT 0, ≥ 0) y la COPIA del paquete con que se calculó (PackQty / PackPrice, NULL sin él; PackOnly, BIT DEFAULT 0 = era «solo
     por paquete»: sus modificaciones van en múltiplos de la copia): la oferta puede cambiar o vencer.
   - dbo.InvoiceLine.DiscountAmount y dbo.CreditNoteLine.DiscountAmount (DECIMAL(18,4), como el importe: con precios de 3 o 4 decimales, a 2 las facturas parciales no sumarían el
     neto del renglón; DEFAULT 0, ≥ 0). dbo.InvoiceLine.LineTotal (calculada) pasa a restar el descuento. dbo.InvoiceLine.OriginalDiscountAmount (NULL = no se recortó): el
     descuento calculado, cuando al ajustar el monto a mano no cupo entero.
   - dbo.Invoice.QuickBooksDiscountItem (NVARCHAR(31), NULL): con qué nombre de ítem salió su descuento a QuickBooks (para crear el nuevo si en Ajustes lo cambian).
   - dbo.Tenant.QuickBooksDiscountItem y QuickBooksDiscountAccount (NULL = «Discount» y la cuenta de ventas): con qué sale el descuento en el archivo de QuickBooks.
   - Todo lo que ya existe queda con descuento 0: ningún total cambia. Sin permisos nuevos (sales.pricelist, admin.tenant). Idempotente: correrlo otra vez no pisa nada.
   - Se aplica SOLO con db-update (o db-init), que corre el archivo entero en UNA transacción: el ALTER y su paso de datos van juntos. A mano, lote por lote, un fallo a la mitad
     dejaría la columna creada sin sus datos, y volver a correrlo ya no los pasaría.
   ---------------------------------------------------------------------------- */
IF COL_LENGTH(N'dbo.OfferItem', N'PackQty') IS NULL
BEGIN
    ALTER TABLE dbo.OfferItem ADD
        PackQty   DECIMAL(18,3) NULL,   -- unidades base por paquete
        PackPrice DECIMAL(18,4) NULL,   -- el total del paquete, no por unidad
        PackOnly  BIT NOT NULL CONSTRAINT DF_OfferItem_PackOnly DEFAULT 0;
    -- por EXEC: las columnas nacen en este mismo lote
    EXEC(N'UPDATE i SET PackQty = p.SalePackQty, PackPrice = ROUND(i.Price * p.SalePackQty, 4), PackOnly = 1
           FROM dbo.OfferItem i
           JOIN dbo.Product p ON p.ProductId = i.ProductId
           WHERE i.IsActive = 1 AND p.SellByPack = 1 AND p.SalePackQty > 0 AND ROUND(i.Price * p.SalePackQty, 4) > 0;');
END
GO
IF OBJECT_ID(N'dbo.CK_OfferItem_Pack', N'C') IS NULL
    ALTER TABLE dbo.OfferItem ADD CONSTRAINT CK_OfferItem_Pack CHECK ((PackQty IS NULL AND PackPrice IS NULL) OR (PackQty IS NOT NULL AND PackPrice IS NOT NULL AND PackQty > 0 AND PackPrice > 0));
GO
IF OBJECT_ID(N'dbo.CK_OfferItem_PackOnly', N'C') IS NULL
    ALTER TABLE dbo.OfferItem ADD CONSTRAINT CK_OfferItem_PackOnly CHECK (PackOnly = 0 OR PackQty IS NOT NULL);
GO
IF COL_LENGTH(N'dbo.SalesOrderLine', N'DiscountAmount') IS NULL
    ALTER TABLE dbo.SalesOrderLine ADD
        DiscountAmount DECIMAL(18,2) NOT NULL CONSTRAINT DF_SalesOrderLine_DiscountAmount DEFAULT 0,
        PackQty        DECIMAL(18,3) NULL,
        PackPrice      DECIMAL(18,4) NULL;
GO
IF COL_LENGTH(N'dbo.SalesOrderLine', N'PackOnly') IS NULL
    ALTER TABLE dbo.SalesOrderLine ADD PackOnly BIT NOT NULL CONSTRAINT DF_SalesOrderLine_PackOnly DEFAULT 0;
GO
IF OBJECT_ID(N'dbo.CK_SalesOrderLine_Discount', N'C') IS NULL
    ALTER TABLE dbo.SalesOrderLine ADD CONSTRAINT CK_SalesOrderLine_Discount CHECK (DiscountAmount >= 0);
GO
IF OBJECT_ID(N'dbo.CK_SalesOrderLine_Pack', N'C') IS NULL
    ALTER TABLE dbo.SalesOrderLine ADD CONSTRAINT CK_SalesOrderLine_Pack CHECK ((PackQty IS NULL AND PackPrice IS NULL AND DiscountAmount = 0) OR (PackQty IS NOT NULL AND PackPrice IS NOT NULL AND PackQty > 0 AND PackPrice > 0));
GO
IF COL_LENGTH(N'dbo.InvoiceLine', N'DiscountAmount') IS NULL
    ALTER TABLE dbo.InvoiceLine ADD DiscountAmount DECIMAL(18,4) NOT NULL CONSTRAINT DF_InvoiceLine_DiscountAmount DEFAULT 0;
GO
-- una base que corrió la primera versión de esta sección la tiene en DECIMAL(18,2): se amplía conservando el dato, el NOT NULL y su DEFAULT. El CHECK y LineTotal dependen de la
-- columna: se quitan aquí y los lotes que siguen los vuelven a crear
IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.InvoiceLine') AND name = N'DiscountAmount' AND scale = 2)
BEGIN
    IF OBJECT_ID(N'dbo.CK_InvoiceLine_Discount', N'C') IS NOT NULL ALTER TABLE dbo.InvoiceLine DROP CONSTRAINT CK_InvoiceLine_Discount;
    IF COL_LENGTH(N'dbo.InvoiceLine', N'LineTotal') IS NOT NULL ALTER TABLE dbo.InvoiceLine DROP COLUMN LineTotal;
    ALTER TABLE dbo.InvoiceLine ALTER COLUMN DiscountAmount DECIMAL(18,4) NOT NULL;
END
GO
IF COL_LENGTH(N'dbo.InvoiceLine', N'OriginalDiscountAmount') IS NULL
    ALTER TABLE dbo.InvoiceLine ADD OriginalDiscountAmount DECIMAL(18,4) NULL;
GO
IF OBJECT_ID(N'dbo.CK_InvoiceLine_Discount', N'C') IS NULL
    ALTER TABLE dbo.InvoiceLine ADD CONSTRAINT CK_InvoiceLine_Discount CHECK (DiscountAmount >= 0);
GO
-- LineTotal era Quantity * UnitAmount: una columna calculada no se altera, se quita y se vuelve a crear (el API no la lee)
IF EXISTS (SELECT 1 FROM sys.computed_columns WHERE object_id = OBJECT_ID(N'dbo.InvoiceLine') AND name = N'LineTotal' AND definition NOT LIKE N'%DiscountAmount%')
    ALTER TABLE dbo.InvoiceLine DROP COLUMN LineTotal;
GO
IF COL_LENGTH(N'dbo.InvoiceLine', N'LineTotal') IS NULL
    ALTER TABLE dbo.InvoiceLine ADD LineTotal AS (Quantity * UnitAmount - DiscountAmount) PERSISTED;
GO
IF COL_LENGTH(N'dbo.CreditNoteLine', N'DiscountAmount') IS NULL
    ALTER TABLE dbo.CreditNoteLine ADD DiscountAmount DECIMAL(18,4) NOT NULL CONSTRAINT DF_CreditNoteLine_DiscountAmount DEFAULT 0;
GO
-- igual que en InvoiceLine: de DECIMAL(18,2) a (18,4) si viene de la primera versión de esta sección
IF EXISTS (SELECT 1 FROM sys.columns WHERE object_id = OBJECT_ID(N'dbo.CreditNoteLine') AND name = N'DiscountAmount' AND scale = 2)
BEGIN
    IF OBJECT_ID(N'dbo.CK_CreditNoteLine_Discount', N'C') IS NOT NULL ALTER TABLE dbo.CreditNoteLine DROP CONSTRAINT CK_CreditNoteLine_Discount;
    ALTER TABLE dbo.CreditNoteLine ALTER COLUMN DiscountAmount DECIMAL(18,4) NOT NULL;
END
GO
IF OBJECT_ID(N'dbo.CK_CreditNoteLine_Discount', N'C') IS NULL
    ALTER TABLE dbo.CreditNoteLine ADD CONSTRAINT CK_CreditNoteLine_Discount CHECK (DiscountAmount >= 0);
GO
IF COL_LENGTH(N'dbo.Tenant', N'QuickBooksDiscountItem') IS NULL
    ALTER TABLE dbo.Tenant ADD QuickBooksDiscountItem NVARCHAR(31) NULL;
GO
IF COL_LENGTH(N'dbo.Tenant', N'QuickBooksDiscountAccount') IS NULL
    ALTER TABLE dbo.Tenant ADD QuickBooksDiscountAccount NVARCHAR(159) NULL;
GO
IF COL_LENGTH(N'dbo.Invoice', N'QuickBooksDiscountItem') IS NULL
    ALTER TABLE dbo.Invoice ADD QuickBooksDiscountItem NVARCHAR(31) NULL;
GO

/* ----------------------------------------------------------------------------
   2026-12-30 — Editar la orden de otro vendedor: solo quien tiene el permiso y firmando con su contraseña (pedido de Luis).
   - Permiso sales.editothers (BILLING) «Editar órdenes de otro vendedor»: a las plantillas SalesOffice y TenantAdmin (TenantId NULL) y a los roles YA clonados de cada
     compañía con esos nombres (activos), UNA sola vez (marca D20261230_SALES_EDITOTHERS). Ni al vendedor, ni al supervisor (se le da a mano si la compañía lo quiere), ni al
     almacén. Solo agrega, nunca quita.
   - dbo.SalesOrderEditSignature: cada firma para editar UNA orden de otro vendedor (quién, cuándo y hasta cuándo vale: 15 minutos, los pone el código).
   - EntityType SALES_ORDER_SIGNATURE (bitácora de las firmas).
   Idempotente.
   ---------------------------------------------------------------------------- */
IF OBJECT_ID(N'dbo.SalesOrderEditSignature', N'U') IS NULL CREATE TABLE dbo.SalesOrderEditSignature (
    SalesOrderEditSignatureId INT IDENTITY(1,1) CONSTRAINT PK_SalesOrderEditSignature PRIMARY KEY,
    TenantId         INT NOT NULL CONSTRAINT FK_SalesOrderEditSignature_Tenant REFERENCES dbo.Tenant(TenantId),
    SalesOrderId     INT NOT NULL CONSTRAINT FK_SalesOrderEditSignature_Order REFERENCES dbo.SalesOrder(SalesOrderId),
    UserId           INT NOT NULL CONSTRAINT FK_SalesOrderEditSignature_User REFERENCES dbo.AspNetUsers(Id),
    SignedAtUtc      DATETIME2 NOT NULL CONSTRAINT DF_SalesOrderEditSignature_SignedAtUtc DEFAULT SYSUTCDATETIME(),
    ExpiresAtUtc     DATETIME2 NOT NULL,
    CONSTRAINT CK_SalesOrderEditSignature_Expires CHECK (ExpiresAtUtc > SignedAtUtc)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'IX_SalesOrderEditSignature_Order' AND object_id = OBJECT_ID('dbo.SalesOrderEditSignature'))
    CREATE INDEX IX_SalesOrderEditSignature_Order ON dbo.SalesOrderEditSignature(SalesOrderId, UserId, ExpiresAtUtc);
GO
MERGE dbo.LookupCode AS t
USING (VALUES
    (N'SALES_ORDER_SIGNATURE', N'{"es":"Firma para editar la orden de otro vendedor","en":"Signature to edit another seller''s order"}', 207)
) AS s (Code, LabelJson, Srt)
ON t.Entity = N'EntityType' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (N'EntityType', s.Code, s.LabelJson, s.Srt, 1, 1);
GO
IF NOT EXISTS (SELECT 1 FROM dbo.Permission WHERE Code = 'sales.editothers')
    INSERT INTO dbo.Permission (Code, CategoryLookupId, LabelJson, IsSystem)
    VALUES ('sales.editothers', (SELECT LookupCodeId FROM dbo.LookupCode WHERE Entity = 'PermissionCategory' AND InternalCode = 'BILLING'),
            N'{"es":"Editar órdenes de otro vendedor","en":"Edit other sellers'' orders"}', 1);
GO
IF NOT EXISTS (SELECT 1 FROM dbo.AppliedMigration WHERE Code = 'D20261230_SALES_EDITOTHERS')
BEGIN
    INSERT INTO dbo.RolePermission (RoleId, PermissionId)
    SELECT DISTINCT r.RoleId, pm.PermissionId
    FROM dbo.Role r
    JOIN dbo.Permission pm ON pm.Code = 'sales.editothers'
    WHERE r.IsActive = 1
      AND r.Name IN (N'TenantAdmin', N'SalesOffice')
      AND NOT EXISTS (SELECT 1 FROM dbo.RolePermission x WHERE x.RoleId = r.RoleId AND x.PermissionId = pm.PermissionId);
    INSERT INTO dbo.AppliedMigration (Code) VALUES ('D20261230_SALES_EDITOTHERS');
END
GO

/* ----------------------------------------------------------------------------
   2026-12-30 — Llave del teléfono del vendedor: los pedidos tomados sin señal suben y se solicitan solos (pedido de Luis).
   - dbo.SalesDeviceKey: la llave pública (ECDSA P-256) de cada teléfono registrado por una persona en una compañía; con ella firma sus pedidos. No caduca: se revoca (al
     registrar otra vez el teléfono, al quitarla su dueño o un administrador, al cambiar la contraseña, al desactivar la cuenta o la membresía). UX_SalesDeviceKey_Active: UNA
     activa por compañía, persona y teléfono. Nunca DELETE.
   - dbo.SalesOrder.SubmittedWithAuth: el CHECK CK_SalesOrder_SubmittedWithAuth se vuelve a crear con DEVICE_KEY (la orden se solicitó con la firma del teléfono).
   - EntityType SALES_DEVICE_KEY (bitácora). Sin permisos nuevos (sales.create con sales.offline; admin.users para las de otra persona). Idempotente.
   ---------------------------------------------------------------------------- */
IF OBJECT_ID(N'dbo.SalesDeviceKey', N'U') IS NULL CREATE TABLE dbo.SalesDeviceKey (
    SalesDeviceKeyId INT IDENTITY(1,1) CONSTRAINT PK_SalesDeviceKey PRIMARY KEY,
    PublicId         UNIQUEIDENTIFIER NOT NULL CONSTRAINT DF_SalesDeviceKey_PublicId DEFAULT NEWID(),
    TenantId         INT NOT NULL CONSTRAINT FK_SalesDeviceKey_Tenant REFERENCES dbo.Tenant(TenantId),
    UserId           INT NOT NULL CONSTRAINT FK_SalesDeviceKey_User REFERENCES dbo.AspNetUsers(Id),
    DeviceId         NVARCHAR(100) NOT NULL,
    DeviceName       NVARCHAR(100) NOT NULL,
    PublicKey        VARCHAR(200) NOT NULL,
    Protection       VARCHAR(10) NOT NULL CONSTRAINT CK_SalesDeviceKey_Protection CHECK (Protection IN ('BIOMETRIC', 'PIN')),
    CreatedAtUtc     DATETIME2 NOT NULL CONSTRAINT DF_SalesDeviceKey_CreatedAtUtc DEFAULT SYSUTCDATETIME(),
    RevokedAtUtc     DATETIME2 NULL,
    RevokedReason    VARCHAR(20) NULL CONSTRAINT CK_SalesDeviceKey_Reason CHECK (RevokedReason IN ('REPLACED', 'USER', 'ADMIN', 'PASSWORD_CHANGED', 'USER_DISABLED', 'MEMBERSHIP')),
    CONSTRAINT CK_SalesDeviceKey_Revoked CHECK ((RevokedAtUtc IS NULL AND RevokedReason IS NULL) OR (RevokedAtUtc IS NOT NULL AND RevokedReason IS NOT NULL))
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_SalesDeviceKey_PublicId' AND object_id = OBJECT_ID('dbo.SalesDeviceKey'))
    CREATE UNIQUE INDEX UX_SalesDeviceKey_PublicId ON dbo.SalesDeviceKey(PublicId);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_SalesDeviceKey_Active' AND object_id = OBJECT_ID('dbo.SalesDeviceKey'))
    EXEC(N'CREATE UNIQUE INDEX UX_SalesDeviceKey_Active ON dbo.SalesDeviceKey(TenantId, UserId, DeviceId) WHERE RevokedAtUtc IS NULL;');
GO
IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_SalesOrder_SubmittedWithAuth' AND parent_object_id = OBJECT_ID(N'dbo.SalesOrder') AND definition NOT LIKE '%DEVICE_KEY%')
    ALTER TABLE dbo.SalesOrder DROP CONSTRAINT CK_SalesOrder_SubmittedWithAuth;
GO
IF NOT EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = 'CK_SalesOrder_SubmittedWithAuth' AND parent_object_id = OBJECT_ID(N'dbo.SalesOrder'))
    ALTER TABLE dbo.SalesOrder ADD CONSTRAINT CK_SalesOrder_SubmittedWithAuth CHECK (SubmittedWithAuth IN ('BIOMETRIC', 'PASSWORD', 'SESSION', 'DEVICE_KEY'));
GO
MERGE dbo.LookupCode AS t
USING (VALUES
    (N'SALES_DEVICE_KEY', N'{"es":"Teléfono registrado para firmar pedidos","en":"Phone registered to sign orders"}', 208)
) AS s (Code, LabelJson, Srt)
ON t.Entity = N'EntityType' AND t.InternalCode = s.Code
WHEN NOT MATCHED THEN
    INSERT (Entity, InternalCode, LabelJson, SortOrder, IsSystem, IsActive)
    VALUES (N'EntityType', s.Code, s.LabelJson, s.Srt, 1, 1);
GO
