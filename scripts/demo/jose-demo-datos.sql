/* ============================================================================
   Demo a José — datos de configuración (Advance Depot)
   Deja listo, SOLO en la base local de desarrollo (nunca en producción ni en SEPHAS):
     1. El módulo «Integraciones» encendido para Advance Depot.
     2. Dos lectores de CSV («Demo llegada (CSV)» y «Demo salida (CSV)») agregados a la integración
        «Axiscare avisos por correo» (la que crea scripts/integraciones/axiscare-depot.sql), para que un correo con un
        adjunto CSV genere el aviso de llegada y el de salida sin depender de un PDF con forma exacta.
     3. La integración prendida (si no está prendida, «Subir archivo» responde 422).
   IDEMPOTENTE: se puede correr otra vez; lo que ya existe no se duplica.
   Requisito: haber corrido antes scripts/integraciones/axiscare-depot.sql (crea la integración y la plantilla).
   Cómo correrlo:  sqlcmd -S localhost -d Teikem -E -C -f 65001 -b -i scripts\demo\jose-demo-datos.sql
   ============================================================================ */
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_NULLS ON;
SET XACT_ABORT ON;

DECLARE @TenantName NVARCHAR(200) = N'Advance Depot';
DECLARE @IntegrationName NVARCHAR(200) = N'Axiscare avisos por correo';

DECLARE @TenantId INT = (SELECT TOP 1 TenantId FROM dbo.Tenant WHERE Name = @TenantName);
IF @TenantId IS NULL THROW 50001, N'No existe la compañía Advance Depot en esta base.', 1;

DECLARE @IntegrationId INT = (SELECT TOP 1 IntegrationId FROM dbo.Integration WHERE TenantId = @TenantId AND Name = @IntegrationName);
IF @IntegrationId IS NULL THROW 50002, N'Falta la integración «Axiscare avisos por correo»: corra primero scripts/integraciones/axiscare-depot.sql.', 1;

DECLARE @WarehousePublicId NVARCHAR(36) = (SELECT TOP 1 LOWER(CONVERT(NVARCHAR(36), PublicId)) FROM dbo.Warehouse WHERE TenantId = @TenantId AND IsActive = 1 ORDER BY WarehouseId);
IF @WarehousePublicId IS NULL THROW 50003, N'Advance Depot no tiene un almacén activo.', 1;

BEGIN TRAN;

-- 1. Módulo Integraciones encendido
IF EXISTS (SELECT 1 FROM dbo.TenantModule WHERE TenantId = @TenantId AND ModuleKey = N'INTEGRATIONS')
    UPDATE dbo.TenantModule SET IsEnabled = 1 WHERE TenantId = @TenantId AND ModuleKey = N'INTEGRATIONS';
ELSE
    INSERT dbo.TenantModule (TenantId, ModuleKey, IsEnabled, EnabledAtUtc) VALUES (@TenantId, N'INTEGRATIONS', 1, SYSUTCDATETIME());

-- 2. Lectores de CSV (la condición mira el NOMBRE del adjunto: «llegada» o «salida»)
DECLARE @cfg NVARCHAR(MAX) = (SELECT ConnectorConfigJson FROM dbo.Integration WHERE IntegrationId = @IntegrationId);
DECLARE @arrival NVARCHAR(MAX) = N'{"name":"Demo llegada (CSV)","source":"FILE","target":"ARRIVAL_NOTICE","when":[{"scope":"ATTACHMENT_NAME","operator":"CONTAINS","value":"llegada"}],"firstOnly":false,"mode":"SUGGEST","warehousePublicId":"' + @WarehousePublicId + N'"}';
DECLARE @exit    NVARCHAR(MAX) = N'{"name":"Demo salida (CSV)","source":"FILE","target":"EXIT_NOTICE","when":[{"scope":"ATTACHMENT_NAME","operator":"CONTAINS","value":"salida"}],"firstOnly":false,"mode":"SUGGEST","warehousePublicId":"' + @WarehousePublicId + N'"}';

IF CHARINDEX(N'"Demo llegada (CSV)"', @cfg) = 0
    SET @cfg = JSON_MODIFY(@cfg, 'append $.readers', JSON_QUERY(@arrival));
IF CHARINDEX(N'"Demo salida (CSV)"', @cfg) = 0
    SET @cfg = JSON_MODIFY(@cfg, 'append $.readers', JSON_QUERY(@exit));

-- 3. Integración prendida con los lectores nuevos
UPDATE dbo.Integration SET ConnectorConfigJson = @cfg, IsActive = 1 WHERE IntegrationId = @IntegrationId;

COMMIT;

SELECT N'Integración' AS Que, Name, IsActive FROM dbo.Integration WHERE IntegrationId = @IntegrationId;
SELECT N'Lectores' AS Que, JSON_VALUE(r.value, '$.name') AS Lector, JSON_VALUE(r.value, '$.source') AS Fuente, JSON_VALUE(r.value, '$.target') AS Destino
FROM dbo.Integration i CROSS APPLY OPENJSON(i.ConnectorConfigJson, '$.readers') r WHERE i.IntegrationId = @IntegrationId;
PRINT N'Listo. Integraciones encendido y lectores de CSV agregados.';
