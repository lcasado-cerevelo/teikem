-- =====================================================================================================================
-- mobile-use-roles.sql — da el permiso mobile.use («App móvil: usarla») a los roles de ventas y de almacén de TODAS las compañías.
--   Roles: Sales (Ventas), SalesSupervisor (Supervisor de ventas), SalesOffice (Oficina de ventas) y WarehouseOperator (Operador de almacén).
--   Sin ese permiso nadie con esos roles entra a la app móvil «Advance App». Cada pantalla de la app sigue pidiendo sus propios permisos
--   (por ejemplo, hacer un pedido exige sales.create): mobile.use solo abre la puerta.
--
-- SEGURO EN PRODUCCIÓN, TEST Y STAGING: solo AGREGA filas que faltan (no quita nada, no cambia usuarios, no toca más que dbo.RolePermission).
-- Idempotente: se puede correr las veces que haga falta. Es el mismo bloque que la sección «2026-12-04» de Diseño/logistica-db-update.sql
-- (db-update lo aplica solo, una vez; este archivo es para correrlo a mano, sin el programa).
--
--   sqlcmd -S <servidor> -E -C -f 65001 -b -d <base> -i mobile-use-roles.sql
-- Después, reciclar el sitio (los permisos se guardan en memoria unos minutos).
-- =====================================================================================================================
SET NOCOUNT ON;
SET XACT_ABORT ON;
SET QUOTED_IDENTIFIER ON;
BEGIN TRAN;
IF NOT EXISTS (SELECT 1 FROM dbo.Permission WHERE Code = 'mobile.use')
BEGIN
    ROLLBACK;
    THROW 51001, N'No existe el permiso mobile.use: la base no está al día. Corra db-update primero.', 1;
END

DECLARE @Agregados INT;
INSERT INTO dbo.RolePermission (RoleId, PermissionId)
SELECT DISTINCT r.RoleId, pm.PermissionId
FROM dbo.Role r
JOIN dbo.Permission pm ON pm.Code = 'mobile.use'
WHERE r.IsActive = 1
  AND r.Name IN ('Sales', 'SalesSupervisor', 'SalesOffice', 'WarehouseOperator')
  AND NOT EXISTS (SELECT 1 FROM dbo.RolePermission x WHERE x.RoleId = r.RoleId AND x.PermissionId = pm.PermissionId);
SET @Agregados = @@ROWCOUNT;
COMMIT;

DECLARE @Mensaje NVARCHAR(300) = N'mobile.use agregado a ' + CAST(@Agregados AS NVARCHAR(10)) + N' rol(es) (los que ya lo tenían no cuentan). Recicle el sitio.';
PRINT @Mensaje;

SELECT r.Name AS Rol, COALESCE(t.Name, N'(plantilla)') AS Compañía,
       CASE WHEN EXISTS (SELECT 1 FROM dbo.RolePermission rp JOIN dbo.Permission p ON p.PermissionId = rp.PermissionId WHERE rp.RoleId = r.RoleId AND p.Code = 'mobile.use') THEN N'sí' ELSE N'no' END AS [Tiene mobile.use]
FROM dbo.Role r LEFT JOIN dbo.Tenant t ON t.TenantId = r.TenantId
WHERE r.IsActive = 1 AND r.Name IN ('Sales', 'SalesSupervisor', 'SalesOffice', 'WarehouseOperator')
ORDER BY t.Name, r.Name;